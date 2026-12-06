/**
 * 信用 / 排行榜运行时回归（vm + 假 Supabase）
 * -------------------------------------------------
 * 锁定：
 *   1) 登录态信用快照以云端 profiles.points 为准；
 *   2) 排行榜优先走 get_public_leaderboard RPC，并正确映射 rank/grade/is_me；
 *   3) RPC 未部署时回退 public_profiles，而不是直读 profiles；
 *   4) 处罚/奖励通过 award_credit 的服务端动作键记账；
 *   5) 信用榜正确映射匿名行。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '../..');
const SRC = fs.readFileSync(path.join(ROOT, 'js/core/sb-gamify.js'), 'utf8');

function makeSandbox(overrides) {
  const sandbox = Object.assign({
    console,
    Math,
    Date,
    JSON,
    Promise,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    isFinite,
    isNaN,
    parseInt,
    parseFloat,
    setTimeout,
    clearTimeout,
    AbortController,
    localStorage: {
      _d: {},
      getItem(k) { return this._d[k] || null; },
      setItem(k, v) { this._d[k] = String(v); },
      removeItem(k) { delete this._d[k]; }
    },
    navigator: { onLine: true, userAgent: 'jest' },
    _currentUser: { id: 'u1', isGuest: false, points: 60 },
    _leaderboardCache: { bio: null, practice: null, checkin: null },
    _leaderboardInflight: {},
    LEADERBOARD_CACHE_TTL: 5000,
    LEADERBOARD_FETCH_TIMEOUT: 1000,
    _onlineTracker: {},
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key',
    POINTS_DEFAULT: 60,
    getPoints: () => 63.2,
    CustomEvent: function (type, init) { this.type = type; this.detail = init && init.detail; },
    dispatchEvent: () => true,
    addEventListener: () => {},
    fetchCalls: []
  }, overrides || {});
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'sb-gamify.js' });
  return sandbox;
}

function profileChain(points) {
  return {
    from() {
      return {
        select() {
          return {
            eq() {
              return {
                maybeSingle() {
                  return Promise.resolve({ data: { points, user_group: 'member' }, error: null });
                }
              };
            }
          };
        }
      };
    }
  };
}

describe('getCreditSnapshot', () => {
  test('登录态返回云端值，同时保留本机值用于离线说明', async () => {
    const sb = makeSandbox({
      getSupabase: () => profileChain(72.5)
    });
    const snap = await sb.getCreditSnapshot();
    expect(snap.source).toBe('cloud');
    expect(snap.points).toBe(72.5);
    expect(snap.cloudPoints).toBe(72.5);
    expect(snap.localPoints).toBe(63.2);
    expect(snap.level).toBeTruthy();
  });

  test('云端读取失败时回退本机值，不抛错', async () => {
    const sb = makeSandbox({
      getSupabase: () => ({
        from() {
          return {
            select() {
              return {
                eq() {
                  return {
                    maybeSingle() {
                      return Promise.reject(new Error('network'));
                    }
                  };
                }
              };
            }
          };
        }
      })
    });
    const snap = await sb.getCreditSnapshot();
    expect(snap.source).toBe('local');
    expect(snap.points).toBe(63.2);
  });
});

describe('getLeaderboard', () => {
  test('优先调用 get_public_leaderboard，并映射当前用户与等级', async () => {
    const calls = [];
    const sb = makeSandbox({
      getSupabase: () => ({
        rpc(name, args) {
          calls.push({ name, args });
          if (name === 'get_public_leaderboard') {
            return Promise.resolve({
              data: [
                { id: 'u1', username: 'me', display_name: '我', bio_score: 88, total_answered: 120, current_streak: 5, is_me: true, is_anon: false },
                { id: null, username: null, display_name: '同学 #ABCD', bio_score: 70, total_answered: 80, current_streak: 3, is_me: false, is_anon: true }
              ],
              error: null
            });
          }
          return Promise.resolve({ data: null, error: null });
        }
      })
    });

    const rows = await sb.getLeaderboard('bio', 20);
    expect(calls[0].name).toBe('get_public_leaderboard');
    expect(rows.length).toBe(2);
    expect(rows[0].rank).toBe(1);
    expect(rows[0].grade).toBe('A');
    expect(rows[0].is_me).toBe(true);
    expect(rows._myRank).toBe(1);
    expect(rows[1].is_anon).toBe(true);
    expect(rows[1].id).toBeNull();
  });

  test('RPC 未部署时回退 public_profiles，不直读 profiles', async () => {
    const urls = [];
    const sb = makeSandbox({
      getSupabase: () => ({
        rpc() {
          return Promise.resolve({
            data: null,
            error: { code: 'PGRST202', message: 'Could not find the function get_public_leaderboard' }
          });
        }
      }),
      fetch: (url) => {
        urls.push(String(url));
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve([
            { id: 'u2', username: 'other', display_name: '同学', bio_score: 66, total_answered: 50, current_streak: 2 }
          ])
        });
      }
    });

    const rows = await sb.getLeaderboard('bio', 20);
    expect(urls.length).toBeGreaterThan(0);
    expect(urls[0]).toContain('/rest/v1/public_profiles');
    expect(urls[0]).not.toContain('/rest/v1/profiles?');
    expect(rows.length).toBe(1);
    expect(rows[0].bio_score).toBe(66);
  });

  test('查询失败返回带 _error 的空数组，UI 可区分“暂无数据”', async () => {
    const sb = makeSandbox({
      getSupabase: () => ({
        rpc() { return Promise.reject(new Error('boom')); }
      })
    });
    const rows = await sb.getLeaderboard('practice', 20);
    expect(Array.isArray(rows)).toBe(true);
    expect(rows.length).toBe(0);
    expect(rows._error).toContain('boom');
  });
});

describe('adjustUserPoints', () => {
  test('违规扣减映射到服务端 SPAM 动作，而不是直接写 profiles', async () => {
    const calls = [];
    const sb = makeSandbox({
      getSupabase: () => ({
        rpc(name, args) {
          calls.push({ name, args });
          return Promise.resolve({ data: { ok: true, points: 52 }, error: null });
        }
      })
    });

    const res = await sb.adjustUserPoints(-8, '刷屏/垃圾内容', { source: 'community' });
    expect(res.ok).toBe(true);
    expect(calls[0].name).toBe('award_credit');
    expect(calls[0].args.p_action).toBe('SPAM');
  });

  test('自定义支出走 spend_credit（悬赏等）', async () => {
    const calls = [];
    const sb = makeSandbox({
      getSupabase: () => ({
        rpc(name, args) {
          calls.push({ name, args });
          return Promise.resolve({ data: { ok: true, points: 40 }, error: null });
        }
      })
    });

    await sb.adjustUserPoints(-12, '发布问答悬赏消耗信用：测试', { source: 'bounty_create' });
    expect(calls[0].name).toBe('spend_credit');
    expect(calls[0].args.p_amount).toBe(12);
  });

  test('转赠给他人走 transfer_credit', async () => {
    const calls = [];
    const sb = makeSandbox({
      getSupabase: () => ({
        rpc(name, args) {
          calls.push({ name, args });
          return Promise.resolve({ data: { ok: true, points: 30 }, error: null });
        }
      })
    });

    await sb.adjustUserPoints(3, '悬赏回答被采纳', {
      userId: 'u2',
      source: 'bounty_reward'
    });
    expect(calls[0].name).toBe('transfer_credit');
    expect(calls[0].args.p_to_user_id).toBe('u2');
  });
});

describe('getPointsLeaderboard', () => {
  test('映射匿名行与当前用户标记，并透出错误', async () => {
    const sb = makeSandbox({
      getSupabase: () => ({
        rpc() {
          return Promise.resolve({
            data: [
              { id: null, username: null, display_name: '同学 #ABCD', points: 90, is_me: false, is_anon: true },
              { id: 'u1', username: 'me', display_name: '我', points: 60, is_me: true, is_anon: false }
            ],
            error: null
          });
        }
      })
    });

    const rows = await sb.getPointsLeaderboard(50);
    expect(rows.length).toBe(2);
    expect(rows[0].is_anon).toBe(true);
    expect(rows[0].id).toBeNull();
    expect(rows[1].is_me).toBe(true);
    expect(rows[1].level).toBeTruthy();
  });

  test('RPC 失败时返回 _error，而不是假装“暂无排行”', async () => {
    const sb = makeSandbox({
      getSupabase: () => ({
        rpc() { return Promise.reject(new Error('rpc down')); }
      })
    });
    const rows = await sb.getPointsLeaderboard(50);
    expect(rows._error).toContain('rpc down');
  });
});
