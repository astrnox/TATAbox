/**
 * TATABOX — 练习页题库加载与筛选（M-01 渐进拆分）
 * ------------------------------------------------------------
 * 由 loadModule('practice') 的依赖链先于 practice.js 加载；
 * 运行期依赖 practice.js 的 PracticeState、_fetchLocalJsonWithRetry、shuffle 等。
 * ============================================================
 */
'use strict';

/** P0-1：等待版权配置就绪（data/rights.json），用于按来源一键隐藏/下架 */
async function _ensureRightsConfig() {
  try {
    if (window.BioQuestRights && typeof window.BioQuestRights.load === 'function') {
      await window.BioQuestRights.load();
    }
  } catch (e) { /* 配置加载失败不阻断题库 */ }
}

function _isRightsHidden(poolKey) {
  try {
    return !!(window.BioQuestRights && typeof window.BioQuestRights.isHidden === 'function' &&
      window.BioQuestRights.isHidden(poolKey));
  } catch (e) { return false; }
}

async function loadPracticeQuestions() {
  try {
    await _ensureRightsConfig();
    if (_isRightsHidden('quiz') || _isRightsHidden('bank')) {
      // 权利人要求隐藏站内题库来源时，整体跳过（宁可少显示也不越权展示）
      PracticeState.allQuestionsRaw = [];
      PracticeState.allQuestions = [];
      return;
    }
    var filterMods = PracticeState.selectedModules.length > 0
      ? PracticeState.selectedModules
      : null;

    var moduleMap = { module1: 1, module2: 2, module3: 3, module4: 4 };
    var modNums = filterMods ? filterMods.map(function (id) { return moduleMap[id]; }) : [1, 2, 3, 4];

    if (typeof window.loadQuestions === 'function') {
      // 设置页「题库数据源=本地题库」时改走 PREFER_LOCAL，不触发 Supabase 请求
      var qSource = (typeof loadSetting === 'function') ? loadSetting('question_source', 'local') : 'local';
      var loadOpt = {
        onProgress: function (mod, count) {

        }
      };
      if (qSource === 'local') {
        loadOpt.mode = (window.LoaderMode && window.LoaderMode.PREFER_LOCAL)
          ? window.LoaderMode.PREFER_LOCAL
          : 'preferLocal';
      }
      var items = await window.loadQuestions(modNums, loadOpt);
      // 超长讲义过滤
      var itemsClean = (typeof window.filterQuestionList === 'function') ? window.filterQuestionList(items) : items;
      // 保留清洗后的全量副本，供分享深链按 ID/文本兜底定位（被回收/过滤的题仍可打开）
      PracticeState.allQuestionsRaw = itemsClean;
      PracticeState.allQuestions = itemsClean.filter(
        function (q) {
          if (_isRecycledQuestion(q)) return false;
          // MTF：至少 4 条有效子题（原有口径）
          if (Array.isArray(q.subQuestions) && q.subQuestions.length >= 4) return true;
          // Issue #231 高考真题：单选/多选题（options + answer），练习页已支持判卷与渲染
          var t = (typeof QuestionModel !== 'undefined' && QuestionModel.normalizeType)
            ? QuestionModel.normalizeType(q) : '';
          return (t === 'single' || t === 'multiple' || t === 'judge') &&
            q.options && (q.answer !== undefined && q.answer !== null);
        }
      );
    } else {
      // 从 Supabase 直连获取
      try {
        var sb = typeof window.getSupabase === 'function' ? window.getSupabase() : null;
        if (sb) {
          var query = sb.from('questions').select('*').eq('type', 'mtf');
          // 模块过滤：module字段值为 module_1/module_2/module_3/module_4 格式
          if (modNums && modNums.length > 0 && modNums.length < 4) {
            var moduleFilters = [];
            for (var mi = 0; mi < modNums.length; mi++) {
              var mn = modNums[mi];
              moduleFilters.push('module_' + mn);
            }
            query = query.in('module', moduleFilters);
          }
          var { data: sbData, error: sbError } = await query;
          if (!sbError && sbData && sbData.length > 0) {
            var normed = sbData.map(function(q) {
              // 容错：sub_questions 可能是 JSON 字符串或数组
              var subQ = q.sub_questions || q.subQuestions || [];
              if (typeof subQ === 'string') {
                try { subQ = JSON.parse(subQ); } catch(e) { subQ = []; }
              }
              if (!Array.isArray(subQ)) subQ = [];
              // 标准化subQuestions格式：确保有label字段，兼容answer/is_true
              var labels = ['A', 'B', 'C', 'D', 'E', 'F'];
              var normSubQ = [];
              for (var si = 0; si < subQ.length; si++) {
                var sq = subQ[si] || {};
                var ans = false;
                if (sq.answer !== undefined) ans = !!sq.answer;
                else if (sq.is_true !== undefined) ans = !!sq.is_true;
                normSubQ.push({
                  label: sq.label || labels[si],
                  text: sq.text || '',
                  answer: ans
                });
              }
              return {
                id: q.id || null,
                type: q.type, question: q.question,
                subQuestions: normSubQ,
                explanation: q.explanation || '', subject: q.subject || '',
                concept: q.concept || '', difficulty: q.difficulty || 'medium',
                chart: q.chart || null, year: q.year || null
              };
            });
            // 超长讲义过滤（cleaned 同时会把 300+ 字的选项截断）
            var fn = typeof window.filterQuestionList === 'function' ? window.filterQuestionList : function(x){return x;};
            var cleanedAll = fn(normed);
            // 保留清洗后的全量副本，供分享深链按 ID/文本兜底定位
            PracticeState.allQuestionsRaw = cleanedAll;
            PracticeState.allQuestions = cleanedAll.filter(
              function(q) { return Array.isArray(q.subQuestions) && q.subQuestions.length >= 4 && !_isRecycledQuestion(q); }
            );
            return;
          }
        }
      } catch (e) {
        console.warn('[Practice] 从 Supabase 加载失败，回退本地 JSON:', e.message);
      }
      var res = await _fetchLocalJsonWithRetry('data/quiz.json');
      if (!res.ok) throw (res.error || new Error('quiz.json 加载失败'));
      var data = res.data;
      // P0-4: 应用隔离过滤 → 超长知识讲义过滤 → 筛选符合练习格式的题目
      var rawQuestions0 = (typeof window._filterQuarantinedQuestions === 'function')
        ? window._filterQuarantinedQuestions(data.题库 || [])
        : (data.题库 || []);
      var rawQuestions = (typeof window.filterQuestionList === 'function')
        ? window.filterQuestionList(rawQuestions0)
        : rawQuestions0;
      // 保留清洗后的全量副本，供分享深链按 ID/文本兜底定位
      PracticeState.allQuestionsRaw = rawQuestions;
      PracticeState.allQuestions = rawQuestions.filter(
        function (q) { return Array.isArray(q.subQuestions) && q.subQuestions.length >= 4 && !_isRecycledQuestion(q); }
      );
    }
  } catch (err) {
    console.error('[TATABOX Practice] 加载题目数据失败:', err.message);
    PracticeState.allQuestions = [];
  }
}

