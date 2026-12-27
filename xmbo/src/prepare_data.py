# -*- coding: utf-8 -*-
import json
import secrets
import random
from collections import Counter
import data_m1, data_m2, data_m3, data_m4
from flips import FLIPS

RAW = data_m1.QUESTIONS + data_m2.QUESTIONS + data_m3.QUESTIONS + data_m4.QUESTIONS
assert len(RAW) == 72 and [q["n"] for q in RAW] == list(range(1, 73))

# 1) 应用随机抽中的翻转
for q in RAW:
    q["opts"] = list(q["opts"])
    for i in range(4):
        key = (q["n"], i)
        if key in FLIPS:
            q["opts"][i] = FLIPS[key]

# 2) 随机打乱每个题的 A-D 顺序，并筛选一个位置较均衡的随机种子
def build_order(seed):
    rng = random.Random(seed)
    out = []
    for q in RAW:
        order = [0, 1, 2, 3]
        rng.shuffle(order)
        opts = [q["opts"][i] for i in order]
        ans = "".join("T" if o[1] else "F" for o in opts)
        out.append((q, opts, ans))
    return out

best = None
for _ in range(2000):
    seed = secrets.randbits(32)
    cand = build_order(seed)
    pos = [sum(ans[p] == "T" for _, _, ans in cand) for p in range(4)]
    if min(pos) >= 32 and max(pos) <= 48:
        patterns = Counter(ans for _, _, ans in cand)
        if len(patterns) >= 12:
            best = (seed, cand, pos, patterns)
            break
if best is None:
    seed = secrets.randbits(32)
    cand = build_order(seed)
    best = (seed, cand, [sum(ans[p] == "T" for _, _, ans in cand) for p in range(4)], Counter(ans for _, _, ans in cand))

seed, cand, pos, patterns = best

TRUE_SUFFIX = [
    "，故{lab}项正确。", "，因此{lab}项正确。", "，所以{lab}项正确。", "，{lab}项正确。",
    "，该表述正确。", "，故{lab}项判断正确。", "，{lab}项这一判断正确。",
    "，故{lab}项这一判断正确。", "，故{lab}项这一判断确为正确。",
]
FALSE_SUFFIX = [
    "，故{lab}项错误。", "，因此{lab}项错误。", "，所以{lab}项错误。", "，{lab}项错误。",
    "，该表述错误。", "，故{lab}项判断错误。", "，{lab}项这一判断错误。",
    "，故{lab}项这一判断错误。", "，故{lab}项这一判断确为错误。",
]

def build_parts(q, opts, rng):
    raws = [(lab, truth, exp.rstrip("。")) for lab, (_, truth, exp) in zip("ABCD", opts)]
    idx = [rng.randrange(0, 5) for _ in range(4)]
    def render(i):
        lab, truth, raw = raws[i]
        suffix = (TRUE_SUFFIX if truth else FALSE_SUFFIX)[idx[i]]
        return f"{lab}【{'对' if truth else '错'}】" + raw + suffix.format(lab=lab)
    while sum(len(render(i)) for i in range(4)) < 120 and min(idx) < 8:
        i = rng.randrange(4)
        if idx[i] < 8:
            idx[i] += 1
    # 若仍未到 120，统一升到最长结尾（正常不会触发）
    while sum(len(render(i)) for i in range(4)) < 120:
        idx = [8, 8, 8, 8]
    return [render(i) for i in range(4)]

questions = []
rng_exp = random.Random(seed ^ 0xA5A5A5)
for q, opts, ans in cand:
    parts = build_parts(q, opts, rng_exp)
    sub = []
    for lab, (text, truth, _), full in zip("ABCD", opts, parts):
        sub.append({"label": lab, "text": text, "answer": bool(truth), "exp": full})
    explanation = "\n".join(s["exp"] for s in sub)
    questions.append({
        "n": q["n"],
        "module": 1 if q["n"] <= 18 else 2 if q["n"] <= 36 else 3 if q["n"] <= 54 else 4,
        "stem": q["stem"],
        "group": q.get("group"),
        "opts": [s["text"] for s in sub],
        "ans": ans,
        "subQuestions": [{"label": s["label"], "text": s["text"], "answer": s["answer"]} for s in sub],
        "explanation": explanation,
        "explanation_parts": [s["exp"] for s in sub],
    })

# 3) 校验
for q in questions:
    assert len(q["opts"]) == 4
    assert len(q["ans"]) == 4
    total = sum(len(x) for x in q["explanation_parts"])
    assert 120 <= total <= 320, (q["n"], total)
    for part in q["explanation_parts"]:
        assert 20 <= len(part) <= 60, (q["n"], len(part), part)

print("order_seed", seed)
print("truth_count_dist", dict(sorted(Counter(q["ans"].count("T") for q in questions).items())))
print("patterns", dict(patterns))
print("position_T", pos)
json.dump(questions, open("questions.json", "w", encoding="utf-8"), ensure_ascii=False, indent=2)
json.dump({"seed": seed, "position_T": pos, "truth_count_dist": dict(sorted(Counter(q["ans"].count("T") for q in questions).items()))}, open("random_meta.json", "w", encoding="utf-8"), ensure_ascii=False, indent=2)
print("saved questions.json")
