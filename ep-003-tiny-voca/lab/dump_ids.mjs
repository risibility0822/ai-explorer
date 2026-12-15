// 把 30 句的音素 id、重音、JS 版算出的音素長度存起來，給 parity.py 跟官方 ONNX 對答案
import { readFileSync, writeFileSync } from "node:fs";
import { load, sentences } from "/work/ep/voiceover.js";
const engine = await load(new Uint8Array(readFileSync("/work/ep/lib/tiny-voca-js.gguf")).buffer);
const set = JSON.parse(readFileSync("/work/ep/lab/script_set.json", "utf8"));
const out = [];
for (const item of set) for (const s of sentences(item.text)) {
  const r = engine.phonemizer.phonemize(s);
  const { audio, durations } = engine.voca.synthesize(r.ids, r.stress, { voice: "M2" });
  out.push({ id: item.id, text: s, ids: r.ids, stress: r.stress, durations: Array.from(durations), samples: audio.length,
    lead: item.id === "h01" ? engine.phonemizer.analyse(s).flatMap(([k, u]) => k === "punct" ? [] : u.filter((x) => x.word === "lead").map((x) => ({ phones: x.phones.join(" "), source: x.source }))) : undefined });
}
writeFileSync("/work/out/js_ids.json", JSON.stringify(out));
console.log(out.length, "utterances");
