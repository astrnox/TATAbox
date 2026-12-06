-- ============================================================
-- TATABOX — 立即清空社区全部帖子（手动一次性脚本）
-- ============================================================
-- 用途：用户要求「删除社区里面的全部帖子」时，在 Supabase SQL Editor
--      直接执行本文件即可。它会硬删除 community_posts 的全部行。
--
-- 级联关系：
--   community_comments.post_id      -> ON DELETE CASCADE
--   community_post_likes.post_id    -> ON DELETE CASCADE
--   community_reports.post_id       -> ON DELETE CASCADE（migration_v5_reports.sql）
--
-- 注意：此操作不可恢复；执行前请确认已备份需要保留的内容。
--       日常管理也可使用后台「社区管理 → 清空全部帖子」按钮
--       （依赖 sql/migration_v25_community.sql 的 RPC）。
-- ============================================================

BEGIN;

DO $$
DECLARE
  v_posts INTEGER := 0;
  v_comments INTEGER := 0;
  v_likes INTEGER := 0;
BEGIN
  SELECT COUNT(*) INTO v_posts FROM public.community_posts;
  SELECT COUNT(*) INTO v_comments FROM public.community_comments;
  SELECT COUNT(*) INTO v_likes FROM public.community_post_likes;

  DELETE FROM public.community_posts;

  RAISE NOTICE '已删除 % 篇帖子（连带 % 条评论、% 个点赞）', v_posts, v_comments, v_likes;
END $$;

COMMIT;

-- 验证：应返回 0
-- SELECT COUNT(*) AS remaining_posts FROM public.community_posts;
