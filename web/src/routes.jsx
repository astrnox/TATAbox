/**
 * React 壳路由表（与 js/core/app-routes.js 对齐，并补充独立 legacy 页面 /wiki、/resources）
 * ----------------------------------------------------------------------------
 * 每个非重定向路由都 lazy import 一个 LegacyRoute / LegacyPageRedirect 包装组件；
 * 业务逻辑不在 React 中重写，仅通过 LegacyRoute 适配层调用 legacy 的 render/init 入口。
 */
import React, { lazy } from 'react';

function lazyLegacyRoute(routePath) {
  return lazy(() =>
    import('./LegacyRoute.jsx').then((mod) => ({
      default: (props) => <mod.default {...props} routePath={routePath} />
    }))
  );
}

function lazyPageRedirect(routePath) {
  return lazy(() =>
    import('./LegacyPageRedirect.jsx').then((mod) => ({
      default: (props) => <mod.default {...props} routePath={routePath} />
    }))
  );
}

export const ROUTES = {
  '/': {
    path: '/',
    title: '首页',
    kind: 'home',
    component: lazyLegacyRoute('/')
  },
  '/practice': {
    path: '/practice',
    title: '练习',
    kind: 'legacy',
    module: 'practice',
    init: 'initPractice',
    scripts: ['quizTools'],
    component: lazyLegacyRoute('/practice')
  },
  '/photo-quiz': {
    path: '/photo-quiz',
    title: '拍照录题',
    kind: 'legacy',
    module: 'photo-quiz',
    init: 'initPhotoQuiz',
    scripts: ['ocr', 'quizTools'],
    component: lazyLegacyRoute('/photo-quiz')
  },
  '/exam': {
    path: '/exam',
    title: '模拟考试',
    kind: 'legacy',
    module: 'exam',
    init: 'initExam',
    scripts: ['quizTools'],
    component: lazyLegacyRoute('/exam')
  },
  '/analytics': {
    path: '/analytics',
    title: '学习分析',
    kind: 'legacy',
    // app-routes.js 标注 module:'analytics'，但实际模块文件与 app-router.moduleMap 均为 'analytic'
    module: 'analytic',
    init: 'initAnalytics',
    scripts: ['fsrs'],
    waitAuth: true,
    component: lazyLegacyRoute('/analytics')
  },
  '/progress': {
    path: '/progress',
    title: '进度地图',
    kind: 'legacy',
    module: 'progress-map',
    render: 'renderProgressMapPage',
    component: lazyLegacyRoute('/progress')
  },
  '/user': {
    path: '/user',
    title: '用户中心',
    kind: 'legacy',
    module: 'user',
    init: 'initUser',
    scripts: ['dexie', 'fsrs', 'points', 'social'],
    auth: true,
    component: lazyLegacyRoute('/user')
  },
  '/privacy': {
    path: '/privacy',
    title: '隐私政策',
    kind: 'legacy',
    render: 'renderPrivacyPage',
    component: lazyLegacyRoute('/privacy')
  },
  '/rights': {
    path: '/rights',
    title: '版权与下架政策',
    kind: 'legacy',
    render: 'renderRightsPage',
    scripts: ['legal'],
    component: lazyLegacyRoute('/rights')
  },
  '/stats': {
    path: '/stats',
    title: '数据口径',
    kind: 'legacy',
    render: 'renderStatsPage',
    scripts: ['legal'],
    component: lazyLegacyRoute('/stats')
  },
  '/t-value': {
    path: '/t-value',
    title: '模块 T 值估算器',
    kind: 'legacy',
    module: 't-value',
    init: 'initTValue',
    component: lazyLegacyRoute('/t-value')
  },
  '/search': {
    path: '/search',
    title: '搜索',
    kind: 'legacy',
    render: 'renderSearchPage',
    scripts: ['search'],
    component: lazyLegacyRoute('/search')
  },
  '/admin': {
    path: '/admin',
    title: '管理员后台',
    kind: 'legacy',
    module: 'admin',
    init: 'initAdmin',
    auth: true,
    component: lazyLegacyRoute('/admin')
  },
  '/cards': {
    path: '/cards',
    title: '知识卡片',
    kind: 'legacy',
    module: 'cards',
    render: 'renderCardsPage',
    scripts: ['fsrs', 'dexie', 'purify'],
    component: lazyLegacyRoute('/cards')
  },
  '/community': {
    path: '/community',
    title: '社区',
    kind: 'legacy',
    module: 'community',
    init: 'initCommunity',
    scripts: ['purify', 'fsrs', 'dexie', 'social'],
    waitAuth: true,
    component: lazyLegacyRoute('/community')
  },
  '/leaderboard': {
    path: '/leaderboard',
    title: '排行榜',
    kind: 'legacy',
    render: 'renderLeaderboardPage',
    scripts: ['social'],
    waitAuth: true,
    component: lazyLegacyRoute('/leaderboard')
  },
  '/points-leaderboard': {
    path: '/points-leaderboard',
    title: '信用排行榜',
    kind: 'redirect',
    redirect: '/credit-leaderboard'
  },
  '/credit-leaderboard': {
    path: '/credit-leaderboard',
    title: '信用排行榜',
    kind: 'legacy',
    module: 'points-ui',
    init: 'initCreditLeaderboard',
    scripts: ['points'],
    waitAuth: true,
    component: lazyLegacyRoute('/credit-leaderboard')
  },
  '/credit': {
    path: '/credit',
    title: '信用中心',
    kind: 'legacy',
    module: 'points-ui',
    init: 'initCreditCenter',
    scripts: ['points'],
    waitAuth: true,
    component: lazyLegacyRoute('/credit')
  },
  '/knowledge-graph': {
    path: '/knowledge-graph',
    title: '知识图谱',
    kind: 'legacy',
    module: 'knowledge-graph',
    init: 'initKnowledgeGraph',
    component: lazyLegacyRoute('/knowledge-graph')
  },
  '/diagnosis': {
    path: '/diagnosis',
    title: '学情诊断',
    kind: 'legacy',
    module: 'smart-diagnosis',
    init: 'initSmartDiagnosis',
    scripts: ['ai'],
    auth: true,
    component: lazyLegacyRoute('/diagnosis')
  },
  '/pomodoro': {
    path: '/pomodoro',
    title: '专注模式',
    kind: 'redirect',
    redirect: '/study'
  },
  '/habits': {
    path: '/habits',
    title: '习惯养成',
    kind: 'redirect',
    redirect: '/study'
  },
  '/review': {
    path: '/review',
    title: '错题本',
    kind: 'redirect',
    redirect: '/wrongbook'
  },
  '/wrongbook': {
    path: '/wrongbook',
    title: '错题本',
    kind: 'legacy',
    module: 'wrongbook',
    init: 'initWrongbook',
    scripts: ['fsrs', 'dexie', 'ocr', 'purify', 'quizTools'],
    waitAuth: true,
    component: lazyLegacyRoute('/wrongbook')
  },
  '/review-deep': {
    path: '/review-deep',
    title: '错题本',
    kind: 'redirect',
    redirect: '/wrongbook'
  },
  '/study': {
    path: '/study',
    title: '学习管理',
    kind: 'legacy',
    module: 'study',
    init: 'initStudy',
    scripts: ['fsrs', 'dexie', 'quizTools'],
    css: ['css/study.css'],
    waitAuth: true,
    component: lazyLegacyRoute('/study')
  },
  '/videos': {
    path: '/videos',
    title: '生物动画视频',
    kind: 'legacy',
    module: 'bio-video',
    init: 'initBioVideo',
    component: lazyLegacyRoute('/videos')
  },
  '/bio-animation': {
    path: '/bio-animation',
    title: '生物动画视频',
    kind: 'redirect',
    redirect: '/videos'
  },
  '/dashboard': {
    path: '/dashboard',
    title: '仪表盘',
    kind: 'legacy',
    module: 'dashboard',
    init: 'initDashboard',
    scripts: ['fsrs', 'dexie'],
    auth: true,
    component: lazyLegacyRoute('/dashboard')
  },
  '/tutor': {
    path: '/tutor',
    title: 'AI 导师',
    kind: 'legacy',
    module: 'tutor',
    init: 'initTutor',
    scripts: ['ai'],
    component: lazyLegacyRoute('/tutor')
  },
  '/bio-lab': {
    path: '/bio-lab',
    title: '虚拟生物实验室',
    kind: 'legacy',
    module: 'bio-lab',
    init: 'initBioLab',
    component: lazyLegacyRoute('/bio-lab')
  },
  '/phet-sims': {
    path: '/phet-sims',
    title: 'PhET 互动模拟实验',
    kind: 'legacy',
    module: 'phet-sims',
    init: 'initPhetSims',
    component: lazyLegacyRoute('/phet-sims')
  },
  '/trends': {
    path: '/trends',
    title: '学情趋势',
    kind: 'legacy',
    module: 'trends',
    init: 'initTrends',
    waitAuth: true,
    component: lazyLegacyRoute('/trends')
  },
  '/teacher': {
    path: '/teacher',
    title: '教师协同视图',
    kind: 'legacy',
    module: 'teacher',
    init: 'initTeacher',
    waitAuth: true,
    component: lazyLegacyRoute('/teacher')
  },
  '/classroom': {
    path: '/classroom',
    title: '练习',
    kind: 'redirect',
    redirect: '/practice'
  },
  '/learning-hub': {
    path: '/learning-hub',
    title: '学习管理',
    kind: 'redirect',
    redirect: '/study',
    redirectFlag: 'lmc'
  },
  '/sketch': {
    path: '/sketch',
    title: '画板',
    kind: 'legacy',
    module: 'sketch-pad',
    render: 'renderSketchPadPage',
    component: lazyLegacyRoute('/sketch')
  },
  '/smiles': {
    path: '/smiles',
    title: '分子结构 (SMILES)',
    kind: 'legacy',
    module: 'rdkit-viewer',
    render: 'renderSmilesPage',
    scripts: ['integrations'],
    component: lazyLegacyRoute('/smiles')
  },
  '/molecules': {
    path: '/molecules',
    title: '3D 分子查看',
    kind: 'legacy',
    module: 'molecule-viewer',
    render: 'renderMoleculesPage',
    scripts: ['integrations'],
    component: lazyLegacyRoute('/molecules')
  },
  '/genome': {
    path: '/genome',
    title: '基因组浏览器',
    kind: 'legacy',
    module: 'genome-browser',
    render: 'renderGenomeBrowserPage',
    scripts: ['integrations'],
    component: lazyLegacyRoute('/genome')
  },
  '/daily-billion': {
    path: '/daily-billion',
    title: '每日亿题',
    kind: 'legacy',
    module: 'daily-billion',
    init: 'initDailyBillion',
    scripts: ['quizTools'],
    waitAuth: true,
    component: lazyLegacyRoute('/daily-billion')
  },
  '/bio-calc': {
    path: '/bio-calc',
    title: 'Bio 分计算器',
    kind: 'legacy',
    module: 'bio-calc',
    render: 'renderBioCalcPage',
    scripts: ['fsrs'],
    waitAuth: true,
    component: lazyLegacyRoute('/bio-calc')
  },
  '/reset-password': {
    path: '/reset-password',
    title: '设置新密码',
    kind: 'legacy',
    render: 'renderResetPasswordPage',
    component: lazyLegacyRoute('/reset-password')
  },
  // —— 独立 legacy HTML 页面（非 SPA 模块）：整页跳转复用，保证视觉 1:1 ——
  '/wiki': {
    path: '/wiki',
    title: '生物百科',
    kind: 'page',
    href: 'wiki.html',
    component: lazyPageRedirect('/wiki')
  },
  '/resources': {
    path: '/resources',
    title: '学习资源',
    kind: 'page',
    href: 'resources.html',
    component: lazyPageRedirect('/resources')
  }
};

/** 与旧 app-router.getRouteFromHash 一致：未知路由回退到首页 */
export function resolveRoute(path) {
  return (path && ROUTES[path]) || ROUTES['/'];
}

/** 校验用：React 路由表覆盖的路径列表 */
export const ROUTE_PATHS = Object.keys(ROUTES);
