# 第 010 集 lab：newmean-pii

全部在 Colima 沙盒（4 核、5 GB、無 GPU）裡跑，2026-12-25。指令紀錄在 `sandbox.log`。

| 檔案 | 用途 |
|---|---|
| `testset.txt` | 自己寫的測試信：中英各 30 封、各 53 個個資，加各 10 句沒有個資的句子。看到模型輸出前寫好；第一次跑完後改過標準答案（稱謂不算個資、30 號補標電話、假金鑰換了開頭以免被當成真金鑰），文字其餘沒動。第一版在 `out/testset-v1.txt`、`out/bench-v1.json`；v1 檔裡的假金鑰開頭也同樣換過，兩版只差標準答案 |
| `bench.mjs` → `out/bench.json` | 只靠規則、四種模型在測試信上的遮住／漏掉／遮過頭，以及速度（12 次取中位數） |
| `names.mjs` → `out/names.json` | 稱呼測試：全名、只有名字、綽號、姓＋稱謂 × 句型；綽號有 A、B 兩批。只剩「阿／小」露在外面的另計為 half，不算漏 |
| `core.mjs` | 原型的核心（遮、補遮、還原、走樣代號、綽號提醒），頁面和測試共用 |
| `core_test.mjs` → `out/core_test.json` | 80 段文字遮了再還原要一字不差、走樣代號、使用者增減、提醒救回幾句 |
| `worker-entry.mjs` | 打包成 `../pii-worker.js`：`npx esbuild worker-entry.mjs --bundle --minify --format=iife --external:onnxruntime-web` |
| `llm_setup.sh`、`llm_build.sh` | 下載兩個小語言模型、編 llama.cpp（commit 在 `out/llama.commit`） |
| `llm_copy.mjs` → `out/llm_copy_*.json` | AI 回信時把代號抄壞的次數，有沒有附「請照抄」各跑一次。LFM3 是同時跑 4 封、沒加省記憶體的兩個參數時量的；Qwen3.5 一次 1 封，加了 `--cache-ram 0 --no-repack`（不加會超過 5 GB） |
| `llm_reply.mjs` → `out/llm_reply.json` | 三個範例的示範回答，Qwen3.5-4B 原樣輸出 |
| `start.mjs` | 頁面「五分鐘上手」的程式，在乾淨資料夾裝好套件後跑過 |
| `qa_check.py` | 頁面互動測試（`ai.py qa`、`ai.py live`） |
| `research/prototype.md` | 原型調查 |
| `package.json`、`package-lock.json` | 鎖定版本：@newmean-ai/pii 1.7.3、esbuild 0.28.2 |

## 怎麼重跑

1. 把這個資料夾和 `../examples.js` 複製到沙盒的 `build/lab/`，在 `build/` 執行 `npm ci --ignore-scripts`。
2. 模型檔從 Hugging Face 的 `newmean-ai/pii-<大小>`（標籤 v1.1.0）下載到 `build/models/<大小>/`：`tokenizer.web.json` 和 `onnx/model_q4.onnx`（nano、small）或 `onnx/model_q4e.onnx`（medium、large）。
3. `node lab/bench.mjs lab/testset.txt /work/build/models lab/bench.json`，其他腳本的用法寫在各檔開頭。
