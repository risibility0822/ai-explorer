# 第 015 集 lab

全部在 Colima 沙盒（4 核、上限 5 GB、無 GPU）裡跑，2027-01-01。主角：Ade-Adeleke/judge-checker 0.7.0，commit 92af920。沒有呼叫任何雲端模型，也沒有用 API 金鑰。

| 檔案 | 用途 |
|---|---|
| `run_judge.py` | 讓小模型當評審，改 1,000 題 EVOUNA（QA-Eval）→ `out/*.jsonl` |
| `simulate.js` | 假裝只標了 m 題，重複抽 4,000 次，看範圍多寬、有沒有蓋到真實分數 → `out/sim_*.json` |
| `coverage.js` | 用設定好的假評審，檢查原型標題的範圍有沒有蓋到真實分數 → `out/coverage.json` |
| `disputed.json` | 抽 30 題被 AI 放行的錯答，逐題看標記有沒有爭議 |
| `parity.py`、`parity.js` | 頁面的 `../engine.js` 跟原版逐項比對 → `parity_3000.json` |
| `make_examples.py` | 把四種評審的前 300 題併成頁面的 `../examples.js` |
| `roundtrip.py` | 把原型下載的標記檔餵給原版 judge-checker，對答案 → `out/roundtrip.json` |
| `qa_check.py` | 頁面互動測試 |
| `requirements.txt` | 沙盒裡的 Python 套件版本 |
| `research/prototype.md` | 原型調查 |

`out/` 的檔名：`2B`、`0.8B` 是模型大小；`ref` 有給標準答案，`noref` 沒給。

`parity_3000.json` 是 08:37 那次的輸出；當時腳本固定跑 3,000 組，所以 `sandbox.log` 裡的指令沒有參數，後來才把預設改成 600。`/work/review/`、`/work/review2/` 和 09:24 之後的部分指令是審查員加測。

## 重跑（沙盒的 /work；頁面的 engine.js 放在 /work/engine.js）

```bash
git clone https://github.com/Ade-Adeleke/judge-checker src/judge-checker && git -C src/judge-checker checkout 92af920
git clone https://github.com/wangcunxiang/QA-Eval src/QA-Eval
# 模型：unsloth/Qwen3.5-2B-GGUF、unsloth/Qwen3.5-0.8B-GGUF 的 Q4_K_M，存成 models/q2B.gguf、models/q0.8B.gguf
# llama.cpp b13876 的 ubuntu-arm64 預編譯檔，解到 llama/
python3 lab/run_judge.py models/q2B.gguf out/2B-noref.jsonl 1000 noref   # 四種組合各跑一次
node lab/simulate.js out/2B-noref.jsonl
python3 -m venv --system-site-packages venv && venv/bin/pip install -r lab/requirements.txt
venv/bin/python lab/parity.py
python3 lab/make_examples.py out examples.js
```
