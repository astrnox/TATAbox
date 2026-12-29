/** @jest-environment jsdom */
/**
 * 内置免费 AI 模型（智谱 GLM-4-Flash）回归测试
 * 验证：
 *   1. 未配置个人 Key 时，使用 js/core/config.js 内置 Key 与免费模型 glm-4-flash；
 *   2. 配置个人 Key 后优先使用个人 Key 与个人服务商；
 *   3. 关闭内置开关且无个人 Key 时，canUse() 返回不可用；
 *   4. 个人偏好为 deepseek 但无个人 Key 时，强制走内置 zhipu，避免 Key 发错端点。
 */
'use strict';

const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const CONFIG_PATH = path.join(ROOT, 'js/core/config.js');
const AI_CLIENT_PATH = path.join(ROOT, 'js/ai/ai-client.js');

function freshAi(opts) {
  opts = opts || {};
  try { localStorage.clear(); sessionStorage.clear(); } catch (e) { /* ignore */ }
  const userKey = opts.userKey || '';
  window.BioQuestKeyStore = {
    get: () => userKey,
    set: () => {},
    clear: () => {},
    isRemember: () => false,
    whenReady: () => Promise.resolve()
  };
  window.BQ_CONFIG = Object.assign({
    // 源码里是占位符，真实 Key 由 CI 注入；单测显式提供测试 Key 模拟注入后的产物
    AI_BUILTIN_ZHIPU_KEY: 'unit-test-builtin-key-0001'
  }, opts.config || {});
  if (opts.provider) {
    localStorage.setItem('tatabox_ai_key_config', JSON.stringify({ provider: opts.provider, model: '' }));
  }
  jest.resetModules();
  require(CONFIG_PATH);
  require(AI_CLIENT_PATH);
  return window.AiClient;
}

describe('内置免费 AI 模型（智谱 GLM-4-Flash）', () => {
  test('未配置个人 Key 时自动使用内置 Key 与 glm-4-flash', () => {
    const Ai = freshAi();
    expect(Ai.usingBuiltinKey()).toBe(true);
    const cfg = Ai.loadConfig();
    expect(cfg.provider).toBe('zhipu');
    expect(cfg.model).toBe('glm-4-flash');
    const check = Ai.canUse();
    expect(check.ok).toBe(true);
    expect(check.builtin).toBe(true);
    expect(check.config.provider).toBe('zhipu');
  });

  test('配置个人 Key 后优先使用个人 Key 与服务商', () => {
    const Ai = freshAi({ userKey: 'sk-user-key-1234567890', provider: 'deepseek' });
    expect(Ai.usingBuiltinKey()).toBe(false);
    const cfg = Ai.loadConfig();
    expect(cfg.provider).toBe('deepseek');
    expect(cfg.model).toBe('deepseek-chat');
    expect(Ai.canUse().ok).toBe(true);
  });

  test('关闭内置开关且无个人 Key 时 canUse 返回不可用', () => {
    const Ai = freshAi({ config: { AI_BUILTIN_ENABLED: false } });
    expect(Ai.usingBuiltinKey()).toBe(false);
    const check = Ai.canUse();
    expect(check.ok).toBe(false);
    expect(check.reason).toMatch(/API Key/);
  });

  test('无个人 Key 但偏好为 deepseek 时，强制走内置 zhipu 免费模型', () => {
    const Ai = freshAi({ provider: 'deepseek' });
    expect(Ai.usingBuiltinKey()).toBe(true);
    const cfg = Ai.loadConfig();
    expect(cfg.provider).toBe('zhipu');
    expect(cfg.model).toBe('glm-4-flash');
  });

  test('源码树 config.js 只含占位符，真实 Key 不进 git（CI 同款门禁）', () => {
    const src = require('fs').readFileSync(CONFIG_PATH, 'utf8');
    const m = /AI_BUILTIN_ZHIPU_KEY\s*:\s*("[^"]*"|'[^']*')/.exec(src);
    expect(m).not.toBeNull();
    const value = m[1].slice(1, -1);
    expect(value === '' || value === '__BQ_BUILTIN_KEY__').toBe(true);
  });
});
