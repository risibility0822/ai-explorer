// 念稿台：網頁的操作（核心在 voiceover.js）
import { load, speakScript, guessedWords, applyFixes, sentences, cues, srt, vtt, wav, RATE } from "./voiceover.js";

const $ = (id) => document.getElementById(id);
const text = $("demoText"), status = $("demoStatus"), go = $("demoGo"), fixesEl = $("demoFixes");
const SAMPLES = {
  a: "Hi, I'm back with a quick unboxing. This is the new Breville espresso machine, and it costs $499. It heats up in about three seconds, which surprised me. The milk wand is easy to clean, but the drip tray is a little small. Let's pull the first shot and see how it tastes.",
  b: "This week, Qwen and DeepSeek released new open models. Saoirse Byrne tested them with Ollama on a MacBook. She says the smaller model runs at forty tokens per second. Next, Nazeem's tiny-voca shows that a good voice can cost less than ten dollars to train.",
};
let engine = null, fixes = {}, result = null, cueList = [], composing = false, timer = 0;
const setStatus = (msg, err = false) => { status.textContent = msg; status.classList.toggle("err", err); };

function share() {
  const data = { t: text.value, f: fixes, v: $("demoVoice").value, s: $("demoSpeed").value };
  return location.origin + location.pathname + "#s=" + encodeURIComponent(JSON.stringify(data));
}
function fromHash() {
  const m = location.hash.match(/^#s=(.+)$/);
  if (!m) return false;
  try {
    const d = JSON.parse(decodeURIComponent(m[1]));
    text.value = String(d.t || "");
    fixes = d.f && typeof d.f === "object" ? Object.fromEntries(Object.entries(d.f).map(([k, v]) => [String(k), String(v)])) : {};
    if (d.v === "F2" || d.v === "M2") $("demoVoice").value = d.v;
    if (["0.9", "1", "1.1"].includes(String(d.s))) $("demoSpeed").value = String(d.s);
    return true;
  } catch { return false; }
}

function count() {
  const t = text.value.trim();
  if (!t) { $("demoCount").textContent = "還沒有講稿。"; return; }
  const n = sentences(t).length, chars = t.length;
  $("demoCount").textContent = `${n} 句、${chars.toLocaleString()} 個字元（在 ElevenLabs 要用 ${chars.toLocaleString()} 點；免費方案每月 1 萬點且不能商用）`;
}

function refreshRisk() {
  count();
  go.disabled = !engine || !text.value.trim();
  if (!engine) return;
  const words = text.value.trim() ? guessedWords(engine.phonemizer, applyFixes(text.value, {})) : [];
  fixesEl.replaceChildren();
  if (!text.value.trim()) { $("demoRiskNote").textContent = "貼上講稿後，這裡會列出發音字典裡查不到、要靠模型猜的字。"; return; }
  if (!words.length) { $("demoRiskNote").innerHTML = ""; const s = document.createElement("span"); s.className = "demo-ok"; s.textContent = "✓ 每個字都查得到發音。還是建議聽一遍：一字多音（lead、read）它不會標。"; $("demoRiskNote").append(s); return; }
  $("demoRiskNote").textContent = `${words.length} 個字字典裡沒有，要靠模型猜。dizione 作者說這類字大約三個錯一個（本集回聽 13 個只聽回 6 個）。按「試聽」，不對就寫「照這樣念」的拼法（例如 Saoirse → Sersha）。`;
  for (const { word } of words) {
    const li = document.createElement("li");
    const w = document.createElement("span"); w.className = "w"; w.textContent = word;
    const inp = document.createElement("input"); inp.type = "text"; inp.placeholder = "照這樣念…"; inp.value = fixes[word] || ""; inp.setAttribute("aria-label", `${word} 改念成`);
    inp.addEventListener("input", () => { if (inp.value.trim()) fixes[word] = inp.value; else delete fixes[word]; });
    const b = document.createElement("button"); b.type = "button"; b.textContent = "試聽"; b.setAttribute("aria-label", `試聽 ${word}`);
    b.addEventListener("click", () => preview(fixes[word] || word, b));
    li.append(w, inp, b);
    fixesEl.append(li);
  }
}

let ctx = null, src = null;
async function preview(word, btn) {
  if (!engine) return;
  btn.disabled = true;
  try {
    const r = await speakScript(engine, word.replace(/[.!?]*$/, "."), { voice: $("demoVoice").value, speed: +$("demoSpeed").value });
    ctx ||= new AudioContext({ sampleRate: RATE });
    if (src) try { src.stop(); } catch {}
    const buf = ctx.createBuffer(1, r.audio.length, RATE); buf.copyToChannel(r.audio, 0);
    src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination); src.start();
  } catch (e) { setStatus("這個字念不出來：" + e.message, true); }
  btn.disabled = false;
}

