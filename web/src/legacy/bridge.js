/**
 * React 壳 ↔ legacy 交互桥
 * ----------------------------------------------------------------------------
 * 只做「事件与运行时胶水」，不复制 legacy 业务逻辑：
 *   - initLegacyRuntime()：核心脚本就绪后包装 window.toggleTheme（接到 ThemeProvider 三态），
 *     启动 legacy 认证初始化 initSupabase() 与隐私提示（等价旧 initApp 中与路由无关的部分）；
 *   - bindLegacyShellChrome()：为壳内复用的 legacy header / 移动端菜单 / 底部标签栏绑定交互
 *     （data-route 委托、主题切换、汉堡菜单、更多下拉、排行榜入口）；
 *   - onRouteChange()：路由变化后同步 legacy 的标题 / 导航高亮 / 底部标签栏高亮。
 */
import { ROUTES } from '../routes.jsx';

let runtimeInitialized = false;

export function initLegacyRuntime() {
  if (runtimeInitialized) return;
  runtimeInitialized = true;

  // 1) 主题：legacy 代码调用 toggleTheme() 时走 ThemeProvider 的三态（light/dark/night）
  const legacyToggle = typeof window.toggleTheme === 'function' ? window.toggleTheme : null;
  window.toggleTheme = function (theme) {
    const bridge = window.__TATABOX_THEME__;
    if (!bridge) return legacyToggle ? legacyToggle(theme) : undefined;
    if (theme === 'light' || theme === 'dark' || theme === 'night') {
      bridge.set(theme);
      return undefined;
    }
    if (theme === 'amber' || theme === 'indigo' || theme === 'rose') {
      // 色彩主题（强调色）仍由 legacy 实现处理
      return legacyToggle ? legacyToggle(theme) : undefined;
    }
    bridge.cycle();
    return undefined;
  };

  // 2) 认证初始化（Supabase / 本地存储回退）与隐私提示：与旧 initApp 对齐，但不接管路由
  try {
    if (typeof window.initSupabase === 'function') {
      const p = window.initSupabase();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  } catch (e) {
    console.warn('[react-shell] initSupabase 调用失败:', e);
  }
  try {
    if (typeof window._maybeShowPrivacyNotice === 'function') window._maybeShowPrivacyNotice();
  } catch (e) { /* 忽略 */ }
}

function getThemeBridge() {
  return (typeof window !== 'undefined' && window.__TATABOX_THEME__) || null;
}

function closeMobileMenuSafe() {
  if (typeof window.closeMobileMenu === 'function') {
    window.closeMobileMenu();
    return;
  }
  const hamburger = document.getElementById('hamburgerBtn');
  const mobileNav = document.getElementById('mobileNav');
  const overlay = document.getElementById('mobileOverlay');
  if (hamburger) {
    hamburger.classList.remove('active');
    hamburger.setAttribute('aria-expanded', 'false');
  }
  if (mobileNav) mobileNav.classList.remove('active');
  if (overlay) overlay.classList.remove('active');
  document.body.style.overflow = '';
}

function toggleMobileMenuSafe() {
  if (typeof window.toggleMobileMenu === 'function') {
    window.toggleMobileMenu();
    return;
  }
  const hamburger = document.getElementById('hamburgerBtn');
  const mobileNav = document.getElementById('mobileNav');
  const overlay = document.getElementById('mobileOverlay');
  if (!hamburger || !mobileNav || !overlay) return;
  const isActive = hamburger.classList.contains('active');
  if (isActive) {
    closeMobileMenuSafe();
  } else {
    hamburger.classList.add('active');
    hamburger.setAttribute('aria-expanded', 'true');
    mobileNav.classList.add('active');
    overlay.classList.add('active');
    document.body.style.overflow = 'hidden';
  }
}

function bindHeaderMore() {
  const wrap = document.getElementById('headerMore');
  const btn = document.getElementById('headerMoreBtn');
  const panel = document.getElementById('headerMorePanel');
  if (!wrap || !btn || !panel) return () => {};

  const setOpen = (open) => {
    wrap.classList.toggle('is-open', open);
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    panel.hidden = !open;
  };
  const isOpen = () => btn.getAttribute('aria-expanded') === 'true';

  const onBtnClick = (e) => {
    e.stopPropagation();
    setOpen(!isOpen());
  };
  const onPanelClick = (e) => {
    if (e.target && e.target.closest && e.target.closest('a')) setOpen(false);
  };
  const onDocClick = (e) => {
    if (isOpen() && !wrap.contains(e.target)) setOpen(false);
  };
  const onBlur = () => {
    setTimeout(() => {
      if (isOpen() && !wrap.contains(document.activeElement)) setOpen(false);
    }, 0);
  };

  btn.addEventListener('click', onBtnClick);
  panel.addEventListener('click', onPanelClick);
  document.addEventListener('click', onDocClick);
  btn.addEventListener('blur', onBlur);

  return () => {
    btn.removeEventListener('click', onBtnClick);
    panel.removeEventListener('click', onPanelClick);
    document.removeEventListener('click', onDocClick);
    btn.removeEventListener('blur', onBlur);
  };
}

/**
 * 绑定壳层交互（等价旧 app-boot.bindEvents 中与导航/菜单/主题相关的部分）
 * @param {{ navigate: (to: string, opts?: object) => void }} options
 */
export function bindLegacyShellChrome({ navigate }) {
  const onClick = (e) => {
    const target = e.target;
    if (!target || !target.closest) return;

    // 主题切换按钮（移动端抽屉）
    if (target.closest('#themeToggle') || target.closest('#themeToggleMobile')) {
      e.preventDefault();
      const themeBridge = getThemeBridge();
      if (themeBridge) themeBridge.cycle();
      return;
    }

    // 汉堡菜单
    if (target.closest('#hamburgerBtn')) {
      e.preventDefault();
      toggleMobileMenuSafe();
      return;
    }
    if (target.closest('#mobileOverlay') || target.closest('#mobileNavClose')) {
      e.preventDefault();
      closeMobileMenuSafe();
      return;
    }

    // 排行榜入口
    if (target.closest('#nav-leaderboard-btn-desktop') || target.closest('#nav-leaderboard-btn')) {
      e.preventDefault();
      if (typeof window.showLeaderboard === 'function') window.showLeaderboard();
      else navigate('/leaderboard');
      return;
    }

    // data-route 点击委托（与旧 app-boot.bindEvents 等价：解析 ?tab= → sessionStorage，再切 hash）
    const link = target.closest('[data-route]');
    if (link) {
      const route = link.getAttribute('data-route');
      if (route && ROUTES[route]) {
        e.preventDefault();
        try {
          const href = link.getAttribute('href') || '';
          const qIdx = href.indexOf('?');
          if (qIdx > 0) {
            const tab = new URLSearchParams(href.slice(qIdx + 1)).get('tab');
            if (tab) sessionStorage.setItem('bioquest:studyTab', tab);
          }
        } catch (e2) { /* 忽略 */ }
        closeMobileMenuSafe();
        navigate(route);
        return;
      }
    }
  };

  const onKey = (e) => {
    if (e.key !== 'Escape') return;
    closeMobileMenuSafe();
    const btn = document.getElementById('headerMoreBtn');
    const panel = document.getElementById('headerMorePanel');
    if (btn && panel && btn.getAttribute('aria-expanded') === 'true') {
      btn.setAttribute('aria-expanded', 'false');
      panel.hidden = true;
      const wrap = document.getElementById('headerMore');
      if (wrap) wrap.classList.remove('is-open');
    }
  };

  document.addEventListener('click', onClick);
  document.addEventListener('keydown', onKey);
  const cleanupHeaderMore = bindHeaderMore();

  // 初始兜底：认证脚本尚未就绪时，登录按钮也能打开 legacy 登录弹窗
  const authBtn = document.getElementById('auth-btn');
  if (authBtn && !authBtn.onclick && typeof window.showAuthModal === 'function') {
    authBtn.onclick = window.showAuthModal;
  }

  return () => {
    document.removeEventListener('click', onClick);
    document.removeEventListener('keydown', onKey);
    cleanupHeaderMore();
  };
}

/** 路由变化：同步标题 / 顶栏高亮 / 底部标签栏高亮 / 广播 legacy 路由事件 */
export function onRouteChange(path) {
  const cfg = ROUTES[path];
  try {
    if (typeof window.updatePageTitle === 'function') {
      window.updatePageTitle(path);
    } else {
      document.title = path === '/'
        ? 'TATABOX — 高中生物刷题平台'
        : `${(cfg && cfg.title) || '页面'} - TATABOX 高中生物学习平台`;
    }
  } catch (e) { /* 忽略 */ }
  try {
    if (typeof window.updateNavActive === 'function') window.updateNavActive(path);
  } catch (e) { /* 忽略 */ }
  try {
    if (typeof window.updateBottomTabBar === 'function') window.updateBottomTabBar(path);
  } catch (e) { /* 忽略 */ }
  try {
    document.dispatchEvent(new CustomEvent('bioquest:route-change'));
  } catch (e) { /* 忽略 */ }
}
