/**
 * @jest-environment jsdom
 *
 * TATABOX — P1-4 模块 T 值诚实估算器单元测试
 *
 * 覆盖：
 *   1) 官方 T 值公式 T = 50 + 10 × (X − M) / SD，精确到 4 位小数；
 *   2) 非法输入 / 缺均值 / SD = 0 / 负 SD 返回 null（不伪造 T 值）；
 *   3) 敏感性区间：均分 ±5 与标准差 ±5 的 min/max，SD 始终 > 0；
 *   4) 样本内百分位边界（0 / 100 / 空样本 / 非法输入 / 忽略非数字）；
 *   5) 页面 renderTValuePage / initTValue：
 *      - 标题、公式、非官方水印/提示、来源与核查日期输入；
 *      - 无 M/SD 时只显示原始分与样本内百分位，不显示任何 T 值；
 *      - 有 M/SD 时显示四模块 T 值（4 位小数）与敏感性区间；
 *      - 逐模块 M/SD 覆盖统一值、统一值一键填入；
 *      - 错误提示与 aria-invalid；
 *      - 用户粘贴样本 / 清空 / 恢复内置示例；
 *      - 样式只注入一次，不修改共享 CSS。
 */
'use strict';

const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const TV = require(path.join(ROOT, 'js', 'core', 't-value.js'));

describe('P1-4 核心纯函数：calcT / formatT', () => {
  test('官方样例精确到 4 位小数：X=80, M=70, SD=10 → 60.0000', () => {
    expect(TV.calcT(80, 70, 10)).toBe(60);
    expect(TV.formatT(TV.calcT(80, 70, 10))).toBe('60.0000');
    expect(TV.formatT(60)).toBe('60.0000');
  });

  test('非整数结果四舍五入到 4 位小数', () => {
    expect(TV.calcT(75, 62.5, 8.3)).toBe(65.0602);
    expect(TV.formatT(TV.calcT(75, 62.5, 8.3))).toBe('65.0602');
    expect(TV.calcT(18, 24, 7)).toBe(41.4286);
    expect(TV.formatT(TV.calcT(18, 24, 7))).toBe('41.4286');
  });

  test('等于均分时 T = 50；0 分与均分 0 合法', () => {
    expect(TV.calcT(70, 70, 10)).toBe(50);
    expect(TV.formatT(TV.calcT(70, 70, 10))).toBe('50.0000');
    expect(TV.calcT(0, 0, 10)).toBe(50);
    expect(TV.calcT(36, 24, 6)).toBe(70);
  });

  test('非法输入 / 缺均值 / SD <= 0 返回 null', () => {
    expect(TV.calcT(80, 70, 0)).toBeNull();
    expect(TV.calcT(80, 70, -5)).toBeNull();
    expect(TV.calcT(80, null, 10)).toBeNull();
    expect(TV.calcT(80, undefined, 10)).toBeNull();
    expect(TV.calcT(80, NaN, 10)).toBeNull();
    expect(TV.calcT(80, '', 10)).toBeNull();
    expect(TV.calcT(null, 70, 10)).toBeNull();
    expect(TV.calcT(undefined, 70, 10)).toBeNull();
    expect(TV.calcT(NaN, 70, 10)).toBeNull();
    expect(TV.calcT(Infinity, 70, 10)).toBeNull();
    expect(TV.calcT('80', '70', '10')).toBeNull();
    expect(TV.calcT(-1, 70, 10)).toBeNull();
    expect(TV.calcT(80, -70, 10)).toBeNull();
  });

  test('formatT 对非法值返回占位符', () => {
    expect(TV.formatT(null)).toBe('—');
    expect(TV.formatT(undefined)).toBe('—');
    expect(TV.formatT(NaN)).toBe('—');
  });
});

