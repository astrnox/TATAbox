/**
 * ============================================================
 * TATABOX — AI 调用错误统一提示（Issue #187）
 * ------------------------------------------------------------
 * 依赖：js/ai/ai-client.js（window.AIError 错误分类；未加载时降级为通用文案）
 *       js/core/utils.js（window.showToast，用于 opts.mode === 'toast'）
 *
 * 对外 API：
 *   window.showAIError(error, opts)
 *     error  —— Error / 字符串 / { message } / { aiCode, message }
 *     opts   —— {
 *                 onRetry: Function,   // 传入才显示「重试」
 *                 title / reason: string, // 覆盖标准文案（可选）
 *                 mode: 'modal' | 'toast', // 默认 modal；toast 复用站点 showToast
 *                 hideSettings: boolean // 隐藏「去设置」
 *               }
 *   window.hideAIError()
 *   window.AIErrorUI.goToKeySettings()   // 跳到「我的 → 设置」AI Key 区域
 *
 * 视觉：与 utils.js 的 .bq-error-card 同一套设计语言，全部使用 CSS 变量
 *       主题化（含暗色主题），不写死浅色 hex。
 * ============================================================
 */
(function () {
  'use strict';

  var PANEL_ID = 'ai-error-panel';
  var STYLE_ID = 'ai-error-ui-styles';
  var KEY_INPUT_ID = 'aiApiKeyInput'; // user-profile.js 中 AI Key 输入框
  var FALLBACK_TITLE = 'AI 调用失败';
  var FALLBACK_REASON = '请稍后重试；若持续出现，可在「我的 → 设置」检查 AI Key 与服务商配置。';

  var _lastFocus = null;
  var _escHandler = null;

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var css = [
      '.ai-error-overlay{position:fixed;inset:0;z-index:var(--z-modal,400);display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(0,0,0,0.45)}',
      '.ai-error-card{width:min(92vw,480px);max-height:80vh;overflow-y:auto;background:var(--surface-primary,var(--color-surface));color:var(--text-primary,var(--color-text));border:1px solid var(--border-light,var(--color-border-light));border-radius:var(--radius-lg,12px);box-shadow:var(--shadow-floating);padding:18px 18px 16px;font-family:var(--font-sans);animation:ai-error-in .18s ease-out}',
      '@keyframes ai-error-in{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:translateY(0)}}',
      '.ai-error-head{display:flex;align-items:flex-start;gap:10px;margin-bottom:10px}',
      '.ai-error-mark{flex-shrink:0;width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:0.82rem;font-weight:700;background:var(--state-error-bg,var(--color-bg-cool));color:var(--state-error,var(--color-primary));border:1px solid var(--state-error,var(--color-primary))}',
      '.ai-error-title{flex:1;font-size:1rem;font-weight:600;line-height:1.4;color:var(--text-primary,var(--color-text));margin:0}',
      '.ai-error-reason{font-size:0.86rem;line-height:1.65;color:var(--text-secondary,var(--color-text-secondary));margin:0 0 14px;word-break:break-word}',
      '.ai-error-detail{margin:0 0 12px;padding:8px 10px;border-radius:var(--radius-md,8px);background:var(--surface-sunken,var(--color-surface-sunken));color:var(--text-muted,var(--color-text-muted));font-size:0.75rem;line-height:1.5;max-height:96px;overflow:auto;white-space:pre-wrap;word-break:break-word}',
      '.ai-error-actions{display:flex;flex-wrap:wrap;gap:8px}',
      '.ai-error-btn{border:1px solid transparent;border-radius:var(--radius-pill,9999px);padding:8px 16px;font-size:0.82rem;font-weight:600;font-family:inherit;cursor:pointer;transition:transform var(--transition-fast,0.15s ease),background var(--transition-fast,0.15s ease)}',
      '.ai-error-btn:active{transform:scale(0.97)}',
      '.ai-error-btn--primary{background:var(--color-primary,var(--color-sage));color:var(--color-text-inverse,#fff)}',
      '.ai-error-btn--primary:hover{background:var(--color-primary-dark,var(--color-primary))}',
      '.ai-error-btn--ghost{background:transparent;color:var(--text-primary,var(--color-text));border-color:var(--border-color,var(--color-border))}',
      '.ai-error-btn--ghost:hover{background:var(--surface-sunken,var(--color-surface-sunken))}',
      '.ai-error-btn:focus-visible{outline:2px solid var(--color-primary,var(--color-sage));outline-offset:2px}',
      '@media (prefers-reduced-motion: reduce){.ai-error-card{animation:none}}'
    ].join('\n');
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = css;
    document.head.appendChild(style);
  }

  /** 归一化错误信息：优先用 ai-client 的分类器，缺失时降级通用文案 */
  function _classify(error) {
    try {
      if (window.AIError && typeof window.AIError.classify === 'function') {
        return window.AIError.classify(error);
      }
    } catch (e) { /* 降级 */ }
    var msg = '';
    if (typeof error === 'string') msg = error;
    else if (error && error.message) msg = String(error.message);
    return {
      code: 'server',
      title: FALLBACK_TITLE,
      reason: msg || FALLBACK_REASON,
      retriable: true,
      needsKeySetup: false,
      status: 0,
      message: msg,
      raw: error
    };
  }

  function hide() {
    var panel = document.getElementById(PANEL_ID);
    if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
    if (_escHandler) {
      document.removeEventListener('keydown', _escHandler);
      _escHandler = null;
    }
    if (_lastFocus && typeof _lastFocus.focus === 'function') {
      try { _lastFocus.focus({ preventScroll: true }); } catch (e) { /* 忽略 */ }
    }
    _lastFocus = null;
  }

  /** 顺次尝试滚动到 AI Key 输入框（用户可能刚切到 /user 页，DOM 尚未渲染） */
  function _scrollToKeySettings(attempt) {
    attempt = attempt || 0;
    var el = document.getElementById(KEY_INPUT_ID);
    if (!el) {
      if (attempt < 12) {
        setTimeout(function () { _scrollToKeySettings(attempt + 1); }, 250);
      }
      return;
    }
    try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    catch (e) { try { el.scrollIntoView(); } catch (e2) {} }
    try { el.focus({ preventScroll: true }); } catch (e3) {}
  }

  function goToKeySettings() {
    var hash = '#/user';
    if (window.location.hash === hash) {
      _scrollToKeySettings(0);
      return;
    }
    window.location.hash = hash;
    setTimeout(function () { _scrollToKeySettings(0); }, 400);
  }

  function _makeButton(label, className, onClick) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ai-error-btn ' + className;
    btn.textContent = label;
    btn.addEventListener('click', onClick);
    return btn;
  }

  /**
   * 统一 AI 错误提示
   * @param {*} error - Error / 字符串 / { message }
   * @param {Object} [opts] - { onRetry, title, reason, mode:'modal'|'toast', hideSettings }
   */
  function showAIError(error, opts) {
    opts = opts || {};
    var info = _classify(error);
    var title = opts.title || info.title || FALLBACK_TITLE;
    var reason = opts.reason || info.reason || FALLBACK_REASON;

    // toast 模式：复用站点唯一 toast 实现（错误会进常驻错误栈）
    if (opts.mode === 'toast' && typeof window.showToast === 'function') {
      try {
        window.showToast(title + '：' + reason, 'error', undefined, info.message || '');
        return;
      } catch (e) { /* 落到 modal */ }
    }

    if (!document.body) return;
    injectStyles();
    var prev = document.getElementById(PANEL_ID);
    if (prev && prev.parentNode) prev.parentNode.removeChild(prev);
    _lastFocus = document.activeElement;

    var overlay = document.createElement('div');
    overlay.id = PANEL_ID;
    overlay.className = 'ai-error-overlay';
    overlay.setAttribute('role', 'alertdialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'ai-error-title');

    var card = document.createElement('div');
    card.className = 'ai-error-card';

    // 头部：标记 + 标题
    var head = document.createElement('div');
    head.className = 'ai-error-head';
    var mark = document.createElement('span');
    mark.className = 'ai-error-mark';
    mark.setAttribute('aria-hidden', 'true');
    mark.textContent = '!';
    var titleEl = document.createElement('h2');
    titleEl.className = 'ai-error-title';
    titleEl.id = 'ai-error-title';
    titleEl.textContent = title;
    head.appendChild(mark);
    head.appendChild(titleEl);
    card.appendChild(head);

    // 原因
    var reasonEl = document.createElement('p');
    reasonEl.className = 'ai-error-reason';
    reasonEl.textContent = reason;
    card.appendChild(reasonEl);

    // 原始错误（便于排查，超长自动滚动）
    if (info.message && info.message !== reason && info.message.length > reason.length + 8) {
      var detail = document.createElement('div');
      detail.className = 'ai-error-detail';
      detail.textContent = info.message;
      card.appendChild(detail);
    }

    // 操作区：去设置 / 重试 / 关闭
    var actions = document.createElement('div');
    actions.className = 'ai-error-actions';

    if (!opts.hideSettings) {
      actions.appendChild(_makeButton('去设置', 'ai-error-btn--primary', function () {
        hide();
        goToKeySettings();
      }));
    }

    if (typeof opts.onRetry === 'function') {
      actions.appendChild(_makeButton('重试', opts.hideSettings ? 'ai-error-btn--primary' : 'ai-error-btn--ghost', function () {
        hide();
        try { opts.onRetry(); } catch (e) { /* 重试失败不再打扰 */ }
      }));
    }

    actions.appendChild(_makeButton('知道了', 'ai-error-btn--ghost', hide));
    card.appendChild(actions);
    overlay.appendChild(card);

    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) hide();
    });

    if (_escHandler) document.removeEventListener('keydown', _escHandler);
    _escHandler = function (e) {
      if (e.key === 'Escape') hide();
    };
    document.addEventListener('keydown', _escHandler);

    document.body.appendChild(overlay);

    // 焦点落在主操作上，键盘用户可直接回车
    var first = card.querySelector('.ai-error-btn');
    if (first) {
      try { first.focus({ preventScroll: true }); } catch (e) { /* 忽略 */ }
    }
  }

  // 路由切换时自动收起，避免错误弹层盖住新页面
  window.addEventListener('hashchange', function () {
    if (document.getElementById(PANEL_ID)) hide();
  });

  window.showAIError = showAIError;
  window.hideAIError = hide;
  window.AIErrorUI = {
    show: showAIError,
    hide: hide,
    goToKeySettings: goToKeySettings
  };
})();
