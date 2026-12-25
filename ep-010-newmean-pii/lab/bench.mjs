// 沙盒裡用 Node 跑原版套件：四種大小 × 自己寫的測試信，記命中、漏掉、遮過頭和時間。
// 用法：node bench.mjs <測試信> <模型資料夾> <輸出.json>
import { readFileSync, writeFileSync } from "node:fs";
import { createRedactor, VERSION, MODEL_VERSION } from "@newmean-ai/pii";
const [, , setFile, modelDir, outFile] = process.argv;
const localFetch = async (url) => {
  const b = readFileSync(new URL(url).pathname);
  return new Response(b, { headers: { "content-length": String(b.length) } });
};
const rows = readFileSync(setFile, "utf8").split("\n").filter((l) => l && !l.startsWith("#")).map((l) => {
  const [id, lang, raw] = l.split("\t");
  let text = ""; const gold = []; let last = 0;
  for (const m of raw.matchAll(/«(\w+)\|([^»]+)»/g)) {
    text += raw.slice(last, m.index);
    gold.push({ start: text.length, end: text.length + m[2].length, label: m[1], value: m[2] });
    text += m[2]; last = m.index + m[0].length;
  }
  return { id, lang, text: text + raw.slice(last), gold };
});
// 對照組：只用規則（信箱、網址、電話、卡號、台灣身分證），代表「自己寫正規表達式」的做法
const RX = [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, /https?:\/\/[^\s，。]+/g, /\+?\(?\d[\d ()-]{7,}\d/g, /\b[A-Z][12]\d{8}\b/g];
const rules = (t) => RX.flatMap((r) => [...t.matchAll(r)].map((m) => ({ start: m.index, end: m.index + m[0].length, label: "RULE" })));
const score = (r, spans) => {
  const hit = new Uint8Array(r.text.length); for (const s of spans) hit.fill(1, s.start, s.end);
  const isPii = new Uint8Array(r.text.length);
  const gold = r.gold.map((g) => {
    isPii.fill(1, g.start, g.end);
    let n = 0, all = 0; for (let i = g.start; i < g.end; i++) if (!/[\s,.，。]/.test(r.text[i])) { all++; n += hit[i]; } // 空白和標點不計
    return { start: g.start, end: g.end, label: g.label, value: g.value, state: n === all ? "full" : n ? "part" : "miss", got: spans.filter((s) => s.start < g.end && s.end > g.start).map((s) => s.label) };
  });
  let over = 0, clean = 0; for (let i = 0; i < hit.length; i++) if (!isPii[i]) { clean++; over += hit[i]; }
  return { gold, over, clean };
};
const summarize = (items) => {
  const o = {};
  for (const lang of ["zh", "en"]) {
    const g = items.filter((x) => x.lang === lang).flatMap((x) => x.gold);
    const c = items.filter((x) => x.lang === `CLEAN-${lang}`);
    const by = {}; for (const x of g) { by[x.label] ??= { total: 0, full: 0, part: 0, miss: 0 }; by[x.label].total++; by[x.label][x.state]++; }
    o[lang] = { total: g.length, full: g.filter((x) => x.state === "full").length, part: g.filter((x) => x.state === "part").length, miss: g.filter((x) => x.state === "miss").length, cleanMessages: c.length, cleanTouched: c.filter((x) => x.over > 0).length, by };
  }
  return o;
};
const out = { sdk: VERSION, model: MODEL_VERSION, node: process.version, arch: process.arch, results: {} };
const run = async (name, detect) => {
  const items = [];
  for (const r of rows) { const spans = await detect(r.text); items.push({ id: r.id, lang: r.lang, text: r.text, spans, ...score(r, spans) }); }
  out.results[name] = { summary: summarize(items), items };
};
await run("rules", async (t) => rules(t));
for (const size of ["nano", "small", "medium", "large"]) {
  const t0 = performance.now();
  const red = await createRedactor({ size, modelUrl: `file://${modelDir}/${size}/`, fetch: localFetch, cache: false });
  const load = performance.now() - t0;
  await run(size, (t) => red.detect(t));
  const letter = rows.filter((r) => r.lang === "zh").slice(0, 8).map((r) => r.text).join("\n");
  const ms = []; for (let i = 0; i < 12; i++) { const t = performance.now(); await red.detect(letter + (i ? " ".repeat(i % 2) : "")); ms.push(performance.now() - t); }
  ms.sort((a, b) => a - b);
  Object.assign(out.results[size], { info: red.info, loadMs: load, letterChars: letter.length, medianMs: (ms[5] + ms[6]) / 2, runsMs: ms });
}
writeFileSync(outFile, JSON.stringify(out, null, 1));
for (const [k, v] of Object.entries(out.results)) for (const l of ["zh", "en"]) { const s = v.summary[l]; console.log(k, l, `全遮 ${s.full}/${s.total} 部分 ${s.part} 漏 ${s.miss} 乾淨句被碰 ${s.cleanTouched}/${s.cleanMessages}`, v.medianMs?.toFixed(1) ?? ""); }
