#!/usr/bin/env node
/**
 * TATABOX — 题库数据校验（Issue #189，CI 使用）
 *
 * 校验范围（纯静态、零依赖、不联网）：
 *   data/bank/<tag>.json      —— bioId → 题目对象（兼容产物，当前 581 题）
 *   data/index/<tag>.json     —— bioId → 轻量索引（兼容产物）
 *   data/questions/id-all.json —— id 大全（全库筛选索引）
 *
 * 硬错误（exit 1）：
 *   1. 必填字段缺失/空值：concept、question、explanation；
 *      答案载体缺失：subQuestions 与 options 至少一个非空数组
 *      （当前库中 281 题为 subQuestions 形态、300 题为 options+answer 形态）。
 *   2. bioId 重复：跨 data/bank/*.json 全局去重。
 *   3. bioId 编号格式：M{1-4}-{主题序号}-{8~16位小写 hex}（内容寻址）
 *      或 DL-{学科2~3位大写}-[S]{序号}（每日联赛旧库）。两种形态见
 *      docs/题库规范-编号规范-题目质量规范.md §2.1 与 data/bank/daily_league_*.json。
 *   4. source_year（若存在）：4 位整数且落在 1950..当前年+1；null 视为缺省。
 *   5. source（若存在，仅顶层字段）：必须是 league｜gaokao｜mock。
 *
 * 警告（不计入 exit code）：
 *   - index / id-all 与 bank 的 id 交叉不一致、id-all 元数据字段缺失、_meta.total 口径不符。
 *     这类一致性已由 scripts/verify-bio-shards.js 作硬门禁，本脚本只做提示，避免双门禁
 *     对同一件事给出不同结论（新增题库分片但未重跑生成器时先看到警告而不是红）。
 *
 * 用法：
 *   node scripts/validate-bank.js               # 人类可读报告
 *   node scripts/validate-bank.js --json        # 机器可读（stdout 只有 JSON）
 *   node scripts/validate-bank.js --warn-only   # 只报告不非零退出（排查用）
 *
 * 退出码：0 通过（或 --warn-only）；1 存在硬错误。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const BANK_DIR = path.join(DATA_DIR, 'bank');
const INDEX_DIR = path.join(DATA_DIR, 'index');
const ID_ALL_FILE = path.join(DATA_DIR, 'questions', 'id-all.json');

const argv = process.argv.slice(2);
const JSON_OUT = argv.includes('--json');
const WARN_ONLY = argv.includes('--warn-only');

const CURRENT_YEAR = new Date().getFullYear();
const MIN_YEAR = 1950;
const MAX_YEAR = CURRENT_YEAR + 1;

/* bioID 两种合法形态：
   ① M{模块1-4}-{主题序号}-{8~16位小写 hex}：v1.1 内容寻址（sha256 前 8 位），
      兼容 #150 时期的 12 位；序号历史上为 2 位，放宽到 2~3 位避免新增主题误报。
   ② DL-{学科缩写}-[S]{序号}：每日联赛旧库（如 DL-AN-01、DL-AN-S01），
      与 ① 并存于 data/bank/，不参与 id-all 索引。 */
const BIO_ID_PATTERNS = [/^M[1-4]-\d{2,3}-[0-9a-f]{8,16}$/, /^DL-[A-Z]{2,3}-S?\d{2,3}$/];

/* source 顶层字段枚举（题目出处口径）。注意：题目内 image.source 是配图出处
   （当前取值 exam｜paper，见 data/bank/* 的 image 对象），与本题枚举无关，
   故校验只读顶层 q.source，不递归进 image —— 否则 66 条配图会被全部误报。 */
const SOURCE_ENUM = ['league', 'gaokao', 'mock'];

/* 顶层必填文本字段：当前 581 题全部具备（concept/question/explanation），
   解析文本统一放 explanation（逐项 A【对】/B【错】… 覆盖 A–D），
   故不要求解析内嵌 subQuestions。 */
const REQUIRED_TEXT_FIELDS = ['concept', 'question', 'explanation'];

/* 豁免清单：{ id, rule, reason }。仅用于「历史上确实无法立即修」的个例，
   新增豁免必须在 reason 写清原因与后续计划，不要为了变绿而堆白名单。
   rule 取值：'bioId-format' 或 'required:<字段名>'。当前为空。 */
const EXEMPT = [];

const problems = [];

function add(level, file, where, field, reason) {
  problems.push({ level, file, where, field, reason });
}

function isExempt(id, rule) {
  return EXEMPT.some((e) => e && e.id === id && e.rule === rule);
}

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

function listJsonFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort();
}

function readJson(abs) {
  return JSON.parse(fs.readFileSync(abs, 'utf8'));
}

const stats = {
  bankFiles: 0,
  indexFiles: 0,
  questions: 0,
  idAll: 0,
  families: { module: 0, dailyLeague: 0 },
  shapes: { subQuestions: 0, options: 0 }
};

/* ── 1. data/bank：题面内容 + 编号 + 全局去重 ── */

