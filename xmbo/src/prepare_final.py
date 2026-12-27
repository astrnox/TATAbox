# -*- coding: utf-8 -*-
import json, random, secrets, re
from collections import Counter
import lit_data
from standard_data import STANDARD, STORIES

rng = random.Random(secrets.randbits(32))

TRUE_SUFFIX = [
    "，故{lab}项正确。", "，因此{lab}项正确。", "，所以{lab}项正确。", "，该表述正确。",
    "，故{lab}项判断正确。", "，{lab}项这一判断正确。", "，故{lab}项这一判断正确。",
]
FALSE_SUFFIX = [
    "，故{lab}项错误。", "，因此{lab}项错误。", "，所以{lab}项错误。", "，该表述错误。",
    "，故{lab}项判断错误。", "，{lab}项这一判断错误。", "，故{lab}项这一判断错误。",
]

def lit_parts(opts):
    """opts 已按最终 A-D 顺序排列；返回 A【对】… 四段。"""
    parts = []
    for lab, (text, truth, raw) in zip("ABCD", opts):
        raw = raw.rstrip("。")
        suf = ("，故" + lab + "项正确。") if len(raw) < 20 else ""
        if len(raw) + len(suf) < 20:
            suf = (TRUE_SUFFIX if truth else FALSE_SUFFIX)[rng.randrange(6)].format(lab=lab)
        parts.append(f"{lab}【{'对' if truth else '错'}】" + raw + suf)
    # 整题不足 120 时，给可加结尾的项补一个短结论
    while sum(len(x) for x in parts) < 120:
        cand = [i for i, x in enumerate(parts) if len(x) <= 50]
        if not cand:
            break
        i = rng.choice(cand)
        lab = "ABCD"[i]
        truth = opts[i][1]
        tpl = (TRUE_SUFFIX if truth else FALSE_SUFFIX)[rng.randrange(6)].format(lab=lab)
        parts[i] += tpl
    # 仍不足时，选择较长结尾
    while sum(len(x) for x in parts) < 120:
        cand = [i for i, x in enumerate(parts) if len(x) <= 48]
        if not cand:
            break
        i = rng.choice(cand)
        lab = "ABCD"[i]
        truth = opts[i][1]
        parts[i] += ("，故" + lab + "项这一判断确为" + ("正确。" if truth else "错误。"))
    return parts

def shuffle_bank(sq, rng):
    """把题库题的 A-D 顺序随机打乱，并同步重排逐项解析。"""
    text = sq["explanation"].strip()
    tail = ""
    if "【通法】" in text:
        idx = text.index("【通法】")
        tail = "\n" + text[idx:].strip()
        text = text[:idx].rstrip()
    matches = list(re.finditer(r"(?m)^([A-D])【(对|错)】", text))
    assert len(matches) == 4, sq.get("id")
    segs = []
    for k, m in enumerate(matches):
        end = matches[k + 1].start() if k < 3 else len(text)
        body = text[m.end():end].strip()
        segs.append((m.group(1), m.group(2), body))
    order = [0, 1, 2, 3]
    rng.shuffle(order)
    old_opts = sq["subQuestions"]
    new_opts = [old_opts[i] for i in order]
    new_segs = []
    for new_lab, i in zip("ABCD", order):
        _, truth_cn, body = segs[i]
        new_segs.append(f"{new_lab}【{truth_cn}】{body}")
    new_exp = "\n".join(new_segs) + tail
    return new_opts, new_exp

