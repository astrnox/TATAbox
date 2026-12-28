/**
 * @jest-environment jsdom
 *
 * P0-4：长材料/长选项不再被 600/4000 字硬过滤或截断，只标记 longForm。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const loadScript = (src) => { (0, eval)(src); }; // eslint-disable-line no-eval

beforeAll(() => {
  loadScript(fs.readFileSync(path.join(ROOT, 'js/core/utils.js'), 'utf8'));
});

describe('P0-4 长材料题清洗', () => {
  test('单选项 >600 字：保留原题并标 longForm，不截断', () => {
    const longText = '很长的材料说明。'.repeat(120);
    const q = {
      question: '请阅读材料判断正误',
      subQuestions: [
        { label: 'A', text: longText, answer: true },
        { label: 'B', text: '短选项', answer: false }
      ],
      explanation: '解析'
    };
    const out = window.filterLectureStyleQuestion(q);
    expect(out).not.toBeNull();
    expect(out.longForm).toBe(true);
    expect(out.subQuestions[0].text).toBe(longText);
    expect(out.subQuestions[0].text).not.toContain('过长已省略');
  });

  test('总长 >4000 字：保留，不返回 null', () => {
    const q = {
      question: '题干'.repeat(2500),
      subQuestions: [{ label: 'A', text: '选项', answer: true }],
      explanation: '解析'.repeat(1000)
    };
    const out = window.filterLectureStyleQuestion(q);
    expect(out).not.toBeNull();
    expect(out.longForm).toBe(true);
    expect(out.question.length).toBeGreaterThan(4000);
  });

  test('普通短题不标 longForm', () => {
    const out = window.filterLectureStyleQuestion({
      question: '短题干',
      subQuestions: [{ label: 'A', text: '短选项', answer: true }],
      explanation: '短解析'
    });
    expect(out).not.toBeNull();
    expect(out.longForm).toBeUndefined();
  });
});
