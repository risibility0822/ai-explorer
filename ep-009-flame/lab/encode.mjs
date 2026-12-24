// 用頁面同一份 WASM 編碼器在 Node 裡編 MP3。
//   node encode.mjs <編碼器資料夾> jobs.json   jobs = [{v:'flame'|'stock', wav, kbps, ch:1|2, auto:0|1, out}]
// auto=1：不指定輸出取樣率，讓 LAME 自己決定（一般人直接下指令時的行為）；0：固定用原始取樣率（FLAME 作者評測的設定）。
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';

const [,, dir, jobsFile] = process.argv;
const require = createRequire(import.meta.url);
const mods = {};
const load = async v => (mods[v] ??= await require(path.resolve(dir, `${v}.js`))());

function readWav(file) {
  const b = fs.readFileSync(file), dv = new DataView(b.buffer, b.byteOffset, b.length);
  let p = 12, ch, sr;
  for (;;) {
    const id = b.toString('latin1', p, p + 4), n = dv.getUint32(p + 4, true);
    if (id === 'fmt ') { ch = dv.getUint16(p + 10, true); sr = dv.getUint32(p + 12, true); }
    if (id === 'data') {
      const len = Math.min(n, b.length - p - 8) / 2 / ch, L = new Float32Array(len), R = new Float32Array(len);
      for (let i = 0, q = p + 8; i < len; i++, q += 2 * ch) { L[i] = dv.getInt16(q, true) / 32768; R[i] = ch > 1 ? dv.getInt16(q + 2, true) / 32768 : L[i]; }
      return { sr, L, R };
    }
    p += 8 + n + (n & 1);
  }
}

const log = [];
for (const j of JSON.parse(fs.readFileSync(jobsFile))) {
  const M = await load(j.v), { sr, L, R } = readWav(j.wav), N = L.length, B = 1152 * 40, cap = B * 2 + 7200;
  if (j.ch === 1) for (let i = 0; i < N; i++) L[i] = (L[i] + R[i]) / 2;
  const t0 = performance.now(), parts = [];
  if (M._enc_open(sr, j.ch, j.kbps, j.auto ? 1 : 0) < 0) throw new Error('open failed: ' + JSON.stringify(j));
  const l = M._malloc(B * 4), r = M._malloc(B * 4), o = M._malloc(cap);
  const take = k => { if (k < 0) throw new Error('encode ' + k); parts.push(Buffer.from(M.HEAPU8.subarray(o, o + k))); };
  for (let i = 0; i < N; i += B) {
    M.HEAPF32.set(L.subarray(i, i + B), l / 4); M.HEAPF32.set(R.subarray(i, i + B), r / 4);
    take(M._enc_chunk(l, r, Math.min(B, N - i), o, cap));
  }
  take(M._enc_flush(o, cap)); M._enc_close(); M._free(l); M._free(r); M._free(o);
  const mp3 = Buffer.concat(parts);
  fs.writeFileSync(j.out, mp3);
  log.push({ ...j, bytes: mp3.length, sec: N / sr, ms: performance.now() - t0 });
}
fs.writeFileSync(jobsFile.replace('.json', '.done.json'), JSON.stringify(log));
console.log(`${log.length} files encoded`);
