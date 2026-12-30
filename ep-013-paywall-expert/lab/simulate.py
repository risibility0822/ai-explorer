#!/usr/bin/env python3
"""沙盒：把原版 pw.py（不改一行）的 compare 拿來判決大量「答案已知」的模擬漲價測試，量它誤判幾次。
用法：python3 simulate.py <pw.py 所在資料夾> <輸出 json> <種子> <每種情境幾場>
每位使用者獨立以固定機率購買，價格固定，A／B 隨機各半；沒有續訂、退款、季節。
"""
import io, json, random, re, sys
from argparse import Namespace
from contextlib import redirect_stdout
sys.path.insert(0, sys.argv[1])
import pw  # 原版

OUT, SEED, RUNS = sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
rng = random.Random(SEED)
OLD, NEW, KEEP = 6.99, 8.99, .85
DAYS, DAILY = 28, 300            # 每組每天 300 人、共 4 週
P1 = .08


def judge(n1, k1, n2, k2):
    b = io.StringIO()
    with redirect_stdout(b):
        pw.compare(Namespace(a=f"{n1},{k1},{OLD*KEEP:.4f}", b=f"{n2},{k2},{NEW*KEEP:.4f}", before_after=False))
    t = b.getvalue()
    v = re.search(r"verdict: (SHIP|ROLL BACK|HOLD, TOO SMALL|HOLD)", t).group(1)
    m = re.search(r"needed: about ([\d,]+) users in A", t)
    return v, int(m.group(1).replace(",", "")) if m else None


def draw(n, p):
    # 二項分布（逐日小樣本，直接數）
    return rng.binomialvariate(n, p)


res = {}
# 真實差距：每位使用者淨收入 B 比 A 多多少
for gap in (0, .10, -.10, .20):
    p2 = P1 * OLD / NEW * (1 + gap)
    looks = {k: {"SHIP": 0, "ROLL BACK": 0, "HOLD": 0, "days": 0} for k in ("once", "weekly", "daily")}
    ext = {"SHIP": 0, "ROLL BACK": 0, "HOLD": 0, "extended": 0, "too_big": 0}
    shipgap = {"once": [], "daily": []}
    for _ in range(RUNS):
        k1 = k2 = 0
        seen = []
        for d in range(1, DAYS + 1):
            k1 += draw(DAILY, P1); k2 += draw(DAILY, p2)
            v, need = judge(d * DAILY, k1, d * DAILY, k2)
            seen.append((v, k2 * NEW / (k1 * OLD) - 1 if k1 else 0))
        once_v, once_need = v, need   # 第 28 天、只看一次的判決
        for name, days in (("once", [DAYS]), ("weekly", [7, 14, 21, 28]), ("daily", range(1, DAYS + 1))):
            for d in days:
                v, g = seen[d - 1]
                if v in ("SHIP", "ROLL BACK") or d == DAYS:
                    v = v if v in ("SHIP", "ROLL BACK") else "HOLD"
                    looks[name][v] += 1; looks[name]["days"] += d
                    if v == "SHIP" and name in shipgap: shipgap[name].append(g)
                    break
        # 照工具說的「還需要幾人」加收，收滿再判一次（最多加收到原本的 5 倍，超過就放棄＝HOLD）
        n = DAYS * DAILY
        v, need = once_v, once_need
        if v == "HOLD" and need and need > n:
            if need > 5 * n: ext["too_big"] += 1
            else:
                ext["extended"] += 1
                a, b = k1 + draw(need - n, P1), k2 + draw(need - n, p2)
                v, _n = judge(need, a, need, b)
        ext[v if v in ("SHIP", "ROLL BACK") else "HOLD"] += 1
    res[f"{gap:+.0%}"] = {"looks": looks, "follow_needed": ext,
        "median_reported_gap_when_ship": {k: (sorted(x)[len(x)//2] if x else None) for k, x in shipgap.items()}}
json.dump({"seed": SEED, "runs": RUNS, "days": DAYS, "daily_per_group": DAILY, "p1": P1, "old": OLD, "new": NEW, "keep": KEEP, "result": res}, open(OUT, "w"), indent=1)
