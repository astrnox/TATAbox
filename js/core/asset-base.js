/**
 * ============================================================
 * TATABOX — 大资产外链基址（Issue #230）
 * 把视频/封面/配图等大体积静态资源从主仓库迁到专用资产 repo（或对象存储）后，
 * 前端仍用「仓库内相对路径」书写，由本模块统一拼上基址：
 *   window.TATABOX_ASSET_BASE 或 <meta name="tatabox-asset-base" content="...">
 * 为空（默认）时 url() 原样返回入参 —— 本地/同源部署行为完全不变。
 *
 * 用法：
 *   TATABoxAssets.url('videos/a.mp4')      → 'videos/a.mp4' | '<base>/videos/a.mp4'
 *   TATABoxAssets.url('/videos/a.mp4')     → '/videos/a.mp4' | '<base>/videos/a.mp4'
 *   TATABoxAssets.url('https://x/a.mp4')   → 原样（绝对地址不拼接）
 *   TATABoxAssets.isExternal()             → 是否配置了外链基址
 * 不处理 data:/blob:/协议相对等已是完整 URL 的输入；不拼接查询串。
 * ============================================================
 */
(function (global) {
  'use strict';

  var META_NAME = 'tatabox-asset-base';

  /** 去掉尾部斜杠；非字符串/空白 → '' */
  function normalizeBase(raw) {
    if (typeof raw !== 'string') return '';
    var v = raw.trim();
    if (!v) return '';
    return v.replace(/\/+$/, '');
  }

  /** meta 标签兜底（可在 index.html 里静态声明，无需内联脚本） */
  function readMetaBase(doc) {
    if (!doc || typeof doc.querySelector !== 'function') return '';
    var el = doc.querySelector('meta[name="' + META_NAME + '"]');
    return el ? el.getAttribute('content') || '' : '';
  }

  /** 已是完整 URL（http(s)、协议相对、data:、blob: 等）→ 不再改造 */
  function isAbsolute(url) {
    return /^[a-z][a-z0-9+.-]*:/i.test(url) || url.indexOf('//') === 0;
  }

  var doc = global.document;
  var base = normalizeBase(global.TATABOX_ASSET_BASE) || normalizeBase(readMetaBase(doc));

  function url(p) {
    if (p == null) return '';
    var raw = String(p).trim();
    if (!raw) return '';
    if (isAbsolute(raw)) return raw;
    if (!base) return raw;
    return base + '/' + raw.replace(/^\/+/, '');
  }

  function isExternal() {
    return base !== '';
  }

  global.TATABoxAssets = { base: base, url: url, isExternal: isExternal };
})(typeof window !== 'undefined' ? window : this);
