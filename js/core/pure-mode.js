/**
 * P1-8：主站纯净模式 UI 同步（?mode=pure 或 localStorage bioquest_mode_pure=1）
 * 与 mode-init.js 配套：mode-init 在首帧前设置 data-mode，本文件负责头部入口与 API。
 */
(function () {
  'use strict';
  var KEY = 'bioquest_mode_pure';

  function isPure() {
    try { return document.documentElement.getAttribute('data-mode') === 'pure'; } catch (e) { return false; }
  }

  function setPure(on) {
    var next = !!on;
    try {
      if (next) localStorage.setItem(KEY, '1');
      else localStorage.removeItem(KEY);
    } catch (e) { /* 忽略 */ }
    if (next) document.documentElement.setAttribute('data-mode', 'pure');
    else document.documentElement.removeAttribute('data-mode');
    syncEntry();
    try { window.dispatchEvent(new CustomEvent('bioquest:mode-changed', { detail: { pure: next } })); } catch (e) {}
    return next;
  }

  function syncEntry() {
    var link = document.querySelector('.header-lite-btn');
    if (!link) return;
    if (isPure()) {
      link.textContent = '退出纯净';
      link.title = '退出纯净模式，返回完整版';
      link.href = 'index.html';
      link.setAttribute('data-pure-exit', '1');
    } else {
      link.textContent = '纯净模式';
      link.title = '切换到纯净模式（无 3D / 无重动画 / 轻背景）';
      link.href = '?mode=pure';
      link.removeAttribute('data-pure-exit');
    }
  }

  function init() {
    // URL 参数优先：?mode=pure 开启并记忆；?mode=full 退出
    try {
      var m = /[?&]mode=(pure|full)(?:&|$)/.exec(location.search || '');
      if (m) {
        if (m[1] === 'pure') { try { localStorage.setItem(KEY, '1'); } catch (e) {} document.documentElement.setAttribute('data-mode', 'pure'); }
        else { try { localStorage.removeItem(KEY); } catch (e) {} document.documentElement.removeAttribute('data-mode'); }
      }
    } catch (e) {}
    syncEntry();
  }

  window.BioQuestPureMode = { isPure: isPure, set: setPure, init: init };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
