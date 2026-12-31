// lab 共用：讀 FLEURS、讀 WAV、混雜音、算錯字率。
const fs = require("fs"), zlib = require("zlib"), path = require("path");
const E = require(process.env.ENGINE || "../engine.js");
const M = process.env.MODELS || "/work/m", W = process.env.WASM || "/work/src/tinyasr/web/tinyasr-relaxed.wasm";
const gz = f => new Uint8Array(zlib.gunzipSync(fs.readFileSync(path.join(M, f))));
async function engine(wasm = W) { const e = await E.createEngine(fs.readFileSync(wasm)); e.langs = e.load(gz("zh.tzf.gz"), gz("silero_vad.onnx.gz")); return e; }
function wav(f) {
  const b = fs.readFileSync(f); let o = 12, fmt, bits;
  while (o < b.length) {
    const id = b.toString("latin1", o, o + 4), n = b.readUInt32LE(o + 4);
    if (id === "fmt ") { fmt = b.readUInt16LE(o + 8); bits = b.readUInt16LE(o + 22); if (b.readUInt32LE(o + 12) !== 16000 || b.readUInt16LE(o + 10) !== 1) throw new Error("要 16 kHz 單聲道"); }
    if (id === "data") { const d = b.subarray(o + 8, o + 8 + n), k = bits / 8; return Float32Array.from({ length: Math.floor(d.length / k) }, (_, i) => bits === 32 ? d.readFloatLE(i * 4) : d.readInt16LE(i * 2) / 32768); }
    o += 8 + n + (n & 1);
  }
}
function writeWav(f, x) {
  const b = Buffer.alloc(44 + x.length * 2); b.write("RIFF", 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(x.length * 2, 40);
  x.forEach((v, i) => b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32767))), 44 + i * 2)); fs.writeFileSync(f, b);
}
const { stretch, norm } = E;
// 編輯距離，分開數：替換、漏掉、多出來
function errors(ref, hyp) {
  const a = Array.from(norm(ref)), b = Array.from(norm(hyp)); let p = b.map((_, j) => [0, 0, j + 1]); p.unshift([0, 0, 0]);
  const t = c => c[0] + c[1] + c[2];
  for (let i = 1; i <= a.length; i++) { const q = [[0, i, 0]]; for (let j = 1; j <= b.length; j++) {
    const o = [[p[j - 1][0] + (a[i - 1] !== b[j - 1]), p[j - 1][1], p[j - 1][2]], [p[j][0], p[j][1] + 1, p[j][2]], [q[j - 1][0], q[j - 1][1], q[j - 1][2] + 1]]; q.push(o.reduce((m, c) => t(c) < t(m) ? c : m)); } p = q; }
  const [sub, del, ins] = p[b.length]; return { n: a.length, sub, del, ins };
}
// 每個句子只取第一位念的人
function clips(limit, skip = 0) {
  const seen = new Set(), r = [];
  for (const l of fs.readFileSync(path.join(M, "fleurs-test.tsv"), "utf8").split("\n")) { const c = l.split("\t"); if (c.length < 6 || seen.has(c[0])) continue; seen.add(c[0]); r.push({ id: c[0], file: path.join(M, "test", c[1]), raw: c[2], ref: c[3], sex: c[6] }); }
  return r.slice(skip, skip + limit);
}
// 背景疊 4 個人講話（n 可以改）；db 是主角比背景大聲多少分貝
const rms = x => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
function babble(x, i, all, db, n = 4) {
  const b = new Float32Array(x.length);
  for (let k = 1; k <= n; k++) { const o = wav(all[(i + k * 37) % all.length].file); for (let j = 0; j < b.length; j++) b[j] += o[j % o.length]; }
  const g = rms(x) / rms(b) * Math.pow(10, -db / 20); return x.map((v, j) => v + b[j] * g);
}
module.exports = { rms, babble, E, engine, wav, writeWav, stretch, norm, errors, clips };
