#!/usr/bin/env node
/**
 * 按来源一键隐藏 / 恢复题池（P0-1 下架预案）。
 *
 * 修改 data/rights.json 中 pools.<key>.hidden，前端加载练习/模考题目时会跳过
 * hidden=true 的题池；一次配置切换即可按来源整体隐藏，无需逐题删除。
 *
 * 用法：
 *   node scripts/rights-toggle.js <poolKey> hide
 *   node scripts/rights-toggle.js <poolKey> show
 *   node scripts/rights-toggle.js list
 * 或：
 *   npm run rights:hide -- league_pool
 *   npm run rights:show -- league_pool
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const FILE = path.join(ROOT, 'data', 'rights.json');

function read() {
  return JSON.parse(fs.readFileSync(FILE, 'utf8').replace(/^\uFEFF/, ''));
}

function write(data) {
  data.updated_at = new Date().toISOString().slice(0, 10);
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

function main() {
  const args = process.argv.slice(2).filter(Boolean);
  const rights = read();
  const pools = rights.pools || {};

  if (args[0] === 'list' || args.length === 0) {
    console.log('[rights-toggle] 题池列表（hidden=true 表示已隐藏/下架）：');
    Object.keys(pools).forEach((key) => {
      const p = pools[key];
      console.log(`  ${key}: hidden=${p.hidden === true} — ${p.label || ''}`);
    });
    return;
  }

  // 兼容 npm run rights:hide -- league_pool / rights:show -- league_pool
  let action = args[0];
  let key = args[1];
  if (action === 'hide' || action === 'show') {
    key = args[1] || '';
  } else {
    // node rights-toggle.js league_pool hide
    const tmp = action;
    action = args[1];
    key = tmp;
  }

  if (!key || !pools[key]) {
    console.error('[rights-toggle] 未知题池：' + (key || '(空)'));
    console.error('  可用题池：' + Object.keys(pools).join(', '));
    process.exit(1);
  }
  if (action !== 'hide' && action !== 'show') {
    console.error('[rights-toggle] 动作必须是 hide 或 show（收到：' + action + '）');
    process.exit(1);
  }

  const next = action === 'hide';
  if (pools[key].hidden === next) {
    console.log(`[rights-toggle] ${key} 已经是 hidden=${next}，无需修改`);
    return;
  }
  pools[key].hidden = next;
  write(rights);
  console.log(`[rights-toggle] 已${next ? '隐藏' : '恢复'}题池 ${key}（pools.${key}.hidden=${next}）`);
  console.log('  前端下次加载题库/练习页时生效；建议同时重新运行 npm test / 部署。');
}

main();
