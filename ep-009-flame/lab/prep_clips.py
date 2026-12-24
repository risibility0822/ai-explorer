"""把 fetch_clips.py 抓的語音，加上 Musopen 的公有領域錄音，整理成 22 段 14 秒、44.1 kHz、雙聲道的測試片段。

speech：Hacker Public Radio 真實節目（只留 12 kHz 以上還有內容的，避開疑似從低位元率檔轉來的）
music ：Musopen Collection（公有領域，FLAC）
mixed ：兩段節目片頭（人聲＋配樂），加上自己混的「人聲＋音樂墊底」（音樂比人聲小 14 dB）
"""
import hashlib
import json
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import soundfile as sf
import soxr

SR, SEC = 44100, 14
M = "https://archive.org/download/MusopenCollectionAsFlac/"
MUSIC = {
    "mu1": ("Bach_GoldbergVariations/JohannSebastianBach-05-GoldbergVariationsBwv.988-Variation4.flac", 10),
    "mu2": ("Borodin_StringQuartetNo.1inAMajor/AlexanderBorodin-StringQuartetNo.1InAMajor-03-ScherzoPrestissimo.flac", 12),
    "mu3": ("Haydn_StringQuartetInDMajorOp.64/JosephHaydn-StringQuartetInDOp.645H363Lark-04-FinaleVivace.flac", 12),
    "mu4": ("Greig_PeerGynt/EdvardGrieg-PeerGyntSuiteNo.1Op.46-04-InTheHallOfTheMountainKing.flac", 118),
    "mu5": ("Mozart_MarriageOfFigaro/WolfgangAmadeusMozart-MarriageOfFigaro.flac", 25),
    "mu6": ("Mendelssohn_ScottishSymphony/FelixMendelssohn-SymphonyNo.3InAMinorscottishOp.56-02-VivaceNonTroppo.flac", 30),
    "mu7": ("Schubert_SonataInCMinorD.958/FranzSchubert-SonataInCMinorD.958-03-MenuettoAllegro.flac", 30),
}
SPEECH = ["sp2", "sp3", "sp4", "sp5", "sp6", "sp7", "sp9", "sp12"]
MIX = [("sp2", "mu3"), ("sp4", "mu5"), ("sp6", "mu1"), ("sp9", "mu6"), ("sp7", "mu2")]


def fit(x: np.ndarray, sr: int) -> np.ndarray:
    y = soxr.resample(x, sr, SR, quality="VHQ") if sr != SR else x
    y = y[: SR * SEC]
    return y * min(1.0, 0.89 / np.abs(y).max())


def music(kv: tuple) -> tuple:
    name, (path, at) = kv
    dst = Path("flac") / f"{name}.flac"
    if not dst.exists():
        subprocess.run(["curl", "-sfL", "--retry", "3", "-o", dst, M + path], check=True)
    info = sf.info(dst)
    x, sr = sf.read(dst, start=int(at * info.samplerate), frames=int((SEC + 1) * info.samplerate), always_2d=True)
    return name, fit(x, sr), path, at


def main() -> None:
    Path("flac").mkdir(exist_ok=True)
    out = Path("wav")
    out.mkdir(exist_ok=True)
    src = {r["name"]: r for r in json.load(open("clips.json"))}
    rows, pcm = [], {}

    def save(name: str, cat: str, y: np.ndarray, **kw) -> None:
        pcm[name] = y
        sf.write(out / f"{name}.wav", y, SR, subtype="PCM_16")
        rows.append(dict(name=name, category=cat, sr=SR, sec=SEC, sha256=hashlib.sha256((out / f"{name}.wav").read_bytes()).hexdigest(), **kw))

    with ThreadPoolExecutor(4) as p:
        mus = list(p.map(music, MUSIC.items()))
    for n in SPEECH + ["intro1", "intro2"]:
        x, sr = sf.read(f"clips/{n}.wav", always_2d=True)
        save(n, src[n]["category"], fit(x, sr), source=src[n]["item"], start=src[n]["start"], license=src[n]["license"])
    for n, y, path, at in mus:
        save(n, "music", y, source="https://archive.org/details/MusopenCollectionAsFlac", file=path, start=at, license="Public Domain Mark 1.0")
    rms = lambda v: np.sqrt((v ** 2).mean())
    for i, (s, m) in enumerate(MIX):
        bed = pcm[m] * rms(pcm[s]) / rms(pcm[m]) * 10 ** (-14 / 20)
        y = pcm[s] + bed
        save(f"mix{i + 1}", "mixed", y * min(1.0, 0.89 / np.abs(y).max()), source=f"{s} + {m}（本集自己混音，音樂低 14 dB）", license="CC BY-SA 4.0")
    json.dump(rows, open("set.json", "w"), indent=1, ensure_ascii=False)
    for r in rows:
        y = pcm[r["name"]]
        side = 10 * np.log10(((y[:, 0] - y[:, 1]) ** 2).mean() / ((y[:, 0] + y[:, 1]) ** 2).mean() + 1e-9)
        print(r["name"], r["category"], y.shape, "side/mid dB", round(float(side), 1), "rms", round(float(20 * np.log10(rms(y))), 1))


if __name__ == "__main__":
    main()
