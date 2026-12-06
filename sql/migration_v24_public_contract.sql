-- ============================================================
-- TATABOX migration_v24：公开契约补齐 + 信用写入收敛
-- ------------------------------------------------------------
-- 解决的问题：
--   1) 新库按 schema.sql + v2..v23 建完后，public_profiles 仍是 v18 的
--      旧列清单（只有 bio_score/user_group/cr），而前端排行榜需要
--      practice_count / total_answered / total_correct / accuracy /
--      current_streak —— 全新部署必然报“列不存在”，榜单空白。
--   2) profiles.last_checkin 只在历史增量脚本 incremental_update.sql 中
--      补过列，标准迁移链新库缺列 → 连续打卡静默失败。
--   3) daily_checkins 没有 (user_id, checkin_date) 唯一约束，并发/重复
--      提交可产生同一天多条打卡，streak 计算被污染。
--   4) 普通登录用户可以直接 PATCH profiles.points，也可以直接向
--      cr_logs 插入任意正数，再借“记账即重算”触发器刷信用分。
--   5) 排行榜未执行 leader_optout / leader_anon 隐私规则。
--   6) updateBioScore 用本机累计值整行 upsert，跨设备会互相覆盖统计。
--
-- 设计原则（与 v18/v22/v23 保持同一套契约，不做破坏性改名）：
--   * 只新增列 / 视图列 / RPC，不删除既有列，不重命名表；
--   * 客户端写敏感字段一律不生效（BEFORE INSERT OR UPDATE 触发器回滚为旧值），
--     服务端 RPC 通过 bioquest.internal_write 标记放行；
--   * 前端在 RPC 不存在时仍可走旧路径（本文件是“先部署 SQL 再上线前端”的
--     目标契约，旧客户端在迁移后会安全降级而不是崩溃）。
--
-- 幂等：所有语句可重复执行。
-- 执行顺序：schema.sql → migration_tracker.sql → v2 … v23 → 本文件。
-- ============================================================

SET search_path TO public, extensions;

-- ------------------------------------------------------------
-- 0. profiles 契约补齐（列已存在则跳过）
-- ------------------------------------------------------------
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS points NUMERIC(6,2) DEFAULT 60;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS points_updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS cr_base NUMERIC DEFAULT 60;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS cr_cap NUMERIC DEFAULT 200;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS practice_count INTEGER DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS total_answered INTEGER DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS total_correct INTEGER DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS accuracy NUMERIC DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS current_streak INTEGER DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS longest_streak INTEGER DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS last_checkin DATE;

UPDATE public.profiles SET points = 60 WHERE points IS NULL;
UPDATE public.profiles SET cr_base = 60 WHERE cr_base IS NULL;
UPDATE public.profiles SET cr_cap = 200 WHERE cr_cap IS NULL;
UPDATE public.profiles SET practice_count = 0 WHERE practice_count IS NULL;
UPDATE public.profiles SET total_answered = 0 WHERE total_answered IS NULL;
UPDATE public.profiles SET total_correct = 0 WHERE total_correct IS NULL;
UPDATE public.profiles SET accuracy = 0 WHERE accuracy IS NULL;
UPDATE public.profiles SET current_streak = 0 WHERE current_streak IS NULL;
UPDATE public.profiles SET longest_streak = 0 WHERE longest_streak IS NULL;

-- 反馈表兼容：v2 建表含 title/description/contact/url/user_agent，
-- 若历史环境先执行了 incremental_update.sql 的简化表，这里补齐。
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables
             WHERE table_schema = 'public' AND table_name = 'feedbacks') THEN
    ALTER TABLE public.feedbacks ADD COLUMN IF NOT EXISTS title TEXT DEFAULT '';
    ALTER TABLE public.feedbacks ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '';
    ALTER TABLE public.feedbacks ADD COLUMN IF NOT EXISTS contact TEXT DEFAULT '';
    ALTER TABLE public.feedbacks ADD COLUMN IF NOT EXISTS url TEXT DEFAULT '';
    ALTER TABLE public.feedbacks ADD COLUMN IF NOT EXISTS user_agent TEXT DEFAULT '';
  END IF;
END $$;

-- ------------------------------------------------------------
-- 1. 打卡唯一约束（先清重复，再加唯一索引）
-- ------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables
             WHERE table_schema = 'public' AND table_name = 'daily_checkins') THEN
    WITH ranked AS (
      SELECT id,
             row_number() OVER (PARTITION BY user_id, checkin_date ORDER BY id) AS rn
        FROM public.daily_checkins
    )
    DELETE FROM public.daily_checkins d
     USING ranked r
     WHERE d.id = r.id AND r.rn > 1;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables
             WHERE table_schema = 'public' AND table_name = 'daily_checkins') THEN
    CREATE UNIQUE INDEX IF NOT EXISTS uq_daily_checkins_user_date
      ON public.daily_checkins (user_id, checkin_date);
  END IF;
END $$;

