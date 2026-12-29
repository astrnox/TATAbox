#!/usr/bin/env node
'use strict';
/*
 * inject-builtin-key.js — 内置 AI Key 构建期注入（GitHub Actions secret → dist 产物）
 *
 * 背景：TATABOX 是静态站，源码里的任何 Key 都会进 git；改为
 *   1) 源码 js/core/config.js 只保留占位符 __BQ_BUILTIN_KEY__；
 *   2) CI（deploy-pages.yml）读取 secrets.ZHIPU_API_KEY 环境变量；
 *   3) 本脚本在 build:prod 期间把 Key 写进 dist/js/core/config.js。
 * 没有环境变量时写入空串（= 未配置，前端走「配置 Key」引导），绝不回填占位符。
 *
 * 用法：
 *   node scripts/inject-builtin-key.js            # 注入 dist/js/core/config.js（build-prod 调用）
 *   node scripts/inject-builtin-key.js <文件路径>  # 注入指定文件
 *   node scripts/inject-builtin-key.js --check <文件>  # 断言文件中只有占位符/空值（CI 防真 Key 进 git）
 *
 * 环境变量：ZHIPU_API_KEY（GitHub Actions → Settings → Secrets → ZHIPU_API_KEY）
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_TARGET = path.join(ROOT, 'dist', 'js', 'core', 'config.js');
const PLACEHOLDER = '__BQ_BUILTIN_KEY__';
// 匹配（含 esbuild 压缩后的）AI_BUILTIN_ZHIPU_KEY: "..." / '...'
const KEY_RE = /AI_BUILTIN_ZHIPU_KEY\s*:\s*("[^"]*"|'[^']*')/;

function readEnvKey() {
  const k = (process.env.ZHIPU_API_KEY || '').trim();
  if (!k) return '';
  if (k.length < 8) {
    console.error('[inject-key] ZHIPU_API_KEY 长度异常（<8），疑似配置错误，中止注入');
    process.exit(1);
  }
  if (k === PLACEHOLDER || k.indexOf('__BQ_') === 0) {
    console.error('[inject-key] ZHIPU_API_KEY 是占位符，中止注入');
    process.exit(1);
  }
  return k;
}

function checkSource(file) {
  const src = fs.readFileSync(file, 'utf8');
  const m = KEY_RE.exec(src);
  if (!m) {
    console.error('[inject-key] --check 失败：' + file + ' 中找不到 AI_BUILTIN_ZHIPU_KEY 字段');
    process.exit(1);
  }
  const value = m[1].slice(1, -1);
  if (value && value !== PLACEHOLDER) {
    console.error('[inject-key] --check 失败：' + file + ' 含疑似真实 Key（仅允许占位符或空串）');
    process.exit(1);
  }
  console.log('[inject-key] --check 通过：' + path.relative(ROOT, file) + ' 仅含占位符/空值');
}

function inject(file) {
  if (!fs.existsSync(file)) {
    console.error('[inject-key] 目标不存在：' + file + '（请先运行 npm run build:prod）');
    process.exit(1);
  }
  const src = fs.readFileSync(file, 'utf8');
  if (!KEY_RE.test(src)) {
    console.error('[inject-key] 目标中找不到 AI_BUILTIN_ZHIPU_KEY 字段：' + file);
    process.exit(1);
  }
  const key = readEnvKey();
  const out = src.replace(KEY_RE, 'AI_BUILTIN_ZHIPU_KEY:' + JSON.stringify(key));
  fs.writeFileSync(file, out, 'utf8');
  if (key) {
    console.log('[inject-key] 已注入内置 Key（来源 ZHIPU_API_KEY，' + key.slice(0, 4) + '****）→ ' + path.relative(ROOT, file));
  } else {
    console.log('[inject-key] 未设置 ZHIPU_API_KEY，dist 内置 Key 置空（前端将引导用户自配 Key）');
  }
}

function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--check') {
    const target = args[1] || path.join(ROOT, 'js', 'core', 'config.js');
    checkSource(target);
    return;
  }
  const target = args[0] ? path.resolve(args[0]) : DEFAULT_TARGET;
  inject(target);
}

main();