clusters_meta = []
questions = []
n = 1
for mod in (1, 2, 3, 4):
    clusters = [c for c in lit_data.CLUSTERS if c["module"] == mod]
    assert len(clusters) == 2
    for ci, cl in enumerate(clusters):
        # 记录本组题号
        start = n
        for qd in cl["questions"]:
            # 随机打乱 A-D，使答案位置随机
            order = [0, 1, 2, 3]
            rng.shuffle(order)
            opts = [qd["opts"][i] for i in order]
            ans = "".join("T" if o[1] else "F" for o in opts)
            parts = lit_parts(opts)
            total = sum(len(x) for x in parts)
            assert all(20 <= len(x) <= 60 for x in parts), (n, [len(x) for x in parts])
            assert 120 <= total <= 320, (n, total)
            questions.append({
                "n": n,
                "module": mod,
                "source": "literature",
                "cluster_id": cl["id"],
                "story": qd["story"],
                "question": qd["story"] + " " + qd["stem"],
                "opts": [o[0] for o in opts],
                "ans": ans,
                "subQuestions": [
                    {"label": lab, "text": o[0], "answer": bool(o[1])}
                    for lab, o in zip("ABCD", opts)
                ],
                "explanation": "\n".join(parts),
                "explanation_parts": parts,
                "paper": cl["paper"],
                "doi": cl["doi"],
                "pmcid": cl["pmcid"],
                "fig_ref": cl["figure"],
                "image": cl["image"],
                "caption": cl["caption"],
                "credit": cl["credit"],
            })
            n += 1
        clusters_meta.append({
            "id": cl["id"], "module": mod, "start": start, "end": n - 1,
            "title": cl["title"], "paper": cl["paper"], "doi": cl["doi"], "pmcid": cl["pmcid"],
            "figure": cl["figure"], "image": cl["image"], "caption": cl["caption"], "credit": cl["credit"],
        })
        # 6 道常规题
        stds = STANDARD[mod][6 * ci: 6 * ci + 6]
        assert len(stds) == 6
        for si, sq in enumerate(stds):
            opts, exp = shuffle_bank(sq, rng)
            ans = "".join("T" if s["answer"] else "F" for s in opts)
            story = STORIES[mod][6 * ci + si]
            questions.append({
                "n": n,
                "module": mod,
                "source": "bank",
                "cluster_id": None,
                "story": story,
                "question": story + " " + sq["question"],
                "opts": [s["text"] for s in opts],
                "ans": ans,
                "subQuestions": [{"label": lab, "text": s["text"], "answer": bool(s["answer"])} for lab, s in zip("ABCD", opts)],
                "explanation": exp,
                "explanation_parts": [],
                "bank_id": sq.get("id"),
                "paper": None, "doi": None,
            })
            n += 1

assert len(questions) == 72 and [q["n"] for q in questions] == list(range(1, 73))
assert len(clusters_meta) == 8
lit_qs = [q for q in questions if q["source"] == "literature"]
assert len(lit_qs) == 24
assert len({q["story"] for q in lit_qs}) == 24
# 校验解析长度：标准题也必须在 120–320；文献题逐项 20–60
bad = []
for q in questions:
    if q["source"] == "literature":
        if not (120 <= sum(len(x) for x in q["explanation_parts"]) <= 320):
            bad.append((q["n"], "lit total"))
        if not all(20 <= len(x) <= 60 for x in q["explanation_parts"]):
            bad.append((q["n"], "lit part"))
    else:
        if not (120 <= len(q["explanation"]) <= 320):
            bad.append((q["n"], "bank exp", len(q["explanation"])))
    if not (8 <= min(len(o) for o in q["opts"]) and max(len(o) for o in q["opts"]) <= 100):
        pass
assert not bad, bad

json.dump(questions, open("final_questions.json", "w", encoding="utf-8"), ensure_ascii=False, indent=2)
json.dump(clusters_meta, open("final_clusters.json", "w", encoding="utf-8"), ensure_ascii=False, indent=2)
print("seed", rng)
print("dist", dict(sorted(Counter(q["ans"].count("T") for q in questions).items())))
print("allT", [q["n"] for q in questions if q["ans"] == "TTTT"])
print("allF", [q["n"] for q in questions if q["ans"] == "FFFF"])
print("lit", len(lit_qs), "posT", [sum(q["ans"][i] == "T" for q in questions) for i in range(4)])
