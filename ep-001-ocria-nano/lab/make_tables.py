"""產生測試用的表格截圖（已知正確答案），給 bench_tables.mjs 量 OCRia-nano-1.5 的準確度。
在沙盒裡跑：python3 lab/make_tables.py  → lab/tables/*.png 與 lab/tables/truth.json
字型：文泉驛正黑（沙盒映像內建）。內容固定（random.seed），可重現。"""
import json, random
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

random.seed(20261211)
FONT = "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc"
out = Path(__file__).parent / "tables"; out.mkdir(exist_ok=True)

def draw_table(name, header, rows, size=22, pad=14, ruled=True):
    f = ImageFont.truetype(FONT, size)
    cols = list(zip(header, *rows))
    widths = [max(int(f.getlength(str(c))) for c in col) + pad * 2 for col in cols]
    rh = size + pad * 2
    W, H = sum(widths) + 40, rh * (len(rows) + 1) + 40
    im = Image.new("RGB", (W, H), "white"); d = ImageDraw.Draw(im)
    y = 20
    for ri, row in enumerate([header] + rows):
        x = 20
        if ri == 0: d.rectangle([20, y, W - 20, y + rh], fill=(236, 238, 242))
        for ci, cell in enumerate(row):
            right = ci >= 2 and str(cell).replace(",", "").replace(".", "").isdigit()
            tx = x + widths[ci] - pad - f.getlength(str(cell)) if right else x + pad
            d.text((tx, y + pad), str(cell), fill=(20, 20, 20), font=f)
            if ruled: d.rectangle([x, y, x + widths[ci], y + rh], outline=(150, 150, 150))
            x += widths[ci]
        y += rh
    im.save(out / f"{name}.png")  # 不寫 dpi（跟網頁用 canvas 重新編碼後一樣）：LiteParse 把沒有 dpi 的圖當 150 dpi
    return {"header": header, "rows": rows}

items = ["咖啡豆", "牛奶", "紙杯", "吸管", "糖漿", "抹茶粉", "可可粉", "冰塊", "外送費", "清潔劑", "蛋糕", "餅乾"]
zh = [[f"12/{d:02d}", it, str(random.randint(1, 9)), f"{random.randint(30, 4800):,}"] for d, it in zip(range(1, 13), items)]
truth = {"zh-expense": draw_table("zh-expense", ["日期", "項目", "數量", "金額"], zh)}
en = [[f"INV-{2600 + i}", random.choice(["Acme Ltd", "Globex", "Initech", "Umbrella Co", "Hooli"]), str(random.randint(1, 9)), f"{random.randint(100, 99999) / 100:.2f}"] for i in range(12)]
truth["en-invoice"] = draw_table("en-invoice", ["Invoice", "Customer", "Qty", "Amount"], en)
# 像 liteparse issue #615：沒有格線、稀疏的個位數欄
grp = ["台北分店", "新竹分店", "台中分店", "台南分店", "高雄分店", "花蓮分店", "宜蘭分店", "嘉義分店"]
sp = [[g, "1", f"{random.randint(1000, 90000):,}", random.choice(["正常", "待確認", "已退回"])] for g in grp]
truth["zh-sparse"] = draw_table("zh-sparse", ["單位", "筆數", "金額", "狀態"], sp, ruled=False)
# Retina 截圖：同樣的表格、字放大兩倍（Mac 截圖的像素是螢幕上的兩倍）
for name in ["zh-sparse", "en-invoice"]:
    im = Image.open(out / f"{name}.png"); im.resize((im.width * 2, im.height * 2), Image.LANCZOS).save(out / f"{name}-2x.png")
    truth[f"{name}-2x"] = {**truth[name], "of": name}
(out / "truth.json").write_text(json.dumps(truth, ensure_ascii=False, indent=1), "utf-8")
print({k: f"{len(v['rows'])} 列 × {len(v['header'])} 欄" for k, v in truth.items()})
