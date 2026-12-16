#!/usr/bin/env python3
"""頁面與文章用的統計：每種日誌格式能檢查幾條規則、規則用了哪些欄位、涵蓋幾個框架。全部從 data/rules.json 與 engine.js 算出來。

在沙盒裡從 /work 執行：python3 lab/stats.py   → lab/out/stats.json
"""
import json
import subprocess
import sys
import tempfile
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
rules_json = json.loads((ROOT / "data" / "rules.json").read_text(encoding="utf-8"))
rules = rules_json["rules"]
UA = {"cs-user-agent", "c-useragent"}

# 每種格式用一行代表日誌（欄位由 engine.js 的 parseLine 實際解析出來，不是手寫）
LINES = {
    "combined": '192.0.2.1 - - [14/Dec/2026:10:00:00 +0000] "GET /a?b=1 HTTP/1.1" 200 5 "https://example.org/" "UA/1.0"',
    "common": '192.0.2.1 - - [14/Dec/2026:10:00:00 +0000] "GET /a?b=1 HTTP/1.1" 200 5',
    "vhost_combined": 'www.example.org:443 192.0.2.1 - - [14/Dec/2026:10:00:00 +0000] "GET /a?b=1 HTTP/1.1" 200 5 "https://example.org/" "UA/1.0"',
    "caddy_json": json.dumps({"ts": 1797242400.0, "status": 200, "request": {"client_ip": "192.0.2.1", "method": "GET", "host": "www.example.org", "uri": "/a?b=1",
                                                                           "headers": {"User-Agent": ["UA/1.0"], "Referer": ["https://example.org/"]}}}),
}
js = (
    "const A=require(process.argv[1]);const L=JSON.parse(process.argv[2]);const o={};"
    "for(const [f,l] of Object.entries(L)){o[f]={detected:A.detectFormat([l]),fields:[...A.presentFields([l],f)].sort()}}"
    "console.log(JSON.stringify(o))"
)
r = subprocess.run(["node", "-e", js, str(ROOT / "engine.js"), json.dumps(LINES)], check=True, capture_output=True, text=True)
present = json.loads(r.stdout)

coverage = {}
for fmt, info in present.items():
    assert info["detected"] == fmt, f"{fmt} 被認成 {info['detected']}"
    have = set(info["fields"])
    skipped = [{"id": x["id"], "title": x["title"], "missing": sorted(set(x["fields"]) - have)} for x in rules if not set(x["fields"]) <= have]
    coverage[fmt] = {"fieldsPresent": info["fields"], "checkable": len(rules) - len(skipped), "of": len(rules), "notCheckable": skipped}

only_ua = [x["id"] for x in rules if set(x["fields"]) <= UA]
no_ua = [x["id"] for x in rules if not set(x["fields"]) & UA]
mixed = [x["id"] for x in rules if set(x["fields"]) & UA and not set(x["fields"]) <= UA]
fw = sorted({x["framework"] for x in rules if x["framework"]})
stats = {
    "commit": rules_json["commit"], "webserverRules": len(rules),
    "coverageByFormat": coverage,
    "userAgentUse": {"onlyUserAgent": {"count": len(only_ua), "ids": only_ua}, "noUserAgent": {"count": len(no_ua), "ids": no_ua}, "mixed": {"count": len(mixed), "ids": mixed}},
    "frameworks": {"count": len(fw), "names": fw},
    "byGroup": dict(Counter(x["group"] for x in rules)),
    "ruleCountPerField": dict(sorted(Counter(f for x in rules for f in x["fields"]).items(), key=lambda kv: (-kv[1], kv[0]))),
    "levels": dict(Counter(x["level"] for x in rules)),
}
(ROOT / "lab" / "out").mkdir(exist_ok=True)
(ROOT / "lab" / "out" / "stats.json").write_text(json.dumps(stats, ensure_ascii=False, indent=1), encoding="utf-8")
print(json.dumps({"webserverRules": stats["webserverRules"], "checkable": {k: f"{v['checkable']}/{v['of']}" for k, v in coverage.items()},
                  "userAgentUse": {k: v["count"] for k, v in stats["userAgentUse"].items()}, "frameworks": stats["frameworks"]["count"],
                  "byGroup": stats["byGroup"], "fields": stats["ruleCountPerField"], "levels": stats["levels"]}, ensure_ascii=False, indent=1))
sys.exit(0)