-- ------------------------------------------------------------
-- 2. 公开资料视图：补齐排行榜所需列
--    security_invoker=off 让 anon 通过视图读取公开列，不直接开 profiles。
--    仍不暴露 email / user_key / device_id。
-- ------------------------------------------------------------
DROP VIEW IF EXISTS public.public_profiles;
CREATE VIEW public.public_profiles AS
SELECT
  id,
  username,
  display_name,
  avatar_url,
  bio_score,
  practice_count,
  total_answered,
  total_correct,
  accuracy,
  current_streak,
  longest_streak,
  user_group,
  cr,
  points,
  leader_anon,
  leader_optout,
  created_at
FROM public.profiles;

ALTER VIEW public.public_profiles SET (security_invoker = off);
GRANT SELECT ON public.public_profiles TO anon, authenticated, service_role;

-- ------------------------------------------------------------
-- 3. 匿名代号（v12 的 lb_pseudonym/lb_salt 缺失时的自包含兜底）
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.bioquest_lb_label(
  p_user_id UUID,
  p_username TEXT,
  p_display_name TEXT,
  p_anon BOOLEAN
)
RETURNS TEXT AS $$
DECLARE
  v_name TEXT := COALESCE(NULLIF(btrim(p_display_name), ''), NULLIF(btrim(p_username), ''), '同学');
  v_label TEXT;
BEGIN
  IF COALESCE(p_anon, false) = false THEN
    RETURN v_name;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname = 'lb_pseudonym'
                AND pg_get_function_identity_arguments(p.oid) = 'uuid, text') THEN
    BEGIN
      EXECUTE 'SELECT public.lb_pseudonym($1, public.lb_week_key())'
        INTO v_label USING p_user_id;
    EXCEPTION WHEN OTHERS THEN
      -- v12 的盐表缺失/未初始化时退回本地哈希，榜单不能因此整体失败
      v_label := NULL;
    END;
    IF v_label IS NOT NULL THEN RETURN v_label; END IF;
  END IF;
  RETURN '同学 #' || upper(substr(md5(p_user_id::text || '|bioquest'), 1, 4));
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.bioquest_lb_label(UUID, TEXT, TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bioquest_lb_label(UUID, TEXT, TEXT, BOOLEAN) TO anon, authenticated, service_role;

-- ------------------------------------------------------------
-- 4. 统一公开排行榜 RPC（Bio / 练习量 / 签到）
--    规则：排除 leader_optout；匿名用户不返回 id；is_me 仅布尔。
-- ------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_public_leaderboard(TEXT, INT);
CREATE FUNCTION public.get_public_leaderboard(p_metric TEXT DEFAULT 'bio', p_limit INT DEFAULT 20)
RETURNS TABLE(
  id UUID,
  username TEXT,
  display_name TEXT,
  bio_score INTEGER,
  practice_count INTEGER,
  total_answered INTEGER,
  total_correct INTEGER,
  accuracy NUMERIC,
  current_streak INTEGER,
  user_group TEXT,
  points NUMERIC,
  is_me BOOLEAN,
  is_anon BOOLEAN
) AS $$
DECLARE
  v_metric TEXT := lower(COALESCE(NULLIF(btrim(p_metric), ''), 'bio'));
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 200);
BEGIN
  IF v_metric NOT IN ('bio', 'practice', 'checkin') THEN
    v_metric := 'bio';
  END IF;

  RETURN QUERY
  SELECT
    CASE WHEN COALESCE(p.leader_anon, false) THEN NULL::UUID ELSE p.id END,
    CASE WHEN COALESCE(p.leader_anon, false) THEN NULL::TEXT ELSE p.username::TEXT END,
    public.bioquest_lb_label(p.id, p.username::TEXT, p.display_name::TEXT, p.leader_anon)::TEXT,
    COALESCE(p.bio_score, 0)::INTEGER,
    COALESCE(p.practice_count, 0)::INTEGER,
    COALESCE(p.total_answered, 0)::INTEGER,
    COALESCE(p.total_correct, 0)::INTEGER,
    COALESCE(p.accuracy, 0)::NUMERIC,
    COALESCE(p.current_streak, 0)::INTEGER,
    COALESCE(p.user_group, 'member')::TEXT,
    COALESCE(p.points, 60)::NUMERIC,
    (p.id = auth.uid()) AS is_me,
    COALESCE(p.leader_anon, false) AS is_anon
  FROM public.profiles p
  WHERE COALESCE(p.leader_optout, false) = false
    AND p.username IS NOT NULL
    AND (
      (v_metric = 'bio'     AND COALESCE(p.bio_score, 0) > 0) OR
      (v_metric = 'practice' AND COALESCE(p.total_answered, 0) > 0) OR
      (v_metric = 'checkin'  AND COALESCE(p.current_streak, 0) > 0)
    )
  ORDER BY
    CASE WHEN v_metric = 'bio' THEN COALESCE(p.bio_score, 0) END DESC NULLS LAST,
    CASE WHEN v_metric = 'practice' THEN COALESCE(p.total_answered, 0) END DESC NULLS LAST,
    CASE WHEN v_metric = 'checkin' THEN COALESCE(p.current_streak, 0) END DESC NULLS LAST,
    p.created_at ASC NULLS LAST
  LIMIT v_limit;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, extensions;

