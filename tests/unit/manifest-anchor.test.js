/**
 * P0-10：manifest CDN 锚点 repo 比对必须大小写不敏感。
 * GitHub 仓库名本身不区分大小写；本地 origin 可能是 astrnox/tatabox 而 manifest 写 TATAbox。
 */
const { normalizeRepoSlug, reposMatch } = require('../../scripts/verify-manifest-anchor.js');

describe('manifest anchor repo slug 比较（P0-10）', () => {
  test('大小写不同但指向同一仓库 → 匹配', () => {
    expect(reposMatch('astrnox/TATAbox', 'astrnox/tatabox')).toBe(true);
    expect(reposMatch('ASTRNOX/TATABOX', 'astrnox/tatabox')).toBe(true);
  });

  test('尾部 .git 与空白被忽略', () => {
    expect(normalizeRepoSlug(' astrnox/TATAbox.git ')).toBe('astrnox/tatabox');
    expect(reposMatch('astrnox/TATAbox.git', 'astrnox/tatabox')).toBe(true);
  });

  test('不同 owner/repo → 不匹配', () => {
    expect(reposMatch('astrnox/TATAbox', 'qian163/TATAbox')).toBe(false);
    expect(reposMatch('astrnox/TATAbox', 'astrnox/OtherRepo')).toBe(false);
  });

  test('空值与非法输入不会误判为匹配', () => {
    expect(normalizeRepoSlug(null)).toBe('');
    expect(reposMatch('', '')).toBe(true);
    expect(reposMatch(null, 'astrnox/TATAbox')).toBe(false);
  });
});
