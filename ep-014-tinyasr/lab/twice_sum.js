// 合併分片，算：錯字有幾成被標出來（recall）、標出來的有幾成真的錯（precision）、總共要看幾成的字
const fs = require("fs"), name = process.argv[2], rows = [];
for (let p = 0; fs.existsSync(`out/part-${name}-${p}.json`); p++) rows.push(...JSON.parse(fs.readFileSync(`out/part-${name}-${p}.json`)));
const sets = name !== "dev" ? [["x0.8", "x1.5"]] : [["beam4"], ["x0.8"], ["x1.25"], ["x1.5"], ["x0.8", "x1.25"], ["x1.25", "x1.5"], ["x0.8", "x1.5"], ["x0.8", "x1.25", "x1.5"]], out = [];
for (const s of sets) {
  let n = 0, bad = 0, flag = 0, hit = 0;
  for (const r of rows) for (let i = 0; i < r.a.length; i++) { const w = r.good[i] === "0", f = s.some(k => r.v[k]?.agree[i] === "0"); n++; bad += w; flag += f; hit += w && f; }
  out.push({ second: s.join("＋"), clips: rows.length, chars: n, wrong: bad, wrongRate: +(bad / n * 100).toFixed(1), flagged: flag, flaggedShare: +(flag / n * 100).toFixed(1), caught: hit, recall: +(hit / bad * 100).toFixed(1), precision: +(hit / flag * 100).toFixed(1), wrongRateUnflagged: +((bad - hit) / (n - flag) * 100).toFixed(1) });
}
fs.writeFileSync(`out/twice-${name}.json`, JSON.stringify({ summary: out, rows }, null, 1)); console.table(out);
