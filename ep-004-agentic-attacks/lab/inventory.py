#!/usr/bin/env python3
"""Count what the upstream repo holds. Run inside the sandbox from /work:  python3 lab/inventory.py [src/aad]
Writes lab/out/inventory.json. Rules are the non-correlation Sigma docs under frameworks/*/sigma, behaviors/sigma, general/sigma (retired/ excluded).
"""
import csv
import json
from collections import Counter
from pathlib import Path

import compile_rules as CR

SRC = CR.SRC


def main():
    by_cat, by_group, web_stems = Counter(), Counter(), set()
    for group, _fw, file, doc in CR.all_rules():
        cat = (doc.get("logsource") or {}).get("category") or "(none)"
        by_cat[cat] += 1
        by_group[group] += 1
        if cat == "webserver":
            web_stems.add(Path(file).stem)
    fixtures = sorted((SRC / "tests/sigma/fixtures").glob("*.jsonl"))
    rows = list(csv.DictReader((SRC / "iocs/indicators.csv").open(encoding="utf-8", newline="")))
    inv = {"source": "ThreatDefence/agentic-attack-detections", "commit": CR.git("rev-parse", "HEAD"), "commitDate": CR.git("log", "-1", "--format=%cI"),
           "frameworkFolders": len(list(SRC.glob("frameworks/*/"))),
           "frameworksWithSigma": len(list(SRC.glob("frameworks/*/sigma"))),
           "sigmaRules": {"total": sum(by_cat.values()), "byGroup": dict(by_group), "webserver": by_cat["webserver"], "proxy": by_cat["proxy"],
                          "byCategory": dict(by_cat.most_common())},
           "indicators": {"rows": len(rows), "byType": dict(Counter(r["type"] for r in rows).most_common())},
           "fixtures": {"total": len(fixtures), "webserverRules": sum(1 for f in fixtures if f.stem in web_stems)}}
    (CR.OUT).mkdir(exist_ok=True)
    (CR.OUT / "inventory.json").write_text(json.dumps(inv, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(inv, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
