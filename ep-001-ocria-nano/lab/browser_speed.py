"""在沙盒的 headless Chromium 裡打開 speed.html，量 OCRia-nano 在瀏覽器裡的速度（跟讀者打開網頁一樣的執行方式）。
用法（沙盒裡，/work 為根目錄）：python3 lab/browser_speed.py "imgs=hello.png,tables/en-invoice.png&scripts=latin&layout=0" """
import http.server, json, sys, threading, functools
from playwright.sync_api import sync_playwright
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 8765), functools.partial(http.server.SimpleHTTPRequestHandler, directory="/work"))
srv.RequestHandlerClass.log_message = lambda *a: None
threading.Thread(target=srv.serve_forever, daemon=True).start()
with sync_playwright() as pw:
    b = pw.chromium.launch(args=["--disable-dev-shm-usage", "--disable-gpu"])  # 容器的 /dev/shm 只有 64 MB
    pg = b.new_page()
    pg.on("console", lambda m: print("console:", m.text))
    pg.goto(f"http://127.0.0.1:8765/lab/speed.html?{sys.argv[1] if len(sys.argv) > 1 else ''}")
    pg.wait_for_function("window.__done", timeout=900_000, polling=1000)
    res = pg.evaluate("window.__done"); res["ua"] = pg.evaluate("navigator.userAgent")
    print(json.dumps(res, ensure_ascii=False, indent=1))
    b.close()
