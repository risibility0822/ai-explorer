"""互動測試：`python3 ops/bin/ai.py qa`／`live` 用 Playwright 打開本集頁面後呼叫 check(page)。

走完原型「CPU 試跑單」的整個流程：
1. 打開頁面：資料載入完成、空狀態可見、空白按「看結果」有提示。
2. 選範例 ours（本集沙盒的真輸出，選了就出結果）：ARM 路徑、4 個實體核心、模型表 5 列、27B 記憶體不夠、4B 夠、4B 的「本集沙盒」chip 數字等於 summary.json。
3. 選範例 zen3（有 SMT）：AVX2 路徑、旗標 chip、SMT 的執行緒說明、指令含 --threads 6 與「或 --threads 12」、27B 的 chip 含 issue #160 的 3.94。
4. 自己貼一段不是範例的 /proc/cpuinfo：全速路徑、推薦 27B、下載回報（含 Test CPU、--threads 2）。
5. 貼 riscv64：不支援、沒有指令；亂貼的文字會藏起結果並說明。
6. 手機寬度：帶走區在模型表前面、表格只留推薦那一列、其他收進「看其他模型」。
7. 速度比一圖（5 條長條）、圖 2、圖 3 都有畫出來；展開實測紀錄：quick.sh 原文非空、parity 顯示 N/N。
"""
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent

CPUINFO = """processor\t: 0
vendor_id\t: GenuineIntel
model name\t: Test CPU
flags\t\t: fpu sse avx2 fma f16c avx512f avx512bw avx512_vnni avx512vbmi
cpu cores\t: 2
physical id\t: 0

processor\t: 1
vendor_id\t: GenuineIntel
model name\t: Test CPU
flags\t\t: fpu sse avx2 fma f16c avx512f avx512bw avx512_vnni avx512vbmi
cpu cores\t: 2
physical id\t: 0

MemTotal:       16384000 kB
"""


def _text(page, sel):
    return page.locator(sel).inner_text().strip()


def _all_text(page, sel):
    return (page.locator(sel).text_content() or "").strip()


def _run(page, text):
    page.locator("#cpuIn").fill(text)
    page.locator("#goBtn").click()


def _example(page, key):
    page.locator(f'[data-ex="{key}"]').click()  # 點了就直接出結果
    assert page.locator("#cpuIn").input_value().strip(), f"範例 {key} 載入後輸入框是空的"
    page.locator("#result").wait_for(state="visible")


def _row(page, model):
    return page.locator(f'#modelBody tr[data-m="{model}"]')


