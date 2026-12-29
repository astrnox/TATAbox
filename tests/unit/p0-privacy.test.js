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

describe('P0-8 注册/发帖/上传前的未成年人监护人同意', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    window.localStorage.clear();
    loadPrivacy();
  });

  test('取消不写入同意；勾选同意后持久化，后续直接通过', async () => {
    const p1 = window.BioQuestConsent.ensure('register');
    const modal = document.getElementById('bq-consent-modal');
    expect(modal).not.toBeNull();
    // 未勾选时确认按钮禁用
    expect(document.getElementById('bq-consent-ok').disabled).toBe(true);
    document.getElementById('bq-consent-cancel').click();
    await expect(p1).resolves.toBe(false);
    expect(window.BioQuestConsent.isConfirmed('register')).toBe(false);

    const p2 = window.BioQuestConsent.ensure('register');
    const cb = document.getElementById('bq-consent-checkbox');
    cb.checked = true;
    cb.dispatchEvent(new Event('change'));
    document.getElementById('bq-consent-ok').click();
    await expect(p2).resolves.toBe(true);
    expect(window.BioQuestConsent.isConfirmed('register')).toBe(true);
    expect(window.localStorage.getItem('tatabox_consent_v2_register')).toBe('1');

    // 已同意后不再弹窗
    await expect(window.BioQuestConsent.ensure('register')).resolves.toBe(true);
    expect(document.getElementById('bq-consent-modal')).toBeNull();
  });

  test('注册/发帖/上传流程都接入 consent 确认', () => {
    const root = path.join(__dirname, '..', '..');
    expect(fs.readFileSync(path.join(root, 'js/core/auth-ui.js'), 'utf8')).toContain("BioQuestConsent.ensure('register')");
    expect(fs.readFileSync(path.join(root, 'js/pages/community.js'), 'utf8')).toContain("BioQuestConsent.ensure('community')");
    const photo = fs.readFileSync(path.join(root, 'js/pages/photo-quiz.js'), 'utf8');
    expect(photo).toContain("BioQuestConsent.ensure('upload')");
    expect(photo.split("BioQuestConsent.ensure('upload')").length).toBeGreaterThanOrEqual(3);
  });
});
