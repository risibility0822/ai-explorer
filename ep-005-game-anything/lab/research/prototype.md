# 原型調查：Game-Anything（第 005 集）

調查日期：2026-12-17（台北）。所有網頁都只當資料讀；裡面沒有對 AI 下指令的內容。引用原話少於 15 字，其他是自己的話。

## 來源（9 個、5 種）

| ID | 類型 | 標題 | 網址 | 日期 | 它說明了什麼 |
|---|---|---|---|---|---|
| E1 | issue | What's the actual use case for Game-Anything? | https://github.com/HKUDS/Game-Anything/issues/30 | 2026-12-10 | 有人質疑「學東西為什麼要玩遊戲」；維護者回覆：目前回饋多來自中小學老師與家長，老師想把這週的課變成遊戲。發問者認為能自己設計實驗、看結果的「互動模擬」比一般練習多一層價值（自己設計實驗、看結果）。 |
| E2 | issue | Show & tell: Banjuki's Alley — AI literacy game for classrooms | https://github.com/HKUDS/Game-Anything/issues/64 | 2026-12-15 | 首爾兩位教育者做了 AI 素養課的瀏覽器遊戲，第一部是「養一個小 AI 五天」讓學生看到訓練資料、模式與偏誤。課堂想要的是「看 AI 怎麼從經驗學」。 |
| E3 | issue | 请教一个问题（遊戲＋教育會不會分心） | https://github.com/HKUDS/Game-Anything/issues/4 | 2026-12-07 | 維護者說明 AGX 智能體對抗：上場的是你寫的 agent，你設計策略、看輸贏、分析原因、調演算法（搜尋、強化學習…）。 |
| E4 | forum | [AI4K12] reinforcement learning resource for kids?（原始提問與回覆串） | https://lists.aaai.org/ai4k12/msg/21530984/ | 2022-12-20 | AI4K12 郵件群組裡，老師在找「不太需要寫程式」就能讓孩子訓練遊戲或自駕車的強化學習教材。回覆串推薦了很多東西：改教規劃（Langley，msg/21531468）、要寫程式的教學與 AWS DeepRacer（Tosic）、Snap! 積木的強化學習教材 SnAIp（Ken Kahn，msg/21531780）、不插電活動影片（Li Li）、免寫程式的格子世界模擬器 Imaginary.org（Andreas Matt，msg/21532339）與 CMU TDDemo（Touretzky，msg/21532418）。現成的不是要寫程式／積木，就是抽象的格子世界；沒有經營小店這種數字決策、能跟 AI 比同一局、模型帶得走的。 |
| E5 | competitor | Introduction to Q learning in Python（AI4K12 收錄） | https://ai4k12.org/introduction-to-q-learning-in-python/ | 2024-05-24 | 現有的高中 Q-learning 課程是瀏覽器裡的 Jupyter 筆記本，要先會變數、迴圈、函式。 |
| E6 | competitor | REINFORCEjs: Gridworld TD | https://cs.stanford.edu/people/karpathy/reinforcejs/gridworld_td.html | 2026-12-17 讀取 | 經典的瀏覽器強化學習 Demo：格子世界、參數要用程式碼改；沒有「跟你自己比」也帶不走結果。 |
| E7 | article | ARtonomous: Introducing Middle School Students to RL Through Virtual Robotics（arXiv 2207.08974） | https://arxiv.org/abs/2207.08974 | 2022-07-18 | 論文指出實體機器人教材貴、要空間，用虛擬環境讓國中生用強化學習訓練車子，學生能理解。 |
| E8 | competitor | Hugging Face Deep RL Course | https://huggingface.co/learn/deep-rl-course/unit0/introduction | 2026-12-17 讀取 | 最完整的免費強化學習課，但要 Python、Colab、帳號，對象是會寫程式的人。 |
| E9 | other | Game-Anything Arena baselines README | https://github.com/HKUDS/Game-Anything/blob/main/harness/agent-api/baselines/README.md | 2026-12-17 讀取 | 官方給的 Corner Market 基準：768 局訓練、64 個沒看過的任務，Q-learning 64.1%、隨機 3.1%、貪心 0%。我們在沙盒重跑得到同樣的 41/64、2/64、0/64。 |

## 需求整理

1. **老師要現成、不用寫程式的「AI 怎麼學」教材**（E1、E2、E4、E7）：AI 素養課想讓學生看見「AI 從經驗學」；現成的不是要硬體、程式或積木（E4 回覆裡的 SnAIp、程式教學），就是抽象的格子世界模擬器（E4 回覆裡的 Imaginary.org、CMU TDDemo）。
2. **現有工具不是要寫程式，就是太抽象**（E5、E6、E8）：Jupyter、Colab、改參數程式碼；格子世界跟真實決策距離遠，也沒有讓學生跟 AI 比。
3. **學 AI＝設計它看什麼、練多少，再分析為什麼贏或輸**（E3、E1）：維護者自己說 AGX 的學習點在「調策略、看結果、找原因」。
4. **要證明 AI 真的學會，不是背答案**（E9）：在沒看過的任務上考試，跟隨機亂玩比。

## 三個構想

| 構想 | 給誰用來做什麼 | 依據 | 需求 | 做得出 | 想玩 |
|---|---|---|---|---|---|
| **AI 店長養成班**（選） | 老師與學生：先自己顧 14 天店，再養一個 AI 店長，看它在沒見過的日子能不能贏你 | E2、E4、E5、E6、E3、E9 | 4 | 4 | 5 |
| 難度調音台 | 給用 Game-Anything 做遊戲的人：找出 AI 贏 20–80% 的難度，讓遊戲不太難也不太簡單 | E1、E9 | 2 | 4 | 2 |
| 冠軍挑戰賽 | 給玩家：在官方 showcase 關卡跟冠軍機器人比 | E3、E9 | 2 | 5 | 3 |

## 為什麼選「AI 店長養成班」

需求 1、2 最多來源支持，而 Game-Anything 最特別的地方剛好是「同一份規則，人在瀏覽器玩、AI 在背後練」。原型把這件事變成一堂課：學生先自己玩（知道遊戲難在哪），再決定 AI 練幾局、看得到哪些數字，最後在 64 個沒見過的任務考試，跟自己和亂玩比。難度調音台的使用者太少（只有做遊戲的人）；冠軍挑戰賽官方已經有，等於重放一次。

## 原型做什麼、不做什麼

- 做：自己顧店 14 天（一局）；設定練習局數、AI 看得到的欄位、房租難度；在瀏覽器背景執行緒訓練表格式 Q-learning（照 `train.py` 移植）；64 局沒見過的考試＋跟隨機、貪心比；同一局 AI 怎麼做的逐日對照；帶走：model.json（官方 `ga arena` 能直接讀）、考試結果 CSV、可分享設定的網址。
- 不做（頁面標「原型未做」）：班級帳號與收全班成績、GameHub 上的 22 款遊戲（Corner Market 是 repo 裡給 AI 訓練用的範例，不在 GameHub）、讓寫程式的 AI 生成新遊戲（要 Claude Code、Codex、Gemini CLI 等的帳號或金鑰，本系列不開帳號，所以沒測）、對手模式（rival）、PPO 等其他演算法。
