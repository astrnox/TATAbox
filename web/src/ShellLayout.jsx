/**
 * React 壳布局
 * ----------------------------------------------------------------------------
 * 职责：布局槽位（skip-link / header / 移动端导航 / main / footer / 底部标签栏）、
 * 启动期按需注入 legacy 基础 CSS/JS、绑定壳层交互、路由变化时同步 legacy 导航状态。
 * 壳结构（header/footer）来自构建期从根 index.html 抽取的 legacy 片段，保证视觉 1:1。
 */
import React, { Suspense, useEffect, useRef } from 'react';
import shellFragments from 'virtual:legacy-shell';
import { useRoute } from './router.jsx';
import { useTheme } from './theme.jsx';
import { bindLegacyShellChrome, onRouteChange } from './legacy/bridge.js';
import { ensureBaseLegacyAssets } from './legacy/assetLoader.js';
import RouteLoading from './RouteLoading.jsx';

export default function ShellLayout({ children }) {
  const { path, navigate } = useRoute();
  const { theme } = useTheme();
  const pathRef = useRef(path);
  pathRef.current = path;

  // 启动期注入 legacy 基础 CSS/JS（与路由级懒加载配合：基础资源只加载一次）
  useEffect(() => {
    let alive = true;
    ensureBaseLegacyAssets()
      .then(() => {
        if (!alive) return;
        onRouteChange(pathRef.current);
      })
      .catch((err) => {
        console.error('[react-shell] legacy 基础资源加载失败:', err);
      });
    return () => { alive = false; };
  }, []);

  // 壳层交互（data-route 委托 / 主题按钮 / 汉堡菜单 / 更多下拉 / 排行榜入口）
  useEffect(() => bindLegacyShellChrome({ navigate }), [navigate]);

  // 路由变化：同步标题 / 顶栏高亮 / 底部标签栏 / 回到顶部
  useEffect(() => {
    onRouteChange(path);
    try { window.scrollTo(0, 0); } catch (e) { /* 忽略 */ }
  }, [path]);

  // 主题三态：同步 legacy 主题按钮的无障碍文案
  useEffect(() => {
    const label = theme === 'light' ? '切换深色模式' : theme === 'dark' ? '切换夜巡模式' : '切换浅色模式';
    const buttons = document.querySelectorAll('#themeToggle, #themeToggleMobile, .theme-toggle');
    buttons.forEach((btn) => {
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
    });
  }, [theme]);

  return (
    <>
      <div className="shell-slot shell-slot--top">
        <div dangerouslySetInnerHTML={{ __html: shellFragments.skipLinkHtml }} />
        <div dangerouslySetInnerHTML={{ __html: shellFragments.headerHtml }} />
        <div dangerouslySetInnerHTML={{ __html: shellFragments.mobileNavHtml }} />
      </div>
      <main id="app-main">
        <Suspense fallback={<RouteLoading />}>
          {children}
        </Suspense>
      </main>
      <div className="shell-slot shell-slot--bottom" dangerouslySetInnerHTML={{ __html: shellFragments.footerHtml }} />
    </>
  );
}
