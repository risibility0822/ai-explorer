# 原型調查：剛剛好

調查日 2026-12-24。每個來源都打開讀過；網頁內容只當資料。

## 來源

| 編號 | 類型 | 標題 | 日期 | 說明了什麼 |
|---|---|---|---|---|
| E1 | issue | [Add release binaries for popular platforms](https://github.com/marcoarment/flame/issues/8) | 2026-12-20 | 有人要現成的執行檔：現在得自己編譯才能用 FLAME |
| E2 | forum | [Best settings for podcast and light files](https://forum.audacityteam.org/t/best-settings-for-podcast-and-light-files/54548) | 2019-11-10 | 錄 podcast 的人問怎麼存出又輕又好聽的檔案，只能靠別人的經驗值回答 |
| E3 | discussion | [HN：FLAME 討論串](https://news.ycombinator.com/item?id=50945868) | 2026-12-18 | 讀者說 podcast 幾乎都用 128k CBR MP3 求相容；也有人不在意 11 跟 14 MB 的差別 |
| E4 | competitor | [Auphonic Pricing](https://auphonic.com/pricing) | 2026-12-24 | 雲端後製含降噪，免費每月 2 小時，之後按時數買方案，檔案要上傳 |
| E5 | article | [Audio File Formats and Bitrates for Podcasts](https://us.auphonic.com/blog/2011/07/13/audio-file-formats-podcasts/) | 2011-07-13 | 業者給固定建議：立體聲 112k、單聲道 80k；MP3 在低位元率品質差，音樂多要調高 |
| E6 | article | [How to compress podcast audio files](https://rss.com/blog/compress-podcast-audio-files/) | 2021-04-20 | 檔案大會吃聽眾的行動數據，有些主機也照容量收費 |
| E7 | article | [Castos：Audio encoding guidance](https://support.castos.com/article/177-audio-encoding-guidance) | 2026-01-29 | 主機商建議 128k CBR，一小時大約 60 MB |
| E8 | competitor | [Adobe Podcast Review（競品 Cleanvoice 寫的）](https://cleanvoice.ai/blog/adobe-podcast-review/) | 2026-12-24 | 免費線上降噪有長度和容量上限，AI 處理有時太用力，要能調輕重 |
| E9 | article | [Marco Arment makes a better MP3 for podcasting](https://sixcolors.com/link/2026/12/marco-arment-makes-a-better-mp3-for-podcasting/) | 2026-12-18 | 資深播客試過說成功了，一集從 30.3 MB 變 15.3 MB |

日期欄：Auphonic 價目頁與 Cleanvoice 文章沒有標發布日，寫的是查閱日。E8 由競品 Cleanvoice 撰寫，立場不中立。E2 提問者的原話：「What is the best bitrate not to lose quality」。

## 需求整理

1. **自己存檔的 podcast 主持人**：想要又小又好聽的檔案，卻只有「單聲道 64」（E2 的回答）、「單聲道 80、立體聲 112」（E5）、「一律 128」（E7）這種互相矛盾的經驗值可以抄。
2. **想用 FLAME 但不會編譯的人**：專案只給原始碼，要自己建置（E1）；試過的人很滿意（E9）。
3. **在吵的地方錄音的人**：線上降噪要上傳、有額度，有時處理得太用力（E4、E8）。
4. **在意流量的主機與聽眾**：檔案大小直接變成流量和儲存費（E6、E7）。反面意見：也有人覺得差幾 MB 沒感覺（E3，原話：「Joe Average User won’t care」）。

## 三個構想

| 構想 | 給誰做什麼 | 依據 | 需求 | 做得出來 | 想玩 |
|---|---|---|---|---|---|
| 剛剛好（選這個） | 替這一集找出不輸 128k 的最小 MP3，順便降噪 | E1、E2、E5、E9 | 4 | 5 | 4 |
| 舊集瘦身估算 | 貼上 RSS，算整個節目重存能省多少流量 | E6、E7 | 3 | 2 | 3 |
| 降噪輕重推桿 | 錄音放進來，拉推桿決定背景聲留多少 | E4、E8 | 4 | 4 | 3 |

「降噪輕重推桿」併進選中的構想，變成第 2 步的三段開關。「舊集瘦身估算」需要伺服器去抓別人的 RSS 和音檔，靜態網站做不到。

## 為什麼選這個

論壇上的人只能靠經驗值猜位元率，FLAME 又沒有現成執行檔。在瀏覽器裡直接試、直接量，兩件事一次解決。

## 原型不做

- 超過 30 分鐘的檔案
- 章節與封面
- 音量標準化
- 自動上傳到主機
