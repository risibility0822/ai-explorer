// 分享前體檢的引擎：在瀏覽器裡跑 commontraces 的兩層清洗，加上本集原型自己的第三層（必藏字詞）與漏網提示。
//
// 第 1、2 層改寫自 commontraces 官方上傳頁的 server/static/submit.js（MIT，Copyright (c) 2026 Induction Labs，作者 Jonathan Li，
// commit d8ea94a，原檔與授權在 lab/upstream/）。改動只有三處：
//   1. 規則從本集資料夾的 rules.json 讀（由 cli 0.4.7 的 rules_json() 原樣匯出），不從 commontraces.org 抓。
//   2. 模型不用 jsDelivr 上的 transformers.js，改用本站 vendor/ 的 onnxruntime-web 1.31.1 加上打包好的
//      @huggingface/tokenizers 0.2.0；模型檔照樣從 Hugging Face 的固定 commit 下載（跟 cli 同一個 revision）。
//   3. 第 3 層「必藏字詞」與「漏網提示」是本集加的，原專案沒有（PR #2 提議過「放在自己電腦上的必藏清單」）。
(function () {
  "use strict";

  // ---------- 第 1 層：規則（submit.js 原樣） ----------
  let rules = null;
  const GENERIC_USERS = new Set(["user","ubuntu","root","runner","admin","node","app","USER","shared","Shared","ec2-user","vscode","codespace","debian","you","me"]);
  const EXAMPLE_DOMAINS = ["example.com","example.org","example.net","anthropic.com","openai.com","users.noreply.github.com","localhost"];
  const PLACEHOLDER = /^\[[A-Z_]+_\d+\]$/;

  function shannon(s) {
    const c = {}; for (const ch of s) c[ch] = (c[ch] || 0) + 1;
    return -Object.values(c).reduce((a, n) => a + (n / s.length) * Math.log2(n / s.length), 0);
  }
  function luhn(s) {
    const d = [...s].filter((c) => c >= "0" && c <= "9").map(Number);
    if (d.length < 13 || d.length > 19) return false;
    let t = 0; d.reverse().forEach((x, i) => { if (i % 2) { x *= 2; if (x > 9) x -= 9; } t += x; });
    return t % 10 === 0 && new Set(d).size > 1;
  }
  function publicIp(s) {
    const p = s.split(".").map(Number);
    if (p.length !== 4 || p.some((x) => isNaN(x) || x > 255)) return false;
    const [a, b] = p;
    if ([0, 10, 127].includes(a) || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)) return false;
    if (["1.1.1.1","8.8.8.8","8.8.4.4","1.0.0.1"].includes(s)) return false;
    return a >= 11 || b >= 10;
  }
  const CHECKS = {
    entropy: (v) => shannon(v) >= 3.2 && /\d/.test(v) && /[A-Za-z]/.test(v),
    luhn, public_ip: publicIp,
    not_example: (v) => !EXAMPLE_DOMAINS.some((d) => v.toLowerCase().split("@").pop().endsWith(d)),
    not_generic_user: (v) => !GENERIC_USERS.has(v),
  };

  class Redactor {
    constructor() { this.map = new Map(); this.counts = {}; this.found = {}; this.seen = new Map(); this.layer = new Map(); }
    ph(value, label, kind = "pii", times = 1, layer = "rules") {
      if (!this.map.has(value)) { this.counts[label] = (this.counts[label] || 0) + 1; this.map.set(value, `[${label}_${this.counts[label]}]`); this.layer.set(value, layer); }
      this.found[label] = (this.found[label] || 0) + times;
      const s = this.seen.get(value) || { kind, times: 0 }; s.times += times; this.seen.set(value, s);
      return this.map.get(value);
    }
    // 每個被換掉的值：佔位符、原值（金鑰只露頭尾）、哪一層、幾次
    items() {
      return [...this.map].map(([value, ph]) => {
        const { kind, times } = this.seen.get(value);
        let shown = value.replace(/\s+/g, " ");
        if (kind === "secret") shown = shown.length > 16 ? shown.slice(0, 6) + "…" + shown.slice(-4) : shown.slice(0, 3) + "…";
        else if (shown.length > 70) shown = shown.slice(0, 67) + "…";
        return { ph, value, shown, kind, times, layer: this.layer.get(value) };
      });
    }
    applyRules(text, prefix = "") {
      const spans = [], full = prefix + text, n = prefix.length;
      for (const r of rules) {
        const rx = new RegExp(r.pattern, "gd"); const g = r.group || 0;
        for (const m of full.matchAll(rx)) {
          const v = m[g]; if (v == null || PLACEHOLDER.test(v)) continue;
          if (r.check && !CHECKS[r.check](v)) continue;
          const [s, e] = m.indices[g]; if (s >= n) spans.push([s - n, e - n, v, r]);
        }
      }
      spans.sort((x, y) => x[0] - y[0] || (y[1] - y[0]) - (x[1] - x[0]));
      let out = "", pos = 0;
      for (const [s, e, v, r] of spans) { if (s < pos) continue; out += text.slice(pos, s) + this.ph(v, r.label, r.kind, 1, "rules"); pos = e; }
      return out + text.slice(pos);
    }
    applyStructured(text) {
      const walk = (o) => typeof o === "string" ? this.applyRules(o)
        : Array.isArray(o) ? o.map(walk)
        : o && typeof o === "object" ? Object.fromEntries(Object.entries(o).map(([k, v]) =>
            [walk(k), typeof v === "string" ? this.applyRules(v, k + "=") : walk(v)])) : o;
      const lines = text.split("\n").filter((l) => l.trim());
      try { return lines.map((l) => JSON.stringify(walk(JSON.parse(l)))).join("\n") + "\n"; } catch {}
      try { return JSON.stringify(walk(JSON.parse(text))); } catch {}
      return this.applyRules(text);
    }
    // min：submit.js 是 3；必藏字詞允許 2（中文名字常常只有兩個字）
    applyValues(text, vals, layer = "model", min = 3) {
      vals = [...new Map(vals.map((v) => [v[0].trim(), v])).values()].sort((a, b) => b[0].length - a[0].length);
      for (const [raw, label] of vals) {
        const v = raw.trim();
        if (v.length < min || /\[[A-Z_]+_\d+\]/.test(v)) continue;
        const quote = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), written = JSON.stringify(v).slice(1, -1);
        const rx = new RegExp("(?:(?<![A-Za-z0-9_])|(?<=\\\\[nrt]))(?:" + quote(written) + (written === v ? "" : "|" + quote(v)) + ")(?![A-Za-z0-9_])", "g");
        const n = (text.match(rx) || []).length;
        if (!n) continue;
        const ph = this.ph(v, label, "pii", n, layer);
        text = text.replace(rx, () => ph);
      }
      return text;
    }
  }

  // ---------- 第 2 層：隱私模型（submit.js 的做法，換成 onnxruntime-web 直接跑） ----------
  // 跟 cli 0.4.7 的 KNOWN_MODELS 同一個 commit；model.small.onnx 的 SHA-256 是 166761e7…（lab/README.md）
  const MODEL = { repo: "jonathanli/commontraces-redactor", revision: "b3b3e72a429c14e78947e14bd5f6d1314a08b7a6", file: "model.small.onnx" };
  const MODEL_CUTOFF = 0.5;
  const MODEL_LABELS = { PERSON: "PERSON", USERNAME: "USER", EMAIL: "EMAIL", PHONE: "PHONE", ADDRESS: "ADDRESS", IP: "IP",
    SECRET: "SECRET", GOV_ID: "GOV_ID", FINANCIAL: "ACCOUNT", ID: "ID", DOB: "BIRTHDATE" };
  const NOT_PEOPLE = new Set(["claude","claude code","codex","gemini","copilot","cursor","cline","goose","qwen","aider",
    "chatgpt","gpt","grok","sonnet","opus","haiku","anthropic","openai"]);
  const PACKED = /[A-Za-z0-9+/=_-]{512,}/g;
  const GLUE = new Set([" ", "-", ".", "_", "@", "/", ":", "+", ","]);
  const ALNUM = /[\p{L}\p{N}]/u, SPACE = /\s/;
  const WORD = /[^\t\n\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/g;

  const turn = new MessageChannel();
  let wake = null;
  turn.port1.onmessage = () => wake && wake();
  const breathe = () => new Promise((done) => { wake = done; turn.port2.postMessage(0); });

  const fileUrl = (f) => `https://huggingface.co/${MODEL.repo}/resolve/${MODEL.revision}/${f}`;
  // 下載一個檔案（有進度、失敗重試 3 次），存在瀏覽器的 Cache Storage，第二次不用再下載
  async function fetchCached(f, onBytes) {
    const url = fileUrl(f);
    let cache = null;
    try { cache = await caches.open("ep007-redactor-" + MODEL.revision.slice(0, 7)); const hit = await cache.match(url); if (hit) { const b = await hit.arrayBuffer(); onBytes(b.byteLength, b.byteLength); return b; } } catch {}
    let lastErr;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(url, { mode: "cors" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const total = +res.headers.get("content-length") || 0, reader = res.body.getReader(), parts = [];
        let got = 0;
        for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; onBytes(got, total); }
        const buf = new Uint8Array(got); let at = 0; for (const p of parts) { buf.set(p, at); at += p.length; }
        try { if (cache) await cache.put(url, new Response(buf.slice().buffer)); } catch {}
        return buf.buffer;
      } catch (e) { lastErr = e; await new Promise((r) => setTimeout(r, 800 * (attempt + 1))); }
    }
    throw lastErr;
  }

  let loaded = null;
  function loadModel(progress) {
    loaded = loaded || (async () => {
      const sizes = { "tokenizer.json": 17082734, [MODEL.file]: 77696600, "config.json": 1283, "tokenizer_config.json": 1178 };
      const got = {};
      const tick = (f) => (n, total) => { got[f] = n; if (total) sizes[f] = total;
        const a = Object.values(got).reduce((x, y) => x + y, 0), b = Object.values(sizes).reduce((x, y) => x + y, 0); progress && progress(a, b); };
      const dec = new TextDecoder();
      const [cfgB, tcfgB, tokB, onnxB] = await Promise.all(["config.json", "tokenizer_config.json", "tokenizer.json", MODEL.file].map((f) => fetchCached(f, tick(f))));
      const cfg = JSON.parse(dec.decode(cfgB));
      const tok = new window.HFTokenizer(JSON.parse(dec.decode(tokB)), JSON.parse(dec.decode(tcfgB)));
      ort.env.wasm.wasmPaths = new URL("../vendor/onnxruntime-web-1.31.1/", location.href).href;
      ort.env.wasm.numThreads = 1;
      const sess = await ort.InferenceSession.create(new Uint8Array(onnxB), { executionProviders: ["wasm"] });
      const labels = Object.keys(cfg.id2label).sort((a, b) => a - b).map((i) => String(cfg.id2label[i]).replace(/^[BIES]-/, ""));
      const bare = tok.encode("a", { add_special_tokens: false }).ids, edged = tok.encode("a").ids;
      return { tok, sess, labels, o: Math.max(0, labels.indexOf("O")), words: new Map(),
               ends: edged.length === bare.length + 2 ? [edged[0], edged[edged.length - 1]] : null };
    })();
    loaded.catch(() => { loaded = null; });
    return loaded;
  }

  // 一個字的 token 與每個 token 在原字裡佔幾個 UTF-16 單位。submit.js 只在 token 拼起來剛好等於原字時才算得出長度，
  // 否則整個字都算給每個 token（中文全形標點、全形英數會被正規化成半形，整段中文常常變成一整塊）。
  // 本集改成逐字做 NFKC 對齊（tokenizer 的正規化接近 NFKC），對不上才退回 submit.js 的做法。
  function align(word, toks) {
    const sizes = []; let i = 0, carry = "", carryLen = 0;
    for (let k = 0; k < toks.length; k++) {
      let need = k === 0 && toks[k].startsWith("\u2581") ? toks[k].slice(1) : toks[k];
      if (k > 0 && toks[k].startsWith("\u2581")) return null;
      let used = 0;
      while (need.length) {
        if (!carry) {
          if (i >= word.length) return null;
          const cp = word.codePointAt(i), ch = String.fromCodePoint(cp);
          carry = ch.normalize("NFKC"); carryLen = ch.length; i += ch.length;
          if (!carry) continue;
          used += carryLen; carryLen = 0;
        }
        if (need.startsWith(carry)) { need = need.slice(carry.length); carry = ""; }
        else if (carry.startsWith(need)) { carry = carry.slice(need.length); need = ""; }
        else return null;
      }
      sizes.push(used);
    }
    while (i < word.length && !word.slice(i).normalize("NFKC")) i++;
    return i === word.length && !carry ? sizes : null;
  }
  function wordTokens(m, word) {
    let w = m.words.get(word);
    if (!w) {
      const enc = m.tok.encode(word, { add_special_tokens: false }), ids = enc.ids, toks = enc.tokens || m.tok.tokenize(word);
      w = { ids, sizes: toks.length === ids.length ? align(word, toks) : null };
      if (m.words.size < 300000) m.words.set(word, w);
    }
    return w;
  }

  async function chances(m, ids, onWindow) {
    const n = ids.length, wide = 510, lap = 64, L = m.labels.length, edge = m.ends ? 1 : 0, starts = [0];
    while (starts[starts.length - 1] + wide < n) starts.push(Math.min(starts[starts.length - 1] + wide - lap, n - wide));
    const chance = new Float32Array(n), label = new Uint8Array(n);
    for (let i = 0; i < starts.length; i++) {
      const at = starts[i], k = Math.min(wide, n - at), len = k + 2 * edge;
      const x = new BigInt64Array(len), mask = new BigInt64Array(len).fill(1n);
      if (edge) { x[0] = BigInt(m.ends[0]); x[len - 1] = BigInt(m.ends[1]); }
      for (let j = 0; j < k; j++) x[j + edge] = BigInt(ids[at + j]);
      const out = await m.sess.run({ input_ids: new ort.Tensor("int64", x, [1, len]), attention_mask: new ort.Tensor("int64", mask, [1, len]) });
      const z = out.logits.data;
      onWindow && onWindow();
      await breathe();
      const lo = i === 0 ? 0 : Math.floor((starts[i - 1] + wide - at) / 2);
      const hi = i === starts.length - 1 ? k : k - Math.floor((at + wide - starts[i + 1]) / 2);
      for (let j = lo; j < hi; j++) {
        const row = (j + edge) * L;
        let top = -Infinity, sum = 0, best = 0, bestv = -Infinity;
        for (let c = 0; c < L; c++) top = Math.max(top, z[row + c]);
        for (let c = 0; c < L; c++) {
          sum += Math.exp(z[row + c] - top);
          if (c !== m.o && z[row + c] > bestv) { bestv = z[row + c]; best = c; }
        }
        chance[at + j] = 1 - Math.exp(z[row + m.o] - top) / sum; label[at + j] = best;
      }
    }
    return [chance, label];
  }

  function tags(text, places, chance, label, labels, at) {
    const runs = []; let cur = null;
    for (let i = 0; i < places.length; i++) {
      let [a, b] = places[i];
      if (chance[i] < at || b <= a) continue;
      while (a < b && SPACE.test(text[a])) a++;
      const name = labels[label[i]];
      if (cur && cur.label === name && (a <= cur.end || (a - cur.end <= 1 && GLUE.has(text.slice(cur.end, a))))) {
        cur.end = Math.max(cur.end, b); cur.score = Math.max(cur.score, chance[i]);
      } else { cur = { start: a, end: b, label: name, score: chance[i] }; runs.push(cur); }
    }
    const out = [];
    for (const r of runs) {
      let a = r.start, b = r.end, k = 0;
      while (a > 0 && ALNUM.test(text[a - 1]) && ALNUM.test(text[a]) && k < 256) { a--; k++; }
      k = 0;
      while (b < text.length && ALNUM.test(text[b]) && ALNUM.test(text[b - 1]) && k < 256) { b++; k++; }
      const last = out[out.length - 1];
      if (last && a <= last.end && (last.label === r.label || a < last.end)) { last.end = Math.max(last.end, b); last.score = Math.max(last.score, r.score); }
      else if ([...text.slice(a, b)].filter((c) => ALNUM.test(c)).length >= 2) out.push({ start: a, end: b, label: r.label, score: r.score });
    }
    return out;
  }

  const CLOSES = { ")": "(", "]": "[", "}": "{", ">": "<" }, OPENS = { "(": ")", "[": "]", "{": "}", "<": ">" };
  function tighten(text, a, b) {
    const count = (ch) => { let n = 0; for (let i = a; i < b; i++) if (text[i] === ch) n++; return n; };
    while (a < b) {
      const first = text[a], last = text[b - 1];
      if (SPACE.test(first) || ("\"'`".includes(first) && count(first) % 2) || (OPENS[first] && count(first) > count(OPENS[first]))) a++;
      else if (SPACE.test(last) || ".,;:!?".includes(last) || ("\"'`".includes(last) && count(last) % 2) || (CLOSES[last] && count(last) > count(CLOSES[last]))) b--;
      else break;
    }
    return [a, b];
  }

  const NOT_TEXT = new Set(["type","role","id","uuid","parentUuid","sessionId","session_id","timestamp","model","version","name",
    "tool_use_id","toolUseID","call_id","toolCallId","requestId","messageId","leafUuid","signature","encrypted_content",
    "media_type","stop_reason","harness","cwd","gitBranch","userType","originator","cli_version"]);
  const AN_ID = /^(?:[0-9a-f]{8}-[0-9a-f-]{20,}|[0-9a-f]{16,}|\d{4}-\d\d-\d\dT[\d:.+-]+Z?|(?:toolu|call|msg|req|resp|fc|rs|item|chatcmpl)_[\w-]+)$/i;
  function textFields(text) {
    const seen = new Set();
    const names = new Set(["session","message","user","assistant","tool","system","type","role","content","reasoningContent","toolCalls",
      "toolCallId","function","name","arguments","attachments","data","file","model","harness"]);
    const walk = (o, key, depth) => {
      if (typeof o === "string") {
        if (NOT_TEXT.has(key) || AN_ID.test(o)) return;
        if (depth < 3 && /^\s*[[{]/.test(o)) { try { return walk(JSON.parse(o), key, depth + 1); } catch {} }
        if (o.trim().length >= 3) seen.add(o);
      } else if (Array.isArray(o)) o.forEach((x) => walk(x, key, depth));
      else if (o && typeof o === "object") {
        if (typeof o.name === "string" && (o.type === "tool_use" || o.type === "function_call" || "input" in o || "arguments" in o)) names.add(o.name);
        if (typeof o.model === "string") names.add(o.model);
        for (const [k, v] of Object.entries(o)) walk(v, k, depth);
      }
    };
    const lines = text.split("\n").filter((l) => l.trim());
    try { lines.forEach((l) => walk(JSON.parse(l), "", 0)); return [[...seen], names]; } catch { seen.clear(); }
    try { walk(JSON.parse(text), "", 0); return [[...seen], names]; } catch {}
    return [[text], names];
  }

  // 每個文字欄位：token、位置、機率（給 modelValues 與 parity 用）
  async function fieldTags(m, s) {
    const ids = [], places = [];
    for (const w of s.replace(PACKED, (x) => " ".repeat(x.length)).matchAll(WORD)) {
      const t = wordTokens(m, w[0]); let at = w.index;
      t.ids.forEach((id, i) => {
        ids.push(id);
        if (t.sizes) { places.push([at, at + t.sizes[i]]); at += t.sizes[i]; } else places.push([w.index, w.index + w[0].length]);
      });
    }
    if (!ids.length) return { sure: [], maybe: [] };
    const [chance, label] = await chances(m, ids);
    // 跟 cli 的 onnx_spans 一樣：門檻 0.5 的是「確定」，0.2–0.5 之間、不跟確定的重疊的是「請人看一眼」
    const sure = tags(s, places, chance, label, m.labels, MODEL_CUTOFF);
    const maybe = tags(s, places, chance, label, m.labels, MODEL_FLOOR).filter((x) => !sure.some((y) => y.start < x.end && x.start < y.end));
    const tight = (arr) => arr.map((t) => { const [a, b] = tighten(s, t.start, t.end); return { ...t, start: a, end: b }; }).filter((t) => t.start < t.end);
    return { sure: tight(sure), maybe: tight(maybe) };
  }
  const MODEL_FLOOR = 0.2;

  // 回傳 vals：[值, 佔位標籤]（會被換掉）；unsure：模型半信半疑、列出來給人看的
  async function modelValues(text, status) {
    const m = await loadModel();
    const [fields, names] = textFields(text);
    // 規則已經換上的佔位符（[USER_1]）模型有時會再標一次：不算
    const PH_PIECE = /^\[?[A-Z][A-Z_]*_\d+\]?$/;
    const total = fields.reduce((n, s) => n + s.length, 0) || 1, vals = [], unsure = new Map();
    let done = 0;
    for (const s of fields) {
      status && status(done / total);
      const { sure, maybe } = await fieldTags(m, s);
      for (const t of sure) {
        const v = s.slice(t.start, t.end), ph = MODEL_LABELS[t.label];
        if (names.has(v) || PH_PIECE.test(v.trim()) || (t.label === "PERSON" && NOT_PEOPLE.has(v.toLowerCase()))) continue;
        if (ph) vals.push([v, ph]);
        else if (v.trim().length >= 3) { const u = unsure.get(v) || { value: v, label: t.label, score: 0 }; u.score = Math.max(u.score, t.score); unsure.set(v, u); }
      }
      for (const t of maybe) {
        const v = s.slice(t.start, t.end);
        if (v.trim().length < 3 || names.has(v) || PH_PIECE.test(v.trim())) continue;
        const u = unsure.get(v) || { value: v, label: t.label, score: 0 }; u.score = Math.max(u.score, t.score); unsure.set(v, u);
      }
      done += s.length;
    }
    status && status(1);
    const taken = new Set(vals.map((x) => x[0]));
    return { vals, unsure: [...unsure.values()].filter((u) => !taken.has(u.value)).sort((a, b) => b.score - a.score).slice(0, 40) };
  }
  // parity 用：每個文字欄位的「確定」標記
  async function fieldSpans(text) {
    const m = await loadModel(); const [fields] = textFields(text); const out = [];
    for (const s of fields) out.push({ text: s, spans: (await fieldTags(m, s)).sure.map((t) => ({ value: s.slice(t.start, t.end), label: t.label })) });
    return out;
  }

  const isBlob = (k, v, o) => v.startsWith("data:image/") || (k === "data" && /^image\//.test(
    String((String(o.type || "").includes("/") ? o.type : o.media_type || o.mimeType || o.mime_type || o.mime) || "")));
  function holdPictures(text) {
    let held = [];
    const walk = (o) => Array.isArray(o) ? o.map(walk)
      : o && typeof o === "object" ? Object.fromEntries(Object.entries(o).map(([k, v]) =>
          [k, typeof v === "string" && v.length > 100 && isBlob(k, v, o) ? `<picture ${held.push(v)}, kept as it is>` : walk(v)])) : o;
    const lines = text.split("\n").filter((l) => l.trim());
    try { return [lines.map((l) => JSON.stringify(walk(JSON.parse(l)))).join("\n") + "\n", held]; } catch { held = []; }
    try { return [JSON.stringify(walk(JSON.parse(text))), held]; } catch {}
    return [text, []];
  }
  const putPictures = (text, held) => text.replace(/<picture (\d+), kept as it is>/g, (m, n) => held[n - 1] ?? m);

  // ---------- 第 3 層（本集加的）：漏網提示 ----------
  // 本集實測（lab/out/results.json）三層都留下的型態：私人主機名、ec2 主機名、Claude Code 專案資料夾裡的帳號名。
  // 只「提示」，不自動換掉：按一下才加進必藏清單。
  const HINTS = [
    { why: "私人網路的主機名稱（.internal、.local、.corp…）", rx: /\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:internal|local|lan|corp|intranet|home\.arpa|localdomain)\b/gi },
    { why: "公司內網的主機（名稱裡有 corp、intra、vpn）", rx: /\b[a-z0-9-]+\.(?:corp|intra|int|vpn|priv)\.[a-z0-9.-]+\.[a-z]{2,}\b/gi },
    { why: "雲端主機名稱裡藏著 IP", rx: /\b(?:ec2|ip)-\d{1,3}-\d{1,3}-\d{1,3}-\d{1,3}(?:\.[a-z0-9-]+)*\b/gi },
    { why: "Claude Code 專案資料夾名稱裡的帳號（-Users-名字-…）", rx: /-(?:Users|home)-[A-Za-z0-9._]{2,32}(?=-|\/|"|$)/g, take: (v) => v.replace(/^-(?:Users|home)-/, "") },
    { why: "帳號@主機（ssh 常見）", rx: /\b[a-z_][a-z0-9_-]{1,31}@[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)*\b/g, skip: (v) => GENERIC_USERS.has(v.split("@")[0]) || v.startsWith("git@") },
  ];
  function hints(out) {
    const seen = new Map();
    for (const h of HINTS) for (const m of out.matchAll(h.rx)) {
      const v = h.take ? h.take(m[0]) : m[0];
      if (/\[[A-Z_]+_\d+\]/.test(v) || v.length < 3 || GENERIC_USERS.has(v) || (h.skip && h.skip(v))) continue;
      if (!seen.has(v)) seen.set(v, { value: v, why: h.why, times: 0 });
      seen.get(v).times++;
    }
    const all = [...seen.values()];
    // 同一個主機名被兩條規則各抓一段（db-03.corp 與 db-03.corp.acme.io）時只留長的
    return all.filter((h) => !all.some((o) => o !== h && o.value.length > h.value.length && o.value.includes(h.value)));
  }

  window.CTEngine = { Redactor, setRules: (r) => { rules = r; }, loadModel, modelValues, fieldSpans, align, holdPictures, putPictures, hints, MODEL };
})();
