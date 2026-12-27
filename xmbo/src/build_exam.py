# -*- coding: utf-8 -*-
import json
from pathlib import Path
from PIL import Image
from docx import Document
from docx.shared import Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

BASE = Path(__file__).resolve().parents[1]  # /workspace/xmbo
QS = json.load(open(BASE / "src/final_questions.json", encoding="utf-8"))
CLUSTERS = {c["id"]: c for c in json.load(open(BASE / "src/final_clusters.json", encoding="utf-8"))}

GREEN = "1F5C4A"; DARK = "1E2A24"; LIGHT = "F2F7F3"; PALE = "E7F0EA"; ORANGE = "C46A2E"

ACTS = [
    (1, "第一幕  分子细胞港", "第1—18关 · 小明被酶海关扣了", "小明落地时正踩在一个磷脂双分子层做的码头上。左边是酶海关，右边是线粒体发电站，头顶还有核糖体吊车。"),
    (2, "第二幕  绿野菌谷", "第19—36关 · 小明给一株拟南芥打工", "小明被一阵花香迷晕，醒来时正在给一株会算光周期的拟南芥打工。菌谷里的病毒、噬菌体、苔藓和买麻藤都不是善茬。"),
    (3, "第三幕  动物生态原", "第37—54关 · 小明被会做心电图的袋鼠追", "小明被一只会做心电图的袋鼠追进生态原。跑不过没关系，生理学及格就行。"),
    (4, "第四幕  遗传演化群岛", "第55—72关 · 小明的家谱树打了结", "最后一座岛上的家谱树会自己打结。小明发现自己的祖先可能和一棵卷心菜共享过基因，决定先把遗传题做了。"),
]

PREFACE = [
    "小明这次没被点名。他被一张XMBO准考证吸进了“生物联赛大陆”，要回家，得闯四幕、过72关。",
    "每关四个选项，逐项判T/F。评分照联赛真规则：全对2分，对3个1分，对2个0.2分，对0或1个0分。全卷72题、144分，时间150分钟。",
    "本卷72题中，24题是文献题（1/3），来自8篇开放获取论文，每篇1图3题；其余48题是常规关卡。每题文献题的小明故事都不一样。",
]

RESEARCH = [
    "2025年联赛把题量压到72题，全部改为四选项MTF，四个模块各18题；2026年延续这套骨架，并明显加重“论文情境＋数据判断＋多题题组”。",
    "2025年非竞赛背景题约占37.5%；2026年模块一、二的论文/数据题组更密集。按这个趋势，2027年文献情境题不会少于四分之一，1/3是合理上限预测。",
    "所以本卷把四模块各18题统一为：6道文献题＋12道常规题；文献题按“读图—对照—机制/限制”三层递进，共24题。",
    "一句话：文献题不是摆设，也不是拿摘要充数；每篇选一个能支撑3道判断的图，图和DOI都留在卷面上。",
]

BLUEPRINT = [
    ["模块", "题号", "文献题", "常规题", "文献题分布"],
    ["一 生化·分子·细胞", "1—18", "6", "12", "Agrin 剪接开关；凋亡小胞—巨噬细胞"],
    ["二 微生物·植物", "19—36", "6", "12", "高CO₂气孔网络；噬菌体—抗生素协同"],
    ["三 动物·生理·生态", "37—54", "6", "12", "LPN—LNd睡眠回路；传粉网络单点复活"],
    ["四 遗传·演化·生信", "55—72", "6", "12", "粗线期DNA合成带；仙人掌酵母HGT"],
]

OBSERVE = [
    ["年份", "卷面结构", "文献/情境题观察"],
    ["2025", "72题·全MTF·四模块各18题·144分", "首次改制；非竞赛背景题约37.5%；已出现多题题组。"],
    ["2026", "72题·全MTF·四模块各18题·144分", "论文/数据题组密集；模块一、二多篇文献串成2—3题；模块三生态/行为仅2题。"],
]

LIT_TABLE = [
    ["编号", "论文", "图", "DOI"],
    ["文献一", "Hossain et al., PLoS Biology 2025", "Fig 3", "10.1371/journal.pbio.3003392"],
    ["文献二", "Essien et al., PLoS Biology 2024", "Fig 6", "10.1371/journal.pbio.3002194"],
    ["文献三", "Gan et al., PLoS Biology 2024", "Fig 6", "10.1371/journal.pbio.3002592"],
    ["文献四", "Kraus et al., PLoS Pathogens 2024", "Fig 6", "10.1371/journal.ppat.1012361"],
    ["文献五", "Yuan et al., PLoS Biology 2024", "Fig 4A—G", "10.1371/journal.pbio.3002918"],
    ["文献六", "Baruah & Wittmann, PLoS Biology 2024", "Fig 2", "10.1371/journal.pbio.3002826"],
    ["文献七", "Hernández Sánchez-Rebato et al., PLoS Genetics 2024", "Fig 6", "10.1371/journal.pgen.1011197"],
    ["文献八", "Gonçalves et al., PLoS Biology 2024", "Fig 4", "10.1371/journal.pbio.3002832"],
]


