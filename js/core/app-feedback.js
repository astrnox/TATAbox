/**
 * TATABOX — 用户反馈弹窗（M-01 自 app.js 拆分）
 * ------------------------------------------------------------
 * 由 index.html 在 app.js 之后加载；window.showFeedbackModal 入口保持不变。
 * 反馈采用「本机先落盘 → 登录态再上云」两段式：
 *   status = pending | submitted | failed
 * 只有云端确认写入成功才显示“已提交”，避免伪成功。
 * ============================================================
 */
'use strict';

var FEEDBACK_STORE_KEY = 'tatabox_feedbacks';
var FEEDBACK_MAX_LOCAL = 100;

function _readFeedbackStore() {
  try {
    var raw = localStorage.getItem(FEEDBACK_STORE_KEY);
    if (!raw) return [];
    var list = JSON.parse(raw);
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

function _writeFeedbackStore(list) {
  try {
    var arr = Array.isArray(list) ? list : [];
    if (arr.length > FEEDBACK_MAX_LOCAL) arr = arr.slice(arr.length - FEEDBACK_MAX_LOCAL);
    localStorage.setItem(FEEDBACK_STORE_KEY, JSON.stringify(arr));
  } catch (e) {
    // 配额满时保留最近 20 条
    try {
      localStorage.setItem(FEEDBACK_STORE_KEY, JSON.stringify((list || []).slice(-20)));
    } catch (e2) {}
  }
}

function _newFeedbackId(prefix) {
  return (prefix || 'fb_') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

/** 脱敏：错误详情里可能带 token / 邮箱，入库前替换 */
function _redactSensitive(text) {
  return String(text == null ? '' : text)
    .replace(/([?&](?:token|access_token|refresh_token|code|email)=)[^&\s]+/gi, '$1[已隐藏]')
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[邮箱已隐藏]');
}

/** 去掉 URL 查询串，避免 token / 邮箱等敏感参数进入反馈库 */
function _safeUrl(raw) {
  try {
    var u = new URL(String(raw || ''), window.location.origin);
    return u.origin + u.pathname + (u.hash || '');
  } catch (e) {
    return String(raw || '').split('?')[0].slice(0, 500);
  }
}

function _currentFeedbackUser() {
  try {
    var me = (typeof getCurrentUser === 'function') ? getCurrentUser() : null;
    if (!me || me.isGuest) return null;
    return { id: me.id, username: me.username || '' };
  } catch (e) {
    return null;
  }
}

/**
 * 写入一条本地反馈记录，返回记录本身。
 * @param {Object} record
 * @returns {Object}
 */
function _saveLocalFeedback(record) {
  var list = _readFeedbackStore();
  list.push(record);
  _writeFeedbackStore(list);
  return record;
}

function _updateLocalFeedback(id, patch) {
  var list = _readFeedbackStore();
  for (var i = 0; i < list.length; i++) {
    if (list[i] && list[i].id === id) {
      Object.assign(list[i], patch || {});
      _writeFeedbackStore(list);
      return list[i];
    }
  }
  return null;
}

/**
 * 尝试把一条反馈写入 Supabase。
 * @returns {Promise<{ok:boolean, reason?:string}>}
 */
function _sendFeedbackToCloud(record) {
  return new Promise(function (resolve) {
    var me = _currentFeedbackUser();
    if (!me) { resolve({ ok: false, reason: 'not-logged-in' }); return; }
    try {
      var payload = {
        type: record.type || 'suggestion',
        title: String(record.title || '').slice(0, 200),
        description: String(record.description || '').slice(0, 5000),
        contact: String(record.contact || '').slice(0, 200),
        url: String(record.url || '').slice(0, 500),
        user_agent: String(record.userAgent || '').slice(0, 500),
        user_id: me.id
      };
      var send = null;
      if (typeof window.sbInsert === 'function') {
        send = window.sbInsert('feedbacks', payload);
      } else {
        var sb = (typeof getSupabase === 'function') ? getSupabase() : null;
        if (!sb) { resolve({ ok: false, reason: 'supabase-unavailable' }); return; }
        send = sb.from('feedbacks').insert(payload);
      }
      Promise.resolve(send).then(function (res) {
        if (res && res.error) {
          resolve({ ok: false, reason: res.error.message || String(res.error) });
        } else {
          resolve({ ok: true });
        }
      }).catch(function (err) {
        resolve({ ok: false, reason: (err && err.message) || String(err) });
      });
    } catch (e) {
      resolve({ ok: false, reason: (e && e.message) || String(e) });
    }
  });
}

/**
 * 提交一条反馈：先落本地，再尝试上云，并如实返回状态。
 * @param {Object} record
 * @returns {Promise<{status:'submitted'|'saved_local'|'failed', id:string, reason?:string}>}
 */
async function _submitFeedbackRecord(record) {
  record.status = 'pending';
  record.attempts = 0;
  try {
    _saveLocalFeedback(record);
  } catch (e) {
    return { status: 'failed', id: record.id, reason: (e && e.message) || 'local-storage-failed' };
  }

  if (!_currentFeedbackUser()) {
    return { status: 'saved_local', id: record.id, reason: 'not-logged-in' };
  }

  var result = await _sendFeedbackToCloud(record);
  record.attempts = 1;
  if (result.ok) {
    _updateLocalFeedback(record.id, { status: 'submitted', attempts: 1, lastError: '' });
    return { status: 'submitted', id: record.id };
  }
  _updateLocalFeedback(record.id, { status: 'failed', attempts: 1, lastError: result.reason || '' });
  return { status: 'saved_local', id: record.id, reason: result.reason || 'cloud-failed' };
}

/**
 * 错误卡片「一键反馈」入口（由 utils.js 调用）。
 * @param {{id?:string,message:string,detail?:string,route?:string,ts?:number,count?:number}} entry
 * @returns {Promise<{status:string,id:string}>}
 */
async function submitErrorFeedback(entry) {
  entry = entry || {};
  var message = _redactSensitive(String(entry.message || '未命名错误')).slice(0, 300);
  var errorDetail = _redactSensitive(String(entry.detail || '')).slice(0, 3000);
  var me = _currentFeedbackUser();
  var now = new Date();
  var record = {
    id: _newFeedbackId('errfb_'),
    type: 'bug',
    title: ('[错误卡片] ' + message).slice(0, 200),
    description: [
      '来源：错误卡片「一键反馈」',
      '提示：' + message,
      errorDetail ? ('详情：' + errorDetail) : '',
      '页面：' + _safeUrl(window.location.href),
      '路由：' + (entry.route || window.location.hash || ''),
      '发生时间：' + new Date(entry.ts || Date.now()).toISOString(),
      '提交时间：' + now.toISOString(),
      'UA：' + ((typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : ''),
      '出现次数：' + (entry.count || 1)
    ].filter(Boolean).join('\n').slice(0, 5000),
    contact: '',
    url: _safeUrl(window.location.href),
    userAgent: (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '',
    user: me ? { id: me.id, username: me.username } : null,
    createdAt: now.toISOString(),
    source: 'error-card',
    appVersion: (typeof window.APP_VERSION === 'string') ? window.APP_VERSION : ''
  };

  var result = await _submitFeedbackRecord(record);
  if (result.status === 'submitted') return { status: 'submitted', id: record.id };
  if (result.status === 'saved_local') return { status: 'saved_local', id: record.id, reason: result.reason };
  return { status: 'failed', id: record.id, reason: result.reason };
}

/**
 * 网络恢复 / 重新登录后，把 pending/failed 的反馈补交上去。
 * 不阻塞 UI；返回实际提交成功的条数。
 */
async function flushPendingFeedbacks() {
  if (!_currentFeedbackUser()) return 0;
  var list = _readFeedbackStore();
  var sent = 0;
  for (var i = 0; i < list.length; i++) {
    var record = list[i];
    // 旧版本记录没有 status 字段，无法判断是否已送达：不自动重发，避免重复刷屏
    if (!record || !record.status || record.status === 'submitted') continue;
    if (record.attempts >= 5) continue; // 避免一条坏数据无限重试
    var res = await _sendFeedbackToCloud(record);
    if (res.ok) {
      _updateLocalFeedback(record.id, { status: 'submitted', attempts: (record.attempts || 0) + 1, lastError: '' });
      sent++;
    } else {
      _updateLocalFeedback(record.id, { status: 'failed', attempts: (record.attempts || 0) + 1, lastError: res.reason || '' });
    }
  }
  return sent;
}

function showFeedbackModal() {
  var existing = document.getElementById('feedback-modal');
  if (existing) {
    existing.classList.add('visible');
    return;
  }

  var overlay = document.createElement('div');
  overlay.id = 'feedback-modal';
  overlay.className = 'auth-modal-overlay';
  overlay.innerHTML = `
    <div class="auth-container" style="max-width:500px;">
      <button class="auth-close-btn" data-on='["closeFeedbackModal"]' title="关闭">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>
      </button>
      <div style="padding:24px 20px;">
        <h2 class="auth-form-title" style="margin-bottom:4px;">用户反馈</h2>
        <p class="auth-form-sub" style="margin-bottom:20px;">告诉我们你的想法，帮助我们改进 TATABOX</p>

        <div class="auth-field bq-mb-14">
          <label class="bq-hint--block-sm">反馈类型</label>
          <select id="feedback-type" style="width:100%;padding:10px 14px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);border-radius:8px;color:var(--text-primary,#e0e0e0);font-size:0.9rem;outline:none;">
            <option value="bug">Bug 报告</option>
            <option value="feature">功能建议</option>
            <option value="question_error">题目/内容纠错</option>
            <option value="suggestion">其他建议</option>
          </select>
        </div>

        <div class="auth-field bq-mb-14">
          <label class="bq-hint--block-sm">标题</label>
          <input type="text" id="feedback-title" class="auth-input" placeholder="简要描述你的反馈" style="width:100%;box-sizing:border-box;" maxlength="200">
        </div>

        <div class="auth-field bq-mb-14">
          <label class="bq-hint--block-sm">详细描述</label>
          <textarea id="feedback-description" class="auth-input" placeholder="请详细描述问题或建议..." style="width:100%;box-sizing:border-box;min-height:100px;resize:vertical;font-family:inherit;" rows="4" maxlength="5000"></textarea>
        </div>

        <div class="auth-field bq-mb-14">
          <label class="bq-hint--block-sm">联系方式（选填）</label>
          <input type="text" id="feedback-contact" class="auth-input" placeholder="QQ/微信/邮箱，方便我们回复" style="width:100%;box-sizing:border-box;" maxlength="200">
        </div>

        <div style="margin-bottom:14px;padding:10px 12px;background:rgba(58,140,92,0.08);border:1px solid rgba(58,140,92,0.25);border-radius:8px;font-size:0.82rem;color:var(--text-secondary,#9aa5a0);line-height:1.6;">
          想得到更快的回复，建议直接去 GitHub 提 Issue（有模板，填起来很快）：
          <br>
          <button type="button" data-stop-propagation data-on='["_cspOpenGitHub"]' style="margin-top:8px;padding:6px 14px;border-radius:8px;background:rgba(58,140,92,0.15);border:1px solid rgba(58,140,92,0.4);color:#7fd0a3;font-size:0.82rem;cursor:pointer;">前往 GitHub 提 Issue →</button>
        </div>

        <button type="button" class="auth-btn" id="feedback-submit-btn" data-on='["handleFeedbackSubmit"]' data-prevent-default style="width:100%;">提交反馈</button>
        <p class="auth-error" id="feedback-error" style="margin-top:8px;"></p>
        <p style="margin-top:14px;text-align:center;font-size:0.78rem;color:rgba(255,255,255,0.35);">作者（高中生）较忙，回复可能偏慢，见谅 · 作者 astrnox · astrnox@163.com · QQ 3930523703</p>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  overlay.addEventListener('click', function(e) {
    if (e.target === overlay) closeFeedbackModal();
  });

  setTimeout(function() { overlay.classList.add('visible'); }, 10);
}

/**
 * 关闭反馈弹窗
 */
function closeFeedbackModal() {
  var modal = document.getElementById('feedback-modal');
  if (modal) modal.classList.remove('visible');
}

/**
 * 提交反馈（普通弹窗）。
 * 登录态等待云端结果；未登录/离线明确提示“已保存到本机”。
 */
async function handleFeedbackSubmit() {
  var typeEl = document.getElementById('feedback-type');
  var titleEl = document.getElementById('feedback-title');
  var descEl = document.getElementById('feedback-description');
  var contactEl = document.getElementById('feedback-contact');
  var errorEl = document.getElementById('feedback-error');
  var submitBtn = document.getElementById('feedback-submit-btn');

  var type = typeEl ? typeEl.value : 'suggestion';
  var title = titleEl ? titleEl.value.trim() : '';
  var description = descEl ? descEl.value.trim() : '';
  var contact = contactEl ? contactEl.value.trim() : '';

  if (!title) {
    if (errorEl) errorEl.textContent = '请填写标题';
    return;
  }
  if (!description) {
    if (errorEl) errorEl.textContent = '请填写详细描述';
    return;
  }

  var me = _currentFeedbackUser();
  var record = {
    id: _newFeedbackId('fb_'),
    type: type,
    title: title.slice(0, 200),
    description: description.slice(0, 5000),
    contact: contact.slice(0, 200),
    url: _safeUrl(window.location.href),
    userAgent: (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '',
    user: me ? { id: me.id, username: me.username } : null,
    createdAt: new Date().toISOString(),
    source: 'modal',
    appVersion: (typeof window.APP_VERSION === 'string') ? window.APP_VERSION : ''
  };

  if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = '提交中…'; }
  if (errorEl) errorEl.textContent = '';

  var result = await _submitFeedbackRecord(record);

  if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = '提交反馈'; }

  closeFeedbackModal();
  if (result.status === 'submitted') {
    showToast('反馈已提交，感谢你的建议');
  } else if (result.status === 'saved_local') {
    showToast(me ? '已保存到本机，云端暂时不可用，联网后会自动补交' : '已保存到本机；登录后会自动提交到云端');
  } else {
    showToast('反馈保存失败，请复制内容后通过 GitHub Issue 提交', 'error',
      0, result.reason || 'local-storage-failed');
  }
}

/**
 * P1-21：带“撤销”按钮的操作反馈条，用于删除等可逆操作。
 * 自动经过 options.duration 后消失（不触发撤销）；点“撤销”则执行 onUndo 并收起。
 * 返回 { dismiss }，调用方可主动收起（例如已重新恢复场景）。
 * 仅用 DOM API + addEventListener，无内联脚本（符合 CSP）。
 * @param {string} message - 提示文本
 * @param {Function} onUndo - 点撤销时执行的回调
 * @param {Object} [options] - { duration, label }
 * @returns {{ dismiss: Function }}
 */

// M-01：反馈弹窗入口随实现一起挂载，避免 app.js 引用未定义函数
window.showFeedbackModal = showFeedbackModal;
window.closeFeedbackModal = closeFeedbackModal;
window.handleFeedbackSubmit = handleFeedbackSubmit;
window.submitErrorFeedback = submitErrorFeedback;
window.flushPendingFeedbacks = flushPendingFeedbacks;

// 网络恢复 / 页面加载后补交未送达反馈（不阻塞首屏）
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('online', function () {
    try { flushPendingFeedbacks(); } catch (e) {}
  });
  setTimeout(function () {
    if (typeof navigator !== 'undefined' && navigator.onLine !== false) {
      try { flushPendingFeedbacks(); } catch (e) {}
    }
  }, 8000);
}

// 注册到全站唯一命名空间（window.BioQuest；旧全局别名保留）
(function () {
  var BQ = (typeof window !== 'undefined') ? (window.BioQuest = window.BioQuest || {}) : {};
  BQ.app = BQ.app || {};
  BQ.app.feedback = {
    showFeedbackModal: showFeedbackModal,
    closeFeedbackModal: closeFeedbackModal,
    handleFeedbackSubmit: handleFeedbackSubmit,
    submitErrorFeedback: submitErrorFeedback,
    flushPendingFeedbacks: flushPendingFeedbacks
  };
})();
