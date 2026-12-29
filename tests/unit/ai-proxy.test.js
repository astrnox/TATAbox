/**
 * @jest-environment jsdom
 *
 * Supabase Edge Function AI 代理回归测试（Key 只存服务端）
 * 通过公共 API window.AiClient 验证：
 *   1. 无个人 Key + 代理已配置 → canUse() 放行（useProxy）
 *   2. 代理关闭（AI_PROXY_ENABLED=false）→ canUse() 回落到「请配置 Key」引导
 *   3. 无个人 Key 的 chat() → 请求发到 AI_PROXY_URL，body 为 { path, body }，
 *      Authorization 换成 Supabase anon JWT（浏览器不持有 LLM Key）
 *   4. 有个人 Key（BYOK）→ 仍直连智谱 base，Authorization 为用户 Key
 *   5. 代理函数未部署（404 Function not found）→ 错误文案含「代理尚未部署」
 *   6. 代理已部署但服务端 secret 未配（503 proxy_not_configured）→
 *      文案含「未配置服务端 Key」（fetchWithRetry 对 503 有 2 次退避重试）
 *   7. 无个人 Key 的 generateImage() → 同样走代理，path 为 /images/generations
 *   8. proxyInfo() 暴露代理诊断信息
 */
'use strict';

const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const CONFIG_PATH = path.join(ROOT, 'js/core/config.js');
const AI_CLIENT_PATH = path.join(ROOT, 'js/ai/ai-client.js');

const PROXY_URL = 'https://qxehkfucvmxuojjkdaqy.supabase.co/functions/v1/ai-proxy';
const ANON_KEY = 'unit-test-anon-key-000111';
const ZHIPU_CHAT_URL = 'https://api.z.ai/api/coding/paas/v4/chat/completions';
const USER_KEY = 'unit-test-byok-key-000111222';

/** 每个用例重新加载 config.js + ai-client.js（闭包状态随之重置） */
function freshClient(opts) {
  opts = opts || {};
  try { localStorage.clear(); } catch (e) { /* ignore */ }
  delete window.__bioquest_ai_key_memory__;
  // 模拟 supabase-client.js 提供的 KeyStore 单例（有无个人 Key 由 opts 控制）
  window.BioQuestKeyStore = {
    get: () => opts.userKey || '',
    set: () => {},
    clear: () => {},
    isRemember: () => false,
    whenReady: () => Promise.resolve()
  };
  window.BQ_CONFIG = Object.assign({
    AI_PROXY_ENABLED: true,
    AI_PROXY_URL: PROXY_URL,
    AI_PROXY_ANON_KEY: ANON_KEY
  }, opts.config || {});
  jest.resetModules();
  require(CONFIG_PATH);
  require(AI_CLIENT_PATH);
  return window.AiClient;
}

/** 成功响应 mock（chat 用 OpenAI 格式，image 用 data[0].url） */
function installOkFetch(jsonPayload) {
  global.fetch = jest.fn(() => Promise.resolve({
    ok: true,
    status: 200,
    json: async () => jsonPayload,
    text: async () => JSON.stringify(jsonPayload)
  }));
}

/** 错误响应 mock（status + 文本体） */
function installErrFetch(status, textBody) {
  global.fetch = jest.fn(() => Promise.resolve({
    ok: false,
    status,
    headers: {},
    text: async () => textBody,
    json: async () => JSON.parse(textBody)
  }));
}

/** 刷新微任务链（fetch → json → resolve 需要多个 tick） */
async function flushAsync(times = 20) {
  for (let i = 0; i < times; i++) await Promise.resolve();
}

