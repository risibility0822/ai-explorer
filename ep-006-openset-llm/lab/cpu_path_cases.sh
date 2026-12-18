#!/usr/bin/env bash
# 把 openset-llm install.sh 裡的 cpu_path() 原封不動抽出來，餵假的 CPU 架構與 flags，印出它的判斷（JSON lines）。
# 用法（在沙盒裡）：bash lab/cpu_path_cases.sh src/openset-llm/install.sh lab/cpu_cases.json > lab/out/cpu_path_shell.jsonl
set -euo pipefail
INSTALL=$1; CASES=$2
FN=$(awk '/^cpu_path\(\) \{/{f=1} f{print} f&&/^\}/{exit}' "$INSTALL")
[ -n "$FN" ] || { echo "cpu_path() not found" >&2; exit 1; }
python3 -c 'import json,sys
for c in json.load(open(sys.argv[1])): print(c["id"]+"\t"+c["arch"]+"\t"+c["flags"])' "$CASES" | while IFS=$'\t' read -r id arch flags; do
  out=$(FAKE_ARCH="$arch" FAKE_FLAGS="$flags" bash -c '
    uname() { echo "$FAKE_ARCH"; }
    grep() { echo "flags		: $FAKE_FLAGS"; }
    '"$FN"'
    cpu_path')
  python3 -c 'import json,sys; k,_,t=sys.argv[2].partition("|"); print(json.dumps({"id":sys.argv[1],"kind":k,"text":t},ensure_ascii=False))' "$id" "$out"
done
