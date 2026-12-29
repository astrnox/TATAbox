/**
 * ============================================================
 * TATABOX — 运行时配置（Issue #106：配置外置）
 * 将原先硬编码在 JS 源码中的配置项集中到独立配置文件，
 * 便于配置管理与安全隔离。加载顺序：本文件须在依赖方之前引入。
 * ============================================================
 */
(function () {
  'use strict';

  // 默认配置（纯前端静态站，无法读取服务端环境变量；
  // 部署时可通过修改本文件集中调整，无需改动业务源码）
  var DEFAULT_CONFIG = {
    // Metaso 知识库 subject_id（AI 知识库检索）
    METASO_SUBJECT_ID: '2045811707737636864',
    // Supabase Edge Function AI 代理（Key 只存服务端 secret，浏览器不持有任何 LLM Key）：
    //   - 用户配置了个人 Key（BYOK）→ 仍直连服务商，不走代理；
    //   - 无个人 Key → ai-client 把请求转发到 AI_PROXY_URL，由 Edge Function
    //     注入服务端 ZHIPU_API_KEY 后调智谱，浏览器永远拿不到该 Key；
    //   - AI_PROXY_ANON_KEY 是 Supabase anon key（客户端本就要公开，不是 secret）。
    // 部署步骤见 supabase/functions/ai-proxy/index.js 头部注释。
    AI_PROXY_ENABLED: true,
    AI_PROXY_URL: 'https://qxehkfucvmxuojjkdaqy.supabase.co/functions/v1/ai-proxy',
    AI_PROXY_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InF4ZWhrZnVjdm14dW9qamtkYXF5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODY2MjU2ODUsImV4cCI6MjEwMjIwMTY4NX0.lbiJxhFvy0t_J4qSeoP6K0r53M4KaEDSKkRlZu03ze8'
  };

  var cfg = {};
  try {
    if (typeof window !== 'undefined' && window.BQ_CONFIG && typeof window.BQ_CONFIG === 'object') {
      // 若部署环境已注入 BQ_CONFIG（如构建产物），以注入值为准
      cfg = window.BQ_CONFIG;
    }
  } catch (e) { /* 忽略 */ }

  window.BQ_CONFIG = Object.assign({}, DEFAULT_CONFIG, cfg);
})();