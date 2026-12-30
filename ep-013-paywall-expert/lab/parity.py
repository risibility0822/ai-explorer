#!/usr/bin/env python3
"""沙盒：隨機＋邊界共 20,000 組測試，原版 pw.py compare 的整段輸出 vs 頁面 engine.js 的 compareText，要逐字相同。"""
import io, json, random, subprocess, sys
from argparse import Namespace
from contextlib import redirect_stdout
sys.path.insert(0, "/work/src/paywall-expert/scripts"); import pw
rng = random.Random(7); cases = []
for i in range(20000):
    n1 = rng.choice([1, 8, 40, 100, 400, 800, 1000, 1600, 4000, 9000, 50000, 2000000]) if i % 2 else rng.randint(1, 30000)
    n2 = n1 if i % 5 == 0 else max(1, round(n1 * rng.uniform(.3, 2)))
    p = rng.choice([0, .01, .05, .08, .2, .5, .95, 1]) if i % 7 == 0 else rng.uniform(.005, .3)
    k1, k2 = (min(n, max(0, round(n * p * rng.uniform(.7, 1.3)))) for n in (n1, n2))
    if i % 11 == 0: n2, k2 = n1, k1
    a, b = rng.choice([(6.99, 8.99), (5, 5), (4.99, 3.99), (39.99, 49.99), (1, 2)]); keep = rng.choice([85, 70, 100]) / 100
    cases.append([n1, k1, a * keep, n2, k2, b * keep])
want = []
for n1, k1, v1, n2, k2, v2 in cases:
    f = io.StringIO()
    with redirect_stdout(f): pw.compare(Namespace(a=f"{n1},{k1},{v1!r}", b=f"{n2},{k2},{v2!r}", before_after=False))
    want.append(f.getvalue().rstrip("\n"))
js = "require('/work/engine.js');const c=JSON.parse(require('fs').readFileSync(0));process.stdout.write(JSON.stringify(c.map(x=>Paywall.compareText(...x))))"
got = json.loads(subprocess.run(["node", "-e", js], input=json.dumps(cases), capture_output=True, text=True, check=True).stdout)
bad = [i for i, (w, g) in enumerate(zip(want, got)) if w != g]
v = {}
for w in want:
    k = w.split("verdict: ")[1].split(":")[0]; v[k] = v.get(k, 0) + 1
json.dump({"cases": len(cases), "identical": len(cases) - len(bad), "verdicts": v, "first_diffs": [{"case": cases[i], "pw.py": want[i], "engine.js": got[i]} for i in bad[:5]]}, open("out/parity.json", "w"), indent=1)
print(len(cases), "不同:", len(bad), v)
for i in bad[:3]: print(cases[i], want[i], got[i], sep="\n")