def check(page):
    log = []
    assert page.locator("#demo").count() == 1, "找不到 Demo 區塊"
    ready = page.evaluate("window.__qaReady")
    assert ready is True, "資料沒載入成功：" + _text(page, "#inMsg")
    summary = json.loads((HERE / "out" / "summary.json").read_text("utf-8"))
    vp = page.viewport_size

    # 1. 桌機一打開就有範例結果；清空後是空狀態與空白提示
    if vp["width"] >= 900:
        assert page.locator("#result").is_visible() and "範例結果" in _text(page, "#exTag"), "桌機一打開右欄要先放本集沙盒的範例結果，並標「範例結果」"
        assert page.locator('[data-ex="ours"]').get_attribute("aria-pressed") == "true", "預載的範例按鈕要是按下狀態"
        page.locator("#cpuIn").fill("x")
        assert page.locator('[data-ex="ours"]').get_attribute("aria-pressed") == "false" and page.locator("#exTag").is_hidden(), "改動輸入框要清掉範例狀態與「範例結果」標籤"
    page.locator("#clrBtn").click()
    assert page.locator("#emptyMsg").is_visible() and page.locator("#result").is_hidden(), "清空後要顯示空狀態"
    assert "貼上 lscpu" in _text(page, "#emptyMsg") and "點一個範例" in _text(page, "#emptyMsg"), "空狀態要說貼 lscpu 或點範例"
    page.locator("#cpuIn").fill("")
    page.locator("#goBtn").click()
    assert "先貼上 lscpu 的輸出，或選一個範例" in _text(page, "#inMsg") and "先貼上" not in _text(page, "#emptyMsg"), "空白按「看結果」要有提示：" + _text(page, "#inMsg")
    assert page.locator("#result").is_hidden(), "空白時不該出現結果"
    for sel in ("#goBtn", "#clrBtn", '[data-ex="ours"]', '[data-ex="n100"]'):
        h = page.locator(sel).bounding_box()["height"]
        assert h >= 43.5, f"{sel} 高度 {h}px，控制項至少 44px"
    exb = page.locator("[data-ex]")
    assert exb.count() == 4 and all("示意" in exb.nth(i).inner_text() for i in (1, 2, 3)) and "本集沙盒" in exb.nth(0).inner_text(), "範例按鈕要有 4 個，示意的要標「示意」"
    assert page.locator("#demo .demo-why").count() == 0, "不該再有『為什麼做這個』那一框"
    log.append("資料載入、空狀態、空白提示、控制項高度都對")

    # 2. 範例 ours（ARM，真輸出）
    _example(page, "ours")
    assert "ARM" in _text(page, "#pathBig"), "ours 的路徑要寫 ARM：" + _text(page, "#pathBig")
    assert "fallback" in page.locator("#pathBox").get_attribute("data-kind"), "ours 應該是 fallback 路徑"
    assert "ARM: builds and runs" in _all_text(page, "#pathOrig"), "要附官方原文（收在「官方原文」裡）"
    assert "沒有這些 x86 指令" in _text(page, "#flagRow"), "ARM 的旗標列要說沒有 x86 指令"
    assert "你有 4 個核心" in _text(page, "#thrTxt") and "--threads 4" in _text(page, "#thrTxt"), "ours 應該顯示 4 個核心：" + _text(page, "#thrTxt")
    assert "慢了 43%" in _text(page, "#thrWarn") and page.locator("#thrWhy").is_hidden(), "沒有 SMT 只建議 --threads 4，不顯示「為什麼」"
    assert page.locator("#modelBody tr").count() == 5, "桌機的模型表應該有 5 列"
    assert page.locator(".rs-bar").count() == 0, "不該再有長條"
    for m in ("27b", "27b-2.5"):
        assert _row(page, m).get_attribute("data-fit") == "0" and "不夠" in _row(page, m).inner_text(), f"{m} 在 5.9 GB 應標記記憶體不夠"
    assert _row(page, "4b").get_attribute("data-fit") == "1" and "夠" in _row(page, "4b").inner_text(), "4b 應標記記憶體夠"
    assert _row(page, "9b").locator(".rs-cur").count() == 1 and _row(page, "9b").locator("[data-pick]").count() == 0 and "已選" not in _row(page, "9b").inner_text(), "選中的推薦列不要「已選」按鈕，只寫「目前選這個」"
    chip = _row(page, "4b").locator(".rs-chip", has_text="本集沙盒")
    assert chip.count() == 1, "4b 那列要有「本集沙盒」chip"
    want = f"{next(r['tokps'] for r in summary['rows'] if r['model'] == '4b'):g} 字/秒"
    assert want in chip.inner_text(), f"4b 的本集沙盒數字應該是 {want}：{chip.inner_text()}"
    assert "這條路還沒人量過" in _row(page, "27b-2.5").inner_text(), "沒實測的模型要寫還沒人量過"
    assert "git clone https://github.com/opensetlabs/openset-llm" in _text(page, "#cmdOut") and "get.sh" not in _text(page, "#cmdOut"), "ARM 要改用從原始碼安裝"
    assert "--threads 4" in _text(page, "#cmdOut") and "# 或 --threads" not in _text(page, "#cmdOut"), "沒有 SMT 就不用備選行"
    assert "\n./bench/quick.sh --model 9b" in _text(page, "#cmdOut"), "ARM 從原始碼安裝，quick.sh 在 clone 下來的資料夾裡"
    log.append(f"ours：選了就出結果、ARM、4 個實體核心、27B 不夠、4B 夠、本集沙盒 {want}")

    # 選別的模型 → 指令跟著變；放不下的不能選
    assert _row(page, "27b").locator("[data-pick]").is_disabled(), "放不下的模型不能選"
    _row(page, "2b").locator("[data-pick]").click()
    assert "--model 2b" in _text(page, "#cmdOut") and "./install.sh --model 2b" in _text(page, "#cmdOut"), "選 2B 後指令要改成 2b"
    log.append("選 2B 後指令跟著變，放不下的模型按鈕停用")

    # 3. zen3（有 SMT）
    _example(page, "zen3")
    assert "只有 AVX2 的路" in _text(page, "#pathBig") and "0.7" in _text(page, "#pathBig"), "zen3 應走只有 AVX2 的路、約全速 0.7 倍：" + _text(page, "#pathBig")
    flags_on = page.locator("#flagRow .rs-flag.on").all_inner_texts()
    assert page.locator("#flagRow .rs-flag.on code").count() == 3, "旗標名稱要包在 code 裡"
    assert [t.split()[0] for t in flags_on] == ["avx2", "fma", "f16c"], f"zen3 應只有 avx2、fma、f16c 打勾：{flags_on}"
    assert page.locator("#flagRow .rs-flag.off").count() == 4 and "✗" in page.locator("#flagRow .rs-flag.off").first.inner_text(), "沒有的旗標要標 ✗"
    t = _text(page, "#thrTxt")
    assert "6 個核心" in t and "共 12 格" in t and "先設 --threads 6，再試 12" in t and "邏輯執行緒" not in t, "zen3 第一句要直接給答案：" + t
    assert page.locator("#thrWhy").is_visible() and page.locator("#thrWhy").evaluate("e => e.open") is False, "SMT 要有收合的「為什麼」"
    why = _all_text(page, "#thrWhyTxt")
    assert "#198" in why and "4 條比 8 條慢約 9%" in why, "「為什麼」要放 #198 與 ComputingForGeeks 的證據：" + why
    assert len(_text(page, "#thrWarn")) < 60, "警告只留一句短的"
    cmd = _text(page, "#cmdOut")
    assert "--threads 6" in cmd and "# 或 --threads 12，兩個都量量看" in cmd, "指令區要有 --threads 6 與備選行"
    assert "get.sh" in cmd, "x86 走官方一行安裝"
    assert "\n~/.local/share/openset-llm/bench/quick.sh --model 27b --plain --spec --threads 6" in cmd, "x86 的 quick.sh 在 get.sh 的安裝資料夾 ~/.local/share/openset-llm 裡"
    assert "推薦" in _row(page, "27b").inner_text(), "16 GB 應推薦 27B"
    first = _row(page, "27b").locator(".rs-chip").first
    assert "3.94" in first.inner_text() and "社群" in first.inner_text(), "27B 列第一個 chip 應是 issue #160 的 3.94"
    href = first.get_attribute("href")
    assert href.endswith("/issues/160") and first.get_attribute("rel") == "noopener", "chip 要連到出處並有 rel=noopener：" + str(href)
    assert "--no-spec" not in cmd, "16 GB 不需要 --no-spec"
    log.append("zen3：256 位元路徑、旗標 chip、SMT 說明、--threads 6 與備選行、27B 的第一個 chip 是 #160 的 3.94")

    # icelake：8 GB 選 27B → 加 --no-spec
    _example(page, "icelake")
    assert "全速" in _text(page, "#pathBig"), "icelake 應是全速路徑"
    assert page.locator("#flagRow .rs-flag.on").count() == 7, "icelake 的 7 個旗標都該打勾"
    assert "--no-spec" in _text(page, "#cmdOut") and "記憶體不夠" in _text(page, "#cmdNote"), "8 GB 的 27B 要加 --no-spec 並說明原因"
    # n100：4 核 4 緒，沒有 SMT
    _example(page, "n100")
    assert "建議 --threads 4" in _text(page, "#thrTxt") and page.locator("#thrWhy").is_hidden(), "N100 沒有 SMT，只建議 --threads 4"
    log.append("icelake：全速、7 個旗標、8 GB 的 27B 加 --no-spec；N100：沒有 SMT 只建議 --threads 4")

    # 4. 自己貼 /proc/cpuinfo
    _run(page, CPUINFO)
    page.locator("#result").wait_for(state="visible")
    assert "全速" in _text(page, "#pathBig"), "自貼 cpuinfo 應是全速路徑：" + _text(page, "#pathBig")
    assert "你有 2 個核心" in _text(page, "#thrTxt") and "--threads 2" in _text(page, "#cmdOut"), "自貼 cpuinfo 應是 2 核、--threads 2"
    assert "推薦" in _row(page, "27b").inner_text(), "16 GB 應推薦 27B"
    with page.expect_download() as dl:
        page.locator("#dlReport").click()
    d = dl.value
    assert d.suggested_filename == "openset-llm-measurement.md", "下載檔名：" + d.suggested_filename
    body = Path(d.path()).read_text("utf-8")
    for need in ("Test CPU", "AVX-512 VNNI + VBMI: full fast path", "--threads 2", "2 cores / 2 threads", "**What you ran and what it printed.**"):
        assert need in body, f"下載的回報缺少「{need}」：\n{body}"
    log.append("自貼 /proc/cpuinfo：全速、推薦 27B、下載回報內容正確")

    # 5. riscv64 與亂貼
    _run(page, "Architecture: riscv64\nCPU(s): 4\nThread(s) per core: 1\nCore(s) per socket: 4\nSocket(s): 1\n")
    page.locator("#result").wait_for(state="visible")
    assert "不支援" in _text(page, "#pathBig"), "riscv64 要顯示不支援"
    assert page.locator("#takeBlock").is_hidden() and page.locator("#modelBlock").is_hidden() and page.locator("#flagRow").is_hidden(), "不支援時不顯示模型、指令與旗標"
    assert "不產生安裝指令" in _text(page, "#unsupTxt"), "不支援時要說明原因"
    _run(page, "hello world")
    assert page.locator("#result").is_hidden() and "看不出這是 lscpu" in _text(page, "#inMsg"), "亂貼的文字要藏起結果並說明怎麼修：" + _text(page, "#inMsg")
    assert "看不出" not in _text(page, "#emptyMsg"), "錯誤說明只出現一次（在輸入區）"
    log.append("riscv64：不支援、沒有指令；亂貼的文字藏起結果並說明")

    # 6. 手機寬度：帶走在模型表前面；表格只留推薦那一列
    page.set_viewport_size({"width": 360, "height": 780})
    try:
        _example(page, "ours")
        assert page.locator("#modelBody tr").count() == 1 and _row(page, "9b").count() == 1 and "推薦" in _row(page, "9b").inner_text(), "手機上主表只留推薦的那一列（ours 是 9B）"
        assert page.locator("#moreModels").is_visible() and "看其他模型" in _text(page, "#moreModels summary"), "其他模型要收進「看其他模型」"
        page.locator("#moreModels summary").click()
        assert page.locator("#moreBody tr").count() == 4, "「看其他模型」裡應該有另外 4 列"
        take_y = page.locator("#takeBlock").bounding_box()["y"]
        model_y = page.locator("#modelBlock").bounding_box()["y"]
        assert take_y < model_y, f"手機上帶走區要在模型表前面：take={take_y} model={model_y}"
        page.locator('#moreBody [data-m="4b"] [data-pick]').click()
        assert page.locator("#modelBody tr").count() == 1 and _row(page, "4b").count() == 1 and "--model 4b" in _text(page, "#cmdOut"), "在「看其他模型」選 4B 後，主表換成 4B、指令跟著變"
        over = page.evaluate("document.documentElement.scrollWidth - innerWidth")
        assert over <= 2, f"手機上橫向溢出 {over}px"
    finally:
        page.set_viewport_size(vp)
    _example(page, "ours")
    assert page.locator("#modelBody tr").count() == 5 and page.locator("#moreModels").is_hidden(), "回到桌機寬度要列出全部 5 列"
    log.append("手機：帶走區在模型表前面、只留推薦那一列、其他收進「看其他模型」、不溢出")

    # 7. 圖與實測紀錄
    assert page.locator("#figSpeed svg").count() == 1, "速度比圖沒有畫出來"
    assert page.locator("#figSpeed svg rect.bg").count() == 5, "速度比圖應該有 5 條長條"
    assert page.locator("#figSpeed svg rect.b1").count() == 3 + 1 and page.locator("#figSpeed svg rect.b4").count() == 2 + 1, "5 條長條：官方 3 條、本集實測 2 條（各加 1 個圖例）"
    sp = page.locator("#figSpeed svg").text_content()
    for need in ("PrismML 原版＝1×", "3.30×", "3.69×", "2.2×", "1.03×", "1.06×"):
        assert need in sp, f"速度比圖缺少「{need}」"
    assert page.locator("#fig27 svg").count() == 1, "27B 圖沒有畫出來"
    n27 = page.locator("#fig27 svg rect.b1, #fig27 svg rect.b2, #fig27 svg rect.b3").count()
    assert n27 == 11 + 3, f"27B 圖應有 11 條長條（加 3 個圖例）：{n27}"
    assert page.locator("#figArm svg rect.b4").count() == 2 and page.locator("#figArm svg rect.bm").count() == 2, "ARM 圖只有兩個引擎：openset 2 條、原版 2 條"
    assert "--spec" not in page.locator("#figArm svg").text_content(), "ARM 圖不放推測解碼"
    assert page.locator("#figThreads svg circle.dt-a").count() == 4 and page.locator("#figThreads svg circle.dt-m").count() == 4, "執行緒圖應有 4 個點、兩條線"
    assert "容器只有 4 核" in page.locator("#figThreads svg").text_content(), "執行緒圖要標出容器只有 4 核"
    page.locator("#run summary").click()
    assert len(_text(page, "#quickPre")) > 100 and "quick check" in _text(page, "#quickPre"), "quick.sh 原文是空的"
    n = summary["parity"]["cases"]
    if summary["parity"]["match"] is None:
        assert "尚未對答案" in _text(page, "#parityTxt"), "parity 還沒填時要顯示尚未對答案"
        log.append("parity 尚未填入 summary.json（顯示「尚未對答案」）")
    else:
        assert re.search(rf"{n}/{n} 組 CPU 一致", _text(page, "#parityTxt")), "parity 應顯示 N/N：" + _text(page, "#parityTxt")
        log.append(f"實測紀錄：quick.sh 原文、parity {n}/{n}")
    assert page.locator("#benchTbl tbody tr").count() == 4, "llama-bench 表應有 4 列"
    page.locator("#run summary").click()  # 收回去：深入區預設要收合
    page.locator("#clrBtn").click()
    log.append("速度比圖 5 條長條、27B 圖、ARM 圖、執行緒圖都有畫出來；實測紀錄的表與原文都在")
    return log
