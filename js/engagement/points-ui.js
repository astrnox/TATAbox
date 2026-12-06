/**
 * ============================================================
 * TATABOX — 信用中心 & 信用排行榜
 * 信用点（CR）是社区对用户信任程度的量化，不是经验值、也不是货币。
 * 通过符合社区期望的行为赢得信任，消费信任以做出对社区影响更大的行为。
 * 依赖：user-points.js（getPoints/getPointsDetail/getPointsLevel）
 *       sb-gamify.js（getCreditSnapshot/getPointsLeaderboard）
 * ============================================================
 */
(function (root) {
  'use strict';

  var escapeHtml = root.escapeHtml || function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };

  function _getBalance() {
    return (typeof root.getPoints === 'function') ? root.getPoints() : 60;
  }

  function _getLevel(pts) {
    var p = (typeof pts === 'number' && isFinite(pts)) ? pts : _getBalance();
    return (typeof root.getPointsLevel === 'function')
      ? root.getPointsLevel(p)
      : { label: '基本信任', title: '基本信任', color: '#5a7d5c' };
  }

  /** 统一快照：与「我的」徽标、信用排行榜同源（登录态云端优先） */
  function _getSnapshot() {
    return new Promise(function (resolve) {
      if (typeof root.getCreditSnapshot === 'function') {
        root.getCreditSnapshot().then(function (snap) {
          if (snap && typeof snap.points === 'number') resolve(snap);
          else resolve(_fallbackSnapshot());
        }, function () { resolve(_fallbackSnapshot()); });
        return;
      }
      var p = _getBalance();
      resolve({ points: p, localPoints: p, cloudPoints: null, source: 'local', level: _getLevel(p) });
    });
  }

  function _fallbackSnapshot() {
    var p = _getBalance();
    return { points: p, localPoints: p, cloudPoints: null, source: 'local', level: _getLevel(p) };
  }

  /** 登录态读取服务端信用流水（cr_logs 仅本人可读）；失败返回 null */
  function _loadLedger() {
    return new Promise(function (resolve) {
      if (typeof root.getSupabase !== 'function') { resolve(null); return; }
      var sb = root.getSupabase();
      var me = (typeof root.getCurrentUser === 'function') ? root.getCurrentUser() : null;
      if (!sb || !me || me.isGuest) { resolve(null); return; }
      try {
        sb.from('cr_logs')
          .select('amount,reason,source,created_at')
          .eq('user_id', me.id)
          .order('created_at', { ascending: false })
          .limit(50)
          .then(function (res) {
            if (!res || res.error || !Array.isArray(res.data)) { resolve(null); return; }
            resolve(res.data.map(function (row) {
              return {
                ts: Date.parse(row.created_at) || Date.now(),
                amount: (typeof row.amount === 'number') ? row.amount : 0,
                reason: row.reason || row.source || '信任变动',
                source: row.source || ''
              };
            }));
          }, function () { resolve(null); });
      } catch (e) {
        resolve(null);
      }
    });
  }

  var REASON_LABELS = {
    ANSWER_CORRECT: '答对题目', ANSWER_WRONG: '答题鼓励', DAILY_LOGIN: '每日启动',
    DAILY_CHECKIN: '每日打卡', POST: '发布帖子', COMMENT: '发表评论', SPAM: '刷屏扣减',
    BAD_SPEECH: '不当言论扣减', FALSE_REPORT_SINGLE: '异常举报扣减',
    FALSE_REPORT_REPEAT: '多次异常举报扣减', ONLINE_TIME: '在线时长奖励',
    PRACTICE_MILESTONE: '刷题奖励', FEEDBACK: '提交反馈', VALID_REPORT: '有效举报',
    BOUNTY: '发布悬赏消耗', BOUNTY_ACCEPTED: '悬赏回答被采纳'
  };

  function _reasonLabel(h) {
    var key = String((h && h.reason) || '');
    return REASON_LABELS[key] || key || '信任变动';
  }

  function _renderHistory(history, opts) {
    opts = opts || {};
    if (history === null) {
      return '<div style="text-align:center;padding:20px;color:var(--color-error,#c0553a);font-size:0.85rem;line-height:1.7;">' +
        '云端信用流水暂时无法读取<br>' +
        '<button type="button" data-credit-retry style="margin-top:10px;padding:6px 16px;border:1px solid var(--border-light,#ece8e1);border-radius:9999px;background:transparent;color:inherit;font-size:0.8rem;cursor:pointer;">重试</button>' +
      '</div>';
    }
    // 0 分变动没有信息量（旧版在线时长封顶后仍写流水），直接过滤
    var rows = (history || []).filter(function (h) {
      return amtRound((h && typeof h.amount === 'number') ? h.amount : 0) !== 0;
    });
    if (rows.length === 0) {
      if (root.BioQuest && typeof root.BioQuest.emptyStateHTML === 'function') {
        return root.BioQuest.emptyStateHTML({
          title: '暂无信用变动记录',
          hint: '答对题目、每日签到、发布帖子等行为会在这里留下记录'
        });
      }
      return '<div style="text-align:center;padding:24px;color:var(--text-muted);">暂无信用变动记录</div>';
    }
    var fmtTime = function (ts) {
      try {
        var d = new Date(ts);
        var m = ('0' + (d.getMonth() + 1)).slice(-2);
        var day = ('0' + d.getDate()).slice(-2);
        return d.getFullYear() + '-' + m + '-' + day;
      } catch (e) { return ''; }
    };
    // 旧版发帖/举报扣费已在 v24 后取消；保留历史用于对账，但明确标注，避免误读为当前规则
    var isLegacyCost = function (h) {
      if (!h || !(h.amount < 0)) return false;
      var label = _reasonLabel(h);
      return label.indexOf('发布帖子') !== -1 || label.indexOf('举报') !== -1;
    };
    var legacyCount = rows.filter(isLegacyCost).length;
    var html = '';
    if (legacyCount > 0) {
      html += '<div style="margin-bottom:10px;padding:8px 12px;border-radius:10px;background:rgba(196,149,106,0.1);color:var(--text-secondary,#4a4a4a);font-size:0.76rem;line-height:1.6;">' +
        '其中 ' + legacyCount + ' 条是旧版「发帖/举报扣费」记录。当前规则已改为只设信用门槛、不再扣费；历史记录保留用于对账。' +
        '</div>';
    }
    html += '<div style="display:flex;flex-direction:column;gap:8px;">';
    rows.forEach(function (h) {
      var amt = amtRound(h.amount);
      var color = amt >= 0 ? 'var(--color-success,#3a8c5c)' : 'var(--color-error,#c0553a)';
      var label = _reasonLabel(h) + (isLegacyCost(h) ? '（旧版规则）' : '');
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

  function amtRound(n) {
    return Math.round(Number(n || 0) * 10) / 10;
  }

  // 深链直接打开 #/credit 时，user-points.js / sb-gamify.js 可能尚未加载，
  // 先补齐依赖，避免用 fallback 60 渲染出与「我的」不同的数字。
  function _ensureCreditModules() {
    var loader = (typeof root.loadScriptOnce === 'function') ? root.loadScriptOnce : null;
    if (!loader) return Promise.resolve();
    var base = (typeof root.__jsBase === 'string') ? root.__jsBase : '';
    var tasks = [];

    if (typeof root.getPoints !== 'function' || typeof root.getPointsDetail !== 'function') {
      tasks.push(loader(base + 'js/pages/user-points.js?v=20261206a', {
        verify: function () { return typeof root.getPoints === 'function'; }
      }).catch(function () { return null; }));
    }
    if (typeof root.getCreditSnapshot !== 'function') {
      tasks.push(loader(base + 'js/core/sb-gamify.js?v=20261206a', {
        verify: function () { return typeof root.getCreditSnapshot === 'function'; }
      }).catch(function () { return null; }));
    }
    return tasks.length ? Promise.all(tasks) : Promise.resolve();
  }

  // 信用中心：展示信用指数、信任等级、信用变动明细（无任何商品兑换）
  function initCreditCenter(target) {
    if (!target) return;
    target.innerHTML = '<div class="bq-panel-narrow">加载信用数据…</div>';

    // 请求序号：快速切页时只允许最后一次响应落地，避免旧数据覆盖新数字
    root.__creditReqSeq = (root.__creditReqSeq || 0) + 1;
    var seq = root.__creditReqSeq;

    if (!root.__creditCenterLiveBound) {
      root.__creditCenterLiveBound = true;
      root.addEventListener('bq:credit-changed', function () {
        var el = document.getElementById('page-content');
        if (!el || !el.contains(target) || !target.isConnected) return;
        Promise.all([_getSnapshot(), _loadLedger()]).then(function (arr) {
          if (!target.isConnected) return;
          renderCreditCenter(target, arr[0], arr[1]);
        }).catch(function () {});
      });
    }

    _ensureCreditModules().then(function () {
      return Promise.all([_getSnapshot(), _loadLedger()]);
    }).then(function (arr) {
      if (seq !== root.__creditReqSeq || !target.isConnected) return;
      renderCreditCenter(target, arr[0], arr[1]);
    }).catch(function () {
      if (seq !== root.__creditReqSeq || !target.isConnected) return;
      renderCreditCenter(target, _fallbackSnapshot(), null);
    });
  }

  function renderCreditCenter(target, snapshot, ledger) {
    var snap = (snapshot && typeof snapshot === 'object')
      ? snapshot
      : { points: (typeof snapshot === 'number' ? snapshot : _getBalance()), localPoints: null, cloudPoints: null, source: 'local' };
    var balance = amtRound(snap.points || 0);
    var level = snap.level || _getLevel(balance);
    var loggedIn = (typeof root.isLoggedIn === 'function') && root.isLoggedIn();
    var localPoints = (typeof snap.localPoints === 'number') ? amtRound(snap.localPoints) : null;
    var sourceLabel = snap.source === 'cloud' ? '云端同步' : (loggedIn ? '本地离线' : '本机体验');
    var sourceHint = snap.source === 'cloud'
      ? '与信用排行榜使用同一份云端数据'
      : (loggedIn
        ? '云端暂时不可用，当前显示本机值；恢复后会以云端为准'
        : '登录后启用云端信用，本机记录会作为体验记录保留');

    var diffNote = '';
    if (snap.source === 'cloud' && localPoints !== null && Math.abs(localPoints - balance) >= 0.1) {
      diffNote = '<div style="margin-top:12px;padding:10px 12px;border-radius:10px;background:rgba(196,149,106,0.1);border:1px solid rgba(196,149,106,0.25);font-size:0.8rem;color:var(--text-secondary,#4a4a4a);line-height:1.7;">' +
        '本机离线记录为 <strong>' + localPoints + '</strong>，云端为 <strong>' + balance + '</strong>。<br>' +
        '以云端为准——换设备、清缓存都不会让云端信用丢失；本机数字仅用于断网时继续练习。' +
      '</div>';
    }

    // 云端流水优先；拿不到时明确标注展示的是本机记录
    var history = ledger;
    var historyTitle = '信用变动明细';
    if (history === null) {
      var detail = (typeof root.getPointsDetail === 'function') ? root.getPointsDetail() : { history: [] };
      history = (detail.history || []).map(function (h) {
        return { ts: h.ts, amount: (h.amount > 0 ? h.amount : h.amount), reason: h.reason };
      });
      historyTitle = '信用变动明细（本机记录）';
    } else {
      historyTitle = '信用变动明细（云端流水）';
    }

    var nextTitle = _getNextLevelTitle(level);
    var nextHint = level.nextAt
      ? ('再获得 <strong>' + Math.max(0, amtRound(level.nextAt - balance)) + '</strong> 信用即可' +
         (nextTitle ? ('升级为「' + escapeHtml(nextTitle) + '」') : '进入下一等级'))
      : '已达最高信任等级，继续保持良好行为即可';

    target.innerHTML = '<div style="max-width:860px;margin:0 auto;padding:24px 20px 80px;">' +
      '<h1 style="margin:0 0 4px;font-family:var(--font-serif,serif);color:var(--color-deep);">信用中心</h1>' +
      '<p style="margin:0 0 20px;color:var(--text-muted);font-size:0.9rem;line-height:1.7;">' +
        '信用指数（CR）衡量你在社区里的可信程度：认真答题、每日打卡、发布有帮助的内容会积累信任；' +
        '刷屏、不当言论会扣减。它不是经验值，也不是可以消费的货币。' +
      '</p>' +

      '<div style="display:flex;gap:16px;flex-wrap:wrap;margin-bottom:20px;">' +
        '<div style="flex:1;min-width:220px;background:var(--color-sage,#5a7d5c);color:#fff;border-radius:16px;padding:24px;box-shadow:var(--shadow-md);">' +
          '<div style="font-size:0.85rem;opacity:0.85;">当前信用指数</div>' +
          '<div id="credit-balance" style="font-size:2.4rem;font-weight:700;margin:4px 0;">' + balance + '</div>' +
          '<div style="font-size:0.9rem;opacity:0.95;">' + escapeHtml(level.title) + '</div>' +
          '<div style="margin-top:10px;font-size:0.76rem;opacity:0.85;">数据来源：' + sourceLabel + '</div>' +
        '</div>' +
        '<div style="flex:1;min-width:220px;background:var(--surface-primary,#fff);border:1px solid var(--border-light,#ece8e1);border-radius:16px;padding:24px;box-shadow:var(--shadow-sm);">' +
          '<div style="font-size:0.85rem;color:var(--text-muted);margin-bottom:8px;">信任等级进度</div>' +
          '<div style="font-size:0.9rem;color:var(--text-secondary);margin-bottom:10px;line-height:1.7;">' + nextHint + '</div>' +
          (level.nextAt
            ? '<div style="height:8px;background:var(--border-light,#ece8e1);border-radius:16px;overflow:hidden;">' +
                '<div style="width:' + Math.round(level.progress * 100) + '%;height:100%;background:' + level.color + ';border-radius:16px;"></div>' +
              '</div>'
            : '') +
          '<div style="margin-top:10px;font-size:0.76rem;color:var(--text-muted);line-height:1.6;">' + sourceHint + '</div>' +
          diffNote +
        '</div>' +
      '</div>' +

      '<div style="background:var(--surface-primary,#fff);border:1px solid var(--border-light,#ece8e1);border-radius:16px;padding:20px;box-shadow:var(--shadow-sm);margin-bottom:16px;">' +
        '<div style="font-size:1rem;font-weight:600;color:var(--color-deep,#1a3a2a);margin-bottom:10px;">怎么获得信用</div>' +
        '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px 18px;font-size:0.84rem;color:var(--text-secondary);line-height:1.8;">' +
          '<div>答对一题 <strong>+0.5</strong>（每日有上限）</div>' +
          '<div>每日打卡 <strong>+1</strong></div>' +
          '<div>在线学习 <strong>+0.3</strong> / 5 分钟</div>' +
          '<div>发布帖子 <strong>+2</strong> · 评论 <strong>+0.8</strong></div>' +
          '<div>每答满 10 题 <strong>+0.3</strong></div>' +
          '<div>提交有效反馈 <strong>+5</strong></div>' +
        '</div>' +
        '<div style="margin-top:10px;font-size:0.78rem;color:var(--text-muted);line-height:1.7;">' +
          '违规会直接扣减：刷屏 -8、不当言论 -12、异常举报 -2（重复 -4）。' +
          '如果认为扣减有误，可在信用明细中发起申诉。' +
        '</div>' +
      '</div>' +

      '<div style="background:var(--surface-primary,#fff);border:1px solid var(--border-light,#ece8e1);border-radius:16px;padding:20px;box-shadow:var(--shadow-sm);">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;gap:10px;flex-wrap:wrap;">' +
          '<div style="font-size:1rem;font-weight:600;color:var(--color-deep,#1a3a2a);">' + historyTitle + '</div>' +
          '<a href="#/credit-leaderboard" style="font-size:0.85rem;color:var(--color-sage,#5a7d5c);text-decoration:none;">信用排行榜 →</a>' +
        '</div>' +
        _renderHistory(history) +
      '</div>' +
    '</div>';

    var retry = target.querySelector('[data-credit-retry]');
    if (retry) {
      retry.addEventListener('click', function () { initCreditCenter(target); });
    }
  }

  function _getNextLevelTitle(level) {
    if (!level || !level.nextAt) return '';
    var levels = (typeof root.POINTS_LEVELS !== 'undefined' && Array.isArray(root.POINTS_LEVELS))
      ? root.POINTS_LEVELS
      : ((root.POINTS_DEFAULTS && root.POINTS_DEFAULTS.LEVELS) || []);
    for (var i = 0; i < levels.length; i++) {
      if (levels[i].min === level.nextAt) return levels[i].title || levels[i].label || '';
    }
    return '';
  }

  // getPointsLeaderboard 定义在 js/core/sb-gamify.js；SDK 链路未就绪时补一次懒加载。
  function _ensurePointsService() {
    if (typeof root.getPointsLeaderboard === 'function') return Promise.resolve(true);
    if (root.__pointsServicePromise) return root.__pointsServicePromise;

    var loader = (typeof root.loadScriptOnce === 'function') ? root.loadScriptOnce : null;
    if (!loader) return Promise.resolve(false);

    var base = (typeof root.__jsBase === 'string') ? root.__jsBase : '';
    root.__pointsServicePromise = new Promise(function (resolve) {
      loader(base + 'js/core/sb-gamify.js?v=20261206a', {
        verify: function () { return typeof root.getPointsLeaderboard === 'function'; }
      }).then(function () {
        resolve(typeof root.getPointsLeaderboard === 'function');
      }).catch(function () {
        root.__pointsServicePromise = null;
        resolve(false);
      });
    });
    return root.__pointsServicePromise;
  }

  // 信用排行榜：按服务端信用指数降序
  function initCreditLeaderboard(target) {
    if (!target) return;
    target.innerHTML = '<div class="bq-panel-narrow">加载信用排行…</div>';

    var fn = (typeof root.getPointsLeaderboard === 'function') ? root.getPointsLeaderboard : null;
    if (!fn) {
      _ensurePointsService().then(function (ok) {
        if (!ok) {
          target.innerHTML = '<div class="bq-panel-narrow">信用排行榜暂时无法连接，请检查网络后刷新重试</div>';
          return;
        }
        initCreditLeaderboard(target);
      });
      return;
    }

    Promise.all([fn(100), _getSnapshot()]).then(function (arr) {
      var list = arr[0] || [];
      var snap = arr[1] || _fallbackSnapshot();

      if (list._error) {
        target.innerHTML = '<div style="max-width:760px;margin:0 auto;padding:24px 20px;">' +
          '<h1 style="margin:0 0 12px;font-family:var(--font-serif,serif);color:var(--color-deep);">信用排行榜</h1>' +
          '<div style="text-align:center;color:var(--color-error,#c0553a);padding:32px 20px;line-height:1.7;">' +
            '排行榜加载失败<br><span style="font-size:0.8rem;color:var(--text-muted);">' + escapeHtml(list._error) + '</span><br>' +
            '<button type="button" data-credit-lb-retry style="margin-top:14px;padding:7px 20px;background:var(--color-sage,#5a7d5c);color:#fff;border:none;border-radius:16px;font-size:0.82rem;cursor:pointer;">重新加载</button>' +
          '</div></div>';
        var rb = target.querySelector('[data-credit-lb-retry]');
        if (rb) rb.addEventListener('click', function () { initCreditLeaderboard(target); });
        return;
      }

      var me = (typeof root.getCurrentUser === 'function') ? root.getCurrentUser() : null;
      var myId = me ? me.id : null;
      var myPoints = amtRound(snap.points);
      var userInList = false;

      var rows = list.map(function (item, i) {
        var isMe = !!item.is_me || !!(myId && item.id === myId);
        if (isMe) userInList = true;
        var rankColor = i === 0 ? 'var(--color-amber,#c4956a)' : (i < 3 ? 'var(--color-sage,#5a7d5c)' : 'var(--color-deep,#1a3a2a)');
        var lv = item.level || { title: '基本信任', color: '#5a7d5c' };
        return '<div style="display:flex;align-items:center;gap:12px;padding:12px 16px;background:' +
          (isMe ? 'rgba(196,149,106,0.12)' : 'var(--surface-primary,#fff)') + ';border:1px solid ' +
          (isMe ? 'var(--color-amber,#c4956a)' : 'var(--border-light,#ece8e1)') + ';border-radius:12px;margin-bottom:8px;">' +
          '<span style="width:40px;font-size:1.2rem;font-weight:700;color:' + rankColor + ';text-align:center;">' + (i + 1) + '</span>' +
          '<span style="flex:1;font-size:0.95rem;font-weight:600;color:var(--text-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' +
            escapeHtml(item.display_name || item.username || '匿名同学') +
            (item.is_anon ? '<span style="margin-left:6px;font-size:0.7rem;color:var(--text-muted);">匿名</span>' : '') +
          '</span>' +
          '<span style="font-size:0.8rem;color:' + lv.color + ';white-space:nowrap;">' + escapeHtml(lv.title || '') + '</span>' +
          '<span style="font-size:1rem;font-weight:700;color:var(--color-amber,#c4956a);min-width:70px;text-align:right;">' + amtRound(item.points) + '</span>' +
        '</div>';
      }).join('');

      if (!rows) {
        if (root.BioQuest && typeof root.BioQuest.emptyStateHTML === 'function') {
          rows = root.BioQuest.emptyStateHTML({
            title: '暂无信用排行',
            hint: '答对题目、每日签到等行为会积累信用点，来成为社区最受信任的用户'
          });
        } else {
          rows = '<div style="text-align:center;padding:40px 0;color:var(--text-muted);">暂无信用排行，完成练习即可上榜</div>';
        }
      }

      if (myId && !userInList) {
        var myLv = snap.level || _getLevel(myPoints);
        rows += '<div style="display:flex;align-items:center;gap:12px;padding:12px 16px;background:rgba(196,149,106,0.12);border:1px solid var(--color-amber,#c4956a);border-radius:12px;margin-top:12px;">' +
          '<span style="width:40px;font-size:1.2rem;font-weight:700;color:var(--color-deep,#1a3a2a);text-align:center;">···</span>' +
          '<span style="flex:1;font-size:0.95rem;font-weight:600;color:var(--text-primary);">' + escapeHtml((me && (me.display_name || me.username)) || '我') + '</span>' +
          '<span style="font-size:0.8rem;color:' + myLv.color + ';white-space:nowrap;">' + escapeHtml(myLv.title || '') + '</span>' +
          '<span style="font-size:1rem;font-weight:700;color:var(--color-amber,#c4956a);min-width:70px;text-align:right;">' + myPoints + '</span>' +
        '</div>';
      }

      target.innerHTML = '<div style="max-width:760px;margin:0 auto;padding:24px 20px 80px;">' +
        '<h1 style="margin:0 0 4px;font-family:var(--font-serif,serif);color:var(--color-deep);">信用排行榜</h1>' +
        '<p style="margin:0 0 20px;color:var(--text-muted);font-size:0.9rem;">按社区信用指数排名 · 连续、可靠的行为会积累信任</p>' +
        '<div style="display:flex;gap:10px;margin-bottom:16px;">' +
          '<a href="#/credit" style="padding:8px 18px;background:var(--surface-primary,#fff);border:1px solid var(--border-light,#ece8e1);border-radius:16px;font-size:0.85rem;color:var(--color-sage,#5a7d5c);text-decoration:none;">信用中心 →</a>' +
        '</div>' +
        rows +
      '</div>';
    }).catch(function () {
      target.innerHTML = '<div class="bq-panel-narrow">排行榜加载失败，请稍后重试</div>';
    });
  }

  root.initCreditCenter = initCreditCenter;
  root.initCreditLeaderboard = initCreditLeaderboard;
  // 兼容旧名（内部逻辑已改为信用中心，不再有商品兑换）
  root.initPointsShop = initCreditCenter;
  root.initPointsLeaderboard = initCreditLeaderboard;
})(typeof window !== 'undefined' ? window : null);
