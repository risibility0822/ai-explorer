"""用頁面本身（真的 Chromium）跑 22 段測試片段：記下頁面建議的位元率，並確認三件事。

1. 頁面用 JS 重寫的量尺（LSD、NMR）跟作者 Python 版差多少（同一個 MP3、同樣對齊）
2. 建議的 FLAME 檔，用頁面沒有用到的第三把尺（ViSQOL）量，是不是也不輸 LAME 128
3. Chromium 解出來的聲音有沒有爆音（FLAME 早期版本在 Chrome 出過這個問題）
用法（沙盒裡）：python pick_test.py <網站根目錄> <第幾份/共幾份>；全部跑完後 python pick_test.py merge
"""
import base64
import functools
import http.server
import json
import sys
import threading
from pathlib import Path

import numpy as np
import soundfile as sf

OUT = Path("/work/out/pick")
JS = """async ([b64, name]) => {
  const a = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  await window.__flame.run(a, name);
  const r = window.__flame.result;
  if (!r) throw new Error(document.querySelector('#fsStatus').textContent);
  const enc = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
  const peak = Math.max(...r.pick.audio.map(c => c.reduce((m, v) => Math.max(m, Math.abs(v)), 0)));
  return { hit: r.hit, ch: r.n, pick: r.pick.kbps, ms: r.ms, peak, mp3: enc(r.mp3), base: { lsd: r.base.lsd, nmr: r.base.nmr, mp3: enc(r.base.mp3) },
    flame: r.flame.map(x => [x.kbps, x.lsd, x.nmr]), stock: r.stock.map(x => [x.kbps, x.lsd, x.nmr]) };
}"""


def run(root: str, part: str) -> None:
    from playwright.sync_api import sync_playwright

    k, n = map(int, part.split("/"))
    OUT.mkdir(parents=True, exist_ok=True)
    h = functools.partial(http.server.SimpleHTTPRequestHandler, directory=root)
    h.log_message = lambda *a: None
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), h)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    clips = json.load(open("/work/data/set.json"))[k::n]
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--disable-dev-shm-usage", "--no-sandbox"])
        page = b.new_page()
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.goto(f"http://127.0.0.1:{srv.server_port}/ep-009-flame/")
        page.evaluate("window.__qaReady")
        for c in clips:
            wav = Path(f"/work/data/wav/{c['name']}.wav")
            r = page.evaluate(JS, [base64.b64encode(wav.read_bytes()).decode(), wav.name])
            for key, d in (("flame", r), ("base", r["base"])):
                (OUT / f"{c['name']}-{key}.mp3").write_bytes(base64.b64decode(d.pop("mp3")))
            json.dump(dict(clip=c["name"], cat=c["category"], **r), open(OUT / f"{c['name']}.json", "w"))
            print(c["name"], r["pick"], r["hit"], round(r["ms"]), "ms", flush=True)
        assert not errs, errs
        b.close()


def visqol_pair(name: str) -> dict:
    from bench import DUR, PRE, SR, align, spectral, visqol

    ref, _ = sf.read(f"/work/data/wav/{name}.wav", always_2d=True)
    row = {}
    for key in ("flame", "base"):
        deg, sr = sf.read(OUT / f"{name}-{key}.mp3", always_2d=True)
        x = np.repeat(ref.mean(1, keepdims=True), 2, 1) if deg.shape[1] == 1 else ref
        y = np.repeat(deg, 2, 1) if deg.shape[1] == 1 else deg
        assert sr == SR
        lag = align(x, y, PRE, DUR)
        s = spectral(*(lambda a, b: (a, b * float((a * b).sum() / (b * b).sum())))(x[: len(y) - lag][: len(x)], y[lag : lag + len(x)][: len(x)]), sr, False)
        a, d = x[PRE : PRE + DUR], y[PRE + lag : PRE + lag + DUR]
        d = d * float((a * d).sum() / (d * d).sum())
        row[key] = dict(visqol=float(np.mean([visqol(a[:, c], d[:, c]) for c in ([0] if deg.shape[1] == 1 else [0, 1])])), lsd=float(s["lsd"]), nmr=float(s["mag_nmr"]))
    return row


def merge() -> None:
    from concurrent.futures import ProcessPoolExecutor

    rows = [json.load(open(f"/work/out/pick/{c['name']}.json")) for c in json.load(open("/work/data/set.json"))]
    with ProcessPoolExecutor(4) as pool:
        py = list(pool.map(visqol_pair, [r["clip"] for r in rows]))
    for r, q in zip(rows, py):
        r["py"] = q
        jf = next(([l, n] for k, l, n in r["flame"] if k == r["pick"]), None)
        r["js_minus_py"] = dict(base_lsd=r["base"]["lsd"] - q["base"]["lsd"], base_nmr=r["base"]["nmr"] - q["base"]["nmr"],
                                pick_lsd=jf[0] - q["flame"]["lsd"] if jf else None, pick_nmr=jf[1] - q["flame"]["nmr"] if jf else None)
        r["d_visqol"] = q["flame"]["visqol"] - q["base"]["visqol"]
        print(f"{r['clip']:7s}{r['cat']:7s}ch{r['ch']} 選 {r['pick']:3d} hit={r['hit']!s:5} ViSQOL {q['flame']['visqol']:.3f} vs LAME128 {q['base']['visqol']:.3f} ({r['d_visqol']:+.3f})  peak {r['peak']:.2f}  JS-Py LSD {r['js_minus_py']['base_lsd']:+.3f} NMR {r['js_minus_py']['base_nmr']:+.3f}")
    json.dump(rows, open("/work/out/pick.json", "w"), indent=0, ensure_ascii=False)
    for cat in ("speech", "mixed", "music"):
        g = [r for r in rows if r["cat"] == cat]
        print(cat, "建議", sorted(r["pick"] for r in g), "平均省", round(100 * np.mean([1 - r["pick"] / 128 for r in g]), 1), "%  ViSQOL 差 平均", round(float(np.mean([r["d_visqol"] for r in g])), 3), "最差", round(min(r["d_visqol"] for r in g), 3))
    v = [abs(x) for r in rows for x in r["js_minus_py"].values() if x is not None]
    print("JS 與 Python 量尺最大差距（分貝）", round(max(v), 4), "｜最大峰值", max(r["peak"] for r in rows))


if __name__ == "__main__":
    if sys.argv[1] == "merge":
        sys.path.insert(0, "/work/lab")
        merge()
    else:
        run(sys.argv[1], sys.argv[2])
