# -*- coding: utf-8 -*-
import json
from docx import Document
from docx.shared import Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
import data_m1, data_m2, data_m3, data_m4

QS = json.load(open("questions.json", encoding="utf-8"))
META = json.load(open("random_meta.json", encoding="utf-8"))
GROUPS = {}
for mod in (data_m1, data_m2, data_m3, data_m4):
    GROUPS.update(mod.GROUPS)

GREEN = "1F5C4A"; DARK = "1E2A24"; LIGHT = "F2F7F3"; PALE = "E7F0EA"; ORANGE = "C46A2E"

ACTS = [
    (1, "第一幕  分子细胞港", "第1—18关 · 小明被酶海关扣了", "小明落地时正踩在一个磷脂双分子层做的码头上。左边是酶海关，右边是线粒体发电站，头顶还有核糖体吊车。"),
    (2, "第二幕  绿野菌谷", "第19—36关 · 小明给一株拟南芥打工", "小明被一阵花香迷晕，醒来时正在给一株会算光周期的拟南芥打工。菌谷里的病毒、噬菌体、苔藓和买麻藤都不是善茬。"),
    (3, "第三幕  动物生态原", "第37—54关 · 小明被会做心电图的袋鼠追", "小明被一只会做心电图的袋鼠追进生态原。跑不过没关系，生理学及格就行。"),
    (4, "第四幕  遗传演化群岛", "第55—72关 · 小明的家谱树打了结", "最后一座岛上的家谱树会自己打结。小明发现自己的祖先可能和一棵卷心菜共享过基因，决定先把遗传题做了。"),
]

PREFACE = [
    "小明这次没被点名。他被一张XMBO准考证吸进了“生物联赛大陆”，要回家，得闯四幕、过72关。",
    "每关四个选项，逐项判T/F。评分照联赛真规则来：全对2分，对3个1分，对2个0.2分，对0或1个0分。全卷72题、144分，时间150分钟。",
    "本题卷的答案由随机数生成器重新分配，允许全T、全F、3:1、1:1等形态；按XMBO特别规则保留全T/全F，与仓库R5的“正确项1—3个”不同。解析仍按仓库D4规范：逐项A【对】/A【错】，单项20—60字，整题120—320字。",
    "题目里的危险操作均为剧情需要，请勿模仿。小明的命也是命。",
]

RESEARCH = [
    "2025年联赛把题量压到72题，全部改为四选项MTF，四个模块各18题；2026年延续这套骨架，但明显加重了“论文情境＋数据判断”和“多题串成题组”。",
    "2026年模块三的动物多样性题有8题、生态与行为只有2题；按联赛往年的摆动，2027年生态/行为大概率回升。模块一、二的实验数据题也不会突然消失。",
    "所以本卷押的结构是：72题全MTF，四模块各18题；模块一“生化4＋分子5＋细胞7＋免疫/技术2”，模块二“微生物5＋植物生理6＋解剖发育4＋系统演化3”，模块三“动物多样性6＋生理7＋生态行为5”，模块四“遗传10＋演化6＋生信2”。",
    "一句话：骨架不变，情境更活，生态回补，生信保留，不靠偏题怪题吓人。",
]

BLUEPRINT = [
    ["模块", "题号", "题量", "预测内部配比", "主要落点"],
    ["一 生化·分子·细胞", "1—18", "18（25%）", "生化4 / 分子5 / 细胞7 / 免疫与技术2", "酶动力学、氧化磷酸化、复制转录翻译、操纵子、RNAi、膜运输、蛋白分选、骨架、周期、信号、凋亡、自噬、抗体、实验方法"],
    ["二 微生物·植物", "19—36", "18（25%）", "微生物5 / 植物生理6 / 解剖发育4 / 系统演化3", "病毒与噬菌体、生长曲线与灭菌、代谢多样性、培养基；气孔与ABA、光合电子链、C3/C4/CAM、激素、光周期、根茎叶、双受精、苔藓/蕨类/裸子/APG"],
    ["三 动物·生理·生态", "37—54", "18（25%）", "多样性6 / 生理7 / 生态行为5", "身体构型、无脊椎与脊索动物、发育；动作电位、突触、肌肉、循环、呼吸、肾脏、内分泌；种群、捕食、能量流、行为、岛屿与演替"],
    ["四 遗传·演化·生信", "55—72", "18（25%）", "遗传10 / 演化6 / 生信2", "系谱与伴性、连锁作图、互作与致死、细菌遗传、畸变、表观、修复、数量与群体；选择、漂变、物种形成、系统树、分子演化、协同进化；比对与测序"],
]

