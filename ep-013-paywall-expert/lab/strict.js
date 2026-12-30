// 沙盒：(1) 頁面的模擬跟 simulate.py（跑原版 pw.py）比；(2) 加嚴線用一組種子算、換另一組種子驗證，看它擋住多少誤判、要多等幾天
const fs = require('fs'); require('/work/engine.js');
const base = { p: .08, oldPrice: 6.99, newPrice: 8.99, runs: 20000 };
const days = (n, d) => Array.from({ length: n }, () => [d, d]), every = (n, s) => Array.from({ length: n }, (_, i) => i).filter((i) => (i + 1) % s === 0);
const out = { check: {}, strict: [] };
for (const [k, looks] of [['once', [27]], ['weekly', every(28, 7)], ['daily', every(28, 1)]]) out.check[k] = Paywall.simulate({ ...base, days: days(28, 300), looks, seed: 100 });
for (const [n, d] of [[14, 300], [28, 300], [28, 1000], [56, 150]]) {
  const cfg = { ...base, days: days(n, d), looks: every(n, 1) };
  const lines = [1, 2, 3, 4, 5].map((s) => Paywall.simulate({ ...cfg, runs: 4000, seed: s }).strict);
  const line = lines[0], row = { days: n, perDay: d, lines, line };
  for (const gap of [0, .1, .2]) row['gap' + gap] = { original: Paywall.simulate({ ...cfg, gap, seed: 900 }), strict: Paywall.simulate({ ...cfg, gap, line, seed: 900 }), onceAtEnd: Paywall.simulate({ ...cfg, gap, looks: [n - 1], seed: 900 }) };
  out.strict.push(row);
}
fs.writeFileSync('out/strict.json', JSON.stringify(out, null, 1));
const f = (x) => `漲${(100 * x.ship).toFixed(1)} 退${(100 * x.back).toFixed(1)} 停${x.stop.toFixed(1)}`;
for (const k in out.check) console.log(k, f(out.check[k]));
for (const r of out.strict) { console.log(r.days, r.perDay, r.lines.map((x) => x.toFixed(2)).join(' ')); for (const g of ['gap0', 'gap0.1', 'gap0.2']) console.log('  ', g, '原版每天看', f(r[g].original), '| 加嚴', f(r[g].strict), '| 最後看一次', f(r[g].onceAtEnd)); }
