# 第 007 集實驗室

這些是製作本集時在 Colima 沙盒（`ai.py sandbox run`）裡實際執行的腳本與原始輸出；每次執行的指令記在 `sandbox.log`（2026-12-22）。測試資料全是 `gen_corpus.py` 用固定亂數種子（20261222）產生的假資料：192 個「埋進去的個資」，沒有任何真人的紀錄。

## 版本

- commontraces：github.com/MonliH/commontraces，commit `d8ea94a5847146c818b7f94368c9d64060bb722f`（cli 0.4.7）
- 隱私模型：huggingface.co/jonathanli/commontraces-redactor，revision `b3b3e72a429c14e78947e14bd5f6d1314a08b7a6`（`model.small.onnx`，77,696,600 bytes）
- Python 套件：`requirements.txt`；瀏覽器分詞器打包：`build/package.json`（@huggingface/tokenizers 0.2.0、esbuild 0.25.12）；瀏覽器推論：repo 的 `vendor/onnxruntime-web-1.31.1/`

## 怎麼重跑

全部在沙盒裡跑（`python3 ops/bin/ai.py sandbox run -- '<指令>'`，工作資料夾是 `/work`）：

本集實際的做法（`sandbox.log` 前四筆）：

```bash
git clone --depth=50 https://github.com/MonliH/commontraces src/commontraces          # 當時 HEAD = d8ea94a5
GIT_LFS_SKIP_SMUDGE=1 git clone https://huggingface.co/jonathanli/commontraces-redactor src/redactor
cd src/redactor && for f in model.small.onnx tokenizer.json sentencepiece.bpe.model; do
  curl -sL -o $f https://huggingface.co/jonathanli/commontraces-redactor/resolve/cc2375359dcb08eac174f4cf2661fbf13150cff4/$f; done && cd /work
python3 -m venv --system-site-packages venv && . venv/bin/activate && pip install -r lab/requirements.txt   # Playwright 與 Chromium 是沙盒映像內建的
# cc23753 和 cli 固定的 b3b3e72 是同一個 model.small.onnx（sha256 166761e7…）
python lab/gen_corpus.py corpus                  # 13 份假的 Claude Code 日誌＋truth.json（192 個埋進去的值）
python lab/eval_python.py corpus out_py          # 官方規則／模型／兩者／CLI prep（含 gitleaks）四種設定的漏網數
cd lab/build && npm install && npx esbuild entry.js --bundle --minify --format=iife --outfile=tokenizers-0.2.0.bundle.js && cd ../..
python lab/parity.py site corpus out_py out_js   # 用 Chromium 跑本集的 engine.js，跟 Python 官方結果逐檔比對
```

`site/` 是本集頁面用到的檔案（engine.js、rules.json、分詞器 bundle、vendor 的 onnxruntime-web）複製一份；`parity.py` 會自己產生測試頁。

## 檔案

| 檔案 | 用途 |
|---|---|
| gen_corpus.py | 產生假日誌：12 份 × 15 類個資，加 1 份 12 個難題（網址密碼含 @、ec2 主機名、換行後的金鑰、中文地址…）；也放了 8 種「不該被換掉」的誘餌 |
| eval_python.py | import 官方的 `commontraces.py` 與模型的 `infer.py`，量四種設定各漏掉幾個；輸出 `out/results_python.json`（金鑰形狀的值已遮蔽） |
| parity.py | 在 Chromium 裡跑本集的 engine.js：規則逐檔比對、模型片段比對、瀏覽器版漏網數；輸出 `out/parity_browser.json` |
| out/results_python.json | 官方 Python 版的原始結果（完整外洩：rules 107、model 7、both 6、cli 13） |
| out/parity_browser.json | 瀏覽器版的原始結果（規則 13/13 份一致；模型片段 265/270；漏網 12 → 加 4 個必藏字詞 9 → 接受全部提示 1） |
| upstream/ | 改寫來源 `submit.orig.js` 原文與兩份 LICENSE（commontraces MIT、@huggingface/tokenizers） |
| build/ | 分詞器 bundle 的 entry.js 與鎖定版本 |
| research/prototype.md | 原型調查：需求證據、三個點子的評分 |
| requirements.txt | 沙盒 Python 套件版本 |
| qa_check.py | `ai.py qa`／`live` 用的互動測試 |
