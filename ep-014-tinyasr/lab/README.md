# 第 014 集 lab：TinyASR 三聽字幕機

全部在 Colima 沙盒（4 核、5 GB、無 GPU）裡跑，紀錄在 `sandbox.log`。沒有 npm 套件，只要 Node。

| 檔案 | 用途 |
|---|---|
| `fetch.sh` | 下載官方程式（commit c2e03f2）、中文模型、Silero VAD、FLEURS 中文測試集 |
| `common.js` | 共用：讀 WAV、混背景人聲、算錯字率；引擎直接用頁面的 `../engine.js` |
| `twice.js`、`twice_sum.js` | 主實驗：三種語速聽法不同的字，是不是比較常錯（dev 60 句選設定、test 140 句驗收、noise 60 句加背景人聲） |
| `speed.js` | 壓力測試：變速、背景人聲、開頭被剪掉、去停頓 |
| `make_sample.js` | 做頁面的兩個範例（從驗收的 140 句挑的，挑有錯字、看得出效果的）；另存 3 句的三次對照 trio.json（頁面沒用到） |
| `passes.js` | 圖 1：安靜範例三次各聽到什麼；聲音改動十萬分之二，黃字會不會變 |
| `own_play.py` | 用 macOS 內建語音做兩段錄音，開頁面實際上傳（本機頁面，不在沙盒：只用到我們的頁面） |
| `start.js` | 頁面「五分鐘上手」的指令 |
| `run_all.sh` | 主實驗和壓力測試一次跑完，約 6 分鐘 |
| `qa_check.py` | 互動測試（桌機本機版、線上版各跑一次） |
| `out/` | 原始輸出；`twice-*.json` 有每一句的原稿、三次結果和逐字對錯 |
| `research/prototype.md` | 原型調查 |

重跑：`ai.py sandbox run -- 'bash fetch.sh'`，解開 `m/fleurs-test.tar.gz`，把 `engine.js` 和 `lab/` 放到 `/work/ep/`，再 `bash ep/lab/run_all.sh`。

一開始的探索版（stress.js：漏字警報的實驗）沒有留下，因為沒抓到漏字、改做現在的原型；同類條件併進 `speed.js` 重跑過。`sandbox.log` 看得到當時的指令。

錄音來自 Google FLEURS（CC BY 4.0），範例有剪接、調音量，「吵的範例」另外疊了 4 段錄音。