/**
 * 加载真题池：CnBO 联赛（resource/all.json）+ IBO（resource/ibo.json）
 * + 四川省初赛（resource/provincial.json）。
 * 三个池独立生成、独立失败：任一池加载失败只告警，不影响其余池。
 * 由 scripts/build-league-pool.js / build-ibo-pool.js / build-provincial-pool.js
 * 聚合，已含判卷格式（single→options+字母、multiple/mtf→subQuestions）
 * 与 concept/年份/来源标签。
 */
var _leagueLoadPromise = null;

function _refreshLeagueUI() {
  if (typeof updateAvailableCount === 'function') {
    try { updateAvailableCount(); return; } catch (e) { /* 忽略 DOM 未就绪 */ }
  }
  if (typeof applyFilters === 'function') {
    try { applyFilters(); } catch (e) { /* ignore */ }
  }
}

function loadLeagueQuestions() {
  if (PracticeState.leagueLoaded) return Promise.resolve();
  if (_leagueLoadPromise) return _leagueLoadPromise;
  PracticeState.leagueError = null;
  // 让来源计数区立刻显示"加载中…"而不是误导性的 0
  _refreshLeagueUI();
  _leagueLoadPromise = (async function () {
    try {
      await _ensureRightsConfig();
      // 资源包带版本号：材料题分组元数据更新后，旧 HTTP 缓存不会继续生效
      const rv = '?v=20261206a';
      const poolDefs = [
        // resource/all.json 约 5MB（gzip 后约 1.1MB）：慢网下 15s 必然超时导致 CnBO 永远 0 题，
        // 单独放宽到 90s/次；ibo 与省初赛文件小，45s 足够。
        { key: 'league_pool', name: 'CnBO 联赛真题', url: 'resource/all.json' + rv, attempts: 2, timeout: 90000 },
        { key: 'ibo_pool', name: 'IBO 真题', url: 'resource/ibo.json' + rv, attempts: 2, timeout: 45000 },
        { key: 'provincial_pool', name: '省初赛', url: 'resource/provincial.json' + rv, attempts: 2, timeout: 45000 }
      ].filter(function (p) { return !_isRightsHidden(p.key); });
      if (!poolDefs.length) {
        // 权利人要求隐藏全部第三方真题来源：明确清空并标记完成，不报错
        PracticeState.leagueData = [];
        PracticeState.leagueLoaded = true;
        PracticeState.leagueError = null;
        applyFilters();
        _refreshLeagueUI();
        return;
      }
      const results = await Promise.all(poolDefs.map(function (p) {
        return _fetchLocalJsonWithRetry(p.url, p.attempts, p.timeout)
          .catch(function (e) { return { ok: false, error: e }; });
      }));
      let items = [];
      const failed = [];
      results.forEach(function (res, idx) {
        if (res && res.ok && res.data && Array.isArray(res.data.questions)) {
          items = items.concat(res.data.questions);
        } else {
          failed.push(poolDefs[idx].name || ('真题池' + idx));
        }
      });
      if (items.length === 0) {
        PracticeState.leagueError = '真题池加载失败，请检查网络后重试';
        console.warn('[Practice] 真题池加载失败', results.map(function (r) { return r && r.error; }));
        _refreshLeagueUI();
        return;
      }
      const filtered = typeof window.filterQuestionList === 'function'
        ? window.filterQuestionList(items)
        : items;
      PracticeState.leagueData = filtered.filter(function (q) { return !_isRecycledQuestion(q); });
      if (failed.length) {
        // 部分池失败（例如大文件 all.json 超时）：保留已成功部分，但不标记完成，允许重试补齐
        PracticeState.leagueError = failed.join('、') + '加载失败，请点击重试';
        console.warn('[Practice] 部分真题池加载失败：', failed.join('、'));
      } else {
        PracticeState.leagueLoaded = true;
      }
      applyFilters();
      _refreshLeagueUI();
    } catch (e) {
      PracticeState.leagueError = '真题池加载失败，请检查网络后重试';
      console.warn('[Practice] 真题池加载失败', e);
      _refreshLeagueUI();
    } finally {
      _leagueLoadPromise = null;
    }
  })();
  return _leagueLoadPromise;
}

