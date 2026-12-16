#!/usr/bin/env python3
"""Compile every webserver Sigma rule of ThreatDefence/agentic-attack-detections into JSON for engine.js.

Run inside the sandbox from /work:  python3 lab/compile_rules.py [src/aad]
Parses with pySigma exactly like upstream tests/sigma/run_tests.py, then serialises the condition tree.
Outputs lab/out/rules.json, lab/out/indicators.json, lab/out/compile-report.json (pulled back to data/ by the host).
"""
import csv
import datetime
import json
import re
import subprocess
import sys
from collections import Counter
from pathlib import Path

import yaml
from sigma import conditions as C
from sigma import types as T
from sigma.rule import SigmaRule

SRC = Path(sys.argv[1] if len(sys.argv) > 1 else "src/aad").resolve()
OUT = Path(__file__).resolve().parent / "out"
KEEP_IOC = ("user_agent", "uri_string", "ipv4")
MIN_URI = 6


def rule_folders():
    fw = sorted(SRC.glob("frameworks/*/sigma"))
    return [("framework", d) for d in fw] + [("behavior", SRC / "behaviors/sigma"), ("general", SRC / "general/sigma")]


def detection_docs(path):
    """Yield the non-correlation YAML docs in a file."""
    for doc in yaml.safe_load_all(path.read_text(encoding="utf-8")):
        if doc and "correlation" not in doc:
            yield doc


def all_rules():
    """Every non-correlation Sigma rule (retired excluded): (group, framework, repo-relative path, doc)."""
    for group, d in rule_folders():
        fw = d.parent.name if group == "framework" else None
        for p in sorted(d.rglob("*.yml")):
            for doc in detection_docs(p):
                yield group, fw, p.relative_to(SRC).as_posix(), doc


def js_escape(s):
    return re.sub(r"[\\^$.*+?()\[\]{}|/]", lambda m: "\\" + m.group(0), s)


def string_source(value):
    parts = []
    for part in value.s:
        if isinstance(part, str):
            parts.append(js_escape(part))
        elif part == T.SpecialChars.WILDCARD_MULTI:
            parts.append(".*")
        elif part == T.SpecialChars.WILDCARD_SINGLE:
            parts.append(".")
        else:
            raise NotImplementedError(f"string part {part!r}")
    return "^(?:" + "".join(parts) + ")$"


# Python-only regex syntax that JS rejects or reads differently.
PY_ONLY = [(r"\(\?[aiLmsux]+[:)]", "inline flags"), (r"\\[AZz]", "\\A/\\Z anchor"), (r"\(\?P[<=]", "named group (?P"),
           (r"[*+?}]\+", "possessive quantifier"), (r"\(\?>", "atomic group"), (r"\\h|\\H", "\\h")]


def matcher(value, problems):
    if isinstance(value, T.SigmaExpansion):
        return [m for v in value.values for m in matcher(v, problems)]
    if isinstance(value, T.SigmaNull):
        return [{"null": True}]
    if isinstance(value, T.SigmaString):
        return [{"re": string_source(value), "i": not isinstance(value, T.SigmaCasedString)}]
    if isinstance(value, T.SigmaNumber):
        return [{"num": float(value.number) if isinstance(value.number, float) else int(value.number)}]
    if isinstance(value, T.SigmaBool):
        return [{"bool": bool(value.boolean)}]
    if isinstance(value, T.SigmaRegularExpression):
        src = str(value.regexp)
        bad = [why for pat, why in PY_ONLY if re.search(pat, src)]
        if bad:
            problems.append(f"python-only regex syntax ({', '.join(bad)}): {src}")
        flags = "".join({"IGNORECASE": "i", "MULTILINE": "m", "DOTALL": "s"}[f.name] for f in value.flags)
        return [{"rx": src, "flags": flags}]
    if isinstance(value, T.SigmaCIDRExpression):
        return [{"cidr": str(value.cidr)}]
    raise NotImplementedError(f"value type {type(value).__name__}")


def node(n, fields, problems):
    if isinstance(n, C.ConditionAND):
        return {"and": [node(a, fields, problems) for a in n.args]}
    if isinstance(n, C.ConditionOR):
        return {"or": [node(a, fields, problems) for a in n.args]}
    if isinstance(n, C.ConditionNOT):
        return {"not": node(n.args[0], fields, problems)}
    if isinstance(n, C.ConditionFieldEqualsValueExpression):
        fields.add(n.field)
        return {"f": n.field, "v": matcher(n.value, problems)}
    raise NotImplementedError(f"condition type {type(n).__name__}")


def regex_sources(tree, out):
    """Collect (source, flags) of every matcher so the sandbox can check them with node."""
    if isinstance(tree, dict):
        for k in ("and", "or"):
            for a in tree.get(k, []):
                regex_sources(a, out)
        if "not" in tree:
            regex_sources(tree["not"], out)
        for m in tree.get("v", []):
            if "re" in m:
                out.append((m["re"], "s" + ("i" if m["i"] else "")))
            elif "rx" in m:
                out.append((m["rx"], m["flags"]))
    return out


def node_check(pairs):
    """Run each (source, flags) through node's RegExp; return the failing ones."""
    code = ("const p=JSON.parse(require('fs').readFileSync(0,'utf8'));const bad=[];"
            "for(const [s,f] of p){try{new RegExp(s,f)}catch(e){bad.push([s,f,String(e)])}}console.log(JSON.stringify(bad))")
    r = subprocess.run(["node", "-e", code], input=json.dumps(pairs), capture_output=True, text=True, check=True)
    return json.loads(r.stdout)


