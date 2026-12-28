#!/usr/bin/env node
/**
 * 把 data/answer-changes.json 的官方答案变更应用到 resource/cnbo_league 原始题文件（P0-6）。
 *
 * 默认 dry-run；加 --apply 才写入。
 * 用法：node scripts/apply-answer-changes.js [--apply]
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const APPLY = process.argv.includes('--apply');

function readJSON(rel) {
  const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/^\uFEFF/, '');
  return JSON.parse(raw);
}

function findRawFile(change) {
  const year = String(change.year || change.paper_key || '');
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

function parseMtfKey(key) {
  const s = String(key || '').trim().toUpperCase();
  if (!/^[TFN]{4}$/.test(s)) return null;
  const map = {};
  'ABCD'.split('').forEach((label, i) => {
    map[label] = s[i] === 'T' ? true : (s[i] === 'F' ? false : 'any');
  });
  return { key: s, map };
}

function lettersToAnswer(key) {
  const s = String(key || '').trim().toUpperCase();
  const map = {};
  'ABCDEF'.split('').forEach((k) => { map[k] = s.indexOf(k) >= 0; });
  return map;
}

function main() {
  const data = readJSON('data/answer-changes.json');
  const changes = Array.isArray(data.changes) ? data.changes : [];
  if (changes.length === 0) {
    console.log('[apply-answer-changes] 没有待应用的变更');
    return;
  }

  let applied = 0;
  for (const c of changes) {
    const file = findRawFile(c);
    if (!file) {
      console.error(`[apply-answer-changes] 找不到 ${c.id} 对应的原始题`);
      process.exit(1);
    }
    const q = JSON.parse(fs.readFileSync(file, 'utf8'));
    const history = Array.isArray(q.answer_history) ? q.answer_history.slice() : [];
    const version = history.reduce((m, h) => Math.max(m, Number(h.version) || 0), 0) + 1;
    const entry = {
      version,
      effective_at: c.effective_at || null,
      recorded_at: new Date().toISOString().slice(0, 10),
      official_url: c.official_url || '',
      source: 'official-change',
      note: c.note || '',
      change_id: c.id || ''
    };

    if (c.type === 'void' || c.voided === true) {
      q.voided = true;
      q.answer_status = 'voided';
    } else if (c.type === 'answer_change') {
      const isMtf = (c.question_type || q.type) === 'mtf';
      if (isMtf) {
        const parsed = parseMtfKey(c.new_answer_key || c.new_answer);
        if (!parsed) {
          console.error(`[apply-answer-changes] ${c.id} 的 MTF 答案键非法：${c.new_answer_key || c.new_answer}`);
          process.exit(1);
        }
        q.answer_key = parsed.key;
        // N 用 answer_key 表达；全 T/F 时同步写布尔映射，保持旧数据兼容
        if (parsed.key.indexOf('N') >= 0) q.answer = null;
        else {
          const obj = {};
          'ABCD'.split('').forEach((k) => { obj[k] = parsed.map[k] === true; });
          q.answer = obj;
        }
      } else {
        const key = String(c.new_answer_key || c.new_answer || '').trim().toUpperCase();
        if (!/^[A-F]+$/.test(key)) {
          console.error(`[apply-answer-changes] ${c.id} 的答案键非法：${key}`);
          process.exit(1);
        }
        q.answer_key = key;
        q.answer = lettersToAnswer(key);
      }
      q.answer_status = 'final';
      q.answer_note = c.note || q.answer_note || '';
    } else {
      // answer_note：仅补注记，不改标答
      q.answer_note = c.note || q.answer_note || '';
    }

    history.push(entry);
    q.answer_history = history;

    if (APPLY) {
      fs.writeFileSync(file, JSON.stringify(q, null, 1) + '\n', 'utf8');
      console.log(`[apply-answer-changes] 已写入 ${path.relative(ROOT, file)}（${c.id}）`);
    } else {
      console.log(`[dry-run] ${c.id}: ${path.relative(ROOT, file)} → status=${q.answer_status} answer_key=${q.answer_key || ''}`);
    }
    applied++;
  }
  if (APPLY) {
    console.log(`[apply-answer-changes] 完成 ${applied} 条；请运行 build:league-pool / build:real-papers / build:stats`);
  } else {
    console.log(`[apply-answer-changes] dry-run ${applied} 条；加 --apply 写入`);
  }
}

main();
