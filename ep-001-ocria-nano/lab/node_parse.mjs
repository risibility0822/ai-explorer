// 在沙盒裡用 Node 跑 LiteParse WASM＋OCRia-nano-1.5（跟網頁用的是同一個 wasm），量時間、存輸出
// 用法：node node_parse.mjs <圖片或 PDF>... （輸出寫到 out/<檔名>.md 與 out/timing.json）
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { basename } from "node:path";
import init, { LiteParse, OcriaNano } from "@llamaindex/liteparse-wasm";
const wasm = await readFile(new URL(import.meta.resolve("@llamaindex/liteparse-wasm/liteparse_wasm_bg.wasm")));
await init({ module_or_path: wasm });
const t0 = performance.now();
const ocria = await OcriaNano.fromUrl({ scripts: ["latin", "cjk"], layout: true });
const loadMs = performance.now() - t0;
const parser = LiteParse.withOcriaNano({ ocrEnabled: true, outputFormat: "markdown" }, ocria);
await mkdir("out", { recursive: true });
const timing = { loadModelsMs: Math.round(loadMs), files: {} };
for (const f of process.argv.slice(2)) {
  const bytes = new Uint8Array(await readFile(f));
  const runs = [];
  let md = "";
  for (let i = 0; i < 3; i++) { const s = performance.now(); const r = await parser.parse(bytes); runs.push(performance.now() - s); md = r.text; }
  runs.sort((a, b) => a - b);
  timing.files[basename(f)] = { medianMs: Math.round(runs[1]), runsMs: runs.map(Math.round) };
  await writeFile(`out/${basename(f)}.md`, md);
  console.log(`== ${basename(f)}  median ${Math.round(runs[1])} ms\n${md.slice(0, 600)}`);
}
await writeFile("out/timing.json", JSON.stringify(timing, null, 1));
console.log(JSON.stringify(timing));
