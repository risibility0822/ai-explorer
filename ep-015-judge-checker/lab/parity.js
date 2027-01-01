// 讀 stdin 的表格，印出 engine.js 的結果。由 parity.py 呼叫。
require('../engine.js');
const E = globalThis.JudgeEngine;
const cases = JSON.parse(require('fs').readFileSync(0, 'utf8'));
console.log(JSON.stringify(cases.map(([tp, fn, fp, tn, tpass, nt, h]) => {
  const c = E.corrected(tp, fn, fp, tn, tpass, nt), k = E.kappa(tp, fn, fp, tn);
  const b = E.budget(c.p, nt, c.spec, c.m0, c.sens, c.m1, h);
  return [c.value, c.low, c.high, c.reliable ? 1 : 0, k.value, k.low, k.high, ...E.wilson(tp + fn, tp + fn + fp + tn),
    b ? b.pass : -1, b ? b.fail : -1];
})));
