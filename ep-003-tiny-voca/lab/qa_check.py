"""互動測試：`python3 ops/bin/ai.py qa`／`live` 用 Playwright 打開本集頁面後呼叫 check(page)。

走完念稿台的整個流程：
1. 模型（8 MB）載入後，預設範例（咖啡機開箱）可以生成。
2. 「滿是專有名詞的科技新聞」：紅字要列出 qwen、saoirse、nazeem；幫 saoirse 填改念法後生成，
   下載 WAV（24 kHz 單聲道、長度跟畫面上的秒數一致）、SRT（字幕照講稿原本的 Saoirse）、VTT。
3. 自己的講稿（不是範例）：含數字的句子，字幕照原文顯示 9 am（聲音念 nine）。
4. 試聽按鈕能念單一個字。
5. 非英文：要用白話說「只會英文」，不能卡住。
6. 分享連結：網址 #s= 帶講稿與改念法，重新打開要還原。
"""
import json
import struct
import urllib.parse
from pathlib import Path


def _wait_ready(page):
    page.wait_for_function("document.querySelector('#demoGo') && !document.querySelector('#demoGo').disabled", timeout=60_000)


def _generate(page):
    page.evaluate("window.__lastRun = null")
    page.locator("#demoGo").click()
    page.wait_for_function("window.__lastRun && !document.querySelector('#demoGo').disabled", timeout=180_000)
    return page.evaluate("window.__lastRun")


def _wav_info(path):
    b = Path(path).read_bytes()
    assert b[:4] == b"RIFF" and b[8:12] == b"WAVE", "下載的不是 WAV"
    ch, rate = struct.unpack("<HI", b[22:28])
    n = struct.unpack("<I", b[40:44])[0] // 2
    return ch, rate, n / rate


