/**
 * 材料题整组抽样回归
 * -------------------------------------------------
 * 锁定：
 *   1) 同一 stemGroup 的小题按原题号排序，构成一个不可拆分的抽样单元；
 *   2) 抽样只选完整题组，绝不截断（题量放不下就跳过，整张卷只有一组时整组出题）；
 *   3) 筛选命中组内任一小题时，同组其它小题会被补回候选集；
 *   4) 回收站题目不会被组展开重新带回。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '../..');
const SRC = fs.readFileSync(path.join(ROOT, 'js/pages/practice-data.js'), 'utf8');

function loadPracticeData() {
  const sandbox = {
    console,
    Math,
    Date,
    JSON,
    Promise,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    isFinite,
    parseInt,
    parseFloat,
    setTimeout,
    clearTimeout
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.localStorage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {}
  };
  sandbox.sessionStorage = sandbox.localStorage;
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'practice-data.js' });
  return sandbox;
}

const ctx = loadPracticeData();

function q(id, group, no) {
  const item = { id: id, question: '题目 ' + id };
  if (group) item.stemGroup = group;
  if (typeof no === 'number') item.paper = { question_no: no };
  return item;
}

describe('_buildPracticeUnits：材料题单元构建', () => {
  test('同组题合并为一个单元并按题号排序，散题各自成单元', () => {
    const a = q('a', 'g1', 3);
    const b = q('b', 'g1', 1);
    const c = q('c', 'g1', 2);
    const single = q('s');
    const units = ctx._buildPracticeUnits([a, single, b, c]);

    expect(units.length).toBe(2);
    const group = units.filter((u) => u.grouped)[0];
    expect(group.items.map((x) => x.id)).toEqual(['b', 'c', 'a']);
    expect(group.items.length).toBe(3);
    expect(units.filter((u) => !u.grouped).length).toBe(1);
  });
});

describe('_pickPracticeUnits：只选完整题组', () => {
  const g1 = q('g1', 'group-x', 1);
  const g2 = q('g2', 'group-x', 2);
  const g3 = q('g3', 'group-x', 3);
  const s1 = q('s1');

  test('题量 2 放不下 3 题的材料组时，只出散题，不截断材料组', () => {
    const units = ctx._buildPracticeUnits([g1, g2, g3, s1]);
    const picked = ctx._pickPracticeUnits(units, 2, () => 1);
    expect(picked.total).toBe(1);
    expect(picked.units.length).toBe(1);
    expect(picked.units[0].grouped).toBe(false);
    expect(picked.items.map((x) => x.id)).toEqual(['s1']);
  });

  test('题量 4 时整组 + 散题一起出，且组内相邻、顺序稳定', () => {
    const units = ctx._buildPracticeUnits([g1, g2, g3, s1]);
    const picked = ctx._pickPracticeUnits(units, 4, () => 1);
    expect(picked.total).toBe(4);
    const ids = picked.items.map((x) => x.id);
    const start = ids.indexOf('g1');
    expect(start).toBeGreaterThanOrEqual(0);
    expect(ids.slice(start, start + 3)).toEqual(['g1', 'g2', 'g3']);
    expect(new Set(ids).size).toBe(4);
  });

  test('候选只有材料组且请求题量小于组大小时，完整出组（宁多勿拆）', () => {
    const units = ctx._buildPracticeUnits([g1, g2, g3]);
    const picked = ctx._pickPracticeUnits(units, 2, () => 1);
    expect(picked.total).toBe(3);
    expect(picked.items.map((x) => x.id)).toEqual(['g1', 'g2', 'g3']);
  });

  test('请求题量大于候选总量时全部出题，不重复', () => {
    const units = ctx._buildPracticeUnits([g1, g2, g3, s1]);
    const picked = ctx._pickPracticeUnits(units, 99, () => 1);
    expect(picked.total).toBe(4);
    expect(new Set(picked.items.map((x) => x.id)).size).toBe(4);
  });
});

describe('_expandStemGroups：筛选中任一小题则整组联动', () => {
  test('只命中一道小题时补回同组其它题', () => {
    const a = q('a', 'g1', 1);
    const b = q('b', 'g1', 2);
    const other = q('z');
    ctx.PracticeState = { leagueData: [a, b, other] };
    ctx._isRecycledQuestion = () => false;

    const out = ctx._expandStemGroups([a]);
    expect(out.map((x) => x.id).sort()).toEqual(['a', 'b']);
  });

  test('回收站中的同组题不会被重新带回', () => {
    const a = q('a', 'g2', 1);
    const b = q('b', 'g2', 2);
    ctx.PracticeState = { leagueData: [a, b] };
    ctx._isRecycledQuestion = (item) => item.id === 'b';

    const out = ctx._expandStemGroups([a]);
    expect(out.map((x) => x.id)).toEqual(['a']);
  });
});

describe('resource/all.json 材料题分组元数据', () => {
  const pool = JSON.parse(fs.readFileSync(path.join(ROOT, 'resource/all.json'), 'utf8'));

  test('分组题数量与组数合理，且每组至少 2 题、题号递增', () => {
    const grouped = pool.questions.filter((item) => item.stemGroup);
    expect(grouped.length).toBeGreaterThan(0);

    const groups = {};
    grouped.forEach((item) => {
      if (!groups[item.stemGroup]) groups[item.stemGroup] = [];
      groups[item.stemGroup].push(item);
    });
    const keys = Object.keys(groups);
    expect(keys.length).toBeGreaterThan(0);

    keys.forEach((key) => {
      const list = groups[key];
      expect(list.length).toBeGreaterThanOrEqual(2);
      const nos = list.map((item) => item.paper.question_no);
      expect(nos).toEqual(nos.slice().sort((a, b) => a - b));
    });
  });
});
