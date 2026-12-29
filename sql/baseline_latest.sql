-- ============================================================
-- TATABOX — sql/baseline_latest.sql（自动生成，请勿手工编辑）
-- 生成：node scripts/build-baseline-sql.js
-- 校验：node scripts/build-baseline-sql.js --check && node scripts/verify-baseline-sql.js
-- 用途：全新 Supabase 环境在 SQL Editor 中一次性执行本文件即可得到最新完整 schema；
--       已有数据的旧环境请继续按版本执行 sql/migration_v*.sql 升级，不要用本文件覆盖。
-- 合并顺序（确定性）：
--   01. sql/migration_tracker.sql
--   02. sql/schema.sql
--   03. sql/schema_safe.sql
--   04. sql/storage_policies.sql
--   05. sql/question_images_storage.sql
--   06. sql/wiki_entries.sql
--   07. sql/migration_v2.sql
--   08. sql/migration_v3_security.sql
--   09. sql/incremental_update.sql
--   10. sql/migration_v4_password_reset.sql
--   11. sql/migration_v5_reports.sql
--   12. sql/migration_v6_class_memberships.sql
--   13. sql/migration_v6_security_hardening.sql
--   14. sql/migration_v7_points.sql
--   15. sql/migration_v8_user_progress.sql
--   16. sql/migration_v9_credit_v2.sql
--   17. sql/migration_v10_daily_bank.sql
--   18. sql/migration_v11_admin_auth.sql
--   19. sql/migration_v12_leaderboard_privacy.sql
--   20. sql/migration_v13_question_feedbacks_admin.sql
--   21. sql/migration_v14_admin_hardening.sql
--   22. sql/migration_v15_admin_totp.sql
--   23. sql/migration_v16_login_contract.sql
--   24. sql/migration_v17_review_cards_options.sql
--   25. sql/migration_v18_profiles_lockdown.sql
--   26. sql/migration_v19_login_rpc_hardening.sql
--   27. sql/migration_v20_admin_user_ops.sql
--   28. sql/migration_v21_account_self_delete.sql
--   29. sql/migration_v22_profiles_policy_cleanup.sql
--   30. sql/migration_v23_points_v2_recompute.sql
--   31. sql/migration_v24_public_contract.sql
--   32. sql/migration_v25_community.sql
-- 幂等：源文件保持原有幂等写法（IF NOT EXISTS / OR REPLACE / DO 块守卫）；
--       末尾补记历史迁移版本并调用 migration_record('baseline_latest', ...)。
-- ============================================================

-- ============================================================
-- >>> SOURCE: sql/migration_tracker.sql
-- ============================================================

-- ============================================================
-- TATABOX — Migration Tracker（迁移版本追踪）
-- GitHub Issue #143：保证 SQL migration 幂等，避免重复执行报错
--
-- 用途：
--   1) 建表 migration_log 记录「每个已成功应用的迁移版本」；
--   2) 提供幂等的记录函数 migration_record(version, description)，
--      同一 version 只记录一次，重复调用不报错、不产生重复行；
--   3) 结合 DO ... $$ ... $$ + IF NOT EXISTS 方式实现整体幂等。
-- ============================================================

-- 幂等创建版本追踪表：重复执行 CREATE 不报错（IF NOT EXISTS 保证）
CREATE TABLE IF NOT EXISTS migration_log (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  description TEXT
);

-- Issue #100：迁移追踪表同样启用 RLS（仅 service_role/owner 可读写，
-- anon 无策略 → 默认拒绝），保持"所有 public 表全量受保护"的审计一致性。
ALTER TABLE public.migration_log ENABLE ROW LEVEL SECURITY;

-- 幂等记录函数：同一 version 只记录一次
-- 用法：SELECT public.migration_record('migration_v2', '补齐列、建表、种子数据');
CREATE OR REPLACE FUNCTION public.migration_record(
  p_version TEXT,
  p_description TEXT DEFAULT ''
)
RETURNS void AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.migration_log WHERE version = p_version) THEN
    INSERT INTO public.migration_log (version, description)
    VALUES (p_version, p_description);
  ELSE
    RAISE NOTICE 'migration % 已记录，跳过', p_version;
  END IF;
END;
$$ LANGUAGE plpgsql;

-- 备用幂等插入方式（等价，适合不建函数、仅需记录的场景）：
-- INSERT INTO migration_log (version, description)
-- SELECT 'migration_v2', '补齐列、建表、种子数据'
-- WHERE NOT EXISTS (SELECT 1 FROM migration_log WHERE version = 'migration_v2');

-- 查询当前已应用的最高迁移版本：
-- SELECT COALESCE(MAX(version), '0') AS current_version FROM migration_log;

-- ──────────────────────────────────────────────────────────
-- Data API 授权（2026-10-30 起新建表必须显式 GRANT，否则 Data API 401）：本文件授权块，幂等可重跑。
-- 模板取自 Supabase 官方邮件：anon 只读 / authenticated+service_role 读写；
-- 行级隔离由 RLS 策略负责，GRANT 只解决 Data API 可达性。
-- ──────────────────────────────────────────────────────────
GRANT SELECT ON public.migration_log TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.migration_log TO authenticated, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

-- ============================================================
-- >>> SOURCE: sql/schema.sql
-- ============================================================

-- ============================================================
-- TATABOX — Supabase 数据库 Schema (前端直连版)
-- 在 Supabase SQL Editor 中运行此文件以初始化数据库
-- ============================================================
-- [幂等改造] Issue #143
-- 已确认本文件幂等：CREATE TABLE/EXTENSION/INDEX 均带 IF NOT EXISTS、
-- CREATE OR REPLACE FUNCTION、DROP TRIGGER IF EXISTS + CREATE TRIGGER，
-- RLS 策略经 bioquest_create_policy() 存在性判断后再创建。
-- 文件较大且已幂等，保持原样不改动，以免引入回归。
-- ============================================================

-- 启用 UUID 扩展
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================================
-- 用户档案表 (关联 Supabase Auth)
-- ============================================================
CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username TEXT UNIQUE,
  display_name TEXT DEFAULT 'TATABOX User',
  avatar_url TEXT,
  bio_score INTEGER DEFAULT 0,
  practice_count INTEGER DEFAULT 0,
  total_answered INTEGER DEFAULT 0,
  total_correct INTEGER DEFAULT 0,
  accuracy DECIMAL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- 自动创建 profile 触发器（使用 SECURITY DEFINER 绕过 RLS）
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
BEGIN
  INSERT INTO public.profiles (id, username, display_name)
  VALUES (
    NEW.id, 
    COALESCE(NEW.raw_user_meta_data->>'username', split_part(NEW.email, '@', 1)),
    COALESCE(NEW.raw_user_meta_data->>'display_name', split_part(NEW.email, '@', 1))
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================================
-- 错题本表
-- ============================================================
CREATE TABLE IF NOT EXISTS wrong_questions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  profile_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
  question_id INT NOT NULL,
  module_num INT NOT NULL,
  question_text TEXT DEFAULT '',
  subject TEXT DEFAULT '',
  wrong_count INT DEFAULT 1,
  extra_data TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(profile_id, question_id)
);

-- ============================================================
-- 收藏夹表
-- ============================================================
CREATE TABLE IF NOT EXISTS favorites (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  profile_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
  question_id INT NOT NULL,
  module_num INT NOT NULL,
  question_text TEXT DEFAULT '',
  subject TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(profile_id, question_id)
);

-- ============================================================
-- 练习记录表
-- ============================================================
CREATE TABLE IF NOT EXISTS practice_records (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  profile_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
  question_id INT NOT NULL,
  module_num INT NOT NULL,
  subject TEXT,
  user_answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  score DECIMAL NOT NULL DEFAULT 0,
  duration INT DEFAULT 0,
  is_correct BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- ============================================================
-- 题库表
-- ============================================================
CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY,
  module TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT 'mtf',
  question TEXT NOT NULL DEFAULT '',
  subject TEXT DEFAULT '',
  concept TEXT DEFAULT '',
  difficulty TEXT DEFAULT 'medium',
  answer TEXT DEFAULT '',
  explanation TEXT DEFAULT '',
  options JSONB DEFAULT '[]'::jsonb,
  sub_questions JSONB DEFAULT '[]'::jsonb,
  tags JSONB DEFAULT '[]'::jsonb,
  chart TEXT DEFAULT '',
  year INT DEFAULT NULL,
  source TEXT DEFAULT 'data',
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- ============================================================
-- 知识卡片表
-- ============================================================
CREATE TABLE IF NOT EXISTS cards (
  id SERIAL PRIMARY KEY,
  category TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  question TEXT NOT NULL DEFAULT '',
  answer TEXT NOT NULL DEFAULT '',
  sort_order INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- ============================================================
-- 学习资源表
-- ============================================================
CREATE TABLE IF NOT EXISTS resources (
  id SERIAL PRIMARY KEY,
  source TEXT DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  link TEXT DEFAULT '',
  excerpt TEXT DEFAULT '',
  tag TEXT DEFAULT '',
  category TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- ============================================================
-- 公告表
-- ============================================================
CREATE TABLE IF NOT EXISTS announcements (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  is_pinned BOOLEAN DEFAULT false,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- ============================================================
-- 社区帖子表
-- ============================================================
CREATE TABLE IF NOT EXISTS community_posts (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  author_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  author_name TEXT,
  content TEXT NOT NULL,
  tags JSONB DEFAULT '[]'::jsonb,
  like_count INTEGER DEFAULT 0,
  comment_count INTEGER DEFAULT 0,
  is_pinned BOOLEAN DEFAULT false,
  is_deleted BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- 帖子点赞表
CREATE TABLE IF NOT EXISTS community_post_likes (
  post_id TEXT NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);

-- 帖子评论表
CREATE TABLE IF NOT EXISTS community_comments (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  post_id TEXT NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  is_deleted BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 用户禁言表
CREATE TABLE IF NOT EXISTS community_mutes (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  reason TEXT DEFAULT '',
  muted_by TEXT NOT NULL,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- ============================================================
-- 索引
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_profiles_username ON profiles(username);
CREATE INDEX IF NOT EXISTS idx_wrong_questions_profile ON wrong_questions(profile_id);
CREATE INDEX IF NOT EXISTS idx_favorites_profile ON favorites(profile_id);
CREATE INDEX IF NOT EXISTS idx_practice_records_profile ON practice_records(profile_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_questions_module ON questions(module);
CREATE INDEX IF NOT EXISTS idx_cards_category ON cards(category);
CREATE INDEX IF NOT EXISTS idx_resources_category ON resources(category);
CREATE INDEX IF NOT EXISTS idx_posts_author ON community_posts(author_id);
CREATE INDEX IF NOT EXISTS idx_posts_created ON community_posts(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_comments_post ON community_comments(post_id, created_at);
CREATE INDEX IF NOT EXISTS idx_announcements_created ON announcements(created_at DESC);

-- ============================================================
-- RLS 策略 — 允许匿名读取，认证用户操作自己的数据
-- ============================================================

-- 辅助函数：安全创建策略（仅当不存在时）
CREATE OR REPLACE FUNCTION bioquest_create_policy(
  p_table TEXT, p_name TEXT, p_op TEXT, p_using TEXT DEFAULT NULL, p_check TEXT DEFAULT NULL
) RETURNS void AS $policy_func$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = p_name AND tablename = p_table) THEN
    IF p_op = 'SELECT' THEN
      EXECUTE format('CREATE POLICY %I ON %I FOR SELECT USING (%s)', p_name, p_table, p_using);
    ELSIF p_op = 'INSERT' THEN
      EXECUTE format('CREATE POLICY %I ON %I FOR INSERT WITH CHECK (%s)', p_name, p_table, p_check);
    ELSIF p_op = 'UPDATE' THEN
      EXECUTE format('CREATE POLICY %I ON %I FOR UPDATE USING (%s)', p_name, p_table, p_using);
    ELSIF p_op = 'DELETE' THEN
      EXECUTE format('CREATE POLICY %I ON %I FOR DELETE USING (%s)', p_name, p_table, p_using);
    END IF;
  END IF;
END;
$policy_func$ LANGUAGE plpgsql;

-- profiles: 所有人可读，用户可更新自己的
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
SELECT bioquest_create_policy('profiles', 'profiles_select_policy', 'SELECT', 'true');
SELECT bioquest_create_policy('profiles', 'profiles_insert_policy', 'INSERT', NULL, 'auth.uid() = id');
SELECT bioquest_create_policy('profiles', 'profiles_update_policy', 'UPDATE', 'auth.uid() = id');

-- wrong_questions: 用户只能操作自己的数据
ALTER TABLE wrong_questions ENABLE ROW LEVEL SECURITY;
SELECT bioquest_create_policy('wrong_questions', 'wrong_questions_select', 'SELECT', 'auth.uid() = profile_id');
SELECT bioquest_create_policy('wrong_questions', 'wrong_questions_insert', 'INSERT', NULL, 'auth.uid() = profile_id');
SELECT bioquest_create_policy('wrong_questions', 'wrong_questions_update', 'UPDATE', 'auth.uid() = profile_id');
SELECT bioquest_create_policy('wrong_questions', 'wrong_questions_delete', 'DELETE', 'auth.uid() = profile_id');

-- favorites: 用户只能操作自己的数据
ALTER TABLE favorites ENABLE ROW LEVEL SECURITY;
SELECT bioquest_create_policy('favorites', 'favorites_select', 'SELECT', 'auth.uid() = profile_id');
SELECT bioquest_create_policy('favorites', 'favorites_insert', 'INSERT', NULL, 'auth.uid() = profile_id');
SELECT bioquest_create_policy('favorites', 'favorites_delete', 'DELETE', 'auth.uid() = profile_id');

-- practice_records: 用户只能操作自己的数据
ALTER TABLE practice_records ENABLE ROW LEVEL SECURITY;
SELECT bioquest_create_policy('practice_records', 'practice_records_select', 'SELECT', 'auth.uid() = profile_id');
SELECT bioquest_create_policy('practice_records', 'practice_records_insert', 'INSERT', NULL, 'auth.uid() = profile_id');

-- questions/cards/resources: 所有人可读，管理员可增删改
ALTER TABLE questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE resources ENABLE ROW LEVEL SECURITY;
SELECT bioquest_create_policy('questions', 'questions_select', 'SELECT', 'true');
SELECT bioquest_create_policy('cards', 'cards_select', 'SELECT', 'true');
SELECT bioquest_create_policy('resources', 'resources_select', 'SELECT', 'true');

-- Admin helper: 检查当前用户是否为管理员
-- 通过查询 profiles 表中当前用户的 user_group 是否为 'admin'
CREATE OR REPLACE FUNCTION bioquest_is_admin()
RETURNS boolean AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid() AND user_group = 'admin'
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 题目表管理员策略
SELECT bioquest_create_policy('questions', 'questions_insert_admin', 'INSERT', NULL,
  'bioquest_is_admin()');
SELECT bioquest_create_policy('questions', 'questions_update_admin', 'UPDATE',
  'bioquest_is_admin()');
SELECT bioquest_create_policy('questions', 'questions_delete_admin', 'DELETE',
  'bioquest_is_admin()');

-- 卡片表管理员策略
SELECT bioquest_create_policy('cards', 'cards_insert_admin', 'INSERT', NULL,
  'bioquest_is_admin()');
SELECT bioquest_create_policy('cards', 'cards_update_admin', 'UPDATE',
  'bioquest_is_admin()');
SELECT bioquest_create_policy('cards', 'cards_delete_admin', 'DELETE',
  'bioquest_is_admin()');

-- 资源表管理员策略
SELECT bioquest_create_policy('resources', 'resources_insert_admin', 'INSERT', NULL,
  'bioquest_is_admin()');
SELECT bioquest_create_policy('resources', 'resources_update_admin', 'UPDATE',
  'bioquest_is_admin()');
SELECT bioquest_create_policy('resources', 'resources_delete_admin', 'DELETE',
  'bioquest_is_admin()');

-- profiles: 管理员可更新/删除任意用户
SELECT bioquest_create_policy('profiles', 'profiles_update_admin', 'UPDATE',
  'bioquest_is_admin()');
SELECT bioquest_create_policy('profiles', 'profiles_delete_admin', 'DELETE',
  'bioquest_is_admin()');

-- community_posts: 所有人可读，认证用户可发帖，管理员可管理任意帖子
ALTER TABLE community_posts ENABLE ROW LEVEL SECURITY;
SELECT bioquest_create_policy('community_posts', 'posts_select', 'SELECT', 'true');
SELECT bioquest_create_policy('community_posts', 'posts_insert', 'INSERT', NULL, 'auth.uid() = author_id');
SELECT bioquest_create_policy('community_posts', 'posts_update', 'UPDATE', 'auth.uid() = author_id');
SELECT bioquest_create_policy('community_posts', 'posts_delete', 'DELETE', 'auth.uid() = author_id');
-- 管理员可管理任意帖子
SELECT bioquest_create_policy('community_posts', 'posts_update_admin', 'UPDATE', 'bioquest_is_admin()');
SELECT bioquest_create_policy('community_posts', 'posts_delete_admin', 'DELETE', 'bioquest_is_admin()');

-- community_post_likes
ALTER TABLE community_post_likes ENABLE ROW LEVEL SECURITY;
SELECT bioquest_create_policy('community_post_likes', 'likes_select', 'SELECT', 'true');
SELECT bioquest_create_policy('community_post_likes', 'likes_insert', 'INSERT', NULL, 'auth.uid() = user_id');
SELECT bioquest_create_policy('community_post_likes', 'likes_delete', 'DELETE', 'auth.uid() = user_id');

-- community_comments: 所有人可读，认证用户可发评论，管理员可删除任意评论
ALTER TABLE community_comments ENABLE ROW LEVEL SECURITY;
SELECT bioquest_create_policy('community_comments', 'comments_select', 'SELECT', 'true');
SELECT bioquest_create_policy('community_comments', 'comments_insert', 'INSERT', NULL, 'auth.uid() = author_id');
SELECT bioquest_create_policy('community_comments', 'comments_delete', 'DELETE', 'auth.uid() = author_id');
-- 管理员可删除任意评论
SELECT bioquest_create_policy('community_comments', 'comments_delete_admin', 'DELETE', 'bioquest_is_admin()');

-- community_mutes: 所有人可读，管理员可管理禁言
ALTER TABLE community_mutes ENABLE ROW LEVEL SECURITY;
SELECT bioquest_create_policy('community_mutes', 'mutes_select', 'SELECT', 'true');
-- 管理员可添加/删除禁言
SELECT bioquest_create_policy('community_mutes', 'mutes_insert_admin', 'INSERT', NULL, 'bioquest_is_admin()');
SELECT bioquest_create_policy('community_mutes', 'mutes_delete_admin', 'DELETE', 'bioquest_is_admin()');

-- announcements: 所有人可读，管理员可增删改
ALTER TABLE announcements ENABLE ROW LEVEL SECURITY;
SELECT bioquest_create_policy('announcements', 'announcements_select', 'SELECT', 'true');
SELECT bioquest_create_policy('announcements', 'announcements_insert_admin', 'INSERT', NULL, 'bioquest_is_admin()');
SELECT bioquest_create_policy('announcements', 'announcements_update_admin', 'UPDATE', 'bioquest_is_admin()');
SELECT bioquest_create_policy('announcements', 'announcements_delete_admin', 'DELETE', 'bioquest_is_admin()');

-- ──────────────────────────────────────────────────────────
-- Data API 授权（2026-10-30 起新建表必须显式 GRANT，否则 Data API 401）：本文件授权块，幂等可重跑。
-- 模板取自 Supabase 官方邮件：anon 只读 / authenticated+service_role 读写；
-- 行级隔离由 RLS 策略负责，GRANT 只解决 Data API 可达性。
-- ──────────────────────────────────────────────────────────
GRANT SELECT ON public.profiles TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.profiles TO authenticated, service_role;
GRANT SELECT ON public.wrong_questions TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.wrong_questions TO authenticated, service_role;
GRANT SELECT ON public.favorites TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.favorites TO authenticated, service_role;
GRANT SELECT ON public.practice_records TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.practice_records TO authenticated, service_role;
GRANT SELECT ON public.questions TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.questions TO authenticated, service_role;
GRANT SELECT ON public.cards TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.cards TO authenticated, service_role;
GRANT SELECT ON public.resources TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.resources TO authenticated, service_role;
GRANT SELECT ON public.announcements TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.announcements TO authenticated, service_role;
GRANT SELECT ON public.community_posts TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.community_posts TO authenticated, service_role;
GRANT SELECT ON public.community_post_likes TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.community_post_likes TO authenticated, service_role;
GRANT SELECT ON public.community_comments TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.community_comments TO authenticated, service_role;
GRANT SELECT ON public.community_mutes TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.community_mutes TO authenticated, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

-- ============================================================
-- >>> SOURCE: sql/schema_safe.sql
-- ============================================================

-- ============================================================
-- TATABOX — Supabase 数据库 Schema (前端直连版)
-- 在 Supabase SQL Editor 中运行此文件以初始化数据库
-- 安全版：可以处理旧表存在的情况
-- ============================================================
-- [幂等改造] Issue #143
-- 已确认本文件幂等：列增改用 DO 块 + information_schema.columns 判断、
-- CREATE TABLE/EXTENSION/INDEX 带 IF NOT EXISTS、CREATE OR REPLACE FUNCTION、
-- DROP TRIGGER/FUNCTION IF EXISTS + CREATE、RLS 策略用 DO 块 + pg_policies 判断、
-- EXCEPTION 兜底。文件较大且已幂等，保持原样不改动。
-- ============================================================

-- ============================================================
-- 第 0 步：诊断当前数据库状态（运行这个先看看问题）
-- ============================================================
-- 运行下面的查询先诊断一下问题：
/*
-- 查询 profiles 表的所有列
SELECT column_name, data_type, is_nullable 
FROM information_schema.columns 
WHERE table_name = 'profiles' AND table_schema = 'public'
ORDER BY ordinal_position;
*/

-- 启用 UUID 扩展
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================================
-- 用户档案表 (关联 Supabase Auth)
-- ============================================================

-- 步骤 1：如果 profiles 表存在，先检查并添加缺失的列
DO $$
BEGIN
    -- 检查 profiles 表是否存在
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'profiles' AND table_schema = 'public') THEN
        
        -- 添加 username 列（如果不存在）
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'profiles' AND column_name = 'username' AND table_schema = 'public') THEN
            ALTER TABLE profiles ADD COLUMN username TEXT UNIQUE;
        END IF;
        
        -- 添加 display_name 列（如果不存在）
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'profiles' AND column_name = 'display_name' AND table_schema = 'public') THEN
            ALTER TABLE profiles ADD COLUMN display_name TEXT DEFAULT 'TATABOX User';
        END IF;
        
        -- 添加 bio_score 列（如果不存在）
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'profiles' AND column_name = 'bio_score' AND table_schema = 'public') THEN
            ALTER TABLE profiles ADD COLUMN bio_score INTEGER DEFAULT 0;
        END IF;
        
        -- 添加 practice_count 列（如果不存在）
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'profiles' AND column_name = 'practice_count' AND table_schema = 'public') THEN
            ALTER TABLE profiles ADD COLUMN practice_count INTEGER DEFAULT 0;
        END IF;
        
        -- 添加 total_answered 列（如果不存在）
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'profiles' AND column_name = 'total_answered' AND table_schema = 'public') THEN
            ALTER TABLE profiles ADD COLUMN total_answered INTEGER DEFAULT 0;
        END IF;
        
        -- 添加 total_correct 列（如果不存在）
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'profiles' AND column_name = 'total_correct' AND table_schema = 'public') THEN
            ALTER TABLE profiles ADD COLUMN total_correct INTEGER DEFAULT 0;
        END IF;
        
        -- 添加 accuracy 列（如果不存在）
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'profiles' AND column_name = 'accuracy' AND table_schema = 'public') THEN
            ALTER TABLE profiles ADD COLUMN accuracy DECIMAL DEFAULT 0;
        END IF;
        
        -- 添加 created_at 列（如果不存在）
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'profiles' AND column_name = 'created_at' AND table_schema = 'public') THEN
            ALTER TABLE profiles ADD COLUMN created_at TIMESTAMPTZ DEFAULT now();
        END IF;
        
        -- 添加 updated_at 列（如果不存在）
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'profiles' AND column_name = 'updated_at' AND table_schema = 'public') THEN
            ALTER TABLE profiles ADD COLUMN updated_at TIMESTAMPTZ DEFAULT now();
        END IF;
        
        -- 添加 avatar_url 列（如果不存在）
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'profiles' AND column_name = 'avatar_url' AND table_schema = 'public') THEN
            ALTER TABLE profiles ADD COLUMN avatar_url TEXT;
        END IF;

        -- 添加 user_group 列（如果不存在）
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'profiles' AND column_name = 'user_group' AND table_schema = 'public') THEN
            ALTER TABLE profiles ADD COLUMN user_group TEXT DEFAULT 'member';
        END IF;

    ELSE
        -- 如果表不存在，创建新表
        CREATE TABLE profiles (
            id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
            username TEXT UNIQUE,
            display_name TEXT DEFAULT 'TATABOX User',
            avatar_url TEXT,
            user_group TEXT DEFAULT 'member',
            bio_score INTEGER DEFAULT 0,
            practice_count INTEGER DEFAULT 0,
            total_answered INTEGER DEFAULT 0,
            total_correct INTEGER DEFAULT 0,
            accuracy DECIMAL DEFAULT 0,
            created_at TIMESTAMPTZ DEFAULT now(),
            updated_at TIMESTAMPTZ DEFAULT now()
        );
    END IF;
END $$;

-- ============================================================
-- 自动创建 profile 触发器（使用 SECURITY DEFINER 绕过 RLS）
-- ============================================================

-- 先删除旧的触发器和函数（如果存在）
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
DROP FUNCTION IF EXISTS public.handle_new_user();

-- 创建新的触发器函数
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
BEGIN
    INSERT INTO public.profiles (id, username, display_name)
    VALUES (
        NEW.id, 
        COALESCE(NEW.raw_user_meta_data->>'username', split_part(NEW.email, '@', 1)),
        COALESCE(NEW.raw_user_meta_data->>'display_name', split_part(NEW.email, '@', 1))
    )
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 创建触发器
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================================
-- 其他表（使用 CREATE TABLE IF NOT EXISTS）
-- ============================================================

-- 错题本表
CREATE TABLE IF NOT EXISTS wrong_questions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    profile_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
    question_id INT NOT NULL,
    module_num INT NOT NULL,
    question_text TEXT DEFAULT '',
    subject TEXT DEFAULT '',
    wrong_count INT DEFAULT 1,
    extra_data TEXT DEFAULT '',
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE(profile_id, question_id)
);

-- 收藏夹表
CREATE TABLE IF NOT EXISTS favorites (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    profile_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
    question_id INT NOT NULL,
    module_num INT NOT NULL,
    question_text TEXT DEFAULT '',
    subject TEXT DEFAULT '',
    created_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE(profile_id, question_id)
);

