{
const $ = (id) => document.getElementById(id), EX = window.EXAMPLES;
const NAME = { PERSON: "人名", PERSON_L2: "稱呼", EMAIL: "信箱", PHONE: "電話", ADDRESS: "地址", ID_NUMBER: "證號", FINANCIAL: "帳號卡號", ORG: "公司", USERNAME: "使用者名稱", URL: "網址", URL_L2: "網址", DATE_OF_BIRTH: "生日", SECRET: "密碼金鑰" };
const LINE = { zh: "方括號裡的標籤加數字（例如 [PERSON_n]）代表我藏起來的資料，提到時請原樣照抄，包含方括號。", en: "Text in square brackets with a label and a number, such as [PERSON_n], stands for a value hidden from you. Copy it exactly as written, brackets included, wherever you refer to it." };
const MAX = 20000, S = { size: "nano", off: [], add: [], res: null, text: "", fix: false, out: null, run: 0 };
// ── 背景執行緒 ──
const worker = new Worker("pii-worker.js?v=1"), wait = new Map(); let seq = 0;
worker.onmessage = ({ data: d }) => {
  if (d.type === "progress") { if (d.size === S.size && d.loaded < d.total) { $("mkBar").hidden = false; $("mkBar").value = d.loaded / d.total; say(`下載模型 ${(d.loaded / 1e6).toFixed(1)}／${(d.total / 1e6).toFixed(1)} MB`); } return; }
  const w = wait.get(d.id); wait.delete(d.id); d.error ? w.no(new Error(d.error)) : w.ok(d.out);
};
worker.onerror = (e) => { for (const w of wait.values()) w.no(new Error(e.message || "背景程式沒有啟動")); wait.clear(); };
const call = (op, a) => new Promise((ok, no) => { wait.set(++seq, { ok, no }); worker.postMessage({ id: seq, op, ...a }); });
const say = (t, err) => { $("mkStatus").textContent = t; $("mkStatus").dataset.kind = err ? "err" : ""; };
const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const plain = (t) => $("mkOut").append(document.createTextNode(t));

// ── 1 → 2 遮住 ──
async function run() {
  const text = $("mkIn").value;
  if (!text.trim()) { say("先貼上一段文字，或按一個範例。", true); $("mkIn").focus(); return; }
  if (text.length > MAX) { say(`一次最多 ${MAX.toLocaleString()} 字，現在有 ${text.length.toLocaleString()} 字。請分段貼。`, true); return; }
  const me = ++S.run; if (text !== S.text) { S.off = []; S.add = []; } S.text = text;
  $("mkGo").disabled = true; say("找個資中…");
  try {
    const r = await call("mask", { size: S.size, text, off: S.off, add: S.add });
    if (me !== S.run) return;
    S.res = r; draw(); const n = r.entries.length;
    say(n ? `遮住 ${n} 項，花 ${Math.max(1, Math.round(r.ms))} 毫秒。送出前自己再看一遍。` : "沒有找到個資。自己再看一遍，漏掉的可以在下面補。");
  } catch (e) { if (me === S.run) say(`沒有完成：${e.message}。檢查網路後再按一次「遮住個資」。`, true); }
  finally { if (me === S.run) { $("mkGo").disabled = false; $("mkBar").hidden = true; } }
}
function draw() {
  const r = S.res; $("mkEmpty").hidden = true; $("mkDone").hidden = false; $("mkOut").replaceChildren(); $("mkDone").dataset.stale = "";
  for (const p of r.parts) {
    if (p.tag) { const b = el("button", { type: "button", className: "demo-bar", textContent: p.tag, title: p.value }); b.setAttribute("aria-label", `${p.tag} 遮住了 ${p.value}，按一下改成不遮`); b.dataset.off = p.value; b.dataset.by = p.by; $("mkOut").append(b); continue; }
    let rest = p.text;
    while (rest) {   // 使用者說不用遮的字，留一個可以按回去的按鈕
      const hit = r.ignored.map((v) => [rest.indexOf(v), v]).filter(([i]) => i >= 0).sort((a, b) => a[0] - b[0] || b[1].length - a[1].length)[0];
      if (!hit) { plain(rest); break; }
      plain(rest.slice(0, hit[0])); const b = el("button", { type: "button", className: "demo-shown", textContent: hit[1] }); b.setAttribute("aria-label", `${hit[1]} 沒有遮，按一下遮回去`); b.dataset.on = hit[1]; $("mkOut").append(b); rest = rest.slice(hit[0] + hit[1].length);
    }
  }
  const kinds = [...new Set(r.entries.map((e) => e.tag.slice(1).replace(/_\d+\]$/, "")))];
  $("mkLegend").textContent = kinds.length ? `代號：${kinds.map((k) => `${k}＝${NAME[k] ?? "個資"}`).join("、")}。同一個人每次都是同一個號碼。` : "";
  $("mkHints").hidden = !r.hints.length; $("mkHintList").replaceChildren(...r.hints.map((h) => { const b = el("button", { type: "button", textContent: `遮住「${h}」` }); b.dataset.add = h; return b; }));
  $("mkCopy").disabled = !r.masked; const ex = sample(); $("mkDemoReply").hidden = !ex; back();
}
// 示範回覆只在代號對得上時才給用，免得還原成別人的資料
const sample = () => Object.values(EX).find((x) => x.text === S.text && x.reply && x.tags.every(([t, v]) => S.res?.entries.some((e) => e.tag === t && e.value === v)));
const stale = () => { if (S.res) { const no = $("mkIn").value !== S.text; $("mkDone").dataset.stale = no ? "1" : ""; $("mkCopy").disabled = no; if (no) say("文字改過了，再按一次「遮住個資」。"); else say(""); } };
const addWord = (w) => { w = w.trim(); if (!w) return; if (!S.text.includes(w)) { $("mkAddMsg").textContent = `原文裡沒有「${w}」。`; return; } $("mkAddMsg").textContent = ""; S.off = S.off.filter((x) => x !== w); if (!S.add.includes(w)) S.add.push(w); $("mkIn").value = S.text; run(); };
$("mkGo").onclick = run; $("mkIn").oninput = () => { mark(Object.keys(EX).find((k) => EX[k].text === $("mkIn").value)); stale(); };
$("mkClear").onclick = () => { S.run++; Object.assign(S, { res: null, text: "", off: [], add: [], out: null, fix: false }); $("mkIn").value = ""; $("mkReply").value = ""; $("mkGo").disabled = false; $("mkDone").hidden = true; $("mkEmpty").hidden = false; $("mkOut").replaceChildren(); $("mkDemoReply").hidden = true; back(); mark(null); say("清乾淨了。貼上你的文字。"); $("mkIn").focus(); };
$("mkOut").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.off) { const v = b.dataset.off; if (S.add.includes(v)) S.add = S.add.filter((x) => x !== v); else S.off.push(v); } else S.off = S.off.filter((x) => x !== b.dataset.on); run(); };
$("mkHintList").onclick = (e) => { const b = e.target.closest("button"); if (b) addWord(b.dataset.add); };
$("mkAddForm").onsubmit = (e) => { e.preventDefault(); if (e.submitter === null && composing) return; addWord($("mkAdd").value); if (!$("mkAddMsg").textContent) $("mkAdd").value = ""; };
let composing = false; $("mkAdd").addEventListener("compositionstart", () => { composing = true; }); $("mkAdd").addEventListener("compositionend", () => { setTimeout(() => { composing = false; }, 0); });
$("mkAdd").addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.isComposing || composing)) e.preventDefault(); });
const mark = (k) => { for (const b of document.querySelectorAll("#demo [data-ex]")) b.setAttribute("aria-pressed", String(b.dataset.ex === k)); };
for (const b of document.querySelectorAll("#demo [data-ex]")) b.onclick = () => { mark(b.dataset.ex); $("mkIn").value = EX[b.dataset.ex].text; $("mkReply").value = ""; back(); run(); };
for (const r of document.querySelectorAll("#demo [name=mkSize]")) r.onchange = () => { S.size = r.value; if ($("mkIn").value.trim()) run(); };
async function copy(text, btn) {
  const old = btn.dataset.label ??= btn.textContent;
  try { await navigator.clipboard.writeText(text); btn.textContent = "已複製"; }
  catch { const t = el("textarea", { value: text }); document.body.append(t); t.select(); btn.textContent = document.execCommand("copy") ? "已複製" : "複製失敗，請手動選取"; t.remove(); btn.focus(); }
  setTimeout(() => { btn.textContent = old; }, 1600);
}
$("mkCopy").onclick = () => copy(($("mkLine").checked ? LINE[/[\u4e00-\u9fff]/.test(S.text) ? "zh" : "en"] + "\n\n" : "") + S.res.masked, $("mkCopy"));

