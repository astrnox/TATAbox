/**
 * 独立 legacy HTML 页面（wiki.html / resources.html）的适配：
 * 这些页面不是 SPA 模块，整页跳转到部署根目录下的旧页面，视觉 1:1 复用。
 */
import React, { useEffect } from 'react';
import { ROUTES } from './routes.jsx';

export default function LegacyPageRedirect({ routePath }) {
  const cfg = ROUTES[routePath] || ROUTES['/'];
  const href = cfg.href || '';

  useEffect(() => {
    if (!href) return undefined;
    const timer = setTimeout(() => {
      try { window.location.replace(href); } catch (e) { /* 忽略 */ }
    }, 0);
    return () => clearTimeout(timer);
  }, [href]);

  return (
    <div className="shell-route-status" role="status" aria-live="polite">
      <span className="shell-spinner" aria-hidden="true" />
      <span className="shell-route-status-text">正在打开 {href || '旧版页面'} …</span>
      <div className="shell-error-actions">
        {href && <a className="shell-btn" href={href}>若未自动跳转，请点击这里</a>}
        <a className="shell-btn" href="#/">返回首页</a>
      </div>
    </div>
  );
}
