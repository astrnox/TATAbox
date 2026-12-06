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
