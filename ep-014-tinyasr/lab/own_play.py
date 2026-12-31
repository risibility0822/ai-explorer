"""親手玩：自己的錄音，桌機與手機各走完一次。用法：own_play.py <網址> <輸出資料夾>

錄音是 macOS 內建語音合成的，第一次會自動做好：say -v Meijia 念稿 → afconvert 轉 m4a。"""
import subprocess, sys, time, wave
from pathlib import Path
from playwright.sync_api import sync_playwright
url, out = sys.argv[1], Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
own = out / "own"; own.mkdir(exist_ok=True)
TEXT = {"own": "大家好，歡迎收聽這一集的獨立開發日記。上個禮拜我把訂閱頁重新改版，結果轉換率從百分之三掉到百分之二。後來發現是按鈕顏色跟背景太接近，手機上根本看不清楚。這個禮拜我會改回來，再觀察七天。",
        "code": "我用 FastAPI 寫後端，部署到 Azure，前端是 React。昨天 API 回傳五百錯誤，查了三個小時才發現是環境變數沒設定。"}
for k, t in TEXT.items():
    if not (own / f"{k}.m4a").exists():
        subprocess.run(["say", "-v", "Meijia", "-o", str(own / f"{k}.aiff"), t], check=True)
        subprocess.run(["afconvert", "-f", "m4af", "-d", "aac", str(own / f"{k}.aiff"), str(own / f"{k}.m4a")], check=True)
# 5 分鐘長檔：範例重複 10 次
src = wave.open(str(Path(__file__).resolve().parent.parent / "sample-clear.wav")); fr = src.readframes(src.getnframes())
w = wave.open(str(own / "long.wav"), "wb"); w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000); w.writeframes(fr * 10); w.close()

def run(pg, f):
    t = time.time(); pg.locator("#cpFile").set_input_files(str(own / f))
    pg.wait_for_function("window.__cap.state && window.__cap.state.name === %r && window.__cap.state.checked && window.__cap.state.seconds" % f, timeout=120000)
    print(f, round(time.time() - t, 1), "s |", pg.locator("#cpSay").inner_text(), "|", pg.locator("#cpCount").inner_text())
    print("   ", " / ".join(pg.evaluate("window.__cap.state.cues.map(c => c.segs.map(s => s.doubt ? '[' + s.text + '→' + s.alts.join('|') + ']' : s.text).join(''))")[:14]))

with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"])
    for name, vp, files in [("desktop", {"width": 1280, "height": 900}, ["own.m4a", "code.m4a", "long.wav"]), ("mobile", {"width": 390, "height": 844}, ["own.m4a"])]:
        c = b.new_context(viewport=vp, is_mobile=name == "mobile", has_touch=name == "mobile", accept_downloads=True); pg = c.new_page()
        errs = []; pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None); pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(url); pg.wait_for_function("window.__cap && window.__cap.state"); pg.wait_for_timeout(800)
        pg.locator("#cpNext").click(); pg.wait_for_timeout(700); print(name, "播放中", pg.evaluate("!cpAudio.paused && cpAudio.currentTime")); pg.screenshot(path=str(out / f"{name}-panel.png"))
        for f in files:
            run(pg, f)
            pg.locator("#cpCount").scroll_into_view_if_needed(); pg.screenshot(path=str(out / f"{name}-{f}.png"))
        while pg.locator("#cpNext").is_enabled():
            pg.locator("#cpNext").click(); pg.locator(".demo-panel:not([hidden]) .demo-pick").first.click()
        with pg.expect_download() as d: pg.locator("#cpSrt").click()
        print(name, d.value.suggested_filename, len(Path(d.value.path()).read_text()), pg.locator("#cpCount").inner_text())
        if name == "desktop":
            run(pg, "own.m4a"); pg.evaluate("window.__cap.state.seconds = 0"); pg.locator("#cpLang").select_option("zh-Hans"); pg.wait_for_function("window.__cap.state.checked && window.__cap.state.seconds > 0"); print("換簡體", pg.locator("#cpCount").inner_text(), " / ".join(pg.locator("#cpList .demo-line").all_inner_texts()))
            pg.locator("#cpRec").click(); pg.wait_for_timeout(2500); pg.locator("#cpRec").click(); pg.wait_for_timeout(5000); print("錄音：", pg.locator("#cpSay").inner_text(), pg.locator("#cpRec").inner_text())
        print(name, "errors", errs); c.close()
    b.close()
