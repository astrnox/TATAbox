/**
 * P1-6 真题脏文本清洗与题干校勘验收测试
 * -------------------------------------------------
 * 覆盖：
 *   1. normalizeBlanks / normalizeStem 纯函数；
 *   2. 「合于」上下文校勘（合法词结合于/适合于保留，误排与自指说明修正）；
 *   3. source_ref 推导（paper.page / image.page / 缺 page 回退）；
 *   4. cleanQuestionPool 合成用例：全角下划线、连续下划线、合于、
 *      重复题 alias_of、同题干不同题不误 alias、proofread_note、
 *      corrections 字段、答案不变、幂等；
 *   5. resource/all.json 与 data/corrections.json 实际审计结果；
 *   6. build-league-pool.js 已接入同一清洗函数。
 */
'use strict';

const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '../..');
const cleaner = require(path.join(ROOT, 'scripts/clean-question-text.js'));

const ALL_PATH = path.join(ROOT, 'resource/all.json');
const COUNT_PATH = path.join(ROOT, 'resource/count.json');
const CORRECTIONS_PATH = path.join(ROOT, 'data/corrections.json');
const BUILD_SCRIPT = path.join(ROOT, 'scripts/build-league-pool.js');

const pool = JSON.parse(fs.readFileSync(ALL_PATH, 'utf8'));
const questions = pool.questions;
const correctionsDoc = JSON.parse(fs.readFileSync(CORRECTIONS_PATH, 'utf8'));
const countDoc = JSON.parse(fs.readFileSync(COUNT_PATH, 'utf8'));

describe('normalizeBlanks / normalizeStem', () => {
  test('全角下划线统一为 ____（含连续全角）', () => {
    expect(cleaner.normalizeBlanks('甲是＿，乙是＿＿＿。')).toBe('甲是____，乙是____。');
  });

  test('2 个以上连续半角下划线统一为 ____，已合规的 ____ 与单下划线不动', () => {
    expect(cleaner.normalizeBlanks('甲___乙')).toBe('甲____乙');
    expect(cleaner.normalizeBlanks('甲_________乙')).toBe('甲____乙');
    expect(cleaner.normalizeBlanks('甲____乙')).toBe('甲____乙');
    expect(cleaner.normalizeBlanks('A_B_ 与 W_Y_')).toBe('A_B_ 与 W_Y_');
  });

  test('解析基因型上下文保留 ww__ 等连续下划线', () => {
    expect(cleaner.normalizeBlanks('ww__ 为白眼，W_Y_ 为红眼', { preserveGenotype: true }))
      .toBe('ww__ 为白眼，W_Y_ 为红眼');
    expect(cleaner.normalizeBlanks('原因是___。', { preserveGenotype: true }))
      .toBe('原因是____。');
  });

  test('normalizeStem 折叠空白并 trim（重复题干判定口径）', () => {
    expect(cleaner.normalizeStem('  下列  对应关系\t正确  ')).toBe('下列 对应关系 正确');
    expect(cleaner.normalizeStem('甲　乙')).toBe('甲 乙');
    expect(cleaner.normalizeStem(null)).toBe('');
  });
});

describe('「合于」上下文校勘', () => {
  test('误排「合于」被识别，合法复合词不误报', () => {
    expect(cleaner.findHeYuMisprints('孢子，合于')).toHaveLength(1);
    expect(cleaner.findHeYuMisprints('结合于膜表面')).toHaveLength(0);
    expect(cleaner.findHeYuMisprints('适合于指示不同尺度')).toHaveLength(0);
    expect(cleaner.findHeYuMisprints('符合于预期')).toHaveLength(0);
  });

  test('误排「合于」按上下文改为「合子」，合法词原样保留', () => {
    const r1 = cleaner.fixHeYuMisprints('C．孢子，合于');
    expect(r1.text).toBe('C．孢子，合子');
    expect(r1.replacements).toHaveLength(1);
    expect(r1.metaReplaced).toBe(false);

    const r2 = cleaner.fixHeYuMisprints('蛋白结合于膜表面，适合于指示');
    expect(r2.text).toBe('蛋白结合于膜表面，适合于指示');
    expect(r2.changed).toBe(false);

    const r3 = cleaner.fixHeYuMisprints('结合于膜；选项为合于');
    expect(r3.text).toBe('结合于膜；选项为合子');
  });

  test('解析中自指误排说明改写为规范校勘表述且不再含误排词', () => {
    const src = "C．正确。'合于'系'合子'排版之误。D．错误。";
    const res = cleaner.fixHeYuMisprints(src);
    expect(res.metaReplaced).toBe(true);
    expect(res.text).toContain('原卷将「合子」误排为形近字（已校正）');
    expect(res.text.indexOf('合于')).toBe(-1);
    expect(cleaner.findHeYuMisprints(res.text)).toHaveLength(0);
  });
});

