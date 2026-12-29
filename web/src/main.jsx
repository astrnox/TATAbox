/**
 * P1-7 React 轻壳入口
 * ----------------------------------------------------------------------------
 * - 先检查 feature flag（?legacy=1 / localStorage.tatabox_shell_mode='legacy'）决定是否整页回退旧版；
 * - 正常渲染 React 壳：ErrorBoundary → ThemeProvider → App（HashRouter + ShellLayout + LegacyRoute）。
 * 业务逻辑不在此实现：全部由 LegacyRoute 适配层调用 legacy 模块。
 */
import React from 'react';
import { createRoot } from 'react-dom/client';
import './styles/shell.css';
import App from './App.jsx';
import { ThemeProvider } from './theme.jsx';
import ErrorBoundary from './ErrorBoundary.jsx';
import { maybeRedirectToLegacy } from './legacy/legacyEntry.js';

window.__TATABOX_REACT_SHELL__ = true;

if (!maybeRedirectToLegacy()) {
  const rootEl = document.getElementById('root');
  if (rootEl) {
    createRoot(rootEl).render(
      <ErrorBoundary>
        <ThemeProvider>
          <App />
        </ThemeProvider>
      </ErrorBoundary>
    );
  }
}
