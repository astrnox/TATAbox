/**
 * React 壳根组件：HashRouter + ShellLayout + 路由分发
 * - 重定向路由：按 legacy app-routes 的 redirect / redirectFlag 语义替换 hash；
 * - 独立 legacy 页面（/wiki、/resources）：整页跳转；
 * - 其余路由：React.lazy 加载 LegacyRoute 适配层（每个路由各自 lazy 包装）。
 */
import React, { useEffect } from 'react';
import { HashRouter, useRoute } from './router.jsx';
import ShellLayout from './ShellLayout.jsx';
import RouteLoading from './RouteLoading.jsx';
import { resolveRoute } from './routes.jsx';

function RouteSwitch() {
  const { path, query } = useRoute();
  const route = resolveRoute(path);

  useEffect(() => {
    if (route.kind !== 'redirect') return;
    if (route.redirectFlag) {
      try { sessionStorage.setItem('bioquest:redirectFlag', route.redirectFlag); } catch (e) { /* 忽略 */ }
    }
    // 使用 replace 避免在历史栈中留下重定向中间态
    const target = '#' + route.redirect;
    try {
      window.history.replaceState(null, '', target);
      window.dispatchEvent(new Event('hashchange'));
    } catch (e) {
      window.location.hash = route.redirect;
    }
  }, [route]);

  if (route.kind === 'redirect') {
    return <RouteLoading label="正在跳转…" />;
  }

  const Component = route.component;
  const queryKey = query.toString();
  return <Component key={route.path + (queryKey ? '?' + queryKey : '')} />;
}

export default function App() {
  return (
    <HashRouter>
      <ShellLayout>
        <RouteSwitch />
      </ShellLayout>
    </HashRouter>
  );
}
