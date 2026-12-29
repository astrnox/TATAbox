/**
 * ============================================================
 * TATABOX — P1-4 模块 T 值诚实估算器（页面层）
 * ------------------------------------------------------------
 * 路由入口（由 app-routes / app-modules 接入）：
 *   window.renderTValuePage(target) / window.initTValue(target)
 *
 * 诚实约束（P1-4 验收）：
 *   - 100% 醒目标注「估算值，非官方成绩 / 非官方排名」横幅 + 结果水印；
 *   - 公式：T = 50 + 10 × (X − M) / SD，保留 4 位小数；
 *   - 未提供可靠来源的均分 M / 标准差 SD 时，不显示任何 T 值，
 *     只显示原始分与样本内百分位（内置示例样本明确标注「示例 / 样本内」）；
 *   - 不提供任何官方排名、获奖预测或录取承诺；
 *   - 样式由本页自行注入 <style>，不修改共享 CSS，不引入框架。
 * ============================================================
 */
(function () {
  'use strict';

  var STYLE_ID = 'tv-styles';
  var _stylesInjected = false;
  var _coreAtLoad = (typeof window !== 'undefined' && window.BioQuestTValue) || null;

  function getCore() {
    return (typeof window !== 'undefined' && window.BioQuestTValue) || _coreAtLoad;
  }

  function escapeHtml(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /* ---------- 样式注入（只注入一次，不触碰共享 CSS） ---------- */
  var CSS = [
    '.tv-page{max-width:1040px;margin:0 auto;padding:var(--space-5) var(--space-4) var(--space-7);color:var(--text-primary);font-family:var(--font-sans,sans-serif);line-height:1.6;}',
    '.tv-header{margin-bottom:var(--space-4);}',
    '.tv-header h2{font-size:var(--step-2);line-height:1.3;margin:0 0 var(--space-2);font-family:var(--font-serif,serif);color:var(--text-primary);}',
    '.tv-badge{display:inline-block;margin-left:var(--space-2);padding:2px 10px;border-radius:var(--radius-full);background:var(--state-error,var(--color-error,currentColor));color:var(--on-accent);font-family:var(--font-sans,sans-serif);font-size:var(--step--1);font-weight:700;vertical-align:middle;}',
    '.tv-subtitle{margin:0;color:var(--text-secondary);font-size:var(--step-0);}',
    '.tv-disclaimer{display:flex;flex-wrap:wrap;gap:var(--space-2) var(--space-4);align-items:baseline;border:2px solid var(--state-error,var(--color-error,currentColor));background:var(--state-error-bg,var(--bg-sunken));color:var(--text-primary);border-radius:var(--radius-card);padding:var(--space-4);margin-bottom:var(--space-4);}',
    '.tv-disclaimer-phrase{font-size:var(--step-1);font-weight:800;letter-spacing:.5px;color:var(--text-primary);}',
    '.tv-disclaimer-text{margin:0;font-size:var(--step--1);color:var(--text-primary);flex:1 1 280px;}',
    '.tv-card{background:var(--bg-surface);border:1px solid var(--border-subtle);border-radius:var(--radius-card);box-shadow:var(--shadow-card);padding:var(--space-5);margin-bottom:var(--space-4);}',
    '.tv-card h3{font-size:var(--step-1);margin:0 0 var(--space-3);color:var(--text-primary);}',
    '.tv-note{color:var(--text-secondary);font-size:var(--step--1);margin:var(--space-2) 0 0;}',
    '.tv-formula{display:inline-block;margin:0 0 var(--space-3);padding:var(--space-2) var(--space-3);border-radius:var(--radius-btn);background:var(--bg-sunken);border:1px solid var(--border-subtle);font-family:var(--font-mono,monospace);font-size:var(--step-0);color:var(--text-primary);}',
    '.tv-quickfill{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:var(--space-3);align-items:end;margin-bottom:var(--space-2);}',
    '.tv-field{display:flex;flex-direction:column;gap:4px;min-width:0;}',
    '.tv-field label{font-size:var(--step--1);font-weight:600;color:var(--text-secondary);}',
    '.tv-field input,.tv-field textarea,.tv-table input{width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid var(--border-subtle);border-radius:var(--radius-btn);background:var(--bg-surface);color:var(--text-primary);font-family:var(--font-mono,monospace);font-size:var(--step-0);}',
    '.tv-field input:focus,.tv-field textarea:focus,.tv-table input:focus{outline:none;box-shadow:var(--focus-ring);}',
    '.tv-field input[aria-invalid="true"],.tv-table input[aria-invalid="true"]{border-color:var(--state-error,var(--color-error,currentColor));box-shadow:0 0 0 1px var(--state-error,var(--color-error,currentColor));}',
    '.tv-field-action{justify-content:flex-end;}',
    '.tv-table-wrap{overflow-x:auto;margin-top:var(--space-3);}',
    '.tv-table{width:100%;min-width:760px;border-collapse:collapse;font-size:var(--step-0);}',
    '.tv-table th,.tv-table td{padding:var(--space-3) var(--space-2);border-bottom:1px solid var(--border-subtle);text-align:left;vertical-align:middle;}',
    '.tv-table thead th{font-size:var(--step--1);font-weight:600;color:var(--text-secondary);white-space:nowrap;}',
    '.tv-mod-name{font-weight:600;white-space:nowrap;color:var(--text-primary);}',
    '.tv-mod-sub{display:block;margin-top:2px;font-size:var(--step--1);font-weight:400;color:var(--text-tertiary);white-space:normal;}',
    '.tv-t-cell,.tv-sens-cell{font-family:var(--font-mono,monospace);font-size:var(--step--1);color:var(--text-primary);white-space:nowrap;}',
    '.tv-actions{display:flex;flex-wrap:wrap;align-items:center;gap:var(--space-3);margin-bottom:var(--space-4);}',
    '.tv-btn{display:inline-flex;align-items:center;justify-content:center;padding:10px 22px;border:1px solid var(--text-primary);border-radius:var(--radius-btn);background:var(--text-primary);color:var(--bg-surface);font-family:inherit;font-size:var(--step-0);font-weight:700;cursor:pointer;min-height:40px;}',
    '.tv-btn:hover{text-decoration:underline;}',
    '.tv-btn:focus-visible{outline:none;box-shadow:var(--focus-ring);}',
    '.tv-btn--secondary{background:var(--bg-surface);color:var(--text-primary);border-color:var(--border-subtle);font-weight:600;}',
    '.tv-btn--small{padding:6px 12px;min-height:34px;font-size:var(--step--1);}',
    '.tv-sample-actions{display:flex;flex-wrap:wrap;gap:var(--space-2);margin-top:var(--space-2);}',
    '.tv-error{margin-bottom:var(--space-4);padding:var(--space-3) var(--space-4);border-left:4px solid var(--state-error,var(--color-error,currentColor));border-radius:var(--radius-btn);background:var(--state-error-bg,var(--bg-sunken));color:var(--text-primary);font-size:var(--step-0);}',
    '.tv-error ul{margin:var(--space-2) 0 0;padding-left:20px;}',
    '.tv-error li{margin:2px 0;}',
    '.tv-result-card{position:relative;overflow:hidden;}',
    '.tv-result-inner{position:relative;z-index:2;}',
    '.tv-watermark{position:absolute;inset:0;z-index:1;display:flex;align-items:center;justify-content:center;pointer-events:none;overflow:hidden;}',
    '.tv-watermark span{transform:rotate(-16deg);font-size:clamp(18px,3.2vw,34px);font-weight:800;letter-spacing:2px;white-space:nowrap;color:var(--state-error,var(--color-error,currentColor));opacity:.12;user-select:none;}',
    '.tv-summary{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:var(--space-3);margin-bottom:var(--space-3);}',
    '.tv-stat{background:var(--bg-sunken);border:1px solid var(--border-subtle);border-radius:var(--radius-card);padding:var(--space-3) var(--space-4);}',
    '.tv-stat-label{display:block;font-size:var(--step--1);color:var(--text-secondary);margin-bottom:4px;}',
    '.tv-stat-value{display:block;font-family:var(--font-mono,monospace);font-size:var(--step-1);font-weight:700;color:var(--text-primary);word-break:break-word;}',
    '.tv-details{margin:0 0 var(--space-2);font-size:var(--step-0);color:var(--text-primary);}',
    '.tv-meta{margin:var(--space-2) 0 0;padding-top:var(--space-3);border-top:1px solid var(--border-subtle);font-size:var(--step--1);color:var(--text-secondary);word-break:break-word;}',
    '.tv-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;}',
    '.tv-empty{color:var(--text-secondary);font-size:var(--step-0);margin:0;}',
    '@media(max-width:640px){.tv-page{padding:var(--space-4) var(--space-3) var(--space-6);}.tv-card{padding:var(--space-4);}}'
  ].join('');

  function injectStyles() {
    if (_stylesInjected) return;
    if (typeof document === 'undefined') return;
    if (document.getElementById(STYLE_ID)) {
      _stylesInjected = true;
      return;
    }
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    (document.head || document.documentElement).appendChild(style);
    _stylesInjected = true;
  }

  /* ---------- 静态骨架 ---------- */
  function buildShell(api) {
    var rows = '';
    for (var i = 0; i < api.MODULES.length; i++) {
      var m = api.MODULES[i];
      var label = escapeHtml(m.label);
      rows += '<tr>' +
        '<th scope="row" class="tv-mod-name">' + label +
          '<span class="tv-mod-sub">' + escapeHtml(m.subjects) + '</span></th>' +
        '<td><input type="number" id="tv-score-' + m.key + '" data-tv-score="' + m.key + '" min="0" max="' + api.MODULE_MAX + '" step="any" inputmode="decimal" aria-label="' + label + '得分（0 至 ' + api.MODULE_MAX + ' 分）"></td>' +
        '<td><input type="number" id="tv-mean-' + m.key + '" data-tv-mean="' + m.key + '" min="0" step="any" inputmode="decimal" aria-label="' + label + '均分 M（可选）"></td>' +
        '<td><input type="number" id="tv-sd-' + m.key + '" data-tv-sd="' + m.key + '" min="0" step="any" inputmode="decimal" aria-label="' + label + '标准差 SD（可选，必须大于 0）"></td>' +
        '<td class="tv-t-cell" data-tv-t="' + m.key + '">—</td>' +
        '<td class="tv-sens-cell" data-tv-sens="' + m.key + '">—</td>' +
      '</tr>';
    }

    return '<div class="tv-page">' +
      '<header class="tv-header">' +
        '<h2>模块 T 值估算器<span class="tv-badge">非官方估算</span></h2>' +
        '<p class="tv-subtitle">2025 / 2026 联赛四模块（每模块满分 ' + api.MODULE_MAX + '，共 ' + api.TOTAL_MAX + '）· 依据你填写的可靠统计均分 M / 标准差 SD 复算 T 值</p>' +
      '</header>' +

      '<div class="tv-disclaimer" role="note" aria-label="非官方估算声明">' +
        '<strong class="tv-disclaimer-phrase">' + escapeHtml(api.DISCLAIMER) + '</strong>' +
        '<p class="tv-disclaimer-text">本工具只按公开公式做数学复算，不提供任何官方排名、获奖预测或录取承诺。请以当年官方实施细则与官方通知为准；2024 年题型/题量与 2025/2026 不同，不适用本四模块模型。</p>' +
      '</div>' +

      '<form id="tv-form" novalidate>' +
        '<section class="tv-card" aria-labelledby="tv-input-title">' +
          '<h3 id="tv-input-title">① 输入四模块得分与均分 / 标准差</h3>' +
          '<p class="tv-formula">' + escapeHtml(api.FORMULA) + '（保留 4 位小数）</p>' +
          '<div class="tv-quickfill">' +
            '<div class="tv-field">' +
              '<label for="tv-shared-mean">统一均分 M（可选）</label>' +
              '<input type="number" id="tv-shared-mean" min="0" step="any" inputmode="decimal" aria-describedby="tv-quickfill-hint">' +
            '</div>' +
            '<div class="tv-field">' +
              '<label for="tv-shared-sd">统一标准差 SD（可选）</label>' +
              '<input type="number" id="tv-shared-sd" min="0" step="any" inputmode="decimal" aria-describedby="tv-quickfill-hint">' +
            '</div>' +
            '<div class="tv-field tv-field-action">' +
              '<button type="button" class="tv-btn tv-btn--secondary" id="tv-apply-shared">填入四模块</button>' +
            '</div>' +
          '</div>' +
          '<p id="tv-quickfill-hint" class="tv-note">逐模块填写的 M / SD 优先；某模块未填写时使用上方统一值。若官方分模块公布不同均分 / 标准差，请逐行填写对应数值（需成对填写，SD 必须大于 0）。</p>' +
          '<p id="tv-shared-status" class="tv-note" role="status" aria-live="polite"></p>' +
          '<div class="tv-table-wrap">' +
            '<table class="tv-table">' +
              '<caption class="tv-sr-only">四模块得分、均分 M、标准差 SD 与估算 T 值</caption>' +
              '<thead><tr>' +
                '<th scope="col">模块</th>' +
                '<th scope="col">得分 X（0–' + api.MODULE_MAX + '）</th>' +
                '<th scope="col">均分 M</th>' +
                '<th scope="col">标准差 SD</th>' +
                '<th scope="col">估算 T 值</th>' +
                '<th scope="col">敏感性区间（±' + api.DEFAULT_DELTA + '）</th>' +
              '</tr></thead>' +
              '<tbody>' + rows + '</tbody>' +
            '</table>' +
          '</div>' +
          '<p class="tv-note">总分原始分为四模块得分之和（满分 ' + api.TOTAL_MAX + '）。未提供 M / SD 的模块不会显示 T 值。</p>' +
        '</section>' +

        '<section class="tv-card" aria-labelledby="tv-sample-title">' +
          '<h3 id="tv-sample-title">② 样本内百分位（可选：替换为你的样本）</h3>' +
          '<div class="tv-field">' +
            '<label for="tv-samples">样本总分（0–' + api.TOTAL_MAX + '，每行或用逗号 / 空格分隔）</label>' +
            '<textarea id="tv-samples" rows="3" aria-describedby="tv-sample-hint tv-sample-source"></textarea>' +
          '</div>' +
          '<div class="tv-sample-actions">' +
            '<button type="button" class="tv-btn tv-btn--secondary tv-btn--small" id="tv-reset-samples">恢复内置示例样本</button>' +
            '<button type="button" class="tv-btn tv-btn--secondary tv-btn--small" id="tv-clear-samples">清空样本</button>' +
          '</div>' +
          '<p id="tv-sample-source" class="tv-note"></p>' +
          '<p id="tv-sample-hint" class="tv-note">样本内百分位 = 所给样本中「不高于该总分」的样本占比 × 100%，只描述样本内相对位置，不是官方排名。默认样本为内置示例（非官方演示数据），可粘贴你自己收集的样本分数。</p>' +
        '</section>' +

        '<section class="tv-card" aria-labelledby="tv-meta-title">' +
          '<h3 id="tv-meta-title">③ 数据来源与核查日期</h3>' +
          '<div class="tv-quickfill">' +
            '<div class="tv-field">' +
              '<label for="tv-source">均分 / 标准差的数据来源</label>' +
              '<input type="text" id="tv-source" maxlength="160" placeholder="例：2025 年 XX 省联赛官方通知 / 学校成绩统计">' +
            '</div>' +
            '<div class="tv-field">' +
              '<label for="tv-check-date">核查日期</label>' +
              '<input type="date" id="tv-check-date">' +
            '</div>' +
          '</div>' +
          '<p class="tv-note">请填写你核对当年官方通知或可靠统计的日期与来源；无来源数据时，本工具不会给出 T 值。网上流传的旧权重帖不可作为依据。</p>' +
        '</section>' +

        '<div class="tv-actions">' +
          '<button type="submit" class="tv-btn" id="tv-calc-btn">计算估算结果</button>' +
          '<span class="tv-note">计算只在本机浏览器内完成，不上传分数。</span>' +
        '</div>' +
      '</form>' +

      '<div class="tv-error" id="tv-error" role="alert" aria-live="assertive" hidden></div>' +

      '<section class="tv-card tv-result-card" id="tv-result-card" aria-labelledby="tv-result-title" aria-live="polite">' +
        '<div class="tv-watermark" aria-hidden="true"><span>' + escapeHtml(api.DISCLAIMER) + '</span></div>' +
        '<div class="tv-result-inner">' +
          '<h3 id="tv-result-title">估算结果（' + escapeHtml(api.DISCLAIMER) + '）</h3>' +
          '<p class="tv-empty" id="tv-result-empty">填写四模块得分后点击「计算估算结果」。未填写均分 M / 标准差 SD 时，只显示原始分与样本内百分位，不显示 T 值。</p>' +
          '<div class="tv-summary" id="tv-summary" hidden></div>' +
          '<p class="tv-details" id="tv-result-details" hidden></p>' +
          '<p class="tv-meta" id="tv-result-meta" hidden></p>' +
        '</div>' +
      '</section>' +
    '</div>';
  }

  /* ---------- 工具 ---------- */
  function parseNumber(text) {
    if (typeof text !== 'string') return NaN;
    var s = text.trim();
    if (!s) return NaN;
    if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(s)) return NaN;
    var n = Number(s);
    return isFinite(n) ? n : NaN;
  }

  function formatScore(n) {
    if (typeof n !== 'number' || !isFinite(n)) return '—';
    return String(Number(n.toFixed(2)));
  }

  function clearErrors(target) {
    var box = target.querySelector('#tv-error');
    if (!box) return;
    box.hidden = true;
    box.textContent = '';
  }

  function showErrors(target, errors) {
    var box = target.querySelector('#tv-error');
    if (!box) return;
    box.textContent = '';
    var title = document.createElement('strong');
    title.textContent = '请修正以下问题：';
    box.appendChild(title);
    var ul = document.createElement('ul');
    for (var i = 0; i < errors.length; i++) {
      var li = document.createElement('li');
      li.textContent = errors[i];
      ul.appendChild(li);
    }
    box.appendChild(ul);
    box.hidden = false;
    box.setAttribute('tabindex', '-1');
    if (typeof box.focus === 'function') {
      try { box.focus(); } catch (e) { /* 忽略无焦点环境 */ }
    }
  }

  function clearResult(target) {
    var keys = ['module1', 'module2', 'module3', 'module4'];
    for (var i = 0; i < keys.length; i++) {
      var tCell = target.querySelector('[data-tv-t="' + keys[i] + '"]');
      var sCell = target.querySelector('[data-tv-sens="' + keys[i] + '"]');
      if (tCell) tCell.textContent = '—';
      if (sCell) sCell.textContent = '—';
    }
    var summary = target.querySelector('#tv-summary');
    if (summary) {
      summary.textContent = '';
      summary.hidden = true;
    }
    var details = target.querySelector('#tv-result-details');
    if (details) {
      details.textContent = '';
      details.hidden = true;
    }
    var meta = target.querySelector('#tv-result-meta');
    if (meta) {
      meta.textContent = '';
      meta.hidden = true;
    }
    var empty = target.querySelector('#tv-result-empty');
    if (empty) empty.hidden = false;
  }

  function statCard(label, value) {
    var wrap = document.createElement('div');
    wrap.className = 'tv-stat';
    var l = document.createElement('span');
    l.className = 'tv-stat-label';
    l.textContent = label;
    var v = document.createElement('span');
    v.className = 'tv-stat-value';
    v.textContent = value;
    wrap.appendChild(l);
    wrap.appendChild(v);
    return wrap;
  }

  function sampleStats(api, text) {
    var parsed = api.parseSamples(text);
    var inRange = [];
    for (var i = 0; i < parsed.length; i++) {
      if (parsed[i] >= 0 && parsed[i] <= api.TOTAL_MAX) inRange.push(parsed[i]);
    }
    return { all: parsed, inRange: inRange, ignored: parsed.length - inRange.length };
  }

  function sampleSourceText(api, stats, builtin) {
    if (builtin) {
      return '当前样本：内置示例样本（TATABOX 演示数据，非官方统计，样本量 ' + api.SAMPLE_SCORES.length + '，仅用于演示样本内百分位）';
    }
    if (stats.inRange.length === 0) {
      return '当前样本：用户粘贴 / 修改的样本（无有效 0–' + api.TOTAL_MAX + ' 分数，无法计算样本内百分位）';
    }
    return '当前样本：用户粘贴 / 修改的样本（非官方，有效样本量 ' + stats.inRange.length +
      (stats.ignored > 0 ? '，已忽略 ' + stats.ignored + ' 个非数字或超出 0–' + api.TOTAL_MAX + ' 的值' : '') + '）';
  }

  /* ---------- 交互绑定 ---------- */
  function bind(target, api) {
    var form = target.querySelector('#tv-form');
    if (!form) return;
    var sampleBuiltin = true;
    var samplesEl = target.querySelector('#tv-samples');
    var sampleSourceEl = target.querySelector('#tv-sample-source');
    var sharedMeanEl = target.querySelector('#tv-shared-mean');
    var sharedSdEl = target.querySelector('#tv-shared-sd');
    var sharedStatusEl = target.querySelector('#tv-shared-status');

    if (samplesEl) samplesEl.value = api.SAMPLE_SCORES.join(', ');

    function refreshSampleSource() {
      if (!samplesEl || !sampleSourceEl) return;
      var stats = sampleStats(api, samplesEl.value);
      sampleSourceEl.textContent = sampleSourceText(api, stats, sampleBuiltin);
    }
    refreshSampleSource();

    function moduleInputs(kind, key) {
      return target.querySelector('[data-tv-' + kind + '="' + key + '"]');
    }

    function clearFieldInvalid(el) {
      if (el && el.getAttribute('aria-invalid') === 'true') {
        el.removeAttribute('aria-invalid');
      }
    }

    form.addEventListener('input', function (e) {
      var el = e.target;
      if (!el) return;
      clearFieldInvalid(el);
      if (el === samplesEl) {
        sampleBuiltin = false;
        refreshSampleSource();
      }
    });

    var applyBtn = target.querySelector('#tv-apply-shared');
    if (applyBtn) {
      applyBtn.addEventListener('click', function () {
        clearErrors(target);
        var mText = sharedMeanEl ? sharedMeanEl.value.trim() : '';
        var sdText = sharedSdEl ? sharedSdEl.value.trim() : '';
        if (!mText || !sdText) {
          showErrors(target, ['请先同时填写统一均分 M 与统一标准差 SD，再点击「填入四模块」。']);
          return;
        }
        var m = parseNumber(mText);
        var sd = parseNumber(sdText);
        if (isNaN(m) || m < 0) {
          showErrors(target, ['统一均分 M 需为不小于 0 的数字。']);
          return;
        }
        if (isNaN(sd) || sd <= 0) {
          showErrors(target, ['统一标准差 SD 必须为大于 0 的数字。']);
          return;
        }
        for (var i = 0; i < api.MODULES.length; i++) {
          var key = api.MODULES[i].key;
          var mEl = moduleInputs('mean', key);
          var sdEl = moduleInputs('sd', key);
          if (mEl) { mEl.value = mText; clearFieldInvalid(mEl); }
          if (sdEl) { sdEl.value = sdText; clearFieldInvalid(sdEl); }
        }
        if (sharedStatusEl) sharedStatusEl.textContent = '已把统一均分 M / 标准差 SD 填入四模块，可逐行修改后点击「计算估算结果」。';
      });
    }

    var resetSamplesBtn = target.querySelector('#tv-reset-samples');
    if (resetSamplesBtn) {
      resetSamplesBtn.addEventListener('click', function () {
        if (samplesEl) samplesEl.value = api.SAMPLE_SCORES.join(', ');
        sampleBuiltin = true;
        refreshSampleSource();
      });
    }

    var clearSamplesBtn = target.querySelector('#tv-clear-samples');
    if (clearSamplesBtn) {
      clearSamplesBtn.addEventListener('click', function () {
        if (samplesEl) samplesEl.value = '';
        sampleBuiltin = false;
        refreshSampleSource();
      });
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      clearErrors(target);
      var allInputs = target.querySelectorAll('input, textarea');
      for (var k = 0; k < allInputs.length; k++) clearFieldInvalid(allInputs[k]);

      var errors = [];
      function markInvalid(el, msg) {
        if (el) el.setAttribute('aria-invalid', 'true');
        errors.push(msg);
      }

      /* 1) 四模块得分 */
      var scores = {};
      for (var i = 0; i < api.MODULES.length; i++) {
        var mod = api.MODULES[i];
        var scoreEl = moduleInputs('score', mod.key);
        var raw = scoreEl ? scoreEl.value.trim() : '';
        if (!raw) {
          markInvalid(scoreEl, mod.label + '得分不能为空。');
          continue;
        }
        var n = parseNumber(raw);
        if (isNaN(n)) {
          markInvalid(scoreEl, mod.label + '得分需为数字。');
        } else if (n < 0 || n > api.MODULE_MAX) {
          markInvalid(scoreEl, mod.label + '得分需在 0–' + api.MODULE_MAX + ' 之间。');
        } else {
          scores[mod.key] = n;
        }
      }

      /* 2) 统一 M / SD（可选，但填写时需成对且合法） */
      var sharedRawM = sharedMeanEl ? sharedMeanEl.value.trim() : '';
      var sharedRawSd = sharedSdEl ? sharedSdEl.value.trim() : '';
      var sharedPair = null;
      if (sharedRawM || sharedRawSd) {
        if (!sharedRawM) markInvalid(sharedMeanEl, '已填写统一标准差 SD，请同时填写统一均分 M。');
        if (!sharedRawSd) markInvalid(sharedSdEl, '已填写统一均分 M，请同时填写统一标准差 SD。');
        if (sharedRawM && sharedRawSd) {
          var sm = parseNumber(sharedRawM);
          var ssd = parseNumber(sharedRawSd);
          var sharedOk = true;
          if (isNaN(sm) || sm < 0) {
            markInvalid(sharedMeanEl, '统一均分 M 需为不小于 0 的数字。');
            sharedOk = false;
          }
          if (isNaN(ssd) || ssd <= 0) {
            markInvalid(sharedSdEl, '统一标准差 SD 必须为大于 0 的数字。');
            sharedOk = false;
          }
          if (sharedOk) sharedPair = { mean: sm, sd: ssd };
        }
      }

      /* 3) 逐模块 M / SD（可选，填写时需成对且合法；否则回退统一值） */
      var pairs = {};
      for (var j = 0; j < api.MODULES.length; j++) {
        var m2 = api.MODULES[j];
        var mEl = moduleInputs('mean', m2.key);
        var sdEl = moduleInputs('sd', m2.key);
        var rawM = mEl ? mEl.value.trim() : '';
        var rawSd = sdEl ? sdEl.value.trim() : '';
        if (rawM || rawSd) {
          if (!rawM) markInvalid(mEl, m2.label + '已填写标准差 SD，请同时填写均分 M。');
          if (!rawSd) markInvalid(sdEl, m2.label + '已填写均分 M，请同时填写标准差 SD。');
          if (rawM && rawSd) {
            var mm = parseNumber(rawM);
            var msd = parseNumber(rawSd);
            var modOk = true;
            if (isNaN(mm) || mm < 0) {
              markInvalid(mEl, m2.label + '均分 M 需为不小于 0 的数字。');
              modOk = false;
            }
            if (isNaN(msd) || msd <= 0) {
              markInvalid(sdEl, m2.label + '标准差 SD 必须为大于 0 的数字。');
              modOk = false;
            }
            if (modOk) pairs[m2.key] = { mean: mm, sd: msd };
          }
        } else if (sharedPair) {
          pairs[m2.key] = sharedPair;
        }
      }

      if (errors.length > 0) {
        clearResult(target);
        showErrors(target, errors);
        return;
      }

      /* 4) 计算：有 M/SD 才算 T 值；无 M/SD 只显示原始分与样本内百分位 */
      var totalRaw = 0;
      var tCount = 0;
      var missing = [];
      var overallMin = Infinity;
      var overallMax = -Infinity;
      for (var p = 0; p < api.MODULES.length; p++) {
        var mod3 = api.MODULES[p];
        var sc = scores[mod3.key];
        totalRaw += sc;
        var tCell = target.querySelector('[data-tv-t="' + mod3.key + '"]');
        var sensCell = target.querySelector('[data-tv-sens="' + mod3.key + '"]');
        var pair = pairs[mod3.key];
        if (pair) {
          var t = api.calcT(sc, pair.mean, pair.sd);
          var sens = api.calcSensitivity(sc, pair.mean, pair.sd, api.DEFAULT_DELTA);
          if (t !== null && sens) {
            tCount++;
            if (tCell) tCell.textContent = api.formatT(t);
            if (sensCell) sensCell.textContent = api.formatT(sens.min) + ' ~ ' + api.formatT(sens.max);
            if (sens.min < overallMin) overallMin = sens.min;
            if (sens.max > overallMax) overallMax = sens.max;
            continue;
          }
        }
        missing.push(mod3.label);
        if (tCell) tCell.textContent = '未提供 M/SD';
        if (sensCell) sensCell.textContent = '—';
      }
      totalRaw = Number(totalRaw.toFixed(2));

      var stats = sampleStats(api, samplesEl ? samplesEl.value : '');
      var pct = stats.inRange.length > 0 ? api.rawPercentile(totalRaw, stats.inRange) : null;

      /* 5) 渲染结果摘要 */
      var empty = target.querySelector('#tv-result-empty');
      if (empty) empty.hidden = true;
      var summary = target.querySelector('#tv-summary');
      if (summary) {
        summary.textContent = '';
        summary.hidden = false;
        summary.appendChild(statCard('总分原始分', formatScore(totalRaw) + ' / ' + api.TOTAL_MAX));
        summary.appendChild(statCard(
          '估算 T 值（四模块）',
          tCount > 0 ? '已计算 ' + tCount + ' / ' + api.MODULES.length + ' 个模块' : '未计算（缺 M/SD）'
        ));
        summary.appendChild(statCard(
          '敏感性区间（±' + api.DEFAULT_DELTA + '）',
          tCount > 0 ? api.formatT(overallMin) + ' ~ ' + api.formatT(overallMax) : '未计算（缺 M/SD）'
        ));
        summary.appendChild(statCard(
          '样本内百分位（非官方）',
          pct !== null ? String(pct) + '%（样本量 ' + stats.inRange.length + '）' : '无法计算（样本为空或无效）'
        ));
      }

      var details = target.querySelector('#tv-result-details');
      if (details) {
        var lines = [];
        if (tCount > 0) {
          lines.push('已按公式 ' + api.FORMULA + ' 计算估算 T 值（保留 4 位小数）。敏感性区间为均分 M ±' +
            api.DEFAULT_DELTA + '、标准差 SD ±' + api.DEFAULT_DELTA + ' 组合下的最小～最大 T 值（SD 下限若 ≤ 0 则取原 SD 的一半，保证 SD > 0）。');
        } else {
          lines.push('未填写均分 M / 标准差 SD：按诚实原则，本工具不显示任何 T 值，仅显示原始分与样本内百分位。请填写所在省当年官方公布或可靠统计的均分 / SD 后再计算。');
        }
        if (missing.length > 0 && tCount > 0) {
          lines.push('以下模块缺少 M / SD，未计算 T 值：' + missing.join('、') + '。');
        }
        lines.push('样本内百分位仅描述所给样本中的相对位置，不代表官方排名，也不构成任何获奖或录取预测。');
        if (stats.ignored > 0) {
          lines.push('样本中已忽略 ' + stats.ignored + ' 个非数字或超出 0–' + api.TOTAL_MAX + ' 的值。');
        }
        details.textContent = lines.join(' ');
        details.hidden = false;
      }

      var meta = target.querySelector('#tv-result-meta');
      if (meta) {
        var sourceEl = target.querySelector('#tv-source');
        var dateEl = target.querySelector('#tv-check-date');
        var sourceText = sourceEl && sourceEl.value.trim() ? sourceEl.value.trim() : '未填写（请自行核对当年官方通知）';
        var dateText = dateEl && dateEl.value.trim() ? dateEl.value.trim() : '未填写';
        meta.textContent = '公式：' + api.FORMULA + '（保留 4 位小数）｜ 数据来源：' + sourceText +
          '｜ 核查日期：' + dateText + '｜ ' + sampleSourceText(api, stats, sampleBuiltin) +
          '｜ 免责声明：' + api.DISCLAIMER + '。请以当年官方实施细则为准；2024 年题型/题量与 2025/2026 不同，不适用本四模块模型。';
        meta.hidden = false;
      }
    });
  }

  /* ---------- 页面入口 ---------- */
  function renderTValuePage(target) {
    var api = getCore();
    injectStyles();
    if (!target) {
      if (typeof document === 'undefined') return;
      target = document.getElementById('page-content') || document.body;
    }
    if (!target) return;
    if (!api) {
      target.innerHTML = '<div class="tv-page"><div class="tv-error" role="alert">T 值核心模块（js/core/t-value.js）未加载，无法渲染。</div></div>';
      return;
    }
    target.innerHTML = buildShell(api);
    bind(target, api);
  }

  function initTValue(target) {
    renderTValuePage(target);
  }

  if (typeof window !== 'undefined') {
    window.renderTValuePage = renderTValuePage;
    window.initTValue = initTValue;
  }
})();
