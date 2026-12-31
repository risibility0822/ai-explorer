// 語速、雜音、開頭被剪掉：各種錄音錯幾個字、漏幾個字。
// 用法：node speed.js <條件> <beam> <句數>；條件＝x1 x1.5 x2（變速）、db15 db10 db5（背景 4 人講話）、db10n10（背景 10 人）、cut（一開頭就是人聲）、joined15（6 句去停頓黏起來再 1.5 倍）
const { engine, wav, stretch, errors, clips, babble, rms, E } = require("./common.js"), fs = require("fs");
const [cond, beam, limit] = [process.argv[2], +process.argv[3], +process.argv[4]];
function trim(x) { let p = 0; for (const v of x) p = Math.max(p, Math.abs(v)); let a = 0, b = x.length - 1; while (Math.abs(x[a]) < p * .08) a++; while (Math.abs(x[b]) < p * .08) b--; return x.slice(a, b + 1); }
(async () => {
  const e = await engine(), all = clips(999), sum = { n: 0, sub: 0, del: 0, ins: 0 }, rows = []; let sec = 0, items = [];
  if (cond === "joined15") for (let i = 0; i < limit; i++) { const g = all.slice(i * 6, i * 6 + 6), o = g.flatMap(c => { const x = trim(wav(c.file)), s = .06 / rms(x); return Array.from(x, v => v * s); }); items.push([g.map(c => c.ref).join(""), stretch(Float32Array.from(o), 1.5)]); }
  else all.slice(0, limit).forEach((c, i) => { let x = wav(c.file); if (cond[0] === "x") x = stretch(x, +cond.slice(1)); else if (cond === "cut") x = trim(x).slice(2400); else x = babble(x, i, all, ...cond.slice(2).split("n").map(Number)); items.push([c.ref, x]); });
  for (const [ref, x] of items) { const hyp = e.transcribe(x, { lang: "zh-Hans", beam }).map(w => w.text).join(""), r = errors(ref, hyp); for (const k in sum) sum[k] += r[k]; sec += x.length / E.SR; rows.push({ ref, hyp, ...r }); }
  const o = { cond, beam, items: rows.length, ...sum, cer: +((sum.sub + sum.del + sum.ins) / sum.n * 100).toFixed(1), delRate: +(sum.del / sum.n * 100).toFixed(1), empty: rows.filter(r => !r.hyp).length, seconds: +sec.toFixed(1) };
  fs.writeFileSync(`out/speed-${cond}-b${beam}.json`, JSON.stringify({ ...o, rows }, null, 1)); console.log(JSON.stringify(o));
})();
