/**
 * LegacyRoute 适配层的「挂载/卸载」实现
 * ----------------------------------------------------------------------------
 * 只负责：
 *   1. 把 #page-content 容器绑定给 legacy（_AppState.rootElement / currentRoute）；
 *   2. 首页：渲染构建期从根 index.html 抽取的首页 HTML，再调用 legacy reinitHomeComponents()；
 *   3. 其它路由：等待认证就绪（waitAuth）/ 复用 legacy 路由守卫（auth）→ window.loadModule(module)
 *      → 调用 legacy 的 initXxx / renderXxx 函数（不重写任何判分/题库/FSRS/storage 逻辑）；
 *   4. 卸载：清空容器与模块状态，释放路由专属资源。
 */

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function resolveLegacyFn(fnName, cfg) {
  if (!fnName) return null;
  const direct = window[fnName];
  if (typeof direct === 'function') return direct;
  if (fnName === 'renderGenomeBrowserPage') {
    if (window.GenomeBrowser && typeof window.GenomeBrowser.renderGenomeBrowserPage === 'function') {
      return window.GenomeBrowser.renderGenomeBrowserPage;
    }
    if (typeof window.initGenomeBrowser === 'function') {
      return (target) => window.initGenomeBrowser(cfg.path, target);
    }
  }
  return null;
}

/** 复用 legacy app-router 的访问守卫（_checkRouteAccess / _denyRouteAccess）与 waitAuth 等待逻辑 */
async function guardRouteAccess(cfg) {
  const hasLegacyGuard = typeof window._checkRouteAccess === 'function';

  if (cfg.auth && hasLegacyGuard) {
    let access = window._checkRouteAccess(cfg.path);
    if (!access || access.allowed) return { denied: false };
    if (window._authReadyDone !== true && typeof window.waitAuthReady === 'function') {
      await Promise.race([
        Promise.resolve(window.waitAuthReady()).catch(() => {}),
        delay(5000)
      ]);
      access = window._checkRouteAccess(cfg.path);
    }
    if (access && !access.allowed) {
      if (typeof window._denyRouteAccess === 'function') {
        window._denyRouteAccess(cfg.path, access);
        return { denied: true };
      }
      return { denied: false };
    }
    return { denied: false };
  }

  // waitAuth：等会话恢复再渲染，最多 5s（与 legacy app-router 一致）
  if (cfg.waitAuth && window._authReadyDone !== true && typeof window.waitAuthReady === 'function') {
    await Promise.race([
      Promise.resolve(window.waitAuthReady()).catch(() => {}),
      delay(5000)
    ]);
  }
  return { denied: false };
}

/**
 * 挂载 legacy 路由
 * @param {object} cfg 路由配置（见 routes.jsx）
 * @param {HTMLElement} container #page-content 容器
 * @param {{ isCancelled?: () => boolean }} ctx
 */
export async function mountLegacyRoute(cfg, container, ctx = {}) {
  const bridge = window.__TATABOX_REACT_BRIDGE__;
  if (bridge && typeof bridge.setRoot === 'function') bridge.setRoot(container);
  if (bridge && typeof bridge.setCurrentRoute === 'function') bridge.setCurrentRoute(cfg.path);

  // 与 legacy handleRoute 一致：清理旧状态
  try {
    container.classList.remove('animate-fade-out', 'animate-fade-in-up', 'page-content--home', 'page-enter', 'route-loading');
    container.style.opacity = '';
    container.style.transform = '';
  } catch (e) { /* 忽略 */ }

  // 离开全屏模块时清理（如每日亿题）
  if (cfg.path !== '/daily-billion' && typeof window.destroyDailyBillion === 'function') {
    try { window.destroyDailyBillion(); } catch (e) { /* 忽略 */ }
  }

  // 首页：渲染构建期从旧 index.html 抽取的首页片段（视觉 1:1）
  if (cfg.kind === 'home') {
    const mod = await import('virtual:legacy-home');
    if (ctx.isCancelled && ctx.isCancelled()) return;
    container.classList.add('page-content--home');
    container.innerHTML = mod.default.homeHtml;
    if (typeof window.reinitHomeComponents === 'function') {
      window.reinitHomeComponents();
    }
    try {
      if (typeof window.updateBottomTabBar === 'function') window.updateBottomTabBar('/');
    } catch (e) { /* 忽略 */ }
    try {
      if (typeof window._prefetchTabModules === 'function') window._prefetchTabModules();
    } catch (e) { /* 忽略 */ }
    return;
  }

  const access = await guardRouteAccess(cfg);
  if (ctx.isCancelled && ctx.isCancelled()) return;
  if (access.denied) return;

  // 页面模块本体仍由 legacy loadModule 加载（自带依赖表、去重、重试、超时）
  if (cfg.module) {
    if (typeof window.loadModule !== 'function') {
      throw new Error('legacy loadModule 未就绪，无法加载模块: ' + cfg.module);
    }
    await window.loadModule(cfg.module);
    if (ctx.isCancelled && ctx.isCancelled()) return;
  }

  const fnName = cfg.init || cfg.render;
  if (!fnName) throw new Error('路由未配置 legacy 渲染入口: ' + cfg.path);
  const fn = resolveLegacyFn(fnName, cfg);
  if (typeof fn !== 'function') {
    throw new Error('legacy 入口函数不存在: ' + fnName + '（模块 ' + (cfg.module || '-') + '）');
  }
  await fn(container);

  if (ctx.isCancelled && ctx.isCancelled()) return;

  // 非首页路由进入动画（与 app-modules.doRouteRender 一致）
  try {
    container.classList.add('page-enter');
    const handler = () => {
      container.classList.remove('page-enter');
      container.removeEventListener('animationend', handler);
    };
    container.addEventListener('animationend', handler);
  } catch (e) { /* 忽略 */ }

  try {
    if (typeof window.updateBottomTabBar === 'function') window.updateBottomTabBar(cfg.path);
  } catch (e) { /* 忽略 */ }
}

/** 卸载清理：清空容器内容、重置容器 class、释放全屏模块与路由状态 */
export function cleanupLegacyRoute(cfg, host) {
  try {
    if (cfg && cfg.module === 'daily-billion' && typeof window.destroyDailyBillion === 'function') {
      window.destroyDailyBillion();
    }
  } catch (e) { /* 忽略 */ }
  try {
    if (host) {
      host.innerHTML = '';
      host.classList.remove('page-content--home', 'page-enter', 'route-loading', 'animate-fade-in', 'animate-fade-in-up', 'animate-fade-out');
      host.style.opacity = '';
      host.style.transform = '';
      host.style.pointerEvents = '';
      host.style.visibility = '';
    }
  } catch (e) { /* 忽略 */ }
  try {
    const bridge = window.__TATABOX_REACT_BRIDGE__;
    if (bridge && typeof bridge.setCurrentRoute === 'function') bridge.setCurrentRoute('');
  } catch (e) { /* 忽略 */ }
}
