/**
 * LegacyRoute 适配层组件
 * ----------------------------------------------------------------------------
 * 按路由动态注入 legacy CSS / JS（assetLoader），在 #page-content 容器内调用现有 render/init 函数
 * （legacyRender），处理 loading / 失败回退到旧版页面 / 卸载清理。
 * 不复制或重写判分、题库加载、FSRS、storage 等业务逻辑。
 */
import React, { useEffect, useRef, useState } from 'react';
import { ROUTES } from './routes.jsx';
import { ensureBaseLegacyAssets, loadRouteAssets, removeRouteStyles, BASE_CSS } from './legacy/assetLoader.js';
import { mountLegacyRoute, cleanupLegacyRoute } from './legacy/legacyRender.js';
import { getLegacyHref } from './legacy/legacyEntry.js';

export default function LegacyRoute({ routePath }) {
  const cfg = ROUTES[routePath] || ROUTES['/'];
  const hostRef = useRef(null);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const host = hostRef.current;
    if (!host) return undefined;

    host.innerHTML = '';
    host.classList.remove('page-content--home', 'page-enter', 'route-loading');
    setStatus('loading');
    setError(null);

    (async () => {
      try {
        await ensureBaseLegacyAssets();
        if (cancelled) return;
        await loadRouteAssets(cfg);
        if (cancelled) return;
        await mountLegacyRoute(cfg, host, { isCancelled: () => cancelled });
        if (cancelled) return;
        setStatus('ready');
      } catch (err) {
        if (cancelled) return;
        console.error('[react-shell] legacy 路由挂载失败:', cfg.path, err);
        setError(err);
        setStatus('error');
      }
    })();

    return () => {
      cancelled = true;
      try { cleanupLegacyRoute(cfg, host); } catch (e) { /* 忽略 */ }
      removeRouteStyles((cfg.css || []).filter((href) => !BASE_CSS.includes(href)));
    };
  }, [cfg, attempt]);

  const legacyHref = getLegacyHref(cfg.path);
  const isHome = cfg.kind === 'home';

  return (
    <div className="legacy-route-host">
      <div
        id="page-content"
        ref={hostRef}
        className={'page-content' + (isHome ? ' page-content--home' : '')}
        tabIndex={-1}
      />
      {status === 'loading' && (
        <div className="shell-route-status" role="status" aria-live="polite">
          <span className="shell-spinner" aria-hidden="true" />
          <span className="shell-route-status-text">加载中…</span>
        </div>
      )}
      {status === 'error' && (
        <div className="shell-route-status shell-route-status--error" role="alert">
          <h2 className="shell-route-status-title">页面加载失败</h2>
          <p className="shell-route-status-desc">
            「{cfg.title || cfg.path}」通过 legacy 适配层挂载时出错。
          </p>
          <pre className="shell-error-detail">{String((error && error.message) || error || '未知错误')}</pre>
          <div className="shell-error-actions">
            <button type="button" className="shell-btn shell-btn--primary" onClick={() => setAttempt((n) => n + 1)}>重试</button>
            <a className="shell-btn" href={legacyHref}>打开旧版页面</a>
            <a className="shell-btn" href="#/">返回首页</a>
          </div>
        </div>
      )}
    </div>
  );
}
