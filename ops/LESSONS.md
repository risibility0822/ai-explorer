# 經驗累積

每次出刊前讀一遍；學到新的事用 `python3 ops/bin/ai.py lesson "…"` 追加（會加在最後）。下面「研究與事實」以後的條目大多是從姊妹刊開源探索誌（risibility0822/oss-explorer）帶過來的經驗，集數指的是那邊的集數。

## 方向（主人指定，優先於其他規則）
- 2026-12-11：AI 探索誌的範圍是整個 AI（開源模型與工具、閉源產品、新聞與政策）。主角要是新的（meta.novelty 必填，含 product-release 30 天、news 14 天），世界範圍，不以主人個人需求為中心。
- 2026-12-11：外框（series.css、雜誌骨架、主角卡、配色規則）沿用開源探索誌，凍結到 2026-12-31；想改的寫進 ops/BACKLOG.md。
- 2026-11-27：配色只用 SlideHelper 精選組合（ops/palettes/slidehelper）。不要自己從網路找別的配色；要加組合就從主人的 SlideHelper XML 挑、補進 palettes.json。

## 環境（AI 探索誌：主人的 Mac＋Colima 沙盒，2026-12-11 設定）
- 主機：Apple M2、16 GB、磁碟約剩 20 GB。沙盒：Colima profile ai-explorer（vz、virtiofs，4 核、6 GB、40 GB），容器上限 5 GB、沒有 GPU。VM 只掛載 /Users/Shared/ai-explorer-sandbox；另有 Colima 自己的快取 ~/Library/Caches/colima 唯讀（Colima 內建，不能拿掉）。
- colima start 會把主人的預設 docker context 換成 colima-ai-explorer；ai.py 會換回原本的，並且所有 docker 指令都明確帶 --context colima-ai-explorer。
- 容器以 root 執行但 --cap-drop ALL、no-new-privileges；npm、pip、uv、git clone 都能用。Ubuntu 的 Python 是 externally-managed：映像已設 PIP_BREAK_SYSTEM_PACKAGES／UV_BREAK_SYSTEM_PACKAGES（只在容器裡）。
- 主機上的流程工具裝在 repo 的 .venv 與 ops/node_modules（npm ci --ignore-scripts）；impeccable 在 --ignore-scripts 下也能跑。
- AI 實驗室官方消息：OpenAI、DeepMind、Google AI、Google Research、Hugging Face、Microsoft Research、NVIDIA、Qwen 有 RSS；Anthropic 沒有 RSS（雷達讀 sitemap 的 /news/ 與 lastmod，標題是網址轉的）；Mistral、Meta AI、DeepSeek 沒有可用的 RSS，用 WebSearch 補。
- GitHub 搜尋 API 不支援 topic:a OR topic:b（回 Validation Failed）；關鍵字 OR 可以。HF 沒有 /api/papers/trending，用 /api/daily_papers 依 upvotes 排。
- 推送後 GitHub Pages 偶爾不部署：用 gh api repos/<repo>/actions/runs 查；沒有 run 就推一個空 commit。
## 研究與事實
- 授權一律讀 repo 的 LICENSE 原文（第三方彙整網站會標錯）。模型權重授權和程式授權分開列（例：rembg 程式 MIT、預設模型商用要付費）。
- 星數用 GitHub API 的 stargazers_count 換算並正確四捨五入，不要沿用研究初期的數字。
- 「全開」「從沒發生過」這類絕對說法要先驗證（Ruff --select ALL 實際 813 條不是 977；台電供需表一天只記一刻，9/17 傍晚其實亮過橘燈）。
- 政府 CSV 要逐列驗算衍生欄位（台電備轉容量率有 6 天少了小數點）。
- Papers with Code 已在 2025 年 7 月關閉，改看 Hugging Face Trending Papers。
- 熱門話題：Google Trends 台灣常常一半是台股代號；Google News RSS、Wikimedia、PTT、Reddit、Dcard 不能用。大眾熱搜很少接得上「新的」開源專案，熱門話題日優先用開發者圈（GitHub 新專案、HN、HF）。

