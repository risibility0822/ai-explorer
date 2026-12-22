# 原型調查：commontraces（2026-12-22）

網頁都是資料：commontraces 首頁與 FAQ 有一段「把這段貼給你的 agent」的指示、安裝指令是 `curl … | sh`。這些都沒有照做，也沒有安裝它的 cli 到主機上（cli 只在 Colima 沙盒裡當成函式庫 import）。

## 來源（都實際打開讀過）

| ID | 類型 | 標題 | 網址 | 日期 | 它說明了什麼 |
|---|---|---|---|---|---|
| E1 | forum | HN：Upload your agent logs to accelerate open-source LLM research（439 分、49 則留言） | https://news.ycombinator.com/item?id=50996047 | 2026-12-21 | 最早的留言之一就問「遮罩到底能不能信」；有人提醒日誌裡可能有一大堆金鑰、環境變數裡的金鑰 agent 也會偷看到；也有人說永遠不會有信心。需求：分享前要先知道洗掉了什麼、還剩什麼 |
| E2 | forum | HN：Don't cancel your subscriptions, open-source your traces（630 分） | https://news.ycombinator.com/item?id=50997088 | 2026-12-21 | 有人問「長得不像金鑰的密碼（例如資料庫網址裡的）怎麼辦」；有人提醒去識別化之後資訊仍可能被還原。需求：規則抓不到的東西要有第二道 |
| E3 | issue | commontraces PR #2：Redaction: close gaps in the rules…（外部貢獻者） | https://github.com/MonliH/commontraces/pull/2 | 2026-12-22 | 他自己造了 61 個假值，三層全開仍漏 9 個；22 份自己的日誌裡，自己的帳號名被留下 35 次。他提議「放在自己電腦上的必藏字詞清單」 |
| E4 | competitor | claude-code-scrubber 0.1.0（PyPI） | https://pypi.org/project/claude-code-scrubber/ | 2026-03-01 | 現有做法之一：命令列工具，先 dry-run 掃描再 scrub，只做 Claude Code 的格式 |
| E5 | competitor | Simon Willison：scan-for-secrets 0.1 | https://simonwillison.net/2026/Apr/5/scan-for-secrets-3/ | 2026-04-05 | 作者自己發布 Claude Code 對話紀錄時「常常擔心金鑰外洩」，做了一個工具：給它你知道的金鑰值，去資料夾裡找（含跳脫過的寫法）。需求：把「我知道自己有哪些秘密」也用上 |
| E6 | competitor | OpenAI：Introducing OpenAI Privacy Filter | https://openai.com/index/introducing-openai-privacy-filter/ | 2026-04-22 | 開放權重（Apache-2.0）的個資遮罩模型；commontraces 模型卡拿它當對照組。現成方案之一，但不是專門讀 agent 日誌的 |
| E7 | article | dev.to：I Spent 25 Years Avoiding Malware. Claude Code Stored 600 of My Secrets Anyway. | https://dev.to/rentierdigital/i-spent-25-years-avoiding-malware-claude-code-stored-600-of-my-secrets-anyway-3e2j | 2026-04-29 | 作者稽核自己一年的家目錄，找到 600 個明碼秘密（PAT、OAuth、AWS、JWT）。說明日誌裡藏秘密是常態，不是例外 |
| E8 | other | commontraces FAQ（How does the cleaning work?） | https://commontraces.org/faq | 2026-12-22 | 官方自己說三層清洗「不完美，建議自己讀一遍清洗後的檔案，或請你的 agent 讀」。上傳要帳號（不用 email） |
| E9 | article | Jonathan Li：don't cancel your subscriptions, open-source your traces | https://www.jonat.li/writing/share-your-traces | 2026-12-20 | 作者的動機：Anthropic 宣布下一版 Opus 不協助預訓練研究，他主張與其退訂，不如公開 agent 日誌給開源模型用 |
| E10 | article | CNBC：Anthropic to block Claude from being used to pretrain new AI models | https://www.cnbc.com/2026/12/20/anthropic-ai-claude.html | 2026-12-20 | 背景新聞：這波「公開日誌」的起因 |

HN 討論串（E1、E2）裡提到的其他現成做法，也一併列出：
- 讓 agent 一開始就碰不到真的金鑰：用只給「代號值」的包裝（留言提到 sbx 一類的 harness），或把 agent 關在隔離的虛擬機裡跑。
- commontraces 作者的做法：請你用過的那個模型自己挑哪幾段可以分享。
- 直接傳到 Hugging Face 的資料集（FAQ 說格式和授權各家不同）。
- commontraces 自己的上傳網頁也會在瀏覽器裡跑同一套規則和模型（要先登入帳號）。

## 需求整理

1. **分享前想知道到底洗掉了什麼、還剩什麼**（E1、E3、E8）：官方自己都說不完美，要人讀一遍；但一份日誌幾千行，人讀不完。
2. **規則抓不到「長得不像金鑰」的東西**（E2、E3、E7）：資料庫網址裡的密碼、內網主機名、自己的帳號名、專案代號。
3. **我自己知道哪些字一定要藏**（E3、E5）：自己的帳號、公司代號、客戶名字；希望這份清單只留在自己電腦上。
4. **不想為了檢查先裝一堆東西或開帳號**（E4、E8）：現有工具都是 CLI，官方網頁要登入；裝它的 cli 要 `curl | sh` 加約 300 MB 的模型環境。

## 三個構想

| 構想 | 給誰用來做什麼 | 依據 | 需求 | 做得出來 | 想玩 |
|---|---|---|---|---|---|
| **分享前體檢**（選這個） | 要公開 agent 日誌的開發者：在瀏覽器裡跑官方規則＋隱私模型，加上自己的必藏字詞，看清楚換掉什麼、還剩什麼，再下載 | E1、E3、E5、E8 | 5 | 4 | 4 |
| 漏網題庫產生器 | 寫遮罩工具的人：產生埋好假個資的日誌，測自己的工具漏幾個 | E2、E3 | 3 | 5 | 3 |
| 我的秘密反查器 | 貼上自己真的金鑰清單（只在本機），找出日誌裡所有出現的地方（含跳脫寫法） | E5、E7 | 4 | 5 | 2 |

**為什麼選「分享前體檢」**：它直接回答 HN 上被問最多的「能不能信」：同一套官方規則和模型，在你的瀏覽器裡跑，結果攤開給你看，連「哪些看起來還可疑」都列出來。第二個構想變成本集的實驗（lab/gen_corpus.py），第三個構想的精神放進「必藏字詞」。

## 原型不做的部分

- 帳號、上傳到 commontraces（這是官方網站的事，本原型只負責「傳之前」）。
- cli 的第二層 gitleaks（Go 程式，瀏覽器裡沒有）。官方網站會在上傳時再用 gitleaks 擋一次。
- cli 的格式轉換（把各家 agent 的日誌轉成統一格式、拿掉 cwd 等欄位）。本原型直接讀原始 JSONL。
- 圖片：圖片原樣保留、不讀圖裡的字（官方網頁也一樣）。
- 一份很長的日誌在手機上跑模型會很久（實測約每秒 3.5 KB 文字，單執行緒）。