OBSERVE = [
    ["年份", "卷面结构", "值得注意的现象"],
    ["2025", "72题·全MTF·四模块各18题·144分", "首次改制；非竞赛背景题比例上升；模块二、三、四各有传统主线题。"],
    ["2026", "72题·全MTF·四模块各18题·144分", "论文/数据题组密集；模块一免疫与实验方法穿插；模块三动物多样性8题，生态/行为仅2题；模块四遗传11、演化6、生信1。"],
]


def shade(cell, color):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd"); shd.set(qn("w:fill"), color); tcPr.append(shd)


def margins(cell, t=70, s=80, b=70, e=80):
    tcPr = cell._tc.get_or_add_tcPr()
    mar = tcPr.first_child_found_in("w:tcMar")
    if mar is None:
        mar = OxmlElement("w:tcMar"); tcPr.append(mar)
    for name, val in (("top", t), ("start", s), ("bottom", b), ("end", e)):
        node = mar.find(qn(f"w:{name}"))
        if node is None:
            node = OxmlElement(f"w:{name}"); mar.append(node)
        node.set(qn("w:w"), str(val)); node.set(qn("w:type"), "dxa")


def row_cant_split(row):
    trPr = row._tr.get_or_add_trPr()
    el = OxmlElement("w:cantSplit"); el.set(qn("w:val"), "true"); trPr.append(el)


def repeat_header(row):
    trPr = row._tr.get_or_add_trPr()
    el = OxmlElement("w:tblHeader"); el.set(qn("w:val"), "true"); trPr.append(el)


def font(run, name="Noto Serif CJK SC", size=10.5, bold=None, color=None):
    run.font.name = name
    run._element.rPr.rFonts.set(qn("w:eastAsia"), name)
    run.font.size = Pt(size)
    if bold is not None:
        run.bold = bold
    if color:
        run.font.color.rgb = RGBColor.from_string(color)


def add_page_field(p):
    run = p.add_run()
    for kind, text in (("begin", None), (None, "PAGE"), ("separate", None), (None, "1"), ("end", None)):
        if kind:
            el = OxmlElement("w:fldChar"); el.set(qn("w:fldCharType"), kind); run._r.append(el)
        else:
            el = OxmlElement("w:instrText") if text == "PAGE" else OxmlElement("w:t")
            if text == "PAGE":
                el.set(qn("xml:space"), "preserve"); el.text = "PAGE"
            else:
                el.text = text
            run._r.append(el)
    font(run, size=8, color="777777")


def setup(doc):
    normal = doc.styles["Normal"]
    normal.font.name = "Noto Serif CJK SC"
    normal._element.rPr.rFonts.set(qn("w:eastAsia"), "Noto Serif CJK SC")
    normal.font.size = Pt(10.5); normal.font.color.rgb = RGBColor.from_string(DARK)
    normal.paragraph_format.line_spacing = 1.25; normal.paragraph_format.space_after = Pt(2)
    for name, size in (("Heading 1", 17), ("Heading 2", 12.5)):
        st = doc.styles[name]
        st.font.name = "Noto Sans CJK SC"; st._element.rPr.rFonts.set(qn("w:eastAsia"), "Noto Sans CJK SC")
        st.font.size = Pt(size); st.font.bold = True; st.font.color.rgb = RGBColor.from_string(GREEN)
        st.paragraph_format.space_before = Pt(10); st.paragraph_format.space_after = Pt(5)


def add_footer(section):
    p = section.footer.paragraphs[0]; p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run("XMBO 2027 · 小明历险记　　"); font(r, size=8, color="777777")
    add_page_field(p)


def cover(doc, with_answers):
    for _ in range(3):
        doc.add_paragraph()
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    font(p.add_run("XIAO MING BIOLOGY OLYMPIAD"), "Noto Sans CJK SC", 10, True, ORANGE)
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER; p.paragraph_format.space_before = Pt(18)
    font(p.add_run("小明历险记"), "Noto Sans CJK SC", 34, True, GREEN)
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER; p.paragraph_format.space_before = Pt(10)
    font(p.add_run("XMBO 2027 全国中学生生物学联赛风格模拟卷"), "Noto Sans CJK SC", 14, True, DARK)
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER; p.paragraph_format.space_before = Pt(20)
    font(p.add_run("72题 · 全MTF · 144分 · 150分钟"), "Noto Sans CJK SC", 14, True, ORANGE)
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    font(p.add_run("试卷＋解析" if with_answers else "纯试卷"), size=11, color="666666")
    doc.add_paragraph()
    t = doc.add_table(rows=2, cols=2); t.alignment = WD_TABLE_ALIGNMENT.CENTER
    data = [["考生", "小明"], ["考点", "生物联赛大陆 · 四幕七十二关"]]
    for i, row in enumerate(data):
        for j, val in enumerate(row):
            c = t.cell(i, j); c.width = Cm(5.0 if j == 0 else 9.0)
            shade(c, PALE if j == 0 else LIGHT); margins(c, 100, 140, 100, 140)
            p = c.paragraphs[0]; p.alignment = WD_ALIGN_PARAGRAPH.CENTER if j == 0 else WD_ALIGN_PARAGRAPH.LEFT
            font(p.add_run(val), "Noto Sans CJK SC", 10, j == 0, GREEN if j == 0 else DARK)
    for _ in range(2):
        doc.add_paragraph()
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    font(p.add_run("根据2025—2026联赛公开真题、实施细则与命题趋势预测命制"), size=8.5, color="777777")
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    font(p.add_run("非官方模拟卷 · Xiao Ming Biology Olympiad"), size=8.5, color="777777")


