# 原型調查：JSON 收件檢查台（2026-12-29）

主題：Claude 5.6 的結構化輸出多了一種停止原因 `schema_enforcement_failed`。官方 12 月 21 日的更新紀錄說「少數情況」下回覆會不符 schema，請大家在程式裡處理。

## 來源（都打開讀過）

| # | 類型 | 來源 | 日期 | 說明了什麼 |
|---|---|---|---|---|
| E1 | 論壇 | https://news.ycombinator.com/item?id=51025843 | 2026-12-23 | 有客戶在用 Claude API 的人說：如果要自己檢查 JSON，不如看看別家 |
| E2 | 論壇 | https://news.ycombinator.com/item?id=51026738 | 2026-12-23 | 要驗，但問題是：一直重送嗎？多久發生一次？成本變幾倍？ |
| E3 | 論壇 | https://news.ycombinator.com/item?id=51023967 | 2026-12-23 | 資料塞不進 schema 時，寧可收到錯誤，也不要亂填的答案 |
| E4 | issue | https://github.com/strands-agents/harness-sdk/issues/7440 | 2026-12-21 | agent 框架沒處理新的停止原因；要丟掉、限次重送、講清楚原因（內文註明由 AI agent 起草、沒有真的呼叫模型） |
| E5 | issue | https://github.com/mlauf-labs/SAIDEX/pull/117 | 2026-12-27 | 修正提案（2026-12-29 尚未合併）：0.8.0 版會用 json-repair 把切斷的 JSON 補完，`{"name": "Alice Sm` 就這樣變成成功結果 |
| E6 | issue | https://github.com/camel-ai/camel/pull/4662 | 2026-12-23 | 修正提案（2026-12-29 尚未合併）：失敗的回覆仍被存進記憶、工具照樣執行 |
| E7 | 競品 | https://python.useinstructor.com/concepts/retrying/ | 2026-12-29 讀 | Instructor（MIT）：驗證失敗就自動重問；要改寫程式，只有 Python 等語言的套件 |
| E8 | 競品 | https://www.jsonschemavalidator.net/ | 2026-12-29 讀 | 線上檢查器：一次貼一份 JSON，不看停止原因、沒有整批 |
| E9 | 競品 | https://apify.com/broomwagon/llm-output-guard | 2026-12-29 讀 | 代管的檢查服務，整批、按平台用量收費；頁面顯示累計 2 個使用者 |
| E10 | 文章 | https://www.notebookcheck.net/Anthropic-announces-Claude-5-6-kills-guaranteed-JSON-outputs-and-bills-you-when-it-fails.1485918.0.html | 2026-12-22 | 帶起討論的報導：保證沒了、失敗照收費、SDK 不會自動重送 |

E1–E3 來自同一串 HN 討論（605 分、190 則留言，2026-12-29 查：https://news.ycombinator.com/item?id=51022703 ）。

### 同一串裡，留言推薦的現成做法（如實列出）
- 自己在用戶端驗證，限制重試次數；把驗證錯誤送回去請它改。
- 用 pydantic、Codable 這類型別檢查；或再加一個小模型專門修。
- 換成 OpenAI，或自己跑模型、用 llama.cpp 這類工具鎖格式。也有人說 OpenAI 大量跑時一樣會出錯。
- 不用結構化輸出，改用工具呼叫或 agent 迴圈。
- 反方：有人認為鎖格式會把模型逼進錯的答案，收到壞 JSON 反而能擋下來。

## 需求
1. **接資料的開發者**：收到一整批，想馬上知道哪些能用、哪些重送、哪些要人看（E1、E2、E4、E9）。
2. **怕錯資料混進資料庫的人**：寧可擋下，也不要補成看起來對的假資料（E3、E5、E6）。
3. **準備換到 5.6 的人**：想先知道自己的 schema 會不會被退、哪些欄位容易被編（E2、E10）。

## 三個構想

| 構想 | 給誰做什麼 | 來源 | 需求 | 做得出 | 想玩 |
|---|---|---|---|---|---|
| **JSON 收件檢查台（選這個）** | 把 AI 回的 JSON 接進程式的人：整批分三堆再用 | E1 E2 E4 E5 E8 | 5 | 5 | 4 |
| 失敗帳單計算機 | 估算失敗重送會多花多少錢 | E2 E10 | 3 | 5 | 2 |
| 工具呼叫重播器 | 重播一段 agent 紀錄，找出不該執行的工具 | E4 E6 | 4 | 2 | 4 |

選第一個：E2 問要不要一直重送、成本變幾倍，E4 要求丟掉失敗回覆並限次重送，E5 指出斷掉的 JSON 會被補成假資料，這三件都能在瀏覽器裡處理。這不代表它是討論串裡最多人談的事：190 則留言裡，更多是在爭論該不該鎖格式。需求 3 做成第二個分頁「送出前」。帳單計算機沒有公開的失敗率可用，算了也是猜；只保留「這批沒用上的花了多少」。

## 原型不做
自動重送（要金鑰）、工具呼叫的檢查、判斷內容對不對、存檔與帳號。
