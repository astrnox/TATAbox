/**
 * TATABOX — 版权与来源配置（P0-1）
 * ------------------------------------------------------------
 * 读取 data/rights.json（唯一事实源），供：
 *   1) /rights 版权与下架政策页渲染；
 *   2) 练习页按来源「一键隐藏/下架」开关（pools.<key>.hidden）；
 *   3) 题目详情显示「来源/许可」小徽章。
 *
 * 约定：不阻塞主流程；配置加载失败时回退到内置默认文案。
 * ============================================================
 */
(function (global) {
  'use strict';

  var RIGHTS_URL = 'data/rights.json';
  var _config = null;
  var _loading = null;

  var DEFAULT_POOLS = {
    league_pool: {
      label: '全国中学生生物学联赛真题池',
      rights_holder: '中国动物学会、中国植物学会、全国中学生生物学竞赛委员会（原主办方）',
      license_spdx: 'LicenseRef-ThirdParty-AllRightsReserved',
      commercial_use_allowed: false,
      attribution_text: '全国中学生生物学联赛试题版权归原主办方所有；TATABOX 仅做结构化整理与学习用途托管。',
      takedown_on_request: true,
      hidden: false
    },
    ibo_pool: {
      label: 'IBO 真题池',
      rights_holder: 'International Biology Olympiad (IBO)',
      license_spdx: 'CC-BY-NC-SA-4.0',
      commercial_use_allowed: false,
      attribution_text: 'IBO 2018 理论考试；CC BY-NC-SA 4.0；TATABOX 非 IBO 官方平台。',
      takedown_on_request: true,
      hidden: false
    },
    provincial_pool: {
      label: '四川初赛池',
      rights_holder: '四川省中学生生物学竞赛原主办方',
      license_spdx: 'LicenseRef-ThirdParty-AllRightsReserved',
      commercial_use_allowed: false,
      attribution_text: '四川省初赛试题版权归原主办方所有；TATABOX 仅做学习用途整理。',
      takedown_on_request: true,
      hidden: false
    },
    quiz: {
      label: '站内原创/改写题池',
      rights_holder: 'TATABOX 项目及贡献者',
      license_spdx: 'CC-BY-NC-SA-4.0',
      commercial_use_allowed: false,
      attribution_text: 'TATABOX 原创/改写题目，CC BY-NC-SA 4.0。',
      takedown_on_request: true,
      hidden: false
    },
    bank: {
      label: '分片题库/每日联赛',
      rights_holder: 'TATABOX 项目及贡献者（原创/改写部分）',
      license_spdx: 'CC-BY-NC-SA-4.0',
      commercial_use_allowed: false,
      attribution_text: 'TATABOX 原创/改写题目，CC BY-NC-SA 4.0；如单题标注第三方来源，以单题标注为准。',
      takedown_on_request: true,
      hidden: false
    },
    logic: {
      label: '逻辑推理题',
      rights_holder: 'TATABOX 项目及贡献者',
      license_spdx: 'CC-BY-NC-SA-4.0',
      commercial_use_allowed: false,
      attribution_text: 'TATABOX 原创逻辑推理题，CC BY-NC-SA 4.0。',
      takedown_on_request: true,
      hidden: false
    }
  };

  function load() {
    if (_config) return Promise.resolve(_config);
    if (_loading) return _loading;
    _loading = fetch(RIGHTS_URL, { cache: 'no-cache' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        _config = data && typeof data === 'object' ? data : { pools: {} };
        return _config;
      })
      .catch(function () {
        _config = { project: null, pools: {} };
        return _config;
      })
      .then(function (cfg) {
        _loading = null;
        return cfg;
      });
    return _loading;
  }

  function getConfig() {
    return _config;
  }

  function getPool(key) {
    var cfg = _config;
    if (cfg && cfg.pools && cfg.pools[key]) return cfg.pools[key];
    return DEFAULT_POOLS[key] || null;
  }

  function isHidden(key) {
    var pool = getPool(key);
    return !!(pool && pool.hidden === true);
  }

  /** 题目 → 题池 key（与 data/rights.json 的 pools 键一致） */
  function poolForQuestion(q) {
    if (!q || typeof q !== 'object') return 'quiz';
    var comp = String(q.competition || '');
    if (comp === 'CnBO' || comp === 'cnbo') return 'league_pool';
    if (comp === 'IBO' || comp === 'ibo') return 'ibo_pool';
    var tags = Array.isArray(q.tags) ? q.tags : [];
    if (tags.indexOf('cnbo_league') >= 0) return 'league_pool';
    if (tags.indexOf('ibo') >= 0) return 'ibo_pool';
    if (tags.indexOf('provincial') >= 0 || comp === 'SC-Prelim' || /初赛|省赛/.test(String(q.source || ''))) {
      return 'provincial_pool';
    }
    if (q.category === 'logic' || q.sourceType === 'logic') return 'logic';
    return 'quiz';
  }

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function _shortLicense(spdx) {
    var s = String(spdx || '');
    if (s === 'CC-BY-NC-SA-4.0') return 'CC BY-NC-SA 4.0';
    if (/ThirdParty/i.test(s)) return '版权归原主办方';
    return s || '许可见政策页';
  }

  /** 题目详情「来源/许可」小徽章（可点击进入 /rights） */
  function badgeHtml(q) {
    var key = poolForQuestion(q);
    var pool = getPool(key) || DEFAULT_POOLS[key] || {};
    var label;
    if (key === 'league_pool') label = '非官方 · ' + _shortLicense(pool.license_spdx);
    else if (key === 'ibo_pool') label = 'IBO · ' + _shortLicense(pool.license_spdx);
    else if (key === 'provincial_pool') label = '省初赛 · ' + _shortLicense(pool.license_spdx);
    else label = 'TATABOX 原创 · ' + _shortLicense(pool.license_spdx);
    var title = (pool.attribution_text || '') + ' 点击查看版权与下架政策';
    return '<a href="#/rights" class="tag tag--outline" data-rights-badge="' + _esc(key) + '"' +
      ' title="' + _esc(title) + '" style="text-decoration:none;cursor:pointer;">' +
      _esc(label) + '</a>';
  }

  global.BioQuestRights = {
    load: load,
    getConfig: getConfig,
    getPool: getPool,
    isHidden: isHidden,
    poolForQuestion: poolForQuestion,
    badgeHtml: badgeHtml,
    DEFAULT_POOLS: DEFAULT_POOLS
  };

  // 启动即预取（小文件），保证题目详情徽章与来源开关尽快拿到配置
  try { load(); } catch (e) { /* ignore */ }
})(typeof window !== 'undefined' ? window : globalThis);
