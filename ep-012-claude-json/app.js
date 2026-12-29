// JSON 收件檢查台：畫面。判斷規則全在 engine.bundle.js（原始檔 lab/engine.mjs）。
{
const E = window.Inspect, X = window.INSPECT_EXAMPLES;
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (k === 'data') Object.assign(n.dataset, v); else if (k in n) n[k] = v; else n.setAttribute(k, v); } n.append(...kids); return n; };
const pretty = (v) => JSON.stringify(v, null, 2);
const TRAYS = [['use', '可以用', '正常結束，格式也對'], ['retry', '丟掉重送', '被切斷，或格式不對'], ['human', '給人看', '重送也沒用，或看不出來']];
const NAMES = { use: '可以用', retry: '丟掉重送', human: '給人看', done: '已經補到' };
const pool = [], more = {}; // 按鈕都重用，重畫時才不會丟掉焦點
let rows = [], picked = -1, schema = null, missing = new Set(), fixed = null;

const say = (id, text, err = false) => { const n = $(id); n.textContent = text; n.dataset.kind = err ? 'err' : ''; };
const save = (name, text, type) => { const a = el('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };

function readSchema() {
  schema = null;
  const t = $('jiSchema').value.trim();
  if (!t) { say('jiSchemaSay', '先貼上你送給 AI 的 schema。'); return; }
  let v; try { v = JSON.parse(t); } catch (e) { say('jiSchemaSay', `schema 不是完整的 JSON：${e.message}`, true); return; }
  // 整包 output_config 或 response_format 貼進來也認得
  v = v.output_config?.format?.schema || v.format?.schema || v.json_schema?.schema || (v.type === 'json_schema' ? v.schema : null) || v;
  try { E.compile(v); } catch (e) { say('jiSchemaSay', `這份 schema 本身有錯：${e.message}`, true); return; }
  schema = v; say('jiSchemaSay', '');
}

function run() {
  readSchema(); runLint();
  const data = $('jiData').value;
  $('jiOut').hidden = true; $('jiEmpty').hidden = false;
  if (!data.trim()) { say('jiDataSay', ''); $('jiEmpty').textContent = '貼上格式和回覆後，這裡會分成三堆。'; return; }
  if (!schema) { $('jiEmpty').textContent = '要先有一份正確的 schema，才知道什麼叫「格式對」。'; return; }
  const recs = E.splitInput(data);
  if (recs.length > 5000) { say('jiDataSay', `一次最多 5,000 筆，這裡有 ${recs.length.toLocaleString()} 筆，請分批。`, true); return; }
  rows = E.triageAll(recs, schema); say('jiDataSay', `讀到 ${rows.length.toLocaleString()} 筆`);
  $('jiEmpty').hidden = true; $('jiOut').hidden = false;
  picked = Math.max(0, rows.findIndex((r) => r.trap?.passes)); if (!rows[picked]?.trap) picked = Math.max(0, rows.findIndex((r) => r.bucket !== 'use'));
  drawTrays(); drawDetail(); drawTake();
}

function drawTrays() {
  const box = $('jiTrays'), sum = $('jiSum'); box.replaceChildren(); sum.replaceChildren();
  for (const [k, name, help] of TRAYS) {
    const mine = rows.map((r, i) => [r, i]).filter(([r]) => r.bucket === k || (k === 'use' && r.bucket === 'done'));
    sum.append(el('p', { className: k }, el('b', {}, String(mine.filter(([r]) => r.bucket === k).length)), name));
    const slips = el('div', { className: 'demo-slips' });
    for (const [r, i] of mine.slice(0, 120)) {
      const b = pool[i] ||= el('button', { type: 'button', data: { i } }); // 同一個位置重用同一顆按鈕
      b.className = `demo-slip ${r.bucket}${r.trap?.passes ? ' trap' : ''}`;
      b.setAttribute('aria-label', `${r.id}，${NAMES[r.bucket]}${r.trap?.passes ? '，硬補會混過去' : ''}`); b.setAttribute('aria-pressed', String(i === picked)); b.textContent = String(i + 1); slips.append(b);
    }
    if (mine.length > 120) slips.append(el('span', { className: 'demo-help' }, `還有 ${mine.length - 120} 筆，下載看全部`));
    if (!mine.length) slips.append(el('span', { className: 'demo-help' }, '沒有'));
    const tray = el('div', { className: `demo-tray ${k}` }, el('p', { className: 'demo-help' }, el('b', {}, name), `：${help}`), slips);
    if (mine.some(([r]) => r.trap?.passes)) tray.append(el('p', { className: 'demo-help demo-key' }, '硬補會混過檢查'));
    if (mine.length > 6) { tray.classList.add('fold'); const m = more[k] ||= el('button', { type: 'button', className: 'demo-more' }); m.textContent = `看全部 ${mine.length} 筆`; m.onclick = () => tray.classList.remove('fold'); tray.append(m); }
    box.append(tray);
  }
}

function drawDetail() {
  const r = rows[picked]; const box = $('jiDetail'); box.replaceChildren(); if (!r) return;
  box.append(el('p', { className: 'demo-verdict', data: { b: r.bucket } }, el('b', {}, NAMES[r.bucket]), ` 第 ${picked + 1} 筆`), el('p', { className: 'demo-why' }, r.why));
  const text = r.text ?? '';
  const pre = el('pre', { className: 'demo-raw', tabIndex: 0 }); pre.setAttribute('role', 'group'); pre.setAttribute('aria-label', '收到的內容');
  let shown = text; try { shown = pretty(JSON.parse(text)); } catch {}
  pre.append(shown ? shown.slice(0, 2000) + (shown.length > 2000 ? '…' : '') : '（沒有文字）');
  if (r.trap || (r.bucket === 'retry' && r.stop && !['end_turn', 'stop'].includes(r.stop))) { pre.append(el('span', { className: 'demo-torn' }, '斷在這裡')); pre.classList.add('tornedge'); }
  box.append(pre);
  if (r.trap) {
    const t = el('div', { className: `demo-trap${r.trap.passes ? ' bad' : ''}` }, el('p', {}, el('b', {}, r.trap.passes ? '別硬補：補完會混過格式檢查' : '硬補也過不了格式檢查')), el('pre', { className: 'demo-raw', tabIndex: 0 }, pretty(r.trap.value).slice(0, 1200)));
    box.append(t);
  }
}

function drawTake() {
  const use = rows.filter((r) => r.bucket === 'use').length, bad = rows.filter((r) => r.bucket === 'retry' || r.bucket === 'human').length;
  $('jiSaveUse').disabled = !use; $('jiSaveUse').textContent = `下載可以用的 ${use} 筆`;
  $('jiSaveBad').disabled = !bad; $('jiSaveBad').textContent = `下載待處理名單 ${bad} 筆`;
  const failed = rows.filter((r) => r.bucket !== 'use'), costs = failed.map(E.costOf).filter((c) => c !== null);
  $('jiCost').textContent = costs.length ? `沒用上的 ${costs.length} 筆照樣收費，約 US$${costs.reduce((a, b) => a + b, 0).toFixed(4)}（照 2026-12-29 官方價目估算）。` : '';
  say('jiDone', '');
}

function runLint() {
  const box = $('jiLint'), f = $('jiFields'); box.replaceChildren(); f.replaceChildren(); fixed = null;
  $('jiFixBox').hidden = !schema; $('jiLintEmpty').hidden = !!schema; if (!schema) return;
  const all = E.fieldsOf(schema); const known = new Set(all.map((x) => x.path)); missing = new Set([...missing].filter((p) => known.has(p)));
  for (const x of all.slice(0, 80)) {
    const c = el('input', { type: 'checkbox', checked: x.nullable || !x.required || missing.has(x.path), disabled: x.nullable || !x.required });
    c.addEventListener('change', () => { c.checked ? missing.add(x.path) : missing.delete(x.path); drawFix(); });
    f.append(el('label', { className: 'demo-field' }, c, el('span', {}, x.name)));
  }
  const issues = E.lintSchema(schema);
  const group = (level, title, cls) => { const g = issues.filter((x) => x.level === level); if (!g.length) return;
    box.append(el('p', { className: `demo-lint-h ${cls}` }, `${title} ${g.length} 處`));
    const same = new Map(); for (const x of g) { const s = same.get(x.msg) || { ...x, at: [] }; s.at.push(E.pathLabel(x.path)); same.set(x.msg, s); } // 同一種問題併成一條
    const li = [...same.values()].map((x) => el('li', {}, el('b', {}, x.at.slice(0, 12).join('、') + (x.at.length > 12 ? ` 等 ${x.at.length} 處` : '')), ` ${x.msg}　`, el('a', { href: x.doc }, '官方說明')));
    const ul = el('ul', { className: 'demo-lint' }, ...li); box.append(ul);
    if (level === 'warn' && li.length > 3) { li.slice(3).forEach((n) => { n.hidden = true; }); const more = el('button', { type: 'button' }, `看全部 ${li.length} 種`); more.addEventListener('click', () => { li.forEach((n) => { n.hidden = false; }); more.remove(); }); box.append(more); } };
  group('reject', '送出去會被退', 'bad'); group('fail', '送得出去，但一定失敗、照樣收費', 'bad'); group('maybe', '官方沒列，可能會被退', 'bad'); group('warn', '送得出去，但要小心', '');
  if (!issues.length) box.append(el('p', { className: 'demo-lint-h ok' }, '沒找到問題'));
  drawFix();
}
function drawFix() {
  fixed = E.fixSchema(schema, [...missing]);
  const left = E.lintSchema(fixed).filter((x) => x.level !== 'warn');
  $('jiFixed').textContent = pretty(fixed);
  $('jiLeft').textContent = left.length ? `還有 ${left.length} 處要你自己決定：${left.slice(0, 3).map((x) => x.msg).join('；')}` : '照官方文件，這份不會被退。';
}

const view = (v) => { for (const b of document.querySelectorAll('#demo [data-view]')) b.setAttribute('aria-pressed', String(b.dataset.view === v)); $('jiAfter').hidden = v !== 'after'; $('jiBefore').hidden = v !== 'before'; if (v === 'before') $('jiNow').textContent = ''; $('jiDataBox').hidden = v !== 'after'; $('jiVs').hidden = v !== 'after';
  for (const b of document.querySelectorAll('#demo [data-sample]')) b.hidden = (b.dataset.sample === 'messy') !== (v === 'before'); };
const mark = (k) => { for (const b of document.querySelectorAll('#demo [data-sample]')) b.setAttribute('aria-pressed', String(b.dataset.sample === k)); };
const sample = (k) => { const s = X[k]; missing = new Set(); $('jiSchema').value = pretty(s.schema); $('jiData').value = s.records.map((r) => JSON.stringify(r)).join('\n'); view(k === 'messy' ? 'before' : 'after'); run(); $('jiNow').textContent = s.note; mark(k); };

for (const b of document.querySelectorAll('#demo [data-view]')) b.addEventListener('click', () => view(b.dataset.view));
for (const b of document.querySelectorAll('#demo [data-sample]')) b.addEventListener('click', () => sample(b.dataset.sample));
let timer; for (const id of ['jiSchema', 'jiData']) $(id).addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { mark(); $('jiNow').textContent = ''; run(); }, 200); });
$('jiFile').addEventListener('change', async (ev) => { const f = ev.target.files[0]; ev.target.value = ''; if (!f) return; if (f.size > 20e6) return say('jiDataSay', '檔案超過 20 MB，請分批。', true); $('jiData').value = await f.text(); mark(); $('jiNow').textContent = ''; run(); });
$('jiTrays').addEventListener('click', (ev) => { const b = ev.target.closest('.demo-slip'); if (!b) return; picked = +b.dataset.i; for (const s of document.querySelectorAll('#jiTrays .demo-slip')) s.setAttribute('aria-pressed', String(s === b)); drawDetail(); $('jiDetail').scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); });
$('jiClear').addEventListener('click', () => { $('jiSchema').value = ''; $('jiData').value = ''; missing = new Set(); mark(); run(); $('jiNow').textContent = $('jiBefore').hidden ? '清空了。先貼 schema，再貼收到的回覆。' : '清空了。貼上你的 schema。'; $('jiSchema').focus(); });
$('jiSaveUse').addEventListener('click', () => { const u = rows.filter((r) => r.bucket === 'use'); save('可以用.jsonl', u.map((r) => JSON.stringify({ id: r.id, data: r.value })).join('\n') + '\n', 'application/x-ndjson'); say('jiDone', `已下載 ${u.length} 筆，每行一筆。`); });
const cell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
$('jiSaveBad').addEventListener('click', () => { const u = rows.filter((r) => r.bucket === 'retry' || r.bucket === 'human'); save('待處理名單.csv', '\ufeff' + [['編號', '處理', '停止原因', '說明'], ...u.map((r) => [r.id, NAMES[r.bucket], r.stop, r.why])].map((l) => l.map(cell).join(',')).join('\r\n') + '\r\n', 'text/csv'); say('jiDone', `已下載 ${u.length} 筆，用試算表就能打開。`); });
$('jiCopyFix').addEventListener('click', async () => { try { await navigator.clipboard.writeText(pretty(fixed)); say('jiFixDone', '已複製'); } catch { say('jiFixDone', '複製不了，請改按下載', true); } });
$('jiSaveFix').addEventListener('click', () => { save('schema-修正版.json', pretty(fixed) + '\n', 'application/json'); say('jiFixDone', '已下載'); });

// 切一刀：同一支硬補函式，讀者自己拉
{
  const S = X.knife, full = JSON.stringify(S.value), v = E.compile(S.schema), k = $('knife'); k.max = full.length - 1; k.value = S.start;
  const cut = () => { const t = full.slice(0, +k.value), p = E.patchTrap(t, v); $('knifeKeep').textContent = t; $('knifeLost').textContent = full.slice(+k.value);
    $('knifeFix').textContent = p ? JSON.stringify(p.value) : '補不起來'; const same = p && JSON.stringify(p.value) === full;
    const n = $('knifeSay'); n.dataset.b = p?.passes ? (same ? 'ok' : 'bad') : 'stop'; n.textContent = p?.passes ? (same ? '通過檢查，內容也對' : '通過檢查，內容卻是錯的') : '沒通過檢查，會被擋下'; };
  k.addEventListener('input', cut); cut();
}
sample('real');
}
