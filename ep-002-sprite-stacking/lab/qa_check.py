"""互動測試：`python3 ops/bin/ai.py qa`／`live` 用 Playwright 打開本集頁面後呼叫 check(page)。

走完原型的整個流程：
0. 一打開就有預先切好的小車在轉；用「自己的檔案」（上傳 lab/samples/car.png、層數 12）切一次，下載的切片圖要跟原版命令列的輸出（fig/car-slices.png）逐像素相同。
1. 「紅色小車」：等瀏覽器裡的 Python 載入、切完 → 12 層、體檢通過、轉盤有畫面、拖得動 → 下載切片圖（檢查 PNG 尺寸 168×26）與 16 角度轉盤圖、原版檢視器。
2. 「側面畫太長的車」：體檢要出現「差了 19%」的警告。
3. 「燈塔（圓的）」：30 層，圓形選項要被勾起來。
4. 上傳一張只有一個圖形的圖（不是四視圖）：要用白話說明「需要剛好 4 個」，不能卡住。
"""
import struct
from pathlib import Path


def _run_sample(page, label):
    n = page.evaluate("window.__demo.runs")
    page.locator("#demo [data-sample]", has_text=label).click()
    page.wait_for_function(f"window.__demo.runs > {n} && !window.__demo.busy", timeout=180_000)
    return page.locator("#demoStatus").inner_text()


def _png_size(path):
    b = open(path, "rb").read(24)
    assert b[:8] == b"\x89PNG\r\n\x1a\n", "下載的不是 PNG"
    return struct.unpack(">II", b[16:24])


def check(page):
    log = []
    assert page.locator("#demo").count() == 1, "找不到 Demo 區塊"
    page.wait_for_function("document.querySelector('#demoSpin').width > 240", timeout=30_000)
    log.append("打開頁面：預先切好的小車已經在轉")

    here = Path(__file__).resolve().parent
    page.evaluate("document.querySelector('#optSlices').value = '12'")   # 不觸發 change，避免重切
    page.locator("#demoFile").set_input_files(str(here / "samples" / "car.png"))
    page.wait_for_function("window.__demo.runs > 0 && !window.__demo.busy", timeout=180_000)
    with page.expect_download() as dl0:
        page.locator("#dlSlices").click()
    from PIL import Image, ImageChops
    a = Image.open(dl0.value.path()).convert("RGBA"); b = Image.open(here.parent / "fig" / "car-slices.png").convert("RGBA")
    assert a.size == b.size and ImageChops.difference(a, b).getbbox() is None, f"瀏覽器切的跟原版命令列的輸出不一樣：{a.size} vs {b.size}"
    log.append(f"自己的檔案 car.png：下載的切片圖跟原版命令列逐像素相同（{a.size[0]}×{a.size[1]}）")

    status = _run_sample(page, "紅色小車")
    assert "12 層" in status and "14×26" in status, f"小車應該切成 12 層、每層 14×26：{status}"
    checks = page.locator("#demoChecks li").all_inner_texts()
    assert len(checks) == 1 and "對得上" in checks[0], f"小車的四張圖是對齊的，體檢應該通過：{checks}"
    spin = page.locator("#demoSpin")
    assert spin.is_visible() and spin.evaluate("c => c.width") > 100, "轉盤沒有畫面"
    page.locator("#demoPlay").click()   # 先暫停，角度才不會自己變
    before = page.locator("#demoAngle").input_value()
    box = spin.bounding_box()
    page.mouse.move(box["x"] + box["width"] * 0.3, box["y"] + box["height"] / 2)
    page.mouse.down(); page.mouse.move(box["x"] + box["width"] * 0.8, box["y"] + box["height"] / 2, steps=6); page.mouse.up()
    after = page.locator("#demoAngle").input_value()
    assert before != after, f"拖轉盤沒有反應（角度 {before} → {after}）"
    log.append(f"紅色小車：{status}；拖動角度 {before}° → {after}°")

    with page.expect_download() as dl:
        page.locator("#dlSlices").click()
    w, h = _png_size(dl.value.path())
    assert (w, h) == (168, 26), f"切片圖應該是 12 層 × 14 = 168 寬、26 高，下載到 {w}×{h}"
    with page.expect_download() as dl2:
        page.locator("#dlSheet").click()
    w2, h2 = _png_size(dl2.value.path())
    assert w2 % 16 == 0 and w2 >= 16 * 26 and h2 > 26, f"16 角度轉盤圖尺寸不對：{w2}×{h2}"
    with page.expect_download() as dl3:
        page.locator("#dlViewer").click()
    html = Path(dl3.value.path()).read_text(encoding="utf-8")
    assert "<html" in html.lower() and "data:image/png;base64" in html, "原版互動檢視器應該是內嵌切片圖的單一 HTML"
    log.append(f"下載：{dl.value.suggested_filename}（{w}×{h}）、{dl2.value.suggested_filename}（{w2}×{h2}）、{dl3.value.suggested_filename}（{len(html)//1024} KB）")

    status = _run_sample(page, "側面畫太長的車")
    checks = page.locator("#demoChecks li").all_inner_texts()
    assert any("差了 19%" in c for c in checks), f"側面拉長的車，體檢應該警告比例差 19%：{checks}"
    log.append(f"側面畫太長的車：{checks[0][:40]}…")

    status = _run_sample(page, "燈塔")
    assert "30 層" in status, f"燈塔應該切成 30 層：{status}"
    assert page.locator("#optRound").is_checked(), "燈塔範例應該自動勾「圓的東西」"
    log.append(f"燈塔：{status}")

    # 不是四視圖的圖：只有一台車的疊圖
    n = page.evaluate("window.__demo.runs")
    page.locator("#demoFile").set_input_files(str(Path(__file__).resolve().parent.parent / "fig" / "car-35.png"))
    page.wait_for_function("window.__demo.error && !window.__demo.busy", timeout=60_000)
    status = page.locator("#demoStatus").inner_text()
    assert "需要剛好 4 個" in status, f"上傳不是四視圖的圖，應該用白話說明：{status}"
    assert page.evaluate("window.__demo.runs") == n
    log.append(f"錯誤的圖：{status[:40]}…")
    return log
