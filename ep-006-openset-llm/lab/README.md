# 第 006 集 lab：openset-llm 在 ARM 沙盒的實測與「CPU 試跑單」的對答案

所有第三方程式（openset-llm、PrismML llama.cpp、模型檔）都只在 Colima 沙盒裡跑：profile `ai-explorer`、arm64（Apple M2）、4 核、容器上限 5 GB、無 GPU、不帶任何憑證。每次執行記在 `sandbox.log`。

## 檔案

| 檔案 | 用途 |
|---|---|
| `bench.sh` | 比較兩個引擎跑同一個三值模型檔：openset-llm 0.3.8 的 install.sh 編出來的 llama-bench（PrismML llama.cpp e3de715＋補丁）vs 同一個 commit 不加補丁。pp512／tg128 各 3 次、兩輪交錯；再量 2B 模型 1／2／4／8 條執行緒。 |
| `confirm.sh` | 所有安裝都結束後再量一次 tg128（每個 5 次），確認 bench.sh 第 1 輪被背景安裝干擾的數字。 |
| `quick.sh` | 用官方的 `bench/quick.sh` 量伺服器實際回話速度（4B、--plain --spec、--threads 4）。原版在 ARM 上會直接退出，這支複製一份並只改兩行（差異在 `out/quick_arm.diff`）。 |
| `cpu_cases.json` | 15 組假 CPU（架構＋flags），給 cpu_path 對答案用。 |
| `cpu_path_cases.sh` | 把 install.sh 的 `cpu_path()` 原封不動抽出來，餵 `cpu_cases.json`，輸出 `out/cpu_path_shell.jsonl`。 |
| `parity_cpu_path.js` | 用頁面的 `cpu-fit.js` 跑同樣 15 組，跟 shell 的輸出逐字比對，寫 `out/parity_cpu_path.json`。 |
| `summarize.py` | 把 `out/` 的原始輸出整理成頁面讀的 `out/summary.json`（只用 Python 標準函式庫）。 |
| `qa_check.py` | Playwright 互動測試：範例、自己貼的 /proc/cpuinfo、下載量測回報、圖表、實測紀錄。 |
| `research/prototype.md` | 原型調查：8 個來源、需求整理、三個構想與評分。 |
| `out/` | 原始輸出：`bench_*.json`、`threads_*.json`、`confirm_*.json`（llama-bench JSON）、`quick_4b.txt`、`lscpu.txt`、`free.txt`、`env.txt`、`models.sha256`、`cpu_path_shell.jsonl`、`parity_cpu_path.json`、`summary.json`。 |

## 怎麼重跑（在沙盒的 /work 裡）

```sh
git clone --depth=200 https://github.com/opensetlabs/openset-llm src/openset-llm    # commit e817f14（v0.3.8）
export OPENSET_LLM_HOME=/work/osl HOME=/work/home
(cd src/openset-llm && ./install.sh --model 4b)                                    # 編補丁版、下載 4B 與推測頭
git clone -q /work/osl/llama.cpp /work/prism && cd /work/prism && git checkout e3de715222b2667c54a267441159a5729f11155e
cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release -DLLAMA_CURL=OFF -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF -DGGML_NATIVE=ON -DBUILD_SHARED_LIBS=OFF
cmake --build build -j 3 --target llama-bench llama-server
# 模型檔（PrismML，Apache-2.0）：4B 取自 install.sh 下載的 base.gguf；2B 從 HF 固定版本下載
curl -L -o /work/models/bonsai2-2b-PTQ1_0.gguf https://huggingface.co/prism-ml/Ternary-Bonsai-2-2B-gguf/resolve/a6032a5089ac27e96be3a80c7b42d1ad0bd89887/Ternary-Bonsai-2-2B-PTQ1_0.gguf
bash lab/bench.sh && bash lab/confirm.sh && bash lab/quick.sh
bash lab/cpu_path_cases.sh src/openset-llm/install.sh lab/cpu_cases.json > lab/out/cpu_path_shell.jsonl
python3 lab/summarize.py
```

模型權重沒有放進 repo（各 0.4–1 GB）；SHA-256 在 `out/models.sha256`。
