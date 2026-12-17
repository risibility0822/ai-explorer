// AI 店長養成班：頁面邏輯。規則與訓練都在 engine.js（頁面和 worker.js 用同一份）。
{
const $ = (id) => document.getElementById(id);
const WD = '一二三四五六日';
const CODE = { h: 'crate-half', f: 'crate-full', d: 'discount', p: 'premium', o: 'open' };
const REV = Object.fromEntries(Object.entries(CODE).map(([k, v]) => [v, k]));
const FEATS = ['forecast', 'aged', 'fresh', 'price', 'day'];
const DEF_SEED = 20261217, START_CASH = 180, TARGET = 130;
const money = (v) => (v < 0 ? '−' : '') + '$' + Math.abs(Math.round(v));
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const rows = (tbody, list) => { tbody.replaceChildren(...list.map((cells) => { const tr = el('tr'); cells.forEach((c, i) => { const td = el('td', c.t ?? c, i === 0 ? '' : 'n'); if (c.cls) td.className += ' ' + c.cls; tr.append(td); }); return tr; })); };

let G = null, seed = DEF_SEED, acts = '', warnText = '';
let last = null, prev = null;
let model = null, exam = null, busy = false, job = 0, runs = 0, worker = null;
window.__demo = { get G() { return G; }, get model() { return model; }, get exam() { return exam; }, get busy() { return busy; }, get seed() { return seed; }, get acts() { return acts; }, get runs() { return runs; } };

const settings = () => ({
  n: +$('selN').value,
  feats: [...document.querySelectorAll('#feats input')].filter((i) => i.checked).map((i) => i.value),
  d: +$('selD').value,
});

// ── 分享網址：設定＋你玩的那一局（種子與每步動作）存在 # 後面 ──
const hashStr = () => { const s = settings(); return new URLSearchParams({ n: s.n, f: s.feats.join('.'), d: s.d, s: seed, a: acts }).toString(); };
const updateHash = () => history.replaceState(null, '', '#' + hashStr());
function fromHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  const s = Number(p.get('s'));
  if (!p.has('s') || !Number.isInteger(s) || s < 1 || s >= 2 ** 32) return false;
  const setSel = (id, v) => { const sel = $(id); if ([...sel.options].some((o) => o.value === v)) sel.value = v; };
  if (p.has('n')) setSel('selN', p.get('n'));
  if (p.has('d')) setSel('selD', p.get('d'));
  if (p.has('f')) { const want = p.get('f').split('.'); document.querySelectorAll('#feats input').forEach((i) => { i.checked = want.includes(i.value); }); }
  invalidate();
  startGame(s, (p.get('a') || '').replace(/[^hfdpo]/g, ''));
  return true;
}

