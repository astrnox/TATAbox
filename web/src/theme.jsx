/**
 * 主题 Provider：三态 light / dark / night
 * ----------------------------------------------------------------------------
 * - localStorage key 沿用旧约定 `bioquest-theme`（见 js/core/theme-init.js）；
 * - 无存储时跟随系统 prefers-color-scheme（只映射 light/dark，与旧 theme-init 一致）；
 * - 同步写入 legacy 的 saveSetting('theme', ...)（若 storage.js 已加载），
 *   并监听 data-theme 属性变化 / storage 事件，保证与 legacy toggleTheme 双向同步。
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

export const THEME_KEY = 'bioquest-theme';
export const THEMES = ['light', 'dark', 'night'];

function readInitialTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (THEMES.includes(saved)) return saved;
    if (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
  } catch (e) { /* 隐私模式忽略 */ }
  return 'light';
}

const ThemeContext = createContext(null);

export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(readInitialTheme);
  const themeRef = useRef(theme);
  themeRef.current = theme;

  const applyTheme = useCallback((next, { persist = true } = {}) => {
    if (!THEMES.includes(next)) return;
    themeRef.current = next;
    setThemeState(next);
    try { document.documentElement.setAttribute('data-theme', next); } catch (e) { /* 忽略 */ }
    if (persist) {
      try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* 忽略 */ }
      try {
        if (typeof window.saveSetting === 'function') window.saveSetting('theme', next);
      } catch (e) { /* 忽略 */ }
    }
  }, []);

  useEffect(() => {
    try { document.documentElement.setAttribute('data-theme', themeRef.current); } catch (e) { /* 忽略 */ }

    const onStorage = (e) => {
      if (e.key === THEME_KEY && THEMES.includes(e.newValue) && e.newValue !== themeRef.current) {
        applyTheme(e.newValue, { persist: false });
      }
    };
    window.addEventListener('storage', onStorage);

    let observer = null;
    if (typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(() => {
        const attr = document.documentElement.getAttribute('data-theme');
        if (THEMES.includes(attr) && attr !== themeRef.current) {
          themeRef.current = attr;
          setThemeState(attr);
        }
      });
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    }

    return () => {
      window.removeEventListener('storage', onStorage);
      if (observer) observer.disconnect();
    };
  }, [applyTheme]);

  const cycleTheme = useCallback(() => {
    const idx = THEMES.indexOf(themeRef.current);
    applyTheme(THEMES[(idx + 1) % THEMES.length]);
  }, [applyTheme]);

  // 暴露给 legacy 桥（window.toggleTheme 包装、按钮交互）
  useEffect(() => {
    window.__TATABOX_THEME__ = {
      get: () => themeRef.current,
      set: (next) => applyTheme(next),
      cycle: cycleTheme,
      themes: THEMES
    };
    return () => {
      if (window.__TATABOX_THEME__ && window.__TATABOX_THEME__.cycle === cycleTheme) {
        delete window.__TATABOX_THEME__;
      }
    };
  }, [applyTheme, cycleTheme]);

  const value = useMemo(() => ({
    theme,
    setTheme: applyTheme,
    cycleTheme,
    themes: THEMES
  }), [theme, applyTheme, cycleTheme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme 必须在 ThemeProvider 内使用');
  return ctx;
}
