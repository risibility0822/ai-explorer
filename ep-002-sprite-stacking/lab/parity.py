"""比對：同一份原版 views_to_slices.py，在 CPython（沙盒）和 Pyodide（headless Chromium，讀者的瀏覽器）裡跑，輸出的切片圖逐像素相同嗎？
在沙盒裡跑（/work 為根目錄，需要 site/ 已放好 vendor 與 lab）：python3 lab/parity.py
"""
import base64, functools, http.server, io, json, subprocess, sys, threading, time
from pathlib import Path
from PIL import Image
import numpy as np
from playwright.sync_api import sync_playwright

SITE = Path("/work/site")
SCRIPT = "/work/src/sprite-stacking/skills/sprite-stacking/scripts/views_to_slices.py"
JOBS = [
    {"name": "car", "sheet": "samples/car.png", "args": ["--slices", "12"]},
    {"name": "lighthouse", "sheet": "samples/lighthouse.png", "args": ["--slices", "30", "--round"]},
    {"name": "car-default", "sheet": "samples/car.png", "args": []},
    {"name": "car-drift", "sheet": "samples/car-drift.png", "args": ["--slices", "12"]},
    {"name": "car-big", "sheet": "samples/car-x4.png", "args": []},
]
REPS = 3   # 計時各跑 3 次取中位數
class H(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".mjs": "text/javascript", ".wasm": "application/wasm"}
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 8766), functools.partial(H, directory=str(SITE)))
threading.Thread(target=srv.serve_forever, daemon=True).start()

res = {"date": time.strftime("%Y-%m-%d"), "script_sha": subprocess.run(["git", "-C", "/work/src/sprite-stacking", "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip(), "jobs": []}
native = {}
for j in JOBS:
    out = f"/tmp/{j['name']}.png"; ts = []
    for _ in range(REPS):
        t = time.perf_counter()
        p = subprocess.run([sys.executable, SCRIPT, str(SITE / "lab" / j["sheet"]), out, *j["args"]], check=True, capture_output=True, text=True)
        ts.append(round((time.perf_counter() - t) * 1000))
    native[j["name"]] = (np.array(Image.open(out).convert("RGBA")), sorted(ts)[REPS // 2], p.stdout.strip())

with sync_playwright() as pw:
    b = pw.chromium.launch(args=["--disable-dev-shm-usage", "--disable-gpu"])
    pg = b.new_page(); pg.on("console", lambda m: print("console:", m.text))
    pg.goto("http://127.0.0.1:8766/lab/parity.html?jobs=" + json.dumps(JOBS))
    pg.wait_for_function("window.__done", timeout=600_000, polling=500)
    web = pg.evaluate("window.__done"); res["ua"] = pg.evaluate("navigator.userAgent"); b.close()
if "error" in web: print(web); sys.exit(1)
res["pyodide_load_ms"] = web["loadMs"]
for w in web["jobs"]:
    a = np.array(Image.open(io.BytesIO(base64.b64decode(w["b64"]))).convert("RGBA")); n, nms, nout = native[w["name"]]
    same = a.shape == n.shape and bool((a == n).all())
    res["jobs"].append({"name": w["name"], "shape": list(a.shape), "identical": same, "diff_px": None if a.shape != n.shape else int((a != n).any(-1).sum()), "pyodide_ms_median": w["ms"], "pyodide_ms_all": w["all"], "cpython_ms_incl_startup_median": nms, "cpython_stdout": nout})
print(json.dumps(res, ensure_ascii=False, indent=1))
Path("/work/out/parity.json").write_text(json.dumps(res, ensure_ascii=False, indent=1))