async function loadLogicQuestions() {
  if (PracticeState.logicLoaded) return;
  try {
    await _ensureRightsConfig();
    if (_isRightsHidden('logic')) {
      PracticeState.logicData = [];
      PracticeState.logicLoaded = true;
      applyFilters();
      updateAvailableCount();
      return;
    }
    const res = await _fetchLocalJsonWithRetry('data/logic_questions.json');
    if (res.ok) {
      var logicData = res.data;
      // P0-4: 应用隔离过滤 + 回收站过滤（低分下架题目用户不再刷到）
      PracticeState.logicData = (typeof window._filterQuarantinedQuestions === 'function')
        ? window._filterQuarantinedQuestions(logicData).filter(function (q) { return !_isRecycledQuestion(q); })
        : logicData.filter(function (q) { return !_isRecycledQuestion(q); });
      PracticeState.logicLoaded = true;

      // 加载完成后刷新筛选结果
      applyFilters();
      updateAvailableCount();
    }
  } catch (e) {
    console.warn('[Practice] 逻辑推理题库加载失败', e);
  }
}

/**
 * 模块匹配：优先用题目自带 module 字段（联赛真题 subject 可能是大类「生物学」
 * 无法按学科分组），无 module 时回退到学科 ∈ 已选模块的学科列表。
 * @param {Object} q
 * @param {string[]} activeSubjects 已选模块展开的学科列表
 * @param {string[]} selectedModules 已选模块 id（module1..4）
 */
