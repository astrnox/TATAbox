/**
 * P1-7 React 壳 ↔ legacy 运行时桥（经典脚本，由 LegacyRoute 适配层按序注入）
 * ----------------------------------------------------------------------------
 * 必须在 js/core/app.js 之后、js/core/app-boot.js 之前执行：
 *   1) 把 _AppState.initialized 置为 true，使 app-boot.js 的 initApp() 直接返回，
 *      避免 legacy 的 hash 路由与 initApp 抢占 React 壳的路由控制权；
 *   2) 暴露 rootElement / currentRoute 绑定入口（_AppState 是经典脚本的全局词法绑定，
 *      ES module 无法直接写入，只能由本经典脚本桥接）。
 * 不复制任何业务逻辑：判分 / 题库 / FSRS / storage 全部仍由 legacy 模块执行。
 */
(function () {
  'use strict';

  try {
    if (typeof _AppState !== 'undefined') {
      _AppState.initialized = true;
    }
  } catch (e) { /* 忽略 */ }

  window.__TATABOX_REACT_BRIDGE__ = {
    setRoot: function (el) {
      try {
        if (typeof _AppState !== 'undefined') _AppState.rootElement = el;
      } catch (e) { /* 忽略 */ }
    },
    setCurrentRoute: function (route) {
      try {
        if (typeof _AppState !== 'undefined') _AppState.currentRoute = route;
      } catch (e) { /* 忽略 */ }
    },
    getState: function () {
      try { return typeof _AppState !== 'undefined' ? _AppState : null; } catch (e) { return null; }
    }
  };
})();