## Demo 與量測
- 瀏覽器 Demo：npm 安裝後用 esbuild 打包成 IIFE，跟頁面放同一個資料夾。共用的大型引擎放 vendor/（onnxruntime-web、duckdb-wasm），wasmPaths 要寫成 new URL('../vendor/…/', location.href).href。
- 重寫了原專案前後處理的 Demo，要有 lab/parity.py 用真 Chromium 跟原專案輸出比對，數字放上頁面。
- benchmark 要可重現（固定隨機來源）；計時至少 3 次取中位數；倍數用同單位的原始數字算；比較不公平的地方寫進圖說。
- 大型 ONNX 模型在記憶體上限（容器 5 GB）會 OOM：每個模型 del session + gc.collect()，記錄記憶體峰值；被終止本身就是發現。
- 量互動延遲要等「沒有待處理查詢」才記（Mosaic 一次篩選發好幾個查詢）。壓測 uvicorn 時每個請求加 Connection: close。
- Demo 要載入數秒時設 window.__qaReady（Promise），qa／live 會等它。Demo 元素用 grid/flex 時 [hidden] 會失效，要加 #demo [hidden]{display:none!important}。
- 頁面上的指令範例要在乾淨環境真的跑過才能寫「實測」（rembg 命令列要 rembg[cpu,cli]）。旁白要跟程式實際做的事一致。
- 中文輸入法：選字期間不送出（compositionstart／compositionend）。

