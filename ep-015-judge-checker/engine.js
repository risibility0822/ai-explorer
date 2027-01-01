/* judge-checker 0.7.0 的統計搬成 JavaScript（Apache-2.0，Copyright Moshood Adekunjo；原版 src/judge_checker/stats）。
   搬過來的：wilson_interval、agreement_statistics、kappa_standard_error、rogan_gladen、adjusted_wald_interval（Lee et al. 式 8）、label_budget。
   逐項比對見 lab/parity.py。humanOnly 和 analyse 裡「要不要採用」的規則是本集自己加的。 */
(function (root) {
  const Z = 1.959963984540054; // norm.ppf(0.975)
  const clip = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

  function wilson(k, n) {
    if (!n) return [NaN, NaN];
    const p = k / n, d = 1 + Z * Z / n, c = (p + Z * Z / (2 * n)) / d;
    const h = Z * Math.sqrt(p * (1 - p) / n + Z * Z / (4 * n * n)) / d;
    return [clip(c - h), clip(c + h)];
  }

  function kappa(tp, fn, fp, tn) {
    const n = tp + fn + fp + tn, po = (tp + tn) / n;
    const r = [(tp + fn) / n, (fp + tn) / n], c = [(tp + fp) / n, (fn + tn) / n];
    const pe = r[0] * c[0] + (1 - r[0]) * (1 - c[0]);
    if (!(pe < 1)) return { value: NaN, low: NaN, high: NaN };
    const k = (po - pe) / (1 - pe);
    if (r[0] === 0 || r[0] === 1 || c[0] === 0 || c[0] === 1) return { value: k, low: NaN, high: NaN };
    const p = [[tp / n, fn / n], [fp / n, tn / n]], ch = r[0] * c[0] + r[1] * c[1];
    let a = 0, b = 0;
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      if (i === j) a += p[i][i] * (1 - (r[i] + c[i]) * (1 - k)) ** 2;
      else b += p[i][j] * (c[i] + r[j]) ** 2;
    }
    b *= (1 - k) ** 2;
    const se = Math.sqrt(Math.max((a + b - (k - ch * (1 - k)) ** 2) / (1 - ch) ** 2 / n, 0));
    return { value: k, low: Math.max(-1, k - Z * se), high: Math.min(1, k + Z * se) };
  }

  /* 式 8 的中心、半寬，和兩類人工標記各自貢獻的變異 */
  function eq8(p, n, q0, m0, q1, m1) {
    const nt = n + Z * Z, a0 = m0 + 2, a1 = m1 + 2;
    const pt = (n * p + Z * Z / 2) / nt, s0 = (m0 * q0 + 1) / a0, s1 = (m1 * q1 + 1) / a1, j = s0 + s1 - 1;
    if (j <= 0) return null;
    const th = (pt + s0 - 1) / j;
    const shift = 2 * Z * Z * (-(1 - th) * s0 * (1 - s0) / a0 + th * s1 * (1 - s1) / a1);
    const v0 = (1 - th) ** 2 * s0 * (1 - s0) / a0, v1 = th ** 2 * s1 * (1 - s1) / a1;
    return { centre: th + shift, half: Z * Math.sqrt(pt * (1 - pt) / nt + v0 + v1) / j, v0, v1 };
  }

  function corrected(tp, fn, fp, tn, testPass, nTest) {
    const m1 = tp + fn, m0 = fp + tn;
    if (!m1 || !m0 || !nTest) return null;
    const q1 = tp / m1, q0 = tn / m0, p = testPass / nTest, j = q0 + q1 - 1;
    const raw = j > 0 ? (p + q0 - 1) / j : NaN, e = eq8(p, nTest, q0, m0, q1, m1);
    return { value: clip(raw), low: e ? clip(e.centre - e.half) : NaN, high: e ? clip(e.centre + e.half) : NaN,
      sens: q1, spec: q0, youden: j, reliable: j >= 0.2, clipped: raw < 0 || raw > 1, p, nTest, m0, m1 };
  }

  /* 還要幾題人工標記，半寬才會到 h（label_budget）。到不了就回 null */
  function budget(p, n, q0, m0, q1, m1, h) {
    const j = q0 + q1 - 1;
    if (j <= 0) return null;
    const now = eq8(p, n, q0, m0, q1, m1);
    if (now && now.half <= h) return { pass: 0, fail: 0, total: 0 };
    const th = clip((p + q0 - 1) / j), a = (1 - th) ** 2 * q0 * (1 - q0), b = th ** 2 * q1 * (1 - q1);
    const t = (h * j / Z) ** 2 - p * (1 - p) / n;
    if (t <= 0) return null;
    let n0 = m0, n1 = m1;
    if (a === 0 && b > 0) n1 = Math.ceil(b / t);
    else if (b === 0 && a > 0) n0 = Math.ceil(a / t);
    else if (a > 0 && b > 0) {
      const s = Math.sqrt(a) + Math.sqrt(b);
      n0 = Math.ceil(Math.sqrt(a) * s / t); n1 = Math.ceil(Math.sqrt(b) * s / t);
      if (n1 <= m1) n0 = Math.ceil(a / (t - b / m1));
      else if (n0 <= m0) n1 = Math.ceil(b / (t - a / m0));
    }
    let x0 = Math.max(0, n0 - m0), x1 = Math.max(0, n1 - m1);
    for (let i = 0; i < 20000; i++) {
      const e = eq8(p, n, q0, m0 + x0, q1, m1 + x1);
      if (e && e.half <= h) return { pass: x1, fail: x0, total: x0 + x1 };
      if (e ? e.v0 >= e.v1 : m0 + x0 <= m1 + x1) x0++; else x1++;
    }
    return null;
  }

  /* 本集加的：只看人工標過的題目，不靠評審 */
  function humanOnly(pass, n) {
    const [low, high] = wilson(pass, n);
    return { value: pass / n, low, high };
  }

  /* rows: [{judge:'pass'|'fail', human:'pass'|'fail'|null}] → 頁面與模擬共用同一份結論 */
  function analyse(rows, h = 0.05) {
    let tp = 0, fn = 0, fp = 0, tn = 0, tPass = 0, tN = 0;
    for (const r of rows) {
      const j = r.judge === 'pass';
      if (r.human === 'pass') j ? tp++ : fn++;
      else if (r.human === 'fail') j ? fp++ : tn++;
      else { tN++; if (j) tPass++; }
    }
    const m = tp + fn + fp + tn, n = rows.length, judgePass = tp + fp + tPass;
    const out = { n, m, tp, fn, fp, tn, raw: judgePass / n, human: null, fixed: null, kappa: null };
    if (!m) return out;
    out.human = humanOnly(tp + fn, m);
    out.kappa = kappa(tp, fn, fp, tn);
    out.fixed = corrected(tp, fn, fp, tn, tPass, tN);
    const f = out.fixed;
    /* 要不要採用修正值：原版的可靠旗標之外，再要求評審「確定」分得出對錯（放行對的下限、抓到錯的下限，加起來要超過 1） */
    const sure = f && wilson(tp, f.m1)[0] + wilson(tn, f.m0)[0] - 1 > 0;
    out.usable = Boolean(f && f.reliable && sure && !Number.isNaN(f.low));
    out.fixedWins = out.usable && f.high - f.low < out.human.high - out.human.low;
    out.best = out.fixedWins ? f : out.human;
    if (f) out.budget = budget(f.p, f.nTest, f.spec, f.m0, f.sens, f.m1, h);
    return out;
  }

  root.JudgeEngine = { wilson, kappa, corrected, budget, humanOnly, analyse, eq8 };
})(typeof window === 'undefined' ? globalThis : window);
if (typeof module !== 'undefined') module.exports = globalThis.JudgeEngine;
