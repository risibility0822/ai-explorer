{
const E = CaptionEngine, $ = id => document.getElementById(id), MAX_MIN = 20;
let samples = {}, S = null, worker = null, job = 0, pick = 0, timer = 0, rec = null;
// S：{ name, pcm（自己的錄音才有）, words, cues, checked, touched }；cue：{ start, end, segs:[{ text, start, end, doubt, alts, done }] }

const say = (t, kind = "") => { const p = $("cpSay"); p.textContent = t; p.dataset.kind = kind; };
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
const cueText = c => c.segs.map(s => s.text).join("").trim();
const open = () => S.cues.flatMap(c => c.segs.filter(s => s.doubt && !s.done));

// 逐字結果＋可疑處 → 一行一行的字幕，每行切成「普通字」和「可疑字」
function build(words, doubts) {
  const mark = new Array(words.length).fill(null);
  for (const d of doubts) for (let i = d.from; i < d.to; i++) mark[i] = d;
  return E.toCues(words).map(c => {
    const segs = [];
    for (let i = c.from; i < c.to; i++) {
      const w = words[i], t = w.text.replace(/\n/g, ""), d = mark[i], last = segs[segs.length - 1];
      if (!t) continue;
      const space = segs.length && !w.join && /[\x21-\x7e]$/.test(last.text) && /^[\x21-\x7e]/.test(t) ? " " : "";
      if (last && last.d === d) { last.text += space + t; last.end = w.end; }
      else { if (space) last.text += space; segs.push({ d, text: t, start: w.start, end: w.end, doubt: !!d, alts: d && d.from >= c.from && d.to <= c.to ? d.alts : [], done: false }); }
    }
    const a = segs[0], z = segs[segs.length - 1];
    a.text = a.text.replace(/^[，。、；：]+/, ""); z.text = z.text.replace(/[，。、；：]+$/, "");
    for (const s of segs) if (s.doubt) { s.was = s.text; s.alts = s.alts.filter(t => E.norm(t) !== E.norm(s.text)); }
    return { start: c.start, end: c.end, segs: segs.filter(s => s.text) };
  }).filter(c => c.segs.length);
}

// ── 播放 ──
let stopAt = 0, ready = Promise.resolve(); // ready：範例的聲音抓好了沒
const au = $("cpAudio");
async function play(a, b) { const my = job; await ready; if (my !== job) return; au.currentTime = Math.max(0, a); stopAt = b; au.play().catch(() => {}); }
au.addEventListener("timeupdate", () => {
  if (stopAt && au.currentTime >= stopAt) { au.pause(); stopAt = 0; }
  if (S) S.cues.forEach(c => c.row && c.row.classList.toggle("now", !au.paused && au.currentTime >= c.start && au.currentTime < c.end));
});
au.addEventListener("seeking", () => { if (stopAt && au.currentTime > stopAt) stopAt = 0; });
function wavBlob(x) {
  const b = new DataView(new ArrayBuffer(44 + x.length * 2)), s = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  s(0, "RIFF"); b.setUint32(4, 36 + x.length * 2, true); s(8, "WAVEfmt "); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, 16000, true); b.setUint32(28, 32000, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); s(36, "data"); b.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i])) * 32767, true);
  return new Blob([b.buffer], { type: "audio/wav" });
}

