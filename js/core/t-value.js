/**
 * ============================================================
 * TATABOX — P1-4 模块 T 值诚实估算器（纯函数核心）
 * ------------------------------------------------------------
 * 官方 T 值公式：T = 50 + 10 × (X − M) / SD（保留 4 位小数）。
 * 诚实原则：
 *   1) 缺少可靠来源的均分 M / 标准差 SD 时，calcT 返回 null，
 *      绝不用猜测值伪造 T 值；
 *   2) 样本内百分位仅描述「所给样本」中的相对位置，不冒充官方排名；
 *   3) 敏感性区间同时扰动均分 ±5 与标准差 ±5（SD 始终 > 0）。
 *
 * 挂载：浏览器 window.BioQuestTValue；Node module.exports（便于单测）。
 * 本文件为纯函数，不读写 DOM / localStorage / 网络。
 * ============================================================
 */
(function (g) {
  'use strict';

  var MODULES = [
    { key: 'module1', label: '模块一', subjects: '细胞生物学 · 分子生物学 · 生物化学' },
    { key: 'module2', label: '模块二', subjects: '植物学 · 植物生理学 · 微生物学' },
    { key: 'module3', label: '模块三', subjects: '动物学 · 动物生理学 · 生态学' },
    { key: 'module4', label: '模块四', subjects: '遗传学 · 演化生物学 · 生物技术 · 生物信息学' }
  ];
  var MODULE_MAX = 36;
  var TOTAL_MAX = 144;
  var T_PRECISION = 4;
  var DEFAULT_DELTA = 5;
  var FORMULA = 'T = 50 + 10 × (X − M) / SD';
  var DISCLAIMER = '估算值，非官方成绩 / 非官方排名';

  /* 内置示例样本（总分 0–144）：TATABOX 演示数据，非官方统计，仅用于演示
   * 「样本内百分位」算法；用户可替换为自行收集的样本分数。 */
  var SAMPLE_SCORES = [
    38, 44, 48, 52, 55, 57, 59, 61, 63, 64,
    66, 68, 69, 70, 71, 72, 73, 74, 75, 76,
    77, 78, 79, 80, 82, 84, 86, 88, 90, 92,
    95, 98, 102, 106, 110, 114, 118, 124, 130, 136
  ];
  var SAMPLE_SOURCE = '内置示例样本（TATABOX 演示数据，非官方统计）';

  function isFiniteNumber(v) {
    return typeof v === 'number' && isFinite(v);
  }

  function roundTo(v, digits) {
    var d = isFiniteNumber(digits) ? Math.max(0, Math.min(10, Math.floor(digits))) : T_PRECISION;
    return Number(v.toFixed(d));
  }

  function round4(v) {
    return roundTo(v, T_PRECISION);
  }

  /**
   * 官方 T 值：T = 50 + 10 × (X − M) / SD，保留 4 位小数。
   * @param {number} score - 原始分 X（>= 0）
   * @param {number} mean - 可靠来源的均分 M（>= 0）
   * @param {number} sd - 可靠来源的标准差 SD（必须 > 0）
   * @returns {number|null} 保留 4 位小数的 T 值；任何非法/缺失输入返回 null
   */
  function calcT(score, mean, sd) {
    if (!isFiniteNumber(score) || !isFiniteNumber(mean) || !isFiniteNumber(sd)) return null;
    if (score < 0 || mean < 0 || sd <= 0) return null;
    var t = 50 + (10 * (score - mean)) / sd;
    if (!isFiniteNumber(t)) return null;
    return round4(t);
  }

  /**
   * 格式化 T 值为固定 4 位小数字符串；非法值返回 '—'。
   * @param {number|null} t
   * @param {number} [digits=4]
   * @returns {string}
   */
  function formatT(t, digits) {
    if (!isFiniteNumber(t)) return '—';
    var d = isFiniteNumber(digits) ? Math.max(0, Math.min(10, Math.floor(digits))) : T_PRECISION;
    return t.toFixed(d);
  }

  /**
   * 敏感性区间：在均分 M ± delta 与标准差 SD ± delta 的组合中取 T 值 min/max。
   * - 均分下限不低于 0（考试均分不可能为负）；
   * - SD 必须 > 0：若 SD − delta <= 0，则下限候选取 SD / 2（仍 > 0），
   *   避免除零或把 SD 压成 0 产生无穷大的假区间。
   * @param {number} score
   * @param {number} mean
   * @param {number} sd
   * @param {number} [delta=5]
   * @returns {{t:number,min:number,max:number,low:number,high:number,delta:number,meanRange:number[],sdRange:number[]}|null}
   */
  function calcSensitivity(score, mean, sd, delta) {
    var t = calcT(score, mean, sd);
    if (t === null) return null;
    if (delta === undefined || delta === null) delta = DEFAULT_DELTA;
    if (!isFiniteNumber(delta) || delta < 0) return null;

    var meanLow = Math.max(0, mean - delta);
    var meanHigh = mean + delta;
    var sdLow = sd - delta;
    if (sdLow <= 0) sdLow = sd / 2;
    var sdHigh = sd + delta;

    var means = [meanLow, mean, meanHigh];
    var sds = [sdLow, sd, sdHigh];
    var minRaw = Infinity;
    var maxRaw = -Infinity;
    for (var i = 0; i < means.length; i++) {
      for (var j = 0; j < sds.length; j++) {
        if (!(sds[j] > 0)) continue;
        var val = 50 + (10 * (score - means[i])) / sds[j];
        if (!isFiniteNumber(val)) continue;
        if (val < minRaw) minRaw = val;
        if (val > maxRaw) maxRaw = val;
      }
    }
    if (!isFiniteNumber(minRaw) || !isFiniteNumber(maxRaw)) return null;
    var min = round4(minRaw);
    var max = round4(maxRaw);
    return {
      t: t,
      min: min,
      max: max,
      low: min,
      high: max,
      delta: delta,
      meanRange: [meanLow, meanHigh],
      sdRange: [sdLow, sdHigh]
    };
  }

  /**
   * 样本内百分位：所给样本中「不高于该分数」的样本占比 × 100（保留 2 位小数）。
   * 仅描述样本内相对位置，不代表官方排名。
   * - score 低于全部样本 → 0；高于或等于全部样本 → 100；
   * - 样本为空 / 无有效数值 / score 非法 → null。
   * @param {number} score
   * @param {number[]} samples
   * @returns {number|null}
   */
  function rawPercentile(score, samples) {
    if (!isFiniteNumber(score) || score < 0) return null;
    if (!Array.isArray(samples)) return null;
    var valid = [];
    for (var i = 0; i < samples.length; i++) {
      if (isFiniteNumber(samples[i])) valid.push(samples[i]);
    }
    if (valid.length === 0) return null;
    var le = 0;
    for (var j = 0; j < valid.length; j++) {
      if (valid[j] <= score) le++;
    }
    return roundTo((le / valid.length) * 100, 2);
  }

  /**
   * 解析用户粘贴的样本分数文本（逗号 / 空格 / 换行 / 分号 / 顿号分隔）。
   * 仅保留有限数值，忽略非数字片段。
   * @param {string|number[]} input
   * @returns {number[]}
   */
  function parseSamples(input) {
    if (Array.isArray(input)) {
      return input.filter(isFiniteNumber);
    }
    if (typeof input !== 'string') return [];
    var parts = input.split(/[\s,，;；、]+/);
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var token = parts[i].trim();
      if (!token) continue;
      var n = Number(token);
      if (isFiniteNumber(n)) out.push(n);
    }
    return out;
  }

  var api = {
    calcT: calcT,
    calcSensitivity: calcSensitivity,
    rawPercentile: rawPercentile,
    formatT: formatT,
    parseSamples: parseSamples,
    round4: round4,
    MODULES: MODULES,
    MODULE_MAX: MODULE_MAX,
    TOTAL_MAX: TOTAL_MAX,
    T_PRECISION: T_PRECISION,
    DEFAULT_DELTA: DEFAULT_DELTA,
    FORMULA: FORMULA,
    DISCLAIMER: DISCLAIMER,
    SAMPLE_SCORES: SAMPLE_SCORES,
    SAMPLE_SOURCE: SAMPLE_SOURCE
  };

  g.BioQuestTValue = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
