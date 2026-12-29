// 把一筆正確答案從每一個字元切斷，交給 jsonrepair 硬補，看幾次會「通過格式檢查但內容不對」
import fs from 'node:fs';
import { isDeepStrictEqual as same } from 'node:util';
import { compile, patchTrap } from './engine.mjs';
import { EMAILS, SCHEMAS } from './emails.mjs';
const S = { type: 'string' };
const { optional } = SCHEMAS;
const list = { type: 'object', properties: { items: { type: 'array', items: { type: 'object', properties: { sku: S, qty: { type: 'integer' }, note: S }, required: ['sku', 'qty', 'note'], additionalProperties: false } } }, required: ['items'], additionalProperties: false };
const order = (n) => ({ items: Array.from({ length: n }, (_, i) => ({ sku: `SKU-${1042 + i * 7}`, qty: 12 + i * 3, note: i % 2 ? 'gift wrap' : 'ship by Friday' })) });
const full = EMAILS.slice(0, 8).map((x) => x.truth);
const lastText = { ...SCHEMAS.required, properties: { demo_requested: { type: 'boolean' }, name: S, email: S, plan_interest: S } };
const reorder = ({ demo_requested, ...r }) => ({ demo_requested, ...r });
const cases = {
  '四個欄位全部必填（官方範例）': [SCHEMAS.required, full],
  '同樣四欄，最後一欄換成文字': [lastText, full.map(reorder)],
  '只有名字必填，其他選填': [optional, full],
  '一張五筆的訂單清單': [list, [3, 4, 5, 6, 7].map(order)],
};
const res = {};
for (const [name, [schema, docs]] of Object.entries(cases)) {
  const v = compile(schema); let cuts = 0, pass = 0, wrong = 0; const samples = [];
  for (const d of docs) {
    if (!v(d)) throw new Error('標準答案不合 schema');
    const t = JSON.stringify(d);
    for (let k = 1; k < t.length; k++) {
      cuts++; const p = patchTrap(t.slice(0, k), v);
      if (p?.passes) { pass++; if (!same(p.value, d)) { wrong++; if (wrong % 60 === 1) samples.push([t.slice(0, k), p.value]); } }
    }
  }
  res[name] = { cuts, pass, wrong, wrongPct: +(wrong / cuts * 100).toFixed(1), samples: samples.slice(0, 4) };
}
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/cut_test.json', JSON.stringify(res, null, 1));
for (const [k, r] of Object.entries(res)) console.log(k, r.cuts, r.pass, r.wrong, r.wrongPct + '%');
