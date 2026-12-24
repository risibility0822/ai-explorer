/* 原型「剛剛好」：替你的錄音找出不輸 LAME 128k 的最低位元率，再用 FLAME 存成 MP3。 */
{
  const $ = s => document.querySelector(s), SR = 44100, MAX_MIN = 30;
  const RATES = { 1: [48, 64, 80, 96, 112], 2: [64, 80, 96, 112] }, BASE = 128;
  const EX = {
    talk: { url: 'examples/talk.flac', name: '人聲範例', stem: 'talk' },
    bed: { url: 'examples/bed.flac', name: '人聲＋配樂範例', stem: 'talk-music' },
    orch: { url: 'examples/orchestra.flac', name: '管弦樂範例', stem: 'orchestra' },
  };
  let src = null, run = 0, result = null, urlOut = null;

  /* ---------- 工人 ---------- */
  const pool = [], idle = [], queue = [];
  let seq = 0;
  const waiting = new Map();
  const SIZE = Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));
  function hire() {
    const w = new Worker('worker.js?v=1');
    w.onmessage = ({ data }) => {
      const t = waiting.get(data.id);
      if (!t) return;
      if ('progress' in data) { if (t.progress) t.progress(data.progress); return; }
      waiting.delete(data.id); idle.push(w); next();
      if (data.error) t.no(new Error(data.error)); else t.ok(data.out);
    };
    w.onerror = e => { for (const [id, t] of waiting) if (t.w === w) { waiting.delete(id); t.no(new Error(e.message || '背景程式載入失敗')); } };
    pool.push(w); idle.push(w);
  }
  function next() {
    while (idle.length && queue.length) { const w = idle.shift(), t = queue.shift(); t.w = w; waiting.set(t.id, t); w.postMessage({ id: t.id, op: t.op, arg: t.arg }); }
  }
  const job = (op, arg, progress) => new Promise((ok, no) => { while (pool.length < SIZE) hire(); queue.push({ id: ++seq, op, arg, progress, ok, no }); next(); });
  function fireAll() { pool.splice(0).forEach(w => w.terminate()); idle.length = 0; queue.length = 0; waiting.clear(); }

  /* ---------- 小工具 ---------- */
  const status = (t, kind = '', p = null) => {
    const s = $('#fsStatus'); s.textContent = t; s.dataset.kind = kind;
    $('#fsBar').hidden = p === null; if (p !== null) $('#fsBar').value = p;
  };
  const mb = b => { const v = b / 1e6; return (v < 10 ? v.toFixed(1) : Math.round(v)) + ' MB'; };
  const hourMB = kbps => kbps * 3600 / 8 / 1000;
  const css = (() => { const c = {}; return n => { const e = document.createElement('i'); e.style.color = `var(${n})`; $('#demo').append(e); c[n] = getComputedStyle(e).color; e.remove(); return c[n]; }; })();
  const decode = ab => new OfflineAudioContext(1, 1, SR).decodeAudioData(ab);
  async function resample(x, from, to) {
    const c = new OfflineAudioContext(1, Math.ceil(x.length * to / from), to), b = c.createBuffer(1, x.length, from), s = c.createBufferSource();
    b.copyToChannel(x, 0); s.buffer = b; s.connect(c.destination); s.start();
    return (await c.startRendering()).getChannelData(0);
  }
  function channels(buf) {
    const a = buf.getChannelData(0);
    if (buf.numberOfChannels < 2) return [a];
    const b = buf.getChannelData(1);
    for (let i = 0; i < a.length; i += 7) if (Math.abs(a[i] - b[i]) > 1e-4) return [a, b];
    return [a];   /* 左右一樣就當單聲道，不浪費位元 */
  }

  /* ---------- 降噪：切段平行跑，每段前面多算 3 秒暖身，接縫交叉淡化 ---------- */
  async function clean(ch, strength, tick) {
    const mono = ch.length > 1 ? ch[0].map((v, i) => (v + ch[1][i]) / 2) : ch[0];
    const [model, init] = await Promise.all([
      fetch('dpdfnet2_48khz_hr.onnx').then(r => { if (!r.ok) throw new Error('降噪模型下載失敗，請重試'); return r.arrayBuffer(); }),
      fetch('dpdfnet-init.json').then(r => r.json()),
    ]);
    const st = new Float32Array(init.size); st.set(init.erb, 0); st.set(init.spec, init.erb.length);
    const x = await resample(mono, SR, 48000), N = x.length, K = N > 48000 * 40 ? SIZE : 1, WARM = 48000 * 3, XF = 2400, done = new Array(K).fill(0);
    const parts = await Promise.all(Array.from({ length: K }, (_, k) => {
      const a = Math.floor(N * k / K), b = Math.floor(N * (k + 1) / K), from = Math.max(0, a - WARM), to = Math.min(N, b + XF + 2400);
      return job('denoise', { x: x.slice(from, to), model, init: st }, p => { done[k] = p; tick(done.reduce((s, v) => s + v, 0) / K); }).then(y => ({ a, b, from, y }));
    }));
    const out = new Float32Array(N);
    parts.forEach(({ a, b, from, y }, k) => {
      for (let i = a; i < Math.min(N, b + (k < K - 1 ? XF : 0)); i++) {
        const v = y[i - from];
        if (k && i < a + XF) { const w = (i - a) / XF; out[i] = out[i] * (1 - w) + v * w; } else out[i] = v;
      }
    });
    const y = await resample(out, 48000, SR), keep = strength === 'light' ? 10 ** (-12 / 20) : 0;
    return [mono.map((v, i) => keep * v + (1 - keep) * (y[i] || 0))];
  }

  /* 長檔只拿三段 12 秒（前、中、後各挑最大聲的）來比較 */
  function excerpt(ch) {
    const N = ch[0].length, L = SR * 12;
    if (N <= SR * 40) return ch;
    const cuts = [0, 1, 2].map(k => { const a = Math.floor(N * k / 3), z = Math.floor(N / 3); return a + Engine.loudest([ch[0].subarray(a, a + z)], L, z); });
    return ch.map(c => { const o = new Float32Array(L * 3); cuts.forEach((p, k) => o.set(c.subarray(p, p + L), k * L)); return o; });
  }

  /* ---------- 主流程 ---------- */
  async function start(user) {
    if (!src) { status('先選一個範例，或放進你的錄音檔。', 'err'); $('#fsFile').focus(); return; }
    const me = ++run, stale = () => me !== run, t0 = performance.now();
    if (waiting.size || queue.length) fireAll();   /* 換檔案時，上一輪沒算完的直接丟掉 */
    stop(); $('#fsOut').hidden = $('#fsLadder').hidden = true; $('#fsEmpty').hidden = false; $('#fsEmpty').textContent = '正在比對…'; $('#fsGo').disabled = true; $('#fsCancel').hidden = false; result = null;
    try {
      status('讀取錄音…', '', 0);
      if (user) $('#fsStatus').scrollIntoView({ block: 'nearest' });
      const ab = src.file ? await src.file.arrayBuffer() : await fetch(src.url).then(r => { if (!r.ok) throw new Error('範例下載失敗，請重試'); return r.arrayBuffer(); });
      if (stale()) return;
      let buf;
      try { buf = await decode(ab); } catch { throw new Error('這個檔案瀏覽器讀不懂。請換成 WAV、FLAC、M4A 或 MP3。'); }
      if (stale()) return;
      if (buf.duration < 3) throw new Error('太短了，至少要 3 秒才比得出來。');
      if (buf.duration > MAX_MIN * 60) throw new Error(`這個原型最長處理 ${MAX_MIN} 分鐘，請先切一段。`);
      let ch = channels(buf);
      const den = $('#fsClean input:checked').value;
      let peak = 0; for (let i = 0; i < ch[0].length; i += 3) peak = Math.max(peak, Math.abs(ch[0][i]));
      if (peak < 1e-3) throw new Error('這個檔案幾乎沒有聲音。');
      if (den !== 'off') {
        status('AI 降噪中：先下載 10 MB 模型…', '', 0);
        ch = await clean(ch, den, p => { if (!stale()) status(`AI 降噪中 ${Math.round(p * 100)}%`, '', p); });
        if (stale()) return;
      }
      const ref = excerpt(ch), n = ch.length, rates = RATES[n], total = rates.length * 2 + 1;
      let k = 0;
      const tick = () => { if (!stale()) status(`試不同位元率，跟原音比對 ${++k}／${total}`, '', k / total); };
      const make = async (v, kbps) => {
        const mp3 = await job('encode', { v, ch: ref, sr: SR, kbps });
        const d = await decode(mp3.slice().buffer), deg = Array.from({ length: n }, (_, c) => d.getChannelData(Math.min(c, d.numberOfChannels - 1)));
        const s = await job('score', { ref, deg, sr: SR });
        tick();
        return { v, kbps, mp3, lsd: s.lsd, nmr: s.nmr, audio: s.audio };
      };
      const all = await Promise.all([make('stock', BASE), ...rates.map(r => make('flame', r)), ...rates.map(r => make('stock', r))]);
      if (stale()) return;
      const base = all[0], flame = all.slice(1, 1 + rates.length), stock = all.slice(1 + rates.length);
      const ok = r => r.lsd <= base.lsd && r.nmr <= base.nmr;
      const hit = flame.find(ok);
      let pick = hit;
      if (!pick) pick = await make('flame', BASE);
      if (stale()) return;
      let mp3 = pick.mp3;
      if (ref !== ch) {
        status(`存整個檔案（${pick.kbps} kbps）…`, '', 0);
        mp3 = await job('encode', { v: 'flame', ch, sr: SR, kbps: pick.kbps }, p => { if (!stale()) status(`存整個檔案（${pick.kbps} kbps）${Math.round(p * 100)}%`, '', p); });
        if (stale()) return;
      }
      result = { hit: !!hit, n, ref, base, flame, stock, pick, same: stock.find(s => s.kbps === pick.kbps) || base, mp3, sec: ch[0].length / SR, den, ms: performance.now() - t0, dual: buf.numberOfChannels > 1 && n === 1 && den === 'off', cut: ref !== ch };
      show();
      status(`完成，花了 ${(result.ms / 1000).toFixed(1)} 秒。檔案沒有離開這台裝置。`);
      if (user && $('.demo-res').getBoundingClientRect().top > innerHeight * 0.6) $('.demo-res').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    } catch (e) {
      if (!stale()) { fireAll(); status(e.message || String(e), 'err'); $('#fsEmpty').textContent = $('#fsStatus').textContent; if (user) $('#fsStatus').scrollIntoView({ block: 'center' }); }
    } finally {
      if (!stale()) { $('#fsGo').disabled = false; $('#fsCancel').hidden = true; if ($('#fsStatus').dataset.kind === 'err') $('#fsBar').hidden = true; }
    }
  }
  function cancel() { run++; fireAll(); $('#fsGo').disabled = false; $('#fsCancel').hidden = true; status('已停止。'); $('#fsEmpty').textContent = '已停止。按「重新比較」再試一次。'; }

  /* ---------- 結果 ---------- */
  function show() {
    const r = result, p = r.pick, save = 1 - p.kbps / BASE;
    $('#fsEmpty').hidden = true; $('#fsOut').hidden = $('#fsLadder').hidden = false; $('#fsOut').dataset.hit = r.hit ? 'yes' : 'no';
    $('#fsKbps').textContent = p.kbps;
    $('#fsSay').textContent = r.hit
      ? `${r.n === 1 ? '單聲道' : '立體聲'}，一小時 ${Math.round(hourMB(p.kbps))} MB，比常見的 128 kbps 少 ${Math.round(save * 100)}%。音色和雜訊兩項都不輸。`
      : '這段別省。112 kbps 以下，音色或雜訊至少一項輸給 LAME 128。';
    $('#fsDl').textContent = `下載 MP3（${mb(r.mp3.length)}）`;
    $('#fsNote').textContent = [r.dual && '左右聲道一樣，存成單聲道。', r.den !== 'off' && '降噪後是單聲道，比對的是降噪後的聲音。', r.cut && '長檔只拿最大聲的三段 12 秒比較，下載的是整個檔案。'].filter(Boolean).join('');
    if (urlOut) URL.revokeObjectURL(urlOut);
    urlOut = URL.createObjectURL(new Blob([r.mp3], { type: 'audio/mpeg' }));
    /* 階梯表：每個位元率離原音多遠 */
    const rows = r.flame.concat(r.hit ? [] : [p]), top = Math.max(r.base.lsd, ...rows.map(x => x.lsd), ...r.stock.map(x => x.lsd)), body = $('#fsRows');
    body.style.setProperty('--ref', (r.base.lsd / top * 100).toFixed(1) + '%');
    body.replaceChildren(...rows.map(x => {
      const li = document.createElement('li'), s = r.stock.find(y => y.kbps === x.kbps), pass = x.lsd <= r.base.lsd && x.nmr <= r.base.nmr;
      li.className = 'demo-rung'; if (x === p) li.dataset.pick = '1';
      const bar = (cls, v, t) => {
        const d = document.createElement('span'), e = document.createElement('em'), k = document.createElement('span'), i = document.createElement('i');
        d.className = 'demo-t ' + cls; k.className = 'demo-k'; i.style.width = Math.max(1, v / top * 100) + '%'; e.textContent = `${t} ${v.toFixed(1)}`; k.append(i); d.append(e, k); return d;
      };
      const b = document.createElement('b'); b.textContent = x.kbps;
      const bars = document.createElement('span'); bars.className = 'demo-pair'; bars.append(bar('f', x.lsd, 'FLAME')); if (s) bars.append(bar('l', s.lsd, 'LAME'));
      const v = document.createElement('span'); v.className = 'demo-v'; v.textContent = x === p ? (r.hit ? '選這個' : '用這個') : pass ? '也可以' : x.lsd > r.base.lsd ? '音色輸' : '雜訊輸'; v.dataset.ok = pass ? '1' : '0';
      li.append(b, bars, v); return li;
    }));
    $('#fsRef').textContent = `直線是 LAME 128 的音色差距（${r.base.lsd.toFixed(1)} 分貝）`;
    blind = null; $('#fsBlind').setAttribute('aria-pressed', 'false'); $('#fsReveal').hidden = true; $('#fsGuess').textContent = '';
    tracks(); select('flame');
  }

  /* ---------- 同步試聽 ---------- */
  let ac = null, nodes = null, t0 = 0, cur = 'orig', blind = null, raf = 0;
  const TR = () => ({ orig: { t: '原音', a: result.ref }, flame: { t: `FLAME ${result.pick.kbps}`, a: result.pick.audio }, same: { t: `LAME ${result.pick.kbps}`, a: result.same.audio }, base: { t: 'LAME 128', a: result.base.audio } });
  const keys = () => { const k = ['orig', 'flame']; if (result.same !== result.base) k.push('same'); return k.concat('base'); };
  function tracks() {
    const T = TR(), ks = blind || keys();
    $('#fsTracks').replaceChildren(...ks.map((k, i) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.k = k; b.textContent = blind ? (i ? '甲乙丙'[i - 1] : '原音') : T[k].t; b.onclick = () => select(k); return b; }));
  }
  function select(k) {
    cur = k;
    document.querySelectorAll('#fsTracks button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.k === k)));
    if (nodes) for (const q in nodes.g) nodes.g[q].gain.setTargetAtTime(q === k ? 1 : 0, ac.currentTime, 0.008);
    draw();
  }
  async function play() {
    if (nodes) return stop();
    ac = ac || new AudioContext(); await ac.resume();
    const T = TR(), g = {}, ss = [];
    for (const k of keys()) {
      const a = T[k].a, b = ac.createBuffer(a.length, a[0].length, SR), s = ac.createBufferSource(); g[k] = ac.createGain();
      a.forEach((c, i) => b.copyToChannel(Float32Array.from(c), i)); g[k].gain.value = k === cur ? 1 : 0;
      s.buffer = b; s.loop = true; s.loopEnd = result.pick.audio[0].length / SR; s.connect(g[k]).connect(ac.destination); ss.push(s);
    }
    t0 = ac.currentTime + 0.05; ss.forEach(s => s.start(t0)); nodes = { g, ss };
    $('#fsPlay').textContent = '停'; $('#fsPlay').setAttribute('aria-pressed', 'true'); tickHead();
  }
  function stop() {
    if (nodes) nodes.ss.forEach(s => s.stop()); nodes = null; cancelAnimationFrame(raf);
    $('#fsPlay').textContent = '播放'; $('#fsPlay').setAttribute('aria-pressed', 'false'); $('#fsHead').hidden = true;
  }
  function tickHead() {
    if (!nodes) return;
    const len = result.pick.audio[0].length / SR, h = $('#fsHead');
    h.hidden = false; h.style.left = Math.max(0, (ac.currentTime - t0) % len) / len * 100 + '%'; raf = requestAnimationFrame(tickHead);
  }
  function mask() {
    if (blind) { blind = null; tracks(); select('flame'); $('#fsGuess').textContent = ''; }
    else { const k = keys().slice(1); for (let i = k.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [k[i], k[j]] = [k[j], k[i]]; } blind = ['orig', ...k]; tracks(); select('orig'); $('#fsGuess').textContent = `甲乙${k.length > 2 ? '丙' : ''}順序打亂了。哪一個最像原音？想好再揭曉。`; }
    $('#fsBlind').setAttribute('aria-pressed', String(!!blind)); $('#fsReveal').hidden = !blind;
  }
  function reveal() { const T = TR(); $('#fsGuess').textContent = blind.slice(1).map((k, i) => `${'甲乙丙'[i]}是 ${T[k].t}`).join('，') + '。'; }

  /* ---------- 聲譜圖：看得到被丟掉的高音 ---------- */
  function draw() {
    const cv = $('#fsSpec'), W = cv.width, H = cv.height, cx = cv.getContext('2d');
    if (blind) { cx.fillStyle = css('--tint'); cx.fillRect(0, 0, W, H); $('#fsSpecNote').textContent = '蒙眼時先不給看圖。'; return; }
    const a = TR()[cur].a[0], n = 1024, xr = new Float64Array(n), xi = new Float64Array(n), yr = new Float64Array(n), yi = new Float64Array(n), img = cx.createImageData(W, H);
    const rgb = s => s.match(/[\d.]+/g).slice(0, 3).map(Number), lo = rgb(css('--fs-lo')), hi = rgb(css('--fs-hi'));
    const maxBin = Math.floor(20000 / SR * n);
    for (let x = 0; x < W; x++) {
      const p = Math.floor((a.length - n) * x / W);
      for (let i = 0; i < n; i++) { xr[i] = (a[p + i] || 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / n)); xi[i] = 0; }
      Engine.fft(xr, xi, yr, yi, false);
      for (let y = 0; y < H; y++) {
        const k = Math.round((1 - y / H) * maxBin), v = Math.max(0, Math.min(1, (10 * Math.log10(yr[k] ** 2 + yi[k] ** 2 + 1e-9) + 42) / 72)), q = (y * W + x) * 4;
        for (let c = 0; c < 3; c++) img.data[q + c] = lo[c] + (hi[c] - lo[c]) * v; img.data[q + 3] = 255;
      }
    }
    cx.putImageData(img, 0, 0);
    $('#fsSpecNote').textContent = `${TR()[cur].t}：越上面音越高。上半部如果變空，就是高音被丟掉了。`;
  }

  /* ---------- 綁定 ---------- */
  function choose(s, btn) {
    src = s; $('#fsName').textContent = s.file ? `${s.file.name}（${mb(s.file.size)}）` : s.name;
    document.querySelectorAll('[data-ex]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
  }
  document.querySelectorAll('[data-ex]').forEach(b => { b.onclick = () => { choose(EX[b.dataset.ex], b); start(true); }; });
  $('#fsFile').onchange = e => { const f = e.target.files[0]; if (f) { choose({ file: f, name: f.name }, null); start(true); } e.target.value = ''; };
  const drop = $('#fsDrop');
  ['dragover', 'dragenter'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.dataset.over = '1'; }));
  ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); delete drop.dataset.over; }));
  drop.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) { choose({ file: f, name: f.name }, null); start(true); } });
  $('#fsGo').onclick = () => start(true); $('#fsCancel').onclick = cancel; $('#fsPlay').onclick = play; $('#fsBlind').onclick = mask; $('#fsReveal').onclick = reveal;
  document.querySelectorAll('#fsClean input').forEach(i => { i.onchange = () => { if (src) start(true); }; });
  $('#fsDl').onclick = () => { const a = document.createElement('a'), stem = src.file ? src.file.name.replace(/\.[^.]+$/, '') : EX[Object.keys(EX).find(k => EX[k] === src)].stem; a.href = urlOut; a.download = `${stem}-${result.pick.kbps}k.mp3`; a.click(); };
  $('#fsCopy').onclick = async () => {
    const t = `lame --cbr -b ${result.pick.kbps} -q 2${result.n === 1 ? ' -m m' : ''} input.wav output.mp3`;
    let head = '已複製';
    try { await navigator.clipboard.writeText(t); } catch { head = '請手動複製'; }
    $('#fsCopied').textContent = `${head}：${t}（要用 FLAME 編譯出來的 lame，原版的結果不一樣）`;
  };
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (result) draw(); });
  window.__flame = { get result() { return result; }, run: (file, name) => { choose({ file: new File([file], name), name }, null); return start(); }, clean };

  choose(EX.talk, document.querySelector('[data-ex=talk]'));
  window.__qaReady = start();
}
