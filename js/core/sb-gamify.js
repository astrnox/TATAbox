

// 信用点（CR）不是经验值、不是货币，而是社区对用户信任程度的量化。
// 通过符合社区期望的行为获得信任，消费信任以做出对社区影响更大的行为；
// 信任具有时效性（自然衰减），违规则直接扣减。

var POINTS_DEFAULT = 60;   // 新用户基础信任：60 落在「基本信任」档，给活跃留出上升空间


// 1. 信任自然衰减参数
// 信用指数随时间指数衰减：CR_decayed = CR * exp(-lambda * deltaDays)
// lambda = 0.01005 对应每日衰减约 1%，半衰期约 69 天
var CR_DECAY = {
  lambda: 0.01005,
  halfLifeDays: 69
};


// 2. 符合社区期望的行为 → 获得信任增量
var POINTS_EARN_RULES = {
  daily_checkin: { base: 1, reason: '每日打卡' },
  online_time: { base: 0.3, reason: '在线时长奖励' },
  practice_milestone: { base: 0.3, reason: '刷题奖励（每10题）' },
  suggestion_feedback: { base: 5, reason: '提交建议反馈' },
  valid_report: { base: 3, reason: '有效举报/反馈' }
};


// 3. 高影响操作门槛（信用≠消费：达标即可操作，不再永久扣信用分）
var POINTS_ACTION_COSTS = {
  comment: { threshold: 20, cost: 0, reason: '发表评论' },
  post: { threshold: 30, cost: 0, reason: '发布帖子' },
  report_question: { threshold: 50, cost: 0, reason: '举报题目' },
  special_permission: { threshold: 80, cost: 0, reason: '申请特殊权限' }
};


// 4. 违规惩罚规则（直接扣减；力度下调，避免一次误判抵消数周积累）
var POINTS_PENALTIES = {
  question_feedback_invalid: { amount: -2, reason: '无效题目反馈/举报' },
  uncivil_post: { amount: -6, reason: '发布不文明内容' },
  uncivil_comment: { amount: -4, reason: '评论不文明内容' },
  spam: { amount: -8, reason: '刷屏/垃圾内容' }
};


// 5. 信任等级（由当前信用指数推导；100 不再是顶档，活跃用户可以继续上升）
var POINTS_LEVELS = [
  { min: 0,   label: '不受信任', title: '不受信任', color: '#c0553a' },
  { min: 20,  label: '极低信任', title: '极低信任', color: '#d47030' },
  { min: 40,  label: '有限信任', title: '有限信任', color: '#c49b30' },
  { min: 60,  label: '基本信任', title: '基本信任', color: '#5a7d5c' },
  { min: 100, label: '高度信任', title: '高度信任', color: '#3a8c5c' },
  { min: 130, label: '极高信任', title: '极高信任', color: '#ffd700' }
];


var _UNCIVIL_WORDS = ['傻逼','脑残','nmsl','你妈','草泥马','滚','去死','废物','垃圾','贱','sb','cnm','tmd','mdzz','智障','混蛋','狗屎','屎','烂','白痴','蠢货','婊子','娘炮','死全家','杀了你','操','肏','日你妈','麻痹','特么','马勒戈壁','法克','fuck','shit','bitch'];

var BEHAVIOR_COUNT_TIMEOUT_MS = 5000;          // 行为计数查询超时

var ONLINE_TIME_DAILY_CAP = 12;                // 在线时长每日奖励上限次数

var ONLINE_TIME_INACTIVE_THRESHOLD_MS = 5 * 60 * 1000; // 在线判定空闲阈值（5 分钟）

var ONLINE_TIME_HEARTBEAT_INTERVAL_MS = 5 * 60 * 1000; // 在线时长心跳间隔（5 分钟）

var ACHIEVE_NOTIF_DISPLAY_MS = 4000;           // 成就通知展示时长

var ACHIEVE_NOTIF_FADE_MS = 500;               // 成就通知淡出动画时长


/** 判断 RPC 是否尚未部署（用于回退旧路径；其它错误不静默吞掉） */
function _isRpcMissing(err) {
  var code = err && err.code;
  var msg = String((err && err.message) || err || '');
  return code === 'PGRST202' || code === '42883' || code === 'PGRST205' ||
    /Could not find the function|does not exist|schema cache/i.test(msg);
}

/** 本地离线信用（游客/断网兜底；不是云端权威值） */
function _localCreditPoints() {
  try {
    if (typeof window.getPoints === 'function') return window.getPoints();
  } catch (e) {}
  return POINTS_DEFAULT;
}

/** 旧版整行 upsert（仅在 v24 RPC 尚未部署时兜底） */
async function _legacyUpdateBioScore(sb, bioScore, stats) {
  stats = stats || {};
  await sb.from('profiles').upsert({
    id: _currentUser.id,
    bio_score: bioScore,
    practice_count: stats.practice_count || 0,
    total_answered: stats.total_answered || 0,
    total_correct: stats.total_correct || 0,
    accuracy: stats.accuracy || 0,
    updated_at: new Date().toISOString(),
    device_id: localStorage.getItem('tatabox_device_id') || 'unknown'
  }, { onConflict: 'id' });
}

/**
 * 更新用户分数
 * v24：走 sync_practice_stats RPC —— 服务端用 GREATEST 合并统计，
 * 避免低进度设备把云端累计值覆盖成更小的数。
 */
async function updateBioScore(bioScore, stats) {
  if (typeof getSupabase !== 'function') return;
  var sb = getSupabase();
  if (!sb || !_currentUser || _currentUser.isGuest) return;
  stats = stats || {};
  try {
    var res = await sb.rpc('sync_practice_stats', {
      p_bio_score: bioScore,
      p_practice_count: stats.practice_count || 0,
      p_total_answered: stats.total_answered || 0,
      p_total_correct: stats.total_correct || 0,
      p_accuracy: stats.accuracy || 0
    });
    if (res && res.error) throw res.error;
    invalidateLeaderboardCache();
  } catch (e) {
    if (_isRpcMissing(e)) {
      try {
        await _legacyUpdateBioScore(sb, bioScore, stats);
        invalidateLeaderboardCache();
      } catch (e2) { /* 静默 */ }
    } else {
      console.warn('[CR] 练习统计同步失败:', (e && e.message) || e);
    }
  }

  // 刷题奖励：每答满10题获得信用（服务端按 PRACTICE_MILESTONE 定价并做每日上限）
  try {
    var answered = stats.total_answered || 0;
    var milestone = Math.floor(answered / 10);
    var lastMilestone = 0;
    try { lastMilestone = parseInt(localStorage.getItem('tatabox_points_practice_milestone') || '0', 10); } catch (e) {}
    if (milestone > lastMilestone) {
      for (var m = lastMilestone + 1; m <= milestone; m++) {
        await adjustUserPoints(0.3, POINTS_EARN_RULES.practice_milestone.reason, {
          source: 'practice',
          actionKey: 'PRACTICE_MILESTONE',
          eventKey: 'milestone:' + m
        });
      }
      localStorage.setItem('tatabox_points_practice_milestone', String(milestone));
    }
  } catch (e) { /* 静默 */ }
}