def front(doc):
    doc.add_page_break(); doc.add_heading("使用说明", level=1)
    for x in PREFACE:
        font(doc.add_paragraph().add_run(x), size=10.3)
    doc.add_heading("2027 联赛：先看预测，再做题", level=1)
    for x in RESEARCH:
        p = doc.add_paragraph(); p.paragraph_format.first_line_indent = Cm(0.74)
        font(p.add_run(x), size=10.3)
    p = doc.add_paragraph(); p.paragraph_format.space_before = Pt(8)
    font(p.add_run("表1  2025—2026联赛卷面观察"), "Noto Sans CJK SC", 9, True, GREEN)
    t = doc.add_table(rows=len(OBSERVE), cols=3); t.style = "Table Grid"; t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, row in enumerate(OBSERVE):
        for j, val in enumerate(row):
            c = t.cell(i, j); margins(c, 60, 70, 60, 70)
            if i == 0:
                shade(c, PALE)
            font(c.paragraphs[0].add_run(val), size=8.5, bold=(i == 0), color=GREEN if i == 0 else DARK)
    repeat_header(t.rows[0])
    for row in t.rows:
        row_cant_split(row)
    doc.add_page_break()
    p = doc.add_paragraph(); font(p.add_run("表2  2027 XMBO 命题蓝图（按题量配比）"), "Noto Sans CJK SC", 9, True, GREEN)
    t = doc.add_table(rows=len(BLUEPRINT), cols=5); t.style = "Table Grid"; t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, row in enumerate(BLUEPRINT):
        for j, val in enumerate(row):
            c = t.cell(i, j); margins(c, 55, 65, 55, 65)
            if i == 0:
                shade(c, PALE)
            font(c.paragraphs[0].add_run(val), size=7.6, bold=(i == 0), color=GREEN if i == 0 else DARK)
    repeat_header(t.rows[0])
    for row in t.rows:
        row_cant_split(row)
    p = doc.add_paragraph(); p.paragraph_format.space_before = Pt(10)
    font(p.add_run("调研依据（公开资料）：全国中学生生物学竞赛委员会2025、2026年联赛试题；《全国中学生生物学联赛、竞赛实施细则》；王玉清《2025年全国中学生生物学联赛试题分析与启示》；马士杰、张坤《2025年全国中学生生物学联赛的变化分析》。本卷为预测性模拟，不是官方试题。"), size=8, color="777777")


def context(doc, gid):
    grp = GROUPS[gid]
    t = doc.add_table(rows=1, cols=1); t.alignment = WD_TABLE_ALIGNMENT.CENTER
    c = t.cell(0, 0); c.width = Cm(16.2); row_cant_split(t.rows[0]); shade(c, LIGHT); margins(c, 90, 120, 90, 120)
    p = c.paragraphs[0]; p.paragraph_format.space_after = Pt(2)
    font(p.add_run(grp["title"]), "Noto Sans CJK SC", 9.5, True, GREEN)
    p2 = c.add_paragraph(); p2.paragraph_format.space_after = Pt(0)
    font(p2.add_run(grp["text"]), size=9.2)
    if grp.get("table"):
        doc.add_paragraph().paragraph_format.space_after = Pt(0)
        rows = grp["table"]
        tt = doc.add_table(rows=len(rows), cols=len(rows[0])); tt.style = "Table Grid"; tt.alignment = WD_TABLE_ALIGNMENT.CENTER
        for i, row in enumerate(rows):
            for j, val in enumerate(row):
                cell = tt.cell(i, j); margins(cell, 45, 65, 45, 65)
                if i == 0:
                    shade(cell, PALE)
                p = cell.paragraphs[0]; p.alignment = WD_ALIGN_PARAGRAPH.CENTER
                font(p.add_run(val), size=8.4, bold=(i == 0), color=GREEN if i == 0 else DARK)
        repeat_header(tt.rows[0])
        for row in tt.rows:
            row_cant_split(row)
        doc.add_paragraph().paragraph_format.space_after = Pt(0)


