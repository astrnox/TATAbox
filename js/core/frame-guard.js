/**
 * TATABOX — 点击劫持临时缓解（P0-7）
 * ------------------------------------------------------------
 * GitHub Pages 无法下发 X-Frame-Options / CSP frame-ancestors，
 * 这里做一层 JS frame-busting（仅临时缓解，不是完整安全控制）：
 *   - 顶层窗口被跨域 iframe 嵌入时，尝试跳出到自身地址；
 *   - 若浏览器/沙箱阻止访问 window.top，则显示提示层，避免用户在被嵌入页面里交互。
 * 迁移到可下发安全头的托管（Cloudflare Pages / 国内云）后仍保留本脚本作为纵深防御。
 */
(function () {
  'use strict';
  var self = window.self;
  if (window.top === self) return;

  var escaped = false;
  try {
    if (window.top.location && window.top.location.href !== self.location.href) {
      window.top.location = self.location.href;
      escaped = true;
    }
  } catch (e) {
    escaped = false;
  }

  if (escaped) return;

  function showFrameNotice() {
    if (!document.body || document.getElementById('bq-frame-guard-notice')) return;
    var box = document.createElement('div');
    box.id = 'bq-frame-guard-notice';
    box.setAttribute('role', 'alert');
    box.style.cssText =
      'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;' +
      'padding:24px;background:var(--bg-page,#f7f5f0);color:var(--text-primary,#2c3840);' +
      'font-family:var(--font-sans,sans-serif);text-align:center;line-height:1.7;';
    var inner = document.createElement('div');
    inner.style.cssText = 'max-width:420px;';
    var title = document.createElement('div');
    title.textContent = '请在新窗口中打开 TATABOX';
    title.style.cssText = 'font-family:var(--font-serif,serif);font-size:1.15rem;font-weight:600;margin-bottom:8px;';
    var desc = document.createElement('div');
    desc.textContent = '检测到本站页面正被嵌入到其他网页中。为避免误操作或钓鱼风险，请直接在新标签页访问本站。';
    desc.style.cssText = 'font-size:0.88rem;color:var(--text-secondary,#54665c);margin-bottom:16px;';
    var link = document.createElement('a');
    link.href = self.location.href;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = '在新窗口打开';
    link.style.cssText = 'display:inline-block;padding:8px 20px;border-radius:999px;background:var(--accent-text,#3a6b4a);color:#fff;text-decoration:none;font-size:0.88rem;';
    inner.appendChild(title);
    inner.appendChild(desc);
    inner.appendChild(link);
    box.appendChild(inner);
    document.body.appendChild(box);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', showFrameNotice);
  } else {
    showFrameNotice();
  }
})();
