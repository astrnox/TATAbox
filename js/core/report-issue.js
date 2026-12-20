/**
 * ============================================================
 * TATABOX — 做题页「题目报错」一键直达 Issue 模板（Issue #188）
 * ------------------------------------------------------------
 * 模板：.github/ISSUE_TEMPLATE/question_error.yml
 *       （GitHub Issue Form，预填走「字段 id 同名查询参数」：
 *        template / title / location / current / correct / reference）
 * 用法：
 *   window.ReportIssue.buildUrl(question)      // 生成带预填的 new issue 链接
 *   window.ReportIssue.attach(container, q)    // 在容器尾部挂「题目报错」文本按钮
 *   window.ReportIssue.copyFallback(question)  // 离线/弹窗被拦时复制纠错信息
 * 事件：按钮走 document 事件委托（data-bq-report-issue），不使用内联 onclick。
 * ============================================================
 */
(function () {
  'use strict';
  if (typeof window === 'undefined') return;

  var REPO = 'astrnox/TATAbox';
  var TEMPLATE = 'question_error.yml';
  var MAX_STEM = 300;
  var STYLE_ID = 'bq-report-issue-style';
  var ATTR = 'data-bq-report-issue';

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '.bq-report-issue{display:inline-flex;align-items:center;gap:4px;margin:8px 0 0;padding:0;white-space:nowrap;flex-shrink:0;',
      '  border:none;background:none;cursor:pointer;font-family:inherit;font-size:0.76rem;',
      '  line-height:1.6;color:var(--color-text-muted);text-decoration:underline dotted;',
      '  text-underline-offset:2px;transition:color 0.15s ease;}',
      '.bq-report-issue:hover{color:var(--color-primary);}',
      '.bq-report-issue:focus-visible{outline:2px solid var(--color-border-focus);outline-offset:2px;border-radius:4px;}'
    ].join('\n');
    (document.head || document.body).appendChild(style);
  }

  function resolveBioId(q) {
    if (typeof window.getQuestionBioId === 'function') {
      try {
        var id = window.getQuestionBioId(q);
        if (id) return String(id);
      } catch (e) { /* 落到下面的字段兜底 */ }
    }
    if (!q) return '';
    return String(q.bioId || q.id || '');
  }

  function stemText(q) {
    if (!q) return '';
    return String(q.question || q.stem || '').replace(/\s+/g, ' ').trim();
  }

  function truncate(text, max) {
    if (text.length <= max) return text;
    return text.slice(0, max) + '…';
  }

  function topicOf(q) {
    if (!q) return '';
    var topic = q.subject || q.category || '';
    return topic === 'logic' ? '逻辑推理' : String(topic);
  }

  function conceptOf(q) {
    if (!q) return '';
    if (q.concept) return String(q.concept);
    if (Array.isArray(q.tags) && q.tags.length) return String(q.tags[0]);
    return '';
  }

  /**
   * 生成 GitHub new issue 链接。
   * 用 issue form 的字段 id 预填（location），body 参数对 form 模板不生效，故不使用。
   */
  function buildUrl(question) {
    var q = question || {};
    var bioId = resolveBioId(q);
    var concept = conceptOf(q);
    var topic = topicOf(q);
    var stem = truncate(stemText(q), MAX_STEM);

    var titleParts = ['[纠正]'];
    if (bioId) titleParts.push(bioId);
    if (concept) titleParts.push(concept);
    var title = titleParts.join(' ').slice(0, 120);

    var lines = [];
    lines.push('题号：' + (bioId || '（未知，请补充）'));
    if (concept) lines.push('主题：' + concept + (topic ? '（' + topic + '）' : ''));
    else if (topic) lines.push('主题：' + topic);
    if (stem) lines.push('题干：' + stem);

    var params = [
      'template=' + encodeURIComponent(TEMPLATE),
      'title=' + encodeURIComponent(title),
      'location=' + encodeURIComponent(lines.join('\n'))
    ];
    return 'https://github.com/' + REPO + '/issues/new?' + params.join('&');
  }

  function buildCopyText(question) {
    var q = question || {};
    var bioId = resolveBioId(q);
    var concept = conceptOf(q);
    var topic = topicOf(q);
    var stem = truncate(stemText(q), MAX_STEM);
    var lines = ['【TATABOX 题目纠错】'];
    lines.push('题号：' + (bioId || '（未知）'));
    if (concept) lines.push('主题：' + concept + (topic ? '（' + topic + '）' : ''));
    else if (topic) lines.push('主题：' + topic);
    if (stem) lines.push('题干：' + stem);
    lines.push('');
    lines.push('模板：' + buildUrl(q));
    return lines.join('\n');
  }

  function toast(message) {
    if (typeof window.showToast === 'function') {
      try { window.showToast(message); return; } catch (e) { /* 忽略 toast 异常 */ }
    }
    console.log('[TATABOX] ' + message);
  }

  /**
   * 复制文本：优先 Clipboard API，失败时用隐藏 textarea + execCommand 兜底。
   * @returns {Promise<boolean>}
   */
  function copyText(text) {
    function legacyCopy() {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.cssText = 'position:fixed;top:-1000px;left:-1000px;opacity:0;';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, ta.value.length);
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        return !!ok;
      } catch (e) {
        return false;
      }
    }

    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text).then(function () {
        return true;
      }).catch(function () {
        return legacyCopy();
      });
    }
    return Promise.resolve(legacyCopy());
  }

  /**
   * 离线 / 弹窗被拦时的兜底：复制题号 + 主题 + 题干摘要 + 模板链接。
   */
  function copyFallback(question) {
    var text = buildCopyText(question);
    return copyText(text).then(function (ok) {
      toast(ok ? '已复制纠错信息，可粘贴到 GitHub Issue 或反馈群' : '复制失败，请手动记录题号后再反馈');
      return ok;
    });
  }

  /**
   * 在容器尾部插入低干扰文本按钮「题目报错」。
   * @param {Element} container - 题目卡（或其底部元信息行）
   * @param {Object} question - 当前题目对象（bioId/concept/question…）
   * @returns {Element|null}
   */
  function attach(container, question) {
    if (!container || !question) return null;
    if (container.querySelector('[' + ATTR + ']')) return null; // 已挂过，避免重复渲染
    injectStyle();
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'bq-report-issue';
    btn.setAttribute(ATTR, '');
    btn.title = '题目或解析有误？一键到 GitHub 提交纠错';
    btn.textContent = '题目报错';
    btn.__bqReportQuestion = question; // 事件委托时取回题目对象
    container.appendChild(btn);
    return btn;
  }

  // 统一事件委托：无需内联 onclick，SPA 重渲染后依然生效
  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[' + ATTR + ']') : null;
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();

    var q = btn.__bqReportQuestion || null;
    if (!q) return;

    if (navigator.onLine === false) {
      copyFallback(q);
      return;
    }
    var win = null;
    try {
      win = window.open(buildUrl(q), '_blank');
    } catch (err) {
      win = null;
    }
    if (!win) copyFallback(q); // 弹窗被拦截
  });

  window.ReportIssue = {
    buildUrl: buildUrl,
    attach: attach,
    copyFallback: copyFallback
  };
})();
