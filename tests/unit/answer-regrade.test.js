/**
 * @jest-environment jsdom
 *
 * P0-6：官方答案变更后，本地历史成绩与错题本应可重算。
 */
const fs = require('fs');
const path = require('path');
const QuestionModel = require('../../js/core/question-model.js');

const SRC = fs.readFileSync(
  path.join(__dirname, '..', '..', 'js', 'core', 'answer-regrade.js'),
  'utf8'
);

function loadRegrade() {
  window.QuestionModel = QuestionModel;
  const originalReady = Object.getOwnPropertyDescriptor(document, 'readyState');
  Object.defineProperty(document, 'readyState', { value: 'loading', configurable: true });
  try {
    const factory = new Function('window', 'document', 'localStorage', SRC);
    factory(window, document, window.localStorage);
  } finally {
    if (originalReady) Object.defineProperty(document, 'readyState', originalReady);
    else delete document.readyState;
  }
  return window.BioQuestAnswerRegrade;
}

describe('P0-6 官方答案变更重算', () => {
  let regrade;
  beforeEach(() => {
    window.localStorage.clear();
    regrade = loadRegrade();
  });

  test('TFTT → TFTN：原本 3/4 得 1 分的历史记录重算为 4/4 得 2 分', () => {
    const record = {
      id: 'rec1',
      module: 'exam',
      score: 1,
      totalScore: 144,
      correctCount: 0,
      totalQuestions: 1,
      questions: [{
        questionId: 'q17',
        userAnswers: [true, false, true, false],
        score: 1,
        totalScore: 2,
        correctSubs: 3,
        totalSubs: 4,
        _correct: false
      }]
    };
    const change = {
      id: '2025-17-n',
      question_id: 'q17',
      type: 'answer_change',
      question_type: 'mtf',
      old_answer_key: 'TFTT',
      new_answer_key: 'TFTN'
    };
    const out = regrade.regradeRecord(record, { q17: change });
    expect(out.changed).toBe(true);
    expect(record.questions[0]).toMatchObject({ score: 2, correctSubs: 4, totalSubs: 4, _correct: true, official_regraded: true });
    expect(record).toMatchObject({ score: 2, correctCount: 1, totalQuestions: 1 });
    expect(out.correctedKeys).toEqual(expect.arrayContaining(['q17#sub1', 'q17#sub3']));
  });

  test('全 F 变更：FFFF 下全选错的历史记录重算为满分', () => {
    const record = {
      id: 'rec2',
      module: 'exam',
      score: 0,
      totalScore: 144,
      correctCount: 0,
      totalQuestions: 1,
      questions: [{
        questionId: 'q55',
        userAnswers: [false, false, false, false],
        score: 0,
        totalScore: 2,
        correctSubs: 0,
        totalSubs: 4,
        _correct: false
      }]
    };
    const change = {
      id: '2026-55-f',
      question_id: 'q55',
      type: 'answer_change',
      question_type: 'mtf',
      old_answer_key: 'TFFF',
      new_answer_key: 'FFFF'
    };
    const out = regrade.regradeRecord(record, { q55: change });
    expect(out.changed).toBe(true);
    expect(record.questions[0].score).toBe(2);
    expect(record.questions[0].correctSubs).toBe(4);
    expect(record.score).toBe(2);
  });

  test('regradeLocalRecords：更新本地记录并移除因勘误变对的错题', () => {
    window.localStorage.setItem('tatabox_records', JSON.stringify([{
      id: 'rec1',
      module: 'exam',
      score: 1,
      totalScore: 144,
      correctCount: 0,
      totalQuestions: 1,
      questions: [{
        questionId: 'q17',
        userAnswers: [true, false, true, false],
        score: 1,
        totalScore: 2,
        correctSubs: 3,
        totalSubs: 4,
        _correct: false
      }]
    }]));
    window.localStorage.setItem('tatabox_wrong_questions', JSON.stringify([
      { id: 'q17#sub3', qId: 'q17#sub3' },
      { id: 'other#sub1', qId: 'other#sub1' }
    ]));
    const result = regrade.regradeLocalRecords([{
      id: '2025-17-n',
      question_id: 'q17',
      type: 'answer_change',
      question_type: 'mtf',
      old_answer_key: 'TFTT',
      new_answer_key: 'TFTN'
    }]);
    expect(result.recordsChanged).toBe(1);
    expect(result.wrongRemoved).toBe(1);
    const records = JSON.parse(window.localStorage.getItem('tatabox_records'));
    expect(records[0].score).toBe(2);
    const wrongs = JSON.parse(window.localStorage.getItem('tatabox_wrong_questions'));
    expect(wrongs).toHaveLength(1);
    expect(wrongs[0].id).toBe('other#sub1');
  });

  test('作废题：按满分处理并移除对应错题', () => {
    const record = {
      id: 'rec3',
      module: 'exam',
      score: 0,
      totalScore: 144,
      correctCount: 0,
      totalQuestions: 1,
      questions: [{ questionId: 'q99', userAnswers: [true, true, true, true], score: 0, totalScore: 2, correctSubs: 0, totalSubs: 4, _correct: false }]
    };
    const out = regrade.regradeRecord(record, {
      q99: { id: 'void-99', question_id: 'q99', type: 'void', voided: true }
    });
    expect(out.changed).toBe(true);
    expect(record.questions[0]).toMatchObject({ score: 2, correctSubs: 4, _correct: true, official_voided: true });
    expect(record.score).toBe(2);
  });
});
