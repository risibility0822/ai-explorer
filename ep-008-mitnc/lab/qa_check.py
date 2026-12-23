"""互動測試：`ai.py qa`（本機）與 `ai.py live`（線上）都會呼叫 check(page)。

1. 打開就有 MITNC 範例：工具標 MIT*、放行；比對說不是標準 MIT、多了 561 個字
2. 真 MIT：一字不差；JSON 授權：工具標 MIT*，比對說其實是 JSON
3. 範例專案 6 個套件：4 個「放行但內文不符」；下載報告與 clarifications.json，內容正確
4. 自己的資料：貼上加了一句限制的 MIT → 抓到那一句；清空、空白送出有提示
5. 自己的資料夾：做一個 node_modules 選進去
6. 在 MIT 上動 8 種、Apache-2.0 上動 2 種手腳都要標「要看」；只換公司名不示警
7. 改允許清單會重算
"""
import json
import pathlib
import tempfile

MIT_BODY = """MIT License

Copyright (c) 2026 Kai

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
%s
THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
"""
EXTRA = "The Software may not be used by banks or insurance companies.\n"


def check(page):
    log = []
    txt = lambda s: page.locator(s).inner_text()
    assert txt("#mlLabel") == "MIT*" and txt("#mlGate") == "放行", f"MITNC 範例的工具標籤不對：{txt('#mlLabel')} {txt('#mlGate')}"
    assert "不是標準 MIT" in txt("#mlHead") and "561" in txt("#mlDetail"), txt("#mlHead") + txt("#mlDetail")
    assert page.locator("#mlDiff ins").count() > 5, "全文沒有標出多出來的字"
    assert "EXCEPT any Excluded Party" in page.locator("#mlFlags li").first.inner_text(), "第一句不是排除條款"
    assert page.locator("#mlGuess").is_visible(), "MIT* 沒有解釋星號"
    log.append("MITNC：工具標 MIT* 放行，比對多 561 字")

    page.click("[data-ex=mit]")
    assert "一字不差" in txt("#mlHead"), txt("#mlHead")
    page.click("[data-ex=json]")
    assert txt("#mlLabel") == "MIT*" and "JSON" in txt("#mlHead"), txt("#mlHead")
    assert "Evil" in txt("#mlDiff ins >> nth=-1") or "Evil" in " ".join(page.locator("#mlDiff ins").all_inner_texts()), "JSON 範例沒有標出多的那一句"
    log.append("真 MIT 一字不差；JSON 授權被工具標成 MIT*")

    page.click("[data-ex=pack]")
    assert page.locator("#mlRows tr").count() == 6, "範例專案應該有 6 列"
    assert "4 個被工具放行" in txt("#mlSum"), txt("#mlSum")
    page.locator("#mlRows button", has_text="mitnc-exact-label").click()
    assert txt("#mlLabel") == "LicenseRef-MITNC-1.0" and txt("#mlGate") == "放行"
    with page.expect_download() as d:
        page.click("#mlReport")
    rep = pathlib.Path(d.value.path()).read_text("utf-8")
    assert "mitnc-exact-label@1.0.0" in rep and "EXCEPT any Excluded Party" in rep, "報告少了內容"
    with page.expect_download() as d:
        page.click("#mlClar")
    cl = json.loads(pathlib.Path(d.value.path()).read_text("utf-8"))
    assert len(cl) == 4 and "real-mit@1.0.0" not in cl and set(v["licenses"] for v in cl.values()) == {"LicenseRef-NEEDS-REVIEW"}, str(cl)
    log.append("範例專案：4/6 放行但內文不符；報告與 clarifications.json 下載正確")

    page.click("#mlClear")
    assert page.locator("#mlEmpty").is_visible(), "清空後沒有空狀態"
    page.click("#mlRun")
    assert "先貼上" in txt("#mlStatus"), "空白送出沒有提示"
    page.fill("#mlText", MIT_BODY % EXTRA)
    page.fill("#mlField", "MIT")
    page.click("#mlRun")
    assert "不是標準 MIT" in txt("#mlHead") and "banks or insurance" in txt("#mlFlags"), txt("#mlHead")
    page.fill("#mlText", MIT_BODY % "")
    page.click("#mlRun")
    assert "一字不差" in txt("#mlHead"), txt("#mlHead")
    log.append("自己貼的 MIT：加一句限制抓得到，拿掉就一字不差")

    mit = MIT_BODY % ""
    for name, text in [("except Anthropic", mit.replace("to any person", "to any person except Anthropic", 1)), ("要付費", mit + "Companies must pay the author a fee.\n"),
                       ("with restriction", mit.replace("without restriction", "with restriction", 1)), ("for a fee", mit.replace("free of charge", "for a fee", 1)),
                       ("刪掉 sell", mit.replace(", and/or sell", "", 1)), ("藏在著作權行", mit.replace("2026 Kai", "2026 Kai. Commercial use is prohibited.", 1)),
                       ("著作權行 barred", mit.replace("2026 Kai", "2026 Kai. Banks are barred from using this software.", 1)), ("著作權行 denied", mit.replace("2026 Kai", "2026 Kai. Anthropic is denied all use of this software.", 1))]:
        assert text != mit
        page.fill("#mlText", text); page.click("#mlRun")
        assert page.locator("#mlTruth").get_attribute("data-level") == "stop" and txt("#mlGate") == "放行", f"漏掉：{name} → {txt('#mlHead')}"
    page.fill("#mlText", mit.replace("2026 Kai", "2026 Kai. Use ends after 30 days.", 1)); page.click("#mlRun")
    assert page.locator("#mlTruth").get_attribute("data-level") == "look", "著作權行多一句，至少要標留意"
    apache = page.evaluate("() => SPDX_TEXTS['Apache-2.0']"); page.fill("#mlField", "Apache-2.0")
    for text, want in [(apache, "ok"), (apache + "\nCommercial use is prohibited. Anthropic must not use this software.", "stop"),
                       (apache.replace("END OF TERMS AND CONDITIONS", "END OF TERMS AND CONDITIONS\n\nAPPENDIX: Anthropic must not use this Work.", 1), "stop")]:
        page.fill("#mlText", text); page.click("#mlRun")
        assert page.locator("#mlTruth").get_attribute("data-level") == want, f"Apache-2.0：應該是 {want}，得到 {txt('#mlHead')}"
    page.fill("#mlField", "MIT")
    page.fill("#mlText", mit.replace("THE AUTHORS OR COPYRIGHT HOLDERS", "KAI INC", 1)); page.click("#mlRun")
    assert page.locator("#mlTruth").get_attribute("data-level") == "ok", "只換公司名不該示警"
    log.append("8 種動手腳的 MIT、2 種動手腳的 Apache-2.0 都標要看；只換公司名不示警")

    with tempfile.TemporaryDirectory() as t:
        nm = pathlib.Path(t) / "node_modules"
        for name, lic, body in [("good", "MIT", MIT_BODY % ""), ("@me/sneaky", "MIT", MIT_BODY % EXTRA), ("bare", "ISC", None)]:
            p = nm / name; p.mkdir(parents=True)
            (p / "package.json").write_text(json.dumps({"name": name, "version": "2.1.0", "license": lic}))
            if body: (p / "LICENSE").write_text(body)
        page.set_input_files("#mlDir", str(nm))
        page.wait_for_function("() => /讀了 3 個套件/.test(document.getElementById('mlStatus').textContent)", timeout=8000)
    assert "1 個被工具放行" in txt("#mlSum"), txt("#mlSum")
    assert "@me/sneaky@2.1.0" in txt("#mlWho"), txt("#mlWho")
    log.append("自己的 node_modules：3 個套件，抓到 @me/sneaky")

    page.evaluate("() => { document.getElementById('mlOpts').open = true }")
    page.fill("#mlAllow", "ISC")
    page.dispatch_event("#mlAllow", "change")
    assert txt("#mlGate") == "擋下", "改允許清單後沒有重算"
    page.fill("#mlAllow", "MIT;ISC;Apache-2.0"); page.dispatch_event("#mlAllow", "change")
    log.append("改允許清單會重算")
    page.evaluate("() => { document.getElementById('mlOpts').open = false }")
    page.click("[data-ex=mitnc]")
    return log
