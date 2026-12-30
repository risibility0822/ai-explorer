// 沙盒：產生頁面範例。都是模擬資料，真相已知；用種子 1、2、3… 往下找第一個符合條件的，所以是「挑出來的」，不代表常見程度
const fs = require('fs'); require('/work/engine.js'); const P = Paywall;
function make(seed, gap) { const r = P.rand(seed), q = .08 * 6.99 / 8.99 * (1 + gap); return Array.from({ length: 28 }, () => { const a = 280 + Math.floor(r() * 41), b = 280 + Math.floor(r() * 41); return [a, P.binom(a, .08, r), b, P.binom(b, q, r)]; }); }
function path(rows) { let c = [0, 0, 0, 0]; return rows.map((x) => { c = c.map((v, i) => v + x[i]); return P.compare(c[0], c[1], 6.99 * .85, c[2], c[3], 8.99 * .85); }); }
const line = P.simulate({ p: .08, oldPrice: 6.99, newPrice: 8.99, days: Array(28).fill([300, 300]), looks: [...Array(28).keys()] }).strict;
let fake, real;
for (let s = 1; !fake; s++) { const rows = make(s, 0), p = path(rows), i = p.findIndex((x) => x.verdict === 'SHIP' || x.verdict === 'BACK'); if (i > 5 && i < 14 && p[i].verdict === 'SHIP' && p.every((x) => x.small || Math.abs(x.z) < line - .1) && p[27].verdict === 'HOLD' && Math.abs(p[27].z) < .7) fake = { seed: s, day: i + 1, rows }; }
for (let s = 1; !real; s++) { const rows = make(s, .2), p = path(rows), i = p.findIndex((x) => !x.small && x.z > line + .1); if (i > 10 && i < 20 && p.slice(i).every((x) => x.z > line + .1)) real = { seed: s, day: i + 1, rows }; }
fs.writeFileSync('out/examples.js', '/* lab/make_examples.js 產生：模擬資料，真相已知 */\nwindow.EXAMPLES=' + JSON.stringify({ fake, real }) + ';\n');
for (const e of [fake, real]) { const p = path(e.rows); console.log(e.seed, e.day, p.map((x) => x.verdict[0] + x.z.toFixed(1)).join(' ')); console.log(p[e.day - 1].r2 / p[e.day - 1].r1 - 1, p[27].r2 / p[27].r1 - 1); }
