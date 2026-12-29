# P1-7 React 轻壳迁移说明（第一步：Vite + React 适配层壳）

> 对应改进项 P1-7「新轻壳（Vite + React）+ 全站迁移（UI 1:1，不改视觉）」。
> **诚实定位**：本阶段交付的是「React 轻壳 + LegacyRoute 适配层」，**没有重写任何业务逻辑**（判分、题库加载、FSRS、storage、社区、模考等全部仍由 `js/` 下的 legacy 模块执行）；视觉 1:1 复用旧 CSS 与旧页面结构。这是渐进式绞杀迁移的第一步，后续按路由逐个替换为原生 React 组件。

---

## 1. 交付物与目录

```
web/                              # 新建的 Vite + React 轻壳工程（只允许改这里）
  package.json                    # react / react-dom / vite / @vitejs/plugin-react；dev/build/preview
  vite.config.js                  # base './'、outDir '../react-dist'、emptyOutDir、hash 文件名
  index.html                      # 仅 Vite 入口 + 标题/主题同步初始化 + meta/CSP
  public/
    react-legacy-bridge.js        # 经典脚本桥：禁用 legacy initApp 抢占路由、绑定 #page-content
  build/
    legacy-fragments.mjs          # 构建期从根 index.html 抽取 header/mobileNav/footer/首页片段（虚拟模块）
    dev-legacy-assets.mjs         # dev 中间件：把 /js /css /data /独立 html 等映射回仓库根
  src/
    main.jsx                      # 入口：feature flag 判断 → ErrorBoundary → ThemeProvider → App
    App.jsx                       # HashRouter + ShellLayout + 路由分发（重定向 / 独立页 / lazy LegacyRoute）
    router.jsx                    # 轻量 hash 路由（兼容 #/xxx 与 #/practice?source=cnbo）
    routes.jsx                    # 路由表：与 js/core/app-routes.js 对齐（43 条）+ /wiki /resources
    theme.jsx                     # ThemeProvider：三态 light/dark/night，沿用 localStorage `bioquest-theme`
    ErrorBoundary.jsx             # 错误边界：可恢复 UI（重试 / 回首页 / 旧版页面 / 刷新）
    ShellLayout.jsx               # 布局：壳片段槽位 + main + 启动期基础资源注入 + 交互绑定
    LegacyRoute.jsx               # 适配层组件：loading / 失败回退 / 卸载清理
    LegacyPageRedirect.jsx        # 独立 legacy HTML 页面（wiki.html / resources.html）整页复用
    RouteLoading.jsx              # Suspense / 重定向加载态
    legacy/
      manifest.js                 # 基础 CSS（18 个）、核心脚本（45 个）、路由脚本分组
      assetLoader.js              # CSS/JS 按需注入（串行队列、Promise 缓存、路由 CSS 可回收）
      legacyRender.js             # 挂载/卸载：loadModule → initXxx/renderXxx；首页 reinitHomeComponents
      bridge.js                   # 壳交互桥：data-route 委托 / 主题 / 汉堡菜单 / 更多下拉 / 路由同步
      legacyEntry.js              # 旧版回退入口与 ?legacy=1 / localStorage flag
    styles/
      shell.css                   # @import ../../../css/tokens.css + 壳最小样式（加载/错误/夜巡回退）
react-dist/                       # 构建产物（不提交，由 `cd web && npm run build` 生成）
scripts/verify-react-shell.js     # 产物校验脚本（支持 --build）
docs/P1-7-React迁移说明.md        # 本文档
```

根 `index.html`、根 `package.json`、`js/`、`css/`、`sw.js` **均未修改**。

---

## 2. 架构说明

