# -*- coding: utf-8 -*-
import json
from docx import Document
from docx.shared import Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.section import WD_SECTION
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

QS = json.load(open("questions.json", encoding="utf-8"))
GROUPS = {}
import data_m1, data_m2, data_m3, data_m4
GROUPS.update(data_m1.GROUPS_M1)
GROUPS.update(data_m2.GROUPS_M2)
GROUPS.update(data_m3.GROUPS_M3)
GROUPS.update(data_m4.GROUPS_M4)

GREEN = "1F5C4A"
DARK = "1E2A24"
LIGHT = "F2F7F3"
PALE = "E7F0EA"
ORANGE = "C46A2E"

ACTS = [
    {
        "module": 1,
        "title": "第一幕  分子细胞港",
        "sub": "第1—18关 · 小明被酶海关扣了",
        "intro": "小明落地时正踩在一个磷脂双分子层做的码头上。左边是酶海关，右边是线粒体发电站，头顶还有核糖体吊车。要过关，先回答这些。",
    },
    {
        "module": 2,
        "title": "第二幕  绿野菌谷",
        "sub": "第19—36关 · 小明给一株拟南芥打工",
        "intro": "小明被一阵花香迷晕，醒来时正在给一株会算光周期的拟南芥打工。菌谷里的病毒、噬菌体、苔藓和买麻藤都不是善茬。",
    },
    {
        "module": 3,
        "title": "第三幕  动物生态原",
        "sub": "第37—54关 · 小明被会做心电图的袋鼠追",
        "intro": "小明被一只会做心电图的袋鼠追进生态原。跑不过没关系，生理学及格就行。",
    },
    {
        "module": 4,
        "title": "第四幕  遗传演化群岛",
        "sub": "第55—72关 · 小明的家谱树打了结",
        "intro": "最后一座岛上的家谱树会自己打结。小明发现自己的祖先可能和一棵卷心菜共享过基因，决定先把遗传题做了。",
    },
]

PREFACE = [
    "小明这次没被点名。他被一张XMBO准考证吸进了“生物联赛大陆”，要回家，得闯四幕、过72关。",
    "每关四个选项，逐项判T/F。评分照联赛真规则来：全对2分，对3个1分，对2个0.2分，对0或1个0分。全卷72题、144分，时间150分钟。",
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
    ["三 动物·生理·生态", "37—54", "18（25%）", "多样性6 / 生理7 / 生态行为5", "身体构型、无脊椎与脊索动物、发育；动作电位、突触、肌肉、循环、呼吸、肾脏、内分泌；种群、寄生/捕食、能量流、行为、岛屿与演替"],
    ["四 遗传·演化·生信", "55—72", "18（25%）", "遗传10 / 演化6 / 生信2", "系谱与伴性、连锁作图、互作与致死、细菌遗传、畸变、表观、修复、数量与群体；选择、漂变、物种形成、系统树、分子演化、协同进化；比对与测序"],
]

OBSERVE = [
    ["年份", "卷面结构", "值得注意的现象"],
    ["2025", "72题·全MTF·四模块各18题·144分", "首次改制裁剪；非竞赛背景题比例上升；模块二、三、四各有传统主线题。"],
    ["2026", "72题·全MTF·四模块各18题·144分", "论文/数据题组密集；模块一免疫与实验方法穿插；模块三动物多样性8题，生态/行为仅2题；模块四遗传11、演化6、生信1。"],
]


def set_cell_shading(cell, color):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:fill"), color)
    tcPr.append(shd)


def set_cell_margins(cell, top=80, start=100, bottom=80, end=100):
    tc = cell._tc
    tcPr = tc.get_or_add_tcPr()
    tcMar = tcPr.first_child_found_in("w:tcMar")
    if tcMar is None:
        tcMar = OxmlElement("w:tcMar")
        tcPr.append(tcMar)
    for m, v in (("top", top), ("start", start), ("bottom", bottom), ("end", end)):
        node = tcMar.find(qn(f"w:{m}"))
        if node is None:
            node = OxmlElement(f"w:{m}")
            tcMar.append(node)
        node.set(qn("w:w"), str(v))
        node.set(qn("w:type"), "dxa")


def set_repeat_table_header(row):
    tr = row._tr
    trPr = tr.get_or_add_trPr()
    tblHeader = OxmlElement("w:tblHeader")
    tblHeader.set(qn("w:val"), "true")
    trPr.append(tblHeader)


def set_row_cant_split(row):
    trPr = row._tr.get_or_add_trPr()
    cantSplit = OxmlElement("w:cantSplit")
    cantSplit.set(qn("w:val"), "true")
    trPr.append(cantSplit)


