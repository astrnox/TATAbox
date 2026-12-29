/**
 * P1-5 无 Key 本地题库检索回归：
 *   - data/kb-index.json 结构完整、与 build-kb-index --check 一致；
 *   - kb-search 对中文关键词能命中并排序；无命中返回空数组；
 *   - AI 导师无 Key 页提供本地检索入口（不要求配置 Key）。
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '../..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function loadSearch() {
  const src = read('js/core/kb-search.js');
  const fakeWindow = {};
  new Function('window', 'globalThis', 'module', src)(fakeWindow, fakeWindow, undefined);
  return fakeWindow.BioQuestKbSearch;
}

describe('P1-5 无 Key 本地题库检索', () => {
  test('kb-index.json 覆盖官方题池且字段完整，可通过 --check', () => {
    const idx = JSON.parse(read('data/kb-index.json'));
    expect(idx.schema_version).toBe(1);
    expect(idx.count).toBe(idx.entries.length);
    expect(idx.count).toBeGreaterThanOrEqual(700);
    const sample = idx.entries[0];
    expect(sample).toHaveProperty('id');
    expect(sample).toHaveProperty('q');
    expect(sample).toHaveProperty('a');
    expect(sample).toHaveProperty('e');
    expect(sample).toHaveProperty('s');
    expect(sample).toHaveProperty('p');
    expect(() => execFileSync(process.execPath, [path.join(ROOT, 'scripts/build-kb-index.js'), '--check'], { stdio: 'pipe' })).not.toThrow();
  });

  test('kb-search 中文二元检索命中且无命中不编造', () => {
    const api = loadSearch();
    const entries = JSON.parse(read('data/kb-index.json')).entries;
    expect(api.tokenize('灭菌方法')).toEqual(expect.arrayContaining(['灭菌', '菌方', '方法']));
    const hits = api.search(entries, '灭菌方法', 5);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.length).toBeLessThanOrEqual(5);
    expect(hits[0].q + hits[0].e).toMatch(/灭菌/);
    expect(api.search(entries, 'zzzzxxxxyyy', 5)).toEqual([]);
  });

  test('AI 导师无 Key 页展示本地检索入口而非只要求配置 Key', () => {
    const tutor = read('js/pages/tutor.js');
    expect(tutor).toContain('tutor-local-q');
    expect(tutor).toContain('tutor-local-search-btn');
    expect(tutor).toContain('data/kb-index.json');
    expect(tutor).toContain('没找到可靠出处');
    expect(read('index.html')).toContain('js/core/kb-search.js');
    expect(read('sw.js')).toContain("'./js/core/kb-search.js'");
  });
});
