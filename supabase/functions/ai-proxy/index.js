/**
 * ============================================================
 * TATABOX — Supabase Edge Function：ai-proxy（AI 代理）
 * ------------------------------------------------------------
 * 作用：浏览器不持有任何 LLM Key。前端把请求发到本函数，
 *   由服务端注入 ZHIPU_API_KEY 后转发智谱，再把上游响应
 *   （SSE 流式 / JSON）原样透传给浏览器。
 *
 * 请求契约（前端 js/ai/ai-client.js 的 _aiFetch 构造）：
 *   POST {SUPABASE_URL}/functions/v1/ai-proxy
 *   Headers: Authorization: Bearer <anon-key>   // 平台默认 verify_jwt 校验
 *            Content-Type: application/json
 *   Body:   { "path": "/chat/completions" | "/images/generations",
 *             "body": { ...智谱 OpenAI 兼容请求体... } }
 *
 * 一次性部署（需要 Supabase access token，见 docs 或回复中的步骤）：
 *   supabase login
 *   supabase link --project-ref qxehkfucvmxuojjkdaqy
 *   supabase secrets set ZHIPU_API_KEY=<你的智谱 Key>
 *   supabase functions deploy ai-proxy
 * 验证：
 *   curl -X POST https://qxehkfucvmxuojjkdaqy.supabase.co/functions/v1/ai-proxy \
 *     -H "Authorization: Bearer <anon-key>" -H "Content-Type: application/json" \
 *     -d '{"path":"/chat/completions","body":{"model":"glm-4-flash","messages":[{"role":"user","content":"hi"}],"max_tokens":8,"stream":false}}'
 *
 * 防护：
 *   1) 平台默认 verify_jwt：必须携带有效 Supabase JWT（anon key）；
 *   2) 路径白名单：只转发 chat/completions 与 images/generations，
 *      防止把本函数当任意上游代理滥用；
 *   3) 请求体大小上限 10MB（vision 场景 base64 图片可达数 MB）；
 *   4) 上游 Key 只从 Deno.env 读取，绝不进入响应体/日志。
 * ============================================================ */

// 智谱 coding 基址：同 Key 可用、支持 CORS 与 SSE 流式（与前端 BYOK 直连同一基址）
const UPSTREAM_BASE = 'https://api.z.ai/api/coding/paas/v4';
const ALLOWED_PATHS = new Set(['/chat/completions', '/images/generations']);
const MAX_BODY_BYTES = 10 * 1024 * 1024;

const CORS_HEADERS = {
  // 服务端不持有浏览器凭证（anon JWT 由平台校验），CORS 放开不构成凭证泄漏；
  // 如需收紧，可改为逗号分隔白名单并按 Origin 回显。
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400'
};

function json(data, status) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
  });
}

Deno.serve(async (req) => {
  // CORS 预检（浏览器直连智谱会被智谱预检拦，走本代理则由这里应答）
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return json({ error: { message: 'Method Not Allowed' } }, 405);
  }

  // 服务端 Key 未配置（secrets set 没做）→ 前端 _wrapProxyResp 识别此标记给中文指引
  const apiKey = Deno.env.get('ZHIPU_API_KEY');
  if (!apiKey) {
    return json({ error: { message: 'proxy_not_configured: ZHIPU_API_KEY secret 未设置' } }, 503);
  }

  let payload;
  try {
    payload = await req.json();
  } catch (_) {
    return json({ error: { message: '请求体不是合法 JSON' } }, 400);
  }

  const path = payload && payload.path;
  const body = payload && payload.body;
  if (!ALLOWED_PATHS.has(path)) {
    return json({ error: { message: 'path_not_allowed: 仅允许 /chat/completions 与 /images/generations' } }, 400);
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return json({ error: { message: '缺少 body（智谱请求体）' } }, 400);
  }

  let upstreamBody;
  try {
    upstreamBody = JSON.stringify(body);
  } catch (_) {
    return json({ error: { message: 'body 无法序列化' } }, 400);
  }
  if (upstreamBody.length > MAX_BODY_BYTES) {
    return json({ error: { message: '请求体过大（上限 10MB）' } }, 413);
  }

  let upstream;
  try {
    upstream = await fetch(UPSTREAM_BASE + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: upstreamBody
    });
  } catch (e) {
    // 上游连接失败 → 502；前端按通用服务错误重试/展示
    return json({ error: { message: `上游连接失败: ${e && e.message ? e.message : e}` } }, 502);
  }

  // 原样透传：状态码 + Content-Type（SSE 是 text/event-stream），
  // upstream.body 直接作为响应体流式 pipe，前端 _pumpSse 无感知。
  const headers = new Headers(CORS_HEADERS);
  headers.set('Content-Type', upstream.headers.get('Content-Type') || 'application/json');
  headers.set('Cache-Control', 'no-store');
  return new Response(upstream.body, {
    status: upstream.status,
    headers
  });
});