// ── 畫面 ──
function paintRow(c) {
  // 就地更新：同一行的黃字按鈕重複使用，鍵盤焦點才不會不見
  const parts = []; let k = 0;
  c.segs.forEach((s, i) => {
    if (!s.doubt) return parts.push(s.text);
    const b = c.marks[k] || (c.marks[k] = el("button")); k++; b.type = "button"; b.className = "demo-mark" + (s.done ? " done" : ""); b.textContent = s.text || "（刪掉）";
    b.setAttribute("aria-label", `${s.done ? "已核對" : "可疑"}：${s.text}`); b.setAttribute("aria-expanded", String(c.openSeg === i));
    b.onclick = () => togglePanel(c, i); parts.push(b);
  });
  const now = [...c.line.childNodes], same = now.length === parts.length && parts.every((p, i) => typeof p === "string" ? now[i].nodeType === 3 : now[i] === p);
  if (same) parts.forEach((p, i) => { if (typeof p === "string") now[i].data = p; }); else c.line.replaceChildren(...parts);
  c.panel.hidden = c.openSeg == null; if (c.panel.hidden) c.panel.textContent = "";
}
function togglePanel(c, i, force) {
  for (const o of S.cues) if (o !== c && o.openSeg != null) { o.openSeg = null; paintRow(o); }
  c.openSeg = c.openSeg === i && !force ? null : i;
  if (c.openSeg != null) {
    const s = c.segs[i], p = c.panel; p.textContent = "";
    const row = el("div", "demo-row");
    const hear = el("button", "", "再聽一次"); hear.type = "button"; hear.onclick = () => play(s.start - .5, s.end + .5);
    row.append(hear);
    for (const [t, note] of [[s.was, "第一次"], ...s.alts.map(a => [a, "換語速"])]) {
      const b = el("button", "demo-pick"); b.type = "button"; b.append(el("small", "", note), t || "（沒這幾個字）"); b.setAttribute("aria-pressed", String(s.text === t));
      b.onclick = () => settle(c, i, t); row.append(b);
    }
    const own = el("form", "demo-own"), inp = el("input"); inp.value = s.text; inp.setAttribute("aria-label", "自己打正確的字"); inp.autocomplete = "off";
    const ok = el("button", "", "用我打的"); own.append(inp, ok);
    let ime = false; inp.addEventListener("compositionstart", () => { ime = true; }); inp.addEventListener("compositionend", () => { setTimeout(() => { ime = false; }, 0); });
    own.onsubmit = e => { e.preventDefault(); if (!ime) settle(c, i, inp.value.trim()); };
    p.append(row, own); play(s.start - .5, s.end + .5);
  }
  paintRow(c);
  if (c.openSeg != null) c.panel.scrollIntoView({ block: "nearest" });
}
function settle(c, i, text) {
  const s = c.segs[i]; s.text = text; s.done = true; S.touched = true; c.openSeg = null; stopAt = 0; au.pause();
  paintRow(c); count(); $("cpNext").focus({ preventScroll: true });
}
function editRow(c) {
  if (c.editing) return;
  c.editing = true; c.openSeg = null; paintRow(c);
  const f = el("form", "demo-own"), inp = el("input"), ok = el("button", "", "改好了"); inp.value = cueText(c); inp.setAttribute("aria-label", "修改這一行字幕");
  f.append(inp, ok); c.line.hidden = true; c.edit.hidden = true; c.line.after(f); inp.focus();
  let ime = false; inp.addEventListener("compositionstart", () => { ime = true; }); inp.addEventListener("compositionend", () => { setTimeout(() => { ime = false; }, 0); });
  f.onsubmit = e => {
    e.preventDefault(); if (ime) return;
    const t = inp.value.trim(); if (t !== cueText(c)) { c.segs = [{ text: t, start: c.start, end: c.end }]; S.touched = true; }
    f.remove(); c.line.hidden = false; c.edit.hidden = false; c.editing = false; paintRow(c); count(); c.edit.focus();
  };
}
function count() {
  const all = S.cues.flatMap(c => c.segs.filter(s => s.doubt)), left = open().length;
  const marked = E.norm(all.map(s => s.was).join("")).length;
  $("cpCount").textContent = !S.cues.length ? "" : !S.checked ? "先給你第一次的結果，還在換語速重聽…" : !all.length ? "三次聽到的都一樣，沒有可疑處。不代表全對，請再看一遍。" : left ? `先看 ${marked} 個字，剩 ${left} 處。` : "可疑處都核對完了，可以帶走。";
  $("cpNext").disabled = !left; $("cpOut").hidden = !S.cues.length;
  $("cpList").classList.toggle("long", S.cues.length > 14);
}
const rows = []; // 每一列的元件重複使用，換內容不重建
function paint() {
  S.cues.forEach((c, i) => {
    let r = rows[i];
    if (!r) {
      r = rows[i] = { row: el("li", "demo-cue"), time: el("button", "demo-time"), line: el("p", "demo-line"), edit: el("button", "demo-edit", "改"), panel: el("div", "demo-panel"), marks: [] };
      r.time.type = r.edit.type = "button"; r.edit.setAttribute("aria-label", "修改這一行"); r.row.append(r.time, r.line, r.edit, r.panel);
    }
    r.row.querySelector(":scope > form")?.remove(); r.line.hidden = r.edit.hidden = false;
    Object.assign(c, { row: r.row, line: r.line, edit: r.edit, panel: r.panel, marks: r.marks, openSeg: null });
    r.time.textContent = clock(c.start); r.time.setAttribute("aria-label", `從 ${clock(c.start)} 播放這一行`); r.time.onclick = () => play(c.start - .1, c.end + .1); r.edit.onclick = () => editRow(c); r.edit.disabled = !S.checked; // 還在重聽時先不給改，免得改好的字被新結果蓋掉
    if (!r.row.isConnected) $("cpList").append(r.row);
    paintRow(c);
  });
  rows.slice(S.cues.length).forEach(r => r.row.remove());
  $("cpList").scrollTop = 0; count();
}
function clearAudio() { if (S && S.url) URL.revokeObjectURL(S.url); au.pause(); au.removeAttribute("src"); au.load(); stopAt = 0; ready = Promise.resolve(); }
function setAudio(pcm) { clearAudio(); return au.src = URL.createObjectURL(wavBlob(pcm)); }
// 範例的聲音只抓一次；換來換去不會抓到一半被取消
const sampleBlob = s => s.blob ||= fetch(s.wav).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.blob(); }).catch(e => { s.blob = null; throw e; });
function sampleAudio(s) { clearAudio(); const my = job; ready = sampleBlob(s).then(b => { s.src ||= URL.createObjectURL(b); if (my === job) au.src = s.src; }).catch(() => { if (my === job) say("範例的聲音沒載入。再按一次範例試試。", "err"); }); }
const bar = (p, t) => { $("cpBar").hidden = p == null; if (p != null) { $("cpBarFill").value = p; $("cpBarText").textContent = t; } };
const pressed = k => document.querySelectorAll("#demo [data-sample]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.sample === k)));

// ── 範例：先跑好的結果，打開就能玩 ──
const ABOUT = {
  clear: "先跑好的範例，挑過的。點黃字重聽。",
  noisy: "背景疊四個人，別人的話也寫進來了。",
};
// 「字幕用字」和重跑：辨識中先鎖住
function idle(label) { $("cpLang").disabled = false; $("cpRerun").hidden = !label; if (label) $("cpRerun").textContent = label; }
async function showSample(k) {
  job++; pick++; stopRec(); done(""); bar(null); const s = samples[k]; sampleAudio(s);
  S = { name: s.name, sample: s, words: s.words, checked: true, cues: build(s.words, s.doubts) };
  pressed(k); say(ABOUT[k]); paint(); idle("重跑範例");
}

// ── 真的在這台電腦上跑 ──
function run(pcm, name) {
  const id = ++job; pressed(""); idle(""); $("cpLang").disabled = true; done("");
  if (!worker) { worker = new Worker("worker.js?v=1"); worker.onmessage = onWorker; worker.onerror = () => { bar(null); idle("再試一次"); say("辨識程式沒能啟動。請重新整理，或換新版的 Chrome、Edge、Safari。", "err"); worker = null; }; }
  const u = setAudio(pcm); S = { name, url: u, pcm, words: [], cues: [], checked: false }; paint();
  say(`「${name}」${clock(pcm.length / 16000)}，在你的裝置上處理，不會上傳。`); bar(0, "準備中");
  worker.postMessage({ id, pcm, lang: $("cpLang").value });
  return id;
}
function onWorker({ data: m }) {
  if (m.type === "download") return bar(m.p * .999, m.p < 1 ? `第一次使用，下載聽寫檔案 ${Math.round(m.p * 37)}／37 MB` : "準備中");
  if (m.id !== job) return;
  if (m.type === "progress") bar((m.pass - 1 + m.p) / 3, ["", "第一次：原速聽", "第二次：放慢聽", "第三次：加快聽"][m.pass]);
  if (m.type === "first") { S.words = m.words; S.cues = build(m.words, []); paint(); if (!m.words.length) say("沒聽到人說話。換一段有清楚人聲的錄音試試；唱歌通常聽不懂。", "err"); }
  if (m.type === "done") { bar(null); S.checked = true; S.seconds = m.seconds; idle("重新辨識"); if (S.words.length) { S.cues = build(S.words, m.doubts); paint(); say(`聽了三次，共花 ${m.seconds.toFixed(1)} 秒。`); } else count(); dispatchEvent(new Event("captiondone")); }
  if (m.type === "error") { bar(null); idle("再試一次"); say(m.text, "err"); }
}
// 已經是 16 kHz 單聲道 16-bit 的 WAV 就直接讀：瀏覽器解碼會有極小的四捨五入差，勉強聽懂的字可能因此翻盤
function plainWav(buf) {
  const v = new DataView(buf); if (buf.byteLength < 46 || v.getUint32(0) !== 0x52494646 || v.getUint32(8) !== 0x57415645) return null;
  for (let o = 12, ok = false; o + 8 <= buf.byteLength;) {
    const id = v.getUint32(o), n = v.getUint32(o + 4, true);
    if (id === 0x666d7420) ok = v.getUint16(o + 8, true) === 1 && v.getUint16(o + 10, true) === 1 && v.getUint32(o + 12, true) === 16000 && v.getUint16(o + 22, true) === 16;
    if (id === 0x64617461) return ok ? Float32Array.from({ length: Math.min(n, buf.byteLength - o - 8) >> 1 }, (_, i) => v.getInt16(o + 8 + i * 2, true) / 32768) : null;
    o += 8 + n + (n & 1);
  }
  return null;
}
async function decode(blob) {
  try {
    const buf = await blob.arrayBuffer(), w = plainWav(buf); if (w) return w;
    const b = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(buf), x = new Float32Array(b.length);
    for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = 0; i < x.length; i++) x[i] += d[i] / b.numberOfChannels; }
    return x;
  } catch { return null; }
}
async function take(blob, name) {
  if (blob.size > 5e8) return say("檔案超過 500 MB。先剪短，或只匯出聲音再試。", "err");
  // 檔案沒問題才換掉正在跑的那一段
  say("讀取聲音中…"); const my = ++pick, x = await decode(blob); if (my !== pick) return;
  if (!x || !x.length) return say("讀不到這個檔案的聲音。換成 mp3、m4a、wav 或 mp4 再試。", "err");
  if (x.length > MAX_MIN * 60 * 16000) return say(`這段有 ${Math.round(x.length / 960000)} 分鐘，原型一次最多 ${MAX_MIN} 分鐘。請先剪短。`, "err");
  if (x.length < 8000) return say("太短了，至少要半秒。", "err");
  run(x, name);
}
$("cpFile").onchange = e => { const f = e.target.files[0]; e.target.value = ""; if (f) { stopRec(); take(f, f.name); } };
const drop = $("cpDrop");
for (const t of ["dragover", "dragleave", "drop"]) drop.addEventListener(t, e => { e.preventDefault(); drop.classList.toggle("over", t === "dragover"); if (t === "drop" && e.dataTransfer.files[0]) take(e.dataTransfer.files[0], e.dataTransfer.files[0].name); });

