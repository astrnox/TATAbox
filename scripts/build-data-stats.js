#!/usr/bin/env node
/**
 * 构建 data/stats.json —— 题库/内容/版本口径的唯一汇总源（H-06）。
 *
 * 背景：仓库同时存在 shard（manifest/index/bank）、legacy quiz、
 * resource/all.json 联赛池、每日联赛 bank 等多个数据源，README/后台/
 * manifest 的“总题数”口径互不一致。本脚本把各源数量与去重后的
 * 唯一题目数固化到 data/stats.json，供文档与 CI 对账。
 *
 * 用法：node scripts/build-data-stats.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function readJSON(rel) {
  const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/^\uFEFF/, '');
  return JSON.parse(raw);
}

function computeStats() {
  const version = readJSON('data/_version.json');
  const manifest = readJSON('data/manifest.json');
  const pool = readJSON('resource/all.json');
  const iboPool = readJSON('resource/ibo.json');
  const quiz = readJSON('data/quiz.json');
  const logic = readJSON('data/logic_questions.json');
  const cards = readJSON('data/cards.json');
  const wiki = readJSON('data/wiki-seed.json');
  const videos = readJSON('data/videos.json');
  const provincial = readJSON('resource/provincial.json');

  const poolQuestions = Array.isArray(pool.questions) ? pool.questions : [];
  const iboQuestions = Array.isArray(iboPool.questions) ? iboPool.questions : [];
  const quizQuestions = Array.isArray(quiz['题库']) ? quiz['题库'] : (Array.isArray(quiz.questions) ? quiz.questions : []);
  const logicQuestions = Array.isArray(logic) ? logic : (Array.isArray(logic.questions) ? logic.questions : []);
  const provincialQuestions = Array.isArray(provincial.questions) ? provincial.questions : [];
  const cardsTotal = Array.isArray(cards['分类'])
    ? cards['分类'].reduce((sum, cat) => sum + (Array.isArray(cat.cards) ? cat.cards.length : 0), 0)
    : 0;

  const uniqueIds = new Set();
  poolQuestions.forEach((q) => { if (q && q.id) uniqueIds.add(String(q.id)); });
  iboQuestions.forEach((q) => { if (q && q.id) uniqueIds.add(String(q.id)); });
  quizQuestions.forEach((q) => { const id = q && (q.bioId || q.id); if (id) uniqueIds.add(String(id)); });
  logicQuestions.forEach((q) => { const id = q && (q.id || q.bioId); if (id) uniqueIds.add(String(id)); });
  provincialQuestions.forEach((q) => { if (q && q.id) uniqueIds.add(String(q.id)); });

  let bankObjects = 0;
  let dailyLeagueObjects = 0;
  const bankDir = path.join(ROOT, 'data/bank');
  if (fs.existsSync(bankDir)) {
    for (const file of fs.readdirSync(bankDir)) {
      if (!file.endsWith('.json')) continue;
      try {
        const bank = readJSON(path.join('data/bank', file));
        for (const id of Object.keys(bank)) {
          uniqueIds.add(String(id));
          bankObjects += 1;
          if (/^DL-/i.test(String(id))) dailyLeagueObjects += 1;
        }
      } catch (e) {
        // 单个分片损坏不应阻断统计；verify 阶段会由分片一致性门禁单独报错
      }
    }
  }

  return {
    site_version: version.version || '',
    site_updated_at: version.updated_at || '',
    question_sources: {
      league_pool: poolQuestions.length,
      ibo_pool: iboQuestions.length,
      provincial_pool: provincialQuestions.length,
      quiz: quizQuestions.length,
      bank: bankObjects,
      logic: logicQuestions.length
    },
    unique_questions: uniqueIds.size,
    daily_league_questions: dailyLeagueObjects,
    practice_visible_questions: uniqueIds.size - dailyLeagueObjects,
    manifest_total_questions: Number(manifest.total_questions) || 0,
    cards: cardsTotal,
    wiki_entries: Array.isArray(wiki.entries) ? wiki.entries.length : 0,
    videos: Array.isArray(videos.videos) ? videos.videos.length : 0,
    notes: [
      'unique_questions = 联赛池/IBO 池/四川初赛/quiz/每日联赛 bank/logic 按 bioID 去重后的总数',
      'practice_visible_questions = unique_questions - 400 道 DL- 每日联赛题（练习页当前不加载 DL 池；这 400 题在「每日亿题」等入口使用）',
      '2024 官方卷为 106 题、14 题作废、92 题有效（single/multiple）；2025/2026 为 72 题 MTF',
      'manifest_total_questions 仅统计 shard（manifest/index/bank）体系的 MTF 题，不等于全站题库'
    ]
  };
}

/**
 * 生成 data/catalog.json —— /stats 数字字典页的机器可读口径（P0-5）。
 * 所有数字由 computeStats() 推导，保证与首页/练习页同源。
 */
