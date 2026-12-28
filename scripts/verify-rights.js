#!/usr/bin/env node
/**
 * 校验 data/rights.json 覆盖 data/stats.json 中的全部题池，且字段完整。
 *
 * 目的（P0-1）：
 *   - 防止新增题池后忘记登记权属/许可；
 *   - 防止第三方真题被误标为可商用；
 *   - 让「版权与下架政策」有可机读的事实源。
 *
 * 用法：node scripts/verify-rights.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function readJSON(rel) {
  const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/^\uFEFF/, '');
  return JSON.parse(raw);
}

function main() {
  const errors = [];
  let stats;
  let rights;
  try {
    stats = readJSON('data/stats.json');
  } catch (e) {
    console.error('[verify-rights] 无法读取 data/stats.json：' + e.message);
    process.exit(1);
  }
  try {
    rights = readJSON('data/rights.json');
  } catch (e) {
    console.error('[verify-rights] 无法读取 data/rights.json：' + e.message);
    process.exit(1);
  }

  if (!rights.project || rights.project.official !== false) {
    errors.push('data/rights.json 缺少 project.official=false 的非官方声明');
  }
  if (!rights.project || !rights.project.takedown_policy) {
    errors.push('data/rights.json 缺少 project.takedown_policy（下架政策）');
  }
  if (!rights.pools || typeof rights.pools !== 'object') {
    errors.push('data/rights.json 缺少 pools 对象');
  }

  const poolKeys = Object.keys((stats && stats.question_sources) || {});
  const required = ['rights_holder', 'license_spdx', 'commercial_use_allowed', 'attribution_text', 'takedown_on_request'];
  for (const key of poolKeys) {
    const p = rights.pools && rights.pools[key];
    if (!p) {
      errors.push(`题池 ${key} 未在 data/rights.json 中登记`);
      continue;
    }
    for (const field of required) {
      if (p[field] === undefined || p[field] === null || p[field] === '') {
        errors.push(`题池 ${key} 缺少字段 ${field}`);
      }
    }
    if (typeof p.commercial_use_allowed !== 'boolean') {
      errors.push(`题池 ${key} 的 commercial_use_allowed 必须是布尔值`);
    }
    if (typeof p.takedown_on_request !== 'boolean') {
      errors.push(`题池 ${key} 的 takedown_on_request 必须是布尔值`);
    }
    if (p.hidden !== undefined && typeof p.hidden !== 'boolean') {
      errors.push(`题池 ${key} 的 hidden 必须是布尔值（缺省视为 false）`);
    }
  }

  // 第三方真题池不得标为可商用
  const thirdParty = ['league_pool', 'ibo_pool', 'provincial_pool'];
  for (const key of thirdParty) {
    const p = rights.pools && rights.pools[key];
    if (p && p.commercial_use_allowed === true) {
      errors.push(`第三方题池 ${key} 不得标为 commercial_use_allowed=true`);
    }
  }

  if (errors.length) {
    console.error('[verify-rights] 失败：');
    errors.forEach((e) => console.error('  - ' + e));
    process.exit(1);
  }

  const hiddenPools = poolKeys.filter((k) => rights.pools && rights.pools[k] && rights.pools[k].hidden === true);
  console.log('[verify-rights] 通过');
  console.log(`  pools=${poolKeys.length} 官方声明=非官方 下架政策=已登记 已隐藏=${hiddenPools.length ? hiddenPools.join(',') : '无'}`);
}

main();
