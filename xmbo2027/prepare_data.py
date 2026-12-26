# -*- coding: utf-8 -*-
import json
import data_m1, data_m2, data_m3, data_m4

mods = [
    (1, data_m1.QUESTIONS_M1),
    (2, data_m2.QUESTIONS_M2),
    (3, data_m3.QUESTIONS_M3),
    (4, data_m4.QUESTIONS_M4),
]
perm = json.load(open("permutation.json", encoding="utf-8"))
perm = {int(k): v for k, v in perm.items()}

questions = []
for mi, mod in mods:
    for q in mod:
        p = perm[q["n"]]
        opts = [q["opts"][i] for i in p]
        ans = "".join(q["ans"][i] for i in p)
        qq = dict(q)
        qq["module"] = mi
        qq["opts"] = opts
        qq["ans"] = ans
        questions.append(qq)

assert len(questions) == 72
assert [q["n"] for q in questions] == list(range(1, 73))
for q in questions:
    assert len(q["opts"]) == 4 and len(q["ans"]) == 4

json.dump(questions, open("questions.json", "w", encoding="utf-8"), ensure_ascii=False, indent=2)

# validate answer position balance
for pos in range(4):
    print("ABCD"[pos], sum(q["ans"][pos] == "T" for q in questions))
print("T total", sum(q["ans"].count("T") for q in questions))