function computeCatalog(stats) {
  const qs = stats.question_sources || {};
  const rawSum = Object.values(qs).reduce((sum, n) => sum + (Number(n) || 0), 0);
  const overlap = rawSum - (Number(stats.unique_questions) || 0);
  const daily = Number(stats.daily_league_questions) || 0;
  const practiceVisible = Number(stats.practice_visible_questions) || 0;

  return {
    schema_version: 1,
    generated_at: stats.site_updated_at || '',
    site_version: stats.site_version || '',
    unique_questions: Number(stats.unique_questions) || 0,
    practice_visible_questions: practiceVisible,
    daily_league_questions: daily,
    manifest_total_questions: Number(stats.manifest_total_questions) || 0,
    pools: [
      {
        key: 'league_pool',
        label: '全国中学生生物学联赛真题池',
        count: Number(qs.league_pool) || 0,
        entry: '练习页 · CnBO 联赛真题 / 模考真原卷',
        note: 'resource/all.json；2001–2026 年联赛及部分初赛/混合题；版权归原主办方（非官方）'
      },
      {
        key: 'ibo_pool',
        label: 'IBO 真题池',
        count: Number(qs.ibo_pool) || 0,
        entry: '练习页 · IBO 真题',
        note: 'resource/ibo.json；2018 年理论考试 1（47 题）+ 理论考试 2（50 题）；CC BY-NC-SA 4.0'
      },
      {
        key: 'provincial_pool',
        label: '四川初赛池',
        count: Number(qs.provincial_pool) || 0,
        entry: '练习页 · 省初赛',
        note: 'resource/provincial.json；2021–2023；版权归原主办方'
      },
      {
        key: 'quiz',
        label: '站内原创/改写题池',
        count: Number(qs.quiz) || 0,
        entry: '练习页',
        note: 'data/quiz.json；与 bank 有 101 题同 ID 同题干重合，按 bioID 去重'
      },
      {
        key: 'bank',
        label: '分片题库 / 每日联赛',
        count: Number(qs.bank) || 0,
        entry: '模块练习 / 每日亿题',
        note: 'data/bank/；218 道 M- 模块题 + 400 道 DL- 每日联赛题'
      },
      {
        key: 'logic',
        label: '逻辑推理题',
        count: Number(qs.logic) || 0,
        entry: '练习页 · 逻辑推理',
        note: 'data/logic_questions.json；TATABOX 原创'
      }
    ],
    formulas: [
      {
        expression: `${Object.values(qs).join(' + ')} = ${rawSum}`,
        note: '六个题池原始相加（未去重）'
      },
      {
        expression: `${rawSum} - ${overlap} = ${stats.unique_questions}`,
        note: `按 bioID 去重：quiz 与 bank 有 ${overlap} 题同 ID 同题干重合`
      },
      {
        expression: `${stats.unique_questions} - ${daily} = ${practiceVisible}`,
        note: `练习页当前不加载 ${daily} 道 DL- 每日联赛题；这 ${daily} 题在「每日亿题」等入口使用`
      }
    ],
    score_rules: [
      { scene: '联赛模考 / 练习 MTF', rule: '4 子项：全对 2 分、对 3 个 1 分、对 2 个 0.2 分、其余 0 分', source: 'QuestionModel.LEAGUE_SCORE_TABLE' },
      { scene: '每日一题', rule: '每个子项 1 分（4 子项满分 4 分）', source: 'QuestionModel.gradeQuestion(q, ua, "daily")' },
      { scene: 'IBO 4 子项', rule: '3 对 0.5 分、4 对 1.0 分', source: 'QuestionModel.IBO_SCORE_TABLE_4' },
      { scene: 'IBO 5 子项', rule: '3 对 0.25、4 对 0.75、5 对 1.25', source: 'QuestionModel.IBO_SCORE_TABLE_5' },
      { scene: '测验 MTF', rule: '全对 3 分、半对 2 分', source: 'QuestionModel.QUIZ_SCORES' }
    ],
    definitions: stats.notes || []
  };
}

/** 首屏直接给出真实题数：避免首帧先看到「—道」再跳数 */
function syncIndexHtml(stats) {
  const file = path.join(ROOT, 'index.html');
  const before = fs.readFileSync(file, 'utf8');
  const leagueCount = stats.question_sources.league_pool;
  const metaCopy = `${stats.unique_questions} 道可练题（含联赛真题 ${leagueCount} 道） · 无需注册 · 可离线`;
  const after = before
    .replace(/(<span id="statTotalQuestions"[^>]*?) class="stat-value-pending"/, '$1')
    .replace(/(<span id="statTotalQuestions"[^>]*>)\s*[^<]*\s*(<\/span>)/, '$1' + stats.unique_questions + '$2')
    .replace(/(<p class="hq-meta">)[\s\S]*?(<\/p>)/, '$1' + metaCopy + '$2');
  if (after !== before) fs.writeFileSync(file, after, 'utf8');
}

function writeStats() {
  const stats = computeStats();
  fs.writeFileSync(
    path.join(ROOT, 'data/stats.json'),
    JSON.stringify(stats, null, 2) + '\n',
    'utf8'
  );
  const catalog = computeCatalog(stats);
  fs.writeFileSync(
    path.join(ROOT, 'data/catalog.json'),
    JSON.stringify(catalog, null, 2) + '\n',
    'utf8'
  );
  syncIndexHtml(stats);
  return stats;
}

module.exports = { computeStats, computeCatalog, writeStats };

if (require.main === module) {
  const stats = writeStats();
  console.log('[data-stats] 已写入 data/stats.json 与 data/catalog.json');
  console.log(
    `  unique_questions=${stats.unique_questions} ` +
    `(league=${stats.question_sources.league_pool}, quiz=${stats.question_sources.quiz}, ` +
    `bank=${stats.question_sources.bank}, logic=${stats.question_sources.logic})`
  );
}