function drawWave(t = -1) {
  const cv = $("demoWave"), g = cv.getContext("2d");
  const w = cv.width = Math.round(cv.clientWidth * (devicePixelRatio || 1)), h = cv.height = Math.round(72 * (devicePixelRatio || 1));
  const col = (v) => { cv.style.color = `var(${v})`; const c = getComputedStyle(cv).color; cv.style.color = ""; return c; }; // light-dark() 要經過計算才拿得到真正的顏色
  g.clearRect(0, 0, w, h);
  if (!result) { g.fillStyle = col("--line"); g.fillRect(0, h / 2 - 1, w, 2); return; }
  const a = result.audio, per = a.length / w;
  g.fillStyle = col("--pal-5-soft");
  for (const x of result.words) if (x.guessed) g.fillRect(x.start / result.seconds * w, 0, (x.end - x.start) / result.seconds * w, h);
  g.fillStyle = col("--pal-1");
  for (let x = 0; x < w; x++) {
    let lo = 0, hi = 0;
    for (let i = Math.floor(x * per), e = Math.min(a.length, Math.floor((x + 1) * per)); i < e; i++) { if (a[i] < lo) lo = a[i]; if (a[i] > hi) hi = a[i]; }
    g.fillRect(x, h / 2 - hi * h / 2, 1, Math.max(1, (hi - lo) * h / 2));
  }
  if (t >= 0) { g.fillStyle = col("--ink"); g.fillRect(t / result.seconds * w, 0, Math.max(2, w / 300), h); }
}
$("demoWave").addEventListener("click", (e) => {
  if (!result) return;
  const r = e.currentTarget.getBoundingClientRect(), au = $("demoAudio");
  au.currentTime = (e.clientX - r.left) / r.width * result.seconds; showCue(au.currentTime); drawWave(au.currentTime);
});
addEventListener("resize", () => drawWave($("demoAudio").currentTime || -1));

function showCue(t) {
  const cap = $("demoCap");
  const c = cueList.find((q) => t >= q.start - 0.05 && t <= q.end + 0.15);
  if (!c) return;
  if (cap.dataset.k !== String(c.start)) {
    cap.dataset.k = String(c.start);
    const line = document.createElement("p"); line.className = "demo-line";
    line.append(...c.words.flatMap((w, i) => { const s = document.createElement("span"); s.className = "wd" + (w.guessed ? " bad" : ""); s.textContent = w.text || "…"; return i ? [" ", s] : [s]; }));
    cap.replaceChildren(line);
  }
  const spans = [...cap.querySelectorAll(".wd")];
  c.words.forEach((w, i) => spans[i] && spans[i].classList.toggle("on", t >= w.start && t < w.end + 0.06));
}

go.addEventListener("click", async () => {
  if (!engine || !text.value.trim()) return;
  go.disabled = true; $("demoTake").hidden = true; $("demoStats").hidden = true;
  const bar = $("demoBar"); bar.hidden = false; bar.firstElementChild.style.width = "0";
  const t0 = performance.now();
  try {
    result = await speakScript(engine, text.value, { voice: $("demoVoice").value, speed: +$("demoSpeed").value, fixes }, async (i, n) => {
      bar.firstElementChild.style.width = (100 * i / n) + "%";
      setStatus(`正在念第 ${i} / ${n} 句…`);
      await new Promise((r) => setTimeout(r, 0));
    });
  } catch (e) {
    setStatus(e.message === "EMPTY" ? "講稿裡沒有可以念的英文。這個模型只會英文。" : "生成失敗：" + e.message + "。試著把很長的句子拆短。", true);
    go.disabled = false; bar.hidden = true; return;
  }
  const secs = (performance.now() - t0) / 1000;
  // 字幕：用講稿原本的寫法（聲音用改念法）
  const groups = cues(result.words);
  cueList = groups.map((g) => ({ ...g, words: result.words.filter((w) => w.start >= g.start - 1e-6 && w.end <= g.end + 1e-6) }));
  const a = $("demoAudio");
  if (a.src) URL.revokeObjectURL(a.src);
  a.src = URL.createObjectURL(new Blob([wav(result.audio)], { type: "audio/wav" }));
  a.hidden = false; $("demoWave").hidden = false;
  $("demoCap").dataset.k = ""; showCue(0); drawWave(0);
  $("demoStats").hidden = false;
  $("demoStats").innerHTML = "";
  const parts = [["聲音", `${result.seconds.toFixed(1)} 秒`], ["算了", `${secs.toFixed(1)} 秒`], ["速度", `${(result.seconds / secs).toFixed(1)} 倍速`], ["字幕", `${groups.length} 條`]];
  parts.forEach(([k, v], i) => { const b = document.createElement("b"); b.textContent = v; $("demoStats").append((i ? "　" : "") + k + " ", b); });
  $("demoTake").hidden = false;
  setStatus(Object.keys(fixes).length ? `完成。用了 ${Object.keys(fixes).length} 個改念法；聲音照改的念，字幕照講稿原本的字。` : "完成。按播放聽聽看，字幕會跟著亮。");
  go.disabled = false; bar.hidden = true;
  window.__lastRun = { seconds: result.seconds, compute: secs, cues: groups.length, words: result.words.length };
});

