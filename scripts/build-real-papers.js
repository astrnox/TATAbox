#!/usr/bin/env node
/**
 * 构建 data/real-papers.json —— 「历年真题原卷」的轻量索引与题目数据（P0-2）。
 *
 * 数据源：resource/all.json（题目）+ resource/index.json（卷面元数据）。
 * 只收录近年 2024–2026：
 *   - 2025/2026：官方 72 题 MTF；当前池内分别 67/65 题，完整度不足时标 complete=false，
 *     前端只显示「整理中」且不允许开考，避免把残卷伪装成全真原卷；
 *   - 2024：官方 106 题、14 题作废、92 题有效，题型为 single/multiple，当前模考界面只支持 MTF，
 *     因此 supported=false，仅登记元数据供前端显示「暂不支持机考」。
 *
 * 用法：node scripts/build-real-papers.js [--check]
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'data', 'real-papers.json');
const TARGET_YEARS = ['2024', '2025', '2026'];
const BUILD_DATE = '2026-12-28';

const OFFICIAL_NOTICE = {
  '2024': '',
  '2025': 'https://www.czs.org.cn/swjs/lsstxz/art/2025/art_b153fd076f3f4fe282acfc333c4d4ab6.html',
  '2026': 'http://www.botany.org.cn/swxjs/swxls/202605/t20260518_838211.html'
};

function readJSON(rel) {
  const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/^\uFEFF/, '');
  return JSON.parse(raw);
}

function build() {
  const all = readJSON('resource/all.json');
  const index = readJSON('resource/index.json');
  const questions = Array.isArray(all.questions) ? all.questions : [];
  const papersMeta = (index._meta && Array.isArray(index._meta.papers)) ? index._meta.papers : [];

  const papers = [];
  for (const year of TARGET_YEARS) {
    const meta = papersMeta.find((p) => String(p.key) === year);
    if (!meta) continue;
    const qs = questions
      .filter((q) => q && q.paper && String(q.paper.key) === year)
      .sort((a, b) => (Number(a.paper && a.paper.question_no) || 0) - (Number(b.paper && b.paper.question_no) || 0));

    const types = Array.from(new Set(qs.map((q) => q.type).filter(Boolean)));
    const expectedCount = Number(meta.questions) || 0;
    const voidedCount = Number(meta.voided) || 0;
    const actualCount = qs.length;
    const isMtf72 = types.length === 1 && types[0] === 'mtf' && expectedCount === 72;
    const supported = isMtf72;
    const complete = supported && actualCount === expectedCount && voidedCount === 0;

    const presentNos = new Set(qs.map((q) => Number(q.paper && q.paper.question_no)).filter(Number.isFinite));
    const missing = [];
    if (expectedCount > 0) {
      for (let i = 1; i <= expectedCount; i++) {
        if (!presentNos.has(i)) missing.push(i);
      }
    }

    const entry = {
      key: year,
      year: Number(year),
      title: meta.title || `${year} 年全国中学生生物学联赛试题`,
      format: isMtf72 ? 'mtf-72' : (types.join('/') || 'unknown'),
      supported,
      complete,
      expected_count: expectedCount,
      actual_count: actualCount,
      voided_count: voidedCount,
      missing_question_nos: missing,
      official_notice_url: OFFICIAL_NOTICE[year] || '',
      answer_status: 'final',
      reason: supported
        ? (complete ? '' : `题池整理中：当前 ${actualCount}/${expectedCount} 题，补齐后才可开考`)
        : `官方卷为 ${expectedCount} 题（${voidedCount} 题作废，${actualCount} 题有效），题型为 ${types.join('/') || '未知'}；当前模考界面仅支持 72 题 MTF，暂不支持该年份机考`
    };

    if (supported) {
      entry.questions = qs.map((q) => {
        const copy = Object.assign({}, q);
        // 避免把大字段重复写进索引：只保留答题/解析所需字段
        delete copy._meta;
        return copy;
      });
    }

    papers.push(entry);
  }

  return {
    schema_version: 1,
    generated_at: BUILD_DATE,
    source: 'resource/all.json + resource/index.json',
    note: '真原卷只上架 supported=true 且 complete=true 的年份；2025/2026 补齐 N/FFFF/图片选项后重新运行 build:real-papers 即可变为可开考。',
    papers
  };
}

function main() {
  const check = process.argv.includes('--check');
  const data = build();
  const text = JSON.stringify(data, null, 2) + '\n';

  if (check) {
    if (!fs.existsSync(OUT)) {
      console.error('[real-papers] 缺少 data/real-papers.json，请运行 npm run build:real-papers');
      process.exit(1);
    }
    const existing = fs.readFileSync(OUT, 'utf8');
    if (existing !== text) {
      console.error('[real-papers] data/real-papers.json 已过期，请运行 npm run build:real-papers');
      process.exit(1);
    }
    console.log('[real-papers] 校验通过');
    return;
  }

  fs.writeFileSync(OUT, text, 'utf8');
  console.log('[real-papers] 已写入 data/real-papers.json');
  for (const p of data.papers) {
    console.log(
      `  ${p.key}: supported=${p.supported} complete=${p.complete} ` +
      `actual=${p.actual_count}/${p.expected_count} format=${p.format}`
    );
  }
}

main();
