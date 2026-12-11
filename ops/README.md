# 流程架構（給人看的說明）

## 一次出刊怎麼跑

1. Orca 的排程（Nova 負責）在週一到週五 08:30（台北）在主人的 Mac 上啟動一個 Claude session（跟開源探索誌 07:23 的雲端排程錯開）。結果回報到 Nova 的聊天。
2. session 在這個 repo 裡讀 `CLAUDE.md`（營運手冊），用 `ai-episode` skill（`.claude/skills/ai-episode/SKILL.md`）一步一步做。
3. 能寫死的步驟都交給 `ops/bin/ai.py`：
   - `preflight`：環境、推送權限、資料格式、流程工具（repo 的 `.venv` 與 `ops/node_modules`）、Colima 沙盒（沒跑就 `colima start`，並驗證 VM 只掛載沙盒資料夾）
   - `sandbox up / run / pull / path`：在 Colima 容器裡跑第三方程式，結果安全地帶回本集資料夾
   - `plan`：解析 `feedback.md`，算出這集的編號、格式、主鏡頭、領域順序
   - `radar`：AI 雷達（GitHub AI 新專案、HN、Hugging Face 模型／Spaces／論文、AI 實驗室官方消息）
   - `new`：建立本集骨架
   - `check`：結構、連結、大小、HTML、JS 語法、資料格式、沙盒紀錄、閉源素材標示、金鑰與符號連結
   - `qa`：真實 Chromium 的桌機／手機／深色截圖、錯誤、溢出、互動測試、無障礙、縮圖、死控制項探索
   - `live`：發布後等 Pages 部署完成，到**線上網址**重跑截圖、互動測試與探索；之後 agent 必須親手玩過並用 `live --played` 記錄，gate 才會放行
   - `register`、`build`：寫入資料、產生 RSS 與總覽
   - `finish`、`publish`：寫執行紀錄、推送（失敗推到 wip 分支）
   - `abort`：記錄失敗
   - `gate`：判斷是否完成
4. 發布前有兩位獨立審查員（`.claude/agents/ai-reviewer.md` 查事實、`ai-design-reviewer.md` 看設計），依 `ops/rubric.md` 評分，不過就修。
5. `.claude/settings.json` 的 hooks：
   - session 一開始自動印出目前狀態
   - 每個 Bash 指令先過 `sandbox_guard.py`：在主機上直接裝套件、clone、建置、跑 docker 會被擋
   - 本集還沒發布（或記錄失敗）前，擋住 session 結束（最多擋 4 次）
6. 每次學到的事寫進 `ops/LESSONS.md`，下次開工先讀。

## 沙盒的界線（主人 2026-12-11 指定）

| 在哪裡跑 | 什麼 |
|---|---|
| Colima 容器（profile `ai-explorer`，映像 `ops/sandbox/Dockerfile`） | 主角的 clone、npm／pip／uv 安裝、npx、建置、模型權重下載、會 import 第三方套件的 lab 腳本 |
| 主機（主人的 Mac） | `ai.py`（Python 標準函式庫）、git 推送、版本鎖定的流程工具：`.venv`（Playwright＋Chromium、jsonschema、Pillow）與 `ops/node_modules`（axe-core、html-validate、impeccable，`npm ci --ignore-scripts`）。qa／live 用 Chromium 打開頁面 |

- VM 只掛載 `/Users/Shared/ai-explorer-sandbox`（不在家目錄裡）；容器只掛載這次 run 的子資料夾，不掛 repo、不帶環境變數或憑證、不轉送 SSH agent、不掛 docker socket，`--cap-drop ALL`、記憶體 5 GB、4 核。
- 容器寫出的檔案只能用 `ai.py sandbox pull` 帶回本集資料夾：拒絕符號連結與特殊檔案、拒絕寫到本集資料夾以外。`check` 也會擋本集資料夾裡的符號連結與看起來像金鑰的字串。
- 主人預設的 Colima profile（`default`，會掛載整個家目錄）不使用、不修改。

## 防呆設計

| 可能出錯的地方 | 怎麼防 |
|---|---|
| 忘了某個步驟、提早說「做完了」 | `.run/current.json` 進度檔＋`gate`＋Stop hook |
| 第三方程式在主機上跑、碰到主人的憑證 | Colima 沙盒＋`sandbox_guard.py` hook＋`check` 要求 `lab/sandbox.log` |
| 閉源產品的結果講不清楚從哪來 | `meta.demoSource` 必填，標示要在 Demo 旁邊（`check` 擋） |
| 選題邏輯算錯、重複介紹 | `plan` 用程式算；`check` 擋重複主角 |
| 資料檔被改壞 | 只透過 `register` 寫入，寫入前驗證 schema；狀態從各集資料推導，可重複執行 |
| 拿到舊資料 | 查詢帶日期範圍或 `?v=`；候選一律驗證最近 commit 或公告日期 |
| 頁面壞掉、手機破版、Demo 不能動 | `check`＋`qa`（真實瀏覽器）＋互動測試＋人眼看截圖 |
| 本機正常、線上壞掉；看起來能用其實沒反應 | `live`：線上網址重測＋自動探索＋agent 親手實玩（gate 強制） |
| 事實錯誤、自我感覺良好 | 兩位獨立審查員＋評分門檻 |
| 主人同時改 feedback.md 造成推送衝突 | `publish` 自動 rebase 與重試 |
| 推送失敗、做到一半 | 半成品推到 `wip/` 分支；`runs.json` 記錄失敗，首頁看得到 |
| 同一天被觸發兩次 | `plan` 偵測到今天已出刊就停 |

## 手動操作

想自己加一集：在 Claude Code 裡打開這個 repo，說「出一集」。
想看流程工具：`python3 ops/bin/ai.py --help`。
