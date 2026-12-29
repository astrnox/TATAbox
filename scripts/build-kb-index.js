#!/usr/bin/env node
/**
 * 构建无 Key 答疑检索索引（P1-5）
 * ------------------------------------------------------------
 * 从本地题库生成 data/kb-index.json（紧凑结构，只保留检索必要字段）：
 *   - 覆盖 2021–2026 联赛真题 + IBO 2018 + 四川初赛（约 800 题）；
 *   - 每条包含题干摘要、答案、解析摘要、出处、题池、标签；
 *   - 前端 AI 导师在未配置 Key 时可直接检索并展示官方解析与出处。
 *
 * 用法：node scripts/build-kb-index.js [--check]
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'data', 'kb-index.json');

function readJSON(rel) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/^\uFEFF/, ''));
}

function clip(s, n) {
  const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n) + '…' : t;
}

function answerText(q) {
  if (!q) return '';
  if (q.answer_key) return String(q.answer_key);
  const a = q.answer;
  if (typeof a === 'boolean') return a ? '正确' : '错误';
  if (Array.isArray(a)) return a.join('');
  if (a && typeof a === 'object') {
    return Object.keys(a).map((k) => k + ':' + (a[k] === true ? 'T' : (a[k] === false ? 'F' : 'N'))).join(' ');
  }
  return a == null ? '' : String(a);
}

function sourceLabel(q, fallback) {
  const raw = String((q && q.source) || '');
  const short = raw.split(' · ')[0].trim();
  if (short) return short;
  return fallback;
}

function buildIndex() {
  const entries = [];
  const league = readJSON('resource/all.json').questions || [];
  for (const q of league) {
    const year = Number(q.year || (q.paper && q.paper.year) || 0);
    if (year && year < 2021) continue;
    entries.push({
      id: String(q.id || q.bioId || ''),
      title: clip(q.concept || q.source || '', 30),
      q: clip(q.question, 180),
      a: answerText(q),
      e: clip(q.explanation, 320),
      s: sourceLabel(q, 'CnBO 联赛 ' + (year || '')),
      p: 'league_pool',
      y: year || null,
      m: q.module || '',
      t: (Array.isArray(q.tags) ? q.tags : []).filter((t) => typeof t === 'string' && t.length <= 16).slice(0, 6)
    });
  }
  for (const [file, pool, fallback] of [
    ['resource/ibo.json', 'ibo_pool', 'IBO 2018'],
    ['resource/provincial.json', 'provincial_pool', '四川初赛']
  ]) {
    const list = readJSON(file).questions || [];
    for (const q of list) {
      entries.push({
        id: String(q.id || q.bioId || ''),
        title: clip(q.concept || fallback, 30),
        q: clip(q.question, 180),
        a: answerText(q),
        e: clip(q.explanation, 320),
        s: sourceLabel(q, fallback),
        p: pool,
        y: q.year || null,
        m: q.module || '',
        t: (Array.isArray(q.tags) ? q.tags : []).filter((t) => typeof t === 'string' && t.length <= 16).slice(0, 6)
      });
    }
  }
  return {
    schema_version: 1,
    generated_at: new Date().toISOString().slice(0, 10),
    description: 'TATABOX 无 Key 答疑检索索引（2021–2026 联赛 + IBO + 四川初赛）；仅用于站内学习检索，版权归原主办方。',
    count: entries.length,
    entries
  };
}

function main() {
  const check = process.argv.includes('--check');
  const data = buildIndex();
  const text = JSON.stringify(data) + '\n';
  if (check) {
    let saved = '';
    try { saved = fs.readFileSync(OUT, 'utf8'); } catch (e) { saved = ''; }
    if (saved !== text) {
      console.error('[kb-index] data/kb-index.json 已过期，请运行 npm run build:kb');
      process.exit(1);
    }
    console.log(`[kb-index] 校验通过：${data.count} 条`);
    return;
  }
  fs.writeFileSync(OUT, text, 'utf8');
  console.log(`[kb-index] 已写入 data/kb-index.json：${data.count} 条，${(Buffer.byteLength(text) / 1024).toFixed(0)} KB`);
}

main();
