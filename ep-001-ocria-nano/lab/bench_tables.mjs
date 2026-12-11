// 用 LiteParse WASM 2.23.3＋OCRia-nano v1.5.0（跟網頁同一個 wasm、同一組模型、同一個 ../grid.mjs）把 tables/*.png 讀成表格，跟 truth.json 逐格比對。
// 在沙盒裡跑（/work 對應本集資料夾）：node lab/bench_tables.mjs [dpi|-|auto] [次數]  → lab/out/bench-<dpi>.json
// auto＝網頁的做法：先用 200 dpi 讀，量字高，太大或太小就換 dpi 再讀一次（grid.mjs 的 nextDpi）
// 每張圖量兩種「排回表格」的方法：A. 本集的 grid.mjs（依座標分列分欄）；B. LiteParse 內建 LayoutNet 的 table／merged_table 區塊。
// 注意：這裡開了 layout:true（LayoutNet）才能比 B；網頁用 layout:false（少下載 27 MB），兩者讀到的文字段數一樣（見 out/browser-speed.json）。
import { readFile, writeFile, mkdir } from "node:fs/promises";
import init, { LiteParse, OcriaNano } from "@llamaindex/liteparse-wasm";
import { toGrid, toMarkdown, nextDpi, FIRST_DPI } from "../grid.mjs";
const auto = process.argv[2] === "auto", dpiArg = auto ? FIRST_DPI : process.argv[2] && process.argv[2] !== "-" ? +process.argv[2] : undefined, runs = +(process.argv[3] || 1);
await init({ module_or_path: await readFile(new URL(import.meta.resolve("@llamaindex/liteparse-wasm/liteparse_wasm_bg.wasm"))) });
const truth = JSON.parse(await readFile("lab/tables/truth.json", "utf8"));
const t0 = performance.now();
const ocria = await OcriaNano.fromUrl({ scripts: ["latin", "cjk"], layout: true });
const loadMs = Math.round(performance.now() - t0);
const parsers = new Map();
const parserAt = dpi => { if (!parsers.has(dpi)) parsers.set(dpi, LiteParse.withOcriaNano({ ocrEnabled: true, outputFormat: "markdown", extractBlocks: true, ...(dpi ? { dpi } : {}) }, ocria)); return parsers.get(dpi); };
const norm = s => String(s ?? "").replace(/\s+/g, "");
function lev(a, b) { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; }
// 先把讀出來的列跟正確答案的列對齊（OCR 整列漏掉時，後面的列不會全部錯位），再逐格比對
function align(want, got) {
  const m = want.length, n = got.length, sim = (a, b) => a.filter((c, i) => norm(c) && norm(c) === norm((b || [])[i])).length;
  const S = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) S[i][j] = Math.max(S[i - 1][j], S[i][j - 1], S[i - 1][j - 1] + sim(want[i - 1], got[j - 1]));
  const pick = new Array(m).fill(null);
  for (let i = m, j = n; i > 0 && j > 0;) {
    if (S[i][j] === S[i - 1][j - 1] + sim(want[i - 1], got[j - 1]) && sim(want[i - 1], got[j - 1]) > 0) { pick[i - 1] = got[j - 1]; i--; j--; }
    else if (S[i][j] === S[i - 1][j]) i--; else j--;
  }
  return pick;
}
function score(want, grid) {
  const rows = align(want, grid);
  let exact = 0, total = 0, chars = 0, edits = 0, digits = 0, digitsOk = 0; const wrong = [];
  want.forEach((row, ri) => row.forEach((cell, ci) => {
    const got = norm((rows[ri] || [])[ci]), w = norm(cell);
    total++; chars += w.length; edits += lev(w, got);
    if (got === w) exact++; else wrong.push({ row: ri, col: ci, want: cell, got: (rows[ri] || [])[ci] ?? null });
    if (/^\d$/.test(w)) { digits++; if (got === w) digitsOk++; }
  }));
  return { shape: [grid.length, Math.max(0, ...grid.map(r => r.length))], rowsMissing: rows.filter(r => !r).length, cellsExact: exact, cellsTotal: total, charAccuracy: +(1 - edits / chars).toFixed(4), singleDigitCells: digits, singleDigitOk: digitsOk, wrong: wrong.slice(0, 16) };
}
const report = { tool: "@llamaindex/liteparse-wasm 2.23.3 + OCRia-nano v1.5.0（latin+cjk, layout）", node: process.version, dpi: auto ? "auto（200 起，依字高調整）" : dpiArg ?? "預設（250）", imageDpi: "沒有 dpi 資訊，LiteParse 當成 150", scale: +((dpiArg ?? 250) / 150).toFixed(2), runs, loadModelsMs: loadMs, date: new Date().toISOString(), images: {} };
await mkdir("lab/out", { recursive: true });
for (const [name, t] of Object.entries(truth)) {
  const bytes = new Uint8Array(await readFile(`lab/tables/${name}.png`));
  const ms = []; let r;
  let used = dpiArg;
  for (let i = 0; i < runs; i++) {
    const s = performance.now(); used = dpiArg; r = await parserAt(used).parse(bytes);
    const again = auto && nextDpi(r.pages[0].textItems, used);
    if (again) { used = again; r = await parserAt(used).parse(bytes); }
    ms.push(performance.now() - s);
  }
  ms.sort((a, b) => a - b);
  const page = r.pages[0], want = [t.header, ...t.rows];
  const g = toGrid(page.textItems);
  const tbl = (page.blocks || []).find(b => b.kind === "table" || b.kind === "merged_table"); // LayoutNet 的表格（跨頁合併的叫 merged_table）
  const lgrid = tbl ? [...(tbl.header ? [tbl.header] : []), ...(tbl.rows || [])].map(row => row.map(c => c.text)) : [];
  const conf = page.textItems.map(x => x.confidence).filter(x => typeof x === "number");
  report.images[name] = {
    size: [t.header.length, t.rows.length + 1], dpiUsed: used ?? 250, textItems: page.textItems.length, loneDigitItems: page.textItems.filter(x => /^\d$/.test(norm(x.text))).length,
    minConfidence: conf.length ? +Math.min(...conf).toFixed(3) : null, medianMs: Math.round(ms[ms.length >> 1]), runsMs: ms.map(Math.round),
    gridMjs: { ...score(want, g.rows.map(row => row.map(c => c.text))), flagged: g.flagged, flaggedWrongCaught: 0 },
    layoutNet: { tableFound: !!tbl, blocks: (page.blocks || []).map(b => b.kind), ...score(want, lgrid) },
  };
  // 被標出來要確認的格子，有沒有蓋到真的讀錯的格子
  const aligned = align(want, g.rows.map(row => row.map(c => c.text)));
  // 被標記的格子：讀錯的算「抓到」，其實讀對的算「多標」
  let caught = 0, flaggedRight = 0;
  g.rows.forEach((row, ri) => { const key = aligned.findIndex(a => a && a.join("\u0001") === row.map(c => c.text).join("\u0001")); const tw = key >= 0 ? want[key] : null;
    row.forEach((c, ci) => { if (!c.flags.length) return; if (tw && norm(tw[ci]) === norm(c.text)) flaggedRight++; else caught++; }); });
  Object.assign(report.images[name].gridMjs, { flaggedWrongCaught: caught, flaggedButRight: flaggedRight });
  await writeFile(`lab/out/${name}-${auto ? "auto" : dpiArg ?? "default"}.md`, toMarkdown(g.rows) + "\n\n<!-- LiteParse markdown -->\n" + r.text);
  await writeFile(`lab/out/${name}-${auto ? "auto" : dpiArg ?? "default"}.items.json`, JSON.stringify(page.textItems.map(({ text, x, y, width, height, confidence }) => ({ text, x, y, width, height, confidence })), null, 0));
  const im = report.images[name];
  console.log(name, JSON.stringify({ dpi: im.dpiUsed, ms: im.medianMs, items: im.textItems, lone: im.loneDigitItems, grid: [im.gridMjs.shape, im.gridMjs.cellsExact + "/" + im.gridMjs.cellsTotal, im.gridMjs.singleDigitOk + "/" + im.gridMjs.singleDigitCells, "miss " + im.gridMjs.rowsMissing, "flag " + im.gridMjs.flagged + "（抓到錯 " + im.gridMjs.flaggedWrongCaught + "）"], layout: [im.layoutNet.tableFound, im.layoutNet.cellsExact + "/" + im.layoutNet.cellsTotal] }));
}
await writeFile(`lab/out/bench-${auto ? "auto" : dpiArg ?? "default"}.json`, JSON.stringify(report, null, 1));
