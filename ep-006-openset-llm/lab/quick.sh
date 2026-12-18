#!/usr/bin/env bash
# 用 openset-llm 自己的 bench/quick.sh 量「伺服器實際回話」的速度（4B 模型、4 條執行緒）：
#   ./serve（預設）、./serve --no-spec（不推測）、./serve --spec（強制推測）各 6 題 × 128 字。
# 注意：原版 quick.sh 在 ARM 上會一聲不響就結束（第 77、78 行在 /proc/cpuinfo 找 'model name'、'flags'，
# ARM 沒有這兩行，grep 失敗加上 set -euo pipefail 就整支退出）。這裡複製一份，只把那兩行的 grep 包成
# `{ grep … || true; }`，其他不動。
set -uo pipefail
export OPENSET_LLM_HOME=/work/osl HOME=/work/home
cd /work/src/openset-llm
sed -e "77,78s#grep -m1 '\([^']*\)' /proc/cpuinfo#{ grep -m1 '\1' /proc/cpuinfo || true; }#" bench/quick.sh > bench/quick_arm.sh
diff bench/quick.sh bench/quick_arm.sh > /work/lab/out/quick_arm.diff
cat /work/lab/out/quick_arm.diff
bash bench/quick_arm.sh --model 4b --plain --spec --threads 4 2>&1 | tee /work/lab/out/quick_4b.txt
