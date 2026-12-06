/**
 * @jest-environment jsdom
 *
 * 社区升级回归：
 * 1) 帖子/评论使用统一 BioQuestMarkdown 渲染（表格、代码块、图片灯箱类）；
 * 2) 云端返回空结果时不再回退种子帖（data/community.json 已清空）；
 * 3) v25 迁移提供楼中楼列、评论计数 RPC 与管理清空 RPC；
 * 4) 评论删除/帖子自删能力已导出。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '../..');
const utilsSrc = fs.readFileSync(path.join(ROOT, 'js/core/utils.js'), 'utf8');
const communitySrc = fs.readFileSync(path.join(ROOT, 'js/pages/community.js'), 'utf8');
const socialSrc = fs.readFileSync(path.join(ROOT, 'js/core/sb-social.js'), 'utf8');
const migrationSrc = fs.readFileSync(path.join(ROOT, 'sql/migration_v25_community.sql'), 'utf8');

let originalMarkdown;

beforeAll(() => {
  (0, eval)(utilsSrc); // eslint-disable-line no-eval
  (0, eval)(communitySrc); // eslint-disable-line no-eval
  (0, eval)(socialSrc); // eslint-disable-line no-eval
  originalMarkdown = window.BioQuestMarkdown;
});

afterAll(() => {
  window.BioQuestMarkdown = originalMarkdown;
});

test('完整 Markdown：标题 / 表格 / 代码块', () => {
  const md = '## 标题\n\n| 列A | 列B |\n| --- | --- |\n| 1 | 2 |\n\n```js\nconsole.log(1)\n```';
  const html = window.renderMarkdown(md);
  expect(html).toContain('<h2>标题</h2>');
  expect(html).toContain('<table');
  expect(html).toContain('<th>列A</th>');
  expect(html).toContain('<pre><code>');
  expect(html).toContain('console.log(1)');
});

test('Markdown 图片带灯箱类与懒加载', () => {
  const html = window.renderMarkdown('![示意图](https://example.com/a.png)');
  expect(html).toContain('alt="示意图"');
  expect(html).toContain('community-img-clickable');
  expect(html).toContain('loading="lazy"');
});

test('原始 HTML/脚本被转义，不产生可执行节点', () => {
  const html = window.renderMarkdown('<script>alert(1)</script>');
  expect(html).not.toContain('<script>');
  expect(html).toContain('&lt;script&gt;');
});

test('BioQuestMarkdown 缺失时回退到简化渲染', () => {
  window.BioQuestMarkdown = null;
  const html = window.renderMarkdown('**加粗**');
  expect(html).toContain('<strong>加粗</strong>');
  window.BioQuestMarkdown = originalMarkdown;
});

test('云端为空时不再使用种子帖（种子数据已清空）', () => {
  const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/community.json'), 'utf8'));
  expect(Array.isArray(seed.posts)).toBe(true);
  expect(seed.posts).toHaveLength(0);
  // fetchPosts 必须以 result.ok !== false 为准返回云端空结果，而不是调用 _loadSeedPosts
  expect(communitySrc).toContain('result.ok !== false');
  expect(communitySrc).not.toContain('Supabase 返回空结果时降级到本地 seed');
});

test('v25 迁移：楼中楼 + 评论 RPC + 管理员清空 RPC', () => {
  expect(migrationSrc).toContain('ADD COLUMN IF NOT EXISTS parent_id');
  expect(migrationSrc).toContain('CREATE FUNCTION public.community_comment_add');
  expect(migrationSrc).toContain('CREATE FUNCTION public.community_comment_delete');
  expect(migrationSrc).toContain('CREATE FUNCTION public.admin_clear_community_posts');
  expect(migrationSrc).toContain("migration_record(\n      'migration_v25'");
});

test('社区导出评论删除与帖子自删能力', () => {
  expect(typeof window.deletePostComment).toBe('function');
  expect(typeof window.deleteOwnCommunityPost).toBe('function');
});
