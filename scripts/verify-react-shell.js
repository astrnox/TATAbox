#!/usr/bin/env node
'use strict';
/**
 * verify-react-shell.js —— P1-7 React 轻壳（Vite + React + LegacyRoute 适配层）产物校验
 *
 * 校验项：
 *  1. web/ 构建产物存在（react-dist/index.html、assets/*、react-legacy-bridge.js）
 *  2. 入口 HTML <script> 标签 ≤ 20（含内联主题脚本与 module 入口）
 *  3. 内联脚本与 CSP 中的 sha256 一致（生产 CSP 不放行 'unsafe-inline'）
 *  4. React 路由表覆盖 js/core/app-routes.js 全部路由 + 任务要求的关键路由（含 /wiki、/resources）
 *  5. 适配层确实引用 legacy 模块（loadModule / initXxx / renderXxx / 核心脚本清单）
 *  6. 产物体积摘要（raw / gzip，首屏入口与总产物）
 *
 * 用法：
 *   node scripts/verify-react-shell.js           # 仅校验（产物不存在则失败并提示）
 *   node scripts/verify-react-shell.js --build   # 先在 web/ 下执行 npm run build，再校验
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const WEB_DIR = path.join(ROOT, 'web');
const DIST = path.join(ROOT, 'react-dist');

const KEY_ROUTES = [
  '/', '/practice', '/exam', '/wrongbook', '/review', '/cards', '/study', '/dashboard',
  '/user', '/community', '/tutor', '/videos', '/wiki', '/resources', '/stats', '/rights', '/privacy'
];

const MAX_SCRIPT_TAGS = 20;

const errors = [];
const warnings = [];
const pass = (msg) => console.log('  [PASS] ' + msg);
const fail = (msg) => { errors.push(msg); console.log('  [FAIL] ' + msg); };
const warn = (msg) => { warnings.push(msg); console.log('  [WARN] ' + msg); };

function walk(dir, out) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

function kb(n) {
  return (n / 1024).toFixed(1) + ' KB';
}

function parseRouteKeys(source, pattern) {
  const keys = new Set();
  let m;
  while ((m = pattern.exec(source)) !== null) keys.add(m[1]);
  return keys;
}

console.log('== P1-7 React 轻壳产物校验 ==');

if (process.argv.includes('--build')) {
  console.log('\n[build] 在 web/ 下执行 npm run build ...');
  execSync('npm run build', { cwd: WEB_DIR, stdio: 'inherit' });
}

// ---------- 1. 构建产物存在 ----------
console.log('\n[1/6] 构建产物存在性');
const distIndex = path.join(DIST, 'index.html');
if (!fs.existsSync(distIndex)) {
  fail('缺少 react-dist/index.html —— 请先运行 cd web && npm run build，或执行 node scripts/verify-react-shell.js --build');
} else {
  pass('react-dist/index.html 存在');
}

if (fs.existsSync(DIST)) {
  const files = walk(DIST, []);
  const assetsDir = path.join(DIST, 'assets');
  if (fs.existsSync(assetsDir) && fs.readdirSync(assetsDir).length > 0) pass('react-dist/assets/ 非空');
  else fail('react-dist/assets/ 不存在或为空');

  const hasBridge = files.some((f) => path.basename(f) === 'react-legacy-bridge.js');
  if (hasBridge) pass('react-legacy-bridge.js 已随 public/ 复制到产物根目录');
  else fail('缺少 react-legacy-bridge.js（web/public 下的 legacy 运行时桥未进入产物）');

  if (files.some((f) => /assets\/index-[A-Za-z0-9_-]+\.js$/.test(f.replace(/\\/g, '/')))) pass('入口 JS 使用 hash 文件名');
  else fail('未发现 assets/index-<hash>.js 入口产物');

  if (files.some((f) => /assets\/index-[A-Za-z0-9_-]+\.css$/.test(f.replace(/\\/g, '/')))) pass('入口 CSS 使用 hash 文件名');
  else warn('未发现 assets/index-<hash>.css（样式可能内联或缺失）');
}

if (errors.length && !fs.existsSync(distIndex)) {
  console.log('\n校验中止：请先构建产物。');
  process.exit(1);
}

// ---------- 2. 入口 HTML script 标签数量 ----------
console.log('\n[2/6] 入口 HTML <script> 标签数量');
const html = fs.readFileSync(distIndex, 'utf8');
const scriptTags = html.match(/<script\b[^>]*>/gi) || [];
const externalScripts = scriptTags.filter((t) => /\bsrc=/.test(t));
const inlineScripts = scriptTags.filter((t) => !/\bsrc=/.test(t));
if (scriptTags.length <= MAX_SCRIPT_TAGS) {
  pass(`<script> 标签共 ${scriptTags.length} 个（≤ ${MAX_SCRIPT_TAGS}；外链 ${externalScripts.length}，内联 ${inlineScripts.length}）`);
} else {
  fail(`<script> 标签共 ${scriptTags.length} 个，超过预算 ${MAX_SCRIPT_TAGS}`);
}
externalScripts.forEach((t) => console.log('        - ' + t));

// ---------- 3. CSP 与内联脚本 hash ----------
console.log('\n[3/6] CSP 与内联脚本一致性');
const cspMatch = html.match(/<meta http-equiv="Content-Security-Policy" content="([\s\S]*?)">/i);
if (!cspMatch) {
  fail('入口 HTML 缺少 Content-Security-Policy meta');
} else {
  const csp = cspMatch[1];
  if (/script-src[^;]*'unsafe-inline'/.test(csp)) fail("生产 CSP 的 script-src 不应包含 'unsafe-inline'");
  else pass("生产 CSP 的 script-src 不含 'unsafe-inline'");
  const inlineBodies = [];
  const inlineRe = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let im;
  while ((im = inlineRe.exec(html)) !== null) inlineBodies.push(im[1]);
  if (inlineBodies.length === 0) {
    warn('未发现内联脚本（主题初始化可能已外置）');
  } else {
    let allOk = true;
    inlineBodies.forEach((body) => {
      const hash = 'sha256-' + crypto.createHash('sha256').update(body, 'utf8').digest('base64');
      if (!csp.includes("'" + hash + "'")) {
        allOk = false;
        fail('内联脚本 hash 未出现在 CSP 中: ' + hash);
      }
    });
    if (allOk) pass(`内联脚本 sha256 与 CSP 匹配（${inlineBodies.length} 个）`);
  }
}

// ---------- 4. 路由覆盖 ----------
console.log('\n[4/6] 路由覆盖（对比 js/core/app-routes.js）');
const appRoutesPath = path.join(ROOT, 'js/core/app-routes.js');
const reactRoutesPath = path.join(WEB_DIR, 'src/routes.jsx');
if (!fs.existsSync(appRoutesPath)) {
  fail('缺少 js/core/app-routes.js');
} else if (!fs.existsSync(reactRoutesPath)) {
  fail('缺少 web/src/routes.jsx');
} else {
  const appRoutesSrc = fs.readFileSync(appRoutesPath, 'utf8');
  const reactRoutesSrc = fs.readFileSync(reactRoutesPath, 'utf8');
  const appRouteKeys = parseRouteKeys(appRoutesSrc, /^\s{2}'(\/[^']*)'\s*:\s*\{/gm);
  const reactRouteKeys = parseRouteKeys(reactRoutesSrc, /^\s{2}'(\/[^']*)'\s*:\s*\{/gm);

  const missing = [...appRouteKeys].filter((k) => !reactRouteKeys.has(k));
  if (missing.length === 0) {
    pass(`app-routes.js 的 ${appRouteKeys.size} 个路由全部被 web/src/routes.jsx 覆盖`);
  } else {
    fail('React 路由表缺少: ' + missing.join(', '));
  }

  const missingKey = KEY_ROUTES.filter((k) => !reactRouteKeys.has(k));
  if (missingKey.length === 0) pass(`任务要求的关键路由全部覆盖（${KEY_ROUTES.length} 个，含 /wiki、/resources）`);
  else fail('缺少关键路由: ' + missingKey.join(', '));

  const extra = [...reactRouteKeys].filter((k) => !appRouteKeys.has(k));
  console.log(`        React 路由总数 ${reactRouteKeys.size}（app-routes ${appRouteKeys.size}，额外 ${extra.length}${extra.length ? ': ' + extra.join(', ') : ''}）`);
}

// ---------- 5. 适配层引用 legacy 模块 ----------
console.log('\n[5/6] LegacyRoute 适配层引用检查');
const adapterFiles = [
  'web/src/LegacyRoute.jsx',
  'web/src/legacy/legacyRender.js',
  'web/src/legacy/manifest.js',
  'web/src/legacy/assetLoader.js',
  'web/src/legacy/bridge.js',
  'web/src/legacy/legacyEntry.js',
  'web/src/main.jsx',
  'web/src/routes.jsx'
].map((rel) => path.join(ROOT, rel));
const missingAdapterFiles = adapterFiles.filter((f) => !fs.existsSync(f));
if (missingAdapterFiles.length) {
  fail('适配层文件缺失: ' + missingAdapterFiles.map((f) => path.relative(ROOT, f)).join(', '));
} else {
  const combined = adapterFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  const checks = [
    ['loadModule（复用 legacy 模块加载器）', /loadModule/],
    ['initPractice / initWrongbook / renderCardsPage 等 legacy 入口映射', /initPractice|initWrongbook|renderCardsPage/],
    ['reinitHomeComponents（首页 1:1 复用）', /reinitHomeComponents/],
    ['js/core/app-modules.js 脚本注入', /js\/core\/app-modules\.js/],
    ['js/core/app-routes.js 脚本注入', /js\/core\/app-routes\.js/],
    ['js/core/loader.js（题库加载器复用）', /js\/core\/loader\.js/],
    ['js/pages/home-quiz.js（首页每日一题复用）', /js\/pages\/home-quiz\.js/],
    ['js/algo/fsrs-algorithm.js（FSRS 复用）', /js\/algo\/fsrs-algorithm\.js/],
    ['按路由加载 legacy CSS（BASE_CSS / loadRouteAssets）', /BASE_CSS/],
    ['卸载清理（cleanupLegacyRoute）', /cleanupLegacyRoute/],
    ['回退旧版入口（legacy.html / ?legacy=1）', /legacy\.html|getLegacyEntry/]
  ];
  checks.forEach(([label, re]) => {
    if (re.test(combined)) pass(label);
    else fail('适配层未引用: ' + label);
  });
}

// ---------- 6. 产物体积摘要 ----------
console.log('\n[6/6] 产物体积摘要');
const distFiles = walk(DIST, []);
if (distFiles.length) {
  const rows = distFiles.map((f) => {
    const buf = fs.readFileSync(f);
    const gz = zlib.gzipSync(buf).length;
    return { rel: path.relative(DIST, f).replace(/\\/g, '/'), raw: buf.length, gz };
  }).sort((a, b) => b.raw - a.raw);
  const totalRaw = rows.reduce((s, r) => s + r.raw, 0);
  const totalGz = rows.reduce((s, r) => s + r.gz, 0);
  rows.forEach((r) => {
    console.log(`        ${String(r.raw).padStart(8)} B (gzip ${String(r.gz).padStart(7)} B)  ${r.rel}`);
  });
  console.log(`        --------`);
  console.log(`        合计 ${kb(totalRaw)}（gzip ${kb(totalGz)}），共 ${rows.length} 个文件`);

  // 首屏直出资源：index.html + 入口 JS/CSS + public 桥
  const entryRefs = [];
  const refRe = /(?:src|href)="\.\/([^"]+)"/g;
  let rm;
  while ((rm = refRe.exec(html)) !== null) entryRefs.push(rm[1]);
  const firstScreen = rows.filter((r) => r.rel === 'index.html' || r.rel === 'react-legacy-bridge.js' || entryRefs.includes(r.rel));
  const fsRaw = firstScreen.reduce((s, r) => s + r.raw, 0);
  const fsGz = firstScreen.reduce((s, r) => s + r.gz, 0);
  console.log(`        首屏直出（index.html + 入口 JS/CSS + 桥）：${kb(fsRaw)}（gzip ${kb(fsGz)}）`);
  console.log('        注：legacy CSS/JS 由适配层按路由从部署根目录按需加载，未计入上述 react-dist 体积。');
}

console.log('\n== 校验结果 ==');
if (errors.length === 0) {
  console.log(`全部通过（${warnings.length} 条警告）`);
  process.exit(0);
} else {
  console.log(`失败 ${errors.length} 项：`);
  errors.forEach((e) => console.log('  - ' + e));
  process.exit(1);
}
