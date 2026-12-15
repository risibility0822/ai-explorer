"""JS 版（網頁用的 8 MB GGUF，Q8_0 權重）跟官方 ONNX（float32）對答案：同一串音素，算出的每個音素長度一不一樣。
聲音本身含隨機雜訊（兩邊各自抽），所以比長度與總樣本數。用法（沙盒 /work）：venv/bin/python ep/lab/parity.py"""
import json, numpy as np, onnxruntime as ort
rows = json.load(open("/work/out/js_ids.json"))
sess = ort.InferenceSession("/work/models/onnx/model.onnx", providers=["CPUExecutionProvider"])
one = lambda v: np.array([v], dtype=np.float32)
same, tok_total, tok_diff, max_frames = 0, 0, 0, 0
res = []
for r in rows:
    audio, dur = sess.run(None, {"tokens": np.array([r["ids"]], dtype=np.int64), "stress": np.array([r["stress"]], dtype=np.int64),
                                 "voice": np.array([1], dtype=np.int64), "speed": one(1.0), "pitch_shift": one(0.0), "pitch_range": one(1.0)})
    d = dur[0].tolist()
    diff = [abs(a - b) for a, b in zip(d, r["durations"])]
    tok_total += len(d); tok_diff += sum(x > 0 for x in diff); max_frames = max(max_frames, max(diff))
    same += d == r["durations"]
    res.append({"id": r["id"], "identical": d == r["durations"], "framesOnnx": sum(d), "framesJs": sum(r["durations"]), "maxDiffFrames": max(diff)})
summary = {"utterances": len(rows), "identicalDurations": same, "tokens": tok_total, "tokensDifferent": tok_diff, "maxDiffFrames": max_frames,
           "frameMs": round(256 / 24, 2), "onnxruntime": ort.__version__, "h01_lead": [r.get("lead") for r in rows if r["id"] == "h01"][0]}
json.dump({"summary": summary, "rows": res}, open("/work/out/parity.json", "w"), indent=1, ensure_ascii=False)
print(json.dumps(summary, ensure_ascii=False))
