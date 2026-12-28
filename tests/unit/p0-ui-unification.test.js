/**
 * P0 UI 约定回归：本地题库默认、CnBO 入口、统一加载动画。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('P0 UI 约定', () => {
  test('题目数据源默认本地（不再默认 cloud）', () => {
    const files = [
      'js/pages/exam.js',
      'js/pages/practice-data.js',
      'js/pages/practice-filters.js',
      'js/pages/practice-pull.js',
      'js/pages/user-profile.js',
      'js/admin/admin.js'
    ];
    for (const f of files) {
      const s = read(f);
      expect(s).not.toContain("loadSetting('question_source', 'cloud')");
      expect(s).toContain("loadSetting('question_source', 'local')");
    }
  });

  test('模考页有 CnBO 联赛真题原卷入口与练习页来源深链', () => {
    const exam = read('js/pages/exam.js');
    expect(exam).toContain('CnBO 联赛真题原卷');
    expect(exam).toContain('#/practice?source=cnbo');
    expect(read('index.html')).toContain('#/practice?source=cnbo');
    expect(read('js/pages/practice-page.js')).toContain("params.get('source')");
  });

  test('加载动画统一为 bq-spinner，不再使用 DNA/原子轨道', () => {
    expect(read('js/pages/exam.js')).not.toContain('bq-loader-dna');
    expect(read('js/pages/daily-billion.js')).not.toContain('bq-loader-atom');
    expect(read('js/pages/daily-billion.js')).not.toContain('bq-loader-typing');
    expect(read('index.html')).not.toContain('bq-boot-pairs');
    expect(read('index.html')).toContain('bq-boot-spinner');
    expect(read('css/loaders.css')).toContain('.bq-spinner');
    expect(read('css/loaders.css')).toContain('@keyframes bqSpinnerRotate');
    for (const page of ['quiz.html', 'wiki.html', 'resources.html']) {
      expect(read(page)).toContain('css/loaders.css');
    }
    expect(read('sw.js')).toContain("'./css/loaders.css'");
  });
});