function _moduleMatches(q, activeSubjects, selectedModules) {
  if (q && typeof q.module === 'string' && /^module_[1-4]$/.test(q.module)) {
    return selectedModules.indexOf('module' + q.module.slice(-1)) >= 0;
  }
  return activeSubjects.indexOf(q && q.subject) >= 0;
}

/**
 * 构建当前筛选条件（不含「题目来源」）的匹配上下文。
 * applyFilters 与 computePracticeSourceCounts 共用，保证来源计数与实际可刷题数一致。
 */
function _buildPracticeFilterContext() {
  const activeSubjects = PracticeState.kgCategory
    ? [PracticeState.kgCategory]  // When from knowledge graph, only include the specific subject
    : PracticeModuleGroups
        .filter((g) => PracticeState.selectedModules.includes(g.id))
        .flatMap((g) => g.subjects);
  // 当所有模块都选中时，跳过 subject 过滤（包含未知/空 subject 的题目也保留）
  const allModulesSelected = PracticeState.selectedModules.length >= 4
    && PracticeModuleGroups.every((g) => PracticeState.selectedModules.includes(g.id));

  const conceptFilter = PracticeState.conceptFilter;

  // 将前端 easy/medium/hard 与服务器 basic/league/national 做统一映射
  const diffNormalize = function(d) {
    if (!d) return 'easy';
    if (typeof d === 'number') {
      if (d <= 2) return 'easy';
      if (d >= 4) return 'hard';
      return 'medium';
    }
    const s = String(d).toLowerCase();
    if (s === 'basic' || s === 'easy') return 'easy';
    if (s === 'league' || s === 'medium') return 'medium';
    if (s === 'national' || s === 'hard' || s === 'ibo') return 'hard';
    // 非标准值（如中文、未知字符串）→ 默认归为 medium，避免过滤丢失题目
    return 'medium';
  };
  const selectedDiffsNorm = PracticeState.selectedDifficulties.map(diffNormalize);
  // 当用户选了全部难度时，跳过难度过滤（避免归一化误差导致漏题）
  const allDiffsSelected = selectedDiffsNorm.length >= 3
    && selectedDiffsNorm.indexOf('easy') >= 0
    && selectedDiffsNorm.indexOf('medium') >= 0
    && selectedDiffsNorm.indexOf('hard') >= 0;

  // 目标群体：题目 target 需在已选目标中；题目没有 target 时按难度/特征推断
  const validTargets = PracticeState.selectedTargets.length > 0
    ? PracticeState.selectedTargets
    : ['high_school', 'competition', 'both'];
  // 当用户选了全部目标群体时，跳过 target 过滤（避免推断误差导致漏题）
  const allTargetsSelected = validTargets.length >= 3
    && validTargets.indexOf('high_school') >= 0
    && validTargets.indexOf('competition') >= 0
    && validTargets.indexOf('both') >= 0;

  // 根据题目信息推断目标（题目没有 target 字段时的回退策略）
  const inferTarget = function(q) {
    if (q.target) return q.target;
    const raw = q.difficulty;
    // 逻辑推理题等使用数字难度（3 中等 / 4-5 竞赛），按难度映射目标群体
    if (typeof raw === 'number' || /^\d+$/.test(String(raw || ''))) {
      return Number(raw) >= 4 ? 'competition' : 'both';
    }
    const d = String(raw || '').toLowerCase();
    if (d === 'basic' || d === 'easy') return 'high_school';
    if (d === 'national' || d === 'league' || d === 'hard') return 'competition';
    return 'both';
  };

  // 题目来源：多选，空数组/含 all 视为不限制；分类由 QuestionModel 唯一实现
  const selectedSources = Array.isArray(PracticeState.selectedSources) ? PracticeState.selectedSources : [];
  const allSourcesSelected = selectedSources.length === 0 || selectedSources.indexOf('all') >= 0;
  const sourceMatch = function (q) {
    if (allSourcesSelected) return true;
    const key = (typeof QuestionModel !== 'undefined' && QuestionModel.getQuestionSourceKey)
      ? QuestionModel.getQuestionSourceKey(q) : 'original';
    return selectedSources.indexOf(key) >= 0;
  };

  // 专题题池：按 tags 聚合跨考点题目（如代谢网络专题）
  const tagsFilter = Array.isArray(PracticeState.tagsFilter) ? PracticeState.tagsFilter : [];
  const tagsMatch = function (q) {
    if (tagsFilter.length === 0) return true;
    return Array.isArray(q.tags) && q.tags.some(function (t) { return tagsFilter.indexOf(t) >= 0; });
  };

  // 公共筛选条件（模块 / 难度 / 目标 / 考点 / 专题标签；不含来源）
  const matchesNonSource = function (q) {
    const subjectMatch = allModulesSelected || _moduleMatches(q, activeSubjects, PracticeState.selectedModules);
    const qDiff = diffNormalize(q.difficulty);
    const diffMatch = allDiffsSelected || selectedDiffsNorm.includes(qDiff);
    const qTarget = inferTarget(q);
    const targetMatch = allTargetsSelected || validTargets.includes(qTarget);
    let conceptMatch = true;
    if (conceptFilter) {
      // Strict matching: exact concept field or tags
      const exactConcept = q.concept === conceptFilter;
      const inTags = q.tags && q.tags.indexOf(conceptFilter) >= 0;

      if (PracticeState.kgCategory) {
        // From knowledge graph: strict matching only (no loose inQuestion/inExplanation)
        conceptMatch = exactConcept || inTags;
      } else {
        // Regular filtering: allow loose matching
        const inQuestion = q.question && q.question.indexOf(conceptFilter) >= 0;
        const inExplanation = q.explanation && q.explanation.indexOf(conceptFilter) >= 0;
        conceptMatch = exactConcept || inTags || inQuestion || inExplanation;
      }
    }
    // 知识图谱来源时，进一步按学科分类精确筛选（避免大模块下的非专项内容）
    let kgCategoryMatch = true;
    if (PracticeState.kgCategory) {
      kgCategoryMatch = q.subject === PracticeState.kgCategory;
    }
    return subjectMatch && diffMatch && targetMatch && conceptMatch && kgCategoryMatch && tagsMatch(q);
  };

  return { matchesNonSource: matchesNonSource, sourceMatch: sourceMatch };
}

