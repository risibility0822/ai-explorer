"""互動測試：`ai.py qa` 和 `ai.py live` 會在真的 Chromium 裡呼叫 check(page)。整個流程走一遍，並確認過程中沒有任何網路請求。"""
import json
import pathlib

LETTER = "您好，我叫王建民，想改地址到台南市東區大學路1號。電話 0922-333-444，信箱 wang@example.net。阿明也會一起去。"


def check(page):
    log = []
    page.wait_for_function("document.querySelectorAll('#mkOut .demo-bar').length > 0", timeout=60000)
    bars = page.locator("#mkOut .demo-bar").all_inner_texts()
    assert bars == ["[PERSON_1]", "[PHONE_1]", "[EMAIL_1]", "[ADDRESS_1]", "[PERSON_2]", "[PHONE_2]"], f"範例信的代號不對：{bars}"
    log.append(f"範例信遮出 {len(bars)} 個代號")

    # 瀏覽器結果要跟沙盒（Node）存下來的一樣
    ref = json.loads((pathlib.Path(__file__).parent / "out" / "llm_reply.json").read_text("utf-8"))
    for key in ("mail", "chat", "en"):
        page.click(f"#demo [data-ex={key}]")
        page.wait_for_function("t => document.getElementById('mkOut').textContent === t", arg=ref[key]["masked"], timeout=15000)
        page.click("#mkDemoReply")
        page.wait_for_selector("#mkBack:not([hidden])")
        final = page.locator("#mkFinal").inner_text()
        for tag, value in ref[key]["tags"]:
            if tag in ref[key]["reply"]:
                assert value in final and tag not in final, f"{key}：{tag} 沒有換回 {value}"
    page.click("#demo [data-ex=chat]")
    page.wait_for_selector("#mkHintList button[data-add='林經理']")
    page.click("#mkHintList button[data-add='林經理']")
    page.wait_for_function("!document.getElementById('mkOut').textContent.includes('林經理')")
    assert page.locator("#mkDemoReply").is_visible(), "補遮之後示範回答不見了"
    log.append("群組對話漏掉的林經理有提醒，按一下就遮住")
    log.append("三個範例：瀏覽器遮的跟沙盒逐字相同，示範回答的代號都換回來")

    # 自己的資料：遮的時候和換回來的時候都不能有網路請求
    seen = []
    listen = lambda r: seen.append(r.url)
    page.on("request", listen)
    page.click("#mkClear")
    assert not page.locator("#mkDemoReply").is_visible(), "清空後還留著示範回答"
    page.fill("#mkIn", LETTER)
    page.click("#mkGo")
    page.wait_for_function("document.querySelectorAll('#mkOut .demo-bar').length >= 4")
    assert "第 3 步" in page.locator("#mkBackEmpty").inner_text(), "做完第 1 步，第 4 格還叫人先做第 1 步"
    out = page.locator("#mkOut").inner_text()
    for v in ("王建民", "0922-333-444", "wang@example.net", "台南市東區大學路1號"):
        assert v not in out, f"沒遮到 {v}"
    if "阿明" in out:
        page.fill("#mkAdd", "阿明")
        page.click("#mkAddForm button")
        page.wait_for_function("!document.getElementById('mkOut').textContent.includes('阿明')")
    # 按一下露出、再按一下遮回去
    page.click("#mkOut .demo-bar[data-off='0922-333-444']")
    page.wait_for_selector("#mkOut .demo-shown")
    assert "0922-333-444" in page.locator("#mkOut").inner_text(), "按了代號沒有露出原文"
    page.click("#mkOut .demo-shown")
    page.wait_for_selector("#mkOut .demo-bar[data-off='0922-333-444']")
    log.append("自己的信：四種個資都遮住，補遮、露出、遮回去都正常")

    # AI 抄壞代號：先列出來，按了才換
    page.fill("#mkReply", "[PERSON_1] 您好，我們會打 (phone_1) 給您。")
    page.wait_for_selector("#mkAlt:not([hidden])")
    assert "王建民" in page.locator("#mkFinal").inner_text() and "0922-333-444" not in page.locator("#mkFinal").inner_text()
    page.click("#mkFix")
    page.wait_for_function("document.getElementById('mkFinal').textContent.includes('0922-333-444')")
    with page.expect_download() as d:
        page.click("#mkSave")
    text = pathlib.Path(d.value.path()).read_text("utf-8")
    assert text == "王建民 您好，我們會打 0922-333-444 給您。", f"下載的內容不對：{text}"
    page.remove_listener("request", listen)
    leaked = [u for u in seen if not u.startswith("blob:")]
    assert not leaked, f"處理自己的資料時有網路請求：{leaked}"
    log.append("走樣的代號按了才換回來，下載內容正確；全程 0 個網路請求")

    # 空白與太長的輸入
    page.click("#mkClear")
    page.click("#mkGo")
    assert "先貼上" in page.locator("#mkStatus").inner_text()
    page.fill("#mkIn", "字" * 20001)
    page.click("#mkGo")
    assert "最多" in page.locator("#mkStatus").inner_text()
    log.append("空白和超過 2 萬字都有說明怎麼辦")

    # 大模型（15.5 MB）也載得起來
    page.click("#demo [data-ex=chat]")
    page.wait_for_selector("#mkOut .demo-bar")
    page.check("#demo input[value=large]")
    page.wait_for_function("/遮住 \\d+ 項/.test(document.getElementById('mkStatus').textContent) && !document.getElementById('mkGo').disabled", timeout=90000)
    assert "阿明" not in page.locator("#mkOut").inner_text()
    page.check("#demo input[value=nano]")
    page.click("#demo [data-ex=mail]")
    page.wait_for_function("document.querySelectorAll('#mkOut .demo-bar').length === 6")
    log.append("大模型可以切換")
    return log
