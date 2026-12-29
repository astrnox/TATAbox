#!/usr/bin/env node
/**
 * P1-9：校验 sql/baseline_latest.sql 完整性（不依赖 Postgres 容器）。
 *
 * 校验项：
 *   1) baseline_latest.sql 存在且非空；
 *   2) 包含 migration_log 建表与 public.migration_record 定义；
 *   3) 按顺序恰好包含全部纳入源文件（tracker / schema / schema_safe /
 *      storage_policies / question_images_storage / wiki_entries / 全部 migration_v* /
 *      incremental_update 插入 v3 之后、v4 之前）；
 *   4) 每个源文件的标识性语句（函数/表/列/策略）与版本记录都在 baseline 中；
 *   5) 关键业务表（daily_checkins / cr_logs / review_cards / question_feedbacks 等）
 *      及其索引、策略、函数、触发器齐全；
 *   6) v16+ 保留原 migration_record 调用，v2-v15 由 footer 补记，末尾记录 baseline_latest；
 *   7) 顶层 CREATE TABLE 均带 IF NOT EXISTS，且不含未加守卫的同名冲突定义；
 *   8) 不包含明确排除的破坏性/废弃脚本（community_clear_all_posts 等）。
 *
 * 用法：node scripts/verify-baseline-sql.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { listMigrationEntries, listSources } = require('./build-baseline-sql.js');

const ROOT = path.resolve(__dirname, '..');
const SQL_DIR = path.join(ROOT, 'sql');
const BASELINE = path.join(SQL_DIR, 'baseline_latest.sql');
const TRACKER_SINCE = 16;

const REQUIRED_TABLES = [
  'migration_log', 'profiles', 'wrong_questions', 'favorites', 'practice_records',
  'questions', 'cards', 'resources', 'announcements', 'community_posts',
  'community_post_likes', 'community_comments', 'community_mutes', 'community_reports',
  'class_memberships', 'daily_questions', 'admin_config', 'lb_salt', 'user_progress',
  'ebook_pdfs', 'daily_checkins', 'achievements', 'cr_logs', 'question_feedbacks',
  'feedbacks', 'cr_appeals', 'review_cards', 'q_bounties', 'q_bounty_answers',
  'study_tasks', 'focus_sessions', 'notes', 'schedules', 'schedule_items', 'wiki_entries'
];

const REQUIRED_INDEXES = [
  'idx_checkins_user_date', 'idx_cr_logs_user', 'idx_review_cards_due',
  'idx_review_cards_question', 'idx_review_cards_concept', 'idx_review_cards_error_reason',
  'idx_question_feedbacks_user', 'idx_feedbacks_user', 'idx_ebook_pdfs_category',
  'idx_ebook_pdfs_uploaded_by', 'idx_achievements_user', 'idx_q_bounties_status',
  'idx_q_bounties_user', 'idx_q_bounty_answers_bounty', 'idx_study_tasks_user_status',
  'idx_study_tasks_due', 'idx_focus_sessions_user', 'idx_notes_user',
  'idx_schedule_items_schedule', 'wiki_entries_title_idx', 'wiki_entries_category_idx',
  'uq_daily_checkins_user_date', 'uq_cr_logs_event', 'idx_comments_parent',
  'idx_comments_post_created', 'idx_profiles_user_key', 'idx_profiles_user_key_upper',
  'idx_profiles_username_lower'
];

const REQUIRED_POLICIES = [
  'checkins_select', 'checkins_insert', 'cr_logs_select_own', 'cr_logs_select_admin',
  'cr_logs_insert', 'review_cards_select_own', 'review_cards_insert_own',
  'review_cards_update_own', 'review_cards_delete_own', 'question_feedbacks_select',
  'question_feedbacks_insert', 'question_feedbacks_select_admin', 'feedbacks_select',
  'feedbacks_insert', 'feedbacks_select_admin', 'achievements_select', 'ebook_pdfs_select',
  'q_bounties_select_all', 'q_bounties_insert_own', 'q_bounty_answers_select_all',
  'study_tasks_own', 'focus_sessions_own', 'notes_own', 'schedules_own',
  'schedule_items_own', 'profiles_select_own', 'profiles_select_admin',
  'profiles_update_own', 'profiles_update_admin', 'profiles_insert_policy',
  'posts_select', 'posts_insert', 'posts_update', 'posts_delete',
  'comments_select', 'comments_insert', 'comments_delete', 'comments_delete_admin',
  'reports_insert', 'reports_select_own', 'reports_select_admin',
  'reports_update_admin', 'reports_delete_admin', 'class_memberships_select',
  'class_memberships_insert', 'class_memberships_update', 'class_memberships_delete',
  'ebook_upload_auth', 'ebook_update_auth', 'ebook_read_public', 'ebook_delete_auth',
  'question_images_read_public', 'question_images_upload_admin',
  'question_images_update_admin', 'question_images_delete_admin',
  'wiki_entries public read'
];

const REQUIRED_FUNCTIONS = [
  'migration_record', 'bioquest_create_policy', 'bioquest_is_admin', 'handle_new_user',
  'handle_email_verified', 'update_longest_streak', 'apply_cr_decay_and_adjust',
  'adjust_cr_on_feedback', 'apply_points_v2', 'resolve_login_email',
  'resolve_login_email_verified', 'community_comment_add', 'community_comment_delete',
  'admin_clear_community_posts', 'record_checkin', 'award_credit',
  'sync_practice_stats', 'get_public_leaderboard', 'get_points_leaderboard',
  'delete_my_account', 'admin_set_user_group', 'admin_delete_user'
];

const REQUIRED_TRIGGERS = [
  'on_auth_user_created', 'on_email_confirmed', 'on_feedback_created',
  'on_streak_updated', 'on_points_updated', 'on_cr_log_points_v2',
  'profile_protect', 'community_comments_parent_guard'
];

const EXCLUDED_SOURCES = [
  'community_clear_all_posts.sql',
  'fix_rls_for_upload.sql',
  'email_template.sql'
];

const errors = [];
const warnings = [];

function stripComments(sql) {
  return sql.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '');
}

function extractSignatures(rawSql) {
  const sql = stripComments(rawSql);
  const sigs = new Set();
  let m;
  const fnRe = /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?([a-z_][a-z0-9_]*)/gi;
  while ((m = fnRe.exec(sql)) !== null) sigs.add(`fn:${m[1].toLowerCase()}`);
  const tableRe = /CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+(?:public\.)?([a-z_][a-z0-9_]*)/gi;
  while ((m = tableRe.exec(sql)) !== null) sigs.add(`table:${m[1].toLowerCase()}`);
  const colRe = /ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+([a-z_][a-z0-9_]*)/gi;
  while ((m = colRe.exec(sql)) !== null) sigs.add(`col:${m[1].toLowerCase()}`);
  const policyRe = /CREATE\s+POLICY\s+"?([a-z_][a-z0-9_]*)"?/gi;
  while ((m = policyRe.exec(sql)) !== null) sigs.add(`policy:${m[1].toLowerCase()}`);
  return [...sigs];
}

function signatureToken(sig) {
  return sig.slice(sig.indexOf(':') + 1);
}

function containsIdentifier(text, ident) {
  return new RegExp(`\\b${ident}\\b`, 'i').test(text);
}

/**
 * 把注释、dollar-quoted 函数体/DO 块内容抹成空格，仅保留顶层 SQL 文本，
 * 用于解析顶层 CREATE TABLE 语句（DO 块内的动态 CREATE TABLE 不算冲突）。
 */
