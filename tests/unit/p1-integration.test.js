/**
 * P1 集成检查：T 值路由、React 壳、Lite 合并、SQL baseline、数据校勘与部署文档均已接入。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('P1 集成接入', () => {
  test('P1-4 T 值估算器路由与模块接入主站/React 壳', () => {
    expect(read('js/core/app-routes.js')).toContain("'/t-value'");
    expect(read('js/core/app-modules.js')).toContain("initTValue");
    expect(read('index.html')).toContain('#/t-value');
    expect(read('web/src/routes.jsx')).toContain("'/t-value'");
    expect(read('js/core/t-value.js')).toContain('calcT');
  });

  test('P1-7 React 壳与 P1-9 baseline / P1-10 接口脚本已声明', () => {
    const pkg = JSON.parse(read('package.json'));
    ['build:react', 'verify:react', 'build:baseline', 'verify:baseline', 'db:verify', 'build:openapi', 'verify:openapi', 'verify:deploy', 'build:kb', 'verify:kb', 'verify:clean'].forEach((s) => {
      expect(pkg.scripts[s]).toBeTruthy();
    });
    expect(fs.existsSync(path.join(ROOT, 'react-dist/index.html'))).toBe(true);
    expect(fs.existsSync(path.join(ROOT, 'sql/baseline_latest.sql'))).toBe(true);
    expect(fs.existsSync(path.join(ROOT, 'docs/db-baseline.md'))).toBe(true);
    expect(fs.existsSync(path.join(ROOT, 'docs/P1-7-React迁移说明.md'))).toBe(true);
    expect(fs.existsSync(path.join(ROOT, 'docs/P1-10-部署迁移与只读接口.md'))).toBe(true);
  });

  test('P1-8 旧 lite 链接映射到主站纯净模式且不再加载 lite-app', () => {
    const lite = read('lite.html');
    expect(lite).not.toContain('js/lite/lite-app.js');
    expect(read('js/core/lite-redirect.js')).toContain('index.html?mode=pure');
  });
});