def set_run_font(run, name="Noto Serif CJK SC", size=10.5, bold=None, color=None):
    run.font.name = name
    run._element.rPr.rFonts.set(qn("w:eastAsia"), name)
    run.font.size = Pt(size)
    if bold is not None:
        run.bold = bold
    if color:
        run.font.color.rgb = RGBColor.from_string(color)


def add_field(paragraph, field):
    run = paragraph.add_run()
    fldChar = OxmlElement("w:fldChar")
    fldChar.set(qn("w:fldCharType"), "begin")
    instrText = OxmlElement("w:instrText")
    instrText.set(qn("xml:space"), "preserve")
    instrText.text = field
    fldChar2 = OxmlElement("w:fldChar")
    fldChar2.set(qn("w:fldCharType"), "separate")
    t = OxmlElement("w:t")
    t.text = "1"
    fldChar3 = OxmlElement("w:fldChar")
    fldChar3.set(qn("w:fldCharType"), "end")
    run._r.append(fldChar)
    run._r.append(instrText)
    run._r.append(fldChar2)
    run._r.append(t)
    run._r.append(fldChar3)
    set_run_font(run, size=8, color="777777")


def setup_styles(doc):
    styles = doc.styles
    normal = styles["Normal"]
    normal.font.name = "Noto Serif CJK SC"
    normal._element.rPr.rFonts.set(qn("w:eastAsia"), "Noto Serif CJK SC")
    normal.font.size = Pt(10.5)
    normal.font.color.rgb = RGBColor.from_string(DARK)
    normal.paragraph_format.line_spacing = 1.28
    normal.paragraph_format.space_after = Pt(2)
    for name, size in (("Heading 1", 17), ("Heading 2", 12.5), ("Heading 3", 11)):
        st = styles[name]
        st.font.name = "Noto Sans CJK SC"
        st._element.rPr.rFonts.set(qn("w:eastAsia"), "Noto Sans CJK SC")
        st.font.size = Pt(size)
        st.font.bold = True
        st.font.color.rgb = RGBColor.from_string(GREEN)
        st.paragraph_format.space_before = Pt(12)
        st.paragraph_format.space_after = Pt(5)


def add_footer(section):
    footer = section.footer
    p = footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run("XMBO 2027 · 小明历险记　　")
    set_run_font(r, size=8, color="777777")
    add_field(p, "PAGE")


def add_cover(doc, include_answers=True):
    for _ in range(3):
        doc.add_paragraph()
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run("XIAO MING BIOLOGY OLYMPIAD")
    set_run_font(r, name="Noto Sans CJK SC", size=10, bold=True, color=ORANGE)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(18)
    r = p.add_run("小明历险记")
    set_run_font(r, name="Noto Sans CJK SC", size=34, bold=True, color=GREEN)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(10)
    r = p.add_run("XMBO 2027 全国中学生生物学联赛风格模拟卷")
    set_run_font(r, name="Noto Sans CJK SC", size=14, bold=True, color=DARK)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(20)
    r = p.add_run("72题 · 全MTF · 144分 · 150分钟")
    set_run_font(r, name="Noto Sans CJK SC", size=14, bold=True, color=ORANGE)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(4)
    r = p.add_run("试卷＋解析" if include_answers else "纯试卷")
    set_run_font(r, size=11, color="666666")

    doc.add_paragraph()
    table = doc.add_table(rows=2, cols=2)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    data = [["考生", "小明"], ["考点", "生物联赛大陆 · 四幕七十二关"]]
    for i, row in enumerate(data):
        for j, val in enumerate(row):
            cell = table.cell(i, j)
            cell.width = Cm(5.2 if j == 0 else 9.0)
            set_cell_shading(cell, PALE if j == 0 else LIGHT)
            set_cell_margins(cell, 100, 140, 100, 140)
            p = cell.paragraphs[0]
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER if j == 0 else WD_ALIGN_PARAGRAPH.LEFT
            r = p.add_run(val)
            set_run_font(r, name="Noto Sans CJK SC", size=10, bold=(j == 0), color=GREEN if j == 0 else DARK)

    for _ in range(2):
        doc.add_paragraph()
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run("根据2025—2026联赛公开真题、实施细则与命题趋势预测命制")
    set_run_font(r, size=8.5, color="777777")
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run("非官方模拟卷 · Xiao Ming Biology Olympiad")
    set_run_font(r, size=8.5, color="777777")


