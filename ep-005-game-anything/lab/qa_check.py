"""互動測試：`python3 ops/bin/ai.py qa`／`live` 用 Playwright 打開本集頁面後呼叫 check(page)。

走完原型的整個流程：
1. 打開頁面：空狀態告訴使用者先顧店；主線的圖（學習曲線、看得到什麼）與實測紀錄的對答案表有畫出來。
2. 第 1 步：用按鈕顧滿 14 天（每天進 6 件、開店），出現結果「你賺了 $98（目標 $130）：輸」，逐日紀錄 14 列，分享網址存了 14 次開店。
3. 第 2 步：練 48 局、取消勾「預估來客」、按開始訓練，等考試長條出現；勝場數字跟引擎一致；同一局對照表 14 列。
4. 帶走：下載 model.json（官方格式 ga.baselines.v2、Q 表不是空的、跟頁面裡的模型完全一樣）、考試 CSV（64 列）。
5. 分享網址：把設定改掉後回到分享網址，設定和你玩的那一局要回來；整頁重新載入也一樣；不合法的動作要用白話說明。
6. 改房租難度會讓那一局重來；「換一局」換新局號。
"""
import csv
import io
import json
import re



def _text(page, sel):
    return page.locator(sel).inner_text().strip()


def _play_full_game(page):
    for _ in range(40):
        if page.locator("#mkResult").is_visible():
            return
        h = page.locator("#actH")
        if h.is_enabled():
            h.click()
        page.locator("#actO").click()
    raise AssertionError("按了 40 輪還沒結束一局")


