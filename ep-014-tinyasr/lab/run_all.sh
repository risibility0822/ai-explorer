# 全部量測一次跑完（4 核；每批 4 個同時跑）。約 6 分鐘。
cd "$(dirname "$0")"
b() { for p in 0 1 2 3; do node twice.js "$1" "$2" "$3" $p 4 $4 & done; wait; node twice_sum.js "$1"; rm -f out/part-"$1"-*.json; }
b dev 0 60; b test 60 140; b noise 60 60 10
for c in x1 x1.5 x2 joined15; do n=60; [ $c = joined15 ] && n=8; node speed.js $c 1 $n & done; wait
for c in db15 db10 db5 cut; do node speed.js $c 1 60 & done; wait
for c in x1 x1.5 joined15 cut; do n=60; [ $c = joined15 ] && n=8; node speed.js $c 4 $n & done; wait
node make_sample.js
for c in "db10 4" "db10n10 1" "db10n10 4"; do node speed.js $c 60 & done; node passes.js; wait
