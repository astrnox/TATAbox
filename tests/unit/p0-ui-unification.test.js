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
    expect(read('css/loaders.css')).toContain('.cls-loading::before');
    for (const f of ['js/core/app-modules.js', 'js/pages/practice-share.js', 'js/pages/habits.js']) {
      expect(read(f)).not.toMatch(/animation:\s*spin/);
      expect(read(f)).not.toContain('border-top-color');
    }
    for (const page of ['quiz.html', 'wiki.html', 'resources.html']) {
      expect(read(page)).toContain('css/loaders.css');
    }
    expect(read('sw.js')).toContain("'./css/loaders.css'");
  });

  test('CnBO 真题池并行加载、慢网放宽超时并支持失败重试', () => {
    const page = read('js/pages/practice-page.js');
    expect(page).toContain("PracticeState.selectedCategory = 'all'");
    expect(page).toContain('PracticeState.conceptFilter = null');
    // 先发起真题池请求，再等待基础题库，避免大文件被串行拖到超时
    expect(page.indexOf('loadLeagueQuestions();')).toBeLessThan(page.indexOf('Promise.all([loadPracticeQuestions()'));
    const data = read('js/pages/practice-data.js');
    expect(data).toContain("'resource/all.json' + rv");
    expect(data).toContain('90000');
    expect(data).toContain('_leagueLoadPromise');
    expect(data).toContain('leagueError');
    const filters = read('js/pages/practice-filters.js');
    expect(filters).toContain('practice-league-status');
    expect(filters).toContain('practice-league-retry');
    expect(filters).toContain('practice-available-count');
  });
});
