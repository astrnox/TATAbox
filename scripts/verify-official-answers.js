#!/usr/bin/env node
/**
 * 校验 resource/all.json 与官方答案 fixture 的一致性（P0-11）。
 *
 * 检查：
 *   - 2025/2026：72/72 题齐全；每子项 T/F/N 与 fixture 一致；
 *   - 2024：106 题中 14 题作废，池内应有 92 题且单/多选答案一致；
 *   - 任何 missing / mismatch 直接失败。
 *
 * 用法：node scripts/verify-official-answers.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function readJSON(rel) {
  const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/^\uFEFF/, '');
  return JSON.parse(raw);
}

function parseMtf(key) {
  const s = String(key || '').trim().toUpperCase();
  if (!/^[TFN]{4}$/.test(s)) return null;
  return s.split('');
}

function main() {
  const pool = readJSON('resource/all.json').questions || [];
  const errors = [];
  for (const year of ['2024', '2025', '2026']) {
    const fixture = readJSON(`tests/fixtures/official/${year}.json`);
    const qs = pool.filter((q) => String(q.year) === year);
    const byNo = new Map(qs.map((q) => [Number(q.paper && q.paper.question_no), q]));
    const voided = new Set(fixture.voided_question_nos || []);

    if (year !== '2024') {
      const missing = [];
      for (let no = 1; no <= 72; no++) if (!byNo.has(no)) missing.push(no);
      if (missing.length) errors.push(`${year} 缺题：${missing.join(',')}`);
    } else {
      // 2024：池内只保留非作废题
      for (const no of voided) if (byNo.has(no)) errors.push(`2024 作废题 ${no} 不应进入题池`);
      if (qs.length !== 92) errors.push(`2024 有效题数应为 92，实际 ${qs.length}`);
    }

    for (const [noStr, key] of Object.entries(fixture.answers || {})) {
      const no = Number(noStr);
      if (voided.has(no)) continue;
      const q = byNo.get(no);
      if (!q) {
        errors.push(`${year} 第 ${no} 题不在池内`);
        continue;
      }
      if (year === '2024') {
        if (String(q.answer || '') !== String(key).trim()) {
          errors.push(`${year} 第 ${no} 题标答不一致：fixture=${key} pool=${q.answer}`);
        }
        continue;
      }
      if (!q.answer_status) errors.push(`${year} 第 ${no} 题缺少 answer_status`);
      if (!Array.isArray(q.answer_history) || q.answer_history.length === 0) {
        errors.push(`${year} 第 ${no} 题缺少 answer_history`);
      }
      const chars = parseMtf(key);
      if (!chars) {
        errors.push(`${year} 第 ${no} 题 fixture 答案键非法：${key}`);
        continue;
      }
      const subs = Array.isArray(q.subQuestions) ? q.subQuestions : [];
      if (subs.length !== 4) {
        errors.push(`${year} 第 ${no} 题子题数不是 4（${subs.length}）`);
        continue;
      }
      for (let i = 0; i < 4; i++) {
        const ch = chars[i];
        const sub = subs[i];
        const expectedAny = ch === 'N';
        if (expectedAny) {
          if (sub.expected !== 'any') {
            errors.push(`${year} 第 ${no} 题 ${'ABCD'[i]} 应为 N（any），实际 answer=${sub.answer} expected=${sub.expected}`);
          }
        } else {
          const expectedBool = ch === 'T';
          if (sub.expected === 'any' || sub.answer !== expectedBool) {
            errors.push(`${year} 第 ${no} 题 ${'ABCD'[i]} 标答不一致：fixture=${ch} pool=${sub.expected || sub.answer}`);
          }
        }
      }
    }
  }

  if (errors.length) {
    console.error('[verify-official] 失败：');
    errors.slice(0, 40).forEach((e) => console.error('  - ' + e));
    if (errors.length > 40) console.error(`  ... 共 ${errors.length} 项`);
    process.exit(1);
  }
  console.log('[verify-official] 通过：2025/2026 72/72、2024 92/106（14 作废）与官方答案键 0 mismatch');
}

main();