describe('deriveSourceRef 来源题号推导', () => {
  test('缺 page → 原卷第 Y 题', () => {
    expect(cleaner.deriveSourceRef({ paper: { question_no: 12 } })).toBe('原卷第 12 题');
  });

  test('paper.page 优先 → 原卷第 X 页 · 第 Y 题', () => {
    expect(cleaner.deriveSourceRef({ paper: { question_no: 12, page: 3 } }))
      .toBe('原卷第 3 页 · 第 12 题');
  });

  test('无 paper.page 时回退 image.page / 子题图片 page', () => {
    expect(cleaner.deriveSourceRef({ paper: { question_no: 18 }, image: { page: 44 } }))
      .toBe('原卷第 44 页 · 第 18 题');
    expect(cleaner.deriveSourceRef({
      paper: { question_no: 53 },
      subQuestions: [{ image: { page: 7 } }]
    })).toBe('原卷第 7 页 · 第 53 题');
  });

  test('缺 paper.question_no 时从 source 兜底；全缺返回空串', () => {
    expect(cleaner.deriveSourceRef({ paper: {}, source: '2001 年联赛第 9 题 · 理论试卷' }))
      .toBe('原卷第 9 题');
    expect(cleaner.deriveSourceRef({})).toBe('');
  });
});

describe('cleanQuestionPool 合成用例', () => {
  function mk(over) {
    return Object.assign({
      id: 'Q',
      type: 'single',
      question: '题干',
      answer: 'A',
      answer_key: 'A',
      options: { A: '甲', B: '乙', C: '丙', D: '丁' },
      explanation: '',
      year: 2001,
      source: '2001 年全国中学生生物学联赛（CnBO）第 1 题 · 2001 全国中学生生物学联赛理论试卷',
      paper: { key: '2001', question_no: 1 }
    }, over);
  }

  const fixtures = [
    mk({
      id: 'FULL',
      question: '甲是＿，乙是＿＿＿。',
      explanation: '解析保持原意。'
    }),
    mk({
      id: 'RUN',
      question: '原因是_______？'
    }),
    mk({
      id: 'HEYU',
      question: '选择正确的是',
      options: { A: '合子', B: '孢子', C: '合于', D: '配子' },
      answer: 'C',
      answer_key: 'C',
      explanation: "C．正确。'合于'系'合子'排版之误，蛋白结合于膜。"
    }),
    mk({
      id: 'DUP-A',
      year: 2001,
      paper: { key: '2001', question_no: 10 },
      question: '自然界最小的细胞是',
      options: { A: '病毒', B: '支原体', C: '细菌', D: '衣原体' },
      answer: 'B',
      answer_key: 'B',
      explanation: '短解析'
    }),
    mk({
      id: 'DUP-B',
      year: 2014,
      paper: { key: '2014', question_no: 91 },
      question: '  自然界最小的细胞是  ',
      options: { A: '支原体', B: '病毒', C: '细菌', D: '衣原体' },
      answer: 'A',
      answer_key: 'A',
      explanation: '更完整解析：支原体是能独立生活的最小细胞。'
    }),
    mk({
      id: 'DIST-A',
      year: 2004,
      paper: { key: '2004', question_no: 64 },
      question: '下列对应关系正确的是',
      options: { A: '苔藓—配子体', B: '蕨类—孢子体', C: '裸子—花', D: '被子—果实' },
      answer: 'A',
      answer_key: 'A',
      explanation: '解析A'
    }),
    mk({
      id: 'DIST-B',
      year: 2004,
      paper: { key: '2004', question_no: 65 },
      question: '下列对应关系正确的是',
      options: { A: '石松—苔藓', B: '松叶兰—蕨类', C: '苏铁—被子', D: '浮萍—裸子' },
      answer: 'B',
      answer_key: 'B',
      explanation: '解析B'
    })
  ];

  const result = cleaner.cleanQuestionPool(fixtures, { date: '2026-12-29' });
  const byId = new Map(result.questions.map((q) => [q.id, q]));

  test('不修改入参、题量不变、每题有 source_ref', () => {
    expect(fixtures[0].question).toBe('甲是＿，乙是＿＿＿。');
    expect(result.questions).toHaveLength(fixtures.length);
    result.questions.forEach((q) => {
      expect(q.source_ref).toMatch(/^原卷第 (?:\d+ 页 · 第 )?\d+ 题$/);
    });
    expect(byId.get('FULL').source_ref).toBe('原卷第 1 题');
    expect(byId.get('DUP-B').source_ref).toBe('原卷第 91 题');
  });

  test('全角/连续下划线统一为 ____ 并写 proofread_note + corrections', () => {
    expect(byId.get('FULL').question).toBe('甲是____，乙是____。');
    expect(byId.get('FULL').proofread_note).toContain('全角填空符');
    expect(byId.get('RUN').question).toBe('原因是____？');
    expect(byId.get('RUN').proofread_note).toContain('连续下划线');

    const fullCorr = result.corrections.find((c) => c.id === 'FULL' && c.type === 'underline_fullwidth');
    expect(fullCorr).toMatchObject({
      id: 'FULL',
      field: 'question',
      before: '甲是＿，乙是＿＿＿。',
      after: '甲是____，乙是____。',
      type: 'underline_fullwidth',
      date: '2026-12-29'
    });
    const runCorr = result.corrections.find((c) => c.id === 'RUN' && c.type === 'underline_run');
    expect(runCorr).toMatchObject({
      field: 'question',
      before: '原因是_______？',
      after: '原因是____？',
      type: 'underline_run',
      date: '2026-12-29'
    });
  });

  test('合于误排校正：选项与解析均修改、合法词保留、答案不变', () => {
    const q = byId.get('HEYU');
    expect(q.options.C).toBe('合子');
    expect(q.options.A).toBe('合子');
    expect(cleaner.findHeYuMisprints(q.explanation)).toHaveLength(0);
    expect(q.explanation).toContain('原卷将「合子」误排为形近字（已校正）');
    expect(q.explanation).toContain('蛋白结合于膜');
    expect(q.answer).toBe('C');
    expect(q.answer_key).toBe('C');
    expect(q.proofread_note).toContain('合子');

    const optCorr = result.corrections.find((c) => c.id === 'HEYU' && c.field === 'options.C');
    expect(optCorr).toMatchObject({
      before: '合于',
      after: '合子',
      type: 'ocr_typo_heyu',
      date: '2026-12-29'
    });
    expect(optCorr.replacements).toBe(1);
    const expCorr = result.corrections.find((c) => c.id === 'HEYU' && c.field === 'explanation');
    expect(expCorr.meta_replaced).toBe(true);
    expect(cleaner.findHeYuMisprints(expCorr.after)).toHaveLength(0);
  });

  test('同题复现：保留更完整的一条为 canonical，其余 alias_of，不删题', () => {
    const a = byId.get('DUP-A');
    const b = byId.get('DUP-B');
    const canonicalId = b.alias_of ? 'DUP-A' : 'DUP-B';
    const canonical = byId.get(canonicalId);
    const aliased = canonicalId === 'DUP-A' ? b : a;
    expect(aliased.alias_of).toBe(canonicalId);
    expect(canonical.alias_of).toBeUndefined();
    expect(aliased.proofread_note).toContain('alias_of');

    const aliasCorr = result.corrections.find((c) => c.id === aliased.id && c.type === 'duplicate_alias');
    expect(aliasCorr).toMatchObject({
      field: 'alias_of',
      before: null,
      after: canonicalId,
      type: 'duplicate_alias',
      date: '2026-12-29'
    });
    const group = result.duplicate_groups.find((g) => g.member_ids.indexOf('DUP-A') >= 0);
    expect(group.decision).toBe('alias');
    expect(group.canonical_id).toBe(canonicalId);
    expect(group.member_ids.slice().sort()).toEqual(['DUP-A', 'DUP-B']);
  });

  test('同题干不同题：记录 stem_collision 裁定但不设 alias_of', () => {
    expect(byId.get('DIST-A').alias_of).toBeUndefined();
    expect(byId.get('DIST-B').alias_of).toBeUndefined();
    const group = result.duplicate_groups.find((g) => g.member_ids.indexOf('DIST-A') >= 0);
    expect(group.decision).toBe('distinct_no_alias');
    expect(group.kind).toBe('same_stem_distinct');
    expect(group.canonical_id).toBeNull();
    expect(group.member_ids.slice().sort()).toEqual(['DIST-A', 'DIST-B']);
    expect(result.corrections.some((c) => c.id === 'DIST-A' || c.id === 'DIST-B')).toBe(false);
  });

  test('答案字段全程不变，summary/audit 自检通过', () => {
    fixtures.forEach((src) => {
      const out = byId.get(src.id);
      expect(JSON.stringify(out.answer)).toBe(JSON.stringify(src.answer));
      expect(JSON.stringify(out.answer_key)).toBe(JSON.stringify(src.answer_key));
    });
    expect(result.summary.questions_total).toBe(7);
    expect(result.summary.questions_modified_text).toBe(3);
    expect(result.summary.alias_questions).toBe(1);
    expect(result.summary.duplicate_alias_groups).toBe(1);
    expect(result.summary.same_stem_distinct_groups).toBe(1);
    expect(result.summary.source_ref_questions).toBe(7);
    expect(result.audit.fullwidth_underscore_occurrences).toBe(0);
    expect(result.audit.fillin_run_residual_occurrences).toBe(0);
    expect(result.audit.heyu_typo_occurrences).toBe(0);
    expect(result.audit.heyu_legit_occurrences).toBeGreaterThanOrEqual(1);
    expect(result.audit.missing_source_ref).toBe(0);
    expect(result.audit.issues).toEqual([]);
    result.corrections.forEach((c) => {
      expect(c).toHaveProperty('id');
      expect(c).toHaveProperty('field');
      expect(c).toHaveProperty('before');
      expect(c).toHaveProperty('after');
      expect(c).toHaveProperty('type');
      expect(c).toHaveProperty('date');
    });
  });

  test('幂等：重复清洗不再改文本/不重复追加 proofread_note', () => {
    const second = cleaner.cleanQuestionPool(result.questions, { date: '2026-12-29' });
    expect(JSON.stringify(second.questions)).toBe(JSON.stringify(result.questions));
    expect(second.corrections.filter((c) => c.type !== 'duplicate_alias')).toHaveLength(0);
    expect(second.audit.issues).toEqual([]);
    expect(byId.get('FULL').proofread_note.split('；').length)
      .toBe(second.questions.find((q) => q.id === 'FULL').proofread_note.split('；').length);
  });
});

