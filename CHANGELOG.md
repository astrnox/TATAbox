# Changelog

## Unreleased — P0 止血

### AI 导师内置免费模型（2026-12-29）
- `js/core/config.js` 新增内置智谱免费模型配置（`AI_BUILTIN_ENABLED` / `AI_BUILTIN_MODEL=glm-4-flash`），`js/ai/ai-client.js` 在用户未配置个人 Key 时自动回退到内置免费模型，个人 Key 仍优先；`usingBuiltinKey()` 暴露当前是否使用内置模型。
- **内置 Key 改 GitHub secret 构建期注入**：源码 `js/core/config.js` 只保留占位符 `__BQ_BUILTIN_KEY__`（视为未配置）；新增 `scripts/inject-builtin-key.js`（`build:prod` 自动调用，读 `ZHIPU_API_KEY` 写入 dist，无 secret 则置空）与 `--check` 源码门禁（CI 防真实 Key 进 git）；新增 `.github/workflows/deploy-pages.yml`（secret 注入 → 构建 dist → GitHub Pages Actions 部署），启用需在仓库 Settings 配置 `ZHIPU_API_KEY` secret 并把 Pages Source 切为 “GitHub Actions”。
- 智谱端点切换：`open.bigmodel.cn/api/paas/v4` 浏览器预检不返回 CORS 头会被拦截，改为 `api.z.ai/api/coding/paas/v4`（同 Key 可用、支持 CORS 与 SSE 流式），CSP `connect-src` 增加 `api.z.ai`（index.html / web/index.html / .htaccess）。
- AI 导师页欢迎区显示「当前模型：glm-4-flash（内置免费）」，设置页说明留空即用内置免费模型；内置开关关闭或额度耗尽时仍给出配置引导。
- 无障碍修复（/tutor）：暂停/停止按钮补常驻 `aria-label`（移除 pause 的 `aria-hidden` hack），欢迎文案 `#888→#5f6f63` 满足 4.5:1；14 路由 axe 扫描 critical=0 serious=0 contrast=0。
- 安全提示：纯前端静态站内置 Key 会随页面下发，仅适合个人/小范围免费额度体验，公开分发建议改走服务端代理。

### P1-2 / P1-3 / P1-4 / P1-6 / P1-7 / P1-8 / P1-9 / P1-10（2026-12-29）
- **P1-2 错题四归因 / 子项矩阵 / M·H 标记**：新增 `js/core/learning-diagnosis.js`；练习/模考支持 M（不确定/蒙的）与 H（犹豫/卡壳）按钮及键盘快捷键，自动记录单题耗时（<5s 答对疑似蒙对、>120s 答错卡壳）；MTF 成绩单新增 4/4·3/4·2/4·≤1/4 子项矩阵；错题本新增四类归因筛选、黄/红标记筛选、耗时与原子卡徽章，MTF 错题拆为子项原子卡。
- **P1-3 防污染与延迟复测**：已做指纹（`tatabox_seen_questions_v1`）在练习/模考提交时记录；练习页新增「防剧透」开关（隐藏年份/来源）；错题本新增 7 天/30 天延迟复测筛选与一键复测。
- **P1-4 T 值估算器**：新增 `js/core/t-value.js` + `js/pages/t-value.js`，路由 `/t-value`（页脚入口）；公式 T=50+10(X−M)/SD 保留 4 位小数、±5 敏感性区间、无 M/SD 仅显示原始分与样本百分位，全程标注「估算值，非官方成绩/排名」。
- **P1-6 真题校勘**：新增 `scripts/clean-question-text.js` 与 `data/corrections.json`；37 题全角下划线统一为 `____`、1 处误排「合于」改「合子」并留校勘注、7 组重复题干标 `alias_of`、全部 2885 题补 `source_ref`；`build-league-pool` 重建自动应用清洗。
- **P1-7 React 新壳**：新增 `web/`（Vite + React，hash 路由/懒加载/错误边界/主题）+ `react-dist/` 产物；`LegacyRoute` 适配层按需注入旧 CSS/JS 并调用既有 render/init，覆盖 45 条路由，入口 script 标签 2 个；`?legacy=1` 可回退旧页。
- **P1-8 Lite 合并**：`lite.html` 改为纯重定向到主站 `?mode=pure`（旧五视图 hash 自动映射）；主站新增纯净模式（`js/core/mode-init.js`、`pure-mode.js`、`css/pure-mode.css`），共用同一路由/状态/数据层。
- **P1-9 SQL baseline**：新增 `sql/baseline_latest.sql`（32 个源文件，含 incremental_update/storage/wiki，覆盖 daily_checkins/cr_logs/review_cards/question_feedbacks 等 35 张表）、`scripts/build-baseline-sql.js`、`scripts/verify-baseline-sql.js`、`npm run db:verify` 与 `docs/db-baseline.md`。
- **P1-10 只读接口与部署准备**：新增 `scripts/build-open-api.js` → `api/v1/*.json`（8 个只读端点）+ `rss.xml`；`_headers` 补 `frame-ancestors 'none'` 与 `/api/*`、`/rss.xml` CORS/缓存头；新增 `scripts/verify-deploy-headers.js` 与 `docs/P1-10-部署迁移与只读接口.md`（真实 DNS/托管切换需外部账号，未执行）。

