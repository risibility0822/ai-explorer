# 原型調查：openset-llm（2026-12-18）

調查時間：2026-12-18 08:50–09:10（台北）。所有網頁都只當資料讀；沒有發現要 AI 做事的文字。

## 來源

| ID | 類型 | 標題 | 網址 | 日期 | 它說明了什麼 |
|---|---|---|---|---|---|
| E1 | issue | serve defaults --threads to nproc; the 27B runs ~28x slower… | https://github.com/opensetlabs/openset-llm/issues/198 | 2026-12-12 | 12 核 24 緒的 Ryzen 用預設 threads 只有 0.14–0.21 tok/s，改成實體核心數就 5.9。使用者不知道該設幾條執行緒。 |
| E2 | issue | Measurement: Ryzen 5 PRO 7530U (Zen 3 laptop, AVX2): 3.9 tok/s default | https://github.com/opensetlabs/openset-llm/issues/160 | 2026-12-01 | 第一份外部 AVX2 筆電數據；使用者照「量測模板」貼結果，維護者想收進 README。 |
| E3 | issue | Benchmark Intel N100 Docker ~1.5 tok/s | https://github.com/opensetlabs/openset-llm/issues/173 | 2026-12-03 | 使用者以為 N100 沒有快速路徑，其實有（AVX2 256-bit）；看不懂自己的 CPU 會走哪條路。 |
| E4 | issue | Benchmark: openset-llm vs PrismML and ik_llama.cpp on AVX2-only hardware | https://github.com/opensetlabs/openset-llm/issues/165 | 2026-12-02 | Haswell Xeon 上只有 ~2.7 tok/s（PrismML 原版 ~1.45）；標題的 4–6 倍要 AVX-512 才有。 |
| E5 | article | openset-llm on Linux: Run a 27B Model on CPU in 8 GB RAM（ComputingForGeeks） | https://computingforgeeks.com/openset-llm-linux/ | 2026-12-05（12-07 更新） | 獨立實測 v0.3.6：Ice Lake VM 用官方範例題 7.1（關推測）／8.9（開）tok/s、用 quick.sh 6.9／5.1，README 寫 17–20；AVX2 EPYC 只有 2.8；8 GB 開推測會 OOM。建議「AVX2 以 3 tok/s 規劃」。 |
| E6 | competitor | gpu_poor：Can my GPU run this LLM? & at what token/s? | https://github.com/RahulSChand/gpu_poor | 最後推送 2024-12-03 | 現有的「跑得動嗎」計算機用公式估 GPU／CPU 的記憶體與速度（README 寫 GPU/CPU），但不認識三值（PTQ1）權重，也不看 CPU 指令集路徑。 |
| E7 | other | openset-llm docs/cpus.md：Which CPUs get the fast path | https://github.com/opensetlabs/openset-llm/blob/main/docs/cpus.md | 2026-12-09（v0.3.8） | 官方的 CPU 路徑表；ARM64 寫「builds; untested」，並請大家用模板回報「沒量過的 CPU」。 |
| E8 | other | openset-llm install.sh（cpu_path 與各模型 RAM 下限） | https://github.com/opensetlabs/openset-llm/blob/main/install.sh | 2026-12-09（v0.3.8） | 判斷快速路徑、RAM 夠不夠的規則都寫在安裝腳本裡，要先 clone 才能跑 --check。 |

類型：issue ×4、article ×1、competitor ×1、other ×2（共 8 個、4 種）。使用者的聲音：E1–E4。競品：E6。

## 需求整理

1. **「我的機器會跑多快？」**（E2、E3、E4、E5、E7）：官方數字是雲端 Ice Lake／Zen 4 量的；獨立評測和社群在 AVX2、筆電、小主機上量到的只有一半到五分之一。大家想在下載 2–7 GB 之前就知道大概。
2. **「我該怎麼設？」**（E1、E5）：threads 預設是邏輯核心數，SMT 機器會慢 28 倍；8 GB 機器開推測解碼會 OOM。
3. **「我量到的數字要怎麼回報？」**（E2、E7）：維護者有量測模板，但要自己整理 CPU 型號、核心、RAM、路徑。
4. **現有工具不懂三值模型**（E6）：通用計算機用頻寬公式估，不知道 PTQ1 與 AVX-512／AVX2／ARM 的差距。

## 三個構想

| 構想 | 給誰用來做什麼 | 引用 | 需求 | 做得出來 | 想玩 |
|---|---|---|---|---|---|
| **CPU 試跑單**（選） | 貼上 lscpu，看會走哪條路、該選哪個模型、照實測大概多快，帶走指令與量測回報 | E1 E2 E3 E5 E7 E8 | 5 | 5 | 4 |
| 自架 vs API 帳單試算 | 輸入每月 token 量，比 CPU 雲主機和 API 的月費 | E5 E7 | 3 | 4 | 3 |
| 社群量測總表 | 把 issue 裡大家貼的量測整理成可篩選的表 | E2 E3 E4 | 3 | 4 | 2 |

## 為什麼選「CPU 試跑單」

需求最集中（4 個 issue 都在回報或卡在「我的 CPU」），而且能真的在瀏覽器裡做：路徑判斷照抄 install.sh 的 cpu_path 規則（lab/parity 對答案），速度只列「實測過、最像你的機器」的數字並標來源（官方／獨立評測／社群／本集沙盒），不自己發明公式。帶走：安裝與啟動指令（含正確 --threads）、跑分指令、填好的量測回報 Markdown。

## 原型不做

- 不自動偵測讀者電腦的 CPU（瀏覽器拿不到指令集），要讀者自己貼 lscpu。
- 不替讀者送出 issue（只產生文字，自己貼）。
- 沒有帳號、沒有雲端存檔。
- 不做「自架 vs API」月費比較（第二個構想，留在點子）。