```
浏览器
  └─ react-dist/index.html（2 个 <script>：内联主题防闪 + Vite module 入口）
       └─ React 壳
            ├─ ErrorBoundary            捕获渲染异常，提供可恢复 UI
            ├─ ThemeProvider            三态主题（bioquest-theme）
            └─ HashRouter + ShellLayout
                 ├─ header / 移动端导航 / footer / 底部标签栏
                 │     └─ 构建期从根 index.html 抽取的 legacy 片段（视觉 1:1）
                 ├─ <main><div id="page-content" class="page-content">…</div></main>
                 │     └─ LegacyRoute（React.lazy，每个路由一个 lazy 包装）
                 │          1) assetLoader 按路由注入 legacy CSS / 脚本
                 │          2) 复用 legacy app-router 守卫（_checkRouteAccess / waitAuthReady）
                 │          3) window.loadModule(module) 加载 js/pages|integrations|admin/…
                 │          4) 调用 legacy 的 initXxx / renderXxx(target)
                 │          5) 卸载：清空容器、销毁全屏模块、回收路由专属 CSS
                 └─ legacy 交互桥（bridge.js）
                      data-route 点击委托、主题切换、汉堡菜单、更多下拉、排行榜入口、
                      标题/导航/底部标签栏高亮同步、initSupabase + 隐私提示
```

### 2.1 为什么能在 React 壳里跑 legacy 脚本

- legacy 是「经典脚本 + 全局词法绑定」架构（`const Routes`、`const _AppState`、函数声明挂到 `window`）。适配层通过动态 `<script>` 串行注入，执行顺序与根 `index.html` 一致，跨脚本全局绑定天然可用。
- `react-legacy-bridge.js` 在 `js/core/app.js` 之后、`js/core/app-boot.js` 之前执行，把 `_AppState.initialized = true`，使 `app-boot.js` 的 `initApp()` 直接 return（不抢路由、不重复绑定事件）；同时把 `#page-content` 写入 `_AppState.rootElement`（ES module 无法直接写全局词法 `const`，必须由经典脚本桥接）。
- `app-boot.js` 仍然加载，用于复用 `waitAuthReady`、`showStorageStatus`、`restoreSettings` 等工具函数；`initApp` 本身被 `initialized` 短路。
- 页面模块本体仍由 legacy 的 `window.loadModule()` 加载（自带 `_moduleDeps` 依赖表、去重、重试、超时），适配层只负责「何时调用哪个入口函数」。
- 路由守卫复用 `window._checkRouteAccess` / `window._denyRouteAccess`（来自 `app-router.js`），未登录时显示与旧站一致的「请先登录」页。

### 2.2 首页（`/`）如何 1:1 复用

构建期 `web/build/legacy-fragments.mjs` 读取仓库根 `index.html`（只读），按标签深度配对抽取：

- `<a class="skip-link">`、`<header class="header">`、移动端导航（`#mobileOverlay` + `#mobileNav`）、`.social-bar` + `<footer class="footer">` + `#bottomTabBar` → 虚拟模块 `virtual:legacy-shell`（壳布局直接渲染）；
- `#page-content` 内部 HTML（含首屏每日一题、倒计时、统计条、每日一题、公益、CTA）→ 虚拟模块 `virtual:legacy-home`（仅 `/` 路由动态 import，独立 chunk `_virtual_legacy-home-*.js`）。

`/` 路由挂载时把 `homeHtml` 写入 `#page-content` 并调用 `window.reinitHomeComponents()`（倒计时 / HomeQuiz / 统计数 / 滚动动画），与旧站行为一致。

### 2.3 样式策略

- `web/src/styles/shell.css` 通过相对路径 `@import '../../../css/tokens.css'` 引入设计令牌，Vite 构建期打包进 `react-dist/assets/index-<hash>.css`（8.9 KB / gzip 2.6 KB）。`tokens.css` 内无外链 `url()`，可安全打包。
- 页面视觉所需的 legacy CSS（`css/bundle-core.css` 等 18 个基础文件，合计约 360.9 KB）由 `assetLoader` 在启动期以 `<link href="css/...">` 从**部署站点根目录**动态注入；路由专属 CSS（目前仅 `/study` 的 `css/study.css`）带 `data-route-only="1"`，卸载时回收。
- 由于 CSS 路径与旧 `index.html` 完全一致，CSS 内部的相对资源（`fonts/`、`images/` 等）解析行为不变。

### 2.4 主题（三态）

