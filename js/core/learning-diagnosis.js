/**
 * TATABOX — 学习诊断与防污染辅助（P1-2 / P1-3）
 * ------------------------------------------------------------
 * P1-2：错题四归因映射、M/H 标记、耗时异常判定、MTF 子项矩阵汇总；
 * P1-3：已做指纹（seen-store）、防剧透开关、7 天/30 天延迟复测分桶。
 * 纯函数优先，便于单测；浏览器下挂 window.BioQuestDiagnosis。
 * ============================================================
 */
(function (global) {
  'use strict';

  var PRIMARY_CATEGORIES = ['知识盲区', '思维路径', '审题失误', '时间不足'];
  var REASON_TO_PRIMARY = {
    '概念不清': '知识盲区',
    '记忆遗忘': '知识盲区',
    '混淆相似概念': '知识盲区',
    '计算错误': '思维路径',
    '表达不规范': '思维路径',
    '其他': '思维路径',
    '审题失误': '审题失误',
    '时间不足': '时间不足'
  };

  function mapPrimaryReason(reason) {
    var r = String(reason == null ? '' : reason).trim();
    if (REASON_TO_PRIMARY[r]) return REASON_TO_PRIMARY[r];
    if (PRIMARY_CATEGORIES.indexOf(r) >= 0) return r;
    return '思维路径';
  }

  function normalizeMark(mark) {
    var m = String(mark == null ? '' : mark).trim().toUpperCase();
    return (m === 'M' || m === 'H') ? m : '';
  }

  /**
   * 结合耗时与自评标记判断：
   *   - <5 秒且答对 → 疑似蒙对（M，黄）
   *   - >120 秒且答错 → 卡壳（H，红，归因时间不足）
   * 用户手动标记优先，但自动异常仍保留标记供展示。
   */
  function classifyTiming(correct, seconds, selfMark) {
    var sec = Number(seconds);
    if (!isFinite(sec) || sec < 0) sec = 0;
    var manual = normalizeMark(selfMark);
    var mark = manual;
    var suspectedGuess = false;
    var stuck = false;
    if (sec > 0 && sec < 5 && correct) {
      suspectedGuess = true;
      if (!mark) mark = 'M';
    }
    if (sec > 120 && !correct) {
      stuck = true;
      if (!mark) mark = 'H';
    }
    return {
      mark: mark,
      suspected_guess: suspectedGuess,
      stuck: stuck,
      time_spent: Math.round(sec),
      primary: stuck ? '时间不足' : ''
    };
  }

  /**
   * MTF 子项掌握矩阵：输入 [{ index, correctSubs, totalSubs, answered }]
   * 输出 4/4、3/4、2/4、≤1/4 四档计数与逐题行。
   */
  function summarizeMtfMatrix(rows) {
    var counts = { '4': 0, '3': 0, '2': 0, 'le1': 0 };
    var list = [];
    (Array.isArray(rows) ? rows : []).forEach(function (r) {
      if (!r) return;
      var total = Number(r.totalSubs) || 4;
      if (total !== 4) return;
      var c = Math.max(0, Math.min(4, Number(r.correctSubs) || 0));
      var bucket = c >= 4 ? '4' : (c === 3 ? '3' : (c === 2 ? '2' : 'le1'));
      counts[bucket]++;
      list.push({ index: r.index, correctSubs: c, totalSubs: 4, bucket: bucket });
    });
    return { counts: counts, rows: list, total: list.length };
  }

  /* ---------------- P1-3 已做指纹 ---------------- */
  var SEEN_KEY = 'tatabox_seen_questions_v1';
  var ANTI_SPOILER_KEY = 'tatabox_anti_spoiler';

  function _readSeen() {
    try {
      var raw = global.localStorage.getItem(SEEN_KEY);
      var obj = raw ? JSON.parse(raw) : {};
      return (obj && typeof obj === 'object') ? obj : {};
    } catch (e) { return {}; }
  }

  function _writeSeen(map) {
    try { global.localStorage.setItem(SEEN_KEY, JSON.stringify(map)); } catch (e) { /* 忽略 */ }
  }

  function recordSeen(qid, meta) {
    var id = String(qid || '').trim();
    if (!id) return false;
    var map = _readSeen();
    var now = Date.now();
    var cur = map[id] && typeof map[id] === 'object' ? map[id] : {};
    map[id] = {
      count: (Number(cur.count) || 0) + 1,
      firstSeen: cur.firstSeen || now,
      lastSeen: now,
      year: (meta && meta.year) || cur.year || null,
      source: (meta && meta.source) || cur.source || ''
    };
    // 控制体积：最多保留 4000 条，淘汰最久未见的
    var keys = Object.keys(map);
    if (keys.length > 4000) {
      keys.sort(function (a, b) { return (map[a].lastSeen || 0) - (map[b].lastSeen || 0); });
      keys.slice(0, keys.length - 4000).forEach(function (k) { delete map[k]; });
    }
    _writeSeen(map);
    return true;
  }

  function getSeen(qid) {
    var id = String(qid || '').trim();
    if (!id) return null;
    var map = _readSeen();
    return map[id] || null;
  }

  function countSeen(qids) {
    var map = _readSeen();
    var n = 0;
    (Array.isArray(qids) ? qids : []).forEach(function (id) {
      if (id && map[String(id)]) n++;
    });
    return n;
  }

  function clearSeen() {
    try { global.localStorage.removeItem(SEEN_KEY); } catch (e) { /* 忽略 */ }
  }

  function isAntiSpoiler() {
    try { return global.localStorage.getItem(ANTI_SPOILER_KEY) === '1'; } catch (e) { return false; }
  }

  function setAntiSpoiler(on) {
    try { global.localStorage.setItem(ANTI_SPOILER_KEY, on ? '1' : '0'); } catch (e) { /* 忽略 */ }
    return !!on;
  }

  /** 防剧透模式：隐藏年份/来源/题号（用于题干上方元信息） */
  function maskSourceText(q) {
    if (!isAntiSpoiler()) return '';
    return '防剧透模式：来源与年份已隐藏';
  }

  /* ---------------- P1-3 延迟复测分桶 ---------------- */
  var DAY_MS = 24 * 60 * 60 * 1000;

  function retestBucket(timestamp, now) {
    var ts = Number(timestamp) || 0;
    if (!ts) return '';
    var diff = (now || Date.now()) - ts;
    if (diff >= 30 * DAY_MS) return '30d';
    if (diff >= 7 * DAY_MS) return '7d';
    return '';
  }

  /** 从错题列表筛出已到 7 天/30 天复测窗口的条目 */
  function filterDelayedRetest(list, now, bucket) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (q) {
      if (!q || q.graduated) return;
      var ts = q.timestamp || (q.created_at ? Date.parse(q.created_at) : 0) || 0;
      var b = retestBucket(ts, now);
      if (!b) return;
      if (bucket && b !== bucket) return;
      out.push(q);
    });
    return out;
  }

  var api = {
    PRIMARY_CATEGORIES: PRIMARY_CATEGORIES,
    mapPrimaryReason: mapPrimaryReason,
    normalizeMark: normalizeMark,
    classifyTiming: classifyTiming,
    summarizeMtfMatrix: summarizeMtfMatrix,
    recordSeen: recordSeen,
    getSeen: getSeen,
    countSeen: countSeen,
    clearSeen: clearSeen,
    isAntiSpoiler: isAntiSpoiler,
    setAntiSpoiler: setAntiSpoiler,
    maskSourceText: maskSourceText,
    retestBucket: retestBucket,
    filterDelayedRetest: filterDelayedRetest
  };
  global.BioQuestDiagnosis = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
