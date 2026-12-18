// 對答案：頁面用的 cpu-fit.js 的 cpuPath()，跟 install.sh 原版 shell 的 cpu_path() 在 15 組 CPU 上是否逐字相同。
// 在沙盒裡跑：cd /work/ep6 && node lab/parity_cpu_path.js
// 輸入：lab/cpu_cases.json、lab/out/cpu_path_shell.jsonl（由 lab/cpu_path_cases.sh 產生）
// 輸出：lab/out/parity_cpu_path.json；全部一致 exit 0，否則 exit 1。
'use strict';
const fs = require('fs');
const path = require('path');

const { cpuPath } = require(path.join(__dirname, '..', 'cpu-fit.js'));
const cases = JSON.parse(fs.readFileSync(path.join(__dirname, 'cpu_cases.json'), 'utf8'));
const shell = new Map(
  fs.readFileSync(path.join(__dirname, 'out', 'cpu_path_shell.jsonl'), 'utf8')
    .split('\n').filter(Boolean).map(l => JSON.parse(l)).map(r => [r.id, r])
);

const rows = cases.map(c => {
  const js = cpuPath(c.arch, c.flags);
  const sh = shell.get(c.id);
  const same = !!sh && js.kind === sh.kind && js.text === sh.text;
  return { id: c.id, arch: c.arch, shell: sh || null, js, match: same };
});
const match = rows.filter(r => r.match).length;
const out = { cases: rows.length, match, rows };
fs.writeFileSync(path.join(__dirname, 'out', 'parity_cpu_path.json'), JSON.stringify(out, null, 1) + '\n');
for (const r of rows) if (!r.match) console.error('不一致：', r.id, JSON.stringify(r.shell), JSON.stringify(r.js));
console.log(`cpu_path 對答案：${match}/${rows.length} 一致`);
process.exit(match === rows.length && rows.length === shell.size ? 0 : 1);
