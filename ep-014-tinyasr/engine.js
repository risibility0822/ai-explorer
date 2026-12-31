/* 三聽字幕機的核心：瀏覽器（worker.js）與 lab（Node）共用同一份。
   辨識＝官方 tinyasr.wasm 原封不動；這個檔案只負責餵聲音、換語速、比對幾次聽到的不同、切字幕、輸出 SRT。 */
(function (root) {
  "use strict";
  const SR = 16000, FR = 640; // 16 kHz，一格 40 毫秒

  async function createEngine(wasmBytes) {
    const now = () => performance.now() / 1000;
    const { instance } = await WebAssembly.instantiate(wasmBytes, { env: { now } });
    const x = instance.exports;
    const mem = () => new Uint8Array(x.memory.buffer);
    const put = b => { const p = x.tinyasr_alloc(b.length); mem().set(b, p); return [p, b.length]; };
    const cstr = s => put(new TextEncoder().encode(s + "\0"));
    const free = ([p, n]) => x.tinyasr_dealloc(p, n);
    const str = p => { const m = mem(); let e = p; while (m[e]) e++; return new TextDecoder().decode(m.slice(p, e)); };
    let models = 0;

    function load(asr, vad) {
      const a = put(asr), v = put(vad), err = x.tinyasr_alloc(256);
      mem()[err] = 0;
      models = x.tinyasr_load(a[0], a[1], v[0], v[1], err, 256);
      free(a); free(v);
      const e = str(err); x.tinyasr_dealloc(err, 256);
      if (!models) throw new Error(e || "模型載入失敗");
      const langs = [];
      for (let i = 0; i < x.tinyasr_lang_count(models); i++) langs.push(str(x.tinyasr_lang(models, i)));
      return langs;
    }

    // 整段錄音轉文字。回傳 [{text,start,end,join}]，中文一個字一筆。
    function transcribe(pcm, opt = {}) {
      const l = cstr(opt.lang || "zh-Hant"), err = x.tinyasr_alloc(512);
      mem()[err] = 0;
      const f = x.tinyasr_file_new(models, l[0], opt.beam || 1, err, 512), e = str(err);
      free(l); x.tinyasr_dealloc(err, 512);
      if (!f) throw new Error(e || "無法開始辨識");
      const words = [];
      const drain = () => {
        for (let r; (r = x.tinyasr_file_next(f));) {
          words.push(...JSON.parse(str(r)));
          if (opt.onProgress) opt.onProgress(Math.min(1, x.tinyasr_file_position(f) * SR / pcm.length), words);
        }
      };
      for (let off = 0; off < pcm.length; off += 80000) {
        const ch = pcm.subarray(off, Math.min(off + 80000, pcm.length));
        const p = x.tinyasr_alloc(ch.length * 4);
        new Float32Array(x.memory.buffer, p, ch.length).set(ch);
        x.tinyasr_file_push(f, p, ch.length);
        x.tinyasr_dealloc(p, ch.length * 4);
        drain();
      }
      x.tinyasr_file_finish(f); drain(); x.tinyasr_file_free(f);
      return words;
    }

    return { load, transcribe, memoryBytes: () => x.memory.buffer.byteLength };
  }

  // 換個語速，音高不變（WSOLA）：切成小片段重疊相加，每片都找跟前一片最接得上的位置。
  function stretch(x, speed) {
    if (speed === 1) return x;
    const N = 512, H = 256, S = 128, n = Math.max(0, Math.floor((x.length / speed - N) / H)), out = new Float32Array(n * H + N);
    const win = Float32Array.from({ length: N }, (_, k) => 0.5 - 0.5 * Math.cos(2 * Math.PI * k / N));
    let prev = 0;
    for (let i = 0; i < n; i++) {
      const c = Math.round(i * H * speed); let best = c, bs = -Infinity;
      if (i) for (let d = -S; d <= S; d += 2) {
        const p = c + d; if (p < 0 || p + N > x.length) continue;
        let s = 0; for (let k = 0; k < H; k += 2) s += x[p + k] * (x[prev + H + k] || 0);
        if (s > bs) { bs = s; best = p; }
      }
      for (let k = 0; k < N; k++) out[i * H + k] += (x[best + k] || 0) * win[k];
      prev = best;
    }
    return out;
  }

  // 比對用：只留文字與數字，英文轉小寫
  const norm = s => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

  // 把 b 對齊到 a（編輯距離，只算對角線附近一條帶子，長錄音才不會吃光記憶體）。
  // 回傳：a 的每個字有沒有對上（ok），以及 a 的第幾個字對到 b 的第幾個字（to）。
  function align(a, b) {
    const n = a.length, m = b.length, W = Math.max(150, Math.abs(n - m) + 50), w = 2 * W + 1, INF = 60000;
    const lo = i => Math.round(n ? i * m / n : 0) - W, D = new Uint16Array((n + 1) * w).fill(INF);
    const at = (i, j) => { const k = j - lo(i); return j < 0 || j > m || k < 0 || k >= w ? INF : D[i * w + k]; };
    for (let i = 0; i <= n; i++) for (let j = Math.max(0, lo(i)); j <= Math.min(m, lo(i) + w - 1); j++)
      D[i * w + j - lo(i)] = !i ? j : !j ? i : Math.min(at(i - 1, j - 1) + (a[i - 1] !== b[j - 1] ? 1 : 0), at(i - 1, j) + 1, at(i, j - 1) + 1);
    const ok = new Array(n).fill(false), to = new Array(n + 1); let i = n, j = m; to[n] = m;
    while (i > 0) {
      const v = at(i, j);
      if (j > 0 && a[i - 1] === b[j - 1] && v === at(i - 1, j - 1)) { ok[i - 1] = true; i--; j--; to[i] = j; }
      else if (j > 0 && v === at(i - 1, j - 1) + 1) { i--; j--; to[i] = j; }
      else if (v === at(i - 1, j) + 1) { i--; to[i] = j; }
      else j--;
    }
    return { ok, to };
  }

  // 第一次聽的逐字結果（words），跟另外幾次比：哪些字不一樣、別次聽成什麼。英文整個單字一起算。
  // 回傳 [{from,to,alts}]，from/to 是 words 的索引（含頭不含尾）；alts 裡的 "" 代表別次沒聽到這幾個字。
  function doubts(words, others) {
    const keep = ws => Array.from(ws.map(w => w.text).join("").replace(/[^\p{L}\p{N}]/gu, "")), low = cs => cs.map(c => c.toLowerCase());
    const at = [0]; // 每個 word 從第幾個字開始
    for (const w of words) at.push(at[at.length - 1] + keep([w]).length);
    const a = low(keep(words)), found = [];
    for (const o of others) {
      const raw = keep(o), r = align(a, low(raw)), bad = i => at[i] < at[i + 1] && r.ok.slice(at[i], at[i + 1]).includes(false);
      for (let i = 0; i < words.length; i++) if (bad(i)) {
        const from = i; while (i + 1 < words.length && bad(i + 1)) i++;
        found.push({ from, to: i + 1, alts: [raw.slice(r.to[at[from]], r.to[at[i + 1]]).join("")] });
      }
    }
    // 重疊的併成一段；起訖不同的，別次聽到的字對不起來，就不列
    const out = [];
    for (const d of found.sort((x, y) => x.from - y.from || y.to - x.to)) {
      const l = out[out.length - 1];
      if (!l || d.from >= l.to) out.push(d);
      else if (d.from === l.from && d.to === l.to) l.alts.push(...d.alts);
      else if (d.to > l.to) { l.to = d.to; l.alts = []; }
    }
    for (const d of out) d.alts = [...new Set(d.alts)];
    return out;
  }

  const PASSES = [0.8, 1.5]; // 另外兩次用的語速（在 60 句上選的，再用沒看過的 140 句驗證）

  const END = /[。？！?!]$/, SOFT = /[，、；：,;:]$/;
  const SEG = typeof Intl === "object" && Intl.Segmenter ? new Intl.Segmenter("zh", { granularity: "word" }) : null;
  const width = s => Array.from(s).reduce((n, c) => n + (/[\x00-\x7f]/.test(c) ? 0.5 : 1), 0);
  // 逐字結果切成一行一行的字幕：一句一行，太長就在詞和詞之間斷（不把「天主教」切開），單行大約 max 個字。
  function toCues(words, max = 16) {
    const tx = words.map(w => w.text.replace(/\n/g, "")), starts = new Set(); // 哪些字是一個詞的開頭
    if (SEG) { let at = 0; const pos = new Map(); tx.forEach((t, i) => { if (t) pos.set(at, i); at += t.length; }); for (const g of SEG.segment(tx.join(""))) if (pos.has(g.index)) starts.add(pos.get(g.index)); }
    const cues = [], len = (f, t) => width(norm(tx.slice(f, t).join("")));
    const push = (f, t) => {
      const n = len(f, t);
      if (n > max && t - f > 1) { // 太長：分成差不多長的幾行，斷在最靠近的詞首
        const goal = n / Math.ceil(n / max); let k = f + 1, best = Infinity;
        for (let i = f + 1; i < t; i++) { const d = Math.abs(len(f, i) - goal) + (starts.has(i) ? 0 : 5) - (SOFT.test(tx[i - 1]) ? 3 : 0) + (/^[，。？！、；：]/.test(tx[i]) ? 9 : 0); if (d < best) { best = d; k = i; } }
        push(f, k); return push(k, t);
      }
      let text = "";
      for (let i = f; i < t; i++) text += (text && !words[i].join && /[\x21-\x7e]$/.test(text) && /^[\x21-\x7e]/.test(tx[i]) ? " " : "") + tx[i];
      text = text.replace(/[，。、；：]+$/, "").replace(/^[，。、；：]+/, "").trim(); // 台灣字幕習慣：行尾不放逗號、句號
      if (text) cues.push({ start: words[f].start, end: Math.max(...words.slice(f, t).map(w => w.end)), text, from: f, to: t });
    };
    for (let i = 0, a = 0; i < words.length; i++) {
      const next = words[i + 1], n = len(a, i + 1);
      if (!next || END.test(tx[i]) || SOFT.test(tx[i]) && n >= 7 || next.start - words[i].end > (n < 4 ? 1.5 : 0.6)) { push(a, i + 1); a = i + 1; }
    }
    return cues;
  }
  const stamp = (t, sep) => {
    const ms = Math.max(0, Math.round(t * 1000)), p = (n, l) => String(n).padStart(l, "0");
    return `${p(Math.floor(ms / 3600000), 2)}:${p(Math.floor(ms / 60000) % 60, 2)}:${p(Math.floor(ms / 1000) % 60, 2)}${sep}${p(ms % 1000, 3)}`;
  };
  const toSRT = cues => cues.map((c, i) => `${i + 1}\n${stamp(c.start, ",")} --> ${stamp(c.end, ",")}\n${c.text}\n`).join("\n");
  const toVTT = cues => "WEBVTT\n\n" + cues.map(c => `${stamp(c.start, ".")} --> ${stamp(c.end, ".")}\n${c.text}\n`).join("\n");

  const api = { SR, PASSES, createEngine, stretch, norm, align, doubts, toCues, toSRT, toVTT, stamp };
  if (typeof module === "object" && module.exports) module.exports = api; else root.CaptionEngine = api;
})(typeof self !== "undefined" ? self : globalThis);
