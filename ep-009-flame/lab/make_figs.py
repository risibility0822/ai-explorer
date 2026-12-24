"""從 out/scores-stereo.json 畫三張折線圖（SVG，顏色用頁面的 CSS 變數），並把同一段聲音的三個版本畫成聲譜圖。"""
import json
from pathlib import Path

import numpy as np
import soundfile as sf
from PIL import Image

OUT = Path("/work/out/figs")
OUT.mkdir(parents=True, exist_ok=True)
rows = json.load(open("/work/out/scores-stereo.json"))
rows = rows["rows"] if isinstance(rows, dict) else rows
RATES = [64, 80, 96, 128]
NAMES = {"speech": "只有人聲", "mixed": "人聲＋配樂", "music": "純音樂"}


def mean(enc: str, cat: str, k: int) -> float:
    v = [r["visqol"] for r in rows if r["enc"] == enc and r["cat"] == cat and r["kbps"] == k]
    assert len(v) == {"speech": 8, "mixed": 7, "music": 7}[cat], (enc, cat, k, len(v))
    return float(np.mean(v))


X = lambda k: 44 + (k - 64) / 64 * 236
Y = lambda v: 24 + (4.6 - v) / 1.8 * 150
html = []
for cat, name in NAMES.items():
    f, s = ([mean(e, cat, k) for k in RATES] for e in ("flame", "stock"))
    line = lambda v: " ".join(f"{X(k):.0f},{Y(q):.1f}" for k, q in zip(RATES, v))
    ref = Y(s[-1])
    first = next((k for k, q in zip(RATES, f) if q >= s[-1]), None)
    t = [f'<svg viewBox="0 0 300 208" role="img" aria-label="{name}：FLAME {", ".join(f"{k}k {q:.2f}" for k, q in zip(RATES, f))}；LAME {", ".join(f"{k}k {q:.2f}" for k, q in zip(RATES, s))}">']
    t += [f'<text x="{X(k):.0f}" y="200" class="fx">{k}</text>' for k in RATES]
    t += [f'<text x="34" y="{Y(v) + 4:.0f}" class="fy">{v:.0f}</text><line x1="40" x2="290" y1="{Y(v):.0f}" y2="{Y(v):.0f}" class="fg"/>' for v in (3, 4)]
    t += [f'<line x1="40" x2="290" y1="{ref:.1f}" y2="{ref:.1f}" class="fr"/>', f'<polyline points="{line(s)}" class="fs"/>', f'<polyline points="{line(f)}" class="ff"/>']
    t += [f'<circle cx="{X(k):.0f}" cy="{Y(q):.1f}" r="4" class="ds"/>' for k, q in zip(RATES, s)] + [f'<circle cx="{X(k):.0f}" cy="{Y(q):.1f}" r="{7 if k == first else 4}" class="df"/>' for k, q in zip(RATES, f)]
    k, q = {"speech": (80, f[1]), "mixed": (96, f[2]), "music": (96, f[2])}[cat]
    dx, dy = {"speech": (14, 46), "mixed": (10, 60), "music": (10, 52)}[cat]
    note = "，沒追上" if cat == "music" else "，差一點" if cat == "mixed" else ""
    key = f'<line x1="{X(k):.0f}" y1="{Y(q) + 6:.1f}" x2="{X(k) + dx:.0f}" y2="{Y(q) + dy:.1f}" class="fl"/><text x="{X(k) + dx + 26:.0f}" y="{Y(q) + dy + 14:.1f}" class="fk">{k}：{q:.2f}{note}</text>'
    t += [f'<text x="{X(64) + 10:.0f}" y="{Y(s[0]) + 4:.1f}" class="ls">LAME</text><text x="290" y="13" class="fn">LAME 128：{s[-1]:.2f}</text>{key}<text x="{X(64) + 2:.0f}" y="{Y(f[0]) - 12:.1f}" class="lf">FLAME</text></svg>']
    html.append(f"<div><h4>{name}</h4>{''.join(t)}</div>")
    print(name, "FLAME", [round(v, 3) for v in f], "LAME", [round(v, 3) for v in s], "首次追上 LAME 128：", first)
(OUT / "lines.html").write_text("\n".join(html))

CLIP, SEC = "mix2", 5
ref, sr = sf.read(f"/work/data/wav/{CLIP}.wav", always_2d=True)
paths = {"orig": None, "stock64": "stock", "flame64": "flame"}
found = sorted(p.name for p in Path("/work/out/stereo").glob(f"*{CLIP}*64*"))
print(found)
for key, enc in paths.items():
    x = ref if enc is None else sf.read(next(p for p in Path("/work/out/stereo").glob(f"*{CLIP}*") if enc in p.name and "64" in p.name and "auto" not in p.name), always_2d=True)[0]
    x = x[sr * 3 : sr * (3 + SEC), 0]
    n, W, H = 2048, 720, 300
    w = np.hanning(n)
    cols = [np.abs(np.fft.rfft(x[int((len(x) - n) * i / W) :][:n] * w))[: int(20000 / sr * n)] for i in range(W)]
    db = np.clip((20 * np.log10(np.array(cols).T + 1e-6) + 50) / 85, 0, 1)
    img = db[(np.arange(H) / H * db.shape[0]).astype(int)][::-1]
    for name, lo, hi in (("", (238, 241, 243), (15, 78, 117)), ("-dark", (34, 39, 45), (130, 196, 236))):
        lo, hi = np.array(lo), np.array(hi)
        Image.fromarray((lo + (hi - lo) * img[..., None]).astype(np.uint8)).save(OUT / f"spec-{key}{name}.webp", quality=72)
