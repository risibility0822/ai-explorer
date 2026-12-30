# 第 013 集 lab

全部在 Colima 沙盒（4 核、上限 5 GB、無 GPU）裡跑，2026-12-30。主角：adaptyteam/paywall-expert，commit 403a53c，`scripts/pw.py` 的 sha256 是 `48a8ba4a34749ae9e1fd1a029b7e62f9d86fe5fc89f8890c76a3ed87b5f5be0a`。沒有呼叫 Claude，也沒有用任何 API 金鑰。

| 檔案 | 用途 |
|---|---|
| `simulate.py`、`run_sim.sh` | 用原版 `pw.py` 判大量模擬測試，5 個種子 → `out/sim_*.json` |
| `parity.py` | 原版 `pw.py compare` 跟頁面 `../engine.js` 逐字比對 → `out/parity.json` |
| `strict.js` | 驗證加嚴線，並核對頁面的模擬 → `out/strict.json` |
| `make_examples.js` | 產生頁面的 `../examples.js`（挑選條件寫在檔案裡） |
| `llm_setup.sh`、`llm_judge.py` | 小模型心算對照 → `out/llm.json` |
| `qa_check.py` | 頁面互動測試 |
| `research/prototype.md` | 原型調查 |

## 重跑（沙盒的 /work；頁面的 engine.js 放在 /work/engine.js）

```bash
git clone https://github.com/adaptyteam/paywall-expert src/paywall-expert && git -C src/paywall-expert checkout 403a53c
cd lab && mkdir -p out
bash run_sim.sh          # 約 10 秒
python3 parity.py
node strict.js && node make_examples.js
bash llm_setup.sh && python3 llm_judge.py    # 下載約 1.3 GB；加 rescore 參數只重新計分
```

`simulate.py` 只用 Python 3.12 標準函式庫；`strict.js`、`make_examples.js` 只用 Node，沒有套件要裝。

`sandbox.log` 從建立本集資料夾之後開始記，所以沒有最早 08:32 那次 `git clone`。08:57 之後含 `rv`、`rv_line.js`、`rv_ext.js`、`node -e` 或以 `sha256sum /work/lab/out/examples.js` 開頭的指令是審查員重跑和加測，不是製作步驟。
