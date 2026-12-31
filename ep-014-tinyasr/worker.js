// 辨識在背景執行緒跑，畫面才不會卡住。第一次用才下載模型（37 MB），之後留在記憶體。
importScripts("engine.js?v=1");
const E = self.CaptionEngine;
let engine = null;

async function get(url, onBytes) {
  for (let k = 0; ; k++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const rd = r.body.getReader(), parts = [];
      for (let c; !(c = await rd.read()).done;) { parts.push(c.value); if (onBytes) onBytes(c.value.length); }
      return new Blob(parts);
    } catch (e) {
      if (k >= 2) throw new Error("模型下載失敗，請確認網路後再按一次。");
      if (onBytes) onBytes(null);
      await new Promise(f => setTimeout(f, 1500));
    }
  }
}
const gunzip = async b => new Uint8Array(await new Response(b.stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());

async function boot() {
  if (engine) return;
  let got = 0;
  const total = 37248428, tick = n => { got = n === null ? 0 : got + n; postMessage({ type: "download", p: Math.min(1, got / total) }); };
  const [asr, vad, fast, plain] = await Promise.all([get("../vendor/tinyasr-0.1.0/zh.tzf.gz", tick), get("../vendor/tinyasr-0.1.0/silero_vad.onnx.gz"), get("../vendor/tinyasr-0.1.0/tinyasr-relaxed.wasm"), get("../vendor/tinyasr-0.1.0/tinyasr.wasm")]);
  const f = await fast.arrayBuffer(); // 新一點的指令集，結果一樣、比較快；瀏覽器不支援就用一般版
  const e = await E.createEngine(WebAssembly.validate(f) ? f : await plain.arrayBuffer());
  e.load(await gunzip(asr), await gunzip(vad));
  engine = e;
}

onmessage = async ({ data: m }) => {
  try {
    await boot();
    const t0 = performance.now(), opt = p => ({ lang: m.lang, beam: 1, onProgress: v => postMessage({ type: "progress", id: m.id, pass: p, p: v }) });
    const words = engine.transcribe(m.pcm, opt(1));
    postMessage({ type: "first", id: m.id, words });
    const others = words.length ? E.PASSES.map((s, i) => engine.transcribe(E.stretch(m.pcm, s), opt(i + 2))) : [];
    postMessage({ type: "done", id: m.id, doubts: E.doubts(words, others), seconds: (performance.now() - t0) / 1000 });
  } catch (e) { postMessage({ type: "error", id: m.id, text: String(e && e.message || e) }); }
};
