# TinyASR 0.1.0（commit c2e03f2，2026-12-29）中文語音辨識

原封不動取自 https://github.com/dkaraush/tinyasr（`web/*.wasm`）與 https://huggingface.co/TelegramMessenger/TinyASR（`models/`），2026-12-31 下載，Apache-2.0（`LICENSE`）。

- `tinyasr.wasm`、`tinyasr-relaxed.wasm`：引擎（單執行緒；relaxed 版較快、結果相同）
- `zh.tzf.gz`：中文模型，語言代碼 `zh-Hans`、`zh-Hant`
- `silero_vad.onnx.gz`：判斷人聲，Silero VAD，MIT（`LICENSE-silero-vad.txt`）

用法見 `ep-014-tinyasr/engine.js`。