- `ThemeProvider` 沿用 `localStorage['bioquest-theme']`（与 `js/core/theme-init.js` 相同 key），支持 `light` / `dark` / `night` 三态循环；无存储时跟随 `prefers-color-scheme`（只映射 light/dark，与旧逻辑一致）。
- 同步写入 legacy `saveSetting('theme', …)`（若 `storage.js` 已加载），并监听 `data-theme` 属性变化与 `storage` 事件，保证与 legacy `toggleTheme()` 双向同步；`bridge.js` 把 `window.toggleTheme` 包装到 ThemeProvider（`amber/indigo/rose` 强调色主题仍转发旧实现）。
- `web/index.html` 内有同步主题脚本防闪烁，CSP 用 `'sha256-…'` 放行，不使用 `'unsafe-inline'`。
- 说明：旧 `tokens.css` 的 `night` 调色板只定义在 `html[data-ui="lite"]` 下，主站旧 CSS 只有 light/dark；`shell.css` 里补了一段 `html[data-theme="night"]` 回退映射（琥珀暗色 + legacy `--color-*` 别名），保证第三态在主站可读可见。

### 2.5 CSP

- 生产：保留根 `index.html` 的严格 CSP（`script-src 'self'` + 主题内联脚本 sha256 + 既有 CDN 白名单；无 `'unsafe-inline'`、无 `'unsafe-eval'`，保留 `'wasm-unsafe-eval'`）。
- dev：`vite.config.js` 的 `devCspPlugin` 在 serve 模式移除 meta CSP —— Vite HMR / `@vitejs/plugin-react` 的 React Refresh preamble 需要内联脚本与 `ws:` 连接。**这是 dev 与 prod 的已知差异**，不影响生产 CSP。

---

## 3. 路由覆盖（已迁移 = 通过适配层 1:1 复用）

`web/src/routes.jsx` 覆盖 `js/core/app-routes.js` 全部 **43 条**路由，并补充 `/wiki`、`/resources`（独立 legacy HTML 页面，整页跳转复用），共 **45 条**。每个非重定向路由都 `React.lazy` 包装一个 `LegacyRoute` / `LegacyPageRedirect`。

| 路由 | legacy 模块 / 入口 | 说明 |
| --- | --- | --- |
| `/` | 首页片段 + `reinitHomeComponents()` | 虚拟模块 `virtual:legacy-home` |
| `/practice` | `loadModule('practice')` → `initPractice` | 练习 / 判分 / 题库加载完全复用旧模块 |
| `/photo-quiz` | `photo-quiz` → `initPhotoQuiz` | 额外按需注入 OCR 引擎 |
| `/exam` | `exam` → `initExam` | 模考 / 计时 / 交卷复用旧模块 |
| `/analytics` | `analytic` → `initAnalytics` | 注意：`app-routes.js` 写的是 `module:'analytics'`，实际文件与旧 router 均为 `analytic` |
| `/progress` | `progress-map` → `renderProgressMapPage` | |
| `/user` | `user` → `initUser`（auth 守卫） | 按需注入 Dexie / FSRS / points / notifications |
| `/privacy` | `renderPrivacyPage` | 核心脚本已含 |
| `/rights`、`/stats` | `renderRightsPage` / `renderStatsPage` | 按需注入 `rights-config.js` + `legal-pages.js` |
| `/search` | `renderSearchPage` | 按需注入 `app-search.js` |
| `/admin` | `admin` → `initAdmin`（auth 守卫） | |
| `/cards` | `cards` → `renderCardsPage` | 按需注入 FSRS / Dexie / DOMPurify |
| `/community` | `community` → `initCommunity` | 按需注入 purify / FSRS / Dexie / points / notifications |
| `/leaderboard` | `renderLeaderboardPage` | |
| `/credit-leaderboard`、`/credit` | `points-ui` → `initCreditLeaderboard` / `initCreditCenter` | |
| `/knowledge-graph` | `knowledge-graph` → `initKnowledgeGraph` | 依赖 `metabolic-map` 由 `loadModule` 处理 |
| `/diagnosis` | `smart-diagnosis` → `initSmartDiagnosis`（auth 守卫） | 按需注入 AI 分组 |
| `/wrongbook` | `wrongbook` → `initWrongbook` | 按需注入 FSRS / Dexie / OCR / purify / quizTools |
| `/study` | `study` → `initStudy` | 额外注入 `css/study.css`（路由专属，可回收） |
| `/videos` | `bio-video` → `initBioVideo` | |
| `/dashboard` | `dashboard` → `initDashboard`（auth 守卫） | |
| `/tutor` | `tutor` → `initTutor` | 按需注入 AI 分组（AI Key / 多智能体 / TTS / KB / DOMPurify） |
| `/bio-lab`、`/phet-sims`、`/trends`、`/teacher` | 对应 `initXxx` | |
| `/sketch`、`/smiles`、`/molecules`、`/genome` | 对应 `renderXxx` | 集成模块按需 `loadModule` |
| `/daily-billion` | `daily-billion` → `initDailyBillion` | 卸载时调用 `destroyDailyBillion()` |
| `/bio-calc` | `bio-calc` → `renderBioCalcPage` | |
| `/reset-password` | `renderResetPasswordPage` | |
| `/wiki`、`/resources` | 整页跳转 `wiki.html` / `resources.html` | 非 SPA 模块，独立页面 1:1 复用 |
| 重定向 | `/points-leaderboard→/credit-leaderboard`、`/pomodoro→/study`、`/habits→/study`、`/review→/wrongbook`、`/review-deep→/wrongbook`、`/bio-animation→/videos`、`/classroom→/practice`、`/learning-hub→/study`（带 `redirectFlag:'lmc'`） | 与旧 `app-routes.js` 一致 |
| 未知路由 | 回退到 `/`（与旧 `getRouteFromHash` 一致） | |

