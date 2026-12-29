# 数据库基线 `sql/baseline_latest.sql`（P1-9）

## 1. 用途与适用场景

- **全新环境（推荐）**：在 Supabase SQL Editor 中**只执行一次** `sql/baseline_latest.sql`，即可得到
  最新完整 schema、RLS 策略、Storage Bucket、版本记录，满足「新环境只执行 baseline 即可运行
  排行榜 / 打卡 / 评论计数 / 信用流水 / 错题复习 / 题目反馈 / 学习工具 / 百科」的验收要求。
- **已有数据的旧环境**：继续按版本顺序执行 `sql/migration_v*.sql` 升级，**不要**用
  `baseline_latest.sql` 覆盖线上库。原因：
  - `migration_v14` 会轮换管理员口令哈希（`UPDATE admin_config ... gen_random_bytes(16)`）；
  - `migration_v15` 在 TOTP 种子为空/损坏时会重新生成种子；
  - `incremental_update.sql` 内含一次性数据清理/回填 DML（见 §3.3）；
  - 旧库升级需要保留既有数据与既有管理员凭据，逐版本迁移是唯一受支持的升级路径。

## 2. 文件与工具

| 文件 | 作用 |
| --- | --- |
| `sql/baseline_latest.sql` | 自动生成的单文件基线快照（请勿手工编辑） |
| `scripts/build-baseline-sql.js` | 按顺序合并源文件生成 baseline；`--check` 校验是否过期 |
| `scripts/verify-baseline-sql.js` | 独立部署自检：存在性、源文件顺序、版本记录、标识性语句、重复/冲突表定义 |
| `scripts/verify-migrations.js` | 原有迁移校验；已增加 baseline 缺失/过期检查 |
| `tests/unit/p1-baseline-sql.test.js` | 不依赖 Postgres 的生成 / `--check` / 内容回归测试 |

常用命令：

```bash
# 重新生成 baseline（新增/修改迁移后必须执行）
node scripts/build-baseline-sql.js

# 校验 baseline 是否与当前迁移一致（CI 门禁用，过期返回非零）
node scripts/build-baseline-sql.js --check

# 独立自检（等价于建议的 npm run db:verify 核心）
node scripts/verify-baseline-sql.js

# 原有迁移校验（同时检查 baseline 存在且覆盖最新迁移）
node scripts/verify-migrations.js
```

建议在 `package.json` 增加（本次未改 `package.json`，避免与其他改动冲突）：

```json
{
  "scripts": {
    "db:build": "node scripts/build-baseline-sql.js",
    "db:check": "node scripts/build-baseline-sql.js --check",
    "db:verify": "node scripts/verify-baseline-sql.js && node scripts/verify-migrations.js"
  }
}
```

## 3. 合并顺序与内容

`build-baseline-sql.js` 按以下确定性顺序拼接（不写入时间戳，保证 `--check` 可复现）：

1. `sql/migration_tracker.sql`（`migration_log` 表与 `public.migration_record()` 的唯一来源）
2. `sql/schema.sql`
3. `sql/schema_safe.sql`
4. `sql/storage_policies.sql`（`bioquest-ebooks` bucket 与 storage 策略）
5. `sql/question_images_storage.sql`（`question-images` bucket 与 storage 策略）
6. `sql/wiki_entries.sql`（百科词条表与只读策略）
7. `sql/migration_v2.sql` → `sql/migration_v3_security.sql`
8. `sql/incremental_update.sql`
9. 其余 `sql/migration_v*.sql`：从 `migration_v4_password_reset.sql` 起按版本号升序，同版本按
   文件名升序（`v6` 为 `migration_v6_class_memberships.sql` → `migration_v6_security_hardening.sql`）

> **为什么 `incremental_update.sql` 放在 v3 之后、v4 之前**：
> - `v2` 已添加 `profiles.device_id`，`v3` 已添加 `profiles.user_key TEXT`，因此其
>   `ALTER TABLE profiles ALTER COLUMN device_id DROP NOT NULL` 不会因缺列报错，且
>   `user_key` 保持 canonical 的 `TEXT` 类型（不会被 legacy 的 `CHAR(8)` 抢占）；
> - `v2` 先创建 canonical 的 `feedbacks` / `cr_appeals`，`incremental_update` 中同名的
>   `CREATE TABLE IF NOT EXISTS` 自动跳过，不会覆盖 v2 schema；
> - 其中旧的 `handle_new_user` 会被随后 `v4` 的完整实现覆盖（保留 `user_key` 自动生成）；
> - 其中临时创建的宽松策略（`cards_public_insert` / `questions_public_insert`、
>   `profiles_admin_update` / `profiles_admin_delete`、`cr_logs_insert`）会分别被
>   `v6`、`v22`、`v24` 清理/收紧，最终状态安全。

