// 「換個語速再聽」實驗：第一次跟另外幾次不一樣的字，真的比較常是錯的嗎？比對用頁面同一支 E.align。
// 用法：node twice.js <名稱> <起點> <句數> <分片> <總分片> [背景雜音分貝]
const { engine, wav, stretch, norm, clips, babble, E } = require("./common.js"), fs = require("fs");
const [name, skip, limit, part, parts, db] = [process.argv[2], ...process.argv.slice(3).map(Number)];
(async () => {
  const e = await engine(), V = name === "dev" ? [["beam4", 1, 4], ["x0.8", .8, 1], ["x1.25", 1.25, 1], ["x1.5", 1.5, 1]] : [["x0.8", .8, 1], ["x1.5", 1.5, 1]], rows = [], all = clips(999);
  for (let i = skip; i < skip + limit && i < all.length; i++) {
    if (i % parts !== part) continue;
    const c = all[i], x0 = wav(c.file), x = db ? babble(x0, i, all, db) : x0;
    const run = (s, b) => Array.from(norm(e.transcribe(stretch(x, s), { lang: "zh-Hans", beam: b }).map(w => w.text).join("")));
    const a = run(1, 1), bits = o => o.map(Number).join(""), r = { id: c.id, ref: norm(c.ref), a: a.join(""), good: bits(E.align(a, Array.from(norm(c.ref))).ok), v: {} };
    for (const [k, s, b] of V) { const h = run(s, b); r.v[k] = { h: h.join(""), agree: bits(E.align(a, h).ok) }; }
    rows.push(r);
  }
  fs.writeFileSync(`out/part-${name}-${part}.json`, JSON.stringify(rows));
})();
