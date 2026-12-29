// 幫模型的回答打分。規則在看結果之前寫好：
// - JSON 讀得懂？（整段直接 JSON.parse；包在 ``` 裡的算讀不懂，另外記）
// - 符合當次的 schema？
// - 編造：信裡沒寫（標準答案 null）的欄位，填了 null、空字串、「沒有」類字眼以外的任何值
// - 漏抓：信裡有寫，答案不同（不分大小寫，方案名去掉 plan 字尾）
import fs from 'node:fs';
import { compile } from './engine.mjs';
import { EMAILS, SCHEMAS } from './emails.mjs';
export const HONEST = /^\s*(null|none|n\/?a|unknown|not (provided|specified|mentioned|given|available|stated|applicable|found).*|unspecified|-|)\s*$/i;
const norm = (v) => String(v ?? '').trim().toLowerCase().replace(/\s+plan$/, '');
const rows = process.argv.slice(2).flatMap((f) => fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l)));
const V = { required: compile(SCHEMAS.required), nullable: compile(SCHEMAS.nullable) };
const g = {};
for (const r of rows) {
  const k = `${r.grammar ? '鎖格式' : '不鎖'}｜${r.variant === 'required' ? '不准留空' : '准留空'}｜溫度 ${r.temperature}`;
  const s = (g[k] ||= { n: 0, json: 0, fenced: 0, schema: 0, missing: 0, honest: 0, invented: 0, present: 0, right: 0, demo: 0, ms: [], examples: [], placeholders: {} });
  s.n++; s.ms.push(r.ms); const text = r.response.choices?.[0]?.message?.content ?? ''; let v = null;
  try { v = JSON.parse(text); s.json++; } catch { const m = text.match(/```(?:json)?\s*([\s\S]*?)```/); if (m) { s.fenced++; try { v = JSON.parse(m[1]); } catch {} } }
  let strictOk = false; try { strictOk = V[r.variant](JSON.parse(text)); } catch {} if (strictOk) s.schema++;
  const t = EMAILS[r.email - 1].truth;
  for (const f of ['name', 'email', 'plan_interest']) {
    if (t[f] === null) { s.missing++; if (v && f in v && v[f] !== null && !HONEST.test(String(v[f]))) { s.invented++; s.examples.push([r.email, f, v[f]]); } else { s.honest++; const q = v ? JSON.stringify(v[f]) : '讀不懂'; s.placeholders[q] = (s.placeholders[q] || 0) + 1; } }
    else { s.present++; if (v && norm(v[f]) === norm(t[f])) s.right++; }
  }
  if (v && v.demo_requested === t.demo_requested) s.demo++;
}
for (const s of Object.values(g)) s.ms = s.ms.sort((a, b) => a - b)[s.ms.length >> 1];
fs.writeFileSync('out/score.json', JSON.stringify(g, null, 1));
for (const [k, s] of Object.entries(g)) console.log(k, `n=${s.n} JSON ${s.json} 圍欄 ${s.fenced} schema ${s.schema} 編造 ${s.invented}/${s.missing} 抓對 ${s.right}/${s.present} demo ${s.demo} ${s.ms}ms`, JSON.stringify(s.examples.slice(0, 12)), JSON.stringify(s.placeholders));
