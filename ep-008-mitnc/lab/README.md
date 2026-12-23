# 第 008 集實驗室

2026-12-23 在 Colima 沙盒（`ai.py sandbox run`，ARM Linux 容器、4 核、5 GB、無 GPU，Node 26.15.0、Python 3.12）裡實際執行。每次執行的指令記在 `sandbox.log`。

工具版本：license-checker 25.0.1、license-checker-rseidelsohn 5.0.1、licensecheck 1.3.0、ScanCode Toolkit 33.0.0、Trivy 0.77.0、Syft 1.58.0。

## 三組資料

- **對照組 10 個**（`make_fixtures.py`）：同一份 MITNC 配不同的 `package.json` 寫法，加上真 MIT、JSON 授權、GPL 對照。
- **真實組 80 個**：`sample_repos.py` 用 GitHub 程式碼搜尋 `"MITNC-1.0" "Excluded Party" filename:LICENSE`（回報 3,736 筆，取前 5 頁）找到 370 個根目錄就是 MITNC 的 repo，其中 80 個有 `package.json`；`make_real80.py` 只下載它們自己的 `package.json` 與授權檔。這不是隨機抽樣，而且測的是 repo 裡的檔案，不是 npm 上的版本（`out/npm_registry.json`：52 個是 private；用名稱與 repo 對得上 npm 的有 8 個，只有 1 個已用新授權發布）。README 沒有下載：`package.json` 沒寫授權的那 20 個，真實安裝時工具會先看 README。
- **誤報組 227 個**：安裝上面幾個 npm 工具時一起裝進來的真實套件。

## sandbox.log 裡的其他指令

`hunks.js`、`show.js` 是除錯用的小腳本（列出 227 個套件的字面差異、列出 MITNC 被標的句子），不是結果的來源。`node -e …` 與算 sha256 的那兩行是審查員重跑驗證時由 `ai.py` 自動記下的。

## 取樣在哪裡跑

搜尋、`sample_repos.py`、`npm_registry.py` 是主機上的 Python 標準函式庫腳本，只用 GitHub 與 npm 的公開唯讀 API 讀文字檔，沒有執行任何第三方程式，所以不在 `sandbox.log` 裡。

## 怎麼重跑（在沙盒的 /work 裡）

```bash
python3 lab/make_fixtures.py MITNC.txt spdx fx
python3 lab/make_real80.py lab/sample.json real
bash lab/gate.sh > out/gate.tsv            # 約 1 分鐘；只跑對照組：bash lab/gate.sh fixture
bash build/build.sh                        # 打包 license-checker 的兩支判斷程式
node lab/parity.js > out/parity.json       # 頁面引擎 vs 原版，加上 227 個套件的三級分級
node lab/attack_cases.js                   # 在真 MIT 上動手腳，看會不會漏掉
bash lab/clarify_test.sh                   # 匯出的 clarifications.json 真的擋得住嗎
```

ScanCode 在 ARM 上缺系統函式庫：從 Ubuntu 套件解出 libarchive、libmagic，用 `EXTRACTCODE_LIBARCHIVE_PATH`、`TYPECODE_LIBMAGIC_PATH`、`TYPECODE_LIBMAGIC_DB_PATH` 指過去。

## 檔案

| 檔案 | 用途 |
|---|---|
| out/search.json | GitHub 程式碼搜尋 5 頁的 repo 清單、total_count 與存檔時間 |
| sample_repos.py、out/sample.json | 370 個 repo 的授權檔與套件設定各寫什麼（讀 raw.githubusercontent.com） |
| npm_registry.py、out/npm_registry.json | 80 個專案在 npm 上有沒有發布、最新版的授權 |
| make_fixtures.py、make_real80.py | 產生要掃描的 node_modules |
| gate.sh、out/gate.tsv | 每個套件單獨過 `--onlyAllow 'MIT;ISC;Apache-2.0'`，欄位：組別、套件、工具、exit code、加 `--unknown` 的 exit code、加 `--unknown` 的標籤 |
| out/gate_fx.tsv | 對照組的關卡結果（含 GPL 對照與 LicenseRef 標籤） |
| out/real_lc.json、out/real_rs.json、out/real_index.json | 兩個 npm 工具對 80 個真實專案的標籤 |
| out/license-checker.json、rseidelsohn.json、scancode.json、trivy.json、syft.json | 五個工具對對照組的原始輸出 |
| parity.js、out/parity.json | 本頁引擎與原版 license-checker 逐一比對（317/317 相同），以及 227 個真實套件的分級（沒問題 179、留意 35、要看 13） |
| attack_cases.js、out/attack_cases.txt | 21 個動過或沒動手腳的 MIT、Apache-2.0，含兩種已知弱點，都符合預期 |
| clarify_test.sh、out/clarify_test.txt | 匯出檔讓 license-checker-rseidelsohn 從放行變成擋下 |
| build/ | 打包腳本、鎖定版本、license-checker 的 BSD 授權全文 |
| make_templates.py、make_examples.py | 產生 spdx-texts.js、examples.js |
| research/prototype.md | 原型調查 |
| qa_check.py | `ai.py qa`／`ai.py live` 用的互動測試 |
