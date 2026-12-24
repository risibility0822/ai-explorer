"""做頁面要用的檔案：降噪模型的初始狀態（從 ONNX metadata 拿出來）、三段範例 FLAC，並估每段語音的底噪。"""
import json
from pathlib import Path

import numpy as np
import onnxruntime as ort
import soundfile as sf

OUT = Path("/work/out/assets")
(OUT / "examples").mkdir(parents=True, exist_ok=True)

m = ort.InferenceSession("/work/models/dpdfnet2_48khz_hr.onnx", providers=["CPUExecutionProvider"]).get_modelmeta().custom_metadata_map
nums = lambda k: [float(v) for v in m[k].split(",")]
init = {"size": int(m["state_size"]), "erb": nums("erb_norm_init"), "spec": nums("spec_norm_init")}
assert len(init["erb"]) == int(m["erb_norm_state_size"]) and len(init["spec"]) == int(m["spec_norm_state_size"])
(OUT / "dpdfnet-init.json").write_text(json.dumps(init))

for p in sorted(Path("/work/data/wav").glob("*.wav")):
    x, sr = sf.read(p, always_2d=True)
    f = x[: len(x) // 1024 * 1024, 0].reshape(-1, 1024)
    db = 20 * np.log10(np.sqrt((f**2).mean(1)) + 1e-9)
    print(p.stem, "安靜時 dB", round(float(np.percentile(db, 5)), 1), "說話時 dB", round(float(np.percentile(db, 90)), 1))

for src, dst in (("sp7", "talk"), ("mix2", "bed"), ("mu4", "orchestra")):
    x, sr = sf.read(f"/work/data/wav/{src}.wav", always_2d=True)
    if np.array_equal(x[:, 0], x[:, 1]):
        x = x[:, 0]
    sf.write(OUT / "examples" / f"{dst}.flac", x, sr, subtype="PCM_16")
