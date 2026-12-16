#!/usr/bin/env python3
"""Build the SYNTHETIC nginx "combined" sample log from upstream fixtures + benign events + ordinary visitors.

Run inside the sandbox from /work:  python3 lab/make_sample.py [src/aad]
Writes lab/out/sample-access.log and lab/out/sample-manifest.json. Deterministic (fixed seed, fixed day 2026-12-14).
Every emitted line is parsed back with PARSE (the convention slice 2's parser must reproduce) and must round-trip.
"""
import importlib
import json
import random
import re
import sys
from collections import Counter
from pathlib import Path

from sigma.rule import SigmaRule

import compile_rules as CR

SRC, OUT = CR.SRC, CR.OUT
DAY = "14/Dec/2026"
LOGGABLE = {"cs-method", "cs-uri-stem", "cs-uri-query", "c-uri", "cs-user-agent", "c-useragent", "cs-referer", "sc-status"}
IGNORABLE = {"c-ip"}  # replaced by a documentation address
PARSE = re.compile(r'^(\S+) \S+ \S+ \[([^\]]+)\] "(\S+) (\S+) [^"]*" (\d{3}) (\S+) "([^"]*)" "([^"]*)"$')
ATTACK_IPS = [f"192.0.2.{n}" for n in range(10, 34)]
VISITOR_IPS = [f"198.51.100.{n}" for n in range(2, 90)] + [f"203.0.113.{n}" for n in range(2, 60)]


def parse(line):
    """Reference parser. cs-uri-query has NO leading '?', and is '' when the URL has no query."""
    m = PARSE.match(line)
    if not m:
        return None
    ip, ts, method, uri, status, _size, ref, ua = m.groups()
    path, _, query = uri.partition("?")
    return {"c-ip": ip, "time": ts, "cs-method": method, "c-uri": uri, "cs-uri-stem": path, "cs-uri-query": query,
            "cs-user-agent": ua, "c-useragent": ua, "cs-referer": ref, "sc-status": int(status)}


def make_line(event, ip, ts, rng):
    uri = event.get("cs-uri-stem") or event.get("c-uri") or "/"
    q = event.get("cs-uri-query")
    if q and q != "-":
        uri += "?" + q
    ua = event.get("cs-user-agent") or event.get("c-useragent") or "-"
    status = int(event.get("sc-status") or 200)
    size = 0 if status in (204, 304) else rng.randint(180, 52000)
    return f'{ip} - - [{DAY}:{ts} +0000] "{event.get("cs-method", "GET")} {uri} HTTP/1.1" {status} {size} "{event.get("cs-referer") or "-"}" "{ua}"'


def round_trips(event, line):
    """True when parsing the line gives back every value the event carries."""
    p = parse(line)
    if p is None:
        return False
    for k, v in event.items():
        if k in IGNORABLE:
            continue
        if k == "cs-uri-query" and v == "-":
            v = ""
        if k in ("cs-referer", "cs-user-agent", "c-useragent") and v == "":
            v = "-"  # nginx logs an empty header as "-"; the parser keeps the "-" as logged
        if k == "sc-status":
            if p[k] != int(v):
                return False
        elif p.get(k) != v:
            return False
    return True


def ordinary(rng, n):
    uas = ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
           "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Safari/605.1.15",
           "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
           "Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1",
           "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"]
    bots = ["Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
            "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)"]
    pages = ["/", "/about", "/blog", "/blog/hello-world", "/blog/launch-notes", "/products", "/products/42", "/products/7", "/contact", "/pricing"]
    assets = ["/css/site.css", "/js/app.3f9c1a.js", "/img/hero.webp", "/img/logo.svg", "/favicon.ico", "/fonts/inter.woff2"]
    bots_paths = ["/robots.txt", "/sitemap.xml", "/blog", "/"]
    missing = ["/old-page", "/img/missing.png", "/blog/typo-post", "/products/9999"]
    queries = ["", "", "", "page=2", "q=sigma+rules", "utm_source=newsletter", "lang=zh-TW"]
    out = []
    for _ in range(n):
        r = rng.random()
        ev = {"cs-method": "GET", "sc-status": 200, "cs-referer": rng.choice(["-", "-", "https://www.google.com/", "https://www.example.org/blog"])}
        if r < 0.40:
            ev.update({"cs-uri-stem": rng.choice(pages), "cs-uri-query": rng.choice(queries), "cs-user-agent": rng.choice(uas)})
        elif r < 0.75:
            ev.update({"cs-uri-stem": rng.choice(assets), "cs-user-agent": rng.choice(uas), "cs-referer": "https://www.example.org/", "sc-status": rng.choice([200, 200, 304])})
        elif r < 0.90:
            ev.update({"cs-uri-stem": rng.choice(bots_paths), "cs-user-agent": rng.choice(bots), "cs-referer": "-"})
        elif r < 0.95:
            ev.update({"cs-uri-stem": rng.choice(pages), "cs-method": "POST" if rng.random() < 0.3 else "GET", "cs-user-agent": rng.choice(uas), "sc-status": 302})
        else:
            ev.update({"cs-uri-stem": rng.choice(missing), "cs-user-agent": rng.choice(uas), "sc-status": 404})
        out.append(ev)
    return out


