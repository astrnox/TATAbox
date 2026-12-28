/**
 * @jest-environment jsdom
 *
 * P0-8：首次访问隐私提示的「我知道了」不能被复选框禁用；
 * 不勾选也能关闭并持久化，避免反复遮挡模考说明。
 */
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(
  path.join(__dirname, '..', '..', 'js', 'core', 'app-privacy.js'),
  'utf8'
);

function loadPrivacy() {
  // app-privacy.js 是全局脚本，在 jsdom 中直接执行并挂到 window
  const factory = new Function('window', 'document', 'localStorage', SRC);
  factory(window, document, window.localStorage);
}

describe('P0-8 隐私提示', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    window.localStorage.clear();
    // 跳过 onboarding 延迟，直接验证隐私提示本身
    window.localStorage.setItem('tatabox_onboarding_done', 'true');
    loadPrivacy();
  });

  test('不勾选复选框也能点「我知道了」关闭并写入已读标记', () => {
    window._maybeShowPrivacyNotice();
    const notice = document.getElementById('privacy-notice');
    expect(notice).not.toBeNull();

    const btn = notice.querySelector('button');
    expect(btn.disabled).toBe(false);

    btn.click();
    expect(document.getElementById('privacy-notice')).toBeNull();
    expect(window.localStorage.getItem('tatabox_privacy_notice_seen')).toBe('1');
    // 未勾选时不应写入年龄/监护人同意
    expect(window.localStorage.getItem('tatabox_age_consent')).toBeNull();
  });

  test('勾选后关闭会额外写入年龄确认', () => {
    window._maybeShowPrivacyNotice();
    const notice = document.getElementById('privacy-notice');
    const checkbox = notice.querySelector('input[type="checkbox"]');
    checkbox.checked = true;
    notice.querySelector('button').click();
    expect(window.localStorage.getItem('tatabox_privacy_notice_seen')).toBe('1');
    expect(window.localStorage.getItem('tatabox_age_consent')).toBe('1');
  });

  test('已读后不再重复弹出', () => {
    window.localStorage.setItem('tatabox_privacy_notice_seen', '1');
    window._maybeShowPrivacyNotice();
    expect(document.getElementById('privacy-notice')).toBeNull();
  });

  test('非首页不弹，避免遮挡模考说明', () => {
    window.location.hash = '#/exam';
    window._maybeShowPrivacyNotice();
    expect(document.getElementById('privacy-notice')).toBeNull();
    window.location.hash = '';
  });
});