def shade(cell, color):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd"); shd.set(qn("w:fill"), color); tcPr.append(shd)


def margins(cell, t=60, s=70, b=60, e=70):
    tcPr = cell._tc.get_or_add_tcPr()
    mar = tcPr.first_child_found_in("w:tcMar")
    if mar is None:
        mar = OxmlElement("w:tcMar"); tcPr.append(mar)
    for name, val in (("top", t), ("start", s), ("bottom", b), ("end", e)):
        node = mar.find(qn(f"w:{name}"))
        if node is None:
            node = OxmlElement(f"w:{name}"); mar.append(node)
        node.set(qn("w:w"), str(val)); node.set(qn("w:type"), "dxa")


def cant_split(row):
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
            if text == "PAGE":
                el = OxmlElement("w:instrText"); el.set(qn("xml:space"), "preserve"); el.text = "PAGE"
            else:
                el = OxmlElement("w:t"); el.text = text
            run._r.append(el)
    font(run, size=8, color="777777")


def setup(doc):
    normal = doc.styles["Normal"]
    normal.font.name = "Noto Serif CJK SC"
    normal._element.rPr.rFonts.set(qn("w:eastAsia"), "Noto Serif CJK SC")
    normal.font.size = Pt(10.5); normal.font.color.rgb = RGBColor.from_string(DARK)
    normal.paragraph_format.line_spacing = 1.25; normal.paragraph_format.space_after = Pt(2)
    for name, size in (("Heading 1", 17), ("Heading 2", 13)):
        st = doc.styles[name]
        st.font.name = "Noto Sans CJK SC"; st._element.rPr.rFonts.set(qn("w:eastAsia"), "Noto Sans CJK SC")
        st.font.size = Pt(size); st.font.bold = True; st.font.color.rgb = RGBColor.from_string(GREEN)
        st.paragraph_format.space_before = Pt(9); st.paragraph_format.space_after = Pt(4)


def add_footer(section):
    p = section.footer.paragraphs[0]; p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    font(p.add_run("XMBO 2027 · 小明历险记　　"), size=8, color="777777")
    add_page_field(p)


def cover(doc, with_answers):
    for _ in range(3):
        doc.add_paragraph()
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    font(p.add_run("XIAO MING BIOLOGY OLYMPIAD"), "Noto Sans CJK SC", 10, True, ORANGE)
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER; p.paragraph_format.space_before = Pt(16)
    font(p.add_run("小明历险记"), "Noto Sans CJK SC", 34, True, GREEN)
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER; p.paragraph_format.space_before = Pt(10)
    font(p.add_run("XMBO 2027 全国中学生生物学联赛风格模拟卷"), "Noto Sans CJK SC", 14, True, DARK)
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER; p.paragraph_format.space_before = Pt(16)
    font(p.add_run("72题 · 24题文献题（1/3） · 全MTF · 144分"), "Noto Sans CJK SC", 13, True, ORANGE)
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    font(p.add_run("试卷＋解析" if with_answers else "纯试卷"), size=11, color="666666")
    doc.add_paragraph()
    t = doc.add_table(rows=2, cols=2); t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, row in enumerate([["考生", "小明"], ["文献题", "8篇论文 × 1图 × 3题"]]):
        for j, val in enumerate(row):
            c = t.cell(i, j); c.width = Cm(5.0 if j == 0 else 9.5)
            shade(c, PALE if j == 0 else LIGHT); margins(c, 100, 140, 100, 140)
            p = c.paragraphs[0]; p.alignment = WD_ALIGN_PARAGRAPH.CENTER if j == 0 else WD_ALIGN_PARAGRAPH.LEFT
            font(p.add_run(val), "Noto Sans CJK SC", 10, j == 0, GREEN if j == 0 else DARK)
    for _ in range(2):
        doc.add_paragraph()
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    font(p.add_run("根据2025—2026联赛公开真题与命题趋势预测命制；文献图均取自 PLOS 开放获取论文（CC BY 4.0）"), size=8.2, color="777777")
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    font(p.add_run("非官方模拟卷 · Xiao Ming Biology Olympiad"), size=8.2, color="777777")