def add_front_matter(doc, include_answers=True):
    doc.add_page_break()
    doc.add_heading("使用说明", level=1)
    for t in PREFACE:
        p = doc.add_paragraph()
        r = p.add_run(t)
        set_run_font(r, size=10.5)

    doc.add_heading("2027 联赛：先看预测，再做题", level=1)
    for t in RESEARCH:
        p = doc.add_paragraph()
        p.paragraph_format.first_line_indent = Cm(0.74)
        r = p.add_run(t)
        set_run_font(r, size=10.5)

    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(8)
    r = p.add_run("表1  2025—2026联赛卷面观察")
    set_run_font(r, name="Noto Sans CJK SC", size=9, bold=True, color=GREEN)
    table = doc.add_table(rows=len(OBSERVE), cols=3)
    table.style = "Table Grid"
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    widths = [Cm(1.8), Cm(6.0), Cm(8.4)]
    for i, row in enumerate(OBSERVE):
        for j, val in enumerate(row):
            cell = table.cell(i, j)
            cell.width = widths[j]
            set_cell_margins(cell, 70, 80, 70, 80)
            if i == 0:
                set_cell_shading(cell, PALE)
            p = cell.paragraphs[0]
            r = p.add_run(val)
            set_run_font(r, size=8.7, bold=(i == 0), color=GREEN if i == 0 else DARK)
    set_repeat_table_header(table.rows[0])
    for row in table.rows:
        set_row_cant_split(row)

    doc.add_page_break()
    p = doc.add_paragraph()
    r = p.add_run("表2  2027 XMBO 命题蓝图（按题量配比）")
    set_run_font(r, name="Noto Sans CJK SC", size=9, bold=True, color=GREEN)
    table = doc.add_table(rows=len(BLUEPRINT), cols=5)
    table.style = "Table Grid"
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    widths = [Cm(3.1), Cm(1.5), Cm(1.8), Cm(4.3), Cm(5.6)]
    for i, row in enumerate(BLUEPRINT):
        for j, val in enumerate(row):
            cell = table.cell(i, j)
            cell.width = widths[j]
            set_cell_margins(cell, 60, 70, 60, 70)
            if i == 0:
                set_cell_shading(cell, PALE)
            p = cell.paragraphs[0]
            r = p.add_run(val)
            set_run_font(r, size=7.7, bold=(i == 0), color=GREEN if i == 0 else DARK)
    set_repeat_table_header(table.rows[0])
    for row in table.rows:
        set_row_cant_split(row)

    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(10)
    r = p.add_run("调研依据（公开资料）：全国中学生生物学竞赛委员会2025、2026年联赛试题；《全国中学生生物学联赛、竞赛实施细则》；王玉清《2025年全国中学生生物学联赛试题分析与启示》；马士杰、张坤《2025年全国中学生生物学联赛的变化分析》。本卷为预测性模拟，不是官方试题。")
    set_run_font(r, size=8, color="777777")


def add_context(doc, group_id):
    grp = GROUPS[group_id]
    table = doc.add_table(rows=1, cols=1)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    cell = table.cell(0, 0)
    cell.width = Cm(16.2)
    set_row_cant_split(table.rows[0])
    set_cell_shading(cell, LIGHT)
    set_cell_margins(cell, 90, 120, 90, 120)
    p = cell.paragraphs[0]
    p.paragraph_format.space_after = Pt(2)
    r = p.add_run(grp["title"])
    set_run_font(r, name="Noto Sans CJK SC", size=9.5, bold=True, color=GREEN)
    p2 = cell.add_paragraph()
    p2.paragraph_format.space_after = Pt(0)
    r = p2.add_run(grp["text"])
    set_run_font(r, size=9.2, color=DARK)
    if grp.get("table"):
        doc.add_paragraph().paragraph_format.space_after = Pt(0)
        rows = grp["table"]
        t = doc.add_table(rows=len(rows), cols=len(rows[0]))
        t.style = "Table Grid"
        t.alignment = WD_TABLE_ALIGNMENT.CENTER
        for i, row in enumerate(rows):
            for j, val in enumerate(row):
                c = t.cell(i, j)
                set_cell_margins(c, 50, 70, 50, 70)
                if i == 0:
                    set_cell_shading(c, PALE)
                p = c.paragraphs[0]
                p.alignment = WD_ALIGN_PARAGRAPH.CENTER
                r = p.add_run(val)
                set_run_font(r, size=8.5, bold=(i == 0), color=GREEN if i == 0 else DARK)
        set_repeat_table_header(t.rows[0])
        for row in t.rows:
            set_row_cant_split(row)
        doc.add_paragraph().paragraph_format.space_after = Pt(0)


def add_question(doc, q):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(5)
    p.paragraph_format.space_after = Pt(1)
    p.paragraph_format.keep_with_next = True
    r = p.add_run(f"{q['n']}. ")
    set_run_font(r, name="Noto Sans CJK SC", size=10.5, bold=True, color=GREEN)
    r2 = p.add_run(q["stem"])
    set_run_font(r2, size=10.5, bold=False)
    for label, text in zip("ABCD", q["opts"]):
        p = doc.add_paragraph()
        p.paragraph_format.left_indent = Cm(0.72)
        p.paragraph_format.first_line_indent = Cm(-0.72)
        p.paragraph_format.space_after = Pt(1)
        r = p.add_run(f"{label}. ")
        set_run_font(r, name="Noto Sans CJK SC", size=10.2, bold=True, color=DARK)
        r2 = p.add_run(text)
        set_run_font(r2, size=10.2)