### P0 剩余缺口 + P1-5（2026-12-29）
- **P0-6 作答快照**：`BioQuestSession.finish` / `saveRecord` 为每条作答记录写入 `question_snapshot`（题型/答案/子项 expected/答案状态）、`answer_version`、`grading_rule_version`；`answer-regrade` 在变更未带题型时回退快照题型，保证旧记录可回放重算。
- **P0-8 未成年人/监护人同意拆分**：新增 `BioQuestConsent.ensure('register'|'community'|'upload')` 弹窗（<14 监护人同意 / 14–17 监护人指导文案），接入注册、社区发帖、拍照/上传 OCR 与 AI 解析；只读浏览与本地练习不阻塞。
- **P0-1 权属覆盖**：`verify:rights` 增加逐题覆盖校验（3,826/3,826 全部映射到已登记题池）。
- **P1-5 无 Key 检索问答**：新增 `scripts/build-kb-index.js` → `data/kb-index.json`（2021–2026 联赛 + IBO + 四川初赛共 710 题，661KB）；新增 `js/core/kb-search.js`（中文二元+英文词确定性检索）；AI 导师未配置 Key 时直接展示本地题库检索入口，返回题干/答案/解析/出处并可跳转练习页，无命中明确提示「没找到可靠出处」。

### P0-1 / P0-5 / P0-7 / P0-9 收尾（2026-12-28）
- **P0-1 版权 UI**：新增 `/rights` 版权与下架政策页（读取 `data/rights.json`，页脚「版权与下架」入口）；练习页题目详情新增「来源/许可」徽章；`data/rights.json` 增加 `pools.<key>.hidden` 开关，`scripts/rights-toggle.js` + `npm run rights:hide/show -- <pool>` 可按来源整体隐藏，练习/模考加载自动跳过 hidden 题池。
- **P0-5 数字字典**：`build-data-stats.js` 同步生成 `data/catalog.json`（六池相加、去重 101、减去 400 每日联赛等公式），新增 `/stats` 数据口径页（首页/练习页/数字字典同源，提供 JSON 下载）；`verify-data-stats` 同时校验 catalog。
- **P0-7 点击劫持临时缓解**：入口新增 `js/core/frame-guard.js`（iframe 嵌入时跳出/提示）；`SECURITY.md` 补充 GitHub Pages 无 HSTS/XFO/frame-ancestors 的风险记录与 P1-10 迁移验证清单。
- **P0-9 无障碍**：真实 Chromium + axe 扫描 14 条路由（含 `/rights`、`/stats`、`/lite.html`）critical=0、serious=0、color-contrast=0；修复登录按钮、状态提示、练习模式计数、模考徽章、社区标签、卡片、视频/学习/AI 导师及 lite 的对比度；`a11y-scan.js` 增加 `A11Y_CONTRAST_BUDGET` 棘轮（默认 0）。
- **P0-2 / P0-6 展示补全**：真原卷卡片展示答案版本（评议稿/最终/已作废）、官方通知链接与「你已做过其中 X 题」；考试成绩单显示本卷答案版本与作废题数；`/stats` 公开展示官方答案与规则变更记录。


### P0-0 变更冻结与发布护栏
- 新增 `CODEOWNERS`、PR 自检模板与本文件；P0 期间只合止血/数据/测试改动。
- 新增 `verify:claims`、`verify:rights`、`verify:real-papers` 门禁脚本。

### P0-1 版权与许可分源
- 修正 README 中「全站内容 CC BY-NC-SA」「辅导班收费不受限」「商用授权找 astrnox」等越权表述。
- 新增机器可读 `data/rights.json` 与 `docs/版权与下架政策.md`，按来源登记权利人与许可。
- 明确「非官方平台；第三方真题版权归原主办方；收到权利人要求即尽快下架」。

