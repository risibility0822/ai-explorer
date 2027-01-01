/* AI 評審抽查台：載入判定 → 隨機抽題自己改 → 看分數該打幾折 → 帶走報告與標記檔。計算在 engine.js。 */
{
  const $ = (id) => document.getElementById(id);
  const E = window.JudgeEngine, EX = window.JUDGE_EXAMPLE;
  const JUDGES = ['小模型 Qwen3.5-2B，沒給標準答案', '小模型 Qwen3.5-2B，給標準答案', '迷你模型 Qwen3.5-0.8B，沒給標準答案', '迷你模型 Qwen3.5-0.8B，給標準答案'];
  const START = 40, TARGET = 0.1;
  let rows = [], order = [], sample = true, which = 0, history = [], name = '', mineCount = 0, asked = false;

  const pct = (x) => Math.round(x * 100);
  const range = (o) => `${pct(o.low)}–${pct(o.high)}`;
  const el = (tag, text, cls) => { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; if (cls) n.className = cls; return n; };

  /* 固定種子洗牌：同一份檔案每次抽題順序一樣，之後能接著改 */
  function shuffle(n) {
    let s = 15 + n;
    const rnd = () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const a = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  /* ── 讀檔 ── */
  function table(text) {
    const first = text.split('\n', 1)[0], sep = first.includes('\t') ? '\t' : ',';
    const out = [[]]; let cell = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
      else if (c === '"' && cell === '') quoted = true;
      else if (c === sep) { out.at(-1).push(cell); cell = ''; }
      else if (c === '\n') { out.at(-1).push(cell); cell = ''; out.push([]); }
      else if (c !== '\r') cell += c;
    }
    out.at(-1).push(cell);
    if (quoted) throw new Error('有一個引號沒有關起來，檔案可能少了結尾。請重新匯出 CSV。');
    const lines = out.filter((r) => r.some((x) => x.trim()));
    const head = lines.shift().map((x) => x.replace(/^\uFEFF/, '').trim());
    return lines.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
  }
  const COLS = {
    id: ['id', 'item_id', '編號', '題號'],
    judge: ['judge_label', 'judge', 'verdict', 'judge_verdict', 'ai', 'ai_label', 'ai判定', 'ai 判定', '評審'],
    human: ['human_label', 'human', 'label', 'expected_label', '人工', '人工判定', '人工標記'],
    q: ['question', 'input', 'prompt', '問題', '題目'],
    r: ['reference', 'golden_answer', 'expected', 'reference_answer', '標準答案'],
    a: ['output', 'answer', 'response', '回答', '答案'],
  };
  const PASS = ['pass', '1', 'true', 'yes', 'y', '通過', '過', '對', '合格', '正確'];
  const FAIL = ['fail', '0', 'false', 'no', 'n', '不通過', '不過', '沒過', '錯', '不合格', '錯誤'];
  function mark(v) {
    const t = String(v ?? '').trim().toLowerCase().replace(/^([01])\.0+$/, '$1');
    return t === '' || t === 'null' ? null : PASS.includes(t) ? 'pass' : FAIL.includes(t) ? 'fail' : undefined;
  }
  function parse(text) {
    text = text.trim();
    if (!text) throw new Error('還沒有資料。貼上 CSV，或上傳檔案。');
    let recs;
    if (text[0] === '{' || text[0] === '[') {
      try { recs = text[0] === '[' ? JSON.parse(text) : text.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l)); }
      catch { throw new Error('JSON 讀不懂。JSONL 要一行一筆，最後一行可能被截斷了。'); }
    } else recs = table(text);
    if (!recs.length) throw new Error('只有標題列，沒有資料。');
    const keys = Object.keys(recs[0]), find = (k) => keys.find((x) => COLS[k].includes(x.trim().toLowerCase()));
    const col = Object.fromEntries(Object.keys(COLS).map((k) => [k, find(k)]));
    if (!col.judge) throw new Error(`找不到 AI 判定的欄位。請把那一欄命名為 judge_label。目前的欄位：${keys.slice(0, 8).join('、')}`);
    const bad = [], ids = new Set();
    const list = recs.map((x, i) => {
      const judge = mark(x[col.judge]), human = col.human ? mark(x[col.human]) : null;
      if (!judge) bad.push(`第 ${i + 1} 筆的 AI 判定是「${String(x[col.judge] ?? '').slice(0, 12)}」`);
      if (human === undefined) bad.push(`第 ${i + 1} 筆的人工標記是「${String(x[col.human]).slice(0, 12)}」`);
      const raw = col.id ? String(x[col.id] ?? '').trim() : '', id = raw === '' ? String(i + 1) : raw;
      if (ids.has(id)) bad.push(`編號 ${id.slice(0, 20)} 重複了`);
      ids.add(id);
      const txt = (k) => col[k] ? String(x[col[k]] ?? '') : '';
      return { id, judge, human: human || null, q: txt('q'), r: txt('r'), a: txt('a') };
    });
    if (bad.length) throw new Error(`${bad.slice(0, 2).join('；')}${bad.length > 2 ? `，共 ${bad.length} 處` : ''}。判定只收 pass／fail、1／0、對／錯；1–5 分請先決定幾分算過。`);
    if (list.length < 20) throw new Error(`只有 ${list.length} 題。不到 20 題就直接全部自己看，不用抽查。`);
    return list;
  }

  /* ── 狀態 ── */
  const left = () => order.filter((i) => !rows[i].human);
  function loadSample(k) {
    sample = true; which = k; name = `範例：${JUDGES[k]}`;
    const keep = rows.length && rows[0].truth ? rows.map((r) => r.human) : null;
    rows = EX.map((x, i) => ({ id: x.id, q: x.q, r: x.r, a: x.a, mine: rows[i] ? rows[i].mine : false, truth: x.h ? 'pass' : 'fail', judge: x.j[k] === '1' ? 'pass' : 'fail', human: keep ? keep[i] : null }));
    order = shuffle(rows.length);
    if (!keep) { history = []; mineCount = 0; auto(START); }
  }
  function auto(n) { for (const i of left().slice(0, n)) { rows[i].human = rows[i].truth; history.push(i); } }
  function loadMine(text, label) {
    rows = parse(text); sample = false; name = label; history = []; mineCount = 0; order = shuffle(rows.length);
    const had = rows.filter((r) => r.human).length;
    asked = false; $('jcSample').textContent = '重新載入範例';
    say(`讀到 ${rows.length} 題${had ? `，其中 ${had} 題已有人工標記。這些題目要是隨機抽的，結果才準` : ''}。`, 'ok');
    $('jcPaste').hidden = true;
    last('');
    draw();
  }
  const say = (t, kind) => { $('jcSay').textContent = t; $('jcSay').dataset.kind = kind || ''; };
  const last = (t, miss) => { $('jcLast').textContent = t || '改完才會告訴你 AI 怎麼判。'; $('jcLast').dataset.miss = miss ? '1' : ''; };

  /* ── 結論（頁面與報告共用）── */
  function verdict() {
    const a = E.analyse(rows, TARGET), { fixed: f, usable, fixedWins, best } = a;
    let need = null;
    if (a.m) {
      let n = a.m;
      while (n < 5000) { const [lo, hi] = E.wilson(a.human.value * n, n); if ((hi - lo) / 2 <= TARGET) break; n++; }
      need = n - a.m;
      if (usable && a.budget && a.budget.total < need) need = a.budget.total;
    }
    return { a, f, usable, fixedWins, best, need };
  }
  function lines(v) {
    const { a, f, usable, fixedWins, best, need } = v, wrong = a.fp + a.tn, who = sample ? '人' : '你', all = !left().length;
    if (a.m < 10) return { head: a.m ? `再改 ${10 - a.m} 題，就看得到範圍` : '先自己改 10 題', blind: 'AI 的判定會先藏起來，你改完才看得到。', use: '', next: '' };
    const few = '改的題目還太少，看不出這個 AI 分不分得出對錯，先看人改的題目。';
    const inside = a.raw >= best.low && a.raw <= best.high, gap = pct(a.raw) - pct(a.human.value);
    const near = Math.min(Math.abs(a.raw - best.low), Math.abs(a.raw - best.high)) < 0.03, way = a.raw > best.high ? '鬆' : '嚴';
    const bias = all ? (gap ? `AI ${gap > 0 ? '多' : '少'}給了 ${Math.abs(gap)} 分。` : 'AI 的總分跟人改的一樣。') : inside ? '目前看不出 AI 的總分有偏。' : near ? `AI 給分可能偏${way}。` : `AI 給分太${way}。`;
    return {
      head: all ? `AI 給 ${pct(a.raw)} 分，${who}全部改完是 ${pct(a.human.value)} 分` : `AI 給 ${pct(a.raw)} 分，實際大約 ${range(best)} 分`,
      blind: wrong ? `${who}改成錯的 ${wrong} 題，AI 放行了 ${a.fp} 題。${bias}`
        : all ? '這份檔案沒有錯的回答，看不出 AI 抓不抓得到錯。' : '還沒遇到錯的回答，看不出 AI 抓不抓得到錯。再多改幾題。',
      use: all ? '全部改完了，不需要修正。' : !wrong || a.fn + a.tp === 0 ? '' : !usable ? (f.youden < 0.2 && wrong >= 10 && a.tp + a.fn >= 10 ? `這個 AI 幾乎分不出對錯，它的分數修不回來，只能看${who}改的題目。` : few)
        : fixedWins ? '把 AI 的分數修正後，範圍比只看人改的更窄：這個評審幫得上忙。' : '修正後的範圍沒有比較窄，直接數人改的題目就好。',
      next: all ? '以人改的為準。' : need === 0 ? '範圍已經在 ±10 分以內，可以停了。'
        : need >= left().length ? '想縮到 ±10 分，這份檔案要幾乎全部改完。' : `想縮到 ±10 分，大約還要改 ${need} 題。`,
    };
  }

  /* ── 畫面 ── */
  function bar(id, o) {
    const b = $(id), has = o && !Number.isNaN(o.low);
    b.hidden = !has;
    if (!has) return;
    b.querySelector('i').style.cssText = `left:${o.low * 100}%;width:${Math.max(0.6, (o.high - o.low) * 100)}%`;
    b.querySelector('u').style.left = `${o.value * 100}%`;
  }
  function draw() {
    const v = verdict(), { a, f, usable } = v, t = lines(v), show = a.m >= 10;
    $('jcHead').replaceChildren(...t.head.split('，').flatMap((x, n, l) => [el('span', x + (n < l.length - 1 ? '，' : '')), document.createElement('wbr')])); $('jcBlind').textContent = t.blind; $('jcWhichOut').textContent = t.head; $('jcUse').textContent = t.use; $('jcNext').textContent = t.next;
    bar('jcAi', { value: a.raw, low: a.raw, high: a.raw });
    $('jcAiOut').textContent = pct(a.raw);
    bar('jcMe', show ? a.human : null);
    bar('jcFix', show && usable ? f : null);
    $('jcMeOut').textContent = show ? range(a.human) : '—';
    $('jcFixOut').textContent = show && usable ? range(f) : '';
    $('jcFixRow').hidden = !(show && usable); $('jcNoFix').hidden = show && usable;
    $('jcNoFix').textContent = !show ? '用 AI 的判定修正：改滿 10 題才算' : !left().length ? '全部改完，不用修正' : t.use.startsWith('這個 AI') ? '修正後：這個評審太不準，算不出來' : '修正後：改的題目還太少，算不出來';
    $('jcTurn').textContent = !left().length ? '' : `${sample && history.length - mineCount > 0 ? `已先放進 ${history.length - mineCount} 題別人改好的。` : ''}這題換你：AI 的回答對嗎？`;
    $('jcMeLab').textContent = `只看${sample ? '人' : '你'}改的 ${a.m} 題`;
    const truth = sample ? rows.filter((r) => r.truth === 'pass').length / rows.length : null;
    $('jcTruth').hidden = !sample; $('jcScale').classList.toggle('has-truth', sample);
    if (sample) { $('jcScale').style.setProperty('--truth', `${truth * 100}%`); $('jcTruth').textContent = `虛線：300 題全由人改是 ${pct(truth)} 分`; }
    $('jcReport').disabled = $('jcCopy').disabled = !show;
    $('jcUndo').disabled = !history.length;
    $('jcAuto').hidden = !sample; $('jcAuto').disabled = !left().length;
    $('jcWhichRow').hidden = !sample;
    for (const b of document.querySelectorAll('#jcWhich button')) b.setAttribute('aria-pressed', String(+b.dataset.k === which));
    const i = left()[0], r = rows[i];
    $('jcOk').disabled = $('jcNo').disabled = !r;
    $('jcCount').textContent = r ? `第 ${a.m + 1} 題，隨機抽自 ${rows.length} 題` : `${rows.length} 題都改完了`;
    $('jcQ').textContent = r ? r.q || `編號 ${r.id}` : '沒有題目了';
    $('jcRrow').hidden = !(r && r.r); $('jcR').textContent = r ? r.r : '';
    $('jcA').textContent = r ? r.a || '（檔案裡沒有回答內容，請用編號對照）' : '下載報告帶走，或撤銷上一題。';
  }
  function grade(h) {
    const i = left()[0]; if (i === undefined) return;
    rows[i].human = h; history.push(i); mineCount++; rows[i].mine = true;
    const j = rows[i].judge, w = (x) => x === 'pass' ? '對' : '錯';
    last(j === h ? `上一題你和 AI 都說${w(h)}。` : j === 'pass' ? '上一題你說錯，AI 卻放行了。' : '上一題你說對，AI 卻打錯。', j !== h);
    draw();
    $('jcA').scrollTop = 0;
  }

  /* ── 帶走 ── */
  function report() {
    const v = verdict(), { a, f, usable } = v, t = lines(v), p1 = (x) => `${(x * 100).toFixed(1)}%`, r1 = (o) => `${p1(o.value)}（95% 範圍 ${p1(o.low)} 到 ${p1(o.high)}）`;
    return ['# AI 評審抽查報告', '', `- 資料：${name}，${a.n} 題`, `- 日期：${new Date().toLocaleDateString('sv-SE')}`, `- 人工改了：${a.m} 題`, '',
      `**${t.head}**`, '', t.blind, t.use, t.next, '',
      '## 數字', '', `- AI 評審的通過率：${p1(a.raw)}`, `- 只看人工改過的題目：${r1(a.human)}`,
      `- 用 AI 的判定修正後：${usable ? r1(f) : !left().length ? '不需要，全部都由人改完了' : f ? '不採用，看不出這個評審分得出對錯' : '算不出來（人工標記裡要同時有對和錯）'}`,
      `- 一致程度 Cohen's kappa：${Number.isNaN(a.kappa.value) ? '算不出來' : a.kappa.value.toFixed(2)}`, '',
      '| | AI 說對 | AI 說錯 |', '|---|---|---|', `| 人說對 | ${a.tp} | ${a.fn} |`, `| 人說錯 | ${a.fp} | ${a.tn} |`, '',
      '## 怎麼算的', '', '修正公式來自 judge-checker 0.7.0（Lee et al., arXiv 2511.21140）：用你改過的題目量出 AI 看走眼的比例，再修正其他題目的通過率。',
      `只看人工那一列用 Wilson 95% 範圍。${left().length ? '標題採用兩個範圍裡較窄的那個。' : '全部改完時，標題直接用人改的分數。'}`,
      '前提：改的題目是隨機抽的，而且改題的人判斷正確。', ''].join('\n');
  }
  function save(text, file, type) {
    const a = el('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = file;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  const cell = (x) => /[",\n\r]/.test(x) ? `"${x.replaceAll('"', '""')}"` : x;
  function csv() {
    const head = ['id', 'judge_label', 'human_label', 'question', 'reference', 'output'];
    return '\uFEFF' + [head, ...rows.map((r) => [r.id, r.judge, r.human || '', r.q, r.r, r.a])].map((r) => r.map(cell).join(',')).join('\n') + '\n';
  }
  const done = (t) => { $('jcDone').textContent = t; };

  $('jcMine').onclick = () => { const p = $('jcPaste'); p.hidden = !p.hidden; say('', ''); if (!p.hidden) $('jcText').focus(); };
  $('jcSample').onclick = () => {
    if (mineCount && !asked) { asked = true; $('jcSample').textContent = `再按一次，清掉你改的 ${mineCount} 題`; return; }
    asked = false; $('jcSample').textContent = '重新載入範例'; rows = []; loadSample(0); $('jcPaste').hidden = true; say('', ''); last(''); done(''); draw(); };
  $('jcFill').onclick = () => { $('jcText').value = 'id,judge_label,question,reference,output\n' + EX.slice(0, 30).map((x) => [x.id, x.j[1] === '1' ? 'pass' : 'fail', x.q, x.r, x.a].map(cell).join(',')).join('\n'); say('填好 30 題當格式範例，可以直接按「開始抽查」，或換成你的資料。', 'ok'); };
  $('jcGo').onclick = () => { try { loadMine($('jcText').value, '貼上的資料'); } catch (e) { say(e.message, 'err'); } };
  $('jcFile').onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try { loadMine(await file.text(), file.name); } catch (x) { say(x.message, 'err'); }
    e.target.value = '';
  };
  $('jcWhich').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; loadSample(+b.dataset.k); last(''); draw(); };
  $('jcOk').onclick = () => grade('pass');
  $('jcNo').onclick = () => grade('fail');
  $('jcUndo').onclick = () => { const i = history.pop(); if (i !== undefined) { rows[i].human = null; if (rows[i].mine) { rows[i].mine = false; mineCount--; } } last('撤銷了上一題。'); draw(); };
  $('jcAuto').onclick = () => { auto(20); last('照資料集的人工標記，又改了 20 題。'); draw(); };
  $('jcReport').onclick = () => { save(report(), 'judge-report.md', 'text/markdown'); done('已下載報告。'); };
  $('jcCopy').onclick = async () => { try { await navigator.clipboard.writeText(report()); done('已複製報告。'); } catch { done('瀏覽器不讓複製，請改用下載。'); } };
  $('jcCsv').onclick = () => { save(csv(), 'judge-labels.csv', 'text/csv'); done('已下載標記檔。下次上傳它，就能接著改。'); };

  loadSample(0);
  last('');
  draw();
}
