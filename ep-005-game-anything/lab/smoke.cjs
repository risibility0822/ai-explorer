const E=require('./engine.js');
const t=Date.now();
const m=E.train({n:768});
console.log('train ms',Date.now()-t, m.training);
for (const k of ['qLearning','greedy','random']) { const r=E.evaluate(m,k,{n:64}); console.log(k,r.wins,r.interval.map(x=>x.toFixed(3))); }
const up=require('./model-upstream.json');
console.log('upstream model via JS eval', E.evaluate(up,'qLearning',{n:64}).wins);
const p=E.playPolicy(m,'qLearning',700001); console.log(p.log.length,p.result,p.log[0]);
const g=E.newGame(700001); console.log(g.legal(), g.step('crate-half'), g.observe());
