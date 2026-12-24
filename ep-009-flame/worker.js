/* 背景工作：encode（FLAME／原版 LAME）、score（作者的量尺）、denoise（DPDFNet）。音訊都留在這台裝置上。 */
importScripts('engine.js?v=1');
const mods = {}, base = new URL('.', self.location.href).href;

async function encoder(v) {
  if (!mods[v]) {
    importScripts(`${v}.js?v=1`);
    mods[v] = self[`create_${v}`]({ locateFile: f => base + f });
  }
  return mods[v];
}

async function encode({ v, ch, sr, kbps }, progress) {
  const M = await encoder(v), N = ch[0].length, B = 1152 * 40, cap = B * 2 + 7200, parts = [];
  if (M._enc_open(sr, ch.length, kbps, 0) < 0) throw new Error('編碼器不接受這個設定');
  const l = M._malloc(B * 4), r = M._malloc(B * 4), o = M._malloc(cap);
  try {
    const take = k => { if (k < 0) throw new Error('編碼失敗（' + k + '）'); parts.push(M.HEAPU8.slice(o, o + k)); };
    for (let i = 0; i < N; i += B) {
      M.HEAPF32.set(ch[0].subarray(i, i + B), l / 4);
      M.HEAPF32.set((ch[1] || ch[0]).subarray(i, i + B), r / 4);
      take(M._enc_chunk(l, r, Math.min(B, N - i), o, cap));
      if (progress) progress(i / N);
    }
    take(M._enc_flush(o, cap));
  } finally { M._enc_close(); M._free(l); M._free(r); M._free(o); }
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  parts.reduce((p, a) => (out.set(a, p), p + a.length), 0);
  return out;
}

let sess = null;
async function denoise({ x, model, init }, progress) {
  if (!sess) {
    importScripts('../vendor/onnxruntime-web-1.31.1/ort.wasm.min.js');
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmPaths = new URL('../vendor/onnxruntime-web-1.31.1/', base).href;
    sess = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
  }
  let state = new ort.Tensor('float32', Float32Array.from(init), [init.length]);
  return Engine.denoise(x, async spec => {
    const r = await sess.run({ spec: new ort.Tensor('float32', spec.slice(), [1, 1, 481, 2]), state_in: state });
    state = r.state_out;
    return r.spec_e.data;
  }, progress);
}

self.onmessage = async ({ data: { id, op, arg } }) => {
  const progress = p => self.postMessage({ id, progress: p });
  try {
    let out;
    if (op === 'encode') out = await encode(arg, progress);
    else if (op === 'score') out = Engine.alignScore(arg.ref, arg.deg, arg.sr);
    else if (op === 'denoise') out = await denoise(arg, progress);
    self.postMessage({ id, out });
  } catch (e) { self.postMessage({ id, error: String(e && e.message || e) }); }
};
