/**
 * ============================================================
 * TATABOX — 逐主题进度地图（Issue #176 / #177）
 * ------------------------------------------------------------
 * 路由：#/progress（js/core/app-routes.js）
 *
 * 视图一「主题覆盖」：data/manifest.json 的 topics（80 个主题）按模块分组网格，
 *   每格展示主题中文名 + 答题数/正确率，三态着色（未接触 / 已答按正确率分档）。
 * 视图二「逐年进度」：data/bank/*.json 的 source_year 聚合题量 / 已答 / 正确率，
 *   老题无年份归入「未标注」；全库都没有年份时给出明确空态。
 *
 * 数据源：
 *   - 主题与题量：data/manifest.json（topics / modules / files）
 *   - 题目明细（id → 主题、id → source_year）：data/bank/<tag>.json（相对路径，
 *     与 js/core/loader.js 同一取数口径，子路径部署可用）
 *   - 答题统计：localStorage「tatabox_question_stats」（题目级 total/correct，
 *     见 js/core/question-utils.js）+ window.getRecords() 练习记录兜底
 *
 * 主题深链：复用练习页既有能力 #/practice?tags=<主题 tag>
 *   （js/pages/practice-page.js 解析 tags 参数 → PracticeState.tagsFilter）。
 * ============================================================
 */