-- 练习记录表
CREATE TABLE IF NOT EXISTS practice_records (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    profile_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
    question_id INT NOT NULL,
    module_num INT NOT NULL,
    subject TEXT,
    user_answers JSONB NOT NULL DEFAULT '{}'::jsonb,
    score DECIMAL NOT NULL DEFAULT 0,
    duration INT DEFAULT 0,
    is_correct BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 题库表
CREATE TABLE IF NOT EXISTS questions (
    id TEXT PRIMARY KEY,
    module TEXT NOT NULL DEFAULT '',
    type TEXT NOT NULL DEFAULT 'mtf',
    question TEXT NOT NULL DEFAULT '',
    subject TEXT DEFAULT '',
    concept TEXT DEFAULT '',
    difficulty TEXT DEFAULT 'medium',
    answer TEXT DEFAULT '',
    explanation TEXT DEFAULT '',
    options JSONB DEFAULT '[]'::jsonb,
    sub_questions JSONB DEFAULT '[]'::jsonb,
    tags JSONB DEFAULT '[]'::jsonb,
    chart TEXT DEFAULT '',
    year INT DEFAULT NULL,
    source TEXT DEFAULT 'data',
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- 知识卡片表
CREATE TABLE IF NOT EXISTS cards (
    id SERIAL PRIMARY KEY,
    category TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL DEFAULT '',
    question TEXT NOT NULL DEFAULT '',
    answer TEXT NOT NULL DEFAULT '',
    sort_order INT DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- 学习资源表
CREATE TABLE IF NOT EXISTS resources (
    id SERIAL PRIMARY KEY,
    source TEXT DEFAULT '',
    title TEXT NOT NULL DEFAULT '',
    link TEXT DEFAULT '',
    excerpt TEXT DEFAULT '',
    tag TEXT DEFAULT '',
    category TEXT DEFAULT '',
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- 社区帖子表
CREATE TABLE IF NOT EXISTS community_posts (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    author_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    tags JSONB DEFAULT '[]'::jsonb,
    like_count INTEGER DEFAULT 0,
    comment_count INTEGER DEFAULT 0,
    is_pinned BOOLEAN DEFAULT false,
    is_deleted BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- 帖子点赞表
CREATE TABLE IF NOT EXISTS community_post_likes (
    post_id TEXT NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (post_id, user_id)
);

-- 帖子评论表
CREATE TABLE IF NOT EXISTS community_comments (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    post_id TEXT NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
    author_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    is_deleted BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 用户禁言表
CREATE TABLE IF NOT EXISTS community_mutes (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    reason TEXT DEFAULT '',
    muted_by TEXT NOT NULL,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- ============================================================
-- 索引
-- ============================================================

-- 只有在索引不存在时才创建
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'idx_profiles_username' AND schemaname = 'public') THEN
        CREATE INDEX idx_profiles_username ON profiles(username);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_wrong_questions_profile ON wrong_questions(profile_id);
CREATE INDEX IF NOT EXISTS idx_favorites_profile ON favorites(profile_id);
CREATE INDEX IF NOT EXISTS idx_practice_records_profile ON practice_records(profile_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_questions_module ON questions(module);
CREATE INDEX IF NOT EXISTS idx_cards_category ON cards(category);
CREATE INDEX IF NOT EXISTS idx_resources_category ON resources(category);
CREATE INDEX IF NOT EXISTS idx_posts_author ON community_posts(author_id);
CREATE INDEX IF NOT EXISTS idx_posts_created ON community_posts(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_comments_post ON community_comments(post_id, created_at);

-- ============================================================
-- RLS 策略 — 允许匿名读取，认证用户操作自己的数据
-- 注意：Supabase PG15 不支持 CREATE POLICY IF NOT EXISTS，用 DO 块代替
-- ============================================================

-- profiles: 所有人可读，用户可更新自己的
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='profiles_select_policy' AND tablename='profiles') THEN CREATE POLICY "profiles_select_policy" ON profiles FOR SELECT USING (true); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='profiles_insert_policy' AND tablename='profiles') THEN CREATE POLICY "profiles_insert_policy" ON profiles FOR INSERT WITH CHECK (auth.uid() = id); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='profiles_update_policy' AND tablename='profiles') THEN CREATE POLICY "profiles_update_policy" ON profiles FOR UPDATE USING (auth.uid() = id); END IF; END $$;

-- wrong_questions: 用户只能操作自己的数据
ALTER TABLE wrong_questions ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='wrong_questions_select' AND tablename='wrong_questions') THEN CREATE POLICY "wrong_questions_select" ON wrong_questions FOR SELECT USING (auth.uid() = profile_id); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='wrong_questions_insert' AND tablename='wrong_questions') THEN CREATE POLICY "wrong_questions_insert" ON wrong_questions FOR INSERT WITH CHECK (auth.uid() = profile_id); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='wrong_questions_update' AND tablename='wrong_questions') THEN CREATE POLICY "wrong_questions_update" ON wrong_questions FOR UPDATE USING (auth.uid() = profile_id); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='wrong_questions_delete' AND tablename='wrong_questions') THEN CREATE POLICY "wrong_questions_delete" ON wrong_questions FOR DELETE USING (auth.uid() = profile_id); END IF; END $$;

-- favorites: 用户只能操作自己的数据
ALTER TABLE favorites ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='favorites_select' AND tablename='favorites') THEN CREATE POLICY "favorites_select" ON favorites FOR SELECT USING (auth.uid() = profile_id); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='favorites_insert' AND tablename='favorites') THEN CREATE POLICY "favorites_insert" ON favorites FOR INSERT WITH CHECK (auth.uid() = profile_id); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='favorites_delete' AND tablename='favorites') THEN CREATE POLICY "favorites_delete" ON favorites FOR DELETE USING (auth.uid() = profile_id); END IF; END $$;

-- practice_records: 用户只能操作自己的数据
ALTER TABLE practice_records ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='practice_records_select' AND tablename='practice_records') THEN CREATE POLICY "practice_records_select" ON practice_records FOR SELECT USING (auth.uid() = profile_id); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='practice_records_insert' AND tablename='practice_records') THEN CREATE POLICY "practice_records_insert" ON practice_records FOR INSERT WITH CHECK (auth.uid() = profile_id); END IF; END $$;

-- questions/cards/resources: 所有人可读
ALTER TABLE questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE resources ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='questions_select' AND tablename='questions') THEN CREATE POLICY "questions_select" ON questions FOR SELECT USING (true); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='cards_select' AND tablename='cards') THEN CREATE POLICY "cards_select" ON cards FOR SELECT USING (true); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='resources_select' AND tablename='resources') THEN CREATE POLICY "resources_select" ON resources FOR SELECT USING (true); END IF; END $$;

-- community_posts: 所有人可读，认证用户可发帖
ALTER TABLE community_posts ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='posts_select' AND tablename='community_posts') THEN CREATE POLICY "posts_select" ON community_posts FOR SELECT USING (true); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='posts_insert' AND tablename='community_posts') THEN CREATE POLICY "posts_insert" ON community_posts FOR INSERT WITH CHECK (auth.uid() = author_id); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='posts_update' AND tablename='community_posts') THEN CREATE POLICY "posts_update" ON community_posts FOR UPDATE USING (auth.uid() = author_id); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='posts_delete' AND tablename='community_posts') THEN CREATE POLICY "posts_delete" ON community_posts FOR DELETE USING (auth.uid() = author_id); END IF; END $$;

-- community_post_likes
ALTER TABLE community_post_likes ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='likes_select' AND tablename='community_post_likes') THEN CREATE POLICY "likes_select" ON community_post_likes FOR SELECT USING (true); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='likes_insert' AND tablename='community_post_likes') THEN CREATE POLICY "likes_insert" ON community_post_likes FOR INSERT WITH CHECK (auth.uid() = user_id); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='likes_delete' AND tablename='community_post_likes') THEN CREATE POLICY "likes_delete" ON community_post_likes FOR DELETE USING (auth.uid() = user_id); END IF; END $$;

-- community_comments
ALTER TABLE community_comments ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='comments_select' AND tablename='community_comments') THEN CREATE POLICY "comments_select" ON community_comments FOR SELECT USING (true); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='comments_insert' AND tablename='community_comments') THEN CREATE POLICY "comments_insert" ON community_comments FOR INSERT WITH CHECK (auth.uid() = author_id); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='comments_delete' AND tablename='community_comments') THEN CREATE POLICY "comments_delete" ON community_comments FOR DELETE USING (auth.uid() = author_id); END IF; END $$;

-- community_mutes
ALTER TABLE community_mutes ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='mutes_select' AND tablename='community_mutes') THEN CREATE POLICY "mutes_select" ON community_mutes FOR SELECT USING (true); END IF; END $$;

-- ============================================================
-- 完成！
-- ============================================================
-- 现在你可以在 Supabase 中使用前端直连了！

-- ──────────────────────────────────────────────────────────
-- Data API 授权（2026-10-30 起新建表必须显式 GRANT，否则 Data API 401）：本文件授权块，幂等可重跑。
-- 模板取自 Supabase 官方邮件：anon 只读 / authenticated+service_role 读写；
-- 行级隔离由 RLS 策略负责，GRANT 只解决 Data API 可达性。
-- ──────────────────────────────────────────────────────────
GRANT SELECT ON public.profiles TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.profiles TO authenticated, service_role;
GRANT SELECT ON public.wrong_questions TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.wrong_questions TO authenticated, service_role;
GRANT SELECT ON public.favorites TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.favorites TO authenticated, service_role;
GRANT SELECT ON public.practice_records TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.practice_records TO authenticated, service_role;
GRANT SELECT ON public.questions TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.questions TO authenticated, service_role;
GRANT SELECT ON public.cards TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.cards TO authenticated, service_role;
GRANT SELECT ON public.resources TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.resources TO authenticated, service_role;
GRANT SELECT ON public.community_posts TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.community_posts TO authenticated, service_role;
GRANT SELECT ON public.community_post_likes TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.community_post_likes TO authenticated, service_role;
GRANT SELECT ON public.community_comments TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.community_comments TO authenticated, service_role;
GRANT SELECT ON public.community_mutes TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.community_mutes TO authenticated, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

-- ============================================================
-- >>> SOURCE: sql/storage_policies.sql
-- ============================================================

-- TATABOX Storage RLS Policies for bioquest-ebooks bucket
-- 在 Supabase Dashboard → SQL Editor 中执行此文件
-- ============================================================
-- [幂等改造] Issue #143
-- 原文件使用 `CREATE POLICY IF NOT EXISTS`，该语法在
-- PostgreSQL / Supabase PG15 中非法（不支持 IF NOT EXISTS），
-- 首次执行即报错。现已改为 DO 块 + pg_policies 存在性判断，
-- 重复执行业务语义不变且不报错。
-- ============================================================

-- 确保存储桶存在
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('bioquest-ebooks', 'bioquest-ebooks', false, 52428800, ARRAY['application/pdf'])
ON CONFLICT (id) DO NOTHING;

-- 更新为允许公开读取（方便前端直接加载 PDF）
UPDATE storage.buckets SET public = true WHERE id = 'bioquest-ebooks';

-- 上传策略（已认证用户）
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'ebook_upload_auth') THEN
    EXECUTE 'CREATE POLICY "ebook_upload_auth" ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (bucket_id = ''bioquest-ebooks'')';
  END IF;
END $$;

-- 更新策略（已认证用户，支持 upsert）
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'ebook_update_auth') THEN
    EXECUTE 'CREATE POLICY "ebook_update_auth" ON storage.objects
      FOR UPDATE TO authenticated
      USING (bucket_id = ''bioquest-ebooks'')
      WITH CHECK (bucket_id = ''bioquest-ebooks'')';
  END IF;
END $$;

-- 读取策略（所有人，因为 bucket 设为 public）
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'ebook_read_public') THEN
    EXECUTE 'CREATE POLICY "ebook_read_public" ON storage.objects
      FOR SELECT TO public
      USING (bucket_id = ''bioquest-ebooks'')';
  END IF;
END $$;

-- 删除策略（已认证用户）
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'ebook_delete_auth') THEN
    EXECUTE 'CREATE POLICY "ebook_delete_auth" ON storage.objects
      FOR DELETE TO authenticated
      USING (bucket_id = ''bioquest-ebooks'')';
  END IF;
END $$;

-- ============================================================
-- >>> SOURCE: sql/question_images_storage.sql
-- ============================================================

-- ============================================================
-- TATABOX — 题目图片存储 Bucket 初始化
-- 在 Supabase Dashboard → SQL Editor 中执行此文件
-- 创建 question-images bucket 并配置 RLS 策略
-- ============================================================
-- [幂等改造] Issue #143
-- 原文件使用 `CREATE POLICY IF NOT EXISTS`，该语法在
-- PostgreSQL / Supabase PG15 中非法（不支持 IF NOT EXISTS），
-- 首次执行即报错。现已改为 DO 块 + pg_policies 存在性判断，
-- 重复执行业务语义不变且不报错。
-- ============================================================

-- 1. 创建存储桶（公开读，管理员可写）
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'question-images',
  'question-images',
  true,
  5242880,
  ARRAY['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO NOTHING;

-- 确保 bucket 是公开的
UPDATE storage.buckets SET public = true WHERE id = 'question-images';

-- 2. 读取策略：所有人可读（因为 bucket 是 public）
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'question_images_read_public') THEN
    EXECUTE 'CREATE POLICY "question_images_read_public" ON storage.objects
      FOR SELECT TO public
      USING (bucket_id = ''question-images'')';
  END IF;
END $$;

-- 3. 上传策略：仅管理员可上传（通过 bioquest_is_admin() 函数检查）
-- 注意：需要先运行 schema.sql 中的 bioquest_is_admin() 函数
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'question_images_upload_admin') THEN
    EXECUTE 'CREATE POLICY "question_images_upload_admin" ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id = ''question-images''
        AND bioquest_is_admin()
      )';
  END IF;
END $$;

-- 4. 更新策略：仅管理员可更新/替换图片
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'question_images_update_admin') THEN
    EXECUTE 'CREATE POLICY "question_images_update_admin" ON storage.objects
      FOR UPDATE TO authenticated
      USING (
        bucket_id = ''question-images''
        AND bioquest_is_admin()
      )
      WITH CHECK (
        bucket_id = ''question-images''
        AND bioquest_is_admin()
      )';
  END IF;
END $$;

-- 5. 删除策略：仅管理员可删除图片
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'question_images_delete_admin') THEN
    EXECUTE 'CREATE POLICY "question_images_delete_admin" ON storage.objects
      FOR DELETE TO authenticated
      USING (
        bucket_id = ''question-images''
        AND bioquest_is_admin()
      )';
  END IF;
END $$;

-- ============================================================
-- >>> SOURCE: sql/wiki_entries.sql
-- ============================================================

-- ============================================================
-- TATABOX — 百科模块 wiki_entries 表迁移
-- 在 Supabase 控制台 → SQL Editor 中执行本文件一次即可。
-- 之后：
--   1) 在本机运行 scripts/wiki_crawler.py --upload 抓取并上传词条
--   2) 前端 wiki.html 首次加载会从该表读取词条（离线时回退到 data/wiki-seed.json）
-- ============================================================
-- [幂等改造] Issue #143
-- 原「CREATE POLICY "wiki_entries public read"」无存在性判断，
-- 重复执行会报「policy already exists」。
-- 现已用 DO 块 + pg_policies 判断包裹，重复执行业务语义不变且不报错。
-- ============================================================

create table if not exists public.wiki_entries (
  id          text primary key,
  title       text not null,
  aliases     text[] not null default '{}',
  summary     text not null default '',
  content     text not null default '',
  category    text not null default '',
  tags        text[] not null default '{}',
  source      text not null default 'manual',
  source_url  text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

comment on table public.wiki_entries is 'TATABOX 百科词条（由 wiki_crawler.py 抓取/上传）';

alter table public.wiki_entries enable row level security;

-- 公开可读：匿名与登录用户都能读取词条（词条为公开内容，无敏感数据）
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'wiki_entries' AND policyname = 'wiki_entries public read') THEN
    EXECUTE 'create policy "wiki_entries public read"
      on public.wiki_entries
      for select
      to anon, authenticated
      using (true)';
  END IF;
END $$;

-- 写入由服务端（service_role，默认 BYPASSRLS）或脚本完成，无需额外写策略。
-- 若希望匿名不可写，则保持现状即可。

-- 便于按标题去重/更新
create index if not exists wiki_entries_title_idx on public.wiki_entries (title);
create index if not exists wiki_entries_category_idx on public.wiki_entries (category);

-- ──────────────────────────────────────────────────────────
-- Data API 授权（2026-10-30 起新建表必须显式 GRANT，否则 Data API 401）：本文件授权块，幂等可重跑。
-- 模板取自 Supabase 官方邮件：anon 只读 / authenticated+service_role 读写；
-- 行级隔离由 RLS 策略负责，GRANT 只解决 Data API 可达性。
-- ──────────────────────────────────────────────────────────
GRANT SELECT ON public.wiki_entries TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.wiki_entries TO authenticated, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

-- ============================================================
-- >>> SOURCE: sql/migration_v2.sql
-- ============================================================

-- ============================================================
-- TATABOX — v2 迁移脚本
-- 在 Supabase SQL Editor 中运行此文件
-- 用途：补齐缺失的列、创建缺失的表、插入种子数据
-- ============================================================
-- [幂等改造] Issue #143
-- 已确认本文件幂等：ADD COLUMN IF NOT EXISTS / CREATE TABLE IF NOT EXISTS
-- / CREATE INDEX IF NOT EXISTS / CREATE OR REPLACE FUNCTION /
-- DROP TRIGGER IF EXISTS + CREATE TRIGGER / RLS 策略用 DO 块 + IF NOT EXISTS
-- / 种子数据用计数守卫（已有数据则跳过）。仅加注释说明，未改动任何业务逻辑。
-- ============================================================

-- ============================================================
-- 0. 注册即生效：自动确认邮箱（绕开 Supabase 邮件验证）
--    适用：Supabase 邮件服务不稳定/被屏蔽的地区（如韩国区）
--    效果：用户注册后立即登录，无需点邮件链接
--    注意：auth.users.confirmed_at 是 GENERATED 列（由 email_confirmed_at 派生）
--    关键：必须用 AFTER INSERT + UPDATE，不能用 BEFORE INSERT
--          BEFORE INSERT 改 NEW 字段会与 Supabase 内部 auth hook 冲突
-- ============================================================
CREATE OR REPLACE FUNCTION public.auto_confirm_email()
RETURNS TRIGGER AS $$
BEGIN
  -- AFTER INSERT：先让 Supabase 正常写入，再 UPDATE 确认
  UPDATE auth.users
  SET email_confirmed_at = NOW()
  WHERE id = NEW.id AND email_confirmed_at IS NULL;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_auto_confirm ON auth.users;
CREATE TRIGGER on_auth_user_auto_confirm
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.auto_confirm_email();


-- ============================================================
-- 1. profiles 补列
-- ============================================================
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS user_group TEXT DEFAULT 'member';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS cr INTEGER DEFAULT 50;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS device_id TEXT;

-- 如果你的 admin 账号是 pinesis@163.com，将其设为 admin
UPDATE profiles
SET user_group = 'admin'
WHERE id IN (
  SELECT id FROM auth.users WHERE email = 'pinesis@163.com'
);


-- ============================================================
-- 2. community_posts 补列（author_name）
-- ============================================================
ALTER TABLE community_posts ADD COLUMN IF NOT EXISTS author_name TEXT;


-- ============================================================
-- 3. 反馈表
-- ============================================================
CREATE TABLE IF NOT EXISTS feedbacks (
  id SERIAL PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  type TEXT NOT NULL DEFAULT 'suggestion',
  title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  contact TEXT DEFAULT '',
  url TEXT DEFAULT '',
  user_agent TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE feedbacks ENABLE ROW LEVEL SECURITY;
-- 所有人可提交反馈
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'feedbacks_insert') THEN
    CREATE POLICY feedbacks_insert ON feedbacks FOR INSERT WITH CHECK (true);
  END IF;
END $$;
-- 管理员可读
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'feedbacks_select_admin') THEN
    CREATE POLICY feedbacks_select_admin ON feedbacks FOR SELECT USING (
      EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND user_group = 'admin')
    );
  END IF;
END $$;


-- ============================================================
-- 4. CR 申诉表
-- ============================================================
CREATE TABLE IF NOT EXISTS cr_appeals (
  id SERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  content TEXT DEFAULT '',
  detected_word TEXT DEFAULT '',
  amount INTEGER DEFAULT 0,
  reason TEXT DEFAULT '',
  source TEXT DEFAULT 'community',
  user_note TEXT DEFAULT '',
  status TEXT DEFAULT 'pending',
  admin_note TEXT DEFAULT '',
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE cr_appeals ENABLE ROW LEVEL SECURITY;
-- 用户可提交申诉、查看自己的
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'cr_appeals_insert') THEN
    CREATE POLICY cr_appeals_insert ON cr_appeals FOR INSERT WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'cr_appeals_select_own') THEN
    CREATE POLICY cr_appeals_select_own ON cr_appeals FOR SELECT USING (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'cr_appeals_select_admin') THEN
    CREATE POLICY cr_appeals_select_admin ON cr_appeals FOR SELECT USING (
      EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND user_group = 'admin')
    );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'cr_appeals_update_admin') THEN
    CREATE POLICY cr_appeals_update_admin ON cr_appeals FOR UPDATE USING (
      EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND user_group = 'admin')
    );
  END IF;
END $$;


-- ============================================================
-- 5. 种子数据：社区帖子（20 条，从 data/community.json 同步）
-- 如果表中已有数据则跳过
-- ============================================================
DO $$
DECLARE
  seed_author UUID;
  post_count INT;
BEGIN
  SELECT COUNT(*) INTO post_count FROM community_posts;
  IF post_count > 0 THEN
    RAISE NOTICE 'community_posts 已有 % 条数据，跳过种子插入', post_count;
    RETURN;
  END IF;

  -- 找一个 admin 用户作为种子帖作者
  SELECT id INTO seed_author FROM profiles WHERE user_group = 'admin' LIMIT 1;
  IF seed_author IS NULL THEN
    SELECT id INTO seed_author FROM profiles LIMIT 1;
  END IF;
  IF seed_author IS NULL THEN
    RAISE NOTICE '没有用户，无法插入种子帖';
    RETURN;
  END IF;

  INSERT INTO community_posts (id, author_id, author_name, content, tags, like_count, comment_count, is_pinned, is_deleted, created_at)
  VALUES
    ('post_seed_001', seed_author, '生物竞赛学姐',
     '去年联赛省二，今年冲国一。\n\n说几个我觉得有用的点吧：\n\n1. 细胞和分子生物学占比真的大，差不多40%的分都在这块，别在生态学上花太多时间\n2. 错题一定要反复看，我去年刷了2000多题但错题就过了一遍，血亏。今年用FSRS间隔重复，正确率从62%拉到84%\n3. 知识图谱那个功能挺好用的，联赛经常考跨模块综合，比如信号转导+神经+内分泌一起出\n\n有人也在备考吗？交流一下',
     '["经验分享", "备考"]', 28, 5, true, false, '2026-05-15 09:30:00+08'),

    ('post_seed_002', seed_author, 'DNA探索者',
     '今天终于把光合作用的光反应和暗反应搞明白了！\n\n之前一直搞混，现在理清楚了：\n- 光反应在类囊体膜，产ATP+NADH+O₂\n- 暗反应（Calvin循环）在基质，用ATP+NADH固定CO₂\n\nRubisco这个东西挺有意思的，效率其实不高但地球生命全靠它。光呼吸也是它搞出来的。\n\n推荐看看bio-animation那个光合作用动画，5步讲完，很直观。',
     '["光合作用", "学习笔记"]', 15, 3, false, false, '2026-05-20 14:12:00+08'),

    ('post_seed_003', seed_author, '细胞分裂侠',
     '救命，减数分裂前期I那五个阶段有没有什么口诀啊？\n\n细线期、偶线期、粗线期、双线期、终变期，每次都记混，做题全靠蒙。\n\n有没有大佬教教每个阶段最核心的特征是什么？',
     '["求助", "减数分裂"]', 8, 4, false, false, '2026-05-22 20:45:00+08'),

    ('post_seed_004', seed_author, '遗传学爱好者',
     '孟德尔9:3:3:1的变式总结，做题经常遇到\n\n- 9:7 互补（A_B_才显色）\n- 9:6:1 叠加（A_B_最强，A_bb和aaB_中等，aabb最弱）\n- 15:1 重复基因（只有aabb隐性）\n- 13:3 抑制（A抑制B，aaB_才显）\n- 12:3:1 显性上位（A_抑制B/b）\n\n先看总数是不是16的倍数，再拆比例，基本不会错',
     '["遗传学", "孟德尔"]', 22, 6, false, false, '2026-05-25 11:20:00+08'),

    ('post_seed_005', seed_author, '生态学小白',
     '问个问题：种群增长的S型曲线什么时候会变成J型？\n\n我知道资源无限就是J型（dN/dt=rN），资源有限是S型（dN/dt=rN(1-N/K)）。\n\n但做题遇到说"外来物种入侵初期呈J型"——是因为刚入侵还没遇到环境阻力？那后期一定会变S型吗？有没有例外？',
     '["求助", "生态学"]', 12, 4, false, false, '2026-05-28 16:30:00+08'),

    ('post_seed_006', seed_author, '生化狂魔',
     '糖酵解10步反应，分享个自编的口诀：\n\n葡萄六磷异构分，磷酸果糖激酶跟\n醛缩裂解两分子，三磷甘油醛起步\n氧化磷酸化NADH，甘油二磷变三磷\n烯醇化酶脱水成，丙酮酸激酶终成\n\n关键酶就三个：己糖激酶（第1步）、磷酸果糖激酶（第3步，限速酶）、丙酮酸激酶（第10步）\n\n净赚2 ATP + 2 NADH + 2 丙酮酸，记住这个就够了',
     '["生物化学", "糖酵解"]', 19, 3, false, false, '2026-06-01 10:15:00+08'),

    ('post_seed_007', seed_author, '联赛冲刺者',
     '24年联赛真题第35题，关于酶活性的，有没有人一起讨论？\n\n题目说某酶在pH7.4活性最高，pH5.0和9.0都降到30%，问：\nA. 最适pH一定是7.4\nB. pH5.0酶变性了\nC. pH9.0活性降低是因为活性中心氨基酸解离状态变了\nD. 胃液pH1.5会完全失活\n\n我选了C，答案给的是C和D。D为什么对？pH1.5离最适pH差太远就"完全失活"？感觉有点绝对啊',
     '["真题讨论", "求助"]', 14, 7, false, false, '2026-06-03 19:50:00+08'),

    ('post_seed_008', seed_author, '微生物控',
     '革兰氏染色老是记不住原理，今天终于理顺了\n\n别死记"紫阳红阴"，关键是酒精脱色那一步：\n- G+肽聚糖层厚（20-80nm），酒精脱水后孔径缩小，结晶紫-碘复合物卡在里面出不来\n- G-肽聚糖层薄（2-7nm），外膜被酒精破坏，复合物洗掉了\n\n然后再用番红复染，G-就变红了\n\n实操注意：脱色别超过30秒，不然G+也会被洗掉',
     '["微生物学", "实验"]', 17, 2, false, false, '2026-06-05 13:40:00+08'),

    ('post_seed_009', seed_author, '植物学爱好者',
     '五大植物激素，做题老混，整理一下：\n\n1. 生长素IAA——顶端优势、扦插生根\n2. 赤霉素GA——茎秆伸长、打破休眠\n3. 细胞分裂素CTK——分裂、延缓衰老\n4. 脱落酸ABA——关气孔、抑制生长、促休眠\n5. 乙烯ETH——催熟果实\n\n生长素和细胞分裂素的比值决定根芽分化，这个常考\n乙烯和生长素的关系要看浓度，低浓度协同高浓度拮抗',
     '["植物学", "植物激素"]', 11, 2, false, false, '2026-06-08 15:25:00+08'),

    ('post_seed_010', seed_author, '免疫学战士',
     '体液免疫和细胞免疫的区别，之前一直搞混\n\n体液免疫：B细胞→浆细胞→抗体，打细胞外的病原体\n细胞免疫：效应T细胞→穿孔素颗粒酶，打细胞内的\n\n共同点：都需要APC呈递抗原+Th细胞辅助\n\n有个坑：HIV攻击CD4+T细胞，所以两种免疫都会受损，不是只有细胞免疫！考试经常在这挖坑',
     '["免疫学", "学习笔记"]', 20, 5, false, false, '2026-06-10 09:00:00+08'),

    ('post_seed_011', seed_author, 'PCR达人',
     'PCR的几种变体，题目里经常混淆：\n\n- PCR：普通DNA扩增\n- RT-PCR：逆转录PCR，RNA→cDNA→PCR，看基因表达的\n- qPCR：实时荧光定量，看着曲线涨\n- RT-qPCR：逆转录+实时定量，新冠核酸测的就是这个\n\n注意：早期文献里RT-PCR有时也指Real-time PCR，要看上下文！别被坑了',
     '["分子生物学", "PCR"]', 16, 3, false, false, '2026-06-12 18:30:00+08'),

    ('post_seed_012', seed_author, '进化论粉丝',
     'Hardy-Weinberg平衡，公式简单但做题容易错\n\n五个条件：没突变、没选择、没迁移、无限大种群、随机交配\n\n公式：p²+2pq+q²=1\n\n举个真题：隐性病发病率q²=1/10000，求携带者频率\nq=1/100，p≈99/100，2pq≈2/100=1/50\n意思是每50个人里就有1个携带者，比例其实挺高的',
     '["遗传学", "群体遗传"]', 13, 2, false, false, '2026-06-15 10:45:00+08'),

    ('post_seed_013', seed_author, '实验小白',
     '虚拟实验室那个叶绿体色素提取分离的实验，做完终于懂了\n\n之前一直不理解为什么提取用无水乙醇、分离用层析液\n\n其实原理很简单：\n- 提取：色素溶于有机溶剂（无水乙醇）\n- 分离：纸层析，不同色素溶解度不同，扩散速度不同\n\n四条带从上到下：胡萝卜素（橙黄）、叶黄素（黄）、叶绿素a（蓝绿）、叶绿素b（黄绿）\n溶解度越大跑越快，越在上面',
     '["虚拟实验室", "光合作用"]', 9, 1, false, false, '2026-06-18 14:20:00+08'),

    ('post_seed_014', seed_author, '考前焦虑患者',
     '离联赛还有30天，正确率卡在70%上不去了，急死了\n\n学情诊断说我薄弱的是"细胞信号转导"和"基因表达调控"，但这俩模块太抽象了，看书看不进去\n\n有人用过AI导师吗？效果怎么样？或者有没有什么好的复习方法推荐？',
     '["求助", "备考"]', 7, 4, false, false, '2026-06-20 21:10:00+08'),

    ('post_seed_015', seed_author, '知识卡片收藏家',
     '用FSRS卡片复习了一个月，知识掌握度从45%涨到82%，分享一下\n\n我的节奏：每天20张新卡+100张复习卡，雷打不动\n\n关键：自评要诚实，模糊的就选"困难"，别图爽选"简单"\n\n数据：\n复习次数1247次\n平均间隔从1天涨到12天\n掌握度45%→82%\n\n间隔重复真的有用，但坚持最重要。中间断了几天就感觉退步了',
     '["FSRS", "知识卡片"]', 25, 6, false, false, '2026-06-22 08:30:00+08'),

    ('post_seed_016', seed_author, '细胞器观察员',
     '线粒体和叶绿体对比，两个半自主细胞器\n\n相同点：都有双膜、环状DNA、70S核糖体（原核型）\n\n不同：\n线粒体——内膜内折成嵴，有氧呼吸产ATP\n叶绿体——内膜平滑，有类囊体，光合作用产糖\n\n内共生学说证据就是这三点：双膜+环状DNA+70S核糖体\n说明它们都起源于被原始真核细胞吞噬的原核生物',
     '["细胞生物学", "细胞器"]', 18, 4, false, false, '2026-06-24 11:00:00+08'),

    ('post_seed_017', seed_author, '神经冲动迷',
     '动作电位的"全或无"定律，很多人理解错了\n\n不是说所有神经元动作电位幅度都一样\n而是：同一个神经元，要么不产生（没到阈值），要么产生固定幅度（到了阈值）\n\n阈下刺激只有局部电位，可以总和\n阈上刺激幅度不变，但频率增加\n\n强刺激=更多神经元被募集+单个神经元放电频率增加\n不是单个动作电位幅度变大！',
     '["神经系统", "学习笔记"]', 14, 3, false, false, '2026-06-26 15:30:00+08'),

    ('post_seed_018', seed_author, 'AI导师体验官',
     '试了下AI导师，问"为什么减数分裂要有交叉互换"，回答得挺清楚的\n\n交叉互换在前期I的粗线期，同源染色体的非姐妹染色单体交换片段\n\n生物学意义是增加遗传多样性，进化上给自然选择提供更多素材\n\n换个模式用"达尔文视角"讲，理解更深了。推荐试试',
     '["AI导师", "体验"]', 10, 2, false, false, '2026-06-27 09:15:00+08'),

    ('post_seed_019', seed_author, '生物学霸君',
     '联赛倒计时7天，分享我的冲刺计划\n\nD7-D5：错题本清零，FSRS复习所有到期错题\nD4-D3：模考2套，限时150分钟，当正式考试做\nD2：知识图谱过一遍，重点看学情诊断标红的模块\nD1：只看笔记和卡片，不刷新题，保持手感\n\n每天作息：\n早7-8错题复习\n上午9-11:30模考/专项\n下午2-4弱项突破\n晚上7-9 AI导师答疑\n\n一起加油！',
     '["备考", "计划"]', 23, 5, true, false, '2026-06-27 20:00:00+08'),

    ('post_seed_020', seed_author, '生物科普爱好者',
     '冷知识：为什么线粒体只通过母系遗传？\n\n受精的时候精子只提供细胞核（23条染色体），线粒体几乎全来自卵子的细胞质\n\n所以你的线粒体DNA是你妈的，你妈的是你外婆的……\n\n科学家顺着这个追溯出"线粒体夏娃"——所有现代人的母系共同祖先，大概20万年前在非洲\n\n不是说当时只有她一个女性，是其他女性的母系后代在演化中灭绝了\n\nY染色体反过来，只通过父系遗传，可以追溯"Y染色体亚当"',
     '["科普", "遗传学"]', 21, 4, false, false, '2026-06-28 10:00:00+08');

  -- 如需更新已有帖子内容，删除旧数据后重新运行:
  -- DELETE FROM community_posts WHERE id LIKE 'post_seed_%';
  -- 然后重新执行本 INSERT 语句
  RAISE NOTICE '已插入 20 条种子帖（自然版）';
