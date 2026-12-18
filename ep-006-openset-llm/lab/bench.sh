#!/usr/bin/env bash
# 在 Colima 沙盒（arm64、4 核、容器上限 5 GB、無 GPU）裡比較兩個引擎跑同一個三值模型檔：
#   osl = openset-llm 的 install.sh 編出來的 llama-bench（PrismML llama.cpp e3de715 + openset-llm 0.3.8 的補丁）
#   pri = 同一個 PrismML commit（e3de715）不加補丁
# 兩邊都是 -DGGML_NATIVE=ON、Release、靜態連結。用法：bash lab/bench.sh（輸出在 lab/out/）
set -uo pipefail
OUT=/work/lab/out; mkdir -p "$OUT"
OSL=/work/osl/bin/llama-bench
PRI=/work/prism/build/bin/llama-bench
M=/work/models
{ date -u +%FT%TZ; uname -a; nproc; } > "$OUT/env.txt"
lscpu > "$OUT/lscpu.txt"; free -m > "$OUT/free.txt"; cat /sys/fs/cgroup/memory.max >> "$OUT/env.txt" 2>/dev/null
sha256sum "$M"/*.gguf > "$OUT/models.sha256"
git -C /work/osl/llama.cpp log -1 --format='osl tree: %H' >> "$OUT/env.txt"
git -C /work/prism log -1 --format='pri tree: %H' >> "$OUT/env.txt"
git -C /work/src/openset-llm log -1 --format='openset-llm: %H %ci' >> "$OUT/env.txt"
# 1) 同一模型、4 條執行緒：讀 prompt 512 個 token（pp512）與產生 128 個 token（tg128），各 3 次；兩輪交錯跑
for round in 1 2; do
  for m in 2b 4b; do
    for e in osl pri; do
      bin=$OSL; [ "$e" = pri ] && bin=$PRI
      "$bin" -m "$M/bonsai2-$m-PTQ1_0.gguf" -t 4 -p 512 -n 128 -r 3 -o json > "$OUT/bench_${e}_${m}_r${round}.json" 2> "$OUT/bench_${e}_${m}_r${round}.err"
      echo "done $round $m $e $?"
    done
  done
done
# 2) 執行緒數：只產生 64 個 token，1／2／4／8 條（容器只有 4 核，8 條＝超過實體核心）
for e in osl pri; do
  bin=$OSL; [ "$e" = pri ] && bin=$PRI
  "$bin" -m "$M/bonsai2-2b-PTQ1_0.gguf" -t 1,2,4,8 -p 0 -n 64 -r 3 -o json > "$OUT/threads_${e}_2b.json" 2> "$OUT/threads_${e}_2b.err"
  echo "done threads $e $?"
done