describe('P1-4 核心纯函数：calcSensitivity', () => {
  test('score=80, M=70, SD=10, delta=5：min=53.3333, max=80.0000', () => {
    const s = TV.calcSensitivity(80, 70, 10, 5);
    expect(s).not.toBeNull();
    expect(s.t).toBe(60);
    expect(s.min).toBe(53.3333);
    expect(s.max).toBe(80);
    expect(s.low).toBe(53.3333);
    expect(s.high).toBe(80);
    expect(s.delta).toBe(5);
    expect(s.meanRange).toEqual([65, 75]);
    expect(s.sdRange).toEqual([5, 15]);
    expect(TV.formatT(s.min)).toBe('53.3333');
    expect(TV.formatT(s.max)).toBe('80.0000');
  });

  test('score 低于均分时区间方向相反：score=60, M=70, SD=10 → 20.0000 ~ 46.6667', () => {
    const s = TV.calcSensitivity(60, 70, 10, 5);
    expect(s.min).toBe(20);
    expect(s.max).toBe(46.6667);
    expect(s.meanRange).toEqual([65, 75]);
    expect(s.sdRange).toEqual([5, 15]);
  });

  test('delta 缺省为 5；delta=0 时区间收敛为原 T 值', () => {
    const def = TV.calcSensitivity(80, 70, 10);
    expect(def.delta).toBe(5);
    expect(def.min).toBe(53.3333);
    expect(def.max).toBe(80);

    const zero = TV.calcSensitivity(80, 70, 10, 0);
    expect(zero.min).toBe(60);
    expect(zero.max).toBe(60);
    expect(zero.meanRange).toEqual([70, 70]);
    expect(zero.sdRange).toEqual([10, 10]);
  });

  test('SD 小于 delta 时下限仍保持 > 0，不产生除零/无穷大', () => {
    const s = TV.calcSensitivity(30, 20, 2, 5);
    expect(s).not.toBeNull();
    expect(s.sdRange[0]).toBe(1); // SD - delta <= 0 → 取原 SD / 2
    expect(s.sdRange[1]).toBe(7);
    expect(isFinite(s.min)).toBe(true);
    expect(isFinite(s.max)).toBe(true);
    expect(s.sdRange[0]).toBeGreaterThan(0);
  });

  test('均分下限不低于 0', () => {
    const s = TV.calcSensitivity(20, 3, 5, 5);
    expect(s.meanRange[0]).toBe(0);
    expect(s.meanRange[1]).toBe(8);
    expect(isFinite(s.min)).toBe(true);
  });

  test('非法输入 / 非法 delta 返回 null', () => {
    expect(TV.calcSensitivity(80, 70, 0)).toBeNull();
    expect(TV.calcSensitivity(80, 70, -1)).toBeNull();
    expect(TV.calcSensitivity(80, null, 10)).toBeNull();
    expect(TV.calcSensitivity(80, 70, 10, -1)).toBeNull();
    expect(TV.calcSensitivity(80, 70, 10, NaN)).toBeNull();
    expect(TV.calcSensitivity(80, 70, 10, '5')).toBeNull();
  });
});

