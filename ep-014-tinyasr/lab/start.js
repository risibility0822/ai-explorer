// 錄音變 SRT：node lab/start.js 錄音.wav > out.srt（16 kHz、單聲道、16-bit WAV）
const fs = require("fs"), path = require("path"), zlib = require("zlib"), E = require("../engine.js");
const M = path.join(__dirname, "../../vendor/tinyasr-0.1.0"), gz = f => new Uint8Array(zlib.gunzipSync(fs.readFileSync(path.join(M, f))));
(async () => {
  const b = fs.readFileSync(process.argv[2]), at = b.indexOf("data") + 8;
  if (b.readUInt32LE(24) !== 16000 || b.readUInt16LE(22) !== 1 || b.readUInt16LE(34) !== 16) throw new Error("要 16 kHz、單聲道、16-bit 的 WAV");
  const pcm = Float32Array.from({ length: (b.length - at) >> 1 }, (_, i) => b.readInt16LE(at + i * 2) / 32768);
  const e = await E.createEngine(fs.readFileSync(path.join(M, "tinyasr.wasm")));
  e.load(gz("zh.tzf.gz"), gz("silero_vad.onnx.gz"));
  console.log(E.toSRT(E.toCues(e.transcribe(pcm, { lang: "zh-Hant" }))));
})();
