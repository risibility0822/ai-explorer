// 在沙盒（Node）裡用跟網頁一樣的 voiceover.js 合成 30 句測試稿：存 WAV、每個字的時間、哪些字是猜的、速度。
// 用法（沙盒 /work）：node lab/run.mjs   需要 /work/ep/voiceover.js、/work/ep/lib/
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { load, speakScript, guessedWords, wav, RATE } from "/work/ep/voiceover.js";
const set = JSON.parse(readFileSync("/work/ep/lab/script_set.json", "utf8"));
const t0 = performance.now();
const engine = await load(new Uint8Array(readFileSync("/work/ep/lib/tiny-voca-js.gguf")).buffer);
const loadMs = performance.now() - t0;
mkdirSync("/work/out/wav", { recursive: true });
const rows = [];
for (const voice of ["M2", "F2"]) {
  for (const item of set) {
    const t = performance.now();
    const r = await speakScript(engine, item.text, { voice, spoken: true });
    const ms = performance.now() - t;
    const name = `${item.id}-${voice}`;
    if (voice === "M2") writeFileSync(`/work/out/wav/${name}.wav`, Buffer.from(wav(r.audio)));
    rows.push({ id: item.id, kind: item.kind, voice, text: item.text, seconds: r.seconds, ms, rtf: r.seconds / (ms / 1000),
      aligned: r.sentences.every((s) => s.aligned), guessed: guessedWords(engine.phonemizer, item.text).map((g) => g.word),
      words: r.words.map((w) => ({ text: w.text, guessed: w.guessed, start: +w.start.toFixed(3), end: +w.end.toFixed(3) })) });
  }
}
const tot = rows.reduce((a, r) => [a[0] + r.seconds, a[1] + r.ms / 1000], [0, 0]);
const summary = { node: process.version, loadMs: Math.round(loadMs), sentences: rows.length, audioSeconds: +tot[0].toFixed(1),
  computeSeconds: +tot[1].toFixed(2), timesRealTime: +(tot[0] / tot[1]).toFixed(1), allAligned: rows.every((r) => r.aligned),
  date: new Date().toISOString() };
writeFileSync("/work/out/run.json", JSON.stringify({ summary, rows }, null, 1));
console.log(JSON.stringify(summary));
for (const r of rows.filter((r) => r.voice === "M2")) console.log(r.id, r.aligned ? "ok" : "MISALIGNED", r.rtf.toFixed(1) + "x", r.guessed.join(","));