END $$;


-- ============================================================
-- 6. 索引补充
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_feedbacks_created ON feedbacks(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cr_appeals_user ON cr_appeals(user_id);
CREATE INDEX IF NOT EXISTS idx_cr_appeals_status ON cr_appeals(status);
CREATE INDEX IF NOT EXISTS idx_profiles_user_group ON profiles(user_group);

-- ──────────────────────────────────────────────────────────
-- Data API 授权（2026-10-30 起新建表必须显式 GRANT，否则 Data API 401）：本文件授权块，幂等可重跑。
-- 模板取自 Supabase 官方邮件：anon 只读 / authenticated+service_role 读写；
-- 行级隔离由 RLS 策略负责，GRANT 只解决 Data API 可达性。
-- ──────────────────────────────────────────────────────────
GRANT SELECT ON public.feedbacks TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.feedbacks TO authenticated, service_role;
GRANT SELECT ON public.cr_appeals TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.cr_appeals TO authenticated, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

-- ============================================================
-- >>> SOURCE: sql/migration_v3_security.sql
-- ============================================================

-- ============================================================
-- TATABOX — 安全审计修复（migration_v3）
-- 适用 Supabase SQL Editor
-- ============================================================
-- [幂等改造] Issue #143
-- 已确认本文件幂等：ADD COLUMN IF NOT EXISTS / CREATE OR REPLACE FUNCTION /
-- DROP VIEW IF EXISTS + CREATE VIEW / DROP POLICY IF EXISTS + CREATE POLICY /
-- DROP TRIGGER IF EXISTS + CREATE TRIGGER / CREATE INDEX IF NOT EXISTS。
-- 仅加注释说明，未改动任何业务逻辑。
-- ============================================================
-- 修复 4 个高风险问题：
--   1. handle_new_user 触发器不写 email/device_id
--   2. 客户端可改 email/user_key/user_group（绕过 admin 流程）
--   3. profiles 表无匿名可读视图（UI 取不到昵称）
--   4. teacher 模式 user_key 查询需要专用函数（避免 RLS 冲突）
-- ============================================================


-- ============================================================
-- 1. 修复 handle_new_user 触发器，补写 email/device_id/user_group
-- ============================================================

-- 1.1 先补齐缺失列（如果 schema.sql 没建）
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS device_id TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS user_key TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS user_group TEXT DEFAULT 'member';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS cr INT DEFAULT 50;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS current_streak INT DEFAULT 0;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
BEGIN
  INSERT INTO public.profiles (id, username, display_name, email, device_id, user_group, cr)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'username', split_part(NEW.email, '@', 1)),
    COALESCE(NEW.raw_user_meta_data->>'display_name', split_part(NEW.email, '@', 1)),
    NEW.email,
    NEW.raw_user_meta_data->>'device_id',
    COALESCE(NEW.raw_user_meta_data->>'user_group', 'member'),
    50
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    username = EXCLUDED.username,
    display_name = EXCLUDED.display_name;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;


-- ============================================================
-- 2. 创建 public_profiles 视图（仅暴露非敏感字段）
--    UI 渲染其他用户信息时统一读这个视图
--    security_invoker = off → 用 owner 权限（postgres）读 profiles
--    但视图只 select 公开列，email/user_key 物理上不暴露
-- ============================================================
DROP VIEW IF EXISTS public.public_profiles;
CREATE VIEW public.public_profiles AS
SELECT
  id,
  username,
  display_name,
  avatar_url,
  bio_score,
  user_group,
  cr,
  created_at
FROM public.profiles;

ALTER VIEW public.public_profiles SET (security_invoker = off);
GRANT SELECT ON public.public_profiles TO anon, authenticated;


-- ============================================================
-- 3. 收紧 profiles 表 RLS + 触发器兜底
--    策略：
--      SELECT 保持 USING (true) 以兼容现有查询
--            （但代码层 select 列表必须不包含 email/user_key）
--      INSERT 禁止（由 handle_new_user 触发器写入）
--      UPDATE 触发器拦截敏感字段：email/user_key/user_group/id/created_at
-- ============================================================

-- 3.1 清理旧策略
DROP POLICY IF EXISTS profiles_select_policy ON profiles;
DROP POLICY IF EXISTS profiles_insert_policy ON profiles;
DROP POLICY IF EXISTS profiles_update_policy ON profiles;
DROP POLICY IF EXISTS profiles_select_own ON profiles;
DROP POLICY IF EXISTS profiles_update_own ON profiles;

-- 3.2 SELECT：所有人可读（保持现有功能，敏感字段靠视图 + 触发器保护）
CREATE POLICY profiles_select_all ON profiles
  FOR SELECT TO anon, authenticated
  USING (true);

-- 3.3 INSERT：不创建策略 = 禁止客户端直接插入
--      （只能由 handle_new_user 触发器以 SECURITY DEFINER 角色写入）

-- 3.4 UPDATE：本人可更新自己的非敏感字段（触发器会拦截敏感字段）
CREATE POLICY profiles_update_own ON profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- 3.5 DELETE：禁止（账号删除走 Supabase auth.admin API）


-- ============================================================
-- 4. 触发器：禁止客户端绕过 RLS 修改敏感字段
-- ============================================================
CREATE OR REPLACE FUNCTION public.profile_protect_sensitive()
RETURNS trigger AS $$
BEGIN
  -- email 只能由服务端（handle_new_user/service_role）设置
  IF NEW.email IS DISTINCT FROM OLD.email THEN
    IF current_setting('role', true) NOT IN ('service_role', 'supabase_admin') THEN
      NEW.email := OLD.email;
    END IF;
  END IF;

  -- user_key 只能由服务端设置（教师后台写入 user_key）
  IF NEW.user_key IS DISTINCT FROM OLD.user_key THEN
    IF current_setting('role', true) NOT IN ('service_role', 'supabase_admin') THEN
      NEW.user_key := OLD.user_key;
    END IF;
  END IF;

  -- user_group 只能由 admin (service_role) 升级
  IF NEW.user_group IS DISTINCT FROM OLD.user_group THEN
    IF current_setting('role', true) NOT IN ('service_role', 'supabase_admin') THEN
      NEW.user_group := OLD.user_group;
    END IF;
  END IF;

  -- id / created_at 永远不能改
  NEW.id := OLD.id;
  NEW.created_at := OLD.created_at;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS profile_protect ON profiles;
CREATE TRIGGER profile_protect
  BEFORE UPDATE ON profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.profile_protect_sensitive();


-- ============================================================
-- 5. 教师 user_key 查询函数（SECURITY DEFINER 绕过 RLS）
--    教师需要通过 8 位 user_key 查到学生公开信息
--    函数只返回非敏感字段
-- ============================================================
CREATE OR REPLACE FUNCTION public.get_student_by_key(p_user_key text)
RETURNS TABLE(
  id uuid,
  username text,
  display_name text,
  avatar_url text,
  bio_score int,
  total_answered int,
  total_correct int,
  accuracy numeric,
  current_streak int,
  updated_at timestamptz
) AS $$
BEGIN
  RETURN QUERY
  SELECT
    p.id, p.username, p.display_name, p.avatar_url,
    p.bio_score, p.total_answered, p.total_correct,
    p.accuracy, p.current_streak, p.updated_at
  FROM public.profiles p
  WHERE UPPER(p.user_key) = UPPER(p_user_key)
  LIMIT 1;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

GRANT EXECUTE ON FUNCTION public.get_student_by_key(text) TO authenticated;


-- ============================================================
-- 6. 增加关键索引
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_profiles_username_lower ON profiles (LOWER(username));
CREATE INDEX IF NOT EXISTS idx_profiles_email_lower ON profiles (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_profiles_user_key ON profiles (user_key) WHERE user_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_profiles_user_group ON profiles (user_group) WHERE user_group != 'member';


-- ============================================================
-- 7. 前端迁移指引
-- ============================================================
-- 读取其他用户公开信息时，用 .from('public_profiles') 代替 .from('profiles')
--   .select('id, username, display_name, avatar_url, ...')
-- 读取自己的完整 profile，用 .from('profiles').eq('id', myId) （select 不带 email/user_key）
-- 教师查学生改用 RPC：sb.rpc('get_student_by_key', { p_user_key: key })
-- ============================================================

-- ============================================================
-- >>> SOURCE: sql/incremental_update.sql
-- ============================================================

-- ============================================================
-- TATABOX — 增量更新 SQL（直接粘贴到 Supabase SQL Editor 运行）
-- 包含：user_group 列、ebook_pdfs 表、Storage Bucket、RLS 策略、
--       community 表、daily_checkins 表、achievements 表、streak 字段
-- 健壮版：每个语句独立容错，可重复运行，不会因单点失败导致整体崩溃
-- ============================================================
-- [幂等改造] Issue #143
-- 已确认本文件幂等：CREATE EXTENSION/TABLE/INDEX 均带 IF NOT EXISTS；
-- 列增改用 DO 块 + information_schema.columns 判断 + EXCEPTION 兜底；
-- RLS 策略全部置于 DO 块 + pg_policies 判断内；CREATE OR REPLACE FUNCTION /
-- DROP TRIGGER/DROP FUNCTION IF EXISTS + CREATE TRIGGER / DELETE / UPDATE
-- 均为自然幂等。仅加注释说明，未改动任何业务逻辑。
-- ============================================================

-- 0. 启用必要扩展
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
-- gen_random_uuid() 在 PG13+ 内置可用，无需扩展；
-- uuid-ossp 提供 uuid_generate_v4() 作为后备

-- ============================================================
-- 1. profiles 表添加 user_group 列
-- ============================================================
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'profiles' AND column_name = 'user_group' AND table_schema = 'public'
    ) THEN
        ALTER TABLE profiles ADD COLUMN user_group TEXT DEFAULT 'member';
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 profiles.user_group: %', SQLERRM;
END $$;

-- ============================================================
-- 1b. profiles 表添加 user_key 列（教师按密钥添加学生）
-- ============================================================
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'profiles' AND column_name = 'user_key' AND table_schema = 'public'
    ) THEN
        ALTER TABLE profiles ADD COLUMN user_key CHAR(8);
        CREATE INDEX IF NOT EXISTS idx_profiles_user_key ON profiles(user_key);
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 profiles.user_key: %', SQLERRM;
END $$;


-- ============================================================
-- 2. 创建 ebook_pdfs 表（管理员上传的电子书PDF元数据）
-- ============================================================
CREATE TABLE IF NOT EXISTS ebook_pdfs (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    author TEXT DEFAULT '',
    category TEXT DEFAULT '其他',
    file_path TEXT NOT NULL,
    uploaded_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- ebook_pdfs 索引
CREATE INDEX IF NOT EXISTS idx_ebook_pdfs_category ON ebook_pdfs(category);
CREATE INDEX IF NOT EXISTS idx_ebook_pdfs_uploaded_by ON ebook_pdfs(uploaded_by);

-- ebook_pdfs RLS 策略
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'ebook_pdfs' AND table_schema = 'public') THEN
        ALTER TABLE ebook_pdfs ENABLE ROW LEVEL SECURITY;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'ebook_pdfs_select' AND tablename = 'ebook_pdfs') THEN
            CREATE POLICY "ebook_pdfs_select" ON ebook_pdfs FOR SELECT USING (true);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'ebook_pdfs_insert' AND tablename = 'ebook_pdfs') THEN
            CREATE POLICY "ebook_pdfs_insert" ON ebook_pdfs FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'ebook_pdfs_delete' AND tablename = 'ebook_pdfs') THEN
            CREATE POLICY "ebook_pdfs_delete" ON ebook_pdfs FOR DELETE USING (auth.uid() IS NOT NULL);
        END IF;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 ebook_pdfs RLS: %', SQLERRM;
END $$;

-- ============================================================
-- 3. 创建 community 相关表
-- ============================================================
CREATE TABLE IF NOT EXISTS community_posts (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    author_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    tags JSONB DEFAULT '[]'::jsonb,
    like_count INTEGER DEFAULT 0,
    comment_count INTEGER DEFAULT 0,
    is_pinned BOOLEAN DEFAULT false,
    is_deleted BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS community_post_likes (
    post_id TEXT NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (post_id, user_id)
);

CREATE TABLE IF NOT EXISTS community_comments (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    post_id TEXT NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
    author_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    is_deleted BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS community_mutes (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    reason TEXT DEFAULT '',
    muted_by TEXT NOT NULL,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- community 索引
CREATE INDEX IF NOT EXISTS idx_posts_author ON community_posts(author_id);
CREATE INDEX IF NOT EXISTS idx_posts_created ON community_posts(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_comments_post ON community_comments(post_id, created_at);

-- community RLS 策略（统一在一个 DO 块中，先检查表是否存在）
DO $$
BEGIN
    -- community_posts
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'community_posts' AND table_schema = 'public') THEN
        ALTER TABLE community_posts ENABLE ROW LEVEL SECURITY;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'posts_select' AND tablename = 'community_posts') THEN
            CREATE POLICY "posts_select" ON community_posts FOR SELECT USING (true);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'posts_insert' AND tablename = 'community_posts') THEN
            CREATE POLICY "posts_insert" ON community_posts FOR INSERT WITH CHECK (auth.uid() = author_id);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'posts_update' AND tablename = 'community_posts') THEN
            CREATE POLICY "posts_update" ON community_posts FOR UPDATE USING (auth.uid() = author_id);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'posts_delete' AND tablename = 'community_posts') THEN
            CREATE POLICY "posts_delete" ON community_posts FOR DELETE USING (auth.uid() = author_id);
        END IF;
    END IF;

    -- community_post_likes
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'community_post_likes' AND table_schema = 'public') THEN
        ALTER TABLE community_post_likes ENABLE ROW LEVEL SECURITY;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'likes_select' AND tablename = 'community_post_likes') THEN
            CREATE POLICY "likes_select" ON community_post_likes FOR SELECT USING (true);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'likes_insert' AND tablename = 'community_post_likes') THEN
            CREATE POLICY "likes_insert" ON community_post_likes FOR INSERT WITH CHECK (auth.uid() = user_id);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'likes_delete' AND tablename = 'community_post_likes') THEN
            CREATE POLICY "likes_delete" ON community_post_likes FOR DELETE USING (auth.uid() = user_id);
        END IF;
    END IF;

    -- community_comments
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'community_comments' AND table_schema = 'public') THEN
        ALTER TABLE community_comments ENABLE ROW LEVEL SECURITY;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'comments_select' AND tablename = 'community_comments') THEN
            CREATE POLICY "comments_select" ON community_comments FOR SELECT USING (true);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'comments_insert' AND tablename = 'community_comments') THEN
            CREATE POLICY "comments_insert" ON community_comments FOR INSERT WITH CHECK (auth.uid() = author_id);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'comments_delete' AND tablename = 'community_comments') THEN
            CREATE POLICY "comments_delete" ON community_comments FOR DELETE USING (auth.uid() = author_id);
        END IF;
    END IF;

    -- community_mutes
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'community_mutes' AND table_schema = 'public') THEN
        ALTER TABLE community_mutes ENABLE ROW LEVEL SECURITY;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'mutes_select' AND tablename = 'community_mutes') THEN
            CREATE POLICY "mutes_select" ON community_mutes FOR SELECT USING (true);
        END IF;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 community RLS: %', SQLERRM;
END $$;

-- ============================================================
-- 4. 确保 profiles 触发器存在（自动创建 profile）
-- ============================================================
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
DROP FUNCTION IF EXISTS public.handle_new_user();

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
BEGIN
    INSERT INTO public.profiles (id, username, display_name, user_group)
    VALUES (
        NEW.id,
        COALESCE(NEW.raw_user_meta_data->>'username', split_part(NEW.email, '@', 1)),
        COALESCE(NEW.raw_user_meta_data->>'display_name', split_part(NEW.email, '@', 1)),
        'member'
    )
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================================
-- 5. 邮箱验证触发器：用户确认邮箱后自动升级为 verified
-- ============================================================
DROP TRIGGER IF EXISTS on_email_confirmed ON auth.users;
DROP FUNCTION IF EXISTS public.handle_email_verified();

CREATE OR REPLACE FUNCTION public.handle_email_verified()
RETURNS trigger AS $$
BEGIN
    IF NEW.email NOT LIKE '%@bioquest.local' THEN
        UPDATE public.profiles
        SET user_group = CASE
            WHEN user_group IN ('member', 'guest') THEN 'verified'
            ELSE user_group
        END
        WHERE id = NEW.id AND user_group IN ('member', 'guest');
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE TRIGGER on_email_confirmed
    AFTER UPDATE OF email_confirmed_at ON auth.users
    FOR EACH ROW
    WHEN (NEW.email_confirmed_at IS NOT NULL AND OLD.email_confirmed_at IS NULL)
    EXECUTE FUNCTION public.handle_email_verified();

-- ============================================================
-- 6. 将已有的已验证邮箱用户升级为 verified
-- ============================================================
DO $$
BEGIN
    UPDATE public.profiles
    SET user_group = 'verified'
    WHERE id IN (
        SELECT au.id FROM auth.users au
        WHERE au.email_confirmed_at IS NOT NULL
          AND au.email NOT LIKE '%@bioquest.local'
    )
    AND user_group = 'member';
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 verified 升级: %', SQLERRM;
END $$;

-- ============================================================
-- 7. 创建打卡表 daily_checkins
-- ============================================================
CREATE TABLE IF NOT EXISTS daily_checkins (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    checkin_date DATE NOT NULL,
    streak_count INTEGER DEFAULT 1,
    created_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE(user_id, checkin_date)
);

-- 打卡表索引
CREATE INDEX IF NOT EXISTS idx_checkins_user_date ON daily_checkins(user_id, checkin_date DESC);

-- 打卡表 RLS
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'daily_checkins' AND table_schema = 'public') THEN
        ALTER TABLE daily_checkins ENABLE ROW LEVEL SECURITY;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'checkins_select' AND tablename = 'daily_checkins') THEN
            CREATE POLICY "checkins_select" ON daily_checkins FOR SELECT USING (auth.uid() = user_id);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'checkins_insert' AND tablename = 'daily_checkins') THEN
            CREATE POLICY "checkins_insert" ON daily_checkins FOR INSERT WITH CHECK (auth.uid() = user_id);
        END IF;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 daily_checkins RLS: %', SQLERRM;
END $$;

-- ============================================================
-- 8. profiles 表添加 streak 字段
-- ============================================================
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'profiles' AND column_name = 'current_streak' AND table_schema = 'public'
    ) THEN
        ALTER TABLE profiles ADD COLUMN current_streak INTEGER DEFAULT 0;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 profiles.current_streak: %', SQLERRM;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'profiles' AND column_name = 'longest_streak' AND table_schema = 'public'
    ) THEN
        ALTER TABLE profiles ADD COLUMN longest_streak INTEGER DEFAULT 0;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 profiles.longest_streak: %', SQLERRM;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'profiles' AND column_name = 'last_checkin' AND table_schema = 'public'
    ) THEN
        ALTER TABLE profiles ADD COLUMN last_checkin DATE;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 profiles.last_checkin: %', SQLERRM;
END $$;

-- 更新最长连续打卡记录触发器
CREATE OR REPLACE FUNCTION public.update_longest_streak()
RETURNS trigger AS $$
BEGIN
    IF NEW.current_streak > COALESCE(OLD.current_streak, 0) THEN
        UPDATE profiles SET longest_streak = NEW.current_streak WHERE id = NEW.id;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS on_streak_updated ON profiles;
DO $$
BEGIN
    CREATE TRIGGER on_streak_updated
        AFTER UPDATE OF current_streak ON profiles
        FOR EACH ROW
        WHEN (NEW.current_streak > COALESCE(OLD.current_streak, 0))
        EXECUTE FUNCTION public.update_longest_streak();
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 on_streak_updated 触发器: %', SQLERRM;
END $$;

-- ============================================================
-- 9. 创建成就表 achievements
-- ============================================================
CREATE TABLE IF NOT EXISTS achievements (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    achievement_key TEXT NOT NULL,
    achievement_name TEXT NOT NULL,
    achievement_desc TEXT NOT NULL,
    achievement_icon TEXT DEFAULT '',
    achievement_tier TEXT DEFAULT 'iron',
    achievement_category TEXT DEFAULT '',
    created_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE(user_id, achievement_key)
);

-- 成就表索引
CREATE INDEX IF NOT EXISTS idx_achievements_user ON achievements(user_id);
CREATE INDEX IF NOT EXISTS idx_achievements_tier ON achievements(user_id, achievement_tier);

-- 成就表 RLS（先检查表是否存在，再启用 RLS 和创建策略）
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'achievements' AND table_schema = 'public') THEN
        ALTER TABLE achievements ENABLE ROW LEVEL SECURITY;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'achievements_select' AND tablename = 'achievements') THEN
            CREATE POLICY "achievements_select" ON achievements FOR SELECT USING (auth.uid() = user_id);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'achievements_insert' AND tablename = 'achievements') THEN
            CREATE POLICY "achievements_insert" ON achievements FOR INSERT WITH CHECK (auth.uid() = user_id);
        END IF;
    ELSE
        RAISE NOTICE 'achievements 表不存在，跳过 RLS 设置';
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 achievements RLS: %', SQLERRM;
END $$;

-- ============================================================
-- 完成！接下来还需要在 Supabase 界面手动操作：
--
-- 1. 创建 Storage Bucket：
--    Dashboard → Storage → New Bucket → 名称输入 bioquest-ebooks → 关闭 Public → Create
--
-- 2. 开启邮箱确认（支持邮箱验证功能）：
--    Dashboard → Authentication → Providers → Email → 打开 "Confirm email"
--    注意：开启后，用真实邮箱注册的用户需要验证邮箱才能登录；
--    仅用用户名注册（不填邮箱）的用户不受影响。
--
-- 3. 设置自己为管理员（把下面的 YOUR_USER_ID 替换为你的用户ID）：
--    可在 Authentication → Users 中找到你的用户 UUID
--
-- 用户组体系：admin > premium > verified > member > guest
--   - admin: 管理员，后台管理权限
--   - premium: 高级会员，数据分析等高级功能
--   - verified: 认证会员，通过邮箱验证自动获得
--   - member: 普通会员，注册即可获得
--   - guest: 访客，未登录用户
-- ============================================================

-- 取消下面这行的注释并替换 YOUR_USER_ID 来设置管理员
-- UPDATE profiles SET user_group = 'admin' WHERE id = 'YOUR_USER_ID';

-- ============================================================
-- 10. 管理员 RLS 策略：允许 admin 用户组更新/删除其他用户的 profiles
-- ============================================================
DO $$
BEGIN
    -- 管理员可更新任何用户的 profile
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'profiles_admin_update' AND tablename = 'profiles') THEN
        CREATE POLICY "profiles_admin_update" ON profiles FOR UPDATE
            USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.user_group = 'admin'));
    END IF;

    -- 管理员可删除任何用户的 profile
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'profiles_admin_delete' AND tablename = 'profiles') THEN
        CREATE POLICY "profiles_admin_delete" ON profiles FOR DELETE
            USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.user_group = 'admin'));
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过管理员 RLS 策略: %', SQLERRM;
END $$;

