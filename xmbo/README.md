# XMBO 2027 · 小明历险记

「Xiao Ming Biology Olympiad」模拟卷：全国中学生生物学联赛风格，72 题全 MTF，四模块各 18 题，满分 144，150 分钟。

## 产物

- `XMBO2027_小明历险记_试卷+解析.pdf`：合订本（29页）
- `XMBO2027_小明历险记_纯试卷.pdf`：无答案（21页）
- `XMBO2027_小明历险记_试卷+解析.docx`：可编辑合订本
- `XMBO2027_小明历险记_纯试卷.docx`：可编辑纯试卷
- `XMBO2027_questions.json`：72题最终数据（含 subQuestions、逐项解析）
- `XMBO2027_random_seeds.json`：随机种子与答案分布
- `src/`：题库源文件、随机化与排版脚本

## 随机答案

答案形态由随机数生成器分配，不再锁定 2T2F：

| 形态 | 题数 |
|---|---:|
| 全 T（4T） | 6 |
| 3T1F | 18 |
| 2T2F | 36 |
| 1T3F | 6 |
| 全 F（0T） | 6 |

A—D 四个位置的 T 数分别为 41、34、37、44。

随机种子：`flip_seed=1270576854`，`order_seed=4127251184`。

## 解析规范

解析按仓库 D4 规范逐项写为 `A【对】…/A【错】…`，单项 20—60 字，整题 120—320 字；72 题已全部通过长度校验。旧版 45 题 2T2F 的比例已改为上表的随机分布。

> 说明：本卷按需求允许全 T、全 F，故不满足仓库 R5「MTF 正确项 1—3 个」的约束；这是本卷的特别规则。解析格式仍按仓库规范。

## 重建

```bash
cd src
python3 prepare_data.py   # 重新抽随机种子并生成 questions.json
python3 build_docx.py     # 生成两份 DOCX 到上级目录
cd ..
libreoffice --headless --convert-to pdf --outdir . *.docx
```
