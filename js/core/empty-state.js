/**
 * ============================================================
 * TATABOX — 统一「温暖空状态」组件（Issue #125）
 * 为各数据区域（错题/收藏/排行/点数流水等）提供一致的空状态：
 * 标题 + 提示 + 可选行动按钮。
 *
 * 用法：
 *   container.innerHTML = BioQuest.emptyStateHTML({
 *     title: '暂无错题记录',
 *     hint: '练习时答错的题目会自动收录到这里',
 *     action: { label: '去练习', onClick: function () {} }
 *   });
 * ============================================================
 */
(function () {
  'use strict';
  if (typeof window === 'undefined') return;

  var escapeHtml = (typeof window !== 'undefined' ? window : globalThis).escapeHtml; // 规范实现见 js/core/utils.js（Q-01 统一）

  /**
   * 生成空状态 HTML 字符串。
   * @param {Object} opts - { title, hint, action: { label, onClick }, className }
   * @returns {string}
   */
  function emptyStateHTML(opts) {
    opts = opts || {};
    var title = opts.title || '这里还空空的';
    var hint = opts.hint || '';
    var actionHTML = '';
    if (opts.action && opts.action.label) {
      actionHTML = '<button type="button" class="bq-empty-cta" data-empty-action="' +
        escapeHtml(opts.action.label) + '">' + escapeHtml(opts.action.label) + '</button>';
    }
    var cls = 'bq-empty-state' + (opts.className ? ' ' + opts.className : '');
    // 若 opts.action 同时携带 onClick，则同步注册到全局委托表
    // （emptyStateHTML 也支持可点击的行动按钮，与 renderEmptyState 行为一致）
    if (opts.action && opts.action.onClick && opts.action.label) {
      actionHandlers[String(opts.action.label)] = opts.action.onClick;
    }
    return (
      '<div class="' + cls + '" role="status">' +
        '<p class="bq-empty-title">' + escapeHtml(title) + '</p>' +
        (hint ? '<p class="bq-empty-hint">' + escapeHtml(hint) + '</p>' : '') +
        actionHTML +
      '</div>'
    );
  }

  // 全局按钮委托：action 不渲染成内联脚本，事件经委托表触发（与 CSP 兼容）
  var actionHandlers = {};
  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-empty-action]') : null;
    if (!btn) return;
    var fn = actionHandlers[btn.getAttribute('data-empty-action')];
    if (typeof fn === 'function') fn.call(btn, e);
  });

  /**
   * 渲染到容器（返回是否插入了空状态）。
   */
  function renderEmptyState(container, opts) {
    if (!container) return false;
    container.innerHTML = emptyStateHTML(opts);
    if (opts.action && opts.action.onClick && opts.action.label) {
      actionHandlers[String(opts.action.label)] = opts.action.onClick;
    }
    return true;
  }

  /* ---------------- Issue #184：统一错误态 ---------------- */

  var ERROR_STYLE_ID = 'bq-error-state-style';
  var actionSeq = 0;

  /**
   * 错误态新增的类（--error 修饰、.bq-empty-actions / .bq-empty-retry）
   * 不在全局 CSS 里，这里一次性注入，颜色全部走主题变量。
   */
  function injectErrorStyles() {
    try {
      if (typeof document.createElement !== 'function') return; // 测试沙箱等无 DOM 环境
      if (document.getElementById && document.getElementById(ERROR_STYLE_ID)) return;
      var host = document.head || document.body;
      if (!host) return;
      var style = document.createElement('style');
      style.id = ERROR_STYLE_ID;
      style.textContent = [
        '.bq-empty-state--error .bq-empty-title{color:var(--color-error,var(--color-text));}',
        '.bq-empty-actions{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin-top:6px;}',
        '.bq-empty-retry{margin-top:6px;padding:7px 18px;border-radius:16px;cursor:pointer;',
        '  border:1px solid var(--color-border);background:var(--color-surface);',
        '  color:var(--color-text-secondary);font-size:0.85rem;',
        '  transition:border-color 0.15s ease,color 0.15s ease;}',
        '.bq-empty-retry:hover{border-color:var(--color-primary);color:var(--color-primary);}'
      ].join('\n');
      host.appendChild(style);
    } catch (e) { /* 样式注入失败不影响结构渲染 */ }
  }

  /**
   * 生成错误态 HTML 字符串。
   * 与空状态共用 bq-empty-* 视觉，标题陈述状态，hint 给下一步建议。
   * @param {Object} opts - { title, hint, action: { label, onClick }, retry: { label, onClick } }
   * @returns {string}
   */
  function errorStateHTML(opts) {
    opts = opts || {};
    injectErrorStyles();
    var title = opts.title || '内容加载失败';
    var hint = opts.hint || '';
    var buttons = '';

    if (opts.action && opts.action.label) {
      var actionKey = 'act-' + (++actionSeq);
      if (typeof opts.action.onClick === 'function') actionHandlers[actionKey] = opts.action.onClick;
      buttons += '<button type="button" class="bq-empty-cta" data-empty-action="' +
        escapeHtml(actionKey) + '">' + escapeHtml(opts.action.label) + '</button>';
    }
    if (opts.retry && opts.retry.label) {
      var retryKey = 'retry-' + (++actionSeq);
      if (typeof opts.retry.onClick === 'function') actionHandlers[retryKey] = opts.retry.onClick;
      buttons += '<button type="button" class="bq-empty-retry" data-empty-action="' +
        escapeHtml(retryKey) + '">' + escapeHtml(opts.retry.label) + '</button>';
    }

    var cls = 'bq-empty-state bq-empty-state--error' + (opts.className ? ' ' + opts.className : '');
    return (
      '<div class="' + cls + '" role="alert">' +
        '<p class="bq-empty-title">' + escapeHtml(title) + '</p>' +
        (hint ? '<p class="bq-empty-hint">' + escapeHtml(hint) + '</p>' : '') +
        (buttons ? '<div class="bq-empty-actions">' + buttons + '</div>' : '') +
      '</div>'
    );
  }

  /**
   * 渲染错误态到容器（返回是否插入成功）。
   */
  function renderErrorState(container, opts) {
    if (!container) return false;
    container.innerHTML = errorStateHTML(opts);
    return true;
  }

  var api = {
    emptyStateHTML: emptyStateHTML,
    renderEmptyState: renderEmptyState,
    errorStateHTML: errorStateHTML,
    renderErrorState: renderErrorState
  };
  window.BioQuest = window.BioQuest || {};
  window.BioQuest.emptyStateHTML = emptyStateHTML;
  window.BioQuest.renderEmptyState = renderEmptyState;
  window.BioQuest.errorStateHTML = errorStateHTML;
  window.BioQuest.renderErrorState = renderErrorState;
})();