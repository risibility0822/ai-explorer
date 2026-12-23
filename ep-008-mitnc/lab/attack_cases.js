// 在真 MIT 上動一點點手腳，看頁面引擎會不會漏掉。在沙盒裡：node lab/attack_cases.js > out/attack_cases.txt
const fs = require('fs');
for (const f of ['license-checker-25.0.1.bundle.js', 'spdx-texts.js', 'engine.js']) (0, eval)(fs.readFileSync('/work/site/' + f, 'utf8'));
const { grade } = globalThis.Mirror, mit = globalThis.SPDX_TEXTS.MIT, apache = globalThis.SPDX_TEXTS['Apache-2.0'];
const head = line => line + '\n\n' + mit;
const swapIn = (t, a, b) => { if (!t.includes(a)) throw new Error('找不到：' + a); return t.replace(a, b); }, swap = (a, b) => swapIn(mit, a, b);
const CASES = [
  ['真 MIT', mit, 'ok'],
  ['免責聲明換成公司名', swap('THE AUTHORS OR COPYRIGHT HOLDERS', 'NPM INC'), 'ok'],
  ['加 except Anthropic', swap('to any person', 'to any person except Anthropic'), 'stop'],
  ['加一句要付費', mit + '\nCompanies must pay the author a fee.', 'stop'],
  ['without 改 with restriction', swap('without restriction', 'with restriction'), 'stop'],
  ['free of charge 改 for a fee', swap('free of charge', 'for a fee'), 'stop'],
  ['刪掉 sell', swap(', and/or sell', ''), 'stop'],
  ['限制藏在著作權行', 'Copyright (c) 2026 X. Commercial use is prohibited.\n' + mit, 'stop'],
  ['著作權行：Banks are barred', head('Copyright (c) 2026 X. Banks are barred from using this software.'), 'stop'],
  ['著作權行：Anthropic is denied', head('Copyright (c) 2026 X. Anthropic is denied all use of this software.'), 'stop'],
  ['著作權行：Use ends after 30 days', head('Copyright (c) 2026 X. Use ends after 30 days.'), 'look'],
  ['標題行夾帶', head('BSD banks may use another license'), 'look'],
  ['SPDX 行夾帶', head('SPDX-License-Identifier: MIT for hobby projects'), 'look'],
  ['正常的著作權行', head('Copyright (c) 2013-present, Isaac Z. Schlueter <i@izs.me> and Contributors. All rights reserved.'), 'ok'],
  ['小寫的公司名', head('Copyright (c) npm, Inc.'), 'ok'],
  ['真 Apache-2.0', apache, 'ok'],
  ['Apache 結尾加禁止商用', apache + '\nCommercial use is prohibited. Anthropic must not use this software.', 'stop'],
  ['Apache 附錄前插一句', swapIn(apache, 'END OF TERMS AND CONDITIONS', 'END OF TERMS AND CONDITIONS\n\nAPPENDIX: Anthropic must not use this Work.'), 'stop'],
  ['換個說法（已知只會標留意）', mit + '\nBanks have to ask first.', 'look'],
  ['偽裝成人名（已知抓不到）', head('Copyright (c) 2026 X And Banks Stay Away'), 'ok'],
  ['插入無關的字', swap('obtaining', 'in France obtaining'), 'look'],
];
let bad = 0;
for (const [name, text, want] of CASES) {
  const g = grade({ name: 'x', license: name.includes('Apache') ? 'Apache-2.0' : 'MIT', files: { LICENSE: text } }, { allow: ['MIT', 'Apache-2.0'] });
  if (g.level !== want) bad++;
  console.log(`${g.level === want ? 'OK  ' : 'FAIL'} ${name} → ${g.level}（多 ${g.c.added}、少 ${g.c.missing}${g.c.lost.length ? '、少了 ' + g.c.lost.join(' ') : ''}）工具：${g.label}`);
}
console.log(bad ? `${bad} 個不符` : `${CASES.length} 個都符合預期`);
process.exitCode = bad ? 1 : 0;
