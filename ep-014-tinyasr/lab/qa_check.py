"""互動測試：範例 → 核對黃字 → 下載 SRT；在瀏覽器重跑範例要跟沙盒的結果一模一樣；上傳自己的檔案、壞檔案的訊息。"""
import json
import re
import struct
from pathlib import Path

EP = Path(__file__).resolve().parent.parent


def check(page):
    page.wait_for_function("window.__cap && window.__cap.state && window.__cap.state.cues.length > 0", timeout=20000)
    ref = json.loads((EP / "samples.json").read_text())["clear"]
    marks = page.locator("#cpList .demo-mark")
    n = marks.count()
    assert n >= 3, f"範例應該有黃字，只有 {n}"

    # 核對第一個：選別次聽到的字，字幕要跟著改、剩餘數量少一
    marks.first.click()
    picks = page.locator(".demo-panel:not([hidden]) .demo-pick")
    assert picks.count() == 2, "第一個黃字應該有兩種聽法可選"
    want = picks.nth(1).evaluate("b => b.lastChild.textContent")
    picks.nth(1).click()
    assert want in page.locator("#cpList .demo-line", has=page.locator(".demo-mark.done")).first.inner_text()
    assert f"剩 {n - 1} 處" in page.locator("#cpCount").inner_text()

    # 下一個：自己打字
    page.locator("#cpNext").click()
    page.locator(".demo-panel:not([hidden]) input").fill("一座")
    page.locator(".demo-panel:not([hidden]) form button").click()
    assert "一座" in page.locator("#cpList").inner_text()

    # 改整行，再下載：SRT 格式正確、內容是改過的
    page.locator(".demo-edit").nth(5).click()  # 沒有黃字的一行
    page.locator("#cpList .demo-line + form input").fill("大家現在都用電腦打字")
    page.locator("#cpList .demo-line + form button").click()
    with page.expect_download() as d:
        page.locator("#cpSrt").click()
    srt = Path(d.value.path()).read_text()
    blocks = srt.strip().split("\n\n")
    assert d.value.suggested_filename.endswith(".srt")
    assert len(blocks) == page.locator(".demo-cue").count()
    for i, b in enumerate(blocks, 1):
        a, t, txt = b.split("\n")
        assert a == str(i) and re.fullmatch(r"\d\d:\d\d:\d\d,\d{3} --> \d\d:\d\d:\d\d,\d{3}", t) and txt, b
    assert "大家現在都用電腦打字" in srt and "一座" in srt and want in srt

    # 換範例：背景有人的黃字比較多
    page.locator("[data-sample=noisy]").click()
    assert marks.count() > n

    # 真的在這個瀏覽器裡跑一次：每個字、每個黃字都要跟沙盒的存檔相同
    page.locator("[data-sample=clear]").click()
    page.locator("#cpRerun").click()
    # 還在重聽時「改」要先鎖住，免得改好的字被新結果蓋掉
    page.wait_for_function("window.__cap.state.cues.length > 0 && document.querySelectorAll('.demo-edit').length > 0", timeout=120000)
    early = page.evaluate("[window.__cap.state.checked, [...document.querySelectorAll('.demo-edit')].every(b => b.disabled)]")
    assert early[0] or early[1], "重聽期間還能改字，會被蓋掉"
    page.wait_for_function("window.__cap.state.checked === true && window.__cap.state.seconds > 0", timeout=180000)
    assert page.locator(".demo-edit").first.is_enabled()
    got = page.evaluate("window.__cap.state.words.map(w => w.text)")
    assert got == [w["text"] for w in ref["words"]], "瀏覽器跟沙盒的逐字結果不同"
    same = page.evaluate("d => JSON.stringify(window.__cap.build(window.__cap.state.words, d).map(c => c.segs.map(s => [s.text, s.doubt]))) === JSON.stringify(window.__cap.state.cues.map(c => c.segs.map(s => [s.text, s.doubt])))", ref["doubts"])
    assert same, "黃字跟沙盒的存檔不同"
    print("瀏覽器重跑", round(page.evaluate("window.__cap.state.seconds"), 1), "秒，跟沙盒相同")

    # 重聽到一半丟進壞檔案：說明原因，原本那段照樣跑完、不會鎖死
    page.evaluate("window.__cap.state.seconds = 0")
    page.locator("#cpRerun").click()
    page.locator("#cpFile").set_input_files({"name": "x.mp3", "mimeType": "audio/mpeg", "buffer": b"not audio"})
    page.wait_for_function("window.__cap.state.checked && window.__cap.state.seconds > 0 && document.getElementById('cpBar').hidden && !document.getElementById('cpLang').disabled", timeout=60000)

    # 換「字幕用字」會用同一段錄音重跑；改過字就先提醒，不會默默蓋掉
    page.locator("#cpLang").select_option("zh-Hans")
    page.wait_for_function("window.__cap.state.checked && window.__cap.state.seconds > 0 && document.getElementById('cpList').textContent.includes('一个月')", timeout=180000)
    page.locator("#cpNext").click()
    page.locator(".demo-panel:not([hidden]) .demo-pick").first.click()
    page.locator("#cpLang").select_option("zh-Hant")
    assert "改過的要重來" in page.locator("#cpDone").inner_text() and "一个月" in page.locator("#cpList").inner_text()

    # 壞檔案、安靜的檔案：說清楚怎麼辦
    f = page.locator("#cpFile")
    f.set_input_files({"name": "x.mp3", "mimeType": "audio/mpeg", "buffer": b"not audio"})
    page.wait_for_function("document.getElementById('cpSay').textContent.includes('讀不到這個檔案')", timeout=10000)
    quiet = b"RIFF" + struct.pack("<I", 36 + 64000) + b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 1, 1, 16000, 32000, 2, 16) + b"data" + struct.pack("<I", 64000) + bytes(64000)
    f.set_input_files({"name": "quiet.wav", "mimeType": "audio/wav", "buffer": quiet})
    page.wait_for_function("document.getElementById('cpSay').textContent.includes('沒聽到人說話')", timeout=60000)
    page.wait_for_function("window.__cap.state.checked", timeout=60000)
    assert page.locator("#cpCount").inner_text() == ""
    page.locator("[data-sample=clear]").click()
