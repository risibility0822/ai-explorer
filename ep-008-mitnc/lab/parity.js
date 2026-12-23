// 本頁的引擎 vs 原版 license-checker，逐一對答案；再用真實安裝的 npm 套件量「一字不差／小改／要看」各多少。
// 在沙盒裡：node lab/parity.js > out/parity.json（site/ 放 engine.js、spdx-texts.js、bundle）
const fs = require('fs'), path = require('path');
for (const f of ['license-checker-25.0.1.bundle.js', 'spdx-texts.js', 'engine.js']) (0, eval)(fs.readFileSync('/work/site/' + f, 'utf8'));
const { grade } = globalThis.Mirror, allow = ['MIT', 'ISC', 'Apache-2.0'];

function readPkg(dir) {
  const j = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')), names = fs.readdirSync(dir), files = {};
  for (const n of names) if (/^(licen[sc]e|copying|readme)/i.test(n) && fs.lstatSync(path.join(dir, n)).isFile()) files[n] = fs.readFileSync(path.join(dir, n), 'utf8');
  return { name: j.name, version: j.version, license: j.license || j.licenses, files, readme: files['README.md'] };
}
function walk(nm, out) {
  for (const n of fs.existsSync(nm) ? fs.readdirSync(nm) : []) {
    if (n.startsWith('.')) continue; const d = path.join(nm, n);
    if (n.startsWith('@')) { walk(d, out); continue; }
    if (fs.existsSync(path.join(d, 'package.json'))) { out.push(d); walk(path.join(d, 'node_modules'), out); }
  }
  return out;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const res = {};
for (const [set, root, ref] of [['fixtures', '/work/fx/app', '/work/out/license-checker.json'], ['real80', '/work/real', '/work/out/real_lc.json'], ['installed', '/work/npmtools', '/work/out/npmtools_lc.json']]) {
  const official = JSON.parse(fs.readFileSync(ref, 'utf8')), rows = [];
  const seen = new Set();
  for (const d of walk(path.join(root, 'node_modules'), [])) {
    const p = readPkg(d), key = `${p.name}@${p.version}`; if (!official[key] || seen.has(key)) continue; seen.add(key);
    const { label, pass, c, wrongName, level } = grade(p, { allow });   // 跟頁面用同一支分級
    rows.push({ key, field: p.license, ours: label, official: official[key].licenses, match: same(label, official[key].licenses), pass, level, wrongName, verdict: c.verdict, id: c.id, added: c.added, missing: c.missing, lost: c.lost, flagged: (c.flagged || []).map(f => f.t.slice(0, 200)) });
  }
  const n = {}, lv = {}; for (const r of rows) { n[r.verdict] = (n[r.verdict] || 0) + 1; lv[r.level] = (lv[r.level] || 0) + 1; }
  res[set] = { packages: rows.length, labelsMatch: rows.filter(r => r.match).length, levels: lv, verdicts: n, rows };
  console.error(set, rows.length, 'labels match', res[set].labelsMatch, JSON.stringify(lv), JSON.stringify(n));
}
console.log(JSON.stringify(res, null, 1));
