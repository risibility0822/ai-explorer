"""互動測試：範例、拉日期、自己的資料、錯誤訊息、下載、分享連結。"""


def _stamp(page, want):
    page.wait_for_function("w => document.getElementById('pwStamp').textContent === w", arg=want)


def _day(page, v):
    page.eval_on_selector("#pwDay", "(e, v) => { e.value = v; e.dispatchEvent(new Event('input', {bubbles: true})); }", v)


def _memo(page):
    with page.expect_download() as d:
        page.click("#pwSave")
    with open(d.value.path(), encoding="utf-8") as f:
        return f.read()


def check(page):
    log = []
    page.click("[data-sample=fake]")
    _stamp(page, "再等等")
    assert page.inner_text("#pwRaw") == "換新價", "假贏家那天，只看今天應該喊換新價"
    assert "（加嚴線）2." in _memo(page)
    _day(page, 28)
    page.wait_for_function("document.getElementById('pwRaw').textContent === '再等等'")
    log.append("假贏家：當天的章是換新價、算進偷看是再等等；拉到第 28 天兩個都是再等等")

    page.click("[data-sample=real]")
    _stamp(page, "換新價")
    _day(page, 5)
    _stamp(page, "再等等")
    log.append("真的多賺：兩個章都是換新價；拉回第 5 天是再等等")

    page.click("[data-sample=readme]")
    page.wait_for_function("document.getElementById('pwConv').textContent.includes('7.1%')")
    memo = _memo(page)
    assert "11,706 users in A and 11,999 in B" in memo and "+13.7%" in memo, memo
    log.append("專案的例子：判決書裡的原版輸出跟說明一致（+13.7%、11,706／11,999）")

    page.click("#pwMine")
    assert page.is_visible("#pwEmpty") and page.is_hidden("#pwOut"), "清空後要有引導"
    assert "先填舊價" in page.inner_text("#pwSay"), "清空後不該留著範例的價格"
    size = page.viewport_size
    page.set_viewport_size({"width": 390, "height": 844})
    page.click("#pwMine"); page.fill("#pwOld", "4.99"); page.fill("#pwNew", "9.99"); page.click("#pwData")
    top = page.locator("#pwData").bounding_box()["y"]
    for ch in "500,60,500,15\n500,60,500,15":
        page.keyboard.type(ch)
        assert abs(page.locator("#pwData").bounding_box()["y"] - top) < 40, "打字時輸入框不能跳走"
        assert page.get_attribute("#pwSay", "data-kind") == "ok" or not page.is_visible("#pwOut"), "打到一半不該報錯"
    assert page.is_visible("#pwOut")
    page.click("#pwGo"); page.wait_for_timeout(200)
    assert 0 < page.locator("#pwStamp").bounding_box()["y"] < 844, "看判決要捲到判決章"
    page.set_viewport_size(size)
    if size["width"] > 900:
        assert page.is_hidden("#pwGo"), "桌機判決就在旁邊，不需要這顆按鈕"
    log.append("手機逐字輸入：輸入框不跳、打到一半不清掉結果")
    page.fill("#pwData", "date,a,b,c,d\n" + "\n".join(f"2026-12-{i:02d},500,60,500,15" for i in range(1, 21)))
    _stamp(page, "退回舊價")
    assert "12.0% → 3.0%" in page.inner_text("#pwConv")
    assert "| 購買 | 1,200 | 300 |" in _memo(page), "判決書的加總不對"
    page.check("#pwCum")
    page.fill("#pwData", "\n".join(f"{500*i},{60*i},{500*i},{15*i}" for i in range(1, 21)))
    _stamp(page, "退回舊價")
    assert "12.0% → 3.0%" in page.inner_text("#pwConv"), "累計數字換算不對"
    page.uncheck("#pwCum")
    assert page.is_visible("#pwHint"), "看起來像累計時要提醒"
    log.append("自己的資料：有標題和日期欄、累計數字都算對，像累計會提醒")

    page.fill("#pwData", "300,24,300,19\n300,400,300,20")
    page.locator("#pwData").blur()
    page.wait_for_function("document.getElementById('pwSay').dataset.kind === 'err'")
    assert page.is_hidden("#pwOut"), "資料錯時不該留著舊判決"
    page.fill("#pwData", "300,24,300")
    page.locator("#pwData").blur()
    page.wait_for_function("document.getElementById('pwSay').textContent.includes('第 1 行')")
    log.append("欄位放反、少一欄都會說哪一行錯")

    page.fill("#pwData", "1,200,60,980,50")
    page.locator("#pwData").blur()
    page.wait_for_function("document.getElementById('pwSay').textContent.includes('千分位')")
    log.append("多一個數字（像千分位逗號）會報錯，不會默默算錯")

    page.fill("#pwOld", "4.99"); page.fill("#pwNew", "6.99")
    page.fill("#pwData", "1204,61,1188,52\n1150,55")
    page.locator("#pwData").blur()
    page.wait_for_function("document.getElementById('pwSay').textContent.includes('第 2 行不完整，沒算進去')")
    assert page.is_visible("#pwOut") and page.get_attribute("#pwSay", "data-kind") == "err"
    log.append("最後一行沒打完就離開：前面的照算，紅字說哪一行沒算")

    page.fill("#pwOld", "6.99"); page.fill("#pwNew", "8.99"); page.fill("#pwPlan", "28"); page.select_option("#pwLook", "once")
    page.fill("#pwData", "8400,606,8400,528")
    _stamp(page, "換新價")
    log.append("只看一次時用原本的 1.96，差一點點過線也照原版判")

    page.set_input_files("#pwFile", {"name": "mine.csv", "mimeType": "text/csv", "buffer": '日期,a,b,c,d\n2026-12-01,"1,204",61,"1,188",52\n2026-12-02,1150,55,1172,57\n'.encode()})
    page.wait_for_function("document.getElementById('pwSay').textContent.includes('讀到 2 天')")
    page.evaluate("window.__c = ''; Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {writeText: async (t) => { window.__c = t; }}})")
    page.click("#pwCopy"); page.wait_for_function("window.__c.includes('| 人數 | 2,354 | 2,360 |')")
    gap = page.inner_text("#pwGap")
    page.click("#pwLink"); page.wait_for_function("window.__c.includes('#t=')")
    link = page.evaluate("window.__c.split('#')[1]")
    page.click("[data-sample=fake]")
    page.evaluate("h => { location.hash = h; }", link)
    page.wait_for_function("g => document.getElementById('pwGap').textContent === g", arg=gap)
    log.append("上傳 CSV、複製判決書、複製分享連結再打開，數字都一樣")

    page.evaluate("location.hash = '#t=6.99_8.99_15_10_once_2~3000.240.3000.260-3000.240.3000.260'")
    page.wait_for_function("document.getElementById('pwAbout').textContent.includes('分享')")
    assert page.locator("#pwLook").input_value() == "once" and "第 10 天" in page.inner_text("#pwWhy")
    page.evaluate("history.replaceState(null, '', location.pathname)")
    page.click("[data-sample=fake]")
    _stamp(page, "再等等")
    log.append("分享連結能還原；說好最後才看，時間沒到就不判")
    return log