def check(page):
    log = []
    assert page.locator("#demo").count() == 1, "找不到 Demo 區塊"
    _wait_ready(page)
    assert "準備好了" in page.locator("#demoStatus").inner_text(), "模型載入後狀態列應該說準備好了"
    r0 = _generate(page)
    assert r0["seconds"] > 10 and r0["cues"] >= 5, f"預設範例應該念出十幾秒、好幾條字幕：{r0}"
    page.locator("#demoAudio").evaluate("a => { a.currentTime = 2.0; a.dispatchEvent(new Event('timeupdate')); }")
    cap = page.locator("#demoCap .demo-line").inner_text()
    assert " " in cap.strip() and len(cap.split()) >= 2, f"字幕條的字之間要有空格：{cap!r}"
    log.append(f"字幕條（2 秒處）：{cap}")
    with page.expect_download() as d0:
        page.locator("#dlSrt").click()
    srt0 = Path(d0.value.path()).read_text(encoding="utf-8")
    assert "$499." in srt0, f"字幕要照講稿原本的寫法顯示 $499：{srt0[:300]}"
    wave = page.evaluate("""() => { const c = document.querySelector('#demoWave'); if (c.hidden) return null;
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let ink = 0; const rows = new Set();
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0) { ink++; rows.add(Math.floor(i / 4 / c.width)); }
      return { ink, rows: rows.size, h: c.height }; }""")
    assert wave and wave["rows"] > wave["h"] * 0.5, f"生成後聲波應該畫出來（不是一條平線）：{wave}"
    log.append(f"字幕照原文顯示 $499；聲波佔 {wave['rows']}/{wave['h']} 列")
    log.append(f"預設範例：{r0['seconds']:.1f} 秒聲音，算了 {r0['compute']:.1f} 秒，{r0['cues']} 條字幕")

    page.locator("#demo [data-sample]", has_text="科技新聞").click()
    page.wait_for_function("document.querySelectorAll('#demoFixes li').length > 0", timeout=10_000)
    risky = page.locator("#demoFixes .w").all_inner_texts()
    for w in ["qwen", "saoirse", "nazeem's"]:
        assert w in risky, f"紅字應該列出 {w}：{risky}"
    page.locator("#demoFixes input[aria-label='saoirse 改念成']").fill("Sersha")
    r1 = _generate(page)
    assert "改念法" in page.locator("#demoStatus").inner_text(), "用了改念法，狀態列要說明"
    with page.expect_download() as d1:
        page.locator("#dlWav").click()
    ch, rate, secs = _wav_info(d1.value.path())
    assert ch == 1 and rate == 24000, f"WAV 應該是 24 kHz 單聲道：{ch} 聲道 {rate} Hz"
    assert abs(secs - r1["seconds"]) < 0.05, f"WAV 長度 {secs:.2f} 秒跟畫面上的 {r1['seconds']:.2f} 秒不一致"
    with page.expect_download() as d2:
        page.locator("#dlSrt").click()
    srt = Path(d2.value.path()).read_text(encoding="utf-8")
    assert srt.startswith("1\n00:00:00,") and "-->" in srt, f"SRT 格式不對：{srt[:80]}"
    assert "Saoirse" in srt and "sersha" not in srt.lower(), "字幕要用講稿原本的 Saoirse，不是改念法的拼法"
    assert srt.count("-->") == r1["cues"], "SRT 條數跟畫面上的字幕條數不一致"
    with page.expect_download() as d3:
        page.locator("#dlVtt").click()
    vtt = Path(d3.value.path()).read_text(encoding="utf-8")
    assert vtt.startswith("WEBVTT") and vtt.count("-->") == r1["cues"], "VTT 格式或條數不對"
    log.append(f"科技新聞：紅字 {len(risky)} 個（{', '.join(risky)}），改念 Saoirse→Sersha；WAV {secs:.1f} 秒 24 kHz、SRT／VTT 各 {r1['cues']} 條")

    page.locator("#demoText").fill("My own test script. The workshop starts at 9 am, and lunch is free!")
    page.wait_for_timeout(500)
    r2 = _generate(page)
    with page.expect_download() as d4:
        page.locator("#dlSrt").click()
    own = Path(d4.value.path()).read_text(encoding="utf-8")
    assert "9 am," in own and "My own test script." in own, f"自己的講稿：字幕應該照講稿原本的寫法（9 am）：{own[:200]}"
    log.append(f"自己的講稿：{r2['seconds']:.1f} 秒、{r2['cues']} 條字幕，字幕照原文顯示 9 am")

    page.locator("#demoText").fill("Our new intern Xiomara joined today.")
    page.wait_for_function("document.querySelectorAll('#demoFixes li').length > 0", timeout=10_000)
    btn = page.locator("#demoFixes button").first
    btn.click()
    page.wait_for_function("!document.querySelector('#demoFixes button').disabled", timeout=20_000)
    assert "念不出來" not in page.locator("#demoStatus").inner_text(), "試聽按鈕出錯"
    log.append("試聽按鈕：單字念得出來")

    page.locator("#demoText").fill("你好，這是一段中文。")
    page.wait_for_timeout(400)
    page.locator("#demoGo").click()
    page.wait_for_function("document.querySelector('#demoStatus').classList.contains('err')", timeout=20_000)
    msg = page.locator("#demoStatus").inner_text()
    assert "英文" in msg, f"非英文要說只會英文：{msg}"
    log.append(f"非英文：{msg}")

    data = {"t": "Hello from a shared link.", "f": {"shared": "shaird"}, "v": "F2", "s": "1.1"}
    url = page.url.split("#")[0] + "#s=" + urllib.parse.quote(json.dumps(data))
    page.goto(url)
    page.reload()
    _wait_ready(page)
    assert page.locator("#demoText").input_value() == data["t"], "分享連結沒有還原講稿"
    assert page.locator("#demoVoice").input_value() == "F2" and page.locator("#demoSpeed").input_value() == "1.1", "分享連結沒有還原聲音與語速"
    log.append("分享連結：講稿、聲音、語速都還原")
    return log
