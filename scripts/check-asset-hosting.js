#!/usr/bin/env node
/**
 * TATABOX — 大资产托管体检（Issue #230，dry-run）
 *
 * 目的：Issue #230 要把视频/大图等二进制资产迁到专用资产 repo（或对象存储 + CDN）。
 * 本脚本不改动、不删除任何文件，只回答三个问题：
 *   1. 仓库里还有多少 ≥ 阈值的二进制资产？分布在哪些目录？
 *   2. 哪些文件最值得先迁（按体积降序的迁移清单）？
 *   3. 合计是否已超过需要动手的阈值（默认 50 MB）？
 *
 * 用法：
 *   node scripts/check-asset-hosting.js                 # 人类可读报告
 *   node scripts/check-asset-hosting.js --json          # 机器可读（stdout 只有 JSON）
 *   node scripts/check-asset-hosting.js --min-file-mb=2 --max-mb=100
 *
 * 退出码：始终 0（纯报告，不阻断 CI；体积硬门禁仍是 scripts/check-repo-size.js）。
 *
 * 注意：若工作区是 sparse-checkout 或未拉取 Git LFS，videos/assets/resource
 * 可能不在磁盘上，扫描结果会偏小——报告末尾会显式提示。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

const argv = process.argv.slice(2);
const JSON_OUT = argv.includes('--json');

function numArg(name, fallback) {
  const hit = argv.find((v) => v.startsWith('--' + name + '='));
  if (!hit) return fallback;
  const n = Number(hit.split('=')[1]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

const MIN_FILE_MB = numArg('min-file-mb', 1); // 单文件候选阈值
const MAX_TOTAL_MB = numArg('max-mb', 50); // 合计提示阈值

const MB = 1024 * 1024;

/* 二进制资产扩展名（js/css/json/文本不入候选：它们参与 SW 缓存版本与构建压缩） */
const BINARY_EXT = new Set([
  '.mp4', '.webm', '.ogv', '.mov', '.m4v', '.mkv', '.avi',
  '.mp3', '.wav', '.ogg', '.m4a',
  '.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.tif', '.tiff',
  '.pdf', '.zip', '.gz', '.7z', '.tar',
  '.woff2', '.woff', '.ttf', '.otf',
  '.wasm'
]);

const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'coverage', '.trae', '.vscode', '.idea']);

/* 体积大的聚合目录，按「一级/二级」汇总更有指导性（如 data/pdb 而不是 data） */
const AGGREGATE_ROOTS = new Set(['data', 'assets', 'resource', 'images', 'videos', 'fonts', 'media', 'js']);

/* 预期资产目录：缺失时报出来，避免稀疏检出被误读成「仓库很轻」 */
const EXPECTED_ASSET_DIRS = ['videos', 'images', 'assets', 'resource'];

function walk(dir, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    return out;
  }
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(path.join(dir, entry.name), out);
    } else if (entry.isFile()) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

function bucketOf(rel) {
  const parts = rel.split('/');
  if (parts.length === 1) return '(根目录)';
  if (parts.length > 2 && AGGREGATE_ROOTS.has(parts[0])) return parts[0] + '/' + parts[1];
  return parts[0];
}

const files = walk(ROOT, []);
const totalBytes = files.reduce((sum, abs) => {
  try {
    return sum + fs.statSync(abs).size;
  } catch (e) {
    return sum;
  }
}, 0);

const candidates = [];
for (const abs of files) {
  if (!BINARY_EXT.has(path.extname(abs).toLowerCase())) continue;
  let size = 0;
  try {
    size = fs.statSync(abs).size;
  } catch (e) {
    continue;
  }
  if (size < MIN_FILE_MB * MB) continue;
  candidates.push({ path: path.relative(ROOT, abs).split(path.sep).join('/'), bytes: size });
}
candidates.sort((a, b) => b.bytes - a.bytes);

const candidateBytes = candidates.reduce((s, c) => s + c.bytes, 0);
const bucketMap = new Map();
for (const c of candidates) {
  const key = bucketOf(c.path);
  const cur = bucketMap.get(key) || { dir: key, files: 0, bytes: 0 };
  cur.files++;
  cur.bytes += c.bytes;
  bucketMap.set(key, cur);
}
const buckets = Array.from(bucketMap.values()).sort((a, b) => b.bytes - a.bytes);

const missingDirs = EXPECTED_ASSET_DIRS.filter((d) => !fs.existsSync(path.join(ROOT, d)));
const overThreshold = candidateBytes > MAX_TOTAL_MB * MB;

function fmtMb(bytes) {
  return (bytes / MB).toFixed(2) + ' MB';
}

if (JSON_OUT) {
  const payload = {
    root: ROOT,
    thresholds: { minFileMb: MIN_FILE_MB, maxTotalMb: MAX_TOTAL_MB },
    scannedFiles: files.length,
    scannedBytes: totalBytes,
    totalFiles: candidates.length,
    totalBytes: candidateBytes,
    overThreshold,
    buckets,
    candidates,
    missingAssetDirs: missingDirs
  };
  process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
} else {
  console.log('[asset-hosting] 扫描 ' + ROOT + '（跳过 .git/node_modules/dist/coverage）');
  console.log('[asset-hosting] 共 ' + files.length + ' 个文件，' + fmtMb(totalBytes) + '；单文件候选阈值 ' + MIN_FILE_MB + ' MB');
  console.log('[asset-hosting] 命中 ' + candidates.length + ' 个二进制资产，合计 ' + fmtMb(candidateBytes));

  if (!candidates.length) {
    console.log('[asset-hosting] 未发现达到阈值的二进制资产，当前无需迁移');
  } else {
    console.log('按目录汇总（体积降序）：');
    for (const b of buckets) {
      console.log('  ' + fmtMb(b.bytes).padStart(10) + '  ' + String(b.files).padStart(4) + ' 个  ' + b.dir + '/');
    }
    console.log('建议迁移清单（按体积降序，前 15 条）：');
    for (const c of candidates.slice(0, 15)) {
      console.log('  ' + fmtMb(c.bytes).padStart(10) + '  ' + c.path);
    }
    if (candidates.length > 15) {
      console.log('  …… 另有 ' + (candidates.length - 15) + ' 个文件，详见 --json');
    }
  }

  if (missingDirs.length) {
    console.log(
      '[asset-hosting] 注意：未检出目录 ' +
        missingDirs.map((d) => d + '/').join('、') +
        '（sparse-checkout 或 Git LFS 未拉取时扫描结果偏小，不代表仓库真的没有这些资产）'
    );
  }

  if (overThreshold) {
    console.log(
      '[asset-hosting] 合计 ' + fmtMb(candidateBytes) + ' 超过提示阈值 ' + MAX_TOTAL_MB +
        ' MB：建议按 docs/媒体资源迁移方案.md 迁出，并设置 TATABOX_ASSET_BASE 指向资产 repo/CDN'
    );
  } else {
    console.log('[asset-hosting] 合计 ' + fmtMb(candidateBytes) + ' ≤ 阈值 ' + MAX_TOTAL_MB + ' MB，暂不需要强制迁移');
  }
  console.log('[asset-hosting] 本脚本只报告，不会移动或删除任何文件');
}

process.exit(0);
