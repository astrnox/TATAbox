/**
 * legacy 资源清单（CSS / 脚本），与根 index.html 的加载顺序保持一致。
 * 仅做「按路由注入」的编排，不复制 legacy 逻辑；所有文件仍来自部署根目录的 js/、css/。
 */

/** 与根 index.html 同步/异步加载的首屏 CSS 集合（路径相对站点根） */
export const BASE_CSS = [
  'css/bundle-core.css',
  'css/loaders.css',
  'css/pure-mode.css',
  'css/figure-viewer.css',
  'css/countdown.css',
  'css/practice.css',
  'css/footer.css',
  'css/analytics.css',
  'css/user.css',
  'css/cards.css',
  'css/announcements.css',
  'css/habits.css',
  'css/phet-sims.css',
  'css/bio-video.css',
  'css/daily-billion.css',
  'css/offline-status.css',
  'css/eggs.css',
  'css/theme-transition.css',
  'css/achievements.css'
];

/**
 * 壳启动与首页/通用页所需的核心 legacy 脚本（顺序对齐根 index.html）。
 * 说明：
 *   - 排除 boot-mask / legacy-fallback / theme-init / legacy-probe / frame-guard / script-retry / sw-register：
 *     这些属于旧 index.html 的启动外壳与降级逻辑，React 壳有对应实现（错误边界、主题 Provider 等）；
 *   - 包含 app-boot.js，但 react-legacy-bridge.js 已先把 _AppState.initialized 置 true，
 *     因此 initApp() 不会抢占路由，仅复用其 waitAuthReady / showStorageStatus / restoreSettings 等工具函数。
 */
export const CORE_SCRIPTS = [
  'js/core/boot-lazy.js',
  'js/core/logger.js',
  'js/core/utils.js',
  'js/core/trusted-types.js',
  'js/core/figure-viewer.js',
  'js/core/offline-queue.js',
  'js/core/offline-status.js',
  'js/engagement/countdown.js',
  'js/engagement/eggs.js',
  'js/engagement/badge-motifs.js',
  'js/core/config.js',
  'js/core/event-bus.js',
  'js/core/record-session.js',
  'js/core/csp-events.js',
  'js/core/a11y-utils.js',
  'js/core/app-routes.js',
  'js/core/auth-ui.js',
  'js/core/app-leaderboard.js',
  'js/core/app.js',
  'react-legacy-bridge.js',
  'js/core/app-auth.js',
  'js/core/app-home.js',
  'js/pages/home-quiz.js',
  'js/core/app-router.js',
  'js/core/app-modules.js',
  'js/core/app-pages.js',
  'js/core/app-privacy.js',
  'js/core/app-donation.js',
  'js/core/app-shell.js',
  'js/core/app-boot.js',
  'js/core/app-feedback.js',
  'js/core/micro-details.js',
  'js/core/sync-tabs.js',
  'js/core/error-recovery.js',
  'js/core/question-model.js',
  'js/core/score-engine.js',
  'js/core/question-utils.js',
  'js/core/loader.js',
  'js/pages/onboarding.js',
  'js/core/lazy-images.js',
  'js/core/theme-transition.js',
  'js/core/empty-state.js',
  'js/core/glossary-panel.js',
  'js/core/asset-base.js',
  'js/core/kb-search.js',
  'js/core/learning-diagnosis.js',
  'js/core/t-value.js',
  'js/core/pure-mode.js',
  'js/engagement/achievements.js'
];

/**
 * 路由级脚本分组：仅在进入对应路由时按需加载（顺序即依赖顺序）。
 * 页面模块本体（js/pages/*.js、js/integrations/*.js 等）仍由 legacy 的 window.loadModule 加载。
 */
export const SCRIPT_GROUPS = {
  quizTools: [
    'js/core/answer-regrade.js',
    'js/core/question-i18n.js',
    'js/core/print-utils.js',
    'js/core/cell-loader.js',
    'js/core/shortcut-panel.js',
    'js/core/report-issue.js'
  ],
  fsrs: [
    'js/vendor/ts-fsrs.umd.min.js',
    'js/algo/fsrs-algorithm.js',
    'js/algo/fsrs.worker.js',
    'js/algo/fsrs-optimizer.js',
    'js/vendor/lz-string.min.js'
  ],
  dexie: [
    'js/vendor/dexie.min.js'
  ],
  purify: [
    'js/vendor/purify.min.js'
  ],
  ocr: [
    'js/integrations/ocr-engine.js'
  ],
  search: [
    'js/core/app-search.js'
  ],
  legal: [
    'js/core/rights-config.js',
    'js/core/legal-pages.js'
  ],
  points: [
    'js/engagement/points-ui.js'
  ],
  social: [
    'js/engagement/notifications.js',
    'js/engagement/points-ui.js'
  ],
  ai: [
    'js/vendor/dexie.min.js',
    'js/vendor/purify.min.js',
    'js/ai/ai-key-store.js',
    'js/ai/ai-client.js',
    'js/ai/multi-agent.js',
    'js/engagement/tts.js',
    'js/core/kb-store.js',
    'js/integrations/ai-chat-enhanced.js'
  ],
  integrations: [
    'js/integrations/vendor-init.js',
    'js/integrations/diagram-renderer.js',
    'js/integrations/data-store.js'
  ]
};
