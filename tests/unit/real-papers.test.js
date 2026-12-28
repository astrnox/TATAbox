/**
 * P0-2：真原卷索引的基本一致性（不把残卷标成 complete）。
 */
const data = require('../../data/real-papers.json');

describe('P0-2 历年真题原卷索引', () => {
  test('包含 2024/2025/2026 三年', () => {
    const keys = data.papers.map((p) => String(p.key));
    expect(keys).toEqual(expect.arrayContaining(['2024', '2025', '2026']));
  });

  test('supported 的原卷必须带题目，且题目数等于 actual_count', () => {
    data.papers.forEach((p) => {
      if (!p.supported) return;
      expect(Array.isArray(p.questions)).toBe(true);
      expect(p.questions.length).toBe(p.actual_count);
      p.questions.forEach((q) => {
        expect(Array.isArray(q.subQuestions)).toBe(true);
        expect(q.subQuestions.length).toBeGreaterThanOrEqual(2);
      });
    });
  });

  test('complete 的原卷必须达到 expected_count 且无缺题', () => {
    data.papers.forEach((p) => {
      if (!p.complete) return;
      expect(p.supported).toBe(true);
      expect(p.actual_count).toBe(p.expected_count);
      expect(p.missing_question_nos).toEqual([]);
    });
  });

  test('2024 为 106 题 / 14 题作废 / 92 题有效，且当前不支持 MTF 机考', () => {
    const p2024 = data.papers.find((p) => String(p.key) === '2024');
    expect(p2024).toBeTruthy();
    expect(p2024.expected_count).toBe(106);
    expect(p2024.voided_count).toBe(14);
    expect(p2024.actual_count).toBe(92);
    expect(p2024.supported).toBe(false);
  });
});
