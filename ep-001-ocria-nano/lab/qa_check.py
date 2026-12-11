"""互動測試：`python3 ops/bin/ai.py qa`／`live` 用 Playwright 打開本集頁面後呼叫 check(page)。

走完原型的整個流程，兩張範例都跑：
1. 「全是 1 的欄」：等 OCRia-nano 在瀏覽器裡讀完（第一次要下載模型）→ 檢查 9 列 × 4 欄、真的讀到「台北分店」「29,889」和 8 個「1」。
2. 「中文帳目（難）」：這張會漏讀（見頁面第三張圖）→ 要標出紅筆格 → 點紅筆格，表格上方要出現原圖放大、原圖上要有框
   → 補上一個標成「空」的格子 → 下載 CSV，檢查補上的值有寫進去；圖例要提醒表頭可能漏讀。
"""


def _run_sample(page, name):
    page.evaluate("window.__prev = window.__demo.grid")
    page.locator(f"#demo [data-sample$='{name}']").click()
    page.wait_for_function("window.__demo.grid && window.__demo.grid !== window.__prev && document.querySelector('#demoStatus').dataset.kind === 'ok'", timeout=240_000)
    return page.locator("#demoStatus").inner_text()


def _cells(page):
    return page.locator("#demoTable tr").evaluate_all("rs => rs.map(r => [...r.querySelectorAll('input')].map(i => i.value))")


def check(page):
    log = []
    assert page.locator("#demo").count() == 1, "找不到 Demo 區塊"

    status = _run_sample(page, "zh-sparse.png")
    grid = _cells(page)
    assert "讀好了" in status, f"狀態列沒有顯示完成：{status}"
    assert len(grid) == 9 and all(len(r) == 4 for r in grid), f"範例是 9 列 × 4 欄，讀出 {len(grid)} 列：{grid[:2]}"
    assert grid[1][0] == "台北分店" and grid[1][2] == "29,889", f"第一筆讀錯：{grid[1]}"
    ones = sum(1 for r in grid[1:] if r[1] == "1")
    assert ones == 8, f"「筆數」欄 8 個 1 應該全部讀到，只讀到 {ones} 個"
    page.wait_for_timeout(2500)
    assert "讀好了" in page.locator("#demoStatus").inner_text(), "讀完 2.5 秒後狀態列跳回「讀字中」"
    assert not page.locator("#demoBar").is_visible(), "讀完了進度條還在"
    assert not page.locator("#demoPeek").is_visible(), "還沒點格子，表格上方就出現空白的放大框"
    log.append(f"全是 1 的欄：{len(grid)}×4，8 個 1 都讀到；{status}")

    status = _run_sample(page, "zh-expense.png")
    flagged = page.locator("#demoTable td[data-flag]")
    assert flagged.count() >= 1, f"中文帳目會漏讀品名，應該標出紅筆格：{status}"
    flagged.first.locator("input").focus()
    assert page.locator("#demoPeek").is_visible(), "點了紅筆格，表格上方沒有出現原圖放大"
    assert page.locator("#demoMark").is_visible(), "點了紅筆格，原圖上沒有框"
    log.append(f"中文帳目：標出 {flagged.count()} 格，點格子後出現原圖放大與框；{status}")

    # 補上一個被標成「空」的格子（真的使用者會做的事），再下載
    empty = page.locator("#demoTable td.demo-f-empty input").first
    r, c = int(empty.get_attribute("data-r")), int(empty.get_attribute("data-c"))
    empty.fill("手動補上")
    with page.expect_download() as dl:
        page.locator("#demoCsv").click()
    text = open(dl.value.path(), encoding="utf-8-sig").read()
    lines = [l for l in text.splitlines() if l]
    assert lines[r].split(",")[c] == "手動補上", f"補上的格子沒有寫進 CSV（第 {r} 行第 {c} 欄）：{lines[r]}"
    assert any("表頭可能漏讀" in t for t in page.locator("#demoLegend li").all_inner_texts()), "中文帳目漏了表頭，圖例應該提醒"
    assert dl.value.suggested_filename.endswith(".csv"), dl.value.suggested_filename
    log.append(f"補上空格後下載 {dl.value.suggested_filename}（{len(lines)} 行）：{lines[r]}")
    return log