describe('P1-4 核心纯函数：rawPercentile / parseSamples', () => {
  const samples = [60, 70, 80, 90];

  test('样本内百分位边界：低于全部 → 0；等于/高于最高 → 100', () => {
    expect(TV.rawPercentile(50, samples)).toBe(0);
    expect(TV.rawPercentile(60, samples)).toBe(25);
    expect(TV.rawPercentile(65, samples)).toBe(25);
    expect(TV.rawPercentile(70, samples)).toBe(50);
    expect(TV.rawPercentile(80, samples)).toBe(75);
    expect(TV.rawPercentile(90, samples)).toBe(100);
    expect(TV.rawPercentile(100, samples)).toBe(100);
  });

  test('空样本 / 非数组 / 非法分数返回 null；非数字样本被忽略', () => {
    expect(TV.rawPercentile(70, [])).toBeNull();
    expect(TV.rawPercentile(70, null)).toBeNull();
    expect(TV.rawPercentile(NaN, samples)).toBeNull();
    expect(TV.rawPercentile(-1, samples)).toBeNull();
    expect(TV.rawPercentile(70, [NaN, Infinity, 'x'])).toBeNull();
    expect(TV.rawPercentile(70, [60, 'x', 80, NaN])).toBe(50);
  });

  test('parseSamples 支持逗号 / 中文逗号 / 空格 / 换行 / 分号 / 顿号并忽略非数字', () => {
    expect(TV.parseSamples('60, 70\n80；90  abc 100、110')).toEqual([60, 70, 80, 90, 100, 110]);
    expect(TV.parseSamples('')).toEqual([]);
    expect(TV.parseSamples('abc')).toEqual([]);
    expect(TV.parseSamples([60, '70', NaN, 80])).toEqual([60, 80]);
  });

  test('内置示例样本明确为非官方：40 个总分且都在 0–144 内', () => {
    expect(TV.SAMPLE_SCORES.length).toBe(40);
    TV.SAMPLE_SCORES.forEach((v) => {
      expect(typeof v).toBe('number');
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(TV.TOTAL_MAX);
    });
    expect(TV.SAMPLE_SOURCE).toContain('非官方');
    expect(TV.DISCLAIMER).toBe('估算值，非官方成绩 / 非官方排名');
    expect(TV.FORMULA).toBe('T = 50 + 10 × (X − M) / SD');
  });
});