每个源文件前有固定标记，便于审计与校验：

```sql
-- ============================================================
-- >>> SOURCE: sql/migration_v25_community.sql
-- ============================================================
```

源文件内容保持原样（保留其既有幂等写法：`CREATE ... IF NOT EXISTS`、`CREATE OR REPLACE`、
`DROP ... IF EXISTS`、`DO $$ ... $$` 守卫等）。`baseline_latest.sql` 自身不会被再次合并。

### 3.0 纳入 / 排除清单

**纳入（32 个源文件）**

| 源文件 | 作用 / 纳入理由 |
| --- | --- |
| `migration_tracker.sql` | `migration_log` 与 `migration_record()` |
| `schema.sql` / `schema_safe.sql` | 基础表、索引、RLS 与旧库兼容列补齐（均幂等） |
| `storage_policies.sql` | 电子书 Storage Bucket 与 4 条策略（`ON CONFLICT` + `pg_policies` 守卫，幂等） |
| `question_images_storage.sql` | 题目图片 Bucket 与 4 条策略（`ON CONFLICT` + `pg_policies` 守卫，幂等；依赖 `bioquest_is_admin()`，已由 schema.sql 提供） |
| `wiki_entries.sql` | 百科词条表/索引/只读策略（`IF NOT EXISTS` + `pg_policies` 守卫，幂等） |
| `migration_v2.sql` … `migration_v25_community.sql`（25 个文件，v6 两个） | 版本化 schema/策略/函数 |
| `incremental_update.sql` | 补齐 `daily_checkins`、`cr_logs`、`review_cards`、`question_feedbacks`、`achievements`、`ebook_pdfs`、`q_bounties`、`study_tasks`、`focus_sessions`、`notes`、`schedules` 等业务表、索引、RLS、触发器与 GRANT；全文件 DDL 均带 `IF NOT EXISTS` / DO 守卫（幂等） |

**排除**

| 源文件 | 排除理由 |
| --- | --- |
| `community_clear_all_posts.sql` | 手动一次性脚本，会 `DELETE FROM public.community_posts` 清空全部社区数据，破坏性 |
| `fix_rls_for_upload.sql` | 已废弃的一次性修复（文件头注明「请勿再运行」）；其移除匿名写策略的职责已由 `migration_v6_security_hardening.sql` 完成 |
| `email_template.sql` | 纯注释/HTML 配置文档，不含可执行 SQL，不属于 schema/策略，无需进入 baseline |
| `baseline_latest.sql` | 生成产物自身，避免递归合并 |

### 3.1 版本记录设计

- `v2`–`v15` 为历史迁移，原文件未调用 `migration_record`。baseline 末尾用一段幂等补记统一写入：

  ```sql
  INSERT INTO public.migration_log (version, description) VALUES
    ('migration_v2', '历史迁移 migration_v2（baseline 快照补记）'),
    ...
  ON CONFLICT (version) DO NOTHING;
  ```

  已存在的版本行不会被覆盖；`v6` 两个并行文件只记录一次 `migration_v6`。
- `v16`–`v25` 原迁移文件已自带 `migration_record('migration_vN', ...)`，baseline 原样保留。
- 文件末尾调用：

  ```sql
  SELECT public.migration_record(
    'baseline_latest',
    '单文件基线快照：schema.sql + schema_safe.sql + migration_v2..migration_v25'
  );
  ```

  注：`incremental_update.sql` 属于历史脚本，不单独写入 `migration_log` 版本；其结构已随
  `baseline_latest` 快照一并交付。

查询已应用版本：

```sql
SELECT version, applied_at, description
FROM public.migration_log
ORDER BY applied_at;
```

### 3.2 幂等与重复定义说明

- 全部顶层 `CREATE TABLE` 均带 `IF NOT EXISTS`；`DO` 块内的建表/建索引由块内条件守卫。
- 存在多处**幂等重叠定义**（`schema.sql` / `schema_safe.sql` / `incremental_update.sql` 都包含
  `community_posts`、`feedbacks`、`cr_appeals` 等表的 `CREATE TABLE IF NOT EXISTS`）。首个定义生效，
  后续同名语句自动跳过，不构成运行时 schema 冲突；`verify-baseline-sql.js` 会输出提示并统计。
  其中 `feedbacks` / `cr_appeals` 以 `migration_v2` 的 canonical 定义为准（v2 在 incremental 之前），
  `community_posts.author_name` 由 v2 的 `ADD COLUMN IF NOT EXISTS` 补齐。
