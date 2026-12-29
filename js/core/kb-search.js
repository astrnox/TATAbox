/**
 * TATABOX — 本地题库检索（P1-5，无 Key 答疑）
 * ------------------------------------------------------------
 * 纯前端确定性检索：中文按二元切分 + 英文/数字词，按标题/标签/题干/解析加权打分。
 * 不联网、不调用 LLM、不编造；无命中时由调用方明确提示「没找到可靠出处」。
 * ============================================================
 */
(function (global) {
  'use strict';

  function tokenize(q) {
    var raw = String(q || '').toLowerCase().trim();
    if (!raw) return [];
    var base = raw.split(/[\s,，。；;、?？!！:：()（）【】\[\]]+/).filter(Boolean);
    var out = [];
    base.forEach(function (t) {
      if (!t) return;
      if (/[\u4e00-\u9fff]/.test(t)) {
        if (t.length === 1) out.push(t);
        for (var i = 0; i < t.length - 1; i++) out.push(t.slice(i, i + 2));
      } else if (t.length >= 2) {
        out.push(t);
      }
    });
    var seen = {};
    return out.filter(function (t) {
      if (!t || seen[t]) return false;
      seen[t] = true;
      return true;
    }).slice(0, 16);
  }

  function search(entries, query, limit) {
    var tokens = tokenize(query);
    var max = (typeof limit === 'number' && limit > 0) ? limit : 6;
    if (!tokens.length || !Array.isArray(entries)) return [];
    var scored = [];
    entries.forEach(function (en) {
      if (!en) return;
      var title = String(en.title || '').toLowerCase();
      var q = String(en.q || '').toLowerCase();
      var e = String(en.e || '').toLowerCase();
      var tags = (Array.isArray(en.t) ? en.t.join(' ') : '').toLowerCase();
      var score = 0;
      tokens.forEach(function (t) {
        if (title.indexOf(t) >= 0) score += 6;
        if (tags.indexOf(t) >= 0) score += 4;
        if (q.indexOf(t) >= 0) score += 3;
        if (e.indexOf(t) >= 0) score += 1;
      });
      if (score > 0) scored.push({ en: en, score: score });
    });
    scored.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return (Number(b.en.y) || 0) - (Number(a.en.y) || 0);
    });
    return scored.slice(0, max).map(function (x) { return x.en; });
  }

  var api = { tokenize: tokenize, search: search };
  global.BioQuestKbSearch = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
