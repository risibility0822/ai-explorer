# 原型調查：AI 評審抽查台（2027-01-01）

網頁都是當資料讀，沒有照裡面的指示做事。每個來源都實際打開讀過。

## 來源

| 編號 | 類型 | 來源 | 日期 | 說明了什麼 |
|---|---|---|---|---|
| E1 | issue | [promptfoo：不要只看整體一致率](https://github.com/promptfoo/promptfoo/issues/13492) | 2026-12-23 | 親手標 90 題比三個 AI 評審，最好的也放行 47 題錯的其中 12 題；總分看不出它漏掉哪一種 |
| E2 | issue | [judge-checker：照組別分開看](https://github.com/Ade-Adeleke/judge-checker/issues/104) | 2026-12-29 | 整體看起來還行的評審，可能幾乎每次都漏掉同一種錯 |
| E3 | issue | [judge-checker：還要標幾題的建議沒用](https://github.com/Ade-Adeleke/judge-checker/issues/57) | 2026-12-23 | 算出要再標兩萬多題，沒說真正的瓶頸；人工標記很貴，要先講清楚值不值得 |
| E4 | forum | [HN 留言：自己量評審抓錯率](https://news.ycombinator.com/item?id=49981222) | 2026-10-06 | 用 240 題人工標記比幾個評審，發現錯的只有 56 題，幾個分數的差距都在誤差內 |
| E5 | article | [DEV：要標 50 題還是 200 題](https://dev.to/maya_andersson_dev/calibration-set-size-for-llm-as-judge-when-50-traces-is-enough-and-when-200-is-mandatory-d1d) | 2026-06-04 | 實作者的經驗：對錯各半時 50 題常常夠，錯的很少見時要 200 題以上 |
| E6 | article | [Hamel Husain：AI 評審完整指南](https://hamel.dev/blog/posts/llm-judge/) | 2026-09-01 | 很多團隊有一堆自己不信的分數；建議先請懂的人改題，還推薦做個簡單網頁來看資料 |
| E7 | competitor | [LangSmith 的 Align Evaluator](https://docs.langchain.com/langsmith/improve-judge-evaluator-feedback) | 2027-01-01 | 有人工標記、跟評審比對的流程，但資料要先放進它的平台 |
| E8 | competitor | [promptfoo 的 AI 評審指南](https://www.promptfoo.dev/docs/guides/llm-as-a-judge/) | 2027-01-01 | 教人標題目、算一致率，要寫設定檔和跑指令 |
| E9 | competitor | [Braintrust 價目](https://www.braintrust.dev/pricing) | 2027-01-01 | AI 評審的每次打分都算用量，免費方案每月 1 萬次，Pro 每月 249 美元 |

關鍵原話：

- E1（vaahiiid）："I hand-labelled 90 answer parts"；留言裡補充最好的評審整體放行率是 12／47。
- E4（rickintoplace）："within each other's error bars"
- E3（Ade-Adeleke）："human labels are not"（前一句說未標的題目通常便宜）

日期寫 2027-01-01 的是查詢日。E2、E3 是專案作者自己開的 issue，不算獨立使用者；獨立使用者的聲音是 E1（還有另外幾位留言）、E4、E5。E1 的討論串裡有兩個工具的作者在介紹自己的工具（judge-checker、Judgeproof）。

沒讀到的：Reddit 的相關討論串搜尋不到，沒有採用。LangSmith 的定價看過（Plus 每席每月 39 美元，https://www.langchain.com/pricing），功能是否全含在免費方案沒有查證。

## 需求

1. **AI 給了一個總分，想知道能不能信**：很多團隊不信自己的分數（E6），有人親手標題目去比（E1），也有人拿現成的人工標記來比（E4）。
2. **人工標記很貴，想知道標幾題才夠**（E3、E5）。
3. **總分正常，卻一直漏掉同一種錯**（E1、E2）。

## 三個構想

| 構想 | 給誰 | 依據 | 需求 | 做得出來 | 想玩 |
|---|---|---|---|---|---|
| AI 評審抽查台（選這個） | 用 AI 打分數的人：抽改幾十題，看分數能信多少 | E1、E3、E4、E5、E6、E7 | 5 | 5 | 4 |
| 漏網錯誤分類器 | 把錯的回答分類，找出評審每次都放行的那種 | E1、E2 | 4 | 3 | 3 |
| 標幾題才夠計算機 | 還沒開始標的人：填幾個數字，算出要標幾題 | E3、E5 | 3 | 5 | 2 |

## 為什麼選它

需求 1 和 2 可以一次解決：改題的同時看範圍縮小，夠準就停。LangSmith 有類似流程，但資料要先放進平台；promptfoo 和主角 judge-checker 都要用指令或寫程式，沒有改題的畫面（E7、E8）。E6 也建議做個簡單網頁來看資料。需求 3 要先有錯誤分類，這次只在「還差什麼」提出來。

## 不做

呼叫 AI 評審、1–5 分的評分、多人一起改、雲端存檔、照錯誤種類分開算。