def git(*a):
    return subprocess.run(["git", "-C", str(SRC), *a], capture_output=True, text=True, check=True).stdout.strip()


def compile_rules():
    rules, report_rules, field_count, proxy = [], {}, Counter(), 0
    for group, fw, file, doc in all_rules():
        cat = (doc.get("logsource") or {}).get("category")
        if cat == "proxy":
            proxy += 1
        if cat != "webserver":
            continue
        problems, fields = [], set()
        rule = SigmaRule.from_dict(doc)
        tree = [node(c.parsed, fields, problems) for c in rule.detection.parsed_condition]
        refs = doc.get("references") or []
        desc = " ".join(str(doc.get("description") or "").split())
        r = {"id": str(doc["id"]), "title": doc["title"], "file": file, "group": group, "framework": fw,
             "level": doc.get("level"), "description": desc[:240], "reference": next((u for u in refs if str(u).startswith("http")), None),
             "fields": sorted(fields), "tree": tree}
        # node RegExp check on every compiled source
        pairs = []
        for t in tree:
            regex_sources(t, pairs)
        for s, f, err in node_check(pairs):
            problems.append(f"node RegExp failed ({f}): {s}: {err}")
        if problems:
            r["jsUnsupported"] = True
        rules.append(r)
        for f in fields:
            field_count[f] += 1
        report_rules[r["id"]] = {"file": file, "problems": problems, "regexCount": len(pairs)}
    return rules, report_rules, field_count, proxy


def load_indicators():
    rows = list(csv.DictReader((SRC / "iocs/indicators.csv").open(encoding="utf-8", newline="")))
    items, dropped = [], 0
    for r in rows:
        if r["type"] not in KEEP_IOC:
            continue
        if r["type"] == "uri_string" and len(r["value"]) < MIN_URI:
            dropped += 1
            continue
        items.append({"type": r["type"], "value": r["value"], "confidence": r["confidence"], "context": r["context"][:200],
                      "framework": r["framework"], "source": r["source"], "source_url": r["source_url"], "reported": r["reported"]})
    return rows, items, dropped


def query_convention(rules):
    """How upstream fixtures write cs-uri-query / cs-referer, counted over the fixtures of webserver rules."""
    stems = {Path(r["file"]).stem for r in rules}
    q, ref = Counter(), Counter()
    for f in sorted((SRC / "tests/sigma/fixtures").glob("*.jsonl")):
        if f.stem not in stems:
            continue
        for line in f.read_text(encoding="utf-8").splitlines():
            ev = json.loads(line)["event"] if line.strip() else {}
            if "cs-uri-query" in ev:
                v = ev["cs-uri-query"]
                q["empty string" if v == "" else "dash" if v == "-" else "leading ?" if v.startswith("?") else "plain, no leading ?"] += 1
            if "cs-referer" in ev:
                ref["empty string" if ev["cs-referer"] == "" else "non-empty"] += 1
    return {"csUriQueryFixtureValues": dict(q), "csRefererFixtureValues": dict(ref),
            "rule": "cs-uri-query has NO leading '?'. A request without a query is '' (empty string). W3C-style '-' appears in a few fixtures and means the same; "
                    "no compiled rule matches either, so the parser emits ''. cs-uri-stem is the path before the first '?'; c-uri is path+query as logged. "
                    "cs-referer and cs-user-agent keep the nginx '-' as logged (fixtures write an empty header as '')."}


def main():
    commit, date = git("rev-parse", "HEAD"), git("log", "-1", "--format=%cI")
    now = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")
    rules, report_rules, field_count, proxy = compile_rules()
    unsupported = sum(1 for r in rules if r.get("jsUnsupported"))
    counts = {"webserver": len(rules), "compiled": len(rules) - unsupported, "jsUnsupported": unsupported, "proxyExcluded": proxy}
    OUT.mkdir(exist_ok=True)
    (OUT / "rules.json").write_text(json.dumps({"source": "ThreatDefence/agentic-attack-detections", "license": "MIT", "commit": commit,
                                                "commitDate": date, "generatedAt": now, "counts": counts, "rules": rules},
                                               ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    rows, items, dropped = load_indicators()
    ic = Counter(i["type"] for i in items)
    (OUT / "indicators.json").write_text(json.dumps({"commit": commit, "counts": {**ic, "total": len(items), "totalCsvRows": len(rows),
                                                     "droppedShortUriString": dropped}, "items": items}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    report = {"counts": counts, "convention": query_convention(rules), "fieldsAcrossWebserverRules": dict(sorted(field_count.items(), key=lambda kv: (-kv[1], kv[0]))),
              "problemRules": {k: v for k, v in report_rules.items() if v["problems"]}, "rules": report_rules,
              "indicators": {"csvRows": len(rows), "kept": dict(ic), "keptTotal": len(items), "droppedShortUriString": dropped,
                             "minUriStringLength": MIN_URI}}
    (OUT / "compile-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps({"counts": counts, "indicators": report["indicators"], "fields": report["fieldsAcrossWebserverRules"]}, ensure_ascii=False, indent=1))
    print("problem rules:", len(report["problemRules"]))


if __name__ == "__main__":
    main()