describe('P1-4 页面：renderTValuePage / initTValue', () => {
  beforeAll(() => {
    require(path.join(ROOT, 'js', 'pages', 't-value.js'));
  });

  function mount() {
    document.body.innerHTML = '<div id="page-content"></div>';
    const target = document.getElementById('page-content');
    window.renderTValuePage(target);
    return target;
  }

  function setValue(target, selector, value) {
    const el = target.querySelector(selector);
    expect(el).not.toBeNull();
    el.value = value;
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
    return el;
  }

  function submit(target) {
    const form = target.querySelector('#tv-form');
    expect(form).not.toBeNull();
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  }

  function fillScores(target, scores) {
    const keys = ['module1', 'module2', 'module3', 'module4'];
    keys.forEach((key, i) => {
      setValue(target, '[data-tv-score="' + key + '"]', String(scores[i]));
    });
  }

  test('渲染标题、公式、非官方水印/提示、来源与核查日期输入、样式只注入一次', () => {
    expect(typeof window.renderTValuePage).toBe('function');
    expect(typeof window.initTValue).toBe('function');

    const target = mount();
    const html = target.textContent;
    expect(html).toContain('模块 T 值估算器');
    expect(html).toContain('估算值，非官方成绩 / 非官方排名');
    expect(html).toContain('T = 50 + 10 × (X − M) / SD');
    expect(html).toContain('144');
    expect(html).toContain('2025 / 2026');
    expect(html).toContain('2024 年题型/题量与 2025/2026 不同');

    // 水印元素（结果卡内）与顶部醒目提示同时存在
    const watermark = target.querySelector('.tv-watermark');
    expect(watermark).not.toBeNull();
    expect(watermark.textContent).toBe('估算值，非官方成绩 / 非官方排名');
    expect(target.querySelector('.tv-disclaimer').textContent).toContain('估算值，非官方成绩 / 非官方排名');

    // 四模块得分输入：max=36
    const scoreInputs = target.querySelectorAll('[data-tv-score]');
    expect(scoreInputs.length).toBe(4);
    scoreInputs.forEach((input) => {
      expect(input.getAttribute('max')).toBe('36');
      expect(input.getAttribute('min')).toBe('0');
      expect(input.getAttribute('aria-label')).toContain('得分');
    });

    // 来源与核查日期
    expect(target.querySelector('#tv-source')).not.toBeNull();
    expect(target.querySelector('#tv-check-date')).not.toBeNull();

    // 样式注入一次（多次渲染不重复注入，且不改共享 CSS）
    const styles = document.querySelectorAll('#tv-styles');
    expect(styles.length).toBe(1);
    expect(styles[0].textContent).toContain('.tv-page');
    window.initTValue(target);
    expect(document.querySelectorAll('#tv-styles').length).toBe(1);
  });

  test('无 M/SD 时只显示总分原始分与样本内百分位，不显示任何 T 值', () => {
    const target = mount();
    fillScores(target, [36, 30, 24, 18]); // 总分 108
    submit(target);

    const summary = target.querySelector('#tv-summary').textContent;
    expect(summary).toContain('108 / 144');
    expect(summary).toContain('样本内百分位');
    expect(summary).toContain('85%'); // 内置 40 个示例样本中 <=108 的有 34 个
    expect(summary).toContain('未计算（缺 M/SD）');
    expect(summary).not.toMatch(/\d+\.\d{4}/);

    ['module1', 'module2', 'module3', 'module4'].forEach((key) => {
      const tCell = target.querySelector('[data-tv-t="' + key + '"]');
      expect(tCell.textContent).toBe('未提供 M/SD');
      expect(tCell.textContent).not.toMatch(/\d+\.\d{4}/);
      expect(target.querySelector('[data-tv-sens="' + key + '"]').textContent).toBe('—');
    });

    const details = target.querySelector('#tv-result-details').textContent;
    expect(details).toContain('不显示任何 T 值');
    expect(details).toContain('不代表官方排名');
    expect(target.querySelector('#tv-error').hidden).toBe(true);
  });

  test('填写统一 M/SD 后显示四模块 T 值（4 位小数）与敏感性区间', () => {
    const target = mount();
    fillScores(target, [36, 30, 24, 18]);
    setValue(target, '#tv-shared-mean', '24');
    setValue(target, '#tv-shared-sd', '6');
    submit(target);

    expect(target.querySelector('[data-tv-t="module1"]').textContent).toBe('70.0000');
    expect(target.querySelector('[data-tv-t="module2"]').textContent).toBe('60.0000');
    expect(target.querySelector('[data-tv-t="module3"]').textContent).toBe('50.0000');
    expect(target.querySelector('[data-tv-t="module4"]').textContent).toBe('40.0000');

    // 模块一：score=36, M=24, SD=6, delta=5 → 56.3636 ~ 220.0000
    expect(target.querySelector('[data-tv-sens="module1"]').textContent).toBe('56.3636 ~ 220.0000');
    expect(target.querySelector('[data-tv-sens="module2"]').textContent).toBe('50.9091 ~ 160.0000');

    const summary = target.querySelector('#tv-summary').textContent;
    expect(summary).toContain('108 / 144');
    expect(summary).toContain('已计算 4 / 4 个模块');
    expect(summary).toContain('-60.0000 ~ 220.0000');
    expect(summary).toContain('样本内百分位');
    expect(summary).toContain('85%');

    const meta = target.querySelector('#tv-result-meta').textContent;
    expect(meta).toContain('T = 50 + 10 × (X − M) / SD');
    expect(meta).toContain('估算值，非官方成绩 / 非官方排名');
  });

  test('逐模块 M/SD 覆盖统一值；「填入四模块」可批量填充', () => {
    const target = mount();
    fillScores(target, [36, 30, 24, 18]);
    setValue(target, '#tv-shared-mean', '24');
    setValue(target, '#tv-shared-sd', '6');
    target.querySelector('#tv-apply-shared').click();

    expect(target.querySelector('[data-tv-mean="module1"]').value).toBe('24');
    expect(target.querySelector('[data-tv-sd="module1"]').value).toBe('6');
    expect(target.querySelector('#tv-shared-status').textContent).toContain('已把统一均分');

    // 模块一改为 M=30, SD=5 → T = 50 + 10*(36-30)/5 = 62.0000
    setValue(target, '[data-tv-mean="module1"]', '30');
    setValue(target, '[data-tv-sd="module1"]', '5');
    submit(target);

    expect(target.querySelector('[data-tv-t="module1"]').textContent).toBe('62.0000');
    expect(target.querySelector('[data-tv-t="module2"]').textContent).toBe('60.0000');
    expect(target.querySelector('[data-tv-t="module3"]').textContent).toBe('50.0000');
    expect(target.querySelector('[data-tv-t="module4"]').textContent).toBe('40.0000');
  });

  test('错误提示：得分越界 / 缺 SD / SD=0 / 空得分，并标记 aria-invalid', () => {
    const target = mount();
    fillScores(target, [40, 30, 24, 18]);
    submit(target);

    const errBox = target.querySelector('#tv-error');
    expect(errBox.hidden).toBe(false);
    expect(errBox.getAttribute('role')).toBe('alert');
    expect(errBox.textContent).toContain('模块一得分需在 0–36 之间');
    expect(target.querySelector('[data-tv-score="module1"]').getAttribute('aria-invalid')).toBe('true');
    expect(target.querySelector('[data-tv-t="module1"]').textContent).toBe('—');

    // 缺 SD
    fillScores(target, [36, 30, 24, 18]);
    setValue(target, '[data-tv-mean="module1"]', '24');
    submit(target);
    expect(target.querySelector('#tv-error').textContent).toContain('模块一已填写均分 M，请同时填写标准差 SD');
    expect(target.querySelector('[data-tv-sd="module1"]').getAttribute('aria-invalid')).toBe('true');
    expect(target.querySelector('[data-tv-t="module1"]').textContent).toBe('—');

    // 统一 SD = 0
    setValue(target, '[data-tv-mean="module1"]', '');
    setValue(target, '#tv-shared-mean', '24');
    setValue(target, '#tv-shared-sd', '0');
    submit(target);
    expect(target.querySelector('#tv-error').textContent).toContain('统一标准差 SD 必须为大于 0 的数字');
    expect(target.querySelector('[data-tv-t="module1"]').textContent).toBe('—');

    // 空得分
    setValue(target, '#tv-shared-sd', '6');
    fillScores(target, ['', 30, 24, 18]);
    submit(target);
    expect(target.querySelector('#tv-error').textContent).toContain('模块一得分不能为空');
  });

  test('用户粘贴样本计算样本内百分位；清空/恢复内置示例；来源与核查日期写入结果', () => {
    const target = mount();
    fillScores(target, [36, 30, 24, 18]); // 108
    setValue(target, '#tv-samples', '108, 120, 130, 90'); // <=108 占 2/4 = 50%
    setValue(target, '#tv-source', '2025 年 XX 省联赛官方通知');
    setValue(target, '#tv-check-date', '2025-05-01');
    submit(target);

    const summary = target.querySelector('#tv-summary').textContent;
    expect(summary).toContain('50%');
    expect(summary).toContain('样本量 4');
    expect(target.querySelector('#tv-sample-source').textContent).toContain('用户粘贴');
    const meta = target.querySelector('#tv-result-meta').textContent;
    expect(meta).toContain('2025 年 XX 省联赛官方通知');
    expect(meta).toContain('2025-05-01');
    expect(meta).toContain('用户粘贴');

    // 清空样本 → 无法计算样本内百分位，但仍不显示 T 值
    target.querySelector('#tv-clear-samples').click();
    submit(target);
    expect(target.querySelector('#tv-summary').textContent).toContain('无法计算（样本为空或无效）');
    expect(target.querySelector('[data-tv-t="module1"]').textContent).toBe('未提供 M/SD');

    // 恢复内置示例
    target.querySelector('#tv-reset-samples').click();
    expect(target.querySelector('#tv-samples').value).toContain('38');
    expect(target.querySelector('#tv-sample-source').textContent).toContain('内置示例样本');
    expect(target.querySelector('#tv-sample-source').textContent).toContain('非官方');
  });
});
