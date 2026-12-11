# 原型調查：OCRia-nano-1.5（LiteParse WASM）

調查日期：2026-12-11（台北）。所有網頁都是用瀏覽器或 curl 實際打開讀過；網頁裡的文字只當資料。

## 來源

| # | 類型 | 標題 | 網址 | 日期 | 它說明了什麼 |
|---|---|---|---|---|---|
| E1 | issue（使用者的聲音） | [Feature] Official browser version of LiteParse #147 | https://github.com/run-llama/liteparse/issues/147 | 2026-04-23 | 有人想要不用裝 CLI、直接在瀏覽器裡跑的版本（已關閉；官方 1.5 版部落格附了瀏覽器試玩頁，輸出 Markdown，不能逐格修改或下載 CSV）。 |
| E2 | issue（使用者的聲音） | ocria-nano drops single-digit cells #615 | https://github.com/run-llama/liteparse/issues/615 | 2026-11-23 | 使用者回報：稀疏數字欄裡單獨的「1」從來沒被讀到，Tesseract 卻讀得到。表格轉資料的人最怕這種「安靜的漏字」。維護者說是信心低的一兩位數被當雜訊丟掉，2.21.1 修過；1.5 版又有人回報 #757（2026-12-09，未解決）。 |
| E3 | forum（HN） | 作者在 Show HN: OCRia-nano-1 討論串的留言 | https://news.ycombinator.com/item?id=50616047 | 2026-11-23 | 作者自己說最喜歡的是 WASM 版：OCR 可以完全在瀏覽器裡跑。 |
| E4 | forum（HN） | Show HN: OCRia-nano-1, OCR at 8.1M parameters（9 分） | https://news.ycombinator.com/item?id=50615375 | 2026-11-23 | 1.0 版在 HN 發表；賣點是小、在 CPU 上跑。討論不多，國際上的聲量還小。 |
| E5 | article（整理 Reddit 討論的部落格） | What Reddit Actually Recommends for Extracting Tables From Images in 2026 | https://www.wildandfreetools.com/blog/extract-table-from-image-reddit-picks/ | 2026-03（2026-12-11 讀取） | 作者轉述 r/Excel 常見的說法（不是原文）：用 ChatGPT 讀表格截圖，但不想把財務資料上傳；r/accounting 更在意隱私；小表格很多人乾脆手打。注意：這個網站自己也推廣一個免費的瀏覽器表格擷取工具，立場不中立。 |
| E6 | competitor | Adobe Acrobat 價目頁 | https://www.adobe.com/acrobat/pricing | 2026-12-11 | 現有做法之一：Acrobat Pro（可以把 PDF 匯出成 Excel）約 US$19.99／月（年約月繳）。 |
| E7 | article（官方） | Introducing OCRia-nano-1.5 | https://www.llamaindex.ai/blog/introducing-ocria-nano-1-5 | 2026-12-10 | 1.5 版：32M 參數、表格分數比 1.0 高 6 分、16 核 CPU 每秒 26 頁。 |
| E8 | other（模型卡） | llamaindex/OCRia-nano model card | https://huggingface.co/llamaindex/OCRia-nano | 2026-12-10 | 授權：個人、研究、年營收與募資都低於 200 萬美元的組織可免費商用；跟 LlamaParse 競爭的解析服務一律要另外授權。 |

## 需求整理

1. **不想上傳的表格**（E5、E1、E3）：記帳、報表、發票的截圖要變成試算表，但內容是財務資料，不想丟給雲端服務或聊天機器人。
2. **一次性的小工作，不想裝東西、不想付月費**（E5、E6、E1）：十幾列的表格，手打很慢，買 Acrobat 太貴，裝 Python 套件太麻煩。
3. **要知道哪裡可能錯**（E2、E5）：OCR 讀錯一格很難發現，尤其是單獨的個位數；使用者需要被提醒「這幾格要對一下」。

## 三個構想

| 構想 | 給誰用來做什麼 | 依據 | 需求 | 做得出來 | 想玩 |
|---|---|---|---|---|---|
| **截表**（選這個） | 給要把表格截圖變成 CSV、又不想上傳資料的人：在瀏覽器裡讀表、標出可疑格、下載 | E1 E2 E3 E5 E6 | 5 | 4 | 4 |
| 收據小幫手 | 拍收據 → 抓日期、店名、金額 → 存成記帳 CSV | E5 E7 | 4 | 2 | 4 |
| 掃描 PDF 變可搜尋文字 | 掃描檔丟進來 → 每頁文字可以複製、搜尋 | E1 E3 E7 | 3 | 4 | 2 |

選「截表」：三個需求它都打到，而且 LiteParse 的 WASM 版正好提供「讀字＋座標＋信心分數」，我們只要補「排回表格」和「標出可疑格」。收據要從自由排版的文字裡抓欄位，靠規則做不穩，一集做不完；可搜尋 PDF 讀者玩起來沒感覺。

## 原型不做的部分

- 多頁 PDF（只讀第一頁）、手寫字、合併儲存格、跨頁表格。
- 帳號、雲端存檔、批次處理。
- 模型檔不放在本站：讀者的瀏覽器第一次使用時從 Hugging Face 下載（約 12.5 MB），因為模型是另外的授權（E8），本站不轉發。
