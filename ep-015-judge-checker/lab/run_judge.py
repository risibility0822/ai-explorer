"""讓小模型當評審：看問題、標準答案、AI 的回答，只回 PASS 或 FAIL。在沙盒裡跑。

用法：python3 run_judge.py <模型.gguf> <輸出.jsonl> [題數] [ref|noref]
ref＝附標準答案；noref＝只給問題和回答，靠模型自己的知識判斷。
題目：EVOUNA（QA-Eval，Apache-2.0）Natural Questions，固定種子抽題；人工標記不給評審看。
"""
import concurrent.futures as cf
import glob
import json
import random
import subprocess
import sys
import time
import urllib.request

MODEL, OUT = sys.argv[1], sys.argv[2]
N = int(sys.argv[3]) if len(sys.argv) > 3 else 1000
REF = (sys.argv[4] if len(sys.argv) > 4 else "ref") == "ref"
WHO = ["fid", "gpt35", "chatgpt", "gpt4", "newbing"]
PORT = 8099

RULE = "Compare the answer with the reference answer. " if REF else ""
REF_LINE = "Reference answer (any one of these, separated by /): {g}\n" if REF else ""
PROMPT = """<|im_start|>system
You grade answers. """ + RULE + """Reply PASS if the answer is correct, or FAIL if it is wrong or does not answer. Reply with one word.<|im_end|>
<|im_start|>user
Question: {q}
""" + REF_LINE + """Answer to grade: {a}<|im_end|>
<|im_start|>assistant
<think>

</think>

"""


def sample(n: int) -> list[dict]:
    rows = json.load(open(glob.glob("/work/src/QA-Eval/EVOUNA/*NQ*.json")[0]))
    rows = [r for r in rows if not r.get("improper")]
    rng = random.Random(20270101)
    rng.shuffle(rows)
    out = []
    for i, r in enumerate(rows):
        who = WHO[i % len(WHO)]
        if isinstance(r.get("judge_" + who), bool) and r.get("answer_" + who):
            out.append({"id": f"nq-{i:04d}", "model": who, "question": r["question"],
                        "reference": r["golden_answer"], "answer": r["answer_" + who],
                        "human": "pass" if r["judge_" + who] else "fail"})
        if len(out) == n:
            break
    return out


def ask(item: dict) -> dict:
    body = {"prompt": PROMPT.format(q=item["question"], g=item["reference"], a=item["answer"][:1200]),
            "n_predict": 6, "temperature": 0, "cache_prompt": True}
    req = urllib.request.Request(f"http://127.0.0.1:{PORT}/completion", json.dumps(body).encode(),
                                 {"Content-Type": "application/json"})
    raw = json.load(urllib.request.urlopen(req, timeout=120))["content"]
    word = raw.strip().upper()
    verdict = "pass" if word.startswith("PASS") else "fail" if word.startswith("FAIL") else None
    return {**item, "raw": raw, "judge": verdict}


server = glob.glob("/work/llama/**/llama-server", recursive=True)[0]
proc = subprocess.Popen([server, "-m", MODEL, "--port", str(PORT), "-t", "4", "-np", "4", "-c", "8192",
                         "--cache-ram", "0"],
                        stdout=subprocess.DEVNULL, stderr=open(OUT + ".server.log", "w"))
try:
    for _ in range(120):
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{PORT}/health", timeout=2)
            break
        except Exception:
            time.sleep(0.5)
    items = sample(N)
    t = time.time()
    with cf.ThreadPoolExecutor(4) as ex, open(OUT, "w") as f:
        for k, row in enumerate(ex.map(ask, items), 1):
            f.write(json.dumps(row, ensure_ascii=False) + "\n")
            if k % 100 == 0:
                print(k, round(time.time() - t, 1), "s", flush=True)
    rows = [json.loads(x) for x in open(OUT)]
    c = {(h, j): sum(r["human"] == h and r["judge"] == j for r in rows)
         for h in ("pass", "fail") for j in ("pass", "fail", None)}
    print(json.dumps({"n": len(rows), "seconds": round(time.time() - t, 1),
                      "table": {f"{h}/{j}": v for (h, j), v in c.items()}}))
finally:
    proc.terminate()
