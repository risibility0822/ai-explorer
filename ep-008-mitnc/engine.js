/* 授權照妖鏡：比對引擎（瀏覽器與 Node 共用，沒有任何網路請求）
   - toolLabel / passesAllow：照 license-checker 25.0.1 lib/index.js 的順序，判斷函式用原套件打包的 LC.license、LC.licenseFiles
   - compare：把一份授權全文跟 SPDX 標準全文逐字比對（只比文字與數字，不管標點、換行、大小寫） */
(function (root) {
  const LC = root.LC, STD = root.SPDX_TEXTS;
  const NAMES = Object.keys(STD);
  const WORD = /[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu;
  // 整行不列入比對：標準授權的標題、SPDX 標籤（只認固定寫法，多一個字就照比）
  const TITLE = [/^\W*all rights reserved\W*$/i, /^\W*spdx-license-identifier:\s*\(?[\w.+-]+( (and|or|with) [\w.+-]+)*\)?\W*$/i,
    /^\W*(the\s+)?(mit|isc|expat|mit no attribution|json|(new |simplified |modified |revised )?bsd([ -]([0-4]|two|three|zero|clause))*|zlib|apache|0bsd|zero[- ]clause bsd)\s+licen[sc]e\W*(\((mit|isc|expat|mit-0|(new |simplified )?bsd([ -]([0-4]|clause))*)\))?\W*$/i,
    /^\W*licen[sc]e\W*$/i, /^\W*=+\W*$/];
  // 著作權行：只跳過「看起來像人名、年份、網址」的部分；遇到第一個普通的小寫字或限制字眼，後面全部照比
  const COPY = /^\W*(copyright\s*(\(c\)|©|\d{4}|by\b)|\(c\)\s*(copyright|\d{4})|©|copyright\s+(?!(notices?|licen[sc]es?|holders?|owners?|statement|and|or|law|interest)\b))/i;
  const NAMEISH = /^(copyright|c|by|and|or|the|of|its|other|others|contributors?|authors?|holders?|owners?|present|et|al|de|la|van|von|der|den|di|da|inc|llc|ltd|co|corp|gmbh|all|rights|reserved|see|file|yyyy|name)$/;
  const LINKS = /<[^>\n]*>|\(\s*(?:https?:|www\.|[^\s()]+@)[^)\n]*\)|https?:\/\/\S+|\S+@\S+|[\w-]+(?:\.[\w-]+)+/g;

  // 多出這些字＝可能多了限制；少了這些字＝可能少了權利。不管改幾個字都標「要看」
  const LIMIT = /^(except\w*|exclud\w*|not|no|nor|non|never|cannot|void|prohibit\w*|restrict\w*|forbid\w*|terminat\w*|revok\w*|unless|only|solely|must|requir\w*|noncommercial|commercial|fees?|pay|pays|paid|payments?|royalt\w*|purchase\w*|subscri\w*|consent|approval|personal|internal|educational|academic|evaluation|nonprofit|evil|den(?:y|ied|ies)|barred|bans?|banned|disallow\w*|refus\w*|ineligible|withh[eo]ld\w*|expires?|limited|limits?)$/;
  const GRANT = /^(free|without|any|all|sell|sublicense|use|copy|copies|modify|merge|publish|distribute|redistribution|rights?|grants?|granted|permission|permit|permitted|perpetual|irrevocable|worldwide|fee|hereby|purpose)$/;
  // 只是換了著作權人的稱呼（AUTHOR → NPM、COPYRIGHT HOLDER）或條號：不影響條款
  const HOLDER = /^(the|and|or|authors?|copyright|holders?|owners?|contributors?)$/, NUMBER = /^(\d|[a-d]|i{1,3})$/;
  const harmless = h => !h.add.some(t => LIMIT.test(t.w)) && ((!h.add.length && h.del.every(w => NUMBER.test(w))) || (!h.del.length && h.add.every(t => NUMBER.test(t.w))) ||
    (h.del.length > 0 && h.add.length > 0 && h.add.length <= 6 && h.del.every(w => HOLDER.test(w)) && h.del.some(w => /^(author|holder|contributor|owner)/.test(w))));
  const lost = h => h.del.filter(w => GRANT.test(w) && !h.add.some(t => t.w === w));

  let APPENDIX = null;
  const lineTokens = (line, pos) => [...line.matchAll(WORD)].map(m => ({ w: m[0].toLowerCase().replace(/’/g, "'").replace(/^licence/, 'license'), raw: m[0], s: pos + m.index, e: pos + m.index + m[0].length, skip: false }));
  function tokens(text) {
    const out = []; let pos = 0;
    for (const line of text.split(/(?<=\n)/)) {
      const t = line.trim(), ts = lineTokens(line, pos);
      if (t.length < 160 && TITLE.some(r => r.test(t))) ts.forEach(x => { x.skip = true; });
      else if (COPY.test(t)) {
        const links = [...line.matchAll(LINKS)].map(m => [pos + m.index, pos + m.index + m[0].length]);
        let named = false;   // 名字可以是一個小寫字（npm、substack），再來就不行：一個字寫不成限制
        for (const x of ts) {
          const inLink = links.some(([a, b]) => x.s >= a && x.e <= b);
          const plain = !inLink && !NAMEISH.test(x.w) && !/^\d/.test(x.w);
          if (!inLink && (LIMIT.test(x.w) || (plain && named && /^\p{Ll}/u.test(x.raw)))) break;
          if (plain) named = true;
          x.skip = true;
        }
      }
      out.push(...ts); pos += line.length;
    }
    // Apache-2.0 結尾的「怎麼套用」附錄是說明，不是條款：只跳過跟標準附錄連續 5 個字以上相同的部分
    const end = ['end', 'of', 'terms', 'and', 'conditions'], i = out.findIndex((_, n) => end.every((w, k) => out[n + k] && out[n + k].w === w));
    if (i > 0) {
      const tail = out.slice(i + 5).filter(x => !x.skip), five = n => tail.slice(n, n + 5).map(x => x.w).join(' ');
      if (!APPENDIX) APPENDIX = new Set(tail.map((_, n) => five(n)));   // 第一次呼叫一定是標準 Apache-2.0 全文
      for (let n = 0; n + 5 <= tail.length; n++) if (APPENDIX.has(five(n))) for (let k = 0; k < 5; k++) tail[n + k].skip = true;
    }
    return out;
  }
  const grams = ws => { const m = new Map(); for (let i = 0; i < ws.length - 1; i++) { const k = ws[i] + ' ' + ws[i + 1]; m.set(k, (m.get(k) || 0) + 1); } return m; };
  const overlap = (a, b) => { let n = 0; for (const [k, v] of a) n += Math.min(v, b.get(k) || 0); return n; };
  const total = m => { let n = 0; for (const v of m.values()) n += v; return n; };
  const prepared = {};
  tokens(STD['Apache-2.0']);
  for (const id of NAMES) { const t = tokens(STD[id]).filter(x => !x.skip); prepared[id] = { t, g: grams(t.map(x => x.w)) }; }

  function closest(words) {
    const g = grams(words), n = total(g); let best = null;
    for (const id of NAMES) {
      const o = overlap(prepared[id].g, g), m = total(prepared[id].g);
      const cover = o / m, dice = 2 * o / (m + n || 1), score = cover * 0.6 + dice * 0.4;
      if (!best || score > best.score) best = { id, cover, dice, score };
    }
    return best;
  }

  // 最長共同子序列；先剪掉相同的頭尾，格子上限避免瀏覽器卡死
  function lcs(a, b) {
    const n = a.length, m = b.length, keepA = new Uint8Array(n), keepB = new Uint8Array(m);
    let h = 0; while (h < n && h < m && a[h] === b[h]) { keepA[h] = keepB[h] = 1; h++; }
    let x = n, y = m; while (x > h && y > h && a[x - 1] === b[y - 1]) { x--; y--; keepA[x] = keepB[y] = 1; }
    const N = x - h, M = y - h; if (N * M > 4e7) return null;
    const W = M + 1, d = new Uint16Array((N + 1) * W);
    for (let i = N - 1; i >= 0; i--) for (let j = M - 1; j >= 0; j--)
      d[i * W + j] = a[h + i] === b[h + j] ? d[(i + 1) * W + j + 1] + 1 : Math.max(d[(i + 1) * W + j], d[i * W + j + 1]);
    let i = 0, j = 0;
    while (i < N && j < M) {
      if (a[h + i] === b[h + j]) { keepA[h + i] = keepB[h + j] = 1; i++; j++; }
      else if (d[(i + 1) * W + j] >= d[i * W + j + 1]) i++; else j++;
    }
    return { keepA, keepB };
  }

  function compare(text, { against, claim } = {}) {
    const all = tokens(text), body = all.filter(t => !t.skip), words = body.map(t => t.w);
    if (words.length < 12) return { verdict: 'short', words: words.length };
    // against：使用者指定要跟哪份比（一定照辦）；claim：package.json 自己說的授權（有一半以上對得上才採用）
    const auto = closest(words), g = grams(words);
    const claimed = !against && claim && prepared[claim] && overlap(prepared[claim].g, g) / total(prepared[claim].g) >= 0.5 ? claim : null;
    const id = against || claimed || auto.id, std = prepared[id].t, sw = std.map(t => t.w);
    if (!against && !claimed && auto.cover < 0.5) return { verdict: 'unknown', auto, words: words.length };
    const r = lcs(words, sw); if (!r) return { verdict: 'long', words: words.length };
    // 依序產生片段：same / add（標準沒有）/ del（標準有、這份沒有）/ skip
    const parts = []; let j = 0, at = 0, bi = 0, added = 0, missing = 0;
    const last = () => parts[parts.length - 1];
    const push = (k, s) => { if (!s) return; const l = last(); if (l && l.k === k) l.t += s; else parts.push({ k, t: s }); };
    const flushDel = () => { let s = ''; while (j < sw.length && !r.keepB[j]) { s += (s ? ' ' : '') + STD[id].slice(std[j].s, std[j].e); j++; missing++; } push('del', s); };
    const hunks = []; let hunk = null;   // 一處改動＝兩段相同文字之間多了、少了哪些字
    const open = pos => hunk || (hunks.push(hunk = { add: [], del: [], at: pos }), hunk);
    const drop = pos => { const from = j; flushDel(); if (j > from) open(pos).del.push(...sw.slice(from, j)); };
    for (const t of all) {
      const gap = text.slice(at, t.s), word = text.slice(t.s, t.e);
      if (t.skip) { push(last() && last().k === 'skip' ? 'skip' : 'same', gap); push('skip', word); at = t.e; continue; }
      if (r.keepA[bi]) { push('same', gap); drop(t.s); push('same', word); j++; hunk = null; }
      else { push(last() && last().k === 'add' ? 'add' : 'same', gap); push('add', word); added++; open(t.s).add.push(t); }
      bi++; at = t.e;
    }
    push('same', text.slice(at)); drop(text.length);
    const risky = hunks.filter(h => h.add.some(t => LIMIT.test(t.w)) || lost(h).length), mild = hunks.filter(h => !risky.includes(h) && !harmless(h));
    const lostWords = [...new Set(risky.flatMap(lost))];
    // 改動落在哪些句子（句點後面有空白或空行才算一句，1.0 不會被切開）；動到授權本句的最前面，再來是點名公司、寫明排除的，標題排最後
    const flagged = [], end = text.trimEnd().length - 1;
    const spots = risky.flatMap(h => h.add.filter(t => LIMIT.test(t.w)).map(t => t.s).concat(lost(h).length ? [Math.min(h.at, end)] : [])).sort((x, y) => x - y);
    for (const m of text.matchAll(/(?:(?!\n[ \t]*(?:\n|spdx-|copyright\b))[^.;:]|[.;:](?!\s|$))+[.;:]?/gi)) {
      const hit = spots.filter(x => x >= m.index && x < m.index + m[0].length); if (!hit.length) continue;
      const lead = m[0].slice(0, hit[0] - m.index).replace(/\s+/g, ' ').trimStart().length, t = m[0].replace(/\s+/g, ' ').trim();
      const rank = (/\bhereby granted\b/i.test(t) ? 7 : 0) + (/\b(PBC|Inc|LLC|Ltd|Corp|GmbH)\b/.test(t) ? 4 : 0) + (/\b(except\w*|exclud\w*|prohibit\w*|void|may not|must not|shall not|not (?:be )?(?:permitted|granted|allowed))\b/i.test(t) ? 2 : 0) - (/[.;:]$/.test(t) ? 0 : 3);
      flagged.push({ t, lead, rank, n: flagged.length });
    }
    flagged.sort((x, y) => y.rank - x.rank || x.n - y.n);
    const verdict = added + missing === 0 ? 'exact' : risky.length ? 'changed' : mild.length ? 'extra' : 'minor';
    return { verdict, id, auto, added, missing, words: words.length, stdWords: sw.length, parts, flagged, lost: lostWords };
  }

  // license-checker 25.0.1 會怎麼標（lib/index.js 第 112–175 行的順序）
  function toolLabel(pkg) {
    const lic = LC.license, data = pkg.license; let L;
    if (data) {
      if (Array.isArray(data) && data.length) { L = data.map(x => typeof x === 'object' ? (x.type || x.name) : x); if (L.length === 1) L = L[0]; }
      else if (typeof data === 'object' && (data.type || data.name)) L = lic(data.type || data.name);
      else if (typeof data === 'string') L = lic(data);
    } else { const rd = pkg.readme || 'ERROR: No README data found!'; if (lic(rd)) L = lic(rd); }   // 沒有 README 時，原版也是塞這句
    const files = pkg.files || {};
    for (const f of LC.licenseFiles(Object.keys(files)))
      if (!L || L.indexOf('UNKNOWN') > -1 || L.indexOf('Custom:') === 0) L = lic(files[f]);
    return L || 'UNKNOWN';
  }
  // --onlyAllow 的判斷：標籤裡「含有」允許的字串就放行（第 444–455 行）
  const passesAllow = (label, allow) => allow.some(k => label.indexOf(k) !== -1);

  // 一個套件的總結：工具怎麼標、放不放行、內文比對，以及三級燈號（頁面與 lab/parity.js 共用）
  function grade(p, { allow, against } = {}) {
    const isText = n => /^(licen[sc]e|copying)/i.test(n), names = Object.keys(p.files || {});
    const label = toolLabel(p), file = LC.licenseFiles(names).find(isText) || names.find(isText);
    let c = file ? compare(p.files[file], { against, claim: typeof p.license === 'string' ? p.license : null }) : { verdict: 'nofile' };
    const base = typeof label === 'string' ? label.replace(/\*$/, '') : '';
    const wrongName = ['exact', 'minor', 'extra'].includes(c.verdict) && NAMES.includes(base) && base !== c.id;
    const level = c.verdict === 'changed' || wrongName ? 'stop' : c.verdict === 'exact' || c.verdict === 'minor' ? 'ok' : 'look';
    const real = c.id;   // 工具說 MIT、內文是很像 MIT 的另一份（例如 JSON）：改跟 MIT 比，才看得到差在哪一句
    if (wrongName) { const vs = compare(p.files[file], { against: base }); if (vs.parts && vs.missing < vs.stdWords * 0.2) c = vs; }
    return { label, pass: passesAllow(label, allow), file, c, wrongName, real, level };
  }

  root.Mirror = { grade, compare, toolLabel, passesAllow, names: NAMES };
})(typeof window !== 'undefined' ? window : globalThis);