/**
 * 统计「当前筛选条件（模式/模块/难度/类别等）」下各来源可用题数，
 * 忽略已勾选的来源，用于筛选面板展示与禁用不可用来源。
 */
function computePracticeSourceCounts() {
  const ctx = _buildPracticeFilterContext();
  const counts = { all: 0 };
  const classify = (typeof QuestionModel !== 'undefined' && QuestionModel.getQuestionSourceKey)
    ? QuestionModel.getQuestionSourceKey
    : function () { return 'original'; };
  const add = function (q) {
    if (!ctx.matchesNonSource(q)) return;
    counts.all++;
    const key = classify(q);
    counts[key] = (counts[key] || 0) + 1;
  };
  const category = PracticeState.selectedCategory;
  (PracticeState.allQuestions || []).forEach(function (q) {
    if (q && q.category === 'ggbo') {
      if (category === 'all' || category === 'ggbo') add(q);
    } else {
      add(q);
    }
  });
  if (category === 'all' || category === 'logic') {
    (PracticeState.logicData || []).forEach(add);
  }
  if (category === 'all') {
    (PracticeState.leagueData || []).forEach(add);
  }
  return counts;
}

function applyFilters() {
  const ctx = _buildPracticeFilterContext();
  const matchesBaseFilters = function (q) {
    return ctx.matchesNonSource(q) && ctx.sourceMatch(q);
  };

  // 基础知识题（MTF 格式；GGBO 真题单独归入「其他」，避免在「基础知识」中重复出现）
  let basicQuestions = PracticeState.allQuestions.filter(
    (q) => q.category !== 'ggbo' && matchesBaseFilters(q)
  );

  // 其他题目（第一届 GGBO 生物学竞赛，category="ggbo"）
  let ggboQuestions = [];
  if (PracticeState.selectedCategory === 'all' || PracticeState.selectedCategory === 'ggbo') {
    ggboQuestions = PracticeState.allQuestions.filter(
      (q) => q.category === 'ggbo' && matchesBaseFilters(q)
    );
  }

  // 逻辑推理题（单选格式）
  let logicQuestions = [];
  if (PracticeState.selectedCategory === 'all' || PracticeState.selectedCategory === 'logic') {
    logicQuestions = PracticeState.logicData.filter(matchesBaseFilters);
  }

  // 联赛真题（single 单选 / multiple、mtf 对错子题；difficulty=league 归 medium）
  // 仅并入「全部」类别；subject 可能为大类「生物学」，模块匹配优先用 q.module 字段
  let leagueQuestions = [];
  if (PracticeState.selectedCategory === 'all') {
    leagueQuestions = PracticeState.leagueData.filter(matchesBaseFilters);
  }

  // 根据类别选择组合
  if (PracticeState.selectedCategory === 'basic') {
    PracticeState.filteredQuestions = basicQuestions;
  } else if (PracticeState.selectedCategory === 'logic') {
    PracticeState.filteredQuestions = logicQuestions;
  } else if (PracticeState.selectedCategory === 'ggbo') {
    PracticeState.filteredQuestions = ggboQuestions;
  } else {
    PracticeState.filteredQuestions = [...basicQuestions, ...logicQuestions, ...leagueQuestions, ...ggboQuestions];
    // 材料题整组联动：只要组内任一小题命中筛选，就把同组小题一起带入，
    // 否则用户按考点/年份筛选后只会看到半道材料题。
    PracticeState.filteredQuestions = _expandStemGroups(PracticeState.filteredQuestions);
  }
}