def main():
    rng = random.Random(4)
    docs = {}
    for _g, _fw, file, doc in CR.all_rules():
        if (doc.get("logsource") or {}).get("category") == "webserver":
            docs[Path(file).stem] = (file, doc)
    assert len(docs) == len({f for f, _ in docs.values()}), "rule file stems must be unique"
    sys.path.insert(0, str(SRC / "tests/sigma"))
    run_tests = importlib.import_module("run_tests")  # upstream evaluator, reused as the Python reference
    rules = {stem: (file, doc, SigmaRule.from_dict(doc)) for stem, (file, doc) in docs.items()}
    indicators = json.loads((OUT / "indicators.json").read_text(encoding="utf-8"))["items"]

    cases = []  # (event, origin, ruleStem|None)
    skipped = []
    for f in sorted((SRC / "tests/sigma/fixtures").glob("*.jsonl")):
        if f.stem not in rules:
            continue
        for n, l in enumerate(f.read_text(encoding="utf-8").splitlines(), 1):
            if not l.strip():
                continue
            c = json.loads(l)
            if c["expected"] is not True:
                continue
            cases.append((c["event"], {"kind": "fixture", "file": f"tests/sigma/fixtures/{f.name}", "line": n, "case": c["name"]}, f.stem))
    benign = [json.loads(l) for l in (SRC / "tests/benign/events/webserver.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]
    for n, e in enumerate(benign, 1):
        cases.append((e, {"kind": "benign", "file": "tests/benign/events/webserver.jsonl", "line": n}, None))
    for e in ordinary(rng, 150):
        cases.append((e, {"kind": "ordinary"}, None))

    # rule field sets from the compiled rules
    compiled = json.loads((OUT / "rules.json").read_text(encoding="utf-8"))["rules"]
    rule_fields = {Path(r["file"]).stem: set(r["fields"]) for r in compiled}

    kept = []
    for event, origin, stem in cases:
        event = dict(event)
        need = rule_fields.get(stem, set())
        if need - LOGGABLE - IGNORABLE:
            skipped.append({**origin, "reason": "rule needs fields combined format lacks: " + ",".join(sorted(need - LOGGABLE))})
            continue
        dropped = [k for k in event if k not in LOGGABLE | IGNORABLE]
        if any(k in need for k in dropped):
            skipped.append({**origin, "reason": "event field not loggable: " + ",".join(dropped)})
            continue
        for k in dropped:
            del event[k]
        if dropped:
            origin = {**origin, "droppedFields": dropped}
        kept.append((event, origin, stem))

    rng.shuffle(kept)
    times = sorted(rng.sample(range(86400), len(kept)))
    lines, manifest = [], {}
    for event, origin, stem in kept:
        ip = rng.choice(VISITOR_IPS if origin["kind"] != "fixture" else ATTACK_IPS)
        t = times[len(lines)]
        line = make_line(event, ip, f"{t // 3600:02d}:{t % 3600 // 60:02d}:{t % 60:02d}", rng)
        if not round_trips(event, line):
            skipped.append({**origin, "reason": "does not survive the combined-format round trip", "logLine": line})
            continue
        lines.append(line)
        manifest[len(lines)] = {**origin, "expectedRule": stem}

    # self-check with the upstream Python evaluator on the PARSED lines
    ref_hits, bad = {}, []
    for no, line in enumerate(lines, 1):
        ev = parse(line)
        hit = [s for s, (_f, _d, r) in rules.items() if run_tests.rule_matches(r, ev)]
        ua = ev["cs-user-agent"].lower()
        ind = [i["value"] for i in indicators if (i["type"] == "user_agent" and i["value"].lower() in ua)
               or (i["type"] == "uri_string" and i["value"] in ev["c-uri"]) or (i["type"] == "ipv4" and i["value"] == ev["c-ip"])]
        m = manifest[no]
        m["pyRuleHits"], m["pyIndicatorHits"] = hit, ind
        if m["kind"] == "fixture" and m["expectedRule"] not in hit:
            bad.append({"line": no, "problem": "own rule did not match the parsed line", **m})
        if m["kind"] != "fixture" and (hit or ind):
            bad.append({"line": no, "problem": "non-attack line matched", **m})
    OUT.mkdir(exist_ok=True)
    (OUT / "sample-access.log").write_text("\n".join(lines) + "\n", encoding="utf-8")
    kinds = Counter(m["kind"] for m in manifest.values())
    (OUT / "sample-manifest.json").write_text(json.dumps({"lines": len(lines), "byOrigin": dict(kinds), "skipped": skipped, "selfCheckProblems": bad,
                                                          "origins": manifest}, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps({"lines": len(lines), "byOrigin": dict(kinds), "skipped": len(skipped), "selfCheckProblems": len(bad)}, ensure_ascii=False))
    for s in skipped[:15]:
        print("skip", {k: s[k] for k in ("kind", "file", "line", "case", "reason") if k in s})
    for b in bad[:15]:
        print("BAD", b)


if __name__ == "__main__":
    main()