-- ============================================================
-- 11. cards / questions 表的 INSERT/UPDATE/DELETE 策略（允许管理员操作）
-- ============================================================
DO $$
BEGIN
    -- cards 表：允许任何人插入（初始数据导入用，后续可收紧）
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'cards_public_insert' AND tablename = 'cards') THEN
        CREATE POLICY "cards_public_insert" ON cards FOR INSERT WITH CHECK (true);
    END IF;

    -- cards 表：管理员可更新
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'cards_admin_update' AND tablename = 'cards') THEN
        CREATE POLICY "cards_admin_update" ON cards FOR UPDATE USING (
            EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.user_group = 'admin')
        );
    END IF;

    -- cards 表：管理员可删除
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'cards_admin_delete' AND tablename = 'cards') THEN
        CREATE POLICY "cards_admin_delete" ON cards FOR DELETE USING (
            EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.user_group = 'admin')
        );
    END IF;

    -- questions 表：允许任何人插入（初始数据导入用，后续可收紧）
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'questions_public_insert' AND tablename = 'questions') THEN
        CREATE POLICY "questions_public_insert" ON questions FOR INSERT WITH CHECK (true);
    END IF;

    -- questions 表：管理员可更新
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'questions_admin_update' AND tablename = 'questions') THEN
        CREATE POLICY "questions_admin_update" ON questions FOR UPDATE USING (
            EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.user_group = 'admin')
        );
    END IF;

    -- questions 表：管理员可删除
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'questions_admin_delete' AND tablename = 'questions') THEN
        CREATE POLICY "questions_admin_delete" ON questions FOR DELETE USING (
            EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.user_group = 'admin')
        );
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 cards/questions RLS 策略: %', SQLERRM;
END $$;

-- ============================================================
-- 12. 清理测试数据和重复数据
-- ============================================================

-- 删除测试题目
DELETE FROM questions WHERE id IN ('q_test999', 'q_batch_a', 'q_batch_b', 'q_000NaN');

-- 删除重复的卡片（保留 ID 最小的 200 条，删除多余的）
-- 容错：cards 表可能尚未创建，跳过而非中断整个脚本
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'cards' AND table_schema = 'public') THEN
        DELETE FROM cards WHERE id NOT IN (
            SELECT id FROM cards ORDER BY id ASC LIMIT 200
        );
        RAISE NOTICE 'cards 表去重完成';
    ELSE
        RAISE NOTICE '跳过 cards 去重：cards 表不存在（请先运行 schema_safe.sql）';
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 cards 去重: %', SQLERRM;
END $$;

-- ============================================================
-- 13. 修复注册失败：profiles 表 device_id 列允许 NULL + 添加 email 列
-- ============================================================

-- 将 device_id 从 NOT NULL 改为允许 NULL，否则注册时触发器会因缺少 device_id 而失败
ALTER TABLE profiles ALTER COLUMN device_id DROP NOT NULL;

-- 添加 email 列（用于用户名登录时查找邮箱）
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'profiles' AND column_name = 'email' AND table_schema = 'public') THEN
    ALTER TABLE profiles ADD COLUMN email TEXT;
  END IF;
END $$;

-- 同时更新触发器，确保新用户注册时保存 email 和 device_id
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
BEGIN
  INSERT INTO public.profiles (id, username, display_name, email, device_id)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'username', split_part(NEW.email, '@', 1)),
    COALESCE(NEW.raw_user_meta_data->>'display_name', split_part(NEW.email, '@', 1)),
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'device_id', NULL)
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 删除刚才的测试用户
DELETE FROM profiles WHERE username = 'testuser_debug';
DELETE FROM auth.users WHERE email = 'testuser_debug@bioquest.local';

-- ============================================================
-- 14. 用户信用系统（CR）字段与日志表
-- ============================================================

-- profiles 表添加 cr 与 cr_updated_at 字段
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'profiles' AND column_name = 'cr' AND table_schema = 'public'
    ) THEN
        ALTER TABLE profiles ADD COLUMN cr INTEGER DEFAULT 50;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'profiles' AND column_name = 'cr_updated_at' AND table_schema = 'public'
    ) THEN
        ALTER TABLE profiles ADD COLUMN cr_updated_at TIMESTAMPTZ DEFAULT now();
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 profiles.cr 字段: %', SQLERRM;
END $$;

-- 初始化现有用户的 cr 为 50（如果为空）
UPDATE profiles SET cr = 50 WHERE cr IS NULL;

-- 创建 CR 日志表（审计用途）
CREATE TABLE IF NOT EXISTS cr_logs (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    amount INTEGER NOT NULL,
    reason TEXT NOT NULL,
    source TEXT DEFAULT 'manual',
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cr_logs_user ON cr_logs(user_id, created_at DESC);

-- cr_logs RLS
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'cr_logs' AND table_schema = 'public') THEN
        ALTER TABLE cr_logs ENABLE ROW LEVEL SECURITY;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'cr_logs_select_own' AND tablename = 'cr_logs') THEN
            CREATE POLICY "cr_logs_select_own" ON cr_logs FOR SELECT USING (auth.uid() = user_id);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'cr_logs_select_admin' AND tablename = 'cr_logs') THEN
            CREATE POLICY "cr_logs_select_admin" ON cr_logs FOR SELECT USING (
                EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.user_group = 'admin')
            );
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'cr_logs_insert' AND tablename = 'cr_logs') THEN
            CREATE POLICY "cr_logs_insert" ON cr_logs FOR INSERT WITH CHECK (auth.uid() = user_id);
        END IF;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 cr_logs RLS: %', SQLERRM;
END $$;

-- ============================================================
-- 15. 题目反馈表与用户建议反馈表
-- ============================================================

CREATE TABLE IF NOT EXISTS question_feedbacks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    question_id TEXT,
    question_text TEXT,
    issue_type TEXT,
    description TEXT,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_question_feedbacks_user ON question_feedbacks(user_id, created_at DESC);

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'question_feedbacks' AND table_schema = 'public') THEN
        ALTER TABLE question_feedbacks ENABLE ROW LEVEL SECURITY;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'question_feedbacks_select' AND tablename = 'question_feedbacks') THEN
            CREATE POLICY "question_feedbacks_select" ON question_feedbacks FOR SELECT USING (auth.uid() = user_id);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'question_feedbacks_insert' AND tablename = 'question_feedbacks') THEN
            CREATE POLICY "question_feedbacks_insert" ON question_feedbacks FOR INSERT WITH CHECK (auth.uid() = user_id);
        END IF;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 question_feedbacks RLS: %', SQLERRM;
END $$;

CREATE TABLE IF NOT EXISTS feedbacks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    type TEXT,
    content TEXT,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_feedbacks_user ON feedbacks(user_id, created_at DESC);

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'feedbacks' AND table_schema = 'public') THEN
        ALTER TABLE feedbacks ENABLE ROW LEVEL SECURITY;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'feedbacks_select' AND tablename = 'feedbacks') THEN
            CREATE POLICY "feedbacks_select" ON feedbacks FOR SELECT USING (auth.uid() = user_id);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'feedbacks_insert' AND tablename = 'feedbacks') THEN
            CREATE POLICY "feedbacks_insert" ON feedbacks FOR INSERT WITH CHECK (auth.uid() = user_id);
        END IF;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 feedbacks RLS: %', SQLERRM;
END $$;

-- ============================================================
-- 16. 自动调整 CR 的触发器（科学化信用体系）
--   - 建议反馈（feedbacks）按边际递减加分
--   - 题目举报/反馈不再自动扣分，改由前端消费 CR 并后续复核
-- ============================================================

CREATE OR REPLACE FUNCTION public.apply_cr_decay_and_adjust(
    p_user_id UUID,
    p_delta INTEGER,
    p_reason TEXT DEFAULT '自动调整'
)
RETURNS void AS $$
DECLARE
    v_current_cr INTEGER;
    v_last_update TIMESTAMPTZ;
    v_decayed_cr NUMERIC;
    v_lambda NUMERIC := 0.01005; -- 每日衰减约 1%
    v_new_cr INTEGER;
BEGIN
    SELECT cr, cr_updated_at INTO v_current_cr, v_last_update
    FROM public.profiles
    WHERE id = p_user_id;

    IF v_current_cr IS NULL THEN
        v_current_cr := 50;
    END IF;

    -- 应用自然衰减
    IF v_last_update IS NOT NULL THEN
        v_decayed_cr := v_current_cr * EXP(-v_lambda * EXTRACT(EPOCH FROM (now() - v_last_update)) / 86400.0);
    ELSE
        v_decayed_cr := v_current_cr;
    END IF;

    v_new_cr := GREATEST(0, ROUND(v_decayed_cr + p_delta));

    UPDATE public.profiles
    SET cr = v_new_cr,
        cr_updated_at = now()
    WHERE id = p_user_id;

    -- 记录审计日志
    BEGIN
        INSERT INTO public.cr_logs (user_id, amount, reason, source)
        VALUES (p_user_id, p_delta, p_reason, 'trigger');
    EXCEPTION WHEN OTHERS THEN
        -- 忽略日志表不存在的情况
        NULL;
    END;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 建议反馈触发器：边际递减加分
-- delta = base / (1 + beta * n^gamma)
CREATE OR REPLACE FUNCTION public.adjust_cr_on_feedback()
RETURNS trigger AS $$
DECLARE
    v_base INTEGER := 10;
    v_beta NUMERIC := 0.30;
    v_gamma NUMERIC := 1;
    v_window_days INTEGER := 30;
    v_count INTEGER;
    v_delta NUMERIC;
BEGIN
    IF TG_TABLE_NAME = 'feedbacks' THEN
        SELECT COUNT(*) INTO v_count
        FROM public.feedbacks
        WHERE user_id = NEW.user_id
          AND created_at >= now() - (v_window_days || ' days')::interval;

        v_delta := v_base / (1 + v_beta * POWER(v_count, v_gamma));
        PERFORM public.apply_cr_decay_and_adjust(NEW.user_id, ROUND(v_delta), '提交建议反馈');
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS on_question_feedback_created ON question_feedbacks;
-- 题目举报不再通过触发器自动扣分，改为前端消费 CR 机制

DROP TRIGGER IF EXISTS on_feedback_created ON feedbacks;
CREATE TRIGGER on_feedback_created
    AFTER INSERT ON feedbacks
    FOR EACH ROW EXECUTE FUNCTION public.adjust_cr_on_feedback();

-- ============================================================
-- 17. 基于 CR 自动升级用户组（仅 member/verified/premium 之间升降）
--   - CR >= 100 自动升级为 premium
--   - CR >= 50  自动升级为 verified
--   - CR < 50   降级为 member（admin 不受影响）
-- ============================================================

CREATE OR REPLACE FUNCTION public.upgrade_user_group_by_cr()
RETURNS trigger AS $$
BEGIN
    IF NEW.user_group = 'admin' THEN
        RETURN NEW;
    END IF;

    IF NEW.cr >= 100 AND NEW.user_group IN ('member', 'verified', 'guest') THEN
        NEW.user_group := 'premium';
    ELSIF NEW.cr >= 50 AND NEW.user_group IN ('member', 'guest') THEN
        NEW.user_group := 'verified';
    ELSIF NEW.cr < 50 AND NEW.user_group IN ('verified', 'premium') THEN
        NEW.user_group := 'member';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS on_cr_updated ON profiles;
CREATE TRIGGER on_cr_updated
    BEFORE UPDATE OF cr ON profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.upgrade_user_group_by_cr();

-- 初次运行：根据现有 CR 校正用户组
DO $$
BEGIN
    UPDATE profiles
    SET user_group = CASE
        WHEN cr >= 100 AND user_group != 'admin' THEN 'premium'
        WHEN cr >= 50 AND user_group NOT IN ('admin', 'premium') THEN 'verified'
        WHEN cr < 50 AND user_group NOT IN ('admin') THEN 'member'
        ELSE user_group
    END
    WHERE cr IS NOT NULL;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过用户组校正: %', SQLERRM;
END $$;

-- ============================================================
-- 18. CR 申诉表：用户可对不文明检测扣分发起申诉
-- ============================================================

CREATE TABLE IF NOT EXISTS cr_appeals (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    detected_word TEXT NOT NULL,
    amount INTEGER NOT NULL,
    reason TEXT NOT NULL,
    source TEXT DEFAULT 'community',
    status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    user_note TEXT DEFAULT '',
    admin_note TEXT DEFAULT '',
    created_at TIMESTAMPTZ DEFAULT now(),
    resolved_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_cr_appeals_user ON cr_appeals(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cr_appeals_status ON cr_appeals(status, created_at DESC);

-- cr_appeals RLS
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'cr_appeals' AND table_schema = 'public') THEN
        ALTER TABLE cr_appeals ENABLE ROW LEVEL SECURITY;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'cr_appeals_select_own' AND tablename = 'cr_appeals') THEN
            CREATE POLICY "cr_appeals_select_own" ON cr_appeals FOR SELECT USING (auth.uid() = user_id);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'cr_appeals_select_admin' AND tablename = 'cr_appeals') THEN
            CREATE POLICY "cr_appeals_select_admin" ON cr_appeals FOR SELECT USING (
                EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.user_group = 'admin')
            );
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'cr_appeals_insert' AND tablename = 'cr_appeals') THEN
            CREATE POLICY "cr_appeals_insert" ON cr_appeals FOR INSERT WITH CHECK (auth.uid() = user_id);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'cr_appeals_update_admin' AND tablename = 'cr_appeals') THEN
            CREATE POLICY "cr_appeals_update_admin" ON cr_appeals FOR UPDATE USING (
                EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.user_group = 'admin')
            );
        END IF;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 cr_appeals RLS: %', SQLERRM;
END $$;

-- ============================================================
-- 19. 复习推送：错题复习卡片（FSRS 状态云端同步）
-- ============================================================

CREATE TABLE IF NOT EXISTS review_cards (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    question_id TEXT NOT NULL,
    question_text TEXT DEFAULT '',
    subject TEXT DEFAULT '',
    concept TEXT DEFAULT '',
    difficulty TEXT DEFAULT 'medium',
    stability NUMERIC DEFAULT 0,
    fsrs_difficulty NUMERIC DEFAULT 5,
    last_review TIMESTAMPTZ,
    repetitions INTEGER DEFAULT 0,
    lapses INTEGER DEFAULT 0,
    due_date TIMESTAMPTZ DEFAULT now(),
    created_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE(user_id, question_id)
);

CREATE INDEX IF NOT EXISTS idx_review_cards_due ON review_cards(user_id, due_date);
CREATE INDEX IF NOT EXISTS idx_review_cards_question ON review_cards(question_id);

-- review_cards RLS
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'review_cards' AND table_schema = 'public') THEN
        ALTER TABLE review_cards ENABLE ROW LEVEL SECURITY;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'review_cards_select_own' AND tablename = 'review_cards') THEN
            CREATE POLICY "review_cards_select_own" ON review_cards FOR SELECT USING (auth.uid() = user_id);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'review_cards_insert_own' AND tablename = 'review_cards') THEN
            CREATE POLICY "review_cards_insert_own" ON review_cards FOR INSERT WITH CHECK (auth.uid() = user_id);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'review_cards_update_own' AND tablename = 'review_cards') THEN
            CREATE POLICY "review_cards_update_own" ON review_cards FOR UPDATE USING (auth.uid() = user_id);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'review_cards_delete_own' AND tablename = 'review_cards') THEN
            CREATE POLICY "review_cards_delete_own" ON review_cards FOR DELETE USING (auth.uid() = user_id);
        END IF;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 review_cards RLS: %', SQLERRM;
END $$;

-- ============================================================
-- 20. 问答悬赏
-- ============================================================

CREATE TABLE IF NOT EXISTS q_bounties (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    tags TEXT[] DEFAULT '{}',
    cr_reward INTEGER NOT NULL CHECK (cr_reward > 0),
    extra_reward INTEGER DEFAULT 0,
    status TEXT DEFAULT 'open' CHECK (status IN ('open', 'answered', 'expired', 'closed')),
    accepted_answer_id TEXT,
    answer_count INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT now(),
    expires_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS q_bounty_answers (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    bounty_id TEXT NOT NULL REFERENCES q_bounties(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    is_accepted BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_q_bounties_status ON q_bounties(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_q_bounties_user ON q_bounties(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_q_bounty_answers_bounty ON q_bounty_answers(bounty_id, created_at);

-- q_bounties RLS
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'q_bounties' AND table_schema = 'public') THEN
        ALTER TABLE q_bounties ENABLE ROW LEVEL SECURITY;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'q_bounties_select_all' AND tablename = 'q_bounties') THEN
            CREATE POLICY "q_bounties_select_all" ON q_bounties FOR SELECT USING (true);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'q_bounties_insert_own' AND tablename = 'q_bounties') THEN
            CREATE POLICY "q_bounties_insert_own" ON q_bounties FOR INSERT WITH CHECK (auth.uid() = user_id);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'q_bounties_update_own' AND tablename = 'q_bounties') THEN
            CREATE POLICY "q_bounties_update_own" ON q_bounties FOR UPDATE USING (auth.uid() = user_id);
        END IF;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 q_bounties RLS: %', SQLERRM;
END $$;

-- q_bounty_answers RLS
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'q_bounty_answers' AND table_schema = 'public') THEN
        ALTER TABLE q_bounty_answers ENABLE ROW LEVEL SECURITY;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'q_bounty_answers_select_all' AND tablename = 'q_bounty_answers') THEN
            CREATE POLICY "q_bounty_answers_select_all" ON q_bounty_answers FOR SELECT USING (true);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'q_bounty_answers_insert_own' AND tablename = 'q_bounty_answers') THEN
            CREATE POLICY "q_bounty_answers_insert_own" ON q_bounty_answers FOR INSERT WITH CHECK (auth.uid() = user_id);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'q_bounty_answers_update_bounty_owner' AND tablename = 'q_bounty_answers') THEN
            CREATE POLICY "q_bounty_answers_update_bounty_owner" ON q_bounty_answers FOR UPDATE USING (
                EXISTS (SELECT 1 FROM q_bounties WHERE q_bounties.id = q_bounty_answers.bounty_id AND q_bounties.user_id = auth.uid())
            );
        END IF;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 q_bounty_answers RLS: %', SQLERRM;
END $$;

-- ============================================================
-- 22. 智能错题管理 + 学习管理工具（阶段一）
-- ============================================================

-- 扩展 review_cards：增加错题管理所需字段
ALTER TABLE review_cards
    ADD COLUMN IF NOT EXISTS user_answer TEXT DEFAULT '',
    ADD COLUMN IF NOT EXISTS correct_answer TEXT DEFAULT '',
    ADD COLUMN IF NOT EXISTS analysis TEXT DEFAULT '',
    ADD COLUMN IF NOT EXISTS error_reason TEXT DEFAULT '',
    ADD COLUMN IF NOT EXISTS textbook_chapter TEXT DEFAULT '',
    ADD COLUMN IF NOT EXISTS knowledge_graph_nodes TEXT[] DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS image_url TEXT DEFAULT '',
    ADD COLUMN IF NOT EXISTS source TEXT DEFAULT 'practice';

CREATE INDEX IF NOT EXISTS idx_review_cards_concept ON review_cards(user_id, concept);
CREATE INDEX IF NOT EXISTS idx_review_cards_error_reason ON review_cards(user_id, error_reason);

-- 学习任务 / 待办清单
CREATE TABLE IF NOT EXISTS study_tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    priority TEXT DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
    status TEXT DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'done', 'archived')),
    due_date TIMESTAMPTZ,
    related_module TEXT DEFAULT '',
    related_concepts TEXT[] DEFAULT '{}',
    parent_task_id UUID REFERENCES study_tasks(id) ON DELETE CASCADE,
    sort_order INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_study_tasks_user_status ON study_tasks(user_id, status);
CREATE INDEX IF NOT EXISTS idx_study_tasks_due ON study_tasks(user_id, due_date);

-- 专注记录（番茄钟）
CREATE TABLE IF NOT EXISTS focus_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    task_id UUID REFERENCES study_tasks(id) ON DELETE SET NULL,
    duration INTEGER NOT NULL CHECK (duration > 0),
    start_time TIMESTAMPTZ DEFAULT now(),
    end_time TIMESTAMPTZ,
    is_completed BOOLEAN DEFAULT false,
    note TEXT DEFAULT '',
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_focus_sessions_user ON focus_sessions(user_id, start_time);

-- 学习笔记
CREATE TABLE IF NOT EXISTS notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    content TEXT DEFAULT '',
    related_concepts TEXT[] DEFAULT '{}',
    related_module TEXT DEFAULT '',
    tags TEXT[] DEFAULT '{}',
    is_pinned BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notes_user ON notes(user_id, updated_at DESC);

-- 课程表
CREATE TABLE IF NOT EXISTS schedules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT DEFAULT '我的课程表',
    is_default BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- 课程表条目
CREATE TABLE IF NOT EXISTS schedule_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    schedule_id UUID NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
    day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    subject TEXT NOT NULL,
    location TEXT DEFAULT '',
    teacher TEXT DEFAULT '',
    color TEXT DEFAULT '#5a7d5c',
    sort_order INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_schedule_items_schedule ON schedule_items(schedule_id, day_of_week, start_time);

-- RLS：study_tasks
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'study_tasks' AND table_schema = 'public') THEN
        ALTER TABLE study_tasks ENABLE ROW LEVEL SECURITY;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'study_tasks_own' AND tablename = 'study_tasks') THEN
            CREATE POLICY "study_tasks_own" ON study_tasks FOR ALL USING (auth.uid() = user_id);
        END IF;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 study_tasks RLS: %', SQLERRM;
END $$;

-- RLS：focus_sessions
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'focus_sessions' AND table_schema = 'public') THEN
        ALTER TABLE focus_sessions ENABLE ROW LEVEL SECURITY;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'focus_sessions_own' AND tablename = 'focus_sessions') THEN
            CREATE POLICY "focus_sessions_own" ON focus_sessions FOR ALL USING (auth.uid() = user_id);
        END IF;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 focus_sessions RLS: %', SQLERRM;
END $$;

-- RLS：notes
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'notes' AND table_schema = 'public') THEN
        ALTER TABLE notes ENABLE ROW LEVEL SECURITY;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'notes_own' AND tablename = 'notes') THEN
            CREATE POLICY "notes_own" ON notes FOR ALL USING (auth.uid() = user_id);
        END IF;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 notes RLS: %', SQLERRM;
END $$;

-- RLS：schedules / schedule_items
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'schedules' AND table_schema = 'public') THEN
        ALTER TABLE schedules ENABLE ROW LEVEL SECURITY;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'schedules_own' AND tablename = 'schedules') THEN
            CREATE POLICY "schedules_own" ON schedules FOR ALL USING (auth.uid() = user_id);
        END IF;
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'schedule_items' AND table_schema = 'public') THEN
        ALTER TABLE schedule_items ENABLE ROW LEVEL SECURITY;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'schedule_items_own' AND tablename = 'schedule_items') THEN
            CREATE POLICY "schedule_items_own" ON schedule_items FOR ALL USING (
                EXISTS (SELECT 1 FROM schedules WHERE schedules.id = schedule_items.schedule_id AND schedules.user_id = auth.uid())
            );
        END IF;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 schedules RLS: %', SQLERRM;
END $$;

-- ──────────────────────────────────────────────────────────
-- Data API 授权（2026-10-30 起新建表必须显式 GRANT，否则 Data API 401）：本文件授权块，幂等可重跑。
-- 模板取自 Supabase 官方邮件：anon 只读 / authenticated+service_role 读写；
-- 行级隔离由 RLS 策略负责，GRANT 只解决 Data API 可达性。
-- ──────────────────────────────────────────────────────────
GRANT SELECT ON public.ebook_pdfs TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.ebook_pdfs TO authenticated, service_role;
GRANT SELECT ON public.community_posts TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.community_posts TO authenticated, service_role;
GRANT SELECT ON public.community_post_likes TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.community_post_likes TO authenticated, service_role;
GRANT SELECT ON public.community_comments TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.community_comments TO authenticated, service_role;
GRANT SELECT ON public.community_mutes TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.community_mutes TO authenticated, service_role;
GRANT SELECT ON public.daily_checkins TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.daily_checkins TO authenticated, service_role;
GRANT SELECT ON public.achievements TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.achievements TO authenticated, service_role;
GRANT SELECT ON public.cr_logs TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.cr_logs TO authenticated, service_role;
GRANT SELECT ON public.question_feedbacks TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.question_feedbacks TO authenticated, service_role;
GRANT SELECT ON public.feedbacks TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.feedbacks TO authenticated, service_role;
GRANT SELECT ON public.cr_appeals TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.cr_appeals TO authenticated, service_role;
GRANT SELECT ON public.review_cards TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.review_cards TO authenticated, service_role;
GRANT SELECT ON public.q_bounties TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.q_bounties TO authenticated, service_role;
GRANT SELECT ON public.q_bounty_answers TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.q_bounty_answers TO authenticated, service_role;
GRANT SELECT ON public.study_tasks TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.study_tasks TO authenticated, service_role;
GRANT SELECT ON public.focus_sessions TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.focus_sessions TO authenticated, service_role;
GRANT SELECT ON public.notes TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.notes TO authenticated, service_role;
GRANT SELECT ON public.schedules TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.schedules TO authenticated, service_role;
GRANT SELECT ON public.schedule_items TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.schedule_items TO authenticated, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

-- ============================================================
-- >>> SOURCE: sql/migration_v4_password_reset.sql
-- ============================================================

-- ============================================================
-- TATABOX — 找回密码功能（无需邮件，user_key 验证）
-- 适用 Supabase SQL Editor
-- ============================================================
-- [幂等改造] Issue #143
-- 已确认本文件幂等：CREATE OR REPLACE FUNCTION / GRANT EXECUTE /
-- CREATE INDEX IF NOT EXISTS。仅加注释说明，未改动任何业务逻辑。
-- ============================================================
-- 1. 注册时自动生成 8 字符 user_key（如果还没有）
-- ============================================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
DECLARE
  v_user_key TEXT;
BEGIN
  -- 生成 8 字符 user_key：去除易混字符 (0/O/1/l/I)
  LOOP
    v_user_key := UPPER(
      SUBSTRING('ABCDEFGHJKMNPQRSTUVWXYZ23456789' FROM 1 + FLOOR(RANDOM() * 32) FOR 1) ||
      SUBSTRING('ABCDEFGHJKMNPQRSTUVWXYZ23456789' FROM 1 + FLOOR(RANDOM() * 32) FOR 1) ||
      SUBSTRING('ABCDEFGHJKMNPQRSTUVWXYZ23456789' FROM 1 + FLOOR(RANDOM() * 32) FOR 1) ||
      SUBSTRING('ABCDEFGHJKMNPQRSTUVWXYZ23456789' FROM 1 + FLOOR(RANDOM() * 32) FOR 1) ||
      SUBSTRING('ABCDEFGHJKMNPQRSTUVWXYZ23456789' FROM 1 + FLOOR(RANDOM() * 32) FOR 1) ||
      SUBSTRING('ABCDEFGHJKMNPQRSTUVWXYZ23456789' FROM 1 + FLOOR(RANDOM() * 32) FOR 1) ||
      SUBSTRING('ABCDEFGHJKMNPQRSTUVWXYZ23456789' FROM 1 + FLOOR(RANDOM() * 32) FOR 1) ||
      SUBSTRING('ABCDEFGHJKMNPQRSTUVWXYZ23456789' FROM 1 + FLOOR(RANDOM() * 32) FOR 1)
    );
    -- 唯一性兜底
    EXIT WHEN NOT EXISTS (SELECT 1 FROM profiles WHERE user_key = v_user_key);
  END LOOP;

  INSERT INTO public.profiles (id, username, display_name, email, device_id, user_group, user_key, cr)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'username', split_part(NEW.email, '@', 1)),
    COALESCE(NEW.raw_user_meta_data->>'display_name', split_part(NEW.email, '@', 1)),
    NEW.email,
    NEW.raw_user_meta_data->>'device_id',
    COALESCE(NEW.raw_user_meta_data->>'user_group', 'member'),
    v_user_key,
    50
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    username = EXCLUDED.username,
    display_name = EXCLUDED.display_name,
    -- 只在原 user_key 为空时填充
    user_key = COALESCE(profiles.user_key, EXCLUDED.user_key);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;


-- ============================================================
-- 2. 找回密码 RPC：username + user_key 验证 → 重置密码
--    兼容 Supabase 加密格式（crypt + gen_salt bf）
-- ============================================================
CREATE OR REPLACE FUNCTION public.reset_password_by_key(
  p_username TEXT,
  p_user_key TEXT,
  p_new_password TEXT
)
RETURNS TABLE(
  ok BOOLEAN,
  user_id UUID,
  error_msg TEXT
) AS $$
DECLARE
  v_user_id UUID;
  v_crypted TEXT;
