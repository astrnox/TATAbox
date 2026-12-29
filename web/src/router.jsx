/**
 * 轻量 hash 路由（兼容现有 #/xxx 深链与 #/practice?source=cnbo 形式，不引入 react-router 等额外依赖）
 */
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

const RouterContext = createContext(null);

export function parseHash(hash) {
  const raw = String(hash || '').replace(/^#/, '');
  const qIdx = raw.indexOf('?');
  const pathPart = qIdx >= 0 ? raw.slice(0, qIdx) : raw;
  const queryPart = qIdx >= 0 ? raw.slice(qIdx + 1) : '';
  let path = pathPart || '/';
  if (!path.startsWith('/')) path = '/' + path;
  if (path.length > 1 && path.endsWith('/')) path = path.replace(/\/+$/, '');
  return {
    path: path || '/',
    query: new URLSearchParams(queryPart),
    raw
  };
}

function readCurrent() {
  if (typeof window === 'undefined') return { path: '/', query: new URLSearchParams(''), raw: '/' };
  return parseHash(window.location.hash);
}

export function navigate(to, options = {}) {
  if (typeof window === 'undefined') return;
  const target = String(to || '/');
  const normalized = target.startsWith('#') ? target.slice(1) : target;
  const hash = '#' + (normalized.startsWith('/') ? normalized : '/' + normalized);
  if (options.replace) {
    if (window.location.hash === hash) return;
    window.history.replaceState(null, '', hash);
    window.dispatchEvent(new Event('hashchange'));
    return;
  }
  if (window.location.hash !== hash) {
    window.location.hash = hash;
  }
}

export function HashRouter({ children }) {
  const [route, setRoute] = useState(readCurrent);

  useEffect(() => {
    const onChange = () => setRoute(readCurrent());
    window.addEventListener('hashchange', onChange);
    window.addEventListener('popstate', onChange);
    // 首次无 hash 时规范为 #/（不产生额外历史记录）
    if (!window.location.hash || window.location.hash === '#') {
      window.history.replaceState(null, '', '#/');
      setRoute(readCurrent());
    }
    return () => {
      window.removeEventListener('hashchange', onChange);
      window.removeEventListener('popstate', onChange);
    };
  }, []);

  const value = useMemo(() => ({ ...route, navigate }), [route]);
  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

export function useRoute() {
  const ctx = useContext(RouterContext);
  if (!ctx) throw new Error('useRoute 必须在 HashRouter 内使用');
  return ctx;
}
