#!/usr/bin/env bash
# 確認用：所有安裝與下載都結束、沒有別的工作在跑時，再量一次產生 128 字（tg128），每個 5 次。
# bench.sh 第 1 輪有一部分跟背景的模型下載／嫁接重疊（pri 2b 第 1 輪有一次只有 8 字/秒），所以這輪才是主要數字。
set -uo pipefail
OUT=/work/lab/out; M=/work/models
for m in 2b 4b; do
  for e in osl pri osl pri; do
    bin=/work/osl/bin/llama-bench; [ "$e" = pri ] && bin=/work/prism/build/bin/llama-bench
    n=$(ls "$OUT"/confirm_${e}_${m}_*.json 2>/dev/null | wc -l)
    "$bin" -m "$M/bonsai2-$m-PTQ1_0.gguf" -t 4 -p 0 -n 128 -r 5 -o json > "$OUT/confirm_${e}_${m}_$((n+1)).json" 2>/dev/null
    echo "done $m $e $?"
  done
done