BEGIN
  -- 1. 查找用户
  SELECT id INTO v_user_id
  FROM public.profiles
  WHERE LOWER(username) = LOWER(p_username)
    AND UPPER(user_key) = UPPER(p_user_key)
  LIMIT 1;

  IF v_user_id IS NULL THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, '用户名或 8 字符密钥不正确'::TEXT;
    RETURN;
  END IF;

  -- 2. 校验新密码强度（至少 6 位）
  IF LENGTH(p_new_password) < 6 THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, '新密码至少 6 位'::TEXT;
    RETURN;
  END IF;

  -- 3. 用 crypt() 加密新密码（Supabase auth.users.encrypted_password 格式）
  v_crypted := crypt(p_new_password, gen_salt('bf'));

  -- 4. 更新 auth.users.encrypted_password
  UPDATE auth.users
  SET encrypted_password = v_crypted,
      updated_at = NOW()
  WHERE id = v_user_id;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, '用户不存在'::TEXT;
    RETURN;
  END IF;

  -- 5. 记录审计日志（可选：写到 cr_logs）
  -- INSERT INTO cr_logs (...) VALUES (...);

  RETURN QUERY SELECT TRUE, v_user_id, NULL::TEXT;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth;

GRANT EXECUTE ON FUNCTION public.reset_password_by_key(TEXT, TEXT, TEXT) TO anon, authenticated;


-- ============================================================
-- 3. 查询自己的 user_key（如果忘了）
--    验证方式：username + 邮箱后 4 位
-- ============================================================
CREATE OR REPLACE FUNCTION public.recover_user_key(
  p_username TEXT,
  p_email_hint TEXT  -- 邮箱后缀，如 @gmail.com
)
RETURNS TABLE(
  ok BOOLEAN,
  user_key TEXT,
  error_msg TEXT
) AS $$
DECLARE
  v_user_key TEXT;
BEGIN
  -- 通过 username + email 后缀匹配（半验证）
  SELECT p.user_key INTO v_user_key
  FROM public.profiles p
  WHERE LOWER(p.username) = LOWER(p_username)
    AND LOWER(p.email) LIKE '%' || LOWER(p_email_hint)
  LIMIT 1;

  IF v_user_key IS NULL THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, '用户名或邮箱不匹配'::TEXT;
    RETURN;
  END IF;

  RETURN QUERY SELECT TRUE, v_user_key, NULL::TEXT;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

GRANT EXECUTE ON FUNCTION public.recover_user_key(TEXT, TEXT) TO anon, authenticated;


-- ============================================================
-- 4. 索引：加速 user_key 查找
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_profiles_user_key_upper ON profiles (UPPER(user_key)) WHERE user_key IS NOT NULL;

-- ============================================================
-- >>> SOURCE: sql/migration_v5_reports.sql
-- ============================================================

-- ============================================================
-- TATABOX Migration v5: 社区帖子举报功能
-- 创建 community_reports 表，允许用户举报帖子，管理员在后台查看
-- ============================================================
-- [幂等改造] Issue #143
-- 已确认本文件幂等：CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS
-- / DROP POLICY IF EXISTS + CREATE POLICY。仅加注释说明，未改动任何业务逻辑。
-- ============================================================

-- 举报表
CREATE TABLE IF NOT EXISTS community_reports (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  post_id TEXT NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
  reporter_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reason TEXT DEFAULT '',
  status TEXT DEFAULT 'pending', -- pending / dismissed / resolved
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(post_id, reporter_id) -- 每个用户对同一帖子只能举报一次
);

-- 索引
CREATE INDEX IF NOT EXISTS idx_reports_post ON community_reports(post_id);
CREATE INDEX IF NOT EXISTS idx_reports_status ON community_reports(status);
CREATE INDEX IF NOT EXISTS idx_reports_created ON community_reports(created_at DESC);

-- RLS 策略
ALTER TABLE community_reports ENABLE ROW LEVEL SECURITY;

-- 认证用户可以提交举报（INSERT）
DROP POLICY IF EXISTS "reports_insert" ON community_reports;
CREATE POLICY "reports_insert" ON community_reports
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = reporter_id);

-- 用户可以查看自己的举报（SELECT）
DROP POLICY IF EXISTS "reports_select_own" ON community_reports;
CREATE POLICY "reports_select_own" ON community_reports
  FOR SELECT TO authenticated
  USING (auth.uid() = reporter_id);

-- 管理员可以查看所有举报
DROP POLICY IF EXISTS "reports_select_admin" ON community_reports;
CREATE POLICY "reports_select_admin" ON community_reports
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.user_group = 'admin'
    )
  );

-- 管理员可以更新举报状态（dismiss/resolve）
DROP POLICY IF EXISTS "reports_update_admin" ON community_reports;
CREATE POLICY "reports_update_admin" ON community_reports
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.user_group = 'admin'
    )
  );

-- 管理员可以删除举报
DROP POLICY IF EXISTS "reports_delete_admin" ON community_reports;
CREATE POLICY "reports_delete_admin" ON community_reports
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.user_group = 'admin'
    )
  );

-- ──────────────────────────────────────────────────────────
-- Data API 授权（2026-10-30 起新建表必须显式 GRANT，否则 Data API 401）：本文件授权块，幂等可重跑。
-- 模板取自 Supabase 官方邮件：anon 只读 / authenticated+service_role 读写；
-- 行级隔离由 RLS 策略负责，GRANT 只解决 Data API 可达性。
-- ──────────────────────────────────────────────────────────
GRANT SELECT ON public.community_reports TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.community_reports TO authenticated, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

-- ============================================================
-- >>> SOURCE: sql/migration_v6_class_memberships.sql
-- ============================================================

-- ============================================================
-- TATABOX Migration V6 — 班级成员关系表（P0-3 修复 teacher.js localStorage）
-- 解决 PRD §5.11 T-1：「班级数据全部走 Supabase（删除 teacher.js localStorage 模拟）」
-- ============================================================
-- [幂等改造] Issue #143
-- 已确认本文件幂等：CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS
-- / RLS 策略用 DO 块 + 表存在性判断 + pg_policies 判断 + EXCEPTION 兜底。
-- 仅加注释说明，未改动任何业务逻辑。
-- ============================================================

-- 班级成员关系表：教师（任何登录用户）添加的学生列表
CREATE TABLE IF NOT EXISTS class_memberships (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    teacher_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    student_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    student_key TEXT,  -- 8 字符 user_key，便于在没有 student_id 时也能展示
    student_name TEXT, -- 冗余存储：避免每次都 JOIN profiles
    added_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE(teacher_id, student_id),
    UNIQUE(teacher_id, student_key)
);

-- 索引：按教师查询
CREATE INDEX IF NOT EXISTS idx_class_memberships_teacher ON class_memberships(teacher_id, added_at DESC);

-- RLS 策略：教师只能管理自己的班级成员关系
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'class_memberships' AND table_schema = 'public') THEN
        ALTER TABLE class_memberships ENABLE ROW LEVEL SECURITY;

        -- 教师可以查看自己添加的所有学生
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'class_memberships_select' AND tablename = 'class_memberships') THEN
            CREATE POLICY "class_memberships_select" ON class_memberships
                FOR SELECT USING (auth.uid() = teacher_id);
        END IF;

        -- 教师可以添加学生到自己的班级
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'class_memberships_insert' AND tablename = 'class_memberships') THEN
            CREATE POLICY "class_memberships_insert" ON class_memberships
                FOR INSERT WITH CHECK (auth.uid() = teacher_id);
        END IF;

        -- 教师可以删除自己班级中的学生
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'class_memberships_delete' AND tablename = 'class_memberships') THEN
            CREATE POLICY "class_memberships_delete" ON class_memberships
                FOR DELETE USING (auth.uid() = teacher_id);
        END IF;

        -- 教师可以更新自己班级中的备注（如 student_name 冗余字段）
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'class_memberships_update' AND tablename = 'class_memberships') THEN
            CREATE POLICY "class_memberships_update" ON class_memberships
                FOR UPDATE USING (auth.uid() = teacher_id);
        END IF;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 class_memberships RLS: %', SQLERRM;
END $$;

-- ============================================================
-- 验证：列出已创建的表（可选，部署后用于检查）
-- ============================================================
-- SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename = 'class_memberships';

-- ──────────────────────────────────────────────────────────
-- Data API 授权（2026-10-30 起新建表必须显式 GRANT，否则 Data API 401）：本文件授权块，幂等可重跑。
-- 模板取自 Supabase 官方邮件：anon 只读 / authenticated+service_role 读写；
-- 行级隔离由 RLS 策略负责，GRANT 只解决 Data API 可达性。
-- ──────────────────────────────────────────────────────────
GRANT SELECT ON public.class_memberships TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.class_memberships TO authenticated, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

-- ============================================================
-- >>> SOURCE: sql/migration_v6_security_hardening.sql
-- ============================================================

-- ============================================================
-- TATABOX — 迁移 v6：安全加固（P0-2 / S-003 / S-004）
-- 在 Supabase SQL Editor 中运行此文件（幂等，可重复执行）
-- ============================================================
-- [幂等改造] Issue #143
-- 已确认本文件幂等：DROP POLICY IF EXISTS + DO 块 + pg_policies 判断 +
-- EXCEPTION 兜底。仅加注释说明，未改动任何业务逻辑。
-- ============================================================
-- 修复内容：
--   1. 移除 cards/questions 的「匿名可写」INSERT 策略
--      （cards_public_insert / questions_public_insert / questions_insert_anon），
--      改为仅 admin 可写。题库写入统一走 service_role（server.py / 导入脚本），
--      前端 anon key 仅保留读权限 —— 满足「匿名写敏感表返回 403/401」。
--   2. 为 profiles 增加「禁止自提权」UPDATE 检查：
--      普通用户只能保持原 user_group 或升为 verified（邮箱验证流程需要），
--      无法自行改到 admin / premium 等特权组；管理员不受限。
-- ============================================================

-- ---------- 1. cards / questions：匿名 INSERT -> admin INSERT ----------
DROP POLICY IF EXISTS cards_public_insert ON cards;
DROP POLICY IF EXISTS questions_public_insert ON questions;
DROP POLICY IF EXISTS questions_insert_anon ON questions;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'cards_admin_insert' AND tablename = 'cards') THEN
        CREATE POLICY "cards_admin_insert" ON cards FOR INSERT WITH CHECK (
            EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.user_group = 'admin')
        );
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'questions_admin_insert' AND tablename = 'questions') THEN
        CREATE POLICY "questions_admin_insert" ON questions FOR INSERT WITH CHECK (
            EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.user_group = 'admin')
        );
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 cards/questions admin INSERT 策略: %', SQLERRM;
END $$;

-- ---------- 2. profiles：禁止普通用户自提权 ----------
-- ⚠️ 本节的 RESTRICTIVE 策略会误伤 admin/premium 的普通资料更新
--   （新行的 user_group 仍是 admin/premium，不在白名单内）。
--   v18 的 profile_protect 触发器已能阻止提权，v22 会移除本策略；
--   执行 v6 后请务必继续执行 migration_v22_profiles_policy_cleanup.sql。
-- 语义修正（M-04）：
--   1) 策略表达式不支持触发器语境里的 NEW.*，旧版 NEW.user_group 会抛语法错误，
--      被下方 EXCEPTION 静默吞掉，等同于策略从未创建；
--   2) 多条 FOR UPDATE 策略默认是 OR（permissive），旧版即使创建成功也无法收紧
--      既有 profiles_update_policy；必须显式写 AS RESTRICTIVE（AND 语义）。
-- WITH CHECK 中的裸列名即新行值：普通用户只能把 user_group 落在白名单内。
-- admin / premium 等特权组变更一律走 SECURITY DEFINER RPC（v15 TOTP、v20 管理员
-- 用户操作）或 service_role，二者绕过 RLS；更细的状态机由 v18 触发器兜底。
DO $$
BEGIN
    DROP POLICY IF EXISTS "profiles_no_elevation" ON profiles;
    CREATE POLICY "profiles_no_elevation" ON profiles
        AS RESTRICTIVE
        FOR UPDATE
        USING (true)
        WITH CHECK (user_group IN ('member', 'guest', 'verified'));
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 profiles_no_elevation 策略: %', SQLERRM;
END $$;

-- ---------- 3. 校验：输出最终策略清单供人工核对 ----------
SELECT schemaname, tablename, policyname, permissive, cmd, qual, with_check
FROM pg_policies
WHERE tablename IN ('profiles', 'cards', 'questions')
ORDER BY tablename, policyname;

-- ============================================================
-- >>> SOURCE: sql/migration_v7_points.sql
-- ============================================================

-- ============================================================
-- TATABOX 数据库迁移 v7：信用点 CR → 信用指数（points）
-- ============================================================
-- [幂等改造] Issue #143
-- 已确认本文件幂等：列增改与 RENAME 均用 DO 块 + information_schema.columns
-- 判断 + EXCEPTION 兜底；CREATE OR REPLACE FUNCTION /
-- DROP TRIGGER IF EXISTS + CREATE TRIGGER / UPDATE 均为自然幂等。
-- 仅加注释说明，未改动任何业务逻辑。
-- ============================================================
-- 说明：信用点（CR / points）是社区对用户信任程度的量化，不是经验值、货币。
-- 1. profiles.cr / cr_updated_at → points / points_updated_at（数据迁移）
-- 2. q_bounties.cr_reward / extra_reward → points_reward / extra_points
-- 3. 用户组自动升降级触发器改为基于信用指数阈值
-- ============================================================

BEGIN;

-- 1. 为 profiles 增加 points / points_updated_at 列
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'profiles' AND column_name = 'points' AND table_schema = 'public'
    ) THEN
        ALTER TABLE profiles ADD COLUMN points INTEGER DEFAULT 0;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'profiles' AND column_name = 'points_updated_at' AND table_schema = 'public'
    ) THEN
        ALTER TABLE profiles ADD COLUMN points_updated_at TIMESTAMPTZ DEFAULT now();
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 profiles.points 字段: %', SQLERRM;
END $$;

-- 2. 从 cr 迁移数据（若 cr 字段存在）
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'profiles' AND column_name = 'cr' AND table_schema = 'public'
    ) THEN
        UPDATE profiles SET points = COALESCE(cr, 0)
        WHERE points IS NULL OR points = 0;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '迁移 profiles.cr -> points 失败: %', SQLERRM;
END $$;

UPDATE profiles SET points = 0 WHERE points IS NULL;
UPDATE profiles SET points_updated_at = now() WHERE points_updated_at IS NULL;

-- 3. 迁移悬赏金额字段
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'q_bounties' AND column_name = 'cr_reward' AND table_schema = 'public'
    ) THEN
        ALTER TABLE q_bounties RENAME COLUMN cr_reward TO points_reward;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 q_bounties.cr_reward 重命名: %', SQLERRM;
END $$;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'q_bounties' AND column_name = 'extra_reward' AND table_schema = 'public'
    ) THEN
        ALTER TABLE q_bounties RENAME COLUMN extra_reward TO extra_points;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 q_bounties.extra_reward 重命名: %', SQLERRM;
END $$;

-- 4. 基于信用指数自动升级用户组（仅 member/verified/premium 之间升降）
--   - 信用指数 >= 100（极高信任）自动升级为 premium
--   - 信用指数 >= 80（高度信任）自动升级为 verified
--   - 信用指数 < 80 降级为 member（admin 不受影响）
CREATE OR REPLACE FUNCTION public.upgrade_user_group_by_points()
RETURNS trigger AS $$
BEGIN
    IF NEW.user_group = 'admin' THEN
        RETURN NEW;
    END IF;

    IF NEW.points >= 100 AND NEW.user_group IN ('member', 'guest') THEN
        NEW.user_group := 'premium';
    ELSIF NEW.points >= 80 AND NEW.user_group IN ('member', 'guest') THEN
        NEW.user_group := 'verified';
    ELSIF NEW.points < 80 AND NEW.user_group IN ('verified', 'premium') THEN
        NEW.user_group := 'member';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS on_points_updated ON profiles;
CREATE TRIGGER on_points_updated
    BEFORE UPDATE OF points ON profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.upgrade_user_group_by_points();

-- 初次运行：根据现有信用指数校正用户组
DO $$
BEGIN
    UPDATE profiles
    SET user_group = CASE
        WHEN points >= 100 AND user_group != 'admin' THEN 'premium'
        WHEN points >= 80 AND user_group NOT IN ('admin', 'premium') THEN 'verified'
        WHEN points < 80 AND user_group NOT IN ('admin') THEN 'member'
        ELSE user_group
    END;
END $$;

-- 5. 清理旧 cr 列（可选：如需保留可注释。前端已全面迁移到 points）
-- ALTER TABLE profiles DROP COLUMN IF EXISTS cr;
-- ALTER TABLE profiles DROP COLUMN IF EXISTS cr_updated_at;

COMMIT;

-- ============================================================
-- >>> SOURCE: sql/migration_v8_user_progress.sql
-- ============================================================

-- ============================================================
-- TATABOX 数据库迁移 v8：用户进度云端同步（user_progress）
-- 目标（Issue #13）：把本地进度（如 FSRS 复习卡状态 bioquest_fsrs_cards、
--   bio_score、习惯统计等）以「键值快照」形式同步到云端，实现跨设备续学。
--
-- 设计：
--   * 以 (profile_id, key) 唯一。
--   * data JSONB 保存整份快照；updated_at 用于 Last-Write-Wins(LWW) 冲突合并。
--   * RLS 严格限制：用户只能读写自己 profile_id 的行（auth.uid() = profile_id）。
--   * updated_at 由触发器自动维护，客户端无需自行计算（仍可显式传入以便 LWW 比较）。
-- ============================================================
-- [幂等改造] Issue #143
-- 已确认本文件幂等：CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS /
-- CREATE OR REPLACE FUNCTION / DROP TRIGGER IF EXISTS + CREATE TRIGGER /
-- RLS 策略用 DO 块 + 表存在性判断 + pg_policies 判断 + EXCEPTION 兜底。
-- 仅加注释说明，未改动任何业务逻辑。
-- ============================================================

BEGIN;

-- 1. 建表
CREATE TABLE IF NOT EXISTS user_progress (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    profile_id UUID NOT NULL,
    key TEXT NOT NULL,               -- 进度键（如 'fsrs_cards'、'stats'）
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(profile_id, key)
);

-- 索引：按用户查询其全部进度
CREATE INDEX IF NOT EXISTS idx_user_progress_profile ON user_progress(profile_id, updated_at DESC);

-- 2. updated_at 自动维护触发器
-- 注意：client 显式传入时保留其时间戳，用于跨设备 LWW 合并（同一用户自持行，
--   以客户端编辑时刻为准，而非服务端写入时刻）。未提供时才回退为 now()。
CREATE OR REPLACE FUNCTION public.touch_user_progress_updated_at()
RETURNS trigger AS $$
BEGIN
    IF NEW.updated_at IS NULL THEN
        NEW.updated_at := now();
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

DROP TRIGGER IF EXISTS on_user_progress_updated ON user_progress;
CREATE TRIGGER on_user_progress_updated
    BEFORE UPDATE ON user_progress
    FOR EACH ROW
    EXECUTE FUNCTION public.touch_user_progress_updated_at();

-- 3. RLS 策略：仅表所有者可访问自己的进度
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables
               WHERE table_name = 'user_progress' AND table_schema = 'public') THEN
        ALTER TABLE user_progress ENABLE ROW LEVEL SECURITY;

        IF NOT EXISTS (SELECT 1 FROM pg_policies
                       WHERE policyname = 'user_progress_select' AND tablename = 'user_progress') THEN
            CREATE POLICY "user_progress_select" ON user_progress
                FOR SELECT USING (auth.uid() = profile_id);
        END IF;

        IF NOT EXISTS (SELECT 1 FROM pg_policies
                       WHERE policyname = 'user_progress_insert' AND tablename = 'user_progress') THEN
            CREATE POLICY "user_progress_insert" ON user_progress
                FOR INSERT WITH CHECK (auth.uid() = profile_id);
        END IF;

        IF NOT EXISTS (SELECT 1 FROM pg_policies
                       WHERE policyname = 'user_progress_update' AND tablename = 'user_progress') THEN
            CREATE POLICY "user_progress_update" ON user_progress
                FOR UPDATE USING (auth.uid() = profile_id)
                WITH CHECK (auth.uid() = profile_id);
        END IF;

        IF NOT EXISTS (SELECT 1 FROM pg_policies
                       WHERE policyname = 'user_progress_delete' AND tablename = 'user_progress') THEN
            CREATE POLICY "user_progress_delete" ON user_progress
                FOR DELETE USING (auth.uid() = profile_id);
        END IF;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 user_progress RLS: %', SQLERRM;
END $$;

-- ============================================================
-- 验证（部署后用于检查）
-- ============================================================
-- SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename='user_progress';
-- SELECT policyname FROM pg_policies WHERE tablename='user_progress';

COMMIT;

-- ──────────────────────────────────────────────────────────
-- Data API 授权（2026-10-30 起新建表必须显式 GRANT，否则 Data API 401）：本文件授权块，幂等可重跑。
-- 模板取自 Supabase 官方邮件：anon 只读 / authenticated+service_role 读写；
-- 行级隔离由 RLS 策略负责，GRANT 只解决 Data API 可达性。
-- ──────────────────────────────────────────────────────────
GRANT SELECT ON public.user_progress TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.user_progress TO authenticated, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

-- ============================================================
-- >>> SOURCE: sql/migration_v9_credit_v2.sql
-- ============================================================

-- ============================================================
-- TATABOX — 信用指数（CR）v2 科学模型（可选迁移，幂等）
-- ------------------------------------------------------------
-- 背景：旧模型（apply_cr_decay_and_adjust）对「无违规也随时间无条件指数衰减、
--       且衰减速率(1%/天)远超行为收益」——机制上自相矛盾，信用会系统性蒸发。
-- 本迁移把 profiles.cr 的计算升级为 v2 近因模型：
--   CR' = clamp( CR_BASE + Σ 行为×近因权重 − Σ 违规×近因权重 − Σ 消费, 0, CAP )
--   近因权重 w = e^(−0.03×天数)（半衰期 ≈ 23 天）
--   行为/违规参数与前端 js/core/credit-metrics.js 的 CR_V2 常量保持一致。
--
-- ⚠️ 执行前请确认：执行后 profiles.cr 的数值语义切换为 v2（新注册用户 base=100；
--   存量用户 cr 会被按近因模型折算）。建议在维护窗口执行并在前端发布后同步。
-- 幂等：所有语句可重复执行；未执行本迁移不影响现有功能（前端展示 v2 推演与说明）。
-- ============================================================

-- 0. profiles 增加 v2 必要的辅助列（幂等）
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'profiles' AND column_name = 'cr_cap' AND table_schema = 'public'
    ) THEN
        ALTER TABLE profiles ADD COLUMN cr_cap NUMERIC DEFAULT 200;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'profiles' AND column_name = 'cr_base' AND table_schema = 'public'
    ) THEN
        ALTER TABLE profiles ADD COLUMN cr_base NUMERIC DEFAULT 100;
    END IF;
END $$;

-- 1. v2 信用计算函数（幂等：CREATE OR REPLACE）
--    输入：行为/违规记账表 cr_logs（amount>0 为行为加分，amount<0 为违规/消费扣减）
-- 注意：cr_logs.amount 语义需与前端记账一致（正=收益，负=惩罚/消费）。
CREATE OR REPLACE FUNCTION public.apply_cr_v2(
    p_user_id UUID,
    p_now TIMESTAMPTZ DEFAULT now()
)
RETURNS NUMERIC AS $$
DECLARE
    v_base NUMERIC;
    v_cap NUMERIC;
    v_kappa NUMERIC := 0.03;                 -- 近因衰减速率/天
    v_total NUMERIC := 0;
    v_row RECORD;
    v_age_days NUMERIC;
BEGIN
    SELECT COALESCE(cr_base, 100), COALESCE(cr_cap, 200)
      INTO v_base, v_cap
      FROM public.profiles WHERE id = p_user_id;
    IF v_base IS NULL THEN v_base := 100; END IF;
    IF v_cap IS NULL THEN v_cap := 200; END IF;

    -- 行为收益 + 违规/消费扣减，均按近因权重 e^(−κ·ageDays)
    FOR v_row IN
        SELECT amount, created_at FROM public.cr_logs
        WHERE user_id = p_user_id AND created_at <= p_now
    LOOP
        v_age_days := GREATEST(0, EXTRACT(EPOCH FROM (p_now - v_row.created_at)) / 86400.0);
        v_total := v_total + v_row.amount * EXP(-v_kappa * v_age_days);
    END LOOP;

    -- clamp：0 ≤ CR ≤ CAP，基础信任常驻
    RETURN GREATEST(0, LEAST(v_cap, v_base + v_total));
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 2. 把 cr_updated_at 触发器接入 v2（可选；注释掉则保持旧触发器）
--    旧触发器为 on_cr_updated 内的逻辑（incremental_update.sql 的 apply_cr_decay_and_adjust）。
--    本迁移提供新触发器，执行后每次 cr_logs 写入即按 v2 重算 profiles.cr。
CREATE OR REPLACE FUNCTION public.recompute_cr_v2_on_log()
RETURNS trigger AS $$
DECLARE
    v_new NUMERIC;
BEGIN
    v_new := public.apply_cr_v2(NEW.user_id);
    UPDATE public.profiles
       SET cr = v_new, cr_updated_at = now()
     WHERE id = NEW.user_id;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS on_cr_log_v2 ON cr_logs;
CREATE TRIGGER on_cr_log_v2
    AFTER INSERT ON cr_logs
    FOR EACH ROW
    EXECUTE FUNCTION public.recompute_cr_v2_on_log();

-- 3. 启用 v2 时需要先重建存量（可选，管理员判断）：
--    UPDATE profiles SET cr = LEAST(COALESCE(cr_cap,200), GREATEST(0, apply_cr_v2(id)));

-- 4. 用户组联动继续保持（cr>=100 premium / cr>=50 verified / <50 member，见 incremental_update.sql）

-- ============================================================
-- >>> SOURCE: sql/migration_v10_daily_bank.sql
-- ============================================================

-- ============================================================
-- migration_v10_daily_bank.sql — 每日亿题专属题库表
-- ------------------------------------------------------------
-- 需求：每日亿题的题库必须是一个「单独的题库」，不能与其他题库
-- （练习 / 模考 / 课堂共用的 questions 表）串在一起。
-- 本迁移新建独立表 daily_questions（结构对齐 questions），
-- 上传脚本将 data/bank/daily_league_*.json 只写入该表，
-- 前端每日亿题只从该表取题，练习 / 模考等继续只读 questions。
-- 幂等：IF NOT EXISTS / 策略仅当不存在时创建。
-- ============================================================

-- 1) 专属题库表
CREATE TABLE IF NOT EXISTS daily_questions (
  id TEXT PRIMARY KEY,
  module TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT 'mtf',
  question TEXT NOT NULL DEFAULT '',
  subject TEXT DEFAULT '',
  concept TEXT DEFAULT '',
  difficulty TEXT DEFAULT 'medium',
  answer TEXT DEFAULT '',
  explanation TEXT DEFAULT '',
  options JSONB DEFAULT '[]'::jsonb,
  sub_questions JSONB DEFAULT '[]'::jsonb,
  tags JSONB DEFAULT '[]'::jsonb,
  chart TEXT DEFAULT '',
  year INT DEFAULT NULL,
  source TEXT DEFAULT 'data/bank-daily',
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- 2) 索引
CREATE INDEX IF NOT EXISTS idx_daily_questions_module ON daily_questions(module);

-- 3) RLS：所有人可读，管理员可增删改（与 questions 一致）
ALTER TABLE daily_questions ENABLE ROW LEVEL SECURITY;
SELECT bioquest_create_policy('daily_questions', 'daily_questions_select', 'SELECT', 'true');
SELECT bioquest_create_policy('daily_questions', 'daily_questions_insert_admin', 'INSERT', NULL,
  'bioquest_is_admin()');
SELECT bioquest_create_policy('daily_questions', 'daily_questions_update_admin', 'UPDATE',
  'bioquest_is_admin()');
SELECT bioquest_create_policy('daily_questions', 'daily_questions_delete_admin', 'DELETE',
  'bioquest_is_admin()');

-- ──────────────────────────────────────────────────────────
-- Data API 授权（2026-10-30 起新建表必须显式 GRANT，否则 Data API 401）：本文件授权块，幂等可重跑。
-- 模板取自 Supabase 官方邮件：anon 只读 / authenticated+service_role 读写；
-- 行级隔离由 RLS 策略负责，GRANT 只解决 Data API 可达性。
-- ──────────────────────────────────────────────────────────
GRANT SELECT ON public.daily_questions TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.daily_questions TO authenticated, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

