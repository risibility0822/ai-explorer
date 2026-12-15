// 看 dizione（JS 版）的 phonemize / analyse 輸出長什麼樣
import { readFileSync } from "node:fs";
import { readGGUF, TinyVoca } from "/work/src/tiny-voca/js/tiny-voca.js";
import { fromGGUF } from "/work/src/tiny-voca/js/dizione/engine.js";
const file = readGGUF(new Uint8Array(readFileSync("/work/models/gguf/tiny-voca-js.gguf")).buffer);
const ph = await fromGGUF(file);
const text = process.argv[2] || "Muhammed Nazeem trained tiny-voca for $9.56 on Dec. 3rd, 2026.";
const r = ph.phonemize(text);
console.log(Object.keys(r));
console.log(JSON.stringify({ids: r.ids, symbols: r.symbols, stress: r.stress}));
for (const [kind, v] of ph.analyse(text)) {
  if (kind === "punct") console.log("P", v);
  else for (const u of v) console.log("U", JSON.stringify(Object.fromEntries(Object.entries(u).map(([k,x])=>[k, Array.isArray(x)? x.join(' '): x]))));
}
const voca = new TinyVoca(file);
const t0 = performance.now();
const out = voca.synthesize(r.ids, r.stress, { voice: "M2" });
console.log("ms", (performance.now()-t0).toFixed(0), "samples", out.audio.length, "durations", Array.from(out.durations).join(","));