$("demoAudio").addEventListener("timeupdate", (e) => { showCue(e.target.currentTime); drawWave(e.target.currentTime); });
const save = (data, name, type) => { const u = URL.createObjectURL(new Blob([data], { type })); const l = document.createElement("a"); l.href = u; l.download = name; document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); };
$("dlWav").addEventListener("click", () => result && save(wav(result.audio), "voiceover.wav", "audio/wav"));
$("dlSrt").addEventListener("click", () => result && save(srt(cues(result.words)), "voiceover.srt", "application/x-subrip"));
$("dlVtt").addEventListener("click", () => result && save(vtt(cues(result.words)), "voiceover.vtt", "text/vtt"));
$("demoShare").addEventListener("click", async () => {
  const url = share();
  try { await navigator.clipboard.writeText(url); $("demoShare").textContent = url.length > 8000 ? "已複製（講稿很長，有些地方可能打不開）" : "已複製"; }
  catch { $("demoShare").textContent = "複製失敗，請改用網址列"; history.replaceState(null, "", url); }
  setTimeout(() => ($("demoShare").textContent = "複製分享連結"), 2200);
});
["demoVoice", "demoSpeed"].forEach((id) => $(id).addEventListener("change", () => {
  const v = $("demoVoice").selectedOptions[0].textContent, sp = $("demoSpeed").selectedOptions[0].textContent;
  setStatus(`改成${v}、語速「${sp}」。按「生成配音與字幕」重新念；試聽也會用這個聲音。`);
}));
document.querySelectorAll("[data-sample]").forEach((b) => b.addEventListener("click", () => { text.value = SAMPLES[b.dataset.sample]; fixes = {}; refreshRisk(); }));
$("demoFile").addEventListener("change", async (e) => {
  const f = e.target.files[0]; if (!f) return;
  if (f.size > 200000) { setStatus("檔案太大：念稿台一次處理 20 萬字元以內的純文字。", true); return; }
  text.value = await f.text(); fixes = {}; refreshRisk(); e.target.value = "";
});
text.addEventListener("compositionstart", () => (composing = true));
text.addEventListener("compositionend", () => { composing = false; refreshRisk(); });
text.addEventListener("input", () => { if (composing) return; clearTimeout(timer); timer = setTimeout(refreshRisk, 250); });

window.__qaReady = (async () => {
  const had = fromHash();
  if (!had) text.value = SAMPLES.a;
  count();
  try {
    let buf = null, last = null;
    for (let k = 0; k < 3 && !buf; k++) { // 剛部署或網路不穩時，第一次可能失敗：最多試 3 次
      try {
        const r = await fetch(new URL("lib/tiny-voca-js.gguf", location.href), k ? { cache: "reload" } : {});
        if (!r.ok) throw new Error("HTTP " + r.status);
        buf = await r.arrayBuffer();
      } catch (e) { last = e; if (k < 2) { setStatus(`下載中斷，第 ${k + 2} 次重試…`); await new Promise((d) => setTimeout(d, 1500 * (k + 1))); } }
    }
    if (!buf) throw last;
    engine = await load(buf);
    setStatus(had ? "已載入分享連結裡的講稿。按「生成配音與字幕」。" : "模型準備好了。先看左邊的紅字，再按「生成配音與字幕」。");
  } catch (e) {
    setStatus("模型下載失敗（" + e.message + "）：確認網路後重新整理。你的文字沒有被送出。", true);
  }
  refreshRisk();
  drawWave();
})();