// ── 第 1 步：顧店 ──
function startGame(s, replay) {
  seed = s; acts = ''; warnText = '';
  G = GAEngine.newGame(seed, { split: 'showcase', difficulty: +$('selD').value });
  for (const c of replay || '') {
    if (!G.legal().some((a) => a.id === CODE[c])) { warnText = `分享網址裡第 ${acts.length + 1} 步不是合法動作，只重現到這裡。`; break; }
    G.step(CODE[c]); acts += c;
  }
  renderGame();
}
function act(c) {
  if (!G || G.status() !== 'playing') return;
  try { G.step(CODE[c]); acts += c; warnText = ''; } catch (e) { warnText = '這個動作現在不能做：' + e.message; }
  renderGame(); updateHash();
}
function renderGame() {
  const o = G.observe(), done = G.status() !== 'playing', log = G.log, legal = new Set(G.legal().map((a) => a.id));
  $('mkDay').textContent = done ? (log.length >= 14 ? '14 天結束' : `第 ${log.length} 天提早關店`) : `第 ${o.day}／14 天`;
  $('mkWx').textContent = done ? '' : `星期${WD[o.weekday]}・${o.weather === 'rain' ? '雨天' : '晴天'}${o.weekday >= 5 ? '（週末客人多）' : ''}`;
  $('mkSeed').textContent = `局號 ${seed}`;
  const days = $('mkDays'); if (!days.children.length) for (let i = 0; i < 14; i++) days.append(el('span'));
  [...days.children].forEach((d, i) => { d.className = i < log.length ? 'done' : (i === log.length && !done ? 'now' : ''); });
  const crates = [];
  for (let i = 0; i < Math.min(o.aged, 36); i++) crates.push(el('i'));
  for (let i = 0; i < Math.min(o.fresh, 36); i++) crates.push(el('i', null, 'new'));
  $('mkCrates').replaceChildren(...crates);
  const total = o.aged + o.fresh;
  $('mkStock').textContent = total ? `貨架上共 ${total} 件（實心＝新貨，空心＝舊貨）` : (done ? '貨架是空的' : '貨架是空的，先進貨');
  $('mkFc').textContent = o.forecast; $('mkPr').textContent = '$' + o.price; $('mkCash').textContent = money(o.cash);
  $('mkRent').textContent = '$' + o.rent; $('mkFresh').textContent = o.fresh; $('mkAged').textContent = o.aged;
  const profit = o.cash - START_CASH;
  $('mkMeterTx').textContent = `目前賺 ${money(profit)}，目標 $${o.target}`;
  $('mkMeter').firstElementChild.style.width = Math.max(0, Math.min(1, profit / 150)) * 100 + '%';
  document.querySelectorAll('[data-act]').forEach((b) => { b.disabled = !legal.has(CODE[b.dataset.act]); });
  const today = acts.slice(acts.lastIndexOf('o') + 1), ordered = /[hf]/.test(today), priced = /[dp]/.test(today);
  let nO = '', nP = '';
  if (!done) {
    if (ordered) nO = '今天已進貨'; else if (!legal.has('crate-half')) nO = '現金不夠進貨'; else if (!legal.has('crate-full')) nO = '現金不夠進 12 件';
    if (priced) nP = '今天已定價'; else if (!ordered) nP = '要先進貨才能定價（不選就是 $11）';
  }
  $('noteOrd').textContent = nO; $('notePri').textContent = nP;
  const last = log[log.length - 1];
  $('mkLast').textContent = (warnText ? warnText + ' ' : '') + (last
    ? `第 ${last.day} 天：賣了 ${last.sold} 件、丟了 ${last.waste} 件、收入 ${money(last.revenue)}，付房租 ${money(last.rent)}。`
    : (done ? '' : '先進貨（6 或 12 件），再選價格（不選就是 $11），按開店。')) + (done ? '接著到第 2 步，養一個 AI 來顧同一間店。' : '');
  const res = $('mkResult');
  if (done) {
    const r = G.result(); res.hidden = false; res.className = 'mk-result ' + (r.success ? 'win' : 'lose');
    res.replaceChildren(document.createTextNode(`${r.cash < 0 ? '現金變負，提早關店。' : ''}你賺了 ${money(r.profit)}（目標 $${r.target}）：`), el('b', r.success ? '贏' : '輸'));
  } else res.hidden = true;
  rows($('mkLog').tBodies[0], log.map((l) => [`${l.day}`, l.order, '$' + l.price, l.sold, l.waste, money(l.revenue), money(l.cash)]));
  $('demoFirst').hidden = log.length > 0 || acts.length > 0;
  renderCompare();
}

