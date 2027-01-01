// 修正有沒有用？拿 1,000 題真的有人工標記的題目，假裝只標了 m 題，重複抽很多次。
// 用法（沙盒）：node lab/simulate.js out/2B-noref.jsonl [次數]
// 每次隨機抽 m 題當「人標過的」，其餘題目只有評審的判定；跟 1,000 題全標的真實通過率比。
// 用的是頁面同一支 engine.js。
require('../engine.js');
const fs = require('fs');
const E = globalThis.JudgeEngine;
const file = process.argv[2], REPS = +(process.argv[3] || 4000);
const all = fs.readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse).filter((r) => r.judge);

// mulberry32：固定種子，重跑結果一樣
let s = 20270101;
const rnd = () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const med = (a) => { a.sort((x, y) => x - y); return a.length ? a[a.length >> 1] : null; };
const r3 = (x) => x === null ? null : Math.round(x * 1000) / 1000;

function run(rows, m) {
  const truth = rows.filter((r) => r.human === 'pass').length / rows.length;
  const got = { human: [], fixed: [], rule: [] }, hit = { human: 0, fixed: 0, rule: 0 }, err = { human: [], fixed: [], rule: [] };
  let none = 0, unreliable = 0, fixedWins = 0;
  const idx = rows.map((_, i) => i);
  for (let k = 0; k < REPS; k++) {
    for (let i = 0; i < m; i++) { const j = i + Math.floor(rnd() * (idx.length - i)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
    const pick = new Set(idx.slice(0, m));
    const a = E.analyse(rows.map((r, i) => ({ judge: r.judge, human: pick.has(i) ? r.human : null })));
    const f = a.fixed;
    const put = (name, x) => { got[name].push(x.high - x.low); err[name].push(Math.abs(x.value - truth)); if (x.low <= truth && truth <= x.high) hit[name]++; };
    put('human', a.human);
    if (!f || Number.isNaN(f.low) || Number.isNaN(f.value)) none++; else put('fixed', f);
    if (f && !f.reliable) unreliable++;
    if (a.fixedWins) fixedWins++;
    put('rule', a.best);
  }
  const line = (n) => ({ width: r3(med(got[n])), error: r3(med(err[n])), coverage: r3(hit[n] / got[n].length) });
  return { m, human: line('human'), fixed: line('fixed'), narrower: line('rule'),
    fixedNarrowerShare: r3(fixedWins / REPS), noFixed: r3(none / REPS), unreliable: r3(unreliable / REPS) };
}

const c = { tp: 0, fn: 0, fp: 0, tn: 0 };
for (const r of all) c[r.human === 'pass' ? (r.judge === 'pass' ? 'tp' : 'fn') : (r.judge === 'pass' ? 'fp' : 'tn')]++;
const n = all.length;
console.log(JSON.stringify({
  file, items: n, reps: REPS, table: c, truth: r3((c.tp + c.fn) / n), judgeSays: r3((c.tp + c.fp) / n),
  agreement: r3((c.tp + c.tn) / n), falsePass: r3(c.fp / (c.fp + c.tn)), falseFail: r3(c.fn / (c.tp + c.fn)), kappa: r3(E.kappa(c.tp, c.fn, c.fp, c.tn).value),
  results: [30, 50, 100, 200, 400].map((m) => run(all, m)),
}, null, 1));