def table(doc, rows, widths, fs=8.2, header=True):
    t = doc.add_table(rows=len(rows), cols=len(rows[0])); t.style = "Table Grid"; t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, row in enumerate(rows):
        for j, val in enumerate(row):
            c = t.cell(i, j)
            if widths:
                c.width = Cm(widths[j])
            margins(c)
            if header and i == 0:
                shade(c, PALE)
            p = c.paragraphs[0]
            font(p.add_run(val), size=fs, bold=(header and i == 0), color=GREEN if (header and i == 0) else DARK)
    if header:
        repeat_header(t.rows[0])
    for row in t.rows:
        cant_split(row)
    return t


def front(doc):
    doc.add_page_break(); doc.add_heading("使用说明", level=1)
    for x in PREFACE:
        font(doc.add_paragraph().add_run(x), size=10.2)
    doc.add_heading("2027 联赛：先看预测，再做题", level=1)
    for x in RESEARCH:
        p = doc.add_paragraph(); p.paragraph_format.first_line_indent = Cm(0.74)
        font(p.add_run(x), size=10.2)

    p = doc.add_paragraph(); p.paragraph_format.space_before = Pt(7)
    font(p.add_run("表1  2025—2026联赛卷面观察"), "Noto Sans CJK SC", 9, True, GREEN)
    table(doc, OBSERVE, [1.6, 6.0, 8.8], fs=8.2)
    doc.add_page_break()
    p = doc.add_paragraph(); font(p.add_run("表2  2027 XMBO 命题蓝图"), "Noto Sans CJK SC", 9, True, GREEN)
    table(doc, BLUEPRINT, [3.2, 1.8, 1.7, 1.7, 7.7], fs=8.4)
    p = doc.add_paragraph(); p.paragraph_format.space_before = Pt(8)
    font(p.add_run("表3  24道文献题来源（8篇，每篇1图3题；图均直接取自文献）"), "Noto Sans CJK SC", 9, True, GREEN)
    table(doc, LIT_TABLE, [1.5, 7.2, 2.0, 5.6], fs=7.7)
    p = doc.add_paragraph(); p.paragraph_format.space_before = Pt(8)
    font(p.add_run("说明：8篇论文均为 PLOS 开放获取论文（CC BY 4.0）；图按原文 figure image 下载，未重绘；文献五仅裁去未使用的 H—S 面板。每篇 DOI 已列在图下，可直接核对。"), size=8, color="777777")
    p = doc.add_paragraph()
    font(p.add_run("解析按仓库 D4 规范：逐项 A【对】/A【错】，单项20—60字，整题120—320字；72题均已校验。"), size=8, color="777777")


def lit_cluster(doc, cid, page_break=True, first=False):
    c = CLUSTERS[cid]
    if page_break:
        doc.add_page_break()
    doc.add_heading(c["title"], level=2)
    p = doc.add_paragraph()
    font(p.add_run(f'{c["paper"]}  |  DOI: {c["doi"]}  |  {c["figure"]}  |  CC BY 4.0'), "Noto Sans CJK SC", 8.8, True, ORANGE)
    img_path = BASE / c["image"]
    with Image.open(img_path) as im:
        w, h = im.size
    if h / w > 1.25:
        width = 12.0 if first else 15.5
    else:
        width = 15.0
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.add_run().add_picture(str(img_path), width=Cm(width))
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    font(p.add_run(c["caption"]), size=8.2, color="555555")
    p = doc.add_paragraph()
    font(p.add_run(c["credit"]), size=7.8, color="777777")


def question(doc, q):
    p = doc.add_paragraph(); p.paragraph_format.space_before = Pt(5); p.paragraph_format.space_after = Pt(1)
    p.paragraph_format.keep_with_next = True
    font(p.add_run(f'{q["n"]}. '), "Noto Sans CJK SC", 10.5, True, GREEN)
    font(p.add_run(q["question"]), size=10.2)
    if q["source"] == "literature":
        p = doc.add_paragraph(); p.paragraph_format.space_after = Pt(1)
        font(p.add_run(f'〔文献 DOI: {q["doi"]}；{q["fig_ref"]}；CC BY 4.0〕'), "Noto Sans CJK SC", 7.8, False, "777777")
    for lab, text in zip("ABCD", q["opts"]):
        p = doc.add_paragraph(); p.paragraph_format.left_indent = Cm(0.72); p.paragraph_format.first_line_indent = Cm(-0.72)
        p.paragraph_format.space_after = Pt(1)
        font(p.add_run(f"{lab}. "), "Noto Sans CJK SC", 10.0, True, DARK)
        font(p.add_run(text), size=10.0)