def check(page):
    log = []
    assert page.locator("#demo").count() == 1, "找不到 Demo 區塊"
    page.evaluate("window.__qaReady")

    # 1. 空狀態與主線的圖
    assert page.locator("#demoFirst").is_visible() and "第 1 步" in _text(page, "#demoFirst") and "趕時間" in _text(page, "#demoFirst"), "空狀態要告訴使用者先從第 1 步開始，趕時間可以直接到第 2 步"
    assert "貨架是空的，先進貨" in _text(page, "#mkStock"), "空貨架要說先進貨"
    assert "先進貨（6 或 12 件）" in _text(page, "#mkLast"), "開局要有白話提示"
    assert "今天大概會來幾位客人" in _text(page, "#mkStats"), "預估來客要有白話說明"
    assert page.locator("#exEmpty").is_visible() and page.locator("#exOut").is_hidden(), "還沒訓練時，考試區要顯示空狀態"
    assert page.locator("#dlModel").is_disabled() and page.locator("#dlCsv").is_disabled(), "沒有模型時下載按鈕要停用"
    assert page.locator("#chart1 svg").count() == 1, "圖 1（學習曲線）沒有畫出來：" + _text(page, "#chart1")
    assert page.locator("#chart2 svg .wk.b").count() == 6 and page.locator("#chart2 svg .wk.hi").count() == 2 and page.locator("#chart2 svg .wk.a").count() == 4, "圖 3（看得到什麼）應該有 6 組、每組兩條線，標題那一對用重點色"
    assert "46 → 55" in page.locator("#chart2 svg").text_content(), "圖 3 要標出 46 → 55"
    assert "亂玩" in _text(page, "#cap1") and "中位數" in _text(page, "#cap1"), "圖 2 的圖說要有結論數字"
    assert "毫秒" not in _text(page, "#cap1") and "Colima" not in _text(page, "#cap1"), "主線圖說不放環境與毫秒"
    page.locator("#run summary").click()
    assert page.locator("#parityBox tbody tr").count() >= 6, "實測紀錄的對答案表沒有畫出來：" + _text(page, "#parityBox")
    log.append("空狀態、圖 1、圖 2、對答案表都在")

    # 2. 顧滿 14 天
    seed0 = page.evaluate("__demo.seed")
    assert page.locator("#mkDay").inner_text().startswith("第 1／14 天")
    page.locator("#actH").click()
    assert page.locator("#actH").is_disabled() and "今天已進貨" in _text(page, "#noteOrd"), "進過貨後要說明為什麼不能再進"
    _play_full_game(page)
    res = _text(page, "#mkResult")
    assert re.fullmatch(r"你賺了 \$98（目標 \$130）：輸", res), f"預設局號用「每天進 6 件、開店」應該賺 $98 而輸：{res}"
    assert page.locator("#mkLog tbody tr").count() == 14, "逐日紀錄應該有 14 列"
    assert all(page.locator(f"[data-act={a}]").is_disabled() for a in "hfdpo"), "一局結束後所有動作按鈕都要停用"
    h = page.evaluate("location.hash")
    acts = re.search(r"a=([a-z]*)", h).group(1)
    assert acts.count("o") == 14 and f"s={seed0}" in h, f"分享網址要記下局號和 14 次開店：{h}"
    assert page.locator("#demoFirst").is_hidden(), "開始玩之後空狀態提示要收起來"
    assert "接著到第 2 步" in _text(page, "#mkLast"), "顧完要引導到第 2 步"
    log.append(f"顧滿 14 天：{res}；分享網址記了 {len(acts)} 個動作")

    # 3a. 預設設定（768 局、五個數字全看）：跟官方訓練程式與官方考試一致：332 種情況、41／64
    n_runs = page.evaluate("__demo.runs")
    page.locator("#trainBtn").click()
    page.wait_for_function(f"__demo.runs > {n_runs} && !__demo.busy", timeout=120_000)
    assert "記住 332 種情況" in _text(page, "#trainMsg"), "預設設定應該記住 332 種情況：" + _text(page, "#trainMsg")
    assert page.locator("#exBars .r").nth(0).locator(".v").inner_text() == "41／64", "預設設定考試應該贏 41／64（跟官方 ga arena 一樣）"
    log.append("預設 768 局、五個數字全看：332 種情況、考試 41／64（跟官方訓練程式、官方考試一致）")

    # 3a2. 同樣 768 局、只取消「預估來客」：56／64（curve.json 的 ablation，offset 0）；上一次 41／64 要留著當對照
    page.locator("#feats input[value=forecast]").uncheck()
    n_runs = page.evaluate("__demo.runs")
    page.locator("#trainBtn").click()
    page.wait_for_function(f"__demo.runs > {n_runs} && !__demo.busy", timeout=120_000)
    assert page.locator("#exBars .r.ai .v").inner_text() == "56／64", "768 局、拿掉預估來客應該贏 56／64（lab/out/curve.json）"
    assert page.locator("#exBars .r.prev .v").inner_text() == "41／64" and "五個全看、768 局" in page.locator("#exBars .r.prev").inner_text(), "要留著上一次的成績（41／64）當對照"
    assert "比上一次多贏 15 局" in _text(page, "#exSay"), "一句解讀要寫比上一次多贏 15 局：" + _text(page, "#exSay")
    assert page.locator("#exBars .r.ai .ci").count() == 1 and page.locator("#exBars .ci").count() == 1, "95% 區間只放在 AI 那一列"
    assert "41→56" in _text(page, "#abNote"), "考試區要說明 41→56 跟 46→55 的差別"
    log.append("768 局、拿掉預估來客：56／64，比上一次（五個全看 41／64）多贏 15 局")

    # 3b. 養 AI：48 局、不看預估來客
    page.locator("#selN").select_option("48")
    page.locator("#feats input[value=forecast]").uncheck()
    n_runs = page.evaluate("__demo.runs")
    page.locator("#trainBtn").click()
    page.wait_for_function(f"__demo.runs > {n_runs} && !__demo.busy", timeout=120_000)
    page.locator("#exBars .r").nth(2).wait_for()
    assert page.locator("#exBars .r:not(.prev)").count() == 3 and page.locator("#exBars .r.prev").count() == 1, "考試要有三條長條（AI、亂玩、貪心）加一條上一次"
    wins = page.evaluate("__demo.exam.q.wins")
    ai_txt = page.locator("#exBars .r").nth(0).locator(".v").inner_text()
    assert ai_txt == f"{wins}／64", f"AI 的勝場數字跟引擎不一致：{ai_txt} vs {wins}"
    msg = _text(page, "#trainMsg")
    assert re.search(r"練了 48 局、記住 \d+ 種情況、用了", msg), f"訓練完成訊息不對：{msg}"
    assert f"AI 在 64 局贏了 {wins} 局" in _text(page, "#exSay"), "一句解讀要寫出 AI 的勝場"
    assert page.locator("#cmpTable tbody tr").count() == 14, "同一局對照表要有 14 列"
    cells = page.locator("#cmpTable tbody tr").evaluate_all("rs => rs.map(r => [...r.cells].map(c => c.textContent))")
    assert all(len(r) == 3 for r in cells), "對照表一天一列、只有三欄（天、你的現金、AI 的現金）"
    assert all(r[1] != "—" and r[1] != "" for r in cells), "「你」那邊 14 天都要有資料"
    assert cells[0][2] != "—", "AI 第 1 天要有資料"
    assert page.locator("#cmpChart svg polyline").count() == 2, "要有兩條折線"
    chart_txt = page.locator("#cmpChart svg").text_content()
    mine0 = page.evaluate("__demo.G.result().profit")
    assert "賺多少" in chart_txt and f"你 ${mine0}" in chart_txt, f"圖要畫賺多少，終點標籤要跟解讀一致：{chart_txt}"
    assert page.locator("#cmpDetail tbody tr").count() == 14, "每天的進貨、定價、賣出、丟掉要收在 details 裡（14 列）"
    ai_final = [r for r in cells if r[2] != "—"][-1][2]
    mine = page.evaluate("__demo.G.result().profit")
    ai_profit = page.evaluate("(() => GAEngine.playPolicy(__demo.model, 'qLearning', __demo.seed, {split:'showcase', difficulty:3}).profit)()")
    assert ai_final == f"${180 + ai_profit}" or ai_final == f"−${abs(180 + ai_profit)}", f"對照表最後一天 AI 的現金 {ai_final} 跟引擎算的不同（賺 {ai_profit}）"
    assert f"你賺 ${mine}" in _text(page, "#cmpMsg") or f"你賺 −${abs(mine)}" in _text(page, "#cmpMsg"), "對照說明要寫出你這一局賺多少"
    log.append(f"訓練 48 局（不看預估來客）：AI 贏 {wins}／64；同一局你賺 ${mine}、AI 賺 ${ai_profit}；對照表 14 列")

    assert page.evaluate("document.getElementById('exSay').compareDocumentPosition(document.querySelector('.tk')) & 4 && document.querySelector('.tk').compareDocumentPosition(document.getElementById('cmpBox')) & 4"), "帶走區要在一句解讀正下方、對照表之前"

    # 4. 帶走
    with page.expect_download() as dl:
        page.locator("#dlModel").click()
    assert dl.value.suggested_filename == "model.json"
    raw = open(dl.value.path(), encoding="utf-8").read()
    m = json.loads(raw)
    assert m["format"] == "ga.baselines.v2", f"model.json 格式不對：{m.get('format')}"
    assert len(m["qLearning"]["states"]) > 0 and len(m["greedy"]["states"]) > 0, "Q 表不應該是空的"
    assert [f["field"] for f in m["features"]] == ["aged", "fresh", "price", "day"], f"取消勾選的欄位不該在模型裡：{m['features']}"
    assert m["training"]["n"] == 48 and m["training"]["difficulty"] == 3
    assert raw == page.evaluate("JSON.stringify(__demo.model)"), "下載的 model.json 應該跟頁面裡的模型完全一樣"
    log.append(f"model.json：{m['format']}，{len(m['qLearning']['states'])} 種情況，{len(raw)//1024} KB")
    with page.expect_download() as dl2:
        page.locator("#dlCsv").click()
    rows = list(csv.reader(io.StringIO(open(dl2.value.path(), encoding="utf-8").read())))
    assert rows[0][:4] == ["seed", "ai_profit", "ai_result", "ai_expired"], rows[0]
    assert len(rows) == 65, f"CSV 應該有表頭加 64 列資料：{len(rows)}"
    assert sum(1 for r in rows[1:] if r[2] == "win") == wins, "CSV 裡 AI 贏的列數要等於勝場數"
    assert len({r[0] for r in rows[1:]}) == 64 and all(r[0].isdigit() for r in rows[1:]), "64 局的種子都要不一樣"
    log.append(f"考試 CSV：64 列，AI 贏 {wins} 列")

    # 5. 分享網址
    url = page.url
    saved = page.evaluate("location.hash")
    assert "n=48" in saved and "f=aged.fresh.price.day" in saved, f"分享網址要記下設定：{saved}"
    page.locator("#selN").select_option("1536")
    page.locator("#feats input[value=forecast]").check()
    assert page.locator("#exEmpty").is_visible(), "設定改了，舊成績要作廢"
    page.goto(url)   # 只差 #hash：同一頁，靠 hashchange 還原
    page.wait_for_function(f"__demo.acts === '{acts}'", timeout=10_000)
    assert page.locator("#selN").input_value() == "48", "網址應該把練幾局還原成 48"
    assert page.locator("#feats input[value=forecast]").is_checked() is False, "網址應該把「預估來客」還原成沒勾"
    assert page.locator("#feats input[value=day]").is_checked()
    assert _text(page, "#mkResult") == res, "網址應該重現你玩的那一局"
    page.reload()
    page.evaluate("window.__qaReady")
    assert page.locator("#selN").input_value() == "48" and not page.locator("#feats input[value=forecast]").is_checked(), "整頁重新載入後設定也要回來"
    assert _text(page, "#mkResult") == res and page.evaluate("__demo.seed") == seed0, "整頁重新載入後那一局也要回來"
    log.append(f"分享網址：設定（48 局、不看預估來客）與那一局（{res}）還原成功")
    page.goto(page.url.split("#")[0] + "#s=5&a=ff")
    page.wait_for_function("__demo.seed === 5", timeout=10_000)
    assert "不是合法動作" in _text(page, "#mkLast"), "不合法的動作要說明白，不能卡住"
    log.append("不合法的網址動作：" + _text(page, "#mkLast")[:30])

    # 6. 難度與換一局
    page.locator("#selD").select_option("5")
    assert page.evaluate("__demo.acts") == "" and page.evaluate("__demo.G.task.rent") == 41, "房租難度改了，這一局要用新房租重來"
    assert "$41" in _text(page, "#mkRent")
    page.locator("#mkNew").click()
    assert page.evaluate("__demo.seed") != 5 and page.locator("#mkResult").is_hidden(), "換一局要換新局號、從第 1 天開始"
    assert page.locator("#mkDay").inner_text().startswith("第 1／14 天")
    log.append("改難度 5（房租 $41）重來；換一局換了新局號")
    return log
