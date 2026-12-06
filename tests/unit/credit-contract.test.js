/**
 * 信用 / 排行榜契约回归
 * -------------------------------------------------
 * 锁定：
 *   1) 排行榜不再直读被 RLS 封锁的 profiles，改走公开 RPC / public_profiles；
 *   2) 信用写入走服务端 RPC，前端不再 max-merge 本地值；
 *   3) 行为→动作映射与服务端定价一致；
 *   4) v24 迁移包含公开视图列、打卡唯一索引与信用 RPC；
 *   5) 练习结算全局函数不再与旧 REST 版同名。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

function extractFunction(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start < 0) throw new Error('未找到函数 ' + name);
  let i = src.indexOf('{', start);
  let depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) break;
    }
  }
  return src.slice(start, i + 1);
}

describe('排行榜数据源', () => {
  const src = read('js/core/sb-gamify.js');

  test('getLeaderboard 走公开 RPC / public_profiles，不再直读 profiles', () => {
    expect(src).toContain("sb.rpc('get_public_leaderboard'");
    expect(src).toContain('/rest/v1/public_profiles');
    expect(src).not.toContain('/rest/v1/profiles?');
  });

  test('查询失败通过 _error 暴露，不再静默返回空数组', () => {
    expect(src).toContain('errArr._error');
    expect(src).toContain("if (typeof getSupabase !== 'function')");
  });

  test('信用榜应用匿名/退出榜单字段', () => {
    expect(src).toContain('is_anon');
    expect(src).toContain('leader_anon');
    expect(src).toContain("getPointsLeaderboard");
  });
});

describe('信用口径统一', () => {
  test('sb-gamify 提供统一快照与云端回退', () => {
    const src = read('js/core/sb-gamify.js');
    expect(src).toContain('function getCreditSnapshot');
    expect(src).toContain("source: 'cloud'");
    expect(src).toContain("source: 'local'");
    expect(src).toContain('window.getCreditSnapshot = getCreditSnapshot;');
  });

  test('本地信用不再 max-merge 到云端', () => {
    const src = read('js/core/sb-gamify.js');
    const sync = extractFunction(src, 'syncPointsToCloud');
    expect(sync).not.toContain('.update(');
    expect(sync).toContain('skipped: true');

    const points = read('js/pages/user-points.js');
    expect(points).not.toContain('syncPointsToCloud(getPoints())');
    expect(points).toContain('function _sendCreditToServer');
  });

  test('信用中心与「我的」徽标同源', () => {
    const ui = read('js/engagement/points-ui.js');
    expect(ui).toContain('getCreditSnapshot');
    expect(ui).toContain('云端流水');
    expect(ui).not.toContain('return (typeof root.getPoints === \'function\') ? root.getPoints() : 100');

    const badge = read('js/pages/user-page.js');
    expect(badge).toContain('getCreditSnapshot');
    expect(badge).toContain('href="#/credit"');
  });

  test('信用写入使用 award/admin/spend/transfer RPC', () => {
    const src = read('js/core/sb-gamify.js');
    expect(src).toContain("sb.rpc('award_credit'");
    expect(src).toContain("sb.rpc('admin_adjust_credit'");
    expect(src).toContain("sb.rpc('spend_credit'");
    expect(src).toContain("sb.rpc('transfer_credit'");
  });
});

describe('行为 → 服务端动作映射', () => {
  const src = read('js/core/sb-gamify.js');
  const mapFn = new Function('return ' + extractFunction(src, '_creditActionFrom'))();

  test('正向行为', () => {
    expect(mapFn(0.5, '答对题目', {})).toBe('ANSWER_CORRECT');
    expect(mapFn(0.1, '答题鼓励', {})).toBe('ANSWER_WRONG');
    expect(mapFn(0.3, '每日启动', {})).toBe('DAILY_LOGIN');
    expect(mapFn(1, '每日打卡', {})).toBe('DAILY_CHECKIN');
    expect(mapFn(2, '发布帖子', {})).toBe('POST');
    expect(mapFn(0.8, '发表评论', {})).toBe('COMMENT');
    expect(mapFn(3, '悬赏回答被采纳', { source: 'bounty_bonus' })).toBe('VALID_REPORT');
    expect(mapFn(0.3, '完成错题复习', { source: 'review' })).toBe('PRACTICE_MILESTONE');
  });

  test('违规行为', () => {
    expect(mapFn(-8, '刷屏/垃圾内容', {})).toBe('SPAM');
    expect(mapFn(-12, '不当言论扣减', {})).toBe('BAD_SPEECH');
    expect(mapFn(-2, '异常举报扣减', {})).toBe('FALSE_REPORT_SINGLE');
    expect(mapFn(-4, '多次异常举报扣减', {})).toBe('FALSE_REPORT_REPEAT');
  });

  test('未知动作返回空串（交由 spend / admin 分支处理）', () => {
    expect(mapFn(9, '任意自定义调整', {})).toBe('');
    expect(mapFn(9, '任意自定义调整', { actionKey: 'POST' })).toBe('POST');
  });
});

describe('migration_v24 契约', () => {
  const sql = read('sql/migration_v24_public_contract.sql');

  test('公开视图补齐排行榜列', () => {
    ['practice_count', 'total_answered', 'total_correct', 'accuracy',
      'current_streak', 'longest_streak', 'last_checkin'].forEach((col) => {
      expect(sql).toContain(col);
    });
  });

  test('打卡唯一索引与隐私规则', () => {
    expect(sql).toContain('uq_daily_checkins_user_date');
    expect(sql).toContain('leader_optout');
    expect(sql).toContain('leader_anon');
  });

  test('信用 RPC 与客户端写入拦截', () => {
    ['award_credit', 'admin_adjust_credit', 'spend_credit', 'transfer_credit',
      'sync_practice_stats', 'record_checkin'].forEach((fn) => {
      expect(sql).toContain('FUNCTION public.' + fn);
    });
    expect(sql).toContain('REVOKE INSERT, UPDATE, DELETE ON public.cr_logs');
    expect(sql).toContain('bioquest.internal_write');
    expect(sql).toContain("migration_record(\n      'migration_v24'");
  });
});

describe('练习结算函数不再重名', () => {
  test('supabase.js 只导出 Legacy，不覆盖 practice-session 的结算入口', () => {
    const legacy = read('js/core/supabase.js');
    expect(legacy).toContain('function savePracticeRecordLegacy(rec)');
    expect(legacy).toContain('window.savePracticeRecordLegacy = savePracticeRecordLegacy;');
    expect(legacy).not.toContain('window.savePracticeRecord =');
  });

  test('练习结算具备幂等保护与失败提示', () => {
    const src = read('js/pages/practice-session.js');
    expect(src).toContain('PracticeState._finished');
    expect(src).toContain('练习记录保存失败');
  });
});
