"""上限測試：30 分鐘的檔案（頁面標示的最長長度）跑不跑得完、下載的 MP3 長度對不對。用法：python long_test.py off|full <網站根目錄>"""
import json
import sys

import soundfile as sf
from parity import open_page, speech
from playwright.sync_api import sync_playwright

den = sys.argv[1]
wav = f"/work/out/long30-{den}.wav"
sf.write(wav, speech(1799), 44100, subtype="PCM_16")
with sync_playwright() as p:
    page = open_page(p, sys.argv[2])
    page.set_checked(f"#fsClean input[value={den}]", True, force=True)
    page.wait_for_function("window.__flame.result && document.querySelector('#fsCancel').hidden", timeout=120000)
    page.set_input_files("#fsFile", wav)
    page.wait_for_timeout(500)
    page.wait_for_function("document.querySelector('#fsCancel').hidden", timeout=900000)
    r = page.evaluate("({ status: document.querySelector('#fsStatus').textContent, sec: __flame.result?.sec, kbps: __flame.result?.pick.kbps, bytes: __flame.result?.mp3.length })")
    r["mp3_minutes"] = round(r["bytes"] * 8 / r["kbps"] / 1000 / 60, 2)
    print(den, r)
    json.dump(r, open(f"/work/out/long30-{den}.json", "w"), indent=1, ensure_ascii=False)