### P0-2 模考去假年份
- 模拟卷改为「专题抽题模拟 A/B（非原卷）」，不再使用「2025 年全国中学生生物学联赛」标题。
- 新增「CnBO 联赛真题原卷」数据与入口（只上架与官方题号完整核对过的年份；2025/2026 已 72/72 可开考，2024 题型不同暂不支持机考）。
- 首页新增「CnBO 联赛真题」入口；模考页新增「CnBO 联赛真题」说明区与 `#/practice?source=cnbo` 深链；练习页支持 `source` 参数预选来源。
- 题库数据源默认改为本地（`question_source` 缺省 `local`，设置/模考/练习/管理端统一）。

### P0-5 题量/分值口径
- 模考说明改为官方阶梯计分（全对 2 分、对 3 个 1 分、对 2 个 0.2 分、其余 0 分），移除「每个子选项 0.5 分」。
- 首页题量文案改为「可练题」并标注联赛真题数量；新增 `docs/数字口径说明.md`。
- 首页每日一题分值标签改为「子项 1 分制」。

### P0-8 / P0-9
- 隐私提示「我知道了」不再被复选框禁用；未勾选也能关闭并持久化。
- 隐私提示只在首页展示，并与 onboarding 错开 31s；首页增加「真题模考」入口。
- 模考新增「考场模式」：隐藏主导航/底部栏/AI 同学/通知/动画，交卷或离开 `/exam` 恢复。
- 6 秒极速交卷不再触发共情模式/「优秀」评级，显示「参考（时长异常）」。
- 调整 `--text-tertiary` / `--color-text-muted` 亮暗色对比度（未改品牌主色）。
- 模考下拉框补 `aria-label`；无障碍扫描补 `/exam`、`/community`、`/lite.html`。

### P0-10
- `verify-manifest-anchor.js` 的 repo 比对改为大小写不敏感。
- 修复 IRT 引擎对 `single/multiple/mtf` 与对象型 options 的参数推断；移除首屏对未使用 IRT 引擎的加载。

### P0-3 / P0-4 官方卷补全
- `build-league-pool.js` 支持 MTF 三态 `T/F/N`（N → `expected:'any'`）与全 `F`（`FFFF`）；2025/2026 各补全到 **72/72**。
- 支持图片选项（2025 Q53 四图选项进入子题 `image`）；取消 600/4000 字硬过滤，长材料题保留并标 `longForm`。
- `QuestionModel` 支持 N 子项（任意作答/未答均计正确）；练习/模考/试题页渲染子题图片与 N 说明。

### P0-11 官方答案 fixture 与数据快照
- 新增 `tests/fixtures/official/{2024,2025,2026}.json` 与 `verify:official`；2025/2026 72/72、2024 92/106（14 作废）与官方答案键 0 mismatch。
- 新增 `scripts/data-snapshot.js`（gzip 快照 + SHA-256 + restore），已生成 `data/snapshots/2026-12-28-p0-baseline/`。

### CnBO 真题池加载修复（显示 0 问题）
- `loadLeagueQuestions` 与基础题库并行发起（不再等基础题加载完），`resource/all.json` 单次超时从 15s 放宽到 90s，慢网不再超时丢池。
- 部分真题池失败时不再误标 `leagueLoaded`；来源筛选区显示「加载中…」/失败原因 + 「重试」按钮，加载完成后实时刷新来源计数与「共 X 道可用题目」。
- 进入练习页时重置类别与知识图谱专项过滤（`selectedCategory`/`conceptFilter`/`kgCategory`/`kgSource`），避免上次停留状态把 CnBO 筛成 0。
- 补统一剩余加载动画：模块加载占位、分享题深链、习惯 AI 拆解、`.cls-loading::before` 全部改为 Google 风格圆环。

### 全站统一加载动画
- 新增简约 Google 四色圆环 `.bq-spinner`（`css/loaders.css` 与首屏遮罩内联样式），替换首屏碱基配对、模考 DNA 双螺旋与进度条、每日亿题原子/打字动画。
- 旧 `.spinner` / `.db-spinner` / `.search-loading-spinner` / `.phet-skeleton-spinner` / `.admin-spinner` / `.crawl-spinner` / `.wiki-btn-spinner` / `.quiz-crawl-btn .spinner` 与路由 loading 统一覆盖为同一加载环。
- `quiz.html` / `wiki.html` / `resources.html` 引入 `loaders.css`；`sw.js` 骨架预缓存加入 `css/loaders.css`。

### P0-6 官方答案变更与历史成绩重算
- 题库题目新增 `answer_status` 与 `answer_history`。
- 新增 `data/answer-changes.json`、`verify:answer-changes`、`scripts/apply-answer-changes.js` 与 `docs/官方答案变更流程.md`。
- 新增 `js/core/answer-regrade.js`：客户端按变更重算 `tatabox_records` 历史成绩并清理/标记错题本；变更版本记录在 `tatabox_answer_changes_applied`。
