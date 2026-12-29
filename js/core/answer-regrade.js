/**
 * TATABOX — 官方答案变更后的本地成绩重算（P0-6）
 * ------------------------------------------------------------
 * 数据源：data/answer-changes.json（官方勘误/作废登记）。
 * 覆盖：
 *   - tatabox_records：按新标答重算每题 score/correctSubs/totalSubs 与总分；
 *   - tatabox_wrong_questions：移除因勘误变对的错题；无法判定的标记待复核。
 * 只操作本地数据，不上传；变更版本记录在 tatabox_answer_changes_applied。
 * ============================================================
 */
(function () {
  'use strict';

  var APPLIED_KEY = 'tatabox_answer_changes_applied';
  var RECORDS_KEY = 'tatabox_records';
  var WRONG_KEY = 'tatabox_wrong_questions';

  function readJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }

  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
  }

  function parseMtfKey(key) {
    var s = String(key || '').trim().toUpperCase();
    if (!/^[TFN]{4}$/.test(s)) return null;
    var map = {};
    'ABCD'.split('').forEach(function (label, i) {
      map[label] = s[i] === 'T' ? true : (s[i] === 'F' ? false : 'any');
    });
    return map;
  }

  function buildQuestion(change) {
    var type = String(change.question_type || 'mtf').toLowerCase();
    if (type === 'mtf') {
      var map = parseMtfKey(change.new_answer_key || change.new_answer);
      if (!map) return null;
      var subs = 'ABCD'.split('').map(function (label) {
        var v = map[label];
        if (v === 'any') return { label: label, text: '', answer: null, expected: 'any' };
        return { label: label, text: '', answer: v === true };
      });
      return { type: 'mtf', subQuestions: subs };
    }
    var key = String(change.new_answer_key || change.new_answer || '').trim().toUpperCase();
    if (!/^[A-F]+$/.test(key)) return null;
    var options = {};
    'ABCDEF'.split('').forEach(function (k) { options[k] = ''; });
    if (type === 'multiple') {
      return { type: 'multiple', options: options, answer: key.split('') };
    }
    return { type: type === 'judge' ? 'judge' : 'single', options: options, answer: key };
  }

  function profileForRecord(record) {
    var m = String((record && record.module) || '');
    if (m === 'exam') return 'exam';
    if (m === 'quiz') return 'quiz';
    if (m === 'daily-billion' || m === 'daily') return 'daily';
    return 'practice';
  }

  function changeKey(change) {
    return String(change.question_id || change.id || '');
  }

  function indexChanges(changes) {
    var map = {};
    (changes || []).forEach(function (c) {
      if (!c) return;
      var k = changeKey(c);
      if (k) map[k] = c;
    });
    return map;
  }

  /**
   * 重算单条记录；返回 { record, changed, correctedKeys }。
   */
  function regradeRecord(record, changesByQid) {
    if (!record || !Array.isArray(record.questions) || !window.QuestionModel) {
      return { record: record, changed: false, correctedKeys: [] };
    }
    var profile = profileForRecord(record);
    var changed = false;
    var correctedKeys = [];
    record.questions.forEach(function (item) {
      if (!item) return;
      var qid = String(item.questionId || item.qId || '');
      var change = qid ? changesByQid[qid] : null;
      if (!change) return;
      if (change.type === 'void' || change.voided === true) {
        // 作废题：按官方规则给满分（若记录有 totalSubs/score 则沿用满分）
        var max = (typeof item.totalSubs === 'number' && item.totalSubs > 0) ? item.totalSubs : 4;
        var full = (profile === 'exam') ? 2 : (typeof item.totalScore === 'number' ? item.totalScore : 2);
        item.score = full;
        item.correctSubs = max;
        item.totalSubs = max;
        item._correct = true;
        item.official_voided = true;
        item.official_regraded = true;
        changed = true;
        correctedKeys.push(qid);
        return;
      }
      // P0-6：变更未带题型时，回退使用作答快照里的题型，保证旧记录也能重算
      var changeForBuild = change;
      if (!change.question_type && item.question_snapshot && item.question_snapshot.type) {
        changeForBuild = {};
        for (var ck in change) { if (Object.prototype.hasOwnProperty.call(change, ck)) changeForBuild[ck] = change[ck]; }
        changeForBuild.question_type = item.question_snapshot.type;
      }
      var q = buildQuestion(changeForBuild);
      if (!q) return;
      var g = window.QuestionModel.gradeQuestion(q, item.userAnswers || {}, profile);
      item.score = g.score;
      item.correctSubs = g.correct;
      item.totalSubs = g.total;
      item._correct = g.correct === g.total && g.total > 0;
      item.official_regraded = true;
      item.answer_version = change.id || change.version || '';
      changed = true;
      if (g.isChoice) {
        if (g.correct > 0) correctedKeys.push(qid);
      } else {
        (g.details || []).forEach(function (d, idx) {
          if (d && d.isCorrect) correctedKeys.push(qid + '#sub' + (idx + 1));
        });
      }
    });

    if (changed) {
      var score = 0;
      var totalScore = 0;
      var correctCount = 0;
      record.questions.forEach(function (item) {
        if (!item) return;
        score += Number(item.score) || 0;
        totalScore += Number(item.totalScore) || 0;
        if (item._correct) correctCount++;
      });
      record.score = Math.round(score * 100) / 100;
      record.totalScore = Math.round(totalScore * 100) / 100;
      record.correctCount = correctCount;
      record.totalQuestions = record.questions.length;
      record.official_regraded = true;
    }
    return { record: record, changed: changed, correctedKeys: correctedKeys };
  }

  /**
   * 重算本地全部记录与错题本。
   */
  function regradeLocalRecords(changes) {
    var changesByQid = indexChanges(changes);
    var records = readJSON(RECORDS_KEY, []);
    var recordsChanged = 0;
    var corrected = {};
    if (Array.isArray(records)) {
      records.forEach(function (rec) {
        var r = regradeRecord(rec, changesByQid);
        if (r.changed) recordsChanged++;
        (r.correctedKeys || []).forEach(function (k) { corrected[k] = true; });
      });
      if (recordsChanged) writeJSON(RECORDS_KEY, records);
    }

    var wrongs = readJSON(WRONG_KEY, []);
    var wrongRemoved = 0;
    var wrongMarked = 0;
    if (Array.isArray(wrongs)) {
      var next = [];
      wrongs.forEach(function (w) {
        if (!w) return;
        var id = String(w.id || w.qId || '');
        var base = id.split('#')[0];
        var change = changesByQid[base];
        if (corrected[id] || (change && (change.type === 'void' || change.voided === true))) {
          wrongRemoved++;
          return;
        }
        if (change) {
          w.official_changed = true;
          w.official_note = '官方答案已更新，建议复核';
          wrongMarked++;
        }
        next.push(w);
      });
      if (wrongRemoved || wrongMarked) writeJSON(WRONG_KEY, next);
    }

    return { recordsChanged: recordsChanged, wrongRemoved: wrongRemoved, wrongMarked: wrongMarked };
  }

  function applyFromFile() {
    if (typeof fetch !== 'function') return Promise.resolve(null);
    return fetch('data/answer-changes.json', { cache: 'no-store' })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) {
        if (!data || !Array.isArray(data.changes) || data.changes.length === 0) return null;
        var version = String(data.updated_at || '') + ':' + data.changes.length;
        var applied = '';
        try { applied = localStorage.getItem(APPLIED_KEY) || ''; } catch (e) {}
        if (applied === version) return null;
        var result = regradeLocalRecords(data.changes);
        try { localStorage.setItem(APPLIED_KEY, version); } catch (e) {}
        if (result.recordsChanged || result.wrongRemoved || result.wrongMarked) {
          try {
            if (typeof window.showToast === 'function') {
              window.showToast('官方答案已更新：已重算 ' + result.recordsChanged + ' 条历史记录，处理 ' +
                result.wrongRemoved + ' 条错题', 'info');
            }
          } catch (e) {}
          try {
            window.dispatchEvent(new CustomEvent('bq:answer-regraded', { detail: result }));
          } catch (e) {}
        }
        return result;
      })
      .catch(function () { return null; });
  }

  window.BioQuestAnswerRegrade = {
    parseMtfKey: parseMtfKey,
    buildQuestion: buildQuestion,
    regradeRecord: regradeRecord,
    regradeLocalRecords: regradeLocalRecords,
    applyFromFile: applyFromFile
  };

  // 页面加载后自动检查一次（无变更时只拉取 ~100B 的登记文件）
  if (typeof document !== 'undefined') {
    var run = function () { applyFromFile(); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
    else run();
  }
})();