> 旧深链保留：`#/xxx` 与 `#/practice?source=cnbo` 等 query 形式都由 hash 路由解析；query 变化会重新挂载对应 LegacyRoute（与旧 hashchange 重渲染行为对齐）。

---

## 4. Feature flag 与回退旧版

| 方式 | 行为 |
| --- | --- |
| URL 加 `?legacy=1` | 整页跳转到旧版入口（保留当前 hash 深链），不加载 React 壳 |
| `localStorage.tatabox_shell_mode = 'legacy'` | 持久化回退旧版（每次进入都跳转） |
| URL 加 `?legacy=0` | 清除持久化回退，回到 React 壳（并清理 URL 参数） |
| 适配层加载失败 / React 错误边界 | 页面内显示可恢复 UI，提供「重试」「打开旧版页面」「返回首页」「刷新」 |
| 独立页面 | `/wiki`、`/resources` 直接整页跳转到 `wiki.html` / `resources.html` |

**旧版入口文件名**：默认 `legacy.html`（即部署接入时把旧根 `index.html` 另存为 `legacy.html` 放在站点根目录）。可用 `localStorage.tatabox_legacy_entry` 或 `window.__TATABOX_LEGACY_ENTRY__` 覆盖；dev 模式下 `/legacy.html` 由 `dev-legacy-assets.mjs` 映射到仓库根 `index.html`，可直接验证回退。

---

## 5. 部署接入说明（由父任务/维护者执行）

1. 构建：`cd web && npm install && npm run build`，产物在仓库根 `react-dist/`：
   - `index.html`、`assets/index-<hash>.js`、`assets/index-<hash>.css`、`assets/*-<hash>.js`、`react-legacy-bridge.js`。
2. 将 `react-dist/` 的**内容**部署到站点根目录（与现有 `js/`、`css/`、`data/`、`images/`、`icons/`、`fonts/`、独立 `.html` 同级）；`base: './'` 与 legacy 相对路径都要求这种根部署（或整体子目录部署时保持一致）。
3. 把旧根 `index.html` 另存为 `legacy.html`（回退入口）；**不要删除** `js/`、`css/`、`data/` 等旧资源——适配层按需从根目录加载它们。
4. Service Worker：本阶段 React 壳**未注册**旧 `sw-register.js`（避免旧 SW 缓存旧 `index.html` 与新壳冲突）；接入时需同步更新 `sw.js` 的预缓存/导航回退策略。
5. `manifest.json`、`icons/`、`og-image.png` 等保持根目录即可（`web/index.html` 仍引用它们）。

dev 调试：`cd web && npm run dev`。`dev-legacy-assets.mjs` 会把 `/js`、`/css`、`/data`、`/images`、`/icons`、`/fonts`、`/assets`、`/videos`、`/resource` 及根目录 `*.html`、`/legacy.html` 映射回仓库根；dev 模式会临时移除 meta CSP（见 2.5）。

