/**
 * P1-9 单文件数据库基线回归（不依赖 Postgres 容器）：
 *   - sql/baseline_latest.sql 与当前迁移源一致，可通过 --check；
 *   - baseline 按顺序包含 tracker/schema/schema_safe/storage/wiki/全部 migration_v*，
 *     incremental_update 位于 v3 之后、v4 之前；
 *   - 包含 daily_checkins / cr_logs / review_cards / question_feedbacks 等关键表、
 *     索引、策略、函数与触发器，并记录所有迁移版本与 baseline_latest；
 *   - 不包含明确排除的破坏性/废弃脚本；
 *   - 生成脚本可复现、--check 能发现过期或缺失文件；
 *   - verify-baseline-sql.js 与 verify-migrations.js 均通过。
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '../..');
const SQL_DIR = path.join(ROOT, 'sql');
const BASELINE = path.join(SQL_DIR, 'baseline_latest.sql');
const BUILD_SCRIPT = path.join(ROOT, 'scripts/build-baseline-sql.js');
const VERIFY_SCRIPT = path.join(ROOT, 'scripts/verify-baseline-sql.js');
const VERIFY_MIGRATIONS = path.join(ROOT, 'scripts/verify-migrations.js');

function stripComments(sql) {
  return sql.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '');
}

function runNode(script, args = []) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: ROOT,
    encoding: 'utf8'
  });
}

function listMigrationFiles() {
  return fs.readdirSync(SQL_DIR)
    .filter((file) => /^migration_v\d+.*\.sql$/i.test(file))
    .map((file) => ({ file, version: Number(/^migration_v(\d+)/i.exec(file)[1]) }))
    .sort((a, b) => a.version - b.version || a.file.localeCompare(b.file))
    .map((e) => e.file);
}

let tmpDir;

beforeAll(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tatabox-baseline-'));
});

afterAll(() => {
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('P1-9 一键 baseline SQL', () => {
  test('baseline_latest.sql 存在且与当前迁移一致（--check 通过）', () => {
    expect(fs.existsSync(BASELINE)).toBe(true);
    const res = runNode(BUILD_SCRIPT, ['--check']);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('与当前迁移一致');
  });

  test('按顺序合并全部源文件，并包含 migration_log / migration_record 定义', () => {
    const baseline = fs.readFileSync(BASELINE, 'utf8');
    const migrationFiles = listMigrationFiles();
    const v3Files = migrationFiles.filter((f) => /^migration_v3_/i.test(f));
    const expected = [
      'migration_tracker.sql',
      'schema.sql',
      'schema_safe.sql',
      'storage_policies.sql',
      'question_images_storage.sql',
      'wiki_entries.sql'
    ];
    for (const file of migrationFiles) {
      expected.push(file);
      if (file === v3Files[v3Files.length - 1]) expected.push('incremental_update.sql');
    }
    const markers = [...baseline.matchAll(/^-- >>> SOURCE: sql\/([^\s]+)\s*$/gm)].map((m) => m[1]);

    expect(markers).toEqual(expected);
    expect(markers).toContain('incremental_update.sql');
    expect(markers.indexOf('migration_v3_security.sql'))
      .toBeLessThan(markers.indexOf('incremental_update.sql'));
    expect(markers.indexOf('incremental_update.sql'))
      .toBeLessThan(markers.indexOf('migration_v4_password_reset.sql'));
    expect(markers.filter((f) => f === 'migration_v6_class_memberships.sql')).toHaveLength(1);
    expect(markers.filter((f) => f === 'migration_v6_security_hardening.sql')).toHaveLength(1);
    expect(markers.indexOf('migration_v6_class_memberships.sql'))
      .toBeLessThan(markers.indexOf('migration_v6_security_hardening.sql'));
    expect(markers).not.toContain('baseline_latest.sql');
    for (const excluded of ['community_clear_all_posts.sql', 'fix_rls_for_upload.sql', 'email_template.sql']) {
      expect(markers).not.toContain(excluded);
    }

    expect(baseline).toMatch(/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+migration_log/i);
    expect(baseline).toMatch(/CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.migration_record/i);
    expect(baseline).toMatch(/migration_record\s*\(\s*'baseline_latest'/);
    expect(baseline).toMatch(/INSERT\s+INTO\s+public\.migration_log\s*\(version,\s*description\)\s+VALUES/i);
    expect(baseline).toMatch(/ON\s+CONFLICT\s*\(\s*version\s*\)\s*DO\s+NOTHING/i);
  });

  test('包含打卡/信用/错题/反馈/学习工具/百科/存储关键表、索引与策略', () => {
    const sqlOnly = stripComments(fs.readFileSync(BASELINE, 'utf8'));

    const tables = [
      'daily_checkins', 'cr_logs', 'review_cards', 'question_feedbacks', 'feedbacks',
      'cr_appeals', 'achievements', 'ebook_pdfs', 'q_bounties', 'q_bounty_answers',
      'study_tasks', 'focus_sessions', 'notes', 'schedules', 'schedule_items', 'wiki_entries'
    ];
    for (const table of tables) {
      expect(sqlOnly).toMatch(new RegExp(`CREATE\\s+TABLE\\s+IF\\s+NOT\\s+EXISTS\\s+(?:public\\.)?${table}\\b`, 'i'));
    }

    const indexes = [
      'idx_checkins_user_date', 'idx_cr_logs_user', 'idx_review_cards_due',
      'idx_review_cards_concept', 'idx_question_feedbacks_user', 'idx_feedbacks_user',
      'idx_ebook_pdfs_category', 'wiki_entries_title_idx', 'uq_daily_checkins_user_date',
      'uq_cr_logs_event'
    ];
    for (const index of indexes) {
      expect(sqlOnly).toMatch(new RegExp(`CREATE\\s+(?:UNIQUE\\s+)?INDEX\\s+IF\\s+NOT\\s+EXISTS\\s+(?:public\\.)?${index}\\b`, 'i'));
    }

    const policies = [
      'checkins_select', 'checkins_insert', 'cr_logs_select_own', 'review_cards_select_own',
      'review_cards_insert_own', 'question_feedbacks_select', 'question_feedbacks_select_admin',
      'feedbacks_select', 'achievements_select', 'ebook_pdfs_select', 'q_bounties_select_all',
      'study_tasks_own', 'notes_own', 'schedules_own',
      'ebook_upload_auth', 'ebook_read_public', 'question_images_read_public',
      'question_images_upload_admin', 'wiki_entries public read'
    ];
    for (const policy of policies) {
      expect(sqlOnly).toContain(policy);
    }

    for (const fn of ['record_checkin', 'award_credit', 'community_comment_add', 'adjust_cr_on_feedback']) {
      expect(sqlOnly).toMatch(new RegExp(`FUNCTION\\s+(?:public\\.)?${fn}\\s*\\(`, 'i'));
    }
  });

  test('记录全部迁移版本：v2-v15 由 footer 补记，v16+ 保留原 migration_record', () => {
    const baseline = fs.readFileSync(BASELINE, 'utf8');
    const sqlOnly = stripComments(baseline);
    const versions = [...new Set(listMigrationFiles().map((f) => Number(/^migration_v(\d+)/i.exec(f)[1])))]
      .sort((a, b) => a - b);

    expect(versions[0]).toBe(2);
    expect(versions[versions.length - 1]).toBe(25);

    for (const v of versions) {
      expect(baseline).toContain(`'migration_v${v}'`);
      const recordRe = new RegExp(`migration_record\\s*\\(\\s*'migration_v${v}'`, 'i');
      if (v >= 16) {
        expect(sqlOnly).toMatch(recordRe);
      } else {
        expect(sqlOnly).not.toMatch(recordRe);
      }
    }

    // 关键迁移的标识性对象仍在 baseline 中
    expect(baseline).toContain('CREATE TABLE IF NOT EXISTS daily_questions');
    expect(baseline).toContain('CREATE OR REPLACE FUNCTION public.resolve_login_email');
    expect(baseline).toContain('CREATE FUNCTION public.community_comment_add');
    expect(baseline).toContain('CREATE POLICY profiles_insert_policy');
  });

  test('生成脚本可复现：写入临时文件与仓库 baseline 完全一致', () => {
    const out = path.join(tmpDir, 'baseline.generated.sql');
    const gen = runNode(BUILD_SCRIPT, ['--out', out]);
    expect(gen.status).toBe(0);
    expect(fs.existsSync(out)).toBe(true);
    expect(fs.readFileSync(out, 'utf8')).toBe(fs.readFileSync(BASELINE, 'utf8'));

    const check = runNode(BUILD_SCRIPT, ['--check', '--out', out]);
    expect(check.status).toBe(0);
    expect(check.stdout).toContain('与当前迁移一致');
  });

  test('--check 对过期文件与缺失文件返回非零并给出修复提示', () => {
    const stale = path.join(tmpDir, 'baseline.stale.sql');
    fs.writeFileSync(stale, fs.readFileSync(BASELINE, 'utf8') + '-- stale edit\n', 'utf8');
    const staleRes = runNode(BUILD_SCRIPT, ['--check', '--out', stale]);
    expect(staleRes.status).not.toBe(0);
    expect(staleRes.stderr).toMatch(/已过期/);
    expect(staleRes.stderr).toContain('build-baseline-sql.js');

    const missing = path.join(tmpDir, 'not-exist.sql');
    const missingRes = runNode(BUILD_SCRIPT, ['--check', '--out', missing]);
    expect(missingRes.status).not.toBe(0);
    expect(missingRes.stderr).toMatch(/缺少/);
  });

  test('verify-baseline-sql.js 与 verify-migrations.js 均通过并输出摘要', () => {
    const baselineRes = runNode(VERIFY_SCRIPT);
    expect(baselineRes.status).toBe(0);
    expect(baselineRes.stdout).toContain('[verify-baseline-sql] 摘要');
    expect(baselineRes.stdout).toContain('baseline_latest');
    expect(baselineRes.stdout).toContain('v2..v25');
    expect(baselineRes.stdout).toContain('关键对象：');
    expect(baselineRes.stdout).toContain('incremental_update');

    const migrationsRes = runNode(VERIFY_MIGRATIONS);
    expect(migrationsRes.status).toBe(0);
    expect(migrationsRes.stdout).toContain('最新 v25');
  });
});