/** 材料题分组键（构建期写入；旧题库没有该字段时返回空串） */
function _stemGroupOf(q) {
  return (q && typeof q.stemGroup === 'string' && q.stemGroup) ? q.stemGroup : '';
}

/**
 * 把命中筛选的材料题补全为完整题组。
 * 仅对联赛池（PracticeState.leagueData）展开，避免把其他池的题意外带入。
 */
function _expandStemGroups(list) {
  var full = Array.isArray(PracticeState.leagueData) ? PracticeState.leagueData : [];
  var byGroup = {};
  full.forEach(function (q) {
    var g = _stemGroupOf(q);
    if (!g) return;
    if (!byGroup[g]) byGroup[g] = [];
    byGroup[g].push(q);
  });

  function keyOf(q) {
    if (!q) return '';
    return q.id ? ('id:' + q.id) : ('q:' + String(q.question || '').slice(0, 60));
  }

  var seen = {};
  (list || []).forEach(function (q) { seen[keyOf(q)] = true; });

  var extra = [];
  (list || []).forEach(function (q) {
    var g = _stemGroupOf(q);
    if (!g || !byGroup[g]) return;
    byGroup[g].forEach(function (sib) {
      if (typeof _isRecycledQuestion === 'function' && _isRecycledQuestion(sib)) return;
      var k = keyOf(sib);
      if (seen[k]) return;
      seen[k] = true;
      extra.push(sib);
    });
  });
  return extra.length ? list.concat(extra) : list;
}

/**
 * 把候选题目按材料题组切分为抽样单元。
 * 无 stemGroup 的题各自成一个单元；同组题保持题库原顺序。
 */
function _buildPracticeUnits(list) {
  var groupMap = {};
  var units = [];
  var order = 0;
  (list || []).forEach(function (q) {
    var seq = order++;
    var g = _stemGroupOf(q);
    if (!g) {
      units.push({ key: 'q:' + seq, items: [q], order: seq, grouped: false });
      return;
    }
    var unit = groupMap[g];
    if (!unit) {
      unit = { key: 'g:' + g, items: [], order: seq, grouped: true, _seq: {} };
      groupMap[g] = unit;
      units.push(unit);
    }
    unit.items.push(q);
    unit._seq[q.id || q.question] = seq;
  });

  units.forEach(function (unit) {
    if (!unit.grouped) return;
    unit.items.sort(function (a, b) {
      var na = (a.paper && a.paper.question_no) || 0;
      var nb = (b.paper && b.paper.question_no) || 0;
      if (na !== nb) return na - nb;
      return (unit._seq[a.id || a.question] || 0) - (unit._seq[b.id || b.question] || 0);
    });
    delete unit._seq;
  });
  return units;
}

/**
 * 按单元抽样：只选完整题组，绝不截断材料题。
 * 若请求题量放不下任何完整单元，则完整抽出最小组（宁可比请求多几题）。
 * @returns {{units:Array, items:Array, total:number}}
 */
