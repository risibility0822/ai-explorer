/* 授權照妖鏡：畫面。所有內容都用 textContent 放進頁面，沒有任何網路請求。 */
{
const $ = id => document.getElementById(id), M = window.Mirror, EX = window.EXAMPLES;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
let pkgs = [], sel = 0, shown = 'all';

const allowList = () => $('mlAllow').value.split(/[;,\n]/).map(s => s.trim()).filter(Boolean);

function evaluate(p) {
  const g = M.grade(p, { allow: allowList(), against: $('mlStd').value || undefined });
  return Object.assign(p, g, { label: Array.isArray(g.label) ? g.label.join('、') : g.label });
}
const HEAD = {
  exact: p => `跟標準 ${p.c.id} 一字不差`,
  minor: p => `標準 ${p.c.id}，只換了稱呼`,
  extra: p => `${p.c.id} 有增減，讀一下`,
  changed: p => `不是標準 ${p.c.id}`,
  unknown: () => '不像任何一份內建的標準授權',
  nofile: () => '套件裡沒有授權檔',
  short: () => '這段字太短，看不出是哪份授權',
  long: () => '這份檔案太長，瀏覽器比不動'
};
const headline = p => p.wrongName ? `內文其實是 ${p.real} 授權` : HEAD[p.c.verdict](p);
const detail = p => {
  const c = p.c;
  if (p.wrongName && p.real === 'JSON') return '它多一句「只能用來做好事，不能作惡」，不是 MIT。';
  if (p.wrongName) return `工具標的是 ${p.label.replace(/\*$/, '')}，條款可能不同。`;
  if (c.verdict === 'exact') return '只差著作權人和標題，不影響條款。';
  if (c.verdict === 'minor') return '改的是著作權人的稱呼或條號，不影響條款。';
  if (c.added != null) return `多 ${c.added} 字，少 ${c.missing} 字${c.lost && c.lost.length ? `，包括「${c.lost.slice(0, 4).join('、')}」` : ''}。`;
  if (c.verdict === 'unknown') return '可能是 GPL、自訂授權，或好幾份併在一起，要自己讀。';
  if (c.verdict === 'nofile') return '只能相信 package.json 寫的，沒有內文可以對。';
  if (c.verdict === 'short') return '請貼上授權全文，不是只貼名稱。';
  return '請自己讀這份授權。';
};

function status(kind, text) { const s = $('mlStatus'); s.dataset.kind = kind; s.textContent = text; }

// 太長的句子，從限制字眼附近開始顯示
const clip = f => { const max = 230; if (f.t.length <= max) return f.t; const from = f.lead > max - 60 ? f.t.lastIndexOf(' ', f.lead - 60) + 1 : 0; return (from ? '… ' : '') + f.t.slice(from, from + max) + (from + max < f.t.length ? '…' : ''); };

function draw() {
  const has = pkgs.length > 0;
  $('mlEmpty').hidden = has; $('mlOut').hidden = !has; if (!has) return;
  const p = pkgs[sel], c = p.c, multi = pkgs.length > 1;
  $('mlMulti').hidden = !multi;
  if (multi) drawList();
  $('mlWho').textContent = multi ? `${p.name}@${p.version}` : ''; $('mlWho').hidden = !multi;
  $('mlLabel').textContent = p.label; $('mlGuess').hidden = !/\*$/.test(p.label); $('mlCopyErr').textContent = '';
  $('mlGate').textContent = p.pass ? '放行' : '擋下'; $('mlGate').dataset.on = p.pass ? 'pass' : 'block';
  $('mlTruth').dataset.level = p.level; $('mlHead').textContent = headline(p); $('mlDetail').textContent = detail(p);
  const fl = $('mlFlags'); fl.replaceChildren(); const list = c.flagged || [];
  $('mlFlagBox').hidden = !list.length;
  $('mlFlagN').textContent = list.length;
  const few = matchMedia('(max-width:600px)').matches ? 2 : 4;
  for (const f of list.slice(0, few)) fl.append(el('li', null, clip(f)));
  $('mlFlagMore').textContent = list.length > few ? `另外 ${list.length - few} 句標在下面的全文裡。` : '';
  $('mlNote').textContent = p.note || ''; $('mlNote').hidden = !p.note;
  const d = $('mlDiff'); d.replaceChildren(); $('mlDiffBox').hidden = !c.parts;
  for (const x of c.parts || []) {
    if (x.k === 'same') d.append(x.t); else d.append(el(x.k === 'add' ? 'ins' : x.k === 'del' ? 'del' : 'span', x.k === 'skip' ? 'demo-skip' : null, x.k === 'del' ? ` ${x.t} ` : x.t));
  }
  document.querySelector('.demo-legend').hidden = !(c.added || c.missing); d.scrollTop = 0; $('mlDiffStd').textContent = c.id || '';
  $('mlClar').hidden = $('mlClarNote').hidden = !pkgs.some(q => q.level === 'stop' && q.version);
}

const ORDER = { stop: 0, look: 1, ok: 2 };
function drawList() {
  const n = { stop: 0, look: 0, ok: 0 }; for (const p of pkgs) n[p.level]++;
  const bad = pkgs.filter(p => p.level === 'stop' && p.pass).length;
  $('mlSum').textContent = `${pkgs.length} 個套件，${bad} 個被工具放行、但內文跟標準有出入，要看。`;
  for (const b of document.querySelectorAll('[data-show]')) {
    b.setAttribute('aria-pressed', String(b.dataset.show === shown)); const k = b.dataset.show;
    b.querySelector('b').textContent = k === 'all' ? pkgs.length : n[k];
  }
  const tb = $('mlRows'); tb.replaceChildren();
  pkgs.forEach((p, i) => {
    if (shown !== 'all' && p.level !== shown) return;
    const tr = el('tr'); if (i === sel) tr.className = 'on';
    const b = el('button', 'demo-pick', p.name); b.type = 'button'; b.setAttribute('aria-pressed', String(i === sel)); b.addEventListener('click', () => { sel = i; draw(); $('mlVerdict').scrollIntoView({ block: 'nearest' }); });
    const td = el('td'); td.append(b);
    const mark = el('span', 'demo-lv', { stop: '要看', look: '留意', ok: '沒問題' }[p.level]); mark.dataset.level = p.level;
    const t3 = el('td'); t3.append(mark); tr.append(td, el('td', null, `${p.label}　${p.pass ? '放行' : '擋下'}`), t3); tb.append(tr);
  });
}

function load(list, note) {
  shown = 'all'; pkgs = list.map(evaluate).sort((a, b) => ORDER[a.level] - ORDER[b.level] || (b.pass - a.pass)); sel = 0; draw(); status('ok', note);
}
const single = (text, field, name) => ({ name: name || '貼上的授權', version: '', license: field || undefined, files: { LICENSE: text } });

function run(scroll) {
  const text = $('mlText').value;
  if (!text.trim()) { status('err', '先貼上授權全文，或按上面的範例。'); $('mlText').focus(); return; }
  if (text.length > 400000) { status('err', '這份超過 40 萬字元，只貼授權的部分就好。'); return; }
  load([single(text, $('mlField').value.trim())], '比對完成。');
  if (scroll && matchMedia('(max-width:959px)').matches) $('mlOut').scrollIntoView({ block: 'start' });
}

// 整包 node_modules：只讀 package.json、授權檔、README
async function loadFolder(fileList) {
  const dirs = new Map(); let nested = false;
  for (const f of fileList) {
    const path = f.webkitRelativePath || f.name, cut = path.lastIndexOf('/'), dir = path.slice(0, cut), name = path.slice(cut + 1);
    if (/(^|\/)node_modules\//.test(path)) nested = true;
    if (name !== 'package.json' && !/^(licen[sc]e|copying|readme)/i.test(name)) continue;
    if (!dirs.has(dir)) dirs.set(dir, {}); dirs.get(dir)[name] = f;
  }
  const isPkg = dir => /(^|\/)node_modules\/(@[^/]+\/)?[^/@][^/]*$/.test(dir) || (!nested && !dir.includes('/'));
  const found = [...dirs].filter(([d, fs]) => fs['package.json'] && isPkg(d));
  if (!found.length) { status('err', '這個資料夾裡找不到套件。請選專案裡的 node_modules，或某個套件自己的資料夾。'); return; }
  const out = [], seen = new Set(); let i = 0, broken = 0;
  for (const [, fs] of found) {
    if (++i % 25 === 0) { status('run', `讀取中：${i}／${found.length}`); await new Promise(r => setTimeout(r)); }
    let j; try { j = JSON.parse(await fs['package.json'].text()); } catch (e) { broken++; continue; }
    if (!j.name) continue; const key = `${j.name}@${j.version}`; if (seen.has(key)) continue; seen.add(key);
    const files = {}; for (const [n, f] of Object.entries(fs)) if (n !== 'package.json' && f.size < 400000) files[n] = await f.text();
    out.push({ name: j.name, version: j.version || '0.0.0', license: j.license || j.licenses, files, readme: files['README.md'] });
  }
  if (!out.length) { status('err', '找到 package.json，但讀不出套件名稱。'); return; }
  load(out, `讀了 ${out.length} 個套件，檔案沒有離開這台裝置。${broken ? `有 ${broken} 個 package.json 壞掉，跳過。` : ''}`);
  if (matchMedia('(max-width:959px)').matches) $('mlOut').scrollIntoView({ block: 'start' });
}

// 帶走
function report() {
  const L = ['# 授權比對報告', '', `產生時間：${new Date().toISOString().slice(0, 10)}　允許清單：${allowList().join('、')}`, '',
    '| 套件 | license-checker 的標籤 | 關卡 | 逐字比對 |', '|---|---|---|---|'];
  const esc = s => String(s).replace(/\|/g, '\\|').replace(/\s+/g, ' ');
  for (const p of pkgs) L.push(`| ${esc(p.name)}${p.version ? '@' + esc(p.version) : ''} | ${esc(p.label)} | ${p.pass ? '放行' : '擋下'} | ${esc(headline(p))}。${esc(detail(p))} |`);
  for (const p of pkgs.filter(q => (q.c.flagged || []).length)) { L.push('', `## ${esc(p.name)}：動到權利或限制的句子`, ''); for (const f of p.c.flagged) L.push(`- ${f.t}`); }
  L.push('', '這是逐字比對，不是法律意見。工具：https://risibility0822.github.io/ai-explorer/ep-008-mitnc/', ''); return L.join('\n');
}
const clarifications = () => JSON.stringify(Object.fromEntries(pkgs.filter(p => p.level === 'stop' && p.version).map(p => [`${p.name}@${p.version}`, { licenses: 'LicenseRef-NEEDS-REVIEW' }])), null, 2) + '\n';
function save(name, text, type) { const a = el('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }

for (const b of document.querySelectorAll('[data-ex]')) b.addEventListener('click', () => {
  const x = EX[b.dataset.ex];
  if (Array.isArray(x)) { $('mlText').value = ''; $('mlField').value = ''; load(x.map(p => ({ ...p, files: { ...p.files }, note: p.name.startsWith('mitnc') ? EX.mitnc.note : '' })), '範例專案：6 個套件，點名字看每一份。'); }
  else { $('mlText').value = x.text; $('mlField').value = x.field; load([Object.assign(single(x.text, x.field, x.name), { note: x.note })], `範例：${x.name}`); }
  for (const o of document.querySelectorAll('[data-ex]')) o.setAttribute('aria-pressed', String(o === b));
  if (matchMedia('(max-width:959px)').matches) $('mlOut').scrollIntoView({ block: 'start' });
});
for (const b of document.querySelectorAll('[data-show]')) b.addEventListener('click', () => { shown = b.dataset.show; const i = pkgs.findIndex(p => shown === 'all' || p.level === shown); if (i >= 0) sel = i; draw(); });
const unpick = () => document.querySelectorAll('[data-ex]').forEach(o => o.setAttribute('aria-pressed', 'false'));
$('mlText').addEventListener('input', unpick);
$('mlRun').addEventListener('click', () => { unpick(); run(true); });
$('mlClear').addEventListener('click', () => { $('mlText').value = ''; $('mlField').value = ''; pkgs = []; unpick(); draw(); status('', '清空了。貼上授權全文，或選一個範例。'); });
$('mlFile').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  if (f.size > 400000) { status('err', '這個檔案超過 400 KB，不像授權檔。'); return; }
  const t = await f.text(); if (t.includes('\u0000')) { status('err', '這不是文字檔。請選 LICENSE 或 .txt、.md。'); return; }
  $('mlText').value = t; unpick(); run(true);
});
$('mlDir').addEventListener('change', async e => { const fs = [...e.target.files]; e.target.value = ''; if (!fs.length) return; unpick(); status('run', '讀取中…'); await loadFolder(fs); });
if (!('webkitdirectory' in document.createElement('input')) || matchMedia('(pointer:coarse) and (max-width:700px)').matches) $('mlDirWrap').hidden = true;
for (const id of ['mlAllow', 'mlStd']) $(id).addEventListener('change', () => { if (pkgs.length) { const cur = pkgs[sel]; pkgs = pkgs.map(evaluate); sel = pkgs.indexOf(cur); draw(); status('ok', '已照新設定重算。'); } });
for (const id of M.names) $('mlStd').append(new Option(id, id));
$('mlReport').addEventListener('click', () => save('license-report.md', report(), 'text/markdown'));
$('mlClar').addEventListener('click', () => save('clarifications.json', clarifications(), 'application/json'));
$('mlCopy').addEventListener('click', async () => { const b = $('mlCopy'); try { await navigator.clipboard.writeText(report()); $('mlCopyErr').textContent = ''; b.textContent = '已複製'; setTimeout(() => { b.textContent = '複製報告'; }, 1600); } catch (e) { $('mlCopyErr').textContent = '瀏覽器不准複製，請改按下載報告。'; } });

// 一打開就放 MITNC 範例，讓第一眼看得到結果
EX.mitnc.note = '第 2 條把 Anthropic 和它的產品排除在外。';
const first = document.querySelector('[data-ex=mitnc]'); $('mlText').value = EX.mitnc.text; $('mlField').value = EX.mitnc.field;
load([Object.assign(single(EX.mitnc.text, EX.mitnc.field, EX.mitnc.name), { note: EX.mitnc.note })], '範例：MITNC。換成你自己的授權試試。'); first.setAttribute('aria-pressed', 'true');
}