function blankNonTopLevel(sql) {
  let out = '';
  let i = 0;
  const n = sql.length;
  while (i < n) {
    const ch = sql[i];
    if (ch === '-' && sql[i + 1] === '-') {
      const end = sql.indexOf('\n', i);
      const stop = end === -1 ? n : end;
      out += ' '.repeat(stop - i);
      i = stop;
      continue;
    }
    if (ch === '/' && sql[i + 1] === '*') {
      const end = sql.indexOf('*/', i + 2);
      const stop = end === -1 ? n : end + 2;
      out += sql.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop;
      continue;
    }
    if (ch === '$') {
      const m = /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i));
      if (m) {
        const tag = m[0];
        const end = sql.indexOf(tag, i + tag.length);
        const stop = end === -1 ? n : end + tag.length;
        out += sql.slice(i, stop).replace(/[^\n]/g, ' ');
        i = stop;
        continue;
      }
    }
    if (ch === "'") {
      let j = i + 1;
      while (j < n) {
        if (sql[j] === "'") {
          if (sql[j + 1] === "'") {
            j += 2;
            continue;
          }
          j += 1;
          break;
        }
        j += 1;
      }
      out += sql.slice(i, j);
      i = j;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function lineOf(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text[i] === '\n') line += 1;
  }
  return line;
}

