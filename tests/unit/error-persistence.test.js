/**
 * @jest-environment jsdom
 *
 * 常驻错误卡片回归
 * -------------------------------------------------
 * 锁定：
 *   1) 错误写入 localStorage，刷新/切页后仍可恢复；
 *   2) success/info 提示不会移除错误卡片；
 *   3) 同一文案去重并累计次数；
 *   4) 只有用户主动关闭才移除对应错误。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const SRC = fs.readFileSync(path.join(ROOT, 'js/core/utils.js'), 'utf8');

beforeAll(() => {
  window.eval(SRC);
});

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = '';
  if (typeof window.clearAllPersistentErrors === 'function') {
    window.clearAllPersistentErrors();
  }
});

describe('常驻错误卡片', () => {
  test('错误出现后，普通成功提示不会把它顶掉', () => {
    window.reportVisibleError('保存失败：网络不可用', 'stack line');
    expect(document.querySelectorAll('.bq-error-card').length).toBe(1);

    window.showToast('已保存', 'success');
    expect(document.getElementById('bioquest-toast')).toBeTruthy();
    expect(document.querySelectorAll('.bq-error-card').length).toBe(1);
    expect(document.getElementById('bioquest-error-stack').textContent).toContain('保存失败');
  });

  test('同一错误去重并累计次数，且落盘到 localStorage', () => {
    window.reportVisibleError('网络异常');
    window.reportVisibleError('网络异常');

    const list = window.getPersistentErrors();
    expect(list.length).toBe(1);
    expect(list[0].count).toBe(2);
    expect(localStorage.getItem('tatabox_persistent_error')).toContain('网络异常');
    expect(document.getElementById('bioquest-error-stack').textContent).toContain('第 2 次');
  });

  test('只清除指定错误，其余错误保留', () => {
    window.reportVisibleError('错误 A');
    window.reportVisibleError('错误 B');
    const list = window.getPersistentErrors();
    expect(list.length).toBe(2);

    window.clearPersistentError(list[0].id);
    const left = window.getPersistentErrors();
    expect(left.length).toBe(1);
    expect(left[0].message).not.toBe(list[0].message);
    expect(document.querySelectorAll('.bq-error-card').length).toBe(1);
  });

  test('“全部知道了”清空错误栈', () => {
    window.reportVisibleError('错误 A');
    window.reportVisibleError('错误 B');
    window.clearAllPersistentErrors();

    expect(window.getPersistentErrors().length).toBe(0);
    expect(document.getElementById('bioquest-error-stack')).toBeNull();
  });

  test('旧格式（无 id）的错误会自动补 id，关闭按钮仍能删除', () => {
    localStorage.setItem('tatabox_persistent_error', JSON.stringify([
      { message: '旧版本留下的错误', ts: Date.now() }
    ]));
    const list = window.getPersistentErrors();
    expect(list.length).toBe(1);
    expect(list[0].id).toBeTruthy();

    window.clearPersistentError(list[0].id);
    expect(window.getPersistentErrors().length).toBe(0);
  });

  test('“请先登录”等引导语不再被判为常驻错误', () => {
    window.showToast('请先登录后再操作');
    expect(document.querySelectorAll('.bq-error-card').length).toBe(0);
    expect(document.getElementById('bioquest-toast')).toBeTruthy();
  });
});
