#!/usr/bin/env node
/**
 * TATABOX — 联赛真题脏文本清洗与题干校勘（P1-6）
 * ============================================================
 * 审计并清洗 resource/all.json 的 questions：
 *   1. 全角下划线「＿」与 2 个以上连续下划线统一为 ____（填空渲染统一）；
 *   2. 疑似 OCR/排版错字「合于」（应为「合子」）按上下文校正，合法词
 *      「结合于 / 适合于 / 符合于」等保持原样；
 *   3. 规范化题干（trim + 空白折叠）完全相同的题组做人工可复核裁定：
 *      同题复现（题型与正确答案语义一致）保留更完整的一条为 canonical，
 *      其余写 alias_of（不删除题目、不改题量）；同题干但设问/选项不同的
 *      题目仅记录为 stem_collision，不误标 alias_of；
 *   4. 每题补充 source_ref（优先 paper.page / image.page + paper.question_no）；
 *   5. 所有文本修改写入 proofread_note（非静默）并同步记录到
 *      data/corrections.json（id/字段/原值/新值/类型/日期）。
 *
 * 用法：
 *   node scripts/clean-question-text.js            # 清洗并写入 all.json / corrections.json
 *   node scripts/clean-question-text.js --check    # 只校验，不写入；有问题 exit 1
 *   node scripts/clean-question-text.js --audit    # 只输出审计统计，不写入
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const ALL_PATH = path.join(ROOT, 'resource', 'all.json');
const COUNT_PATH = path.join(ROOT, 'resource', 'count.json');
const CORRECTIONS_PATH = path.join(ROOT, 'data', 'corrections.json');

const BLANK = '____';
const TEXT_CORRECTION_TYPES = ['underline_fullwidth', 'underline_run', 'ocr_typo_heyu'];
const DUPLICATE_SIMILARITY_THRESHOLD = 0.8;

function today() {
  return new Date().toISOString().slice(0, 10);
}

/* ============================================================
 * 基础规范化
 * ============================================================ */

/** 规范化题干：空白折叠 + trim（重复题干判定口径） */
function normalizeStem(text) {
  return String(text == null ? '' : text).replace(/[\s\u3000]+/g, ' ').trim();
}

/**
 * 填空符规范化：
 *   - 全角「＿」（含连续全角）→ ____
 *   - 2 个以上连续半角下划线 → ____
 *   - preserveGenotype=true 时（解析/基因型上下文）跳过紧邻拉丁字母的
 *     连续下划线（如 ww__、W_Y_ 中的基因型占位），避免误改原意
 */
function normalizeBlanks(text, options) {
  const opts = options || {};
  let out = String(text == null ? '' : text).replace(/＿+/g, BLANK);
  if (opts.preserveGenotype) {
    out = out.replace(/([A-Za-z])?(_{2,})/g, function (m, pre, run) {
      return pre ? pre + run : BLANK;
    });
  } else {
    out = out.replace(/_{2,}/g, BLANK);
  }
  return out;
}

/* ============================================================
 * 「合于」→「合子」上下文校勘
 * ============================================================ */

/** 与「合」构成合法复合词的常见前字：结合于 / 适合于 / 符合于 / 迎合于 等 */
const HEYU_LEGIT_PREFIX = new Set(
  '结适符迎契聚复综混融联粘附固凝贴偶耦汇组配吻巧凑愈撮揉拌苟'.split('')
);

/** 解析中引用原卷误排的自指说明（如 '合于'系'合子'排版之误） */
const HEYU_META_TEST_RE = /[''‘’"“”]合于[''‘’"“”]\s*系\s*[''‘’"“”]合子[''‘’"“”]\s*排版之误/;
const HEYU_META_GLOBAL_RE = /[''‘’"“”]合于[''‘’"“”]\s*系\s*[''‘’"“”]合子[''‘’"“”]\s*排版之误/g;
const HEYU_META_REPLACEMENT = '原卷将「合子」误排为形近字（已校正）';

function isLegitHeYuAt(text, idx) {
  const prev = idx > 0 ? text.charAt(idx - 1) : '';
  return HEYU_LEGIT_PREFIX.has(prev);
}

/**
 * 找出文本中疑似误排的「合于」（排除结合于/适合于等合法词）。
 * 返回 [{index, before, after, context}]；自指校勘说明也会被标出，
 * 由 fixHeYuMisprints 先按固定句式改写。
 */
function findHeYuMisprints(text) {
  const s = String(text == null ? '' : text);
  const hits = [];
  let idx = s.indexOf('合于');
  while (idx >= 0) {
    if (!isLegitHeYuAt(s, idx)) {
      hits.push({
        index: idx,
        before: '合于',
        after: '合子',
        context: s.slice(Math.max(0, idx - 12), idx + 14)
      });
    }
    idx = s.indexOf('合于', idx + 2);
  }
  return hits;
}

/**
 * 上下文校勘「合于」：
 *   - 先把自指说明「'合于'系'合子'排版之误」改写为规范校勘表述；
 *   - 再把非合法复合词中的「合于」改为「合子」。
 */
