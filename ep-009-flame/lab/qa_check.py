"""互動測試：`ai.py qa`（本機）與 `ai.py live`（線上）都會呼叫 check(page)。

走完整套流程：三段範例 → 自己做的 WAV（立體聲、單聲道、壞檔）→ 降噪 → 試聽與蒙眼聽 → 下載並檢查 MP3 位元率。
"""
import io
import math
import random
import struct
import wave

RATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
DONE = "document.querySelector('#fsCancel').hidden && !document.querySelector('#fsGo').disabled"
QUIET = """(() => { const a = __flame.result.ref[0], v = [];
  for (let i = 0; i + 1024 < a.length; i += 1024) { let s = 0; for (let j = 0; j < 1024; j++) s += a[i + j] ** 2; v.push(10 * Math.log10(s / 1024 + 1e-12)); }
  return v.sort((x, y) => x - y)[Math.floor(v.length * .05)]; })()"""


def make_wav(seconds: float, channels: int) -> bytes:
    """像說話的聲音：每 0.25 秒換一個音高的諧波，加一點底噪。"""
    sr, rng, buf = 44100, random.Random(9), io.BytesIO()
    data = bytearray()
    for i in range(int(sr * seconds)):
        t, k = i / sr, int(i / sr * 4)
        f, env = 110 + 37 * (k * 7 % 5), math.sin(math.pi * (t * 4 % 1)) ** 2
        v = sum(math.sin(2 * math.pi * f * h * t) / h for h in (1, 2, 3, 5, 8)) * 0.18 * env + rng.uniform(-0.01, 0.01)
        for c in range(channels):
            data += struct.pack("<h", int(max(-1, min(1, v * (1 if c == 0 else 0.6 + 0.3 * math.sin(t)))) * 32767))
    with wave.open(buf, "wb") as w:
        w.setnchannels(channels)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(bytes(data))
    return buf.getvalue()


def frame_rates(mp3: bytes) -> set[tuple[int, int]]:
    """逐格走完整個 MP3，回傳出現過的（位元率, 聲道數）。"""
    p, seen, n = 0, set(), 0
    while p + 4 <= len(mp3):
        assert mp3[p] == 0xFF and mp3[p + 1] & 0xFE == 0xFA, f"第 {n} 格不是 MPEG-1 Layer III"
        kbps, sr = RATES[mp3[p + 2] >> 4], (44100, 48000, 32000)[mp3[p + 2] >> 2 & 3]
        seen.add((kbps, 1 if mp3[p + 3] >> 6 == 3 else 2))
        p += 144000 * kbps // sr + (mp3[p + 2] >> 1 & 1)
        n += 1
    assert n > 50, "MP3 太短"
    return seen


def wait(page) -> None:
    page.wait_for_function(DONE, timeout=90000)


def download(page) -> tuple[str, bytes]:
    with page.expect_download() as d:
        page.click("#fsDl")
    with open(d.value.path(), "rb") as f:
        return d.value.suggested_filename, f.read()


def check(page):
    log = []
    page.evaluate("window.__qaReady")
    assert page.inner_text("#fsKbps") == "80", "人聲範例應該建議 80 kbps"
    log.append("打開頁面自動算好人聲範例：80 kbps")

    for ex, want, ch in (("orch", 128, 2), ("bed", 112, 2), ("talk", 80, 1)):
        page.click(f"[data-ex={ex}]")
        wait(page)
        assert page.inner_text("#fsKbps") == str(want), f"{ex} 應該建議 {want}，得到 {page.inner_text('#fsKbps')}"
        name, mp3 = download(page)
        assert f"{want}k.mp3" in name and frame_rates(mp3) == {(want, ch)}, f"{name} 的位元率不對：{frame_rates(mp3)}"
        log.append(f"範例 {ex}：建議 {want}，下載的 {name} 每一格都是 {want} kbps")

    peak = page.evaluate("Math.max(...__flame.result.flame.flatMap(r => r.audio.map(c => c.reduce((m, v) => Math.max(m, Math.abs(v)), 0))))")
    assert peak < 1.2, f"Chromium 解出來有爆音：峰值 {peak}"

    page.click("#fsCopy")
    page.wait_for_function("document.querySelector('#fsCopied').textContent !== ''")
    assert "lame --cbr -b 80 -q 2 -m m input.wav output.mp3" in page.inner_text("#fsCopied"), "複製的指令不對"
    log.append("複製指令：單聲道 80 kbps，並註明要用 FLAME 版的 lame")

    page.click("#fsPlay")
    page.wait_for_function("document.querySelector('#fsPlay').textContent === '停'")
    page.click("#fsTracks button[data-k=base]")
    assert page.get_attribute("#fsTracks button[data-k=base]", "aria-pressed") == "true", "切換版本沒反應"
    page.click("#fsBlind")
    assert "LAME" not in page.inner_text("#fsTracks"), "蒙眼時不該看到名字"
    page.click("#fsReveal")
    assert "甲是" in page.inner_text("#fsGuess"), "揭曉沒有說答案"
    page.click("#fsBlind")
    page.click("#fsPlay")
    log.append("播放、切換版本、蒙眼聽、揭曉都有反應")

    for ch in (1, 2):
        page.set_input_files("#fsFile", {"name": f"我的錄音{ch}.wav", "mimeType": "audio/wav", "buffer": make_wav(6, ch)})
        wait(page)
        assert page.locator("#fsOut").is_visible(), page.inner_text("#fsStatus")
        name, mp3 = download(page)
        k = int(page.inner_text("#fsKbps"))
        assert name == f"我的錄音{ch}-{k}k.mp3" and frame_rates(mp3) == {(k, ch)}, f"自己的檔案：{name} {frame_rates(mp3)}"
        log.append(f"上傳自己的 {ch} 聲道 WAV：建議 {k}，下載成功")

    page.set_input_files("#fsFile", {"name": "壞掉.mp3", "mimeType": "audio/mpeg", "buffer": b"not audio" * 50})
    wait(page)
    assert "讀不懂" in page.inner_text("#fsStatus") and not page.locator("#fsOut").is_visible(), "壞檔沒有說清楚"
    assert "讀不懂" in page.inner_text("#fsEmpty"), "結果區沒有跟著說明錯誤"
    log.append("壞檔會說明要換什麼格式")

    page.click("[data-ex=talk]")
    wait(page)
    before = page.evaluate(QUIET)
    page.check("#fsClean input[value=full]", force=True)
    wait(page)
    after = page.evaluate(QUIET)
    assert page.evaluate("__flame.result.den") == "full" and after < before - 20, f"降噪沒有把底噪壓下去：{before} → {after}"
    log.append(f"降噪後說話空檔的底噪從 {before:.0f} dB 降到 {after:.0f} dB")
    page.check("#fsClean input[value=off]", force=True)
    wait(page)
    assert page.inner_text("#fsKbps") == "80", "關掉降噪後應該回到 80"
    return log