## 頁面與檢查
- 主線 ≤1500 字、至少 4 張圖；其餘收進 details。第一屏一定要有本集主角卡（ai.py card）。
- 發現區：h3 寫結論，figcaption 寫怎麼量的、出處、但書（check 會提醒兩者重複）。
- 機制圖：從第 1 步黑盒子長大；data-only 群組骨架不會自動隱藏，go() 裡要切換 [data-only]；步驟說明是 sticky，那一欄不能放別的東西。figcaption 必須是 figure 的直接子元素；手機上 SVG 小字至少 16 單位，寬圖包 .scroll 並設 min-width。
- impeccable 在 jsdom 讀不懂混了 var() 的 font／padding 簡寫，寫成分開的屬性；.wrap 左右留白用 padding-left/right；字貼底線會被判 cramped，留 padding-bottom:8px。
- h1 是 keep-all 斷行，沒空格的長串（「2萬則…20MB」）在 360px 會溢出。手機版 Demo 的覆寫 CSS 要放在基本規則之後。
- 配色：--pal-N 只保證 3:1（長條、圓點、邊框）；文字和實心按鈕底用 --pal-N-ink。axe 只抓畫面上有的元素，Demo 互動後的狀態要另外跑。
- qa／live 的探索器在清單被重畫後點項目會 scroll_into_view 逾時，屬誤判；用自己的腳本每次重新定位元素確認。
- 發布後一定要親手玩線上版（自動測試只驗證你想到的事）。等審查員時不要結束回合（Stop hook 會擋），用有上限的前景迴圈等待。
- 2026-12-03：palette 自動候選在上一集用了橘紅（32°）時會全部被擋（24 組裡大多是 9–43° 的紅橘當預設重點色）：直接 --pick 組號並用 --accent 指定遠離近三集色相的那一色。另外 finish 不帶 --review/--design 會 TypeError（已修）。
- 2026-12-03：Go 專案要新版 Go：GOTOOLCHAIN=go1.26.1 會從 proxy.golang.org 自動下載（dl.google.com、go.dev 連不到）；GOOS=js GOARCH=wasm 編成 WASM 就能當瀏覽器 Demo，不必重寫密碼學。WASM 裡計時精度約 0.1 ms。Demo 輸出長文字的框要設 max-height。
- 2026-12-04：用 esbuild 把用到 import.meta.url 的套件打包成 IIFE 時，載入會丟 Invalid URL；加 --banner:js="var __u=document.currentScript.src;" --define:import.meta.url=__u。headless Chromium 沒有 WebGPU，但 WebGL 可用，img-auto-parallax 給 src-depth 就能測。
- 2026-12-04：機制圖 go() 裡 classList.toggle 的第二參數一定要是布林（!!），undefined 會變成切換，讓前幾步的群組忽隱忽現；qa_check 要檢查每一步 data-s<=step 的群組都沒有 off。vgpu.sh 連不到（MiDaS 模型下載失敗）。
- 2026-12-04：2026-12-04 起「外框固定、內頁自由」：先問這期最強的是什麼、選 meta.layout（toy／data-story／comparison…），再排版。拿掉目錄時，主角卡要是 .cover 的直接子元素才會在右欄（ai.py card 已處理）；主角卡的配角 what 和 novelty.why 寫短，不然卡片太高會把 Demo 擠出第一屏（第 009 集重做時從 590px 拉到 514px）。
- 2026-12-04：toy 版型讓主角卡和 Demo 並排：.toy-top 用 grid、header 與 .cover 設 display:contents，外框元件只改 grid 位置（check 允許 grid-column/row/order/align-self）。手機 360px 下 h2 是 keep-all，16 個字以上不帶標點的子句會撐破版面，h2 要短。
- 2026-12-07：Demo 從程式碼找「最後一個零件名稱」時，只比對行首沒縮排的 name =（/^([A-Za-z_]\w*)\s*=(?!=)/gm）；縮排的續行參數（at=…）會被誤當零件名。另外 PyPI 有 bpy（Blender 5.3），uv 5 秒就裝好（約 1 GB），可以拿 Blender 當 3D 工具的實測對照組；比較時要分開量「含啟動」與「扣掉啟動」，倍數差很多（60 倍 vs 20 倍）。
- 2026-12-08：PROJ 的 +proj=wintri 預設 lat_1=0，不是標準 Winkel Tripel（要加 +lat_1=50.467）；拿 pyproj 對答案前先確認兩邊用的是同一個投影參數，並用 get_factors 比『同一點』的倍率，不要拿整個圓的平均跟點值比。RustGIS（PyPI rustgis，Python 3.12+）headless 出圖每張 30–45 ms，layer.style(color=) 不生效要用 s.run('layer.color')；zoom_to 給 (west,south,east,north) 可以把世界地圖裁到陸地。
- 2026-12-09：Ubuntu apt 的 ngspice 只有 42；SourceForge 下載可用（downloads.sourceforge.net），ngspice 47 原始碼 2 核約 6 分鐘編好（--with-ngshared 另編一次）。BetterSPICE 這種拿 ngspice 對答案的工具，參考版本不對會差很多（455 電路只過 434）。
- 2026-12-09：Demo 的 SVG 用固定 viewBox 640 寬，手機上 13px 的座標字會縮成 6px；改成依容器 clientWidth 設 viewBox 並在 resize 重畫。比較兩個模擬器時，粗時間步加直線內插會造出假差距（0.9%），切細就消失，要先做步長實驗再下結論。
- 2026-12-10：unkernel（Linux 核心編成 WASM）在 Playwright 的 Chromium 158 可直接開機（JSPI 有）；磁碟映像靠 Range 分段讀，ai.py 的本機測試伺服器已補 Range。GitHub Pages 上 openDistroDisk 的整包預取會中斷並印 console 錯誤，用 { prefetch: false } 只分段讀。Pages 會壓縮 .wasm：13 MB 核心實際只下載約 7 MB，頁面寫下載量要用線上實測值。
- 2026-12-11：Rust 專案要做瀏覽器 Demo 時，不要把整個指令引擎（含幾何、繪圖）編成 WASM：FieldCraft 整包 25 分鐘、294 MB；只取 model／mesh／solver 三個 crate 加 70 行包裝，2 分鐘、3.6 MB，結果跟官方 CLI 相差 1e-11。先用同一份包裝編原生版對答案，再編 wasm32。cargo 抓大型 git 依賴用 CARGO_NET_GIT_FETCH_WITH_CLI=true；大 crate 平行編譯會 OOM，用 -j 2～3。官方發行版 CLI 的 MCP batch 工具可當原生對照組。
- 2026-12-11：主要 Demo 是產品原型：先做 2b 原型調查（≥6 個真實來源、要有使用者的聲音和競品），三個構想都要引用來源，再做；降級一週最多一次。閉源產品與新聞也一樣。
- 2026-12-11：沙盒變慢 100 倍、容器裡 Chromium 報 qemu: unknown option 或 Target crashed，先查是不是在模擬 amd64：主人的 shell 有 DOCKER_DEFAULT_PLATFORM=linux/amd64。ai.py 現在固定用原生架構並在 preflight 檢查，不要拿掉。
- 2026-12-11：容器裡跑 Chromium（Playwright）要加 --disable-dev-shm-usage，否則 /dev/shm 太小會當掉。sandbox_guard 也會擋主機上任何指到沙盒路徑的指令（連用 python 讀 JSON 都算）：先 sandbox pull 回本集再讀。
- 2026-12-11：親手玩要用自己的資料，而且 PNG 和 PDF 都試：內建範例沒抓到的『hidden 被 CSS display 蓋掉』和『Retina 圖表頭漏讀』都是用自己的檔案才看到的。元素用 hidden 屬性切換時，CSS 有 display 就要補 [hidden]{display:none}。
- 2026-12-14：純 Python＋numpy＋Pillow 的 AI 技能腳本可以原封不動在 Pyodide 314（vendor/pyodide-314.0.8，約 17 MB）跑：用 runpy 帶 sys.argv 執行，結果跟 CPython 逐像素相同、時間約 1–1.8 倍。原腳本若讀『同資料夾』的範本檔（如 viewer.html），要一起寫進 Pyodide 的 FS 同一個資料夾，否則 FileNotFoundError 會讓 qa 逾時。沙盒每次是新容器：要用的 venv 放在 /work 底下（--system-site-packages 可沿用映像的 Playwright）。sandbox pull 的目的地是相對本集資料夾，vendor 要寫 vendor/<名稱-版本>/。
- 2026-12-14：轉盤這種要邊調邊看的 Demo，選項要放在畫面正下方；打開收合選項時主畫面被捲出視窗是親手玩才發現的。像素圖縮放用整數倍＋nearest，旋轉後把 alpha 量化成 0/255，手機上才不會糊邊。
- 2026-12-15：canvas 的 fillStyle 讀不懂 light-dark() 和 var()，會畫成黑色：先把顏色設到元素的 style.color，再用 getComputedStyle 取回 rgb 值。
- 2026-12-15：display:flex 的容器會吃掉 span 之間的空白文字節點，逐字亮起的字幕要包在一般 <p> 裡；字幕文字要照原稿還原，不要顯示給模型念的改念拼法或小寫。
- 2026-12-15：faster-whisper 1.2.1 配 PyAV 16 會在 metadata_errors 出錯，沙盒裡先裝 av==15.1.0；GitHub Pages 剛部署完第一次抓大檔（8 MB gguf）可能失敗，前端要加重試。
- 2026-12-16：Colima 容器的 DNS 可能突然失效（resolv.conf 沒有 nameserver，IP 連得到），sandbox run 指令開頭加 echo nameserver 1.1.1.1 > /etc/resolv.conf 就能在當次容器內解決，不必改主機或重啟 VM。
- 2026-12-16：把公開 IOC 清單（User-Agent、網址片段）搬進比對器時，子字串比對會大量誤報（/callback/、/beacon、Chrome UA、Cyberduck 中 cyber）：照上游 context 的 exact 用整串比對、低／中信心只當線索，並準備一組常見 UA×常見網址的誤報測試和一組審查後才加的保留集。
- 2026-12-16：Orca 派工時主人的 orchestrate-guard hook 會擋主 session 寫程式檔（.py/.js/.html/.css），要交給 slice-builder；meta.json、Markdown、lab/README 可以自己寫。GitHub Pages 的 app.js 有 max-age=600，live 測到舊檔時等快取過期再跑。
- 2026-12-17：Game-Anything 類『規則是純 JS、訓練是 Python』的專案：把 rules.js＋kernel 逐字放進一支 engine.js，再逐行移植 train.py／policy.py／arena 取樣，就能在瀏覽器裡跟官方 Q 表逐格相同（差異 0），並把瀏覽器匯出的 model.json 丟回官方 arena 對答案；JS 訓練比 Python 子程序快約 100 倍（38 ms vs 4.9 s）。亂數打平用 Mersenne Twister 的官方 random 策略對不上，要寫明。
- 2026-12-17：消融（拿掉一個特徵）只跑一份練習題會誤導：768 局 offset 0 的 41→56 在 5 份練習題是中位數 46→55，而 1536 局反過來；標題前先用 5 份不重疊切片、兩種訓練量確認。審查員會讀完整個郵件群組回覆串，引用討論串當『需求證據』時要如實列出回覆裡推薦的所有現成方案。
- 2026-12-18：官方量測腳本常把 grep 寫在 set -euo pipefail 底下，在 ARM 容器找不到 x86 的 model name／flags 就會一聲不響地結束（exit 1、沒有輸出）。在沙盒跑別人的 bench 腳本前先看 exit code，再複製一份把那幾行 grep 包成 { grep … || true; }，並把 diff 留在 lab/out。
- 2026-12-18：沙盒 4 核：背景安裝或建置還在跑時量的 benchmark 會被拖慢（第 6 集有一筆從 ~33 掉到 8 tok/s）。量測要等安裝結束後再跑，每組至少 10 次取中位數，並把背景重疊的那一輪標成作廢。
- 2026-12-22：頁面範本的 HTML 註解裡若寫了 <details>，check 的正則會把後面整頁當成摺疊內容，報「要注意」與原型名稱不在主線；註解裡別寫標籤字樣。
- 2026-12-22：GitHub Pages 的 js 有 max-age=600 快取，live 只比對 index.html；改了 engine.js／app.js 又 publish --force 時，script 標籤要加 ?v=N，否則線上互動測試會跑到舊程式。
- 2026-12-22：sandbox_guard 比對整段 Bash 指令文字：heredoc 或 python -c 裡出現安裝指令或「下載後交給 shell」的字樣，即使只是頁面文案也會被擋；改用 Write 寫成 .run/*.py 再執行。ai.py sandbox pull 的目的路徑是相對本集資料夾。
- 2026-12-23：做「比對／偵測」類原型時，凡是「這行跳過不比」的規則都是漏洞：先寫一支動手腳測試（lab/attack_cases.js 這種），把限制藏進每一種被跳過的行，再送審；#008 兩輪審查都是在這裡被退
- 2026-12-23：頁面上的統計數字要用跟頁面同一支函式算（例如共用 grade()），不要在 lab 另寫一套分級，否則畫面顯示 13、文章寫 11
- 2026-12-23：sandbox_guard 會掃整段 Bash 文字，heredoc 裡名叫 go 的函式也會被當成 Go 指令擋下：腳本用 Write 存檔，函式別取 go；ai.py sandbox pull 的目的地是相對本集資料夾
- 2026-12-24：沙盒掛載資料夾不能 chown 也不能建符號連結，emsdk install 會失敗：直接解開 wasm-binaries 壓縮檔並設 EM_CONFIG 就能用；autoconf 專案用 emconfigure 時 --host 要給中性的 riscv32-unknown-linux-gnu，否則會硬開 SSE2
- 2026-12-24：C 程式編成 WASM 在瀏覽器出現 unreachable，先懷疑堆疊太小（Emscripten 預設 64 KB），加 -sSTACK_SIZE=8MB
- 2026-12-24：量測不能只報對主角有利的設定：原型實際用的格式（例如單聲道）要另外量，parity 要報頁面真正走的路徑；ai.py review 的 --fixed 是一個旗標後面接多條，重複寫旗標只會留最後一條
- 2026-12-25：llama-server 在 5 GB 容器裡跑 4B 模型，連續幾封後會被殺：加 --cache-ram 0 --no-repack、-np 1 就穩（2.7 GB 的 Qwen3.5-4B 跑 48 封 444 秒）。--no-mmap 反而起不來；沙盒沒有 cmake，用 pip 裝 cmake 和 ninja。
- 2026-12-25：自己出題打分時，先看原始輸出再相信分數；標準答案或計分方式（例如「只遮一半」不算漏）在看過結果後改過，圖說、實測紀錄、meta.highlights 都要寫明改了什麼和改之前的分數，審查員一定會查。
- 2026-12-25：加關鍵字提醒規則時，把常見誤報（謝謝老師、上周經理、對方經理）和其他常見姓氏一起放進測試；只用出題的那幾句驗證會兩邊都漏。範例本身就會漏的詞（林經理）最適合拿來示範提醒。
- 2026-12-25：Demo 有「清空」鈕時，live 的自動探索會先按到它，之後其他按鈕全報逾時：用一支腳本逐一手按確認，寫進 --played。互動測試在清空後要等新的狀態字，不要只等元素數量，舊元素還在會誤判。
- 2026-12-28：Demo 的清單按一下就整個重建，鍵盤焦點會不見，qa 的探索也會每顆按鈕等 3 秒逾時（ep-011 從 7 分鐘變 53 秒）：列要就地更新，qa_check.py 結尾要把 localStorage 清回第一次打開的樣子。
- 2026-12-28：比較工具的平均分數前，先拿掉每個工具最差的一頁再算一次：ep-011 對 Readability 的領先幾乎全來自一頁，標題差點寫成「贏過」。程式碼區塊、日期時區要另外單獨比。
- 2026-12-29：Demo 裡會把內容清空的按鈕（清空、換我的資料）在 DOM 裡要放在其他控制項前面，每次重畫都要重用同一顆按鈕：探索器照 DOM 順序點，清空後面的按鈕會逐顆逾時 3 秒，讀者也會丟掉鍵盤焦點。
- 2026-12-29：滑桿要放在會變高的文字上面：ep-012 的「切一刀」拉動時文字行數改變，滑桿就從指標底下跑掉，qa 用程式改值抓不到，要用滑鼠真的點線上版的不同位置才會發現。
- 2026-12-29：比「鎖格式有沒有用」這類題目時，只跑溫度 0 會看不出差別（兩邊都全對）；多跑兩個溫度 0.7 的種子才量得到（144/144 對 100/144）。
- 2026-12-30：解析小模型回答的程式要不分大小寫，沒解析到的題目一定要逐題讀原文：ep-013 只認大寫 VERDICT，把 3 題答對的記成沒回答，差點寫成錯誤結論。改計分後用存檔原文重算，不用重跑模型。
- 2026-12-30：只在某個版面才出現的按鈕，要測它在其他版面真的看不到：#demo button 的優先序會蓋過 #pwGo{display:none}，qa 只報「可疑：按了沒變化」，那其實就是線索；看線上截圖才抓到。
- 2026-12-30：llama.cpp 官方預編譯的 ubuntu-arm64 壓縮檔可以直接在沙盒跑，解壓要加 tar --no-same-owner；Qwen3.5-2B Q4（1.28 GB）下載約 8 分鐘，選好題就先背景下載。
- 2026-12-31：瀏覽器的 decodeAudioData 會把 16-bit 正數除以 32767，跟 lab 的 32768 差十萬分之二，就足以讓語音模型的邊緣結果翻盤；要跟沙盒逐字比對時，16 kHz WAV 請自己讀 PCM。
- 2026-12-31：qa_check 的 page.evaluate 不要回傳還沒完成的 Promise（例如賦值式），會一直等到 10 分鐘上限；長指令外面先包一層秒數上限。
- 2026-12-31：可切換的範例音檔先 fetch 成 blob 再給 <audio>：直接換 src 會取消抓到一半的請求，live 會判成檔案載入失敗，而且本機 http.server 不支援拖動播放位置。
- 2027-01-01：統計類原型要測「資料全部用完」和「樣本很少」兩種極端：ep-015 全部改完時修正值是 null，畫面就把好評審說成分不出對錯，自動測試沒抓到，是審查員抓到的。
- 2027-01-01：「兩個 95% 範圍挑窄的那個」會讓涵蓋率低於 95%：要先模擬涵蓋率，並加上可不可靠的門檻，再把實測最低值寫在頁面上。