function fixHeYuMisprints(text) {
  const original = String(text == null ? '' : text);
  let out = original;
  let metaReplaced = false;
  if (HEYU_META_TEST_RE.test(out)) {
    out = out.replace(HEYU_META_GLOBAL_RE, HEYU_META_REPLACEMENT);
    metaReplaced = true;
  }
  const replacements = [];
  let result = '';
  let cursor = 0;
  let idx = out.indexOf('合于');
  while (idx >= 0) {
    if (!isLegitHeYuAt(out, idx)) {
      result += out.slice(cursor, idx) + '合子';
      replacements.push({
        index: idx,
        context: out.slice(Math.max(0, idx - 12), idx + 14)
      });
      cursor = idx + 2;
    }
    idx = out.indexOf('合于', idx + 2);
  }
  result += out.slice(cursor);
  return {
    text: result,
    replacements: replacements,
    metaReplaced: metaReplaced,
    changed: result !== original
  };
}

/* ============================================================
 * source_ref 推导
 * ============================================================ */

/** 从 paper.question_no / paper.page / image.page 推导来源题号标注 */
function deriveSourceRef(q) {
  if (!q || typeof q !== 'object') return '';
  const paper = q.paper && typeof q.paper === 'object' ? q.paper : {};
  let qno = paper.question_no;
  if (qno == null || qno === '') {
    const m = String(q.source || '').match(/第\s*(\d+)\s*题/);
    if (m) qno = m[1];
  }
  if (qno == null || qno === '') return '';
  const pages = [paper.page, q.image && q.image.page];
  if (Array.isArray(q.subQuestions)) {
    q.subQuestions.forEach((sq) => {
      if (sq && sq.image && sq.image.page != null) pages.push(sq.image.page);
    });
  }
  let page = null;
  for (let i = 0; i < pages.length; i++) {
    if (pages[i] != null && pages[i] !== '') { page = pages[i]; break; }
  }
  return page != null
    ? '原卷第 ' + page + ' 页 · 第 ' + qno + ' 题'
    : '原卷第 ' + qno + ' 题';
}

/* ============================================================
 * 文本字段处理与校勘注
 * ============================================================ */

function cleanNotePart(text) {
  return String(text == null ? '' : text).trim().replace(/[。]+$/, '');
}

function splitNotes(text) {
  const raw = String(text == null ? '' : text).trim();
  if (!raw) return [];
  const parts = [];
  raw.split(/[；;\n]+/).forEach((part) => {
    const cleaned = cleanNotePart(part);
    if (cleaned && parts.indexOf(cleaned) < 0) parts.push(cleaned);
  });
  return parts;
}

function normalizeProofreadNote(text) {
  const parts = splitNotes(text);
  return parts.length ? parts.join('；') + '。' : '';
}

function appendNote(existing, note) {
  const parts = splitNotes(existing);
  const add = cleanNotePart(note);
  if (add && parts.indexOf(add) < 0) parts.push(add);
  return parts.length ? parts.join('；') + '。' : '';
}

function eachContentField(q, cb) {
  if (!q || typeof q !== 'object') return;
  cb('question', q.question);
  if (q.options && typeof q.options === 'object') {
    Object.keys(q.options).forEach((k) => cb('options.' + k, q.options[k]));
  }
  if (Array.isArray(q.subQuestions)) {
    q.subQuestions.forEach((sq, idx) => {
      if (sq && typeof sq === 'object') cb('subQuestions[' + idx + '].text', sq.text);
    });
  }
  cb('explanation', q.explanation);
  cb('answer_key', q.answer_key);
}

function scanRuns(text, cb) {
  const s = String(text == null ? '' : text);
  const re = /_{2,}/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    cb(m[0], m.index, s);
  }
}

