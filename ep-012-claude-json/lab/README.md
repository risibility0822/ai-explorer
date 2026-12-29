# 第 012 集 lab

全部在 Colima 沙盒（4 核、上限 5 GB、無 GPU）裡跑，2026-12-29。沒有呼叫 Claude，也沒有用任何 API 金鑰。

| 檔案 | 用途 |
|---|---|
| `engine.mjs` | 判斷規則：檢查 schema、修正 schema、分三堆。頁面、實驗、測試共用這一份 |
| `entry.mjs` | 打包入口，產生 `../engine.bundle.js` |
| `engine_test.mjs` | 動手腳測試：每條官方規則放在四種位置、停止原因、誤報 |
| `emails.mjs` | 24 封信、標準答案、兩份 schema（跑模型前寫好） |
| `cut_test.mjs` | 從每個字切斷再用 jsonrepair 硬補 → `out/cut_test.json` |
| `llm_setup.sh` | 編 llama.cpp、下載 Qwen3.5-2B Q4_K_M |
| `llm_run.mjs` | 有沒有鎖格式 × 准不准留空，各 24 封 → `out/runs_*.jsonl`、`out/cut_runs.json`、`out/never.json`；`sample` 模式 → `out/sample_runs.jsonl` |
| `score.mjs` | 打分 → `out/score.json` |
| `make_examples.mjs` | 產生頁面的 `../examples.js` |
| `qa_check.py` | 頁面互動測試 |
| `research/prototype.md` | 原型調查 |

## 重跑（在沙盒的 /work/lab）

```bash
npm ci --ignore-scripts
node engine_test.mjs && node cut_test.mjs
bash llm_setup.sh                                  # 在 /work，約 6 分鐘，大多在下載
node llm_run.mjs 0 out/runs_t0.jsonl               # 溫度 0
node llm_run.mjs 1,2 out/runs_seeds.jsonl          # 溫度 0.7，兩個種子
node score.mjs out/runs_t0.jsonl out/runs_seeds.jsonl
node llm_run.mjs sample                             # 頁面範例：只有名字必填，3 封故意切斷
node make_examples.mjs
npx esbuild entry.mjs --bundle --minify --format=iife --global-name=Inspect --legal-comments=eof --outfile=out/engine.bundle.js
```

模型檔 sha256：`aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223`（1.28 GB，跑完已刪）。
