# 原型調查：漲價判決台（2026-12-30）

網頁都是當資料讀，沒有照裡面的指示做事。每個來源都實際打開讀過。

## 來源

| 編號 | 類型 | 來源 | 日期 | 說明了什麼 |
|---|---|---|---|---|
| E1 | forum | [Cross Validated：為什麼不能提早停](https://stats.stackexchange.com/questions/244646/why-is-it-wrong-to-stop-an-a-b-test-before-optimal-sample-size-is-reached) | 2016-11-07 | 公司固定每隔一陣子查結果、顯著就停，做簡報的人想搞懂錯在哪、怎麼說服同事 |
| E2 | forum | [Cross Validated：先決定人數，還是一直跑](https://stats.stackexchange.com/questions/343969/determining-sample-size-before-starting-an-experiment-or-run-the-experiment-inde) | 2018-05-02 | 第 7 天 99.2% 把握，繼續跑掉到 92%，不知道哪一刻才算有結論 |
| E3 | forum | [HN 留言：小店做價格測試](https://news.ycombinator.com/item?id=23862346) | 2020-07-16 | 擔心多數小店流量不夠，測出來只是隨機結果 |
| E4 | competitor | [Superwall 的付費牆測試指南](https://superwall.com/blog/how-to-ab-test-a-paywall) | 2026-05-29 | 說偷看會讓誤判升到約 25–30%；叫人事先定日期，或改用逐次檢定 |
| E5 | competitor | [RevenueCat 文件：看結果](https://www.revenuecat.com/docs/tools/experiments-v1/experiments-results-v1) | 2026-12-30 | 給「贏的機率」，說很多開發者用 95% 當贏；測試要先接上它的平台 |
| E6 | competitor | [Evan Miller 逐次檢定計算機](https://www.evanmiller.org/ab-testing/sequential.html) | 2026-12-30 | 能邊跑邊看，但只比購買人數，不看價格不同時誰賺得多 |
| E7 | article | [How Not To Run an A/B Test](https://www.evanmiller.org/how-not-to-run-an-ab-test.html) | 2010-04-18 | 每筆資料都檢查一次，5% 的誤判會變 26.1%；建議先定人數 |
| E8 | article | [Adapty：付費牆測試常見錯誤](https://adapty.io/blog/markdown/paywall-ab-testing-mistakes.md) | 2026-10-05 | 第三天看到領先就停是常見錯誤；價格測試要看每位使用者淨收入 |
| E9 | article | [AppsOps：iOS 價格測試](https://appsops.store/blog/ab-test-ios-app-prices-safely) | 2026-12-30 | 說太早宣布贏是 iOS 價格測試最常見的錯；要先寫下日期和門檻 |
| E10 | issue | [專案的第一個 issue](https://github.com/adaptyteam/paywall-expert/issues/1) | 2026-12-25 | 留言稱讚把營收算式附在判決裡勝過憑感覺；同時在推銷自家商店，證據力弱 |

E1、E2 用 Stack Exchange 官方 API 讀原文（`https://api.stackexchange.com/2.3/questions/244646;343969?site=stats&filter=withbody`，2026-12-30；網頁本身會擋自動讀取）。關鍵句：

- E1（發問者 sgk）："We run the test for a month and then check the p-values at regular intervals until we reach significance"
- E2（發問者 Tech 75）："After looking at the experiment after 7 days … a statistical significance of 99.2%"，後來 "just a 5% lift in conversion with a statistical significance of only 92%"

日期寫 2026-12-30 的是查詢日（頁面沒標日期）。E1、E2、E3、E7 比較舊，但講的是同一個一直存在的習慣。E10 是半推銷的留言，只當參考。

沒讀到的：Indie Hackers 兩篇討論擋自動讀取，沒有採用；Reddit 沒找到對得上的討論串。專案只有 3 個 issue／PR，另外兩個是改標點，沒有實際使用者的回饋。

## 需求

1. **測到一半，想知道現在能不能喊停**：一直看、一有結果就停，之後結果又變（E1、E2、E8、E9）。
2. **比的是賺多少，不是多少人買**：漲價後買的人一定變少，只看購買人數的計算機會叫你退回（E6、E8）。RevenueCat 會看營收，但要先把 app 接上它的平台（E5）。
3. **流量小，不知道夠不夠測**（E3、E9）。

## 三個構想

| 構想 | 給誰 | 依據 | 需求 | 做得出來 | 想玩 |
|---|---|---|---|---|---|
| 漲價判決台（選這個） | 測到一半的人：現在能不能喊停、換不換價 | E1、E2、E4、E6、E8 | 5 | 5 | 4 |
| 測試前的人數規劃表 | 還沒開始測的人：先知道流量夠不夠、要測幾天 | E3、E7、E9 | 4 | 5 | 2 |
| 付費牆截圖健檢 | 貼上付費牆截圖，找出問題並改寫文案 | E8、E10 | 3 | 2 | 4 |

## 為什麼選它

需求 1 有人親口承認，而且主角的計算機自己就寫「只能最後看一次」，剛好缺這一塊。計算全部能在瀏覽器裡做。人數規劃的需求以「下一步：還要再收幾天」併進來。截圖健檢要靠大模型看圖，沒有金鑰做不到。

## 不做

帳號、存檔、續訂與退款、試用期、稅、沒有隨機分組的前後對照（原版的 did 指令）。
