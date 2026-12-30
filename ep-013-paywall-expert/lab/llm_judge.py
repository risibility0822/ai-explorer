#!/usr/bin/env python3
"""沙盒：同一批漲價測試，讓 Qwen3.5-2B 判決三次：
 direct  只給數字與規則，直接回答；reason 只給數字與規則，准它先算一段；tool 另外附上原版 pw.py compare 的輸出，直接回答。
 標準答案＝原版 pw.py 的判決（這是在量「有沒有照規則算對」，不是量「漲價好不好」）。題目由固定種子隨機產生，每種判決取前 8 題。
"""
import io, json, random, re, subprocess, sys, time, urllib.request
from argparse import Namespace
from concurrent.futures import ThreadPoolExecutor
from contextlib import redirect_stdout
sys.path.insert(0, "/work/src/paywall-expert/scripts")
import pw
rng = random.Random(2026)
need = {"SHIP": 8, "HOLD": 8, "ROLL BACK": 8}; cases = []
while any(need.values()):
    n1 = rng.choice([400, 1500, 4000, 9000, 20000]); n2 = round(n1 * rng.uniform(.9, 1.1))
    old, new = rng.choice([(6.99, 8.99), (4.99, 6.99), (9.99, 12.99), (39.99, 49.99)])
    p1 = rng.uniform(.03, .10); p2 = p1 * old / new * (1 + rng.uniform(-.35, .4))
    k1, k2 = rng.binomialvariate(n1, p1), rng.binomialvariate(n2, p2)
    b = io.StringIO()
    with redirect_stdout(b): pw.compare(Namespace(a=f"{n1},{k1},{old*.85:.4f}", b=f"{n2},{k2},{new*.85:.4f}", before_after=False))
    v = re.search(r"verdict: (SHIP|ROLL BACK|HOLD)", b.getvalue()).group(1)
    if need[v]: need[v] -= 1; cases.append(dict(n1=n1, k1=k1, n2=n2, k2=k2, old=old, new=new, truth=v, tool=b.getvalue()))
rng.shuffle(cases)
RULES = """You judge price tests for a subscription app. Users were split at random. The store keeps 15%.
Decide on net revenue per user, not on conversion.
SHIP: the new price clearly earns more per user (the 95% range of the difference is above zero).
ROLL BACK: the new price clearly earns less (the 95% range is below zero).
HOLD: no clear difference, or under 25 buyers in a group."""
def read(mode, t):
    # 先算再答：取最後一個「verdict」後面的結論，不分大小寫（第一版只認大寫 VERDICT，漏了 3 題）
    if mode == "reason":
        if "verdict" not in t.lower(): return None
        t = t[t.lower().rindex("verdict"):]
    m = re.findall(r"SHIP|HOLD|ROLL BACK", t.upper())
    return m[0] if m else None
def summarize(rows):
    out = {}
    for m in ("direct", "reason", "tool"):
        R = [r for r in rows if r["mode"] == m]
        out[m] = dict(right=sum(r["got"] == r["truth"] for r in R), total=len(R), no_answer=sum(r["got"] is None for r in R),
            confusion={t: {str(g): sum(r["truth"] == t and r["got"] == g for r in R) for g in ("SHIP", "HOLD", "ROLL BACK", None)} for t in ("SHIP", "HOLD", "ROLL BACK")})
    return out
if "rescore" in sys.argv:   # 只用存檔的原始回答重新計分，不跑模型
    d = json.load(open("out/llm.json"))
    for r in d["rows"]: r["got"] = read(r["mode"], r["text"])
    d["summary"] = summarize(d["rows"]); json.dump(d, open("out/llm.json", "w"), indent=1, ensure_ascii=False)
    print(json.dumps(d["summary"], indent=1)); sys.exit()
srv = subprocess.Popen(["/work/llama/llama-server", "-m", "/work/qwen2b.gguf", "-c", "8192", "-np", "4", "-t", "4", "--cache-ram", "0", "--no-repack", "--jinja", "--reasoning-budget", "0", "--port", "8099"], stdout=open("out/server.log", "w"), stderr=subprocess.STDOUT)
for _ in range(120):
    try: urllib.request.urlopen("http://127.0.0.1:8099/health"); break
    except Exception: time.sleep(1)
def ask(mode, c, seed, temp):
    q = f"{RULES}\n\nOld price ${c['old']}: {c['n1']} users, {c['k1']} buyers.\nNew price ${c['new']}: {c['n2']} users, {c['k2']} buyers."
    body = {"seed": seed, "temperature": temp, "max_tokens": 12, "chat_template_kwargs": {"enable_thinking": False}}
    if mode == "tool": q += "\n\nCalculator output (A = old price, B = new price):\n" + c["tool"]
    if mode == "reason":
        q += "\n\nWork it out briefly, then end with a line: VERDICT: SHIP or HOLD or ROLL BACK"; body["max_tokens"] = 700
    else:
        q += "\n\nAnswer with one of: SHIP, HOLD, ROLL BACK"; body["grammar"] = 'root ::= "SHIP" | "HOLD" | "ROLL BACK"'
    body["messages"] = [{"role": "user", "content": q}]
    r = json.load(urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:8099/v1/chat/completions", json.dumps(body).encode(), {"Content-Type": "application/json"}), timeout=600))
    t = r["choices"][0]["message"]["content"]
    return dict(mode=mode, seed=seed, temp=temp, i=cases.index(c), truth=c["truth"], got=read(mode, t), text=t)
t0 = time.time()
jobs = [(m, c, s, t) for m in ("direct", "tool") for s, t in ((1, 0), (2, .7), (3, .7)) for c in cases] + [("reason", c, 1, 0) for c in cases]
with ThreadPoolExecutor(4) as ex: rows = list(ex.map(lambda j: ask(*j), jobs))
srv.terminate()
summ = summarize(rows)
json.dump(dict(model="unsloth/Qwen3.5-2B-GGUF Q4_K_M", llama="b13810", seconds=round(time.time() - t0), summary=summ, cases=cases, rows=rows), open("out/llm.json", "w"), indent=1, ensure_ascii=False)
print(json.dumps(summ, indent=1), round(time.time() - t0), "s")