function _leaderboardOrderCol(tab) {
  return tab === 'practice' ? 'total_answered' : (tab === 'checkin' ? 'current_streak' : 'bio_score');
}

function _leaderboardGrade(score) {
  if (score >= 90) return 'S';
  if (score >= 80) return 'A';
  if (score >= 70) return 'B';
  if (score >= 60) return 'C';
  if (score >= 40) return 'D';
  return 'F';
}

function _withTimeout(promise, ms, message) {
  return new Promise(function (resolve, reject) {
    var timer = setTimeout(function () { reject(new Error(message || '请求超时')); }, ms);
    Promise.resolve(promise).then(function (v) {
      clearTimeout(timer); resolve(v);
    }, function (e) {
      clearTimeout(timer); reject(e);
    });
  });
}

/** 统一排行榜行形状（RPC / REST 兜底共用） */
function _normalizeLeaderboardRows(rows, tab) {
  var me = (typeof _currentUser !== 'undefined') ? _currentUser : null;
  return (rows || []).map(function (p, i) {
    var isAnon = !!p.is_anon || !!p.leader_anon;
    var isMe = (typeof p.is_me === 'boolean') ? p.is_me : !!(me && p.id && p.id === me.id);
    var score = p.bio_score || 0;
    return {
      rank: i + 1,
      id: isAnon ? null : (p.id || null),
      username: isAnon ? '' : (p.username || ''),
      display_name: p.display_name || (isAnon ? '匿名同学' : '用户'),
      bio_score: score,
      practice_count: p.practice_count || 0,
      total_answered: p.total_answered || 0,
      total_correct: p.total_correct || 0,
      accuracy: p.accuracy || 0,
      current_streak: p.current_streak || 0,
      grade: _leaderboardGrade(score),
      is_me: isMe,
      is_anon: isAnon
    };
  });
}

async function _fetchLeaderboardRpc(sb, tab, limit) {
  var res = await _withTimeout(
    sb.rpc('get_public_leaderboard', { p_metric: tab, p_limit: limit }),
    LEADERBOARD_FETCH_TIMEOUT,
    '排行榜请求超时'
  );
  if (res && res.error) throw res.error;
  return Array.isArray(res && res.data) ? res.data : [];
}

/** 旧库兜底：public_profiles 直读（只读公开列，带隐私过滤） */
async function _fetchLeaderboardRest(tab, limit, ctrl) {
  if (typeof SUPABASE_URL !== 'string' || typeof SUPABASE_ANON_KEY !== 'string') {
    throw new Error('数据服务未配置');
  }
  var orderCol = _leaderboardOrderCol(tab);
  var colSets = [
    // v24 完整列
    'id,username,display_name,bio_score,practice_count,total_answered,total_correct,accuracy,current_streak,leader_anon,leader_optout',
    // 已有统计列、但尚未加隐私列的旧视图（线上最常见的中间态）
    'id,username,display_name,bio_score,practice_count,total_answered,total_correct,accuracy,current_streak',
    // 仅隐私列（bio 榜可退到最基础列）
    'id,username,display_name,bio_score,leader_anon,leader_optout'
  ];
  if (tab === 'bio') colSets.push('id,username,display_name,bio_score');

  var lastErr = null;
  for (var i = 0; i < colSets.length; i++) {
    var url = SUPABASE_URL + '/rest/v1/public_profiles?select=' + colSets[i] +
      '&order=' + orderCol + '.desc.nullslast' +
      '&' + orderCol + '=gt.0' +
      '&limit=' + (limit || 20);
    var fetchOpts = {
      method: 'GET',
      headers: {
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': 'Bearer ' + SUPABASE_ANON_KEY,
        'Accept': 'application/json'
      }
    };
    if (ctrl && ctrl.signal) fetchOpts.signal = ctrl.signal;
    try {
      var res = await fetch(url, fetchOpts);
      if (!res.ok) {
        var body = '';
        try { body = await res.text(); } catch (e) {}
        lastErr = new Error('HTTP ' + res.status + (body ? '：' + body.slice(0, 180) : ''));
        lastErr.status = res.status;
        // 400/404 多半是公开视图缺列，尝试下一组列
        if (res.status === 400 || res.status === 404) continue;
        throw lastErr;
      }
      var data = await res.json();
      return (Array.isArray(data) ? data : []).filter(function (p) {
        return p && p.username && !p.leader_optout;
      });
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
      lastErr = e;
    }
  }
  if (tab !== 'bio' && lastErr) {
    throw new Error('公开榜单缺少 ' + orderCol + ' 字段，请先执行 sql/migration_v24_public_contract.sql');
  }
  throw lastErr || new Error('排行榜查询失败');
}

async function _fetchMyRankRpc(sb, tab) {
  try {
    var res = await _withTimeout(
      sb.rpc('get_my_public_rank', { p_metric: tab }),
      LEADERBOARD_FETCH_TIMEOUT,
      '排名请求超时'
    );
    if (res && !res.error && typeof res.data === 'number') return res.data;
  } catch (e) { /* 排名失败不影响榜单 */ }
  return null;
}

