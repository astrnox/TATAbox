## 改动说明

<!-- 这个 PR 解决什么问题？对应哪条 P0/P1 改进项？ -->

## 自检清单

- [ ] 已跑 `npm test`（至少 `test:anchor`、`verify:stats`、`verify:claims`、`verify:rights`、`test:unit`）
- [ ] 如改动评分/判卷（`question-model.js`）或题库构建脚本：已补 contract test / 官方 fixture 对比
- [ ] 如改动题库数据/schema/SQL：已说明数据迁移与回滚方式
- [ ] 如改动 UI/交互：已提供对照稿并确认（P0 阶段默认不改视觉）
- [ ] 如新增第三方真题/解析：已登记 `data/rights.json` 与来源，未越权声明版权
- [ ] 如改动 `exam.js`：已确认「非原卷」标识、分值文案与真实题量一致
- [ ] 未提交 API Key、个人数据或未授权教材 PDF

## 风险与回滚

<!-- 可能的回归点、回滚方式 -->
