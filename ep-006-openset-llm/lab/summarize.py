"""把 lab/out 的原始輸出整理成頁面讀的 lab/out/summary.json（只用標準函式庫）。用法：python3 lab/summarize.py"""
import glob
import json
import os
import statistics

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def samples(pattern, n_prompt, n_gen):
    vals = []
    for p in sorted(glob.glob(os.path.join(OUT, pattern))):
        for row in load(p):
            if row["n_prompt"] == n_prompt and row["n_gen"] == n_gen:
                vals += row["samples_ts"]
    return vals


def med(v):
    return round(statistics.median(v), 2) if v else None


bench = {}
for m in ("2b", "4b"):
    for e in ("osl", "pri"):
        bench[f"{e}_{m}"] = {
            "tg128_confirm": med(samples(f"confirm_{e}_{m}_*.json", 0, 128)),
            "tg128_confirm_n": len(samples(f"confirm_{e}_{m}_*.json", 0, 128)),
            "tg128_r2": med(samples(f"bench_{e}_{m}_r2.json", 0, 128)),
            "pp512_r2": med(samples(f"bench_{e}_{m}_r2.json", 512, 0)),
            "tg128_r1": med(samples(f"bench_{e}_{m}_r1.json", 0, 128)),
            "tg128_r1_samples": samples(f"bench_{e}_{m}_r1.json", 0, 128),
        }
gain = {m: round(bench[f"osl_{m}"]["tg128_confirm"] / bench[f"pri_{m}"]["tg128_confirm"], 3) for m in ("2b", "4b")}
pp_gain = {m: round(bench[f"osl_{m}"]["pp512_r2"] / bench[f"pri_{m}"]["pp512_r2"], 3) for m in ("2b", "4b")}

threads = {}
for e in ("osl", "pri"):
    threads[e] = [{"t": r["n_threads"], "tokps": round(r["avg_ts"], 2), "samples": r["samples_ts"]} for r in load(os.path.join(OUT, f"threads_{e}_2b.json"))]
t4 = next(x["tokps"] for x in threads["osl"] if x["t"] == 4)
t8 = next(x["tokps"] for x in threads["osl"] if x["t"] == 8)

sha = {}
with open(os.path.join(OUT, "models.sha256"), encoding="utf-8") as f:
    for line in f:
        h, p = line.split()
        sha[os.path.basename(p)] = h

quick = open(os.path.join(OUT, "quick_4b.txt"), encoding="utf-8").read() if os.path.exists(os.path.join(OUT, "quick_4b.txt")) else ""
parity = load(os.path.join(OUT, "parity_cpu_path.json")) if os.path.exists(os.path.join(OUT, "parity_cpu_path.json")) else None
shell_cases = sum(1 for _ in open(os.path.join(OUT, "cpu_path_shell.jsonl"), encoding="utf-8"))

summary = {
    "env": {"where": "Colima 容器（Apple M2、arm64、4 核、5 GB、無 GPU）", "date": "2026-12-18",
            "openset": "e817f14（v0.3.8，2026-12-09）", "prism": "e3de715", "threads": 4},
    "bench": bench,
    "gain_tg128": gain,
    "gain_pp512": pp_gain,
    "threads": threads,
    "threadsDrop": round(1 - t8 / t4, 3),
    "sha256": sha,
    "quickText": quick,
    "parity": {"cases": shell_cases, "match": parity["match"] if parity else None},
    "rows": [
        {"id": "s-" + m, "source": "ours", "who": "本集沙盒", "url": "https://github.com/risibility0822/ai-explorer/tree/main/ep-006-openset-llm/lab",
         "date": "2026-12-18", "version": "0.3.8", "cpu": "Apple M2 上的 ARM 容器", "path": "fallback", "arch": "aarch64",
         "vcpu": 4, "cores": 4, "ramGB": 5, "model": m, "mode": "llama-bench", "tokps": bench[f"osl_{m}"]["tg128_confirm"],
         "range": None, "note": "llama-bench tg128，4 條執行緒"} for m in ("2b", "4b")
    ],
}
with open(os.path.join(OUT, "summary.json"), "w", encoding="utf-8") as f:
    json.dump(summary, f, ensure_ascii=False, indent=1)
print(json.dumps({"gain_tg128": gain, "gain_pp512": pp_gain, "threadsDrop": summary["threadsDrop"],
                  "tg": {k: v["tg128_confirm"] for k, v in bench.items()}}, ensure_ascii=False))