const bankIds = new Map(); // bioId → 首个出现的文件
const moduleIdSet = new Set();
const indexIdSet = new Set();

for (const name of listJsonFiles(BANK_DIR)) {
  stats.bankFiles++;
  const file = 'data/bank/' + name;
  let data;
  try {
    data = readJson(path.join(BANK_DIR, name));
  } catch (e) {
    add('error', file, '-', 'JSON', '解析失败：' + e.message);
    continue;
  }
  if (!isPlainObject(data)) {
    add('error', file, '-', 'top-level', '顶层必须是「bioId → 题目对象」的映射');
    continue;
  }
  const ids = Object.keys(data);
  if (!ids.length) {
    add('warn', file, '-', 'top-level', '文件中没有任何题目');
    continue;
  }

  for (const id of ids) {
    const q = data[id];
    stats.questions++;

    // bioId 编号格式
    if (!BIO_ID_PATTERNS.some((re) => re.test(id)) && !isExempt(id, 'bioId-format')) {
      add(
        'error',
        file,
        id,
        'bioId',
        '编号格式非法（应为 M{1-4}-{序号}-{8~16位hex} 或 DL-{学科}-{序号}）'
      );
    }
    if (/^M[1-4]-/.test(id)) {
      stats.families.module++;
      moduleIdSet.add(id);
    } else if (/^DL-/.test(id)) {
      stats.families.dailyLeague++;
    }

    // 跨文件全局去重
    if (bankIds.has(id)) {
      add('error', file, id, 'bioId', '重复（首次出现于 ' + bankIds.get(id) + '）');
    } else {
      bankIds.set(id, file);
    }

    if (!isPlainObject(q)) {
      add('error', file, id, 'value', '题目必须是对象');
      continue;
    }

    // 必填文本字段
    for (const field of REQUIRED_TEXT_FIELDS) {
      if (!isNonEmptyString(q[field]) && !isExempt(id, 'required:' + field)) {
        add('error', file, id, field, '必填字段缺失或不是非空字符串');
      }
    }

    // 答案载体：subQuestions（判断型）或 options（单选/多选型）
    const hasSubQuestions = Array.isArray(q.subQuestions) && q.subQuestions.length > 0;
    const hasOptions = Array.isArray(q.options)
      ? q.options.length > 0
      : !!(q.options && typeof q.options === 'object' && Object.keys(q.options).length > 0);
    if (hasSubQuestions) stats.shapes.subQuestions++;
    else if (hasOptions) stats.shapes.options++;
    if (!hasSubQuestions && !hasOptions) {
      add('error', file, id, 'subQuestions/options', '缺少答案载体（subQuestions 或 options 至少一个非空）');
    }

    // 单选/多选：answer 必须落在 options 的键内（多选为字母数组）
    const qType = String(q.type || '').toLowerCase();
    if (hasOptions && (qType === 'single' || qType === 'multiple')) {
      const keys = Array.isArray(q.options)
        ? q.options.map((_, i) => String.fromCharCode(65 + i))
        : Object.keys(q.options).map((k) => String(k).toUpperCase());
      const badAnswer = (val) => !keys.includes(String(val).trim().toUpperCase());
      if (qType === 'single') {
        if (typeof q.answer !== 'string' || badAnswer(q.answer)) {
          add('error', file, id, 'answer', '单选题 answer 必须是 options 中的字母，实际为 ' + JSON.stringify(q.answer));
        }
      } else if (!Array.isArray(q.answer) || q.answer.length === 0 || q.answer.some(badAnswer)) {
        add('error', file, id, 'answer', '多选题 answer 必须是 options 键的非空数组，实际为 ' + JSON.stringify(q.answer));
      }
    }

    // 年份口径（source_year；null 视为未填）
    if (q.source_year !== undefined && q.source_year !== null) {
      const y = q.source_year;
      if (typeof y !== 'number' || !Number.isInteger(y) || String(y).length !== 4) {
        add('error', file, id, 'source_year', '必须是 4 位整数年份，实际为 ' + JSON.stringify(y));
      } else if (y < MIN_YEAR || y > MAX_YEAR) {
        add('error', file, id, 'source_year', '超出合理区间 ' + MIN_YEAR + '..' + MAX_YEAR + '，实际为 ' + y);
      }
    }

    // 出处口径（顶层 source；image.source 不在此列）
    if (q.source !== undefined && q.source !== null && SOURCE_ENUM.indexOf(q.source) === -1) {
      add(
        'error',
        file,
        id,
        'source',
        '取值必须是 ' + SOURCE_ENUM.join('|') + '，实际为 ' + JSON.stringify(q.source)
      );
    }
  }
}

/* ── 2. data/index：轻量索引结构 + 与 bank 的交叉一致性（仅警告） ── */

