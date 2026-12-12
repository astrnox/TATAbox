/**
 * ============================================================
 * TATABOX — 全局术语 / 学名速查面板（Issue #180）
 * ------------------------------------------------------------
 * 快捷键：Ctrl/⌘ + K 打开，Esc 关闭（不占用做题页的 `/` 键）。
 * 数据懒加载（首次打开才请求，之后使用内存索引）：
 *   - data/knowledge-graph.json → nodes[].label / category / keyConcepts
 *   - data/cards.json           → 分类[].name / cards[].title / question
 * 检索：中文 / 英文 / 拉丁名任意片段（子串、不区分大小写），最多 20 条。
 * 跳转：先到 #/cards（该路由存在；hash 的 ? 查询串会被路由层丢弃，
 *       因此不使用不存在的 ?search= 深链），再广播 glossary:select 事件，
 *       由卡片页按需响应（见 js/pages/cards.js）。
 * 用法：
 *   GlossaryPanel.open() / GlossaryPanel.close() / GlossaryPanel.toggle()
 * ============================================================
 */
(function () {
  'use strict';
  if (typeof window === 'undefined') return;

  var PANEL_ID = 'bq-glossary-panel';
  var STYLE_ID = 'bq-glossary-style';
  var MAX_RESULTS = 20;
  var SOURCE_URLS = ['data/knowledge-graph.json', 'data/cards.json'];

  var _panel = null;
  var _input = null;
  var _listEl = null;
  var _visible = false;
  var _index = null;      // 内存索引，构建一次后复用
  var _loading = null;    // 进行中的加载 Promise
  var _loadError = '';
  var _items = [];        // 当前匹配结果
  var _activeIndex = 0;

  var escapeHtml = (typeof window !== 'undefined' ? window : globalThis).escapeHtml; // 规范实现见 js/core/utils.js

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '#' + PANEL_ID + '{position:fixed;top:0;left:0;right:0;bottom:0;z-index:99997;',
      '  display:none;background:rgba(0,0,0,0.45);}',
      '#' + PANEL_ID + '.is-open{display:flex;align-items:flex-start;justify-content:center;',
      '  padding:10vh 16px 16px;}',
      '.bq-glossary-card{display:flex;flex-direction:column;width:100%;max-width:560px;max-height:70vh;',
      '  background:var(--color-surface);color:var(--color-text);border:1px solid var(--color-border);',
      '  border-radius:16px;box-shadow:var(--shadow-lg);overflow:hidden;}',
      '.bq-glossary-head{display:flex;align-items:center;gap:8px;padding:12px 14px;',
      '  border-bottom:1px solid var(--color-border);}',
      '.bq-glossary-input{flex:1;min-width:0;border:none;outline:none;background:transparent;',
      '  color:inherit;font-size:1rem;font-family:inherit;line-height:1.6;}',
      '.bq-glossary-input::placeholder{color:var(--color-text-muted);}',
      '.bq-glossary-kbd{padding:2px 6px;border-radius:6px;border:1px solid var(--color-border);',
      '  background:var(--color-surface-sunken);color:var(--color-text-secondary);',
      '  font-size:0.72rem;font-family:var(--font-mono,monospace);white-space:nowrap;}',
      '.bq-glossary-list{flex:1;margin:0;padding:6px;list-style:none;overflow-y:auto;-webkit-overflow-scrolling:touch;}',
      '.bq-glossary-item{display:flex;align-items:baseline;gap:8px;padding:8px 10px;border-radius:10px;',
      '  cursor:pointer;line-height:1.5;}',
      '.bq-glossary-item.is-active{background:var(--color-surface-sunken);}',
      '.bq-glossary-name{font-size:0.92rem;font-weight:600;color:var(--color-text);}',
      '.bq-glossary-alias{font-size:0.78rem;color:var(--color-text-secondary);font-style:italic;}',
      '.bq-glossary-topic{margin-left:auto;font-size:0.72rem;color:var(--color-text-muted);white-space:nowrap;}',
      '.bq-glossary-note{padding:22px 14px;text-align:center;font-size:0.85rem;line-height:1.7;',
      '  color:var(--color-text-muted);}',
      '.bq-glossary-foot{display:flex;gap:10px;flex-wrap:wrap;padding:8px 14px;',
      '  border-top:1px solid var(--color-border);background:var(--color-surface-sunken);',
      '  font-size:0.72rem;color:var(--color-text-muted);}',
      '@media (max-width:560px){',
      '  #' + PANEL_ID + '.is-open{padding:6vh 10px 10px;}',
      '  .bq-glossary-card{max-height:80vh;border-radius:14px;}',
      '  .bq-glossary-topic{display:none;}',
      '}'
    ].join('\n');
    (document.head || document.body).appendChild(style);
  }

  function buildPanel() {
    injectStyle();
    _panel = document.createElement('div');
    _panel.id = PANEL_ID;
    _panel.setAttribute('role', 'dialog');
    _panel.setAttribute('aria-modal', 'true');
    _panel.setAttribute('aria-label', '术语速查');
    _panel.innerHTML =
      '<div class="bq-glossary-card">' +
        '<div class="bq-glossary-head">' +
          '<input type="search" class="bq-glossary-input" id="bq-glossary-input" ' +
            'placeholder="搜索术语 / 学名（中文、英文、拉丁名）" autocomplete="off" spellcheck="false">' +
          '<kbd class="bq-glossary-kbd">Esc</kbd>' +
        '</div>' +
        '<ul class="bq-glossary-list" id="bq-glossary-list" role="listbox"></ul>' +
        '<div class="bq-glossary-foot">' +
          '<span>↑↓ 选择</span><span>Enter 跳到知识卡片</span><span>Ctrl/⌘+K 开关</span>' +
        '</div>' +
      '</div>';

    _panel.addEventListener('click', function (e) {
      if (e.target === _panel) close(); // 点击遮罩关闭
    });

    document.body.appendChild(_panel);
    _input = _panel.querySelector('#bq-glossary-input');
    _listEl = _panel.querySelector('#bq-glossary-list');

    _input.addEventListener('input', function () { renderResults(); });
    _input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        moveActive(1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        moveActive(-1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        chooseActive();
      }
    });
    _listEl.addEventListener('click', function (e) {
      var li = e.target && e.target.closest ? e.target.closest('.bq-glossary-item') : null;
      if (!li) return;
      var idx = parseInt(li.getAttribute('data-idx'), 10);
      if (!isNaN(idx)) selectEntry(_items[idx]);
    });
  }

  /* ---------------- 索引 ---------------- */

  function fetchJson(url) {
    return fetch(url, { cache: 'force-cache' }).then(function (res) {
      if (!res.ok) throw new Error(url + ' ' + res.status);
      return res.json();
    });
  }

  /**
   * 从知识图谱节点 / 卡片构建扁平术语索引。
   * 两条数据源当前只有中文名（无英文别名、无拉丁名），这里仍按
   * en / latin / aliases 字段名做兼容读取，后续数据补齐后无需改代码。
   */
  function buildIndex() {
    return Promise.all(SOURCE_URLS.map(function (url) {
      return fetchJson(url).catch(function () { return null; });
    })).then(function (results) {
      var list = [];
      var seen = {};

      function push(entry) {
        var name = String(entry.name || '').replace(/\s+/g, ' ').trim();
        if (!name) return;
        var key = name + '|' + (entry.topic || '');
        if (seen[key]) return;
        seen[key] = 1;
        entry.name = name;
        entry.haystack = [name, entry.en, entry.latin, entry.topic, entry.extra]
          .filter(Boolean).join(' ').toLowerCase();
        list.push(entry);
      }

      var kg = results[0];
      if (kg && Array.isArray(kg.nodes)) {
        kg.nodes.forEach(function (node) {
          if (!node) return;
          push({
            name: node.label || node.name,
            en: node.en || node.nameEn || node.english || '',
            latin: node.latin || node.latinName || '',
            topic: node.category || '',
            extra: [].concat(node.keyConcepts || [], node.description || []).join(' '),
            source: 'knowledge-graph'
          });
        });
      }

      var cards = results[1];
      var decks = cards && (cards['分类'] || cards.categories);
      if (Array.isArray(decks)) {
        decks.forEach(function (deck) {
          if (!deck || !Array.isArray(deck.cards)) return;
          deck.cards.forEach(function (card) {
            if (!card) return;
            push({
              name: card.title || card.question,
              en: card.en || card.nameEn || '',
              latin: card.latin || card.latinName || '',
              topic: deck.name || '',
              extra: card.question || '',
              source: 'cards'
            });
          });
        });
      }

      if (!list.length) throw new Error('empty');
      return list;
    });
  }

  function ensureIndex() {
    if (_index) return Promise.resolve(_index);
    if (_loading) return _loading;
    if (_loadError) return Promise.resolve(null); // 失败后不自动重试，避免反复请求打满控制台
    _loadError = '';
    _loading = buildIndex().then(function (list) {
      _index = list;
      _loading = null;
      return list;
    }).catch(function () {
      _loading = null;
      _loadError = '术语索引加载失败，请检查网络后重新打开（Ctrl/⌘+K）';
      return null;
    });
    return _loading;
  }

  /* ---------------- 检索与渲染 ---------------- */

  function search(keyword) {
    if (!_index) return [];
    var kw = keyword.toLowerCase();
    if (!kw) return _index.slice(0, MAX_RESULTS);

    var starts = [];
    var contains = [];
    for (var i = 0; i < _index.length; i++) {
      var entry = _index[i];
      if (entry.haystack.indexOf(kw) === -1) continue;
      if (entry.name.toLowerCase().indexOf(kw) === 0) starts.push(entry);
      else contains.push(entry);
      if (starts.length >= MAX_RESULTS) break;
    }
    return starts.concat(contains).slice(0, MAX_RESULTS);
  }

  function renderResults() {
    if (!_listEl) return;
    if (_loadError) {
      _items = [];
      _listEl.innerHTML = '<li class="bq-glossary-note">' + escapeHtml(_loadError) + '</li>';
      return;
    }
    if (!_index) {
      _items = [];
      _listEl.innerHTML = '<li class="bq-glossary-note">术语索引加载中…</li>';
      return;
    }

    var kw = (_input.value || '').trim();
    _items = search(kw);
    _activeIndex = 0;

    if (!_items.length) {
      _listEl.innerHTML = '<li class="bq-glossary-note">' +
        (kw ? '没有匹配「' + escapeHtml(kw) + '」的术语' : '输入中文、英文或拉丁名开始检索') +
        '</li>';
      return;
    }

    _listEl.innerHTML = _items.map(function (entry, idx) {
      var alias = [entry.en, entry.latin].filter(Boolean).join(' · ');
      return '<li class="bq-glossary-item' + (idx === 0 ? ' is-active' : '') + '" data-idx="' + idx + '" ' +
        'role="option" aria-selected="' + (idx === 0) + '">' +
        '<span class="bq-glossary-name">' + escapeHtml(entry.name) + '</span>' +
        (alias ? '<span class="bq-glossary-alias">' + escapeHtml(alias) + '</span>' : '') +
        '<span class="bq-glossary-topic">' + escapeHtml(entry.topic || '') + '</span>' +
        '</li>';
    }).join('');
  }

  function setActive(idx) {
    if (!_listEl || !_items.length) return;
    _activeIndex = Math.max(0, Math.min(idx, _items.length - 1));
    var nodes = _listEl.querySelectorAll('.bq-glossary-item');
    for (var i = 0; i < nodes.length; i++) {
      var on = i === _activeIndex;
      nodes[i].classList.toggle('is-active', on);
      nodes[i].setAttribute('aria-selected', String(on));
    }
    if (nodes[_activeIndex] && typeof nodes[_activeIndex].scrollIntoView === 'function') {
      nodes[_activeIndex].scrollIntoView({ block: 'nearest' });
    }
  }

  function moveActive(delta) {
    if (!_items.length) return;
    var next = _activeIndex + delta;
    if (next < 0) next = _items.length - 1;
    if (next >= _items.length) next = 0;
    setActive(next);
  }

  function chooseActive() {
    if (!_items.length) return;
    selectEntry(_items[_activeIndex]);
  }

  /**
   * 选中术语：跳到知识卡片页（#/cards 是真实存在的路由）并广播事件。
   * 不构造 ?search= 深链——app-router 会把 hash 的查询串丢掉，卡片页也不读取它。
   */
  function selectEntry(entry) {
    if (!entry) return;
    close();
    var detail = {
      term: entry.name,
      topic: entry.topic || '',
      aliases: [entry.en, entry.latin].filter(Boolean),
      source: entry.source || ''
    };
    try {
      if (window.location.hash !== '#/cards') window.location.hash = '#/cards';
    } catch (e) { /* 路由异常时仍尝试广播事件 */ }
    setTimeout(function () {
      try {
        window.dispatchEvent(new CustomEvent('glossary:select', { detail: detail }));
      } catch (e) { /* CustomEvent 不可用时静默忽略 */ }
    }, 60);
  }

  /* ---------------- 开关 ---------------- */

  function open() {
    if (!_panel) buildPanel();
    _visible = true;
    _panel.classList.add('is-open');
    if (_input) {
      _input.value = '';
      try { _input.focus(); } catch (e) {}
    }
    renderResults();
    ensureIndex().then(function () {
      if (_visible) renderResults();
    });
  }

  function close() {
    if (!_panel) return;
    _visible = false;
    _panel.classList.remove('is-open');
  }

  function toggle() {
    if (_visible) close();
    else open();
  }

  document.addEventListener('keydown', function (e) {
    var isK = e.key === 'k' || e.key === 'K';
    if (isK && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      toggle();
      return;
    }
    if (e.key === 'Escape' && _visible) {
      e.preventDefault();
      close();
    }
  });

  window.GlossaryPanel = { open: open, close: close, toggle: toggle };

  console.log('[TATABOX] 术语速查面板已加载（Ctrl/⌘+K）');
})();
