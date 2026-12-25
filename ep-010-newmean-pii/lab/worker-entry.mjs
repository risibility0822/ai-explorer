// 頁面的背景執行緒：模型在這裡跑，畫面不會卡住。所有檔案都從本集資料夾讀。
import { createRedactor, mask, restore } from "./core.mjs";
const base = new URL("./", self.location.href).href, ready = {};
const get = async (url, opts) => {
  // 兩種大小用同一份詞表，只放一份；GitHub Pages 剛部署完第一次抓大檔可能失敗，所以重試
  const u = url.endsWith("tokenizer.web.json") ? base + "models/tokenizer.web.json" : url;
  for (let i = 0; ; i++) {
    try { const r = await fetch(u, opts); if (r.ok || i >= 3) return r; } catch (e) { if (i >= 3) throw e; }
    await new Promise((ok) => setTimeout(ok, 600 * (i + 1)));
  }
};
const load = (size) => (ready[size] ??= createRedactor({
  size, modelUrl: `${base}models/${size}/`, fetch: get,
  onProgress: (p) => { if (p.file.startsWith("model")) postMessage({ type: "progress", size, loaded: p.loaded, total: p.total }); },
}).catch((e) => { delete ready[size]; throw e; }));
self.onmessage = async ({ data: { id, op, ...a } }) => {
  try {
    let out;
    if (op === "load") { const r = await load(a.size); out = r.info; }
    if (op === "mask") { const r = await load(a.size); const t = performance.now(); out = await mask(r, a.text, a); out.ms = performance.now() - t; }
    if (op === "restore") out = restore(a.reply, a.entries, a);
    postMessage({ id, out });
  } catch (e) { postMessage({ id, error: String(e?.message ?? e) }); }
};
