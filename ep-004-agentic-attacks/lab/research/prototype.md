# 原型調查：AI 攻擊 agent 的偵測規則能做成什麼？

調查日期：2026-12-16（台北）。主角：ThreatDefence/agentic-attack-detections（MIT，2026-11-20 建立，commit e442c32，2026-12-15）。
所有網頁都只當資料讀；裡面要 AI 做事的文字一律不照做。

## 來源清單（都實際打開讀過）

| ID | 類型 | 標題 | 網址 | 日期 | 它說明了什麼 |
|---|---|---|---|---|---|
| E1 | forum | HN〈Artex…〉討論串裡回應「請人幫你做紅隊」的留言 | https://news.ycombinator.com/item?id=50849866 | 2026-12-11 | 有人回：不是每個小公司都有錢請人做紅隊測試。（推論：小團隊需要更便宜的檢查方式）（原脈絡是請專業滲透測試的費用，不是 SIEM） |
| E2 | forum | 同一串的另一則留言 | https://news.ycombinator.com/item?id=50847777 | 2026-12-11 | 獨立開發者想對自己的正式環境跑 ARTEX（自我滲透測試），又怕弄壞。只算間接證據：大家在意自己的站 |
| E3 | competitor | ComputingForGeeks〈ARTEX Detection: Spot and Block AI Pentest Traffic〉 | https://computingforgeeks.com/detect-artex-ai-pentest-traffic/ | 2026-11-28 | 最輕的做法是把 nginx 改成 JSON 日誌、跑一支只用 Python 標準函式庫的獵捕腳本；要長期偵測再架 Elasticsearch、sigma-cli、fail2ban、Suricata |
| E4 | competitor | Elastic Security 預建規則〈Potential Agentic Offensive Frameworks User Agent〉 | https://www.elastic.co/guide/en/security/current/potential-agentic-offensive-frameworks-user-agent.html | 頁面無日期，2026-12-16 查閱 | 大廠的做法：在 Elastic Security 裡對 nginx／Apache 等存取日誌比對攻擊框架的 User-Agent；要先有 Elastic |
| E5 | forum | Cloudron 論壇〈Script to check nginx access logs for 403, 404 and check IP's with greynoise API…〉 | https://forum.cloudron.io/topic/7241/script-to-check-nginx-access-logs-for-403-404-and-check-ip-s-with-greynoise-api-then-send-to-cloudflare | 2022-06-20 | 自架站的人實際的做法：自己寫腳本翻 access log、查 IP，再送到 Cloudflare 封鎖 |
| E6 | article | Datadog Security Labs〈On the hunt for ARTEX〉 | https://securitylabs.datadoghq.com/articles/artex-agentic-attacks-aws-environments/ | 2026-11-09 | 真實入侵中 User-Agent 有時直接寫出工具名，有時是 curl 或一般瀏覽器：只看 UA 會漏，要搭配路徑特徵 |
| E7 | forum | HN〈Artex: AI autonomous penetration testing system〉 | https://news.ycombinator.com/item?id=50846892 | 2026-12-11 | 216 分、80 則留言：AI 攻擊框架是本月開發者圈的話題 |
| E8 | other | agentic-attack-detections README「Start here」表 | https://github.com/ThreatDefence/agentic-attack-detections#start-here | 2026-12-15 | 幾乎每個入口都是企業平台（Sentinel、Splunk、Elastic、CloudWatch、Wazuh、Suricata／Zeek、WAF，另有 YARA 與威脅情資平台）；只有一個 access.log 的人沒有入口 |
| E9 | issue | PR #9〈convert: map dns, proxy and web server fields to ecs for elastic〉 | https://github.com/ThreatDefence/agentic-attack-detections/pull/9 | 2026-11-22 | 社群在把 web server 欄位接到 Elastic，代表大家想把規則用在存取日誌上 |

## 需求整理

1. **自架網站／小團隊想知道「我有沒有被掃過」，但沒有 SIEM**（E1、E5、E8；E2 是間接證據）：規則都寫好了，入口卻幾乎都是企業級平台。
2. **現有做法有門檻**（E3、E4）：最輕的教學也要先改日誌格式；大廠規則要先有 Elastic。
3. **只看 User-Agent 不夠**（E6）：攻擊 agent 會換成一般瀏覽器的 UA，要連路徑、參數的特徵一起比。
4. **查到之後要能處理**（E5、E3）：大家最後都想把來源擋掉（Cloudflare、nginx、fail2ban）。

## 三個構想

| 構想 | 給誰用來做什麼 | 來源 | 需求 | 做得出 | 想玩 | 選 |
|---|---|---|---|---|---|---|
| 日誌健檢 | 自架網站的人：丟進存取日誌，看哪幾行像 AI 攻擊 agent 留下的，帶走報告和封鎖片段 | E1 E3 E5 E8 E6 | 4 | 5 | 4 | ✔ |
| nginx 封鎖設定產生器 | 站長：勾選攻擊框架，產生 nginx map 封鎖設定 | E3 E4 | 3 | 5 | 2 | |
| 單行查詢器 | 資安新手：貼一個 UA 或網址，看會中哪條規則、是哪個框架 | E6 E8 | 3 | 5 | 3 | |

## 為什麼選「日誌健檢」

需求 1 最強：規則是 MIT、純文字，入口卻幾乎都是企業平台。把 62 條 webserver 類 Sigma 規則先在沙盒用 pySigma 編成條件樹，在讀者的瀏覽器裡逐行比對，日誌不用上傳；路徑規則補上只看 UA 的盲點（需求 3）；最後給報告 CSV 和 nginx 封鎖片段（需求 4）。第二、三個構想的功能（封鎖片段、看規則出處）直接併進來。

## 原型不做的部分

- 即時監控與自動封鎖（只做事後檢查）
- gzip 壓縮檔（要先解壓）
- Header、POST 內容、cs-host（combined 格式本來就沒記錄；缺欄位的規則標「無法檢查」）
- proxy 類 53 條規則（那是描述攻擊者自己機器往外連的流量，跟訪客日誌無關）
- 帳號、雲端存檔、團隊共用
