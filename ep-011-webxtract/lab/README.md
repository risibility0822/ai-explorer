# 第 011 集實驗室：webxtract

2026-12-28 在 Colima 沙盒（4 核、5 GB、無 GPU）裡跑的腳本與輸出；每次執行的指令記在 `sandbox.log`。
版本：Node 26.15.0、webxtract 0.0.7、@mozilla/readability 0.6.0、defuddle 0.19.13、linkedom 0.18.15、turndown 7.2.5、gpt-tokenizer（見 `package-lock.json`）。

抓下來的網頁有著作權，不放進 repo；`urls.json` 有網址，`out/` 只有分數。重跑時網頁內容可能已經改變。

## 怎麼重跑

在沙盒裡，`/work/lab` 放這個資料夾，`/work/t` 放 `package.json` 和 `package-lock.json` 並執行 `npm ci --ignore-scripts`，然後依序：

```bash
python3 lab/capture.py      # 打開 20 個網址，存下渲染後的 HTML 和看得到的文字
node lab/extract.mjs        # 三個工具各剝一次，量時間和 token
python3 lab/score.py        # 對照 labels.json 打分
python3 lab/clipboard.py    # 模擬全選、複製、貼上
node lab/clip_score.mjs && python3 lab/clip_score.py
node lab/probe.mjs          # 日期原始值、去掉網址後的 token
node lab/codeblock.mjs      # 技術文章的程式碼留下幾段
python3 lab/fetch_samples.py && node lab/samples.mjs   # 原型的兩個範例
```

## 檔案

| 檔案 | 用途 |
|---|---|
| urls.json、labels.json | 測試網址；看結果之前標好的答案（正文從哪句到哪句、標題、作者、日期、要略過的插入廣告） |
| capture.py、extract.mjs、score.py | 主測試 |
| clipboard.py、clip_score.mjs、clip_score.py | 「貼上」這條路的測試 |
| probe.mjs、codeblock.mjs | 查失手的原因 |
| fetch_samples.py、samples.mjs | 抓範例頁，存下沙盒的剝殼結果（qa_check 用來跟瀏覽器比對） |
| start.mjs | 頁面上「五分鐘上手」的程式 |
| out/capture.json | 每頁的狀態、大小（4 頁 403，沒有算進分數） |
| out/scores.json、out/clip_scores.json | 每頁分數與總表 |
| out/probe.json、out/codeblock.json、out/samples.json、out/samples_out.json | 其他原始輸出 |
| research/prototype.md | 原型調查紀錄 |
| review.json | 兩位審查員的判定 |
| qa_check.py | `ai.py qa` 與 `ai.py live` 用的互動測試 |

`webxtract.browser.js` 是 npm 套件 webxtract@0.0.7 裡 `dist/browser.js` 的原檔，跟 repo 裡的同名檔案逐位元組相同。