-- ============================================================
-- >>> SOURCE: sql/migration_v11_admin_auth.sql
-- ============================================================

-- ============================================================
-- TATABOX — 管理员密钥认证 + 管理员重置密码（migration_v11）
-- 适用 Supabase SQL Editor
-- ============================================================
-- [幂等说明] 本文件可重复执行：
--   CREATE EXTENSION IF NOT EXISTS / CREATE TABLE IF NOT EXISTS /
--   INSERT ... ON CONFLICT DO NOTHING / CREATE OR REPLACE FUNCTION /
--   DROP TRIGGER IF EXISTS + CREATE TRIGGER
-- ============================================================
-- 背景：
--   P0-2 整改移除了「纯客户端 SHA-256 管理员密钥比对」（前端可绕过，不构成真实安全），
--   管理员认证只剩「Supabase 账号 user_group='admin'」一条路。但普通账号（如站长本人的
--   非 admin 账号）需要一条安全的补票通道：
--     1. 管理员密钥只在服务端比对（SHA-256 摘要存于不可读的 admin_config 表）；
--     2. 验证通过后把「当前登录账号」升级为 admin（此后数据读写仍由既有 RLS 策略强制）。
--   另补充「管理员重置任意用户密码」RPC（前端不再需要 service_role）。
-- ============================================================


-- ============================================================
-- 0. 依赖扩展（sha256 摘要）
-- ============================================================
CREATE EXTENSION IF NOT EXISTS pgcrypto;


-- ============================================================
-- 1. 管理员密钥配置表（不可被 anon/authenticated 读取）
-- ============================================================
CREATE TABLE IF NOT EXISTS public.admin_config (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  admin_key_hash TEXT NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.admin_config ENABLE ROW LEVEL SECURITY;
-- 不创建任何策略 + 收回权限：客户端读不到密钥摘要，只有 SECURITY DEFINER 函数才能比对
REVOKE ALL ON public.admin_config FROM anon, authenticated;

-- 口令摘要占位值（公开仓库不存放真实哈希：SHA-256 无盐无慢化，
-- 哈希进公开仓库 = 可被离线爆破）。历史提交中的旧真实哈希无法从
-- git 历史抹除，唯一作废方式是轮换口令。
-- 本 INSERT 仅对「全新部署」生效（ON CONFLICT DO NOTHING 不覆盖线上已有值）。
-- 全新部署初始化后必须立即执行 sql/migration_v14_admin_hardening.sql 的
-- 口令轮换（高熵口令），否则占位值对应明文即为生效口令。
-- 本占位值 = sha256('REPLACE_ME_RUN_MIGRATION_V14_ROTATION')。
-- 轮换方式见 migration_v14（推荐：本地 openssl 生成哈希后 UPDATE）。
INSERT INTO public.admin_config (id, admin_key_hash)
VALUES (1, '4417197a1bb392011ea8b5cf84d59027431a4adcb58977009a02c63361c376ab')
ON CONFLICT (id) DO NOTHING;


-- ============================================================
-- 2. 敏感字段保护触发器升级：放行服务端 SECURITY DEFINER 路径
--    原实现只认 role GUC（service_role/supabase_admin），导致
--    「属主为 postgres 的 SECURITY DEFINER 函数」也改不动 email/user_key/user_group
--    （管理员密钥升级 user_group 就会失败）。这里同时允许 current_user 判定。
--    客户端（authenticated/anon）仍无法绕过：current_user 不可伪造。
-- ============================================================
CREATE OR REPLACE FUNCTION public.profile_protect_sensitive()
RETURNS trigger AS $$
DECLARE
  v_server_side BOOLEAN;
BEGIN
  v_server_side := COALESCE(
      current_setting('role', true) IN ('service_role', 'supabase_admin'), FALSE
    )
    OR current_user IN ('postgres', 'service_role', 'supabase_admin');

  -- email 只能由服务端设置
  IF NEW.email IS DISTINCT FROM OLD.email AND NOT v_server_side THEN
    NEW.email := OLD.email;
  END IF;

  -- user_key 只能由服务端设置
  IF NEW.user_key IS DISTINCT FROM OLD.user_key AND NOT v_server_side THEN
    NEW.user_key := OLD.user_key;
  END IF;

  -- user_group 只能由服务端/admin 流程升级
  IF NEW.user_group IS DISTINCT FROM OLD.user_group AND NOT v_server_side THEN
    NEW.user_group := OLD.user_group;
  END IF;

  -- id / created_at 永远不能改
  NEW.id := OLD.id;
  NEW.created_at := OLD.created_at;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;


-- ============================================================
-- 3. 管理员密钥验证 → 当前账号升级为 admin
--     - 只允许已登录用户调用（auth.uid() 非空）；
--     - 密钥错误时休眠 1 秒，抬高在线暴力枚举成本；
--     - 成功返回 ok=true，用户 group 变为 admin（幂等，可重复验证）。
-- ============================================================
CREATE OR REPLACE FUNCTION public.admin_login_with_key(p_key TEXT)
RETURNS TABLE(
  ok BOOLEAN,
  user_group TEXT,
  error_msg TEXT
) AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_hash TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, '请先登录后再验证管理员密钥'::TEXT;
    RETURN;
  END IF;

  IF p_key IS NULL OR length(trim(p_key)) = 0 THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, '请输入管理员密钥'::TEXT;
    RETURN;
  END IF;

  SELECT admin_key_hash INTO v_hash FROM public.admin_config WHERE id = 1;

  IF v_hash IS NULL
     OR encode(digest(trim(p_key), 'sha256'), 'hex') IS DISTINCT FROM v_hash THEN
    -- 恒定时间不是重点，重点是抬高枚举成本
    PERFORM pg_sleep(1);
    RETURN QUERY SELECT FALSE, NULL::TEXT, '管理员密钥不正确'::TEXT;
    RETURN;
  END IF;

  UPDATE public.profiles
  SET user_group = 'admin'
  WHERE id = v_uid;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, '账号档案不存在，请先完成注册登录'::TEXT;
    RETURN;
  END IF;

  RETURN QUERY SELECT TRUE, 'admin'::TEXT, NULL::TEXT;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, extensions;

GRANT EXECUTE ON FUNCTION public.admin_login_with_key(TEXT) TO authenticated;


-- ============================================================
-- 4. 管理员重置任意用户密码（替代「Supabase Admin API 暂不可用」的占位实现）
--     - 调用者必须是 admin（服务端按 profiles.user_group 校验，不看前端自述）；
--     - 复用 auth.users.encrypted_password 的 crypt/gen_salt('bf') 格式，
--       与 migration_v4 的 reset_password_by_key 保持一致。
-- ============================================================
CREATE OR REPLACE FUNCTION public.admin_reset_password(
  p_user_id UUID,
  p_new_password TEXT
)
RETURNS TABLE(
  ok BOOLEAN,
  error_msg TEXT
) AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_admin BOOLEAN := FALSE;
BEGIN
  IF v_uid IS NULL THEN
    RETURN QUERY SELECT FALSE, '请先登录'::TEXT;
    RETURN;
  END IF;

  SELECT (user_group = 'admin') INTO v_is_admin
  FROM public.profiles
  WHERE id = v_uid;

  IF COALESCE(v_is_admin, FALSE) IS NOT TRUE THEN
    RETURN QUERY SELECT FALSE, '无权限：需要管理员身份'::TEXT;
    RETURN;
  END IF;

  IF p_user_id IS NULL THEN
    RETURN QUERY SELECT FALSE, '缺少目标用户'::TEXT;
    RETURN;
  END IF;

  IF p_new_password IS NULL OR length(p_new_password) < 6 THEN
    RETURN QUERY SELECT FALSE, '新密码至少 6 位'::TEXT;
    RETURN;
  END IF;

  UPDATE auth.users
  SET encrypted_password = crypt(p_new_password, gen_salt('bf')),
      updated_at = NOW()
  WHERE id = p_user_id;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, '用户不存在'::TEXT;
    RETURN;
  END IF;

  RETURN QUERY SELECT TRUE, NULL::TEXT;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, extensions;

GRANT EXECUTE ON FUNCTION public.admin_reset_password(UUID, TEXT) TO authenticated;


-- ============================================================
-- 5. 完成后自检（可选）：
--    SELECT public.admin_login_with_key('错误的密钥');  -- 应返回 ok=false
--    注意：密钥正确时不建议在 SQL Editor 直接调用（会把 postgres 之外的
--    auth.uid() 置空，返回"请先登录"；正式验证请从网页管理员入口进行）。
-- ============================================================

-- ──────────────────────────────────────────────────────────
-- Data API 授权（2026-10-30 起新建表必须显式 GRANT，否则 Data API 401）：本文件授权块，幂等可重跑。
-- 模板取自 Supabase 官方邮件：anon 只读 / authenticated+service_role 读写；
-- 行级隔离由 RLS 策略负责，GRANT 只解决 Data API 可达性。
-- ──────────────────────────────────────────────────────────
GRANT ALL ON public.admin_config TO service_role;
-- public.admin_config 刻意不授予 anon/authenticated（该表 RLS 无放行策略）
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

-- ============================================================
-- >>> SOURCE: sql/migration_v12_leaderboard_privacy.sql
-- ============================================================

-- ============================================================
-- migration_v12_leaderboard_privacy.sql
-- TATABOX lite 排行榜（设计方案 v2 §5.4 / §9）
--   1) profiles 增加隐私两布尔位 + 本周真值列（wk_*）
--   2) weekly_leaderboard 视图：服务端脱敏周榜（昵称 / 匿名代号）
--   3) leader_my_label RPC：本人匿名代号（周内稳定、跨周更换）
-- ============================================================
-- 幂等：全部 IF NOT EXISTS / DO $$ 条件判断；可重复执行。
-- 运行位置：Supabase SQL Editor。

-- ---------- 1. profiles 扩展 ----------
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS leader_anon boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS leader_optout boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS wk_key text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS wk_practice integer NOT NULL DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS wk_review integer NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_profiles_wk ON public.profiles(wk_key, wk_practice DESC);

-- 隐私列自改：用户只能改自己的两布尔位（wk_* 由 Lite 端写本周真值，同样限定本人）
DROP POLICY IF EXISTS profiles_privacy_update ON public.profiles;
CREATE POLICY profiles_privacy_update ON public.profiles
  FOR UPDATE USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

-- ---------- 2. 匿名代号盐（服务端保存，客户端不可得） ----------
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE IF NOT EXISTS public.lb_salt (
  id smallint PRIMARY KEY DEFAULT 1,
  salt text NOT NULL,
  created_at timestamptz DEFAULT now()
);
INSERT INTO public.lb_salt (id, salt)
VALUES (1, md5(random()::text || clock_timestamp()::text))
ON CONFLICT (id) DO NOTHING;
REVOKE ALL ON public.lb_salt FROM anon, authenticated, public;
-- RLS 全锁：不建任何 POLICY，anon/authenticated 一律读不到盐值；
-- 表属主(视图/函数的定义者)不受 RLS 约束，故 weekly_leaderboard 仍可正常取盐。
ALTER TABLE public.lb_salt ENABLE ROW LEVEL SECURITY;

-- 周键：Asia/Shanghai 自然周（周一 00:00），格式 YYYY-MM-DD
CREATE OR REPLACE FUNCTION public.lb_week_key()
RETURNS text LANGUAGE sql STABLE AS $$
  SELECT to_char(date_trunc('week', now() AT TIME ZONE 'Asia/Shanghai'), 'YYYY-MM-DD');
$$;

-- 匿名代号：同学 #XXXX（同一用户 + 同一周 → 稳定；跨周更换；
-- 含盐哈希单向，不可反推 user_id；不下发任何用户标识）
CREATE OR REPLACE FUNCTION public.lb_pseudonym(p_user_id uuid, p_week_key text)
RETURNS text LANGUAGE sql STABLE AS $$
  SELECT '同学 #' || upper(substring(
    encode(sha256((p_user_id::text || '|' || p_week_key || '|' || s.salt)::bytea), 'hex')
    from 1 for 4))
  FROM public.lb_salt s WHERE s.id = 1;
$$;

-- ---------- 3. 周榜视图（服务端脱敏） ----------
-- 语义：leader_optout = 退出榜（不出现）；leader_anon = 匿名代号；
--       wk_key 必须等于当前周，过期行自然失效（"每周一重置"）。
DROP VIEW IF EXISTS public.weekly_leaderboard;
CREATE VIEW public.weekly_leaderboard AS
SELECT
  CASE WHEN p.leader_anon THEN public.lb_pseudonym(p.id, public.lb_week_key())
       ELSE coalesce(nullif(p.display_name, ''), p.username, '同学') END AS label,
  p.leader_anon AS anon,
  p.wk_practice,
  p.wk_review,
  -- 仅供客户端定位"哪一行是我"：布尔值不含任何可反推信息，
  -- 未登录（auth.uid() 为空）时恒 false；服务端不做任何行级信任
  (p.id = auth.uid()) AS is_me
FROM public.profiles p
WHERE p.leader_optout = false
  AND p.wk_key = public.lb_week_key()
  AND (p.wk_practice > 0 OR p.wk_review > 0);

GRANT SELECT ON public.weekly_leaderboard TO anon, authenticated;

-- ---------- 4. 本人匿名代号 RPC ----------
-- SECURITY INVOKER：只能取自己的代号；无跨用户信息面。
CREATE OR REPLACE FUNCTION public.leader_my_label()
RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT public.lb_pseudonym(auth.uid(), public.lb_week_key())
  WHERE auth.uid() IS NOT NULL;
$$;
GRANT EXECUTE ON FUNCTION public.leader_my_label() TO authenticated;

-- ---------- 5. 迁移记录（若 migration_log 存在） ----------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables
             WHERE table_name = 'migration_log' AND table_schema = 'public') THEN
    INSERT INTO public.migration_log (version, description)
    VALUES ('v12', 'leaderboard privacy: anon/optout + weekly view + my label RPC')
    ON CONFLICT DO NOTHING;
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE '跳过 migration_log 记录: %', SQLERRM;
END $$;

-- ──────────────────────────────────────────────────────────
-- Data API 授权（2026-10-30 起新建表必须显式 GRANT，否则 Data API 401）：本文件授权块，幂等可重跑。
-- 模板取自 Supabase 官方邮件：anon 只读 / authenticated+service_role 读写；
-- 行级隔离由 RLS 策略负责，GRANT 只解决 Data API 可达性。
-- ──────────────────────────────────────────────────────────
GRANT SELECT ON public.lb_salt TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.lb_salt TO authenticated, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

-- ============================================================
-- >>> SOURCE: sql/migration_v13_question_feedbacks_admin.sql
-- ============================================================

-- ============================================================
-- migration_v13：题目反馈 · 管理员跨用户读取权限
-- ============================================================
-- 背景：
--   题目反馈两条写入路径（js/core/question-utils.js submitQuestionFeedback）：
--     1. 本机 localStorage：bioquest_question_feedbacks（永远保留）
--     2. 云端 question_feedbacks 表（登录时同步，sql/incremental_update.sql 第 15 节建表）
--   原 RLS 策略 question_feedbacks_select 仅允许读取本人提交的行
--   （USING auth.uid() = user_id），管理面板「反馈管理 → 题目反馈」
--   需要跨用户读取所有人的反馈，因此补充管理员 SELECT 策略。
--
-- 用法：在 Supabase SQL Editor 中执行本文件。
-- 执行前管理面板会显示「云端读取受限」提示，本机提交的反馈仍可见。
-- ============================================================

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE policyname = 'question_feedbacks_select_admin'
          AND tablename = 'question_feedbacks'
    ) THEN
        CREATE POLICY question_feedbacks_select_admin ON question_feedbacks
        FOR SELECT USING (
            EXISTS (
                SELECT 1 FROM profiles
                WHERE id = auth.uid() AND user_group = 'admin'
            )
        );
    END IF;
END $$;

-- 管理面板按时间倒序取最近 500 条，补一个排序索引
CREATE INDEX IF NOT EXISTS idx_question_feedbacks_created
    ON question_feedbacks (created_at DESC);

-- ============================================================
-- >>> SOURCE: sql/migration_v14_admin_hardening.sql
-- ============================================================

-- ============================================================
-- migration_v14：管理员口令加固 —— 口令轮换 + 失败锁定
-- ============================================================
-- 背景（公开仓库威胁模型）：
--   1) 仓库曾把真实口令的 SHA-256 哈希写进 sql/migration_v11 与
--      tools/python/server.py。哈希虽不是明文，但 SHA-256 无盐无慢化，
--      公开仓库中的哈希可被离线无限速爆破（GPU 每秒数十亿次）。
--      git 历史中的旧哈希无法抹除，唯一作废方式 = 轮换口令。
--   2) 线上 RPC 原先只有 pg_sleep(1)（限在线枚举约 8.6 万次/天），
--      没有失败锁定。
-- 本迁移：
--   A. 轮换为高熵口令（做完 A，历史里的旧哈希即作废）
--   B. 连续 5 次失败锁定 15 分钟（比对成功清零）
-- 执行位置：Supabase SQL Editor。整文件幂等，可重复执行。
-- ============================================================


-- ============================================================
-- A. 轮换管理员口令（执行下面 A1 即可；A2 为备选）
-- ============================================================

-- ---------- A1（推荐，一条语句）：SQL Editor 内生成 128bit 口令并轮换 ----------
-- 口令明文只出现在结果面板（不写入任何已保存的查询文本）。
-- 执行后结果列 new_admin_key 即为新口令：立即复制存入密码管理器，
-- 只显示这一次。旧口令同时作废（git 历史中的旧哈希随之失效）。
SET search_path TO public, extensions;

WITH k AS (
  SELECT encode(gen_random_bytes(16), 'hex') AS new_key
)
UPDATE public.admin_config
SET admin_key_hash = encode(digest((SELECT new_key FROM k), 'sha256'), 'hex'),
    updated_at = NOW()
WHERE id = 1
RETURNING (SELECT new_key FROM k) AS new_admin_key;

-- ---------- A2（备选）：自选口令 ----------
--   本地生成（Mac/Linux）：KEY=$(openssl rand -hex 16)
--                          printf '%s' "$KEY" | sha256sum
--   然后执行：
--     UPDATE public.admin_config
--     SET admin_key_hash = '<本地算出的64位哈希>', updated_at = NOW()
--     WHERE id = 1;
--   或一步到位（口令明文会进入本账号的 SQL Editor 历史）：
--     UPDATE public.admin_config
--     SET admin_key_hash = encode(digest('自选高熵口令', 'sha256'), 'hex'),
--         updated_at = NOW()
--     WHERE id = 1;
-- 轮换后如需给 tools/python/server.py 配置：把下面返回的哈希写入 .env：
--     SELECT admin_key_hash FROM public.admin_config WHERE id = 1;
-- 注意：全新部署执行 v11 后得到的是「占位哈希」，必须紧接着执行 A1。


-- ============================================================
-- B. 失败锁定：连续 5 次口令错误 → 锁定 15 分钟
-- ============================================================

ALTER TABLE public.admin_config
  ADD COLUMN IF NOT EXISTS failed_attempts INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;

-- 与 migration_v11 同签名替换（保持 SECURITY DEFINER / search_path / 授权），
-- 新增：锁定期内直接拒绝；失败计数；第 5 次失败锁定 15 分钟；成功清零。
CREATE OR REPLACE FUNCTION public.admin_login_with_key(p_key TEXT)
RETURNS TABLE(
  ok BOOLEAN,
  user_group TEXT,
  error_msg TEXT
) AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_hash TEXT;
  v_attempts INT;
  v_locked_until TIMESTAMPTZ;