- `verify-baseline-sql.js` 还会强制校验关键业务表（35 张）、关键索引（28 个）、关键 RLS 策略（56 条）、
  关键函数（22 个）与关键触发器（8 个）均存在，防止 baseline 遗漏打卡/信用/错题/反馈/存储对象。

### 3.3 遗留对象与已知副作用（透明说明）

`incremental_update.sql` 是历史增量脚本，虽然可安全重复执行（DDL 均幂等、不报错），但带有以下
遗留行为，baseline 原样保留并在此明确提示：

1. **一次性数据清理/回填 DML**（全新空库执行为无操作，但**禁止在已有业务数据的库重跑 baseline**）：
   - `DELETE FROM questions WHERE id IN ('q_test999', 'q_batch_a', 'q_batch_b', 'q_000NaN')`
   - `DELETE FROM cards WHERE id NOT IN (SELECT id FROM cards ORDER BY id ASC LIMIT 200)`（会只保留
     前 200 张卡片，重跑会误删后续新增卡片）
   - `DELETE FROM profiles WHERE username = 'testuser_debug'` 与
     `DELETE FROM auth.users WHERE email = 'testuser_debug@bioquest.local'`
   - `UPDATE profiles SET cr = 50 ...` / `UPDATE profiles SET user_group = ...`（基于旧 `cr` 列校正）
   - 另有 `v7` 每次执行都会按 `points` 重算 `user_group`、`v14` 轮换管理员口令哈希、`v15` 生成
     TOTP 种子。**结论：baseline 仅用于全新环境；已有数据的库必须走逐版本迁移。**
2. **未被后续迁移移除的遗留触发器/策略**（不影响新环境验收，后续可用 v26 收敛）：
   - `on_cr_updated`（基于旧 `cr` 列，仅当 UPDATE 显式写 `cr` 列时触发；当前业务写 `points`）
   - `on_feedback_created`（建议反馈加分，v24 的 `recompute_points_v2_on_log` 已兼容）
   - `on_streak_updated`、`on_email_confirmed`（打卡/邮箱验证辅助触发器，保留有效）
   - 重复的管理员策略名：`cards_admin_update/delete`、`questions_admin_update/delete` 与
     `schema.sql` 的 `cards_update_admin` 等语义重叠（均为 admin-only，不放开匿名写）
3. **旧表结构被 canonical 定义覆盖**：`incremental_update.sql` 中 `feedbacks`（含 `content` 列、
   `id UUID`）与 `cr_appeals`（`id TEXT`）的定义因 v2 先执行而被跳过，实际生效的是 v2 schema；
   若未来发现旧代码依赖 `feedbacks.content`，应新增显式迁移补列，而不是依赖重叠定义。
4. **Storage 依赖**：`storage_policies.sql` / `question_images_storage.sql` 依赖 Supabase 的
   `storage.buckets` / `storage.objects`（Supabase 项目默认存在）；纯 Postgres 容器验证需自建
   storage 桩（见 §5 方案 B）。
5. **`user_key` 类型**：因 v3 先于 `incremental_update.sql` 执行，`profiles.user_key` 为 `TEXT`
   （而非 legacy 的 `CHAR(8)`），与 canonical 迁移链一致。

全新环境执行 baseline 后，请按 `migration_v15_admin_totp.sql` 末尾说明把 TOTP 密钥录入身份验证器。

## 4. 新增迁移时的维护流程

1. 新增 `sql/migration_v26_xxx.sql`，在文件内调用 `migration_record('migration_v26', ...)`。
2. 运行 `node scripts/build-baseline-sql.js` 重新生成 `sql/baseline_latest.sql`。
3. 运行 `node scripts/build-baseline-sql.js --check`、`node scripts/verify-baseline-sql.js`、
   `node scripts/verify-migrations.js`，三者必须全部通过。
4. 提交迁移文件与重新生成的 baseline（不要手工改 baseline）。

若忘记重新生成，`verify-migrations.js` 与 `verify-baseline-sql.js` 都会因缺少最新迁移源/版本记录而失败。

## 5. 未来用 Postgres 容器验证「baseline == 全迁移顺序执行」

当前仓库只做静态校验（不依赖容器）。后续在 CI 中可增加如下步骤，用临时 Postgres/Supabase 容器
比较两条路径的最终 schema（diff 应为空）：