// ── 第 2 步：養 AI ──
const showExam = (on) => { $('exOut').hidden = !on; $('cmpBox').hidden = !on; $('exEmpty').hidden = on; };
function invalidate() {
  const had = !!model;
  job++; model = null; exam = null; busy = false;
  showExam(false);
  $('dlModel').disabled = true; $('dlCsv').disabled = true;
  $('trainBar').hidden = true; $('trainBtn').disabled = false;
  const m = $('trainMsg'); m.className = ''; m.textContent = had ? '設定改了，請重新訓練；上一次的成績會留著當對照。' : '';
}
function getWorker() {
  if (worker) return worker;
  worker = new Worker('worker.js');
  worker.onmessage = (e) => {
    const m = e.data; if (m.job !== job) return;
    if (m.type === 'progress') { const pct = Math.round(m.i / m.n * 100); $('trainBar').firstElementChild.style.width = pct + '%'; $('trainBar').setAttribute('aria-valuenow', pct); $('trainMsg').textContent = `訓練中：已練 ${m.i}／${m.n} 局…`; }
    else if (m.type === 'done') done(m);
    else fail(m.message);
  };
  worker.onerror = (e) => { worker = null; fail(e.message || '訓練程式啟動失敗（用檔案方式直接打開頁面時會這樣，請用網址打開）'); };
  return worker;
}
function fail(msg) {
  busy = false; $('trainBtn').disabled = false; $('trainBar').hidden = true;
  const m = $('trainMsg'); m.className = 'err'; m.textContent = '訓練失敗：' + msg;
}
function train() {
  if (busy) return;
  const s = settings(); invalidate(); busy = true;
  $('trainBtn').disabled = true; $('trainBar').hidden = false; $('trainBar').firstElementChild.style.width = '0%'; $('trainBar').setAttribute('aria-valuenow', 0);
  $('trainMsg').className = ''; $('trainMsg').textContent = `訓練中：已練 0／${s.n} 局…`;
  try { getWorker().postMessage({ job, n: s.n, difficulty: s.d, features: GAEngine.DEFAULT_FEATURES.filter((f) => s.feats.includes(f.field)) }); }
  catch (e) { fail(e.message); }
}
const FN = { forecast: '預估來客', aged: '舊貨數', fresh: '新貨數', price: '價格', day: '第幾天' };
function describe(m) {
  const f = m.features.map((x) => x.field), miss = FEATS.filter((k) => !f.includes(k));
  const w = !miss.length ? '五個全看' : (!f.length ? '什麼都看不到' : (miss.length === 1 ? '拿掉' + FN[miss[0]] : '只看' + f.map((k) => FN[k]).join('、')));
  return `${w}、${m.training.n} 局${m.training.difficulty !== 3 ? `、房租難度 ${m.training.difficulty}` : ''}`;
}
function done(m) {
  model = m.model; exam = m.exam; busy = false; runs++;
  prev = last; last = { wins: exam.q.wins, n: exam.q.n, desc: describe(model) };
  $('trainBtn').disabled = false; $('trainBar').hidden = true;
  const t = m.secs < 0.01 ? '不到 0.01' : m.secs.toFixed(2);
  const msg = $('trainMsg'), link = el('a', '成績在第 3 步');
  link.href = '#examPane'; link.addEventListener('click', (e) => { e.preventDefault(); toExam(); });
  msg.className = ''; msg.replaceChildren(document.createTextNode(`練了 ${model.training.n} 局、記住 ${model.training.states} 種情況、用了 ${t} 秒。`), link);
  $('dlModel').disabled = false; $('dlCsv').disabled = false;
  showExam(true);
  renderExam(); toExam();
}
const toExam = () => $('examPane').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });

// ── 第 3 步：考試 ──
const pct = (v) => Math.round(v * 100) + '%';
function renderExam() {
  const list = [['你的 AI 店長', exam.q, 'ai', true]];
  if (prev) list.push([`上一次（${prev.desc}）`, prev, 'prev', false]);
  list.push(['亂玩', exam.r, '', false], ['只看眼前收益（貪心）', exam.g, '', false]);
  $('exBars').replaceChildren(...list.map(([name, r, cls, withCi]) => {
    const row = el('div', null, 'r ' + cls), t = el('span', null, 't'), bar = el('i');
    bar.style.width = r.wins / r.n * 100 + '%'; t.append(bar);
    if (withCi) { const ci = el('b'); ci.style.left = r.interval[0] * 100 + '%'; ci.style.width = Math.max(0.5, (r.interval[1] - r.interval[0]) * 100) + '%'; t.append(ci); }
    row.append(el('span', name), t, el('span', `${r.wins}／${r.n}`, 'v'));
    if (withCi) row.append(el('span', `95% 區間：${pct(r.interval[0])}–${pct(r.interval[1])}`, 'ci'));
    return row;
  }));
  renderCompare();
}
function renderCompare() {
  if (!exam) return;
  const msg = $('cmpMsg'), wrap = $('cmpWrap');
  const played = G && G.status() !== 'playing';
  let say = `AI 在 64 局贏了 ${exam.q.wins} 局`, ai = null;
  if (prev) { const d = exam.q.wins - prev.wins; say += d ? `，比上一次${d > 0 ? '多贏' : '少贏'} ${Math.abs(d)} 局` : '，跟上一次一樣'; }
  if (played) ai = GAEngine.playPolicy(model, 'qLearning', seed, { split: 'showcase', difficulty: G.task.difficulty });
  if (!played) {
    wrap.hidden = true; msg.textContent = G && G.log.length ? '先把第 1 步這一局玩完，才能跟 AI 比同一局。' : '先玩第 1 步，才能跟 AI 比同一局。'; say += '。';
  } else {
    const mine = G.result();
    wrap.hidden = false; msg.textContent = `同一局（局號 ${seed}）：你賺 ${money(mine.profit)}，AI 賺 ${money(ai.profit)}${ai.log.length < 14 ? '（AI 提早關店了）' : ''}。`;
    const cash = (l) => (l ? money(l.cash) : '—'), det = (l) => (l ? `進 ${l.order}・$${l.price}・賣 ${l.sold}・丟 ${l.waste}` : '—');
    rows($('cmpTable').tBodies[0], Array.from({ length: 14 }, (_, i) => [`${i + 1}`, cash(G.log[i]), cash(ai.log[i])]));
    rows($('cmpDetail').tBodies[0], Array.from({ length: 14 }, (_, i) => [`${i + 1}`, det(G.log[i]), det(ai.log[i])]));
    cmpData = { you: G.log.map((l) => l.cash - START_CASH), ai: ai.log.map((l) => l.cash - START_CASH) }; drawCash();
    say += `；你這一局賺 ${money(mine.profit)}，AI 賺 ${money(ai.profit)}。`;
  }
  if (exam.q.wins <= exam.r.wins + 2) say += '跟亂玩差不多，表示它還沒學會：多練幾局再試試。';
  else if (exam.g.wins > exam.q.wins) say += '只看眼前收益的貪心反而贏得更多。';
  else say += `亂玩只贏 ${exam.r.wins} 局，所以它學到了東西。`;
  $('exSay').textContent = say;
}