// ── 錄音 ──
function stopRec() { if (rec) { rec.cancel = true; rec.r.stop(); } }
$("cpRec").onclick = async () => {
  if (rec) return rec.r.stop();
  let st; try { st = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return say("沒有麥克風權限。可以改用選檔案。", "err"); }
  const r = new MediaRecorder(st), parts = [], me = rec = { r, cancel: false }, t0 = Date.now(); pick++; au.pause();
  const tick = () => { const s = (Date.now() - t0) / 1000; $("cpRec").textContent = `停止錄音 ${clock(s)}`; if (s >= 120) r.stop(); }; tick(); timer = setInterval(tick, 500); say("錄音中，說幾句話再按停止。最多 2 分鐘。");
  r.ondataavailable = e => parts.push(e.data);
  r.onstop = () => { clearInterval(timer); st.getTracks().forEach(t => t.stop()); rec = null; $("cpRec").textContent = "錄一段"; if (!me.cancel) take(new Blob(parts, { type: r.mimeType }), "我的錄音"); };
  r.start();
};

// ── 帶走 ──
const finalCues = () => S.cues.map(c => ({ start: c.start, end: c.end, text: cueText(c) })).filter(c => c.text);
const done = t => { $("cpDone").textContent = t; };
$("cpSrt").onclick = () => {
  const a = el("a"), u = URL.createObjectURL(new Blob([E.toSRT(finalCues())], { type: "application/x-subrip;charset=utf-8" }));
  a.href = u; a.download = S.name.replace(/\.[^.]+$/, "") + ".srt"; a.click(); setTimeout(() => URL.revokeObjectURL(u), 2000);
  const n = open().length; done(n ? `已下載。還有 ${n} 處沒核對，字幕先用第一次聽到的字。` : "已下載，可以直接拖進剪輯軟體。");
};
$("cpCopy").onclick = async () => { try { await navigator.clipboard.writeText(finalCues().map(c => c.text).join("\n")); done("已複製文字稿。"); } catch { done("瀏覽器不讓網頁複製，請改用下載。"); } };
$("cpNext").onclick = () => { for (const c of S.cues) { const i = c.segs.findIndex(s => s.doubt && !s.done && !(c.openSeg === c.segs.indexOf(s))); if (i >= 0) { togglePanel(c, i, true); return; } } };
async function rerun() { const { sample, name, pcm } = S, my = job; try { const x = pcm || await decode(await sampleBlob(sample)); if (my === job) run(x, name); } catch { say("範例的聲音沒載入，請確認網路後再按一次。", "err"); } }
$("cpRerun").onclick = rerun;
$("cpLang").onchange = () => {
  const t = $("cpLang").selectedOptions[0].textContent;
  if (S.pcm && !S.touched) return rerun();
  done(S.pcm ? `你已經改過字。按「重新辨識」會換成${t}，改過的要重來。` : `下一段錄音會寫成${t}。範例要按「重跑範例」才會換。`);
};
document.querySelectorAll("#demo [data-sample]").forEach(b => { b.onclick = () => showSample(b.dataset.sample); });
window.__cap = { get state() { return S; }, build };
window.__qaReady = fetch("samples.json?v=1").then(r => r.json()).then(j => { samples = j; return showSample("clear"); }).catch(() => say("範例沒載入，可以直接選自己的檔案。", "err"));
}
