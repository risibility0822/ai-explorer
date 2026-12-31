// 做頁面的兩個範例：從沒看過的 140 句裡挑幾句接起來，用頁面同一支引擎先跑好。挑法見 README（挑過的，不代表平均）。
// 用法：node make_sample.js
const { engine, wav, writeWav, clips, babble, E } = require("./common.js"), fs = require("fs"), zlib = require("zlib");
const PICK = { clear: (process.env.CLEAR || "177,130,81,135").split(",").map(Number), noisy: (process.env.NOISY || "131,194,99").split(",").map(Number) };
(async () => {
  const e = await engine(), all = clips(999), out = {};
  for (const [k, ids] of Object.entries(PICK)) {
    const parts = [new Float32Array(8000)], refs = [];
    for (const i of ids) { const x = wav(all[i].file); let p = 0; for (const v of x) p = Math.max(p, Math.abs(v)); parts.push(x.map(v => v / p * .8), new Float32Array(6400)); refs.push(all[i].raw); }
    let x = Float32Array.from(parts.flatMap(p => Array.from(p))); if (k === "noisy") { x = babble(x, ids[0], all, 10); let p = 0; for (const v of x) p = Math.max(p, Math.abs(v)); x = x.map(v => v / p * .9); }
    writeWav(`out/sample-${k}.wav`, x);
    const pcm = wav(`out/sample-${k}.wav`), t = performance.now(), words = e.transcribe(pcm, { lang: "zh-Hant", beam: 1 }), others = E.PASSES.map(s => e.transcribe(E.stretch(pcm, s), { lang: "zh-Hant", beam: 1 }));
    out[k] = { name: k === "clear" ? "範例：安靜的房間" : "範例：背景有人講話", wav: `sample-${k}.wav`, seconds: pcm.length / E.SR, refs, ids, words, doubts: E.doubts(words, others) };
    console.log(k, out[k].seconds, ((performance.now() - t) / 1000).toFixed(1) + "s"); refs.forEach(r => console.log("  原稿", r));
    console.log(E.toCues(words).map(c => c.text).join(" / ")); for (const d of out[k].doubts) console.log("  可疑", words.slice(d.from, d.to).map(w => w.text).join(""), "→", d.alts.join("｜"));
  }
  // 文章裡的三次對照圖：同一句，三種語速各聽到什麼
  const trio = [177, 130, 81].map(i => { const x = wav(all[i].file), h = s => e.transcribe(E.stretch(x, s), { lang: "zh-Hant", beam: 1 }).map(w => w.text).join(""); return { id: i, ref: all[i].raw, slow: h(.8), normal: h(1), fast: h(1.5) }; });
  console.log(trio); fs.writeFileSync("out/trio.json", JSON.stringify(trio, null, 1));
  fs.writeFileSync("out/samples.json", JSON.stringify(out));
})();
