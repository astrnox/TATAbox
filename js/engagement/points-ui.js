/**
 * ============================================================
 * TATABOX — 信用中心 & 信用排行榜
 * 信用点（CR）是社区对用户信任程度的量化，不是经验值、也不是货币。
 * 通过符合社区期望的行为赢得信任，消费信任以做出对社区影响更大的行为。
 * 依赖：user.js（getPoints/getPointsDetail/getPointsLevel）
 *       supabase-client.js（getPointsLeaderboard）
 * ============================================================
 */
(function (root) {
  'use strict';

  var escapeHtml = root.escapeHtml; // 规范实现见 js/core/utils.js（Q-01 统一）

  function _getBalance() {
    return (typeof root.getPoints === 'function') ? root.getPoints() : 60;
  }

  function _getLevel(pts) {
    var p = (typeof pts === 'number' && isFinite(pts)) ? pts : _getBalance();
    return (typeof root.getPointsLevel === 'function') ? root.getPointsLevel(p) : { label: '基本信任', title: '基本信任', color: '#5a7d5c' };
  }

  // 信用中心可能被直接深链打开（#/credit），此时 user-points.js / sb-gamify.js
  // 尚未加载。先补齐这两个依赖，避免用 fallback 60/100 渲染出与「我的」不同的数字。
  function _ensureCreditModules() {
    var loader = (typeof root.loadScriptOnce === 'function') ? root.loadScriptOnce : null;
    var base = (typeof root.__jsBase === 'string') ? root.__jsBase : '';
    var tasks = [];

    if (typeof root.getPoints !== 'function' || typeof root.getPointsDetail !== 'function') {
      if (loader) {
        tasks.push(loader(base + 'js/pages/user-points.js?v=20261205a', {
          verify: function () { return typeof root.getPoints === 'function'; }
        }).catch(function () { return null; }));
      }
    }
    // sb-gamify.js -> getCreditSnapshot / getUserPoints
    if (typeof root.getCreditSnapshot !== 'function' && typeof _ensurePointsService === 'function') {
      tasks.push(_ensurePointsService());
    }
    return tasks.length ? Promise.all(tasks) : Promise.resolve();
  }

  // 信用指数的权威值在云端 profiles.points —— 信用排行榜读的就是这个字段。
  // 本地 getPoints() 是「带衰减的离线模型」，两者口径不同，直接用本地值会让
  // 同一用户在信用中心和排行榜出现两个数字。登录态优先用云端值，未登录才回退本地。
  // 这里统一走 sb-gamify.js 的 getCreditSnapshot()（「我的」顶部徽标同源），
  // 避免两个页面各自实现一套云端读取逻辑而出现口径漂移。
  function _getCreditSnapshot() {
    return new Promise(function (resolve) {
      if (typeof root.getCreditSnapshot === 'function') {
        root.getCreditSnapshot().then(function (snap) {
          if (snap && typeof snap.points === 'number') { resolve(snap); return; }
          resolve(_fallbackSnapshot());
        }).catch(function () { resolve(_fallbackSnapshot()); });
        return;
      }
      // 旧加载链兜底：直接读云端，失败回退本地
      _getCloudPoints().then(function (points) {
        resolve({ points: points, localPoints: _getBalance(), cloudPoints: null, source: 'local', level: _getLevel(points) });
      });
    });
  }

  function _fallbackSnapshot() {
    var p = _getBalance();
    return { points: p, localPoints: p, cloudPoints: null, source: 'local', level: _getLevel(p) };
  }

  function _getCloudPoints() {
    return new Promise(function (resolve) {
      var fallback = _getBalance();
      try {
        var sb = (typeof root.getSupabase === 'function') ? root.getSupabase() : null;
        var me = (typeof root.getCurrentUser === 'function') ? root.getCurrentUser() : null;
        if (!sb || !me || !me.id || me.isGuest) { resolve(fallback); return; }
        sb.from('profiles').select('points').eq('id', me.id).maybeSingle().then(function (res) {
          var d = res && res.data;
          resolve((d && typeof d.points === 'number') ? Math.round(d.points * 10) / 10 : fallback);
        }).catch(function () { resolve(fallback); });
      } catch (e) {
        resolve(fallback);
      }
    });
  }

  function _renderHistory(history) {
    if (!history || history.length === 0) {
      // Issue #125：统一「温暖空状态」组件（加载失败时回退原有提示）
      if (root.BioQuest && typeof root.BioQuest.emptyStateHTML === 'function') {
        return root.BioQuest.emptyStateHTML({
          title: '暂无信用变动记录',
          hint: '答对题目、每日签到、发布帖子等行为会在这里留下记录'
        });
      }
      return '<div style="text-align:center;padding:24px;color:var(--text-muted);">暂无信用变动记录</div>';
    }
    var REASONS = {
      ANSWER_CORRECT: '答对题目', ANSWER_WRONG: '答题鼓励', DAILY_LOGIN: '每日签到',
      POST: '发布帖子', COMMENT: '发表评论', SPAM: '违规扣减', BAD_SPEECH: '不当言论扣减',
      FALSE_REPORT_SINGLE: '异常举报扣减', FALSE_REPORT_REPEAT: '多次异常举报扣减',
      BOUNTY: '发布悬赏消耗', BOUNTY_ACCEPTED: '悬赏回答被采纳'
    };
    var fmtTime = function (ts) {
      try {
        var d = new Date(ts);
        var m = ('0' + (d.getMonth() + 1)).slice(-2);
        var day = ('0' + d.getDate()).slice(-2);
        return d.getFullYear() + '-' + m + '-' + day;
      } catch (e) { return ''; }
    };
    var html = '<div style="display:flex;flex-direction:column;gap:8px;">';
    history.forEach(function (h) {
      var label = REASONS[h.reason] || h.reason || '信任变动';
      var amt = typeof h.amount === 'number' ? h.amount : 0;
      var color = amt >= 0 ? 'var(--color-success,#3a8c5c)' : 'var(--color-error,#c0553a)';
      html += '<div style="display:flex;align-items:center;justify-content:space-between;padding:10px 14px;background:var(--surface-secondary,#faf7f2);border:1px solid var(--border-light,#ece8e1);border-radius:12px;gap:10px;flex-wrap:wrap;">' +
        '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">' +
          '<span style="font-size:0.78rem;color:var(--text-muted);font-family:var(--font-mono,monospace);min-width:80px;">' + fmtTime(h.ts) + '</span>' +
          '<span style="font-size:0.85rem;color:var(--text-primary);">' + escapeHtml(label) + '</span>' +
        '</div>' +
        '<span style="font-size:0.9rem;font-weight:700;color:' + color + ';">' + (amt > 0 ? '+' : '') + amt + '</span>' +
      '</div>';
    });
    html += '</div>';
    return html;
  }

  // 信用中心：展示信用指数、信任等级、信用变动明细（无任何商品兑换）
  function initCreditCenter(target) {
    if (!target) return;
    target.innerHTML = '<div class="bq-panel-narrow">加载信用数据...</div>';
    // 信用变化（打卡/答题/签到等）时自动刷新当前信用中心，保持数字实时一致
    if (!root.__creditCenterLiveBound) {
      root.__creditCenterLiveBound = true;
      root.addEventListener('bq:credit-changed', function () {
        var el = document.getElementById('page-content');
        if (!el || !el.contains(target) || !target.isConnected) return;
        _getCreditSnapshot().then(function (snap) { renderCreditCenter(target, snap); }).catch(function () {});
      });
    }
    // 先补齐依赖再取统一信用快照，保证与「我的」顶部徽标、排行榜同一口径
    _ensureCreditModules().then(function () {
      return _getCreditSnapshot();
    }).then(function (snap) {
      renderCreditCenter(target, snap);
    }).catch(function () {
      renderCreditCenter(target, _fallbackSnapshot());
    });
  }

  function renderCreditCenter(target, snapshot) {
    // 兼容旧调用：第二个参数直接传数字时按云端值处理
    var snap = (snapshot && typeof snapshot === 'object')
      ? snapshot
      : { points: (typeof snapshot === 'number' ? snapshot : _getBalance()), localPoints: null, cloudPoints: null, source: 'local' };
    var balance = Math.round(Number(snap.points || 0) * 10) / 10;
    var level = snap.level || _getLevel(balance);
    var detail = (typeof root.getPointsDetail === 'function') ? root.getPointsDetail() : { history: [] };

    var sourceLabel = snap.source === 'cloud' ? '云端同步' : '本地离线';
    var loggedIn = (typeof root.isLoggedIn === 'function') && root.isLoggedIn();
    var sourceHint = snap.source === 'cloud'
      ? '与信用排行榜使用同一份云端数据'
      : (loggedIn
        ? '云端暂时不可用，当前显示本机值；联网后会自动合并为较高值'
        : '登录后会自动与云端合并（取较高值），不会丢失本地积累');

    // 云端与本地口径不一致时，坦白告知差异来源，避免用户以为「两个页面数字对不上」
    var diffNote = '';
    if (typeof snap.localPoints === 'number' && snap.source === 'cloud' &&
        Math.abs(snap.localPoints - balance) >= 0.1) {
      diffNote = '<div style="margin-top:10px;padding:9px 12px;border-radius:10px;background:rgba(196,149,106,0.1);border:1px solid rgba(196,149,106,0.25);font-size:0.78rem;color:var(--text-secondary,#4a4a4a);line-height:1.6;">' +
        '本机离线信用为 <strong>' + Math.round(snap.localPoints * 10) / 10 + '</strong>，云端为 <strong>' + balance + '</strong>。' +
        '登录后会自动合并为较高值；当前页面与「我的」均显示云端值。' +
      '</div>';
    }

    var nextHint = level.nextAt
      ? '再获得 <strong>' + Math.max(0, Math.round((level.nextAt - balance) * 10) / 10) + '</strong> 信用即可升至下一等级'
      : '已达最高信任等级，继续保持';

    target.innerHTML = '<div style="max-width:860px;margin:0 auto;padding:24px 20px 80px;">' +
      '<h1 style="margin:0 0 4px;font-family:var(--font-serif,serif);color:var(--color-deep);">信用中心</h1>' +
      '<p style="margin:0 0 20px;color:var(--text-muted);font-size:0.9rem;line-height:1.7;">信用指数（CR）衡量你在社区中的可靠程度，不是经验值也不是货币：每日打卡、认真完成练习、提交有效反馈会积累信任；违规会扣减，但约一周后会逐渐淡出，改正后可以慢慢恢复。</p>' +

      '<div style="display:flex;gap:16px;flex-wrap:wrap;margin-bottom:20px;">' +
        '<div style="flex:1;min-width:220px;background:var(--color-sage,#5a7d5c);color:#fff;border-radius:16px;padding:24px;box-shadow:var(--shadow-md);">' +
          '<div style="font-size:0.85rem;opacity:0.85;display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
            '<span>当前信用指数（CR）</span>' +
            '<span style="font-size:0.7rem;font-weight:600;padding:2px 8px;border-radius:10px;background:rgba(255,255,255,0.2);">' + sourceLabel + '</span>' +
          '</div>' +
          '<div style="font-size:2.4rem;font-weight:700;margin:4px 0;">' + balance + '</div>' +
          '<div style="font-size:0.9rem;opacity:0.95;">' + level.title + '</div>' +
          '<div style="font-size:0.74rem;opacity:0.8;margin-top:8px;">' + sourceHint + '</div>' +
          diffNote +
        '</div>' +
        '<div style="flex:1;min-width:220px;background:var(--surface-primary,#fff);border:1px solid var(--border-light,#ece8e1);border-radius:16px;padding:24px;box-shadow:var(--shadow-sm);">' +
          '<div style="font-size:0.85rem;color:var(--text-muted);margin-bottom:8px;">信任等级进度</div>' +
          (level.nextAt
            ? '<div style="font-size:0.9rem;color:var(--text-secondary);margin-bottom:8px;">' + nextHint + '</div>' +
              '<div style="height:8px;background:var(--border-light,#ece8e1);border-radius:16px;overflow:hidden;">' +
                '<div style="width:' + Math.round(level.progress * 100) + '%;height:100%;background:' + level.color + ';border-radius:16px;transition:width 0.4s ease;"></div>' +
              '</div>' +
              '<div style="display:flex;justify-content:space-between;font-size:0.72rem;color:var(--text-muted);margin-top:6px;"><span>' + level.min + '</span><span>' + level.nextAt + '</span></div>'
            : '<div style="font-size:0.9rem;color:var(--color-success,#3a8c5c);">已达最高信任等级</div>') +
        '</div>' +
      '</div>' +

      '<div style="background:var(--surface-primary,#fff);border:1px solid var(--border-light,#ece8e1);border-radius:16px;padding:20px;box-shadow:var(--shadow-sm);">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;gap:10px;flex-wrap:wrap;">' +
          '<div style="font-size:1rem;font-weight:600;color:var(--color-deep,#1a3a2a);">信用变动明细</div>' +
          '<a href="#/credit-leaderboard" style="font-size:0.85rem;color:var(--color-sage,#5a7d5c);text-decoration:none;">信用排行榜 →</a>' +
        '</div>' +
        '<div style="font-size:0.78rem;color:var(--text-muted);margin:-4px 0 12px;line-height:1.7;">小贴士：每日打卡 +1；练习答对/答错都有少量积累（每日封顶）；有效反馈 +5；违规扣减会随时间淡出。</div>' +
        _renderHistory(detail.history) +
      '</div>' +
    '</div>';
  }

  // getPointsLeaderboard 定义在 js/core/sb-gamify.js，而后者只在 Supabase SDK
  // 可用时由 app-auth 的加载链注入。SDK 缺失、链路中超时或个别脚本被限流时，
  // 榜单页会只剩「服务未加载」。这里补一次懒加载，失败再降级提示。
  // 等待 app-auth 链路完成 supabase-client 加载（深链直达信用排行榜时可能尚未就绪）。
  // getPointsLeaderboard 依赖全局 getSupabase，早于它调用会直接抛 ReferenceError。
  function _waitForSupabase(timeoutMs) {
    if (typeof root.getSupabase === 'function') return Promise.resolve(true);
    return new Promise(function (resolve) {
      var started = Date.now();
      var timer = setInterval(function () {
        if (typeof root.getSupabase === 'function') {
          clearInterval(timer);
          resolve(true);
        } else if (Date.now() - started >= (timeoutMs || 6000)) {
          clearInterval(timer);
          resolve(false);
        }
      }, 120);
    });
  }

  function _ensurePointsService() {
    if (typeof root.getPointsLeaderboard === 'function' && typeof root.getSupabase === 'function') {
      return Promise.resolve(true);
    }
    if (root.__pointsServicePromise) return root.__pointsServicePromise;

    var loader = (typeof root.loadScriptOnce === 'function') ? root.loadScriptOnce : null;
    if (!loader) return Promise.resolve(false);

    var base = (typeof root.__jsBase === 'string') ? root.__jsBase : '';
    root.__pointsServicePromise = _waitForSupabase(6000).then(function (ready) {
      if (!ready) return false;
      if (typeof root.getPointsLeaderboard === 'function') return true;
      return loader(base + 'js/core/sb-gamify.js?v=20261013a', {
        verify: function () { return typeof root.getPointsLeaderboard === 'function'; }
      }).then(function () {
        return typeof root.getPointsLeaderboard === 'function';
      });
    }).catch(function () {
      root.__pointsServicePromise = null;
      return false;
    });
    return root.__pointsServicePromise;
  }

  // 信用排行榜：按信用指数降序
  function initCreditLeaderboard(target) {
    if (!target) return;
    target.innerHTML = '<div class="bq-panel-narrow">加载信用排行...</div>';

    var fn = (typeof root.getPointsLeaderboard === 'function') ? root.getPointsLeaderboard : null;
    var serviceReady = !!fn && typeof root.getSupabase === 'function';
    if (!serviceReady) {
      _ensurePointsService().then(function (ok) {
        if (!ok) {
          target.innerHTML = '<div class="bq-panel-narrow">信用排行榜暂时无法连接，请检查网络后刷新重试</div>';
          return;
        }
        initCreditLeaderboard(target);
      });
      return;
    }

    fn(100).then(async function (list) {
      var me = (typeof root.getCurrentUser === 'function') ? root.getCurrentUser() : null;
      var myId = me ? me.id : null;
      // 与榜单同一数据源：云端 profiles.points
      var myPoints = await _getCloudPoints();

      var rows = (list || []).map(function (item, i) {
        var rankClass = String(i + 1);
        var rankColor = i === 0 ? 'var(--color-amber,#c4956a)' : (i < 3 ? 'var(--color-sage,#5a7d5c)' : 'var(--color-deep,#1a3a2a)');
        var isMe = myId && item.id === myId;
        var lv = item.level || { title: '基本信任', color: '#5a7d5c' };
        return '<div style="display:flex;align-items:center;gap:12px;padding:12px 16px;background:' + (isMe ? 'rgba(196,149,106,0.12)' : 'var(--surface-primary,#fff)') + ';border:1px solid ' + (isMe ? 'var(--color-amber,#c4956a)' : 'var(--border-light,#ece8e1)') + ';border-radius:12px;margin-bottom:8px;">' +
          '<span style="width:40px;font-size:1.2rem;font-weight:700;color:' + rankColor + ';text-align:center;">' + rankClass + '</span>' +
          '<span style="flex:1;font-size:0.95rem;font-weight:600;color:var(--text-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + escapeHtml(item.display_name || item.username || '匿名用户') + '</span>' +
          '<span style="font-size:0.8rem;color:' + lv.color + ';white-space:nowrap;">' + lv.title + '</span>' +
          '<span style="font-size:1rem;font-weight:700;color:var(--color-amber,#c4956a);min-width:70px;text-align:right;">' + item.points + '</span>' +
        '</div>';
      }).join('');

      var userInList = (list || []).some(function (item) { return myId && item.id === myId; });

      // Issue #125：榜单为空时展示统一空状态
      if (!rows) {
        if (root.BioQuest && typeof root.BioQuest.emptyStateHTML === 'function') {
          rows = root.BioQuest.emptyStateHTML({
            title: '暂无信用排行',
            hint: '答对题目、每日签到等行为会积累信用点，来成为社区最受信任的用户',
            action: {
              label: '去练习',
              onClick: function () { window.location.hash = '#/practice'; }
            }
          });
        } else {
          rows = '<div style="text-align:center;padding:40px 0;color:var(--text-muted);">暂无信用排行，完成练习即可上榜</div>';
        }
      }

      if (myId && !userInList) {
        var myLv = (typeof root.getPointsLevel === 'function') ? root.getPointsLevel(myPoints) : { title: '基本信任', color: '#5a7d5c' };
        rows += '<div style="display:flex;align-items:center;gap:12px;padding:12px 16px;background:rgba(196,149,106,0.12);border:1px solid var(--color-amber,#c4956a);border-radius:12px;margin-top:12px;">' +
          '<span style="width:40px;font-size:1.2rem;font-weight:700;color:var(--color-deep,#1a3a2a);text-align:center;">···</span>' +
          '<span style="flex:1;font-size:0.95rem;font-weight:600;color:var(--text-primary);">' + escapeHtml((me && (me.display_name || me.username)) || '我') + '</span>' +
          '<span style="font-size:0.8rem;color:' + myLv.color + ';white-space:nowrap;">' + (myLv.icon ? myLv.icon + ' ' : '') + myLv.title + '</span>' +
          '<span style="font-size:1rem;font-weight:700;color:var(--color-amber,#c4956a);min-width:70px;text-align:right;">' + myPoints + '</span>' +
        '</div>';
      }

      target.innerHTML = '<div style="max-width:760px;margin:0 auto;padding:24px 20px 80px;">' +
        '<h1 style="margin:0 0 4px;font-family:var(--font-serif,serif);color:var(--color-deep);">信用排行榜</h1>' +
        '<p style="margin:0 0 20px;color:var(--text-muted);font-size:0.9rem;">按社区信任指数排名 · 可靠行为会持续累积信任</p>' +
        '<div style="display:flex;gap:10px;margin-bottom:16px;">' +
          '<a href="#/credit" style="padding:8px 18px;background:var(--surface-primary,#fff);border:1px solid var(--border-light,#ece8e1);border-radius:16px;font-size:0.85rem;color:var(--color-sage,#5a7d5c);text-decoration:none;">信用中心 →</a>' +
        '</div>' +
        rows +
      '</div>';
    }).catch(function (err) {
      // 保留真实错误便于定位（此前静默吞掉，线上只能看到笼统提示）
      try { console.warn('[credit-leaderboard] 渲染失败:', err && (err.stack || err.message || err)); } catch (e) {}
      target.innerHTML = '<div class="bq-panel-narrow">排行榜加载失败，请稍后重试</div>';
    });
  }

  root.initCreditCenter = initCreditCenter;
  root.initCreditLeaderboard = initCreditLeaderboard;
  // 兼容旧名（内部逻辑已改为信用中心，不再有商品兑换）
  root.initPointsShop = initCreditCenter;
  root.initPointsLeaderboard = initCreditLeaderboard;
})(typeof window !== 'undefined' ? window : null);