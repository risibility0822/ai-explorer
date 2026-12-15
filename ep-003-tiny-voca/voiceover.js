// 配音核心：瀏覽器與 Node（lab）共用。
// 文字 → 句子 → dizione 拼音（並記下哪些字是「猜的」）→ tiny-voca 合成 → 用每個音素的長度算出每個字的時間 → WAV＋SRT。
// tiny-voca 與 dizione 的 JS 版（lib/）是原作者的程式（Apache-2.0），這裡只加切句、對字、字幕與改念法。
import { readGGUF, TinyVoca } from "./lib/tiny-voca.js";
import { fromGGUF } from "./lib/dizione/engine.js";

export const RATE = 24000, HOP = 256, MAX_TOKENS = 512;
const SP = 3, PUNCT_MIN = 5, PUNCT_MAX = 16; // <sp> 與標點的 id（config.json 的 vocab）
const GAP = 0.25; // 句子之間的停頓（秒）

export async function load(buffer) {
  const file = readGGUF(buffer);
  return { voca: new TinyVoca(file), phonemizer: await fromGGUF(file) };
}

// 切句：跟 tiny-voca js/text.js 的規則相同（縮寫後的句點不切）
const ABBR = /(?:\b(?:mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|no|inc|ltd|co|e\.g|i\.e|a\.m|p\.m)|\b[A-Z])\.$/i;
export function sentences(text) {
  const parts = [];
  let cur = "";
  for (const piece of text.replace(/\s+/g, " ").trim().split(/(?<=[.!?…]["')\]]?)\s+(?=["'(\[]?[A-Z0-9])/)) {
    cur = cur ? cur + " " + piece : piece;
    if (!ABBR.test(cur)) { parts.push(cur); cur = ""; }
  }
  if (cur) parts.push(cur);
  return parts.filter((p) => /[\p{L}\p{N}]/u.test(p)).map((p) => (/[.!?…]["')\]]*$/.test(p) ? p : p + "."));
}

// 使用者的改念法：{ "Nazeem": "nah zeem" }，整個字取代（不分大小寫）
export function applyFixes(text, fixes) {
  let out = text;
  for (const [word, say] of Object.entries(fixes || {})) {
    if (!word.trim() || !say.trim()) continue;
    const esc = word.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${esc}(?![\\p{L}\\p{N}])`, "giu"), say.trim());
  }
  return out;
}

// 一句話裡要念的字（正規化後，例如 $9.56 → nine dollars and fifty six cents），以及每個字的發音來源
export function wordsOf(phonemizer, sentence) {
  const words = [];
  for (const [kind, units] of phonemizer.analyse(sentence)) {
    if (kind === "punct") continue;
    for (const u of units) {
      if (u.attach && words.length) { // tiny-voca 這種連字號連起來的，和前一個字念成一串
        const w = words[words.length - 1];
        w.text += "-" + u.word;
        if (u.source === "model") w.guessed = true;
      } else words.push({ text: u.word, source: u.source, guessed: u.source === "model" });
    }
  }
  return words;
}

// 找出可能念錯的字：dizione 字典裡沒有、靠小模型猜的
export function guessedWords(phonemizer, text) {
  const seen = new Map();
  for (const s of sentences(text)) {
    let analysed;
    try { analysed = phonemizer.analyse(s); } catch { continue; }
    for (const [kind, units] of analysed) {
      if (kind === "punct") continue;
      for (const u of units) if (u.source === "model") seen.set(u.word, (seen.get(u.word) || 0) + 1);
    }
  }
  return [...seen].map(([word, count]) => ({ word, count }));
}

// 把 token 切成一個字一組：<sp> 與標點是分界
function tokenGroups(ids) {
  const groups = [];
  let cur = [];
  for (let i = 1; i < ids.length - 1; i++) { // 跳過 <bos> <eos>
    const id = ids[i];
    if (id === SP || (id >= PUNCT_MIN && id <= PUNCT_MAX)) { if (cur.length) groups.push(cur); cur = []; }
    else cur.push(i);
  }
  if (cur.length) groups.push(cur);
  return groups;
}

// 合成一句：回傳聲音與每個字的開始／結束（秒，從這句開頭算）
export function speakSentence({ voca, phonemizer }, sentence, opts = {}) {
  const r = phonemizer.phonemize(sentence);
  if (r.ids.length > MAX_TOKENS) throw new Error("TOO_LONG");
  const { audio, durations } = voca.synthesize(r.ids, r.stress, { voice: opts.voice || "M2", speed: opts.speed || 1 });
  const starts = new Float64Array(durations.length + 1);
  for (let i = 0; i < durations.length; i++) starts[i + 1] = starts[i] + durations[i];
  const sec = (frames) => (frames * HOP) / RATE;
  const words = wordsOf(phonemizer, sentence);
  const groups = tokenGroups(r.ids);
  const aligned = groups.length === words.length;
  const timed = groups.map((g, k) => ({
    text: aligned ? words[k].text : null,
    guessed: aligned ? words[k].guessed : false,
    start: sec(starts[g[0]]),
    end: sec(starts[g[g.length - 1] + 1]),
  }));
  return { audio, words: timed, aligned, tokens: r.ids.length };
}

const letters = (x) => (x || "").toLowerCase().replace(/[^a-z0-9]/g, "");

// 把念出來的字（正規化後，例如 four dollars…）對回講稿原本的寫法（$4.99），字幕才會跟講稿一樣
export function restoreWords(words, tokens) {
  const keys = tokens.map((t) => letters(t.spoken));
  const out = [];
  let i = 0, j = 0, pending = [];
  const flush = (upto) => {
    const disp = tokens.slice(j, upto).map((t) => t.display).join(" ");
    if (pending.length) out.push({ ...pending[0], text: disp || pending.map((w) => w.text).join(" "), end: pending[pending.length - 1].end, guessed: pending.some((w) => w.guessed) });
    pending = [];
  };
  while (i < words.length) {
    const wk = letters(words[i].text);
    let k = -1;
    for (let d = 0; d < 4 && j + d < tokens.length; d++) if (wk && keys[j + d] && keys[j + d].startsWith(wk)) { k = d; break; }
    if (k < 0) { pending.push(words[i]); i++; continue; }
    if (pending.length) flush(j + k);
    const w = { ...words[i], text: tokens[j + k].display };
    let acc = wk; i++;
    while (acc !== keys[j + k] && i < words.length && letters(words[i].text) && keys[j + k].startsWith(acc + letters(words[i].text))) {
      acc += letters(words[i].text); w.end = words[i].end; w.guessed ||= words[i].guessed; i++;
    }
    out.push(w);
    j += k + 1;
  }
  if (pending.length) flush(tokens.length);
  return out;
}

// 一句講稿切成字：display＝原本的寫法，spoken＝套用改念法後要念的
function tokensOf(sentence, fixes) {
  const map = new Map(Object.entries(fixes || {}).filter(([k, v]) => k.trim() && v.trim()).map(([k, v]) => [k.trim().toLowerCase(), v.trim()]));
  return sentence.split(/\s+/).filter(Boolean).map((tok) => {
    const core = tok.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    const say = map.get(core.toLowerCase());
    return { display: tok, spoken: say ? tok.replace(core, say) : tok };
  });
}

// 整篇稿子：逐句合成（onProgress 每句回報一次，讓瀏覽器有機會更新畫面）
// opts.fixes：改念法；聲音用改過的念法，字幕用講稿原本的字
export async function speakScript(engine, text, opts = {}, onProgress = null) {
  const list = sentences(text).flatMap((s) => splitOriginal(engine.phonemizer, s, opts.fixes));
  if (!list.length) throw new Error("EMPTY");
  const chunks = [], words = [], perSentence = [];
  let t = 0, samples = 0;
  for (let i = 0; i < list.length; i++) {
    const tokens = tokensOf(list[i], opts.fixes);
    const said = tokens.map((x) => x.spoken).join(" ");
    const t0 = (globalThis.performance || Date).now();
    const one = speakSentence(engine, said, opts);
    const ms = (globalThis.performance || Date).now() - t0;
    perSentence.push({ text: list[i], said, seconds: one.audio.length / RATE, ms, aligned: one.aligned });
    const shown = one.aligned && !opts.spoken ? restoreWords(one.words, tokens) : one.words; // opts.spoken：lab 要念出來的字
    for (const w of shown) words.push({ ...w, start: w.start + t, end: w.end + t, sentence: i });
    chunks.push(one.audio);
    samples += one.audio.length;
    const gap = Math.round(GAP * RATE);
    chunks.push(new Float32Array(gap));
    samples += gap;
    t = samples / RATE;
    if (onProgress) await onProgress(i + 1, list.length);
  }
  const audio = new Float32Array(samples);
  let at = 0;
  for (const c of chunks) { audio.set(c, at); at += c.length; }
  let peak = 0;
  for (const v of audio) peak = Math.max(peak, Math.abs(v));
  if (peak > 0.99) for (let i = 0; i < audio.length; i++) audio[i] *= 0.99 / peak; // 模型偶爾會超過 1.0
  return { audio, words, sentences: perSentence, seconds: samples / RATE };
}

// 太長的句子：在原文的逗號處切（讓字幕跟聲音用同一個切點）
function splitOriginal(phonemizer, s, fixes) {
  try { if (phonemizer.phonemize(applyFixes(s, fixes)).ids.length <= MAX_TOKENS) return [s]; } catch { return []; }
  const parts = s.split(/(?<=[,;:—])\s+/);
  if (parts.length > 1) return parts.flatMap((p) => splitOriginal(phonemizer, p, fixes));
  const w = s.split(" ");
  if (w.length < 2) return [];
  const h = Math.ceil(w.length / 2);
  return [...splitOriginal(phonemizer, w.slice(0, h).join(" "), fixes), ...splitOriginal(phonemizer, w.slice(h).join(" "), fixes)];
}

// 把字排成字幕：一條最多 7 個字或 42 個字元，句子結束一定換條
export function cues(words, maxWords = 7, maxChars = 42) {
  const out = [];
  let cur = null;
  for (const w of words) {
    const text = w.text || "…";
    const fits = cur && cur.sentence === w.sentence && cur.words.length < maxWords && (cur.text + " " + text).length <= maxChars;
    if (fits) { cur.words.push(w); cur.text += " " + text; cur.end = w.end; }
    else { cur = { sentence: w.sentence, words: [w], text, start: w.start, end: w.end }; out.push(cur); }
  }
  return out.map(({ text, start, end }) => ({ text, start, end }));
}

const stamp = (s, sep) => {
  const ms = Math.max(0, Math.round(s * 1000));
  const p = (n, k = 2) => String(n).padStart(k, "0");
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}${sep}${p(ms % 1000, 3)}`;
};
export const srt = (list) => list.map((c, i) => `${i + 1}\n${stamp(c.start, ",")} --> ${stamp(c.end, ",")}\n${c.text}\n`).join("\n");
export const vtt = (list) => "WEBVTT\n\n" + list.map((c) => `${stamp(c.start, ".")} --> ${stamp(c.end, ".")}\n${c.text}\n`).join("\n");

export function wav(audio, rate = RATE) {
  const view = new DataView(new ArrayBuffer(44 + 2 * audio.length));
  const put = (at, s) => [...s].forEach((ch, i) => view.setUint8(at + i, ch.charCodeAt(0)));
  put(0, "RIFF"); view.setUint32(4, 36 + 2 * audio.length, true); put(8, "WAVEfmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true);
  view.setUint32(28, 2 * rate, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  put(36, "data"); view.setUint32(40, 2 * audio.length, true);
  for (let i = 0; i < audio.length; i++) view.setInt16(44 + 2 * i, Math.round(Math.max(-1, Math.min(1, audio[i])) * 32767), true);
  return view.buffer;
}
