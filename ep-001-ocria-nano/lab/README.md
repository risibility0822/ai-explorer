# 第 001 集實驗室：OCRia-nano-1.5 在瀏覽器裡讀表格

這些是製作本集時在 Colima 沙盒（`python3 ops/bin/ai.py sandbox run`，Apple M2 上的 arm64 Linux 容器，4 核、5 GB、無 GPU、不帶任何憑證）裡實際執行的腳本與原始輸出。每次執行的指令與時間記在 `sandbox.log`（2026-12-11）。

⚠️ `sandbox.log` 前段（20:00 以前）的執行是在 x86 映像上被 qemu 模擬跑的（主人的 shell 設了 `DOCKER_DEFAULT_PLATFORM=linux/amd64`），速度慢了約 100 倍、Chromium 會當掉。那些數字沒有用在頁面上；改成原生 arm64（`ai-explorer-box:2`）之後全部重跑。

## 怎麼重跑

在沙盒工作資料夾（`ai.py sandbox path`，容器裡是 `/work`）裡：

```bash
npm install --ignore-scripts --prefix pkg @llamaindex/liteparse-wasm@2.23.3 && ln -sfn pkg/node_modules node_modules
cp <本集>/grid.mjs grid.mjs && mkdir -p lab && cp <本集>/lab/*.py <本集>/lab/*.mjs <本集>/lab/speed.html lab/ && cp -r <本集>/lab/tables lab/
python3 lab/make_tables.py                  # 產生 lab/tables/*.png 與 truth.json
for a in "- 3" "200 3" "auto 3" "150 1" "250 1" "300 1" "400 1"; do node lab/bench_tables.mjs $a; done   # 參數：dpi（- 是預設）、讀幾次
python3 lab/text_height.py                  # 從上面的原始輸出算字高 → out/text-height.json
python3 lab/browser_speed.py "imgs=tables/zh-expense.png,tables/en-invoice.png,tables/zh-sparse.png,tables/zh-sparse-2x.png&scripts=latin,cjk&layout=0"
```

模型（OCRia-nano v1.5.0）在執行時從 Hugging Face 下載並核對 sha256，不放在 repo 裡（另有授權）。

## 檔案

| 檔案 | 用途 |
|---|---|
| `make_tables.py` | 用文泉驛正黑畫 3 張已知答案的表格（中文帳目、英文發票、整欄都是 1），再做 2 張兩倍大（Retina）版本；不寫 dpi 資訊 |
| `tables/` | 上面產生的圖與 `truth.json`（正確答案） |
| `bench_tables.mjs` | 用 LiteParse WASM＋OCRia-nano 讀每張圖，比較本集的 `../grid.mjs` 與 LiteParse 內建表格模型（table 與 merged_table）；先對齊列再逐格比。參數是 dpi 或 `auto`（網頁的做法）。bench 開了 LayoutNet（layout:true）才能比內建表格，網頁沒開；兩者讀到的字段數一樣（對照 out/browser-speed.json） |
| `out/bench-*.json` | 各種 dpi 的結果：每張圖讀對幾格、個位數格、標記的格子、時間 |
| `out/*-<dpi>.items.json`、`out/*-<dpi>.md` | OCR 原始輸出（每段字的座標與信心分數）與排好的表格 |
| `text_height.py` → `out/text-height.json` | 每次讀到的字高（像素，＝字段高度中位數 × dpi ÷ 72）與「1」讀到幾個：頁面第二張圖的資料 |
| `out/emulated-run.txt` | 映像還是 x86、被 qemu 模擬時的第一次 bench 原始輸出（中文帳目一張 338–349 秒），只用來說明那個坑 |
| `browser_speed.py`、`speed.html` | 在沙盒的 headless Chromium 裡量瀏覽器速度 → `out/browser-speed.json`（initMs＝載入 wasm，loadMs＝下載並載入模型，parseMs＝每張圖，用 LiteParse 預設 dpi） |
| `node_parse.mjs` | 第一次的冒煙測試（在模擬環境裡跑的，只確認能讀出 "Hello OCR 12345"） |
| `diag_speed.mjs` | 找出「為什麼這麼慢」的診斷腳本（結論：映像是 x86、被模擬） |
| `research/prototype.md` | 原型調查：8 個來源、需求、三個構想 |
| `sandbox.log` | 每次沙盒執行的指令紀錄 |
| `qa_check.py` | `ai.py qa`／`live` 用的互動測試：按範例、等讀完、檢查列數欄數與記號、改一格、下載 CSV |