describe('Supabase Edge Function AI 代理（Key 只存服务端）', () => {
  test('无个人 Key + 代理已配置 → canUse 放行且标记 useProxy', () => {
    const Ai = freshClient();
    const check = Ai.canUse();
    expect(check.ok).toBe(true);
    expect(check.useProxy).toBe(true);
    expect(check.config.provider).toBe('zhipu');
    expect(check.config.model).toBe('glm-4-flash');
  });

  test('代理关闭（AI_PROXY_ENABLED=false）→ canUse 回落到配置 Key 引导', () => {
    const Ai = freshClient({ config: { AI_PROXY_ENABLED: false } });
    const check = Ai.canUse();
    expect(check.ok).toBe(false);
    expect(check.reason).toMatch(/API Key/);
  });

  test('无个人 Key 的 chat() → 发到代理，body 为 {path,body}，Authorization 为 anon JWT', async () => {
    const Ai = freshClient();
    installOkFetch({ choices: [{ message: { role: 'assistant', content: 'pong' } }] });

    const data = await Ai.chat({ messages: [{ role: 'user', content: 'proxy-pong' }] });
    await flushAsync();

    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe(PROXY_URL);
    expect(options.headers.Authorization).toBe('Bearer ' + ANON_KEY);

    const sent = JSON.parse(options.body);
    expect(sent.path).toBe('/chat/completions');
    expect(sent.body.model).toBe('glm-4-flash');
    expect(sent.body.stream).toBe(false);
    expect(sent.body.messages).toEqual([{ role: 'user', content: 'proxy-pong' }]);
    // 代理请求体里绝不应出现任何 LLM Key
    expect(options.body).not.toContain(USER_KEY);

    expect(data.choices[0].message.content).toBe('pong');
  });

  test('有个人 Key（BYOK）→ 直连智谱 base，Authorization 为用户 Key', async () => {
    const Ai = freshClient({ userKey: USER_KEY });
    installOkFetch({ choices: [{ message: { role: 'assistant', content: 'direct' } }] });

    const data = await Ai.chat({ messages: [{ role: 'user', content: 'direct-pong' }] });
    await flushAsync();

    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe(ZHIPU_CHAT_URL);
    expect(options.headers.Authorization).toBe('Bearer ' + USER_KEY);
    expect(data.choices[0].message.content).toBe('direct');
  });

  test('代理函数未部署（404 Function not found）→ 错误文案含「代理尚未部署」', async () => {
    const Ai = freshClient();
    installErrFetch(404, '{"code":404,"message":"Function not found"}');

    await expect(Ai.chat({ messages: [{ role: 'user', content: 'missing-fn' }] }))
      .rejects.toThrow('代理尚未部署');
  });

  test('服务端 secret 未配置（503 proxy_not_configured）→ 文案含「未配置服务端 Key」', async () => {
    const Ai = freshClient();
    installErrFetch(503, '{"error":{"message":"proxy_not_configured: ZHIPU_API_KEY secret 未设置"}}');

    // fetchWithRetry 对 5xx 退避重试 2 次（800ms + 1600ms），总耗时约 2.4s < jest 默认 5s
    await expect(Ai.chat({ messages: [{ role: 'user', content: 'no-secret' }] }))
      .rejects.toThrow('未配置服务端 Key');
  }, 10000);

  test('无个人 Key 的 generateImage() → 走代理且 path 为 /images/generations', async () => {
    const Ai = freshClient();
    installOkFetch({ data: [{ url: 'https://img.example/cell.png' }] });

    const result = await Ai.generateImage({ prompt: '细胞结构示意图' });
    await flushAsync();

    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe(PROXY_URL);
    const sent = JSON.parse(options.body);
    expect(sent.path).toBe('/images/generations');
    expect(sent.body.model).toBe('cogview-3-flash');
    expect(result.url).toBe('https://img.example/cell.png');
  });

  test('proxyInfo 暴露代理端点与 BYOK 状态', () => {
    const AiNoKey = freshClient();
    expect(AiNoKey.proxyInfo()).toEqual({ enabled: true, url: PROXY_URL, hasUserKey: false });

    const AiWithKey = freshClient({ userKey: USER_KEY });
    expect(AiWithKey.proxyInfo()).toEqual({ enabled: true, url: PROXY_URL, hasUserKey: true });

    const AiOff = freshClient({ config: { AI_PROXY_ENABLED: false } });
    expect(AiOff.proxyInfo().enabled).toBe(false);
  });
});