(function () {
  'use strict';

  var MANIFEST_URL = 'data/manifest.json';
  var BANK_URL_PREFIX = 'data/bank/';
  var QUESTION_STATS_KEY = 'tatabox_question_stats';
  var STYLE_ID = 'progressMapStyles';
  var TOPIC_TAG_RE = /^[a-z][a-z0-9_]{1,39}$/;

  // 模块分组展示信息（manifest.modules 的键顺序即展示顺序）
  var MODULE_META = {
    module1: { label: '模块一', subjects: '细胞生物学 · 分子生物学 · 生物化学' },
    module2: { label: '模块二', subjects: '植物学 · 植物生理学 · 微生物学' },
    module3: { label: '模块三', subjects: '动物学 · 动物生理学 · 生态学' },
    module4: { label: '模块四', subjects: '遗传学 · 演化生物学 · 生物技术 · 生物信息学' }
  };

  var _state = {
    view: 'topics',       // 'topics' | 'years'
    manifest: null,
    index: null,          // 题库明细索引（见 _loadIndex）
    loading: null,
    error: null,
    container: null,
    renderToken: 0
  };

  /* ── 通用工具 ── */

  function _escFallback(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /** 统一转义：优先用站点规范实现 window.escapeHtml（js/core/utils.js） */
  function esc(s) {
    var str = String(s == null ? '' : s);
    var fn = (typeof window !== 'undefined' && typeof window.escapeHtml === 'function')
      ? window.escapeHtml : _escFallback;
    return fn(str);
  }

  function _fetchJSON(url) {
    return fetch(url).then(function (r) {
      if (!r || !r.ok) throw new Error('HTTP ' + (r && r.status) + ': ' + url);
      return r.json();
    });
  }

  function _emptyHTML(opts) {
    if (typeof window !== 'undefined' && window.BioQuest &&
        typeof window.BioQuest.emptyStateHTML === 'function') {
      return window.BioQuest.emptyStateHTML(opts);
    }
    return '<div class="bq-empty-state" role="status">' +
      '<p class="bq-empty-title">' + esc(opts.title) + '</p>' +
      (opts.hint ? '<p class="bq-empty-hint">' + esc(opts.hint) + '</p>' : '') +
      '</div>';
  }

  /* ── 样式（沿用全站 CSS 变量，不写死色值） ── */

  function _injectStyles() {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '.pm-tabs{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:18px;}',
      '.pm-tab{padding:8px 18px;border-radius:var(--radius-pill,9999px);border:1px solid var(--border-light,#ece8e1);',
      'background:var(--bg-card,#fff);color:var(--text-secondary,#6b7f74);font-size:0.9rem;font-family:inherit;cursor:pointer;',
      'transition:background .15s,color .15s,border-color .15s;}',
      '.pm-tab:hover{border-color:var(--color-sage,#5a7d5c);}',
      '.pm-tab.is-active{background:var(--color-sage,#5a7d5c);border-color:var(--color-sage,#5a7d5c);color:#fff;font-weight:600;}',
      '.pm-summary{font-size:0.85rem;color:var(--text-muted,#8a8a8a);margin-bottom:16px;line-height:1.7;}',
      '.pm-note{font-size:0.8rem;color:var(--text-muted,#8a8a8a);margin:0 0 16px;line-height:1.7;}',
      '.pm-loading{padding:32px 0;text-align:center;font-size:0.88rem;color:var(--text-muted,#8a8a8a);}',
      '.pm-group{margin-bottom:26px;}',
      '.pm-group-head{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin-bottom:10px;}',
      '.pm-group-title{font-size:0.98rem;font-weight:700;color:var(--color-deep,#1a3a2a);margin:0;}',
      '.pm-group-sub{font-size:0.76rem;color:var(--text-muted,#8a8a8a);}',
      '.pm-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;}',
      '.pm-tile{display:flex;flex-direction:column;justify-content:space-between;gap:8px;min-height:86px;',
      'padding:12px 14px;border-radius:var(--radius-lg,12px);border:1px solid var(--border-light,#ece8e1);',
      'background:var(--bg-card,#fff);text-align:left;font-family:inherit;cursor:pointer;',
      'transition:transform .15s,box-shadow .15s,border-color .15s;}',
      '.pm-tile:hover{transform:translateY(-2px);box-shadow:var(--shadow-md);}',
      '.pm-tile:focus-visible{outline:2px solid var(--color-sage,#5a7d5c);outline-offset:2px;}',
      '.pm-tile-name{font-size:0.85rem;font-weight:600;line-height:1.4;color:var(--color-deep,#1a3a2a);word-break:break-word;}',
      '.pm-tile-meta{font-size:0.74rem;line-height:1.5;color:var(--color-text-muted);}',
      '.pm-tile--untouched{background:var(--color-surface-sunken);color:var(--color-text-muted);}',
      '.pm-tile--untouched .pm-tile-name{color:var(--color-text-muted);}',
      '.pm-tile--untouched .pm-tile-meta{color:var(--color-text-muted);}',
      '.pm-tile--good{background:var(--state-success-bg);border-color:var(--state-success);}',
      '.pm-tile--mid{background:var(--state-warning-bg);border-color:var(--state-warning);}',
      '.pm-tile--low{background:var(--state-error-bg);border-color:var(--state-error);}',
      '.pm-tile--good .pm-tile-meta{color:var(--state-success);}',
      '.pm-tile--mid .pm-tile-meta{color:var(--state-warning);}',
      '.pm-tile--low .pm-tile-meta{color:var(--state-error);}',
      '.pm-year-list{display:flex;flex-direction:column;gap:10px;}',
      '.pm-year-row{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:12px 14px;',
      'border:1px solid var(--border-light,#ece8e1);border-radius:var(--radius-md,8px);background:var(--bg-card,#fff);}',
      '.pm-year-label{min-width:64px;font-size:0.9rem;font-weight:700;color:var(--color-deep,#1a3a2a);}',
      '.pm-year-bar{flex:1 1 160px;min-width:120px;height:8px;border-radius:var(--radius-pill,9999px);',
      'background:var(--color-surface-sunken);overflow:hidden;}',
      '.pm-year-fill{display:block;height:100%;border-radius:inherit;background:var(--color-sage,#5a7d5c);}',
      '.pm-year-fill--good{background:var(--state-success);}',
      '.pm-year-fill--mid{background:var(--state-warning);}',
      '.pm-year-fill--low{background:var(--state-error);}',
      '.pm-year-meta{flex:0 0 auto;font-size:0.78rem;color:var(--text-muted,#8a8a8a);}'
    ].join('');
    document.head.appendChild(style);
  }

  /* ── 数据加载 ── */

  function _loadManifest() {
    if (_state.manifest) return Promise.resolve(_state.manifest);
    return _fetchJSON(MANIFEST_URL).then(function (mf) {
      _state.manifest = (mf && typeof mf === 'object') ? mf : {};
      return _state.manifest;
    });
  }

  function _isTopicTag(tag) {
    return typeof tag === 'string' && TOPIC_TAG_RE.test(tag);
  }

  /** 从 manifest 推出全部 bank 分片 tag（files 的 bank/ 键为主，sources/modules 兜底） */
  function _bankTags(mf) {
    var tags = [];
    var seen = {};
    function push(t) {
      var tag = String(t || '').trim();
      if (!_isTopicTag(tag) || seen[tag]) return;
      seen[tag] = true;
      tags.push(tag);
    }
    var files = (mf && mf.files) || {};
    Object.keys(files).forEach(function (key) {
      var m = /^bank\/(.+)\.json$/.exec(key);
      if (m) push(m[1]);
    });
    if (tags.length === 0 && mf && Array.isArray(mf.sources)) {
      mf.sources.forEach(function (s) { if (s) push(s.tag); });
    }
    if (tags.length === 0 && mf && mf.modules) {
      Object.keys(mf.modules).forEach(function (k) {
        (mf.modules[k] || []).forEach(push);
      });
    }
    return tags;
  }

  /** 年份归一：可空字段，非法/越界值一律视为「未标注」(null) */
  function _parseYearValue(v) {
    if (v === null || v === undefined || v === '') return null;
    var n = parseInt(v, 10);
    if (!isFinite(n) || n < 1900 || n > 2200) return null;
    return n;
  }

  /** 题目对象的真题年份：优先 window.getQuestionSourceYear（question-utils.js，#177） */
  function _questionSourceYear(q) {
    if (!q || typeof q !== 'object') return null;
    if (typeof window.getQuestionSourceYear === 'function') {
      try { return window.getQuestionSourceYear(q); } catch (e) { /* 回退本地实现 */ }
    }
    var raw = (q.source_year !== null && q.source_year !== undefined) ? q.source_year
      : ((q.sourceYear !== null && q.sourceYear !== undefined) ? q.sourceYear : q.year);
    return _parseYearValue(raw);
  }

  /**
   * 加载题库明细索引。
   * @returns {Promise<Object>} {
   *   byTag: { tag: { ids: string[] } },
   *   years: { 2024: { total, ids } },
   *   yearList: number[]（降序）,
   *   unmarked: { total, ids },
   *   questionTotal, tagCount, failed
   * }
   */
  function _loadIndex() {
    if (_state.index) return Promise.resolve(_state.index);
    return _loadManifest().then(function (mf) {
      var tags = _bankTags(mf);
      var byTag = {};
      var years = {};
      var unmarked = { total: 0, ids: [] };
      var failed = 0;
      var questionTotal = 0;

      var jobs = tags.map(function (tag) {
        return _fetchJSON(BANK_URL_PREFIX + tag + '.json').then(function (bank) {
          var ids = [];
          Object.keys(bank || {}).forEach(function (id) {
            var q = bank[id];
            if (!q || typeof q !== 'object') return;
            ids.push(id);
            questionTotal++;
            var y = _questionSourceYear(q);
            if (y === null) {
              unmarked.total++;
              unmarked.ids.push(id);
            } else {
              var bucket = years[y] || (years[y] = { total: 0, ids: [] });
              bucket.total++;
              bucket.ids.push(id);
            }
          });
          byTag[tag] = { ids: ids };
        }).catch(function () {
          failed++;
        });
      });

      return Promise.all(jobs).then(function () {
        var yearList = Object.keys(years).map(Number).sort(function (a, b) { return b - a; });
        _state.index = {
          byTag: byTag,
          years: years,
          yearList: yearList,
          unmarked: unmarked,
          questionTotal: questionTotal,
          tagCount: tags.length,
          failed: failed
        };
        return _state.index;
      });
    });
  }

  function _ensureData() {
    if (_state.loading) return _state.loading;
    _state.loading = _loadManifest().then(function () {
      return _loadIndex();
    }).then(function (index) {
      return index;
    }).catch(function (err) {
      _state.loading = null;
      throw err;
    });
    return _state.loading;
  }

  /* ── 答题统计 ── */

  /** 题目级统计（localStorage，question-utils.recordQuestionAnswer 写入） */
  function _localQuestionStats() {
    var map = {};
    try {
      var raw = localStorage.getItem(QUESTION_STATS_KEY);
      var all = raw ? JSON.parse(raw) : null;
      if (!all || typeof all !== 'object') return map;
      Object.keys(all).forEach(function (id) {
        var s = all[id];
        if (!s || typeof s !== 'object') return;
        var total = Number(s.total) || 0;
        var correct = Number(s.correct) || 0;
        if (total <= 0) return;
        map[String(id)] = { total: total, correct: Math.min(correct, total) };
      });
    } catch (e) { /* 静默：存储不可用时按无数据处理 */ }
    return map;
  }

  function _resolveId(id) {
    var key = String(id == null ? '' : id);
    if (!key) return key;
    if (typeof window.resolveQuestionBioId === 'function') {
      try {
        var resolved = window.resolveQuestionBioId(key);
        if (resolved) return String(resolved);
      } catch (e) { /* 忽略映射异常 */ }
    }
    return key;
  }

  /** 练习记录推导的题目级统计（window.getRecords → questions[]） */
  function _recordQuestionStats() {
    var map = {};
    try {
      var records = (typeof window.getRecords === 'function') ? (window.getRecords() || []) : [];
      for (var i = 0; i < records.length; i++) {
        var qs = records[i] && records[i].questions;
        if (!Array.isArray(qs)) continue;
        for (var j = 0; j < qs.length; j++) {
          var item = qs[j];
          if (!item || typeof item !== 'object') continue;
          var id = _resolveId(item.questionId || item.qId || item.id);
          if (!id) continue;
          var totalSubs = Number(item.totalSubs);
          var isCorrect = totalSubs > 0
            ? Number(item.correctSubs) === totalSubs
            : Number(item.score) > 0;
          var rec = map[id] || (map[id] = { total: 0, correct: 0 });
          rec.total++;
          if (isCorrect) rec.correct++;
        }
      }
    } catch (e) { /* 静默 */ }
    return map;
  }

  /** 合并：题目级统计优先（含难度自适应计数），记录推导值仅用于兜底 */
  function _mergedStats() {
    var merged = _recordQuestionStats();
    var local = _localQuestionStats();
    Object.keys(local).forEach(function (id) {
      merged[_resolveId(id)] = local[id];
    });
    return merged;
  }

  function _aggregate(ids, stats) {
    var answered = 0;
    var correct = 0;
    var covered = 0;
    var list = Array.isArray(ids) ? ids : [];
    for (var i = 0; i < list.length; i++) {
      var s = stats[list[i]];
      if (!s || !s.total) continue;
      answered += s.total;
      correct += s.correct;
      covered++;
    }
    return { answered: answered, correct: correct, covered: covered };
  }

  /* ── 视图一：主题覆盖 ── */

  function _levelOf(answered, accuracy) {
    if (!answered) return 'untouched';
    if (accuracy >= 0.8) return 'good';
    if (accuracy >= 0.6) return 'mid';
    return 'low';
  }

  function _topicTitle(t) {
    if (!t || typeof t !== 'object') return '';
    return String(t.name || t.label || t.title || t.id || '');
  }

  /** 主题按模块分组：relatedModule 为主，manifest.modules 反查兜底 */
  function _groupTopics() {
    var mf = _state.manifest || {};
    var topics = Array.isArray(mf.topics) ? mf.topics : [];
    var tagToModule = {};
    if (mf.modules && typeof mf.modules === 'object') {
      Object.keys(mf.modules).forEach(function (mod) {
        (mf.modules[mod] || []).forEach(function (tag) {
          tagToModule[String(tag)] = mod;
        });
      });
    }
    var order = Object.keys(mf.modules || MODULE_META);
    var groups = {};
    order.forEach(function (mod) { groups[mod] = []; });
    var others = [];

    topics.forEach(function (t) {
      if (!t || typeof t !== 'object') return;
      var tag = String(t.id || '');
      var mod = String(t.relatedModule || tagToModule[tag] || '');
      if (order.indexOf(mod) < 0) others.push(t);
      else groups[mod].push(t);
    });

    var result = [];
    order.forEach(function (mod) {
      if (groups[mod] && groups[mod].length) result.push({ id: mod, topics: groups[mod] });
    });
    if (others.length) result.push({ id: 'other', topics: others });
    return result;
  }

  function _tileHTML(t, stats) {
    var tag = String((t && t.id) || '');
    var name = _topicTitle(t);
    var info = (_state.index && _state.index.byTag[tag]) || null;
    var ids = info ? info.ids : [];
    var agg = _aggregate(ids, stats);
    var accuracy = agg.answered > 0 ? agg.correct / agg.answered : 0;
    var level = _levelOf(agg.answered, accuracy);
    var accPct = Math.round(accuracy * 100);
    // 题量：题库明细优先（真实分片），manifest 的 count 兜底
    var total = ids.length || (t && Number(t.count)) || 0;

    var meta = agg.answered > 0
      ? ('已答 ' + agg.answered + ' 次 · 正确率 ' + accPct + '%')
      : ('题量 ' + total + ' 道 · 未接触');
    var title = name + '｜' + (agg.answered > 0
      ? ('累计答题 ' + agg.answered + ' 次，答对 ' + agg.correct + ' 次，覆盖率 ' + agg.covered + '/' + total)
      : ('题库 ' + total + ' 道，尚未作答')) + '（点击开始该主题练习）';

    return '<button type="button" class="pm-tile pm-tile--' + level + '"' +
      ' data-pm-topic="' + esc(tag) + '" title="' + esc(title) + '"' +
      ' aria-label="' + esc(title) + '">' +
      '<span class="pm-tile-name">' + esc(name) + '</span>' +
      '<span class="pm-tile-meta">' + esc(meta) + '</span>' +
    '</button>';
  }

  function _topicsHTML(stats) {
    var groups = _groupTopics();
    if (!groups.length) {
      return _emptyHTML({
        title: '暂无主题数据',
        hint: '题库清单（data/manifest.json）未提供 topics 字段，无法绘制主题覆盖地图。'
      });
    }

    var html = '';
    groups.forEach(function (g) {
      var meta = MODULE_META[g.id];
      html += '<section class="pm-group">' +
        '<div class="pm-group-head">' +
          '<h2 class="pm-group-title">' + esc(meta ? meta.label : '其他主题') + '</h2>' +
          '<span class="pm-group-sub">' + esc(meta ? meta.subjects : '未归入模块') + '</span>' +
        '</div>' +
        '<div class="pm-grid">' +
          g.topics.map(function (t) { return _tileHTML(t, stats); }).join('') +
        '</div>' +
      '</section>';
    });
    return html;
  }

  function _summaryHTML(stats) {
    var groups = _groupTopics();
    var topicTotal = 0;
    var covered = 0;
    var answered = 0;
    var correct = 0;

    groups.forEach(function (g) {
      g.topics.forEach(function (t) {
        topicTotal++;
        var tag = String((t && t.id) || '');
        var info = (_state.index && _state.index.byTag[tag]) || null;
        var agg = _aggregate(info ? info.ids : [], stats);
        if (agg.answered > 0) covered++;
        answered += agg.answered;
        correct += agg.correct;
      });
    });

    var acc = answered > 0 ? Math.round((correct / answered) * 100) : 0;
    var parts = [
      '主题覆盖 <strong>' + covered + '/' + topicTotal + '</strong>',
      '累计答题 <strong>' + answered + '</strong> 次',
      answered > 0 ? ('总体正确率 <strong>' + acc + '%</strong>') : '总体正确率 —'
    ];
    var html = '<div class="pm-summary">' + parts.join(' · ') + '</div>';
    if (_state.index && _state.index.failed > 0) {
      html += '<p class="pm-note">部分题库分片加载失败（' + _state.index.failed + '/' +
        _state.index.tagCount + '），相关主题的进度可能显示为未接触。</p>';
    }
    if (_state.index && _state.index.questionTotal === 0) {
      html += '<p class="pm-note">题库明细未能加载，答题进度暂时无法归到具体主题（仅展示主题清单）。</p>';
    }
    return html;
  }

  /* ── 视图二：逐年进度 ── */

  function _yearRowHTML(label, total, agg) {
    var accuracy = agg.answered > 0 ? agg.correct / agg.answered : 0;
    var level = _levelOf(agg.answered, accuracy);
    var accPct = Math.round(accuracy * 100);
    var ratio = total > 0 ? Math.min(100, Math.round((agg.answered / total) * 100)) : 0;
    var meta = '题量 ' + total + ' · 已答 ' + agg.answered +
      (agg.answered > 0 ? (' · 正确率 ' + accPct + '%') : '');

    return '<div class="pm-year-row">' +
      '<span class="pm-year-label">' + esc(label) + '</span>' +
      '<span class="pm-year-bar" aria-hidden="true">' +
        '<span class="pm-year-fill pm-year-fill--' + level + '" style="width:' + ratio + '%"></span>' +
      '</span>' +
      '<span class="pm-year-meta">' + esc(meta) + '</span>' +
    '</div>';
  }

  function _yearsHTML(stats) {
    var index = _state.index;
    if (!index) return _loadingHTML();
    var yearList = index.yearList || [];
    var hasYearData = yearList.length > 0;

    // #177：全库没有任何 source_year → 明确空态（不伪造年份分布）
    if (!hasYearData) {
      var failNote = index.failed > 0
        ? '（另有 ' + index.failed + '/' + index.tagCount + ' 个题库分片加载失败）'
        : '';
      return _emptyHTML({
        title: '暂无真题年份数据',
        hint: '题库尚未标注真题来源年份（source_year），因此无法按年度统计题量与正确率' + failNote + '。'
      });
    }

    var html = '<p class="pm-note">按题目 source_year（真题来源年份）聚合；未标注年份的题目单独归入「未标注」。</p>' +
      '<div class="pm-year-list">';
    yearList.forEach(function (y) {
      var bucket = index.years[y];
      if (!bucket) return;
      html += _yearRowHTML(y + ' 年', bucket.total, _aggregate(bucket.ids, stats));
    });
    if (index.unmarked && index.unmarked.total > 0) {
      html += _yearRowHTML('未标注', index.unmarked.total, _aggregate(index.unmarked.ids, stats));
    }
    html += '</div>';
    if (index.failed > 0) {
      html += '<p class="pm-note">部分题库分片加载失败（' + index.failed + '/' +
        index.tagCount + '），上表统计可能不完整。</p>';
    }
    return html;
  }

  /* ── 页面骨架 / 渲染 ── */

  function _loadingHTML() {
    return '<div class="pm-loading" role="status">正在加载题库明细…</div>';
  }

  function _shellHTML() {
    return '<div class="pm-page animate-fade-in">' +
      '<section class="section" style="padding-top:0;padding-bottom:24px;">' +
        '<h1 class="section-title">进度地图</h1>' +
        '<p class="section-desc">按主题查看覆盖情况，按真题年份查看逐年进度；点击主题可直接进入该主题练习。</p>' +
      '</section>' +
      '<div class="pm-tabs" role="tablist" aria-label="进度地图视图">' +
        '<button type="button" class="pm-tab" role="tab" data-pm-tab="topics">主题覆盖</button>' +
        '<button type="button" class="pm-tab" role="tab" data-pm-tab="years">逐年进度</button>' +
      '</div>' +
      '<div id="pmSummary"></div>' +
      '<div id="pmPanel"></div>' +
    '</div>';
  }

  function _bind(container) {
    if (!container || typeof container.addEventListener !== 'function') return;

    container.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;

      var tab = t.closest('[data-pm-tab]');
      if (tab) {
        var view = tab.getAttribute('data-pm-tab');
        if (view && view !== _state.view) {
          _state.view = view;
          _paint();
        }
        return;
      }

      var tile = t.closest('[data-pm-topic]');
      if (tile) {
        var tag = tile.getAttribute('data-pm-topic');
        if (_isTopicTag(tag)) _openTopic(tag);
      }
    });
  }

  /** 主题 → 练习页深链（复用 #/practice?tags= 现有能力） */
  function _openTopic(tag) {
    try {
      window.location.hash = '#/practice?tags=' + encodeURIComponent(tag);
    } catch (e) { /* 忽略跳转异常 */ }
  }

  function _paint() {
    var container = _state.container;
    if (!container || typeof container.querySelector !== 'function') return;

    var tabs = container.querySelectorAll('[data-pm-tab]');
    for (var i = 0; i < tabs.length; i++) {
      var isActive = tabs[i].getAttribute('data-pm-tab') === _state.view;
      tabs[i].classList.toggle('is-active', isActive);
      tabs[i].setAttribute('aria-selected', isActive ? 'true' : 'false');
    }

    var summary = container.querySelector('#pmSummary');
    var panel = container.querySelector('#pmPanel');
    if (!panel) return;

    if (!_state.manifest) {
      if (summary) summary.innerHTML = '';
      panel.innerHTML = _state.error
        ? _emptyHTML({
            title: '题库清单加载失败',
            hint: '无法读取 data/manifest.json，请检查网络后刷新重试。'
          })
        : _loadingHTML();
      return;
    }

    if (!_state.index) {
      if (summary) summary.innerHTML = '';
      panel.innerHTML = _loadingHTML();
      return;
    }

    // 答题统计只算一次，避免 summary / 网格 / 年度表各扫一遍练习记录
    var stats = _mergedStats();
    if (_state.view === 'years') {
      if (summary) summary.innerHTML = '';
      panel.innerHTML = _yearsHTML(stats);
    } else {
      if (summary) summary.innerHTML = _summaryHTML(stats);
      panel.innerHTML = _topicsHTML(stats);
    }
  }

  /**
   * 路由入口：#/progress → 渲染进度地图
   * @param {HTMLElement} container 渲染目标（缺省 #page-content）
   */
  function renderProgressMapPage(container) {
    if (!container) container = document.getElementById('page-content') || document.body;
    _injectStyles();
    _state.container = container;
    _state.error = null;
    var token = ++_state.renderToken;

    container.innerHTML = _shellHTML();
    _bind(container);
    _paint();

    _ensureData().then(function () {
      if (_state.renderToken !== token) return;
      _paint();
    }).catch(function (err) {
      if (_state.renderToken !== token) return;
      _state.error = err;
      _paint();
    });
  }

  if (typeof window !== 'undefined') {
    window.renderProgressMapPage = renderProgressMapPage;
    // 测试钩子：纯函数与数据装配可单测（不依赖路由）
    window.__progressMap = {
      ensureData: _ensureData,
      parseYear: _parseYearValue,
      questionSourceYear: _questionSourceYear,
      aggregate: _aggregate,
      levelOf: _levelOf,
      groupTopics: _groupTopics,
      bankTags: _bankTags,
      yearRowHTML: _yearRowHTML,
      tileHTML: _tileHTML,
      state: _state
    };
  }
})();
