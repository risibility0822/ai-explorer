// 找出慢在哪裡：同一張圖，比較 LayoutNet（表格模型）開關，以及渲染解析度（dpi；ocria-nano 預設 250，圖片存成 96 dpi）。
// 用法：node diag_speed.mjs <圖> [dpi|-] [both|layout|nolayout] [latin|latin,cjk]
import { readFile } from "node:fs/promises";
import init, { LiteParse, OcriaNano } from "@llamaindex/liteparse-wasm";
await init({ module_or_path: await readFile(new URL(import.meta.resolve("@llamaindex/liteparse-wasm/liteparse_wasm_bg.wasm"))) });
const img = process.argv[2] || "tables/zh-expense.png";
const bytes = new Uint8Array(await readFile(img));
const dpi = process.argv[3] && process.argv[3] !== "-" ? +process.argv[3] : undefined;
const scripts = (process.argv[5] || "latin,cjk").split(",");
for (const layout of ({ both: [false, true], nolayout: [false] }[process.argv[4]] || [true])) {
  let t = performance.now();
  const o = await OcriaNano.fromUrl({ scripts, layout });
  const load = Math.round(performance.now() - t);
  const p = LiteParse.withOcriaNano({ ocrEnabled: true, outputFormat: "markdown", extractBlocks: layout, ...(dpi ? { dpi } : {}) }, o);
  t = performance.now(); const r = await p.parse(bytes);
  console.log(JSON.stringify({ img, dpi: dpi ?? "預設", scripts, layout, loadMs: load, parseMs: Math.round(performance.now() - t), pages: r.pages.length, w: r.pages[0].width, h: r.pages[0].height, items: r.pages[0].textItems.length, blocks: (r.pages[0].blocks || []).map(b => b.kind) }));
  console.log(r.text.slice(0, 400));
}