function normalizeTableDef(body, tail) {
  const merged = `${body} ${tail}`.replace(/\s+/g, ' ').trim().toLowerCase();
  return merged.replace(/\s*([(),])\s*/g, '$1');
}

function parseColumns(body) {
  const cols = new Map();
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    else if (ch === ',' && depth === 0) {
      parts.push(body.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(body.slice(start));

  const skip = new Set(['primary', 'unique', 'check', 'foreign', 'constraint', 'exclude']);
  for (const part of parts) {
    const normalized = part.replace(/\s+/g, ' ').trim().toLowerCase();
    if (!normalized) continue;
    const name = /^"?([a-z_][a-z0-9_]*)"?/.exec(normalized);
    if (!name || skip.has(name[1])) continue;
    cols.set(name[1], normalized);
  }
  return cols;
}

function checkTopLevelTables(baseline) {
  const cleaned = blankNonTopLevel(baseline);
  const tableRe = /CREATE\s+TABLE\s+(IF\s+NOT\s+EXISTS\s+)?(?:public\.)?("?[A-Za-z_][A-Za-z0-9_]*"?)\s*\(/gi;
  const seen = new Map();
  let match;
  let uniqueTables = 0;
  let consistentDuplicates = 0;
  let idempotentOverlaps = 0;

  while ((match = tableRe.exec(cleaned)) !== null) {
    const hasGuard = Boolean(match[1]);
    const name = match[2].replace(/"/g, '').toLowerCase();
    const open = cleaned.indexOf('(', match.index);
    let depth = 0;
    let j = open;
    for (; j < cleaned.length; j += 1) {
      if (cleaned[j] === '(') depth += 1;
      else if (cleaned[j] === ')') {
        depth -= 1;
        if (depth === 0) {
          j += 1;
          break;
        }
      }
    }
    const body = cleaned.slice(open + 1, j - 1);
    const semi = cleaned.indexOf(';', j);
    const tail = cleaned.slice(j, semi === -1 ? cleaned.length : semi);
    const norm = normalizeTableDef(body, tail);
    const cols = parseColumns(body);
    const line = lineOf(cleaned, match.index);

    if (!hasGuard) {
      errors.push(`顶层 CREATE TABLE ${name}（第 ${line} 行）缺少 IF NOT EXISTS，baseline 非幂等`);
    }

    if (seen.has(name)) {
      const first = seen.get(name);
      if (first.norm === norm) {
        consistentDuplicates += 1;
      } else if (hasGuard && first.hasGuard) {
        // 两个 CREATE TABLE IF NOT EXISTS 重叠（schema.sql / schema_safe / incremental_update）：
        // 首个定义生效，后续语句是幂等空操作，不构成运行时 schema 冲突；差异仅作提示。
        const onlyFirst = [...first.cols.keys()].filter((c) => !cols.has(c));
        const onlySecond = [...cols.keys()].filter((c) => !first.cols.has(c));
        const commonChanged = [...cols.keys()].filter(
          (c) => first.cols.has(c) && first.cols.get(c) !== cols.get(c)
        );
        idempotentOverlaps += 1;
        const diffs = [];
        if (onlyFirst.length) diffs.push(`仅首处有列 ${onlyFirst.join(', ')}`);
        if (onlySecond.length) diffs.push(`仅后处有列 ${onlySecond.join(', ')}`);
        if (commonChanged.length) diffs.push(`同名列定义不同 ${commonChanged.join(', ')}`);
        warnings.push(
          `表 ${name} 存在幂等重叠定义（第 ${first.line}/${line} 行，首个 CREATE TABLE IF NOT EXISTS 生效，后者跳过` +
          (diffs.length ? `；${diffs.join('；')}` : '') + '）'
        );
      } else {
        errors.push(
          `表 ${name} 存在冲突定义：第 ${first.line} 行与第 ${line} 行结构不一致`
        );
      }
    } else {
      seen.set(name, { norm, cols, line, hasGuard });
      uniqueTables += 1;
    }
  }

  return { uniqueTables, consistentDuplicates, idempotentOverlaps };
}

function main() {
  if (!fs.existsSync(BASELINE)) {
    console.error('[verify-baseline-sql] 失败：缺少 sql/baseline_latest.sql，请运行 node scripts/build-baseline-sql.js');
    process.exitCode = 1;
    return;
  }

  const baseline = fs.readFileSync(BASELINE, 'utf8');
  const sqlOnly = stripComments(baseline);
  const entries = listMigrationEntries();
  const sources = listSources(entries);
  const versions = [...new Set(entries.map((e) => e.version))].sort((a, b) => a - b);

  if (!baseline.trim()) {
    errors.push('sql/baseline_latest.sql 为空文件');
  }

  if (!/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+(?:public\.)?migration_log/i.test(baseline)) {
    errors.push('sql/baseline_latest.sql 缺少 migration_log 建表定义');
  }
  if (!/CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.migration_record/i.test(baseline)) {
    errors.push('sql/baseline_latest.sql 缺少 public.migration_record 函数定义');
  }

  const markers = [...baseline.matchAll(/^-- >>> SOURCE: sql\/([^\s]+)\s*$/gm)].map((m) => m[1]);
  if (markers.length !== sources.length) {
    errors.push(`源文件标记数量不符：期望 ${sources.length} 个，实际 ${markers.length} 个`);
  }
  for (let i = 0; i < Math.max(markers.length, sources.length); i += 1) {
    if (markers[i] !== sources[i]) {
      errors.push(
        `源文件顺序/内容不符：第 ${i + 1} 个期望 sql/${sources[i] || '（无）'}，` +
        `实际 sql/${markers[i] || '（缺失）'}`
      );
      break;
    }
  }

  for (const file of EXCLUDED_SOURCES) {
    if (baseline.includes(`-- >>> SOURCE: sql/${file}`)) {
      errors.push(`sql/baseline_latest.sql 不应包含已排除源文件 sql/${file}`);
    }
  }

  // 关键业务表（打卡 / 信用 / 错题复习 / 反馈 / 学习工具 / 百科 / 存储桶）
  let requiredObjectChecks = 0;
  for (const table of REQUIRED_TABLES) {
    requiredObjectChecks += 1;
    const re = new RegExp(`CREATE\\s+TABLE\\s+IF\\s+NOT\\s+EXISTS\\s+(?:public\\.)?${table}\\b`, 'i');
    if (!re.test(sqlOnly)) {
      errors.push(`sql/baseline_latest.sql 缺少关键表 ${table} 的 CREATE TABLE IF NOT EXISTS 定义`);
    }
  }
  for (const index of REQUIRED_INDEXES) {
    requiredObjectChecks += 1;
    const re = new RegExp(`CREATE\\s+(?:UNIQUE\\s+)?INDEX\\s+IF\\s+NOT\\s+EXISTS\\s+(?:public\\.)?${index}\\b`, 'i');
    if (!re.test(sqlOnly)) {
      errors.push(`sql/baseline_latest.sql 缺少关键索引 ${index}`);
    }
  }
  for (const policy of REQUIRED_POLICIES) {
    requiredObjectChecks += 1;
    if (!containsIdentifier(sqlOnly, policy)) {
      errors.push(`sql/baseline_latest.sql 缺少关键 RLS 策略 ${policy}`);
    }
  }
  for (const fn of REQUIRED_FUNCTIONS) {
    requiredObjectChecks += 1;
    const re = new RegExp(`FUNCTION\\s+(?:public\\.)?${fn}\\s*\\(`, 'i');
    if (!re.test(sqlOnly)) {
      errors.push(`sql/baseline_latest.sql 缺少关键函数 ${fn}`);
    }
  }
  for (const trigger of REQUIRED_TRIGGERS) {
    requiredObjectChecks += 1;
    const re = new RegExp(`CREATE\\s+TRIGGER\\s+${trigger}\\b`, 'i');
    if (!re.test(sqlOnly)) {
      errors.push(`sql/baseline_latest.sql 缺少关键触发器 ${trigger}`);
    }
  }

  let signatureChecks = 0;
  for (const file of sources) {
    const raw = fs.readFileSync(path.join(SQL_DIR, file), 'utf8');
    const sigs = extractSignatures(raw);
    if (sigs.length === 0) {
      warnings.push(`sql/${file} 未提取到标识性语句（仅校验源文件标记）`);
      continue;
    }
    for (const sig of sigs) {
      signatureChecks += 1;
      if (!containsIdentifier(baseline, signatureToken(sig))) {
        errors.push(`sql/baseline_latest.sql 缺少 ${file} 的标识符 ${sig}`);
      }
    }
  }

  let historicalCount = 0;
  let nativeRecordCount = 0;
  for (const version of versions) {
    const versionLiteral = `'migration_v${version}'`;
    if (!baseline.includes(versionLiteral)) {
      errors.push(`sql/baseline_latest.sql 缺少迁移版本记录 ${versionLiteral}`);
    }
    const recordRe = new RegExp(`migration_record\\s*\\(\\s*'migration_v${version}'`, 'i');
    if (version >= TRACKER_SINCE) {
      nativeRecordCount += 1;
      if (!recordRe.test(baseline)) {
        errors.push(`sql/baseline_latest.sql 缺少 v${version} 的 migration_record 调用`);
      }
    } else {
      historicalCount += 1;
      if (recordRe.test(stripComments(baseline))) {
        errors.push(`sql/baseline_latest.sql 中 v${version} 不应由 migration_record 记录（应走 footer 补记）`);
      }
    }
  }

  if (historicalCount > 0) {
    if (!/INSERT\s+INTO\s+public\.migration_log\s*\(version,\s*description\)\s+VALUES/i.test(baseline)) {
      errors.push('sql/baseline_latest.sql 缺少历史迁移版本补记（INSERT INTO public.migration_log）');
    }
    if (!/ON\s+CONFLICT\s*\(\s*version\s*\)\s*DO\s+NOTHING/i.test(baseline)) {
      errors.push('sql/baseline_latest.sql 历史版本补记缺少 ON CONFLICT (version) DO NOTHING');
    }
  }

  if (!/migration_record\s*\(\s*'baseline_latest'/i.test(baseline)) {
    errors.push("sql/baseline_latest.sql 末尾未调用 migration_record('baseline_latest', ...)");
  }

  const { uniqueTables, consistentDuplicates, idempotentOverlaps } = checkTopLevelTables(baseline);

  if (warnings.length) {
    console.warn('[verify-baseline-sql] 提示：');
    warnings.forEach((w) => console.warn('  - ' + w));
  }

  if (errors.length) {
    console.error('[verify-baseline-sql] 失败：');
    errors.forEach((e) => console.error('  - ' + e));
    process.exitCode = 1;
    return;
  }

  const lines = baseline.split('\n').length;
  const bytes = Buffer.byteLength(baseline, 'utf8');
  console.log('[verify-baseline-sql] 摘要：');
  console.log(`  - 文件：sql/baseline_latest.sql（${bytes} 字节，${lines} 行）`);
  console.log(
    `  - 源文件：${sources.length} 个（tracker/schema/schema_safe/storage/wiki + ` +
    `${entries.length} 个迁移文件 + incremental_update）`
  );
  console.log(`  - 迁移版本：${versions.length} 个（v${versions[0]}..v${versions[versions.length - 1]}）`);
  console.log(
    `  - 版本记录：v2-v${TRACKER_SINCE - 1} 补记 ${historicalCount} 条 + ` +
    `v${TRACKER_SINCE}+ 原迁移记录 ${nativeRecordCount} 条 + baseline_latest`
  );
  console.log(`  - 标识性语句：${signatureChecks} 条已核对`);
  console.log(
    `  - 关键对象：${REQUIRED_TABLES.length} 表 + ${REQUIRED_INDEXES.length} 索引 + ` +
    `${REQUIRED_POLICIES.length} 策略 + ${REQUIRED_FUNCTIONS.length} 函数 + ` +
    `${REQUIRED_TRIGGERS.length} 触发器（共 ${requiredObjectChecks} 项已核对）`
  );
  console.log(
    `  - 表定义：${uniqueTables} 个唯一表，${consistentDuplicates} 处幂等重复且一致，` +
    `${idempotentOverlaps} 处幂等重叠（后者 CREATE TABLE IF NOT EXISTS 跳过）`
  );
  console.log('[verify-baseline-sql] 通过：baseline_latest.sql 完整、幂等且与迁移源一致');
}

main();