function cleanQuestionText(q, date, corrections) {
  const notes = [];
  const originalNote = typeof q.proofread_note === 'string' ? q.proofread_note : '';
  let noteBuffer = normalizeProofreadNote(originalNote);

  function record(field, before, after, type, note, extra) {
    if (before === after) return false;
    const rec = {
      id: q.id,
      field: field,
      before: before,
      after: after,
      type: type,
      date: date
    };
    if (note) rec.note = note;
    if (extra) Object.assign(rec, extra);
    corrections.push(rec);
    return true;
  }

  function processBlanks(field, before, preserveGenotype) {
    let cur = String(before == null ? '' : before);
    if (cur.indexOf('＿') >= 0) {
      const next = cur.replace(/＿+/g, BLANK);
      if (next !== cur) {
        const note = '校勘注：原卷此处为全角填空符，已统一为 ____（不改原意）。';
        record(field, cur, next, 'underline_fullwidth', note);
        cur = next;
        notes.push(note);
      }
    }
    const nextRun = preserveGenotype
      ? cur.replace(/([A-Za-z])?(_{2,})/g, function (m, pre, run) {
        return pre ? pre + run : BLANK;
      })
      : cur.replace(/_{2,}/g, BLANK);
    if (nextRun !== cur) {
      const note = '校勘注：原卷此处连续下划线填空符已统一为 ____（不改原意）。';
      record(field, cur, nextRun, 'underline_run', note);
      cur = nextRun;
      notes.push(note);
    }
    return cur;
  }

  function processHeYu(field, before) {
    const src = String(before == null ? '' : before);
    const res = fixHeYuMisprints(src);
    if (!res.changed) return src;
    let note;
    if (res.replacements.length > 0) {
      note = '校勘注：原卷此处疑为「合子」（形近/OCR 误排），已据上下文校正为「合子」。';
    } else {
      note = '校勘注：解析中引用原卷误排「合子」的说明已改为规范校勘表述。';
    }
    record(field, src, res.text, 'ocr_typo_heyu', note, {
      replacements: res.replacements.length,
      meta_replaced: res.metaReplaced
    });
    notes.push(note);
    return res.text;
  }

  // 题干
  let qv = q.question == null ? '' : String(q.question);
  qv = processBlanks('question', qv, false);
  qv = processHeYu('question', qv);
  q.question = qv;

  // 单选项
  if (q.options && typeof q.options === 'object') {
    Object.keys(q.options).forEach((k) => {
      let ov = q.options[k] == null ? '' : String(q.options[k]);
      ov = processBlanks('options.' + k, ov, false);
      ov = processHeYu('options.' + k, ov);
      q.options[k] = ov;
    });
  }

  // 子题（multiple / mtf）
  if (Array.isArray(q.subQuestions)) {
    q.subQuestions.forEach((sq, idx) => {
      if (!sq || typeof sq !== 'object') return;
      const field = 'subQuestions[' + idx + '].text';
      let sv = sq.text == null ? '' : String(sq.text);
      sv = processBlanks(field, sv, false);
      sv = processHeYu(field, sv);
      sq.text = sv;
    });
  }

  // 解析：保留基因型占位（ww__），只统一填空符
  if (q.explanation != null) {
    let ev = String(q.explanation);
    ev = processBlanks('explanation', ev, true);
    ev = processHeYu('explanation', ev);
    q.explanation = ev;
  }

  // 答案键：仅检查/校正「合于」错字，不动答案语义
  if (q.answer_key != null) {
    let av = String(q.answer_key);
    av = processHeYu('answer_key', av);
    q.answer_key = av;
  }

  notes.forEach((note) => { noteBuffer = appendNote(noteBuffer, note); });
  if (noteBuffer && noteBuffer !== originalNote) q.proofread_note = noteBuffer;
}

/* ============================================================
 * 重复题干裁定
 * ============================================================ */

