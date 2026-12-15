# ep-003 tiny-voca：lab

2026-12-15 在 Colima 沙盒（profile ai-explorer，容器 4 核、5 GB、無 GPU）裡執行。沙盒工作資料夾是 `/work`，本集資料夾複製到 `/work/ep/`。

| 檔案 | 用途 |
|---|---|
| `probe.mjs` | 第一次看 dizione（JS 版）的 `phonemize`／`analyse` 輸出：每個字的發音來源（dictionary／model…） |
| `script_set.json` | 30 句測試稿：日常 10、數字 6、人名品牌 12、一字多音 2 |
| `run.mjs` | 用跟網頁同一份 `../voiceover.js` 在 Node 26 合成 30 句（男女聲各一次）：速度、每個字的時間、哪些字是猜的、字數有沒有對上音素分組 → `out/run.json`，WAV 存在沙盒 `/work/out/wav/`（沒有帶回，約 7 MB） |
| `roundtrip.py` | faster-whisper small.en（int8、4 執行緒）把男聲的 30 段聽寫回來：猜的字／字典字聽回多少、我們的字幕時間跟 Whisper 的差距 → `out/roundtrip.json` |
| `dump_ids.mjs` | 存下 31 段的音素 id、重音和 JS 版的音素長度 → 沙盒 `/work/out/js_ids.json` |
| `parity.py` | 同一串音素給官方 `onnx/model.onnx`（onnxruntime 1.32.0）算，比音素長度 → `out/parity.json` |
| `requirements.txt` | 沙盒 venv 的套件版本 |
| `research/prototype.md` | 原型調查：8 個來源、需求、三個構想 |
| `qa_check.py` | 互動測試：載入範例、看紅字、改念法、生成、下載 WAV／SRT／VTT、自己的講稿、分享連結、非英文的錯誤訊息 |
| `sandbox.log` | 每次 `ai.py sandbox run` 的紀錄 |

## 重跑

```bash
python3 ops/bin/ai.py sandbox run -- 'git clone https://github.com/n4ze3m/tiny-voca src/tiny-voca && git -C src/tiny-voca checkout 8ecb8f2'
python3 ops/bin/ai.py sandbox run -- 'mkdir -p models/gguf models/onnx && curl -sL -o models/gguf/tiny-voca-js.gguf https://huggingface.co/n4ze3m/tiny-voca/resolve/main/gguf/tiny-voca-js.gguf && curl -sL -o models/onnx/model.onnx https://huggingface.co/n4ze3m/tiny-voca/resolve/main/onnx/model.onnx'
cp -R ep-003-tiny-voca "$(python3 ops/bin/ai.py sandbox path)/ep"
python3 ops/bin/ai.py sandbox run -- 'node ep/lab/run.mjs'
python3 ops/bin/ai.py sandbox run -- 'python3 -m venv venv && venv/bin/pip install -r ep/lab/requirements.txt "av==15.1.0" && venv/bin/python ep/lab/roundtrip.py'
python3 ops/bin/ai.py sandbox run -- 'node ep/lab/dump_ids.mjs && venv/bin/python ep/lab/parity.py'
```

實際的安裝順序（見 sandbox.log）：先 `pip install -q faster-whisper num2words onnxruntime numpy`（沒鎖版本，裝到的版本寫在 requirements.txt），跑 roundtrip.py 失敗後才補 `pip install av==15.1.0`。坑：faster-whisper 1.2.1 配 PyAV 16 會在 `av.open(metadata_errors=…)` 失敗。

回聽的比對：第一版只看「整句有沒有這個字」，同一句出現兩次的 lead 會互相頂替；審查後改成依順序對齊（difflib），字典字從 94% 變 92%、一字多音從 20/20 變 19/20，頁面用的是第二版。`run.mjs` 用 `spoken: true` 拿「念出來的字」（four dollars…），網頁的字幕則對回講稿原本的寫法（$4.99）。

`../lib/` 是 tiny-voca commit 8ecb8f2 的 `js/tiny-voca.js` 與 `js/dizione/`（原封不動，Apache-2.0，`../lib/LICENSE`；字典改自 CMUdict，授權 `../lib/LICENSE.cmudict` 取自 Hugging Face 的 phonemizer/），加上 Hugging Face 的 `gguf/tiny-voca-js.gguf`（SHA256 8436ad1c…6653）。
