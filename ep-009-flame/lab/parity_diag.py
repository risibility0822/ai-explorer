"""降噪 parity 只有 30.8 dB，是移植寫錯，還是模型本身對微小誤差很敏感？

拿官方 Python 套件跟「輸入加上 -140 dB 的雜訊」「關掉最佳化」的自己比，看它自己會差多少。
"""
import json

import dpdfnet
import dpdfnet.onnx_backend as be
import numpy as np
import onnxruntime as ort
import soundfile as sf
import soxr

KW = dict(sample_rate=48000, model="dpdfnet2_48khz_hr", onnx_path="/work/models/dpdfnet2_48khz_hr.onnx")


def snr(a: np.ndarray, b: np.ndarray) -> float:
    n = len(a) - 4800
    return round(float(10 * np.log10((a[:n] ** 2).sum() / max(((a[:n] - b[:n]) ** 2).sum(), 1e-20))), 1)


x = soxr.resample(sf.read("/work/data/wav/sp7.wav", always_2d=True)[0][:, 0].astype(np.float32), 44100, 48000, "VHQ").astype(np.float32)
off = dpdfnet.enhance(x, **KW)
rng = np.random.default_rng(0)
out = {"same_input_again": snr(off, dpdfnet.enhance(x, **KW))}
for db in (-140, -120, -100):
    out[f"input_noise_{db}dB"] = snr(off, dpdfnet.enhance((x + rng.normal(0, 10 ** (db / 20), len(x))).astype(np.float32), **KW))


def plain(path):
    o = ort.SessionOptions()
    o.graph_optimization_level = ort.GraphOptimizationLevel.ORT_DISABLE_ALL
    return ort.InferenceSession(str(path), o, providers=["CPUExecutionProvider"])


be.create_cpu_session = plain
out["no_graph_optimization"] = snr(off, dpdfnet.enhance(x, **KW))
print(out)
json.dump(out, open("/work/out/parity_diag.json", "w"), indent=1)