function normalizeAnswerText(text) {
  return String(text == null ? '' : text)
    .replace(/[\s\u3000]+/g, '')
    .replace(/[，,。.；;：:、（）()"'“”‘’—\-_/]/g, '')
    .trim();
}

function correctAnswerTexts(q) {
  if (!q || typeof q !== 'object') return [];
  if (q.type === 'single') {
    const ans = String(q.answer == null ? '' : q.answer);
    const opts = q.options && typeof q.options === 'object' ? q.options : {};
    const out = [];
    for (let i = 0; i < ans.length; i++) {
      const ch = ans.charAt(i);
      if (opts[ch] != null) out.push(normalizeAnswerText(opts[ch]));
    }
    return out.filter(Boolean).sort();
  }
  const out = [];
  if (Array.isArray(q.subQuestions)) {
    q.subQuestions.forEach((sq) => {
      if (sq && sq.answer === true) out.push(normalizeAnswerText(sq.text));
    });
  }
  return out.filter(Boolean).sort();
}

function bigramSimilarity(a, b) {
  const A = String(a == null ? '' : a);
  const B = String(b == null ? '' : b);
  if (!A || !B) return 0;
  if (A === B) return 1;
  if (A.length < 2 || B.length < 2) return 0;
  const ma = new Map();
  const mb = new Map();
  for (let i = 0; i < A.length - 1; i++) {
    const g = A.slice(i, i + 2);
    ma.set(g, (ma.get(g) || 0) + 1);
  }
  for (let i = 0; i < B.length - 1; i++) {
    const g = B.slice(i, i + 2);
    mb.set(g, (mb.get(g) || 0) + 1);
  }
  let inter = 0;
  let total = 0;
  ma.forEach((c, g) => {
    inter += Math.min(c, mb.get(g) || 0);
    total += c;
  });
  mb.forEach((c) => { total += c; });
  return total > 0 ? (2 * inter) / total : 0;
}

function areLikelyDuplicates(a, b) {
  if (!a || !b || a.id === b.id) return false;
  if (a.type !== b.type) return false;
  if (String(a.stemGroup || '') !== String(b.stemGroup || '')) return false;
  if (normalizeStem(a.question) !== normalizeStem(b.question)) return false;
  const ca = correctAnswerTexts(a).join('|');
  const cb = correctAnswerTexts(b).join('|');
  if (!ca || !cb) return false;
  return bigramSimilarity(ca, cb) >= DUPLICATE_SIMILARITY_THRESHOLD;
}

function clusterMembers(members) {
  const parent = members.map((_, i) => i);
  function find(i) {
    if (parent[i] !== i) parent[i] = find(parent[i]);
    return parent[i];
  }
  function union(i, j) {
    const a = find(i);
    const b = find(j);
    if (a !== b) parent[b] = a;
  }
  for (let i = 0; i < members.length; i++) {
    for (let j = i + 1; j < members.length; j++) {
      if (areLikelyDuplicates(members[i], members[j])) union(i, j);
    }
  }
  const buckets = new Map();
  members.forEach((m, i) => {
    const r = find(i);
    if (!buckets.has(r)) buckets.set(r, []);
    buckets.get(r).push(m);
  });
  return Array.from(buckets.values());
}

function completenessScore(q) {
  let score = String(q.question || '').length + String(q.explanation || '').length + String(q.source || '').length;
  if (q.options && typeof q.options === 'object') {
    Object.keys(q.options).forEach((k) => { score += String(q.options[k] || '').length; });
  }
  if (Array.isArray(q.subQuestions)) {
    q.subQuestions.forEach((sq) => { score += String((sq && sq.text) || '').length; });
  }
  return score;
}

function pickCanonical(members) {
  return members.slice().sort((a, b) =>
    completenessScore(b) - completenessScore(a) ||
    (Number(a.year) || 0) - (Number(b.year) || 0) ||
    (Number(a.paper && a.paper.question_no) || 0) - (Number(b.paper && b.paper.question_no) || 0) ||
    String(a.id).localeCompare(String(b.id))
  )[0];
}

function hashText(text) {
  return crypto.createHash('sha1').update(String(text)).digest('hex').slice(0, 12);
}

/**
 * 按规范化题干分组并裁定：
 *   - 同题复现（同题型、同 stemGroup、正确答案语义相似度 ≥ 阈值）→ duplicate 组，alias；
 *   - 同题干但题型/选项/设问不同 → stem_collision 组，distinct_no_alias。
 */
function analyzeStemGroups(questions, date) {
  const qs = Array.isArray(questions) ? questions : [];
  const map = new Map();
  qs.forEach((q) => {
    if (!q || typeof q !== 'object') return;
    const key = normalizeStem(q.question);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(q);
  });

  const duplicateGroups = [];
  const distinctGroups = [];
  const expectedAliases = new Map();
  const expectedCanonical = new Set();
  const stamp = date || null;

  map.forEach((members, stem) => {
    if (members.length < 2) return;
    const clusters = clusterMembers(members);
    const hasDuplicateCluster = clusters.some((c) => c.length >= 2);

    clusters.forEach((cluster) => {
      if (cluster.length >= 2) {
        const canonical = pickCanonical(cluster);
        const others = cluster.filter((m) => m.id !== canonical.id);
        const ids = cluster.map((m) => m.id);
        const groupId = 'DG-' + hashText(stem + '|' + ids.slice().sort().join(','));
        duplicateGroups.push({
          group_id: groupId,
          stem: stem,
          decision: 'alias',
          kind: 'duplicate',
          canonical_id: canonical.id,
          member_ids: ids,
          aliased_ids: others.map((m) => m.id),
          canonical_source_ref: canonical.source_ref || deriveSourceRef(canonical),
          reason: '规范化题干完全相同且题型/正确答案语义一致（同题跨年复现），保留内容更完整的一条为 canonical，其余设置 alias_of（不删除题目、不改题量）',
          date: stamp
        });
        expectedCanonical.add(canonical.id);
        others.forEach((m) => expectedAliases.set(m.id, canonical.id));
      }
    });

    const singletons = clusters.filter((c) => c.length === 1).map((c) => c[0]);
    if (singletons.length > 0 && (singletons.length >= 2 || hasDuplicateCluster)) {
      const ids = singletons.map((m) => m.id);
      distinctGroups.push({
        group_id: 'DG-' + hashText(stem + '|distinct|' + ids.slice().sort().join(',')),
        stem: stem,
        decision: 'distinct_no_alias',
        kind: 'same_stem_distinct',
        canonical_id: null,
        member_ids: ids,
        aliased_ids: [],
        canonical_source_ref: null,
        reason: '规范化题干相同，但题型/选项/设问或正确答案不同（含材料题共用题干、通用设问），属不同题目，不做 alias_of',
        date: stamp
      });
    }
  });

  return {
    duplicateGroups: duplicateGroups,
    distinctGroups: distinctGroups,
    expectedAliases: expectedAliases,
    expectedCanonical: expectedCanonical
  };
}

function sortGroupsByQuestionOrder(groups, questions) {
  const index = new Map();
  questions.forEach((q, i) => { index.set(q.id, i); });
  function firstIndex(g) {
    let min = Number.MAX_SAFE_INTEGER;
    g.member_ids.forEach((id) => {
      if (index.has(id) && index.get(id) < min) min = index.get(id);
    });
    return min;
  }
  return groups.slice().sort((a, b) => firstIndex(a) - firstIndex(b));
}

/* ============================================================
 * 主清洗函数（可复用 / 纯函数：不修改入参）
 * ============================================================ */

function digestAnswers(questions) {
  const payload = (Array.isArray(questions) ? questions : []).map((q) => ({
    id: q && q.id,
    answer: q && q.answer != null ? q.answer : null,
    answer_key: q && q.answer_key != null ? q.answer_key : null
  })).sort((a, b) => String(a.id).localeCompare(String(b.id)));
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function computeSummary(questions, corrections, groups, audit) {
  const textTypes = new Set(TEXT_CORRECTION_TYPES);
  const textCorrections = corrections.filter((c) => textTypes.has(c.type));
  const modifiedIds = new Set(textCorrections.map((c) => c.id));
  const aliasCorrections = corrections.filter((c) => c.type === 'duplicate_alias');
  const byType = {};
  corrections.forEach((c) => {
    byType[c.type] = (byType[c.type] || 0) + 1;
  });
  const heyuCorrections = textCorrections.filter((c) => c.type === 'ocr_typo_heyu');
  return {
    questions_total: questions.length,
    questions_modified_text: modifiedIds.size,
    questions_with_proofread_note: questions.filter((q) => q && q.proofread_note).length,
    corrections_total: corrections.length,
    corrections_by_type: byType,
    underline_fullwidth_questions: new Set(textCorrections.filter((c) => c.type === 'underline_fullwidth').map((c) => c.id)).size,
    underline_run_questions: new Set(textCorrections.filter((c) => c.type === 'underline_run').map((c) => c.id)).size,
    heyu_corrected_questions: new Set(heyuCorrections.map((c) => c.id)).size,
    heyu_corrected_occurrences: heyuCorrections.reduce((n, c) => n + (Number(c.replacements) || 0) + (c.meta_replaced ? 1 : 0), 0),
    duplicate_alias_groups: groups.filter((g) => g.decision === 'alias').length,
    alias_questions: aliasCorrections.length,
    same_stem_distinct_groups: groups.filter((g) => g.decision === 'distinct_no_alias').length,
    stem_groups_adjudicated: groups.length,
    source_ref_questions: questions.filter((q) => q && q.source_ref).length,
    answer_digest: audit && audit.answer_digest ? audit.answer_digest : digestAnswers(questions)
  };
}

function cleanQuestionPool(questions, options) {
  const opts = options || {};
  const date = opts.date || today();
  const input = Array.isArray(questions) ? questions : [];
  const cleaned = input.map((q) => JSON.parse(JSON.stringify(q)));
  const corrections = [];

  const beforeAnswers = new Map();
  input.forEach((q) => {
    if (q && q.id) beforeAnswers.set(q.id, {
      answer: JSON.stringify(q.answer == null ? null : q.answer),
      answer_key: JSON.stringify(q.answer_key == null ? null : q.answer_key)
    });
  });

  // 1) 文本清洗 + proofread_note
  cleaned.forEach((q) => {
    cleanQuestionText(q, date, corrections);
  });

  // 2) source_ref（每题可查原卷题号）
  cleaned.forEach((q) => {
    const ref = deriveSourceRef(q);
    if (ref) q.source_ref = ref;
  });

  // 3) 重复题干裁定 + alias_of
  const adjudication = analyzeStemGroups(cleaned, date);
  const byId = new Map(cleaned.map((q) => [q.id, q]));
  adjudication.duplicateGroups.forEach((group) => {
    group.member_ids.forEach((id) => {
      const q = byId.get(id);
      if (!q) return;
      if (id === group.canonical_id) {
        if (q.alias_of !== undefined) delete q.alias_of;
        return;
      }
      q.alias_of = group.canonical_id;
      const note = '校勘注：本题与 ' + group.canonical_id + ' 为同题复现（规范化题干一致），已标注 alias_of 指向 canonical，保留题量不删除。';
      q.proofread_note = appendNote(q.proofread_note, note);
      corrections.push({
        id: id,
        field: 'alias_of',
        before: null,
        after: group.canonical_id,
        type: 'duplicate_alias',
        date: date,
        group_id: group.group_id,
        note: note
      });
    });
  });
  adjudication.distinctGroups.forEach((group) => {
    group.member_ids.forEach((id) => {
      const q = byId.get(id);
      if (q && q.alias_of !== undefined) delete q.alias_of;
    });
  });

  // 4) 答案字段自检：answer 绝不改变；answer_key 仅允许已登记的合于校勘
  cleaned.forEach((q) => {
    const before = beforeAnswers.get(q.id);
    if (!before) return;
    if (JSON.stringify(q.answer == null ? null : q.answer) !== before.answer) {
      throw new Error('清洗改变了 answer 字段: ' + q.id);
    }
    if (JSON.stringify(q.answer_key == null ? null : q.answer_key) !== before.answer_key) {
      const allowed = corrections.some((c) =>
        c.id === q.id && c.field === 'answer_key' && c.type === 'ocr_typo_heyu');
      if (!allowed) throw new Error('清洗改变了 answer_key 字段: ' + q.id);
    }
  });

  const allGroups = sortGroupsByQuestionOrder(
    adjudication.duplicateGroups.concat(adjudication.distinctGroups),
    cleaned
  );
  const audit = auditPool(cleaned);
  const summary = computeSummary(cleaned, corrections, allGroups, audit);

  return {
    date: date,
    questions: cleaned,
    corrections: corrections,
    duplicate_groups: allGroups,
    summary: summary,
    audit: audit
  };
}

/* ============================================================
 * 审计
 * ============================================================ */

function auditAliases(questions) {
  const qs = Array.isArray(questions) ? questions : [];
  const adjudication = analyzeStemGroups(qs, null);
  const byId = new Map(qs.map((q) => [q.id, q]));
  const issues = [];
  let aliasCount = 0;

  qs.forEach((q) => {
    if (!q || typeof q !== 'object') return;
    const expected = adjudication.expectedAliases.get(q.id);
    if (q.alias_of != null) {
      aliasCount++;
      if (!expected) {
        issues.push('非预期 alias_of: ' + q.id + ' -> ' + q.alias_of);
      } else if (expected !== q.alias_of) {
        issues.push('alias_of 不一致: ' + q.id + ' 期望 ' + expected + ' 实际 ' + q.alias_of);
      }
      const target = byId.get(q.alias_of);
      if (!target) issues.push('alias_of 指向不存在的题: ' + q.id + ' -> ' + q.alias_of);
      else if (target.alias_of != null) issues.push('alias_of 指向了别名题: ' + q.id + ' -> ' + q.alias_of);
    } else if (expected) {
      issues.push('缺少 alias_of: ' + q.id + ' 应为 ' + expected);
    }
    if (adjudication.expectedCanonical.has(q.id) && q.alias_of != null) {
      issues.push('canonical 不应有 alias_of: ' + q.id);
    }
  });

  adjudication.distinctGroups.forEach((group) => {
    group.member_ids.forEach((id) => {
      const q = byId.get(id);
      if (q && q.alias_of != null) issues.push('同题干不同题不应设置 alias_of: ' + id);
    });
  });

  return {
    duplicateGroups: adjudication.duplicateGroups,
    distinctGroups: adjudication.distinctGroups,
    aliasCount: aliasCount,
    issues: issues
  };
}

function auditPool(questions) {
  const qs = Array.isArray(questions) ? questions : [];
  const fwQ = new Set();
  const fillinRunQ = new Set();
  const expRunQ = new Set();
  const heyuQ = new Set();
  let fwOcc = 0;
  let fillinRunOcc = 0;
  let expRunOcc = 0;
  let expRunIgnored = 0;
  let heyuTypoOcc = 0;
  let heyuLegitOcc = 0;
  let missingSourceRef = 0;
  let invalidSourceRef = 0;

  qs.forEach((q) => {
    if (!q || typeof q !== 'object') return;
    eachContentField(q, (field, value) => {
      const s = String(value == null ? '' : value);
      const fw = s.match(/＿/g);
      if (fw) {
        fwOcc += fw.length;
        fwQ.add(q.id);
      }
      const hits = findHeYuMisprints(s);
      if (hits.length) {
        heyuTypoOcc += hits.length;
        heyuQ.add(q.id);
      }
      let totalHe = 0;
      let hIdx = s.indexOf('合于');
      while (hIdx >= 0) {
        totalHe++;
        hIdx = s.indexOf('合于', hIdx + 2);
      }
      heyuLegitOcc += Math.max(0, totalHe - hits.length);

      const isFillinField = field === 'question' ||
        field.indexOf('options.') === 0 ||
        field.indexOf('subQuestions[') === 0;
      if (field === 'explanation') {
        scanRuns(s, (run, start) => {
          const prev = start > 0 ? s.charAt(start - 1) : '';
          if (/[A-Za-z]/.test(prev)) {
            expRunIgnored++;
            return;
          }
          if (run.length !== 4) {
            expRunOcc++;
            expRunQ.add(q.id);
          }
        });
      } else if (isFillinField) {
        scanRuns(s, (run) => {
          if (run.length !== 4) {
            fillinRunOcc++;
            fillinRunQ.add(q.id);
          }
        });
      }
    });

    const expectedRef = deriveSourceRef(q);
    if (!q.source_ref) missingSourceRef++;
    else if (q.source_ref !== expectedRef) invalidSourceRef++;
  });

  const aliasAudit = auditAliases(qs);
  const audit = {
    total: qs.length,
    fullwidth_underscore_questions: fwQ.size,
    fullwidth_underscore_occurrences: fwOcc,
    fillin_run_residual_questions: fillinRunQ.size,
    fillin_run_residual_occurrences: fillinRunOcc,
    explanation_run_residual_questions: expRunQ.size,
    explanation_run_residual_occurrences: expRunOcc,
    explanation_run_ignored_occurrences: expRunIgnored,
    heyu_typo_questions: heyuQ.size,
    heyu_typo_occurrences: heyuTypoOcc,
    heyu_legit_occurrences: heyuLegitOcc,
    missing_source_ref: missingSourceRef,
    invalid_source_ref: invalidSourceRef,
    duplicate_alias_groups: aliasAudit.duplicateGroups.length,
    same_stem_distinct_groups: aliasAudit.distinctGroups.length,
    alias_questions: aliasAudit.aliasCount,
    answer_digest: digestAnswers(qs),
    issues: []
  };

  if (audit.fullwidth_underscore_occurrences > 0) {
    audit.issues.push('仍残留全角下划线 ＿：' + audit.fullwidth_underscore_occurrences + ' 处');
  }
  if (audit.fillin_run_residual_occurrences > 0) {
    audit.issues.push('题干/选项/子题仍残留非 ____ 的连续下划线：' + audit.fillin_run_residual_occurrences + ' 处');
  }
  if (audit.explanation_run_residual_occurrences > 0) {
    audit.issues.push('解析仍残留非 ____ 的连续下划线：' + audit.explanation_run_residual_occurrences + ' 处');
  }
  if (audit.heyu_typo_occurrences > 0) {
    audit.issues.push('仍残留疑似误排「合于」：' + audit.heyu_typo_occurrences + ' 处');
  }
  if (audit.missing_source_ref > 0) {
    audit.issues.push('缺少 source_ref：' + audit.missing_source_ref + ' 题');
  }
  if (audit.invalid_source_ref > 0) {
    audit.issues.push('source_ref 与推导值不一致：' + audit.invalid_source_ref + ' 题');
  }
  aliasAudit.issues.forEach((msg) => audit.issues.push(msg));
  return audit;
}

/* ============================================================
 * corrections.json 合并/写入
 * ============================================================ */

function mergeCorrectionData(existing, result) {
  const freshCorrections = Array.isArray(result.corrections) ? result.corrections : [];
  const existingCorrections = existing && Array.isArray(existing.corrections) ? existing.corrections : [];
  const seen = new Set();
  const mergedCorrections = [];
  function add(c) {
    if (!c || typeof c !== 'object') return;
    const key = [c.id, c.field, c.type, JSON.stringify(c.before), JSON.stringify(c.after)].join('|');
    if (seen.has(key)) return;
    seen.add(key);
    mergedCorrections.push(c);
  }
  existingCorrections.forEach(add);
  freshCorrections.forEach(add);

  const freshGroups = Array.isArray(result.duplicate_groups) ? result.duplicate_groups : [];
  const existingGroups = existing && Array.isArray(existing.duplicate_groups) ? existing.duplicate_groups : [];
  const groupMap = new Map();
  existingGroups.forEach((g) => { if (g && g.group_id) groupMap.set(g.group_id, g); });
  freshGroups.forEach((g) => { if (g && g.group_id) groupMap.set(g.group_id, g); });
  const mergedGroups = Array.from(groupMap.values());

  const questions = Array.isArray(result.questions) ? result.questions : [];
  const audit = result.audit || auditPool(questions);
  const summary = computeSummary(questions, mergedCorrections, mergedGroups, audit);
  return {
    schema_version: 1,
    generated_at: result.date || today(),
    description: 'P1-6 真题脏文本校勘与重复题裁定记录（非静默修改）：记录 id/字段/原值/新值/类型/日期；由 scripts/clean-question-text.js 生成并合并。',
    answer_digest: audit.answer_digest,
    summary: summary,
    corrections: mergedCorrections,
    duplicate_groups: mergedGroups,
    audit: audit
  };
}

function writeCorrectionsFile(result, options) {
  const opts = options || {};
  let existing = null;
  if (opts.mergeExisting !== false && fs.existsSync(CORRECTIONS_PATH)) {
    try {
      existing = JSON.parse(fs.readFileSync(CORRECTIONS_PATH, 'utf8'));
    } catch (e) {
      existing = null;
    }
  }
  const doc = mergeCorrectionData(existing, result);
  if (opts.write !== false) {
    fs.mkdirSync(path.dirname(CORRECTIONS_PATH), { recursive: true });
    fs.writeFileSync(CORRECTIONS_PATH, JSON.stringify(doc, null, 2) + '\n', 'utf8');
  }
  return doc;
}

/* ============================================================
 * CLI
 * ============================================================ */

function readJSON(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

function formatAuditLine(audit) {
  return '[clean-question-text] ' + audit.total + ' 题；全角＿残留 ' +
    audit.fullwidth_underscore_occurrences + '；连续下划线残留 ' +
    (audit.fillin_run_residual_occurrences + audit.explanation_run_residual_occurrences) +
    '（解析基因型占位忽略 ' + audit.explanation_run_ignored_occurrences + '）；误排合于 ' +
    audit.heyu_typo_occurrences + '（合法词保留 ' + audit.heyu_legit_occurrences + '）；' +
    '重复 alias 组 ' + audit.duplicate_alias_groups + ' / 同题干不同题 ' +
    audit.same_stem_distinct_groups + '；source_ref 缺失 ' + audit.missing_source_ref;
}

function runAudit() {
  const all = readJSON(ALL_PATH);
  const questions = Array.isArray(all.questions) ? all.questions : [];
  const audit = auditPool(questions);
  console.log(formatAuditLine(audit));
  const adjudication = analyzeStemGroups(questions, null);
  adjudication.duplicateGroups.forEach((g) => {
    console.log('  [alias] ' + g.group_id + ' canonical=' + g.canonical_id + ' -> ' + g.aliased_ids.join(', '));
  });
  adjudication.distinctGroups.forEach((g) => {
    console.log('  [distinct] ' + g.group_id + ' members=' + g.member_ids.join(', '));
  });
  if (audit.issues.length) {
    audit.issues.forEach((msg) => console.error('  - ' + msg));
    process.exit(1);
  }
  return audit;
}

function runCheck() {
  const issues = [];
  const all = readJSON(ALL_PATH);
  const questions = Array.isArray(all.questions) ? all.questions : [];
  const audit = auditPool(questions);
  audit.issues.forEach((msg) => issues.push(msg));

  if (JSON.stringify(all).indexOf('＿') !== -1) {
    issues.push('resource/all.json 序列化后仍含全角下划线 ＿（可能出现在校勘注）');
  }

  try {
    const count = readJSON(COUNT_PATH);
    if (Number(count.playable) !== audit.total) {
      issues.push('resource/count.json playable=' + count.playable + ' 与 all.json 题数 ' + audit.total + ' 不一致');
    }
  } catch (e) {
    issues.push('resource/count.json 读取失败: ' + e.message);
  }

  if (!fs.existsSync(CORRECTIONS_PATH)) {
    issues.push('data/corrections.json 不存在');
  } else {
    let doc = null;
    try {
      doc = readJSON(CORRECTIONS_PATH);
    } catch (e) {
      issues.push('data/corrections.json 解析失败: ' + e.message);
    }
    if (doc) {
      if (doc.schema_version !== 1) issues.push('data/corrections.json schema_version 应为 1');
      if (!Array.isArray(doc.corrections)) {
        issues.push('data/corrections.json 缺少 corrections 数组');
      } else {
        doc.corrections.forEach((c, i) => {
          if (!c || typeof c !== 'object') {
            issues.push('corrections[' + i + '] 不是对象');
            return;
          }
          ['id', 'field', 'type', 'date'].forEach((k) => {
            if (!c[k]) issues.push('corrections[' + i + '] 缺少 ' + k);
          });
          if (!Object.prototype.hasOwnProperty.call(c, 'before') ||
              !Object.prototype.hasOwnProperty.call(c, 'after')) {
            issues.push('corrections[' + i + '] 缺少 before/after 原值新值');
          }
        });
      }
      if (!Array.isArray(doc.duplicate_groups)) {
        issues.push('data/corrections.json 缺少 duplicate_groups 数组');
      }
      if (doc.answer_digest && doc.answer_digest !== audit.answer_digest) {
        issues.push('答案摘要与 corrections 基线不一致：answer/answer_key 可能被改动');
      }
      const aliasIds = new Set(questions.filter((q) => q && q.alias_of).map((q) => q.id));
      const loggedAlias = new Set((doc.corrections || [])
        .filter((c) => c && c.type === 'duplicate_alias')
        .map((c) => c.id));
      aliasIds.forEach((id) => {
        if (!loggedAlias.has(id)) issues.push('alias_of 未在 corrections 记录: ' + id);
      });
      const textIds = new Set((doc.corrections || [])
        .filter((c) => c && TEXT_CORRECTION_TYPES.indexOf(c.type) >= 0)
        .map((c) => c.id));
      questions.forEach((q) => {
        if (q && textIds.has(q.id) && !q.proofread_note) {
          issues.push('文本已校勘但缺少 proofread_note: ' + q.id);
        }
      });
      if (doc.summary && doc.summary.questions_total !== audit.total) {
        issues.push('corrections.summary.questions_total=' + doc.summary.questions_total +
          ' 与当前题数 ' + audit.total + ' 不一致');
      }
    }
  }

  console.log(formatAuditLine(audit));
  if (issues.length > 0) {
    console.error('[clean-question-text] check 失败：');
    issues.forEach((msg) => console.error('  - ' + msg));
    process.exit(1);
  }
  console.log('[clean-question-text] check OK');
  return audit;
}

function runClean() {
  const all = readJSON(ALL_PATH);
  const questions = Array.isArray(all.questions) ? all.questions : [];
  const beforeCount = questions.length;
  const date = today();
  const result = cleanQuestionPool(questions, { date: date });
  if (result.questions.length !== beforeCount) {
    throw new Error('清洗改变了题目数量: ' + beforeCount + ' -> ' + result.questions.length);
  }
  all.questions = result.questions;
  fs.writeFileSync(ALL_PATH, JSON.stringify(all), 'utf8');
  const doc = writeCorrectionsFile(result, { mergeExisting: true, date: date });
  console.log(formatAuditLine(result.audit));
  console.log('[clean-question-text] 写入 resource/all.json（%d 题）', result.questions.length);
  console.log('[clean-question-text] 写入 data/corrections.json：corrections %d 条（文本校勘 %d / alias %d），重复组 %d（alias %d / 同题干不同题 %d）',
    doc.summary.corrections_total,
    doc.summary.corrections_total - doc.summary.alias_questions,
    doc.summary.alias_questions,
    doc.summary.stem_groups_adjudicated,
    doc.summary.duplicate_alias_groups,
    doc.summary.same_stem_distinct_groups);
  return doc;
}

function main() {
  const args = process.argv.slice(2);
  if (args.indexOf('--check') >= 0) {
    runCheck();
    return;
  }
  if (args.indexOf('--audit') >= 0 || args.indexOf('--dry-run') >= 0) {
    runAudit();
    return;
  }
  runClean();
}

if (require.main === module) {
  main();
}

module.exports = {
  BLANK: BLANK,
  normalizeStem: normalizeStem,
  normalizeBlanks: normalizeBlanks,
  findHeYuMisprints: findHeYuMisprints,
  fixHeYuMisprints: fixHeYuMisprints,
  deriveSourceRef: deriveSourceRef,
  normalizeProofreadNote: normalizeProofreadNote,
  appendNote: appendNote,
  cleanQuestionPool: cleanQuestionPool,
  analyzeStemGroups: analyzeStemGroups,
  auditPool: auditPool,
  auditAliases: auditAliases,
  digestAnswers: digestAnswers,
  mergeCorrectionData: mergeCorrectionData,
  writeCorrectionsFile: writeCorrectionsFile
};
