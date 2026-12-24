/* 量尺與降噪前後處理。在 Worker 裡用，也能在 Node 裡 require。
   - spectral()：照 FLAME 作者 benchmarks/comparison/run/{common,quality}.py 逐行移植（LSD、Mag. NMR）
   - stft/istft：照 DPDFNet package/src/dpdfnet/audio.py（librosa center=True、Vorbis 窗、hop 480）移植 */
(function (root) {
  'use strict';

  /* 混合基數 FFT（2、3、5），長度 960 與 2048 都能用 */
  const plans = {};
  function plan(n) {
    if (plans[n]) return plans[n];
    const f = [];
    let m = n;
    for (const p of [4, 2, 3, 5]) while (m % p === 0) { f.push(p); m /= p; }
    if (m !== 1) throw new Error('FFT length ' + n);
    const c = new Float64Array(n), s = new Float64Array(n);
    for (let i = 0; i < n; i++) { c[i] = Math.cos(2 * Math.PI * i / n); s[i] = Math.sin(2 * Math.PI * i / n); }
    return (plans[n] = { n, f, c, s });
  }
  function rec(P, d, n, xr, xi, xo, st, yr, yi, yo, sg) {
    if (n === 1) { yr[yo] = xr[xo]; yi[yo] = xi[xo]; return; }
    const p = P.f[d], m = n / p, N = P.n, step = N / n, tr = [0, 0, 0, 0, 0], ti = [0, 0, 0, 0, 0];
    for (let q = 0; q < p; q++) rec(P, d + 1, m, xr, xi, xo + q * st, st * p, yr, yi, yo + q * m, sg);
    for (let k = 0; k < m; k++) {
      for (let q = 0; q < p; q++) {
        const w = (q * k * step) % N, a = yr[yo + q * m + k], b = yi[yo + q * m + k], c = P.c[w], s = sg * P.s[w];
        tr[q] = a * c - b * s; ti[q] = a * s + b * c;
      }
      for (let j = 0; j < p; j++) {
        let a = tr[0], b = ti[0];
        for (let q = 1; q < p; q++) {
          const w = ((q * j) % p) * (N / p), c = P.c[w], s = sg * P.s[w];
          a += tr[q] * c - ti[q] * s; b += tr[q] * s + ti[q] * c;
        }
        yr[yo + j * m + k] = a; yi[yo + j * m + k] = b;
      }
    }
  }
  const fft = (xr, xi, yr, yi, inverse) => { const P = plan(xr.length); rec(P, 0, P.n, xr, xi, 0, 1, yr, yi, 0, inverse ? 1 : -1); };

  /* ---------- 作者的量尺 ---------- */
  const bark = f => 13 * Math.atan(0.00076 * f) + 3.5 * Math.atan((f / 7500) ** 2);
  let bankCache = null;
  function nmrBank(sr, n) {
    if (bankCache && bankCache.sr === sr && bankCache.n === n) return bankCache;
    const bins = n / 2 + 1, zMax = Math.min(24.5, bark(sr * 0.49)), nb = 48, groups = [];
    for (let b = 0; b < nb; b++) {
      const lo = zMax * b / nb, hi = zMax * (b + 1) / nb, idx = [];
      for (let i = 0; i < bins; i++) { const z = bark(i * sr / n); if (z >= lo && (b === nb - 1 ? z <= hi : z < hi)) idx.push(i); }
      if (idx.length) groups.push({ a: idx[0], b: idx[idx.length - 1], zc: (lo + hi) / 2, fc: idx.reduce((s, i) => s + i * sr / n, 0) / idx.length });
    }
    const ath = groups.map(g => { const k = Math.max(g.fc, 20) / 1000; return 10 ** ((3.64 * k ** -0.8 - 6.5 * Math.exp(-0.6 * (k - 3.3) ** 2) + 1e-3 * k ** 4 - 92) / 10) * (n * 0.25); });
    const spread = groups.map(g => {
      const r = groups.map(h => { const dz = g.zc - h.zc; return 10 ** ((dz >= 0 ? -12 * dz : 27 * dz) / 10); });
      const s = Math.max(r.reduce((x, y) => x + y, 0), 1e-12);
      return r.map(v => v / s * 0.1);
    });
    return (bankCache = { sr, n, groups, ath, spread });
  }
  function spectralChannel(ref, deg, sr) {
    const n = 2048, hop = 1024, B = nmrBank(sr, n), G = B.groups, nb = G.length;
    const win = Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n));
    const frames = Math.ceil(Math.max(0, ref.length - n) / hop) + 1, athSum = B.ath.reduce((a, b) => a + b, 0);
    const xr = new Float64Array(n), xi = new Float64Array(n), yr = new Float64Array(n), yi = new Float64Array(n);
    let nmrSum = 0, nmrN = 0, sq = 0, cells = 0;
    const er = new Float64Array(nb), ed = new Float64Array(nb), no = new Float64Array(nb);
    for (let t = 0; t < frames; t++) {
      for (let i = 0; i < n; i++) { const p = t * hop + i; xr[i] = p < ref.length ? ref[p] * win[i] : 0; xi[i] = p < deg.length ? deg[p] * win[i] : 0; }
      fft(xr, xi, yr, yi, false);  /* 兩個實數訊號一次算 */
      let tot = 0;
      for (let b = 0; b < nb; b++) {
        let a = 0, d = 0, z = 0;
        for (let k = G[b].a; k <= G[b].b; k++) {
          const j = (n - k) % n;
          const r2 = ((yr[k] + yr[j]) / 2) ** 2 + ((yi[k] - yi[j]) / 2) ** 2, d2 = ((yi[k] + yi[j]) / 2) ** 2 + ((yr[j] - yr[k]) / 2) ** 2;
          a += r2; d += d2; z += (Math.sqrt(d2) - Math.sqrt(r2)) ** 2;
        }
        er[b] = a; ed[b] = d; no[b] = z; tot += a;
      }
      if (tot <= athSum * 10) continue;
      for (let b = 0; b < nb; b++) {
        let mask = B.ath[b];
        for (let c = 0; c < nb; c++) mask += B.spread[b][c] * er[c];
        nmrSum += no[b] / mask; nmrN++;
        if (er[b] > B.ath[b] * 10 && G[b].fc < 20000) { const db = Math.max(-30, Math.min(30, 10 * Math.log10((er[b] + 1e-15) / (ed[b] + 1e-15)))); sq += db * db; cells++; }
      }
    }
    return { lsd: cells ? Math.sqrt(sq / cells) : 0, nmr: nmrN ? 10 * Math.log10(nmrSum / nmrN + 1e-12) : -120 };
  }
  /* 對齊＋最小平方增益，跟 lab/bench.py 一樣 */
  function alignScore(ref, deg, sr) {
    const N = ref[0].length, D = deg[0].length, mix = a => (a.length > 1 ? i => (a[0][i] + a[1][i]) / 2 : i => a[0][i]);
    const r = mix(ref), d = mix(deg), W = Math.min(16384, N - 6000), at = loudest(ref, W, N - 5000);
    let best = -Infinity, lag = 0;
    for (let l = 0; l <= 4500; l++) {
      let s = 0;
      for (let i = 0; i < W; i += 2) s += r(at + i) * d(at + i + l);
      if (s > best) { best = s; lag = l; }
    }
    const len = Math.min(N, D - lag), y = deg.map(c => c.subarray(lag, lag + len)), x = ref.map(c => c.subarray(0, len));
    let xy = 0, yy = 0;
    x.forEach((c, k) => { for (let i = 0; i < len; i++) { xy += c[i] * y[k][i]; yy += y[k][i] ** 2; } });
    const g = yy ? xy / yy : 1, z = y.map(c => c.map(v => v * g)), s = x.map((c, k) => spectralChannel(c, z[k], sr));
    return { lag, gain: g, lsd: s.reduce((a, b) => a + b.lsd, 0) / s.length, nmr: s.reduce((a, b) => a + b.nmr, 0) / s.length, audio: z };
  }
  function loudest(ch, w, end) {
    let best = -1, at = 0;
    for (let p = 0; p + w <= end; p += w >> 1) { let e = 0; for (let i = p; i < p + w; i += 4) e += ch[0][i] ** 2; if (e > best) { best = e; at = p; } }
    return at;
  }

  /* ---------- DPDFNet 前後處理（48 kHz、960 點、hop 480） ---------- */
  const NF = 960, HOP = 480, F = 481;
  const vorbis = Float32Array.from({ length: NF }, (_, i) => { const s = Math.sin(0.5 * Math.PI * (i + 0.5) / (NF / 2)); return Math.sin(0.5 * Math.PI * s * s); });
  /* 一次處理一段：run(spec) 收一格頻譜，回傳降噪後的一格 */
  async function denoise(x, run, progress) {
    const N = x.length, P = N + NF, frames = 1 + Math.floor(P / HOP), at = i => { if (i < 0) i = -i; if (i >= P) i = 2 * P - 2 - i; return i < N ? x[i] : 0; };
    const xr = new Float64Array(NF), xi = new Float64Array(NF), yr = new Float64Array(NF), yi = new Float64Array(NF);
    const ola = new Float32Array((frames - 1) * HOP + NF), out = new Float32Array(N), spec = new Float32Array(F * 2);
    for (let t = 0; t < frames; t++) {
      for (let i = 0; i < NF; i++) { xr[i] = at(t * HOP - HOP + i) * vorbis[i]; xi[i] = 0; }
      fft(xr, xi, yr, yi, false);
      for (let k = 0; k < F; k++) { spec[2 * k] = yr[k]; spec[2 * k + 1] = yi[k]; }
      const e = await run(spec);
      for (let k = 0; k < F; k++) { xr[k] = e[2 * k]; xi[k] = k === 0 || k === F - 1 ? 0 : e[2 * k + 1]; if (k && k < F - 1) { xr[NF - k] = xr[k]; xi[NF - k] = -xi[k]; } }
      fft(xr, xi, yr, yi, true);
      for (let i = 0; i < NF; i++) ola[t * HOP + i] += yr[i] / NF * vorbis[i];
      if (progress && t % 50 === 49) progress(t / frames);
    }
    /* librosa center=True 去掉前 480 點，DPDFNet 再丟掉前 1920 點（模型延遲 4 格） */
    for (let i = 0; i < N; i++) { const p = i + HOP + 1920; out[i] = p < ola.length - HOP ? ola[p] : 0; }
    return out;
  }

  const api = { fft, spectralChannel, alignScore, denoise, loudest };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Engine = api;
})(typeof self !== 'undefined' ? self : this);
