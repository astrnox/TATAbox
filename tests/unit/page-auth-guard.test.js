/**
 * @jest-environment jsdom
 *
 * 页面级认证/加载健壮性回归：
 * 1) 登录敏感路由声明 waitAuth，首帧等待会话恢复；
 * 2) practice-input 的全局 keydown 在 practice.js 未加载时让出；
 * 3) 分子/基因组资源本地优先 + CDN 兜底；
 * 4) 「我的」信用徽标直接绑定 /credit 跳转。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '../..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

test('登录敏感路由声明 waitAuth', () => {
  (0, eval)(read('js/core/app-routes.js') + '\nwindow.__RoutesForTest = Routes;'); // eslint-disable-line no-eval
  const routes = window.__RoutesForTest;
  ['/community', '/analytics', '/leaderboard', '/credit', '/credit-leaderboard',
    '/wrongbook', '/study', '/trends', '/teacher', '/daily-billion', '/bio-calc']
    .forEach((r) => {
      expect(routes[r]).toBeTruthy();
      expect(routes[r].waitAuth).toBe(true);
    });
});

test('practice-input 在 PracticeState 未定义时不抛错', () => {
  expect(() => {
    (0, eval)(read('js/pages/practice-input.js')); // eslint-disable-line no-eval
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true }));
  }).not.toThrow();
});

test('分子/基因组资源本地优先且带 CDN 兜底', () => {
  const molecule = read('js/integrations/molecule-viewer.js');
  expect(molecule).toContain('data/pdb/');
  expect(molecule).toContain('cdn.jsdelivr.net/npm/3dmol');
  expect(molecule).toContain("'2DN2': '人类脱氧血红蛋白");

  const rdkit = read('js/integrations/rdkit-viewer.js');
  expect(rdkit).toContain('cdn.jsdelivr.net/npm/@rdkit/rdkit');
  expect(rdkit).toContain('_wasmBase = CDN_BASE');

  const genome = read('js/integrations/genome-browser.js');
  expect(genome).toContain('cdn.jsdelivr.net/npm/igv@3.8.4');
  expect(genome).toContain('BUILTIN_GENOMES');
  expect(genome).toContain('加载超时');
});

test('_resolveAuthReady 会释放早先注册的认证等待者', async () => {
  const combined = '(function(){\n' +
    read('js/core/auth-ui.js') + '\n' +
    read('js/core/app-auth.js') + '\n' +
    'window.__authReadyPromiseForTest = _authReadyPromise;\n' +
    'window.__resolveAuthReadyForTest = _resolveAuthReady;\n' +
    '})();';
  (0, eval)(combined); // eslint-disable-line no-eval

  let resolved = false;
  window.__authReadyPromiseForTest.then(() => { resolved = true; });
  window.__resolveAuthReadyForTest();
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(resolved).toBe(true);
  expect(window._authReadyDone).toBe(true);
});

test('分子预设 PDB 已本地打包且内容有效', () => {
  ['1BNA', '1MBN', '1HHO', '1CRN', '6LU7', '1AKE', '2DN2', '1IGT'].forEach((id) => {
    const pdb = fs.readFileSync(path.join(ROOT, 'data/pdb/' + id + '.pdb'), 'utf8');
    expect(pdb).toMatch(/^(ATOM|HETATM)/m);
  });
});

test('「我的」信用徽标直接跳转信用中心', () => {
  const userPage = read('js/pages/user-page.js');
  expect(userPage).toContain("navigateTo('/credit')");
  expect(userPage).toContain('data-prevent-default');
});
