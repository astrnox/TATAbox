#!/usr/bin/env node
/**
 * P1-9：生成 / 校验单文件数据库基线 sql/baseline_latest.sql。
 *
 * 合并顺序（确定性，无时间戳，便于 --check 比对）：
 *   1) sql/migration_tracker.sql
 *   2) sql/schema.sql
 *   3) sql/schema_safe.sql
 *   4) sql/storage_policies.sql / question_images_storage.sql / wiki_entries.sql
 *   5) sql/migration_v2.sql、migration_v3_security.sql
 *   6) sql/incremental_update.sql（补齐 daily_checkins / cr_logs / review_cards 等表；
 *      放在 v3 之后、v4 之前：v2/v3 已建 device_id、user_key 与 canonical feedbacks/cr_appeals，
 *      随后 v4 会覆盖其 handle_new_user，v6/v22/v24 会清理其历史宽松策略）
 *   7) sql/migration_v4*.sql … migration_v25*.sql（按版本号升序；同版本按文件名升序）
 *
 * 末尾追加 baseline footer：
 *   - v2-v15 历史迁移未调用 migration_record，用 INSERT ... ON CONFLICT DO NOTHING 补记；
 *   - v16+ 原迁移中的 migration_record 调用原样保留；
 *   - 最后调用 migration_record('baseline_latest', ...) 记录基线自身版本。
 *
 * 用法：
 *   node scripts/build-baseline-sql.js            生成/覆盖 sql/baseline_latest.sql
 *   node scripts/build-baseline-sql.js --check    校验现有文件是否与当前迁移一致
 *   node scripts/build-baseline-sql.js --out FILE 写入/校验指定路径（测试用）
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SQL_DIR = path.join(ROOT, 'sql');
const DEFAULT_OUT = path.join(SQL_DIR, 'baseline_latest.sql');
const BASE_SOURCES = [
  'migration_tracker.sql',
  'schema.sql',
  'schema_safe.sql',
  'storage_policies.sql',
  'question_images_storage.sql',
  'wiki_entries.sql'
];
// 历史增量脚本插在 v3 之后、v4 之前（见文件头依赖说明）
const INCREMENTAL_SOURCE = 'incremental_update.sql';
const INCREMENTAL_AFTER_VERSION = 3;

function stripComments(sql) {
  return sql.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '');
}

function normalizeSource(raw) {
  return raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trimEnd();
}

function listMigrationEntries() {
  return fs.readdirSync(SQL_DIR)
    .filter((file) => /\.sql$/i.test(file))
    .map((file) => {
      const m = /^migration_v(\d+)(?:_|\.|$)/i.exec(file);
      return m ? { file, version: Number(m[1]) } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.version - b.version || a.file.localeCompare(b.file));
}

function listSources(entries = listMigrationEntries()) {
  const sources = [...BASE_SOURCES];
  let inserted = false;
  entries.forEach((entry, idx) => {
    sources.push(entry.file);
    const next = entries[idx + 1];
    const isLastOfVersion = !next || next.version !== entry.version;
    if (!inserted && entry.version === INCREMENTAL_AFTER_VERSION && isLastOfVersion) {
      sources.push(INCREMENTAL_SOURCE);
      inserted = true;
    }
  });
  if (!inserted) {
    throw new Error(`未找到 migration_v${INCREMENTAL_AFTER_VERSION} 迁移，无法确定 ${INCREMENTAL_SOURCE} 的插入位置`);
  }
  return sources;
}

function readSource(file) {
  const abs = path.join(SQL_DIR, file);
  if (!fs.existsSync(abs)) {
    throw new Error(`缺少源文件 sql/${file}`);
  }
  return normalizeSource(fs.readFileSync(abs, 'utf8'));
}

function hasVersionRecord(rawSql, version) {
  const sql = stripComments(rawSql);
  return new RegExp(`migration_record\\s*\\(\\s*'migration_v${version}'`, 'i').test(sql);
}

function buildHeader(sources) {
  const lines = [
    '-- ============================================================',
    '-- TATABOX — sql/baseline_latest.sql（自动生成，请勿手工编辑）',
    '-- 生成：node scripts/build-baseline-sql.js',
    '-- 校验：node scripts/build-baseline-sql.js --check && node scripts/verify-baseline-sql.js',
    '-- 用途：全新 Supabase 环境在 SQL Editor 中一次性执行本文件即可得到最新完整 schema；',
    '--       已有数据的旧环境请继续按版本执行 sql/migration_v*.sql 升级，不要用本文件覆盖。',
    '-- 合并顺序（确定性）：'
  ];
  sources.forEach((file, i) => {
    lines.push(`--   ${String(i + 1).padStart(2, '0')}. sql/${file}`);
  });
  lines.push('-- 幂等：源文件保持原有幂等写法（IF NOT EXISTS / OR REPLACE / DO 块守卫）；');
  lines.push('--       末尾补记历史迁移版本并调用 migration_record(\'baseline_latest\', ...)。');
  lines.push('-- ============================================================');
  return lines.join('\n');
}

function buildFooter(entries) {
  const versions = [...new Set(entries.map((e) => e.version))].sort((a, b) => a - b);
  const latest = versions.length ? versions[versions.length - 1] : 0;
  const first = versions.length ? versions[0] : 0;

  const historical = [];
  for (const version of versions) {
    const files = entries.filter((e) => e.version === version);
    const recorded = files.some((e) => hasVersionRecord(readSource(e.file), version));
    if (!recorded) historical.push(version);
  }

  const histRange = historical.length
    ? `v${historical[0]}-v${historical[historical.length - 1]}`
    : '无';

  const lines = [
    '-- ============================================================',
    '-- BASELINE FOOTER — 由 scripts/build-baseline-sql.js 自动生成，请勿手工编辑',
    `-- 历史迁移（${histRange}）未在各自文件中调用 migration_record，`,
    '-- 这里统一用 INSERT ... ON CONFLICT DO NOTHING 补记到 migration_log；',
    '-- 已存在的版本记录不会被覆盖；v16+ 的版本记录保留在原迁移文件中。',
    '-- ============================================================'
  ];

  if (historical.length) {
    lines.push('');
    lines.push('INSERT INTO public.migration_log (version, description) VALUES');
    historical.forEach((version, i) => {
      const comma = i === historical.length - 1 ? '' : ',';
      lines.push(`  ('migration_v${version}', '历史迁移 migration_v${version}（baseline 快照补记）')${comma}`);
    });
    lines.push('ON CONFLICT (version) DO NOTHING;');
  }

  lines.push('');
  lines.push('-- 基线自身版本记录（幂等；重复执行不会产生重复行）');
  lines.push('SELECT public.migration_record(');
  lines.push("  'baseline_latest',");
  lines.push(`  '单文件基线快照：schema.sql + schema_safe.sql + migration_v${first}..migration_v${latest}'`);
  lines.push(');');
  return lines.join('\n');
}

function buildBaseline() {
  const entries = listMigrationEntries();
  const sources = listSources(entries);
  const parts = [buildHeader(sources)];

  for (const file of sources) {
    const content = readSource(file);
    parts.push([
      '-- ============================================================',
      `-- >>> SOURCE: sql/${file}`,
      '-- ============================================================',
      '',
      content
    ].join('\n'));
  }

  parts.push(buildFooter(entries));
  return parts.join('\n\n') + '\n';
}

function parseArgs(argv) {
  const opts = { check: false, out: DEFAULT_OUT, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--check') {
      opts.check = true;
    } else if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--out') {
      const value = argv[i + 1];
      if (!value) throw new Error('--out 需要文件路径参数');
      opts.out = path.resolve(process.cwd(), value);
      i += 1;
    } else if (arg.startsWith('--out=')) {
      opts.out = path.resolve(process.cwd(), arg.slice('--out='.length));
    } else {
      throw new Error(`未知参数：${arg}`);
    }
  }
  return opts;
}

function displayPath(file) {
  const rel = path.relative(ROOT, file);
  return rel && !rel.startsWith('..') ? rel : file;
}

function firstDiffLine(a, b) {
  const la = a.split('\n');
  const lb = b.split('\n');
  const max = Math.max(la.length, lb.length);
  for (let i = 0; i < max; i += 1) {
    if (la[i] !== lb[i]) return i + 1;
  }
  return 0;
}

function summarize(entries) {
  const versions = [...new Set(entries.map((e) => e.version))].sort((a, b) => a - b);
  const first = versions.length ? versions[0] : 0;
  const latest = versions.length ? versions[versions.length - 1] : 0;
  return { versions, first, latest };
}

function main(argv) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    console.error(`[build-baseline] 参数错误：${err.message}`);
    process.exitCode = 1;
    return;
  }

  if (opts.help) {
    console.log('用法：node scripts/build-baseline-sql.js [--check] [--out FILE]');
    return;
  }

  let content;
  let entries;
  try {
    entries = listMigrationEntries();
    content = buildBaseline();
  } catch (err) {
    console.error(`[build-baseline] 失败：${err.message}`);
    process.exitCode = 1;
    return;
  }

  const { first, latest } = summarize(entries);
  const target = displayPath(opts.out);

  if (opts.check) {
    if (!fs.existsSync(opts.out)) {
      console.error(`[build-baseline] 失败：缺少 ${target}，请运行 node scripts/build-baseline-sql.js`);
      process.exitCode = 1;
      return;
    }
    const existing = fs.readFileSync(opts.out, 'utf8');
    if (existing !== content) {
      const line = firstDiffLine(existing, content);
      console.error(
        `[build-baseline] 失败：${target} 已过期（首个差异在第 ${line} 行），` +
        '请运行 node scripts/build-baseline-sql.js 重新生成'
      );
      process.exitCode = 1;
      return;
    }
    console.log(
      `[build-baseline] 通过：${target} 与当前迁移一致（${entries.length} 个迁移文件，v${first}..v${latest}）`
    );
    return;
  }

  fs.mkdirSync(path.dirname(opts.out), { recursive: true });
  fs.writeFileSync(opts.out, content, 'utf8');
  console.log(
    `[build-baseline] 已生成 ${target}：${listSources(entries).length} 个源文件，` +
    `覆盖 migration_v${first}..migration_v${latest}，${Buffer.byteLength(content, 'utf8')} 字节`
  );
}

module.exports = {
  ROOT,
  SQL_DIR,
  DEFAULT_OUT,
  BASE_SOURCES,
  listMigrationEntries,
  listSources,
  buildBaseline,
  main
};

if (require.main === module) {
  main(process.argv.slice(2));
}
