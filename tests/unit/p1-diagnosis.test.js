/** @jest-environment jsdom */

/**
 * P1-2 / P1-3：错题四归因、M/H 标记、耗时异常、MTF 子项矩阵、已做指纹、防剧透、延迟复测。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const SRC = fs.readFileSync(path.join(ROOT, 'js/core/learning-diagnosis.js'), 'utf8');

function load() {
  const factory = new Function('window', 'globalThis', 'module', SRC);
  factory(window, window, undefined);
  return window.BioQuestDiagnosis;
}

describe('P1-2 学习诊断', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  test('7 类错因映射到 4 个一级归因', () => {
    const d = load();
    expect(d.PRIMARY_CATEGORIES).toEqual(['知识盲区', '思维路径', '审题失误', '时间不足']);
    expect(d.mapPrimaryReason('概念不清')).toBe('知识盲区');
    expect(d.mapPrimaryReason('记忆遗忘')).toBe('知识盲区');
    expect(d.mapPrimaryReason('混淆相似概念')).toBe('知识盲区');
    expect(d.mapPrimaryReason('计算错误')).toBe('思维路径');
    expect(d.mapPrimaryReason('表达不规范')).toBe('思维路径');
    expect(d.mapPrimaryReason('其他')).toBe('思维路径');
    expect(d.mapPrimaryReason('审题失误')).toBe('审题失误');
    expect(d.mapPrimaryReason('时间不足')).toBe('时间不足');
    expect(d.mapPrimaryReason('')).toBe('思维路径');
  });

  test('耗时与 M/H 判定：<5 秒答对疑似蒙对，>120 秒答错卡壳', () => {
    const d = load();
    expect(d.classifyTiming(true, 3, '')).toMatchObject({ mark: 'M', suspected_guess: true, stuck: false });
    expect(d.classifyTiming(false, 130, '')).toMatchObject({ mark: 'H', stuck: true, primary: '时间不足' });
    expect(d.classifyTiming(true, 30, 'H')).toMatchObject({ mark: 'H', suspected_guess: false, stuck: false });
    expect(d.classifyTiming(true, 30, '')).toMatchObject({ mark: '', suspected_guess: false, stuck: false });
  });

  test('MTF 子项矩阵按 4/4、3/4、2/4、≤1/4 分桶', () => {
    const d = load();
    const m = d.summarizeMtfMatrix([
      { index: 1, correctSubs: 4, totalSubs: 4 },
      { index: 2, correctSubs: 3, totalSubs: 4 },
      { index: 3, correctSubs: 2, totalSubs: 4 },
      { index: 4, correctSubs: 1, totalSubs: 4 },
      { index: 5, correctSubs: 0, totalSubs: 4 }
    ]);
    expect(m.counts).toEqual({ '4': 1, '3': 1, '2': 1, le1: 2 });
    expect(m.total).toBe(5);
  });

  test('已做指纹与防剧透开关持久化', () => {
    const d = load();
    expect(d.recordSeen('q-1', { year: 2025, source: '联赛' })).toBe(true);
    d.recordSeen('q-1');
    expect(d.getSeen('q-1').count).toBe(2);
    expect(d.countSeen(['q-1', 'q-2'])).toBe(1);
    expect(d.isAntiSpoiler()).toBe(false);
    d.setAntiSpoiler(true);
    expect(d.isAntiSpoiler()).toBe(true);
    expect(d.maskSourceText({ year: 2025 })).toContain('防剧透');
    d.setAntiSpoiler(false);
    expect(d.isAntiSpoiler()).toBe(false);
  });

  test('7 天 / 30 天延迟复测分桶', () => {
    const d = load();
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    expect(d.retestBucket(now - 3 * day, now)).toBe('');
    expect(d.retestBucket(now - 8 * day, now)).toBe('7d');
    expect(d.retestBucket(now - 31 * day, now)).toBe('30d');
    const list = [
      { id: 'a', timestamp: now - 8 * day },
      { id: 'b', timestamp: now - 31 * day },
      { id: 'c', timestamp: now - 2 * day }
    ];
    expect(d.filterDelayedRetest(list, now, '7d').map((x) => x.id)).toEqual(['a']);
    expect(d.filterDelayedRetest(list, now, '30d').map((x) => x.id)).toEqual(['b']);
    expect(d.filterDelayedRetest(list, now, '').map((x) => x.id)).toEqual(['a', 'b']);
  });
});