---

## 6. 性能预算与验收

### 6.1 当前实测（2026-12-29，`vite build` 产物）

| 项 | 数值 |
| --- | --- |
| `react-dist` 总产物 | **237.6 KB（gzip 72.0 KB）**，7 个文件 |
| 首屏直出（index.html + 入口 JS/CSS + 桥） | **193.9 KB（gzip 61.7 KB）** |
| 入口 `<script>` 标签 | **2 个**（内联主题脚本 1 + module 入口 1；预算 ≤ 20） |
| 路由级懒加载 | `LegacyRoute` 5.2 KB、`LegacyPageRedirect` 0.8 KB、首页 HTML chunk 38.8 KB（仅 `/` 加载） |
| 启动后按需注入的 legacy 基础资源 | CSS 18 个约 **360.9 KB**（raw）；核心脚本 45 个约 **680.0 KB**（raw，浏览器 HTTP 缓存可复用） |
| 路由级 legacy 资源 | 脚本分组 + `loadModule` 按路由加载（FSRS / Dexie / OCR / AI / purify 等不进入首屏） |

**诚实说明**：`react-dist` 壳本身很轻（gzip 72 KB），但当前适配层为了 1:1 复用，启动期仍会注入旧 CSS 18 个 + 旧核心脚本 45 个（约 1.0 MB raw，gzip 后显著更小且可被浏览器缓存）。因此「首屏传输较旧站下降 ≥50%」在**本适配层阶段尚未完全达成**——本阶段先解决「路由/布局/懒加载/错误边界/主题/入口 script 标签」的架构问题；下一步通过把核心脚本进一步按路由拆分、并把高频路由（模考/错题/练习/我的）改写为原生 React 组件来达成传输预算。旧站首屏约 2.02 MB / 143 请求，新壳首屏入口已从 87 个 `<script>` 降到 2 个，legacy 资源改为按需 + 分组加载。

### 6.2 验收命令

```bash
cd web && npm install && npm run build
node scripts/verify-react-shell.js            # 仅校验产物
node scripts/verify-react-shell.js --build    # 先构建再校验（可选）
```

`scripts/verify-react-shell.js` 校验：
1. `react-dist/index.html`、`assets/`、`react-legacy-bridge.js`、hash 文件名存在；
2. 入口 `<script>` 标签数 ≤ 20（当前 2）；
3. 生产 CSP 不含 `'unsafe-inline'`，且内联脚本 sha256 与 CSP 匹配；
4. `js/core/app-routes.js` 全部路由 + 任务关键 17 路由被 `web/src/routes.jsx` 覆盖；
5. 适配层引用了 `loadModule`、`initPractice`/`initWrongbook`/`renderCardsPage`、`reinitHomeComponents`、`js/core/app-modules.js`、`js/core/app-routes.js`、`js/core/loader.js`、`js/pages/home-quiz.js`、`js/algo/fsrs-algorithm.js`、`BASE_CSS`、`cleanupLegacyRoute`、`legacy.html` 回退入口；
6. 输出产物体积摘要（raw / gzip / 首屏直出）。

本次已用 Playwright（Chromium headless，临时静态服务器模拟根部署）做冒烟验证：
- `#/` 首页渲染（`#page-content` 32.6 KB，header 背景 `rgb(26,47,29)` 证明 legacy CSS 生效，`window.HomeQuiz` / `window.loadModule` / `_authReadyDone=true` 就绪，无 console error）；
- `#/practice`、`#/cards`、`#/study`、`#/community`、`#/tutor`、`#/privacy`、`#/rights`、`#/stats`、`#/search`、`#/review`（重定向到错题本）、`#/dashboard`（未登录显示「请先登录」）均正常渲染、无 console error；
- `#/wiki` 整页跳转到 `wiki.html`；
- 主题循环 `light → dark → night → light` 正确写入 `localStorage['bioquest-theme']`，night 背景 `rgb(13,12,10)`；
- `?legacy=1#/practice` 正确跳转到 `legacy.html#/practice` 并启动旧版页面。

---

## 7. 已知限制（务必知悉）

