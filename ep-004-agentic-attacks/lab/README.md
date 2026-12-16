# 第 004 集實驗室：AI 攻擊 agent 日誌健檢

2026-12-16 在 Colima 沙盒（profile ai-explorer，映像 ai-explorer-box:2，容器 4 核、5 GB、無 GPU）裡執行。沙盒工作資料夾是 `/work`；上游 repo clone 在 `/work/src/aad`（ThreatDefence/agentic-attack-detections，commit `e442c326c34e39e79a8e9d7ac1d089be1b9694ac`，2026-12-15）。每次執行的指令與結束碼記在 `sandbox.log`。

本集的 `lab/`、`data/`、`samples/`、`engine.js` 會被複製到 `/work/` 底下同名位置再執行；輸出用 `ai.py sandbox pull` 帶回本集。

## 檔案

| 檔案 | 用途 |
|---|---|
| `requirements.txt` | 沙盒裡的套件版本：pySigma 2.5.0、PyYAML 6.0.5（只在沙盒裡用，沒有放進網頁） |
| `inventory.py` | 上游 repo 的統計：Sigma 規則依類別、指標依類型 → `out/inventory.json` |
| `compile_rules.py` | 用 pySigma 解析 62 條 `webserver` 類 Sigma 規則，條件樹存成 JSON → `../data/rules.json`；同時把指標 CSV 裡日誌看得到的三種（User-Agent、網址特徵、IPv4）存成 `../data/indicators.json` → 報告 `out/compile-report.json` |
| `make_sample.py` | 合成範例日誌 `../samples/sample-access.log`（nginx combined 格式、固定種子）：上游測試事件裡「該命中」的 179 筆、上游附的乾淨流量 12 筆、一般訪客 150 筆；IP 只用文件保留網段 → 每行來源 `out/sample-manifest.json` |
| `parity.py`＋`parity_node.js` | 對答案：上游 `tests/sigma/run_tests.py` 的 pySigma 比對程式 vs 網頁用的 `engine.js`（node），比官方測試事件、乾淨流量、範例日誌 → `out/parity.json` |
| `stats.py` | 頁面圖 1、圖 2 的數字：每種日誌格式能查幾條規則、哪些規則不看 User-Agent、涵蓋幾個框架 → `out/stats.json` |
| `indicator_fp.py`＋`indicator_fp_node.js` | 誤報測試：62 條規則與 558 筆指標跑過上游 12 筆乾淨流量，以及 49 個常見瀏覽器與工具的 User-Agent × 10 個常見路徑（490 行），比較修正前（子字串比對）與修正後（上游註明 exact 的整串比對、低信心與常見字降為「線索」）→ `out/indicator-fp.json` |
| `bench_large.py` | 壓力測試（主機 .venv 的 Playwright 打開本集頁面，不跑第三方程式）：產生約 50 MB、302,808 行的日誌丟進原型，量掃完時間與主執行緒最長卡頓 → `out/bench.json`（單次量測） |
| `qa_check.py` | `ai.py qa`／`ai.py live` 用的互動測試：載入範例、上傳自己的日誌、下載 CSV、nginx 封鎖片段、輸入法、沒命中、gzip 與亂碼的錯誤訊息 |
| `research/prototype.md` | 原型調查：9 個來源、需求、三個構想 |
| `review.json` | 內容與設計審查的紀錄 |
| `sandbox.log` | 每次 `ai.py sandbox run` 的紀錄 |

## 重跑