REVOKE ALL ON FUNCTION public.get_public_leaderboard(TEXT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_leaderboard(TEXT, INT) TO anon, authenticated, service_role;

-- ------------------------------------------------------------
-- 5. 信用排行榜：同样应用隐私规则
--    （返回列比 v18 多 is_me/is_anon/display_name；旧前端忽略多余列）
-- ------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_points_leaderboard(INT);
CREATE FUNCTION public.get_points_leaderboard(p_limit INT DEFAULT 50)
RETURNS TABLE(
  id UUID,
  username TEXT,
  display_name TEXT,
  points NUMERIC,
  user_group TEXT,
  is_me BOOLEAN,
  is_anon BOOLEAN
) AS $$
BEGIN
  RETURN QUERY
  SELECT
    CASE WHEN COALESCE(p.leader_anon, false) THEN NULL::UUID ELSE p.id END,
    CASE WHEN COALESCE(p.leader_anon, false) THEN NULL::TEXT ELSE p.username::TEXT END,
    public.bioquest_lb_label(p.id, p.username::TEXT, p.display_name::TEXT, p.leader_anon)::TEXT,
    COALESCE(p.points, 60)::NUMERIC,
    COALESCE(p.user_group, 'member')::TEXT,
    (p.id = auth.uid()) AS is_me,
    COALESCE(p.leader_anon, false) AS is_anon
  FROM public.profiles p
  WHERE COALESCE(p.leader_optout, false) = false
    AND COALESCE(p.points, 0) > 0
  ORDER BY COALESCE(p.points, 0) DESC NULLS LAST, p.created_at ASC NULLS LAST
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, extensions;

REVOKE ALL ON FUNCTION public.get_points_leaderboard(INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_points_leaderboard(INT) TO anon, authenticated, service_role;

-- ------------------------------------------------------------
-- 6. cr_logs 幂等键（不要求回填历史数据）
-- ------------------------------------------------------------
ALTER TABLE public.cr_logs ADD COLUMN IF NOT EXISTS event_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_cr_logs_event
  ON public.cr_logs (user_id, source, event_key)
  WHERE event_key IS NOT NULL;

-- ------------------------------------------------------------
-- 7. award_credit：唯一可信的“自己给自己加/扣信任”入口
--    * 金额由服务端按 action 决定，客户端不能传任意数值；
--    * event_key 幂等（同一天打卡、同一题、同一订单只会记一次）；
--    * 每日上限防止无限刷分（上限按 action 固定，不随客户端变化）。
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.award_credit(
  p_action TEXT,
  p_event_key TEXT DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_action TEXT := upper(COALESCE(btrim(p_action), ''));
  v_amount NUMERIC;
  v_cap NUMERIC;
  v_reason TEXT;
  v_today_start TIMESTAMPTZ;
  v_today NUMERIC := 0;
  v_points NUMERIC;
  v_inserted INT := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '未登录' USING ERRCODE = '42501';
  END IF;

  v_amount := CASE v_action
    WHEN 'ANSWER_CORRECT' THEN 0.5
    WHEN 'ANSWER_WRONG' THEN 0.1
    WHEN 'DAILY_BILLION_CORRECT' THEN 0.25
    WHEN 'DAILY_BILLION_WRONG' THEN 0.05
    WHEN 'DAILY_LOGIN' THEN 0.3
    WHEN 'DAILY_CHECKIN' THEN 1
    WHEN 'ONLINE_TIME' THEN 0.3
    WHEN 'PRACTICE_MILESTONE' THEN 0.3
    WHEN 'POST' THEN 2
    WHEN 'COMMENT' THEN 0.8
    WHEN 'FEEDBACK' THEN 5
    WHEN 'VALID_REPORT' THEN 3
    WHEN 'SPAM' THEN -8
    WHEN 'BAD_SPEECH' THEN -12
    WHEN 'FALSE_REPORT_SINGLE' THEN -2
    WHEN 'FALSE_REPORT_REPEAT' THEN -4
    ELSE NULL
  END;

  IF v_amount IS NULL THEN
    RAISE EXCEPTION '不支持的信用行为：%', v_action USING ERRCODE = '22023';
  END IF;

  v_cap := CASE v_action
    WHEN 'ANSWER_CORRECT' THEN 10
    WHEN 'ANSWER_WRONG' THEN 3
    -- 每日亿题两个动作共享 5 CR/天 的总上限（下面合并统计）
    WHEN 'DAILY_BILLION_CORRECT' THEN 5
    WHEN 'DAILY_BILLION_WRONG' THEN 5
    WHEN 'DAILY_LOGIN' THEN 1
    WHEN 'DAILY_CHECKIN' THEN 1
    WHEN 'ONLINE_TIME' THEN 12
    WHEN 'PRACTICE_MILESTONE' THEN 3
    WHEN 'POST' THEN 20
    WHEN 'COMMENT' THEN 10
    WHEN 'FEEDBACK' THEN 2
    WHEN 'VALID_REPORT' THEN 3
    ELSE 0
  END;

  v_reason := CASE v_action
    WHEN 'ANSWER_CORRECT' THEN '答对题目'
    WHEN 'ANSWER_WRONG' THEN '答题鼓励'
    WHEN 'DAILY_BILLION_CORRECT' THEN '每日亿题答对'
    WHEN 'DAILY_BILLION_WRONG' THEN '每日亿题鼓励'
    WHEN 'DAILY_LOGIN' THEN '每日启动'
    WHEN 'DAILY_CHECKIN' THEN '每日打卡'
    WHEN 'ONLINE_TIME' THEN '在线时长奖励'
    WHEN 'PRACTICE_MILESTONE' THEN '刷题奖励'
    WHEN 'POST' THEN '发布帖子'
    WHEN 'COMMENT' THEN '发表评论'
    WHEN 'FEEDBACK' THEN '提交反馈'
    WHEN 'VALID_REPORT' THEN '有效举报'
    WHEN 'SPAM' THEN '刷屏/垃圾内容'
    WHEN 'BAD_SPEECH' THEN '不当言论扣减'
    WHEN 'FALSE_REPORT_SINGLE' THEN '异常举报扣减'
    WHEN 'FALSE_REPORT_REPEAT' THEN '多次异常举报扣减'
    ELSE v_action
  END;

  -- 幂等：同 (user, action, event_key) 只记一次
  IF p_event_key IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.cr_logs l
       WHERE l.user_id = v_uid
         AND l.source = lower(v_action)
         AND l.event_key = p_event_key
    ) THEN
      SELECT COALESCE(p.points, 60) INTO v_points FROM public.profiles p WHERE p.id = v_uid;
      RETURN jsonb_build_object('ok', true, 'duplicate', true, 'points', COALESCE(v_points, 60));
    END IF;
  END IF;

  -- 每日上限（仅限制正向收益；扣分不受上限影响）
  IF v_amount > 0 AND v_cap > 0 THEN
    v_today_start := date_trunc('day', now() AT TIME ZONE 'Asia/Shanghai') AT TIME ZONE 'Asia/Shanghai';
    IF v_action IN ('DAILY_BILLION_CORRECT', 'DAILY_BILLION_WRONG') THEN
      -- 每日亿题：答对/答错共享 5 CR/天
      SELECT COALESCE(SUM(l.amount), 0) INTO v_today
        FROM public.cr_logs l
       WHERE l.user_id = v_uid
         AND l.source IN ('daily_billion_correct', 'daily_billion_wrong')
         AND l.amount > 0
         AND l.created_at >= v_today_start;
    ELSE
      SELECT COALESCE(SUM(l.amount), 0) INTO v_today
        FROM public.cr_logs l
       WHERE l.user_id = v_uid
         AND l.source = lower(v_action)
         AND l.amount > 0
         AND l.created_at >= v_today_start;
    END IF;
    IF v_today + v_amount > v_cap + 0.0001 THEN
      SELECT COALESCE(p.points, 60) INTO v_points FROM public.profiles p WHERE p.id = v_uid;
      RETURN jsonb_build_object('ok', true, 'capped', true, 'points', COALESCE(v_points, 60));
    END IF;
  END IF;

  -- 放行本事务内由触发器回写 profiles.points（客户端无法设置该 GUC）
  PERFORM set_config('bioquest.internal_write', '1', true);

  INSERT INTO public.cr_logs (user_id, amount, reason, source, event_key)
  VALUES (v_uid, v_amount, v_reason, lower(v_action), p_event_key)
  ON CONFLICT (user_id, source, event_key) WHERE event_key IS NOT NULL
  DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  SELECT COALESCE(p.points, 60) INTO v_points FROM public.profiles p WHERE p.id = v_uid;

  RETURN jsonb_build_object(
    'ok', true,
    'duplicate', v_inserted = 0,
    'capped', false,
    'amount', v_amount,
    'points', COALESCE(v_points, 60)
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions;

REVOKE ALL ON FUNCTION public.award_credit(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.award_credit(TEXT, TEXT) TO authenticated, service_role;

-- ------------------------------------------------------------
-- 8. admin_adjust_credit：管理员手工调整（含申诉恢复）
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_adjust_credit(
  p_user_id UUID,
  p_amount NUMERIC,
  p_reason TEXT,
  p_event_key TEXT DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
  v_amount NUMERIC := ROUND(COALESCE(p_amount, 0)::NUMERIC, 2);
  v_reason TEXT := btrim(COALESCE(p_reason, ''));
  v_points NUMERIC;
BEGIN
  IF NOT public.bioquest_is_admin() THEN
    RAISE EXCEPTION '无权限' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION '缺少用户 ID' USING ERRCODE = '22023';
  END IF;
  IF v_amount = 0 OR abs(v_amount) > 50 THEN
    RAISE EXCEPTION '单次调整必须在 -50 到 50 之间且不能为 0' USING ERRCODE = '22023';
  END IF;
  IF v_reason = '' OR length(v_reason) > 200 THEN
    RAISE EXCEPTION '调整原因不能为空且不超过 200 字' USING ERRCODE = '22023';
  END IF;

  IF p_event_key IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.cr_logs l
     WHERE l.user_id = p_user_id
       AND l.source = 'admin'
       AND l.event_key = p_event_key
  ) THEN
    SELECT COALESCE(p.points, 60) INTO v_points FROM public.profiles p WHERE p.id = p_user_id;
    RETURN jsonb_build_object('ok', true, 'duplicate', true, 'points', COALESCE(v_points, 60));
  END IF;

  PERFORM set_config('bioquest.internal_write', '1', true);

  INSERT INTO public.cr_logs (user_id, amount, reason, source, event_key)
  VALUES (p_user_id, v_amount, v_reason, 'admin', p_event_key)
  ON CONFLICT (user_id, source, event_key) WHERE event_key IS NOT NULL
  DO NOTHING;

  SELECT COALESCE(p.points, 60) INTO v_points FROM public.profiles p WHERE p.id = p_user_id;
  RETURN jsonb_build_object('ok', true, 'duplicate', false, 'points', COALESCE(v_points, 60));
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions;

REVOKE ALL ON FUNCTION public.admin_adjust_credit(UUID, NUMERIC, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_adjust_credit(UUID, NUMERIC, TEXT, TEXT) TO authenticated, service_role;

-- ------------------------------------------------------------
-- 8.1 spend_credit / transfer_credit：悬赏等“信用转移”场景
--     金额由调用方指定，但服务端校验余额、上限与幂等键。
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.spend_credit(
  p_amount NUMERIC,
  p_reason TEXT,
  p_event_key TEXT DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_amount NUMERIC := ROUND(COALESCE(p_amount, 0)::NUMERIC, 2);
  v_reason TEXT := btrim(COALESCE(p_reason, '信用支出'));
  v_points NUMERIC;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '未登录' USING ERRCODE = '42501';
  END IF;
  IF v_amount <= 0 OR v_amount > 200 THEN
    RAISE EXCEPTION '支出金额必须在 0 到 200 之间' USING ERRCODE = '22023';
  END IF;
  IF length(v_reason) > 200 THEN v_reason := left(v_reason, 200); END IF;

  IF p_event_key IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.cr_logs l
     WHERE l.user_id = v_uid AND l.source = 'spend' AND l.event_key = p_event_key
  ) THEN
    SELECT COALESCE(p.points, 60) INTO v_points FROM public.profiles p WHERE p.id = v_uid;
    RETURN jsonb_build_object('ok', true, 'duplicate', true, 'points', COALESCE(v_points, 60));
  END IF;

  SELECT COALESCE(p.points, 60) INTO v_points FROM public.profiles p WHERE p.id = v_uid;
  IF COALESCE(v_points, 0) + 0.0001 < v_amount THEN
    RAISE EXCEPTION '信用不足' USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('bioquest.internal_write', '1', true);
  INSERT INTO public.cr_logs (user_id, amount, reason, source, event_key)
  VALUES (v_uid, -v_amount, v_reason, 'spend', p_event_key)
  ON CONFLICT (user_id, source, event_key) WHERE event_key IS NOT NULL
  DO NOTHING;

  SELECT COALESCE(p.points, 60) INTO v_points FROM public.profiles p WHERE p.id = v_uid;
  RETURN jsonb_build_object('ok', true, 'duplicate', false, 'points', COALESCE(v_points, 60));
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions;

REVOKE ALL ON FUNCTION public.spend_credit(NUMERIC, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.spend_credit(NUMERIC, TEXT, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.transfer_credit(
  p_to_user_id UUID,
  p_amount NUMERIC,
  p_reason TEXT,
  p_event_key TEXT DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_amount NUMERIC := ROUND(COALESCE(p_amount, 0)::NUMERIC, 2);
  v_reason TEXT := btrim(COALESCE(p_reason, '信用转移'));
  v_points NUMERIC;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '未登录' USING ERRCODE = '42501';
  END IF;
  IF p_to_user_id IS NULL OR p_to_user_id = v_uid THEN
    RAISE EXCEPTION '转赠对象无效' USING ERRCODE = '22023';
  END IF;
  IF v_amount <= 0 OR v_amount > 200 THEN
    RAISE EXCEPTION '转移金额必须在 0 到 200 之间' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_to_user_id) THEN
    RAISE EXCEPTION '接收用户不存在' USING ERRCODE = '22023';
  END IF;

  IF p_event_key IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.cr_logs l
     WHERE l.user_id = v_uid AND l.source = 'transfer_out' AND l.event_key = p_event_key
  ) THEN
    SELECT COALESCE(p.points, 60) INTO v_points FROM public.profiles p WHERE p.id = v_uid;
    RETURN jsonb_build_object('ok', true, 'duplicate', true, 'points', COALESCE(v_points, 60));
  END IF;

  SELECT COALESCE(p.points, 60) INTO v_points FROM public.profiles p WHERE p.id = v_uid;
  IF COALESCE(v_points, 0) + 0.0001 < v_amount THEN
    RAISE EXCEPTION '信用不足' USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('bioquest.internal_write', '1', true);
  INSERT INTO public.cr_logs (user_id, amount, reason, source, event_key)
  VALUES (v_uid, -v_amount, v_reason, 'transfer_out', p_event_key)
  ON CONFLICT (user_id, source, event_key) WHERE event_key IS NOT NULL
  DO NOTHING;
  INSERT INTO public.cr_logs (user_id, amount, reason, source, event_key)
  VALUES (p_to_user_id, v_amount, v_reason, 'transfer_in',
          CASE WHEN p_event_key IS NULL THEN NULL ELSE p_event_key || ':in' END)
  ON CONFLICT (user_id, source, event_key) WHERE event_key IS NOT NULL
  DO NOTHING;

  SELECT COALESCE(p.points, 60) INTO v_points FROM public.profiles p WHERE p.id = v_uid;
  RETURN jsonb_build_object('ok', true, 'duplicate', false, 'points', COALESCE(v_points, 60));
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions;

REVOKE ALL ON FUNCTION public.transfer_credit(UUID, NUMERIC, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transfer_credit(UUID, NUMERIC, TEXT, TEXT) TO authenticated, service_role;

-- ------------------------------------------------------------
-- 8.2 我的公开排名（不泄露他人身份；只返回名次）
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_public_rank(p_metric TEXT DEFAULT 'bio')
RETURNS INTEGER AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_metric TEXT := lower(COALESCE(NULLIF(btrim(p_metric), ''), 'bio'));
  v_value NUMERIC := 0;
  v_rank INT;
BEGIN
  IF v_uid IS NULL THEN RETURN NULL; END IF;
  IF v_metric NOT IN ('bio', 'practice', 'checkin') THEN v_metric := 'bio'; END IF;

  -- 已退出榜单的用户不再计算/展示“我的排名”
  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = v_uid AND p.leader_optout = true) THEN
    RETURN NULL;
  END IF;

  SELECT CASE
           WHEN v_metric = 'practice' THEN COALESCE(p.total_answered, 0)
           WHEN v_metric = 'checkin'  THEN COALESCE(p.current_streak, 0)
           ELSE COALESCE(p.bio_score, 0)
         END
    INTO v_value
    FROM public.profiles p WHERE p.id = v_uid;

  IF COALESCE(v_value, 0) <= 0 THEN RETURN NULL; END IF;

  SELECT count(*) + 1 INTO v_rank
    FROM public.profiles p
   WHERE COALESCE(p.leader_optout, false) = false
     AND p.username IS NOT NULL
     AND CASE
           WHEN v_metric = 'practice' THEN COALESCE(p.total_answered, 0)
           WHEN v_metric = 'checkin'  THEN COALESCE(p.current_streak, 0)
           ELSE COALESCE(p.bio_score, 0)
         END > v_value;

  RETURN v_rank;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, extensions;

REVOKE ALL ON FUNCTION public.get_my_public_rank(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_public_rank(TEXT) TO authenticated, service_role;

-- ------------------------------------------------------------
-- 9. sync_practice_stats：跨设备统计只增不减，客户端不能直接改列
-- ------------------------------------------------------------
DROP FUNCTION IF EXISTS public.sync_practice_stats(NUMERIC, INTEGER, INTEGER, INTEGER, NUMERIC);
CREATE OR REPLACE FUNCTION public.sync_practice_stats(
  p_bio_score NUMERIC DEFAULT NULL,
  p_practice_count INTEGER DEFAULT NULL,
  p_total_answered INTEGER DEFAULT NULL,
  p_total_correct INTEGER DEFAULT NULL,
  p_accuracy NUMERIC DEFAULT NULL,
  p_user_id UUID DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_target UUID := COALESCE(p_user_id, auth.uid());
  v_admin_override BOOLEAN := false;
  v_bio NUMERIC := CASE WHEN p_bio_score IS NULL THEN NULL
                        ELSE LEAST(GREATEST(p_bio_score, 0), 100) END;
  v_practice INT := CASE WHEN p_practice_count IS NULL THEN NULL
                         ELSE LEAST(GREATEST(p_practice_count, 0), 1000000) END;
  v_answered INT := CASE WHEN p_total_answered IS NULL THEN NULL
                         ELSE LEAST(GREATEST(p_total_answered, 0), 1000000) END;
  v_correct INT := CASE WHEN p_total_correct IS NULL THEN NULL
                        ELSE LEAST(GREATEST(p_total_correct, 0), 1000000) END;
  v_accuracy NUMERIC;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '未登录' USING ERRCODE = '42501';
  END IF;
  IF v_target <> v_uid THEN
    IF NOT public.bioquest_is_admin() THEN
      RAISE EXCEPTION '无权限' USING ERRCODE = '42501';
    END IF;
    v_admin_override := true;
  END IF;
  IF v_correct IS NOT NULL AND v_answered IS NOT NULL AND v_correct > v_answered THEN
    v_correct := v_answered;
  END IF;

  PERFORM set_config('bioquest.internal_write', '1', true);

  UPDATE public.profiles p
     SET bio_score = CASE
           WHEN v_admin_override THEN COALESCE(v_bio, p.bio_score, 0)
           WHEN v_bio IS NULL THEN p.bio_score
           ELSE GREATEST(COALESCE(p.bio_score, 0), v_bio) END,
         practice_count = CASE
           WHEN v_admin_override THEN COALESCE(v_practice, p.practice_count, 0)
           WHEN v_practice IS NULL THEN p.practice_count
           ELSE GREATEST(COALESCE(p.practice_count, 0), v_practice) END,
         total_answered = CASE
           WHEN v_admin_override THEN COALESCE(v_answered, p.total_answered, 0)
           WHEN v_answered IS NULL THEN p.total_answered
           ELSE GREATEST(COALESCE(p.total_answered, 0), v_answered) END,
         total_correct = CASE
           WHEN v_admin_override THEN COALESCE(v_correct, p.total_correct, 0)
           WHEN v_correct IS NULL THEN p.total_correct
           ELSE GREATEST(COALESCE(p.total_correct, 0), v_correct) END,
         accuracy = CASE
           WHEN v_admin_override THEN COALESCE(v_accuracy, p.accuracy, 0)
           WHEN GREATEST(COALESCE(p.total_answered, 0), COALESCE(v_answered, 0)) > 0 THEN
             ROUND(
               GREATEST(COALESCE(p.total_correct, 0), COALESCE(v_correct, 0))::NUMERIC * 100
               / GREATEST(COALESCE(p.total_answered, 0), COALESCE(v_answered, 0)),
               2)
           ELSE COALESCE(v_accuracy, p.accuracy, 0)
         END,
         updated_at = now()
   WHERE p.id = v_target;

  SELECT COALESCE(p.bio_score, 0), COALESCE(p.total_answered, 0),
         COALESCE(p.total_correct, 0), COALESCE(p.accuracy, 0)
    INTO v_bio, v_answered, v_correct, v_accuracy
    FROM public.profiles p WHERE p.id = v_target;

  RETURN jsonb_build_object(
    'ok', true,
    'bio_score', v_bio,
    'total_answered', v_answered,
    'total_correct', v_correct,
    'accuracy', v_accuracy
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions;

REVOKE ALL ON FUNCTION public.sync_practice_stats(NUMERIC, INTEGER, INTEGER, INTEGER, NUMERIC, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sync_practice_stats(NUMERIC, INTEGER, INTEGER, INTEGER, NUMERIC, UUID) TO authenticated, service_role;

-- ------------------------------------------------------------
-- 10. record_checkin：打卡 + streak + 信用一次完成（幂等）
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_checkin()
RETURNS JSONB AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_today DATE := (now() AT TIME ZONE 'Asia/Shanghai')::DATE;
  v_yesterday DATE := v_today - 1;
  v_streak INT := 1;
  v_prev INT := 0;
  v_existing INT := 0;
  v_inserted INT := 0;
  v_longest INT := 1;
  v_points NUMERIC;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '未登录' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(c.streak_count, 0) INTO v_existing
    FROM public.daily_checkins c
   WHERE c.user_id = v_uid AND c.checkin_date = v_today
   LIMIT 1;

  IF COALESCE(v_existing, 0) > 0 THEN
    SELECT COALESCE(p.points, 60) INTO v_points FROM public.profiles p WHERE p.id = v_uid;
    RETURN jsonb_build_object('ok', true, 'already', true, 'date', v_today,
                              'streak', v_existing, 'points', COALESCE(v_points, 60));
  END IF;

  SELECT COALESCE(c.streak_count, 0) INTO v_prev
    FROM public.daily_checkins c
   WHERE c.user_id = v_uid AND c.checkin_date = v_yesterday
   LIMIT 1;

  v_streak := COALESCE(v_prev, 0) + 1;

  INSERT INTO public.daily_checkins (user_id, checkin_date, streak_count)
  VALUES (v_uid, v_today, v_streak)
  ON CONFLICT (user_id, checkin_date) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted = 0 THEN
    SELECT COALESCE(c.streak_count, v_streak) INTO v_streak
      FROM public.daily_checkins c
     WHERE c.user_id = v_uid AND c.checkin_date = v_today
     LIMIT 1;
  END IF;

  PERFORM set_config('bioquest.internal_write', '1', true);

  SELECT GREATEST(COALESCE(p.longest_streak, 0), v_streak) INTO v_longest
    FROM public.profiles p WHERE p.id = v_uid;

  UPDATE public.profiles p
     SET current_streak = v_streak,
         longest_streak = COALESCE(v_longest, v_streak),
         last_checkin = v_today
   WHERE p.id = v_uid;

  BEGIN
    PERFORM public.award_credit('DAILY_CHECKIN', 'checkin:' || v_today::TEXT);
  EXCEPTION WHEN OTHERS THEN
    -- 信用发放失败不应让打卡本身回滚
    NULL;
  END;

  SELECT COALESCE(p.points, 60) INTO v_points FROM public.profiles p WHERE p.id = v_uid;

  RETURN jsonb_build_object('ok', true, 'already', v_inserted = 0, 'date', v_today,
                            'streak', v_streak, 'points', COALESCE(v_points, 60));
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions;

REVOKE ALL ON FUNCTION public.record_checkin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_checkin() TO authenticated, service_role;

-- ------------------------------------------------------------
-- 10.1 记账触发器补内部写标记
--      v23 的 recompute_points_v2_on_log 会回写 profiles.points；
--      v24 的列保护会拦截非内部写，因此这里补上标记，
--      保证任意服务端来源的 cr_logs（含 feedbacks 触发器）都能正确重算。
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.recompute_points_v2_on_log()
RETURNS trigger AS $$
BEGIN
  PERFORM set_config('bioquest.internal_write', '1', true);
  UPDATE public.profiles
     SET points = public.apply_points_v2(NEW.user_id),
         points_updated_at = now()
   WHERE id = NEW.user_id
     AND COALESCE(user_group, 'member') <> 'admin';
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS on_cr_log_v2 ON public.cr_logs;
DROP TRIGGER IF EXISTS on_cr_log_points_v2 ON public.cr_logs;
CREATE TRIGGER on_cr_log_points_v2
    AFTER INSERT ON public.cr_logs
    FOR EACH ROW
    EXECUTE FUNCTION public.recompute_points_v2_on_log();

-- ------------------------------------------------------------
-- 11. 敏感列保护：客户端直接 UPDATE/INSERT 一律回滚为旧值
--     RPC 通过 set_config('bioquest.internal_write','1',true) 放行
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.profile_protect_sensitive()
RETURNS trigger AS $$
DECLARE
  v_role TEXT := COALESCE(current_setting('role', true), '');
  v_internal TEXT := COALESCE(current_setting('bioquest.internal_write', true), '');
BEGIN
  IF v_role IN ('service_role', 'supabase_admin', 'supabase_auth_admin', 'postgres')
     OR v_internal = '1' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- 自助补建档案时不允许携带任何战绩/信用
    NEW.points := 60;
    NEW.points_updated_at := now();
    NEW.cr_base := 60;
    NEW.cr_cap := 200;
    NEW.bio_score := 0;
    NEW.practice_count := 0;
    NEW.total_answered := 0;
    NEW.total_correct := 0;
    NEW.accuracy := 0;
    NEW.current_streak := 0;
    NEW.longest_streak := 0;
    NEW.last_checkin := NULL;
    NEW.cr := 0;
    RETURN NEW;
  END IF;

  -- 客户端不得修改 email / user_key / 主键 / 创建时间
  NEW.email := OLD.email;
  NEW.user_key := OLD.user_key;
  NEW.id := OLD.id;
  NEW.created_at := OLD.created_at;

  -- 战绩与信用只能由服务端 RPC 写入
  NEW.points := OLD.points;
  NEW.points_updated_at := OLD.points_updated_at;
  NEW.cr := OLD.cr;
  NEW.cr_base := OLD.cr_base;
  NEW.cr_cap := OLD.cr_cap;
  NEW.bio_score := OLD.bio_score;
  NEW.practice_count := OLD.practice_count;
  NEW.total_answered := OLD.total_answered;
  NEW.total_correct := OLD.total_correct;
  NEW.accuracy := OLD.accuracy;
  NEW.current_streak := OLD.current_streak;
  NEW.longest_streak := OLD.longest_streak;
  NEW.last_checkin := OLD.last_checkin;

  -- user_group 仅保留一个低风险自升级：member/guest → verified（邮箱验证流程）。
  IF NEW.user_group IS DISTINCT FROM OLD.user_group THEN
    IF NOT (COALESCE(OLD.user_group, 'member') IN ('member', 'guest')
            AND NEW.user_group = 'verified') THEN
      NEW.user_group := OLD.user_group;
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS profile_protect ON public.profiles;
DROP TRIGGER IF EXISTS profile_protect_sensitive_trigger ON public.profiles;
CREATE TRIGGER profile_protect
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profile_protect_sensitive();

-- cr_logs 只允许服务端写入：先回收表级 INSERT，再删除客户端 INSERT 策略。
REVOKE INSERT, UPDATE, DELETE ON public.cr_logs FROM anon, authenticated, PUBLIC;
GRANT ALL ON public.cr_logs TO service_role;
GRANT SELECT ON public.cr_logs TO authenticated, service_role;

DROP POLICY IF EXISTS cr_logs_insert ON public.cr_logs;
DROP POLICY IF EXISTS cr_logs_insert_own ON public.cr_logs;
DROP POLICY IF EXISTS cr_logs_update_own ON public.cr_logs;
DROP POLICY IF EXISTS cr_logs_delete_own ON public.cr_logs;

-- ------------------------------------------------------------
-- 12. 迁移记录
-- ------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'migration_record'
  ) THEN
    PERFORM public.migration_record(
      'migration_v24',
      '公开契约补齐：public_profiles 排行榜列、last_checkin、打卡唯一索引；信用 RPC（award/admin/sync_stats/record_checkin）与敏感列保护；榜单隐私'
    );
  END IF;
END $$;

-- ------------------------------------------------------------
-- 13. 自检（取消注释后在 SQL Editor 执行）
-- ------------------------------------------------------------
-- 13.1 公开视图列清单
-- SELECT column_name FROM information_schema.columns
--  WHERE table_schema='public' AND table_name='public_profiles' ORDER BY ordinal_position;
-- 13.2 排行榜（匿名可调用）
-- SELECT * FROM public.get_public_leaderboard('bio', 20);
-- 13.3 打卡唯一索引
-- SELECT indexname FROM pg_indexes
--  WHERE schemaname='public' AND tablename='daily_checkins';
-- 13.4 普通用户直写 points 应被触发器回滚（在客户端 JWT 环境测试）
-- UPDATE public.profiles SET points = 999 WHERE id = auth.uid();
-- SELECT points FROM public.profiles WHERE id = auth.uid();  -- 期望仍为原值
