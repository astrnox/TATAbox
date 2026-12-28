#!/usr/bin/env node
/**
 * 校验对外文案不再出现已知的误导/越权表述（P0-1 / P0-2 / P0-5 回归门禁）。
 *
 * 只扫描站点真正对外展示/加载的文件，不扫描 docs/ 与历史报告，
 * 避免把分析文档里的引用误判为线上文案。
 *
 * 用法：node scripts/verify-claims.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

const CHECKS = [
  {
    file: 'README.md',
    forbidden: [
      { re: /收取学费不受限制/, label: '「辅导班收取学费不受限制」越权许可表述' },
      { re: /销售的是教学服务而非内容/, label: '「销售的是教学服务而非内容」越权许可表述' },
      { re: /须与版权所有者\s*\*\*astrnox\*\*\s*另行签订商业授权协议/, label: '「商用授权找 astrnox」越权代理表述' },
      { re: /内容默认禁止商业用途。如需将题库、PDF、动画等用于商业场景/, label: '把第三方题库整体纳入商业授权范围' }
    ],
    required: [
      { re: /非官方/, label: '缺少「非官方」声明' },
      { re: /版权归原主办方/, label: '缺少「版权归原主办方」声明' }
    ]
  },
  {
    file: 'README-en.md',
    forbidden: [
      { re: /tuition.*not restricted/i, label: '英文 README 中「学费不受限」越权表述' },
      { re: /commercial license.*astrnox/i, label: '英文 README 中「商用授权找 astrnox」越权表述' }
    ]
  },
  {
    file: 'index.html',
    forbidden: [
      { re: /\d+\s*道生物竞赛真题/, label: '首页把全部可练题称为「生物竞赛真题」' },
      { re: /<span class="hq-tag-score">3 分<\/span>/, label: '首页每日一题分值标签仍为 3 分（应为子项 1 分制）' },
      { re: /全真模拟/, label: '首页仍使用「全真模拟」误导性文案' }
    ]
  },
  {
    file: 'quiz.html',
    forbidden: [
      { re: /全真模拟/, label: '试题页仍使用「全真模拟」误导性文案' }
    ]
  },
  {
    file: 'js/pages/exam.js',
    forbidden: [
      { re: /2025 年全国中学生生物学联赛/, label: '模考页仍把模拟卷标为 2025 年全国联赛' },
      { re: /2024 联赛模拟卷/, label: '仍存在「2024 联赛模拟卷」假年份命名' },
      { re: /2025 联赛模拟卷/, label: '仍存在「2025 联赛模拟卷」假年份命名' },
      { re: /每个子选项 0\.5 分/, label: '模考说明仍写「每个子选项 0.5 分」' },
      { re: /严格按照2025联赛比例/, label: '仍声称「严格按照 2025 联赛比例」' },
      { re: /全真模拟考试/, label: '仍使用「全真模拟考试」误导性徽章' }
    ]
  }
];

function read(rel) {
  const p = path.join(ROOT, rel);
  if (!fs.existsSync(p)) return null;
  return fs.readFileSync(p, 'utf8');
}

function main() {
  const errors = [];
  for (const check of CHECKS) {
    const text = read(check.file);
    if (text === null) {
      errors.push(`缺少文件：${check.file}`);
      continue;
    }
    const lines = text.split(/\r?\n/);
    for (const rule of check.forbidden || []) {
      lines.forEach((line, i) => {
        if (rule.re.test(line)) {
          errors.push(`${check.file}:${i + 1} 命中「${rule.label}」：${line.trim().slice(0, 120)}`);
        }
      });
    }
    for (const rule of check.required || []) {
      if (!rule.re.test(text)) {
        errors.push(`${check.file} 缺少必要声明：「${rule.label}」`);
      }
    }
  }

  if (!fs.existsSync(path.join(ROOT, 'data', 'rights.json'))) {
    errors.push('缺少 data/rights.json（版权与许可事实源）');
  }

  if (errors.length) {
    console.error('[verify-claims] 失败：');
    errors.forEach((e) => console.error('  - ' + e));
    process.exit(1);
  }
  console.log('[verify-claims] 通过：未发现已知误导/越权文案');
}

main();
