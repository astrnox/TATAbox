/**
 * P1-8：旧 lite.html 链接兼容重定向 → 主站纯净模式（?mode=pure）
 * 不再维护第二套刷题 UI；旧五视图 hash 映射到主站路由。
 */
(function () {
  'use strict';
  var map = {
    '#/today': '#/',
    '#/practice': '#/practice',
    '#/review': '#/wrongbook',
    '#/wrong': '#/wrongbook',
    '#/board': '#/credit-leaderboard'
  };
  var hash = location.hash || '#/today';
  var targetHash = map[hash] || '#/';
  var url = 'index.html?mode=pure' + targetHash;
  try { location.replace(url); } catch (e) { /* 忽略 */ }
})();
