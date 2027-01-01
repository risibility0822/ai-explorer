"""把四種評審的判定併成頁面的 examples.js。用法（沙盒）：python3 lab/make_examples.py out examples.js

取抽樣順序的前 300 題（題目本來就隨機排過，沒有挑過）；回答超過 500 字截斷，只影響顯示。
任何一個評審沒有回 PASS／FAIL 的題目先排除。
"""
import json
import sys

KEYS = ["2B-noref", "2B-ref", "0.8B-noref", "0.8B-ref"]
src, out = sys.argv[1], sys.argv[2]
runs = {k: [json.loads(x) for x in open(f"{src}/{k}.jsonl")] for k in KEYS}
rows, skipped = [], 0
for i, base in enumerate(runs[KEYS[0]]):
    votes = [runs[k][i] for k in KEYS]
    assert all(v["id"] == base["id"] for v in votes)
    if any(v["judge"] is None for v in votes):
        skipped += 1
        continue
    a = " ".join(base["answer"].split())
    rows.append({"id": base["id"], "q": base["question"], "r": base["reference"][:160],
                 "a": a[:500] + ("…" if len(a) > 500 else ""), "h": int(base["human"] == "pass"),
                 "j": "".join("1" if v["judge"] == "pass" else "0" for v in votes)})
    if len(rows) == 300:
        break
head = ("/* 範例：EVOUNA（QA-Eval，Apache-2.0，https://github.com/wangcunxiang/QA-Eval）的問答與人工標記，"
        "加上本集在沙盒跑的四種 AI 評審判定。由 lab/make_examples.py 產生。 */\n")
open(out, "w").write(head + "window.JUDGE_EXAMPLE = " + json.dumps(rows, ensure_ascii=False).replace("</", "<\\/") + ";\n")
print(json.dumps({"rows": len(rows), "skipped": skipped, "human": sum(r["h"] for r in rows) / len(rows),
                  **{k: sum(int(r["j"][n]) for r in rows) / len(rows) for n, k in enumerate(KEYS)}}))
