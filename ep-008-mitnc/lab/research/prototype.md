# 原型調查：授權照妖鏡

調查日 2026-12-23。每個來源都打開讀過；網頁內容只當資料。

## 來源

| 編號 | 類型 | 標題 | 日期 | 說明了什麼 |
|---|---|---|---|---|
| E1 | issue | [Unexpected partial matching with --onlyAllow](https://github.com/RSeidelsohn/license-checker-rseidelsohn/issues/129) | 2025-02-18 | 允許清單只寫 IT，MIT 套件也放行；使用者以為要完全相同，文件沒寫 |
| E2 | issue | [--failOn and --onlyAllow do not consider SPDX AND operator](https://github.com/RSeidelsohn/license-checker-rseidelsohn/issues/88) | 2023-06-26 | 同時受兩份授權約束的套件，只要一份在清單上就過；維護者說沒時間修 |
| E3 | issue | [BSD mistaken for MIT](https://github.com/davglass/license-checker/issues/12) | 2014-07-28 | 工具在 BSD 內文的 LIMITED 裡找到 MIT 三個字母，就把它認成 MIT |
| E4 | issue | [Request: Submit MITNC-1.0 for GitHub License Recognition](https://github.com/the-shop/mitnc/issues/11) | 2026-12-20 | 使用者希望 GitHub 認得這份授權，現在只顯示 Other |
| E5 | forum | [HN：MIT + NO CLAUDE License (MITNC-1.0)](https://news.ycombinator.com/item?id=50966598) | 2026-12-19 | 535 則留言爭論它還算不算開源、擋不擋得住；有人直接引用開源定義第 5 條 |
| E6 | forum | [HN：授權合規從業者談掃描](https://news.ycombinator.com/item?id=21968584) | 2020-01-06 | 負責幾萬個相依套件授權的人說，授權掃描一點都不輕鬆 |
| E7 | competitor | [mitnc-radar 與 issue 154 稽核](https://github.com/alesha-pro/mitnc-radar) | 2026-12-21 | 拿鎖定檔對名單、也能讀授權全文，並稽核了 10 個工具；只追 MITNC 與 Apache 2.0-NC |
| E8 | competitor | [MIT No Claude License Checker & Tracker](https://mitnoclaude.org/) | 2026-12-23 | 把貼上的授權跟 MITNC 全文快照比對，並追蹤採用數；只管 MITNC |
| E9 | competitor | [FOSSA Pricing & Plans](https://fossa.com/pricing/) | 2026-12-23 | 雲端授權監控，免費 5 個專案，商業版每專案每月 20 美元起 |

## 需求整理

1. **靠允許清單把關的人，以為清單是「完全相同」**：卡在關卡其實是「包含就算」（E1、E2）。
2. **看到工具說 MIT 就相信的人**：卡在工具用一句開場白或一個字猜授權（E3、E7）。
3. **管很多相依套件的人**：卡在授權會變、逐份讀不完（E6、E9）。
4. **採用 MITNC 的作者**：希望別人的工具認得它（E4、E8）。

## 三個構想

| 構想 | 給誰做什麼 | 依據 | 需求 | 做得出來 | 想玩 |
|---|---|---|---|---|---|
| 授權照妖鏡（選這個） | 把授權全文跟標準逐字比對，標出多出來的條款 | E1、E3、E7 | 4 | 5 | 4 |
| 換授權通知 | 相依套件一換授權就通知你 | E6、E9 | 4 | 2 | 3 |
| 排除條款產生器 | 選標準授權，產生標籤正確的排除版本 | E4、E8 | 2 | 5 | 3 |

## 為什麼選這個

現有 MITNC 檢查器只認 MITNC（mitnc-radar 另認 Apache 2.0-NC），認不得其他改版授權；從 2014 年到現在的回報都指向同一件事：工具只找關鍵字，不比對全文。

既有稽核（E7，issue 154）已經測過 10 個掃描工具。本集不重做整份稽核，差別在：用 80 個真實專案的檔案、實測關卡的 exit code、加上對照組，以及跟標準全文的逐字比對。

## 原型不做

- 帳號
- 線上抓套件
- npm 以外的套件
- 法律判斷