def question(doc, q):
    p = doc.add_paragraph(); p.paragraph_format.space_before = Pt(5); p.paragraph_format.space_after = Pt(1); p.paragraph_format.keep_with_next = True
    font(p.add_run(f"{q['n']}. "), "Noto Sans CJK SC", 10.5, True, GREEN)
    font(p.add_run(q["stem"]), size=10.4)
    for lab, text in zip("ABCD", q["opts"]):
        p = doc.add_paragraph(); p.paragraph_format.left_indent = Cm(0.72); p.paragraph_format.first_line_indent = Cm(-0.72)
        p.paragraph_format.space_after = Pt(1)
        font(p.add_run(f"{lab}. "), "Noto Sans CJK SC", 10.1, True, DARK)
        font(p.add_run(text), size=10.1)


def exam(doc):
    seen = set(); cur = None
    for q in QS:
        if q["module"] != cur:
            cur = q["module"]
            _, title, sub, intro = ACTS[cur - 1]
            doc.add_page_break(); doc.add_heading(title, level=1)
            p = doc.add_paragraph(); font(p.add_run(sub), "Noto Sans CJK SC", 9.5, True, ORANGE)
            p = doc.add_paragraph(); p.paragraph_format.space_after = Pt(8); font(p.add_run(intro), size=10, color="555555")
        if q.get("group") and q["group"] not in seen:
            if q["group"] in {"mito", "eco"}:
                doc.add_page_break()
            context(doc, q["group"]); seen.add(q["group"])
        question(doc, q)


def answers(doc):
    doc.add_page_break(); doc.add_heading("参考答案速查", level=1)
    p = doc.add_paragraph()
    font(p.add_run("答案按A—D顺序给出。评分：全对2分；对3个1分；对2个0.2分；对0或1个0分。"), size=9.3, color="555555")
    rows, cols = 12, 6
    t = doc.add_table(rows=rows, cols=cols); t.style = "Table Grid"; t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for idx, q in enumerate(QS):
        cell = t.cell(idx % rows, idx // rows); margins(cell, 35, 35, 35, 35)
        p = cell.paragraphs[0]; p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        font(p.add_run(f"{q['n']:02d}  "), "Noto Sans CJK SC", 8.1, color="777777")
        font(p.add_run(q["ans"]), "Noto Sans CJK SC", 9.0, True, GREEN)
    p = doc.add_paragraph(); p.paragraph_format.space_before = Pt(8)
    pos = META["position_T"]
    font(p.add_run(f"随机结果：全T 6题、全F 6题、3T1F 18题、2T2F 36题、1T3F 6题；A—D四个位置的T数分别为{pos[0]}、{pos[1]}、{pos[2]}、{pos[3]}。"), size=8.8, color="555555")
    doc.add_page_break(); doc.add_heading("答案解析", level=1)
    p = doc.add_paragraph()
    font(p.add_run("按仓库D4规范逐项给出：A【对】/A【错】开头，单项20—60字，整题120—320字。"), size=8.8, color="555555")
    for mod, title in ((1, "第一幕 分子细胞港（1—18）"), (2, "第二幕 绿野菌谷（19—36）"), (3, "第三幕 动物生态原（37—54）"), (4, "第四幕 遗传演化群岛（55—72）")):
        mm = [q for q in QS if q["module"] == mod]
        p = doc.add_paragraph(); p.paragraph_format.space_before = Pt(8); p.paragraph_format.space_after = Pt(3); p.paragraph_format.keep_with_next = True
        font(p.add_run(title), "Noto Sans CJK SC", 11, True, ORANGE)
        for q in mm:
            p = doc.add_paragraph(); p.paragraph_format.space_before = Pt(2); p.paragraph_format.space_after = Pt(1)
            font(p.add_run(f"{q['n']}. {q['ans']}　"), "Noto Sans CJK SC", 9.6, True, GREEN)
            font(p.add_run("".join(q["explanation_parts"])), size=9.2)


def build(with_answers, out):
    doc = Document(); setup(doc)
    sec = doc.sections[0]
    sec.page_width = Cm(21.0); sec.page_height = Cm(29.7)
    sec.top_margin = Cm(1.85); sec.bottom_margin = Cm(1.75); sec.left_margin = Cm(1.95); sec.right_margin = Cm(1.95)
    add_footer(sec); cover(doc, with_answers); front(doc); exam(doc)
    if with_answers:
        answers(doc)
    doc.core_properties.title = "XMBO 2027 小明历险记"
    doc.core_properties.subject = "全国中学生生物学联赛风格模拟卷（72题MTF·144分）"
    doc.core_properties.author = "Xiao Ming Biology Olympiad"
    doc.save(out); print("saved", out)


if __name__ == "__main__":
    build(True, "../XMBO2027_小明历险记_试卷+解析.docx")
    build(False, "../XMBO2027_小明历险记_纯试卷.docx")
