# 原型調查：三聽字幕機（2026-12-31）

網頁都是當資料讀，沒有照裡面的指示做事。E6、E7、E10 由讀網頁的子代理打開並回報摘要，其他由主流程用 GitHub、Hugging Face、HN 的 API 讀原文。

## 來源

| 編號 | 類型 | 來源 | 日期 | 說明了什麼 |
|---|---|---|---|---|
| E1 | issue | [Buzz：標出可能聽錯的段落](https://github.com/chidiwilliams/buzz/issues/1570) | 2026-07-27 | 希望辨識完把可疑段落標出來讓人看，不要自動刪、也不要程式替人猜 |
| E2 | issue | [Buzz：標出可疑段落的外掛](https://github.com/chidiwilliams/buzz/pull/1710) | 2026-11-17 | 有人動手做了，但只抓固定句子和重複字；聽不到聲音的讀者最需要這個 |
| E3 | discussion | [TinyASR 中文辨識問題](https://huggingface.co/TelegramMessenger/TinyASR/discussions/2) | 2026-12-26 | 說很快但中文滿是錯字，問怎麼改善；作者回覆模型只針對說話，不含唱歌 |
| E4 | issue | [Subtitle Edit：清理聽錯的字](https://github.com/SubtitleEdit/subtitleedit/issues/15290) | 2026-09-25 | 校字幕的人要處理同音聽錯、人名、術語，逐行改太累；2026-09-28 維護者說測試版加了語音轉文字清理範本和名詞參考欄 |
| E5 | forum | [HN：sub-tools](https://news.ycombinator.com/item?id=46109511) | 2025-12-01 | 作者不想花好幾個小時人工聽打，也不想付昂貴服務，所以自己做了校對流程 |
| E6 | competitor | [Subanana 五款字幕工具比較](https://subanana.com/zh-TW/blog/five-ai-subtitle-app-comparison) | 2026-08-30 | 免費版不能匯出 SRT，完整匯出要付費：月繳 18 美元，年繳換算每月 9 美元 |
| E7 | competitor | [CapCut：為什麼要我升級 Pro](https://www.capcut.com/help/capcut-pro-prompt-standard-user) | 2026-04-03 | 自動字幕可能含 Pro 功能，做完要匯出時才被要求升級 |
| E8 | discussion | [Take Map：用 TinyASR 對稿](https://huggingface.co/TelegramMessenger/TinyASR/discussions/13) | 2026-12-30 | 錄旁白的人受不了拉時間軸找錯，自己做工具比對稿子和錄音 |
| E9 | issue | [TinyASR：快速語音整段沒字](https://github.com/dkaraush/tinyasr/issues/91) | 2026-12-29 | 口述病歷漏掉整句，連藥物劑量都不見，使用者最怕默默出錯 |
| E10 | article | [AIM：Telegram 開源小型語音模型](https://analyticsindiamag.com/ai-news/telegram-just-open-sourced-a-family-of-tiny-speech-models) | 2026-12-28 | 媒體報導 75 種語言、每包 30–38 MB；當時授權還寫 GPL |

E1 的關鍵句："highlight them so people can review instead of the app guessing for them"。
E3 的例子是歌詞，作者說模型沒有針對唱歌訓練，所以它證明的是「有人拿中文來用、對錯字不滿」，不是中文朗讀的錯誤率。

沒採用的：Reddit 擋自動讀取；PTT、Dcard 沒搜到對得上的討論。Descript 的部落格說 CapCut 匯出 SRT 要付費，CapCut 自己的頁面說可以匯出，兩邊矛盾，頁面不寫。

## 需求

1. **告訴我哪裡可疑，不要叫我從頭重聽**（E1、E2、E4、E8）。
2. **中文錯字多，看起來又很通順**（E3、E4）。
3. **不想為了匯出字幕付月費，也不想上傳**（E5、E6、E7）。
4. **怕默默漏掉一整句**（E9）。

## 三個構想

| 構想 | 給誰 | 依據 | 需求 | 做得出來 | 想玩 |
|---|---|---|---|---|---|
| 三聽字幕機（選這個） | 自己剪片的人：先核對可疑的字，再下載 SRT | E1、E2、E3、E4、E5、E6 | 5 | 5 | 4 |
| 漏字警報 | 怕漏句的人：找出有人聲卻沒字的地方 | E1、E9 | 4 | 2 | 3 |
| 旁白對稿機 | 照稿錄音的人：找出念錯、漏念的句子 | E5、E8 | 3 | 4 | 3 |

## 為什麼選它

一開始想做漏字警報，因為 GitHub 上好幾個人回報整段沒字。先用中文試：加速、去掉停頓、剪掉開頭，沒有一段整段空白（speed.js），做了也沒東西可抓，所以「做得出來」只給 2 分。
接著試「換語速再聽一次」，60 句就看得出差別，再用沒看過的 140 句驗收，數字站得住。旁白對稿機已經有人用同一顆引擎做了（E8）。

## 不做

中文以外的語言、分辨誰在說話、把字幕燒進影片、帳號與存檔、超過 20 分鐘的檔案。