// ── 帶走 ──
function save(name, text, type) {
  const a = el('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}
function csv() {
  const res = (g) => (g.won ? 'win' : 'lose');
  const out = ['seed,ai_profit,ai_result,ai_expired,random_profit,random_result,greedy_profit,greedy_result'];
  exam.q.games.forEach((q, i) => { const r = exam.r.games[i], g = exam.g.games[i]; out.push([q.seed, q.profit, res(q), q.expired, r.profit, res(r), g.profit, res(g)].join(',')); });
  return out.join('\n') + '\n';
}
async function copyLink() {
  updateHash();
  const out = $('shareOut');
  try { await navigator.clipboard.writeText(location.href); out.textContent = '已複製分享網址：' + location.href; }
  catch (e) { out.textContent = '瀏覽器不讓我們直接複製，請手動選取這串網址：' + location.href; }
}

// ── 主線的圖：從 lab/out/curve.json 與 parity.json 畫 ──
const NS = 'http://www.w3.org/2000/svg';
const sv = (t, a, txt) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); if (txt != null) e.textContent = txt; return e; };
const ABL = { none: '什麼都看不到', forecast: '只看預估來客', aged: '只看舊貨數', fresh: '只看新貨數', price: '只看價格', day: '只看第幾天', 'all five': '全部都看', 'all but forecast': '拿掉預估來客' };
let curve = null, officialRandom = null, cmpData = null;
function drawCash() {
  const box = $('cmpChart'); if (!cmpData) return;
  const all = [...cmpData.you, ...cmpData.ai, 0], lo = Math.min(...all), hi = Math.max(...all);
  const step = [10, 20, 50, 100, 200].find((x) => (hi - lo) / x <= 4) || 200, t0 = Math.floor(lo / step) * step, t1 = Math.ceil(hi / step) * step;
  const W = Math.max(280, box.clientWidth), H = 190, ml = 46, mr = 70, mt = 22, mb = 30, iw = W - ml - mr, ih = H - mt - mb;
  const X = (i) => ml + i / 13 * iw, Y = (v) => mt + ih - (v - t0) / (t1 - t0 || 1) * ih;
  const s = sv('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `14 天賺多少：你最後 ${money(cmpData.you.at(-1))}，AI 最後 ${money(cmpData.ai.at(-1))}` });
  s.append(sv('text', { class: 'mu', x: 0, y: 12 }, '賺多少'));
  for (let v = t0; v <= t1; v += step) s.append(sv('line', { class: v === 0 ? 'bl' : 'gd', x1: ml, x2: W - mr, y1: Y(v), y2: Y(v) }), sv('text', { class: 'mu', x: ml - 6, y: Y(v) + 4, 'text-anchor': 'end' }, money(v)));
  const ends = [];
  [[cmpData.you, 'you', '你'], [cmpData.ai, 'ai', 'AI']].forEach(([vals, k, name], idx) => {
    if (!vals.length) return;
    s.append(sv('polyline', { class: 'l-' + k, points: vals.map((v, i) => `${X(i)},${Y(v)}`).join(' ') }));
    const lx = X(vals.length - 1), ly = Y(vals.at(-1));
    s.append(idx ? sv('rect', { class: 'd-ai', x: lx - 5, y: ly - 5, width: 10, height: 10, transform: `rotate(45 ${lx} ${ly})` }) : sv('circle', { class: 'd-you', cx: lx, cy: ly, r: 5.5 }));
    ends.push({ y: ly, x: lx + 11, txt: `${name} ${money(vals.at(-1))}` });
  });
  ends.sort((a, b) => a.y - b.y); for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 15) ends[i].y = ends[i - 1].y + 15;
  ends.forEach((e) => s.append(sv('text', { class: 'vl', x: e.x, y: e.y + 4 }, e.txt)));
  [[1, 'start'], [7, 'middle'], [14, 'end']].forEach(([d, an]) => s.append(sv('text', { class: 'mu', x: X(d - 1), y: H - 8, 'text-anchor': an }, `第 ${d} 天`)));
  box.replaceChildren(s);
}
function drawChart1() {
  const box = $('chart1'); if (!curve) return;
  const L = curve.learning, rnd = curve.baselines.random.wins;
  const W = Math.max(300, box.clientWidth), H = 270, ml = 34, mr = 12, mt = 26, mb = 46, iw = W - ml - mr, ih = H - mt - mb;
  const X = (i) => ml + (i + 0.5) / L.length * iw, Y = (v) => mt + ih - v / 64 * ih;
  const s = sv('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': '學習曲線：' + L.map((p) => `練 ${p.n} 局，考試贏的中位數 ${p.median} 局`).join('；') + `；亂玩 ${rnd} 局` });
  [0, 16, 32, 48, 64].forEach((v) => { s.append(sv('line', { class: 'gd', x1: ml, x2: W - mr, y1: Y(v), y2: Y(v) }), sv('text', { class: 'mu', x: ml - 6, y: Y(v) + 4, 'text-anchor': 'end' }, v)); });
  s.append(sv('text', { class: 'mu', x: ml, y: 14 }, '考試贏幾局（滿分 64）'));
  s.append(sv('line', { class: 'bl', x1: ml, x2: W - mr, y1: Y(rnd), y2: Y(rnd) }), sv('text', { class: 'mu', x: W - mr, y: Y(rnd) - 6, 'text-anchor': 'end' }, `亂玩 ${officialRandom != null && officialRandom !== rnd ? rnd + '–' + Math.max(rnd, officialRandom) : rnd} 局`));
  s.append(sv('polyline', { class: 'tr', points: L.map((p, i) => `${X(i)},${Y(p.median)}`).join(' ') }));
  L.forEach((p, i) => {
    s.append(sv('line', { class: 'rg', x1: X(i), x2: X(i), y1: Y(p.min), y2: Y(p.max) }));
    p.runs.forEach((r, k) => s.append(sv('circle', { class: 'pt', cx: X(i) + (k - 2) * 5, cy: Y(r.wins), r: 3.2 })));
    s.append(sv('circle', { class: 'md', cx: X(i), cy: Y(p.median), r: 6.5 }), sv('text', { class: 'vl', x: X(i), y: Y(p.max) - 10, 'text-anchor': 'middle' }, p.median));
    s.append(sv('text', { class: 'mu', x: X(i), y: H - mb + 20, 'text-anchor': 'middle' }, p.n));
  });
  s.append(sv('text', { class: 'mu', x: ml + iw / 2, y: H - 6, 'text-anchor': 'middle' }, '練幾局（大點＝排中間的一次，小點＝每次練習）'));
  box.replaceChildren(s);
}
function drawChart2() {
  const box = $('chart2'); if (!curve) return;
  const names = { 'all five': '全部都看', 'all but forecast': '拿掉預估來客', 'all but aged': '拿掉舊貨數', 'all but fresh': '拿掉新貨數', 'all but price': '拿掉價格', 'all but day': '拿掉第幾天' };
  const labels = Object.keys(names), groups = curve.ablationRobust, HI = ['all five', 'all but forecast'];
  const W = Math.max(300, box.clientWidth), ml = 92, mr = 34, mt = 8, rh = 20, gh = rh * 2 + 12, H = mt + labels.length * gh + 34, iw = W - ml - mr;
  const X = (v) => ml + v / 64 * iw;
  const s = sv('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': '看得到不同資料時，考試贏的局數（排中間的一次與最低到最高）：' + labels.map((l) => names[l] + '：' + groups.map((g) => `練 ${g.n} 局 ${g.sets.find((x) => x.label === l).median} 勝`).join('、')).join('；') });
  [0, 16, 32, 48, 64].forEach((v) => s.append(sv('line', { class: 'gd', x1: X(v), x2: X(v), y1: mt, y2: H - 30 }), sv('text', { class: 'mu', x: X(v), y: H - 12, 'text-anchor': 'middle' }, v)));
  labels.forEach((l, gi) => {
    const y0 = mt + gi * gh;
    s.append(sv('text', { x: 0, y: y0 + rh + 4, style: HI.includes(l) ? 'font-weight:700' : '' }, names[l]));
    groups.forEach((g, k) => {
      const set = g.sets.find((x) => x.label === l), cy = y0 + rh / 2 + k * rh + 2, cls = k ? 'b' : (HI.includes(l) ? 'hi' : 'a');
      s.append(sv('line', { class: 'wk ' + cls, x1: X(set.min), x2: X(set.max), y1: cy, y2: cy }));
      s.append(k ? sv('rect', { class: 'dt ' + cls, x: X(set.median) - 5, y: cy - 5, width: 10, height: 10, transform: `rotate(45 ${X(set.median)} ${cy})` }) : sv('circle', { class: 'dt ' + cls, cx: X(set.median), cy, r: 5.5 }));
      s.append(sv('text', { class: 'vl', x: X(set.max) + 9, y: cy + 4 }, set.median));
    });
  });
  const f5 = groups[0].sets.find((x) => x.label === 'all five').median, nf = groups[0].sets.find((x) => x.label === 'all but forecast').median;
  s.append(sv('text', { class: 'an', x: X(3), y: mt + gh + 2 }, `${f5} → ${nf}`));
  box.replaceChildren(s, el('p', '考試贏幾局（滿分 64）。橘色＝全看 vs 拿掉預估來客（練 768 局）；灰色圓點＝其他組練 768 局，灰色菱形＝練 1536 局。', 'pn'));
}
function drawFigures() {
  const L = curve.learning, at = (n) => L.find((p) => p.n === n), rnd = curve.baselines.random.wins;
  const a3 = at(3), a12 = at(12), a192 = at(192), a768 = at(768), a1536 = at(1536);
  drawChart1(); drawChart2();
  const rhi = Math.max(rnd, officialRandom ?? rnd), rtxt = rhi === rnd ? rnd : `${rnd}–${rhi}`;
  $('cap1').textContent = `練 ${a3.n} 局、${a12.n} 局${a3.max + a12.max === 0 ? '全輸' : '幾乎全輸'}，之後越練越多贏，練到 ${a1536.n} 局贏 ${a1536.median} 局（5 組練習局排中間的那次，即中位數）。亂玩贏 ${rtxt} 局。每個小點是一組不同的練習局，線是最低到最高。`;
  const ms = $('msTrain'); if (ms) ms.textContent = a1536.msMedian;
  const set = (n, l) => curve.ablationRobust.find((g) => g.n === n).sets.find((x) => x.label === l);
  const f5 = set(768, 'all five'), nf = set(768, 'all but forecast'), nf2 = set(1536, 'all but forecast'), all2 = set(1536, 'all five'), ag = set(768, 'all but aged');
  const beat = ['forecast', 'aged', 'price', 'day'].every((k) => set(768, 'all but ' + k).median > f5.median);
  $('h3b').textContent = beat ? '練 768 局時，拿掉任何一個數字（除了「新貨數」）都比全看考得好' : '練 768 局時，拿掉一個數字，有的變好、有的變差';
  $('cap2').textContent = `練 768 局時，拿掉「預估來客」考得比全看好；練到 1536 局時反過來。拿掉舊貨數起伏最大（${ag.min}–${ag.max} 局）。每組設定用 5 組不重疊的練習局，點是排中間的那次，線是最低到最高。`;
}
function drawParity(p) {
  const g = (path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), p);
  const v = (x, f) => (x == null ? '—' : (f ? f(x) : x));
  const same = (a, b) => (a == null || b == null ? '—' : (a === b ? '相同' : '不同'));
  const q = (m) => g(`arena.${m}.q-learning.wins`), gr = (m) => g(`arena.${m}.greedy.wins`), ra = (m) => g(`arena.${m}.random-policy.wins`);
  const data = [
    ['訓練 768 局的時間（單次量測）', v(g('tables.trainMs.python'), (x) => (x / 1000).toFixed(1) + ' 秒'), v(g('tables.trainMs.js'), (x) => x + ' 毫秒'), '—'],
    ['記住的情況數', v(g('tables.q.statesPy')), v(g('tables.q.statesJs')), same(g('tables.q.statesPy'), g('tables.q.statesJs'))],
    ['Q 值的最大差距', '—', '—', v(g('tables.q.maxAbsDiffValues'))],
    ['每種情況選的動作', '—', '—', `${v(g('tables.q.decisionsIdentical'))}／${v(g('tables.q.decisionsTotal'))} 相同`],
    ['官方考試（用各自的 model）：Q-learning 勝場', v(q('pyModel')), v(q('jsModel')), same(q('pyModel'), q('jsModel'))],
    ['官方考試：貪心勝場', v(gr('pyModel')), v(gr('jsModel')), same(gr('pyModel'), gr('jsModel'))],
    ['官方考試：亂玩勝場', v(ra('pyModel')), v(ra('jsModel')), same(ra('pyModel'), ra('jsModel'))],
    ['本頁的考試：亂玩勝場（亂數產生方式不同）', v(g('engine.jsModel.random.arena.wins')), v(g('engine.jsModel.random.engine.wins')), same(g('engine.jsModel.random.arena.wins'), g('engine.jsModel.random.engine.wins'))],
  ];
  const t = el('table'), thead = el('thead'), tb = el('tbody');
  const hr = el('tr'); ['項目', '官方 Python 版', '瀏覽器版', '差異'].forEach((h) => { const th = el('th', h); th.scope = 'col'; hr.append(th); }); thead.append(hr);
  data.forEach((r) => { const tr = el('tr'); r.forEach((c, i) => tr.append(el('td', c, i ? 'n' : ''))); tb.append(tr); });
  t.append(thead, tb); const sc = el('div', null, 'scroll'); sc.append(t); $('parityBox').replaceChildren(sc);
}
async function loadFigures() {
  try {
    const [rc, rp] = await Promise.all([fetch('lab/out/curve.json'), fetch('lab/out/parity.json').catch(() => null)]);
    if (!rc.ok) throw new Error(rc.status);
    curve = await rc.json();
    if (rp && rp.ok) { const pj = await rp.json(); officialRandom = pj?.arena?.jsModel?.['random-policy']?.wins ?? null; drawParity(pj); }
    drawFigures();
  } catch (e) { $('chart1Msg').textContent = '資料產生中…（lab/out/curve.json 讀不到）'; $('cap1').textContent = '圖表資料讀不到：' + e.message; $('chart2').textContent = '資料產生中…'; $('cap2').textContent = '圖表資料讀不到。'; }
}