describe('resource/all.json 实际审计结果', () => {
  test('题量仍为 2885 且与 count.json 一致', () => {
    expect(questions).toHaveLength(2885);
    expect(countDoc.playable).toBe(2885);
  });

  test('全角 ＿ / 非 ____ 连续下划线 / 疑似误排合于 残留均为 0', () => {
    const audit = cleaner.auditPool(questions);
    expect(audit.fullwidth_underscore_occurrences).toBe(0);
    expect(audit.fillin_run_residual_occurrences).toBe(0);
    expect(audit.explanation_run_residual_occurrences).toBe(0);
    expect(audit.explanation_run_ignored_occurrences).toBe(2); // M4-84 解析 ww__
    expect(audit.heyu_typo_occurrences).toBe(0);
    expect(audit.heyu_legit_occurrences).toBe(7); // 结合于 ×5 + 适合于 ×2
    expect(audit.issues).toEqual([]);
    expect(fs.readFileSync(ALL_PATH, 'utf8').indexOf('＿')).toBe(-1);
  });

  test('剩余「合于」全部是合法复合词（结合于/适合于）', () => {
    const raw = fs.readFileSync(ALL_PATH, 'utf8');
    const allMatches = raw.match(/合于/g) || [];
    const legitMatches = raw.match(/(?:结合于|适合于)/g) || [];
    expect(allMatches.length).toBe(7);
    expect(legitMatches.length).toBe(7);
  });

  test('每题都有可查来源题号的 source_ref，页码优先取 image.page', () => {
    expect(cleaner.auditPool(questions).missing_source_ref).toBe(0);
    expect(cleaner.auditPool(questions).invalid_source_ref).toBe(0);
    questions.forEach((q) => {
      expect(q.source_ref).toMatch(/^原卷第 (?:\d+ 页 · 第 )?\d+ 题$/);
      expect(q.source_ref).toContain('第 ' + q.paper.question_no + ' 题');
    });
    const withPage = questions.filter((q) => /页/.test(q.source_ref));
    expect(withPage).toHaveLength(310);
    const m1 = questions.find((q) => q.id === 'M1-01-a053b4f9bcc9');
    expect(m1.source_ref).toBe('原卷第 1 题');
    const m3 = questions.find((q) => q.id === 'M3-133-4e48c8909cb7');
    expect(m3.source_ref).toBe('原卷第 44 页 · 第 18 题');
  });

  test('2001 第 1 题：填空符/选项合于/解析自指说明均已校勘并留痕', () => {
    const m1 = questions.find((q) => q.id === 'M1-01-a053b4f9bcc9');
    expect(m1.question).toContain('____');
    expect(m1.question.indexOf('＿')).toBe(-1);
    expect(m1.options.C).toBe('孢子，合子');
    expect(m1.explanation).not.toContain('合于');
    expect(m1.explanation).toContain('原卷将「合子」误排为形近字（已校正）');
    expect(m1.proofread_note).toContain('全角填空符');
    expect(m1.proofread_note).toContain('合子');
    expect(m1.answer).toBe('C');
    expect(m1.answer_key).toBe('C');
  });

  test('基因型占位不被误改（M4-84 解析保留 ww__），已合规的 M2-92 不误加校勘注', () => {
    const m4 = questions.find((q) => q.id === 'M4-84-a711ecbf6942');
    expect(m4.explanation).toContain('ww__');
    expect(m4.proofread_note).toBeUndefined();
    const m2 = questions.find((q) => q.id === 'M2-92-ac4313b75789');
    expect(m2.question).toContain('____');
    expect(m2.proofread_note).toBeUndefined();
  });

  test('重复题干裁定：7 组 alias_of（14 题中 7 题别名），5 组同题干不同题不误标', () => {
    const adjudication = cleaner.analyzeStemGroups(questions, null);
    expect(adjudication.duplicateGroups).toHaveLength(7);
    expect(adjudication.distinctGroups).toHaveLength(5);

    const byId = new Map(questions.map((q) => [q.id, q]));
    const aliasIds = questions.filter((q) => q.alias_of).map((q) => q.id);
    expect(aliasIds).toHaveLength(7);

    adjudication.duplicateGroups.forEach((group) => {
      const canonical = byId.get(group.canonical_id);
      expect(canonical).toBeTruthy();
      expect(canonical.alias_of).toBeUndefined();
      expect(group.member_ids).toHaveLength(2);
      group.member_ids.forEach((id) => {
        if (id === group.canonical_id) return;
        const q = byId.get(id);
        expect(q.alias_of).toBe(group.canonical_id);
        expect(q.proofread_note).toContain('alias_of');
      });
    });

    adjudication.distinctGroups.forEach((group) => {
      group.member_ids.forEach((id) => {
        expect(byId.get(id).alias_of).toBeUndefined();
      });
    });

    const auditAliases = cleaner.auditAliases(questions);
    expect(auditAliases.issues).toEqual([]);
  });

  test('data/corrections.json：字段完整、统计与 all.json 一致、答案摘要未变', () => {
    expect(correctionsDoc.schema_version).toBe(1);
    expect(correctionsDoc.corrections).toHaveLength(57);
    expect(correctionsDoc.duplicate_groups).toHaveLength(12);
    expect(correctionsDoc.answer_digest).toBe(cleaner.digestAnswers(questions));
    expect(correctionsDoc.answer_digest).toBe(cleaner.auditPool(questions).answer_digest);

    const s = correctionsDoc.summary;
    expect(s.questions_total).toBe(2885);
    expect(s.questions_modified_text).toBe(48);
    expect(s.questions_with_proofread_note).toBe(55);
    expect(s.corrections_total).toBe(57);
    expect(s.corrections_by_type).toEqual({
      underline_fullwidth: 37,
      ocr_typo_heyu: 2,
      underline_run: 11,
      duplicate_alias: 7
    });
    expect(s.underline_fullwidth_questions).toBe(37);
    expect(s.underline_run_questions).toBe(11);
    expect(s.heyu_corrected_questions).toBe(1);
    expect(s.heyu_corrected_occurrences).toBe(2);
    expect(s.duplicate_alias_groups).toBe(7);
    expect(s.alias_questions).toBe(7);
    expect(s.same_stem_distinct_groups).toBe(5);
    expect(s.stem_groups_adjudicated).toBe(12);
    expect(s.source_ref_questions).toBe(2885);

    const byId = new Map(questions.map((q) => [q.id, q]));
    correctionsDoc.corrections.forEach((c) => {
      expect(c.id).toBeTruthy();
      expect(c.field).toBeTruthy();
      expect(c.type).toBeTruthy();
      expect(c.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Object.prototype.hasOwnProperty.call(c, 'before')).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(c, 'after')).toBe(true);
      expect(byId.has(c.id)).toBe(true);
      expect(c.before).not.toEqual(c.after);
      expect(byId.get(c.id).proofread_note).toBeTruthy();
    });

    const groups = correctionsDoc.duplicate_groups;
    expect(groups.filter((g) => g.decision === 'alias')).toHaveLength(7);
    expect(groups.filter((g) => g.decision === 'distinct_no_alias')).toHaveLength(5);
    groups.forEach((g) => {
      expect(g.group_id).toMatch(/^DG-[0-9a-f]{12}$/);
      expect(Array.isArray(g.member_ids)).toBe(true);
      expect(g.member_ids.length).toBeGreaterThanOrEqual(2);
      expect(g.reason).toBeTruthy();
    });
  });

  test('非静默：每条文本校勘都有 proofread_note，每条 alias 都有 corrections 记录', () => {
    const textTypes = ['underline_fullwidth', 'underline_run', 'ocr_typo_heyu'];
    const textCorrections = correctionsDoc.corrections.filter((c) => textTypes.indexOf(c.type) >= 0);
    const modifiedIds = new Set(textCorrections.map((c) => c.id));
    expect(modifiedIds.size).toBe(48);
    modifiedIds.forEach((id) => {
      const q = questions.find((x) => x.id === id);
      expect(q && q.proofread_note).toBeTruthy();
    });
    const aliasIds = new Set(questions.filter((q) => q.alias_of).map((q) => q.id));
    const loggedAlias = new Set(correctionsDoc.corrections
      .filter((c) => c.type === 'duplicate_alias')
      .map((c) => c.id));
    expect(loggedAlias).toEqual(aliasIds);
  });
});

describe('build-league-pool.js 重建集成', () => {
  test('重建生成 all.json 后调用同一清洗函数并写 corrections', () => {
    const src = fs.readFileSync(BUILD_SCRIPT, 'utf8');
    expect(src).toContain("require('./clean-question-text.js')");
    expect(src).toContain('cleanQuestionPool(questions');
    expect(src).toContain('questions: cleaned.questions');
    expect(src).toContain('writeCorrectionsFile(cleaned');
  });

  test('node scripts/clean-question-text.js --check 退出码 0', () => {
    const res = spawnSync(process.execPath, [path.join(ROOT, 'scripts/clean-question-text.js'), '--check'], {
      cwd: ROOT,
      encoding: 'utf8'
    });
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('check OK');
  });
});
