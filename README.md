# AI 探索誌

每週一到週五早上（台北時間）自動出刊。每集由 Claude 挑一件全世界正在討論的 AI 新東西（新模型、新工具、新產品或新聞），在隔離的沙盒裡實際跑起來或跟公開範例對照，做一個能玩的原型，再寫成一頁介紹。姊妹刊：[開源探索誌](https://risibility0822.github.io/oss-explorer/)。

- **網站**：https://risibility0822.github.io/ai-explorer/
- **每一集**：`ep-NNN-<主題>/`，裡面有介紹頁 `index.html`、Demo 用到的檔案，以及 `lab/`（實驗腳本、benchmark、沙盒執行紀錄）
- **資料**：`data/episodes.json`（各集）、`data/ideas.json`（點子庫）、`data/state.json`（輪替狀態、候選池、許願處理狀態）
- **許願與回饋**：編輯 [`feedback.md`](feedback.md)
- **流程**：[`CLAUDE.md`](CLAUDE.md)（營運手冊）、[`ops/README.md`](ops/README.md)（給人看的說明）

<!-- EPISODES:START -->
| 集數 | 日期 | 主題 | 領域 |
|---|---|---|---|
| [001](ep-001-ocria-nano/) | 2026-12-11 | 截圖裡的表格，幾秒變成試算表，檔案不用上傳（LiteParse＋OCRia-nano-1.5） | 模型 |
| [002](ep-002-sprite-stacking/) | 2026-12-14 | 四張像素圖，在瀏覽器裡變成會轉的假 3D（sprite-stacking） | 寫程式的 AI |
| [003](ep-003-tiny-voca/) | 2026-12-15 | 貼一段英文講稿，瀏覽器幫你念、順便做好字幕（tiny-voca） | 語音・影像・影片 |
| [004](ep-004-agentic-attacks/) | 2026-12-16 | 把網站的存取日誌丟進瀏覽器，看 AI 攻擊 agent 有沒有來過（Agentic Attack Detections） | 評測與安全 |
| [005](ep-005-game-anything/) | 2026-12-17 | AI 店長看得越多，不一定考得越好：在瀏覽器裡自己養一個（Game-Anything） | Agent 與框架 |
| [006](ep-006-openset-llm/) | 2026-12-18 | 沒 GPU 跑 AI：Xeon、Zen 4 伺服器比原版快 3 倍多，ARM 只多 3–6%（openset-llm） | 推論與基礎設施 |
| [007](ep-007-commontraces/) | 2026-12-22 | 公開 AI 對話紀錄前先體檢：官方清洗工具留下 13/192 個假個資（commontraces） | 模型 |
| [008](ep-008-mitnc/) | 2026-12-23 | 不准 Anthropic 用的授權，檢查工具照樣放行（MITNC） | AI 新聞與政策 |
| [009](ep-009-flame/) | 2026-12-24 | 人聲 80 kbps 追平 128：AI 改寫的 MP3 壓縮程式（FLAME） | 語音・影像・影片 |
| [010](ep-010-newmean-pii/) | 2026-12-25 | 貼給 AI 前先塗黑名字：全名沒漏，綽號四句漏一句（newmean-pii） | 評測與安全 |
| [011](ep-011-webxtract/) | 2026-12-28 | 整頁餵給 AI，98% 是殼：99 KB 小模型剝出正文（webxtract） | 模型 |
| [012](ep-012-claude-json/) | 2026-12-29 | JSON 斷一截，硬補照樣過關：AI 回的資料要自己驗收（Claude 5.6） | AI 產品 |
| [013](ep-013-paywall-expert/) | 2026-12-30 | 每天偷看漲價測試，四場有一場喊錯（Paywall Expert） | Agent 與框架 |
| [014](ep-014-tinyasr/) | 2026-12-31 | 先看 5% 的字，抓到四成 AI 字幕錯字（TinyASR） | 語音・影像・影片 |
| [015](ep-015-judge-checker/) | 2027-01-01 | AI 評審給 93 分，人改只有 73 分（judge-checker） | 評測與安全 |
<!-- EPISODES:END -->