def exam(doc):
    seen = set(); cur = None
    for q in QS:
        if q["module"] != cur:
            cur = q["module"]
            _, title, sub, intro = ACTS[cur - 1]
            doc.add_page_break(); doc.add_heading(title, level=1)
            p = doc.add_paragraph(); font(p.add_run(sub), "Noto Sans CJK SC", 9.5, True, ORANGE)
            p = doc.add_paragraph(); p.paragraph_format.space_after = Pt(8); font(p.add_run(intro), size=10, color="555555")
        if q.get("cluster_id") and q["cluster_id"] not in seen:
            lit_cluster(doc, q["cluster_id"], page_break=(q["n"] not in (1, 19, 37, 55)), first=(q["n"] in (1, 19, 37, 55))); seen.add(q["cluster_id"])
        question(doc, q)


def answers(doc):
    doc.add_page_break(); doc.add_heading("参考答案速查", level=1)
    p = doc.add_paragraph()
    font(p.add_run("答案按A—D顺序给出。评分：全对2分；对3个1分；对2个0.2分；对0或1个0分。带★为文献题。"), size=9.1, color="555555")
    rows, cols = 12, 6
    t = doc.add_table(rows=rows, cols=cols); t.style = "Table Grid"; t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for idx, q in enumerate(QS):
        c = t.cell(idx % rows, idx // rows); margins(c, 30, 30, 30, 30)
        p = c.paragraphs[0]; p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        font(p.add_run(f'{q["n"]:02d}{"★" if q["source"]=="literature" else ""}  '), "Noto Sans CJK SC", 7.8, color="777777")
        font(p.add_run(q["ans"]), "Noto Sans CJK SC", 8.8, True, GREEN)
    p = doc.add_paragraph(); p.paragraph_format.space_before = Pt(8)
    from collections import Counter
    dist = Counter(q["ans"].count("T") for q in QS)
    font(p.add_run(f'全卷文献题24/72；答案形态：全T {dist[4]}题、3T1F {dist[3]}题、2T2F {dist[2]}题、1T3F {dist[1]}题、全F {dist[0]}题。'), size=8.6, color="555555")
    doc.add_page_break(); doc.add_heading("答案解析", level=1)
    p = doc.add_paragraph(); font(p.add_run("按仓库 D4 逐项给出；文献题解析与图、DOI 对应。"), size=8.8, color="555555")
    for mod, title in ((1, "第一幕 分子细胞港（1—18）"), (2, "第二幕 绿野菌谷（19—36）"), (3, "第三幕 动物生态原（37—54）"), (4, "第四幕 遗传演化群岛（55—72）")):
        mm = [q for q in QS if q["module"] == mod]
        p = doc.add_paragraph(); p.paragraph_format.space_before = Pt(8); p.paragraph_format.space_after = Pt(3); p.paragraph_format.keep_with_next = True
        font(p.add_run(title), "Noto Sans CJK SC", 11, True, ORANGE)
        for q in mm:
            p = doc.add_paragraph(); p.paragraph_format.space_before = Pt(2); p.paragraph_format.space_after = Pt(1)
            font(p.add_run(f'{q["n"]}. {q["ans"]}{"（文献）" if q["source"]=="literature" else ""}　'), "Noto Sans CJK SC", 9.2, True, GREEN)
            exp = "".join(q["explanation_parts"]) if q["explanation_parts"] else q["explanation"].replace("\n", "")
            font(p.add_run(exp), size=9.0)


def build(with_answers, out):
    doc = Document(); setup(doc)
    sec = doc.sections[0]
    sec.page_width = Cm(21.0); sec.page_height = Cm(29.7)
    sec.top_margin = Cm(1.75); sec.bottom_margin = Cm(1.65); sec.left_margin = Cm(1.85); sec.right_margin = Cm(1.85)
    add_footer(sec); cover(doc, with_answers); front(doc); exam(doc)
    if with_answers:
        answers(doc)
    doc.core_properties.title = "XMBO 2027 小明历险记"
    doc.core_properties.subject = "72题MTF，24题文献题，144分"
    doc.core_properties.author = "Xiao Ming Biology Olympiad"
    doc.save(out); print("saved", out)


if __name__ == "__main__":
    build(True, str(BASE / "XMBO2027_小明历险记_文献版_试卷+解析.docx"))
    build(False, str(BASE / "XMBO2027_小明历险记_文献版_纯试卷.docx"))
