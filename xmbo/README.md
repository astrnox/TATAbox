# XMBO 2027 · 小明历险记（文献版）

72 题全 MTF，四模块各 18 题，满分 144，150 分钟。其中 **24 题（1/3）为文献题**：8 篇开放获取论文，每篇 1 张原文图、3 道题；24 道文献题的小明故事各不相同，48 道常规题也各配一句，全卷 72 个故事不重复。

## 产物

- `XMBO2027_小明历险记_文献版_试卷+解析.pdf`（36页）
- `XMBO2027_小明历险记_文献版_纯试卷.pdf`（不含答案）
- 同名 `.docx` 可编辑版
- `XMBO2027_questions.json`：72 题最终数据
- `XMBO2027_literature_sources.json`：8 篇文献、图号、DOI、图源
- `assets/lit/`：8 张原文图（仅文献五裁去未用的 H—S 面板）
- `src/`：题目、随机化与排版源文件

## 文献题配比

| 模块 | 文献题 | 常规题 |
|---|---:|---:|
| 一 生化·分子·细胞 | 6 | 12 |
| 二 微生物·植物 | 6 | 12 |
| 三 动物·生理·生态 | 6 | 12 |
| 四 遗传·演化·生信 | 6 | 12 |
| 合计 | 24 | 48 |

## 8 篇文献

| 编号 | 论文 | 图 | DOI |
|---|---|---|---|
| 文献一 | Hossain et al., PLoS Biology 2025 | Fig 3 | 10.1371/journal.pbio.3003392 |
| 文献二 | Essien et al., PLoS Biology 2024 | Fig 6 | 10.1371/journal.pbio.3002194 |
| 文献三 | Gan et al., PLoS Biology 2024 | Fig 6 | 10.1371/journal.pbio.3002592 |
| 文献四 | Kraus et al., PLoS Pathogens 2024 | Fig 6 | 10.1371/journal.ppat.1012361 |
| 文献五 | Yuan et al., PLoS Biology 2024 | Fig 4A—G | 10.1371/journal.pbio.3002918 |
| 文献六 | Baruah & Wittmann, PLoS Biology 2024 | Fig 2 | 10.1371/journal.pbio.3002826 |
| 文献七 | Hernández Sánchez-Rebato et al., PLoS Genetics 2024 | Fig 6 | 10.1371/journal.pgen.1011197 |
| 文献八 | Gonçalves et al., PLoS Biology 2024 | Fig 4 | 10.1371/journal.pbio.3002832 |

8 篇均为 PLOS 开放获取论文（CC BY 4.0）。图均通过 PLOS figure image 接口从原文下载，未重绘；M3a 仅裁去未使用的 H—S 面板。每道文献题题干下都另有 DOI、图号和许可行。

## 规范

- 解析按仓库 D4：`A【对】/A【错】` 逐项，单项 20—60 字，整题 120—320 字；24 道文献题与 48 道常规题均通过校验。
- 按仓库 v1.3，MTF 允许 0—4 个正确项；本卷含全 T 与全 F 题。
- 答案顺序与选项顺序均由随机数生成器打乱；全卷 72 题文献题 24 题、常规题 48 题。
