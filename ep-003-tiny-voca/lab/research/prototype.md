# 原型調查：tiny-voca（2026-12-15）

所有網頁都在 2026-12-15 打開讀過；網頁內容只當資料，引用原話少於 15 字。

## 來源

| ID | 類型 | 標題 | 網址 | 日期 | 它說明了什麼 |
|---|---|---|---|---|---|
| E1 | forum | HN：A 4.5M-parameter TTS model runs 70x real-time on CPU（44 分、5 則留言） | https://news.ycombinator.com/item?id=50547122 | 2026-11-18 | 留言嫌 F2 聲音太像小孩、推薦 Kitten TTS、Kokoro；CopySpeech 作者說預設就用它，0.1 秒開口 |
| E2 | issue | tiny-voca #12「中文版本」 | https://github.com/n4ze3m/tiny-voca/issues/12 | 2026-11-22 | 使用者想要中文；作者把社群中文移植列進 README |
| E3 | discussion | tiny-voca PR #5 Human-like post-processing | https://github.com/n4ze3m/tiny-voca/pull/5 | 2026-11-18 | 有人想讓聲音更像真人，說明「合成感」是使用者在意的點 |
| E4 | article | andrew.ooo：tiny-voca review | https://andrew.ooo/posts/tiny-voca-review-4-5m-parameter-cpu-text-to-speech/ | 2026-11-19 | 外國名字和怪拼字常念錯（字典外的字約三個錯一個）；建議用在通知、無障礙、離線助理，長篇有聲書選更大的模型 |
| E5 | article | Satyajit Ghana：Three small TTS models | https://ai.satyajit.si/articles/tiny-tts-roundup | 2026-11-16（11-23 更新） | 用 Whisper 回聽幾乎全對；適合「瀏覽器分頁或手機」裡要一個清楚英文聲音的情況 |
| E6 | competitor | ElevenLabs 價目 | https://elevenlabs.io/pricing | 2026-12-15 讀 | 1 字元＝1 點數；免費 10k 點數沒有商用授權，Starter 每月 6 美元 30k |
| E7 | competitor | Narakeet 價目 | https://www.narakeet.com/docs/pricing/ | 2026-12-15 讀 | 6 美元 30 分鐘（每分鐘 0.2 美元）；免費帳號不能商用 |
| E8 | dependents | tiny-voca README 社群清單 | https://github.com/n4ze3m/tiny-voca#community | 2026-12-06 | 一個月內近 50 個社群語言版（約 30 種語言）與 App：CopySpeech、Tiny Reader（網頁朗讀）、OpenAI 相容伺服器，大家想把它接進自己的工具 |

## 需求整理

1. **做英文影片、教材的人想要能商用、不按字計費的配音**（E6、E7）：主流服務的免費方案不能商用，付費按字元或分鐘算。tiny-voca 程式與權重都是 Apache-2.0。
2. **小模型會念錯名字和怪字，發布前要先知道**（E4、E5）：評測說字典外的字錯很多，但一般句子回聽幾乎全對；使用者需要知道「哪幾個字要小心」。
3. **大家想把它接進自己的工具，在本機或瀏覽器裡用**（E1、E8、E5）：CopySpeech、Tiny Reader、伺服器版都是這種需求。

## 三個構想

| 構想 | 給誰做什麼 | 來源 | 需求 | 做得出來 | 想玩 |
|---|---|---|---|---|---|
| **念稿台**（選） | 做英文短片的人：貼講稿，先標出可能念錯的字、改念法，帶走配音 WAV 和字幕 SRT | E4、E6、E7、E5 | 4 | 5 | 4 |
| 通知語音包產生器 | App／遊戲開發者：一次把一串提示句做成 WAV 壓縮包 | E4、E8 | 3 | 5 | 2 |
| 網頁朗讀書籤 | 一般讀者：按一下就在頁面上念出選取的文字 | E1、E8 | 3 | 4 | 3 |

## 為什麼選念稿台

它同時回應三個需求：免費可商用的配音（需求 1）、把評測說的「字典外的字會念錯」變成畫面上的紅字讓人先改（需求 2）、整個在瀏覽器裡跑（需求 3）。tiny-voca 的音素長度輸出（每個音素幾格）讓字幕時間不用另外跑語音辨識就能算出來，這是組合技的關鍵：dizione 的「這個字是猜的」＋tiny-voca 的長度＋本集的字幕排版。

## 原型不做

帳號、雲端存檔、多軌剪輯與背景音樂、MP3 編碼（只出 WAV）、配音直接合進影片、中文（tiny-voca 只有英文）。
