
(function() {
  'use strict';

  var _currentList = [];
  var _currentDetail = null;
  var _filter = { concept: '', errorReason: '', primaryReason: '', mark: '', delayed: '', queue: '' };
  function _diag() { return (typeof window !== 'undefined' && window.BioQuestDiagnosis) ? window.BioQuestDiagnosis : null; }
  function _primaryOf(q) {
    var d = _diag();
    if (d && typeof d.mapPrimaryReason === 'function') return d.mapPrimaryReason(q && q.error_reason);
    return '思维路径';
  }
  var _wbFocusTrap = null;

  // Issue #178：标准错因枚举。历史自由文本不在枚举内的一律归入「其他 / 未归类」，
  // 但原始值仍保留显示（不迁移、不改写旧数据）。
  var ERROR_REASONS = ['概念不清', '审题失误', '计算错误', '记忆遗忘', '混淆相似概念', '表达不规范', '其他'];
  var CUSTOM_REASON_VALUE = '__custom__';
  var UNCLASSIFIED_REASON = '其他 / 未归类';
  var REASON_CHART_COLORS = [
    'var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)',
    'var(--chart-4)', 'var(--chart-5)', 'var(--chart-6)'
  ];

  // Issue #179：连续答对 N 次 → 自动标记「已掌握」并移出错题常规列表
  var GRADUATE_CORRECT_STREAK = 3;

  // 错题 → 卡片：写进本地「我的错题卡」牌组，由 js/pages/cards.js 合并展示
  var USER_CARD_KEY = 'tatabox_user_cards_v1';
  var USER_DECK_NAME = '我的错题卡';

  function _readUserCards() {
    try {
      var list = JSON.parse(localStorage.getItem(USER_CARD_KEY) || '[]');
      return Array.isArray(list) ? list : [];
    } catch (e) {
      return [];
    }
  }

  function _writeUserCards(list) {
    try { localStorage.setItem(USER_CARD_KEY, JSON.stringify(list)); } catch (e) {}
  }

  // 正面=题干，背面=正确答案 + 解析；两者都没有时给出可读提示，避免空白卡
  function _buildCardFromWrong(q) {
    var question = String(q.question_text || '').trim();
    if (!question) return null;
    var answer = String(q.correct_answer || '').trim();
    var analysis = String(q.analysis || '').trim();
    var back = answer ? '正确答案：' + answer : '';
    if (analysis) back += (back ? '\n\n' : '') + '解析：' + analysis;
    if (!back) back = '这道错题还没有填写答案，可在错题本「查看/编辑」补齐后再生成。';
    return {
      id: 'wrong_' + (q.id || Date.now()),
      question: question,
      answer: back,
      tags: [q.concept || q.subject || USER_DECK_NAME],
      source: 'wrongbook',
      createdAt: Date.now()
    };
  }

  function _releaseWbModal() {
    if (_wbFocusTrap) { _wbFocusTrap.release(); _wbFocusTrap = null; }
  }

  function _addStyles() {
    if (document.getElementById('wrongbook-styles')) return;
    var style = document.createElement('style');
    style.id = 'wrongbook-styles';
    style.textContent = `
      .wb-container { max-width: 900px; margin: 0 auto; padding: 20px; }
      .wb-card { background: var(--color-surface); border-radius: 12px; padding: 16px; margin-bottom: 12px; box-shadow: var(--shadow-sm); }
      .wb-card:hover { box-shadow: var(--shadow-md); }
      .wb-card-header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px; }
      .wb-title { font-weight: 600; color: var(--color-deep); margin: 0 0 6px; line-height: 1.4; }
      .wb-meta { font-size: 0.85rem; color: var(--color-text-muted); }
      .wb-tags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
      .wb-tag { display: inline-block; padding: 3px 10px; border-radius: 12px; font-size: 0.75rem; background: var(--color-sage); color: var(--color-text-inverse); }
      .wb-tag--reason { background: var(--color-warm); }
      .wb-tag--primary { background: var(--color-sage); }
      .wb-tag--mark-m { background: var(--state-warning, #b45309); }
      .wb-tag--mark-h { background: var(--state-error, #b91c1c); }
      .wb-tag--atomic { background: var(--color-deep); }
      .wb-actions { display: flex; gap: 8px; margin-top: 12px; }
      .wb-btn { padding: 6px 14px; border-radius: 8px; border: none; cursor: pointer; font-size: 0.85rem; background: var(--color-sage); color: var(--color-text-inverse); }
      .wb-btn--secondary { background: var(--color-surface-sunken); color: var(--color-text); }
      .wb-btn--danger { background: var(--state-error); color: var(--color-text-inverse); }
      .wb-empty { text-align: center; padding: 60px 20px; color: var(--color-text-muted); }
      .wb-form-group { margin-bottom: 14px; }
      .wb-form-group label { display: block; margin-bottom: 5px; font-size: 0.9rem; color: var(--color-text-secondary); }
      .wb-form-group input, .wb-form-group textarea, .wb-form-group select { width: 100%; padding: 10px; border: 1px solid var(--color-border); border-radius: 8px; font-size: 0.95rem; background: var(--color-surface); color: var(--color-text); }
      .wb-form-group textarea { min-height: 80px; resize: vertical; }
      .wb-modal-overlay { position: fixed; inset: 0; background: rgba(0,0,0,0.45); z-index: 2000; display: flex; align-items: center; justify-content: center; padding: 20px; }
      .wb-modal { background: var(--color-surface); border-radius: 16px; width: 100%; max-width: 560px; max-height: 90vh; overflow-y: auto; padding: 24px; }
      .wb-modal h3 { margin: 0 0 16px; color: var(--color-deep); }
      .wb-analysis-box { background: var(--color-primary-50); border-left: 4px solid var(--color-sage); padding: 12px 16px; border-radius: 8px; margin: 12px 0; }
      .wb-related-list { margin-top: 16px; }
      .wb-related-item { padding: 12px; border: 1px solid var(--color-border); border-radius: 8px; margin-bottom: 8px; cursor: pointer; }
      .wb-related-item:hover { background: var(--color-surface-sunken); }
      .wb-toolbar { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 16px; }
      .wb-toolbar select, .wb-toolbar input { padding: 8px 12px; border-radius: 8px; border: 1px solid var(--color-border); background: var(--color-surface); color: var(--color-text); }
      /* Issue #178：按错因统计区块（条形图颜色走 --chart-* 主题 token，不写死 hex） */
      .wb-reason-stats { background: var(--color-surface); border-radius: 12px; padding: 16px; margin-bottom: 16px; box-shadow: var(--shadow-sm); }
      .wb-reason-title { font-weight: 600; color: var(--color-deep); margin-bottom: 10px; }
      .wb-reason-sub { font-weight: 400; font-size: 0.78rem; color: var(--color-text-muted); }
      .wb-reason-row { padding: 10px 0; border-top: 1px solid var(--color-border); }
      .wb-reason-row:first-of-type { border-top: none; padding-top: 0; }
      .wb-reason-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 0.88rem; }
      .wb-reason-name { font-weight: 600; color: var(--color-text); }
      .wb-reason-count { font-size: 0.78rem; color: var(--color-text-muted); font-variant-numeric: tabular-nums; }
      .wb-reason-bar { height: 8px; border-radius: 4px; background: var(--color-surface-sunken); overflow: hidden; margin: 6px 0; }
      .wb-reason-fill { height: 100%; border-radius: 4px; transition: width 0.3s ease; }
      .wb-reason-legacy { font-size: 0.72rem; color: var(--color-text-muted); margin-bottom: 6px; line-height: 1.5; }
      .wb-reason-actions { display: flex; justify-content: flex-end; }
      /* Issue #179：复测相关 */
      .wb-btn--ok { background: var(--state-success); color: var(--color-text-inverse); }
      .wb-btn--warn { background: var(--state-warning); color: var(--color-text-inverse); }
      .wb-btn--sm { padding: 4px 10px; font-size: 0.78rem; }
      .wb-due { color: var(--state-warning); }
      .wb-due--graduated { color: var(--state-success); }
      .wb-modal-hint { font-size: 0.76rem; color: var(--color-text-muted); margin-top: 4px; }
      @media (max-width: 640px) {
        .wb-card-header { flex-direction: column; }
        .wb-actions { flex-wrap: wrap; }
      }
    `;
    document.head.appendChild(style);
  }

  function _formatDate(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
  }

  function _truncate(s, n) {
    s = s || '';
    return s.length > n ? s.substring(0, n) + '...' : s;
  }

  function _esc(s) {
    if (typeof window !== 'undefined' && typeof window.escapeHtml === 'function') {
      return window.escapeHtml(String(s == null ? '' : s));
    }
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function _escAttr(s) {
    return _esc(s).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /** 错因归类：枚举内原样返回，其余（含历史自由文本 / 空值）归入「其他 / 未归类」 */
  function _reasonBucket(raw) {
    var v = String(raw == null ? '' : raw).trim();
    return ERROR_REASONS.indexOf(v) >= 0 ? v : UNCLASSIFIED_REASON;
  }

  /** 错题到期时间（兼容云端行 due_date） */
  function _wrongDue(q) {
    if (!q) return 0;
    if (typeof q.due === 'number' && isFinite(q.due)) return q.due;
    if (q.due_date) {
      var t = Date.parse(q.due_date);
      if (isFinite(t)) return t;
    }
    return 0;
  }

  function _isGraduated(q) {
    return !!(q && q.graduated);
  }

  /** 列表里的「下次复测」文案 */
  function _formatNextReview(due) {
    if (!due) return '待复测';
    var diff = due - Date.now();
    var dayMs = 24 * 60 * 60 * 1000;
    if (diff <= 0) {
      var overdue = Math.max(1, Math.ceil(-diff / dayMs));
      return '待复测（逾期 ' + overdue + ' 天）';
    }
    if (diff < 60 * 60 * 1000) return '下次复测 ' + Math.max(1, Math.round(diff / 60000)) + ' 分钟后';
    var d = new Date(due);
    var now = new Date();
    if (d.toDateString() === now.toDateString()) {
      return '下次复测 今天 ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    }
    return '下次复测 ' + _formatDate(d.toISOString());
  }

  async function _loadList() {
    if (typeof window.getWrongQuestions !== 'function') return [];
    try {
      var result = await window.getWrongQuestions({ limit: 200 });
      // 防御性：确保返回数组，避免 .forEach 报错
      if (Array.isArray(result)) return result;
      if (result && Array.isArray(result.items)) return result.items;
      if (result && Array.isArray(result.data)) return result.data;
      return [];
    } catch (e) {
      console.warn('[wrongbook] 加载错题列表失败:', e);
      return [];
    }
  }

  function _renderList(container) {
    var now = Date.now();
    var items = _currentList.filter(function(q) {
      if (_filter.concept && q.concept !== _filter.concept) return false;
      if (_filter.errorReason && q.error_reason !== _filter.errorReason) return false;
      // P1-2：四归因筛选 + M/H 标记筛选
      if (_filter.primaryReason && _primaryOf(q) !== _filter.primaryReason) return false;
      if (_filter.mark === 'M' && !(q.self_mark === 'M' || q.suspected_guess)) return false;
      if (_filter.mark === 'H' && !(q.self_mark === 'H' || q.stuck)) return false;
      // P1-3：7 天 / 30 天延迟复测窗口
      if (_filter.delayed) {
        var d = _diag();
        var ts = q.timestamp || (q.created_at ? Date.parse(q.created_at) : 0) || 0;
        var bucket = (d && typeof d.retestBucket === 'function') ? d.retestBucket(ts, now) : '';
        if (bucket !== _filter.delayed) return false;
      }
      // Issue #179：已掌握默认移出常规列表，仅「已掌握」筛选可见
      if (_filter.queue === 'graduated') return _isGraduated(q);
      if (_isGraduated(q)) return false;
      if (_filter.queue === 'due') return _wrongDue(q) <= now;
      return true;
    });
    // 待复测队列按到期时间升序：逾期最久的排前面
    if (_filter.queue === 'due') {
      items = items.slice().sort(function(a, b) { return _wrongDue(a) - _wrongDue(b); });
    }

    if (items.length === 0) {
      var emptyTitle = '暂无错题记录';
      var emptyHint = '练习时答错的题目会自动收录到这里，也可以点击右上角添加';
      if (_filter.queue === 'due') {
        emptyTitle = '暂无待复测错题';
        emptyHint = '当前没有到期的错题，切回「未掌握错题」继续整理吧';
      } else if (_filter.queue === 'graduated') {
        emptyTitle = '还没有已掌握的错题';
        emptyHint = '同一道错题连续答对 ' + GRADUATE_CORRECT_STREAK + ' 次后会自动标记为已掌握';
      }
      // Issue #125：统一「温暖空状态」组件（加载失败时回退原有提示）
      if (window.BioQuest && typeof window.BioQuest.renderEmptyState === 'function') {
        window.BioQuest.renderEmptyState(container, {
          title: emptyTitle,
          hint: emptyHint,
          action: { label: '去练习', onClick: function () { window.location.hash = '#/practice'; } }
        });
      } else {
        container.innerHTML = '<div class="wb-empty">' + emptyTitle + '。' + emptyHint + '</div>';
      }
      return;
    }

    var html = items.map(function(q) {
      var graduated = _isGraduated(q);
      var streak = q.consecutiveCorrect || 0;
      var due = _wrongDue(q);
      var dueText = graduated ? '已掌握' : _formatNextReview(due);
      var dueClass = graduated ? 'wb-due wb-due--graduated' : 'wb-due';
      return '<div class="wb-card" data-id="' + _escAttr(q.id) + '">' +
        '<div class="wb-card-header">' +
          '<div>' +
            '<p class="wb-title">' + _truncate(q.question_text, 120) + '</p>' +
            '<div class="wb-meta">' + (q.subject || '未分类') + ' · ' + (q.concept || '未定位概念') + ' · ' + _formatDate(q.created_at) +
              ' · <span class="' + dueClass + '">' + dueText + '</span>' +
              (streak > 0 ? ' · 连对 ' + streak + ' 次' : '') +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="wb-tags">' +
          (q.error_reason ? '<span class="wb-tag wb-tag--reason">' + _esc(q.error_reason) + '</span>' : '') +
          '<span class="wb-tag wb-tag--primary">' + _esc(_primaryOf(q)) + '</span>' +
          ((q.self_mark === 'M' || q.suspected_guess) ? '<span class="wb-tag wb-tag--mark-m">M 不确定/疑似蒙对</span>' : '') +
          ((q.self_mark === 'H' || q.stuck) ? '<span class="wb-tag wb-tag--mark-h">H 犹豫/卡壳</span>' : '') +
          (q.atomic_of ? '<span class="wb-tag wb-tag--atomic">子项原子卡</span>' : '') +
          (typeof q.time_spent === 'number' && q.time_spent > 0 ? '<span class="wb-tag">用时 ' + q.time_spent + ' 秒</span>' : '') +
          (q.textbook_chapter ? '<span class="wb-tag">' + _esc(q.textbook_chapter) + '</span>' : '') +
          (q.difficulty ? '<span class="wb-tag">' + _esc(q.difficulty) + '</span>' : '') +
        '</div>' +
        '<div class="wb-actions">' +
          '<button class="wb-btn wb-detail-btn" data-id="' + _escAttr(q.id) + '">查看/编辑</button>' +
          (graduated
            ? '<button class="wb-btn wb-btn--secondary wb-ungraduate-btn" data-id="' + _escAttr(q.id) + '">取消已掌握</button>'
            : '<button class="wb-btn wb-btn--ok wb-pass-btn" data-id="' + _escAttr(q.id) + '">复测答对</button>' +
              '<button class="wb-btn wb-btn--warn wb-fail-btn" data-id="' + _escAttr(q.id) + '">复测答错</button>') +
          '<button class="wb-btn wb-analyze-btn" data-id="' + _escAttr(q.id) + '">AI 分析</button>' +
          '<button class="wb-btn wb-kg-btn" data-concept="' + _escAttr(q.concept || q.subject || '') + '">知识图谱</button>' +
          '<button class="wb-btn wb-card-btn" data-id="' + _escAttr(q.id) + '">生成卡片</button>' +
          '<button class="wb-btn wb-btn--danger wb-delete-btn" data-id="' + _escAttr(q.id) + '">删除</button>' +
        '</div>' +
      '</div>';
    }).join('');

    container.innerHTML = html;

    container.querySelectorAll('.wb-detail-btn').forEach(function(btn) {
      btn.addEventListener('click', function() { _openDetail(btn.dataset.id); });
    });
    container.querySelectorAll('.wb-analyze-btn').forEach(function(btn) {
      btn.addEventListener('click', function() { _openAnalyze(btn.dataset.id); });
    });
    container.querySelectorAll('.wb-delete-btn').forEach(function(btn) {
      btn.addEventListener('click', function() { _deleteQuestion(btn.dataset.id); });
    });
    // Issue #179：复测结果记录 / 取消已掌握
    container.querySelectorAll('.wb-pass-btn').forEach(function(btn) {
      btn.addEventListener('click', function() { _recordReview(btn.getAttribute('data-id'), true); });
    });
    container.querySelectorAll('.wb-fail-btn').forEach(function(btn) {
      btn.addEventListener('click', function() { _recordReview(btn.getAttribute('data-id'), false); });
    });
    container.querySelectorAll('.wb-ungraduate-btn').forEach(function(btn) {
      btn.addEventListener('click', function() { _setGraduated(btn.getAttribute('data-id'), false); });
    });
    // v4.0 四向联动：错题 → 知识图谱 / 卡片
    container.querySelectorAll('.wb-kg-btn').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var concept = btn.getAttribute('data-concept') || '';
        try { sessionStorage.setItem('tatabox_kg_focus', concept); } catch (e) {}
        if (typeof navigateTo === 'function') navigateTo('/knowledge-graph');
      });
    });
    container.querySelectorAll('.wb-card-btn').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var id = btn.getAttribute('data-id');
        var target = null;
        for (var i = 0; i < _currentList.length; i++) {
          if (String(_currentList[i].id) === String(id)) { target = _currentList[i]; break; }
        }
        var card = target ? _buildCardFromWrong(target) : null;
        if (!card) {
          showToast('这道错题缺少题干，无法生成卡片');
          return;
        }
        var list = _readUserCards();
        var duplicated = list.some(function(c) { return c && c.question === card.question; });
        if (duplicated) {
          showToast('这道题已在「' + USER_DECK_NAME + '」中');
        } else {
          list.push(card);
          _writeUserCards(list);
          showToast('已生成卡片，正在打开「' + USER_DECK_NAME + '」');
        }
        try { sessionStorage.setItem('tatabox_card_focus', USER_DECK_NAME); } catch (e) {}
        if (typeof navigateTo === 'function') navigateTo('/cards');
      });
    });
  }

  function _renderToolbar(container) {
    var concepts = {};
    var reasons = {};
    _currentList.forEach(function(q) {
      if (q.concept) concepts[q.concept] = true;
      if (q.error_reason) reasons[q.error_reason] = true;
    });

    var conceptOpts = '<option value="">全部概念</option>' +
      Object.keys(concepts).sort().map(function(c) { return '<option value="' + _escAttr(c) + '" ' + (_filter.concept === c ? 'selected' : '') + '>' + _esc(c) + '</option>'; }).join('');
    var reasonOpts = '<option value="">全部错误原因</option>' +
      Object.keys(reasons).sort().map(function(r) { return '<option value="' + _escAttr(r) + '" ' + (_filter.errorReason === r ? 'selected' : '') + '>' + _esc(r) + '</option>'; }).join('');
    var queueOpts = [
      { v: '', label: '未掌握错题' },
      { v: 'due', label: '待复测' },
      { v: 'graduated', label: '已掌握' }
    ].map(function(o) {
      return '<option value="' + o.v + '"' + (_filter.queue === o.v ? ' selected' : '') + '>' + o.label + '</option>';
    }).join('');
    var diag = _diag();
    var primaryList = (diag && Array.isArray(diag.PRIMARY_CATEGORIES))
      ? diag.PRIMARY_CATEGORIES : ['知识盲区', '思维路径', '审题失误', '时间不足'];
    var primaryOpts = '<option value="">全部四类归因</option>' + primaryList.map(function(p) {
      return '<option value="' + _escAttr(p) + '"' + (_filter.primaryReason === p ? ' selected' : '') + '>' + _esc(p) + '</option>';
    }).join('');
    var markOpts = [
      { v: '', label: '全部标记' },
      { v: 'M', label: '黄：M 不确定/蒙对' },
      { v: 'H', label: '红：H 犹豫/卡壳' }
    ].map(function(o) {
      return '<option value="' + o.v + '"' + (_filter.mark === o.v ? ' selected' : '') + '>' + o.label + '</option>';
    }).join('');
    var delayedOpts = [
      { v: '', label: '全部时间' },
      { v: '7d', label: '7 天延迟复测' },
      { v: '30d', label: '30 天延迟复测' }
    ].map(function(o) {
      return '<option value="' + o.v + '"' + (_filter.delayed === o.v ? ' selected' : '') + '>' + o.label + '</option>';
    }).join('');
    var delayedList = (diag && typeof diag.filterDelayedRetest === 'function')
      ? diag.filterDelayedRetest(_currentList, Date.now(), '') : [];
    // Issue #179：待复测队列入口（due <= now 且未掌握），逾期最久的先练
    var now = Date.now();
    var dueList = _currentList.filter(function(q) {
      return q && !_isGraduated(q) && _wrongDue(q) <= now;
    }).sort(function(a, b) { return _wrongDue(a) - _wrongDue(b); });

    container.innerHTML = '<div class="wb-toolbar">' +
      '<select id="wb-filter-queue" aria-label="按复测状态筛选错题">' + queueOpts + '</select>' +
      '<select id="wb-filter-primary" aria-label="按四类归因筛选错题">' + primaryOpts + '</select>' +
      '<select id="wb-filter-mark" aria-label="按 M/H 标记筛选错题">' + markOpts + '</select>' +
      '<select id="wb-filter-delayed" aria-label="按延迟复测时间筛选错题">' + delayedOpts + '</select>' +
      '<select id="wb-filter-concept" aria-label="按概念筛选错题">' + conceptOpts + '</select>' +
      '<select id="wb-filter-reason" aria-label="按错误原因筛选错题">' + reasonOpts + '</select>' +
      '<button class="wb-btn" id="wb-due-practice-btn"' + (dueList.length ? '' : ' disabled') + '>待复测练习（' + dueList.length + '）</button>' +
      '<button class="wb-btn wb-btn--secondary" id="wb-delayed-practice-btn"' + (delayedList.length ? '' : ' disabled') + '>7/30 天延迟复测（' + delayedList.length + '）</button>' +
      '<button class="wb-btn" id="wb-add-btn">+ 添加错题</button>' +
      '<button class="wb-btn" id="wb-ocr-btn">拍照/OCR</button>' +
      '<input type="file" id="wb-ocr-input" accept="image/*" capture="environment" style="display:none;">' +
    '</div>';

    document.getElementById('wb-filter-concept').addEventListener('change', function(e) {
      _filter.concept = e.target.value;
      _renderList(document.getElementById('wb-list'));
    });
    document.getElementById('wb-filter-reason').addEventListener('change', function(e) {
      _filter.errorReason = e.target.value;
      _renderList(document.getElementById('wb-list'));
    });
    document.getElementById('wb-filter-queue').addEventListener('change', function(e) {
      _filter.queue = e.target.value;
      _renderList(document.getElementById('wb-list'));
    });
    document.getElementById('wb-filter-primary').addEventListener('change', function(e) {
      _filter.primaryReason = e.target.value;
      _renderList(document.getElementById('wb-list'));
    });
    document.getElementById('wb-filter-mark').addEventListener('change', function(e) {
      _filter.mark = e.target.value;
      _renderList(document.getElementById('wb-list'));
    });
    document.getElementById('wb-filter-delayed').addEventListener('change', function(e) {
      _filter.delayed = e.target.value;
      _renderList(document.getElementById('wb-list'));
    });
    document.getElementById('wb-due-practice-btn').addEventListener('click', function() {
      _launchRedoPractice(dueList, '待复测');
    });
    document.getElementById('wb-delayed-practice-btn').addEventListener('click', function() {
      _launchRedoPractice(delayedList, '7/30 天延迟复测');
    });
    document.getElementById('wb-add-btn').addEventListener('click', function() { _openAddModal(); });
    document.getElementById('wb-ocr-btn').addEventListener('click', function() {
      // 优先尝试摄像头拍照，不支持则直接触发文件选择
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        _openCameraModal();
      } else {
        document.getElementById('wb-ocr-input').click();
      }
    });
    document.getElementById('wb-ocr-input').addEventListener('change', function(e) {
      var file = e.target.files && e.target.files[0];
      if (!file) return;
      _ocrRecognize(file);
      e.target.value = '';
    });
  }

  /* ============== Issue #178：按错因统计 + 定向练习 ============== */

  /** 同一错因桶下的错题（未掌握，按到期时间升序） */
  function _listByReasonBucket(bucket) {
    return _currentList.filter(function(q) {
      return q && !_isGraduated(q) && _reasonBucket(q.error_reason) === bucket;
    }).sort(function(a, b) { return _wrongDue(a) - _wrongDue(b); });
  }

  function _renderReasonStats(container) {
    if (!container) return;
    var counts = {};
    var legacy = {};
    var total = 0;
    _currentList.forEach(function(q) {
      // 统计口径：仅未掌握错题（已掌握已毕业，不再计入当前错因分布）
      if (!q || _isGraduated(q)) return;
      total++;
      var bucket = _reasonBucket(q.error_reason);
      counts[bucket] = (counts[bucket] || 0) + 1;
      if (bucket === UNCLASSIFIED_REASON) {
        var raw = String(q.error_reason == null ? '' : q.error_reason).trim() || '未填写';
        legacy[raw] = (legacy[raw] || 0) + 1;
      }
    });

    var buckets = Object.keys(counts).sort(function(a, b) { return counts[b] - counts[a]; });
    var rows = buckets.map(function(bucket, idx) {
      var count = counts[bucket];
      var pct = total > 0 ? Math.round(count / total * 100) : 0;
      var color = REASON_CHART_COLORS[idx % REASON_CHART_COLORS.length];
      var legacyText = '';
      if (bucket === UNCLASSIFIED_REASON) {
        var rawList = Object.keys(legacy).map(function(raw) {
          return _esc(raw) + '×' + legacy[raw];
        });
        if (rawList.length > 0) legacyText = '历史自由文本：' + rawList.join('、');
      }
      return '<div class="wb-reason-row">' +
        '<div class="wb-reason-head">' +
          '<span class="wb-reason-name">' + _esc(bucket) + '</span>' +
          '<span class="wb-reason-count">' + count + ' 题 · ' + pct + '%</span>' +
        '</div>' +
        '<div class="wb-reason-bar"><div class="wb-reason-fill" style="width:' + pct + '%;background:' + color + ';"></div></div>' +
        (legacyText ? '<div class="wb-reason-legacy">' + legacyText + '</div>' : '') +
        '<div class="wb-reason-actions">' +
          '<button class="wb-btn wb-btn--secondary wb-btn--sm wb-reason-practice-btn" data-reason="' + _escAttr(bucket) + '">定向练习（' + count + '）</button>' +
        '</div>' +
      '</div>';
    }).join('');

    container.innerHTML = '<div class="wb-reason-stats">' +
      '<div class="wb-reason-title">按错因统计 <span class="wb-reason-sub">（未掌握错题 ' + total + ' 道）</span></div>' +
      (total > 0 ? rows : '<div class="wb-meta">暂无错题数据，无法统计错因分布。</div>') +
    '</div>';

    container.querySelectorAll('.wb-reason-practice-btn').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var bucket = btn.getAttribute('data-reason') || '';
        _launchRedoPractice(_listByReasonBucket(bucket), bucket);
      });
    });
  }

  /* ============== 错题重练入口（复用练习页既有重练机制） ============== */

  /** 从错题构造可练题目：仅使用原始完整题目，缺失时交给重练流程的最小题干兜底 */
  function _buildPracticeQuestion(q) {
    var fq = q && q.fullQuestion;
    if (!fq || typeof fq !== 'object') return null;
    if (!fq.question && !fq.stem) return null;
    try { return JSON.parse(JSON.stringify(fq)); } catch (e) { return null; }
  }

  /**
   * 进入错题重练：
   *  1) 与 practice-redo / analytic 相同的入口——sessionStorage + /practice（单题必达）；
   *  2) 该组存在多道带完整题干的错题时，在练习页复用同一套题目集合机制
   *     （window.startRedoSession）升级为多题连刷，失败则保留单题会话。
   */
  function _launchRedoPractice(items, label) {
    var list = (items || []).filter(function(q) { return !!q; });
    if (list.length === 0) {
      showToast('该分组下暂无可练习的错题');
      return;
    }
    try { sessionStorage.setItem('tatabox_redo_question', JSON.stringify(list[0])); } catch (e) {}

    var set = [];
    for (var i = 0; i < list.length; i++) {
      var q = _buildPracticeQuestion(list[i]);
      if (q) set.push(q);
    }
    if (set.length > 1) _upgradeRedoSession(set);

    if (typeof navigateTo === 'function') {
      navigateTo('/practice');
    } else {
      window.location.hash = '#/practice';
    }
    showToast('已进入「' + label + '」练习（' + list.length + ' 题）');
  }

  function _upgradeRedoSession(set) {
    var tries = 0;
    var timer = setInterval(function() {
      tries++;
      var ready = false;
      try {
        ready = typeof window.startRedoSession === 'function' &&
          typeof window.renderQuiz === 'function' &&
          !!document.getElementById('practice-root');
      } catch (e) {
        ready = false;
      }
      if (ready) {
        clearInterval(timer);
        try { window.startRedoSession(set); } catch (e) { /* 保留单题兜底会话 */ }
      } else if (tries >= 40) {
        clearInterval(timer);
      }
    }, 150);
  }

  /* ============== Issue #179：复测记录 / 已掌握 ============== */

  function _recordReview(id, correct) {
    if (typeof window.updateWrongQuestionFSRS !== 'function') {
      showToast('复测记录功能未就绪，请刷新页面重试');
      return;
    }
    var res = window.updateWrongQuestionFSRS(id, correct, { threshold: GRADUATE_CORRECT_STREAK });
    if (!res || !res.ok) {
      showToast('记录失败：' + errText(res && res.error));
      return;
    }
    if (res.graduated) {
      showToast('连续答对 ' + GRADUATE_CORRECT_STREAK + ' 次，已标记为「已掌握」');
    } else if (correct) {
      showToast('已记录答对（连对 ' + res.streak + ' 次），' + _formatNextReview(res.fsrs && res.fsrs.due));
    } else {
      showToast('已记录答错，已重新排入待复测');
    }
    _refreshList();
  }

  function _setGraduated(id, graduated) {
    if (typeof window.setWrongQuestionGraduated !== 'function') {
      showToast('操作失败：存储模块未就绪');
      return;
    }
    var ok = window.setWrongQuestionGraduated(id, graduated);
    if (!ok) {
      showToast('操作失败：未找到该错题');
      return;
    }
    showToast(graduated ? '已标记为已掌握' : '已取消已掌握，回到待复测队列');
    _refreshList();
  }

  /** 列表 / 统计 / 工具栏就地刷新（保存与复测后即时生效） */
  async function _refreshList() {
    _currentList = await _loadList();
    var toolbar = document.getElementById('wb-toolbar');
    if (toolbar) _renderToolbar(toolbar);
    var statsHost = document.getElementById('wb-reason-stats');
    if (statsHost) _renderReasonStats(statsHost);
    var listHost = document.getElementById('wb-list');
    if (listHost) _renderList(listHost);
  }

  /** 更新错题：本地错题表（storage.js）写回 + 云端 updateWrongQuestion 尽力而为 */
  async function _applyWrongUpdates(id, updates) {
    var localOk = false;
    if (typeof window.updateWrongQuestionLocal === 'function') {
      try { localOk = window.updateWrongQuestionLocal(id, updates); } catch (e) { localOk = false; }
    }
    var cloudRes = { ok: true };
    if (typeof window.updateWrongQuestion === 'function') {
      try {
        cloudRes = await window.updateWrongQuestion(id, updates);
      } catch (e) {
        cloudRes = { ok: false, error: e };
      }
    }
    if (localOk) return { ok: true };
    if (cloudRes && cloudRes.ok) return { ok: true };
    return { ok: false, error: (cloudRes && cloudRes.error) || '未找到该错题' };
  }

  /* ============== 摄像头拍照模态 ============== */

  function _openCameraModal() {
    _releaseWbModal();
    // 移除已有模态
    var old = document.getElementById('wb-camera-modal');
    if (old) old.remove();

    var overlay = document.createElement('div');
    overlay.id = 'wb-camera-modal';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', '拍照识别错题');
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.85);z-index:10020;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:20px;';
    overlay.innerHTML =
      '<div style="width:100%;max-width:560px;background:var(--color-surface);border-radius:12px;overflow:hidden;">' +
        '<div style="padding:14px 18px;border-bottom:1px solid var(--border-light,#ece8e1);display:flex;justify-content:space-between;align-items:center;">' +
          '<strong style="color:var(--color-deep,#1a3a2a);">拍照识别错题</strong>' +
          '<button id="wb-cam-close" style="background:none;border:none;font-size:22px;cursor:pointer;color:var(--text-muted,#8a8a8a);">×</button>' +
        '</div>' +
        '<div style="padding:16px;">' +
          '<div id="wb-cam-preview" style="width:100%;background:#000;border-radius:8px;min-height:200px;display:flex;align-items:center;justify-content:center;color:#fff;font-size:0.86rem;">正在启动摄像头...</div>' +
          '<video id="wb-cam-video" autoplay playsinline style="width:100%;border-radius:8px;display:none;"></video>' +
          '<canvas id="wb-cam-canvas" style="display:none;"></canvas>' +
          '<img id="wb-cam-shot" style="width:100%;border-radius:8px;display:none;" />' +
          '<div style="display:flex;gap:8px;margin-top:12px;justify-content:center;">' +
            '<button id="wb-cam-capture" class="wb-btn" style="background:var(--color-sage,#5a7d5c);color:var(--color-text-inverse);">拍照</button>' +
            '<button id="wb-cam-retake" class="wb-btn" style="display:none;">重拍</button>' +
            '<button id="wb-cam-confirm" class="wb-btn" style="background:var(--color-warm,#c4956a);color:var(--color-text-inverse);display:none;">识别</button>' +
            '<button id="wb-cam-upload" class="wb-btn">从相册选择</button>' +
          '</div>' +
          '<p style="font-size:0.76rem;color:var(--text-muted,#8a8a8a);text-align:center;margin-top:8px;">提示：拍摄清晰、光线充足的题目图片，识别效果更好</p>' +
        '</div>' +
      '</div>';
    document.body.appendChild(overlay);

    // 焦点陷阱：ESC 关闭、初始聚焦到关闭按钮
    if (window.BioQuestA11y && typeof window.BioQuestA11y.trapFocus === 'function') {
      _wbFocusTrap = window.BioQuestA11y.trapFocus(overlay, {
        onEscape: closeCamera,
        initialFocus: overlay.querySelector('#wb-cam-close')
      });
    }

    var video = document.getElementById('wb-cam-video');
    var canvas = document.getElementById('wb-cam-canvas');
    var shotImg = document.getElementById('wb-cam-shot');
    var preview = document.getElementById('wb-cam-preview');
    var captureBtn = document.getElementById('wb-cam-capture');
    var retakeBtn = document.getElementById('wb-cam-retake');
    var confirmBtn = document.getElementById('wb-cam-confirm');
    var uploadBtn = document.getElementById('wb-cam-upload');
    var closeBtn = document.getElementById('wb-cam-close');
    var stream = null;
    var capturedBlob = null;

    // 启动摄像头
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then(function(s) {
      stream = s;
      video.srcObject = s;
      video.style.display = 'block';
      preview.style.display = 'none';
    }).catch(function(err) {
      preview.textContent = '摄像头启动失败：' + errText(err) + '，请点"从相册选择"';
    });

    function closeCamera() {
      _releaseWbModal();
      if (stream) { stream.getTracks().forEach(function(t) { t.stop(); }); }
      overlay.remove();
    }
    closeBtn.addEventListener('click', closeCamera);
    overlay.addEventListener('click', function(e) { if (e.target === overlay) closeCamera(); });

    captureBtn.addEventListener('click', function() {
      if (!video.videoWidth) return;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      canvas.getContext('2d').drawImage(video, 0, 0);
      var dataUrl = canvas.toDataURL('image/jpeg', 0.9);
      shotImg.src = dataUrl;
      shotImg.style.display = 'block';
      video.style.display = 'none';
      captureBtn.style.display = 'none';
      retakeBtn.style.display = 'inline-block';
      confirmBtn.style.display = 'inline-block';
      // 转 Blob
      canvas.toBlob(function(blob) { capturedBlob = blob; }, 'image/jpeg', 0.9);
    });

    retakeBtn.addEventListener('click', function() {
      shotImg.style.display = 'none';
      video.style.display = 'block';
      captureBtn.style.display = 'inline-block';
      retakeBtn.style.display = 'none';
      confirmBtn.style.display = 'none';
      capturedBlob = null;
    });

    confirmBtn.addEventListener('click', function() {
      if (!capturedBlob) return;
      closeCamera();
      _ocrRecognize(capturedBlob);
    });

    uploadBtn.addEventListener('click', function() {
      closeCamera();
      setTimeout(function() { document.getElementById('wb-ocr-input').click(); }, 100);
    });
  }

  /* ============== OCR 识别（多模态视觉模型优先 + Tesseract.js 兜底） ============== */
  var _tesseractLoaded = false;
  function _loadTesseract(callback) {
    if (_tesseractLoaded && typeof window.Tesseract !== 'undefined') {
      callback(null); return;
    }
    showToast('正在加载 OCR 引擎（首次约 2-5 秒）...');
    var s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
    s.onload = function() { _tesseractLoaded = true; callback(null); };
    s.onerror = function() { callback(new Error('OCR 引擎加载失败，请检查网络')); };
    document.head.appendChild(s);
  }

  // 图像预处理：灰度化 + 对比度增强 + 锐化，提升 Tesseract 识别率
  function _preprocessImage(dataUrl, callback) {
    var img = new Image();
    img.onload = function() {
      // 放大 2 倍便于识别小字
      var scale = 2;
      var w = img.width * scale, h = img.height * scale;
      var canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      var ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      var imgData = ctx.getImageData(0, 0, w, h);
      var d = imgData.data;
      // 1) 灰度化
      for (var i = 0; i < d.length; i += 4) {
        var gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        d[i] = d[i + 1] = d[i + 2] = gray;
      }
      // 2) 对比度增强（线性拉伸）
      var minV = 255, maxV = 0;
      for (var j = 0; j < d.length; j += 4) {
        if (d[j] < minV) minV = d[j];
        if (d[j] > maxV) maxV = d[j];
      }
      var range = Math.max(1, maxV - minV);
      for (var k = 0; k < d.length; k += 4) {
        var v = ((d[k] - minV) / range) * 255;
        d[k] = d[k + 1] = d[k + 2] = v;
      }
      // 3) 自适应阈值二值化（简化版：以 128 为界）
      for (var m = 0; m < d.length; m += 4) {
        var bv = d[m] > 140 ? 255 : 0;
        d[m] = d[m + 1] = d[m + 2] = bv;
      }
      ctx.putImageData(imgData, 0, 0);
      callback(canvas.toDataURL('image/png'));
    };
    img.onerror = function() { callback(dataUrl); };
    img.src = dataUrl;
  }

  // OCR 后处理：常见错字修正 + 多余空白清理
  function _postprocessOcrText(text) {
    if (!text) return '';
    // 常见 OCR 错字字典（中文生物题常见）
    var corrections = [
      [/[，,\s]+$/gm, ''],          // 行末多余标点
      [/[\u3000]+/g, ' '],          // 全角空格转半角
      [/\n{3,}/g, '\n\n'],          // 多余换行
      [/=\s*\n\s*=/g, '=='],        // 等号被断行
      [/\(\s+/g, '('],              // 括号内多余空格
      [/\s+\)/g, ')'],
      [/\s+\,/g, ','],              // 逗号前空格
      [/\s+\./g, '.'],              // 句号前空格
      [/\s+，/g, '，'],              // 中文逗号前空格
      [/\s+。/g, '。']               // 中文句号前空格
    ];
    for (var i = 0; i < corrections.length; i++) {
      text = text.replace(corrections[i][0], corrections[i][1]);
    }
    return text.trim();
  }

  function _ocrRecognize(file) {
    _openAddModal(); // 先打开添加窗

    // 在弹窗顶部插入图片预览 + 进度条
    var modal = document.querySelector('.wb-modal-content') || document.querySelector('.wb-modal');
    var previewWrap = document.createElement('div');
    previewWrap.id = 'wb-ocr-preview';
    previewWrap.style.cssText = 'margin-bottom:12px;padding:8px;background:rgba(90,125,92,0.06);border-radius:8px;';
    var imgEl = document.createElement('img');
    imgEl.style.cssText = 'width:100%;max-height:160px;object-fit:contain;border-radius:8px;';
    var progressEl = document.createElement('div');
    progressEl.style.cssText = 'margin-top:6px;height:4px;background:rgba(0,0,0,0.08);border-radius:2px;overflow:hidden;';
    var progressFill = document.createElement('div');
    progressFill.style.cssText = 'width:0;height:100%;background:var(--color-sage,#5a7d5c);transition:width .3s;';
    var statusEl = document.createElement('div');
    statusEl.style.cssText = 'margin-top:4px;font-size:0.76rem;color:var(--text-muted,#8a8a8a);';
    statusEl.textContent = '准备识别...';
    progressEl.appendChild(progressFill);

    // 手写开关 + 可选云端识别 key（OCR.space 免费 API）
    var optRow = document.createElement('div');
    optRow.style.cssText = 'display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:8px;font-size:0.76rem;';
    var lblHand = document.createElement('label');
    lblHand.style.cssText = 'display:inline-flex;align-items:center;gap:4px;cursor:pointer;color:var(--text-secondary,#5a6b5e);';
    lblHand.innerHTML = '<input type="checkbox" id="wb-ocr-handwriting" style="width:auto;"> 手写内容（识别手写笔记更稳）';
    var keyDetails = document.createElement('details');
    keyDetails.style.cssText = 'margin-left:auto;';
    keyDetails.innerHTML =
      '<summary style="cursor:pointer;color:var(--text-muted,#8a8a8a);user-select:none;">云端识别（免费，可选）</summary>' +
      '<div style="display:flex;gap:6px;margin-top:6px;align-items:center;">' +
        '<input id="wb-ocrspace-key" type="password" placeholder="OCR.space 免费 API Key" style="flex:1;min-width:160px;padding:5px 8px;font-size:0.76rem;border:1px solid rgba(0,0,0,0.12);border-radius:8px;">' +
      '</div>' +
      '<div style="font-size:0.7rem;color:var(--text-muted,#8a8a8a);margin-top:4px;">前往 ocr.space/ocrapi 免费申请（25k 次/月），key 保存在本机，识别效果显著提升。</div>';
    optRow.appendChild(lblHand);
    optRow.appendChild(keyDetails);

    previewWrap.appendChild(imgEl);
    previewWrap.appendChild(optRow);
    previewWrap.appendChild(progressEl);
    previewWrap.appendChild(statusEl);
    if (modal) modal.insertBefore(previewWrap, modal.firstChild);

    // 回填已保存的 OCR.space key，本地监听保存
    var ocrspaceKeyInput = document.getElementById('wb-ocrspace-key');
    if (ocrspaceKeyInput) {
      try { ocrspaceKeyInput.value = localStorage.getItem('tatabox_ocrspace_key') || ''; } catch (e) {}
      ocrspaceKeyInput.addEventListener('input', function () {
        try { localStorage.setItem('tatabox_ocrspace_key', ocrspaceKeyInput.value.trim()); } catch (e) {}
      });
    }

    var qEl = document.getElementById('wb-input-question');
    if (qEl) qEl.value = '';

    var reader = new FileReader();
    reader.onload = function(ev) {
      var imgData = ev.target.result;
      imgEl.src = imgData;
      imgEl.onload = function() { statusEl.textContent = '识别中...'; };

      var COLOR_SUCCESS = 'var(--color-sage,#3a6b4a)';
      var COLOR_WARN    = 'var(--color-amber,#c4956a)';
      var COLOR_ERROR   = 'var(--color-error,#c0553a)';

      var setStatus = function (txt, color) {
        statusEl.textContent = txt;
        statusEl.style.color = color || '';
      };
      var setProgress = function (p) { progressFill.style.width = p + '%'; };

      // =====【新路径】OcrEngine 统一多引擎降级：Vision → Tesseract → OCRad；
      // 勾选"手写内容"后走手写优化链（保留灰度预处理 + 可选 OCR.space 云端手写 API）
      if (window.OcrEngine && typeof window.OcrEngine.recognize === 'function') {
        var handCheckbox = document.getElementById('wb-ocr-handwriting');
        var ocrspaceKeyEl = document.getElementById('wb-ocrspace-key');
        var ocrOpts = { minTextLength: 3, handwriting: !!(handCheckbox && handCheckbox.checked) };
        if (ocrspaceKeyEl && ocrspaceKeyEl.value && ocrspaceKeyEl.value.trim()) {
          ocrOpts.ocrspaceApiKey = ocrspaceKeyEl.value.trim();
        }
        window.OcrEngine.recognize(imgData, ocrOpts, {
          setText: function (t, kind) {
            var c = '';
            if (kind === 'success') c = COLOR_SUCCESS;
            else if (kind === 'warn') c = COLOR_WARN;
            else if (kind === 'error') c = COLOR_ERROR;
            setStatus(t, c);
            if (kind === 'success' || kind === 'error') {
              // 只在"完成/最终失败"弹 toast，中间进度不刷屏
              showToast(t.replace(/^\[L\d\/\d\]\s*(✓|✗)?\s*/, ''));
            }
          },
          setProgress: setProgress
        }, function (result) {
          if (result && result.text) {
            if (qEl) qEl.value = result.text;
            try { sessionStorage.setItem('tatabox_ocr_last_engine', result.engine || ''); } catch (e) {}
            return;
          }
          // OcrEngine 全失败 → 最终再兜底一次 _runTesseractOcr
          console.warn('[wrongbook] OcrEngine 多级未命中，最后兜底原生 Tesseract');
          setStatus('多级引擎未识别，最终兜底识别中...', COLOR_WARN);
          _runTesseractOcr(imgData, imgEl, progressFill, statusEl, qEl);
        });
        return;
      }

      console.warn('[wrongbook] OcrEngine 未就绪，走旧版 Vision+Tesseract 双级逻辑');
      if (window.AiClient && typeof window.AiClient.visionRecognize === 'function' &&
          (typeof window.AiClient.hasVisionSupport !== 'function' || window.AiClient.hasVisionSupport())) {
        progressFill.style.width = '30%';
        statusEl.textContent = '使用视觉模型识别中（准确率最高）...';
        showToast('使用 AI 视觉模型识别中...');

        window.AiClient.visionRecognize({
          image: imgData,
          onDone: function(text) {
            text = (text || '').trim();
            if (qEl) qEl.value = text || '';
            progressFill.style.width = '100%';
            statusEl.textContent = text ? '✓ AI 视觉识别完成，请校对后保存' : '✗ 未识别到文本，正在回退到本地 OCR...';
            statusEl.style.color = text ? COLOR_SUCCESS : COLOR_WARN;
            if (text) {
              showToast('AI 视觉识别完成，请校对后保存');
              return;
            }
            _runTesseractOcr(imgData, imgEl, progressFill, statusEl, qEl);
          },
          onError: function(err) {
            console.warn('[wrongbook] 视觉 OCR 失败，回退到 Tesseract:', err && err.message);
            setStatus('视觉 OCR 失败，正在回退到本地引擎...', COLOR_WARN);
            _runTesseractOcr(imgData, imgEl, progressFill, statusEl, qEl);
          }
        }).catch(function(err) {
          console.warn('[wrongbook] 视觉 OCR 异常，回退到 Tesseract:', err);
          _runTesseractOcr(imgData, imgEl, progressFill, statusEl, qEl);
        });
      } else {
        showToast('未配置 AI API Key，使用本地 OCR（建议在「我的 → 设置」配置 API Key 以获得更好效果）');
        _runTesseractOcr(imgData, imgEl, progressFill, statusEl, qEl);
      }
    };
    reader.readAsDataURL(file);
  }

  // Tesseract OCR（带图像预处理 + PSM 调优 + 后处理）
  function _runTesseractOcr(imgData, imgEl, progressFill, statusEl, qEl) {
    _loadTesseract(function(err) {
      if (err) {
        statusEl.textContent = '✗ ' + err.message;
        statusEl.style.color = 'var(--color-error,#c0553a)';
        showToast(err.message);
        return;
      }
      statusEl.textContent = '图像预处理中...';
      progressFill.style.width = '10%';

      _preprocessImage(imgData, function(processedData) {
        imgEl.src = processedData;
        statusEl.textContent = '本地 OCR 识别中... 0%';
        showToast('本地 OCR 识别中，请稍候...');

        // PSM 6（假设为单一统一文本块）对题目这类文本效果最好
        // 若识别失败再尝试 PSM 3（全自动，默认）
        var tryRecognize = function(psm, fallback) {
          window.Tesseract.recognize(processedData, 'chi_sim+eng', {
            tessedit_pageseg_mode: psm,
            logger: function(m) {
              if (m.status === 'recognizing text') {
                var pct = Math.round(m.progress * 100);
                progressFill.style.width = (10 + pct * 0.85) + '%';
                statusEl.textContent = '本地 OCR 识别中... ' + pct + '% (PSM ' + psm + ')';
              } else if (m.status) {
                statusEl.textContent = m.status + '...';
              }
            }
          }).then(function(result) {
            var text = (result && result.data && result.data.text) || '';
            text = _postprocessOcrText(text);
            // PSM 6 结果太短或为空，尝试 PSM 3
            if (text.length < 5 && fallback) {
              statusEl.textContent = '尝试另一种识别模式...';
              tryRecognize(3, false);
              return;
            }
            if (qEl) qEl.value = text || '';
            progressFill.style.width = '100%';
            statusEl.textContent = text ? '✓ 本地识别完成，请校对后保存' : '✗ 未识别到文本，请手动输入';
            statusEl.style.color = text ? 'var(--color-sage,#3a6b4a)' : 'var(--color-error,#c0553a)';
            showToast(text ? '识别完成，请校对后保存' : '未识别到文本，请手动输入');
          }).catch(function(e) {
            if (fallback) {
              statusEl.textContent = '识别失败，重试中...';
              tryRecognize(3, false);
              return;
            }
            statusEl.textContent = '✗ OCR 失败：' + errText(e);
            statusEl.style.color = 'var(--color-error,#c0553a)';
            showToast('OCR 失败：' + errText(e));
          });
        };
        tryRecognize(6, true);
      });
    });
  }

  function _closeModal() {
    _releaseWbModal();
    var overlay = document.getElementById('wb-modal-overlay');
    if (overlay) overlay.remove();
  }

  function _openAddModal() {
    _closeModal();
    var overlay = document.createElement('div');
    overlay.id = 'wb-modal-overlay';
    overlay.className = 'wb-modal-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', '添加错题');
    overlay.innerHTML = '<div class="wb-modal">' +
      '<h3>添加错题</h3>' +
      '<div class="wb-form-group"><label>题目内容</label><textarea id="wb-input-question" placeholder="粘贴或输入题目"></textarea></div>' +
      '<div class="wb-form-group"><label>你的答案</label><input type="text" id="wb-input-user-answer" placeholder=""></div>' +
      '<div class="wb-form-group"><label>正确答案</label><input type="text" id="wb-input-correct-answer" placeholder=""></div>' +
      '<div class="wb-form-group"><label>学科细分</label><input type="text" id="wb-input-subject" placeholder="如：细胞生物学"></div>' +
      '<div class="wb-form-group"><label>核心概念</label><input type="text" id="wb-input-concept" placeholder="如：光合作用"></div>' +
      '<div class="wb-form-group"><label>难度</label><select id="wb-input-difficulty"><option value="easy">基础</option><option value="medium" selected>进阶</option><option value="hard">挑战</option></select></div>' +
      '<div class="wb-actions">' +
        '<button class="wb-btn" id="wb-save-btn">保存</button>' +
        '<button class="wb-btn wb-btn--secondary" id="wb-cancel-btn">取消</button>' +
      '</div>' +
    '</div>';
    document.body.appendChild(overlay);

    // 焦点陷阱：ESC 关闭、初始聚焦到题目输入
    if (window.BioQuestA11y && typeof window.BioQuestA11y.trapFocus === 'function') {
      _wbFocusTrap = window.BioQuestA11y.trapFocus(overlay, {
        onEscape: _closeModal,
        initialFocus: overlay.querySelector('#wb-input-question')
      });
    }

    document.getElementById('wb-cancel-btn').addEventListener('click', _closeModal);
    document.getElementById('wb-save-btn').addEventListener('click', async function() {
      var question = {
        question_text: document.getElementById('wb-input-question').value.trim(),
        user_answer: document.getElementById('wb-input-user-answer').value.trim(),
        correct_answer: document.getElementById('wb-input-correct-answer').value.trim(),
        subject: document.getElementById('wb-input-subject').value.trim(),
        concept: document.getElementById('wb-input-concept').value.trim(),
        difficulty: document.getElementById('wb-input-difficulty').value,
        source: 'manual'
      };
      if (!question.question_text) { showToast('请输入题目内容'); return; }
      var res = await window.addWrongQuestion(question);
      if (!res.ok) { showToast('保存失败：' + errText(res.error)); return; }
      showToast('已保存');
      _closeModal();
      await initWrongbook();
    });
  }

  function _openDetail(id) {
    var q = _currentList.find(function(x) { return x.id === id; });
    if (!q) return;
    _currentDetail = q;
    _closeModal();
    var overlay = document.createElement('div');
    overlay.id = 'wb-modal-overlay';
    overlay.className = 'wb-modal-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', '错题详情');
    var reasonRaw = String(q.error_reason == null ? '' : q.error_reason).trim();
    var isEnumReason = ERROR_REASONS.indexOf(reasonRaw) >= 0;
    // 历史自由文本 → 选中「自定义…」并把原值填进文本框（不丢原始值）
    var reasonSelectValue = !reasonRaw ? '' : (isEnumReason ? reasonRaw : CUSTOM_REASON_VALUE);
    var reasonCustomValue = (!reasonRaw || isEnumReason) ? '' : reasonRaw;
    var reasonOptions = '<option value="">未选择</option>' +
      ERROR_REASONS.map(function(r) {
        return '<option value="' + _escAttr(r) + '"' + (reasonSelectValue === r ? ' selected' : '') + '>' + _esc(r) + '</option>';
      }).join('') +
      '<option value="' + CUSTOM_REASON_VALUE + '"' + (reasonSelectValue === CUSTOM_REASON_VALUE ? ' selected' : '') + '>自定义…</option>';

    overlay.innerHTML = '<div class="wb-modal">' +
      '<h3>错题详情</h3>' +
      '<div class="wb-form-group"><label>题目内容</label><textarea id="wb-edit-question">' + _esc(q.question_text) + '</textarea></div>' +
      '<div class="wb-form-group"><label>你的答案</label><input type="text" id="wb-edit-user-answer" value="' + _escAttr(q.user_answer) + '"></div>' +
      '<div class="wb-form-group"><label>正确答案</label><input type="text" id="wb-edit-correct-answer" value="' + _escAttr(q.correct_answer) + '"></div>' +
      '<div class="wb-form-group"><label>核心概念</label><input type="text" id="wb-edit-concept" value="' + _escAttr(q.concept) + '"></div>' +
      '<div class="wb-form-group"><label for="wb-edit-error-reason">错误原因</label>' +
        '<select id="wb-edit-error-reason">' + reasonOptions + '</select>' +
        '<input type="text" id="wb-edit-error-reason-custom" value="' + _escAttr(reasonCustomValue) + '" placeholder="自定义错因，选择「自定义…」时生效" style="margin-top:8px;' + (reasonSelectValue === CUSTOM_REASON_VALUE ? '' : 'display:none;') + '">' +
        '<div class="wb-modal-hint">历史自由文本会保留显示；选择枚举项保存后按标准错因统计。</div>' +
      '</div>' +
      '<div class="wb-form-group"><label>教材章节</label><input type="text" id="wb-edit-chapter" value="' + _escAttr(q.textbook_chapter) + '"></div>' +
      '<div class="wb-form-group"><label>解析</label><textarea id="wb-edit-analysis">' + _esc(q.analysis) + '</textarea></div>' +
      '<div class="wb-actions">' +
        '<button class="wb-btn" id="wb-update-btn">更新</button>' +
        '<button class="wb-btn wb-btn--secondary" id="wb-cancel-btn">关闭</button>' +
      '</div>' +
    '</div>';
    document.body.appendChild(overlay);

    // 错因下拉：选「自定义…」时展开文本框
    var reasonSelect = document.getElementById('wb-edit-error-reason');
    var reasonCustomInput = document.getElementById('wb-edit-error-reason-custom');
    reasonSelect.addEventListener('change', function() {
      var custom = reasonSelect.value === CUSTOM_REASON_VALUE;
      reasonCustomInput.style.display = custom ? '' : 'none';
      if (custom) reasonCustomInput.focus();
    });

    // 焦点陷阱：ESC 关闭、初始聚焦到题目输入
    if (window.BioQuestA11y && typeof window.BioQuestA11y.trapFocus === 'function') {
      _wbFocusTrap = window.BioQuestA11y.trapFocus(overlay, {
        onEscape: _closeModal,
        initialFocus: overlay.querySelector('#wb-edit-question')
      });
    }

    document.getElementById('wb-cancel-btn').addEventListener('click', _closeModal);
    document.getElementById('wb-update-btn').addEventListener('click', async function() {
      // 结构化错因为空时回退到原始值（避免编辑其它字段时把错因清空）
      var reasonValue = reasonSelect.value === CUSTOM_REASON_VALUE
        ? reasonCustomInput.value.trim()
        : reasonSelect.value;
      if (!reasonValue) reasonValue = reasonRaw;
      var updates = {
        question_text: document.getElementById('wb-edit-question').value.trim(),
        user_answer: document.getElementById('wb-edit-user-answer').value.trim(),
        correct_answer: document.getElementById('wb-edit-correct-answer').value.trim(),
        concept: document.getElementById('wb-edit-concept').value.trim(),
        error_reason: reasonValue,
        textbook_chapter: document.getElementById('wb-edit-chapter').value.trim(),
        analysis: document.getElementById('wb-edit-analysis').value.trim()
      };
      var res = await _applyWrongUpdates(id, updates);
      if (!res.ok) { showToast('更新失败：' + errText(res.error)); return; }
      showToast('已更新');
      _closeModal();
      await _refreshList();
    });
  }

  async function _openAnalyze(id) {
    var q = _currentList.find(function(x) { return x.id === id; });
    if (!q) return;
    _closeModal();
    var overlay = document.createElement('div');
    overlay.id = 'wb-modal-overlay';
    overlay.className = 'wb-modal-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'AI 错题分析');
    overlay.innerHTML = '<div class="wb-modal">' +
      '<h3>AI 错题分析</h3>' +
      '<p class="bq-text-muted">正在分析中，请稍候...</p>' +
    '</div>';
    document.body.appendChild(overlay);

    // 焦点陷阱：ESC 关闭、初始聚焦到标题（内容后续会替换，动态可聚焦元素仍会被陷阱捕获）
    if (window.BioQuestA11y && typeof window.BioQuestA11y.trapFocus === 'function') {
      _wbFocusTrap = window.BioQuestA11y.trapFocus(overlay, {
        onEscape: _closeModal,
        initialFocus: overlay.querySelector('h3')
      });
    }

    var res = await window.analyzeWrongQuestionWithAI(q.question_text, q.user_answer, q.correct_answer);
    if (!res.ok) {
      overlay.querySelector('.wb-modal').innerHTML = '<h3>AI 分析失败</h3><p>' + errText(res.error) + '</p><button class="wb-btn wb-btn--secondary" data-on=\'["closeWrongbookModal"]\'>关闭</button>';
      return;
    }

    var a = res.analysis;
    overlay.querySelector('.wb-modal').innerHTML =
      '<h3>AI 错题分析</h3>' +
      '<div class="wb-analysis-box">' +
        '<p><strong>核心概念：</strong>' + (a.concept || '-') + '</p>' +
        '<p><strong>教材章节：</strong>' + (a.textbook_chapter || '-') + '</p>' +
        '<p><strong>错误原因：</strong>' + (a.error_reason || '-') + '</p>' +
        '<p><strong>解析：</strong>' + (a.analysis || '-') + '</p>' +
      '</div>' +
      '<div class="wb-form-group"><label>相关概念（用逗号分隔）</label><input type="text" id="wb-ai-nodes" value="' + (a.knowledge_graph_nodes ? a.knowledge_graph_nodes.join(', ') : '') + '"></div>' +
      '<div class="wb-actions">' +
        '<button class="wb-btn" id="wb-ai-save-btn">保存分析结果</button>' +
        '<button class="wb-btn wb-btn--secondary" id="wb-ai-related-btn">推送相关练习</button>' +
        '<button class="wb-btn wb-btn--secondary" id="wb-cancel-btn">关闭</button>' +
      '</div>' +
      '<div class="wb-related-list" id="wb-related-list"></div>';

    document.getElementById('wb-cancel-btn').addEventListener('click', _closeModal);
    document.getElementById('wb-ai-save-btn').addEventListener('click', async function() {
      var updates = {
        concept: a.concept || q.concept,
        error_reason: a.error_reason || q.error_reason,
        textbook_chapter: a.textbook_chapter || q.textbook_chapter,
        analysis: a.analysis || q.analysis,
        knowledge_graph_nodes: document.getElementById('wb-ai-nodes').value.split(',').map(function(s){return s.trim();}).filter(function(s){return s;})
      };
      var r = await window.updateWrongQuestion(id, updates);
      if (!r.ok) { showToast('保存失败：' + errText(r.error)); return; }
      showToast('已保存');
      _closeModal();
      await initWrongbook();
    });
    document.getElementById('wb-ai-related-btn').addEventListener('click', async function() {
      var nodes = document.getElementById('wb-ai-nodes').value.split(',').map(function(s){return s.trim();}).filter(function(s){return s;});
      var list = document.getElementById('wb-related-list');
      list.innerHTML = '<p class="bq-text-muted">正在查找相关练习...</p>';
      var related = await window.getRelatedPracticeQuestions(nodes, 5);
      if (!related || related.length === 0) {
        list.innerHTML = '<p class="bq-text-muted">未找到相关练习题。</p>';
        return;
      }
      list.innerHTML = '<h4 style="margin-bottom:8px;">相关练习</h4>' + related.map(function(rq) {
        return '<div class="wb-related-item" data-qid="' + (rq.id || '') + '">' +
          '<strong>' + (rq.concept || rq.subject || '练习') + '</strong>' +
          '<p style="margin:4px 0 0;color:var(--text-secondary);font-size:0.85rem;">' + _truncate(rq.question || rq.stem, 80) + '</p>' +
        '</div>';
      }).join('');
    });
  }

  async function _deleteQuestion(id) {
    // P1-21：删除前捕获该行快照，用 showUndoToast 支持撤销恢复
    var snapshot = null;
    if (Array.isArray(_currentList)) {
      for (var i = 0; i < _currentList.length; i++) {
        if (_currentList[i] && String(_currentList[i].id) === String(id)) { snapshot = _currentList[i]; break; }
      }
    }
    function doDelete() {
      return window.deleteWrongQuestion(id).then(function (res) {
        if (!res.ok) { showToast('删除失败：' + errText(res.error)); return null; }
        return snapshot;
      });
    }
    if (typeof showConfirmDialog === 'function') {
      showConfirmDialog('!', '删除错题', '确定删除这道错题？', async function() {
        var snap = await doDelete();
        if (!snap) return;
        await initWrongbook();
        if (typeof window.showUndoToast === 'function') {
          window.showUndoToast('错题已删除', async function () {
            if (typeof window.addWrongQuestion === 'function') {
              try { await window.addWrongQuestion(snap); } catch (e) { /* 撤销失败 */ }
            }
            await initWrongbook();
            showToast('已恢复');
          });
        } else {
          showToast('已删除');
        }
      });
    } else {
      var snap = await doDelete();
      if (!snap) return;
      await initWrongbook();
      if (typeof window.showUndoToast === 'function') {
        window.showUndoToast('错题已删除', async function () {
          if (typeof window.addWrongQuestion === 'function') {
            try { await window.addWrongQuestion(snap); } catch (e) { /* 撤销失败 */ }
          }
          await initWrongbook();
          showToast('已恢复');
        });
      } else {
        showToast('已删除');
      }
    }
  }

  async function initWrongbook(target) {
    _addStyles();
    var pageTarget = target || document.getElementById('page-content');
    if (!pageTarget) return;

    // 合并错题本 + 深度复盘为同一模块（顶部 Tab 切换）
    pageTarget.innerHTML = '<div class="page-header" style="padding:24px 20px;text-align:center;">' +
      '<h1 style="margin:0;font-family:var(--font-serif,serif);color:var(--color-deep);">错题与复盘</h1>' +
      '<p style="margin:8px 0 0;color:var(--text-muted);font-size:0.9rem;">错题收录 · AI 深度分析 · 同类题针对练习</p>' +
    '</div>' +
    '<div class="wb-tabs" style="max-width:900px;margin:0 auto 16px;padding:0 20px;display:flex;gap:8px;border-bottom:1px solid var(--border-light,#ece8e1);">' +
      '<button class="wb-tab active" data-wb-tab="list" style="padding:10px 18px;border:none;background:none;cursor:pointer;font-size:0.92rem;font-weight:600;color:var(--color-sage,#5a7d5c);border-bottom:2px solid var(--color-sage,#5a7d5c);">错题列表</button>' +
      '<button class="wb-tab" data-wb-tab="deep" style="padding:10px 18px;border:none;background:none;cursor:pointer;font-size:0.92rem;font-weight:600;color:var(--text-muted,#8a8a8a);border-bottom:2px solid transparent;">深度复盘</button>' +
    '</div>' +
    '<div id="wb-tab-content"></div>';

    // 默认渲染错题列表
    await _renderWrongbookTab();

    // Tab 切换
    pageTarget.querySelectorAll('.wb-tab').forEach(function(btn) {
      btn.addEventListener('click', function() {
        pageTarget.querySelectorAll('.wb-tab').forEach(function(b) {
          b.classList.remove('active');
          b.style.color = 'var(--text-muted,#8a8a8a)';
          b.style.borderBottomColor = 'transparent';
        });
        btn.classList.add('active');
        btn.style.color = 'var(--color-sage,#5a7d5c)';
        btn.style.borderBottomColor = 'var(--color-sage,#5a7d5c)';
        if (btn.dataset.wbTab === 'deep') {
          _renderDeepReviewTab();
        } else {
          _renderWrongbookTab();
        }
      });
    });
  }

  // 错题列表 Tab
  async function _renderWrongbookTab() {
    var host = document.getElementById('wb-tab-content');
    if (!host) return;
    host.innerHTML = '<div class="wb-container">' +
      '<div id="wb-toolbar"></div>' +
      '<div id="wb-reason-stats"></div>' +
      '<div id="wb-list"><div class="wb-empty">加载中...</div></div>' +
    '</div>';
    _currentList = await _loadList();
    _renderToolbar(document.getElementById('wb-toolbar'));
    _renderReasonStats(document.getElementById('wb-reason-stats'));
    _renderList(document.getElementById('wb-list'));
  }

  // 深度复盘 Tab（复用 review-deep 模块）
  function _renderDeepReviewTab() {
    var host = document.getElementById('wb-tab-content');
    if (!host) return;
    host.innerHTML = '<div id="rd-host"></div>';
    if (typeof window.initReviewDeep === 'function') {
      window.initReviewDeep(host);
    } else {
      host.innerHTML = '<div class="wb-empty">深度复盘模块加载失败，请刷新页面重试。</div>';
    }
  }

  window.initWrongbook = initWrongbook;
  window.closeWrongbookModal = _closeModal;
})();
