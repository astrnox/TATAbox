#!/usr/bin/env node
/**
 * P1-10：部署安全头与只读接口自检（不依赖线上网络）
 * 校验 _headers 是否包含 HSTS/XCTO/XFO/frame-ancestors/Referrer-Policy/Permissions-Policy，
 * 以及 api/v1/*.json、rss.xml 是否存在且带 CORS/缓存头配置。
 * 用法：node scripts/verify-deploy-headers.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const errors = [];
const headersPath = path.join(ROOT, '_headers');
if (!fs.existsSync(headersPath)) {
  errors.push('缺少 _headers');
} else {
  const text = fs.readFileSync(headersPath, 'utf8');
  const required = [
    'Strict-Transport-Security',
    'X-Content-Type-Options: nosniff',
    'X-Frame-Options: DENY',
    "frame-ancestors 'none'",
    'Referrer-Policy',
    'Permissions-Policy'
  ];
  required.forEach((h) => {
    if (text.indexOf(h) < 0) errors.push('_headers 缺少安全头：' + h);
  });
  if (!/\/api\/\*/.test(text) || !/Access-Control-Allow-Origin:\s*\*/.test(text)) {
    errors.push('_headers 缺少 /api/* 的 CORS 配置（Access-Control-Allow-Origin: *）');
  }
  if (!/\/rss\.xml/.test(text)) {
    errors.push('_headers 缺少 /rss.xml 缓存/跨域配置');
  }
}

const apiDir = path.join(ROOT, 'api', 'v1');
const requiredFiles = ['index.json', 'catalog.json', 'stats.json', 'answer-changes.json', 'official-papers.json', 'rights.json', 'corrections.json', 'daily-question.json'];
requiredFiles.forEach((f) => {
  if (!fs.existsSync(path.join(apiDir, f))) errors.push('缺少只读接口文件 api/v1/' + f);
});
if (!fs.existsSync(path.join(ROOT, 'rss.xml'))) errors.push('缺少 rss.xml');

if (errors.length) {
  console.error('[verify-deploy-headers] 失败：');
  errors.forEach((e) => console.error('  - ' + e));
  process.exit(1);
}
console.log('[verify-deploy-headers] 通过：安全头齐全，只读接口 ' + requiredFiles.length + ' 个 + rss.xml 就绪');
console.log('  注意：GitHub Pages 不会应用 _headers；迁移到 Cloudflare Pages/国内云后需用 curl -I 复验。');
