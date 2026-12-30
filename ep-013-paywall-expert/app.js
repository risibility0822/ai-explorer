{
  const $ = (id) => document.getElementById(id), P = window.Paywall, EX = window.EXAMPLES, NS = 'http://www.w3.org/2000/svg';
  const el = (t, a = {}, s) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); if (s != null) e.textContent = s; return e; };
  const pc = (x, d = 1) => (100 * x).toFixed(d) + '%', sg = (x, d = 1) => (x < 0 ? '−' : '+') + (100 * Math.abs(x)).toFixed(d) + '%', usd = (x) => (x < 0 ? '−' : '') + '$' + Math.abs(x).toFixed(3);
  const NAME = { SHIP: '換新價', BACK: '退回舊價', HOLD: '再等等', SMALL: '再等等' };
  const LOOK = { day: '每天看', week: '每週看一次', once: '只在最後看一次' };
  let rows = [], day = 0, half = 0, halfSay = '', left = false, last = null, note = '', timer = 0, composing = false;

  // ── 讀資料：每行一天，最後四個數字是 舊價人數、舊價購買、新價人數、新價購買 ──
  function parse(text, cumulative, typing) {
    const out = [], bad = []; out.lead = []; let half = 0, swapped = false; const all = text.replace(/^\uFEFF/, '').split(/\r?\n/);
    all.forEach((raw, i) => {
      const line = raw.trim(); if (!line) return;
      const cells = (line.replace(/"([^"]*)"/g, (_, q) => q.replace(/,/g, '')).split(/\s*[,\t;，、]\s*|\s+/)).filter((c) => c !== '');
      const four = cells.slice(-4).map((c) => /^\d+$/.test(c) ? +c : NaN);
      if ((typing || (out.length && cells.length < 4)) && i === all.length - 1 && cells.length <= 5 && (cells.length < 4 || four.some(Number.isNaN) || four[1] > four[0] || four[3] > four[2])) { half = i + 1; swapped = cells.length >= 4 && !four.some(Number.isNaN); return; }
      if (cells.length < 4 || four.some(Number.isNaN)) { if (!out.length && !bad.length && !/\d/.test(cells.slice(-4).join(''))) return; bad.push(`第 ${i + 1} 行要有四個整數：舊價人數、舊價購買、新價人數、新價購買`); return; }
      if (cells.length > 5 && cells.slice(1, -4).some((c) => /^\d+$/.test(c))) { bad.push(`第 ${i + 1} 行數字太多，日期後面只放四個整數，不要加千分位逗號`); return; }
      out.push(four); out.lead.push(cells.length === 5 && /^\d+$/.test(cells[0]) && !/^(19|20)\d{6}$/.test(cells[0]) ? +cells[0] : null);
    });
    if (out.length && out.lead.some((v) => v !== null)) { const ok = out.length > 1 && out.lead.every((v, i) => v !== null && (!i || v === out.lead[i - 1] + 1)); if (!ok) bad.push('每行多了一個數字。日期後面只放四個整數，不要加千分位逗號'); }
    let list = out;
    if (cumulative) list = out.map((r, i) => i ? r.map((v, j) => v - out[i - 1][j]) : r);
    list.forEach((r, i) => { if (r.some((v) => v < 0)) bad.push(`第 ${i + 1} 筆比前一天少，不像累計數字`); else if (r[1] > r[0] || r[3] > r[2]) bad.push(`第 ${i + 1} 筆的購買數比人數多，欄位可能放反了`); });
    if (list.length > 180) bad.push('最多 180 天');
    const looksCum = !cumulative && list.length > 3 && list.every((r, i) => !i || (r[0] > list[i - 1][0] && r[2] > list[i - 1][2]));
    return { list, bad, looksCum, half, swapped };
  }
  const val = (id) => Number($(id).value);
  function settings() {
    const s = { old: val('pwOld'), neu: val('pwNew'), fee: val('pwFee'), plan: Math.round(val('pwPlan')), look: $('pwLook').value };
    if (!(s.old > 0 && s.neu > 0)) return { blank: !(s.old || s.neu || rows.length), err: s.old || s.neu || rows.length ? '先填舊價和新價，兩個都要大於 0' : '先填舊價和新價，再貼每天的數字，或按一個範例看看。' };
    if (!(s.fee >= 0 && s.fee < 100)) return { err: '商店抽成要在 0 到 99 之間' };
    if (!(s.plan >= 1 && s.plan <= 180)) return { err: '打算測幾天要在 1 到 180 之間' };
    return s;
  }
  const sum = (list) => list.reduce((c, r) => c.map((v, i) => v + r[i]), [0, 0, 0, 0]);

  // ── 判決：原版規則＋「看太多次」的加嚴線 ──
  function judge(list, s) {
    const keep = 1 - s.fee / 100, v1 = s.old * keep, v2 = s.neu * keep, path = []; let c = [0, 0, 0, 0];
    for (const r of list) { c = c.map((v, i) => v + r[i]); path.push(c[0] && c[2] ? P.compare(c[0], c[1], v1, c[2], c[3], v2) : null); }
    const now = path[path.length - 1]; if (!now) return null;
    const total = list.length === 1 && s.plan > 1, seen = total ? s.plan : list.length, plan = Math.max(s.plan, seen);
    const avg = [c[0] / seen, c[2] / seen], days = [];
    for (let i = 0; i < plan; i++) days.push(!total && i < list.length ? [list[i][0], list[i][2]] : avg.map(Math.round));
    const looks = []; for (let i = 0; i < plan; i++) if (s.look === 'day' || i === plan - 1 || (s.look === 'week' && ((i + 1) % 7 === 0 || i === seen - 1))) looks.push(i);
    const cfg = { p: now.p1, oldPrice: s.old, newPrice: s.neu, days };
    const sim = P.simulate({ ...cfg, looks, seed: looks.length === 1 ? 2 : 1 }), one = P.simulate({ ...cfg, looks: [plan - 1], seed: 2 });
    const early = s.look === 'once' && seen < plan, line = sim && s.look !== 'once' ? sim.strict : 1.96; // 只看一次就照原來的 1.96
    let final = now.verdict, why;
    const clear = now.verdict === 'SHIP' || now.verdict === 'BACK', word = now.verdict === 'SHIP' ? '新價賺比較多' : '新價賺比較少';
    if (now.small) why = '有一組的購買（或沒買）不到 25 人，還不能判。';
    else if (early) { final = 'HOLD'; why = `你說第 ${plan} 天才看，現在是第 ${seen} 天。時間到了再判。`; }
    else if (clear && Math.abs(now.z) <= line) { final = 'HOLD'; why = `只看今天，${word}。但你${s.look === 'day' ? '每天都看' : '每週都看'}，機會多了，碰巧也多了，這個差距還不夠大。`; }
    else if (clear) why = `${word}，而且差距大到不像碰巧${s.look === 'once' ? '' : '，把你看了很多次也算進去了'}。`;
    else why = '兩個價格賺的還分不出高下。';
    let next = '';
    if (final === 'SHIP') next = '下一步：換成新價，接著盯續訂和退款，這裡沒算進去。';
    else if (final === 'BACK') next = '下一步：退回舊價，或改測別的價格。';
    else if (early) next = `下一步：再收 ${plan - seen} 天，中間不要看。`;
    else if (now.z) {
      const m = ((line + .84) / Math.abs(now.z)) ** 2, more = Math.ceil((m - 1) * seen);
      next = more <= 0 ? '下一步：照計畫收滿再看。' : more > 365 ? `下一步：${seen < plan ? `照計畫收到第 ${plan} 天。` : '這場沒有結論。'}差距太小，照這樣要測一年以上，不如改測差更多的價格。` : more > plan - seen ? (seen < plan ? `下一步：照計畫收到第 ${plan} 天。到時還分不出來，就重開一場更長的測試。` : `下一步：時間到了還分不出來，這場就當沒有結論。要再測就重開，照現在的差距大約要 ${more + seen} 天。`) : `下一步：如果差距維持這樣，粗估還要再收 ${more} 天。`;
      if (now.small) next = '下一步：先收到兩組都超過 25 人購買。';
    }
    return { now, path, sim, one, line, final, why, next, seen, plan, total, c, v1, v2, clear, early };
  }

  // ── 圖：每天累計的差距和 95% 範圍 ──
  function chart(res, full, s) {
    const box = $('pwChart'), W = Math.max(280, box.clientWidth), H = 190, L = 46, R = 12, T = 10, B = 26, keep = 1 - s.fee / 100; box.textContent = '';
    const pts = []; let c = [0, 0, 0, 0];
    full.forEach((r, i) => { c = c.map((v, j) => v + r[j]); const x = c[0] && c[2] ? P.compare(c[0], c[1], s.old * keep, c[2], c[3], s.neu * keep) : null; if (x && x.r1 > 0 && !x.small) pts.push({ i, x, g: x.d / x.r1, lo: x.lo / x.r1, hi: x.hi / x.r1 }); });
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': '每天累計的差距和可能範圍' });
    if (!pts.length) { box.append(Object.assign(document.createElement('p'), { textContent: '兩組都超過 25 人購買之後，這裡才會有圖。' })); return; }
    const top = Math.min(1.2, Math.max(.3, ...pts.map((q) => Math.max(Math.abs(q.lo), Math.abs(q.hi))))), n = Math.max(2, full.length);
    const X = (i) => L + (W - L - R) * i / (n - 1), Y = (v) => T + (H - T - B) * (1 - (Math.max(-top, Math.min(top, v)) + top) / (2 * top));
    const cut = pts.filter((q) => q.i < day), later = pts.filter((q) => q.i >= day - 1);
    const area = (a) => a.map((q, k) => (k ? 'L' : 'M') + X(q.i) + ' ' + Y(q.hi)).join('') + a.slice().reverse().map((q) => 'L' + X(q.i) + ' ' + Y(q.lo)).join('') + 'Z', path = (a) => a.map((q, k) => (k ? 'L' : 'M') + X(q.i) + ' ' + Y(q.g)).join('');
    for (const v of [top, 0, -top]) svg.append(el('text', { x: L - 6, y: Y(v) + 4, 'text-anchor': 'end', class: 'ax' }, v ? sg(v, 0) : '一樣'));
    if (later.length > 1) svg.append(el('path', { d: area(later), class: 'band later' }), el('path', { d: path(later), class: 'gap later' }));
    if (cut.length > 1) svg.append(el('path', { d: area(cut), class: 'band' }), el('path', { d: path(cut), class: 'gap' }));
    svg.append(el('line', { x1: L, x2: W - R, y1: Y(0), y2: Y(0), class: 'zero' }));
    for (const q of pts) { const on = q.i < day, v = q.x.verdict, x = X(q.i), y = Y(q.g), k = 'pt ' + v + (on ? '' : ' later'); svg.append(v === 'SHIP' ? el('path', { d: `M${x} ${y - 6}l6 10h-12z`, class: k }) : v === 'BACK' ? el('path', { d: `M${x} ${y + 6}l6 -10h-12z`, class: k }) : el('circle', { cx: x, cy: y, r: 2.5, class: k })); }
    if (full.length > 1) { svg.append(el('line', { x1: X(day - 1), x2: X(day - 1), y1: T, y2: H - B, class: 'today' })); svg.append(el('text', { x: L, y: H - 8, class: 'ax' }, '第 1 天'), el('text', { x: W - R, y: H - 8, 'text-anchor': 'end', class: 'ax' }, `第 ${full.length} 天`)); }
    box.append(svg);
  }
  function grid(res) {
    const g = $('pwGrid'); g.textContent = '';
    if (!res.sim) { $('pwRisk').textContent = '新價低太多，不可能剛好賺一樣，所以這裡算不出喊錯的機率。'; return; }
    const w = Math.round(100 * (res.sim.ship + res.sim.back)), o = Math.round(100 * (res.one.ship + res.one.back));
    for (let i = 0; i < 100; i++) { const d = document.createElement('i'); if (i < w) d.className = 'x'; g.append(d); }
    g.setAttribute('aria-label', `100 場裡大約 ${w} 場喊錯`);
    $('pwRisk').textContent = `就算兩個價錢其實賺一樣多，照 Paywall Expert 的規則「${LOOK[$('pwLook').value]}${$('pwLook').value === 'once' ? '' : '、有結果就停'}」，${res.plan} 天內 100 場約有 ${w} 場會喊錯${$('pwLook').value === 'once' ? '。' : `；只在最後看一次是 ${o} 場。`}這裡照資料裡的人數重新模擬。`;
  }

  function render() {
    const s = settings(), has = rows.length > 0; $('pwGo').hidden = true;
    $('pwSay').dataset.kind = (s.err && !s.blank) || note || left ? 'err' : 'ok';
    if (s.err || !has) { last = null; $('pwOut').hidden = true; $('pwEmpty').hidden = false; $('pwEmpty').firstElementChild.textContent = s.err || (note ? '資料有地方要修，看輸入框下面的說明。' : '貼上每天的數字，或先按一個範例。'); $('pwSay').textContent = half && !note ? `${halfSay}。每行要四個數字。` : s.err || note || '還沒有資料。每行一天，四個整數。'; return; }
    day = Math.min(Math.max(1, day), rows.length);
    const res = judge(rows.slice(0, day), s);
    if (!res) { last = null; $('pwOut').hidden = true; $('pwEmpty').hidden = false; $('pwEmpty').firstElementChild.textContent = '兩組都要有人才能比。'; $('pwSay').textContent = '兩組都要有人才能比。'; return; }
    last = { res, s }; $('pwOut').hidden = false; $('pwEmpty').hidden = true;
    $('pwDayRow').hidden = rows.length < 2; $('pwDay').max = rows.length; $('pwDay').value = day; $('pwDayN').textContent = `第 ${day} 天，共 ${rows.length} 天`;
    const n = res.now; $('pwStamp').dataset.v = res.final; $('pwStamp').textContent = NAME[res.final];
    $('pwWhy').textContent = res.why; $('pwNext').textContent = res.next; $('pwRaw').dataset.v = n.verdict; $('pwRaw').textContent = NAME[n.verdict]; $('pwLab').textContent = s.look === 'once' ? '照你說好的日期' : `算進你${s.look === 'day' ? '每天' : '每週'}都看`;
    $('pwConv').textContent = `${pc(n.p1)} → ${pc(n.p2)}`; $('pwRev').textContent = `${usd(n.r1)} → ${usd(n.r2)}`;
    $('pwGap').textContent = n.r1 ? `${sg(n.d / n.r1)}（可能在 ${sg(n.lo / n.r1, 0)} 到 ${sg(n.hi / n.r1, 0)}）` : '舊價還沒有人買';
    $('pwSay').textContent = `讀到 ${rows.length} ${rows.length === 1 ? `行，當成 ${s.plan} 天的總數` : '天'}${half ? `，${halfSay}` : ''}。`; $('pwGo').textContent = `看判決：${NAME[res.final]} ↓`; $('pwGo').hidden = false;
    chart(res, rows, s); $('pwChartBox').hidden = rows.length < 2; grid(res);
  }
  const later = () => { clearTimeout(timer); timer = setTimeout(render, 90); };
  function read(keepDay, typing) {
    const r = parse($('pwData').value, $('pwCum').checked, typing); half = r.half; halfSay = !half ? '' : r.swapped ? `第 ${half} 行的購買數比人數多，欄位可能放反了` : typing ? `第 ${half} 行還沒打完` : `第 ${half} 行不完整，沒算進去`; left = !!half && !typing; rows = r.bad.length ? [] : r.list; note = r.bad.length ? r.bad.slice(0, 3).join('；') : '';
    $('pwHint').hidden = !r.looksCum; if (!keepDay) day = rows.length; render();
  }
  function put(o) { $('pwOld').value = o.old; $('pwNew').value = o.neu; $('pwFee').value = o.fee; $('pwPlan').value = o.plan; $('pwLook').value = o.look; $('pwCum').checked = false; $('pwData').value = o.rows.map((r) => r.join(', ')).join('\n'); day = o.day; read(true); }
  const SAMPLE = {
    fake: { old: 6.99, neu: 8.99, fee: 15, plan: 28, look: 'day', rows: EX.fake.rows, day: EX.fake.day, say: `模擬資料：兩個價錢其實賺一樣多。第 ${EX.fake.day} 天看起來贏了，往右拉一天再看。` },
    real: { old: 6.99, neu: 8.99, fee: 15, plan: 28, look: 'day', rows: EX.real.rows, day: EX.real.day, say: `模擬資料：新價真的多賺 20%。把每天偷看也算進去，第 ${EX.real.day} 天才敢喊。挑過的一場，不是每場都這麼順。` },
    readme: { old: 6.99, neu: 8.99, fee: 15, plan: 14, look: 'once', rows: [[4000, 320, 4100, 290]], day: 1, say: '專案說明裡的例子，只有總數；天數沒寫，先假設 14 天。' },
  };
  function pressed(k) { document.querySelectorAll('#demo [data-sample]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.sample === k))); $('pwAbout').textContent = k ? SAMPLE[k].say : '你的資料只留在這個瀏覽器分頁。'; }
  function sample(k) { $('pwPanes').classList.remove('mine'); put(SAMPLE[k]); pressed(k); }

  function memo() {
    const { res, s } = last, n = res.now, d = new Date(), date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return [`# 漲價測試判決書（${date}）`, '', `**判決：${NAME[res.final]}**${res.final !== n.verdict && NAME[res.final] !== NAME[n.verdict] ? `（只看今天的話，Paywall Expert 會說：${NAME[n.verdict]}）` : ''}`, '', res.why, res.next, '',
      '| | 舊價 | 新價 |', '|---|---|---|', `| 價格 | $${s.old} | $${s.neu} |`, `| 人數 | ${P.comma(res.c[0])} | ${P.comma(res.c[2])} |`, `| 購買 | ${P.comma(res.c[1])} | ${P.comma(res.c[3])} |`, `| 轉換率 | ${pc(n.p1, 2)} | ${pc(n.p2, 2)} |`, `| 每位使用者淨收（扣 ${s.fee}% 抽成） | ${usd(n.r1)} | ${usd(n.r2)} |`, '',
      `看法：${LOOK[s.look]}；資料到第 ${res.seen} 天，打算測 ${res.plan} 天。`,
      res.sim ? `喊錯的機率：如果兩個價格其實賺一樣多，照 Paywall Expert 的規則這樣看，${res.plan} 天內約 ${pc(res.sim.ship + res.sim.back, 0)} 會喊錯（模擬 ${P.comma(res.sim.runs)} 場）。第二個章的門檻（加嚴線）${res.line.toFixed(2)}，Paywall Expert 是 1.96。` : '喊錯的機率：新價低太多，算不出來。', '',
      '## Paywall Expert 的計算結果（用它的 pw.py compare 移植版）（A＝舊價，B＝新價）', '', '```', P.compareText(res.c[0], res.c[1], res.v1, res.c[2], res.c[3], res.v2), '```', '',
      '## 沒算進去的', '', '續訂、退款、稅、試用期、節慶。兩組必須是同一段時間隨機分的。', '', '加嚴線是 AI 探索誌自己加的，不是 Paywall Expert 的功能。https://risibility0822.github.io/ai-explorer/ep-013-paywall-expert/', ''].join('\n');
  }
  function done(t) { $('pwDone').textContent = t; }
  async function copy(text, ok) { try { await navigator.clipboard.writeText(text); done(ok); } catch { const t = document.createElement('textarea'); t.value = text; document.body.append(t); t.select(); const y = document.execCommand('copy'); t.remove(); done(y ? ok : '瀏覽器不准複製，請改用下載。'); } }
  const pack = () => { const s = last.s; return '#t=' + [s.old, s.neu, s.fee, s.plan, s.look, day].join('_') + '~' + rows.map((r) => r.join('.')).join('-'); };
  function unpack(h) {
    const m = /^#t=([\d.]+)_([\d.]+)_([\d.]+)_(\d+)_(day|week|once)_(\d+)~([\d.-]+)$/.exec(h); if (!m) return false;
    const list = m[7].split('-').map((r) => r.split('.').map(Number)); if (list.length > 180 || list.some((r) => r.length !== 4 || r.some((v) => !Number.isInteger(v)))) return false;
    put({ old: m[1], neu: m[2], fee: m[3], plan: m[4], look: m[5], rows: list, day: +m[6] }); pressed(''); $('pwAbout').textContent = '這是別人分享給你的測試。'; return true;
  }

  $('pwMine').onclick = () => { $('pwPanes').classList.add('mine'); $('pwData').value = ''; $('pwOld').value = ''; $('pwNew').value = ''; $('pwCum').checked = false; pressed(''); read(); $('pwOld').focus(); };
  document.querySelectorAll('#demo [data-sample]').forEach((b) => { b.onclick = () => { sample(b.dataset.sample); done(''); }; });
  $('pwDay').oninput = () => { day = +$('pwDay').value; $('pwDayN').textContent = `第 ${day} 天，共 ${rows.length} 天`; later(); };
  $('pwData').addEventListener('compositionstart', () => { composing = true; }); $('pwData').addEventListener('compositionend', () => { composing = false; pressed(''); read(false, true); });
  $('pwData').oninput = () => { if (!composing) { pressed(''); read(false, true); } };
  $('pwData').onblur = () => { if (half) read(); };
  $('pwGo').onclick = () => { $('pwStamp').scrollIntoView({ block: 'center' }); };
  $('pwCum').onchange = () => read();
  for (const id of ['pwOld', 'pwNew', 'pwFee', 'pwPlan']) $(id).oninput = later; $('pwLook').onchange = render;
  $('pwFile').onchange = async (e) => { const f = e.target.files[0]; if (!f) return; if (f.size > 1e6) { $('pwSay').dataset.kind = 'err'; $('pwSay').textContent = '檔案超過 1 MB，不像每天一行的表。'; } else { $('pwData').value = await f.text(); pressed(''); read(); } e.target.value = ''; };
  $('pwSave').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([memo()], { type: 'text/markdown' })); a.download = 'price-test-verdict.md'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); done('已下載判決書。'); };
  $('pwCopy').onclick = () => copy(memo(), '已複製判決書，可以貼給同事。');
  $('pwLink').onclick = () => copy(location.href.split('#')[0] + pack(), '已複製連結。你的數字就寫在連結裡，拿到的人都看得到。');
  let w = innerWidth; addEventListener('resize', () => { if (innerWidth !== w) { w = innerWidth; later(); } });
  addEventListener('hashchange', () => unpack(location.hash));
  if (!unpack(location.hash)) sample('fake');
}