BEGIN
  IF v_uid IS NULL THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, '请先登录后再验证管理员密钥'::TEXT;
    RETURN;
  END IF;

  IF p_key IS NULL OR length(trim(p_key)) = 0 THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, '请输入管理员密钥'::TEXT;
    RETURN;
  END IF;

  SELECT admin_key_hash, failed_attempts, locked_until
    INTO v_hash, v_attempts, v_locked_until
  FROM public.admin_config
  WHERE id = 1;

  -- 锁定期内直接拒绝（不比对、不泄露剩余尝试次数）
  IF v_locked_until IS NOT NULL AND v_locked_until > NOW() THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT,
      ('尝试次数过多，请 ' ||
       to_char(v_locked_until AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') ||
       ' UTC 后再试')::TEXT;
    RETURN;
  END IF;

  IF v_hash IS NULL
     OR encode(digest(trim(p_key), 'sha256'), 'hex') IS DISTINCT FROM v_hash THEN
    -- 恒定延迟：抬高在线枚举成本
    PERFORM pg_sleep(1);
    -- 锁定已过期则从 1 重新计数，否则累加
    IF v_locked_until IS NOT NULL AND v_locked_until <= NOW() THEN
      v_attempts := 1;
    ELSE
      v_attempts := COALESCE(v_attempts, 0) + 1;
    END IF;

    IF v_attempts >= 5 THEN
      UPDATE public.admin_config
      SET failed_attempts = 0,
          locked_until = NOW() + INTERVAL '15 minutes';
    ELSE
      UPDATE public.admin_config
      SET failed_attempts = v_attempts,
          locked_until = NULL;
    END IF;

    RETURN QUERY SELECT FALSE, NULL::TEXT, '管理员密钥不正确'::TEXT;
    RETURN;
  END IF;

  -- 验证通过：清零计数与锁定
  UPDATE public.admin_config
  SET failed_attempts = 0, locked_until = NULL
  WHERE id = 1;

  UPDATE public.profiles
  SET user_group = 'admin'
  WHERE id = v_uid;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, '账号档案不存在，请先完成注册登录'::TEXT;
    RETURN;
  END IF;

  RETURN QUERY SELECT TRUE, 'admin'::TEXT, NULL::TEXT;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, extensions;

GRANT EXECUTE ON FUNCTION public.admin_login_with_key(TEXT) TO authenticated;

-- 执行自检（应返回 1 行，且 hash 为 64 位十六进制）：
-- SELECT id, left(admin_key_hash, 16) AS hash_prefix, failed_attempts, locked_until
-- FROM public.admin_config WHERE id = 1;

-- ============================================================
-- >>> SOURCE: sql/migration_v15_admin_totp.sql
-- ============================================================

-- ============================================================
-- migration_v15：管理员登录改为 TOTP 动态验证码（替换长口令）
-- ============================================================
-- 动机：轮换生成的 128bit 口令太长；改为身份验证器 App（Google
-- Authenticator / 2FAS / Authy 等）的 6 位动态码，每 30 秒刷新。
-- 安全模型：
--   * TOTP 种子只存放在 admin_config 表（REVOKE ALL，客户端读不到），
--     不进公开仓库——仓库里没有任何可离线爆破的秘密；
--   * 旧口令 RPC（admin_login_with_key）被 REVOKE，历史泄露的
--     哈希彻底失去作用，无需再轮换口令（v14 可不执行）；
--   * 服务端校验 ±1 时间窗 + 防重放（同一步只可用一次）
--     + 连续 5 次错误锁定 15 分钟。
-- 执行：Supabase SQL Editor，整文件一次粘贴执行（幂等）。
-- 执行后见文件末尾「第 2 步」生成种子并录入身份验证器。
-- ============================================================

SET search_path TO public, extensions;

-- ---------- 1. 列（幂等） ----------
ALTER TABLE public.admin_config
  ADD COLUMN IF NOT EXISTS totp_secret TEXT,
  ADD COLUMN IF NOT EXISTS totp_last_step BIGINT NOT NULL DEFAULT -1,
  ADD COLUMN IF NOT EXISTS failed_attempts INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;

-- ---------- 2. base32 编解码辅助（种子展示 / 解码为字节） ----------
CREATE OR REPLACE FUNCTION public._b32_encode(p_data BYTEA)
RETURNS TEXT AS $$
DECLARE
  alphabet CONSTANT text := 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  bits INT := 0;
  val BIGINT := 0;
  out TEXT := '';
  i INT;
BEGIN
  FOR i IN 0..length(p_data) - 1 LOOP
    val := (val << 8) | get_byte(p_data, i)::bigint;
    bits := bits + 8;
    WHILE bits >= 5 LOOP
      bits := bits - 5;
      out := out || substr(alphabet, (((val >> bits) & 31) + 1)::int, 1);
      val := val & ((1::bigint << bits) - 1);
    END LOOP;
  END LOOP;
  IF bits > 0 THEN
    out := out || substr(alphabet, (((val << (5 - bits)) & 31) + 1)::int, 1);
  END IF;
  RETURN out;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

CREATE OR REPLACE FUNCTION public._b32_decode(p_text TEXT)
RETURNS BYTEA AS $$
DECLARE
  alphabet CONSTANT text := 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  -- 必须先 upper 再过滤。若先过滤，小写字母会被整段删掉：
  -- 16 位种子里只要有 1 个字符不在 A-Z2-7（含小写），就只剩 15 个字符、
  -- 解码 9 字节 < 10，TOTP RPC 会误判「动态码未配置」。
  v TEXT := regexp_replace(upper(coalesce(p_text, '')), '[^A-Z2-7]', '', 'g');
  -- 必须是 INT：PostgreSQL 只有 int8 >> int，写成 BIGINT 会报
  -- 「operator does not exist: bigint >> bigint」，动态码校验直接 500。
  bits INT := 0;
  val BIGINT := 0;
  out BYTEA := '\x'::bytea;
  i INT;
  c INT;
BEGIN
  FOR i IN 1..length(v) LOOP
    c := position(substr(v, i, 1) IN alphabet) - 1;
    IF c < 0 THEN CONTINUE; END IF;
    val := (val << 5) | c::bigint;
    bits := bits + 5;
    IF bits >= 8 THEN
      bits := bits - 8;
      out := out || decode(lpad(to_hex((val >> bits) & 255), 2, '0'), 'hex');
      val := val & ((1::bigint << bits) - 1);
    END IF;
  END LOOP;
  RETURN out;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- ---------- 3. TOTP 登录 RPC（±1 窗口 + 防重放 + 失败锁定） ----------
CREATE OR REPLACE FUNCTION public.admin_login_with_totp(p_code TEXT)
RETURNS TABLE(
  ok BOOLEAN,
  user_group TEXT,
  error_msg TEXT
) AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_secret TEXT;
  v_last_step BIGINT;
  v_attempts INT;
  v_locked_until TIMESTAMPTZ;
  v_code TEXT := regexp_replace(coalesce(p_code, ''), '\s', '', 'g');
  v_secret_bytes BYTEA;
  v_base BIGINT;
  v_step BIGINT;
  v_i INT;
  v_mac BYTEA;
  v_off INT;
  v_bin BIGINT;
  v_expected TEXT;
  v_found BOOLEAN := FALSE;
BEGIN
  IF v_uid IS NULL THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, '请先登录后再验证动态码'::TEXT;
    RETURN;
  END IF;

  SELECT totp_secret, totp_last_step, failed_attempts, locked_until
    INTO v_secret, v_last_step, v_attempts, v_locked_until
  FROM public.admin_config
  WHERE id = 1;

  -- 锁定期内直接拒绝
  IF v_locked_until IS NOT NULL AND v_locked_until > NOW() THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT,
      ('尝试次数过多，请 ' ||
       to_char(v_locked_until AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') ||
       ' UTC 后再试')::TEXT;
    RETURN;
  END IF;

  IF v_secret IS NULL OR length(public._b32_decode(v_secret)) < 10 THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT,
      '动态码未配置：请先在 SQL Editor 执行本文件末尾「第 2 步」生成种子'::TEXT;
    RETURN;
  END IF;

  IF v_code !~ '^[0-9]{6}$' THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, '请输入 6 位动态验证码'::TEXT;
    RETURN;
  END IF;

  v_secret_bytes := public._b32_decode(v_secret);
  v_base := (floor(extract(epoch FROM now()) / 30))::bigint;

  -- 检查当前及前后各 1 个时间窗（±30 秒容差）
  FOR v_i IN 0..2 LOOP
    v_step := v_base + v_i - 1;
    v_mac := hmac(decode(lpad(to_hex(v_step), 16, '0'), 'hex'), v_secret_bytes, 'sha1');
    v_off := get_byte(v_mac, 19) & 15;
    v_bin := ((get_byte(v_mac, v_off) & 127)::bigint << 24)
           | ((get_byte(v_mac, v_off + 1))::bigint << 16)
           | ((get_byte(v_mac, v_off + 2))::bigint << 8)
           |  (get_byte(v_mac, v_off + 3))::bigint;
    v_expected := lpad((v_bin % 1000000)::text, 6, '0');

    IF v_expected = v_code THEN
      -- 防重放：同一步及其之前的时间步只可用一次
      IF v_step <= COALESCE(v_last_step, -1) THEN
        RETURN QUERY SELECT FALSE, NULL::TEXT, '该动态码已使用过，请等待下一个'::TEXT;
        RETURN;
      END IF;
      v_found := TRUE;
      v_last_step := v_step;
      EXIT;
    END IF;
  END LOOP;

  IF NOT v_found THEN
    PERFORM pg_sleep(1);
    IF v_locked_until IS NOT NULL AND v_locked_until <= NOW() THEN
      v_attempts := 1;
    ELSE
      v_attempts := COALESCE(v_attempts, 0) + 1;
    END IF;
    -- 失败计数必须带 WHERE：Supabase 的 safe-update 守卫会拒绝无 WHERE 的
    -- UPDATE（SQLSTATE 21000「UPDATE requires a WHERE clause」），
    -- 导致输错动态码时返回 400，而不是「动态验证码不正确」。
    IF v_attempts >= 5 THEN
      UPDATE public.admin_config
      SET failed_attempts = 0, locked_until = NOW() + INTERVAL '15 minutes'
      WHERE id = 1;
    ELSE
      UPDATE public.admin_config
      SET failed_attempts = v_attempts, locked_until = NULL
      WHERE id = 1;
    END IF;
    RETURN QUERY SELECT FALSE, NULL::TEXT, '动态验证码不正确'::TEXT;
    RETURN;
  END IF;

  -- 成功：清零锁定 + 记录已用时间步（防重放）+ 升级当前账号
  UPDATE public.admin_config
  SET failed_attempts = 0, locked_until = NULL, totp_last_step = v_last_step
  WHERE id = 1;

  -- v18 起 profile_protect_sensitive 只放行「会话 role=service_role」或
  -- 显式内部写标记；SECURITY DEFINER 不会改变会话 role，故必须先打标记。
  PERFORM set_config('bioquest.internal_write', '1', true);
  UPDATE public.profiles SET user_group = 'admin' WHERE id = v_uid;
  IF NOT FOUND THEN
    PERFORM set_config('bioquest.internal_write', '', true);
    RETURN QUERY SELECT FALSE, NULL::TEXT, '账号档案不存在，请先完成注册登录'::TEXT;
    RETURN;
  END IF;
  PERFORM set_config('bioquest.internal_write', '', true);

  RETURN QUERY SELECT TRUE, 'admin'::TEXT, NULL::TEXT;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, extensions;

-- ---------- 4. 旧口令登录退役（历史泄露哈希自此失效） ----------
REVOKE EXECUTE ON FUNCTION public.admin_login_with_key(TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_login_with_totp(TEXT) TO authenticated;

-- ============================================================
-- 种子规格：16 位 base32（gen_random_bytes(10) = 80bit 熵）。种子不出库、
-- 无离线爆破面，在线爆破受「5 次失败锁 15 分钟」限制，够用。
-- 第 2 步（生成种子；幂等，有效种子不会被替换）：
-- 只有「种子为空」或「解码后不足 10 字节」（含非法字符的坏种子）才重新生成，
-- 避免坏种子一直卡在「动态码未配置」。
-- 执行后结果面板会显示密钥，把它录入身份验证器 App
-- （App 内选「手动输入密钥」粘贴即可；URI 列供支持导入的应用使用）。
-- 种子只显示在结果面板、不写入任何查询文本，也不会进公开仓库。
-- ============================================================
WITH upd AS (
  UPDATE public.admin_config
  SET totp_secret = public._b32_encode(gen_random_bytes(10)),
      totp_last_step = -1,
      failed_attempts = 0,
      locked_until = NULL,
      updated_at = NOW()
  WHERE id = 1
    AND (totp_secret IS NULL OR length(public._b32_decode(totp_secret)) < 10)
  RETURNING totp_secret
), cur AS (
  SELECT totp_secret FROM upd
  UNION ALL
  SELECT totp_secret FROM public.admin_config
  WHERE id = 1 AND NOT EXISTS (SELECT 1 FROM upd)
)
SELECT totp_secret AS "身份验证器密钥（16位base32，只在此显示）",
       length(public._b32_decode(totp_secret)) AS "解码字节数（应为10）",
       'otpauth://totp/TATABOX:admin?secret=' || totp_secret || '&issuer=TATABOX' AS "otpauth URI（可选）"
FROM cur;

-- 执行自检（应返回 1 行；执行第 2 步后 secret 非空）：
-- SELECT left(coalesce(totp_secret,'（未生成）'),8) AS secret_prefix,
--        totp_last_step, failed_attempts, locked_until
-- FROM public.admin_config WHERE id = 1;

-- ============================================================
-- >>> SOURCE: sql/migration_v16_login_contract.sql
-- ============================================================

-- ============================================================
-- migration_v16：用户名登录 RPC resolve_login_email（契约固化）
-- ============================================================
-- 背景：
--   profiles 表收紧为「仅本人可读」后，用户名登录改走 SECURITY DEFINER 的
--   窄 RPC resolve_login_email。v5.2.11 时该函数只在 Supabase Dashboard
--   手工创建过，仓库里没有定义——部署顺序一旦颠倒，登录会退化为
--   「用户名不存在」或丢掉「未绑定邮箱」引导。
--
-- 契约（与 js/core/supabase-client.js 一致）：
--   * 入参 p_name 按 lower(username) 大小写不敏感精确匹配；
--   * 命中用户名即返回一行，res_email 可为 NULL（注册未填邮箱的历史账号）；
--     ——前端据此生成 @bioquest.local 占位邮箱候选并给出引导文案；
--   * 未命中返回 0 行；
--   * 只回 res_email / res_username 两列，不回吐其他字段。
--
-- 部署顺序：本文件（及 v17）必须先于前端代码执行。
-- 执行：Supabase SQL Editor 整文件粘贴（幂等，可重复执行）。
-- ============================================================

SET search_path TO public, extensions;

CREATE OR REPLACE FUNCTION public.resolve_login_email(p_name TEXT)
RETURNS TABLE(res_email TEXT, res_username TEXT) AS $$
DECLARE
  v_name TEXT := btrim(coalesce(p_name, ''));
BEGIN
  IF v_name = '' THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT p.email::TEXT, p.username::TEXT
  FROM public.profiles p
  WHERE lower(p.username) = lower(v_name)
  ORDER BY p.created_at NULLS LAST
  LIMIT 1;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 登录发生在认证之前，anon 必须可执行；收回 PUBLIC 默认授权
REVOKE ALL ON FUNCTION public.resolve_login_email(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_login_email(TEXT) TO anon, authenticated, service_role;

SELECT public.migration_record('migration_v16', '用户名登录 RPC resolve_login_email 契约固化（email 可为 NULL）');

-- 自检（应返回 1 行，email 可为空；无此用户名时 0 行）：
-- SELECT * FROM public.resolve_login_email('填写一个已存在用户名');

-- ============================================================
-- >>> SOURCE: sql/migration_v17_review_cards_options.sql
-- ============================================================

-- ============================================================
-- migration_v17：review_cards 增加 options 列（错题跨设备打印补全）
-- ============================================================
-- 背景：
--   review_cards 此前只存题干/答案/解析，不存选项。错题打印在换设备或
--   清空 localStorage 后只能拿到云端记录，选项区会缺失（五要素退化为四要素）。
--
-- 变更：
--   * 新增 options JSONB（数组或对象，与题库 options 结构一致）；
--   * 写入侧：sb-data.recordWrongAnswer / addWrongQuestion 仅在题目带选项时写入，
--     并在该列不存在时自动去掉字段重试（迁移未执行也不会阻断错题入册）；
--   * 读取侧：getWrongQuestions 走 select('*') 自动带回，print-utils 兼容
--     JSON 字符串与数组/对象两种形态。
--
-- 部署顺序：本文件必须先于前端代码执行；未执行时错题仍可写入（自动降级），
-- 但跨设备打印仍缺选项。
-- 执行：Supabase SQL Editor 整文件粘贴（幂等，可重复执行）。
-- ============================================================

SET search_path TO public, extensions;

ALTER TABLE public.review_cards
  ADD COLUMN IF NOT EXISTS options JSONB;

SELECT public.migration_record('migration_v17', 'review_cards 新增 options JSONB（跨设备错题打印选项补全）');

-- 自检（应返回 options 列定义）：
-- SELECT column_name, data_type
-- FROM information_schema.columns
-- WHERE table_schema = 'public' AND table_name = 'review_cards' AND column_name = 'options';

-- ============================================================
-- >>> SOURCE: sql/migration_v18_profiles_lockdown.sql
-- ============================================================

-- ============================================================
-- TATABOX — migration_v18：profiles 表 PII 收紧（H-01）
-- ============================================================
-- 背景：
--   v3 为兼容历史查询保留了 profiles SELECT USING (true)，并在
--   profiles 上新增 email 列；schema.sql / schema_safe.sql 还显式
--   GRANT SELECT 给 anon。线上曾用 Dashboard 手工执行 REVOKE 修复，
--   但仓库内没有对应迁移——按文档新建项目会复现「匿名可读全部邮箱」。
--
-- 本迁移把「线上手工修复」固化为可重复执行的 SQL：
--   1) profiles 仅本人可读；管理员额外可读（用于后台用户管理）
--   2) anon / PUBLIC 不再拥有 profiles 任何权限
--   3) 公开资料统一走 public_profiles 视图（不含 email/user_key）
--   4) 注册可用性检查与信用排行榜改走窄 RPC，前端不再直读 profiles
--
-- 执行要求：在 Supabase SQL Editor 整文件执行（幂等），必须先于
--   本次前端代码上线（前端已不再假设 profiles 可匿名读）。
-- 已执行过 v15 的线上库：请在本文件之后重跑一次 migration_v15
--   （其 admin_login_with_totp 已加入 internal_write 标记，否则 TOTP
--   升级管理员会被本文件修正后的触发器回滚）。
-- ============================================================

SET search_path TO public, extensions;

-- ---------- 0. 管理员判定函数（幂等；schema.sql 已定义，缺失环境兜底） ----------
CREATE OR REPLACE FUNCTION public.bioquest_is_admin()
RETURNS boolean AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND user_group = 'admin'
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.bioquest_is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bioquest_is_admin() TO authenticated, service_role;

-- ---------- 1. 清理 profiles 上的所有 SELECT 策略 ----------
-- 兼容 schema.sql 的 profiles_select_policy、v3 的 profiles_select_all、
-- 以及线上 Dashboard 手工创建的 profiles_select_own 等任意命名。
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'profiles' AND cmd = 'SELECT'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.profiles', r.policyname);
  END LOOP;
END $$;

-- ---------- 2. 仅本人可读 + 管理员可读 ----------
DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
DROP POLICY IF EXISTS profiles_select_admin ON public.profiles;

CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT TO authenticated
  USING (auth.uid() = id);

CREATE POLICY profiles_select_admin ON public.profiles
  FOR SELECT TO authenticated
  USING (public.bioquest_is_admin());

-- ---------- 3. 管理员可更新非敏感字段 ----------
-- profile_protect_sensitive 触发器仍会拦截 email / user_key / user_group / id / created_at，
-- 因此本策略只放行后台「编辑用户资料 / 调整信用」等普通字段写入。
DROP POLICY IF EXISTS profiles_update_admin ON public.profiles;
CREATE POLICY profiles_update_admin ON public.profiles
  FOR UPDATE TO authenticated
  USING (public.bioquest_is_admin())
  WITH CHECK (public.bioquest_is_admin());

-- ---------- 3.1 修复敏感字段触发器：不再用 current_user 判定 ----------
-- v11 把 profile_protect_sensitive 改成 SECURITY DEFINER 并用 current_user 判定，
-- 但 SECURITY DEFINER 执行期间 current_user 恒为函数属主（postgres），
-- 等于对所有客户端放行——任何登录用户都能自行把 user_group 改成 admin。
-- 这里改为「会话 role + 显式内部写标记」：
--   * 客户端（authenticated/anon）无法设置 GUC，也拿不到标记；
--   * 服务端 RPC 在 UPDATE 前 set_config('bioquest.internal_write','1',true)；
--   * Auth 触发器（supabase_auth_admin）与 service_role 直接放行。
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

  -- 客户端一律不得修改 email / user_key / 主键 / 创建时间
  NEW.email := OLD.email;
  NEW.user_key := OLD.user_key;
  NEW.id := OLD.id;
  NEW.created_at := OLD.created_at;

  -- user_group 仅保留一个低风险自升级：member/guest → verified（邮箱验证流程）。
  -- admin / premium 等特权组必须走服务端标记路径。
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
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profile_protect_sensitive();

-- ---------- 4. 收回 anon 与 PUBLIC 的 profiles 权限 ----------
-- 注意：必须同时收回 PUBLIC，避免 Supabase 默认授权经由 PUBLIC 继承给 anon。
REVOKE ALL ON public.profiles FROM anon, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;

-- ---------- 5. 公开资料视图（只暴露非敏感列） ----------
-- 视图使用 owner 权限读取 profiles（security_invoker=off），
-- 但列清单物理上不包含 email / user_key / device_id。
DROP VIEW IF EXISTS public.public_profiles;
CREATE VIEW public.public_profiles AS
SELECT
  id,
  username,
  display_name,
  avatar_url,
  bio_score,
  user_group,
  cr,
  created_at
FROM public.profiles;

ALTER VIEW public.public_profiles SET (security_invoker = off);
GRANT SELECT ON public.public_profiles TO anon, authenticated, service_role;

-- ---------- 6. 注册可用性检查（替代前端 anon 直读 profiles） ----------
CREATE OR REPLACE FUNCTION public.check_signup_availability(
  p_username TEXT,
  p_email TEXT DEFAULT NULL
)
RETURNS TABLE(
  username_taken BOOLEAN,
  email_taken BOOLEAN
) AS $$
DECLARE
  v_name TEXT := btrim(coalesce(p_username, ''));
  v_email TEXT := btrim(coalesce(p_email, ''));
BEGIN
  RETURN QUERY
  SELECT
    CASE WHEN v_name = '' THEN FALSE
         ELSE EXISTS (SELECT 1 FROM public.profiles p
                      WHERE lower(p.username) = lower(v_name))
    END,
    CASE WHEN v_email = '' OR lower(v_email) LIKE '%@bioquest.local' THEN FALSE
         ELSE EXISTS (SELECT 1 FROM public.profiles p2
                      WHERE lower(p2.email) = lower(v_email))
    END;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions;

REVOKE ALL ON FUNCTION public.check_signup_availability(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_signup_availability(TEXT, TEXT) TO anon, authenticated, service_role;

-- ---------- 7. 信用排行榜窄 RPC（替代 anon 直读 profiles.points） ----------
CREATE OR REPLACE FUNCTION public.get_points_leaderboard(p_limit INT DEFAULT 50)
RETURNS TABLE(
  id UUID,
  username TEXT,
  display_name TEXT,
  points INT,
  user_group TEXT
) AS $$
BEGIN
  RETURN QUERY
  SELECT
    p.id,
    p.username::TEXT,
    p.display_name::TEXT,
    COALESCE(p.points, 0)::INT,
    COALESCE(p.user_group, 'member')::TEXT
  FROM public.profiles p
  ORDER BY COALESCE(p.points, 0) DESC NULLS LAST, p.created_at ASC NULLS LAST
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions;

REVOKE ALL ON FUNCTION public.get_points_leaderboard(INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_points_leaderboard(INT) TO anon, authenticated, service_role;

-- ---------- 8. 迁移记录（migration_tracker 未执行时跳过，避免本文件失败） ----------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'migration_record'
  ) THEN
    PERFORM public.migration_record(
      'migration_v18',
      'profiles 收紧为本人/管理员可读；anon 权限收回；公开资料走 public_profiles；注册与排行榜改窄 RPC'
    );
  END IF;
END $$;

-- ---------- 9. 自检（应全部返回 0 行 / false） ----------
-- 9.1 anon 不应再拥有 profiles 任何权限：
-- SELECT has_table_privilege('anon', 'public.profiles', 'SELECT');  -- 期望 false
-- 9.2 profiles 上不应存在给 anon 的 SELECT 策略：
-- SELECT policyname, roles, cmd FROM pg_policies
--  WHERE schemaname='public' AND tablename='profiles' AND cmd='SELECT';
-- 9.3 公开视图仍可读：
-- SELECT count(*) FROM public.public_profiles;

-- ============================================================
-- >>> SOURCE: sql/migration_v19_login_rpc_hardening.sql
-- ============================================================

-- ============================================================
-- TATABOX — migration_v19：用户名登录 RPC 加固（H-02）
-- ============================================================
-- 背景：
--   v16 的 resolve_login_email(p_name) 只按用户名返回完整 email，
--   并授权给 anon。任何未登录者都能批量枚举「用户名 → 邮箱」，
--   既是账号枚举也是邮箱收集面。
--
-- 本迁移把「邮箱解析」拆成两条路径：
--   1) resolve_login_email(p_name)        —— 兼容旧前端：只返回占位邮箱
--      （<username>@bioquest.local 本身可由用户名推导，不构成秘密），
--      真实邮箱一律返回 NULL。
--   2) resolve_login_email_verified(name, password)
--      —— 新前端使用：先校验密码（bcrypt），密码正确才返回真实邮箱。
--      密码错误返回 res_ok=false 且不返回任何邮箱；失败时 sleep 0.35s
--      抬高在线枚举成本（生产环境仍建议叠加 Supabase Auth 限流/WAF）。
--
-- 兼容性：
--   * 新前端优先调用 verified；若函数未部署（旧库），回退到 1) 的
--     安全版本（不会泄露真实邮箱）。
--   * 非 bcrypt 哈希（如 OAuth-only / 未来 argon2）无法在 SQL 内校验，
--     verified 返回 res_ok=false，此类账号必须改用邮箱登录。
--
-- 执行要求：SQL 必须先于前端上线。
-- ============================================================

SET search_path TO public, auth, extensions;

-- ---------- 1. 兼容旧前端的 1-arg 版本：绝不返回真实邮箱 ----------
CREATE OR REPLACE FUNCTION public.resolve_login_email(p_name TEXT)
RETURNS TABLE(res_email TEXT, res_username TEXT) AS $$
DECLARE
  v_name TEXT := btrim(coalesce(p_name, ''));
BEGIN
  IF v_name = '' THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    CASE
      WHEN p.email IS NULL OR lower(p.email) LIKE '%@bioquest.local' THEN p.email::TEXT
      ELSE NULL::TEXT
    END AS res_email,
    p.username::TEXT AS res_username
  FROM public.profiles p
  WHERE lower(p.username) = lower(v_name)
    -- 兼容版只用于「无真实邮箱」的占位账号；真实邮箱账号返回 0 行，
    -- 避免匿名调用把该 RPC 当成用户名存在性探测器。
    AND (p.email IS NULL OR lower(p.email) LIKE '%@bioquest.local')
  ORDER BY p.created_at NULLS LAST
  LIMIT 1;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, extensions;

REVOKE ALL ON FUNCTION public.resolve_login_email(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_login_email(TEXT) TO anon, authenticated, service_role;

-- ---------- 2. 新前端：密码校验通过后才返回真实邮箱 ----------
CREATE OR REPLACE FUNCTION public.resolve_login_email_verified(
  p_name TEXT,
  p_password TEXT
)
RETURNS TABLE(
  res_email TEXT,
  res_username TEXT,
  res_ok BOOLEAN
) AS $$
DECLARE
  v_name TEXT := btrim(coalesce(p_name, ''));
  v_email TEXT;
  v_username TEXT;
  v_hash TEXT;
  v_ok BOOLEAN := FALSE;
BEGIN
  -- 空参数直接失败，不区分「用户不存在 / 密码为空」，减少信息面。
  IF v_name = '' OR p_password IS NULL OR p_password = '' THEN
    RETURN QUERY SELECT NULL::TEXT, NULL::TEXT, FALSE;
    RETURN;
  END IF;

  SELECT
    p.email::TEXT,
    p.username::TEXT,
    u.encrypted_password::TEXT
  INTO v_email, v_username, v_hash
  FROM public.profiles p
  JOIN auth.users u ON u.id = p.id
  WHERE lower(p.username) = lower(v_name)
  ORDER BY p.created_at NULLS LAST
  LIMIT 1;

  IF v_username IS NULL THEN
    PERFORM pg_sleep(0.25);
    RETURN QUERY SELECT NULL::TEXT, NULL::TEXT, FALSE;
    RETURN;
  END IF;

  -- Supabase Auth 默认使用 bcrypt（$2a$ / $2b$）；OAuth-only 或无密码账号 v_hash 为空。
  IF v_hash IS NOT NULL AND v_hash LIKE '$2%' THEN
    v_ok := (crypt(p_password, v_hash) = v_hash);
  ELSE
    v_ok := FALSE;
  END IF;

  IF NOT v_ok THEN
    PERFORM pg_sleep(0.35);
    RETURN QUERY SELECT NULL::TEXT, NULL::TEXT, FALSE;
    RETURN;
  END IF;

  -- 密码正确：返回该账号在 profiles 中记录的登录邮箱（可能为空/占位）。
  -- 前端拿到后仍会走 signInWithPassword，由 Supabase Auth 做最终校验。
  RETURN QUERY SELECT v_email, v_username, TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, extensions;

REVOKE ALL ON FUNCTION public.resolve_login_email_verified(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_login_email_verified(TEXT, TEXT) TO anon, authenticated, service_role;

-- ---------- 3. 迁移记录（migration_tracker 未执行时跳过） ----------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'migration_record'
  ) THEN
    PERFORM public.migration_record(
      'migration_v19',
      '用户名登录 RPC 加固：兼容版只返回占位邮箱；verified 版校验 bcrypt 后才返回真实邮箱'
    );
  END IF;
END $$;

-- ---------- 4. 自检 ----------
-- 4.1 匿名调用 1-arg 版本：真实邮箱账号应返回 res_email = NULL
-- SELECT * FROM public.resolve_login_email('填写一个真实邮箱账号的用户名');
-- 4.2 匿名调用 verified 版本 + 错误密码：应返回 res_ok = false，且无 email
-- SELECT * FROM public.resolve_login_email_verified('填写用户名', 'wrong-password');

-- ============================================================
-- >>> SOURCE: sql/migration_v20_admin_user_ops.sql
-- ============================================================

-- ============================================================
-- TATABOX — migration_v20：管理员用户操作 RPC（H-03）
-- ============================================================
-- 背景：
--   1) 用户组修改：前端直接 PATCH profiles.user_group，会被
--      profile_protect_sensitive 触发器回滚——接口 200 成功、数据未变，
--      后台却提示成功（静默失败）。
--   2) 删除用户：前端只 DELETE profiles，auth.users 仍保留，
--      形成可继续登录/占用邮箱的孤儿账号。
--   3) 用户列表：前端曾用 anon key select=*，与 v18「profiles 收紧」冲突。
--      本迁移后列表改由管理员会话（authenticated + profiles_select_admin）
--      读取；本文件只补齐必须走服务端的写操作。
--
-- 两个 RPC 均为 SECURITY DEFINER（属主 postgres）：
--   * 调用者身份由 auth.uid() + profiles.user_group 校验，不信任前端自述；
--   * 写 user_group 时 current_user = postgres，触发器会放行；
--   * 删除 auth.users 依赖 Supabase 的级联 FK，同时显式删 profiles 兜底。
--
-- 执行要求：SQL 必须先于前端上线。
-- ============================================================

SET search_path TO public, auth, extensions;

-- ---------- 0. 内部辅助：当前调用者是否管理员 ----------
CREATE OR REPLACE FUNCTION public._admin_guard()
RETURNS BOOLEAN AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN FALSE;
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND user_group = 'admin'
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public._admin_guard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._admin_guard() TO authenticated, service_role;

-- ---------- 1. 修改用户组 ----------
CREATE OR REPLACE FUNCTION public.admin_set_user_group(
  p_user_id UUID,
  p_group TEXT
)
RETURNS TABLE(
  ok BOOLEAN,
  error_msg TEXT
) AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_old_group TEXT;
  v_admin_count INT;
BEGIN
  IF NOT public._admin_guard() THEN
    RETURN QUERY SELECT FALSE, '无权限：需要管理员身份'::TEXT;
    RETURN;
  END IF;

  IF p_user_id IS NULL THEN
    RETURN QUERY SELECT FALSE, '缺少目标用户'::TEXT;
    RETURN;
  END IF;

  IF p_group IS NULL OR p_group NOT IN ('admin', 'premium', 'verified', 'member', 'guest') THEN
    RETURN QUERY SELECT FALSE, '无效的用户组'::TEXT;
    RETURN;
  END IF;

  SELECT user_group INTO v_old_group FROM public.profiles WHERE id = p_user_id;
  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, '用户不存在'::TEXT;
    RETURN;
  END IF;

  -- 防止管理员把自己降级后失去后台入口
  IF p_user_id = v_uid AND p_group <> 'admin' THEN
    RETURN QUERY SELECT FALSE, '不能降级当前登录的管理员账号'::TEXT;
    RETURN;
  END IF;

  -- 防止把最后一名管理员降级，导致后台永久不可用
  IF COALESCE(v_old_group, 'member') = 'admin' AND p_group <> 'admin' THEN
    SELECT count(*) INTO v_admin_count FROM public.profiles WHERE user_group = 'admin';
    IF v_admin_count <= 1 THEN
      RETURN QUERY SELECT FALSE, '至少保留一名管理员'::TEXT;
      RETURN;
    END IF;
  END IF;

  -- v18 起 profile_protect_sensitive 只放行「会话 role=service_role」或
  -- 显式内部写标记；本函数是 SECURITY DEFINER，但会话 role 仍是 authenticated，
  -- 因此必须先打标记，否则 user_group 会被触发器回滚。
  PERFORM set_config('bioquest.internal_write', '1', true);
  UPDATE public.profiles SET user_group = p_group WHERE id = p_user_id;
  PERFORM set_config('bioquest.internal_write', '', true);

  RETURN QUERY SELECT TRUE, NULL::TEXT;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, extensions;

