#!/usr/bin/env node
/**
 * 校验 data/answer-changes.json 的结构与目标题存在性（P0-6）。
 * 用法：node scripts/verify-answer-changes.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function readJSON(rel) {
  const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/^\uFEFF/, '');
  return JSON.parse(raw);
}

function findRawFile(change) {
  const year = String(change.year || change.paper_key || '');
  if (!year) return null;
  const dir = path.join(ROOT, 'resource', 'cnbo_league', year);
  if (!fs.existsSync(dir)) return null;
  if (change.question_id) {
    const direct = path.join(dir, change.question_id + '.json');
    if (fs.existsSync(direct)) return direct;
  }
  if (change.question_no == null) return null;
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    try {
      const q = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      if (q.paper && Number(q.paper.question_no) === Number(change.question_no)) return path.join(dir, f);
    } catch (e) { /* skip */ }
  }
  return null;
}

function main() {
  const errors = [];
  let data;
  try {
    data = readJSON('data/answer-changes.json');
  } catch (e) {
    console.error('[verify-answer-changes] 无法读取 data/answer-changes.json：' + e.message);
    process.exit(1);
  }
  if (!data || data.schema_version !== 1) errors.push('schema_version 必须为 1');
  if (!Array.isArray(data.changes)) errors.push('changes 必须是数组');
  if (!data.updated_at) errors.push('缺少 updated_at');

  const seen = new Set();
  for (const c of data.changes || []) {
    if (!c || typeof c !== 'object') { errors.push('变更条目必须是对象'); continue; }
    if (!c.id) errors.push('变更条目缺少 id');
    if (seen.has(c.id)) errors.push(`变更 id 重复：${c.id}`);
    seen.add(c.id);
    if (!c.question_id) errors.push(`${c.id || '?'} 缺少 question_id（客户端重算按它定位题目）`);
    if (!c.type || !['answer_change', 'void', 'answer_note'].includes(c.type)) {
      errors.push(`${c.id || '?'} 的 type 非法`);
    }
    if (!c.official_url) errors.push(`${c.id || '?'} 缺少 official_url`);
    if (c.type === 'void' || c.voided === true) {
      // 作废题不要求 new_answer_key
    } else {
      if (!c.new_answer_key && c.new_answer == null) {
        errors.push(`${c.id || '?'} 缺少 new_answer_key / new_answer`);
      }
      const key = String(c.new_answer_key || '');
      if (key && c.question_type === 'mtf' && !/^[TFN]{4}$/.test(key)) {
        errors.push(`${c.id || '?'} 的 MTF new_answer_key 必须是 T/F/N 四字符：${key}`);
      }
    }
    const file = findRawFile(c);
    if (!file) errors.push(`${c.id || '?'} 找不到对应原始题文件（year=${c.year} question_no=${c.question_no}）`);
  }

  if (errors.length) {
    console.error('[verify-answer-changes] 失败：');
    errors.forEach((e) => console.error('  - ' + e));
    process.exit(1);
  }
  console.log(`[verify-answer-changes] 通过：changes=${(data.changes || []).length}`);
}

main();
