/**
 * 旧版页面回退入口与 feature flag。
 *
 * 回退方式（详见 docs/P1-7-React迁移说明.md）：
 *   - URL 加 `?legacy=1`：整页跳转到旧版入口（保留当前 hash 深链）；
 *   - `localStorage.tatabox_shell_mode = 'legacy'`：持久化回退；
 *   - URL 加 `?legacy=0`：清除持久化回退并回到 React 壳。
 * 旧版入口文件名默认 `legacy.html`（部署接入时把旧 index.html 保留为该文件），
 * 可用 localStorage.tatabox_legacy_entry 或 window.__TATABOX_LEGACY_ENTRY__ 覆盖。
 */
export const DEFAULT_LEGACY_ENTRY = 'legacy.html';
export const SHELL_MODE_KEY = 'tatabox_shell_mode';
export const LEGACY_ENTRY_KEY = 'tatabox_legacy_entry';

export function getLegacyEntry() {
  try {
    const stored = localStorage.getItem(LEGACY_ENTRY_KEY);
    if (stored) return stored;
  } catch (e) { /* 隐私模式忽略 */ }
  if (typeof window !== 'undefined' && typeof window.__TATABOX_LEGACY_ENTRY__ === 'string' && window.__TATABOX_LEGACY_ENTRY__) {
    return window.__TATABOX_LEGACY_ENTRY__;
  }
  return DEFAULT_LEGACY_ENTRY;
}

export function getLegacyHref(routePath) {
  const hash = routePath && routePath !== '/' ? '#' + routePath : '#/';
  return getLegacyEntry() + hash;
}

export function isLegacyRequested() {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('legacy') === '1') return true;
    if (params.get('legacy') === '0') return false;
    return localStorage.getItem(SHELL_MODE_KEY) === 'legacy';
  } catch (e) {
    return false;
  }
}

export function maybeRedirectToLegacy() {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    const flag = params.get('legacy');

    if (flag === '0') {
      localStorage.removeItem(SHELL_MODE_KEY);
      const url = new URL(window.location.href);
      url.searchParams.delete('legacy');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
      return false;
    }

    if (!isLegacyRequested()) return false;
    const entry = getLegacyEntry();
    const hash = window.location.hash || '#/';
    window.location.replace(entry + hash);
    return true;
  } catch (e) {
    return false;
  }
}

export function setShellMode(mode) {
  try {
    if (mode === 'legacy') localStorage.setItem(SHELL_MODE_KEY, 'legacy');
    else localStorage.removeItem(SHELL_MODE_KEY);
  } catch (e) { /* 忽略 */ }
}
