/**
 * P1-8 纯净模式 / Lite 合并 + P1-10 只读接口与安全头自检。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('P1-8 主站纯净模式与 Lite 合并', () => {
  test('lite.html 只做重定向到主站 ?mode=pure，不再加载第二套 UI', () => {
    const lite = read('lite.html');
    expect(lite).toContain('js/core/lite-redirect.js');
    expect(lite).toContain('index.html?mode=pure');
    expect(lite).not.toContain('lite-app.js');
    const redirect = read('js/core/lite-redirect.js');
    expect(redirect).toContain('#/today');
    expect(redirect).toContain('#/wrong');
    expect(redirect).toContain('index.html?mode=pure');
  });

  test('主站支持 ?mode=pure / 记忆开关与轻量 CSS', () => {
    expect(read('index.html')).toContain('css/pure-mode.css');
    expect(read('index.html')).toContain('js/core/pure-mode.js');
    expect(read('index.html')).toContain('?mode=pure');
    expect(read('js/core/mode-init.js')).toContain('bioquest_mode_pure');
    expect(read('js/core/pure-mode.js')).toContain('BioQuestPureMode');
    const css = read('css/pure-mode.css');
    expect(css).toContain('html[data-mode="pure"]');
    expect(css).toContain('animation-duration');
    expect(css).toContain('display: none !important');
  });
});

describe('P1-10 部署安全头与只读接口', () => {
  test('_headers 含完整安全头、frame-ancestors、API CORS 与 RSS 配置', () => {
    const h = read('_headers');
    ['Strict-Transport-Security', 'X-Content-Type-Options: nosniff', 'X-Frame-Options: DENY', "frame-ancestors 'none'", 'Referrer-Policy', 'Permissions-Policy'].forEach((x) => {
      expect(h).toContain(x);
    });
    expect(h).toContain('/api/*');
    expect(h).toContain('Access-Control-Allow-Origin: *');
    expect(h).toContain('/rss.xml');
  });

  test('只读 API 与 RSS 文件存在且为合法 JSON/XML', () => {
    const files = ['index.json', 'catalog.json', 'stats.json', 'answer-changes.json', 'official-papers.json', 'rights.json', 'corrections.json', 'daily-question.json'];
    files.forEach((f) => {
      const data = JSON.parse(read('api/v1/' + f));
      expect(data && typeof data === 'object').toBe(true);
    });
    const index = JSON.parse(read('api/v1/index.json'));
    expect(index.auth_required).toBe(false);
    expect(index.endpoints.length).toBeGreaterThanOrEqual(8);
    const daily = JSON.parse(read('api/v1/daily-question.json'));
    expect(daily.question && daily.question.id).toBeTruthy();
    expect(daily.question.answer_status).toBeTruthy();
    expect(read('rss.xml')).toContain('<rss version="2.0">');
  });
});
