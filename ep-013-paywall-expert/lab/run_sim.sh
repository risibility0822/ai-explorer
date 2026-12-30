#!/bin/bash
# 沙盒：5 個種子、每種情境各 4000 場，4 核平行
cd /work/lab; ls ../src/paywall-expert/scripts/pw.py | xargs sha256sum
echo 11 12 13 14 15 | tr ' ' '\n' | xargs -P 4 -I{} python3 simulate.py ../src/paywall-expert/scripts out/sim_{}.json {} 4000
