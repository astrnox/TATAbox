/**
 * ============================================================
 * TATABOX — 社区模块
 * 提供帖子发布、评论、点赞、标签筛选等功能
 * ============================================================
 */

/* CSP 便捷委托：原内联 onmouseover/onmouseout 的悬浮样式收敛为最小全局函数 */
if (typeof window._cspHoverIn !== 'function') {
  window._cspHoverIn = function (el) { el.style.transform = 'translateY(-1px)'; el.style.boxShadow = '0 4px 12px rgba(90,125,92,0.3)'; };
}
if (typeof window._cspHoverOut !== 'function') {
  window._cspHoverOut = function (el) { el.style.transform = ''; el.style.boxShadow = ''; };
}

(function () {
  'use strict';

  // 先暴露一个安全的 initCommunity，防止 IIFE 内部任何错误导致函数未定义
  function _initCommunitySafe(target) {
    if (!target) {
      if (typeof AppState !== 'undefined' && AppState.rootElement) {
        target = AppState.rootElement;
      } else {
        target = document.getElementById('page-content');
      }
    }
    if (target) {
      target.innerHTML = '<div class="bq-empty-block">' +
        '<p class="bq-error-title">社区模块加载失败</p>' +
        '<p class="bq-note">请刷新页面或稍后重试</p>' +
        '<button data-on=\'["_cspReload"]\' class="bq-btn--compact">刷新页面</button>' +
        '</div>';
    }
  }
  window.initCommunity = _initCommunitySafe;

  /** 认证会话恢复只等待一次，避免异常情况下反复重绘 */
  var _communityAuthWaited = false;
  /** 当前社区页渲染时使用的登录态，用于登录/登出后按需重绘 */
  var _renderedLoggedIn = null;

  var _communityState = {
    posts: [],
    currentPage: 1,
    totalPages: 1,
    totalPosts: 0,
    currentTag: '',
    activeTab: 'recommend',   // 'recommend' | 'hot'
    hasMore: true,
    loading: false,
    expandedPostId: null,
    commentsCache: {},
    commentsExpanded: {},     // { postId: true/false }  — 是否展开全部评论
    commentSort: 'asc',       // 'asc' 最早优先 | 'desc' 最新优先
    replyTarget: null,        // { postId, commentId, name } — 当前正在回复的评论
    loadError: false,
    seedMode: false
  };

  var TAG_LIST = [
    { key: '', label: '全部', color: 'var(--color-sage)' },
    { key: '求助', label: '求助', color: '#e8a830' },
    { key: '经验分享', label: '经验分享', color: '#3a8c5c' },
    { key: '讨论', label: '讨论', color: '#5a7d5c' },
    { key: '笔记', label: '笔记', color: '#c4956a' }
  ];


  function _showToast(msg, type) {
    var existing = document.getElementById('community-toast');
    if (existing) existing.remove();
    var toast = document.createElement('div');
    toast.id = 'community-toast';
    var bg = type === 'success' ? 'var(--color-sage)' : (type === 'info' ? 'var(--text-primary)' : 'var(--color-error)');
    toast.style.cssText = 'position:fixed;bottom:80px;left:50%;transform:translateX(-50%);background:' + bg + ';color:#fff;padding:12px 24px;border-radius:12px;font-size:14px;z-index:10000;animation:fadeInUp 0.3s ease;max-width:90%;text-align:center;';
    toast.textContent = msg;
    document.body.appendChild(toast);
    setTimeout(function() { toast.remove(); }, 3000);
  }

  function _showAppealToast(msg, appealId) {
    var existing = document.getElementById('community-toast');
    if (existing) existing.remove();
    var toast = document.createElement('div');
    toast.id = 'community-toast';
    toast.style.cssText = 'position:fixed;bottom:80px;left:50%;transform:translateX(-50%);background:var(--color-error);color:#fff;padding:14px 20px;border-radius:12px;font-size:14px;z-index:10000;animation:fadeInUp 0.3s ease;max-width:92%;text-align:center;display:flex;flex-direction:column;gap:10px;align-items:center;';
    toast.innerHTML = '<div>' + escapeHtml(msg) + '</div>' +
      '<button id="community-appeal-btn" style="background:#fff;color:var(--color-error);border:none;padding:6px 16px;border-radius:16px;font-size:13px;font-weight:600;cursor:pointer;">我觉得被误判，提交申诉</button>';
    document.body.appendChild(toast);

    var appealBtn = document.getElementById('community-appeal-btn');
    if (appealBtn) {
      appealBtn.addEventListener('click', async function() {
        // 修复 P0-3：用模态对话框替代原生 prompt（项目硬约束）
        var note = await _showAppealModal();
        if (note === null) return;
        var updateFn = (typeof window.updateCRAppeal === 'function') ? window.updateCRAppeal : (typeof updateCRAppeal === 'function' ? updateCRAppeal : null);
        if (!updateFn || !appealId) {
          _showToast('申诉功能暂不可用');
          return;
        }
        var result = await updateFn(appealId, note);
        if (result && result.ok) {
          _showToast('申诉已提交，管理员复核后将恢复信用');
        } else {
          _showToast('申诉提交失败：' + errText(result));
        }
      });
    }
    setTimeout(function() { if (toast.parentNode) toast.remove(); }, 8000);
  }

  /**
   * 申诉模态对话框（替代原生 prompt，遵循项目硬约束）
   * @returns {Promise<string|null>} 用户输入的申诉说明，null 表示取消
   */
  function _showAppealModal() {
    return new Promise(function(resolve) {
      // 移除已有模态
      var existing = document.getElementById('community-appeal-modal');
      if (existing) existing.remove();

      var overlay = document.createElement('div');
      overlay.id = 'community-appeal-modal';
      overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.5);z-index:10001;display:flex;align-items:center;justify-content:center;padding:20px;';

      var panel = document.createElement('div');
      panel.style.cssText = 'background:var(--color-white,#fff);border-radius:var(--radius-lg, 12px);box-shadow:var(--shadow-lg, 0 4px 16px rgba(44, 62, 48, 0.07));max-width:480px;width:100%;padding:24px;';
      panel.innerHTML =
        '<h3 style="margin:0 0 8px 0;font-size:1.15rem;color:var(--color-deep,#1a3a2a);">提交申诉</h3>' +
        '<p style="margin:0 0 16px 0;font-size:0.9rem;color:var(--text-secondary,#4a4a4a);">请说明为什么你认为这条内容没有违规（可选）</p>' +
        '<textarea id="community-appeal-input" rows="4" placeholder="例如：该内容是学术讨论，不含违规信息..." style="width:100%;box-sizing:border-box;padding:10px 14px;border:1px solid var(--border-default,#ddd);border-radius:var(--radius-sm, 4px);font-size:0.9rem;font-family:inherit;resize:vertical;outline:none;"></textarea>' +
        '<div style="display:flex;justify-content:flex-end;gap:10px;margin-top:16px;">' +
          '<button id="community-appeal-cancel" type="button" style="padding:8px 18px;border:1px solid var(--border-default,#ddd);background:transparent;color:var(--text-secondary,#4a4a4a);border-radius:var(--radius-sm, 4px);cursor:pointer;font-size:0.9rem;">取消</button>' +
          '<button id="community-appeal-submit" type="button" style="padding:8px 18px;border:none;background:var(--color-primary,#4a7c59);color:#fff;border-radius:var(--radius-sm, 4px);cursor:pointer;font-size:0.9rem;font-weight:600;">提交申诉</button>' +
        '</div>';

      overlay.appendChild(panel);
      document.body.appendChild(overlay);

      var input = document.getElementById('community-appeal-input');
      var cancelBtn = document.getElementById('community-appeal-cancel');
      var submitBtn = document.getElementById('community-appeal-submit');

      // 焦点陷阱：打开时聚焦输入框
      setTimeout(function() { if (input) input.focus(); }, 50);

      function close(value) {
        overlay.remove();
        document.removeEventListener('keydown', onKeydown);
        resolve(value);
      }
      function onKeydown(e) {
        if (e.key === 'Escape') { e.preventDefault(); close(null); }
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); close(input.value || ''); }
      }
      cancelBtn.addEventListener('click', function() { close(null); });
      submitBtn.addEventListener('click', function() { close(input.value || ''); });
      overlay.addEventListener('click', function(e) { if (e.target === overlay) close(null); });
      document.addEventListener('keydown', onKeydown);
    });
  }

  var escapeHtml = window.escapeHtml;

  // 暴露给 admin 等模块调用
  window.renderMarkdown = renderMarkdown;
  window.communityEscapeHtml = escapeHtml;

  /**
   * 完整 Markdown 渲染（复用 js/core/utils.js 的 window.BioQuestMarkdown）：
   * 支持代码块、标题、列表、引用、表格、图片、链接等；DOMPurify 消毒后输出。
   * 仅在渲染器缺失/抛错时回退到本文件的历史简化实现。
   */
  function renderMarkdown(text) {
    if (text == null || text === '') return '';
    if (typeof window.BioQuestMarkdown === 'function') {
      try {
        return _decorateMarkdownImages(window.BioQuestMarkdown(String(text), { sanitize: true }));
      } catch (e) {
        console.warn('[TATABOX Community] 完整 Markdown 渲染失败，回退简化渲染:', e);
      }
    }
    return _legacyRenderMarkdown(String(text));
  }

  /** 给 Markdown 输出中的图片补上灯箱类与隐私属性 */
  function _decorateMarkdownImages(html) {
    if (!html) return '';
    return String(html).replace(/<img\b/gi, '<img class="community-img-clickable" referrerpolicy="no-referrer"');
  }

  function _legacyRenderMarkdown(text) {
    if (!text) return '';
    var html = escapeHtml(text);
    // Bold: **text** or __text__
    html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/__(.+?)__/g, '<strong>$1</strong>');
    // Italic: *text* or _text_ (but not inside words like some_text)
    html = html.replace(/\B\*(.+?)\*\B/g, '<em>$1</em>');
    html = html.replace(/\B_(.+?)_\B/g, '<em>$1</em>');
    // Code: `text`
    html = html.replace(/`(.+?)`/g, '<code>$1</code>');
    // Images: ![alt](src) — must be before links
    // 懒加载：使用原生 loading="lazy"（浏览器按视口延迟加载，节省流量且无需点击）
    html = html.replace(/!\[(.+?)\]\((.+?)\)/g, function (match, alt, src) {
      var safeSrc = src.trim();
      if (/^\s*(javascript|vbscript)\s*:/i.test(safeSrc)) return escapeHtml(alt);
      var dataUri = safeSrc.indexOf('data:') === 0;
      if (dataUri) {
        return '<img src="' + escapeHtml(safeSrc) + '" alt="' + escapeHtml(alt) + '" style="max-width:100%;max-height:480px;object-fit:contain;border-radius:8px;margin:8px 0;cursor:pointer;" loading="lazy" class="community-img-clickable">';
      }
      return '<img src="' + escapeHtml(safeSrc) + '" alt="' + escapeHtml(alt) + '" style="max-width:100%;max-height:480px;object-fit:contain;border-radius:8px;margin:8px 0;cursor:pointer;" loading="lazy" class="community-img-clickable" referrerpolicy="no-referrer">';
    });
    // Links: [text](url) — 过滤 javascript: 等危险协议防 XSS
    // 安全修复（P1 XSS）：URL 必须先转义再插入 href 属性，防止 " 字符截断属性造成属性注入
    html = html.replace(/\[(.+?)\]\((.+?)\)/g, function (match, text, url) {
      var trimmed = url.trim();
      if (/^\s*(javascript|data|vbscript)\s*:/i.test(trimmed)) {
        return text; // 移除危险链接，仅保留文本
      }
      // 仅允许 http/https/相对路径/mailto，其他协议一律拒绝
      if (!/^(https?:\/\/|mailto:|\/|#|\.)/i.test(trimmed)) {
        return text;
      }
      var safeHref = trimmed.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      return '<a href="' + safeHref + '" target="_blank" rel="noopener noreferrer nofollow">' + text + '</a>';
    });
    // Headers: # text (must be at start of line)
    html = html.replace(/^### (.+)$/gm, '<h4>$1</h4>');
    html = html.replace(/^## (.+)$/gm, '<h3>$1</h3>');
    html = html.replace(/^# (.+)$/gm, '<h2>$1</h2>');
    // Lists: - item or * item
    html = html.replace(/^[\-\*] (.+)$/gm, '<li>$1</li>');
    html = html.replace(/(<li>.*<\/li>\n?)+/g, '<ul>$&</ul>');
    // Blockquotes: > text
    html = html.replace(/^&gt; (.+)$/gm, '<blockquote>$1</blockquote>');
    // Line breaks
    html = html.replace(/\n/g, '<br>');
    // Clean up <br> inside block elements
    html = html.replace(/<h([234])><br>/g, '<h$1>');
    html = html.replace(/<\/h([234])><br>/g, '</h$1>');
    html = html.replace(/<ul><br>/g, '<ul>');
    html = html.replace(/<\/ul><br>/g, '</ul>');
    html = html.replace(/<li><br>/g, '<li>');
    html = html.replace(/<blockquote><br>/g, '<blockquote>');
    html = html.replace(/<\/blockquote><br>/g, '</blockquote>');
    return html;
  }

  function relativeTime(dateStr) {
    if (!dateStr) return '';
    var now = Date.now();
    var then = new Date(dateStr).getTime();
    if (isNaN(then)) return dateStr;
    var diff = Math.max(0, now - then);
    var seconds = Math.floor(diff / 1000);
    if (seconds < 60) return '刚刚';
    var minutes = Math.floor(seconds / 60);
    if (minutes < 60) return minutes + '分钟前';
    var hours = Math.floor(minutes / 60);
    if (hours < 24) return hours + '小时前';
    var days = Math.floor(hours / 24);
    if (days < 30) return days + '天前';
    var months = Math.floor(days / 30);
    if (months < 12) return months + '个月前';
    return Math.floor(months / 12) + '年前';
  }

  function getAvatarColor(name) {
    var colors = ['#3a8c5c', '#5a7d5c', '#c4956a', '#e8a830', '#2d5a3f', '#8ba888', '#c0553a', '#d4a574'];
    var hash = 0;
    for (var i = 0; i < (name || '').length; i++) {
      hash = name.charCodeAt(i) + ((hash << 5) - hash);
    }
    return colors[Math.abs(hash) % colors.length];
  }

  function getInitial(name) {
    if (!name) return '?';
    return name.charAt(0).toUpperCase();
  }

  /** 仅允许 http(s) 或 data:image 头像，避免 javascript: 等协议进入 src */
  function _safeAvatarUrl(url) {
    if (!url || typeof url !== 'string') return '';
    var u = url.trim();
    if (/^https?:\/\//i.test(u) || /^data:image\//i.test(u)) return u;
    return '';
  }

  function isUserLoggedIn() {
    try {
      if (typeof window.isLoggedIn === 'function' && window.isLoggedIn()) return true;
      // 兜底：部分懒加载时序下 isLoggedIn 尚未挂载，但 _currentUser 已恢复
      if (typeof window.getCurrentUser === 'function' && window.getCurrentUser()) return true;
    } catch (e) { /* 忽略 */ }
    return false;
  }

  function getCurrentUserInfo() {
    if (typeof window.getCurrentUser === 'function') {
      var user = window.getCurrentUser();
      if (user) return { username: user.username || '', display_name: user.display_name || user.username || '' };
    }
    return { username: '', display_name: '' };
  }


  function injectCommunityStyles() {
    var styleId = 'community-styles';
    if (document.getElementById(styleId)) return;

    var style = document.createElement('style');
    style.id = styleId;
    style.textContent = '\
      /* ===== 社区页面布局（双栏） ===== */\
      .community-page {\
        max-width: 1040px;\
        margin: 0 auto;\
        padding: 32px 20px 60px;\
        display: flex;\
        gap: 28px;\
        align-items: flex-start;\
      }\
\
      .community-main {\
        flex: 1;\
        min-width: 0;\
      }\
\
      .community-sidebar {\
        width: 280px;\
        flex-shrink: 0;\
        display: flex;\
        flex-direction: column;\
        gap: 16px;\
        position: sticky;\
        top: 88px;\
      }\
\
      .community-sidebar-card {\
        background: var(--surface-primary);\
        border: 1px solid var(--border-light);\
        border-radius: var(--radius-md);\
        padding: 18px;\
      }\
\
      .community-sidebar-card-title {\
        font-size: 0.88rem;\
        font-weight: 600;\
        color: var(--text-primary);\
        margin: 0 0 12px 0;\
        padding-bottom: 10px;\
        border-bottom: 1px solid var(--border-light);\
        display: flex;\
        align-items: center;\
        gap: 6px;\
      }\
\
      .community-hot-tag {\
        display: inline-flex;\
        align-items: center;\
        gap: 4px;\
        padding: 5px 12px;\
        border-radius: var(--radius-full);\
        font-size: 0.78rem;\
        cursor: pointer;\
        border: 1px solid transparent;\
        transition: all 0.15s ease;\
        margin: 3px;\
      }\
\
      .community-hot-tag:hover {\
        transform: translateY(-1px);\
      }\
\
      .community-sidebar-stat {\
        display: flex;\
        justify-content: space-between;\
        align-items: center;\
        padding: 8px 0;\
        font-size: 0.82rem;\
        color: var(--text-secondary);\
      }\
\
      .community-sidebar-stat-value {\
        font-weight: 600;\
        color: var(--text-primary);\
      }\
\
      .community-sidebar-guide {\
        font-size: 0.8rem;\
        color: var(--text-muted);\
        line-height: 1.6;\
      }\
\
      .community-sidebar-guide li {\
        margin-bottom: 4px;\
      }\
\
      /* ===== 顶部栏 ===== */\
      .community-header {\
        display: flex;\
        align-items: center;\
        justify-content: space-between;\
        margin-bottom: 20px;\
      }\
\
      .community-title {\
        font-family: var(--font-serif, "Noto Serif SC", serif);\
        font-size: 1.6rem;\
        font-weight: 700;\
        color: var(--text-primary);\
        margin: 0;\
      }\
\
      .community-post-btn {\
        background: var(--color-sage);\
        color: #fff;\
        border: none;\
        padding: 9px 22px;\
        border-radius: var(--radius-full);\
        font-size: 0.88rem;\
        font-weight: 500;\
        cursor: pointer;\
        transition: all 0.2s ease;\
        display: flex;\
        align-items: center;\
        gap: 6px;\
      }\
\
      .community-post-btn:hover {\
        transform: translateY(-1px);\
        box-shadow: var(--shadow-md);\
      }\
\
      .community-login-banner {\
        background: rgba(90,125,92,0.06);\
        border: 1px solid rgba(90,125,92,0.15);\
        border-radius: var(--radius-md);\
        padding: 14px 18px;\
        margin-bottom: 18px;\
        display: flex;\
        align-items: center;\
        justify-content: space-between;\
        gap: 12px;\
      }\
\
      .community-login-banner-text {\
        font-size: 0.85rem;\
        color: var(--text-secondary);\
      }\
\
      .community-login-banner-btn {\
        background: var(--color-sage);\
        color: #fff;\
        border: none;\
        padding: 7px 18px;\
        border-radius: var(--radius-full);\
        font-size: 0.8rem;\
        font-weight: 500;\
        cursor: pointer;\
        white-space: nowrap;\
        transition: all 0.2s ease;\
      }\
\
      .community-login-banner-btn:hover {\
        box-shadow: var(--shadow-md);\
      }\
\
      /* ===== 标签筛选 ===== */\
      .community-tags {\
        display: flex;\
        gap: 8px;\
        margin-bottom: 20px;\
        overflow-x: auto;\
        padding-bottom: 4px;\
        -webkit-overflow-scrolling: touch;\
      }\
\
      .community-tags::-webkit-scrollbar {\
        display: none;\
      }\
\
      .community-tag-chip {\
        padding: 6px 16px;\
        border-radius: var(--radius-full);\
        font-size: 0.82rem;\
        font-weight: 500;\
        cursor: pointer;\
        border: 1.5px solid var(--border-default);\
        background: var(--surface-primary);\
        color: var(--text-secondary);\
        transition: all 0.2s ease;\
        white-space: nowrap;\
        user-select: none;\
      }\
\
      .community-tag-chip:hover {\
        border-color: var(--color-sage);\
        color: var(--color-sage);\
      }\
\
      .community-tag-chip.active {\
        background: var(--color-sage);\
        color: #fff;\
        border-color: var(--color-sage);\
      }\
\
      /* ===== 知乎风格 Tab 栏 ===== */\
      .community-tab-bar {\
        display: flex;\
        gap: 0;\
        margin-bottom: 20px;\
        border-bottom: 1px solid var(--border-light);\
        position: relative;\
      }\
\
      .community-tab-item {\
        padding: 10px 20px;\
        font-size: 0.92rem;\
        font-weight: 500;\
        color: var(--text-muted);\
        cursor: pointer;\
        border: none;\
        background: none;\
        transition: color 0.2s ease;\
        position: relative;\
        white-space: nowrap;\
      }\
\
      .community-tab-item:hover {\
        color: var(--text-primary);\
      }\
\
      .community-tab-item.active {\
        color: var(--text-primary);\
        font-weight: 600;\
      }\
\
      .community-tab-item.active::after {\
        content: "";\
        position: absolute;\
        bottom: -1px;\
        left: 50%;\
        transform: translateX(-50%);\
        width: 24px;\
        height: 3px;\
        background: var(--color-sage);\
        border-radius: 2px;\
      }\
\
      /* ===== 帖子列表 ===== */\
      .community-feed {\
        display: flex;\
        flex-direction: column;\
        gap: 0;\
      }\
\
      /* 知乎风格帖子卡片 */\
      .community-post-card {\
        background: var(--surface-primary);\
        display: flex;\
        gap: 0;\
        padding: 16px 0;\
        border-bottom: 1px solid var(--border-light);\
        transition: background 0.15s ease;\
        cursor: default;\
      }\
\
      .community-post-card:hover {\
        background: rgba(0,0,0,0.01);\
      }\
\
      .community-post-card.pinned {\
        background: var(--color-warm-50, #fdf5ee);\
        border-left: 0;\
      }\
\
      /* 左侧投票栏 */\
      .community-post-vote {\
        width: 52px;\
        flex-shrink: 0;\
        display: flex;\
        flex-direction: column;\
        align-items: center;\
        padding-top: 6px;\
        gap: 2px;\
        user-select: none;\
      }\
\
      .community-vote-btn {\
        width: 30px;\
        height: 30px;\
        border: none;\
        background: transparent;\
        cursor: pointer;\
        border-radius: 50%;\
        display: flex;\
        align-items: center;\
        justify-content: center;\
        color: var(--text-muted);\
        transition: all 0.15s ease;\
        padding: 0;\
      }\
\
      .community-vote-btn:hover {\
        background: rgba(90,125,92,0.08);\
        color: var(--color-sage);\
      }\
\
      .community-vote-btn.voted {\
        color: var(--color-sage);\
        background: rgba(90,125,92,0.1);\
      }\
\
      .community-vote-count {\
        font-size: 0.85rem;\
        font-weight: 600;\
        color: var(--text-primary);\
        line-height: 1.2;\
        min-width: 20px;\
        text-align: center;\
      }\
\
      .community-vote-count.voted {\
        color: var(--color-sage);\
      }\
\
      /* 右侧内容区 */\
      .community-post-body {\
        flex: 1;\
        min-width: 0;\
        padding-right: 4px;\
      }\
\
      .community-post-header {\
        display: flex;\
        align-items: center;\
        gap: 8px;\
        margin-bottom: 8px;\
      }\
\
      .community-avatar {\
        width: 24px;\
        height: 24px;\
        border-radius: 50%;\
        display: flex;\
        align-items: center;\
        justify-content: center;\
        color: #fff;\
        font-size: 0.65rem;\
        font-weight: 600;\
        flex-shrink: 0;\
      }\
\
      .community-post-author {\
        font-size: 0.82rem;\
        font-weight: 600;\
        color: var(--text-primary);\
      }\
\
      .community-post-badge {\
        font-size: 0.65rem;\
        padding: 1px 7px;\
        border-radius: var(--radius-full);\
        font-weight: 500;\
        white-space: nowrap;\
      }\
\
      .community-post-badge.pin-badge {\
        background: rgba(196,149,106,0.12);\
        color: var(--color-amber, #c4956a);\
      }\
\
      .community-post-badge.hot-badge {\
        background: rgba(232,168,48,0.12);\
        color: #e8a830;\
      }\
\
      .community-post-time {\
        font-size: 0.72rem;\
        color: var(--text-muted);\
        margin-left: auto;\
        white-space: nowrap;\
      }\
\
      .community-post-content {\
        font-size: 0.92rem;\
        line-height: 1.75;\
        color: var(--text-primary);\
        margin-bottom: 8px;\
        word-break: break-word;\
        cursor: auto;\
      }\
\
      .community-post-content a:hover {\
        color: var(--color-sage-dark, #3a6b4a);\
      }\
\
      .community-post-tags {\
        display: flex;\
        gap: 6px;\
        flex-wrap: wrap;\
        margin-bottom: 10px;\
      }\
\
      .community-post-tag {\
        font-size: 0.72rem;\
        padding: 2px 8px;\
        border-radius: var(--radius-full);\
        font-weight: 500;\
        transition: all 0.15s ease;\
        cursor: pointer;\
      }\
\
      .community-post-tag:hover {\
        filter: brightness(0.95);\
      }\
\
      /* 底部操作栏 */\
      .community-post-actions {\
        display: flex;\
        gap: 28px;\
        align-items: center;\
      }\
\
      .community-action-btn {\
        display: flex;\
        align-items: center;\
        gap: 4px;\
        background: none;\
        border: none;\
        color: var(--text-muted);\
        font-size: 0.8rem;\
        cursor: pointer;\
        padding: 2px 0;\
        transition: color 0.15s ease;\
      }\
\
      .community-action-btn:hover {\
        color: var(--color-sage);\
      }\
\
      .community-action-btn.liked {\
        color: #e8a830;\
      }\
\
      .community-action-btn svg {\
        width: 16px;\
        height: 16px;\
      }\
\
      /* 评论区域 */\
      .community-comments-inline {\
        margin-top: 10px;\
        padding: 10px 12px;\
        background: var(--surface-secondary, #fafaf8);\
        border-radius: 8px;\
      }\
\
      .community-comment {\
        display: flex;\
        gap: 8px;\
        margin-bottom: 10px;\
      }\
\
      .community-comment:last-child {\
        margin-bottom: 0;\
      }\
\
      .community-comment-avatar {\
        width: 22px;\
        height: 22px;\
        border-radius: 50%;\
        display: flex;\
        align-items: center;\
        justify-content: center;\
        color: #fff;\
        font-size: 0.6rem;\
        font-weight: 600;\
        flex-shrink: 0;\
      }\
\
      .community-comment-body {\
        flex: 1;\
        min-width: 0;\
      }\
\
      .community-comment-author {\
        font-size: 0.78rem;\
        font-weight: 600;\
        color: var(--text-primary);\
      }\
\
      .community-comment-text {\
        font-size: 0.84rem;\
        color: var(--text-secondary);\
        line-height: 1.55;\
        word-break: break-word;\
      }\
\
      .community-comment-time {\
        font-size: 0.68rem;\
        color: var(--text-muted);\
        margin-top: 2px;\
      }\
\
      /* 展开全部评论 */\
      .community-expand-comments-btn {\
        display: block;\
        width: 100%;\
        padding: 8px 0;\
        margin-top: 8px;\
        background: none;\
        border: none;\
        border-top: 1px solid var(--border-light);\
        color: var(--text-muted);\
        font-size: 0.8rem;\
        cursor: pointer;\
        transition: color 0.15s ease;\
        text-align: center;\
      }\
\
      .community-expand-comments-btn:hover {\
        color: var(--color-sage);\
      }\
\
      /* 评论输入 */\
      .community-comment-input-area {\
        display: flex;\
        gap: 8px;\
        margin-top: 10px;\
      }\
\
      .community-comment-input {\
        flex: 1;\
        padding: 7px 12px;\
        border: 1px solid var(--border-light);\
        border-radius: 16px;\
        font-size: 0.82rem;\
        font-family: inherit;\
        line-height: 1.5;\
        background: var(--surface-secondary, #fafaf8);\
        color: var(--text-primary);\
        outline: none;\
        transition: border-color 0.2s ease;\
        min-height: 34px;\
        max-height: 96px;\
        resize: none;\
        box-sizing: border-box;\
        overflow-y: auto;\
      }\
\
      .community-comment-login-hint {\
        display: flex;\
        align-items: center;\
        justify-content: space-between;\
        gap: 8px;\
        padding: 8px 14px;\
        border: 1px dashed var(--border-default);\
        border-radius: 12px;\
        background: var(--surface-secondary, #fafaf8);\
        font-size: 0.8rem;\
        color: var(--text-secondary);\
      }\
\
      .community-comment-login-btn {\
        background: var(--color-sage);\
        color: #fff;\
        border: none;\
        padding: 5px 14px;\
        border-radius: 16px;\
        font-size: 0.78rem;\
        font-weight: 500;\
        cursor: pointer;\
        transition: all 0.2s ease;\
        white-space: nowrap;\
      }\
\
      .community-comment-login-btn:hover {\
        box-shadow: var(--shadow-md);\
      }\
\
      .community-comment-input:focus {\
        border-color: var(--color-sage);\
        background: var(--surface-primary);\
      }\
\
      .community-comment-submit {\
        background: var(--color-sage);\
        color: #fff;\
        border: none;\
        padding: 7px 14px;\
        border-radius: 16px;\
        font-size: 0.8rem;\
        font-weight: 500;\
        cursor: pointer;\
        transition: all 0.2s ease;\
        white-space: nowrap;\
      }\
\
      .community-comment-submit:hover {\
        box-shadow: var(--shadow-md);\
      }\
\
      /* 浮动发布按钮 */\
      .community-float-publish {\
        position: fixed;\
        bottom: 32px;\
        right: 32px;\
        z-index: 9999;\
        width: 52px;\
        height: 52px;\
        border-radius: 50%;\
        background: var(--color-sage);\
        color: #fff;\
        border: none;\
        cursor: pointer;\
        display: flex;\
        align-items: center;\
        justify-content: center;\
        box-shadow: var(--shadow-lg);\
        transition: all 0.25s ease;\
      }\
\
      .community-float-publish:hover {\
        transform: translateY(-2px) scale(1.05);\
        box-shadow: var(--shadow-lg);\
      }\
\
      .community-float-publish svg {\
        width: 22px;\
        height: 22px;\
      }\
\
      /* 发帖弹窗 */\
      .community-compose-overlay {\
        position: fixed;\
        inset: 0;\
        z-index: 10000;\
        display: flex;\
        align-items: center;\
        justify-content: center;\
        background: rgba(5, 10, 7, 0.66);\
        animation: communityFadeIn 0.2s ease;\
      }\
\
      .community-compose-overlay.closing {\
        animation: communityFadeOut 0.15s ease forwards;\
      }\
\
      @keyframes communityFadeIn {\
        from { opacity: 0; }\
        to { opacity: 1; }\
      }\
\
      @keyframes communityFadeOut {\
        from { opacity: 1; }\
        to { opacity: 0; }\
      }\
\
      .community-compose-modal {\
        width: 90vw;\
        max-width: 520px;\
        background: var(--surface-primary);\
        border-radius: var(--radius-lg);\
        padding: 28px 24px 20px;\
        box-shadow: var(--shadow-lg);\
        animation: communitySlideUp 0.25s ease;\
      }\
\
      @keyframes communitySlideUp {\
        from { opacity: 0; transform: translateY(16px); }\
        to { opacity: 1; transform: translateY(0); }\
      }\
\
      .community-compose-header {\
        display: flex;\
        align-items: center;\
        justify-content: space-between;\
        margin-bottom: 16px;\
      }\
\
      .community-compose-title {\
        font-size: 1.1rem;\
        font-weight: 600;\
        color: var(--text-primary);\
      }\
\
      .community-compose-close {\
        width: 32px;\
        height: 32px;\
        border: none;\
        background: var(--surface-secondary);\
        border-radius: 50%;\
        font-size: 1.2rem;\
        cursor: pointer;\
        display: flex;\
        align-items: center;\
        justify-content: center;\
        color: var(--text-muted);\
        transition: all 0.15s ease;\
      }\
\
      .community-compose-close:hover {\
        background: var(--border-light);\
        color: var(--text-primary);\
      }\
\
      .community-compose-textarea {\
        width: 100%;\
        min-height: 140px;\
        padding: 12px;\
        border: 1.5px solid var(--border-default);\
        border-radius: var(--radius-sm);\
        font-size: 0.9rem;\
        font-family: inherit;\
        resize: vertical;\
        background: var(--surface-secondary);\
        color: var(--text-primary);\
        outline: none;\
        box-sizing: border-box;\
        transition: border-color 0.2s ease;\
      }\
\
      .community-compose-textarea:focus {\
        border-color: var(--color-sage);\
        background: var(--surface-primary);\
      }\
\
      .community-compose-tags-area {\
        margin-top: 12px;\
        display: flex;\
        flex-wrap: wrap;\
        gap: 6px;\
        align-items: center;\
      }\
\
      .community-compose-tag-option {\
        padding: 4px 12px;\
        border-radius: var(--radius-full);\
        font-size: 0.78rem;\
        cursor: pointer;\
        border: 1.5px solid var(--border-default);\
        background: var(--surface-primary);\
        color: var(--text-secondary);\
        transition: all 0.15s ease;\
        user-select: none;\
      }\
\
      .community-compose-tag-option.selected {\
        background: var(--color-sage);\
        color: #fff;\
        border-color: var(--color-sage);\
      }\
\
      .community-compose-footer {\
        display: flex;\
        justify-content: flex-end;\
        gap: 10px;\
        margin-top: 16px;\
      }\
\
      .community-compose-cancel {\
        padding: 8px 18px;\
        border: 1.5px solid var(--border-default);\
        background: transparent;\
        color: var(--text-secondary);\
        border-radius: var(--radius-full);\
        font-size: 0.85rem;\
        cursor: pointer;\
      }\
\
      .community-compose-submit-btn {\
        padding: 8px 22px;\
        border: none;\
        background: var(--color-sage);\
        color: #fff;\
        border-radius: var(--radius-full);\
        font-size: 0.85rem;\
        font-weight: 500;\
        cursor: pointer;\
        transition: all 0.2s ease;\
      }\
\
      .community-compose-submit-btn:hover {\
        box-shadow: var(--shadow-md);\
      }\
\
      .community-compose-submit-btn:disabled {\
        opacity: 0.5;\
        cursor: not-allowed;\
      }\
\
      .community-compose-toolbar {\
        display: flex;\
        align-items: center;\
        gap: 8px;\
        margin-top: 10px;\
      }\
\
      .community-compose-img-btn {\
        padding: 6px 14px;\
        border: 1px solid var(--border-default);\
        background: var(--surface-secondary);\
        color: var(--text-secondary);\
        border-radius: var(--radius-sm);\
        font-size: 0.82rem;\
        cursor: pointer;\
        transition: all 0.15s ease;\
      }\
\
      .community-compose-img-btn:hover {\
        border-color: var(--color-sage);\
        color: var(--color-sage);\
      }\
\
      .community-md-btn:hover {\
        background: rgba(90,125,92,0.1) !important;\
        color: var(--color-sage) !important;\
      }\
\
      /* 空状态 */\
      .community-empty {\
        text-align: center;\
        padding: 50px 20px;\
        color: var(--text-muted);\
      }\
\
      .community-empty-icon {\
        width: 64px;\
        height: 64px;\
        margin: 0 auto 16px;\
        border-radius: 50%;\
        background: var(--surface-secondary);\
        display: flex;\
        align-items: center;\
        justify-content: center;\
        font-size: 28px;\
      }\
\
      .community-empty-title {\
        font-size: 1rem;\
        font-weight: 600;\
        color: var(--text-secondary);\
        margin-bottom: 6px;\
      }\
\
      .community-empty-desc {\
        font-size: 0.85rem;\
        color: var(--text-muted);\
      }\
\
      /* 骨架屏 */\
      .community-skeleton {\
        background: var(--surface-primary);\
        border: 1px solid var(--border-light);\
        border-radius: var(--radius-md);\
        padding: 20px 22px;\
      }\
\
      .community-skeleton-header {\
        display: flex;\
        align-items: center;\
        gap: 10px;\
        margin-bottom: 12px;\
      }\
\
      .community-skeleton-avatar {\
        width: 38px;\
        height: 38px;\
        border-radius: 50%;\
        background: var(--surface-secondary);\
        animation: communityShimmer 1.5s infinite;\
      }\
\
      .community-skeleton-name {\
        width: 80px;\
        height: 14px;\
        border-radius: 4px;\
        background: var(--surface-secondary);\
        animation: communityShimmer 1.5s infinite;\
      }\
\
      .community-skeleton-line {\
        height: 13px;\
        border-radius: 4px;\
        background: var(--surface-secondary);\
        animation: communityShimmer 1.5s infinite;\
        margin-bottom: 8px;\
      }\
\
      .community-skeleton-line:last-child {\
        width: 60%;\
        margin-bottom: 0;\
      }\
\
      @keyframes communityShimmer {\
        0% { opacity: 0.5; }\
        50% { opacity: 0.8; }\
        100% { opacity: 0.5; }\
      }\
\
      /* 加载更多（保留兼容） */\
      .community-load-more {\
        text-align: center;\
        margin-top: 20px;\
      }\
\
      .community-load-more-btn {\
        background: var(--surface-secondary);\
        border: 1px solid var(--border-default);\
        color: var(--text-secondary);\
        padding: 10px 32px;\
        border-radius: var(--radius-full);\
        font-size: 0.85rem;\
        cursor: pointer;\
        transition: all 0.2s ease;\
      }\
\
      .community-load-more-btn:hover {\
        background: var(--surface-primary);\
        border-color: var(--color-sage);\
        color: var(--color-sage);\
      }\
\
      /* 分页器 */\
      .community-pagination {\
        display: flex;\
        justify-content: center;\
        align-items: center;\
        gap: 6px;\
        margin-top: 24px;\
        padding: 16px 0;\
        flex-wrap: wrap;\
      }\
      .community-page-btn {\
        padding: 6px 12px;\
        border: 1px solid var(--border-light, #ddd);\
        background: var(--surface-primary, #fff);\
        color: var(--text-secondary, #4a4a4a);\
        border-radius: 8px;\
        font-size: 0.82rem;\
        cursor: pointer;\
        transition: all 0.15s ease;\
        min-width: 36px;\
      }\
      .community-page-btn:hover:not(.disabled):not(:disabled) {\
        border-color: var(--color-sage, #5a7d5c);\
        color: var(--color-sage, #5a7d5c);\
      }\
      .community-page-btn.active {\
        background: var(--color-sage, #5a7d5c);\
        color: #fff;\
        border-color: var(--color-sage, #5a7d5c);\
      }\
      .community-page-btn.disabled, .community-page-btn:disabled {\
        opacity: 0.4;\
        cursor: not-allowed;\
      }\
      .community-page-ellipsis {\
        color: var(--text-muted, #8a8a8a);\
        padding: 0 4px;\
      }\
      .community-page-info {\
        color: var(--text-muted, #8a8a8a);\
        font-size: 0.78rem;\
        margin-left: 8px;\
      }\
\
      /* ===== Markdown 渲染排版（BioQuestMarkdown 输出） ===== */\
      .community-md p { margin: 0 0 0.68em; }\
      .community-md > :last-child { margin-bottom: 0; }\
      .community-md h1, .community-md h2, .community-md h3, .community-md h4, .community-md h5, .community-md h6 {\
        margin: 0.95em 0 0.45em;\
        line-height: 1.45;\
        font-weight: 700;\
        color: var(--text-primary);\
      }\
      .community-md h1 { font-size: 1.3rem; }\
      .community-md h2 { font-size: 1.18rem; }\
      .community-md h3 { font-size: 1.06rem; }\
      .community-md h4 { font-size: 0.98rem; }\
      .community-md h5, .community-md h6 { font-size: 0.92rem; }\
      .community-md ul, .community-md ol { margin: 0 0 0.68em; padding-left: 1.45em; }\
      .community-md li { margin: 0.18em 0; }\
      .community-md li > p { margin: 0; }\
      .community-md blockquote {\
        margin: 0.65em 0;\
        padding: 0.4em 0.85em;\
        border-left: 3px solid var(--color-sage);\
        background: rgba(90,125,92,0.06);\
        color: var(--text-secondary);\
        border-radius: 0 6px 6px 0;\
      }\
      .community-md code {\
        padding: 1px 5px;\
        background: rgba(90,125,92,0.1);\
        border-radius: 4px;\
        font-family: var(--font-mono, monospace);\
        font-size: 0.88em;\
      }\
      .community-md pre {\
        overflow-x: auto;\
        margin: 0.7em 0;\
        padding: 12px 14px;\
        background: var(--color-deep, #1a3a2a);\
        color: #f3f7f2;\
        border-radius: 8px;\
        line-height: 1.6;\
      }\
      .community-md pre code {\
        padding: 0;\
        background: none;\
        color: inherit;\
        font-size: 0.82rem;\
        white-space: pre;\
      }\
      .community-md table { width: 100%; border-collapse: collapse; font-size: 0.86rem; }\
      .community-md th, .community-md td {\
        border: 1px solid var(--border-light);\
        padding: 6px 10px;\
        text-align: left;\
        vertical-align: top;\
      }\
      .community-md th { background: rgba(90,125,92,0.08); font-weight: 600; }\
      .community-md a { color: var(--color-sage); text-decoration: underline; text-underline-offset: 2px; }\
      .community-md hr { border: none; border-top: 1px solid var(--border-light); margin: 1em 0; }\
      .community-md img { max-width: 100%; height: auto; border-radius: 8px; margin: 0.5em 0; }\
      .community-md del { opacity: 0.7; }\
\
      /* ===== 评论楼中楼 / 排序 / 操作 ===== */\
      .community-comments-head {\
        display: flex;\
        align-items: center;\
        justify-content: space-between;\
        gap: 8px;\
        margin-bottom: 8px;\
      }\
      .community-comments-title { font-size: 0.76rem; font-weight: 600; color: var(--text-secondary); }\
      .community-comments-sort {\
        border: none;\
        background: none;\
        padding: 2px 4px;\
        color: var(--text-muted);\
        font-size: 0.72rem;\
        cursor: pointer;\
      }\
      .community-comments-sort:hover { color: var(--color-sage); }\
      .community-comment-actions {\
        display: flex;\
        align-items: center;\
        gap: 10px;\
        margin-top: 3px;\
        flex-wrap: wrap;\
      }\
      .community-comment-actions .community-comment-time { margin-top: 0; }\
      .community-comment-link {\
        border: none;\
        background: none;\
        padding: 0;\
        color: var(--text-muted);\
        font-size: 0.7rem;\
        cursor: pointer;\
      }\
      .community-comment-link:hover { color: var(--color-sage); }\
      .community-comment-link.danger:hover { color: var(--color-error); }\
      .community-comment-replies {\
        margin: 2px 0 10px 30px;\
        padding-left: 10px;\
        border-left: 2px solid var(--border-light);\
      }\
      .community-comment--reply { margin-bottom: 8px; }\
      .community-comment-reply-target { color: var(--color-sage); font-size: 0.72rem; }\
      .community-comment-pending { opacity: 0.55; }\
      .community-comment-input-hint {\
        display: flex;\
        align-items: center;\
        justify-content: space-between;\
        gap: 8px;\
        margin-top: 10px;\
        padding: 6px 12px;\
        background: rgba(90,125,92,0.06);\
        border-radius: 10px;\
        font-size: 0.74rem;\
        color: var(--text-secondary);\
      }\
      .community-avatar-img { object-fit: cover; background: var(--surface-secondary); }\
\
      /* ===== 发帖 Markdown 预览 ===== */\
      .community-compose-tabs { display: flex; gap: 6px; margin-bottom: 10px; }\
      .community-compose-tab {\
        padding: 4px 14px;\
        border-radius: var(--radius-full);\
        border: 1px solid var(--border-default);\
        background: transparent;\
        color: var(--text-secondary);\
        font-size: 0.78rem;\
        cursor: pointer;\
      }\
      .community-compose-tab.active {\
        background: var(--color-sage);\
        border-color: var(--color-sage);\
        color: #fff;\
      }\
      .community-compose-preview {\
        display: none;\
        width: 100%;\
        min-height: 140px;\
        max-height: 320px;\
        overflow: auto;\
        padding: 12px;\
        border: 1.5px solid var(--border-default);\
        border-radius: var(--radius-sm);\
        background: var(--surface-secondary);\
        box-sizing: border-box;\
        font-size: 0.9rem;\
        line-height: 1.7;\
        color: var(--text-primary);\
        word-break: break-word;\
      }\
      .community-compose-preview.active { display: block; }\
      .community-compose-preview-empty { color: var(--text-muted); font-size: 0.85rem; margin: 0; }\
      .community-hidden { display: none !important; }\
      .community-empty-action {\
        margin-top: 16px;\
        padding: 8px 22px;\
        border: none;\
        border-radius: var(--radius-full);\
        background: var(--color-sage);\
        color: #fff;\
        font-size: 0.85rem;\
        font-weight: 500;\
        cursor: pointer;\
      }\
      .community-empty-action:hover { box-shadow: var(--shadow-md); }\
\
      /* 响应式 */\
      @media (max-width: 860px) {\
        .community-sidebar {\
          display: none;\
        }\
\
        .community-page {\
          padding: 24px 16px 48px;\
        }\
\
        .community-post-card {\
          padding: 14px 0;\
        }\
\
        .community-post-vote {\
          width: 40px;\
        }\
\
        .community-float-publish {\
          bottom: 24px;\
          right: 20px;\
          width: 46px;\
          height: 46px;\
        }\
      }\
\
      @media (max-width: 640px) {\
        .community-title {\
          font-size: 1.35rem;\
        }\
\
        .community-post-vote {\
          width: 36px;\
        }\
\
        .community-vote-btn {\
          width: 24px;\
          height: 24px;\
        }\
\
        .community-vote-count {\
          font-size: 0.75rem;\
        }\
\
        .community-post-content {\
          font-size: 0.88rem;\
        }\
\
        .community-post-actions {\
          gap: 16px;\
          flex-wrap: wrap;\
        }\
\
        .community-action-btn span {\
          font-size: 0.75rem;\
        }\
\
        .community-comment-input-area {\
          flex-wrap: wrap;\
        }\
\
        .community-comment-submit {\
          width: 100%;\
          text-align: center;\
        }\
\
        .community-tab-item {\
          padding: 8px 14px;\
          font-size: 0.85rem;\
        }\
\
        .community-float-publish {\
          bottom: 20px;\
          right: 16px;\
          width: 44px;\
          height: 44px;\
        }\
\
        .community-compose-modal {\
          width: 95vw;\
          padding: 20px 16px 16px;\
          margin: 10px;\
          max-height: 90vh;\
          overflow-y: auto;\
        }\
\
        .community-header {\
          flex-wrap: wrap;\
          gap: 10px;\
        }\
\
        .community-post-btn {\
          padding: 8px 16px;\
          font-size: 0.82rem;\
        }\
      }\
    ';
    document.head.appendChild(style);
  }


  async function fetchPosts(page, tag) {
    // 等待 Supabase 客户端动态加载完成（有限超时）。
    var cloudReady = await _waitSupabaseClient(2500);
    // 排序依据：热榜按点赞倒序，其余按时间倒序
    var sortBy = _communityState.activeTab === 'hot' ? 'hot' : 'recent';
    // 使用 Supabase 直连
    if (cloudReady && typeof window.getCommunityPosts === 'function') {
      try {
        var result = await window.getCommunityPosts(page, tag, sortBy);
        // 云端成功（包括「真的没有帖子」）一律以云端为准，绝不再用种子帖冒充。
        if (result && result.ok !== false) {
          return result;
        }
        return { posts: [], total: 0, ok: false };
      } catch (e) {
        return { posts: [], total: 0, ok: false };
      }
    }
    // Supabase 未配置 / 客户端脚本未就绪 → 才使用本地种子数据
    var seed = await _loadSeedPosts(page, tag, sortBy);
    seed.seedMode = true;
    return seed;
  }

  /**
   * 轮询等待社区所需的 Supabase 客户端就绪（getCommunityPosts 与其依赖均已挂载）。
   * @param {number} timeoutMs 最长等待毫秒数
   * @returns {Promise<boolean>} 是否就绪
   */
  async function _waitSupabaseClient(timeoutMs) {
    var deadline = Date.now() + (timeoutMs || 2500);
    while (Date.now() < deadline) {
      if (typeof window.getCommunityPosts === 'function' &&
          typeof window.getSupabase === 'function' && window.getSupabase()) {
        return true;
      }
      await new Promise(function (r) { setTimeout(r, 150); });
    }
    return false;
  }

  /**
   * 从 data/community.json 加载本地种子帖。
   * 仅在 Supabase 未配置 / 客户端脚本不可用时作为离线演示；
   * 云端可用但结果为空时必须展示真实空状态，不能用种子数据填充。
   */
  var _seedCache = null;
  function _loadSeedPosts(page, tag, sortBy) {
    page = page || 1;
    return new Promise(function (resolve) {
      function applyFilter(data) {
        var posts = (data && data.posts) || [];
        if (tag && tag !== 'all') {
          posts = posts.filter(function (p) { return p.tags && p.tags.indexOf(tag) >= 0; });
        }
        // 热榜：按点赞数倒序；其余按置顶 + 时间排序
        if (sortBy === 'hot') {
          posts.sort(function (a, b) {
            var la = a.like_count || a.likes || 0;
            var lb = b.like_count || b.likes || 0;
            if (lb !== la) return lb - la;
            return new Date(b.created_at) - new Date(a.created_at);
          });
        } else {
          posts.sort(function (a, b) {
            if (a.is_pinned && !b.is_pinned) return -1;
            if (!a.is_pinned && b.is_pinned) return 1;
            return new Date(b.created_at) - new Date(a.created_at);
          });
        }
        var pageSize = 7;
        var start = (page - 1) * pageSize;
        var paged = posts.slice(start, start + pageSize);
        resolve({ posts: paged, has_more: start + pageSize < posts.length, total: posts.length });
      }
      if (_seedCache) { applyFilter(_seedCache); return; }
      fetch('data/community.json?v=20261206b', { cache: 'force-cache' })
        .then(function (r) { return r.json(); })
        .then(function (data) { _seedCache = data; applyFilter(data); })
        .catch(function () { resolve({ posts: [], has_more: false }); });
    });
  }

  async function createPost(content, tags) {
    // 使用 Supabase 直连
    if (typeof window.createCommunityPost === 'function' && typeof window.getSupabase === 'function') {
      var sb = window.getSupabase();
      if (sb) {
        try {
          var result = await window.createCommunityPost(content, tags);
          // 兼容旧版返回布尔值
          var ok = (result && typeof result === 'object') ? result.ok : !!result;
          if (ok) {
            // 触发社区成就 - 查询用户实际发帖数
            if (typeof window.checkAchievement === 'function') {
              try {
                var sb2 = typeof window.getSupabase === 'function' ? window.getSupabase() : null;
                var user = typeof window.getCurrentUser === 'function' ? window.getCurrentUser() : null;
                if (sb2 && user) {
                  var { count } = await sb2.from('community_posts')
                    .select('id', { count: 'exact', head: true })
                    .eq('author_id', user.id);
                  window.checkAchievement('community', count || 1);
                } else {
                  window.checkAchievement('community', 1);
                }
              } catch (e) {
                window.checkAchievement('community', 1);
              }
            }
            return true;
          }
          // 不文明检测导致的失败，提供申诉入口
          if (result && result.appeal_id) {
            _showAppealToast((result && result.error) ? result.error : '发帖失败，请稍后重试', result.appeal_id);
          } else {
            _showToast((result && result.error) ? result.error : '发帖失败，请稍后重试');
          }
          return false;
        } catch (e) {
          _showToast('发帖出错，请稍后重试');
          return false;
        }
      }
    }
    // Supabase 未配置
    _showToast('Supabase 未配置，无法发帖');
    return false;
  }

  async function toggleLike(postId) {
    // 使用 Supabase 直连
    if (typeof window.togglePostLike === 'function' && typeof window.getSupabase === 'function') {
      var sb = window.getSupabase();
      if (sb) {
        var result = await window.togglePostLike(postId);
        if (result !== null) {
          return result;
        }
      }
    }
    return null;
  }

  async function fetchComments(postId) {
    // 使用 Supabase 直连
    if (typeof window.getPostComments === 'function' && typeof window.getSupabase === 'function') {
      var sb = window.getSupabase();
      if (sb) {
        var result = await window.getPostComments(postId);
        if (result && result.comments) {
          return result;
        }
        // Supabase 可用但返回空结果
        return { comments: [] };
      }
    }
    return null;
  }

  async function addComment(postId, content, parentId) {
    // 使用 Supabase 直连
    if (typeof window.addPostComment === 'function' && typeof window.getSupabase === 'function') {
      var sb = window.getSupabase();
      if (sb) {
        try {
          var result = await window.addPostComment(postId, content, parentId || null);
          // 兼容旧版返回布尔值
          var ok = (result && typeof result === 'object') ? result.ok : !!result;
          if (ok) {
            return result && typeof result === 'object' ? result : { ok: true };
          }
          // 不文明检测导致的失败，提供申诉入口
          if (result && result.appeal_id) {
            _showAppealToast((result && result.error) ? result.error : '评论失败，请稍后重试', result.appeal_id);
          } else {
            _showToast((result && result.error) ? result.error : '评论失败，请稍后重试');
          }
          return false;
        } catch (e) {
          _showToast('评论出错，请稍后重试');
          return false;
        }
      }
    }
    // Supabase 未配置
    _showToast('Supabase 未配置，无法评论');
    return false;
  }

  async function deleteComment(commentId, postId) {
    if (typeof window.deletePostComment !== 'function') {
      _showToast('删除功能暂不可用');
      return false;
    }
    try {
      var result = await window.deletePostComment(commentId, postId);
      if (result && result.ok) return result;
      _showToast((result && result.error) || '删除评论失败，请稍后重试');
      return false;
    } catch (e) {
      _showToast('删除评论出错，请稍后重试');
      return false;
    }
  }

  async function deleteOwnPost(postId) {
    if (typeof window.deleteOwnCommunityPost !== 'function') {
      _showToast('删除功能暂不可用');
      return false;
    }
    try {
      var result = await window.deleteOwnCommunityPost(postId);
      if (result && result.ok) return true;
      _showToast((result && result.error) || '删除帖子失败，请稍后重试');
      return false;
    } catch (e) {
      _showToast('删除帖子出错，请稍后重试');
      return false;
    }
  }


  function _showImageLightbox(src, alt) {
    var existing = document.getElementById('community-lightbox');
    if (existing) existing.remove();

    var overlay = document.createElement('div');
    overlay.id = 'community-lightbox';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:10002;background:rgba(0,0,0,0.85);display:flex;align-items:center;justify-content:center;cursor:pointer;padding:20px;animation:communityFadeIn 0.2s ease;';
    overlay.innerHTML = '<img src="' + escapeHtml(src) + '" alt="' + escapeHtml(alt || '') + '" style="max-width:100%;max-height:100%;object-fit:contain;border-radius:8px;box-shadow:var(--shadow-floating);">';
    document.body.appendChild(overlay);
    document.body.style.overflow = 'hidden';

    function close() {
      overlay.remove();
      document.body.style.overflow = '';
      document.removeEventListener('keydown', onKeydown);
    }
    function onKeydown(e) {
      if (e.key === 'Escape') close();
    }
    overlay.addEventListener('click', close);
    document.addEventListener('keydown', onKeydown);
  }


  function renderSkeletons(count) {
    var html = '';
    for (var i = 0; i < count; i++) {
      html += '<div class="community-skeleton">';
      html += '<div class="community-skeleton-header">';
      html += '<div class="community-skeleton-avatar"></div>';
      html += '<div class="community-skeleton-name"></div>';
      html += '</div>';
      html += '<div class="community-skeleton-line"></div>';
      html += '<div class="community-skeleton-line"></div>';
      html += '<div class="community-skeleton-line"></div>';
      html += '</div>';
    }
    return html;
  }

  function renderTagChips() {
    var html = '';
    for (var i = 0; i < TAG_LIST.length; i++) {
      var tag = TAG_LIST[i];
      var active = _communityState.currentTag === tag.key ? ' active' : '';
      html += '<span class="community-tag-chip' + active + '" data-community-tag="' + escapeHtml(tag.key) + '">' + escapeHtml(tag.label) + '</span>';
    }
    return html;
  }

  // Tag color palette
  var TAG_COLORS = {
    '求助': { bg: 'rgba(232,168,48,0.1)', color: '#b8860b' },
    '经验分享': { bg: 'rgba(58,140,92,0.1)', color: '#2d6a4f' },
    '备考': { bg: 'rgba(90,125,92,0.1)', color: '#4a7c59' },
    '学习笔记': { bg: 'rgba(74,124,89,0.1)', color: '#3a6b4a' },
    '讨论': { bg: 'rgba(90,125,92,0.1)', color: '#5a7d5c' },
    '真题讨论': { bg: 'rgba(196,149,106,0.1)', color: '#a0784a' },
    '科普': { bg: 'rgba(100,140,180,0.1)', color: '#4a7a9e' },
    '体验': { bg: 'rgba(140,120,180,0.1)', color: '#6b5b8a' },
    '计划': { bg: 'rgba(180,130,100,0.1)', color: '#9e6b4a' },
    '植物学': { bg: 'rgba(100,160,100,0.1)', color: '#4a8a4a' },
    '遗传学': { bg: 'rgba(140,120,160,0.1)', color: '#6b5a8a' },
    '生物化学': { bg: 'rgba(180,140,100,0.1)', color: '#9e7a4a' },
    '免疫学': { bg: 'rgba(180,100,100,0.1)', color: '#9e4a4a' },
    '细胞生物学': { bg: 'rgba(100,140,140,0.1)', color: '#4a7a7a' },
    '分子生物学': { bg: 'rgba(120,140,160,0.1)', color: '#5a6a8a' },
    '神经系统': { bg: 'rgba(160,120,140,0.1)', color: '#8a5a7a' },
    '微生物学': { bg: 'rgba(140,160,120,0.1)', color: '#6a8a5a' },
    '生态学': { bg: 'rgba(100,160,140,0.1)', color: '#4a8a6a' },
    '实验': { bg: 'rgba(160,140,180,0.1)', color: '#8a6a9e' },
    'FSRS': { bg: 'rgba(180,160,120,0.1)', color: '#9e8a4a' },
    'AI导师': { bg: 'rgba(120,100,180,0.1)', color: '#5a4a9e' },
    'PCR': { bg: 'rgba(100,160,160,0.1)', color: '#4a8a8a' },
    '光合作用': { bg: 'rgba(100,180,100,0.1)', color: '#4a9e4a' },
    '植物激素': { bg: 'rgba(140,180,100,0.1)', color: '#6a9e4a' },
    '减数分裂': { bg: 'rgba(160,120,160,0.1)', color: '#8a5a8a' },
    '细胞器': { bg: 'rgba(140,140,180,0.1)', color: '#6a6a9e' },
    '孟德尔': { bg: 'rgba(180,160,140,0.1)', color: '#9e8a6a' },
    '群体遗传': { bg: 'rgba(160,160,140,0.1)', color: '#8a8a6a' },
    '虚拟实验室': { bg: 'rgba(100,140,180,0.1)', color: '#4a6a9e' },
    '糖酵解': { bg: 'rgba(180,140,120,0.1)', color: '#9e7a5a' }
  };

  function getTagStyle(tagName) {
    var c = TAG_COLORS[tagName];
    if (c) return 'background:' + c.bg + ';color:' + c.color + ';';
    return 'background:rgba(90,125,92,0.08);color:var(--color-sage);';
  }

  function renderPostCard(post) {
    var authorName = post.author_name || (post.author ? (post.author.display_name || post.author.username || '匿名用户') : '匿名用户');
    var authorInitial = getInitial(authorName);
    var avatarColor = getAvatarColor(authorName);
    var avatarUrl = _safeAvatarUrl(post.author && post.author.avatar_url);
    var likedClass = post.liked_by_me ? ' liked' : '';
    var heartFill = post.liked_by_me ? 'currentColor' : 'none';
    var isPinned = post.is_pinned || post.pinned;
    var likeCount = post.like_count || post.likes || 0;
    var isHot = likeCount >= 15;
    var votedClass = post.liked_by_me ? ' voted' : '';
    var commentCount = post.comment_count || 0;

    var html = '<div class="community-post-card' + (isPinned ? ' pinned' : '') + '" data-post-id="' + escapeHtml(post.id) + '">';

    // 左侧投票栏（知乎风格）
    html += '<div class="community-post-vote">';
    html += '<button class="community-vote-btn community-vote-up' + votedClass + '" data-post-id="' + escapeHtml(post.id) + '" title="赞同">';
    html += '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15"/></svg>';
    html += '</button>';
    html += '<span class="community-vote-count' + votedClass + '">' + likeCount + '</span>';
    html += '</div>';

    // 右侧内容区
    html += '<div class="community-post-body">';

    // 头部：头像、作者、徽章、时间
    html += '<div class="community-post-header">';
    if (avatarUrl) {
      html += '<img class="community-avatar community-avatar-img" src="' + escapeHtml(avatarUrl) + '" alt="' + escapeHtml(authorName) + '" loading="lazy" referrerpolicy="no-referrer">';
    } else {
      html += '<div class="community-avatar" style="background:' + avatarColor + '">' + escapeHtml(authorInitial) + '</div>';
    }
    html += '<span class="community-post-author">' + escapeHtml(authorName) + '</span>';
    if (isPinned) {
      html += '<span class="community-post-badge pin-badge">置顶</span>';
    }
    if (isHot && !isPinned) {
      html += '<span class="community-post-badge hot-badge">热门</span>';
    }
    html += '<span class="community-post-time">' + relativeTime(post.created_at) + '</span>';
    html += '</div>';

    // 内容（完整 Markdown：标题/列表/引用/代码块/表格/图片/链接）
    html += '<div class="community-post-content community-md">' + renderMarkdown(post.content) + '</div>';

    // 标签
    if (post.tags && post.tags.length > 0) {
      html += '<div class="community-post-tags">';
      for (var i = 0; i < post.tags.length; i++) {
        html += '<span class="community-post-tag" style="' + getTagStyle(post.tags[i]) + '">' + escapeHtml(post.tags[i]) + '</span>';
      }
      html += '</div>';
    }

    // 底部操作栏（知乎风格：评论、分享、收藏、举报）
    html += '<div class="community-post-actions">';
    // 评论按钮
    html += '<button class="community-action-btn community-comment-toggle-btn" data-post-id="' + escapeHtml(post.id) + '">';
    html += '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
    html += '<span>' + commentCount + ' 条评论</span>';
    html += '</button>';

    // 分享按钮
    html += '<button class="community-action-btn community-share-btn" data-post-id="' + escapeHtml(post.id) + '" title="分享">';
    html += '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>';
    html += '<span>分享</span>';
    html += '</button>';

    // 自己的帖子显示删除；他人的帖子显示举报
    var currentUserId = (typeof getCurrentUser === 'function' && getCurrentUser()) ? getCurrentUser().id : null;
    if (currentUserId && post.author_id !== currentUserId) {
      html += '<button class="community-action-btn community-report-btn" data-post-id="' + escapeHtml(post.id) + '" title="举报" style="margin-left:auto;">';
      html += '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/></svg>';
      html += '<span>举报</span>';
      html += '</button>';
    } else if (currentUserId && post.author_id === currentUserId) {
      html += '<button class="community-action-btn community-delete-post-btn" data-post-id="' + escapeHtml(post.id) + '" title="删除我的帖子" style="margin-left:auto;">';
      html += '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>';
      html += '<span>删除</span>';
      html += '</button>';
    }
    html += '</div>';

    // 评论区（始终可见）
    html += renderCommentsSection(post);

    html += '</div>'; // .community-post-body
    html += '</div>'; // .community-post-card
    return html;
  }

  /**
   * 评论输入区（登录用户）或登录引导（未登录）。
   * textarea 支持换行：Enter 发送、Shift+Enter 换行；支持 Markdown。
   */
  function renderCommentInput(postId) {
    var pid = escapeHtml(postId);
    if (!isUserLoggedIn()) {
      return '<div class="community-comment-login-hint">' +
        '<span>登录后可参与评论</span>' +
        '<button type="button" class="community-comment-login-btn" data-on=\'["_cspShowAuth"]\'>去登录</button>' +
        '</div>';
    }
    var reply = _communityState.replyTarget;
    var replyHtml = '';
    var replyTo = '';
    if (reply && reply.postId === postId) {
      replyTo = escapeHtml(reply.commentId);
      replyHtml = '<div class="community-comment-input-hint">' +
        '<span>回复 <strong class="community-comment-reply-target">@' + escapeHtml(reply.name) + '</strong></span>' +
        '<button type="button" class="community-comment-link" data-cancel-reply data-post-id="' + pid + '">取消回复</button>' +
        '</div>';
    }
    // 注意：textarea 不内置 data-on 触发 Enter（防止重复绑定 keydown 事件）。
    // Enter 发送 / Shift+Enter 换行统一在 feed 的 keydown 委托中处理。
    return replyHtml + '<div class="community-comment-input-area">' +
      '<textarea rows="1" class="community-comment-input" placeholder="写下你的评论...（支持 Markdown，Enter 发送，Shift+Enter 换行）" data-post-id="' + pid + '" data-reply-to="' + replyTo + '"></textarea>' +
      '<button type="button" class="community-comment-submit" data-post-id="' + pid + '" data-reply-to="' + replyTo + '">发送</button>' +
      '</div>';
  }

  /** 按评论创建时间排序（'asc' 最早优先 / 'desc' 最新优先） */
  function _sortComments(list) {
    var dir = _communityState.commentSort === 'desc' ? -1 : 1;
    return list.slice().sort(function (a, b) {
      var ta = new Date(a.created_at || 0).getTime();
      var tb = new Date(b.created_at || 0).getTime();
      if (ta === tb) return 0;
      return ta < tb ? -dir : dir;
    });
  }

  /** 找到评论的顶层父评论（楼中楼最多渲染一层） */
  function _rootCommentId(cmt, byId, seen) {
    var cur = cmt;
    seen = seen || {};
    while (cur && cur.parent_id && byId[cur.parent_id] && !seen[cur.id]) {
      seen[cur.id] = true;
      cur = byId[cur.parent_id];
    }
    return cur ? cur.id : cmt.id;
  }

  function _renderCommentItem(cmt, post, byId, isReply) {
    var cmtAuthor = cmt.author ? (cmt.author.display_name || cmt.author.username || '匿名') : '匿名';
    var cmtColor = getAvatarColor(cmtAuthor);
    var cmtInitial = getInitial(cmtAuthor);
    var cmtAvatar = _safeAvatarUrl(cmt.author && cmt.author.avatar_url);
    var currentUserId = (typeof getCurrentUser === 'function' && getCurrentUser()) ? getCurrentUser().id : null;
    var parent = cmt.parent_id ? byId[cmt.parent_id] : null;
    var parentName = parent && parent.author ? (parent.author.display_name || parent.author.username || '') : '';

    var html = '<div class="community-comment' + (isReply ? ' community-comment--reply' : '') + (cmt._pending ? ' community-comment-pending' : '') + '" data-comment-id="' + escapeHtml(cmt.id) + '">';
    if (cmtAvatar) {
      html += '<img class="community-comment-avatar community-avatar-img" src="' + escapeHtml(cmtAvatar) + '" alt="' + escapeHtml(cmtAuthor) + '" loading="lazy" referrerpolicy="no-referrer">';
    } else {
      html += '<div class="community-comment-avatar" style="background:' + cmtColor + '">' + escapeHtml(cmtInitial) + '</div>';
    }
    html += '<div class="community-comment-body">';
    html += '<span class="community-comment-author">' + escapeHtml(cmtAuthor) + '</span>';
    if (parentName) {
      html += ' <span class="community-comment-reply-target">回复 @' + escapeHtml(parentName) + '</span>';
    }
    html += '<div class="community-comment-text community-md">' + renderMarkdown(cmt.content) + '</div>';
    html += '<div class="community-comment-actions">';
    html += '<span class="community-comment-time">' + (cmt._pending ? '发送中…' : relativeTime(cmt.created_at)) + '</span>';
    if (isUserLoggedIn() && !cmt._pending) {
      html += '<button type="button" class="community-comment-link community-comment-reply-btn" data-post-id="' + escapeHtml(post.id) + '" data-comment-id="' + escapeHtml(cmt.id) + '" data-author="' + escapeHtml(cmtAuthor) + '">回复</button>';
      if (currentUserId && cmt.author_id === currentUserId) {
        html += '<button type="button" class="community-comment-link danger community-comment-delete-btn" data-post-id="' + escapeHtml(post.id) + '" data-comment-id="' + escapeHtml(cmt.id) + '">删除</button>';
      }
    }
    html += '</div>';
    html += '</div>';
    html += '</div>';
    return html;
  }

  function renderCommentsSection(post) {
    var html = '';
    var comments = _communityState.commentsCache[post.id] || null;
    var totalComments = post.comment_count || 0;
    var isExpanded = _communityState.commentsExpanded[post.id] || false;
    var PREVIEW_LIMIT = 3;

    // 如果没有评论且评论未加载，仅显示评论输入/登录引导
    if (!comments || comments.length === 0) {
      html += '<div class="bq-mt-12">' + renderCommentInput(post.id) + '</div>';
      return html;
    }

    var sorted = _sortComments(comments);
    var byId = {};
    sorted.forEach(function (c) { byId[c.id] = c; });

    var roots = [];
    var repliesByRoot = {};
    sorted.forEach(function (c) {
      if (c.parent_id && byId[c.parent_id]) {
        var rid = _rootCommentId(c, byId);
        if (rid !== c.id) {
          if (!repliesByRoot[rid]) repliesByRoot[rid] = [];
          repliesByRoot[rid].push(c);
          return;
        }
      }
      roots.push(c);
    });
    // 父评论缺失的孤儿回复提升为顶层，避免评论凭空消失
    Object.keys(repliesByRoot).forEach(function (rid) {
      if (!byId[rid]) {
        repliesByRoot[rid].forEach(function (c) { roots.push(c); });
        delete repliesByRoot[rid];
      }
    });

    html += '<div class="community-comments-inline">';
    html += '<div class="community-comments-head">';
    html += '<span class="community-comments-title">' + (comments.length || totalComments) + ' 条评论</span>';
    if (comments.length > 1) {
      html += '<button type="button" class="community-comments-sort" data-post-id="' + escapeHtml(post.id) + '" title="切换评论排序">' +
        (_communityState.commentSort === 'desc' ? '最新优先' : '最早优先') + ' ⇅</button>';
    }
    html += '</div>';

    var showRoots = isExpanded ? roots : roots.slice(0, PREVIEW_LIMIT);
    for (var i = 0; i < showRoots.length; i++) {
      var root = showRoots[i];
      html += _renderCommentItem(root, post, byId, false);
      var replies = repliesByRoot[root.id] || [];
      if (replies.length > 0) {
        html += '<div class="community-comment-replies">';
        for (var r = 0; r < replies.length; r++) {
          html += _renderCommentItem(replies[r], post, byId, true);
        }
        html += '</div>';
      }
    }

    // 查看全部评论按钮
    if (roots.length > PREVIEW_LIMIT && !isExpanded) {
      html += '<button class="community-expand-comments-btn" data-post-id="' + escapeHtml(post.id) + '">查看全部 ' + comments.length + ' 条评论</button>';
    }

    // 收起评论按钮
    if (isExpanded && roots.length > PREVIEW_LIMIT) {
      html += '<button class="community-expand-comments-btn" data-post-id="' + escapeHtml(post.id) + '" data-collapse="1">收起评论</button>';
    }

    html += '</div>'; // .community-comments-inline

    // 评论输入（始终可见：登录用户显示输入框，未登录显示登录引导）
    html += renderCommentInput(post.id);

    return html;
  }

  function renderEmptyState(reason) {
    if (reason === 'tag') {
      return '<div class="community-empty">' +
        '<div class="community-empty-icon"></div>' +
        '<div class="community-empty-title">该标签下暂无帖子</div>' +
        '<div class="community-empty-desc">试试其他标签，或发布第一帖开启讨论吧</div>' +
        '<button type="button" class="community-empty-action" data-community-empty="compose">发布帖子</button>' +
        '</div>';
    }
    if (reason === 'error') {
      return '<div class="community-empty">' +
        '<div class="community-empty-icon"></div>' +
        '<div class="community-empty-title">社区加载失败</div>' +
        '<div class="community-empty-desc">网络或数据服务暂时不可用，请稍后重试</div>' +
        '<button type="button" class="community-empty-action" data-community-empty="retry">重新加载</button>' +
        '</div>';
    }
    var loggedIn = isUserLoggedIn();
    return '<div class="community-empty">' +
      '<div class="community-empty-icon"></div>' +
      '<div class="community-empty-title">还没有帖子</div>' +
      '<div class="community-empty-desc">成为第一个发帖的人，分享你的学习心得吧</div>' +
      (loggedIn
        ? '<button type="button" class="community-empty-action" data-community-empty="compose">发布第一帖</button>'
        : '<button type="button" class="community-empty-action" data-on=\'["_cspShowAuth"]\'>登录后发帖</button>') +
      '</div>';
  }

  function renderLoginPage() {
    return '<div class="animate-fade-in bq-center-vh" >' +
      '<div style="text-align:center;max-width:400px;padding:40px;">' +
      '<div style="font-size:48px;margin-bottom:16px;opacity:0.3;"></div>' +
      '<h2 style="font-size:22px;font-weight:600;margin-bottom:8px;color:var(--text-primary);">社区需要登录</h2>' +
      '<p style="font-size:14px;color:var(--text-secondary);margin-bottom:24px;line-height:1.6;">登录后即可参与讨论、发帖和评论</p>' +
      '<button data-on=\'["_cspShowAuth"]\' style="' +
      'background:var(--color-sage);color:#fff;border:none;padding:12px 32px;border-radius:var(--radius-full);' +
      'font-size:15px;font-weight:500;cursor:pointer;transition:all 0.2s;' +
      '" data-on-mouseover=\'["_cspHoverIn","__this"]\' data-on-mouseout=\'["_cspHoverOut","__this"]\'>立即登录</button>' +
      '</div></div>';
  }

  function renderSidebar() {
    var html = '';

    // 热门话题
    html += '<div class="community-sidebar-card">';
    html += '<div class="community-sidebar-card-title">' +
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>' +
      '热门话题</div>';
    var hotTags = ['备考', '求助', '经验分享', '遗传学', '生物化学', '细胞生物学', '免疫学', '真题讨论'];
    for (var i = 0; i < hotTags.length; i++) {
      var tag = hotTags[i];
      var tagStyle = getTagStyle(tag);
      html += '<span class="community-hot-tag" style="' + tagStyle + 'border-color:' + (TAG_COLORS[tag] ? TAG_COLORS[tag].color + '30' : 'var(--border-light)') + ';" data-community-tag="' + tag + '">' + tag + '</span>';
    }
    html += '</div>';

    // 社区统计
    var totalPosts = _communityState.totalPosts || (_communityState.posts ? _communityState.posts.length : 0);
    var totalLikes = 0;
    if (_communityState.posts) {
      for (var j = 0; j < _communityState.posts.length; j++) {
        totalLikes += (_communityState.posts[j].like_count || _communityState.posts[j].likes || 0);
      }
    }
    html += '<div class="community-sidebar-card">';
    html += '<div class="community-sidebar-card-title">' +
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>' +
      '社区动态</div>';
    html += '<div class="community-sidebar-stat"><span>帖子总数</span><span class="community-sidebar-stat-value">' + totalPosts + '</span></div>';
    html += '<div class="community-sidebar-stat"><span>当前页点赞</span><span class="community-sidebar-stat-value">' + totalLikes + '</span></div>';
    html += '</div>';

    // 发帖指南
    html += '<div class="community-sidebar-card">';
    html += '<div class="community-sidebar-card-title">' +
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>' +
      '发帖指南</div>';
    html += '<ul class="community-sidebar-guide" style="margin:0;padding-left:16px;">';
    html += '<li>求助帖请描述清楚问题</li>';
    html += '<li>经验分享建议带上具体方法</li>';
    html += '<li>禁止发布无关广告内容</li>';
    html += '<li>友善交流，尊重他人</li>';
    html += '</ul>';
    html += '</div>';

    return html;
  }

  function renderTabBar() {
    var tabs = [
      { key: 'recommend', label: '推荐' },
      { key: 'hot', label: '热榜' }
    ];
    var html = '<div class="community-tab-bar" id="community-tab-bar">';
    for (var i = 0; i < tabs.length; i++) {
      var active = _communityState.activeTab === tabs[i].key ? ' active' : '';
      html += '<button class="community-tab-item' + active + '" data-community-tab="' + tabs[i].key + '">' + tabs[i].label + '</button>';
    }
    html += '</div>';
    return html;
  }

  function renderFloatingPublishBtn() {
    return '<button class="community-float-publish" id="community-float-publish-btn" title="发布帖子">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>' +
      '</svg></button>';
  }


  function renderCommunityPage(target) {
    if (!target) return;

    try {
      injectCommunityStyles();

      // 整页加载/硬刷新时 Supabase 会话恢复是异步的：认证未就绪先占位，
      // 避免把已登录用户误判为未登录（页面显示「立即登录」而右上角已是登录态）。
      if (window._authReadyDone !== true && !_communityAuthWaited &&
          typeof window.waitAuthReady === 'function' && !isUserLoggedIn()) {
        _communityAuthWaited = true;
        _renderedLoggedIn = null;
        target.innerHTML = '<div class="community-page" id="community-auth-wait">' +
          '<div class="community-main">' + renderSkeletons(3) + '</div></div>';
        window.waitAuthReady().then(function () {
          var waitEl = document.getElementById('community-auth-wait');
          if (waitEl && document.body.contains(target)) renderCommunityPage(target);
        }).catch(function () {
          var waitEl = document.getElementById('community-auth-wait');
          if (waitEl && document.body.contains(target)) renderCommunityPage(target);
        });
        return;
      }

      _communityState = {
        posts: [],
        currentPage: 1,
        totalPages: 1,
        totalPosts: 0,
        currentTag: '',
        activeTab: 'recommend',
        hasMore: true,
        loading: false,
        expandedPostId: null,
        commentsCache: {},
        commentsExpanded: {},
        commentSort: 'asc',
        replyTarget: null,
        loadError: false,
        seedMode: false
      };

      var loggedIn = isUserLoggedIn();
      _renderedLoggedIn = loggedIn;

      var html = '<div class="community-page">';

      // 主内容区
      html += '<div class="community-main">';

      html += '<div class="community-header">';
      html += '<h1 class="community-title">学习社区</h1>';
      if (loggedIn) {
        html += '<button class="community-post-btn" id="community-compose-btn">' +
          '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>' +
          '发帖</button>';
      }
      html += '</div>';

      if (!loggedIn) {
        html += '<div class="community-login-banner">';
        html += '<span class="community-login-banner-text">登录后参与讨论、发帖和评论</span>';
        html += '<button class="community-login-banner-btn" data-on=\'["_cspShowAuth"]\'>立即登录</button>';
        html += '</div>';
      }

      // 知乎风格 Tab 栏
      html += renderTabBar();

      // 标签筛选
      html += '<div class="community-tags" id="community-tags">';
      html += renderTagChips();
      html += '</div>';

      html += '<div class="community-feed" id="community-feed">';
      html += renderSkeletons(3);
      html += '</div>';

      html += '<div class="community-pagination" id="community-pagination" style="display:none;">';
      html += '</div>';

      html += '</div>'; // .community-main

      // 侧边栏
      html += '<div class="community-sidebar" id="community-sidebar">';
      html += renderSidebar();
      html += '</div>';

      html += '</div>'; // .community-page

      // 浮动发布按钮（仅登录用户）
      if (loggedIn) {
        html += renderFloatingPublishBtn();
      }

      target.innerHTML = html;

      bindCommunityEvents(target);
      loadPosts();
    } catch (err) {
      console.error('[TATABOX Community] renderCommunityPage 异常:', err);
      target.innerHTML = '<div class="bq-empty-block">' +
        '<p class="bq-error-title">社区页面渲染失败</p>' +
        '<p class="bq-note">请刷新页面或稍后重试</p>' +
        '<button data-on=\'["_cspReload"]\' class="bq-btn--compact">刷新页面</button>' +
        '</div>';
    }
  }


  function bindCommunityEvents(target) {
    // 发帖按钮
    var composeBtn = document.getElementById('community-compose-btn');
    if (composeBtn) {
      composeBtn.addEventListener('click', function () {
        showComposeModal();
      });
    }

    // 浮动发布按钮
    var floatBtn = document.getElementById('community-float-publish-btn');
    if (floatBtn) {
      floatBtn.addEventListener('click', function () {
        showComposeModal();
      });
    }

    // Tab 栏切换
    var tabBar = document.getElementById('community-tab-bar');
    if (tabBar) {
      tabBar.addEventListener('click', function (e) {
        var tab = e.target.closest('.community-tab-item');
        if (!tab) return;
        var tabKey = tab.getAttribute('data-community-tab') || 'recommend';
        _communityState.activeTab = tabKey;
        _communityState.currentPage = 1;
        _communityState.posts = [];
        _communityState.totalPages = 1;
        _communityState.commentsExpanded = {};

        // 更新 tab 高亮
        tabBar.querySelectorAll('.community-tab-item').forEach(function (t) {
          t.classList.toggle('active', t.getAttribute('data-community-tab') === tabKey);
        });

        loadPosts();
      });
    }

    // 标签筛选
    var tagsContainer = document.getElementById('community-tags');
    if (tagsContainer) {
      tagsContainer.addEventListener('click', function (e) {
        var chip = e.target.closest('.community-tag-chip');
        if (!chip) return;
        var tag = chip.getAttribute('data-community-tag') || '';
        _communityState.currentTag = tag;
        _communityState.currentPage = 1;
        _communityState.posts = [];
        _communityState.totalPages = 1;
        _communityState.commentsExpanded = {};

        // 更新标签高亮
        tagsContainer.querySelectorAll('.community-tag-chip').forEach(function (c) {
          c.classList.toggle('active', c.getAttribute('data-community-tag') === tag);
        });

        loadPosts();
      });
    }

    // 侧边栏热门标签点击
    var sidebar = document.getElementById('community-sidebar');
    if (sidebar) {
      sidebar.addEventListener('click', function (e) {
        var hotTag = e.target.closest('.community-hot-tag');
        if (!hotTag) return;
        var tag = hotTag.getAttribute('data-community-tag') || '';
        _communityState.currentTag = tag;
        _communityState.currentPage = 1;
        _communityState.posts = [];
        _communityState.totalPages = 1;
        _communityState.commentsExpanded = {};

        var tagsContainer = document.getElementById('community-tags');
        if (tagsContainer) {
          tagsContainer.querySelectorAll('.community-tag-chip').forEach(function (c) {
            c.classList.toggle('active', c.getAttribute('data-community-tag') === tag);
          });
        }

        loadPosts();
      });
    }

    // 帖子列表事件委托
    var feed = document.getElementById('community-feed');
    if (feed) {
      feed.addEventListener('click', function (e) {
        // 空状态操作（发布第一帖 / 重新加载）
        var emptyAction = e.target.closest('[data-community-empty]');
        if (emptyAction) {
          var action = emptyAction.getAttribute('data-community-empty');
          if (action === 'compose') showComposeModal();
          if (action === 'retry') loadPosts();
          return;
        }

        // 投票按钮（赞同）
        var voteUpBtn = e.target.closest('.community-vote-up');
        if (voteUpBtn) {
          var postId = voteUpBtn.getAttribute('data-post-id');
          handleVote(postId);
          return;
        }

        // 评论展开/收起（现在用于滚动到评论）
        var commentBtn = e.target.closest('.community-comment-toggle-btn');
        if (commentBtn) {
          var postId = commentBtn.getAttribute('data-post-id');
          handleScrollToComments(postId);
          return;
        }

        // 展开/收起全部评论
        var expandBtn = e.target.closest('.community-expand-comments-btn');
        if (expandBtn) {
          var postId = expandBtn.getAttribute('data-post-id');
          handleToggleCommentsExpand(postId, expandBtn);
          return;
        }

        // 评论排序切换
        var sortBtn = e.target.closest('.community-comments-sort');
        if (sortBtn) {
          _communityState.commentSort = _communityState.commentSort === 'desc' ? 'asc' : 'desc';
          refreshFeed();
          return;
        }

        // 回复某条评论
        var replyBtn = e.target.closest('.community-comment-reply-btn');
        if (replyBtn) {
          var postId = replyBtn.getAttribute('data-post-id');
          var commentId = replyBtn.getAttribute('data-comment-id');
          var author = replyBtn.getAttribute('data-author') || '该用户';
          _communityState.replyTarget = { postId: postId, commentId: commentId, name: author };
          refreshFeed();
          var input = document.querySelector('.community-comment-input[data-post-id="' + postId + '"]');
          if (input) input.focus();
          return;
        }

        // 取消回复
        var cancelReplyBtn = e.target.closest('[data-cancel-reply]');
        if (cancelReplyBtn) {
          _communityState.replyTarget = null;
          refreshFeed();
          return;
        }

        // 删除自己的评论
        var deleteCommentBtn = e.target.closest('.community-comment-delete-btn');
        if (deleteCommentBtn) {
          var postId = deleteCommentBtn.getAttribute('data-post-id');
          var commentId = deleteCommentBtn.getAttribute('data-comment-id');
          handleDeleteComment(postId, commentId);
          return;
        }

        // 评论提交
        var submitBtn = e.target.closest('.community-comment-submit');
        if (submitBtn) {
          var postId = submitBtn.getAttribute('data-post-id');
          handleSubmitComment(postId);
          return;
        }

        // 分享
        var shareBtn = e.target.closest('.community-share-btn');
        if (shareBtn) {
          var postId = shareBtn.getAttribute('data-post-id');
          handleShare(postId);
          return;
        }

        // 删除自己的帖子
        var deletePostBtn = e.target.closest('.community-delete-post-btn');
        if (deletePostBtn) {
          var postId = deletePostBtn.getAttribute('data-post-id');
          handleDeleteOwnPost(postId);
          return;
        }

        // 举报帖子
        var reportBtn = e.target.closest('.community-report-btn');
        if (reportBtn) {
          var reportPostId = reportBtn.getAttribute('data-post-id');
          showReportModal(reportPostId);
          return;
        }

        // 图片点击放大查看
        var clickableImg = e.target.closest('.community-img-clickable');
        if (clickableImg) {
          _showImageLightbox(clickableImg.src, clickableImg.alt);
          return;
        }
      });

      // 评论输入：Enter 发送、Shift+Enter 换行
      feed.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && e.target.classList.contains('community-comment-input')) {
          var postId = e.target.getAttribute('data-post-id');
          if (e.shiftKey) return;   // Shift+Enter 保留默认换行
          e.preventDefault();        // 阻止 textarea 插入换行
          handleSubmitComment(postId);
        }
      });
    }

    // 分页按钮事件委托
    var pagination = document.getElementById('community-pagination');
    if (pagination) {
      pagination.addEventListener('click', function (e) {
        var btn = e.target.closest('.community-page-btn');
        if (!btn || btn.disabled) return;
        var page = parseInt(btn.getAttribute('data-page'));
        if (isNaN(page) || page < 1 || page > _communityState.totalPages) return;
        _communityState.currentPage = page;
        _communityState.commentsExpanded = {};
        loadPosts();
        // 滚动到顶部
        var feedEl = document.getElementById('community-feed');
        if (feedEl) feedEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }


  function _applyVoteUI(postId, liked, likes) {
    var card = document.querySelector('.community-post-card[data-post-id="' + postId + '"]');
    if (!card) return;
    var countEl = card.querySelector('.community-vote-count');
    var upBtn = card.querySelector('.community-vote-up');
    if (countEl) {
      countEl.textContent = likes || 0;
      countEl.classList.toggle('voted', !!liked);
    }
    if (upBtn) upBtn.classList.toggle('voted', !!liked);
  }

  /**
   * 赞同/取消赞同（社区点赞为单一模型：喜欢=1，再点取消；无点踩。
   * 历史上 UI 曾提供「反对」按钮但与点赞共用 toggleLike，行为与「赞同」
   * 完全一致且会把赞加到同一计数上，属误导——已移除该按钮）。
   * 交互采用乐观更新：先改 UI，失败再回滚。
   */
  async function handleVote(postId) {
    if (!isUserLoggedIn()) {
      if (typeof window.showAuthModal === 'function') window.showAuthModal();
      return;
    }

    var post = _communityState.posts.find(function (p) { return p.id === postId; });
    var prevLiked = post ? !!post.liked_by_me : false;
    var prevLikes = post ? (post.likes || 0) : 0;
    if (post) {
      post.liked_by_me = !prevLiked;
      post.likes = Math.max(0, prevLikes + (post.liked_by_me ? 1 : -1));
      _applyVoteUI(postId, post.liked_by_me, post.likes);
    }

    try {
      var result = await toggleLike(postId);
      if (result) {
        if (post) {
          post.liked_by_me = result.liked;
          post.likes = result.likes;
        }
        _applyVoteUI(postId, !!result.liked, result.likes);
      } else {
        if (post) {
          post.liked_by_me = prevLiked;
          post.likes = prevLikes;
          _applyVoteUI(postId, prevLiked, prevLikes);
        }
        _showToast('操作失败，请稍后重试');
      }
    } catch (e) {
      if (post) {
        post.liked_by_me = prevLiked;
        post.likes = prevLikes;
        _applyVoteUI(postId, prevLiked, prevLikes);
      }
      _showToast('操作出错，请稍后重试');
    }
  }

  // 保留旧的 handleLike 供兼容（部分代码可能引用）
  async function handleLike(btn) {
    if (!isUserLoggedIn()) {
      if (typeof window.showAuthModal === 'function') window.showAuthModal();
      return;
    }
    var postId = btn.getAttribute('data-post-id');
    if (!postId || btn.disabled) return;
    btn.disabled = true;
    try {
      var result = await toggleLike(postId);
      if (result) {
        var post = _communityState.posts.find(function (p) { return p.id === postId; });
        if (post) {
          post.liked_by_me = result.liked;
          post.likes = result.likes;
        }
        refreshFeed();
      } else {
        _showToast('操作失败，请稍后重试');
      }
    } catch (e) {
      _showToast('操作出错，请稍后重试');
    }
    btn.disabled = false;
  }

  async function handleScrollToComments(postId) {
    // 未登录：引导登录而不是滚到一片空白
    if (!isUserLoggedIn()) {
      if (typeof window.showAuthModal === 'function') window.showAuthModal();
      return;
    }
    // 如果评论尚未加载，先加载
    if (!_communityState.commentsCache[postId]) {
      var result = await fetchComments(postId);
      _communityState.commentsCache[postId] = (result && result.comments) ? result.comments : [];
      refreshFeed();
    }
    // 滚动到评论区
    var card = document.querySelector('.community-post-card[data-post-id="' + postId + '"]');
    if (card) {
      var target = card.querySelector('.community-comments-inline') || card.querySelector('.community-comment-input-area');
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }

  async function handleToggleCommentsExpand(postId, btn) {
    var isCollapse = btn.getAttribute('data-collapse') === '1';
    if (isCollapse) {
      _communityState.commentsExpanded[postId] = false;
    } else {
      // 加载评论（如果尚未缓存）
      if (!_communityState.commentsCache[postId]) {
        var result = await fetchComments(postId);
        _communityState.commentsCache[postId] = (result && result.comments) ? result.comments : [];
      }
      _communityState.commentsExpanded[postId] = true;
    }
    refreshFeed();
  }

  async function handleSubmitComment(postId) {
    if (!isUserLoggedIn()) return;

    var input = document.querySelector('.community-comment-input[data-post-id="' + postId + '"]');
    if (!input) return;

    // 防重复提交：Enter 与「发送」按钮可能同时触发
    if (input.disabled) return;

    var content = input.value.trim();
    if (!content) return;

    var parentId = input.getAttribute('data-reply-to') || null;
    var prevReplyTarget = _communityState.replyTarget;
    var user = (typeof getCurrentUser === 'function' && getCurrentUser()) ? getCurrentUser() : {};
    var post = _communityState.posts.find(function (p) { return p.id === postId; });

    // 乐观更新：先插入临时评论并清空输入框，失败再回滚
    var tempId = 'temp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    var tempComment = {
      id: tempId,
      author_id: user.id || '',
      author: {
        username: user.username || '',
        display_name: user.display_name || user.username || '我',
        avatar_url: user.avatar_url || ''
      },
      content: content,
      parent_id: parentId,
      created_at: new Date().toISOString(),
      _pending: true
    };
    if (!_communityState.commentsCache[postId]) _communityState.commentsCache[postId] = [];
    _communityState.commentsCache[postId].push(tempComment);
    if (post) post.comment_count = (post.comment_count || 0) + 1;

    input.value = '';
    input.disabled = true;
    _communityState.replyTarget = null;
    refreshFeed();

    var result = await addComment(postId, content, parentId);
    input.disabled = false;

    if (result) {
      var list = _communityState.commentsCache[postId] || [];
      var idx = -1;
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === tempId) { idx = i; break; }
      }
      if (result.comment) {
        if (idx >= 0) list[idx] = result.comment; else list.push(result.comment);
        if (post && result.comment_count != null) post.comment_count = result.comment_count;
      } else {
        // 服务端未返回行：以重新拉取的结果为准
        var fresh = await fetchComments(postId);
        if (fresh && fresh.comments) _communityState.commentsCache[postId] = fresh.comments;
      }
      refreshFeed();
      _showToast('评论已发布', 'success');
    } else {
      // 回滚临时评论与评论数
      var list2 = _communityState.commentsCache[postId] || [];
      _communityState.commentsCache[postId] = list2.filter(function (c) { return c.id !== tempId; });
      if (post) post.comment_count = Math.max(0, (post.comment_count || 0) - 1);
      _communityState.replyTarget = prevReplyTarget;
      var input2 = document.querySelector('.community-comment-input[data-post-id="' + postId + '"]');
      if (input2 && !input2.value.trim()) input2.value = content;
      refreshFeed();
      // 具体错误提示已由 addComment 统一展示
    }
  }

  async function handleDeleteComment(postId, commentId) {
    if (!isUserLoggedIn() || !commentId) return;
    if (!confirm('确定删除这条评论吗？')) return;

    var result = await deleteComment(commentId, postId);
    if (!result) return;

    var post = _communityState.posts.find(function (p) { return p.id === postId; });
    if (post) {
      post.comment_count = (result.comment_count != null)
        ? result.comment_count
        : Math.max(0, (post.comment_count || 0) - 1);
    }
    // 以服务端为准刷新评论（删除父评论时回复会被提升/级联）
    var fresh = await fetchComments(postId);
    if (fresh && fresh.comments) _communityState.commentsCache[postId] = fresh.comments;
    refreshFeed();
    _showToast('评论已删除', 'success');
  }

  async function handleDeleteOwnPost(postId) {
    if (!isUserLoggedIn()) return;
    if (!confirm('确定删除这篇帖子吗？删除后评论和点赞也会一并移除，不可恢复。')) return;

    var ok = await deleteOwnPost(postId);
    if (!ok) return;

    _communityState.posts = _communityState.posts.filter(function (p) { return p.id !== postId; });
    _communityState.totalPosts = Math.max(0, (_communityState.totalPosts || 1) - 1);
    _communityState.totalPages = Math.max(1, Math.ceil(_communityState.totalPosts / 7));
    delete _communityState.commentsCache[postId];
    if (_communityState.replyTarget && _communityState.replyTarget.postId === postId) {
      _communityState.replyTarget = null;
    }
    refreshFeed();
    renderPagination();
    var sidebarEl = document.getElementById('community-sidebar');
    if (sidebarEl) sidebarEl.innerHTML = renderSidebar();
    _showToast('帖子已删除', 'success');

    // 当前页删空时自动回到上一页，避免停留在空白页
    if (_communityState.posts.length === 0 && _communityState.currentPage > 1) {
      _communityState.currentPage -= 1;
      loadPosts();
    }
  }

  function handleShare(postId) {
    // 复制帖子链接到剪贴板；跳回社区页时用 hash 查询定位到该帖
    var url = window.location.origin + window.location.pathname + '#/community?post=' + encodeURIComponent(postId);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () {
        _showToast('链接已复制到剪贴板', 'success');
      }).catch(function () {
        _showToast('分享链接：' + url, 'info');
      });
    } else {
      _showToast('分享链接：' + url, 'info');
    }
  }


  function showReportModal(postId) {
    if (!isUserLoggedIn()) {
      if (typeof window.showAuthModal === 'function') window.showAuthModal();
      return;
    }
    var existing = document.getElementById('community-report-overlay');
    if (existing) existing.remove();

    var overlay = document.createElement('div');
    overlay.id = 'community-report-overlay';
    overlay.className = 'community-compose-overlay';

    var reasons = [
      { key: 'spam', label: '垃圾广告/营销' },
      { key: 'abuse', label: '辱骂/人身攻击' },
      { key: 'irrelevant', label: '与生物学习无关' },
      { key: 'incorrect', label: '错误信息/误导' },
      { key: 'other', label: '其他' }
    ];

    var reasonsHtml = reasons.map(function(r) {
      return '<label style="display:flex;align-items:center;gap:8px;padding:8px 0;cursor:pointer;font-size:0.88rem;color:var(--text-primary);">' +
        '<input type="radio" name="report-reason" value="' + escapeHtml(r.label) + '" style="cursor:pointer;">' +
        escapeHtml(r.label) + '</label>';
    }).join('');

    overlay.innerHTML = '<div class="community-compose-modal" style="max-width:420px;">' +
      '<div class="community-compose-header">' +
      '<span class="community-compose-title">举报帖子</span>' +
      '<button class="community-compose-close" id="community-report-close">&times;</button>' +
      '</div>' +
      '<div style="padding:16px 20px;">' +
      '<div style="font-size:0.82rem;color:var(--text-muted);margin-bottom:12px;">请选择举报原因：</div>' +
      '<div>' + reasonsHtml + '</div>' +
      '<div class="bq-mt-12">' +
      '<textarea id="report-detail" placeholder="补充说明（可选）" style="width:100%;min-height:60px;padding:10px 12px;border:1px solid var(--border-light,#ddd);border-radius:8px;font-size:0.85rem;resize:vertical;font-family:inherit;"></textarea>' +
      '</div>' +
      '<div style="display:flex;gap:8px;margin-top:16px;">' +
      '<button id="community-report-cancel" class="admin-btn admin-btn--ghost" style="flex:1;padding:10px;border:1px solid var(--border-light,#ddd);background:transparent;border-radius:8px;cursor:pointer;font-size:0.88rem;">取消</button>' +
      '<button id="community-report-submit" style="flex:1;padding:10px;background:var(--color-error,#c0553a);color:#fff;border:none;border-radius:8px;cursor:pointer;font-size:0.88rem;font-weight:500;">提交举报</button>' +
      '</div>' +
      '</div>' +
      '</div>';

    document.body.appendChild(overlay);
    overlay.style.display = 'flex';

    // v4.0 a11y：补全对话框语义
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'community-report-title');
    var reportTitleEl = overlay.querySelector('.community-compose-title');
    if (reportTitleEl) reportTitleEl.id = 'community-report-title';

    var _reportFocusTrap = null;
    function closeReport() {
      if (_reportFocusTrap) { _reportFocusTrap.release(); _reportFocusTrap = null; }
      overlay.remove();
    }

    document.getElementById('community-report-close').addEventListener('click', closeReport);
    document.getElementById('community-report-cancel').addEventListener('click', closeReport);
    overlay.addEventListener('click', function(e) {
      if (e.target === overlay) closeReport();
    });

    // v4.0 a11y：焦点陷阱 + ESC 关闭
    if (typeof window.BioQuestA11y === 'object' && window.BioQuestA11y &&
        typeof window.BioQuestA11y.trapFocus === 'function') {
      _reportFocusTrap = window.BioQuestA11y.trapFocus(overlay, {
        onEscape: closeReport,
        initialFocus: overlay.querySelector('input[name="report-reason"]')
      });
    }

    document.getElementById('community-report-submit').addEventListener('click', async function() {
      var selected = document.querySelector('input[name="report-reason"]:checked');
      var reason = selected ? selected.value : '';
      var detail = document.getElementById('report-detail').value.trim();
      var fullReason = detail ? (reason ? reason + '：' + detail : detail) : reason;

      if (!fullReason) {
        _showToast('请选择举报原因');
        return;
      }

      var btn = this;
      btn.disabled = true;
      btn.textContent = '提交中...';

      if (typeof window.reportCommunityPost !== 'function') {
        _showToast('举报功能未加载，请刷新页面');
        btn.disabled = false;
        btn.textContent = '提交举报';
        return;
      }

      var result = await window.reportCommunityPost(postId, fullReason);
      if (result.ok) {
        closeReport();
        _showToast('举报已提交，管理员将尽快处理', 'success');
      } else {
        _showToast(result.error || '举报失败，请稍后重试');
        btn.disabled = false;
        btn.textContent = '提交举报';
      }
    });
  }

  function refreshFeed() {
    var feed = document.getElementById('community-feed');
    if (!feed) return;

    if (_communityState.posts.length === 0) {
      // 加载失败优先展示可重试的错误态；标签筛选无结果时给出更具体的空状态文案
      feed.innerHTML = renderEmptyState(_communityState.loadError ? 'error' : (_communityState.currentTag ? 'tag' : ''));
      return;
    }

    var html = '';
    for (var i = 0; i < _communityState.posts.length; i++) {
      html += renderPostCard(_communityState.posts[i]);
    }
    feed.innerHTML = html;
  }

  async function loadPosts() {
    if (_communityState.loading) return;
    _communityState.loading = true;

    var feed = document.getElementById('community-feed');
    var pagination = document.getElementById('community-pagination');

    if (feed) {
      feed.innerHTML = renderSkeletons(3);
    }

    var result = await fetchPosts(_communityState.currentPage, _communityState.currentTag);

    _communityState.loading = false;
    _communityState.loadError = !!(result && result.ok === false);
    _communityState.seedMode = !!(result && result.seedMode);

    if (result) {
      var posts = Array.isArray(result.posts) ? result.posts : [];
      _communityState.posts = posts;
      _communityState.totalPosts = result.total || posts.length;
      _communityState.totalPages = Math.max(1, Math.ceil(_communityState.totalPosts / 7));
    } else {
      _communityState.posts = [];
      _communityState.totalPosts = 0;
      _communityState.totalPages = 1;
      _communityState.loadError = true;
    }

    refreshFeed();
    renderPagination();

    // 更新侧边栏统计
    var sidebarEl = document.getElementById('community-sidebar');
    if (sidebarEl) {
      sidebarEl.innerHTML = renderSidebar();
    }

    // 分享深链：#/community?post=<id> 时定位到对应帖子（补全「分享」按钮复制链接的语义）
    var urlPostId = (function () {
      try {
        var m = window.location.hash.match(/[?&]post=([^&]+)/);
        return m ? decodeURIComponent(m[1]) : '';
      } catch (e) { return ''; }
    })();
    if (urlPostId) {
      var onPage = _communityState.posts.some(function (p) { return p.id === urlPostId; });
      if (onPage) {
        var targetEl = document.querySelector('.community-post-card[data-post-id="' + urlPostId + '"]');
        if (targetEl) {
          setTimeout(function () {
            targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 300);
        }
      } else {
        // 目标帖不在当前页：逐页查找（最多扫 20 页），找到后切页并定位
        _locatePostPage(urlPostId);
      }
    }

    // 异步加载当前页帖子的评论
    loadCommentsForVisiblePosts();
  }

  /**
   * 深链辅助：目标是分享链接中的帖子但不在当前页时，逐页扫描定位。
   * 命中后更新分页状态并重绘、滚动到该帖；超过扫描上限则放弃。
   * @param {string} postId
   */
  async function _locatePostPage(postId) {
    var maxScan = Math.min(_communityState.totalPages, 20);
    for (var p = 1; p <= maxScan; p++) {
      if (p === _communityState.currentPage) continue;
      var result = null;
      try {
        result = await fetchPosts(p, _communityState.currentTag);
      } catch (e) { result = null; }
      var list = (result && Array.isArray(result.posts)) ? result.posts : [];
      if (list.some(function (x) { return x.id === postId; })) {
        _communityState.currentPage = p;
        _communityState.posts = list;
        refreshFeed();
        renderPagination();
        var el = document.querySelector('.community-post-card[data-post-id="' + postId + '"]');
        if (el) setTimeout(function () { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 300);
        return;
      }
    }
  }

  async function loadCommentsForVisiblePosts() {
    var posts = _communityState.posts;
    if (!posts || posts.length === 0) return;

    // 只预载「有评论且尚未缓存」的帖子
    var targets = posts.filter(function (p) {
      return (p.comment_count || 0) > 0 && !_communityState.commentsCache[p.id];
    });
    if (targets.length === 0) return;

    var postIds = targets.map(function (p) { return p.id; });

    // 性能优化：批量拉取（1 次评论查询 + 1 次作者查询），
    // 替代原实现的每帖 2 次请求（7 帖 → 14 次），显著降低社区页加载耗时
    if (typeof window.getCommentsForPosts === 'function' && typeof window.getSupabase === 'function') {
      var sb = window.getSupabase();
      if (sb) {
        try {
          var result = await window.getCommentsForPosts(postIds);
          var byPost = (result && result.commentsByPost) || {};
          postIds.forEach(function (id) {
            _communityState.commentsCache[id] = byPost[id] || [];
          });
          refreshFeed();
          return;
        } catch (e) {
          // 批量失败时回退逐帖加载
        }
      }
    }

    // 兜底：逐帖加载
    try {
      var results = await Promise.all(postIds.map(function (id) {
        return fetchComments(id).catch(function () { return null; });
      }));
      for (var j = 0; j < results.length; j++) {
        _communityState.commentsCache[postIds[j]] = (results[j] && results[j].comments) ? results[j].comments : [];
      }
    } catch (e) {}

    refreshFeed();
  }

  function renderPagination() {
    var pagination = document.getElementById('community-pagination');
    if (!pagination) return;

    var page = _communityState.currentPage;
    var totalPages = _communityState.totalPages;

    if (totalPages <= 1) {
      pagination.style.display = 'none';
      return;
    }

    pagination.style.display = 'flex';

    var html = '';
    html += '<button class="community-page-btn' + (page <= 1 ? ' disabled' : '') + '" data-page="' + (page - 1) + '" ' + (page <= 1 ? 'disabled' : '') + '>上一页</button>';

    // 页码按钮：显示当前页前后各 2 页，首尾必显示
    var startPage = Math.max(1, page - 2);
    var endPage = Math.min(totalPages, page + 2);
    if (startPage > 1) {
      html += '<button class="community-page-btn" data-page="1">1</button>';
      if (startPage > 2) html += '<span class="community-page-ellipsis">...</span>';
    }
    for (var i = startPage; i <= endPage; i++) {
      html += '<button class="community-page-btn' + (i === page ? ' active' : '') + '" data-page="' + i + '">' + i + '</button>';
    }
    if (endPage < totalPages) {
      if (endPage < totalPages - 1) html += '<span class="community-page-ellipsis">...</span>';
      html += '<button class="community-page-btn" data-page="' + totalPages + '">' + totalPages + '</button>';
    }

    html += '<button class="community-page-btn' + (page >= totalPages ? ' disabled' : '') + '" data-page="' + (page + 1) + '" ' + (page >= totalPages ? 'disabled' : '') + '>下一页</button>';
    html += '<span class="community-page-info">' + page + ' / ' + totalPages + ' 页（共 ' + _communityState.totalPosts + ' 帖）</span>';

    pagination.innerHTML = html;
  }


  function showComposeModal() {
    var existing = document.getElementById('community-compose-overlay');
    if (existing) return;

    var selectedTags = [];

    var overlay = document.createElement('div');
    overlay.id = 'community-compose-overlay';
    overlay.className = 'community-compose-overlay';

    var tagsHtml = '';
    for (var i = 1; i < TAG_LIST.length; i++) {
      tagsHtml += '<span class="community-compose-tag-option" data-compose-tag="' + escapeHtml(TAG_LIST[i].key) + '">' + escapeHtml(TAG_LIST[i].label) + '</span>';
    }

    overlay.innerHTML = '<div class="community-compose-modal">' +
      '<div class="community-compose-header">' +
      '<span class="community-compose-title">发帖</span>' +
      '<button class="community-compose-close" id="community-compose-close">&times;</button>' +
      '</div>' +
      '<div class="community-compose-tabs">' +
        '<button type="button" class="community-compose-tab active" data-compose-view="edit">编辑</button>' +
        '<button type="button" class="community-compose-tab" data-compose-view="preview">预览</button>' +
      '</div>' +
      '<div class="community-compose-md-toolbar" style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:8px;padding:6px;background:var(--color-cream-dark,#f0ebe0);border-radius:8px;">' +
        '<button type="button" class="community-md-btn" data-md="bold" title="加粗 (Ctrl+B)" style="padding:4px 10px;border:none;background:transparent;border-radius:8px;cursor:pointer;font-weight:700;font-size:0.85rem;color:var(--text-primary);"><b>B</b></button>' +
        '<button type="button" class="community-md-btn" data-md="italic" title="斜体 (Ctrl+I)" style="padding:4px 10px;border:none;background:transparent;border-radius:8px;cursor:pointer;font-style:italic;font-size:0.85rem;color:var(--text-primary);"><i>I</i></button>' +
        '<button type="button" class="community-md-btn" data-md="code" title="行内代码" style="padding:4px 10px;border:none;background:transparent;border-radius:8px;cursor:pointer;font-family:monospace;font-size:0.85rem;color:var(--text-primary);">&lt;/&gt;</button>' +
        '<button type="button" class="community-md-btn bq-btn--quiet" data-md="h2" title="标题" >H</button>' +
        '<button type="button" class="community-md-btn bq-btn--quiet" data-md="quote" title="引用" >”</button>' +
        '<button type="button" class="community-md-btn bq-btn--quiet" data-md="list" title="无序列表" >•</button>' +
        '<button type="button" class="community-md-btn bq-btn--quiet" data-md="ol" title="有序列表" >1.</button>' +
        '<button type="button" class="community-md-btn bq-btn--quiet" data-md="table" title="表格" >▦</button>' +
        '<button type="button" class="community-md-btn bq-btn--quiet" data-md="link" title="链接" >链接</button>' +
        '<button type="button" class="community-md-btn bq-btn--quiet" data-md="image" title="图片" >图片</button>' +
      '</div>' +
      '<textarea class="community-compose-textarea" id="community-compose-textarea" placeholder="分享你的学习心得、提问或讨论...&#10;&#10;支持完整 Markdown：**加粗** *斜体* `代码` # 标题 > 引用 - 列表 1. 有序列表 | 表格 | [链接](url) ![图片](url)"></textarea>' +
      '<div class="community-compose-preview community-md" id="community-compose-preview"></div>' +
      '<div class="community-compose-toolbar">' +
      '<button class="community-compose-img-btn" id="community-compose-img-btn" type="button">图片</button>' +
      '<input type="file" id="community-compose-img-input" accept="image/*" style="display:none">' +
      '<span style="font-size:0.72rem;color:var(--text-muted,#8a8a8a);margin-left:auto;">支持 Markdown 表格/代码块 · Ctrl+Enter 发布</span>' +
      '</div>' +
      '<div class="community-compose-tags-area" id="community-compose-tags">' + tagsHtml + '</div>' +
      '<div class="community-compose-footer">' +
      '<button class="community-compose-cancel" id="community-compose-cancel" type="button">取消</button>' +
      '<button class="community-compose-submit-btn" id="community-compose-submit" type="button">发布</button>' +
      '</div>' +
      '</div>';

    document.body.appendChild(overlay);
    document.body.style.overflow = 'hidden';

    // v4.0 a11y：补全对话框语义
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'community-compose-title');
    var composeTitleEl = overlay.querySelector('.community-compose-title');
    if (composeTitleEl) composeTitleEl.id = 'community-compose-title';

    // 关闭
    var _composeFocusTrap = null;
    var closeCompose = function () {
      if (_composeFocusTrap) { _composeFocusTrap.release(); _composeFocusTrap = null; }
      overlay.classList.add('closing');
      overlay.addEventListener('animationend', function () {
        overlay.remove();
        document.body.style.overflow = '';
      }, { once: true });
    };

    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) closeCompose();
    });

    document.getElementById('community-compose-close').addEventListener('click', closeCompose);
    var cancelBtn = document.getElementById('community-compose-cancel');
    if (cancelBtn) cancelBtn.addEventListener('click', closeCompose);

    // v4.0 a11y：焦点陷阱 + ESC 关闭
    if (typeof window.BioQuestA11y === 'object' && window.BioQuestA11y &&
        typeof window.BioQuestA11y.trapFocus === 'function') {
      _composeFocusTrap = window.BioQuestA11y.trapFocus(overlay, {
        onEscape: closeCompose,
        initialFocus: document.getElementById('community-compose-textarea')
      });
    }

    // 标签选择
    var composeTags = document.getElementById('community-compose-tags');
    composeTags.addEventListener('click', function (e) {
      var tag = e.target.closest('.community-compose-tag-option');
      if (!tag) return;
      var tagKey = tag.getAttribute('data-compose-tag');
      var idx = selectedTags.indexOf(tagKey);
      if (idx >= 0) {
        selectedTags.splice(idx, 1);
        tag.classList.remove('selected');
      } else {
        selectedTags.push(tagKey);
        tag.classList.add('selected');
      }
    });

    // 图片上传
    var imgBtn = document.getElementById('community-compose-img-btn');
    var imgInput = document.getElementById('community-compose-img-input');
    if (imgBtn && imgInput) {
      imgBtn.addEventListener('click', function () { imgInput.click(); });
      imgInput.addEventListener('change', function () {
        var file = imgInput.files[0];
        if (!file) return;
        if (file.size > 2 * 1024 * 1024) { _showToast('图片不能超过2MB'); return; }
        var reader = new FileReader();
        reader.onload = function (e) {
          var textarea = document.getElementById('community-compose-textarea');
          var imgMd = '\n![' + file.name + '](' + e.target.result + ')\n';
          textarea.value += imgMd;
        };
        reader.readAsDataURL(file);
      });
    }

    // Markdown 编辑/预览切换
    var composeTabs = overlay.querySelector('.community-compose-tabs');
    var previewEl = document.getElementById('community-compose-preview');
    function updateComposePreview() {
      if (!previewEl) return;
      var ta = document.getElementById('community-compose-textarea');
      var value = ta ? ta.value : '';
      previewEl.innerHTML = value.trim()
        ? renderMarkdown(value)
        : '<p class="community-compose-preview-empty">还没有内容，切换到「编辑」开始写作。</p>';
    }
    function setComposeView(view) {
      var ta = document.getElementById('community-compose-textarea');
      if (ta) ta.classList.toggle('community-hidden', view === 'preview');
      if (previewEl) previewEl.classList.toggle('active', view === 'preview');
      if (composeTabs) {
        composeTabs.querySelectorAll('.community-compose-tab').forEach(function (t) {
          t.classList.toggle('active', t.getAttribute('data-compose-view') === view);
        });
      }
      if (view === 'preview') updateComposePreview();
    }
    if (composeTabs) {
      composeTabs.addEventListener('click', function (e) {
        var tab = e.target.closest('.community-compose-tab');
        if (!tab) return;
        setComposeView(tab.getAttribute('data-compose-view') || 'edit');
      });
    }
    if (previewEl) {
      previewEl.addEventListener('click', function (e) {
        var img = e.target.closest('.community-img-clickable');
        if (img) _showImageLightbox(img.src, img.alt);
      });
    }

    // Markdown 工具栏：在选区周围插入对应语法
    var mdToolbar = document.querySelector('.community-compose-md-toolbar');
    if (mdToolbar) {
      mdToolbar.addEventListener('click', function (e) {
        var btn = e.target.closest('.community-md-btn');
        if (!btn) return;
        var textarea = document.getElementById('community-compose-textarea');
        if (!textarea) return;
        var type = btn.dataset.md;
        var start = textarea.selectionStart, end = textarea.selectionEnd;
        var sel = textarea.value.substring(start, end);
        var before = textarea.value.substring(0, start);
        var after = textarea.value.substring(end);
        var wrap = {
          bold:   { pre: '**', post: '**', placeholder: '加粗文字' },
          italic: { pre: '*',  post: '*',  placeholder: '斜体文字' },
          code:   { pre: '`',  post: '`',  placeholder: '代码' },
          h2:     { pre: '## ',post: '',    placeholder: '标题' },
          quote:  { pre: '> ', post: '',    placeholder: '引用' },
          list:   { pre: '- ', post: '',    placeholder: '列表项' },
          ol:     { pre: '1. ', post: '',   placeholder: '有序列表项' },
          table:  { pre: '', post: '', placeholder: '| 列1 | 列2 |\n| --- | --- |\n| 内容1 | 内容2 |\n' },
          link:   { pre: '[',  post: '](https://)', placeholder: '链接文字' },
          image:  { pre: '![', post: '](https://)', placeholder: '图片描述' }
        }[type];
        if (!wrap) return;
        var insertText = sel || wrap.placeholder;
        var newText = before + wrap.pre + insertText + wrap.post + after;
        textarea.value = newText;
        var newCursorStart = start + wrap.pre.length;
        var newCursorEnd = newCursorStart + insertText.length;
        textarea.focus();
        textarea.setSelectionRange(newCursorStart, newCursorEnd);
      });
    }

    // Ctrl+Enter 发布（编辑/预览两种视图均可）
    var composeTextarea = document.getElementById('community-compose-textarea');
    if (composeTextarea) {
      composeTextarea.addEventListener('input', function () {
        if (previewEl && previewEl.classList.contains('active')) updateComposePreview();
      });
    }
    overlay.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        document.getElementById('community-compose-submit').click();
      }
    });

    // 发布
    document.getElementById('community-compose-submit').addEventListener('click', async function () {
      var textarea = document.getElementById('community-compose-textarea');
      var content = textarea.value.trim();
      if (!content) return;

      var submitBtn = document.getElementById('community-compose-submit');
      submitBtn.disabled = true;
      submitBtn.textContent = '发布中...';

      try {
        var ok = await createPost(content, selectedTags);
        if (ok) {
          closeCompose();
          _showToast('发布成功', 'success');
          // 刷新列表
          _communityState.currentPage = 1;
          _communityState.posts = [];
          _communityState.commentsExpanded = {};
          loadPosts();
        } else {
          submitBtn.disabled = false;
          submitBtn.textContent = '发布';
          // Error toast is already shown by createPost
        }
      } catch (e) {
        submitBtn.disabled = false;
        submitBtn.textContent = '发布';
        _showToast('发帖出错，请稍后重试');
      }
    });

    // ESC 关闭
    var onKeydown = function (e) {
      if (e.key === 'Escape') {
        closeCompose();
        document.removeEventListener('keydown', onKeydown);
      }
    };
    document.addEventListener('keydown', onKeydown);

    // 聚焦
    setTimeout(function () {
      var ta = document.getElementById('community-compose-textarea');
      if (ta) ta.focus();
    }, 100);
  }


  /**
   * 登录/登出后按需重绘社区页：auth-ui 会广播 bioquest:auth-changed。
   * 仅在社区页可见且登录态确实变化时重绘，避免无谓刷新与状态丢失。
   */
  function _onCommunityAuthChanged() {
    if (_renderedLoggedIn === null) return; // 仍在等待认证恢复
    var loggedIn = isUserLoggedIn();
    if (_renderedLoggedIn === loggedIn) return;
    if (!document.querySelector('.community-page')) return;
    var root = (typeof AppState !== 'undefined' && AppState.rootElement)
      ? AppState.rootElement
      : document.getElementById('page-content');
    if (root) renderCommunityPage(root);
  }
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('bioquest:auth-changed', _onCommunityAuthChanged);
  }

  function initCommunity(target) {
    try {
      if (!target) {
        if (typeof AppState !== 'undefined' && AppState.rootElement) {
          target = AppState.rootElement;
        } else {
          target = document.getElementById('page-content');
        }
      }
      if (!target) {
        console.error('[TATABOX Community] initCommunity 找不到目标容器');
        return;
      }
      renderCommunityPage(target);
    } catch (err) {
      console.error('[TATABOX Community] initCommunity 异常:', err);
      if (target) {
        target.innerHTML = '<div class="bq-empty-block">' +
          '<p class="bq-error-title">社区模块初始化失败</p>' +
          '<p class="bq-note">请刷新页面或稍后重试</p>' +
          '<button data-on=\'["_cspReload"]\' class="bq-btn--compact">刷新页面</button>' +
          '</div>';
      }
    }
  }

  window.renderCommunityPage = renderCommunityPage;
  window.initCommunity = initCommunity;

})();
