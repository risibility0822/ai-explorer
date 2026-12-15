# 第 002 集 lab：sprite-stacking

所有第三方程式都在 Colima 沙盒（`python3 ops/bin/ai.py sandbox run`）裡跑，指令記在 `sandbox.log`。

| 檔案 | 用途 | 怎麼重跑（沙盒裡，/work 為根目錄） |
|---|---|---|
| `make_samples.py` | 照 SKILL.md「沒有生圖工具」的做法，用 numpy 逐格畫範例四視圖：小車、燈塔、側面故意拉長的小車、放大 4 倍的大圖 | `python3 lab/make_samples.py lab/samples` |
| `samples/` | 上面那支的輸出（原型的範例也用這幾張） | |
| `parity.py`＋`parity.html` | 同一張圖交給一般 Python 與瀏覽器（headless Chromium＋Pyodide）各跑 3 次取中位數，逐像素比對切片圖 | 先把 Pyodide 放到 `site/vendor/pyodide-314.0.8/`、`parity.html`、`samples/`、`views_to_slices.py` 放到 `site/lab/`，再 `python3 lab/parity.py` |
| `out/parity.json` | 比對結果：5 組都 identical、各自的時間 | |
| `out/parity-stdout.txt` | parity.py 的瀏覽器 console 輸出 | |
| `make_figs.py` | 用切片圖畫頁面上的 35° 疊圖（每層轉同角度、壓扁 0.62、往上疊 1 像素，最近鄰放大） | `python3 lab/make_figs.py out/car-slices.png 12 fig/car-35.png 35 6` |
| `slice_top.py` | 圖 4 的補充：從方柱、圓柱兩條切片圖各取第 15 層（俯視單層），放大 8 倍，輸出 `fig/lh-slice14-square.png`、`fig/lh-slice14-round.png` | `python3 lab/slice_top.py out/lh-square.png out/lighthouse-slices.png 30 14 fig/lh-slice14.png` |
| `out/*-check.png` | 原版程式 `--preview` 產生的檢查表 | `python3 views_to_slices.py lab/samples/car.png out/car-slices.png --slices 12 --preview out/car-check.png` |
| `research/prototype.md` | 原型調查：7 個來源、需求、三個構想 | |
| `qa_check.py` | `ai.py qa`／`live` 用的互動測試：三個範例都跑，檢查體檢、轉盤、下載 | |
| `requirements.txt` | 沙盒裡命令列對照組的套件版本 | `uv pip install -r lab/requirements.txt` |

版本：sprite-stacking commit 4293acec55c96c79c74c641f3bde5e8e6d07bf4c（2026-12-11）；Pyodide 314.0.8（Python 3.14.2、numpy 2.4.6、Pillow 12.2.0）；命令列對照 Python 3.12、numpy 2.4.6、Pillow 12.2.0；Chromium 160 headless。

`sandbox.log` 裡 2026-12-14 09:02（在 `/work/review` 重畫範例並重切、比對雜湊）和 09:04（`python3 -V`）兩筆是內容審查員為了驗證而重跑的，不是本集產出的步驟。
