/**
 * TATABOX — 练习页题库加载与筛选（M-01 渐进拆分）
 * ------------------------------------------------------------
 * 由 loadModule('practice') 的依赖链先于 practice.js 加载；
 * 运行期依赖 practice.js 的 PracticeState、_fetchLocalJsonWithRetry、shuffle 等。
 * ============================================================
 */
'use strict';

async function loadPracticeQuestions() {
  try {
    var filterMods = PracticeState.selectedModules.length > 0
      ? PracticeState.selectedModules
      : null;

    var moduleMap = { module1: 1, module2: 2, module3: 3, module4: 4 };
    var modNums = filterMods ? filterMods.map(function (id) { return moduleMap[id]; }) : [1, 2, 3, 4];

    if (typeof window.loadQuestions === 'function') {
      // 设置页「题库数据源=本地题库」时改走 PREFER_LOCAL，不触发 Supabase 请求
      var qSource = (typeof loadSetting === 'function') ? loadSetting('question_source', 'cloud') : 'cloud';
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
        function (q) { return Array.isArray(q.subQuestions) && q.subQuestions.length >= 4 && !_isRecycledQuestion(q); }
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
async function loadLeagueQuestions() {
  if (PracticeState.leagueLoaded) return;
  try {
    const results = await Promise.all([
      _fetchLocalJsonWithRetry('resource/all.json?v=20261205a').catch(function (e) { return { ok: false, error: e }; }),
      _fetchLocalJsonWithRetry('resource/ibo.json?v=20261205a').catch(function (e) { return { ok: false, error: e }; }),
      _fetchLocalJsonWithRetry('resource/provincial.json?v=20261205a').catch(function (e) { return { ok: false, error: e }; })
    ]);
    let items = [];
    results.forEach(function (res) {
      if (res && res.ok && res.data && Array.isArray(res.data.questions)) {
        items = items.concat(res.data.questions);
      }
    });
    if (items.length === 0) return;
    const filtered = typeof window.filterQuestionList === 'function'
      ? window.filterQuestionList(items)
      : items;
    PracticeState.leagueData = filtered.filter(function (q) { return !_isRecycledQuestion(q); });
    PracticeState.leagueLoaded = true;
    applyFilters();
    updateAvailableCount();
  } catch (e) {
    console.warn('[Practice] 真题池加载失败', e);
  }
}

async function loadLogicQuestions() {
  if (PracticeState.logicLoaded) return;
  try {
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

function applyFilters() {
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
    const d = String(q.difficulty || '').toLowerCase();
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

  // 公共筛选条件（模块 / 难度 / 目标 / 考点 / 来源 / 专题标签）
  const matchesBaseFilters = function (q) {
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
    return subjectMatch && diffMatch && targetMatch && conceptMatch && kgCategoryMatch && sourceMatch(q) && tagsMatch(q);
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
    logicQuestions = PracticeState.logicData.filter((q) => {
      const subjectMatch = allModulesSelected || _moduleMatches(q, activeSubjects, PracticeState.selectedModules);
      const qDiff = diffNormalize(q.difficulty);
      const diffMatch = allDiffsSelected || selectedDiffsNorm.includes(qDiff);
      return subjectMatch && diffMatch && sourceMatch(q) && tagsMatch(q);
    });
  }

  // 联赛真题（single 单选 / multiple、mtf 对错子题；difficulty=league 归 medium）
  // 仅并入「全部」类别；subject 可能为大类「生物学」，模块匹配优先用 q.module 字段
  let leagueQuestions = [];
  if (PracticeState.selectedCategory === 'all') {
    leagueQuestions = PracticeState.leagueData.filter((q) => {
      const subjectMatch = allModulesSelected || _moduleMatches(q, activeSubjects, PracticeState.selectedModules);
      const qDiff = diffNormalize(q.difficulty);
      const diffMatch = allDiffsSelected || selectedDiffsNorm.includes(qDiff);
      const qTarget = inferTarget(q);
      const targetMatch = allTargetsSelected || validTargets.includes(qTarget);
      let conceptMatch = true;
      if (conceptFilter) {
        const exactConcept = q.concept === conceptFilter;
        const inTags = q.tags && q.tags.indexOf(conceptFilter) >= 0;
        const inQuestion = q.question && q.question.indexOf(conceptFilter) >= 0;
        const inExplanation = q.explanation && q.explanation.indexOf(conceptFilter) >= 0;
        conceptMatch = exactConcept || inTags || inQuestion || inExplanation;
      }
      let kgCategoryMatch = true;
      if (PracticeState.kgCategory) {
        kgCategoryMatch = q.subject === PracticeState.kgCategory;
      }
      return subjectMatch && diffMatch && targetMatch && conceptMatch && kgCategoryMatch && sourceMatch(q) && tagsMatch(q);
    });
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
  }
}

/**
 * 将候选题池按「共用题干」折叠为抽样单元：
 * - 带 stemGroup 的题（联赛材料题，如 99-101 题共用题干）合并为一个单元；
 * - 其余题各自成一个单元。
 * 单元内部保持题池原顺序（已按年份/题号排序），抽取时整组相邻出现；
 * 单元之间保持题池原顺序，由抽样函数决定先后。
 * @param {Array} pool
 * @returns {Array<{key:string, items:Array}>}
 */
function _buildPracticeUnits(pool) {
  var units = [];
  var groupIndex = {};
  for (var i = 0; i < pool.length; i++) {
    var q = pool[i];
    var key = (q && typeof q.stemGroup === 'string' && q.stemGroup) ? q.stemGroup : '';
    if (!key) {
      units.push({ key: '', items: [q] });
      continue;
    }
    if (groupIndex[key] === undefined) {
      groupIndex[key] = units.length;
      units.push({ key: key, items: [q] });
    } else {
      units[groupIndex[key]].items.push(q);
    }
  }
  return units;
}

/**
 * 从抽样单元中抽取约 count 道题（同组题不拆散、整组相邻）。
 * 组大于剩余名额时本轮跳过该组；若无任何组能放下，则从最小单元按顺序
 * 截取剩余名额（保证有题可练）。
 * @param {Array} units
 * @param {number} count
 * @param {Function|null} getUnitWeight 返回单元权重；null 时等概率
 * @returns {Array} 抽中的题目（已按单元顺序展开）
 */
function _pickPracticeUnits(units, count, getUnitWeight) {
  var picked = [];
  var remaining = Math.min(count, units.reduce(function (n, u) { return n + u.items.length; }, 0));
  var available = units.slice();
  var weightFn = (typeof getUnitWeight === 'function')
    ? function (unit) { return getUnitWeight(unit); }
    : function () { return 1; };

  while (remaining > 0 && available.length > 0) {
    var fit = available.filter(function (u) { return u.items.length <= remaining; });
    if (fit.length === 0) {
      // 所有整组都超过剩余名额：按单元大小升序，截取恰好填满的部分
      available.sort(function (a, b) { return a.items.length - b.items.length; });
      var tail = available[0];
      picked = picked.concat(tail.items.slice(0, remaining));
      remaining = 0;
      break;
    }
    var chosen = null;
    var rnd = (typeof window !== 'undefined' && window.RatingCore && typeof window.RatingCore.weightedPick === 'function')
      ? window.RatingCore.weightedPick(fit, weightFn, 1)
      : [fit[Math.floor(Math.random() * fit.length)]];
    chosen = chosen || rnd[0] || fit[0];
    picked = picked.concat(chosen.items);
    remaining -= chosen.items.length;
    available = available.filter(function (u) { return u !== chosen; });
  }
  return picked;
}

function generateQuestionSet() {
  applyFilters();

  if (PracticeState.filteredQuestions.length === 0) {
    return [];
  }

  const count = Math.min(
    PracticeState.questionCount,
    PracticeState.filteredQuestions.length
  );

  // 排除已移入回收站的题目（低分题，用户不再刷到）
  const pool = PracticeState.filteredQuestions.filter(function (q) {
    return !_isRecycledQuestion(q);
  });
  if (pool.length === 0) return [];

  // 共用题干题目先折叠为抽样单元：整组被抽中时保持相邻，不被打散。
  const units = _buildPracticeUnits(pool);

  // 基于题目平滑评分（带中性先验，评分从中位起步）做加权抽取：
  // 高分题出现率最多 1.3 倍、低分题最低 0.7 倍，浮动受限避免两级分化。
  if (typeof window.RatingCore === 'object' && window.RatingCore.weightedPick) {
    const picked = _pickPracticeUnits(units, Math.min(count, pool.length), function (unit) {
      // 组权重 = 组内题目的平均出现率权重（避免单题评分绑架整组）
      var sum = 0;
      for (var i = 0; i < unit.items.length; i++) {
        const rating = _getQuestionRating(unit.items[i]);
        const score01 = window.RatingCore.wilsonScore(rating.up, rating.down);
        sum += window.RatingCore.ratingWeight(score01);
      }
      return unit.items.length > 0 ? sum / unit.items.length : 1;
    });
    return picked.map(preparePracticeQuestion);
  }

  // 兜底：等概率随机（组内保序，组间随机）
  const shuffledUnits = shuffle(units);
  const fallbackPicked = [];
  let fallbackLeft = count;
  shuffledUnits.forEach(function (unit) {
    if (fallbackLeft <= 0) return;
    if (unit.items.length <= fallbackLeft) {
      fallbackPicked.push.apply(fallbackPicked, unit.items);
      fallbackLeft -= unit.items.length;
    }
  });
  // 极端情况下（所有组都大于 count）截取最小单元的前 count 题
  if (fallbackPicked.length === 0 && shuffledUnits.length > 0) {
    const smallest = shuffledUnits.slice().sort(function (a, b) { return a.items.length - b.items.length; })[0];
    fallbackPicked.push.apply(fallbackPicked, smallest.items.slice(0, count));
  }
  return fallbackPicked.map(preparePracticeQuestion);
}

/**
 * 读取单题评分（点赞/点踩聚合）。storage.js 未加载时返回中性值。
 */

// M-01：显式挂载对外入口
window.loadPracticeQuestions = loadPracticeQuestions;
window.loadLeagueQuestions = loadLeagueQuestions;
window.loadLogicQuestions = loadLogicQuestions;
window.applyFilters = applyFilters;
window.generateQuestionSet = generateQuestionSet;

// 注册到全站唯一命名空间（window.BioQuest；旧全局别名保留）
(function () {
  var BQ = (typeof window !== 'undefined') ? (window.BioQuest = window.BioQuest || {}) : {};
  BQ.practice = BQ.practice || {};
  BQ.practice.data = { loadPracticeQuestions: loadPracticeQuestions, loadLeagueQuestions: loadLeagueQuestions, loadLogicQuestions: loadLogicQuestions, applyFilters: applyFilters, generateQuestionSet: generateQuestionSet };
})();
