/* 第 013 集：把 paywall-expert 的 scripts/pw.py（MIT，Copyright (c) 2026 ABurakk，commit 403a53c）的 compare 指令搬成 JavaScript。
   compareText() 的輸出要跟原版逐字相同（lab/parity.py 比對）。simulate() 與加嚴線是本集自己加的，不是原版功能。 */
(function (root) {
  'use strict';
  // ── 跟 Python 一樣的四捨五入（剛好一半時取偶數）──
  function fixed(x, d) {
    if (!isFinite(x)) return String(x);
    const neg = x < 0 || Object.is(x, -0), full = Math.abs(x).toFixed(Math.min(100, d + 60));
    const cut = full.length - Math.min(100, d + 60) + d, rest = full.slice(cut);
    let head = full.slice(0, cut);
    if (d === 0) head = full.split('.')[0];
    const tail = d === 0 ? full.split('.')[1] : rest;
    const half = '5' + '0'.repeat(tail.length - 1), last = +head.replace('.', '').slice(-1);
    if (tail > half || (tail === half && last % 2 === 1)) {
      const w = head.replace('.', '').length;
      let n = (BigInt(head.replace('.', '')) + 1n).toString().padStart(w, '0');
      head = d ? n.slice(0, n.length - d) + '.' + n.slice(n.length - d) : n;
    }
    return (neg ? '-' : '') + head;
  }
  const signed = (x, d) => { const s = fixed(x, d); return s[0] === '-' ? s : '+' + s; };
  const pct = (x, d = 2) => fixed(100 * x, d) + '%';
  const comma = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

  // ── 標準常態分布 ──
  function erfc(t) {
    if (t < 0) return 2 - erfc(-t);
    if (t < 2.5) { let term = t, sum = t; for (let k = 1; k < 200 && term > 1e-18 * sum; k++) { term *= 2 * t * t / (2 * k + 1); sum += term; } return 1 - 2 / Math.sqrt(Math.PI) * Math.exp(-t * t) * sum; }
    let f = 0; for (let k = 80; k > 0; k--) f = k / 2 / (t + f);
    return Math.exp(-t * t) / Math.sqrt(Math.PI) / (t + f);
  }
  const cdf = (x) => 0.5 * erfc(-x / Math.SQRT2);

  // ── pw.py compare：同樣的公式、同樣的門檻 ──
  function compare(n1, k1, v1, n2, k2, v2) {
    if (!(n1 > 0 && n2 > 0 && k1 >= 0 && k2 >= 0 && k1 <= n1 && k2 <= n2)) throw new Error('need users > 0 and 0 <= buyers <= users');
    const p1 = k1 / n1, p2 = k2 / n2, pool = (k1 + k2) / (n1 + n2);
    const se0 = Math.sqrt(pool * (1 - pool) * (1 / n1 + 1 / n2));
    const pc = se0 ? 2 * (1 - cdf(Math.abs(p2 - p1) / se0)) : 1;
    const r1 = p1 * v1, r2 = p2 * v2;
    const se = Math.sqrt(v1 * v1 * p1 * (1 - p1) / n1 + v2 * v2 * p2 * (1 - p2) / n2);
    const d = r2 - r1, lo = d - 1.96 * se, hi = d + 1.96 * se;
    const small = Math.min(k1, k2, n1 - k1, n2 - k2) < 25;
    const verdict = small ? 'SMALL' : lo > 0 ? 'SHIP' : hi < 0 ? 'BACK' : 'HOLD';
    let need = null;
    if (((lo <= 0 && hi >= 0) || small) && d && se) { const m = ((1.96 + 0.84) * se / d) ** 2; if (m > 1) need = [Math.ceil(n1 * m), Math.ceil(n2 * m)]; }
    return { p1, p2, pc, r1, r2, d, se, lo, hi, z: se ? d / se : 0, chance: se ? cdf(d / se) : null, small, verdict, need };
  }
  const LINE = {
    SMALL: 'HOLD, TOO SMALL: under 25 buyers (or non-buyers) in one group; no decision possible',
    SHIP: 'SHIP B: it earns more', BACK: 'ROLL BACK to A: B earns less', HOLD: 'HOLD, NO CLEAR WINNER: the range includes zero',
  };
  function compareText(...a) {
    const c = compare(...a), rel = (y, x) => x ? signed(100 * (y / x - 1), 1) + '%' : 'n/a', out = [
      `conversion      A ${pct(c.p1)}  B ${pct(c.p2)}  ${rel(c.p2, c.p1)}  p=${fixed(c.pc, 3)}`,
      `revenue/user    A ${fixed(c.r1, 4)}  B ${fixed(c.r2, 4)}  ${rel(c.r2, c.r1)}`,
      `B-A per user    ${signed(c.d, 4)}  95% range ${signed(c.lo, 4)} to ${signed(c.hi, 4)}`];
    if (c.se) out.push(`chance B earns more: ${pct(c.chance, 0)}`);
    out.push('verdict: ' + LINE[c.verdict]);
    if ((c.lo <= 0 && c.hi >= 0) || c.small) {
      if (c.need) out.push(`needed: about ${comma(c.need[0])} users in A and ${comma(c.need[1])} in B for an 80% chance to settle revenue/user, if today's gap is real`);
      out.push("if the old group cannot grow, check 'size --fixed <its users>'");
    }
    out.push('assumes a fixed value per buyer, random assignment and one look at the end');
    return out.join('\n');
  }

  // ── 以下是本集加的：假設兩個價錢其實賺一樣多，照你的人數和看法重播很多場 ──
  function rand(seed) { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function binom(n, p, rnd) {
    if (n <= 0 || p <= 0) return 0;
    if (p > 0.5) return n - binom(n, 1 - p, rnd);
    if (n * p * (1 - p) > 60) { // 人多時用常態近似
      const g = Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
      return Math.min(n, Math.max(0, Math.round(n * p + g * Math.sqrt(n * p * (1 - p)))));
    }
    const s = p / (1 - p); let f = Math.pow(1 - p, n), u = rnd(), k = 0;
    while (u > f && k < n) { u -= f; k++; f *= s * (n - k + 1) / k; }
    return k;
  }
  /* days: [[舊價人數, 新價人數], …]；looks：第幾天看（從 0 開始）；gap：真實差距（0＝賺一樣多）
     line：判決線（原版 1.96）。回傳喊漲、喊退、平均停在第幾天，以及「看過的每一次裡最大的 |z|」的 95% 位置＝加嚴線 */
  function simulate({ p, oldPrice, newPrice, days, looks, gap = 0, line = 1.96, runs = 4000, seed = 1 }) {
    const q = p * oldPrice / newPrice * (1 + gap);
    if (!(p > 0 && p < 1 && q > 0 && q < 1)) return null;
    const rnd = rand(seed), at = new Set(looks), peak = []; let ship = 0, back = 0, stop = 0;
    for (let r = 0; r < runs; r++) {
      let n1 = 0, k1 = 0, n2 = 0, k2 = 0, done = 0, top = 0, end = days.length;
      for (let i = 0; i < days.length; i++) {
        n1 += days[i][0]; k1 += binom(days[i][0], p, rnd); n2 += days[i][1]; k2 += binom(days[i][1], q, rnd);
        if (!at.has(i) || Math.min(k1, k2, n1 - k1, n2 - k2) < 25) continue;
        const a = k1 / n1, b = k2 / n2, z = (b * newPrice - a * oldPrice) / Math.sqrt(oldPrice ** 2 * a * (1 - a) / n1 + newPrice ** 2 * b * (1 - b) / n2);
        if (Math.abs(z) > top) top = Math.abs(z);
        if (!done && Math.abs(z) > line) { done = Math.sign(z); end = i + 1; }
      }
      if (done > 0) ship++; else if (done < 0) back++;
      stop += end; peak.push(top);
    }
    peak.sort((x, y) => x - y);
    return { runs, ship: ship / runs, back: back / runs, stop: stop / runs, strict: Math.max(1.96, peak[Math.floor(runs * 0.95)]) };
  }
  root.Paywall = { compare, compareText, simulate, binom, rand, fixed, comma, cdf };
})(typeof globalThis !== 'undefined' ? globalThis : this);
