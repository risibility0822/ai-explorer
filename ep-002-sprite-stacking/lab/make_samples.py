"""畫本集的範例四視圖（照 sprite-stacking SKILL.md 的 c 路線：沒有生圖工具時，用一小段 PIL 程式逐格畫像素）。
輸出 samples/<名稱>.png：一列 TOP、SIDE、FRONT、BACK，1px 深色外框，放大 8 倍，白底，間隔 48px。
在沙盒裡跑：python3 lab/make_samples.py lab/samples
"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else "samples")
INK = (28, 24, 40)

def grid(w, h):
    return [[None] * w for _ in range(h)]

def rect(g, x0, y0, x1, y1, c):
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            if 0 <= y < len(g) and 0 <= x < len(g[0]):
                g[y][x] = c

def outlined(g):
    """外面加一圈 1px 深色框（矩陣四周各多 1 格）"""
    h, w = len(g), len(g[0])
    a = np.zeros((h + 2, w + 2, 4), np.uint8)
    for y in range(h):
        for x in range(w):
            if g[y][x]: a[y + 1, x + 1] = (*g[y][x], 255)
    solid = a[..., 3] > 0
    ring = np.zeros_like(solid)
    ring[1:] |= solid[:-1]; ring[:-1] |= solid[1:]; ring[:, 1:] |= solid[:, :-1]; ring[:, :-1] |= solid[:, 1:]
    ring &= ~solid
    a[ring] = (*INK, 255)
    return a

def sheet(views, scale=8, gap=48, pad=32):
    ups = [np.kron(outlined(v), np.ones((scale, scale, 1), np.uint8)) for v in views]
    H = max(u.shape[0] for u in ups) + 2 * pad
    W = sum(u.shape[1] for u in ups) + gap * 3 + 2 * pad
    img = Image.new("RGB", (W, H), (255, 255, 255))
    x = pad
    for u in ups:
        im = Image.fromarray(u, "RGBA")
        img.paste(im, (x, H - pad - u.shape[0]), im)   # 底部對齊
        x += u.shape[1] + gap
    return img

def car():
    L, W, H = 24, 12, 10
    R1, R2, R3 = (214, 52, 64), (168, 32, 58), (250, 112, 92)   # 車身：中、暗、亮
    G1, G2 = (88, 170, 230), (150, 214, 250)                     # 玻璃
    TY, DK, LT, TL = (40, 38, 52), (70, 66, 84), (255, 214, 90), (255, 70, 70)
    top = grid(W, L); rect(top, 0, 0, W - 1, L - 1, R1); rect(top, 1, 0, W - 2, 1, R3)
    rect(top, 1, 6, W - 2, 17, R2); rect(top, 2, 15, W - 3, 17, G1); rect(top, 2, 6, W - 3, 7, G1)
    rect(top, 2, 9, W - 3, 13, R3)
    side = grid(L, H); rect(side, 0, 4, L - 1, 8, R1); rect(side, 0, 4, L - 1, 4, R3)
    rect(side, 6, 0, 17, 3, R2); rect(side, 7, 1, 10, 3, G1); rect(side, 12, 1, 16, 3, G2)
    rect(side, 6, 1, 6, 3, G1); rect(side, 0, 5, 0, 5, LT); rect(side, L - 1, 5, L - 1, 5, TL)
    rect(side, 2, 7, 6, 9, TY); rect(side, 17, 7, 21, 9, TY); rect(side, 3, 8, 5, 8, DK); rect(side, 18, 8, 20, 8, DK)
    rect(side, 0, 8, 1, 8, R2); rect(side, 7, 8, 16, 8, R2); rect(side, 22, 8, L - 1, 8, R2)
    front = grid(W, H); rect(front, 0, 4, W - 1, 8, R1); rect(front, 0, 4, W - 1, 4, R3)
    rect(front, 1, 0, W - 2, 3, R2); rect(front, 2, 1, W - 3, 3, G1); rect(front, 1, 5, 2, 6, LT); rect(front, W - 3, 5, W - 2, 6, LT)
    rect(front, 4, 7, 7, 7, DK); rect(front, 0, 7, 1, 9, TY); rect(front, W - 2, 7, W - 1, 9, TY)
    back = grid(W, H); rect(back, 0, 4, W - 1, 8, R1); rect(back, 0, 4, W - 1, 4, R3)
    rect(back, 1, 0, W - 2, 3, R2); rect(back, 2, 1, W - 3, 2, G2); rect(back, 1, 5, 2, 6, TL); rect(back, W - 3, 5, W - 2, 6, TL)
    rect(back, 4, 6, 7, 6, (240, 240, 240)); rect(back, 0, 7, 1, 9, TY); rect(back, W - 2, 7, W - 1, 9, TY)
    return [top, side, front, back]

def lighthouse():
    D, H = 15, 28
    RD, WH, GY, YL, DG = (206, 48, 60), (244, 240, 232), (120, 128, 150), (255, 210, 80), (70, 80, 104)
    c = (D - 1) / 2
    top = grid(D, D)
    for y in range(D):
        for x in range(D):
            r = ((x - c) ** 2 + (y - c) ** 2) ** 0.5
            if r <= 7.2: top[y][x] = GY if r > 5.2 else (YL if r > 3.6 else RD)
    def prof():
        g = grid(D, H)
        rect(g, 5, 0, 9, 1, RD); rect(g, 4, 2, 10, 2, RD)              # 屋頂
        rect(g, 4, 3, 10, 6, YL); rect(g, 6, 3, 6, 6, DG); rect(g, 8, 3, 8, 6, DG)   # 燈室
        rect(g, 0, 7, 14, 8, GY)                                         # 走道
        for i, y in enumerate(range(9, 25)):
            half = 3 + (y - 9) * 3 // 15                                  # 往下變寬
            rect(g, 7 - half, y, 7 + half, y, RD if (i // 4) % 2 == 0 else WH)
        rect(g, 6, 19, 8, 20, DG)                                        # 窗
        rect(g, 1, 25, 13, 27, GY); rect(g, 1, 25, 13, 25, (160, 168, 186))   # 底座
        return g
    side, front, back = prof(), prof(), prof()
    rect(front, 6, 21, 8, 24, (120, 72, 48))                             # 門只在正面
    return [top, side, front, back]

def car_drift():
    """模擬生圖模型常見的錯：側面畫太長（24 格變 30 格），跟俯視圖對不上"""
    top, side, front, back = car()
    side = [row[:12] + row[9:15] + row[12:] for row in side]   # 中段重複 6 格
    return [top, side, front, back]

if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for name, fn in [("car", car), ("lighthouse", lighthouse), ("car-drift", car_drift)]:
        sheet(fn()).save(OUT / f"{name}.png")
        print("wrote", OUT / f"{name}.png")

# 大圖版（模擬生圖模型輸出的大張圖）：把 car.png 再放大 4 倍
if __name__ == "__main__":
    im = Image.open(OUT / "car.png"); im.resize((im.width * 4, im.height * 4), Image.NEAREST).save(OUT / "car-x4.png"); print("wrote", OUT / "car-x4.png", im.width * 4, im.height * 4)
