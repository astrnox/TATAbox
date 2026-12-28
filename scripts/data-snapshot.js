#!/usr/bin/env node
/**
 * 数据快照 / 回滚工具（P0-11）。
 *
 * 用法：
 *   node scripts/data-snapshot.js snapshot [--name 2026-12-28-p0-baseline]
 *   node scripts/data-snapshot.js restore  <name>
 *   node scripts/data-snapshot.js list
 *
 * 快照以 gzip 存放于 data/snapshots/<name>/，manifest.json 记录 SHA-256 与大小。
 * 覆盖：resource/all.json、resource/count.json、data/real-papers.json、data/stats.json、data/rights.json。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const BASE = path.join(ROOT, 'data', 'snapshots');
const FILES = [
  'resource/all.json',
  'resource/count.json',
  'data/real-papers.json',
  'data/stats.json',
  'data/rights.json',
  'data/answer-changes.json'
];

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function snapshot(name) {
  const dir = path.join(BASE, name);
  fs.mkdirSync(dir, { recursive: true });
  const manifest = { schema_version: 1, name, created_at: new Date().toISOString(), files: {} };
  for (const rel of FILES) {
    const src = path.join(ROOT, rel);
    if (!fs.existsSync(src)) continue;
    const raw = fs.readFileSync(src);
    const gz = zlib.gzipSync(raw, { level: 9 });
    const out = path.join(dir, rel + '.gz');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, gz);
    manifest.files[rel] = { sha256: sha256(raw), size: raw.length, gzip_size: gz.length, file: rel + '.gz' };
  }
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log(`[data-snapshot] 已创建 ${name}（${Object.keys(manifest.files).length} 个文件）`);
  return dir;
}

function restore(name) {
  const dir = path.join(BASE, name);
  const manifestPath = path.join(dir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    console.error(`[data-snapshot] 找不到快照：${name}`);
    process.exit(1);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  for (const [rel, info] of Object.entries(manifest.files || {})) {
    const gzPath = path.join(dir, info.file);
    if (!fs.existsSync(gzPath)) {
      console.error(`[data-snapshot] 快照缺文件：${rel}`);
      process.exit(1);
    }
    const raw = zlib.gunzipSync(fs.readFileSync(gzPath));
    if (sha256(raw) !== info.sha256) {
      console.error(`[data-snapshot] SHA-256 不匹配：${rel}`);
      process.exit(1);
    }
    const dest = path.join(ROOT, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, raw);
    console.log(`[data-snapshot] 已恢复 ${rel}`);
  }
  console.log(`[data-snapshot] 回滚完成：${name}`);
}

function list() {
  if (!fs.existsSync(BASE)) {
    console.log('[data-snapshot] 暂无快照');
    return;
  }
  for (const name of fs.readdirSync(BASE).sort()) {
    const mf = path.join(BASE, name, 'manifest.json');
    if (!fs.existsSync(mf)) continue;
    const m = JSON.parse(fs.readFileSync(mf, 'utf8'));
    console.log(`${name}  ${m.created_at || ''}  files=${Object.keys(m.files || {}).length}`);
  }
}

function main() {
  const cmd = process.argv[2] || 'list';
  const nameIdx = process.argv.indexOf('--name');
  if (cmd === 'snapshot') {
    const name = nameIdx >= 0 && process.argv[nameIdx + 1]
      ? process.argv[nameIdx + 1]
      : new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    snapshot(name);
  } else if (cmd === 'restore') {
    const name = process.argv[3];
    if (!name) {
      console.error('用法：node scripts/data-snapshot.js restore <name>');
      process.exit(1);
    }
    restore(name);
  } else if (cmd === 'list') {
    list();
  } else {
    console.error('用法：node scripts/data-snapshot.js snapshot [--name xxx] | restore <name> | list');
    process.exit(1);
  }
}

main();
