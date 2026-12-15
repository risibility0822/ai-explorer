"""回聽檢查：用 faster-whisper（small.en，int8，CPU）把 tiny-voca 念出來的 30 句（M2）再聽寫回文字。
算兩件事：
1. 每個「要念的字」有沒有被聽回來（猜的字 vs 字典裡的字），依順序對齊（difflib），不是只看整句有沒有這個字。Whisper 聽不回來不一定是念錯（它也可能不會拼這個名字），是代理指標。
2. 我們從音素長度算出來的字幕時間，跟 Whisper 自己估的字開始時間差多少。
用法（沙盒 /work）：venv/bin/python ep/lab/roundtrip.py
"""
import difflib, json, re, statistics, time
from faster_whisper import WhisperModel
from num2words import num2words

run = json.load(open("/work/out/run.json"))
rows = [r for r in run["rows"] if r["voice"] == "M2"]
t0 = time.time()
model = WhisperModel("small.en", device="cpu", compute_type="int8", cpu_threads=4)
load_s = time.time() - t0

def norm_words(text):
    text = text.lower().replace("%", " percent").replace("$", " ")
    text = re.sub(r"(\d+)(st|nd|rd|th)\b", lambda m: num2words(int(m.group(1)), to="ordinal"), text)
    text = re.sub(r"\d+(\.\d+)?", lambda m: " " + num2words(float(m.group(0)) if "." in m.group(0) else int(m.group(0))) + " ", text)
    text = re.sub(r"[^a-z' ]+", " ", text.replace("-", " "))
    return [w for w in text.split() if w]

out, offsets = [], []
for r in rows:
    segs, _ = model.transcribe(f"/work/out/wav/{r['id']}-M2.wav", language="en", beam_size=5, word_timestamps=True, vad_filter=False)
    heard_words = []
    text = ""
    for s in segs:
        text += s.text
        for w in s.words or []:
            heard_words.append((w.word.strip(), w.start))
    hyp = norm_words(text)
    # 依順序對齊（difflib）：參考字要落在對得上的區塊裡才算聽回，同一句出現兩次的字不會互相頂替
    ref, owner = [], []
    for k, w in enumerate(r["words"]):
        for p in [p for p in re.split(r"[-\s]+", (w["text"] or "").lower()) if p]:
            ref.append(re.sub(r"[^a-z']", "", p)); owner.append(k)
    matched = set()
    for a, b, n in difflib.SequenceMatcher(None, ref, hyp, autojunk=False).get_matching_blocks():
        matched.update(range(a, a + n))
    items = []
    for k, w in enumerate(r["words"]):
        idx = [i for i, o in enumerate(owner) if o == k]
        items.append({"text": w["text"], "guessed": w["guessed"], "heard": bool(idx) and all(i in matched for i in idx)})
    # 時間：同一個字依序配對（只配完全相同、出現一次的字）
    ours = {}
    for w in r["words"]:
        ours.setdefault((w["text"] or "").lower(), []).append(w["start"])
    theirs = {}
    for word, st in heard_words:
        key = re.sub(r"[^a-z']", "", word.lower())
        theirs.setdefault(key, []).append(st)
    for k, v in ours.items():
        if len(v) == 1 and len(theirs.get(k, [])) == 1:
            offsets.append(abs(v[0] - theirs[k][0]))
    out.append({"id": r["id"], "kind": r["kind"], "text": r["text"], "whisper": text.strip(), "words": items})

def rate(sel):
    ws = [w for o in out for w in o["words"] if sel(o, w)]
    return {"words": len(ws), "heard": sum(w["heard"] for w in ws), "pct": round(100 * sum(w["heard"] for w in ws) / max(1, len(ws)), 1)}

summary = {
    "model": "faster-whisper small.en int8 (4 threads)", "loadSeconds": round(load_s, 1),
    "guessed": rate(lambda o, w: w["guessed"]),
    "dictionary_names_set": rate(lambda o, w: not w["guessed"] and o["kind"] == "names"),
    "all_not_guessed": rate(lambda o, w: not w["guessed"]),
    "by_kind": {k: rate(lambda o, w, k=k: o["kind"] == k) for k in ["plain", "numbers", "names", "homographs"]},
    "missed_not_guessed": [(o["id"], w["text"]) for o in out for w in o["words"] if not w["heard"] and not w["guessed"]],
    "missed_guessed": [(o["id"], w["text"]) for o in out for w in o["words"] if not w["heard"] and w["guessed"]],
    "heard_guessed": [(o["id"], w["text"]) for o in out for w in o["words"] if w["heard"] and w["guessed"]],
    "timing": {"pairs": len(offsets), "medianMs": round(1000 * statistics.median(offsets)), "p90Ms": round(1000 * sorted(offsets)[int(0.9 * len(offsets))]), "maxMs": round(1000 * max(offsets))},
    "date": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
}
json.dump({"summary": summary, "sentences": out}, open("/work/out/roundtrip.json", "w"), indent=1, ensure_ascii=False)
print(json.dumps(summary, ensure_ascii=False, indent=1))
for o in out: print(o["id"], "|", o["whisper"])
