# 第 009 集實驗室

製作本集時在 Colima 沙盒（`ai.py sandbox run`，4 核、5 GB、無 GPU）裡實際執行的腳本與原始輸出，2026-12-24。每次執行的指令記在 `sandbox.log`。
版本：Node 26.15.0、Python 3.12.3、Emscripten 7.0.5，Python 套件見 `requirements.txt`。
FLAME commit `7f495df1fab3872e51bdd28ddcdc6dec3a5777c1`；「原版 LAME」是同一份程式用 repo 附的 `CHANGES.patch` 倒退回 LAME 4.1 beta 1。

## 怎麼重跑

腳本裡的路徑都是沙盒的 `/work`（FLAME 放 `/work/src/flame`、DPDFNet 放 `/work/src/dpdfnet`、模型放 `/work/models`、本資料夾放 `/work/lab`、網站放 `/work/site`）。

```bash
bash build/setup_toolchain.sh                                # Emscripten（事後把手動步驟整理成腳本，沒有從頭重跑）
EXTRA="-msimd128" bash build/build_wasm.sh flame             # flame.js / flame.wasm
EXTRA="-msimd128" bash build/build_wasm.sh stock             # stock.js / stock.wasm
python fetch_clips.py && python prep_clips.py                # 下載並切出 22 段聲音
python bench.py                                              # 分數表（參數見檔頭）
python make_assets.py && python make_figs.py                 # 範例檔與圖
python pick_test.py /work/site 0/2; python pick_test.py /work/site 1/2; python pick_test.py merge
python parity.py parity /work/site; python parity_diag.py; python parity_stage.py /work/site
python parity.py speed /work/site                            # 要單獨跑，不然時間不準
```

## 檔案

| 檔案 | 用途 |
|---|---|
| build/ | 編譯腳本與 `enc.c`（呼叫 libmp3lame 的外殼）。頁面上的 wasm 就是這樣編的，LGPL 的重編需求看這裡 |
| fetch_clips.py、prep_clips.py | 下載來源錄音、切段、混音；出處與 SHA-256 在 `out/set.json`、`out/clips.json` |
| encode.mjs、bench.py | 用 wasm 編碼，算 ViSQOL、LSD、NMR；輸出 `out/scores-stereo.json`、`out/scores-mono.json`（`stock-auto` 是讓 LAME 自己決定取樣率） |
| pick_test.py | 用頁面本身跑 22 段：建議的位元率、跟作者 Python 量尺的差、ViSQOL 複查；輸出 `out/pick.json` |
| parity.py | 降噪跟官方套件比對（14 秒 48 kHz 直接進模型 30.8 dB；頁面完整路徑 14 秒 23.9 dB、100 秒 16.0 dB）、速度；輸出 `out/parity.json`、`out/speed.json` |
| long_test.py | 30 分鐘檔案的上限測試，輸出 `out/long30-*.json` |
| parity_diag.py、parity_stage.py | 為什麼降噪整條只有 30.8 dB：每一段都吻合到 134 dB 以上，是模型放大極小誤差；輸出同名 json |
| make_assets.py、make_figs.py | 範例 FLAC、降噪初始狀態、折線圖、聲譜圖 |
| build/build_native.sh | 沙盒裡編原生版。頁面「五分鐘上手」的指令另外照跑過一次，紀錄在 sandbox.log |
| research/prototype.md | 原型調查 |
| qa_check.py | `ai.py qa` 與 `ai.py live` 用的互動測試 |
