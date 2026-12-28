/**
 * P0-1 / P0-5 / P0-7 回归：
 *   - 版权与来源配置（rights-config）、按来源隐藏开关；
 *   - 版权与下架政策页 /rights、数据口径页 /stats 及 catalog.json；
 *   - frame-guard 与 SECURITY.md 部署风险记录。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('P0-1 版权配置与来源隐藏', () => {
  test('rights.json 各题池有 hidden 布尔字段，且版权/下架政策页已接入路由', () => {
    const rights = JSON.parse(read('data/rights.json'));
    for (const key of Object.keys(rights.pools)) {
      expect(typeof rights.pools[key].hidden).toBe('boolean');
    }
    expect(read('js/core/app-routes.js')).toContain("'/rights'");
    expect(read('js/core/app-routes.js')).toContain("'/stats'");
    expect(read('js/core/app-modules.js')).toContain('renderRightsPage');
    expect(read('js/core/app-modules.js')).toContain('renderStatsPage');
    expect(read('index.html')).toContain('js/core/rights-config.js');
    expect(read('index.html')).toContain('js/core/legal-pages.js');
    expect(read('index.html')).toContain('href="#/rights"');
    expect(read('index.html')).toContain('href="#/stats"');
  });

  test('rights-config 能识别隐藏题池、分类题目并生成许可徽章', async () => {
    const src = read('js/core/rights-config.js');
    const fakeWindow = {};
    const fakeFetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        project: { official: false },
        pools: {
          league_pool: { hidden: true, license_spdx: 'LicenseRef-ThirdParty-AllRightsReserved', attribution_text: '版权归原主办方' },
          ibo_pool: { hidden: false, license_spdx: 'CC-BY-NC-SA-4.0' }
        }
      })
    });
    // 以普通脚本方式执行 IIFE（不依赖 jsdom，避免 ESM 依赖冲突）
    new Function('window', 'globalThis', 'fetch', src)(fakeWindow, fakeWindow, fakeFetch);
    await fakeWindow.BioQuestRights.load();
    expect(fakeWindow.BioQuestRights.isHidden('league_pool')).toBe(true);
    expect(fakeWindow.BioQuestRights.isHidden('ibo_pool')).toBe(false);
    expect(fakeWindow.BioQuestRights.poolForQuestion({ competition: 'CnBO' })).toBe('league_pool');
    expect(fakeWindow.BioQuestRights.poolForQuestion({ competition: 'IBO' })).toBe('ibo_pool');
    expect(fakeWindow.BioQuestRights.poolForQuestion({ tags: ['provincial'] })).toBe('provincial_pool');
    const badge = fakeWindow.BioQuestRights.badgeHtml({ competition: 'CnBO' });
    expect(badge).toContain('href="#/rights"');
    expect(badge).toContain('data-rights-badge="league_pool"');
  });

  test('练习/模考加载会按 hidden 开关跳过来源，且提供一键切换脚本', () => {
    const data = read('js/pages/practice-data.js');
    expect(data).toContain('_isRightsHidden');
    expect(data).toContain("key: 'league_pool'");
    expect(data).toContain('_isRightsHidden(p.key)');
    expect(data).toContain('BioQuestRights.isHidden');
    expect(read('js/pages/exam.js')).toContain("window.BioQuestRights.isHidden('league_pool')");
    expect(read('scripts/rights-toggle.js')).toContain('pools[key].hidden');
    const pkg = JSON.parse(read('package.json'));
    expect(pkg.scripts['rights:hide']).toBeTruthy();
    expect(pkg.scripts['rights:show']).toBeTruthy();
  });
});

describe('P0-5 数据口径与数字字典', () => {
  test('catalog.json 与 stats.json 同源且解释差额', () => {
    const { computeStats, computeCatalog } = require('../../scripts/build-data-stats.js');
    const stats = computeStats();
    const catalog = JSON.parse(read('data/catalog.json'));
    expect(catalog).toEqual(computeCatalog(stats));
    expect(catalog.unique_questions).toBe(stats.unique_questions);
    expect(catalog.practice_visible_questions).toBe(stats.practice_visible_questions);
    expect(catalog.formulas.some((f) => /- 101 =/.test(f.expression))).toBe(true);
    expect(catalog.formulas.some((f) => /- 400 =/.test(f.expression))).toBe(true);
    expect(read('scripts/verify-data-stats.js')).toContain('data/catalog.json');
  });

  test('legal-pages 提供 /rights 与 /stats 渲染且无内联脚本', () => {
    const src = read('js/core/legal-pages.js');
    expect(src).toContain('function renderRightsPage');
    expect(src).toContain('function renderStatsPage');
    expect(src).toContain('data/catalog.json');
    expect(src).toContain('data/answer-changes.json');
    expect(src).not.toMatch(/<script/i);
  });

  test('真原卷卡片展示答案版本/官方通知/防污染提示，题目详情有许可徽章', () => {
    const exam = read('js/pages/exam.js');
    expect(exam).toContain('答案版本：最终');
    expect(exam).toContain('官方通知');
    expect(exam).toContain('你已做过其中');
    expect(read('js/pages/practice-quiz.js')).toContain('_renderRightsBadge(q)');
    expect(read('tests/a11y-scan.js')).toContain('A11Y_CONTRAST_BUDGET');
  });
});

describe('P0-7 点击劫持临时缓解', () => {
  test('index 引入 frame-guard，SECURITY.md 记录 GitHub Pages 风险与迁移清单', () => {
    expect(read('index.html')).toContain('js/core/frame-guard.js');
    const sec = read('SECURITY.md');
    expect(sec).toContain('GitHub Pages');
    expect(sec).toContain('X-Frame-Options');
    expect(sec).toContain('frame-guard.js');
    expect(sec).toContain('迁移验证清单');
    expect(read('sw.js')).toContain("'./js/core/frame-guard.js'");
  });
});
