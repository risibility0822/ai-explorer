# 原型調查：先遮再問

查詢日 2026-12-25。每個來源都實際打開讀過（HN 走 Algolia API、GitHub issue 走 GitHub API、其他抓網頁原文）。

## 來源

- **E1**（discussion，2026-06-18）[HN：Show HN: Local personal data redaction for any AI tools](https://news.ycombinator.com/item?id=48579589)
  - 留言者不只要遮，還想換成別的字送給 AI，回來時再換回去
- **E2**（issue，2026-11-24）[Reversible masking: restore original values in the LLM's response](https://github.com/newmean-ai/pii/issues/2)
  - 使用者說回信裡都是代號，兩個人名分不清，程式也換不回來
- **E3**（forum，2026-08-15）[HN 留言：把履歷貼給 AI 沒遮](https://news.ycombinator.com/item?id=49314415)
  - 知道該遮個資，但嫌麻煩就直接貼了，所以步驟一定要少
- **E4**（forum，2025-08-18）[HN 留言：先用本機模型遮過再上傳](https://news.ycombinator.com/item?id=44937992)
  - 不放心把交易紀錄交給 ChatGPT，得自己跑一個大模型先遮
- **E5**（competitor，2026-04-28）[Rescriber（Chrome 擴充功能）](https://chromewebstore.google.com/detail/oglddlncokahjddccgjnnpdlgdbijcbl)
  - 能遮也能換回來，但只支援 chatgpt.com，要先裝擴充功能
- **E6**（competitor，2025-10-23）[NICH: GPT Anonymizer（Chrome 擴充功能）](https://chromewebstore.google.com/detail/ifbpdfmdodneeepnhdiaoiocpljiaedj)
  - 免費、在本機跑；還原要選字按右鍵再貼一次，步驟多
- **E7**（article，2026-07-29）[79% of workers have entered sensitive info like logins into AI](https://zapier.com/blog/sharing-with-ai/)
  - 1,005 位美國大公司員工裡，36% 把客戶姓名、信箱或聯絡方式輸入過 AI
- **E8**（discussion，2026-10-07）[HN：Show HN: Smart Blur](https://news.ycombinator.com/item?id=49997240)
  - 規則找不到名字和地址，要 AI 才行；這個工具的模型要下載約 810 MB
- **E9**（other，2026-12-16）[Optional tolerant restore for placeholders a model changes](https://github.com/newmean-ai/pii/issues/20)
  - AI 可能把代號改寫一點點就換不回來，專案自己還沒量過多常發生（機器人整理的意見）

打不開、所以沒拿來當證據的：Firefox 的 Scrub 和 Velum Lite 頁面（擋自動讀取）。
注意：E9 是專案的機器人整理的意見，不算使用者原話；E5、E6、E8 是開發者自己的說明。

## 需求整理

1. **要遮，也要換得回來**（E1、E2、E5、E6）：只遮掉的話，AI 回信裡全是代號，還得自己一個個改。
2. **步驟要少**（E3、E6）：知道該遮的人也會嫌麻煩直接貼。
3. **不想先把原文交給另一家公司，也不想裝大東西**（E4、E8）：現在要嘛自己跑大模型，要嘛下載約 810 MB。
4. **代號被 AI 改寫就換不回來**（E9）：專案還沒量過多常發生，所以這集自己量。

## 三個構想

- ✅ **先遮再問**：貼上客戶訊息，遮成代號問 AI，回答再換回真名（依據 E1、E2、E3、E5、E9；需求 5、做得出來 5、想玩 4）
- **履歷去名機**：批次把求職者履歷去掉姓名與聯絡方式再評比（依據 E3、E7；需求 3、做得出來 3、想玩 3）
- **帳單洗白**：匯入交易 CSV，遮掉帳號人名再交給 AI 分析（依據 E4、E8；需求 3、做得出來 4、想玩 2）

**為什麼選「先遮再問」**：四個需求它一次碰到三個，而且整個流程能在瀏覽器裡走完。

## 不做的部分

直接接上 ChatGPT、讀 PDF 和圖片、常用名單、把代號對照存起來（存下來就等於把個資存下來）。