1. **legacy 资源仍依赖部署根目录**：`js/`、`css/`、`data/`、`images/`、`icons/`、`fonts/` 及独立 `.html` 必须与 `react-dist` 产物同级部署；适配层不会复制它们进 `react-dist`。
2. **业务逻辑未重写**：判分、题库加载、FSRS、storage、社区、模考、AI 导师等仍是旧模块；适配层只做挂载/路由/加载编排。
3. **启动期仍加载 legacy 核心脚本**：为兼容旧模块间的全局依赖，45 个核心脚本（约 680 KB raw）在首次进入 legacy 路由时按序注入；尚未做到每个路由只加载其最小集合。后续可继续拆分 `CORE_SCRIPTS`。
4. **底部标签栏拖拽手势未接入**：旧 `app-boot.bindEvents` 的液态玻璃拖拽交互未迁移；点击导航（`href="#/..."`）与高亮（`updateBottomTabBar`）正常。
5. **独立页面 `/wiki`、`/resources` 为整页跳转**：进入后离开 React 壳（与旧站一致）；如需壳内统一体验，后续单独迁移。
6. **夜巡主题（night）在主站是壳层回退配色**：旧站仅 lite 定义 `night`，主站旧 CSS 只有 light/dark；当前由 `shell.css` 的 `html[data-theme="night"]` 回退变量覆盖，尚未做逐组件视觉验收。
7. **Service Worker 未注册**：避免旧 SW 缓存旧壳；接入时需更新 `sw.js`。
8. **parity 回归尚未自动化**：本次仅做 headless 冒烟（关键路由可渲染、无 console error、主题/回退可用），未做逐页截图对比与题库/判分/计时/错题写入的全量 parity 回归；建议接入后对模考、错题、练习、我的做一次截图与数据流对照。
9. **旧 `app-routes.js` 的一处历史偏差**：`/analytics` 的 `module` 写为 `'analytics'`，实际文件为 `js/pages/analytic.js`（旧 `app-router.moduleMap` 亦映射为 `analytic`），React 路由表按实际可用的 `analytic` 配置。

---

## 8. 后续逐路由替换为原生 React 组件的步骤

以 `/exam`（模考）为例（建议顺序：模考 → 错题/复习 → 练习 → 我的 → 其余）：

1. **冻结接口**：先为该路由建立 parity 清单（题目数、判分、计时、交卷、错题写入、深链 `?source=` / query、登录态）；确认 legacy 入口 `initExam` 的输入/输出与依赖的全局函数（`loader.js`、`question-model.js`、`score-engine.js`、`record-session.js`）。
2. **新建原生页面**：`web/src/pages/ExamPage.jsx`，通过适配层/自定义 hook 调用 legacy 的数据层（如 `window.loadQuestions` / `window.FSRS` / `storage`），**不复制**业务算法；先只做视图层。
3. **切换路由组件**：在 `web/src/routes.jsx` 把 `/exam` 的 `component` 从 `lazyLegacyRoute('/exam')` 改为 `lazy(() => import('./pages/ExamPage.jsx'))`，并移除该路由的 `module`/`init`/`scripts` 配置（其依赖的 legacy 核心脚本继续由适配层/按需加载提供）。
4. **渐进共存**：新页面内部仍可复用 legacy 模块暴露的纯函数（`window.calcBioScore`、`window.loadModule` 等）；需要旧 DOM 的局部区块可临时挂一个局部 `LegacyRoute` 子适配器。
5. **灰度与回退**：为该路由加 feature flag（如 `localStorage.tatabox_native_exam = '1'` 或 URL `?native=exam`），默认保持 legacy 适配；观察无回归后再切默认。
6. **清理**：该路由 parity 回归通过并稳定一个版本后，再从 `CORE_SCRIPTS` / `SCRIPT_GROUPS` 中移除只有它用到的脚本，逐步压缩首屏传输；最后再迁移依赖它的子路由。
7. **每步验收**：`node scripts/verify-react-shell.js` + 路由级 headless 冒烟 + 关键页截图对比（无未确认视觉改动）+ 移动端 Lighthouse。

> 纪律：在「导航收敛（5 个一级入口）」等 UI 改动被确认前，任何迁移都保持 UI 1:1、不改视觉与文案。