```bash
python3 ops/bin/ai.py sandbox run -- 'git clone --depth=50 https://github.com/ThreatDefence/agentic-attack-detections src/aad && git -C src/aad checkout e442c326c34e39e79a8e9d7ac1d089be1b9694ac'
W="$(python3 ops/bin/ai.py sandbox path)"; cp -R ep-004-agentic-attacks/lab ep-004-agentic-attacks/engine.js "$W/"; mkdir -p "$W/data" "$W/samples"; cp ep-004-agentic-attacks/data/*.json "$W/data/"; cp ep-004-agentic-attacks/samples/* "$W/samples/"
python3 ops/bin/ai.py sandbox run -- 'pip install -q -r lab/requirements.txt && python3 lab/inventory.py && python3 lab/compile_rules.py && python3 lab/make_sample.py'
python3 ops/bin/ai.py sandbox run -- 'pip install -q -r lab/requirements.txt && python3 lab/parity.py && python3 lab/stats.py'
python3 ops/bin/ai.py sandbox run -- 'python3 lab/indicator_fp.py'   # 需要 data/indicators.json、data/rules.json 與 engine.js 在沙盒工作資料夾
python3 ops/bin/ai.py sandbox run -- 'pip install -q -r lab/requirements.txt && cd src/aad && python3 tests/sigma/run_tests.py'   # 上游自己的測試：PASS（411 條規則、2,019 個事件）
python3 ops/bin/ai.py sandbox pull data/rules.json data/rules.json   # 其餘輸出同樣用 sandbox pull 帶回
```

## 結果摘要

- 上游 406 條 Sigma 規則：webserver 62、proxy 53（proxy 描述攻擊者自己機器往外連，不收）、其他是主機與雲端日誌。
- 62 條全部編譯成功，0 條需要 JS 不支援的正規表示式。
- 對答案（`out/parity.json`）：官方測試 320 個事件（196 個該命中），瀏覽器版、參考答案、預期三方 320／320 一致；乾淨流量 12 筆兩邊都 0 命中；範例日誌 341 行兩邊都標出同樣 179 行、183 個規則命中。
- 能查幾條（`out/stats.json`）：nginx 預設 combined 59／62、vhost_combined 61、Caddy JSON 61、common 24。
- 26 條規則完全不看 User-Agent、18 條只看 User-Agent、18 條兩者都看。
- 壓力測試（`bench_large.py`，單次量測）：50 MB（52,430,184 bytes）、302,808 行的日誌在瀏覽器裡 9.4 秒掃完，主執行緒最長卡 396 ms（第二輪修正後的引擎重量）。重跑：`.venv/bin/python ep-004-agentic-attacks/lab/bench_large.py`。
- 誤報測試（`out/indicator-fp.json`）：常見流量 490 行，修正前指標層把 175 行算成命中（187 個命中：/callback/、/api/updates、/beacon、Windows Chrome 143 的 UA、會中 Cyberduck 的 cyber）；修正後 0 個算數的命中、177 個降為線索。第二輪審查後再加 4 個保留網址（/api/beacon、/tasks?session_id=、/__mcp/health、/_access/login）× 49 個 UA＝196 行：舊邏輯 196 行全被標出，現在 0 行、257 個線索。規則同時改成：網址特徵只有 high 信心、而且不是常見字才算數，medium／low 都只算線索。62 條 Sigma 規則在這些常見流量上都是 0 命中。還能算數的 201 筆指標各用自己的值當請求，201／201 命中（另有 74 筆降為線索）。
- 第一、二輪審查後的修正（2026-12-16）：見 `review.json`。第二輪修正時沙盒容器的 DNS 一度失效，parity 用 `echo nameserver 1.1.1.1 > /etc/resolv.conf`（只在當次容器內）後重跑，結果不變。
- sandbox.log 裡的 `node lab/js_only_check.js` 是 DNS 失效時只跑 JS 端的臨時檢查（腳本沒有留下），之後已用完整的 parity.py 重跑取代。
- nginx 封鎖片段實測（2026-12-16，親手玩時用線上原型對自己的 Caddy 日誌產生的片段）：`out/nginx-snippet-test.conf` 是把片段包進最小設定的測試檔（另加暫存路徑，只為了讓 nginx 在容器裡跑得起來）。在沙盒用 Ubuntu 的 nginx 1.24.0（`apt-get download nginx` 後 `dpkg -x`，以 `user root; master_process off;` 執行）：`nginx -t` 通過；User-Agent `artex-audit/1.0` → 403、`ARTEX-AUDIT/1.0` → 403、`artex-audit/1x0` → 200（點有跳脫）、一般 Chrome → 200。指令見 sandbox.log 10:04–10:06。
