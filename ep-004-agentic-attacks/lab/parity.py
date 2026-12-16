#!/usr/bin/env python3
"""engine.js 對答案：上游 tests/sigma/run_tests.py 的評估器（pySigma 物件）vs 網頁用的 engine.js（node）。

在沙盒裡從 /work 執行：python3 lab/parity.py
 (a) 上游 fixtures：每個 webserver 規則的每一筆事件，JS／PY／預期三方比對
 (b) tests/benign/events/webserver.jsonl 的每個事件對所有規則：兩邊各命中幾次
 (c) samples/sample-access.log 每一行：engine.js 解析出事件後，兩邊用同一個事件對所有規則評估
輸出 lab/out/parity.json 並印出摘要；不一致的列在 disagreements。
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
SRC = ROOT / "src" / "aad"
sys.path.insert(0, str(SRC / "tests" / "sigma"))
import run_tests as U  # noqa: E402  上游評估器（它的 ROOT 指到 src/aad）

rules_json = json.loads((ROOT / "data" / "rules.json").read_text(encoding="utf-8"))
rules = rules_json["rules"]
py_rules = {r["id"]: U.load_rule(SRC / r["file"]) for r in rules}

fixtures, cases = [], []
for r in rules:
    f = U.FIXTURES / (Path(r["file"]).stem + ".jsonl")
    if not f.exists():
        continue
    for n, line in enumerate(f.read_text(encoding="utf-8").splitlines(), 1):
        if line.strip():
            c = json.loads(line)
            cases.append({"rule": r["id"], "file": f.name, "line": n, "name": c["name"], "expected": c["expected"], "event": c["event"]})
benign = [json.loads(l) for l in (SRC / "tests/benign/events/webserver.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]
log = (ROOT / "samples" / "sample-access.log").read_text(encoding="utf-8").splitlines()

with tempfile.TemporaryDirectory() as d:
    job, out = Path(d) / "job.json", Path(d) / "out.json"
    job.write_text(json.dumps({"rules": str(ROOT / "data" / "rules.json"), "fixtures": [{"rule": c["rule"], "event": c["event"]} for c in cases],
                               "benign": benign, "log": log}), encoding="utf-8")
    subprocess.run(["node", str(HERE / "parity_node.js"), str(job), str(out)], check=True)
    js = json.loads(out.read_text(encoding="utf-8"))


def py_hits(ev):
    return [r["id"] for r in rules if U.rule_matches(py_rules[r["id"]], ev)]


titles = {r["id"]: r["title"] for r in rules}
dis = []
# (a)
a = {"cases": len(cases), "js_eq_expected": 0, "py_eq_expected": 0, "js_eq_py": 0, "positive_cases": sum(c["expected"] for c in cases)}
for c, j in zip(cases, js["fixtures"]):
    p = U.rule_matches(py_rules[c["rule"]], c["event"])
    a["js_eq_expected"] += j == c["expected"]
    a["py_eq_expected"] += p == c["expected"]
    a["js_eq_py"] += j == p
    if j != p or j != c["expected"]:
        dis.append({"part": "fixtures", "file": c["file"], "line": c["line"], "name": c["name"], "expected": c["expected"], "js": j, "py": p})
# (b)
b = {"events": len(benign), "js_hits": 0, "py_hits": 0, "agree": 0}
for n, (ev, jh) in enumerate(zip(benign, js["benign"]), 1):
    ph = py_hits(ev)
    b["js_hits"] += len(jh)
    b["py_hits"] += len(ph)
    b["agree"] += sorted(jh) == sorted(ph)
    if sorted(jh) != sorted(ph):
        dis.append({"part": "benign", "event_no": n, "js": jh, "py": ph})
# (c)
c = {"lines": len(log), "nonblank": sum(1 for l in log if l.strip()), "parsed": sum(1 for e in js["logEvents"] if e), "format": js["logFormat"],
     "js_hit_lines": 0, "py_hit_lines": 0, "js_hits": 0, "py_hits": 0, "agree_lines": 0}
for n, (ev, jh) in enumerate(zip(js["logEvents"], js["logHits"]), 1):
    if ev is None:
        continue
    ph = py_hits(ev)
    c["js_hit_lines"] += bool(jh)
    c["py_hit_lines"] += bool(ph)
    c["js_hits"] += len(jh)
    c["py_hits"] += len(ph)
    c["agree_lines"] += sorted(jh) == sorted(ph)
    if sorted(jh) != sorted(ph):
        dis.append({"part": "sample", "line": n, "js": [titles[i] for i in jh], "py": [titles[i] for i in ph], "text": log[n - 1][:200]})
res = {"commit": rules_json["commit"], "rules": len(rules), "fixtures": a, "benign": b, "sample": c, "disagreements": dis}
(ROOT / "lab" / "out").mkdir(exist_ok=True)
(ROOT / "lab" / "out" / "parity.json").write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding="utf-8")
print(json.dumps({k: v for k, v in res.items() if k != "disagreements"}, ensure_ascii=False, indent=1))
print("disagreements:", len(dis))
for d in dis[:20]:
    print(" ", json.dumps(d, ensure_ascii=False)[:300])
sys.exit(1 if dis else 0)
