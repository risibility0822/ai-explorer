// 採用規則的保留測試：不用本集的題目，改用設定好的假評審，看「取窄的」範圍有沒有蓋到真實分數。
// 用法（沙盒）：node lab/coverage.js [次數]。真實分數、抓錯率、放行對的比例都是設定值，總題數 1,000。
require('../engine.js');
const E = globalThis.JudgeEngine, REPS = +(process.argv[2] || 4000), N = 1000;
let s = 99;
const rnd = () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const out = [];
for (const truth of [0.5, 0.75, 0.9]) for (const [sens, spec] of [[0.97, 0.15], [0.95, 0.5], [0.95, 0.85]]) for (const m of [30, 50, 100, 200]) {
  let hit = 0, human = 0, wins = 0;
  for (let k = 0; k < REPS; k++) {
    const rows = Array.from({ length: N }, (_, i) => { const h = rnd() < truth, j = rnd() < (h ? sens : 1 - spec); return { judge: j ? 'pass' : 'fail', human: i < m ? (h ? 'pass' : 'fail') : null }; });
    const a = E.analyse(rows);
    if (a.best.low <= truth && truth <= a.best.high) hit++;
    if (a.human.low <= truth && truth <= a.human.high) human++;
    if (a.fixedWins) wins++;
  }
  out.push({ truth, passRight: sens, catchWrong: spec, m, coverage: hit / REPS, humanOnly: human / REPS, used: wins / REPS });
}
console.log(JSON.stringify({ reps: REPS, lowest: Math.min(...out.map((r) => r.coverage)), rows: out }));
