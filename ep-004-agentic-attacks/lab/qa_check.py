"""互動測試：`python3 ops/bin/ai.py qa`／`live` 用 Playwright 打開本集頁面後呼叫 check(page)。

走完原型的整個流程：
1. 載入範例（合成日誌）→ 標出的行數 > 0、摘要的數字有畫出來；
2. 上傳「自己的」三行日誌（一行用 indicators.json 裡的 ARTEX User-Agent、兩行正常）→ 剛好標出那一行；
3. 下載 CSV：表頭＋每個命中一列（列數跟畫面上的命中數一致）；
4. nginx 封鎖片段含命中的那個 UA；
5. 貼上文字、輸入法選字中不執行；全部正常的日誌是「沒有命中」並說明沒檢查的部分；壓縮檔給白話說明。
"""
import csv
import io
import json
import re
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
EP = HERE.parent


def _done(page, n, timeout=60_000):
    page.wait_for_function(f"window.__demo.runs > {n} && !window.__demo.busy", timeout=timeout)


def _sum(page):
    return [t.strip() for t in page.locator("#demoSum dd").all_inner_texts()]


def _num(s):
    return int(re.sub(r"[^\d]", "", s.split("（")[0]) or 0)


def check(page):
    log = []
    assert page.locator("#demo").count() == 1, "找不到 Demo 區塊"
    page.evaluate("window.__qaReady")
    assert page.locator("#demoEmpty").is_visible() and "/var/log/nginx/access.log" in page.locator("#demoEmpty").inner_text(), "空狀態要告訴使用者日誌通常在哪"
    assert "不離開你的電腦" in page.locator("header").inner_text(), "標題區要寫明日誌不離開電腦"

    # 1. 範例
    n = page.evaluate("window.__demo.runs")
    page.locator("#demoSample").click()
    _done(page, n)
    s = _sum(page)
    assert len(s) == 4, f"摘要要有 4 格：{s}"
    flagged, lines, ips = _num(s[0]), _num(s[1]), _num(s[2])   # 摘要順序：標出、讀了、涉及 IP、檢查規則
    assert lines >= 300 and flagged > 0 and ips > 0, f"範例的摘要不對：{s}"
    res = page.evaluate("({fmt:__demo.result.fmt, hits:__demo.result.hits.length, skipped:__demo.result.skipped, checked:__demo.result.checked})")
    assert res["fmt"] == "combined" and res["skipped"] > 0, res
    assert page.locator("#demoHits .demo-hit").count() > 5, "範例應該列出很多命中"
    assert "缺欄位" in page.locator("#demoSkipSum").inner_text(), "沒檢查的規則要寫成『缺欄位，無法檢查』"
    log.append(f"範例：{s}，格式 {res['fmt']}，檢查 {res['checked']} 條、缺欄位 {res['skipped']} 條，命中 {res['hits']} 筆")

    # 2. 自己的日誌：一行 ARTEX UA、兩行正常
    inds = json.loads((EP / "data" / "indicators.json").read_text(encoding="utf-8"))["items"]
    ua = next(i["value"] for i in inds if i["type"] == "user_agent" and re.fullmatch(r"ARTEX-[A-Za-z]+/[\d.]+", i["value"]))
    mine = (
        '192.0.2.50 - - [14/Dec/2026:08:00:01 +0000] "GET /about HTTP/1.1" 200 1234 "-" "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15"\n'
        f'192.0.2.51 - - [14/Dec/2026:08:00:02 +0000] "GET /pricing HTTP/1.1" 200 2345 "-" "{ua}"\n'
        '192.0.2.52 - - [14/Dec/2026:08:00:03 +0000] "GET /favicon.ico HTTP/1.1" 404 153 "-" "Mozilla/5.0 (X11; Linux x86_64) Firefox/133.0"\n'
    )
    with tempfile.TemporaryDirectory() as d:
        f = Path(d) / "my-access.log"
        f.write_text(mine, encoding="utf-8")
        n = page.evaluate("window.__demo.runs")
        page.locator("#demoFile").set_input_files(str(f))
        _done(page, n)
    s = _sum(page)
    assert _num(s[1]) == 3 and _num(s[0]) == 1 and _num(s[2]) == 1, f"三行裡應該剛好標出 1 行：{s}"
    hit_line = page.evaluate("[...new Set(__demo.result.hits.map(h => h.line))]")
    assert hit_line == [2], f"標出的應該是第 2 行：{hit_line}"
    page.locator("#demoHits .demo-hit > summary").first.click()   # 每一項預設收合，點開才看得到行
    assert page.locator("#demoHits .demo-lines li").first.inner_text().startswith("#2"), "命中的那一行要列出行號 #2"
    assert ua in page.locator("#demoHits").inner_text(), "命中的列表要看得到那個 UA"
    link = page.locator("#demoHits .demo-hit a").first.get_attribute("href")
    assert link.startswith("https://github.com/ThreatDefence/agentic-attack-detections/blob/e442c326"), f"規則連結要指到釘住的 commit：{link}"
    log.append(f"自己的日誌（UA {ua}）：{s}，只標出第 2 行")

    # 3. CSV
    n_hits = page.evaluate("__demo.result.hits.length")
    with page.expect_download() as dl:
        page.locator("#dlCsv").click()
    rows = list(csv.reader(io.StringIO(Path(dl.value.path()).read_text(encoding="utf-8-sig"))))
    assert rows[0] == ["line", "time", "ip", "method", "uri", "status", "ua", "kind", "rule_id", "title", "framework", "level", "source_url"], f"CSV 表頭不對：{rows[0]}"
    assert len(rows) - 1 == n_hits and n_hits >= 1, f"CSV 應該每個命中一列：{len(rows) - 1} vs {n_hits}"
    assert all(r[0] == "2" and r[2] == "192.0.2.51" and r[6] == ua for r in rows[1:]), f"CSV 內容不對：{rows[1:3]}"
    assert {r[7] for r in rows[1:]} >= {"rule"}, "CSV 要有 kind=rule 的列"
    log.append(f"CSV {dl.value.suggested_filename}：表頭＋{len(rows) - 1} 列")

    # 4. nginx 片段
    snip = page.locator("#demoSnippet").text_content()
    pat = "~*^" + re.sub(r"[^A-Za-z0-9 _/:,=-]", lambda m: r"\." if m.group(0) == "." else ".", ua) + "$"   # 「.」寫成 \.，其他特殊字元換成 .
    assert f'"{pat}" 1;' in snip, f"nginx 片段要含命中的 UA（{pat}）：{snip}"
    assert "map $http_user_agent $aad_block" in snip and "return 403" in snip and "e442c32" in snip and "起點" in snip, f"片段的結構不對：{snip}"
    assert page.locator("#cpNginx").is_enabled(), "有 UA 命中時，複製 nginx 片段的按鈕要能按"
    log.append(f"nginx 片段含 {pat}")

    # 4b. 一般流量不能被標出來、也不能進封鎖片段：Cyberduck（含 "cyber"）、Windows Chrome 143（有一筆信心低的指標長得一樣）、一般 OAuth 回呼網址
    common = (
        '192.0.2.60 - - [14/Dec/2026:09:00:01 +0000] "GET / HTTP/1.1" 200 100 "-" "Cyberduck/9.0.3.42104 (Mac OS X/15.1) (arm64)"\n'
        '192.0.2.61 - - [14/Dec/2026:09:00:02 +0000] "GET / HTTP/1.1" 200 100 "-" "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36"\n'
        '192.0.2.62 - - [14/Dec/2026:09:00:03 +0000] "GET /auth/callback/google?code=x HTTP/1.1" 302 0 "-" "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15"\n'
    )
    n = page.evaluate("window.__demo.runs")
    page.locator("#demoText").fill(common)
    _done(page, n)
    s = _sum(page)
    assert _num(s[1]) == 3 and _num(s[0]) == 0, f"一般流量三行不應該標出任何一行：{s}"
    assert page.locator("#cpNginx").is_disabled() and '"~*' not in page.locator("#demoSnippet").text_content(), "一般流量不能產生封鎖片段"
    assert page.locator("#demoOut .demo-hit").count() == page.locator(".demo-clues .demo-hit").count(), "只有線索區可以有項目"
    log.append("Cyberduck、Windows Chrome 143、/auth/callback/google：標出 0 行、沒有封鎖片段（信心低的只進線索）")

    # 4c. Caddy JSON：標頭裡沒有 Referer 也沒關係，欄位算「有」，所以可檢查 61/62（只缺請求標頭那 1 條），不是 59
    caddy = "\n".join(json.dumps({"ts": 1797242400.0 + i, "status": 200, "request": {"client_ip": f"192.0.2.7{i}", "method": "GET", "host": "www.example.org", "uri": "/", "headers": {"User-Agent": ["Mozilla/5.0"]}}}) for i in range(2))
    n = page.evaluate("window.__demo.runs")
    page.locator("#demoText").fill(caddy)
    _done(page, n)
    s = _sum(page)
    assert page.evaluate("__demo.result.fmt") == "caddy_json" and s[3].startswith("61 / 62"), f"沒有 Referer 的 Caddy 日誌應該是 61 / 62：{s}"
    log.append(f"Caddy JSON（兩行都沒有 Referer）：{s[3].splitlines()[0]}")

    # 5a. 輸入法選字中不執行；結束後才執行
    n = page.evaluate("window.__demo.runs")
    ta = page.locator("#demoText")
    ta.evaluate("""t => { t.value = ''; t.dispatchEvent(new CompositionEvent('compositionstart'));
      t.value = '192.0.2.9 - - [14/Dec/2026:08:00:09 +0000] "GET / HTTP/1.1" 200 5 "-" "Mozilla/5.0"'; t.dispatchEvent(new InputEvent('input', {isComposing: true})); }""")
    page.wait_for_timeout(1200)
    assert page.evaluate("window.__demo.runs") == n, "輸入法選字中不應該開始檢查"
    ta.evaluate("t => t.dispatchEvent(new CompositionEvent('compositionend'))")
    _done(page, n)
    log.append("輸入法選字中不跑，選完才跑")

    # 5b. 全部正常 → 沒有命中，但要說沒檢查什麼
    v = page.locator("#demoVerdict").inner_text()
    assert v.startswith("沒有命中") and "缺" in page.locator("#demoSkipSum").inner_text() and "不代表沒被打過" in v, f"沒有命中的狀態不完整：{v}"
    assert page.locator("#dlCsv").is_disabled() and page.locator("#cpNginx").is_disabled(), "沒有命中時，帶走的按鈕要停用"
    log.append(f"沒有命中：{v[:50]}…")

    # 5c. 壓縮檔、認不得的格式
    with tempfile.TemporaryDirectory() as d:
        g = Path(d) / "access.log.gz"
        g.write_bytes(b"\x1f\x8b\x08\x00")
        page.locator("#demoFile").set_input_files(str(g))
        page.wait_for_function("window.__demo.error", timeout=10_000)
        assert "解壓縮" in page.locator("#demoStatus").inner_text(), f"壓縮檔要說明先解壓縮：{page.locator('#demoStatus').inner_text()}"
    n = page.evaluate("window.__demo.runs")
    ta.fill("hello world\nthis is not a log\n")
    page.wait_for_function("document.querySelector('#demoStatus').textContent.includes('認不得') && !window.__demo.busy", timeout=10_000)
    assert page.evaluate("window.__demo.runs") == n and page.evaluate("window.__demo.error"), "認不得的格式不應該算一次成功的檢查"
    log.append("壓縮檔與亂七八糟的文字：用白話說明，不卡住")
    return log
