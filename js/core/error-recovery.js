/**
 * ============================================================
 * TATABOX — PRD §5-49：全局错误恢复机制
 * 捕获 JS 运行时错误，记录日志，尝试恢复页面状态
 * ============================================================
 */
(function () {
  'use strict';

  var MAX_ERRORS = 5;
  var ERROR_WINDOW_MS = 10000; // 10秒内超过5个错误触发恢复
  var errorTimestamps = [];
  var errorLog = [];
  var _visibleErrorKeys = {};
  var VISIBLE_ERROR_MAX = 30;

  // 无需打扰用户的噪声错误（第三方脚本/浏览器扩展/布局观察器）
  function isIgnorableError(message) {
    var msg = String(message || '');
    return /ResizeObserver loop|Script error\.?$|Non-Error promise rejection|^Load failed$|^NetworkError/i.test(msg);
  }

  function _visibleKey(message) {
    return String(message || '').replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z?/g, '').slice(0, 180);
  }

  function reportVisibleError(message, detail) {
    if (typeof window.showToast !== 'function') return;
    if (isIgnorableError(message)) return;
    var key = _visibleKey(message);
    if (_visibleErrorKeys[key]) return;
    if (Object.keys(_visibleErrorKeys).length >= VISIBLE_ERROR_MAX) _visibleErrorKeys = {};
    _visibleErrorKeys[key] = true;
    var brief = String(message || '').trim();
    if (brief.length > 140) brief = brief.slice(0, 140) + '…';
    window.showToast('页面遇到问题：' + brief, 'error', 0, detail || null);
  }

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

  // 全局错误捕获
  window.addEventListener('error', function (event) {
    pruneOldErrors();
    errorTimestamps.push(Date.now());
    logError(event.message, event.filename, event.lineno, event.colno, event.error);
    // 同步执行错误此前只在控制台可见；现在以常驻卡片展示，用户可一键反馈
    reportVisibleError(event.message, {
      type: 'window.error',
      message: event.message,
      source: event.filename,
      lineno: event.lineno,
      colno: event.colno,
      stack: event.error && event.error.stack ? event.error.stack : '',
      url: location.href
    });
    if (errorTimestamps.length >= MAX_ERRORS) {
      attemptRecovery();
    }
  });

  // 未处理的 Promise 拒绝（#121：除记录日志外对用户可见）
  var _lastRejectionToastAt = 0;
  window.addEventListener('unhandledrejection', function (event) {
    var reason = event.reason;
    var msg = reason && reason.message ? reason.message : String(reason);
    logError('[UnhandledRejection] ' + msg, '', 0, 0, reason);
    console.warn('[TATABOX] 未处理的 Promise 拒绝:', msg);
    // 用户主动取消（AbortError）属正常流程，不打扰用户
    if (reason && reason.name === 'AbortError') return;
    // 节流：5 秒内最多提示一次，避免连续失败触发 toast 风暴
    var now = Date.now();
    if (now - _lastRejectionToastAt < 5000) return;
    _lastRejectionToastAt = now;
    var brief = errText(msg);
    if (brief.length > 140) brief = brief.slice(0, 140) + '…';
    reportVisibleError('操作遇到问题：' + brief, {
      type: 'unhandledrejection',
      message: msg,
      stack: reason && reason.stack ? reason.stack : '',
      url: location.href
    });
  });

  console.log('[TATABOX] 全局错误恢复机制已启动');
})();