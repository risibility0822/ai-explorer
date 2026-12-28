"""互動測試：`ai.py qa` 和 `ai.py live` 會在真的 Chromium 裡呼叫 check(page)。
範例 → 用自己的資料貼上 → 上傳檔案 → 逐段拿掉 → 複製／下載一份／下載 zip，並跟沙盒（Node）跑出的結果比對。"""
import io
import json
import pathlib
import zipfile

OUT = pathlib.Path(__file__).parent / "out"
LINE = "這是互動測試自己寫的文章第%d段，內容講怎麼剝花生，字數要夠長，才像一篇真正的文章，不會被當成選單或廣告。"
MINE = ("<html><head><title>剝花生筆記</title><meta charset='utf-8'></head><body><nav><a href='/'>首頁</a><a href='/x'>熱門排行</a></nav>"
        "<article><h1>剝花生筆記</h1><time datetime='2026-12-01T00:30:00Z'>12 月 1 日</time>" + "".join(f"<p>{LINE % i}<a href='https://example.org/{i}'>參考</a></p>" for i in range(1, 5))
        + "<p><img src=x onerror='window.__xss=1'>最後一段也是正文，請留意這裡藏了一段不該執行的程式。</p></article><aside>猜你喜歡：十大零食</aside></body></html>")
PASTE = """([html, text]) => { const d = new DataTransfer(); if (html) d.setData('text/html', html); d.setData('text/plain', text);
  document.getElementById('hkPaste').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })) }"""


def check(page):
    log = []
    page.evaluate("localStorage.clear()")
    page.reload(wait_until="load")
    page.wait_for_function("document.querySelectorAll('#hkBody .demo-block').length > 5", timeout=30000)
    ref = json.loads((OUT / "samples_out.json").read_text("utf-8"))["sample-ey.txt"]
    assert page.input_value("#hkTitle") == ref["title"] and page.input_value("#hkDate") == ref["date"], "行政院範例的標題或日期跟沙盒結果不同"
    shown = "".join(page.locator("#hkBody .demo-tx").all_inner_texts())
    squash = lambda s: "".join(s.split())
    assert squash(shown) == squash(ref["markdown"]), "行政院範例的正文跟沙盒（Node）結果不同"
    assert float(page.inner_text("#hkPct").split("%")[0]) > 95
    log.append("自動載入的範例跟沙盒結果逐字相同")

    status = lambda t: page.wait_for_function("t => document.getElementById('hkStatus').textContent.includes(t)", arg=t, timeout=15000)
    page.evaluate(PASTE, ["", "https://example.org/a"])
    status("這是網址")
    page.evaluate(PASTE, ["", "只有純文字"])
    status("純文字")
    log.append("只貼網址或純文字時，會說清楚要怎麼做")

    page.evaluate(PASTE, [MINE, "剝花生筆記"])
    status("現在有 1 頁")
    assert page.input_value("#hkTitle") == "剝花生筆記"
    body = page.inner_text("#hkBody")
    assert LINE % 4 in body and "猜你喜歡" not in body and "熱門排行" not in body, "自己的網頁沒有剝乾淨"
    assert page.locator("#hkUtc").is_visible(), "國際標準時間的日期沒有提醒"
    assert not page.evaluate("window.__xss"), "貼進來的網頁裡的程式被執行了"
    page.fill("#hkDate", "2026-12-02")
    page.dispatch_event("#hkDate", "change")
    log.append("貼上自己的網頁：範例被換掉、選單和推薦剝掉、藏的程式沒有執行")

    page.set_input_files("#hkFile", {"name": "a.html", "mimeType": "text/html", "buffer": MINE.replace("剝花生筆記", "第二篇：炒花生").encode()})
    status("現在有 2 頁")
    page.click("#hkList button:has-text('剝花生筆記')")
    page.locator("#hkBody .demo-block", has_text=LINE % 3).get_by_text("以下全拿掉").click()
    assert page.evaluate("document.activeElement.textContent") == "以下全拿掉", "按完按鈕後鍵盤焦點不見了"
    with page.expect_download() as d:
        page.click("#hkSaveAI")
    text = pathlib.Path(d.value.path()).read_text("utf-8")
    assert "# 剝花生筆記" in text and "# 第二篇：炒花生" in text and "日期：2026-12-02" in text
    assert text.count(LINE % 2) == 2 and text.count(LINE % 3) == 1 and "example.org" not in text, "拿掉的段落或網址還在下載檔裡"
    log.append(f"兩頁合成一份下載：{d.value.suggested_filename}，拿掉的段落和網址都不在")
    with page.expect_download() as d:
        page.click("#hkSaveNote")
    z = zipfile.ZipFile(io.BytesIO(pathlib.Path(d.value.path()).read_bytes()))
    assert z.testzip() is None and sorted(z.namelist()) == sorted(["剝花生筆記.md", "第二篇：炒花生.md"]), z.namelist()
    note = z.read("剝花生筆記.md").decode()
    assert note.startswith('---\ntitle: "剝花生筆記"\n') and "published: 2026-12-02" in note and "https://example.org/1" in note
    log.append("筆記 zip 打得開，兩個 .md 都有開頭資料和連結")
    page.reload(wait_until="load")
    page.wait_for_function("document.querySelectorAll('#hkList button').length === 2")
    page.click("#hkRestore") if page.locator("#hkRestore").is_visible() else None
    page.click("#hkClear")
    status("清空了")
    assert page.locator("#hkEmpty").is_visible() and page.locator("#hkResult").is_hidden()
    log.append("重新整理後還在，清空後回到空白狀態")

    with page.context.expect_page() as pop:  # 書籤按鈕：在同一個來源的頁面上觸發
        page.evaluate("eval(decodeURIComponent(document.getElementById('hkMark').href.slice(11)))")
    p2 = pop.value
    p2.wait_for_function("document.getElementById('hkTitle').value.includes('98%')", timeout=20000)
    p2.close()
    log.append("書籤按鈕把整頁傳到新分頁並剝好")
    page.evaluate("localStorage.clear()")
    page.reload(wait_until="load")
    page.click("#demo [data-sample=wiki]")
    page.wait_for_function("document.getElementById('hkTitle').value === '花生'", timeout=20000)
    shown = page.inner_text("#hkBody")
    assert "Arachis hypogaea" in shown and "**" not in shown and "[^" not in shown, "正文區還看得到 Markdown 記號"
    with page.expect_download() as d:
        page.click("#hkSaveAI")
    assert "**花生**" in pathlib.Path(d.value.path()).read_text("utf-8"), "下載檔應該保留 Markdown 記號"
    assert "下載好了" in page.inner_text("#hkDone"), "按鈕旁邊沒有回饋"
    page.click("#demo [data-sample=own]")
    status("現在有 2 頁")
    log.append("維基和本刊範例都能載入")
    page.evaluate("localStorage.clear()")  # 還原成讀者第一次打開的樣子
    return log
