#!/usr/bin/env python3
"""大檔壓力測試：把範例日誌重複到約 50 MB，在真的 Chromium 裡丟進「日誌健檢」，量掃完要多久、主執行緒最長卡多久。

只開本集自己的頁面（本機伺服器），不碰第三方程式，所以直接在主機用 repo 的 .venv 跑：
    .venv/bin/python ep-004-agentic-attacks/lab/bench_large.py [目標MB，預設 50]
輸出 lab/out/bench.json。時間會因機器而不同；這台是 Apple M2。
"""
import functools
import http.server
import json
import platform
import sys
import tempfile
import threading
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

EP = Path(__file__).resolve().parent.parent
ROOT = EP.parent
target = int(float(sys.argv[1]) * 1024 * 1024) if len(sys.argv) > 1 else 50 * 1024 * 1024

sample = (EP / "samples" / "sample-access.log").read_text(encoding="utf-8")
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


handler = functools.partial(Quiet, directory=str(ROOT))
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()

with tempfile.TemporaryDirectory() as d:
    big = Path(d) / "big-access.log"
    size = lines = 0
    with big.open("w", encoding="utf-8") as f:
        while size < target:
            f.write(sample)
            size += len(sample.encode())
            lines += sample.count("\n")
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page()
        pg.goto(f"http://127.0.0.1:{srv.server_address[1]}/ep-004-agentic-attacks/index.html")
        pg.evaluate("window.__qaReady")
        pg.evaluate("window.__lt=0;new PerformanceObserver(l=>{for(const e of l.getEntries())window.__lt=Math.max(window.__lt,e.duration)}).observe({entryTypes:['longtask']})")
        t = time.time()
        pg.locator("#demoFile").set_input_files(str(big))
        pg.wait_for_function("window.__demo.runs>0&&!window.__demo.busy", timeout=600_000)
        secs = time.time() - t
        res = pg.evaluate("({lines:__demo.result.lines,flagged:__demo.result.flagged,hits:__demo.result.total,truncated:__demo.result.truncated,checked:__demo.result.checked})")
        longest = pg.evaluate("window.__lt")
        version = b.version
        b.close()

out = {"fileBytes": size, "fileMB": round(size / 1048576, 1), "linesWritten": lines, "scanSeconds": round(secs, 1), "longestMainThreadTaskMs": round(longest),
       "result": res, "chromium": version, "machine": platform.platform(), "note": "壓縮前的純文字日誌；時間含讀檔、解析、檢查與畫面。"}
(EP / "lab" / "out").mkdir(exist_ok=True)
(EP / "lab" / "out" / "bench.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
print(json.dumps(out, ensure_ascii=False, indent=1))
