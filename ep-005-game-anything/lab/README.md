# 第 005 集實驗室

這些是製作本集時在 Colima 沙盒（`ai.py sandbox run`，容器 4 核、5 GB、無 GPU；Node 26.15.0、Python 3.12.3）裡實際執行的腳本與原始輸出；每次執行的指令記在 `sandbox.log`（2026-12-17）。上游是 HKUDS/Game-Anything commit `0e13dda66d07930737231707b5ca2a9b7841c6f1`（MIT）。

## 怎麼重跑：官方基準

```bash
python3 ops/bin/ai.py sandbox run -- 'git clone --depth=200 https://github.com/HKUDS/Game-Anything src/ga'
python3 ops/bin/ai.py sandbox run -- 'cd src/ga && npm ci --ignore-scripts && market=harness/agent-api/examples/market && mkdir -p /work/out \
  && python3 -B harness/agent-api/baselines/train.py "$market" --out /work/out/model-up.json --n 768 --features forecast:2,aged:2,fresh:3,price:3,day:7 \
  && GA_BASELINE_MODEL=/work/out/model-up.json node harness/cli/ga.mjs arena "$market" --split heldout --n 64 \
     --policies harness/agent-api/baselines/random-policy.py,harness/agent-api/baselines/greedy.py,harness/agent-api/baselines/q-learning.py | tee /work/out/arena-up.txt'
python3 ops/bin/ai.py sandbox pull out/model-up.json lab/out/model-upstream.json
python3 ops/bin/ai.py sandbox pull out/arena-up.txt lab/out/arena-upstream.json
```

結果（`out/arena-upstream.json`）：隨機 2/64、貪心 0/64、Q-learning 41/64，跟官方 baselines README 的表格相同。Python 訓練 768 局約 4.9 秒。

## 其他檔案

| 檔案 | 用途 |
|---|---|
| `research/prototype.md` | 原型調查：9 個來源、需求整理、三個構想與評分 |
| `out/model-upstream.json`、`out/arena-upstream.json` | 官方指令重跑的模型與 arena 原始輸出 |
| `review.json` | 內容與設計審查紀錄（`ai.py review` 寫入） |
| `qa_check.py` | `ai.py qa`／`ai.py live` 用的互動測試：玩完一局、訓練、考試、下載 model.json 與 CSV、分享網址還原 |
| `sandbox.log` | 每次 `sandbox run` 的指令、時間與結束碼。08:43 同一支 `smoke.cjs` 跑了兩次：第一次 exit 0；第二次 exit -13（被訊號 13 結束，log 沒留下原因），頁面沒有用到它的輸出。09:08 那筆（`/work/rev5`）是內容審查員為了驗證，在另一個資料夾重跑 `curve.mjs`，結果除計時外相同 |
| `smoke.cjs` | engine.js 的冒煙測試（要放在沙盒 /work/ep5，跟 engine.js、model-upstream.json 同一層再 `node smoke.cjs`）：訓練 768 局、三種策略考試、用 JS 讀官方模型考試、試玩一局 |

## 引擎與驗證腳本（engine / parity / curve）

`../engine.js` 是瀏覽器裡跑的引擎：Corner Market 規則與 kernel 逐字複製自上游（HKUDS/Game-Anything，commit `0e13dda66d07930737231707b5ca2a9b7841c6f1`，MIT），加上我們自己移植的環境層、`train.py` 訓練器、`policy.py` 查表策略與 arena 的取樣／Wilson 區間。以下腳本只在沙盒裡執行（它們會執行上游 clone）。

```bash
# 先把我們自己的檔案放進沙盒工作資料夾（容器裡是 /work/ep5）
W=$(python3 ops/bin/ai.py sandbox path)/ep5
mkdir -p $W/lab $W/out
cp ep-005-game-anything/engine.js $W/ && cp ep-005-game-anything/lab/{parity,curve}.mjs $W/lab/
# 對照上游（需要 /work/src/ga 的上游 clone）
python3 ops/bin/ai.py sandbox run -- 'node /work/ep5/lab/parity.mjs'
python3 ops/bin/ai.py sandbox run -- 'node /work/ep5/lab/curve.mjs'
# 帶回結果
for f in parity.json curve.json arena-js.json arena-py.json model-js.json model-py.json; do
  python3 ops/bin/ai.py sandbox pull ep5/out/$f lab/out/$f; done
```

| 檔案 | 用途 |
|---|---|
| `../engine.js` | 引擎（`importScripts`／`<script>`／`require` 都能用）；`GAEngine.train / evaluate / newGame / playPolicy` |
| `parity.mjs` | 用同樣參數（n=768、五個特徵、難度 3）跑 JS 訓練與上游 `train.py`，逐格比較 Q／greedy 表，再用上游 `ga arena` 與 JS `evaluate()` 在 heldout 64 題上比勝場 |
| `curve.mjs` | 學習曲線（n = 3…1536，各 5 個互不重疊的訓練切片）、特徵消融、難度掃描，並用上游 `train.py` + arena 交叉驗證 n=48 與 n=1536 |
| `out/parity.json`、`out/curve.json` | 上面兩支腳本的結果 |
| `out/arena-js.json`、`out/arena-py.json` | 上游 `ga arena` 的原始輸出（分別用 JS 模型與 Python 模型） |
| `out/model-js.json`、`out/model-py.json` | JS 與 Python 訓練出的模型（`ga.baselines.v2`）；`model-upstream.json` 是最早的上游重現；`model-py-n1536.json` 是 curve 交叉驗證用 |

`curve.json` 的 `ablationRobust` 是特徵消融的穩健性檢查：n=768 與 n=1536 各用 5 個互不重疊的訓練切片（offset = 0…4 × n），比較 all five、none 與「拿掉其中一個特徵」共 7 組特徵，記錄每個切片在 heldout 64 題的 Q-learning 勝場（`runs[].wins`）、min／median／max 與狀態數（`states`，5 次的中位數）。單一切片的 `ablation` 欄位保留不變。
