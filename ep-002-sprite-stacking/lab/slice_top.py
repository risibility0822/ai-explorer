"""圖 4 的補充：從兩條切片圖各取同一層（俯視的單層），最近鄰放大並排，看方柱和圓柱的差別。
在沙盒裡跑：python3 lab/slice_top.py <方的切片圖> <圓的切片圖> <層數> <第幾層> <輸出.png>
"""
import sys
from PIL import Image

sq, rd, n, i, dst = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), sys.argv[5]
k = 8
for src, tag in ((sq, "square"), (rd, "round")):
    s = Image.open(src).convert("RGBA"); w = s.width // n
    s.crop((i * w, 0, (i + 1) * w, s.height)).resize((w * k, s.height * k), Image.NEAREST).save(dst.replace(".png", f"-{tag}.png"))
    print("wrote", dst.replace(".png", f"-{tag}.png"))
