/**
 * ============================================================
 * TATABOX — PRD §5-49：全局错误恢复机制
 * 捕获 JS 运行时错误，记录日志，尝试恢复页面状态；
 * 同时把错误交给常驻错误卡片（utils.js reportVisibleError），
 * 让用户能持续看到、复制并一键反馈。
 * ============================================================
 */
(function () {
  'use strict';

  var MAX_ERRORS = 5;
  var ERROR_WINDOW_MS = 10000; // 10秒内超过5个错误触发恢复
  var VISIBLE_DEDUPE_MS = 3000;
  var errorTimestamps = [];
  var errorLog = [];
  var _lastVisible = { message: '', at: 0 };

  function pruneOldErrors() {
    var now = Date.now();
    errorTimestamps = errorTimestamps.filter(function (t) { return now - t < ERROR_WINDOW_MS; });
  }

  function logError(message, source, lineno, colno, error) {
    errorLog.push({
      time: new Date().toISOString(),
      message: message,
      source: source,
      lineno: lineno,
      colno: colno,
      stack: error && error.stack ? error.stack : ''
    });
    // 只保留最近20条
    if (errorLog.length > 20) errorLog.shift();
    try {
      localStorage.setItem('tatabox_error_log', JSON.stringify(errorLog.slice(-10)));
    } catch (e) {}
  }

  function attemptRecovery() {
    try {
      // 检查页面主要内容是否为空
      var root = document.getElementById('page-content');
      if (root && root.innerHTML.trim() === '') {
        root.innerHTML =
          '<div style="text-align:center;padding:80px 24px;max-width:600px;margin:0 auto;">' +
          '<p style="font-size:1.1rem;color:var(--text-primary);margin-bottom:8px;">页面遇到了一些问题</p>' +
          '<p style="font-size:0.9rem;color:var(--text-muted);margin-bottom:24px;">别担心，你的数据已保存在本地</p>' +
          '<button data-on=\'["_cspReload"]\' style="padding:10px 28px;background:var(--color-sage,#5a7d5c);color:#fff;border:none;border-radius:16px;cursor:pointer;font-size:0.95rem;">刷新页面</button>' +
          '</div>';
      }
    } catch (e2) {}
  }

  /**
   * 过滤浏览器/网络噪声：这些不是产品缺陷，常驻提示只会干扰用户。
   * 真正的业务错误（TypeError / ReferenceError / 接口 4xx/5xx）仍会展示。
   */
  function isNoise(message, error) {
    var name = (error && error.name) || '';
    var msg = String(message || '');
    if (name === 'AbortError' || name === 'TimeoutError') return true;
    if (/ResizeObserver loop/i.test(msg)) return true;
    if (/^Script error\.?$/i.test(msg)) return true;
    if (/Load failed|NetworkError|Failed to fetch|network error/i.test(msg)) return true;
    if (/cancelled|ERR_ABORTED|AbortError/i.test(msg)) return true;
    return false;
  }

  function report(message, detail) {
    var now = Date.now();
    var key = String(message || '').slice(0, 160);
    if (key === _lastVisible.message && now - _lastVisible.at < VISIBLE_DEDUPE_MS) return;
    _lastVisible = { message: key, at: now };
    try {
      if (typeof window.reportVisibleError === 'function') {
        window.reportVisibleError(message, detail);
      } else if (typeof window.showToast === 'function') {
        window.showToast(message, 'error');
      }
    } catch (e) { /* 错误上报本身不能再次抛错 */ }
  }

  // 全局错误捕获
  window.addEventListener('error', function (event) {
    pruneOldErrors();
    errorTimestamps.push(Date.now());
    logError(event.message, event.filename, event.lineno, event.colno, event.error);
    if (errorTimestamps.length >= MAX_ERRORS) {
      attemptRecovery();
    }
    var msg = event.message || '页面脚本异常';
    if (isNoise(msg, event.error)) return;
    var detail = [event.filename, event.lineno ? '第 ' + event.lineno + ' 行' : '',
      event.error && event.error.stack ? event.error.stack : ''].filter(Boolean).join('\n');
    report('页面脚本异常：' + msg, detail);
  });

  // 未处理的 Promise 拒绝（#121：除记录日志外对用户可见）
  window.addEventListener('unhandledrejection', function (event) {
    var reason = event.reason;
    var msg = reason && reason.message ? reason.message : String(reason);
    logError('[UnhandledRejection] ' + msg, '', 0, 0, reason);
    console.warn('[TATABOX] 未处理的 Promise 拒绝:', msg);
    if (isNoise(msg, reason)) return;
    var stack = (reason && reason.stack) ? reason.stack : '';
    report('操作遇到问题：' + msg, stack);
  });

  console.log('[TATABOX] 全局错误恢复机制已启动');
})();
