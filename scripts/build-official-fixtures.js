#!/usr/bin/env node
/**
 * 从 resource/cnbo_league/<year>/*.json 的 answer_key 生成官方答案 fixture（P0-11）。
 *
 * 目的：让「题库是否漏题/标答是否一致」有一份独立于 resource/all.json 的 golden file。
 * 说明：fixture 只保存官方答案键（T/F/N 或字母串）与作废题号，不存 PDF 本体。
 *
 * 用法：node scripts/build-official-fixtures.js [--check]
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const YEARS = ['2024', '2025', '2026'];
const OUT_DIR = path.join(ROOT, 'tests', 'fixtures', 'official');

function readYear(year) {
  const dir = path.join(ROOT, 'resource', 'cnbo_league', year);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  const rows = [];
  for (const f of files) {
    const q = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const no = q.paper && q.paper.question_no;
    if (!no) continue;
    rows.push({
      no: Number(no),
      key: String(q.answer_key || '').trim(),
      voided: q.voided === true,
      pdf: (q.paper && q.paper.pdf) || ''
    });
  }
  rows.sort((a, b) => a.no - b.no);
  const expected = year === '2024' ? 106 : 72;
  const answers = {};
  const voided = [];
  for (const r of rows) {
    if (r.voided) { voided.push(r.no); continue; }
    if (r.key) answers[String(r.no)] = r.key;
  }
  const source = rows.map((r) => `${r.no}:${r.key}:${r.voided ? 'V' : ''}`).join('|');
  return {
    schema_version: 1,
    year,
    expected_count: expected,
    answer_count: Object.keys(answers).length,
    voided_count: voided.length,
    voided_question_nos: voided,
    source: `resource/cnbo_league/${year}/*.json answer_key`,
    source_pdf_url: (rows.find((r) => r.pdf) || {}).pdf || '',
    source_sha256: crypto.createHash('sha256').update(source).digest('hex'),
    answers
  };
}

function main() {
  const check = process.argv.includes('--check');
  fs.mkdirSync(OUT_DIR, { recursive: true });
  let failed = false;
  for (const year of YEARS) {
    const data = readYear(year);
    const out = path.join(OUT_DIR, `${year}.json`);
    const text = JSON.stringify(data, null, 2) + '\n';
    if (check) {
      if (!fs.existsSync(out) || fs.readFileSync(out, 'utf8') !== text) {
        console.error(`[official-fixtures] ${year} 已过期，请运行 npm run build:official-fixtures`);
        failed = true;
      }
    } else {
      fs.writeFileSync(out, text, 'utf8');
      console.log(`[official-fixtures] ${year}: answers=${data.answer_count}/${data.expected_count} voided=${data.voided_count}`);
    }
  }
  if (failed) process.exit(1);
  if (check) console.log('[official-fixtures] 校验通过');
}

main();