// ── 3 → 4 還原 ──
async function back() {
  const reply = $("mkReply").value;
  if (!reply.trim() || !S.res) { $("mkBack").hidden = true; $("mkBackEmpty").hidden = false; $("mkBackEmpty").textContent = !S.res || reply.trim() ? "先做第 1 步：這個頁面要知道代號代表誰，才換得回來。" : "把 AI 的回答貼到第 3 步，換回真名的版本會出現在這裡。"; S.out = null; return; }
  const r = await call("restore", { reply, entries: S.res.entries, fix: S.fix }); if (reply !== $("mkReply").value) return;
  S.out = r; $("mkBack").hidden = false; $("mkBackEmpty").hidden = true;
  $("mkFinal").replaceChildren(...r.parts.map((p) => p.tag ? el("mark", { textContent: p.value, title: p.tag }) : document.createTextNode(p.text)));
  const n = r.parts.filter((p) => p.tag).length;
  $("mkBackMsg").textContent = n ? `換回 ${n} 處。` : "這段回答裡沒有認得的代號。";
  $("mkAlt").hidden = !r.altered.length; $("mkAltMsg").textContent = `AI 改寫了 ${r.altered.length} 個代號：${r.altered.map((a) => `${a.wrote}（應該是 ${a.tag}）`).join("、")}`;
  $("mkFix").textContent = S.fix ? "改回不換" : "看起來沒錯，也換回來";
}
$("mkReply").oninput = () => { S.fix = false; back(); };
$("mkFix").onclick = () => { S.fix = !S.fix; back(); };
$("mkDemoReply").onclick = () => { const x = sample(); if (x) { S.fix = false; $("mkReply").value = x.reply; back(); } };
$("mkCopyBack").onclick = () => copy(S.out.text, $("mkCopyBack"));
$("mkSave").onclick = () => { const a = el("a", { href: URL.createObjectURL(new Blob([S.out.text], { type: "text/plain;charset=utf-8" })), download: "restored.txt" }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
// 一打開就先跑一個範例，讓人看到結果
$("mkIn").value = EX.mail.text; mark("mail"); window.__qaReady = run();
}
