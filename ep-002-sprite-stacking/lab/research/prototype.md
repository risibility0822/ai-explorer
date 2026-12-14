# 原型調查：sprite-stacking（2026-12-14）

外部網頁一律只當資料讀；issue 裡的推銷連結（#10、#11）沒有點進去用。

## 來源（7 個，5 種）

| ID | 類型 | 標題 | 網址 | 日期 | 它說明了什麼 |
|---|---|---|---|---|---|
| E1 | forum | HN：How to make real pixel art games with AI（246 分） | https://news.ycombinator.com/item?id=50849320 | 2026-12-11 | 多則留言說生圖模型不守像素格與調色盤，用程式畫的才乾淨；沒美術底子的開發者靠 AI 補素材，但很怕「看起來很假」 |
| E2 | review | Stacked Sprite Viewer 的 itch.io 留言 | https://jontopielski.itch.io/stacked-sprite-viewer/comments | 約 2023–2026（代表留言 2024-07-25） | 使用者用它在 game jam 裡快速做素材、檢查角色各角度；抱怨尺寸上限、Aseprite 外掛更新後壞掉、Windows 開了全黑 |
| E3 | review | SpriteStack 的 itch.io 留言 | https://rezoner.itch.io/spritestack/comments?after=62 | 約 2023–2024 | 付費 30 美元的編輯器被留言說停更、很多 bug，建議別買 |
| E4 | competitor | SpritePile（Sprite Stacker） | https://freshwaterfern.itch.io/spritepile | 2019 起 | 自由定價的 Windows 程式：要一層一層手畫切片，匯出切片圖、sprite sheet、GIF、OBJ |
| E5 | article | 80 Level：這個 Godot 工具用一張貼圖假裝 3D | https://80.lv/articles/create-fake-3d-objects-from-one-texture-with-this-godot-tool | 2026-07-16 | SpriteStack2D（MIT）也吃 2x2 的四視圖，但只能在 Godot 4 裡用 |
| E6 | issue | sprite-stacking #8：Optional step to share viewer.html at a link? | https://github.com/danielwh2/sprite-stacking/issues/8 | 2026-11-23 | 產出的 viewer.html 是單一檔案，有人想把它直接交給別人看（發文者是靜態主機業者，自己也說明了立場） |
| E7 | issue | sprite-stacking #10：online entry（第三方網站推廣） | https://github.com/danielwh2/sprite-stacking/issues/10 | 2026-12-03 | 第三方特地做「不用裝 agent 就能線上切片」的入口來推廣：代表有人想不裝東西就試（推銷性質，只當訊號） |

使用者原話（少於 15 字）：E1 有人說生圖模型「won't stick to a strict pixel grid or color palette」。

## 需求整理

1. **用 AI 或程式畫出四視圖的人，需要在切片前知道四張圖對不對**（E1、E2）：比例對不上、太細的零件會在旋轉時閃爍。原版程式其實會檢查，但只在命令列印英文警告。
2. **想在幾分鐘內把一張圖變成遊戲能用的素材，不想裝程式或綁引擎**（E2、E4、E5、E7）：現有做法是 Windows 程式手畫每層、只能在 Godot 用的節點，或要先裝好 coding agent。
3. **做好的東西要能帶走、能給別人看**（E3、E6）：切片圖給引擎、轉盤 sprite sheet 給不支援疊圖的引擎、單一 HTML 給隊友看。

## 三個構想

| 構想 | 給誰用來做什麼 | 依據 | 需求 | 做得出來 | 想玩 |
|---|---|---|---|---|---|
| **疊疊樂工坊**（選） | 獨立遊戲作者：丟四視圖，瀏覽器裡切片、看體檢、帶走遊戲素材 | E1 E2 E4 E5 E6 E7 | 4 | 5 | 4 |
| 四視圖畫板 | 沒素材的人：在網頁上直接畫四個小視圖，即時看它轉 | E1 E2 E4 | 3 | 3 | 5 |
| AI 四視圖體檢表 | 用生圖模型的人：只檢查四視圖比例和細零件，產生修圖清單 | E1 E7 | 3 | 4 | 2 |

## 為什麼選「疊疊樂工坊」

它同時回應三個需求，而且核心是把原版 `views_to_slices.py` 原封不動放進讀者的瀏覽器（Pyodide），不用改寫演算法，結果跟命令列一模一樣（lab/parity.py：5 組逐像素相同）。畫板要自己寫像素編輯器，3 小時內做不完；體檢表只是工坊裡的一塊。

## 原型不做的部分

- 帳號、雲端存檔、分享連結（viewer.html 可以下載後自己傳）
- 畫四視圖的編輯器（用你自己的繪圖軟體或 AI 產生）
- 原版的進階輸出：法線圖、自發光遮罩、關節動畫（articulate.py）
- 生圖：不呼叫任何 AI 服務；範例四視圖是本集用 lab/make_samples.py 照 SKILL.md 的 c 路線逐格畫的
