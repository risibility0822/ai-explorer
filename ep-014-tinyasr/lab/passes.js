// 頁面的安靜範例，三次各聽到什麼（圖 1）；再把聲音改動十萬分之幾，看哪些黃字會翻盤。
// 用法：node passes.js [WAV，預設 out/sample-clear.wav]
const { engine, wav, E } = require("./common.js"), fs = require("fs");
(async () => {
  const e = await engine(), pcm = wav(process.argv[2] || "out/sample-clear.wav"), hear = x => e.transcribe(x, { lang: "zh-Hant", beam: 1 });
  const go = x => { const w = hear(x), o = E.PASSES.map(s => hear(E.stretch(x, s))), t = a => a.map(v => v.text).join(""); return { normal: t(w), slow: t(o[0]), fast: t(o[1]), marks: E.doubts(w, o).map(d => t(w.slice(d.from, d.to)) + "→" + d.alts.join("|")) }; };
  // Chromium 把 16-bit 正數除以 32767 而不是 32768，差距就是這麼小
  const near = pcm.map(v => v > 0 ? v * 32768 / 32767 : v); let max = 0; pcm.forEach((v, i) => { max = Math.max(max, Math.abs(v - near[i])); });
  const r = { exact: go(pcm), maxDifference: max, nudged: go(near) }; fs.writeFileSync("out/passes.json", JSON.stringify(r, null, 1)); console.log(r);
})();