async function getLeaderboard(tab, limit) {
  var cacheKey = tab === 'practice' ? 'practice' : (tab === 'checkin' ? 'checkin' : 'bio');
  var now = Date.now();
  if (_leaderboardCache[cacheKey] && (now - _leaderboardCache[cacheKey + '_ts']) < LEADERBOARD_CACHE_TTL) {
    return _leaderboardCache[cacheKey];
  }
  // 防抖：复用同 tab 在途请求，避免 SDK 并发 cancel → ERR_ABORTED
  if (_leaderboardInflight[cacheKey]) return _leaderboardInflight[cacheKey];

  if (typeof getSupabase !== 'function') {
    var missing = [];
    missing._error = '数据服务尚未加载，请刷新页面重试';
    return missing;
  }
  var sb = getSupabase();
  if (!sb) {
    var noClient = [];
    noClient._error = '数据服务尚未初始化，请检查网络后重试';
    return noClient;
  }

  var timer = null;
  var ctrl = null;
  if (typeof AbortController !== 'undefined') {
    ctrl = new AbortController();
    timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, LEADERBOARD_FETCH_TIMEOUT);
  }

  var onFinished = function () {
    if (timer) { clearTimeout(timer); timer = null; }
    delete _leaderboardInflight[cacheKey];
  };

  var inflightPromise = (async function () {
    try {
      var rows = null;
      try {
        rows = await _fetchLeaderboardRpc(sb, tab, limit || 20);
      } catch (rpcErr) {
        if (!_isRpcMissing(rpcErr)) throw rpcErr;
        // v24 尚未部署：退回 public_profiles（仍比直接查 profiles 可用）
        rows = await _fetchLeaderboardRest(tab, limit || 20, ctrl);
      }

      var result = _normalizeLeaderboardRows(rows, tab);
      var myRank = null;
      for (var i = 0; i < result.length; i++) {
        if (result[i].is_me) { myRank = result[i].rank; break; }
      }
      if (myRank === null && _currentUser && _currentUser.id) {
        myRank = await _fetchMyRankRpc(sb, tab);
      }
      result._myRank = myRank;

      _leaderboardCache[cacheKey] = result;
      _leaderboardCache[cacheKey + '_ts'] = Date.now();
      return result;
    } catch (err) {
      // 失败不静默：让 UI 能区分"暂无数据"与"查询失败"
      console.warn('[leaderboard] 查询失败, tab=' + tab + ':', err && err.message ? err.message : err);
      var errArr = [];
      errArr._error = (err && err.message) || '排行榜请求超时或网络异常';
      return errArr;
    }
  })();

  inflightPromise.then(onFinished, onFinished);
  _leaderboardInflight[cacheKey] = inflightPromise;
  return inflightPromise;
}


/**
 * 失效排行榜缓存（分数更新、手动刷新时调用；下次查询必拉最新数据）
 */
function invalidateLeaderboardCache() {
  _leaderboardCache = { bio: null, practice: null, checkin: null };
}



/**
 * 获取信用等级信息（由当前信用指数阈值推导）
 */
function getPointsLevel(points) {
  var score = typeof points === 'number' ? points : POINTS_DEFAULT;
  var current = POINTS_LEVELS[0];
  var next = null;
  for (var i = 0; i < POINTS_LEVELS.length; i++) {
    var lv = POINTS_LEVELS[i];
    if (score >= lv.min) { current = lv; next = POINTS_LEVELS[i + 1] || null; }
  }
  var curMin = current.min;
  var nxtMin = next ? next.min : curMin;
  var span = Math.max(1, nxtMin - curMin);
  var progress = next ? Math.min(1, Math.max(0, (score - curMin) / span)) : 1;
  return {
    label: current.label,
    title: current.title,
    color: current.color,
    icon: current.icon,
    min: curMin,
    nextAt: next ? nxtMin : null,
    progress: Math.round(progress * 1000) / 1000
  };
}


/**
 * 信用指数不再在客户端做「读数即衰减」。
 *
 * 旧实现把 profiles.points 当累加器，每次读写都乘一次 e^(−0.01005×天数)，
 * 相当于每月无条件蒸发约 30%，与「信任应随行为更新」相矛盾。
 * v2 改为：服务端按 cr_logs 流水用近因模型推导分数
 * （见 sql/migration_v23_points_v2_recompute.sql 的 apply_points_v2）。
 */


/**
 * 检测文本是否包含不文明用语
 * 注意：会先剥离 base64 图片数据、URL、代码块，避免误判
 */
