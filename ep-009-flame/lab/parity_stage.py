"""把降噪拆成三段，找出頁面跟官方差在哪：JS 的 STFT、WASM 的模型推論、JS 的 iSTFT。"""
import base64
import json
import sys

import dpdfnet
import numpy as np
import soundfile as sf
import soxr
from dpdfnet.audio import make_stft_config, postprocess_spec, preprocess_waveform
from dpdfnet.onnx_backend import build_runtime_model
from parity import enc, open_page, snr
from playwright.sync_api import sync_playwright

ONNX = "/work/models/dpdfnet2_48khz_hr.onnx"
x = soxr.resample(sf.read("/work/data/wav/sp7.wav", always_2d=True)[0][:, 0].astype(np.float32), 44100, 48000, "VHQ").astype(np.float32)
off = dpdfnet.enhance(x, sample_rate=48000, model="dpdfnet2_48khz_hr", onnx_path=ONNX)
cfg = make_stft_config(960)
spec = preprocess_waveform(np.pad(x, (0, 960)), cfg)[0]
JS = """async b => { importScripts = undefined; const x = f32(b), init = await fetch('dpdfnet-init.json').then(r => r.json()), st = new Float32Array(init.size); st.set(init.erb, 0); st.set(init.spec, init.erb.length);
  await new Promise(ok => { const s = document.createElement('script'); s.src = '../vendor/onnxruntime-web-1.31.1/ort.wasm.min.js'; s.onload = ok; document.head.append(s); });
  ort.env.wasm.numThreads = 1; ort.env.wasm.wasmPaths = new URL('../vendor/onnxruntime-web-1.31.1/', location.href).href;
  const s = await ort.InferenceSession.create(await fetch('dpdfnet2_48khz_hr.onnx').then(r => r.arrayBuffer()), { executionProviders: ['wasm'] });
  let state = new ort.Tensor('float32', st, [st.length]); const I = [], O = [];
  const y = await Engine.denoise(x, async sp => { I.push(sp.slice()); const r = await s.run({ spec: new ort.Tensor('float32', sp.slice(), [1, 1, 481, 2]), state_in: state }); state = r.state_out; O.push(r.spec_e.data.slice()); return r.spec_e.data; });
  const cat = a => { const o = new Float32Array(a.length * 962); a.forEach((v, i) => o.set(v, i * 962)); return b64(o); };
  return [cat(I), cat(O), b64(y)]; }"""
with sync_playwright() as p:
    a, b, c = (np.frombuffer(base64.b64decode(v), np.float32) for v in open_page(p, sys.argv[1]).evaluate(JS.replace("importScripts = undefined; ", ""), enc(x)))
ji, jo = a.reshape(-1, 481, 2), b.reshape(-1, 481, 2)


def native(sp: np.ndarray) -> np.ndarray:
    rt = build_runtime_model(ONNX)
    st, o = rt.init_state.copy(), []
    for f in sp:
        e, st = rt.session.run([rt.out_spec_name, rt.out_state_name], {rt.in_spec_name: f[None, None].astype(np.float32), rt.in_state_name: st})
        o.append(e[0, 0])
    return np.stack(o)


def full(r: np.ndarray, q: np.ndarray) -> float:
    return round(float(10 * np.log10((r**2).sum() / max(((r - q) ** 2).sum(), 1e-20))), 1)


n = min(len(spec), len(ji))
out = {"frames": [len(spec), len(ji)], "stft_js_vs_librosa": full(spec[:n], ji[:n]), "model_wasm_vs_native_same_input": full(native(ji), jo),
       "model_native_js_stft_vs_librosa_stft": full(native(spec)[:n], native(ji)[:n]), "istft_js_vs_official_same_spec": round(snr(postprocess_spec(jo[None], cfg)[: len(c) - 4800], c[: len(c) - 4800]), 1),
       "end_to_end": round(snr(off[:-4800], c[:-4800]), 1)}
print(out)
json.dump(out, open("/work/out/parity_stage.json", "w"), indent=1)