### 方案 A：Supabase 本地栈（最贴近线上）

```bash
supabase start
supabase db reset --db-url "postgresql://postgres:postgres@127.0.0.1:54322/postgres"
```

分别建两个数据库执行两条路径：

```bash
BASE_URL="postgresql://postgres:postgres@127.0.0.1:54322"
psql "$BASE_URL/postgres" -c "CREATE DATABASE verify_baseline;"
psql "$BASE_URL/postgres" -c "CREATE DATABASE verify_migrations;"

# 路径 A：只执行 baseline
psql "$BASE_URL/verify_baseline" -v ON_ERROR_STOP=1 -f sql/baseline_latest.sql

# 路径 B：按 baseline 的源顺序逐个执行全量源文件
psql "$BASE_URL/verify_migrations" -v ON_ERROR_STOP=1 -f sql/migration_tracker.sql
psql "$BASE_URL/verify_migrations" -v ON_ERROR_STOP=1 -f sql/schema.sql
psql "$BASE_URL/verify_migrations" -v ON_ERROR_STOP=1 -f sql/schema_safe.sql
psql "$BASE_URL/verify_migrations" -v ON_ERROR_STOP=1 -f sql/storage_policies.sql
psql "$BASE_URL/verify_migrations" -v ON_ERROR_STOP=1 -f sql/question_images_storage.sql
psql "$BASE_URL/verify_migrations" -v ON_ERROR_STOP=1 -f sql/wiki_entries.sql
psql "$BASE_URL/verify_migrations" -v ON_ERROR_STOP=1 -f sql/migration_v2.sql
psql "$BASE_URL/verify_migrations" -v ON_ERROR_STOP=1 -f sql/migration_v3_security.sql
psql "$BASE_URL/verify_migrations" -v ON_ERROR_STOP=1 -f sql/incremental_update.sql
for f in $(ls sql/migration_v*.sql | grep -Ev 'migration_v(2|3)_' | sort -V); do
  psql "$BASE_URL/verify_migrations" -v ON_ERROR_STOP=1 -f "$f"
done

# 对比最终 schema（应无差异）
pg_dump --schema-only --no-owner --no-privileges "$BASE_URL/verify_baseline" > /tmp/baseline.sql
pg_dump --schema-only --no-owner --no-privileges "$BASE_URL/verify_migrations" > /tmp/migrations.sql
diff -u /tmp/baseline.sql /tmp/migrations.sql
```

补充建议（在 CI 中作为断言）：

- 两个库各再执行一次 `psql -v ON_ERROR_STOP=1 -f sql/baseline_latest.sql`，验证 baseline 重复执行幂等。
- 查询 `SELECT version FROM public.migration_log ORDER BY version;`，确认两条路径的版本集合一致
  （`v2`…`v25` 与 `baseline_latest`）。
- 对比 `pg_policies`、`pg_proc`、`information_schema.columns` 等目录，排查 `pg_dump` 未覆盖的
  权限/策略差异（`GRANT`/`REVOKE` 与 RLS 策略）。

### 方案 B：纯 Postgres 镜像（需自建 Supabase 兼容桩）

`schema.sql` 依赖 Supabase 的 `auth.users`、`auth.uid()` 以及 `anon` / `authenticated` /
`service_role` 角色；`storage_policies.sql` / `question_images_storage.sql` 还依赖
`storage.buckets` 与 `storage.objects`。若用 `postgres:15` 镜像，需要先执行最小桩：

```sql
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE IF NOT EXISTS auth.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT,
  raw_user_meta_data JSONB DEFAULT '{}'::jsonb,
  email_confirmed_at TIMESTAMPTZ,
  confirmed_at TIMESTAMPTZ GENERATED ALWAYS AS (email_confirmed_at) STORED,
  encrypted_password TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

-- storage 桩（仅纯 Postgres 验证需要；Supabase 项目自带）
CREATE SCHEMA IF NOT EXISTS storage;
CREATE TABLE IF NOT EXISTS storage.buckets (
  id TEXT PRIMARY KEY,
  name TEXT,
  public BOOLEAN DEFAULT false,
  file_size_limit BIGINT,
  allowed_mime_types TEXT[]
);
CREATE TABLE IF NOT EXISTS storage.objects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id TEXT,
  name TEXT,
  owner UUID,
  created_at TIMESTAMPTZ DEFAULT now()
);
```

桩准备完成后，按方案 A 的两条路径执行并 `diff`。由于 Supabase 扩展/角色行为可能与纯镜像有差异，
建议 CI 优先使用方案 A。