function _pickPracticeUnits(units, count, getWeight) {
  var limit = Math.max(1, count | 0);
  var remaining = (units || []).slice();
  var chosen = [];
  var used = 0;

  if (remaining.length === 0) return { units: [], items: [], total: 0 };

  while (remaining.length > 0) {
    var fit = remaining.filter(function (u) { return used + u.items.length <= limit; });
    if (fit.length === 0) break;

    var weights = fit.map(function (u) {
      var sum = 0;
      u.items.forEach(function (q) {
        var w = 1;
        try { w = (typeof getWeight === 'function') ? getWeight(q) : 1; } catch (e) { w = 1; }
        sum += (typeof w === 'number' && isFinite(w) && w > 0) ? w : 0.0001;
      });
      return Math.max(0.0001, sum / u.items.length);
    });
    var totalWeight = weights.reduce(function (a, b) { return a + b; }, 0);
    var r = Math.random() * totalWeight;
    var idx = 0;
    for (var i = 0; i < fit.length; i++) {
      r -= weights[i];
      if (r <= 0) { idx = i; break; }
    }
    var picked = fit[idx];
    chosen.push(picked);
    used += picked.items.length;
    remaining.splice(remaining.indexOf(picked), 1);
    if (used >= limit) break;
  }

  if (chosen.length === 0) {
    var smallest = units.slice().sort(function (a, b) { return a.items.length - b.items.length; })[0];
    if (smallest) chosen = [smallest];
  }

  // 题组之间随机排序（避免按年份/模块扎堆），组内仍按原题号顺序
  if (typeof shuffle === 'function') chosen = shuffle(chosen);
  else chosen.sort(function () { return Math.random() - 0.5; });

  var items = [];
  chosen.forEach(function (u) { items = items.concat(u.items); });
  return { units: chosen, items: items, total: items.length };
}

function generateQuestionSet() {
  applyFilters();

  if (!PracticeState.filteredQuestions || PracticeState.filteredQuestions.length === 0) {
    PracticeState.lastSampleMeta = null;
    return [];
  }

  const requested = Math.max(1, parseInt(PracticeState.questionCount, 10) || 10);

  // 排除已移入回收站的题目（低分题，用户不再刷到）
  const pool = PracticeState.filteredQuestions.filter(function (q) {
    return !_isRecycledQuestion(q);
  });
  if (pool.length === 0) {
    PracticeState.lastSampleMeta = null;
    return [];
  }

  // 材料题整组抽样：同组小题必须完整、相邻、保持原顺序。
  const units = _buildPracticeUnits(pool);
  const picked = _pickPracticeUnits(units, requested, function (q) {
    if (typeof window.RatingCore === 'object' && window.RatingCore.weightedPick) {
      try {
        const rating = _getQuestionRating(q);
        const score01 = window.RatingCore.wilsonScore(rating.up, rating.down);
        return window.RatingCore.ratingWeight(score01);
      } catch (e) {
        return 1;
      }
    }
    return 1;
  });

  PracticeState.lastSampleMeta = {
    requested: requested,
    actual: picked.total,
    groupedUnits: picked.units.filter(function (u) { return u.grouped; }).length,
    truncated: picked.total !== requested
  };

  return picked.items.map(preparePracticeQuestion);
}

/**
 * 读取单题评分（点赞/点踩聚合）。storage.js 未加载时返回中性值。
 */

// M-01：显式挂载对外入口
window.loadPracticeQuestions = loadPracticeQuestions;
window.loadLeagueQuestions = loadLeagueQuestions;
window.loadLogicQuestions = loadLogicQuestions;
window.applyFilters = applyFilters;
window.computePracticeSourceCounts = computePracticeSourceCounts;
window.generateQuestionSet = generateQuestionSet;

// 注册到全站唯一命名空间（window.BioQuest；旧全局别名保留）
(function () {
  var BQ = (typeof window !== 'undefined') ? (window.BioQuest = window.BioQuest || {}) : {};
  BQ.practice = BQ.practice || {};
  BQ.practice.data = { loadPracticeQuestions: loadPracticeQuestions, loadLeagueQuestions: loadLeagueQuestions, loadLogicQuestions: loadLogicQuestions, applyFilters: applyFilters, computePracticeSourceCounts: computePracticeSourceCounts, generateQuestionSet: generateQuestionSet };
})();
