#!/usr/bin/env python3
"""指標誤報測試：62 條規則和 558 筆公開指標，會不會把常見的真實流量標成攻擊？

在沙盒裡從 /work 執行：python3 lab/indicator_fp.py   → lab/out/indicator-fp.json
(a) 上游附的乾淨流量 tests/benign/events/webserver.jsonl
(b) 一份固定的常見 User-Agent 清單（瀏覽器、搜尋與 AI 爬蟲、監控、命令列與開發工具）× 常見網址
每一行用 engine.js 解析成事件，跑所有可檢查的規則與指標；同時用「修正前」的比對邏輯（node 檔裡重現）算一遍對照。
「算標出」是會進紅色數字與 nginx 片段的；「線索」只列在收合的清單裡。
"""
import json
import subprocess
import sys
import tempfile
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
SRC = ROOT / "src" / "aad"

WIN = "Windows NT 10.0; Win64; x64"
MAC = "Macintosh; Intel Mac OS X 10_15_7"
IOS = "iPhone; CPU iPhone OS 18_1 like Mac OS X"
IPAD = "iPad; CPU OS 18_1 like Mac OS X"
UAS = [
    # 瀏覽器：Chrome 143、Firefox 146、Safari 18、Edge 143 在 Windows、macOS、Android、iOS
    f"Mozilla/5.0 ({WIN}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
    f"Mozilla/5.0 ({MAC}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36",
    f"Mozilla/5.0 ({IOS}) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.0.0 Mobile/15E148 Safari/604.1",
    f"Mozilla/5.0 ({WIN}; rv:146.0) Gecko/20100101 Firefox/146.0",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0",
    "Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0",
    "Mozilla/5.0 (Android 14; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0",
    f"Mozilla/5.0 ({IOS}) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/146.0 Mobile/15E148 Safari/605.1.15",
    f"Mozilla/5.0 ({MAC}) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
    f"Mozilla/5.0 ({IOS}) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
    f"Mozilla/5.0 ({IPAD}) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
    f"Mozilla/5.0 ({WIN}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0",
    f"Mozilla/5.0 ({MAC}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0",
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36 EdgA/143.0.0.0",
    f"Mozilla/5.0 ({IOS}) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 EdgiOS/143.0.0.0 Mobile/15E148 Safari/605.1.15",
    f"Mozilla/5.0 ({WIN}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 OPR/120.0.0.0",
    "Mozilla/5.0 (Linux; Android 14; SM-S928B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/143.0.0.0 Mobile Safari/537.36",
    # 搜尋與 AI 爬蟲、社群與監控
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
    "Mozilla/5.0 (compatible; DuckDuckBot-Https/1.1; https://duckduckgo.com/duckduckbot)",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.4 Safari/605.1.15 (Applebot/0.1; +http://www.apple.com/go/applebot)",
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "Twitterbot/1.0",
    "LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)",
    "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
    "WhatsApp/2.23.20.0",
    "Mozilla/5.0 (compatible; UptimeRobot/2.0; http://www.uptimerobot.com/)",
    "Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)",
    "Mozilla/5.0 (compatible; SemrushBot/7~bl; +http://www.semrush.com/bot.html)",
    "GitHub-Hookshot/a1b2c3d",
    # 命令列與開發工具
    "curl/8.7.1",
    "Wget/1.21.4",
    "python-requests/2.32.3",
    "Go-http-client/2.0",
    "Cyberduck/9.0.3.42104 (Mac OS X/15.1) (arm64)",
    "Transmit/5.10.4",
    "PostmanRuntime/7.43.0",
    "okhttp/4.12.0",
    "axios/1.7.7",
    "node-fetch/1.0 (+https://github.com/bitinn/node-fetch)",
    "Apache-HttpClient/4.5.14 (Java/17.0.9)",
    "Lighthouse",
]
PATHS = ["/", "/auth/callback/google", "/oauth/callback", "/api/updates", "/beacon", "/wp-login.php", "/robots.txt", "/favicon.ico",
         "/.well-known/security.txt", "/sitemap.xml"]

lines = [f'192.0.2.{10 + i % 200} - - [14/Dec/2026:10:{i // 60 % 60:02d}:{i % 60:02d} +0000] "GET {p} HTTP/1.1" 200 512 "-" "{ua}"'
         for i, (ua, p) in enumerate((u, p) for u in UAS for p in PATHS)]
# 第二輪審查後新增的「留一組不動」測試：審查員點名還會被標出的 4 個網址，用同一批 User-Agent 各打一次。
# 原本兩組（乾淨流量、49×10）不改，前後才比得起來。
HELD_PATHS = ["/api/beacon", "/tasks?session_id=abc123", "/__mcp/health", "/_access/login"]
held_lines = [f'192.0.2.{10 + i % 200} - - [14/Dec/2026:11:{i // 60 % 60:02d}:{i % 60:02d} +0000] "GET {p} HTTP/1.1" 200 512 "-" "{ua}"'
              for i, (ua, p) in enumerate((u, p) for u in UAS for p in HELD_PATHS)]
benign = [json.loads(l) for l in (SRC / "tests/benign/events/webserver.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]

with tempfile.TemporaryDirectory() as d:
    job, out = Path(d) / "job.json", Path(d) / "out.json"
    job.write_text(json.dumps({"lines": lines, "benign": benign, "heldout": held_lines}), encoding="utf-8")
    subprocess.run(["node", str(HERE / "indicator_fp_node.js"), str(job), str(out)], check=True)
    res = json.loads(out.read_text(encoding="utf-8"))


def summarize(part, label, round1=False):
    rows = part["rows"]
    def n(key):
        return sum(len(r[key]) for r in rows)
    def lines_with(key):
        return sum(1 for r in rows if r[key])
    r1 = {"round1Logic": {"countedHits": n("round1Counted"), "countedLines": lines_with("round1Counted"), "distinctCountedIndicators": len({k for r in rows for k in r["round1Counted"]})}} if round1 else {}
    return {
        **r1,
        "set": label, "events": len(rows), "checkableRules": part["checkableRules"],
        "ruleHits": sum(len(r["rules"]) for r in rows), "ruleHitLines": lines_with("rules"),
        "before": {"countedHits": n("oldCounted"), "countedLines": lines_with("oldCounted"), "clueHits": n("oldClue"),
                   "distinctCountedIndicators": len({k for r in rows for k in r["oldCounted"]})},
        "after": {"countedHits": n("newCounted"), "countedLines": lines_with("newCounted"), "clueHits": n("newClue"),
                  "distinctCountedIndicators": len({k for r in rows for k in r["newCounted"]})},
    }


def remaining(part):
    """修正後還算「標出」的命中：哪個指標、中了哪些 User-Agent／網址。"""
    by = {}
    for r in part["rows"]:
        for k in r["newCounted"]:
            e = by.setdefault(k, {"indicator": k, "lines": 0, "exampleUA": r["ua"][:90], "exampleURI": r["uri"]})
            e["lines"] += 1
    return sorted(by.values(), key=lambda e: -e["lines"])


def rule_hits(part):
    c = Counter(h["title"] for r in part["rows"] for h in r["rules"])
    return [{"rule": k, "lines": v} for k, v in c.most_common()]


def top_old(part):
    c = Counter(k for r in part["rows"] for k in r["oldCounted"])
    return [{"indicator": k, "lines": v} for k, v in c.most_common(12)]


ua_part = res["ua"]
total = {"uas": len(UAS), "paths": len(PATHS), "lines": len(lines)}
result = {"uaList": UAS, "paths": PATHS, "format": res["format"], "uaByPath": total,
          "summary": [summarize(res["benign"], "上游乾淨流量"), summarize(ua_part, f"{len(UAS)} 個常見 User-Agent × {len(PATHS)} 個網址")],
          "positiveControls": res["controls"], "heldOutAfterReviewRound2": {"paths": HELD_PATHS, "lines": len(held_lines), "summary": summarize(res["heldout"], f"{len(UAS)} 個 User-Agent × {len(HELD_PATHS)} 個審查後新增的網址", round1=True),
                                       "remainingCountedAfterFix": remaining(res["heldout"])},
          "mostFrequentBeforeFix": top_old(ua_part), "remainingCountedAfterFix": remaining(ua_part),
          "remainingCountedAfterFixBenign": remaining(res["benign"]),
          "sigmaRuleHitsOnCommonTraffic": rule_hits(ua_part), "sigmaRuleHitsOnBenign": rule_hits(res["benign"])}
(ROOT / "lab" / "out").mkdir(exist_ok=True)
(ROOT / "lab" / "out" / "indicator-fp.json").write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")
print(json.dumps({k: result[k] for k in ("uaByPath", "summary", "heldOutAfterReviewRound2", "positiveControls", "mostFrequentBeforeFix", "remainingCountedAfterFix", "sigmaRuleHitsOnCommonTraffic")}, ensure_ascii=False, indent=1))
