"""engine.js 跟原版 judge-checker 0.7.0 逐項比對。在沙盒裡跑：python3 lab/parity.py [組數]（預設 600，約 50 秒；存檔的輸出是 3000 組）"""
import json
import math
import random
import subprocess
import sys

sys.path.insert(0, "/work/src/judge-checker/src")
from judge_checker.stats.agreement import binary_agreement  # noqa: E402
from judge_checker.stats.correction import corrected_pass_rate  # noqa: E402

NAMES = ["修正後", "修正下限", "修正上限", "可靠旗標", "kappa", "kappa 下限", "kappa 上限",
         "人工通過率下限", "人工通過率上限", "還要標幾題（通過）", "還要標幾題（不通過）"]


def reference(case: list) -> list[float]:
    tp, fn, fp, tn, tpass, nt, h = case
    r = corrected_pass_rate(tp, fn, fp, tn, tpass, nt)
    human = [1] * (tp + fn) + [0] * (fp + tn)
    judge = [1] * tp + [0] * fn + [1] * fp + [0] * tn
    k = binary_agreement(human, judge).cohen_kappa
    same = corrected_pass_rate(tp, fn, fp, tn).corrected
    b = r.labels_needed(h)
    return [r.corrected.value, r.corrected.ci_low, r.corrected.ci_high, int(r.reliable), k.value, k.ci_low, k.ci_high,
            same.ci_low, same.ci_high, b.extra_pass if b.attainable else -1, b.extra_fail if b.attainable else -1]


rng = random.Random(15)
cases = []
TOTAL = int(sys.argv[1]) if len(sys.argv) > 1 else 600
while len(cases) < TOTAL:
    hi = rng.choice([6, 40, 300])
    t = [rng.randint(0, hi) for _ in range(4)]
    if t[0] + t[1] == 0 or t[2] + t[3] == 0:
        continue
    nt = rng.choice([1, 20, 300, 5000])
    cases.append([*t, rng.randint(0, nt), nt, rng.choice([0.05, 0.1])])
out = subprocess.run(["node", "lab/parity.js"], input=json.dumps(cases), capture_output=True, text=True, check=True).stdout
worst = [0.0] * len(NAMES)
bad = []
for case, js in zip(cases, json.loads(out)):
    for i, (a, b) in enumerate(zip(reference(case), js)):
        a_nan, b_nan = a is None or math.isnan(a), b is None
        d = 0.0 if a_nan and b_nan else math.inf if a_nan != b_nan else abs(a - b)
        worst[i] = max(worst[i], d)
        if d > 1e-9:
            bad.append([case, NAMES[i], a, b])
print(json.dumps({"cases": len(cases), "worst": dict(zip(NAMES, worst)), "mismatches": len(bad), "first": bad[:5]},
                 ensure_ascii=False, indent=1))
