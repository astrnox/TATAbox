/**
 * TATABOX — 版权与下架政策页（/rights）与数据口径页（/stats）
 * ------------------------------------------------------------
 * 页面内容全部来自 data/rights.json、data/catalog.json、data/stats.json、
 * data/answer-changes.json、data/real-papers.json（唯一事实源），避免文案漂移。
 * 仅注入一个 <style> 样式块（颜色走语义 token），无内联脚本，符合 CSP。
 * ============================================================
 */
(function (global) {
  'use strict';

  var STYLE_ID = 'legal-pages-style';

  function _esc(s) {
    if (typeof global.escapeHtml === 'function') return global.escapeHtml(s);
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function _injectStyles() {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '.legal-page{max-width:960px;margin:0 auto;padding:40px 20px 64px;font-family:var(--font-sans,sans-serif);color:var(--text-primary);line-height:1.75;}',
      '.legal-back{display:inline-flex;align-items:center;gap:6px;color:var(--accent-text);text-decoration:none;font-size:0.88rem;margin-bottom:20px;}',
      '.legal-card{background:var(--bg-surface);border:1px solid var(--border-subtle);border-radius:16px;padding:32px 36px 40px;box-shadow:var(--shadow-lg);}',
      '.legal-title{font-family:var(--font-serif,serif);font-size:1.7rem;color:var(--text-primary);margin:0 0 6px;}',
      '.legal-meta{color:var(--text-tertiary);font-size:0.82rem;margin:0 0 22px;}',
      '.legal-lead{font-size:0.92rem;color:var(--text-secondary);margin:0 0 18px;}',
      '.legal-section-title{font-family:var(--font-serif,serif);font-size:1.12rem;color:var(--text-primary);margin:26px 0 10px;}',
      '.legal-list{margin:0;padding-left:20px;font-size:0.9rem;color:var(--text-secondary);}',
      '.legal-list li{margin:6px 0;}',
      '.legal-note{font-size:0.84rem;color:var(--text-tertiary);margin-top:14px;}',
      '.legal-table-wrap{overflow-x:auto;margin:10px 0 6px;}',
      '.legal-table{width:100%;border-collapse:collapse;font-size:0.86rem;color:var(--text-primary);}',
      '.legal-table th,.legal-table td{border:1px solid var(--border-subtle);padding:8px 10px;text-align:left;vertical-align:top;}',
      '.legal-table th{background:var(--bg-subtle);font-weight:600;white-space:nowrap;}',
      '.legal-table a{color:var(--accent-text);}',
      '.legal-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:12px 0 18px;}',
      '.legal-stat{background:var(--bg-subtle);border:1px solid var(--border-subtle);border-radius:12px;padding:12px 14px;}',
      '.legal-stat-num{font-size:1.35rem;font-weight:700;color:var(--accent-text);font-variant-numeric:tabular-nums;}',
      '.legal-stat-label{font-size:0.78rem;color:var(--text-secondary);margin-top:2px;}',
      '.legal-actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:18px;}',
      '.legal-btn{display:inline-flex;align-items:center;gap:6px;padding:7px 14px;border-radius:999px;border:1px solid var(--accent-text);color:var(--accent-text);text-decoration:none;font-size:0.84rem;background:transparent;}',
      '.legal-btn:hover{background:var(--bg-subtle);}',
      '.legal-chip{display:inline-block;padding:1px 8px;border-radius:999px;font-size:0.75rem;border:1px solid var(--border-subtle);color:var(--text-secondary);}',
      '.legal-chip--warn{color:var(--color-error,#b91c1c);border-color:currentColor;}',
      '.legal-loading{display:flex;align-items:center;justify-content:center;gap:10px;padding:64px 20px;color:var(--text-secondary);}',
      '.legal-error{padding:24px;border:1px solid var(--border-subtle);border-radius:12px;color:var(--text-secondary);}',
      '@media (max-width:640px){.legal-page{padding:24px 14px 48px;}.legal-card{padding:22px 16px 28px;}.legal-title{font-size:1.4rem;}}'
    ].join('\n');
    document.head.appendChild(style);
  }

  function _loadingHtml(text) {
    return '<div class="legal-page"><div class="legal-loading"><span class="bq-spinner" role="status" aria-label="加载中"></span><span>' +
      _esc(text || '加载中…') + '</span></div></div>';
  }

  function _readJson(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    });
  }

  function _licenseText(spdx) {
    var s = String(spdx || '');
    if (s === 'CC-BY-NC-SA-4.0') return 'CC BY-NC-SA 4.0';
    if (/ThirdParty/i.test(s)) return '第三方版权 · 非商用';
    return s || '见政策说明';
  }

  /* ======================= /rights 版权与下架政策 ======================= */

  function renderRightsPage(target) {
    if (!target) return;
    _injectStyles();
    target.innerHTML = _loadingHtml('正在加载版权与下架政策…');
    var p = (global.BioQuestRights && typeof global.BioQuestRights.load === 'function')
      ? global.BioQuestRights.load()
      : _readJson('data/rights.json').catch(function () { return null; });
    Promise.resolve(p).then(function (cfg) {
      if (!target.isConnected) return;
      var pools = (cfg && cfg.pools) || {};
      var project = (cfg && cfg.project) || {};
      var order = ['league_pool', 'ibo_pool', 'provincial_pool', 'quiz', 'bank', 'logic'];
      var rows = order.map(function (key) {
        var pool = pools[key];
        if (!pool) return '';
        var srcLink = pool.source_url
          ? '<a href="' + _esc(pool.source_url) + '" target="_blank" rel="noopener">官方来源</a>'
          : '—';
        var hiddenChip = pool.hidden === true
          ? '<span class="legal-chip legal-chip--warn">已隐藏/下架</span>'
          : '<span class="legal-chip">正常展示</span>';
        return '<tr>' +
          '<td><strong>' + _esc(pool.label || key) + '</strong><div class="legal-note">' + _esc(pool.rights_holder || '') + '</div></td>' +
          '<td>' + _esc(_licenseText(pool.license_spdx)) + '</td>' +
          '<td>' + (pool.commercial_use_allowed === true ? '允许' : '不允许') + '</td>' +
          '<td>' + _esc(pool.attribution_text || '') + '</td>' +
          '<td>' + srcLink + '</td>' +
          '<td>' + hiddenChip + '</td>' +
        '</tr>';
      }).join('');

      var contact = project.contact || 'astrnox@163.com';
      var disclaimer = project.disclaimer ||
        'TATABOX 是独立学生开源项目，非官方考试机构；第三方真题版权归原主办方所有。';
      var takedown = project.takedown_policy ||
        '收到权利人要求后尽快隐藏或下架相关内容；不主张第三方真题版权，也不提供第三方真题的商业授权。';

      target.innerHTML =
        '<div class="legal-page">' +
          '<a class="legal-back" href="#/">← 返回首页</a>' +
          '<div class="legal-card">' +
            '<h1 class="legal-title">版权与下架政策</h1>' +
            '<p class="legal-meta">更新日期：' + _esc((cfg && cfg.updated_at) || '2026-12-28') + ' · 机器可读版本：<a href="data/rights.json" target="_blank" rel="noopener">data/rights.json</a></p>' +
            '<p class="legal-lead">' + _esc(disclaimer) + '</p>' +
            '<p class="legal-lead">' + _esc(takedown) + '</p>' +

            '<h2 class="legal-section-title">一、各题池权利归属</h2>' +
            '<div class="legal-table-wrap"><table class="legal-table">' +
              '<thead><tr><th>内容/题池</th><th>许可</th><th>商用</th><th>署名与说明</th><th>来源</th><th>当前状态</th></tr></thead>' +
              '<tbody>' + (rows || '<tr><td colspan="6">暂无题池登记</td></tr>') + '</tbody>' +
            '</table></div>' +
            '<p class="legal-note">「不允许商用」表示本项目未获得该来源的商业授权，也不代原权利人发放任何商业许可；代码采用 ' + _esc(project.code_license || 'MPL-2.0') + '，项目原创内容采用 ' + _esc(project.original_content_license || 'CC-BY-NC-SA-4.0') + '，第三方真题不适用上述许可。</p>' +

            '<h2 class="legal-section-title">二、我们不做什么</h2>' +
            '<ul class="legal-list">' +
              '<li>不声称拥有第三方真题的版权；</li>' +
              '<li>不向学校、辅导班、机构或个人出售第三方真题的商业授权；</li>' +
              '<li>不将第三方真题打包售卖；</li>' +
              '<li>不绕过权利人的反爬或访问限制批量抓取内容。</li>' +
            '</ul>' +

            '<h2 class="legal-section-title">三、下架与纠错流程</h2>' +
            '<ul class="legal-list">' +
              '<li>如果你是所托管内容的权利人或授权代表，请通过邮箱 <a href="mailto:' + _esc(contact) + '">' + _esc(contact) + '</a> 联系，说明来源、题目/页面范围与权利依据；</li>' +
              '<li>核实后我们会尽快隐藏或下架相关内容，并保留必要的处理记录；</li>' +
              '<li>整批来源可通过配置开关按来源整体隐藏（<code>data/rights.json</code> 中 <code>pools.&lt;key&gt;.hidden = true</code>，或运行 <code>node scripts/rights-toggle.js &lt;pool&gt; hide</code>）；</li>' +
              '<li>答案、解析、图片或来源标注有误，也欢迎通过 GitHub Issues 或上述邮箱反馈。</li>' +
            '</ul>' +

            '<h2 class="legal-section-title">四、相关页面与数据</h2>' +
            '<div class="legal-actions">' +
              '<a class="legal-btn" href="#/stats">数据口径 / 数字字典</a>' +
              '<a class="legal-btn" href="#/privacy">隐私政策</a>' +
              '<a class="legal-btn" href="data/rights.json" target="_blank" rel="noopener">下载 rights.json</a>' +
            '</div>' +
            '<p class="legal-note">本政策为项目运营者的善意说明，不构成法律意见。具体权利归属、授权范围与争议处理，以权利人正式答复及适用法律为准。</p>' +
          '</div>' +
        '</div>';
      try { if (typeof global.updatePageTitle === 'function') global.updatePageTitle('/rights'); } catch (e) {}
    }).catch(function () {
      if (!target.isConnected) return;
      target.innerHTML = '<div class="legal-page"><div class="legal-card"><h1 class="legal-title">版权与下架政策</h1>' +
        '<div class="legal-error">暂时无法加载版权配置。TATABOX 是非官方学生开源项目，第三方真题版权归原主办方所有；如需下架或纠错请联系 astrnox@163.com。</div>' +
        '<div class="legal-actions"><a class="legal-btn" href="#/">返回首页</a><a class="legal-btn" href="data/rights.json" target="_blank" rel="noopener">查看 rights.json</a></div></div></div>';
    });
  }

  /* ======================= /stats 数据口径 / 数字字典 ======================= */

  function _fmt(n) {
    var v = Number(n);
    if (!isFinite(v)) return '0';
    return v.toLocaleString('en-US');
  }

  function _renderStatsHtml(catalog, stats, changes, papers) {
    var c = catalog || {};
    var s = stats || {};
    var sources = s.question_sources || {};
    var pools = Array.isArray(c.pools) && c.pools.length ? c.pools : [
      { key: 'league_pool', label: '联赛真题池', count: sources.league_pool, entry: '练习页 · CnBO 联赛真题', note: 'resource/all.json' },
      { key: 'ibo_pool', label: 'IBO 真题池', count: sources.ibo_pool, entry: '练习页 · IBO 真题', note: 'resource/ibo.json' },
      { key: 'provincial_pool', label: '四川初赛池', count: sources.provincial_pool, entry: '练习页 · 省初赛', note: 'resource/provincial.json' },
      { key: 'quiz', label: '站内原创/改写题池', count: sources.quiz, entry: '练习页', note: 'data/quiz.json' },
      { key: 'bank', label: '分片题库 / 每日联赛', count: sources.bank, entry: '模块练习 / 每日亿题', note: 'data/bank/' },
      { key: 'logic', label: '逻辑推理题', count: sources.logic, entry: '练习页 · 逻辑推理', note: 'data/logic_questions.json' }
    ];
    var poolRows = pools.map(function (pool) {
      return '<tr><td><strong>' + _esc(pool.label || pool.key) + '</strong></td>' +
        '<td>' + _fmt(pool.count) + '</td>' +
        '<td>' + _esc(pool.entry || '') + '</td>' +
        '<td>' + _esc(pool.note || '') + '</td></tr>';
    }).join('');

    var formulas = Array.isArray(c.formulas) ? c.formulas : [];
    var formulaHtml = formulas.length
      ? '<ul class="legal-list">' + formulas.map(function (f) {
          var expr = String(f.expression || '').replace(/\d+/g, function (n) { return _fmt(n); });
          return '<li><code>' + _esc(expr) + '</code> — ' + _esc(f.note || '') + '</li>';
        }).join('') + '</ul>'
      : '<p class="legal-lead">' + _esc((s.notes || []).join('；')) + '</p>';

    var rules = Array.isArray(c.score_rules) ? c.score_rules : [
      { scene: '联赛模考 / 练习 MTF', rule: '4 子项：全对 2 分、对 3 个 1 分、对 2 个 0.2 分、其余 0 分', source: 'QuestionModel.LEAGUE_SCORE_TABLE' },
      { scene: '每日一题', rule: '每个子项 1 分（4 子项满分 4 分）', source: 'QuestionModel.gradeQuestion(q, ua, "daily")' },
      { scene: 'IBO 4 子项', rule: '3 对 0.5 分、4 对 1.0 分', source: 'QuestionModel.IBO_SCORE_TABLE_4' },
      { scene: 'IBO 5 子项', rule: '3 对 0.25、4 对 0.75、5 对 1.25', source: 'QuestionModel.IBO_SCORE_TABLE_5' }
    ];
    var ruleRows = rules.map(function (r) {
      return '<tr><td>' + _esc(r.scene) + '</td><td>' + _esc(r.rule) + '</td><td><code>' + _esc(r.source) + '</code></td></tr>';
    }).join('');

    var paperList = Array.isArray(papers) ? papers : [];
    var paperRows = paperList.map(function (p) {
      var status = p.supported && p.complete ? '可开考' : '暂不支持机考';
      var answerVer = p.answer_status === 'provisional' ? '评议稿' : (p.answer_status === 'voided' ? '已作废' : '最终');
      var notice = p.official_notice_url
        ? '<a href="' + _esc(p.official_notice_url) + '" target="_blank" rel="noopener">官方通知</a>'
        : '—';
      return '<tr><td>' + _esc(String(p.year || p.key || '')) + ' 年</td>' +
        '<td>' + _esc(String(p.expected_count != null ? p.expected_count : '—')) + '</td>' +
        '<td>' + _esc(String(p.actual_count != null ? p.actual_count : '—')) + '</td>' +
        '<td>' + _esc(String(p.voided_count != null ? p.voided_count : 0)) + '</td>' +
        '<td>' + _esc(String(p.format || '')) + '</td>' +
        '<td>' + answerVer + '</td>' +
        '<td>' + _esc(status) + '</td>' +
        '<td>' + notice + '</td></tr>';
    }).join('');

    var changeList = (changes && Array.isArray(changes.changes)) ? changes.changes : [];
    var changeHtml = changeList.length
      ? '<div class="legal-table-wrap"><table class="legal-table"><thead><tr><th>题目 ID</th><th>变更</th><th>生效日期</th><th>说明</th></tr></thead><tbody>' +
        changeList.map(function (ch) {
          return '<tr><td><code>' + _esc(ch.question_id || ch.questionId || '') + '</code></td>' +
            '<td>' + _esc(JSON.stringify(ch.after != null ? ch.after : (ch.new_answer != null ? ch.new_answer : ch.answer))) + '</td>' +
            '<td>' + _esc(ch.effective_at || ch.date || '') + '</td>' +
            '<td>' + _esc(ch.note || ch.reason || '') + '</td></tr>';
        }).join('') + '</tbody></table></div>'
      : '<p class="legal-lead">当前没有登记官方答案变更/作废记录；若后续出现官方评议稿或勘误，会在此页与 <code>data/answer-changes.json</code> 同步公开。</p>';

    return '<div class="legal-page">' +
      '<a class="legal-back" href="#/">← 返回首页</a>' +
      '<div class="legal-card">' +
        '<h1 class="legal-title">数据口径 · 数字字典</h1>' +
        '<p class="legal-meta">更新日期：' + _esc(s.site_updated_at || c.generated_at || '') + ' · 站点版本：' + _esc(s.site_version || '') + '</p>' +
        '<p class="legal-lead">首页、练习页与本页使用同一份数据源（<code>data/stats.json</code> / <code>data/catalog.json</code>），下面解释每个数字的来源与差额。</p>' +
        '<div class="legal-grid">' +
          '<div class="legal-stat"><div class="legal-stat-num">' + _fmt(c.unique_questions != null ? c.unique_questions : s.unique_questions) + '</div><div class="legal-stat-label">可练题总数（去重）</div></div>' +
          '<div class="legal-stat"><div class="legal-stat-num">' + _fmt(sources.league_pool) + '</div><div class="legal-stat-label">CnBO 联赛真题</div></div>' +
          '<div class="legal-stat"><div class="legal-stat-num">' + _fmt(c.daily_league_questions != null ? c.daily_league_questions : s.daily_league_questions) + '</div><div class="legal-stat-label">每日联赛题（DL-）</div></div>' +
          '<div class="legal-stat"><div class="legal-stat-num">' + _fmt(c.practice_visible_questions != null ? c.practice_visible_questions : s.practice_visible_questions) + '</div><div class="legal-stat-label">练习页当前可见</div></div>' +
        '</div>' +

        '<h2 class="legal-section-title">一、题量怎么算</h2>' +
        formulaHtml +
        '<div class="legal-table-wrap"><table class="legal-table">' +
          '<thead><tr><th>题池</th><th>数量</th><th>入口</th><th>数据源 / 说明</th></tr></thead>' +
          '<tbody>' + poolRows + '</tbody>' +
        '</table></div>' +
        '<p class="legal-note">`manifest_total_questions=' + _esc(String(s.manifest_total_questions != null ? s.manifest_total_questions : '')) + '` 仅统计 shard（manifest/index/bank）体系的 MTF 题，不等于全站题库。</p>' +

        '<h2 class="legal-section-title">二、官方卷格式（2024–2026）</h2>' +
        (paperRows
          ? '<div class="legal-table-wrap"><table class="legal-table"><thead><tr><th>年份</th><th>官方题量</th><th>池内题量</th><th>作废</th><th>题型</th><th>答案版本</th><th>状态</th><th>官方通知</th></tr></thead><tbody>' + paperRows + '</tbody></table></div>'
          : '<p class="legal-lead">暂无官方卷元数据。</p>') +

        '<h2 class="legal-section-title">三、计分口径</h2>' +
        '<div class="legal-table-wrap"><table class="legal-table"><thead><tr><th>场景</th><th>计分规则</th><th>唯一实现</th></tr></thead><tbody>' + ruleRows + '</tbody></table></div>' +

        '<h2 class="legal-section-title">四、官方答案与规则变更</h2>' +
        changeHtml +
        '<p class="legal-note">变更流程见 <code>docs/官方答案变更流程.md</code>；历史作答会按变更自动重算并同步错题本。</p>' +

        '<h2 class="legal-section-title">五、下载与相关页面</h2>' +
        '<div class="legal-actions">' +
          '<a class="legal-btn" href="data/catalog.json" target="_blank" rel="noopener">下载 catalog.json</a>' +
          '<a class="legal-btn" href="data/stats.json" target="_blank" rel="noopener">下载 stats.json</a>' +
          '<a class="legal-btn" href="data/answer-changes.json" target="_blank" rel="noopener">下载 answer-changes.json</a>' +
          '<a class="legal-btn" href="#/rights">版权与下架政策</a>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function renderStatsPage(target) {
    if (!target) return;
    _injectStyles();
    target.innerHTML = _loadingHtml('正在加载数据口径…');
    Promise.all([
      _readJson('data/catalog.json').catch(function () { return null; }),
      _readJson('data/stats.json').catch(function () { return null; }),
      _readJson('data/answer-changes.json').catch(function () { return null; }),
      _readJson('data/real-papers.json').catch(function () { return null; })
    ]).then(function (arr) {
      if (!target.isConnected) return;
      var catalog = arr[0];
      var stats = arr[1];
      var changes = arr[2];
      var papersData = arr[3];
      var papers = (papersData && Array.isArray(papersData.papers)) ? papersData.papers : [];
      if (!catalog && !stats) {
        target.innerHTML = '<div class="legal-page"><div class="legal-card"><h1 class="legal-title">数据口径 · 数字字典</h1>' +
          '<div class="legal-error">暂时无法加载数据口径文件，请稍后重试。</div>' +
          '<div class="legal-actions"><a class="legal-btn" href="#/">返回首页</a><a class="legal-btn" href="data/stats.json" target="_blank" rel="noopener">查看 stats.json</a></div></div></div>';
        return;
      }
      target.innerHTML = _renderStatsHtml(catalog, stats, changes, papers);
      try { if (typeof global.updatePageTitle === 'function') global.updatePageTitle('/stats'); } catch (e) {}
    }).catch(function () {
      if (!target.isConnected) return;
      target.innerHTML = '<div class="legal-page"><div class="legal-card"><h1 class="legal-title">数据口径 · 数字字典</h1>' +
        '<div class="legal-error">加载数据口径失败，请刷新重试。</div></div></div>';
    });
  }

  global.renderRightsPage = renderRightsPage;
  global.renderStatsPage = renderStatsPage;

  var BQ = (global.BioQuest = global.BioQuest || {});
  BQ.app = BQ.app || {};
  BQ.app.legalPages = { renderRightsPage: renderRightsPage, renderStatsPage: renderStatsPage };
})(typeof window !== 'undefined' ? window : globalThis);