// ── 啟動 ──
function init() {
  if (typeof GAEngine === 'undefined') { $('demoFirst').textContent = '遊戲引擎（engine.js）沒有載入，請重新整理頁面。'; return; }
  document.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => act(b.dataset.act)));
  $('mkNew').addEventListener('click', () => { startGame(1 + Math.floor(Math.random() * 900000)); updateHash(); });
  $('mkAgain').addEventListener('click', () => { startGame(seed); updateHash(); });
  $('trainBtn').addEventListener('click', train);
  $('selN').addEventListener('change', () => { invalidate(); updateHash(); });
  document.querySelectorAll('#feats input').forEach((i) => i.addEventListener('change', () => { invalidate(); updateHash(); }));
  $('selD').addEventListener('change', () => { const played = acts.length > 0; invalidate(); startGame(seed); updateHash(); if (played) $('mkLast').textContent = '房租難度改了，這一局用新的房租重新開始。'; });
  $('dlModel').addEventListener('click', () => model && save('model.json', JSON.stringify(model), 'application/json'));
  $('dlCsv').addEventListener('click', () => exam && save('exam-results.csv', csv(), 'text/csv'));
  $('cpLink').addEventListener('click', copyLink);
  addEventListener('hashchange', fromHash);
  let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { drawChart1(); drawChart2(); drawCash(); }, 150); });
  if (!fromHash()) startGame(DEF_SEED);
}
init();
window.__qaReady = loadFigures();
}