REVOKE ALL ON FUNCTION public.admin_set_user_group(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_set_user_group(UUID, TEXT) TO authenticated, service_role;

-- ---------- 2. 删除用户（auth.users + profiles + 业务级联） ----------
CREATE OR REPLACE FUNCTION public.admin_delete_user(p_user_id UUID)
RETURNS TABLE(
  ok BOOLEAN,
  error_msg TEXT
) AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_target_group TEXT;
  v_admin_count INT;
BEGIN
  IF NOT public._admin_guard() THEN
    RETURN QUERY SELECT FALSE, '无权限：需要管理员身份'::TEXT;
    RETURN;
  END IF;

  IF p_user_id IS NULL THEN
    RETURN QUERY SELECT FALSE, '缺少目标用户'::TEXT;
    RETURN;
  END IF;

  IF p_user_id = v_uid THEN
    RETURN QUERY SELECT FALSE, '不能删除当前登录的账号'::TEXT;
    RETURN;
  END IF;

  SELECT user_group INTO v_target_group FROM public.profiles WHERE id = p_user_id;
  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, '用户不存在'::TEXT;
    RETURN;
  END IF;

  IF COALESCE(v_target_group, 'member') = 'admin' THEN
    SELECT count(*) INTO v_admin_count FROM public.profiles WHERE user_group = 'admin';
    IF v_admin_count <= 1 THEN
      RETURN QUERY SELECT FALSE, '至少保留一名管理员'::TEXT;
      RETURN;
    END IF;
  END IF;

  BEGIN
    -- auth.users 删除会通过 FK 级联清理 profiles 及挂在其下的业务表；
    -- 若线上缺少级联 FK，下面的显式 DELETE 作为兜底。
    DELETE FROM auth.users WHERE id = p_user_id;
    DELETE FROM public.profiles WHERE id = p_user_id;
  EXCEPTION WHEN OTHERS THEN
    RETURN QUERY SELECT FALSE, ('删除失败：' || SQLERRM)::TEXT;
    RETURN;
  END;

  -- auth 记录本就不存在（历史孤儿档案）：显式 DELETE profiles 已完成清理，
  -- 视为成功，避免后台反复提示「用户不存在」。
  RETURN QUERY SELECT TRUE, NULL::TEXT;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, extensions;

REVOKE ALL ON FUNCTION public.admin_delete_user(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_delete_user(UUID) TO authenticated, service_role;

-- ---------- 3. 迁移记录（migration_tracker 未执行时跳过） ----------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'migration_record'
  ) THEN
    PERFORM public.migration_record(
      'migration_v20',
      '管理员用户操作 RPC：改用户组 / 删除 auth 用户，含自降级与最后管理员保护'
    );
  END IF;
END $$;

-- ---------- 4. 自检 ----------
-- SELECT * FROM public.admin_set_user_group('<uuid>', 'member');  -- 非 admin 调用应 ok=false
-- SELECT * FROM public.admin_delete_user('<uuid>');              -- 非 admin 调用应 ok=false

-- ============================================================
-- >>> SOURCE: sql/migration_v21_account_self_delete.sql
-- ============================================================

-- ============================================================
-- TATABOX — migration_v21：账号自助注销闭环（M-10）
-- ============================================================
-- 背景：
--   旧版 deleteAccount() 只 DELETE profiles 及三张业务表，
--   auth.users 仍然保留——用户以为账号已注销，实际仍可登录并占用邮箱。
--
-- 本迁移提供 delete_my_account()：
--   * 仅允许已登录用户注销自己的账号（auth.uid()）；
--   * 删除 auth.users（级联 profiles 与业务表），再显式删 profiles 兜底；
--   * 最后一名管理员禁止自助注销，避免后台永久锁死。
--
-- 注意：删除 auth 用户后当前 JWT 立即失效，前端需随后 signOut 并清本地缓存。
-- 执行要求：SQL 先于前端上线。
-- ============================================================

SET search_path TO public, auth, extensions;

CREATE OR REPLACE FUNCTION public.delete_my_account()
RETURNS TABLE(
  ok BOOLEAN,
  error_msg TEXT
) AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_group TEXT;
  v_admin_count INT;
BEGIN
  IF v_uid IS NULL THEN
    RETURN QUERY SELECT FALSE, '请先登录'::TEXT;
    RETURN;
  END IF;

  SELECT user_group INTO v_group FROM public.profiles WHERE id = v_uid;

  IF COALESCE(v_group, 'member') = 'admin' THEN
    SELECT count(*) INTO v_admin_count FROM public.profiles WHERE user_group = 'admin';
    IF v_admin_count <= 1 THEN
      RETURN QUERY SELECT FALSE, '最后一名管理员不能自助注销，请先转移管理员权限'::TEXT;
      RETURN;
    END IF;
  END IF;

  BEGIN
    DELETE FROM auth.users WHERE id = v_uid;
    DELETE FROM public.profiles WHERE id = v_uid;
  EXCEPTION WHEN OTHERS THEN
    RETURN QUERY SELECT FALSE, ('注销失败：' || SQLERRM)::TEXT;
    RETURN;
  END;

  RETURN QUERY SELECT TRUE, NULL::TEXT;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, extensions;

REVOKE ALL ON FUNCTION public.delete_my_account() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_my_account() TO authenticated, service_role;

-- 迁移记录（migration_tracker 未执行时跳过）
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'migration_record'
  ) THEN
    PERFORM public.migration_record(
      'migration_v21',
      '账号自助注销：删除 auth.users（级联 profiles/业务表），保留最后一名管理员保护'
    );
  END IF;
END $$;

-- 自检：
-- SELECT * FROM public.delete_my_account();  -- 未登录应 ok=false；登录后执行会删除当前账号

-- ============================================================
-- >>> SOURCE: sql/migration_v22_profiles_policy_cleanup.sql
-- ============================================================

-- ============================================================
-- TATABOX — migration_v22：profiles 策略清单清理（M-04 收尾）
-- ============================================================
-- 背景：
--   v3 / schema.sql / incremental_update / v12 多次创建 profiles 策略，
--   最终 pg_policies 里同时存在多组同义或冲突策略。执行 v6 后实测可见：
--     - profiles_no_elevation 是 RESTRICTIVE UPDATE，WITH CHECK 只允许
--       member / guest / verified；admin / premium 用户改昵称/头像/积分时，
--       新行 user_group 仍是 admin / premium，会被这条策略拒绝（功能性 bug）；
--     - "Admins can update any profile" / profiles_admin_update / profiles_update_policy
--       等重复策略语义相同，审计时无法判断哪条真正生效；
--     - profiles_delete_own 允许客户端直接 DELETE profiles，会绕过 v21
--       的自助注销 RPC，留下 auth.users 孤儿账号；
--     - "Users can insert own profile" 仅校验 auth.uid()=id，档案缺失时
--       可 INSERT 一条 user_group='admin' 的记录。
--
-- 本迁移把策略收敛为唯一清单（幂等，可重复执行）：
--   SELECT  : profiles_select_own + profiles_select_admin
--   UPDATE  : profiles_update_own + profiles_update_admin
--   INSERT  : profiles_insert_policy（仅本人，且只能是 member/guest）
--   DELETE  : 不开放；删除走 v20 admin_delete_user / v21 delete_my_account
--   提权保护: 由 profile_protect 触发器负责（RLS 无法比较 OLD/NEW）
--
-- 本文件自带触发器与管理员函数定义，即使 v18 只执行了一部分也能独立收尾。
-- 建议顺序：v18 → v19 → v20 → v21 → v22。
-- ============================================================

SET search_path TO public, extensions;

-- ---------- 0. 幂等基础：管理员函数 + 提权触发器 + RLS 开关 ----------
CREATE OR REPLACE FUNCTION public.bioquest_is_admin()
RETURNS boolean AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND user_group = 'admin'
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.bioquest_is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bioquest_is_admin() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.profile_protect_sensitive()
RETURNS trigger AS $$
DECLARE
  v_role TEXT := COALESCE(current_setting('role', true), '');
  v_internal TEXT := COALESCE(current_setting('bioquest.internal_write', true), '');
BEGIN
  -- 服务端路径：service_role / Auth 触发器 / SQL 编辑器 / 显式内部写标记
  IF v_role IN ('service_role', 'supabase_admin', 'supabase_auth_admin', 'postgres')
     OR v_internal = '1' THEN
    RETURN NEW;
  END IF;

  -- 客户端不得修改 email / user_key / 主键 / 创建时间
  NEW.email := OLD.email;
  NEW.user_key := OLD.user_key;
  NEW.id := OLD.id;
  NEW.created_at := OLD.created_at;

  -- user_group 仅允许 member/guest → verified 的低风险自升级；
  -- admin/premium 变更必须走 SECURITY DEFINER RPC（v15 / v20）。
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
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profile_protect_sensitive();

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.profiles FROM anon, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;

-- ---------- 1. 删除历史/重复/冲突策略 ----------
-- 显式列出已知策略名（便于审计），随后再动态清扫未知重复。
DROP POLICY IF EXISTS "Admins can update any profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
DROP POLICY IF EXISTS profiles_privacy_update ON public.profiles;
DROP POLICY IF EXISTS profiles_update_policy ON public.profiles;
DROP POLICY IF EXISTS profiles_admin_update ON public.profiles;
DROP POLICY IF EXISTS profiles_delete_admin ON public.profiles;
DROP POLICY IF EXISTS profiles_admin_delete ON public.profiles;
DROP POLICY IF EXISTS profiles_delete_own ON public.profiles;
DROP POLICY IF EXISTS profiles_select_policy ON public.profiles;
DROP POLICY IF EXISTS profiles_select_all ON public.profiles;
DROP POLICY IF EXISTS profiles_no_elevation ON public.profiles;

-- ---------- 1.1 动态清扫其余非规范策略（含带空格的历史策略名） ----------
DO $$
DECLARE
  r RECORD;
  canonical TEXT[] := ARRAY[
    'profiles_select_own',
    'profiles_select_admin',
    'profiles_update_own',
    'profiles_update_admin',
    'profiles_insert_policy'
  ];
BEGIN
  FOR r IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'profiles'
  LOOP
    IF NOT (r.policyname = ANY (canonical)) THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.profiles', r.policyname);
    END IF;
  END LOOP;
END $$;

-- ---------- 2. 重建唯一的一组策略 ----------
DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
DROP POLICY IF EXISTS profiles_select_admin ON public.profiles;
DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
DROP POLICY IF EXISTS profiles_update_admin ON public.profiles;
DROP POLICY IF EXISTS profiles_insert_policy ON public.profiles;

CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT TO authenticated
  USING (auth.uid() = id);

CREATE POLICY profiles_select_admin ON public.profiles
  FOR SELECT TO authenticated
  USING (public.bioquest_is_admin());

CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

CREATE POLICY profiles_update_admin ON public.profiles
  FOR UPDATE TO authenticated
  USING (public.bioquest_is_admin())
  WITH CHECK (public.bioquest_is_admin());

-- 仅允许本人补建档案，且新行只能是会员/访客组，防止 INSERT 时自带 admin。
CREATE POLICY profiles_insert_policy ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = id
    AND COALESCE(user_group, 'member') IN ('member', 'guest')
  );

-- ---------- 3. 迁移记录 ----------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'migration_record'
  ) THEN
    PERFORM public.migration_record(
      'migration_v22',
      'profiles 策略清理 + 触发器重装：最终仅保留 own/admin SELECT+UPDATE 与受限 self INSERT'
    );
  END IF;
END $$;

-- ---------- 4. 自检（执行整文件后取消注释再运行） ----------
-- SELECT has_table_privilege('anon', 'public.profiles', 'SELECT');  -- 期望 false
-- SELECT policyname, permissive, cmd, qual, with_check
-- FROM pg_policies WHERE schemaname='public' AND tablename='profiles'
-- ORDER BY cmd, policyname;  -- 期望恰好 5 条

-- ============================================================
-- >>> SOURCE: sql/migration_v23_points_v2_recompute.sql
-- ============================================================

-- ============================================================
-- TATABOX 数据库迁移 v23：信用指数（points）v2 存量重算
-- ------------------------------------------------------------
-- 背景（对应前端 4af9f75 的模型重构）：
--   旧实现有四个结构性问题，导致「信用分不合理」：
--     1. profiles.points 被当成累加器，每次调整都先乘一次 e^(−0.01005×天数)
--        （≈1%/天，约 30%/月），前端「读」和「写」还各衰减一次；
--     2. 评论/发帖/举报属于永久扣减，一天最多 +3.5 却可以一次 −10；
--     3. 违规与收益用同一衰减率，一次误判要 20 天满勤才能追回；
--     4. 基础分 100 恰好等于「极高信任」阈值，榜单全员并列。
--
-- v2 模型（与前端 credit-metrics.js 的 CR_V2 常量严格一致）：
--   CR = clamp( BASE + Σ 行为·e^(−0.03·age) − Σ 违规·e^(−0.099·age), 0, CAP )
--        BASE = 60，CAP = 200；行为半衰期 ≈ 23 天，违规半衰期 ≈ 7 天；
--        高影响操作只设门槛、不再扣信用（信用≠消费）。
--
-- 本迁移做四件事：
--   A. cr_logs.amount 升级为小数（否则 0.3 的日常加分记账时被四舍五入成 0）
--   B. profiles.points 允许小数，cr_base 默认 60
--   C. 用记账流水重算所有存量用户的 points（一次性纠正历史衰减/永久扣分）
--   D. 挂上「记账即重算」触发器，此后 points 由流水推导，不再做累加衰减
--
-- 幂等：全部语句可重复执行。执行前建议先跑文末的【预检查】看清影响面；
-- 回滚方式见文件末尾注释（备份表 points_backup_v23）。
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- A. cr_logs.amount → NUMERIC(8,2)
-- ------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'cr_logs'
          AND column_name = 'amount' AND data_type IN ('integer', 'smallint', 'bigint')
    ) THEN
        ALTER TABLE public.cr_logs
            ALTER COLUMN amount TYPE NUMERIC(8,2) USING amount::numeric(8,2);
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 cr_logs.amount 类型调整: %', SQLERRM;
END $$;

-- ------------------------------------------------------------
-- B. profiles 字段准备
--    cr_base / cr_cap 由 v9 引入，这里把默认值调整为 60 / 200
--    points 改为 NUMERIC(6,2)，以便保留 0.1 级精度（前端展示取整）
-- ------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'cr_base'
    ) THEN
        ALTER TABLE public.profiles ADD COLUMN cr_base NUMERIC DEFAULT 60;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'cr_cap'
    ) THEN
        ALTER TABLE public.profiles ADD COLUMN cr_cap NUMERIC DEFAULT 200;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 profiles.cr_base / cr_cap 补列: %', SQLERRM;
END $$;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'profiles'
          AND column_name = 'points' AND data_type = 'integer'
    ) THEN
        ALTER TABLE public.profiles
            ALTER COLUMN points TYPE NUMERIC(6,2) USING points::numeric(6,2);
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '跳过 profiles.points 类型调整: %', SQLERRM;
END $$;

-- 存量行统一到新基数（v9 时期的默认值是 100）
UPDATE public.profiles SET cr_base = 60  WHERE cr_base IS NULL OR cr_base = 100;
UPDATE public.profiles SET cr_cap  = 200 WHERE cr_cap  IS NULL OR cr_cap  > 200;
UPDATE public.profiles SET points  = 60  WHERE points  IS NULL;

-- ------------------------------------------------------------
-- C. v2 计算函数
--    正数 = 行为收益（半衰期 23 天），负数 = 违规（半衰期 7 天）
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_points_v2(
    p_user_id UUID,
    p_now TIMESTAMPTZ DEFAULT now()
)
RETURNS NUMERIC AS $$
DECLARE
    v_base NUMERIC := 60;
    v_cap  NUMERIC := 200;
    v_k_gain NUMERIC := 0.03;    -- 行为衰减速率/天（半衰期 ≈ 23 天）
    v_k_pen  NUMERIC := 0.099;   -- 违规衰减速率/天（半衰期 ≈ 7 天）
    v_total NUMERIC := 0;
    v_row RECORD;
    v_age NUMERIC;
BEGIN
    SELECT COALESCE(p.cr_base, 60), COALESCE(p.cr_cap, 200)
      INTO v_base, v_cap
      FROM public.profiles p
     WHERE p.id = p_user_id;

    IF v_base IS NULL THEN v_base := 60; END IF;
    IF v_cap  IS NULL THEN v_cap  := 200; END IF;

    FOR v_row IN
        SELECT l.amount, l.created_at
          FROM public.cr_logs l
         WHERE l.user_id = p_user_id
           AND l.created_at <= p_now
    LOOP
        v_age := GREATEST(0, EXTRACT(EPOCH FROM (p_now - v_row.created_at)) / 86400.0);
        v_total := v_total
                 + v_row.amount * EXP(-(CASE WHEN v_row.amount >= 0 THEN v_k_gain ELSE v_k_pen END) * v_age);
    END LOOP;

    RETURN ROUND(GREATEST(0, LEAST(v_cap, v_base + v_total)), 1);
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

-- ------------------------------------------------------------
-- D. 备份 + 存量重算
--    先备份当前分数，便于对比与回滚（表已存在则保留首次备份）
-- ------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'points_backup_v23') THEN
        CREATE TABLE public.points_backup_v23 AS
        SELECT id, points AS points_before, now() AS backup_at FROM public.profiles;
        CREATE INDEX IF NOT EXISTS idx_points_backup_v23_id ON public.points_backup_v23(id);
        RAISE NOTICE '已创建备份表 points_backup_v23';
    END IF;
END $$;

UPDATE public.profiles p
   SET points = public.apply_points_v2(p.id),
       points_updated_at = now()
 WHERE COALESCE(p.user_group, 'member') <> 'admin';   -- 管理员不参与信用重算

-- ------------------------------------------------------------
-- E. 记账即重算（替换 v9 里针对 cr 字段的触发器）
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.recompute_points_v2_on_log()
RETURNS trigger AS $$
BEGIN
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
-- F. 迁移记录
-- ------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'migration_record'
    ) THEN
        PERFORM public.migration_record(
            'migration_v23',
            'points v2：cr_logs.amount 支持小数、points 改 NUMERIC、按近因模型重算存量信用分、记账即重算触发器'
        );
    END IF;
END $$;

COMMIT;

-- ============================================================
-- 【预检查】执行前可先单独运行，确认影响面（不修改数据）：
--
--   -- 1) 记账流水覆盖率：没有流水的用户会回到基础分 60
--   SELECT count(*) FILTER (WHERE c.n IS NULL) AS no_ledger,
--          count(*) FILTER (WHERE c.n > 0)     AS has_ledger
--     FROM public.profiles p
--     LEFT JOIN (SELECT user_id, count(*) n FROM public.cr_logs GROUP BY user_id) c
--            ON c.user_id = p.id;
--
--   -- 2) 新旧分数对比（前 50 名）
--   SELECT p.id, p.username, p.points AS before,
--          round(public.apply_points_v2(p.id), 1) AS after_v2
--     FROM public.profiles p
--    ORDER BY p.points DESC
--    LIMIT 50;
--
--   -- 3) 行为/违规流水分布（判断是否绝大多数是旧模型的整数扣分）
--   SELECT sign(amount) AS sign, count(*), sum(amount)
--     FROM public.cr_logs GROUP BY 1 ORDER BY 1;
--
-- 【回滚】
--   UPDATE public.profiles p
--      SET points = b.points_before
--     FROM public.points_backup_v23 b
--    WHERE b.id = p.id;
--   DROP TRIGGER IF EXISTS on_cr_log_points_v2 ON public.cr_logs;
--
-- 【可选】用户组按新分档重排（默认不执行：会让一批人从 premium 掉到 verified）
--   UPDATE public.profiles SET user_group = CASE
--       WHEN points >= 130 THEN 'premium'     -- 极高信任
--       WHEN points >= 100 THEN 'verified'    -- 高度信任
--       ELSE 'member' END
--    WHERE COALESCE(user_group, 'member') <> 'admin';
-- ============================================================

-- ============================================================
-- >>> SOURCE: sql/migration_v24_public_contract.sql
-- ============================================================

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

-- ============================================================
-- >>> SOURCE: sql/migration_v25_community.sql
-- ============================================================

-- ============================================================
-- TATABOX — Migration v25：社区升级（楼中楼评论 + 原子计数 + 管理清空）
-- ============================================================
-- 说明：
--   1) 本迁移幂等，可在 SQL Editor 重复执行；
--   2) 依赖 sql/schema.sql 的 community_posts / community_comments；
--   3) 纯前端（Supabase Data API）通过 RPC 完成评论计数与清空操作，
--      避免普通用户因 RLS 无法更新他人帖子的 comment_count。
-- ============================================================

-- ------------------------------------------------------------
-- 1. 评论楼中楼：parent_id（自引用，删除父评论时级联）
-- ------------------------------------------------------------
ALTER TABLE public.community_comments
  ADD COLUMN IF NOT EXISTS parent_id TEXT REFERENCES public.community_comments(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_comments_parent ON public.community_comments(parent_id);
CREATE INDEX IF NOT EXISTS idx_comments_post_created ON public.community_comments(post_id, created_at);

-- 父评论校验：跨帖/已删除的父评论自动退化为顶层；回复的回复保留回复对象，
-- 前端按「楼层」渲染时归入同一个顶层评论下（最多缩进一层）。
CREATE OR REPLACE FUNCTION public.community_comment_parent_guard()
RETURNS TRIGGER AS $$
DECLARE
  v_parent TEXT;
BEGIN
  IF NEW.parent_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.parent_id = NEW.id THEN
    NEW.parent_id := NULL;
    RETURN NEW;
  END IF;

  SELECT c.id
    INTO v_parent
    FROM public.community_comments c
   WHERE c.id = NEW.parent_id
     AND c.post_id = NEW.post_id
     AND COALESCE(c.is_deleted, false) = false;

  NEW.parent_id := v_parent;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS community_comments_parent_guard ON public.community_comments;
CREATE TRIGGER community_comments_parent_guard
  BEFORE INSERT OR UPDATE OF parent_id ON public.community_comments
  FOR EACH ROW EXECUTE FUNCTION public.community_comment_parent_guard();

-- ------------------------------------------------------------
-- 2. 发表评论 RPC：插入 + 原子累加 comment_count
--    返回统一列名，前端直接映射为评论对象。
-- ------------------------------------------------------------
DROP FUNCTION IF EXISTS public.community_comment_add(TEXT, TEXT, TEXT);
CREATE FUNCTION public.community_comment_add(
  p_post_id TEXT,
  p_content TEXT,
  p_parent_id TEXT DEFAULT NULL
)
RETURNS TABLE(
  comment_id TEXT,
  comment_post_id TEXT,
  comment_author_id UUID,
  comment_content TEXT,
  comment_parent_id TEXT,
  comment_created_at TIMESTAMPTZ,
  post_comment_count INTEGER
) AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_content TEXT := btrim(COALESCE(p_content, ''));
  v_parent_in TEXT := NULLIF(btrim(COALESCE(p_parent_id, '')), '');
  v_parent TEXT;
  v_count INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录' USING ERRCODE = '28000';
  END IF;
  IF v_content = '' THEN
    RAISE EXCEPTION '评论内容不能为空' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_content) > 5000 THEN
    v_content := left(v_content, 5000);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.community_posts
     WHERE id = p_post_id AND COALESCE(is_deleted, false) = false
  ) THEN
    RAISE EXCEPTION '帖子不存在或已删除' USING ERRCODE = '22023';
  END IF;

  IF v_parent_in IS NOT NULL THEN
    SELECT c.id
      INTO v_parent
      FROM public.community_comments c
     WHERE c.id = v_parent_in
       AND c.post_id = p_post_id
       AND COALESCE(c.is_deleted, false) = false;
  END IF;

  INSERT INTO public.community_comments (post_id, author_id, content, parent_id)
  VALUES (p_post_id, v_uid, v_content, v_parent)
  RETURNING community_comments.id,
            community_comments.post_id,
            community_comments.author_id,
            community_comments.content,
            community_comments.parent_id,
            community_comments.created_at
  INTO comment_id, comment_post_id, comment_author_id, comment_content, comment_parent_id, comment_created_at;

  UPDATE public.community_posts
     SET comment_count = COALESCE(comment_count, 0) + 1,
         updated_at = now()
   WHERE id = p_post_id
   RETURNING comment_count INTO v_count;

  post_comment_count := COALESCE(v_count, 0);
  RETURN NEXT;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.community_comment_add(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.community_comment_add(TEXT, TEXT, TEXT) TO authenticated, service_role;

-- ------------------------------------------------------------
-- 3. 删除评论 RPC：作者或管理员可删；子回复提升到被删评论的父级
--    返回该帖最新评论数。
-- ------------------------------------------------------------
DROP FUNCTION IF EXISTS public.community_comment_delete(TEXT);
CREATE FUNCTION public.community_comment_delete(p_comment_id TEXT)
RETURNS INTEGER AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_author UUID;
  v_post TEXT;
  v_parent TEXT;
  v_is_admin BOOLEAN := false;
  v_count INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录' USING ERRCODE = '28000';
  END IF;

  SELECT author_id, post_id, parent_id
    INTO v_author, v_post, v_parent
    FROM public.community_comments
   WHERE id = p_comment_id
     AND COALESCE(is_deleted, false) = false;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles
     WHERE id = v_uid AND COALESCE(user_group, 'member') = 'admin'
  ) INTO v_is_admin;

  IF v_author <> v_uid AND COALESCE(v_is_admin, false) = false THEN
    RAISE EXCEPTION '无权删除该评论' USING ERRCODE = '42501';
  END IF;

  -- 楼中楼最多一层：删除父评论前把子回复提升到父级，避免连带丢失
  UPDATE public.community_comments
     SET parent_id = v_parent
   WHERE parent_id = p_comment_id;

  DELETE FROM public.community_comments WHERE id = p_comment_id;

  SELECT COUNT(*)::INTEGER INTO v_count
    FROM public.community_comments
   WHERE post_id = v_post
     AND COALESCE(is_deleted, false) = false;

  UPDATE public.community_posts
     SET comment_count = v_count,
         updated_at = now()
   WHERE id = v_post;

  RETURN v_count;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.community_comment_delete(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.community_comment_delete(TEXT) TO authenticated, service_role;

-- ------------------------------------------------------------
-- 4. 修正历史计数漂移（旧客户端直连写表时 RLS 会拦掉 comment_count 更新）
-- ------------------------------------------------------------
UPDATE public.community_posts p
   SET comment_count = COALESCE(c.cnt, 0)
  FROM (
    SELECT post_id, COUNT(*)::INTEGER AS cnt
      FROM public.community_comments
     WHERE COALESCE(is_deleted, false) = false
     GROUP BY post_id
  ) c
 WHERE p.id = c.post_id;

UPDATE public.community_posts p
   SET comment_count = 0
 WHERE COALESCE(p.comment_count, 0) <> 0
   AND NOT EXISTS (
     SELECT 1 FROM public.community_comments c
      WHERE c.post_id = p.id AND COALESCE(c.is_deleted, false) = false
   );

UPDATE public.community_posts p
   SET like_count = COALESCE(l.cnt, 0)
  FROM (
    SELECT post_id, COUNT(*)::INTEGER AS cnt
      FROM public.community_post_likes
     GROUP BY post_id
  ) l
 WHERE p.id = l.post_id;

UPDATE public.community_posts p
   SET like_count = 0
 WHERE COALESCE(p.like_count, 0) <> 0
   AND NOT EXISTS (
     SELECT 1 FROM public.community_post_likes l WHERE l.post_id = p.id
   );

-- ------------------------------------------------------------
-- 5. 管理员一键清空社区帖子（硬删除，级联评论/点赞/举报）
-- ------------------------------------------------------------
DROP FUNCTION IF EXISTS public.admin_clear_community_posts();
CREATE FUNCTION public.admin_clear_community_posts()
RETURNS INTEGER AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_admin BOOLEAN := false;
  v_count INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录' USING ERRCODE = '28000';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles
     WHERE id = v_uid AND COALESCE(user_group, 'member') = 'admin'
  ) INTO v_is_admin;

  IF COALESCE(v_is_admin, false) = false THEN
    RAISE EXCEPTION '仅管理员可清空社区' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.community_posts;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.admin_clear_community_posts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_clear_community_posts() TO authenticated, service_role;

-- ------------------------------------------------------------
-- 6. 迁移记录
-- ------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'migration_record'
  ) THEN
    PERFORM public.migration_record(
      'migration_v25',
      '社区升级：评论楼中楼 parent_id、评论发布/删除 RPC（原子维护 comment_count）、管理员一键清空社区 RPC'
    );
  END IF;
END $$;

-- ------------------------------------------------------------
-- 7. 自检（取消注释后在 SQL Editor 执行）
-- ------------------------------------------------------------
-- SELECT column_name, data_type FROM information_schema.columns
--  WHERE table_schema = 'public' AND table_name = 'community_comments' ORDER BY ordinal_position;
-- SELECT public.admin_clear_community_posts();  -- 仅管理员，谨慎执行

-- ============================================================
-- BASELINE FOOTER — 由 scripts/build-baseline-sql.js 自动生成，请勿手工编辑
-- 历史迁移（v2-v15）未在各自文件中调用 migration_record，
-- 这里统一用 INSERT ... ON CONFLICT DO NOTHING 补记到 migration_log；
-- 已存在的版本记录不会被覆盖；v16+ 的版本记录保留在原迁移文件中。
-- ============================================================

INSERT INTO public.migration_log (version, description) VALUES
  ('migration_v2', '历史迁移 migration_v2（baseline 快照补记）'),
  ('migration_v3', '历史迁移 migration_v3（baseline 快照补记）'),
  ('migration_v4', '历史迁移 migration_v4（baseline 快照补记）'),
  ('migration_v5', '历史迁移 migration_v5（baseline 快照补记）'),
  ('migration_v6', '历史迁移 migration_v6（baseline 快照补记）'),
  ('migration_v7', '历史迁移 migration_v7（baseline 快照补记）'),
  ('migration_v8', '历史迁移 migration_v8（baseline 快照补记）'),
  ('migration_v9', '历史迁移 migration_v9（baseline 快照补记）'),
  ('migration_v10', '历史迁移 migration_v10（baseline 快照补记）'),
  ('migration_v11', '历史迁移 migration_v11（baseline 快照补记）'),
  ('migration_v12', '历史迁移 migration_v12（baseline 快照补记）'),
  ('migration_v13', '历史迁移 migration_v13（baseline 快照补记）'),
  ('migration_v14', '历史迁移 migration_v14（baseline 快照补记）'),
  ('migration_v15', '历史迁移 migration_v15（baseline 快照补记）')
ON CONFLICT (version) DO NOTHING;

-- 基线自身版本记录（幂等；重复执行不会产生重复行）
SELECT public.migration_record(
  'baseline_latest',
  '单文件基线快照：schema.sql + schema_safe.sql + migration_v2..migration_v25'
);
