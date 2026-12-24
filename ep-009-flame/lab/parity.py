"""兩件事，都用頁面本身的程式（真的 Chromium）：

parity  頁面用 JS 重寫的 DPDFNet 前後處理，跟官方 Python 套件 dpdfnet 的輸出差多少；分段平行跑有沒有接縫問題
speed   編 5 分鐘聲音要幾秒（FLAME 與原版 LAME，各 3 次取中位數）、10 分鐘檔案整套流程、降噪 2 分鐘要多久
用法（沙盒裡）：python parity.py parity|speed <網站根目錄>
"""
import base64
import functools
import http.server
import json
import statistics
import sys
import threading
import time
from pathlib import Path

import numpy as np
import soundfile as sf

SPEECH = ["sp7", "sp2", "sp3", "sp4", "sp5", "sp6", "sp9", "sp12"]


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a) -> None:
        pass


def speech(seconds: int) -> np.ndarray:
    x = np.concatenate([sf.read(f"/work/data/wav/{n}.wav", always_2d=True)[0][:, 0] for n in SPEECH])
    n = seconds * 44100
    return np.tile(x, n // len(x) + 1)[:n].astype(np.float32)


def open_page(p, root: str):
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=root))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    page = p.chromium.launch(args=["--disable-dev-shm-usage", "--no-sandbox"]).new_page()
    page.goto(f"http://127.0.0.1:{srv.server_port}/ep-009-flame/")
    page.evaluate("window.__qaReady")
    page.evaluate("""() => { window.f32 = b => { const a = Uint8Array.from(atob(b), c => c.charCodeAt(0)); return new Float32Array(a.buffer); };
      window.b64 = f => { const u = new Uint8Array(f.buffer, f.byteOffset, f.byteLength); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); }; }""")
    return page


def snr(ref: np.ndarray, x: np.ndarray) -> float:
    return float(10 * np.log10((ref**2).sum() / ((ref - x) ** 2).sum()))


def enc(x: np.ndarray) -> str:
    return base64.b64encode(x.astype(np.float32).tobytes()).decode()


def parity(page) -> dict:
    import dpdfnet
    import soxr

    model, out = "dpdfnet2_48khz_hr", {}
    for name, sec in (("sp7", None), ("8 段人聲接起來", 100)):
        x = speech(sec) if sec else sf.read("/work/data/wav/sp7.wav", always_2d=True)[0][:, 0].astype(np.float32)
        x48 = soxr.resample(x, 44100, 48000, "VHQ").astype(np.float32)
        off = dpdfnet.enhance(x48, sample_rate=48000, model=model, onnx_path="/work/models/dpdfnet2_48khz_hr.onnx")
        js = np.frombuffer(base64.b64decode(page.evaluate("""async b => { const w = new Worker('worker.js?v=1'), init = await fetch('dpdfnet-init.json').then(r => r.json()), st = new Float32Array(init.size);
          st.set(init.erb, 0); st.set(init.spec, init.erb.length); const model = await fetch('dpdfnet2_48khz_hr.onnx').then(r => r.arrayBuffer());
          return new Promise((ok, no) => { w.onmessage = ({ data }) => { if (data.error) no(new Error(data.error)); else if (data.out) { w.terminate(); ok(b64(data.out)); } }; w.postMessage({ id: 1, op: 'denoise', arg: { x: f32(b), model, init: st } }); }); }""", enc(x48))), np.float32)
        n = min(len(off), len(js)) - 4800
        row = {"seconds": len(x) / 44100, "worker_vs_official_snr_db": round(snr(off[:n], js[:n]), 1)}
        c = np.frombuffer(base64.b64decode(page.evaluate("async b => b64((await __flame.clean([f32(b)], 'full', () => {}))[0])", enc(x))), np.float32)
        o44 = soxr.resample(off, 48000, 44100, "VHQ")
        n = min(len(o44), len(c)) - 4410
        row["page_full_path_vs_official_snr_db"] = round(snr(o44[:n], c[:n]), 1)
        db = lambda v: 20 * np.log10(np.sqrt((v[: len(v) // 1024 * 1024].reshape(-1, 1024) ** 2).mean(1)) + 1e-9)
        for k, q in (("quiet_db", 5), ("loud_db", 90)):
            row[k] = [round(float(np.percentile(db(v), q)), 1) for v in (x, c)]
        out[name] = row
        print(name, row, flush=True)
    return out


def speed(page) -> dict:
    out = {}
    x = speech(300)
    for v in ("flame", "stock"):
        for ch, kbps in ((1, 80), (2, 96)):
            t = page.evaluate("""async ([b, v, n, kbps]) => { const a = f32(b), w = new Worker('worker.js?v=1'), t = [];
              for (let i = 0; i < 4; i++) { const t0 = performance.now(); await new Promise((ok, no) => { w.onmessage = ({ data }) => { if (data.error) no(new Error(data.error)); else if (data.out) ok(); }; w.postMessage({ id: i, op: 'encode', arg: { v, ch: n > 1 ? [a, a.map((s, j) => s * .8 + (a[j - 30] || 0) * .2)] : [a], sr: 44100, kbps } }); }); t.push(performance.now() - t0); }
              w.terminate(); return t.slice(1); }""", [enc(x), v, ch, kbps])
            out[f"{v}-{ch}ch-{kbps}k-5min"] = {"runs_s": [round(q / 1000, 2) for q in t], "median_s": round(statistics.median(t) / 1000, 2)}
            print(v, ch, kbps, out[f"{v}-{ch}ch-{kbps}k-5min"], flush=True)
    sf.write("/work/out/long10.wav", speech(600), 44100, subtype="PCM_16")
    sf.write("/work/out/long2.wav", speech(120), 44100, subtype="PCM_16")
    for f, den in (("long10", "off"), ("long2", "full")):
        page.set_checked(f"#fsClean input[value={den}]", True, force=True)
        page.evaluate("document.querySelector('#fsCancel').click()")
        t0 = time.perf_counter()
        page.set_input_files("#fsFile", f"/work/out/{f}.wav")
        page.wait_for_function("window.__flame.result && document.querySelector('#fsCancel').hidden", timeout=240000)
        r = page.evaluate("[__flame.result.sec, __flame.result.den, __flame.result.pick.kbps, __flame.result.ms / 1000, __flame.result.mp3.length, document.querySelector('#fsNote').textContent]")
        out[f"flow-{f}-{den}"] = {"wall_s": round(time.perf_counter() - t0, 1), "page": r}
        print(f, den, out[f"flow-{f}-{den}"], flush=True)
    return out


if __name__ == "__main__":
    from playwright.sync_api import sync_playwright

    with sync_playwright() as p:
        res = {"parity": parity, "speed": speed}[sys.argv[1]](open_page(p, sys.argv[2]))
        json.dump(res, open(f"/work/out/{sys.argv[1]}.json", "w"), indent=1, ensure_ascii=False)
