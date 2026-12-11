"""從 bench 的原始輸出算「字被放大後的高度」與「1 讀到幾個」：頁面第二張圖的資料。
字高＝這張圖所有讀到的字段高度（頁面座標，點）的中位數 × dpi ÷ 72。只用 Python 標準函式庫。
用法（沙盒裡，/work 對應本集資料夾）：python3 lab/text_height.py → lab/out/text-height.json"""
import glob, json, statistics
from pathlib import Path

out = Path(__file__).parent / "out"
rows = []
for f in sorted(glob.glob(str(out / "bench-*.json"))):
    b = json.load(open(f)); tag = Path(f).stem.removeprefix("bench-")
    for name, v in b["images"].items():
        items = json.load(open(out / f"{name}-{tag}.items.json"))
        h = statistics.median([t["height"] for t in items if t["text"].strip()])
        dpi = v.get("dpiUsed") or 250
        g = v["gridMjs"]
        rows.append({"image": name, "run": tag, "dpi": dpi, "textPx": round(h * dpi / 72, 1), "digitsOk": g["singleDigitOk"], "digits": g["singleDigitCells"], "cellsOk": g["cellsExact"], "cells": g["cellsTotal"]})
(out / "text-height.json").write_text(json.dumps(rows, ensure_ascii=False, indent=0))
for r in sorted(rows, key=lambda r: (r["image"], r["textPx"])): print(r)