def add_exam(doc):
    seen_groups = set()
    current_module = None
    for q in QS:
        if q["module"] != current_module:
            current_module = q["module"]
            act = ACTS[current_module - 1]
            doc.add_page_break()
            doc.add_heading(act["title"], level=1)
            p = doc.add_paragraph()
            r = p.add_run(act["sub"])
            set_run_font(r, name="Noto Sans CJK SC", size=9.5, bold=True, color=ORANGE)
            p = doc.add_paragraph()
            p.paragraph_format.space_after = Pt(8)
            r = p.add_run(act["intro"])
            set_run_font(r, size=10, color="555555")
        if q.get("group") and q["group"] not in seen_groups:
            if q["group"] in {"mito", "eco"}:
                doc.add_page_break()
            add_context(doc, q["group"])
            seen_groups.add(q["group"])
        add_question(doc, q)


def add_answers(doc):
    doc.add_page_break()
    doc.add_heading("参考答案速查", level=1)
    p = doc.add_paragraph()
    r = p.add_run("每题四个判断，答案按A—D顺序给出。评分：全对2分；对3个1分；对2个0.2分；对0或1个0分。")
    set_run_font(r, size=9.5, color="555555")
    rows, cols = 12, 6
    t = doc.add_table(rows=rows, cols=cols)
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for idx, q in enumerate(QS):
        r_i = idx % rows
        c_i = idx // rows
        cell = t.cell(r_i, c_i)
        set_cell_margins(cell, 40, 40, 40, 40)
        p = cell.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        r = p.add_run(f"{q['n']:02d}  ")
        set_run_font(r, name="Noto Sans CJK SC", size=8.2, color="777777")
        r2 = p.add_run(q["ans"])
        set_run_font(r2, name="Noto Sans CJK SC", size=9.2, bold=True, color=GREEN)

    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(8)
    r = p.add_run("本卷2T2F共45题，与联赛近年“2T2F占多数”的风格一致；A—D四个位置各有约40个T，别指望全蒙一个位置。")
    set_run_font(r, size=9, color="555555")

    doc.add_page_break()
    doc.add_heading("答案解析", level=1)
    for mod, title in [(1, "第一幕 分子细胞港（1—18）"), (2, "第二幕 绿野菌谷（19—36）"), (3, "第三幕 动物生态原（37—54）"), (4, "第四幕 遗传演化群岛（55—72）")]:
        mm = [q for q in QS if q["module"] == mod]
        if mm[0]["n"] != 1:
            doc.add_paragraph()
        p = doc.add_paragraph()
        p.paragraph_format.space_before = Pt(9)
        p.paragraph_format.space_after = Pt(3)
        p.paragraph_format.keep_with_next = True
        r = p.add_run(title)
        set_run_font(r, name="Noto Sans CJK SC", size=11, bold=True, color=ORANGE)
        for q in mm:
            p = doc.add_paragraph()
            p.paragraph_format.space_before = Pt(2)
            p.paragraph_format.space_after = Pt(1)
            r = p.add_run(f"{q['n']}. {q['ans']}　")
            set_run_font(r, name="Noto Sans CJK SC", size=9.8, bold=True, color=GREEN)
            r2 = p.add_run(q["exp"])
            set_run_font(r2, size=9.4, color=DARK)


def build(include_answers=True, out="XMBO2027_小明历险记_试卷+解析.docx"):
    doc = Document()
    setup_styles(doc)
    sec = doc.sections[0]
    sec.page_width = Cm(21.0)
    sec.page_height = Cm(29.7)
    sec.top_margin = Cm(1.85)
    sec.bottom_margin = Cm(1.75)
    sec.left_margin = Cm(1.95)
    sec.right_margin = Cm(1.95)
    add_footer(sec)
    add_cover(doc, include_answers)
    add_front_matter(doc, include_answers)
    add_exam(doc)
    if include_answers:
        add_answers(doc)
    # core properties
    doc.core_properties.title = "XMBO 2027 小明历险记"
    doc.core_properties.subject = "全国中学生生物学联赛风格模拟卷（72题MTF·144分）"
    doc.core_properties.author = "Xiao Ming Biology Olympiad"
    doc.save(out)
    print("saved", out)


if __name__ == "__main__":
    build(True, "XMBO2027_小明历险记_试卷+解析.docx")
    build(False, "XMBO2027_小明历险记_纯试卷.docx")