for (const name of listJsonFiles(INDEX_DIR)) {
  stats.indexFiles++;
  const file = 'data/index/' + name;
  let data;
  try {
    data = readJson(path.join(INDEX_DIR, name));
  } catch (e) {
    add('error', file, '-', 'JSON', '解析失败：' + e.message);
    continue;
  }
  if (!isPlainObject(data)) {
    add('error', file, '-', 'top-level', '顶层必须是「bioId → 索引」的映射');
    continue;
  }
  for (const [id, meta] of Object.entries(data)) {
    if (!isPlainObject(meta)) {
      add('error', file, id, 'value', '索引项必须是对象');
      continue;
    }
    indexIdSet.add(id);
    if (!Array.isArray(meta.tags) || meta.tags.length === 0) {
      add('warn', file, id, 'tags', '索引缺少非空 tags 数组（前端按 tag 分片筛选依赖它）');
    }
    if (!bankIds.has(id)) {
      add('warn', file, id, 'bioId', '索引中的题在 data/bank/ 中不存在');
    }
  }
}

// 反向：M 格式题必须在 index 中可查（每日联赛 DL 题不入 index，属预期）
for (const id of moduleIdSet) {
  if (!indexIdSet.has(id)) add('warn', 'data/index/', id, 'bioId', 'data/bank 中的题在 data/index 中缺失');
}

/* ── 3. data/questions/id-all.json ── */

if (!fs.existsSync(ID_ALL_FILE)) {
  add('warn', 'data/questions/', 'id-all.json', 'file', '文件不存在，跳过 id 大全校验');
} else {
  let data;
  try {
    data = readJson(ID_ALL_FILE);
  } catch (e) {
    add('error', 'data/questions/id-all.json', '-', 'JSON', '解析失败：' + e.message);
    data = null;
  }
  if (data && !isPlainObject(data)) {
    add('error', 'data/questions/id-all.json', '-', 'top-level', '顶层必须是对象');
  } else if (data) {
    const all = data.questions;
    if (!isPlainObject(all)) {
      add('error', 'data/questions/id-all.json', '-', 'questions', '缺少 questions 映射');
    } else {
      const ids = Object.keys(all);
      stats.idAll = ids.length;
      const declared = data._meta && data._meta.total;
      if (typeof declared === 'number' && declared !== ids.length) {
        add(
          'warn',
          'data/questions/id-all.json',
          '_meta.total',
          'total',
          '声明 ' + declared + ' 与实际问题数 ' + ids.length + ' 不一致'
        );
      }
      for (const id of ids) {
        if (!BIO_ID_PATTERNS.some((re) => re.test(id))) {
          add('error', 'data/questions/id-all.json', id, 'bioId', '编号格式非法');
        }
        const meta = all[id];
        if (!isPlainObject(meta)) {
          add('error', 'data/questions/id-all.json', id, 'value', '索引项必须是对象');
          continue;
        }
        for (const field of ['tag', 'difficulty', 'target', 'concept', 'type']) {
          if (!isNonEmptyString(meta[field])) {
            add('warn', 'data/questions/id-all.json', id, field, '索引字段缺失或为空');
          }
        }
        if (!bankIds.has(id)) {
          add('warn', 'data/questions/id-all.json', id, 'bioId', '该题在 data/bank/ 中不存在');
        }
      }
    }
  }
}

/* ── 4. 报告 ── */

const errors = problems.filter((p) => p.level === 'error');
const warnings = problems.filter((p) => p.level === 'warn');

function line(p) {
  return p.file + ':' + p.where + ' ' + p.field + ' ' + p.reason;
}

if (JSON_OUT) {
  const payload = {
    ok: errors.length === 0,
    stats,
    errors: errors.map((p) => ({ file: p.file, id: p.where, field: p.field, message: p.reason })),
    warnings: warnings.map((p) => ({ file: p.file, id: p.where, field: p.field, message: p.reason }))
  };
  process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
} else {
  for (const p of errors) console.error('[ERROR] ' + line(p));
  for (const p of warnings) console.warn('[WARN]  ' + line(p));

  console.log(
    '[validate-bank] 文件：data/bank ' +
      stats.bankFiles +
      ' 个 / data/index ' +
      stats.indexFiles +
      ' 个 / id-all.json ' +
      (stats.idAll ? '1 个' : '无')
  );
  console.log(
    '[validate-bank] 题量：合计 ' +
      stats.questions +
      ' 题（M 格式 ' +
      stats.families.module +
      ' / 每日联赛 ' +
      stats.families.dailyLeague +
      '；subQuestions ' +
      stats.shapes.subQuestions +
      ' / options ' +
      stats.shapes.options +
      '），id-all ' +
      stats.idAll +
      ' 条'
  );
  console.log('[validate-bank] 错误 ' + errors.length + ' 项，警告 ' + warnings.length + ' 项');
}

if (errors.length && !WARN_ONLY) {
  if (!JSON_OUT) console.error('[validate-bank] 校验失败');
  process.exit(1);
}
if (!JSON_OUT) console.log('[validate-bank] 通过' + (WARN_ONLY ? '（--warn-only，忽略错误数）' : ''));
process.exit(0);
