"""從 archive.org 用 HTTP Range 只抓 WAV 的一小段（不下載整集）。

輸出 clips/*.wav 與 clips.json（出處網址、授權、起點、SHA-256，以及三個頻帶的能量，用來看原檔是不是從 MP3 轉來的）。
"""
import hashlib
import json
import struct
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import soundfile as sf

OUT = Path("clips")
OUT.mkdir(exist_ok=True)
SEC = 15
BY = "CC BY-SA 4.0"
SPEECH = [("hpr4803", 600), ("hpr4802", 500), ("hpr4801", 400), ("hpr4796", 150), ("hpr4797", 700), ("hpr4795", 400),
          ("hpr4792", 600), ("hpr4811", 500), ("hpr4787", 400), ("hpr4785", 400), ("hpr4789", 120), ("hpr4749", 900)]
INTRO = [("hpr4803", 2), ("hpr4749", 4)]
JOBS = [(f"sp{k + 1}", "speech", i, f"{i}.wav", at, BY) for k, (i, at) in enumerate(SPEECH)]
JOBS += [(f"intro{k + 1}", "mixed", i, f"{i}.wav", at, BY) for k, (i, at) in enumerate(INTRO)]


def get(item, file, a, b):
    u = f"https://archive.org/download/{item}/" + urllib.parse.quote(file)
    r = urllib.request.Request(u, headers={"User-Agent": "curl/8", "Range": f"bytes={a}-{b}"})
    with urllib.request.urlopen(r, timeout=60) as f:
        assert f.status == 206, f.status
        return f.read()


def one(job):
    name, cat, item, file, at, lic = job
    try:
        h, p = get(item, file, 0, 65535), 12
        while True:
            cid, n = h[p:p + 4], struct.unpack("<I", h[p + 4:p + 8])[0]
            if cid == b"fmt ":
                _, ch, sr, _, al, bits = struct.unpack("<HHIIHH", h[p + 8:p + 24])
            if cid == b"data":
                off = p + 8
                break
            p += 8 + n + (n & 1)
        a = off + int(at * sr) * al
        raw = get(item, file, a, a + SEC * sr * al - 1)
        if bits == 16:
            x = np.frombuffer(raw, "<i2").reshape(-1, ch) / 32768
        else:
            b = np.frombuffer(raw, "u1").reshape(-1, 3).astype(np.int32)
            x = (((b[:, 2] << 24) | (b[:, 1] << 16) | (b[:, 0] << 8)) >> 8).reshape(-1, ch) / 8388608
        if ch == 1:
            x = np.repeat(x, 2, 1)
        w = OUT / f"{name}.wav"
        sf.write(w, x, sr, subtype="PCM_16")
        spec, f = np.abs(np.fft.rfft(x[:, 0])) ** 2, np.fft.rfftfreq(len(x), 1 / sr)
        band = lambda lo, hi: round(float(10 * np.log10(spec[(f >= lo) & (f < hi)].mean() + 1e-20)), 1)
        return dict(name=name, category=cat, item=f"https://archive.org/details/{item}", file=file, start=at, sec=SEC, sr=sr,
                    src_channels=ch, bits=bits, license=lic, dual_mono=bool(np.array_equal(x[:, 0], x[:, 1])),
                    rms_db=round(float(20 * np.log10(np.sqrt((x ** 2).mean()) + 1e-9)), 1),
                    b1_4k=band(1000, 4000), b12_15k=band(12000, 15000), b17_20k=band(17000, 20000),
                    sha256=hashlib.sha256(w.read_bytes()).hexdigest())
    except Exception as e:
        return dict(name=name, item=item, error=repr(e)[:200])


if __name__ == "__main__":
    with ThreadPoolExecutor(6) as p:
        rows = list(p.map(one, JOBS))
    json.dump(rows, open("clips.json", "w"), indent=1, ensure_ascii=False)
    for r in rows:
        print({k: v for k, v in r.items() if k not in ("sha256", "license", "item", "file", "sec")})
