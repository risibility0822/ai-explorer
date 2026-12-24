"""獨立測試：FLAME 跟原版 LAME 在 22 段片段、各種位元率下誰比較接近原音。

編碼器：頁面同一份 WASM（encode.mjs）。解碼：libsndfile（mpg123）。
量尺：ViSQOL（visqol-python 3.8.0，第三方重寫版，不是作者用的 C++ 版）＋作者自己寫的 spectral()（LSD、Mag. NMR，原封不動匯入）。
對齊與增益補償照作者 common.py 的做法。用法：python bench.py stereo|mono
"""
import json
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import soundfile as sf
import soxr

sys.path.insert(0, "/work/src/flame/benchmarks/comparison/run")
from common import align  # noqa: E402  （作者的程式）
from quality import spectral  # noqa: E402  （作者的程式）
from visqol.api import VisqolApi  # noqa: E402

SR, PRE, DUR = 44100, 44100, 44100 * 12
OUT = Path("/work/out")
_api = None


def visqol(x: np.ndarray, y: np.ndarray) -> float:
    global _api
    if _api is None:
        _api = VisqolApi()
        _api.create(mode="audio")
    up = lambda v: soxr.resample(v, SR, 48000)
    return float(_api.measure_from_arrays(up(x), up(y), 48000).moslqo)


def score(job: dict) -> dict:
    ref, sr = sf.read(job["wav"], always_2d=True)
    if job["ch"] == 1:
        ref = np.repeat(ref.mean(1, keepdims=True), 2, 1)
    deg, dsr = sf.read(job["out"], always_2d=True)
    if deg.shape[1] == 1:
        deg = np.repeat(deg, 2, 1)
    if dsr != sr:
        deg = soxr.resample(deg, dsr, sr)
    lag = align(ref, deg, PRE, DUR)
    x, y = ref[PRE:PRE + DUR], deg[PRE + lag:PRE + lag + DUR]
    assert len(x) == len(y) == DUR and abs(lag) < 4500, job
    gain = float((x * y).sum() / (y * y).sum())
    y = y * gain
    same = np.array_equal(x[:, 0], x[:, 1]) and np.abs(y[:, 0] - y[:, 1]).max() < 1e-4
    vs = [visqol(x[:, c], y[:, c]) for c in ([0] if same else [0, 1])]
    s = spectral(x, y, sr, False)
    return dict(clip=job["clip"], cat=job["cat"], enc=job["enc"], kbps=job["kbps"], ch=job["ch"], out_sr=dsr, bytes=job["bytes"],
                gain=round(gain, 4), visqol=round(float(np.mean(vs)), 4), lsd=round(float(s["lsd"]), 3), mag_nmr=round(float(s["mag_nmr"]), 3))


def main(mode: str) -> None:
    clips = json.load(open("/work/data/set.json"))
    if mode == "mono":
        clips = [c for c in clips if c["name"].startswith(("sp", "intro"))]
        plan = [(e, k) for e in ("flame", "stock", "stock-auto") for k in (48, 64, 96, 128)]
    else:
        plan = [(e, k) for e in ("flame", "stock", "stock-auto") for k in (64, 80, 96, 128)]
    ch = 1 if mode == "mono" else 2
    (OUT / mode).mkdir(parents=True, exist_ok=True)
    jobs = [dict(v=e.split("-")[0], auto=int(e.endswith("auto")), enc=e, kbps=k, ch=ch, clip=c["name"], cat=c["category"],
                 wav=f"/work/data/wav/{c['name']}.wav", out=str(OUT / mode / f"{c['name']}-{k}-{e}.mp3")) for c in clips for e, k in plan]
    parts = []
    for i in range(2):
        f = OUT / f"jobs-{mode}-{i}.json"
        f.write_text(json.dumps(jobs[i::2]))
        parts.append(subprocess.Popen(["node", "/work/lab/encode.mjs", "/work/out", str(f)]))
    assert all(p.wait() == 0 for p in parts)
    done = [j for i in range(2) for j in json.load(open(OUT / f"jobs-{mode}-{i}.done.json"))]
    with ProcessPoolExecutor(2) as pool:
        rows = sorted(pool.map(score, done, chunksize=4), key=lambda r: (r["clip"], r["kbps"], r["enc"]))
    json.dump(rows, open(OUT / f"scores-{mode}.json", "w"), indent=0)
    for cat in ("all", "speech", "mixed", "music"):
        sel = [r for r in rows if cat in ("all", r["cat"])]
        if not sel:
            continue
        print(f"== {mode} {cat} ({len({r['clip'] for r in sel})} clips)   ViSQOL↑  LSD↓  NMR↓  out_sr")
        for e, k in plan:
            g = [r for r in sel if r["enc"] == e and r["kbps"] == k]
            print(f"{e:11s}{k:4d}  {np.mean([r['visqol'] for r in g]):.3f}  {np.mean([r['lsd'] for r in g]):6.2f}  {np.mean([r['mag_nmr'] for r in g]):7.2f}  {sorted({r['out_sr'] for r in g})}")


if __name__ == "__main__":
    main(sys.argv[1])
