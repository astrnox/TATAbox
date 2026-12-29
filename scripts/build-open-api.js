#!/usr/bin/env node
/**
 * P1-10：生成公开只读 JSON API 与 RSS（静态文件，无需登录，带 CORS/缓存头由 _headers 下发）
 * 输出：
 *   api/v1/index.json           端点索引与数据版本
 *   api/v1/catalog.json         题量/分值口径
 *   api/v1/stats.json           统计摘要
 *   api/v1/answer-changes.json  官方答案/规则变更
 *   api/v1/official-papers.json 官方卷与答案版本
 *   api/v1/rights.json          版权与来源许可
 *   api/v1/corrections.json     真题校勘记录（P1-6）
 *   api/v1/daily-question.json  当日每日一题（确定性抽取）
 *   rss.xml                     答案变更/校勘 RSS
 * 用法：node scripts/build-open-api.js [--check]
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'api', 'v1');

function readJSON(rel, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/^\uFEFF/, ''));
  } catch (e) {
    return fallback;
  }
}

function stableStringify(obj) {
  return JSON.stringify(obj, null, 2) + '\n';
}

function dailyQuestion(dateStr) {
  const pool = (readJSON('resource/all.json', { questions: [] }).questions || []).filter((q) => q && q.id && q.question);
  const date = dateStr || new Date().toISOString().slice(0, 10);
  if (!pool.length) return { date, question: null };
  // 以日期做确定性索引，避免每日随机不一致
  let h = 0;
  for (let i = 0; i < date.length; i++) h = (h * 31 + date.charCodeAt(i)) >>> 0;
  const q = pool[h % pool.length];
  return {
    date,
    question: {
      id: q.id,
      type: q.type,
      year: q.year || (q.paper && q.paper.year) || null,
      source: q.source || '',
      question: q.question,
      subQuestions: (q.subQuestions || []).map((s) => ({ label: s.label, text: s.text })),
      options: q.options || null,
      answer: q.answer != null ? q.answer : (q.answer_key || null),
      explanation: q.explanation || '',
      answer_status: q.answer_status || 'final'
    },
    note: '每日一题仅用于学习；真题版权归原主办方，详见 /api/v1/rights.json'
  };
}

function build() {
  const catalog = readJSON('data/catalog.json', {});
  const stats = readJSON('data/stats.json', {});
  const changes = readJSON('data/answer-changes.json', { schema_version: 1, changes: [] });
  const realPapers = readJSON('data/real-papers.json', { papers: [] });
  const rights = readJSON('data/rights.json', {});
  const corrections = readJSON('data/corrections.json', {});
  // 使用数据自身版本日期，保证 --check 可复现（不随构建时刻变化）
  const generatedAt = String(catalog.generated_at || stats.site_updated_at || new Date().toISOString().slice(0, 10));

  const files = {
    'catalog.json': catalog,
    'stats.json': stats,
    'answer-changes.json': {
      schema_version: changes.schema_version || 1,
      updated_at: changes.updated_at || null,
      changes: Array.isArray(changes.changes) ? changes.changes : []
    },
    'official-papers.json': {
      generated_at: realPapers.generated_at || null,
      papers: (realPapers.papers || []).map((p) => ({
        key: p.key,
        year: p.year,
        title: p.title,
        supported: !!p.supported,
        complete: !!p.complete,
        question_count: p.question_count,
        total: p.total,
        voided_count: p.voided_count || 0,
        answer_status: p.answer_status || 'final',
        official_url: p.official_url || ''
      }))
    },
    'rights.json': {
      project: rights.project || {},
      updated_at: rights.updated_at || null,
      pools: rights.pools || {}
    },
    'corrections.json': {
      schema_version: corrections.schema_version || 1,
      updated_at: corrections.updated_at || null,
      summary: corrections.summary || {},
      corrections: corrections.corrections || [],
      duplicate_groups: corrections.duplicate_groups || []
    },
    'daily-question.json': dailyQuestion(generatedAt.slice(0, 10))
  };
  const index = {
    schema_version: 1,
    generated_at: generatedAt,
    name: 'TATABOX 公开只读接口',
    auth_required: false,
    cors: '*',
    endpoints: ['index.json'].concat(Object.keys(files)).map((f) => ({ path: '/api/v1/' + f, url: '/api/v1/' + f })),
    rss: '/rss.xml',
    note: '静态只读 JSON；无需登录；答案/规则变更与校勘记录随发布更新。'
  };
  files['index.json'] = index;

  // RSS：答案变更 + 校勘记录（无变更时给出索引条目，避免空 feed）
  const items = [];
  (files['answer-changes.json'].changes || []).forEach((c) => {
    const id = c.question_id || c.id || 'change';
    items.push({
      title: '官方答案/规则变更：' + id,
      link: '/api/v1/answer-changes.json',
      guid: 'change-' + id + '-' + (c.id || ''),
      pubDate: new Date(c.effective_at || c.updated_at || generatedAt).toUTCString(),
      description: JSON.stringify(c).slice(0, 500)
    });
  });
  (files['corrections.json'].corrections || []).slice(0, 20).forEach((c, i) => {
    items.push({
      title: '校勘记录：' + (c.question_id || c.id || ('#' + (i + 1))),
      link: '/api/v1/corrections.json',
      guid: 'correction-' + (c.question_id || c.id || i) + '-' + (c.type || ''),
      pubDate: new Date(c.date || generatedAt).toUTCString(),
      description: String(c.note || c.after || c.type || '').slice(0, 300)
    });
  });
  if (!items.length) {
    items.push({
      title: 'TATABOX 数据接口已上线',
      link: '/api/v1/index.json',
      guid: 'index-' + generatedAt.slice(0, 10),
      pubDate: new Date(generatedAt).toUTCString(),
      description: '公开只读接口与数据版本信息。'
    });
  }
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const rss = '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<rss version="2.0"><channel>' +
    '<title>TATABOX 官方答案与数据变更</title>' +
    '<link>/</link>' +
    '<description>官方答案/规则变更、真题校勘与数据版本（只读）</description>' +
    '<language>zh-CN</language>' +
    items.slice(0, 30).map((it) => '<item>' +
      '<title>' + esc(it.title) + '</title>' +
      '<link>' + esc(it.link) + '</link>' +
      '<guid isPermaLink="false">' + esc(it.guid) + '</guid>' +
      '<pubDate>' + esc(it.pubDate) + '</pubDate>' +
      '<description>' + esc(it.description) + '</description>' +
      '</item>').join('') +
    '</channel></rss>\n';

  return { files, rss };
}

function main() {
  const check = process.argv.includes('--check');
  const { files, rss } = build();
  if (check) {
    for (const [name, data] of Object.entries(files)) {
      const p = path.join(OUT_DIR, name);
      if (!fs.existsSync(p) || fs.readFileSync(p, 'utf8') !== stableStringify(data)) {
        console.error('[open-api] api/v1/' + name + ' 已过期，请运行 npm run build:openapi');
        process.exit(1);
      }
    }
    const rssPath = path.join(ROOT, 'rss.xml');
    if (!fs.existsSync(rssPath) || fs.readFileSync(rssPath, 'utf8') !== rss) {
      console.error('[open-api] rss.xml 已过期，请运行 npm run build:openapi');
      process.exit(1);
    }
    console.log(`[open-api] 校验通过：${Object.keys(files).length} 个端点 + rss.xml`);
    return;
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const [name, data] of Object.entries(files)) {
    fs.writeFileSync(path.join(OUT_DIR, name), stableStringify(data), 'utf8');
  }
  fs.writeFileSync(path.join(ROOT, 'rss.xml'), rss, 'utf8');
  console.log(`[open-api] 已生成 ${Object.keys(files).length} 个端点 + rss.xml`);
}

main();
