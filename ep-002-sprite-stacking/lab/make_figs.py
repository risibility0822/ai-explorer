"""頁面上的圖：用原版程式切出的切片圖，畫 35° 的疊圖（跟網頁原型同一種畫法：每層轉同角度、壓扁 0.62、往上疊 1 像素），再用最近鄰放大。
在沙盒裡跑：python3 lab/make_figs.py <切片圖> <層數> <輸出.png> [角度] [放大倍數]
"""
import math, sys
from PIL import Image

def stack(strip_path, n, angle_deg=35, k=6, pitch=0.62):
    strip = Image.open(strip_path).convert("RGBA")
    w, h = strip.width // n, strip.height
    D = math.ceil(math.hypot(w, h)); W, H = D + 2, math.ceil(D * pitch) + n + 2
    out = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    for i in range(n):
        s = strip.crop((i * w, 0, (i + 1) * w, h)).rotate(angle_deg, resample=Image.NEAREST, expand=True)
        s = s.resize((s.width, max(1, round(s.height * pitch))), Image.NEAREST)
        cx, cy = W / 2, H - 1 - D * pitch / 2 - i
        out.alpha_composite(s, (round(cx - s.width / 2), round(cy - s.height / 2)))
    return out.resize((W * k, H * k), Image.NEAREST)

if __name__ == "__main__":
    src, n, dst = sys.argv[1], int(sys.argv[2]), sys.argv[3]
    ang = float(sys.argv[4]) if len(sys.argv) > 4 else 35
    k = int(sys.argv[5]) if len(sys.argv) > 5 else 6
    stack(src, n, ang, k).save(dst); print("wrote", dst)