function isUncivilContent(text) {
  if (!text) return { uncivil: false };
  var cleaned = String(text)
    // 剥离 base64 data URI（图片等）
    .replace(/data:[a-z]+\/[a-z]+;base64,[A-Za-z0-9+/=]+/gi, '[图片]')
    // 剥离 markdown 图片语法
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '[图片]')
    // 剥离 HTML img 标签
    .replace(/<img[^>]*>/gi, '[图片]')
    // 剥离 URL
    .replace(/https?:\/\/[^\s)]+/g, '[链接]')
    // 剥离代码块
    .replace(/```[\s\S]*?```/g, '[代码]')
    .replace(/`[^`]+`/g, '[代码]');
  var lowered = cleaned.toLowerCase();
  for (var i = 0; i < _UNCIVIL_WORDS.length; i++) {
    if (lowered.indexOf(_UNCIVIL_WORDS[i]) !== -1) {
      return { uncivil: true, word: _UNCIVIL_WORDS[i] };
    }
  }
  return { uncivil: false };
}


/**
 * 查询某用户最近 windowDays 天内某类行为的次数
 * 静默失败：所有异常（表不存在/RLS拒绝/网络中断/超时）返回 0，不冒泡到控制台
 */
async function getBehaviorCount(userId, source, windowDays) {
  var sb = getSupabase();
  if (!sb || !userId) return 0;
  try {
    var since = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000).toISOString();
    // 5 秒超时控制：避免页面切换时未完成的请求在控制台抛 ERR_ABORTED
    var ac = new AbortController();
    var timer = setTimeout(function () { ac.abort(); }, BEHAVIOR_COUNT_TIMEOUT_MS);
    var result = await sb.from('cr_logs')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('source', source)
      .gte('created_at', since)
      .abortSignal(ac.signal);
    clearTimeout(timer);
    if (result && result.error) return 0;
    return (result && result.count) || 0;
  } catch (e) {
    // 静默：cr_logs 表可能不存在（未运行 schema），不影响主功能
    return 0;
  }
}


/**
 * 计算积极行为获得的信用增量（会随时间衰减）
 */
async function calculateEarnedPoints(ruleKey, userId) {
  var rule = POINTS_EARN_RULES[ruleKey];
  if (!rule) return 0;
  var uid = userId || (_currentUser ? _currentUser.id : null);
  if (!uid) return 0;
  return rule.base;
}


/**
 * 检查用户是否有足够信用执行某高影响操作
 */
function canPerformAction(points, actionKey) {
  var action = POINTS_ACTION_COSTS[actionKey];
  if (!action) return { ok: false, error: '未知操作' };
  if (typeof points !== 'number' || points < action.threshold) {
    return { ok: false, error: '信用不足（需要 ' + action.threshold + '，当前 ' + (points || 0) + '）' };
  }
  return { ok: true, cost: action.cost };
}


/**
 * 创建信用申诉记录
 * @param {Object} params - { content, detected_word, amount, reason, source, user_note }
 */
async function createCRAppeal(params) {
  var sb = getSupabase();
  if (!sb || !_currentUser) return null;
  try {
    var { data, error } = await sb.from('cr_appeals')
      .insert({
        user_id: _currentUser.id,
        content: params.content || '',
        detected_word: params.detected_word || '',
        amount: params.amount || 0,
        reason: params.reason || '',
        source: params.source || 'community',
        user_note: params.user_note || ''
      })
      .select()
      .single();
    if (error) throw error;
    return data;
  } catch (e) {
    // 表不存在时静默降级（cr_appeals 表未创建），仅 console.warn
    if (e.message && e.message.indexOf('schema cache') >= 0) {
      console.warn('[信用] cr_appeals 表未创建，申诉功能降级');
    } else {
      console.error('[信用] 创建申诉失败:', e.message);
    }
    return null;
  }
}


/**
 * 更新当前用户 pending 申诉的说明
 */
async function updateCRAppeal(appealId, userNote) {
  var sb = getSupabase();
  if (!sb || !_currentUser || !appealId) return { ok: false, error: '参数错误' };
  try {
    var { error } = await sb.from('cr_appeals')
      .update({ user_note: userNote || '' })
      .eq('id', appealId)
      .eq('user_id', _currentUser.id)
      .eq('status', 'pending');
    if (error) throw error;
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}


/**
 * 获取当前用户的申诉记录
 */
async function getUserPointsAppeals() {
  var sb = getSupabase();
  if (!sb || !_currentUser) return [];
  try {
    var { data, error } = await sb.from('cr_appeals')
      .select('*')
      .eq('user_id', _currentUser.id)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data || [];
  } catch (e) {
    return [];
  }
}


/**
 * 获取待处理的申诉记录（管理员用）
 */
async function getPendingCRAppeals() {
  var sb = getSupabase();
  if (!sb || !_currentUser) return [];
  try {
    var { data, error } = await sb.from('cr_appeals')
      .select('*, profiles:user_id(username, display_name)')
      .eq('status', 'pending')
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data || [];
  } catch (e) {
    return [];
  }
}


/**
 * 处理信用申诉（管理员用）
 * @param {string} appealId
 * @param {string} action - 'approve' 或 'reject'
 * @param {string} adminNote
 */
async function resolveCRAppeal(appealId, action, adminNote) {
  var sb = getSupabase();
  if (!sb || !_currentUser) return { ok: false, error: '未登录' };
  try {
    var { data: appeal, error: fetchError } = await sb.from('cr_appeals')
      .select('*')
      .eq('id', appealId)
      .single();
    if (fetchError) throw fetchError;
    if (!appeal) return { ok: false, error: '申诉不存在' };
    if (appeal.status !== 'pending') return { ok: false, error: '该申诉已处理' };

    // 如果批准，恢复被扣除的信用
    if (action === 'approve') {
      await adjustUserPoints(Math.abs(appeal.amount), '申诉通过：恢复信用', { userId: appeal.user_id, source: 'appeal' });
    }

    var { error } = await sb.from('cr_appeals')
      .update({
        status: action === 'approve' ? 'approved' : 'rejected',
        admin_note: adminNote || '',
        resolved_at: new Date().toISOString()
      })
      .eq('id', appealId);
    if (error) throw error;

    return { ok: true, status: action === 'approve' ? 'approved' : 'rejected' };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}


/**
 * 获取用户当前信用指数（含自然衰减）
 */
function _notifyCreditChanged(points, source) {
  try {
    window.dispatchEvent(new CustomEvent('bq:credit-changed', {
      detail: { points: (typeof points === 'number') ? points : null, source: source || 'rpc' }
    }));
  } catch (e) { /* 老浏览器忽略 */ }
  try { invalidateLeaderboardCache(); } catch (e) {}
}

async function getUserPoints(userId) {
  var uid = userId || ((typeof _currentUser !== 'undefined' && _currentUser) ? _currentUser.id : null);
  var local = _localCreditPoints();
  var localSnap = {
    points: Math.round(local * 10) / 10,
    localPoints: Math.round(local * 10) / 10,
    cloudPoints: null,
    source: 'local',
    level: getPointsLevel(local),
    user_group: (_currentUser && _currentUser.user_group) || 'guest'
  };
  if (typeof getSupabase !== 'function') return localSnap;
  var sb = getSupabase();
  if (!sb || !uid) return localSnap;
  try {
    var res = await sb.from('profiles')
      .select('points, points_updated_at, user_group')
      .eq('id', uid)
      .maybeSingle();
    if (res && res.error) throw res.error;
    var data = res && res.data;
    var raw = (data && typeof data.points === 'number') ? data.points : POINTS_DEFAULT;
    var points = Math.round(raw * 10) / 10;
    return {
      points: points,
      localPoints: localSnap.localPoints,
      cloudPoints: points,
      source: 'cloud',
      level: getPointsLevel(points),
      user_group: (data && data.user_group) || 'member',
      updatedAt: data ? data.points_updated_at : null
    };
  } catch (e) {
    return localSnap;
  }
}

/**
 * 统一信用快照：「我的」徽标、个人资料、信用中心、信用排行榜同一口径。
 * 登录态以云端 profiles.points 为权威；游客/离线才回退本机信用。
 */
async function getCreditSnapshot() {
  var info = await getUserPoints();
  var points = (typeof info.points === 'number' && isFinite(info.points)) ? info.points : POINTS_DEFAULT;
  return {
    points: Math.round(points * 10) / 10,
    localPoints: (typeof info.localPoints === 'number') ? info.localPoints : _localCreditPoints(),
    cloudPoints: (typeof info.cloudPoints === 'number') ? info.cloudPoints : null,
    source: info.source || 'local',
    level: info.level || getPointsLevel(points),
    user_group: info.user_group || 'member',
    updatedAt: info.updatedAt || null
  };
}

/** 行为 → 服务端定价动作（必须与 migration_v24 的 award_credit 白名单一致） */
function _creditActionFrom(amount, reason, options) {
  if (options && options.actionKey) return options.actionKey;
  var src = String((options && options.source) || '').toLowerCase();
  var r = String(reason || '');

  if (src === 'bounty_bonus' || /悬赏.*(成功|优质)/.test(r)) return 'VALID_REPORT';
  if (src === 'review' || /错题复习/.test(r)) return 'PRACTICE_MILESTONE';

  if (amount < 0) {
    if (/刷屏|spam/i.test(r) || src === 'spam') return 'SPAM';
    if (/不文明|言论/.test(r) || src === 'bad_speech') return 'BAD_SPEECH';
    if (/多次.*举报/.test(r)) return 'FALSE_REPORT_REPEAT';
    if (/举报/.test(r)) return 'FALSE_REPORT_SINGLE';
    return '';
  }

  if (/答对/.test(r) || /ANSWER_CORRECT/i.test(r)) return 'ANSWER_CORRECT';
  if (/答错|答题鼓励/.test(r) || /ANSWER_WRONG/i.test(r)) return 'ANSWER_WRONG';
  if (/打卡|签到/.test(r)) return 'DAILY_CHECKIN';
  if (/在线/.test(r)) return 'ONLINE_TIME';
  if (/刷题/.test(r)) return 'PRACTICE_MILESTONE';
  if (/发帖|帖子/.test(r)) return 'POST';
  if (/评论/.test(r)) return 'COMMENT';
  if (/反馈/.test(r)) return 'FEEDBACK';
  if (/登录|每日启动/.test(r)) return 'DAILY_LOGIN';
  return '';
}

/** v24 未部署时的旧版直写（仅兼容，部署迁移后不会走到） */
async function _legacyAdjustUserPoints(sb, me, userId, amount, reason, options) {
  try {
    var res = await sb.from('profiles').select('points, user_group').eq('id', userId).maybeSingle();
    if (res && res.error) throw res.error;
    var profile = res && res.data;
    var rawPoints = (profile && typeof profile.points === 'number') ? profile.points : POINTS_DEFAULT;
    var newPoints = Math.max(0, Math.min(200, Math.round((rawPoints + amount) * 10) / 10));
    var upd = await sb.from('profiles')
      .update({ points: newPoints, points_updated_at: new Date().toISOString() })
      .eq('id', userId);
    if (upd && upd.error) throw upd.error;
    try {
      await sb.from('cr_logs').insert({
        user_id: userId,
        amount: Math.round(amount * 100) / 100,
        reason: reason || '手动调整',
        source: (options && options.source) || 'manual'
      });
    } catch (logErr) { /* 静默 */ }
    if (me && me.id === userId) me.points = newPoints;
    _notifyCreditChanged(newPoints, (options && options.source) || 'legacy');
    return { ok: true, points: newPoints, legacy: true };
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) };
  }
}

/**
 * 调整用户信用指数。
 * v24 起所有写入走服务端 RPC：
 *   - 自己 → award_credit（固定定价 + 幂等 + 每日上限）/ spend_credit
 *   - 转赠 → transfer_credit（校验余额）
 *   - 管理员/申诉 → admin_adjust_credit（服务端校验管理员）
 * RPC 未部署时才回退旧直写。
 * @param {number} amount - 变化量（正为增加，负为扣除）
 * @param {string} reason - 原因
 * @param {Object} [options] - { userId, source, actionKey, eventKey, allowTransfer }
 */
async function adjustUserPoints(amount, reason, options) {
  options = options || {};
  if (!amount || !isFinite(amount)) return { ok: true, skipped: true };
  if (typeof getSupabase !== 'function') return { ok: false, error: '数据服务未加载' };
  var sb = getSupabase();
  var me = (typeof _currentUser !== 'undefined') ? _currentUser : null;
  if (!sb || !me || me.isGuest) return { ok: false, error: '未登录或未初始化' };

  var userId = options.userId || me.id;
  var isSelf = userId === me.id;
  var amt = Math.round(amount * 100) / 100;
  var eventKey = options.eventKey || null;

  try {
    var res = null;
    if (!isSelf) {
      if (options.source === 'bounty_reward' || options.allowTransfer) {
        res = await sb.rpc('transfer_credit', {
          p_to_user_id: userId,
          p_amount: Math.abs(amt),
          p_reason: reason || '信用转移',
          p_event_key: eventKey
        });
      } else {
        res = await sb.rpc('admin_adjust_credit', {
          p_user_id: userId,
          p_amount: amt,
          p_reason: reason || '管理员调整',
          p_event_key: eventKey
        });
      }
    } else if (amt < 0) {
      var negAction = _creditActionFrom(amt, reason, options);
      if (negAction) {
        res = await sb.rpc('award_credit', { p_action: negAction, p_event_key: eventKey });
      } else {
        res = await sb.rpc('spend_credit', {
          p_amount: Math.abs(amt),
          p_reason: reason || '信用支出',
          p_event_key: eventKey
        });
      }
    } else {
      var posAction = _creditActionFrom(amt, reason, options);
      if (posAction) {
        res = await sb.rpc('award_credit', { p_action: posAction, p_event_key: eventKey });
      } else {
        // 任意自定义加分只允许管理员
        res = await sb.rpc('admin_adjust_credit', {
          p_user_id: me.id,
          p_amount: amt,
          p_reason: reason || '信用调整',
          p_event_key: eventKey
        });
      }
    }

    if (res && res.error) throw res.error;
    var payload = (res && res.data) || {};
    var finalPoints = (typeof payload.points === 'number') ? payload.points : null;
    if (finalPoints !== null && isSelf) me.points = finalPoints;
    _notifyCreditChanged(finalPoints, options.source || 'rpc');
    return {
      ok: true,
      points: finalPoints,
      duplicate: !!payload.duplicate,
      capped: !!payload.capped
    };
  } catch (e) {
    if (_isRpcMissing(e)) {
      return _legacyAdjustUserPoints(sb, me, userId, amt, reason, options);
    }
    console.error('[Points] 调整失败:', (e && e.message) || e);
    return { ok: false, error: (e && e.message) || String(e) };
  }
}

/**
 * 兼容旧调用：云端信用只由 RPC 记账，不再把本地值 max-merge 上去。
 * @returns {Promise<{ok:boolean, points:number, skipped:boolean, source:string}>}
 */
async function syncPointsToCloud() {
  var info = await getUserPoints();
  return { ok: true, points: info.points, skipped: true, source: info.source };
}

/**
 * 获取信用排行榜（按服务端 points 降序；应用匿名/退出榜单隐私规则）
 * @param {number} [limit] - 返回条数，默认 50
 */
async function getPointsLeaderboard(limit) {
  var n = limit || 50;
  if (typeof getSupabase !== 'function') {
    var noService = [];
    noService._error = '数据服务尚未加载';
    return noService;
  }
  var sb = getSupabase();
  if (!sb) {
    var noClient = [];
    noClient._error = '数据服务尚未初始化';
    return noClient;
  }
  try {
    var res = await _withTimeout(
      sb.rpc('get_points_leaderboard', { p_limit: n }),
      LEADERBOARD_FETCH_TIMEOUT,
      '信用排行榜请求超时'
    );
    if (res && res.error) throw res.error;
    var me = (typeof _currentUser !== 'undefined') ? _currentUser : null;
    return (res.data || []).map(function (p) {
      var pts = (typeof p.points === 'number') ? Math.max(0, Math.round(p.points * 10) / 10) : 0;
      var isAnon = !!p.is_anon;
      return {
        id: isAnon ? null : p.id,
        username: isAnon ? '' : p.username,
        display_name: p.display_name || (isAnon ? '匿名同学' : '用户'),
        points: pts,
        user_group: p.user_group || 'member',
        level: getPointsLevel(pts),
        is_me: (typeof p.is_me === 'boolean') ? p.is_me : !!(me && p.id && p.id === me.id),
        is_anon: isAnon
      };
    }).filter(function (p) { return p.points > 0 || p.is_me; });
  } catch (e) {
    var errArr = [];
    errArr._error = (e && e.message) || '信用排行榜加载失败';
    return errArr;
  }
}


function startOnlineTimeTracking() {
  if (_onlineTracker.heartbeatTimer || !_currentUser || _currentUser.isGuest) return;
  _onlineTracker.lastActive = Date.now();

  var keys = { date: 'tatabox_points_online_date', count: 'tatabox_points_online_count' };
  try {
    var today = _localDateStr();
    var savedDate = localStorage.getItem(keys.date);
    _onlineTracker.rewardedToday = savedDate === today ? parseInt(localStorage.getItem(keys.count) || '0', 10) : 0;
  } catch (e) { _onlineTracker.rewardedToday = 0; }

  function onActivity() { _onlineTracker.lastActive = Date.now(); }
  document.addEventListener('mousemove', onActivity, { passive: true });
  document.addEventListener('keydown', onActivity, { passive: true });
  document.addEventListener('touchstart', onActivity, { passive: true });

  _onlineTracker.heartbeatTimer = setInterval(async function() {
    if (!_currentUser || _currentUser.isGuest || _onlineTracker.rewardedToday >= ONLINE_TIME_DAILY_CAP) return;
    var inactive = Date.now() - _onlineTracker.lastActive;
    if (inactive > ONLINE_TIME_INACTIVE_THRESHOLD_MS) return;
    var delta = await calculateEarnedPoints('online_time');
    if (delta <= 0) return;
    adjustUserPoints(delta, POINTS_EARN_RULES.online_time.reason, { source: 'online_time' }).then(function(result) {
      if (result.ok) {
        _onlineTracker.rewardedToday++;
        try {
          var today = _localDateStr();
          localStorage.setItem(keys.date, today);
          localStorage.setItem(keys.count, String(_onlineTracker.rewardedToday));
        } catch (e) {}
      }
    });
  }, ONLINE_TIME_HEARTBEAT_INTERVAL_MS);
}


/**
 * 检查并授予成就
 * @param {string} type - 成就类型: streak, score, questions, email, community, login, practice, exam, accuracy
 * @param {number} value - 对应的值
 */
async function checkAchievement(type, value) {
  var sb = getSupabase();
  if (!sb || !_currentUser) return [];

  var newAchievements = [];
  var checks = [];

  switch (type) {
    case 'streak':
      if (value >= 3) checks.push('streak_3');
      if (value >= 7) checks.push('streak_7');
      if (value >= 14) checks.push('streak_14');
      if (value >= 30) checks.push('streak_30');
      if (value >= 60) checks.push('streak_60');
      if (value >= 100) checks.push('streak_100');
      if (value >= 365) checks.push('streak_365');
      break;
    case 'score':
      if (value >= 60) checks.push('score_60');
      if (value >= 70) checks.push('score_70');
      if (value >= 80) checks.push('score_80');
      if (value >= 90) checks.push('score_90');
      if (value >= 100) checks.push('score_100');
      break;
    case 'questions':
      if (value >= 50) checks.push('questions_50');
      if (value >= 100) checks.push('questions_100');
      if (value >= 300) checks.push('questions_300');
      if (value >= 500) checks.push('questions_500');
      if (value >= 1000) checks.push('questions_1000');
      if (value >= 2000) checks.push('questions_2000');
      if (value >= 5000) checks.push('questions_5000');
      break;
    case 'accuracy':
      if (value >= 60) checks.push('accuracy_60');
      if (value >= 70) checks.push('accuracy_70');
      if (value >= 80) checks.push('accuracy_80');
      if (value >= 90) checks.push('accuracy_90');
      if (value >= 95) checks.push('accuracy_95');
      break;
    case 'email':
      checks.push('email_verified');
      break;
    case 'community':
      if (value >= 1) checks.push('community_first');
      if (value >= 5) checks.push('community_5');
      if (value >= 10) checks.push('community_10');
      if (value >= 50) checks.push('community_50');
      if (value >= 100) checks.push('community_100');
      break;
    case 'login':
      checks.push('first_login');
      break;
    case 'practice':
      checks.push('first_practice');
      break;
    case 'exam':
      if (value >= 1) checks.push('exam_first');
      if (value >= 5) checks.push('exam_5');
      if (value >= 10) checks.push('exam_10');
      break;
    case 'exam_perfect':
      checks.push('exam_perfect');
      break;
  }

  for (var i = 0; i < checks.length; i++) {
    var key = checks[i];
    try {
      // 检查是否已有此成就
      var { data: existing, error: queryError } = await sb.from('achievements')
        .select('id')
        .eq('user_id', _currentUser.id)
        .eq('achievement_key', key)
        .maybeSingle();

      // 如果 achievements 表不存在，静默跳过
      if (queryError) continue;

      if (!existing) {
        var ach = ACHIEVEMENTS[key];
        if (ach) {
          var tierInfo = ACHIEVEMENT_TIERS[ach.tier] || ACHIEVEMENT_TIERS.iron;
          var { error: insertError } = await sb.from('achievements').insert({
            user_id: _currentUser.id,
            achievement_key: key,
            achievement_name: ach.name,
            achievement_desc: ach.desc,
            achievement_icon: ach.icon,
            achievement_tier: ach.tier,
            achievement_category: ach.category || ''
          });

          // 插入成功才记录
          if (!insertError) {
            newAchievements.push({ key: key, tier: ach.tier, tierLabel: tierInfo.label, tierColor: tierInfo.color, ...ach });

            // 触发成就解锁通知
            _showAchievementNotification(ach, tierInfo);
          }
        }
      }
    } catch (e) {
      // achievements 表可能不存在，静默跳过
      continue;
    }
  }

  return newAchievements;
}


/**
 * 成就解锁通知（屏幕右上角弹出）
 */
function _showAchievementNotification(ach, tierInfo) {
  try {
    if (!document.getElementById('achieve-notif-style')) {
      var st = document.createElement('style');
      st.id = 'achieve-notif-style';
      st.textContent = [
        '.ach-notif{position:fixed;top:20px;right:20px;z-index:10000;display:flex;align-items:center;gap:14px;max-width:340px;padding:14px 18px 14px 14px;border-radius:16px;overflow:hidden;color:var(--color-text,#2c3e30);background:var(--color-surface,#fff);border:1px solid rgba(196,149,106,.35);box-shadow:0 14px 44px rgba(20,30,20,.18),0 2px 8px rgba(0,0,0,.06),inset 0 1px 0 rgba(255,255,255,.7);font-family:var(--font-sans,system-ui,sans-serif);animation:achIn .55s cubic-bezier(.22,1,.36,1)}',
        '.ach-notif.out{animation:achOut .45s ease forwards}',
        '.ach-notif-icon{flex-shrink:0;width:54px;height:54px;display:flex;align-items:center;justify-content:center;border-radius:16px;background:var(--color-bg-warm,#f5f0e8);box-shadow:inset 0 0 0 1px rgba(196,149,106,.35),0 4px 14px rgba(0,0,0,.08)}',
        '.ach-notif-body{min-width:0}',
        '.ach-notif-tier{font-size:.6rem;font-weight:700;letter-spacing:.16em;text-transform:uppercase;margin-bottom:3px}',
        '.ach-notif-name{font-family:var(--font-serif,\'Noto Serif SC\',serif);font-size:1.05rem;font-weight:700;line-height:1.3;color:var(--color-deep,#1a2f1d)}',
        '.ach-notif-desc{font-size:.78rem;color:var(--color-text-muted,#8a8578);margin-top:3px;line-height:1.45}',
        '.ach-notif-shine{position:absolute;top:0;left:0;right:0;height:2px;background:none}',
        '@keyframes achIn{from{transform:translateX(120%) scale(.96);opacity:0}to{transform:translateX(0) scale(1);opacity:1}}',
        '@keyframes achOut{to{transform:translateX(120%) scale(.96);opacity:0}}',
        '@media(prefers-reduced-motion:reduce){.ach-notif{animation:none}}'
      ].join('\n');
      document.head.appendChild(st);
    }

    var tierColor = (tierInfo && tierInfo.color) || '#c4956a';
    var tierLabel = (tierInfo && tierInfo.label) || '成就';
    var badge = '';
    if (typeof window.renderBadgeSvg === 'function') {
      try { badge = window.renderBadgeSvg(ach.key, { size: 46, earned: true }); } catch (e) { badge = ''; }
    }

    var notif = document.createElement('div');
    notif.className = 'ach-notif';
    notif.setAttribute('role', 'status');
    notif.innerHTML =
      '<div class="ach-notif-icon">' +
        (badge || '<span class="ach-notif-fallback">' + (ach.name ? ach.name.charAt(0) : '') + '</span>') +
      '</div>' +
      '<div class="ach-notif-body">' +
        '<div class="ach-notif-tier" style="color:' + tierColor + '">' + tierLabel + ' · 解锁成就</div>' +
        '<div class="ach-notif-name">' + ach.name + '</div>' +
        '<div class="ach-notif-desc">' + ach.desc + '</div>' +
      '</div>' +
      '<div class="ach-notif-shine"></div>';
    document.body.appendChild(notif);

    setTimeout(function () {
      notif.classList.add('out');
      setTimeout(function () {
        if (notif.parentNode) notif.parentNode.removeChild(notif);
      }, ACHIEVE_NOTIF_FADE_MS);
    }, ACHIEVE_NOTIF_DISPLAY_MS);
  } catch (e) {
    // 静默失败
  }
}


/**
 * 获取用户所有成就
 */
async function getUserAchievements() {
  var sb = getSupabase();
  if (!sb || !_currentUser) return [];
  try {
    var { data } = await sb.from('achievements')
      .select('*')
      .eq('user_id', _currentUser.id)
      .order('created_at', { ascending: true });
    return data || [];
  } catch (e) {
    return [];
  }
}


/**
 * 获取所有可用成就定义
 */
function getAllAchievements() {
  return ACHIEVEMENTS;
}


/**
 * 获取成就段位定义
 */
function getAchievementTiers() {
  return ACHIEVEMENT_TIERS;
}


/**
 * 获取成就分类定义
 */
function getAchievementCategories() {
  return ACHIEVEMENT_CATEGORIES;
}



/**
 * 记录今日打卡
 * 每天首次练习/考试/阅读时自动调用
 */
async function recordDailyCheckIn() {
  if (!_currentUser) return null;
  if (!_currentUser.isGuest && typeof getSupabase === 'function') {
    var sb = getSupabase();
    if (sb) {
      try {
        var res = await sb.rpc('record_checkin');
        if (res && res.error) throw res.error;
        var d = res && res.data;
        if (d && d.ok) {
          if (!d.already && typeof window.checkAchievement === 'function') {
            window.checkAchievement('streak', d.streak || 0);
          }
          if (typeof d.points === 'number') {
            _currentUser.points = d.points;
            _notifyCreditChanged(d.points, 'checkin');
          }
          return { already: !!d.already, date: d.date || _localDateStr(), streak: d.streak || 0 };
        }
      } catch (e) {
        if (!_isRpcMissing(e)) {
          console.warn('[打卡] 服务端打卡失败:', (e && e.message) || e);
          return null;
        }
        // v24 未部署 → 旧路径兜底
      }
    }
  }
  return _legacyRecordDailyCheckIn();
}

/** 旧版打卡（v24 未部署时的兼容路径） */
async function _legacyRecordDailyCheckIn() {
  if (!_currentUser) return null;
  try {
    var today = _localDateStr(); // YYYY-MM-DD（本地时区）
    var userId = _currentUser.id;

    // 检查今天是否已打卡
    var existResult = await sbFetchRest('GET', 'daily_checkins',
      'user_id=eq.' + encodeURIComponent(userId) + '&checkin_date=eq.' + encodeURIComponent(today) + '&select=id');
    if (!existResult.ok) return null;
    var existing = Array.isArray(existResult.data) ? existResult.data : [];
    if (existing.length > 0) return { already: true, date: today };

    // 获取昨天日期
    var yesterday = _localDateStr(new Date(Date.now() - 86400000));
    // 查询昨天是否打卡
    var ydResult = await sbFetchRest('GET', 'daily_checkins',
      'user_id=eq.' + encodeURIComponent(userId) + '&checkin_date=eq.' + encodeURIComponent(yesterday) + '&select=streak_count');
    var yesterdayCheckin = (ydResult.ok && Array.isArray(ydResult.data) && ydResult.data.length > 0)
      ? ydResult.data[0] : null;

    var streakCount = yesterdayCheckin ? (yesterdayCheckin.streak_count + 1) : 1;

    // 插入今日打卡记录
    var insertResult = await sbFetchRest('POST', 'daily_checkins', null, {
      user_id: userId,
      checkin_date: today,
      streak_count: streakCount
    });

    if (!insertResult.ok) return null;

    // 更新 profiles 表的 streak 信息（同时维护最长连续打卡，避免「最长连续」恒为 0）
    var longestStreak = streakCount;
    try {
      var longestRes = await sbFetchRest('GET', 'profiles',
        'id=eq.' + encodeURIComponent(userId) + '&select=longest_streak');
      var longestData = (longestRes.ok && Array.isArray(longestRes.data) && longestRes.data.length > 0)
        ? longestRes.data[0] : null;
      if (longestData && typeof longestData.longest_streak === 'number' && longestData.longest_streak > longestStreak) {
        longestStreak = longestData.longest_streak;
      }
    } catch (e) { /* 静默 */ }

    var patchResult = await sbFetchRest('PATCH', 'profiles', 'id=eq.' + encodeURIComponent(userId), {
      current_streak: streakCount,
      longest_streak: longestStreak,
      last_checkin: today
    });
    if (!patchResult.ok) {
      // profiles 更新失败不应阻断打卡本身，仅记录
      console.warn('[TATABOX] 打卡后更新 profiles 失败:', patchResult.status);
    }

    // 打卡加信用（幂等键：同一天只发一次）
    try {
      var delta = await calculateEarnedPoints('daily_checkin');
      if (delta > 0) {
        await adjustUserPoints(delta, POINTS_EARN_RULES.daily_checkin.reason, {
          source: 'checkin',
          actionKey: 'DAILY_CHECKIN',
          eventKey: 'checkin:' + today
        });
      }
    } catch (e) { /* 静默 */ }

    // 检查是否获得成就
    if (typeof window.checkAchievement === 'function') {
      window.checkAchievement('streak', streakCount);
    }

    return { already: false, date: today, streak: streakCount };
  } catch (e) {
    return null;
  }
}


/**
 * 获取打卡数据
 */
async function getCheckInData() {
  if (!_currentUser) return { current_streak: 0, longest_streak: 0, total_checkins: 0, calendar: [] };
  try {
    var userId = _currentUser.id;

    // 获取 profile 中的 streak 数据
    var profileResult = await sbFetchRest('GET', 'profiles',
      'id=eq.' + encodeURIComponent(userId) + '&select=current_streak,longest_streak,last_checkin');
    var profile = (profileResult.ok && Array.isArray(profileResult.data) && profileResult.data.length > 0)
      ? profileResult.data[0] : null;

    // 获取最近30天打卡日历
    var thirtyDaysAgo = _localDateStr(new Date(Date.now() - 30 * 86400000));
    var calResult = await sbFetchRest('GET', 'daily_checkins',
      'user_id=eq.' + encodeURIComponent(userId) + '&checkin_date=gte.' + encodeURIComponent(thirtyDaysAgo) + '&order=checkin_date.desc&select=checkin_date,streak_count');
    var calendar = (calResult.ok && Array.isArray(calResult.data)) ? calResult.data : [];

    // 获取总打卡天数
    var countResult = await sbFetchRest('GET', 'daily_checkins',
      'user_id=eq.' + encodeURIComponent(userId) + '&select=id');
    var totalCheckins = (countResult.ok && Array.isArray(countResult.data)) ? countResult.data.length : 0;

    return {
      current_streak: (profile && profile.current_streak) || 0,
      longest_streak: (profile && profile.longest_streak) || 0,
      total_checkins: totalCheckins,
      last_checkin: (profile && profile.last_checkin) || null,
      calendar: calendar
    };
  } catch (e) {
    return { current_streak: 0, longest_streak: 0, total_checkins: 0, calendar: [] };
  }
}

window.invalidateLeaderboardCache = invalidateLeaderboardCache;

window.checkAchievement = checkAchievement;

window.getUserAchievements = getUserAchievements;

window.getAllAchievements = getAllAchievements;

window.getAchievementTiers = getAchievementTiers;

window.getAchievementCategories = getAchievementCategories;

window.recordDailyCheckIn = recordDailyCheckIn;

window.getCheckInData = getCheckInData;

window.getUserPoints = getUserPoints;

window.getCreditSnapshot = getCreditSnapshot;

window.adjustUserPoints = adjustUserPoints;

window.getPointsLevel = getPointsLevel;

window.isUncivilContent = isUncivilContent;

window.getBehaviorCount = getBehaviorCount;

window.calculateEarnedPoints = calculateEarnedPoints;

window.canPerformAction = canPerformAction;

window.syncPointsToCloud = syncPointsToCloud;

window.getPointsLeaderboard = getPointsLeaderboard;

window.createCRAppeal = createCRAppeal;

window.updateCRAppeal = updateCRAppeal;

window.getUserPointsAppeals = getUserPointsAppeals;

window.getPendingCRAppeals = getPendingCRAppeals;

window.resolveCRAppeal = resolveCRAppeal;

window.startOnlineTimeTracking = startOnlineTimeTracking;

window.updateBioScore = updateBioScore;

window.getLeaderboard = getLeaderboard;
