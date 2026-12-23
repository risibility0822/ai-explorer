#!/bin/bash
# CI 放行測試：只允許 MIT/ISC/Apache-2.0 時，每個套件單獨放進一個專案，看 exit code（0＝放行）。在沙盒的 /work 裡跑。
B=/work/npmtools/node_modules/.bin
gate(){ # 標籤 套件資料夾
  local n=$(basename "$2") t=$(mktemp -d); mkdir -p $t/node_modules; cp -r "$2" $t/node_modules/
  echo "{\"name\":\"app\",\"version\":\"1.0.0\",\"license\":\"ISC\",\"dependencies\":{\"$n\":\"1.0.0\"}}" > $t/package.json; cd $t
  for tool in license-checker license-checker-rseidelsohn; do
    $B/$tool --onlyAllow 'MIT;ISC;Apache-2.0' >/dev/null 2>&1; a=$?
    $B/$tool --unknown --onlyAllow 'MIT;ISC;Apache-2.0' >/dev/null 2>&1; b=$?
    u=$($B/$tool --unknown --json 2>/dev/null | jq -r --arg n "$n@1.0.0" '.[$n].licenses')
    printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$1" "$n" $tool $a $b "$u"
  done; rm -rf $t; }
export -f gate; export B
# 參數 fixture＝只跑對照組；沒給＝全部
(for d in /work/fx/app/node_modules/*/; do echo "fixture ${d%/}"; done; [ "$1" = fixture ] || for d in /work/real/node_modules/*/; do echo "real ${d%/}"; done) | xargs -P 4 -L 1 bash -c 'gate $0 $1' | sort
