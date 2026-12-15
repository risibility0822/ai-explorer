// 疊疊樂工坊：四視圖 → （瀏覽器裡的 Python 跑原版 views_to_slices.py）→ 切片 → 轉盤預覽 → 下載
const $ = s => document.querySelector(s);
const status = $("#demoStatus"), bar = $("#demoBar"), barI = $("#demoBar i");
const worker = new Worker(new URL("worker.js", import.meta.url), { type: "module" });
const demo = window.__demo = { busy: false, result: null, checks: [], runs: 0 };
let seq = 0, srcName = "views", t0 = 0;

const setStatus = (text, kind = "") => { status.textContent = text; status.dataset.kind = kind; };
const setBar = pct => { bar.hidden = pct == null; if (pct != null) barI.style.width = pct + "%"; };

// ── 體檢：把原版程式的英文警告／錯誤換成白話 ──
const PART = { "TOP length": "俯視圖的長", "SIDE length": "側面圖的長", "TOP width": "俯視圖的寬", "FRONT width": "正面圖的寬", "BACK width": "背面圖的寬", "SIDE height": "側面圖的高", "FRONT height": "正面圖的高", "BACK height": "背面圖的高" };
function readLog(log) {
  const checks = [];
  let info = null;
  for (const line of log.split("\n")) {
    let m = line.match(/^(\d+) slices of (\d+) x (\d+) px/);
    if (m) info = { n: +m[1], w: +m[2], h: +m[3] };
    m = line.match(/warning: (\w+ \w+) vs (\w+ \w+) disagree by (\d+)% \((\d+) vs (\d+) px\)/);
    if (m) checks.push({ kind: "warn", text: `${PART[m[1]] || m[1]}（${m[4]} 像素）和${PART[m[2]] || m[2]}（${m[5]} 像素）差了 ${m[3]}%。切出來會被拉長或壓扁：把四張圖對齊到同一個比例再試。` });
    m = line.match(/warning: slices (\d+)-(\d+) hold a 1px-thin part/);
    if (m) checks.push({ kind: "warn", text: `第 ${m[1]}–${m[2]} 層有只有 1 像素寬的細零件（天線、桿子），轉的時候會一閃一閃。在四視圖裡畫成至少 2 像素寬。` });
  }
  return { info, checks };
}
function explainError(msg) {
  let m = msg.match(/Found (\d+) drawings/);
  if (m) return `在圖裡找到 ${m[1]} 個圖形，需要剛好 4 個（俯視、側面、正面、背面排成一列或 2×2）。圖跟圖之間要留空白，文字標籤和雜點要拿掉。`;
  if (/No foreground drawings/.test(msg)) return "圖裡找不到東西：背景要是透明，或是一整片單色（白、淺灰）。";
  if (/cannot identify image|UnidentifiedImageError/.test(msg)) return "讀不懂這個檔案：請用 PNG 或 JPG 圖片。";
  return `切片失敗：${msg}`;
}

// ── 轉盤：每一層轉同一個角度、壓扁、往上疊 1 像素（sprite stacking 的畫法） ──
const PITCH = 0.62;
const spin = $("#demoSpin"), sctx = spin.getContext("2d");
const one = document.createElement("canvas"), octx = one.getContext("2d");
let strip = null, cur = null, angle = 0, playing = !matchMedia("(prefers-reduced-motion: reduce)").matches, raf = 0;

function frameSize(info) {
  const D = Math.ceil(Math.hypot(info.w, info.h));
  return { D, W: D + 2, H: Math.ceil(D * PITCH) + info.n + 2 };
}
function renderAt(ctx, info, a, ox = 0) {
  const { D, W, H } = frameSize(info);
  ctx.imageSmoothingEnabled = false;
  for (let i = 0; i < info.n; i++) {
    ctx.setTransform(1, 0, 0, PITCH, ox + W / 2, H - 1 - (D * PITCH) / 2 - i);
    ctx.rotate(a);
    ctx.drawImage(strip, i * info.w, 0, info.w, info.h, -info.w / 2, -info.h / 2, info.w, info.h);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // 旋轉時邊緣會出現半透明的雜色：透明度一律切成全有或全無，像素才乾淨
  const img = ctx.getImageData(ox, 0, W, H), d = img.data;
  for (let i = 3; i < d.length; i += 4) d[i] = d[i] < 128 ? 0 : 255;
  ctx.putImageData(img, ox, 0);
}
function draw() {
  const info = cur; if (!info || !strip) return;
  const { W, H } = frameSize(info);
  one.width = W; one.height = H; octx.clearRect(0, 0, W, H); renderAt(octx, info, angle);
  const pe = spin.parentElement, cs = getComputedStyle(pe);
  const box = (pe.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) || 300;   // 整數倍放大，像素才不會糊
  const k = Math.max(1, Math.floor(Math.min(box / W, (innerWidth < 900 ? 190 : 360) / H)));
  spin.width = W * k; spin.height = H * k;
  sctx.imageSmoothingEnabled = false; sctx.clearRect(0, 0, spin.width, spin.height);
  sctx.drawImage(one, 0, 0, W * k, H * k);
  const deg = Math.round(((angle * 180 / Math.PI) % 360 + 360) % 360);
  $("#demoAngle").value = deg; $("#demoAngleOut").textContent = deg + "°";
}
function tick() { if (playing) { angle += 0.012; draw(); } raf = requestAnimationFrame(tick); }
function setPlaying(p) { playing = p; $("#demoPlay").textContent = p ? "暫停旋轉" : "自動旋轉"; $("#demoPlay").setAttribute("aria-pressed", String(p)); }

let drag = null;
spin.addEventListener("pointerdown", e => { drag = { x: e.clientX, a: angle, was: playing }; setPlaying(false); spin.setPointerCapture(e.pointerId); });
spin.addEventListener("pointermove", e => { if (!drag) return; angle = drag.a + (e.clientX - drag.x) * 0.012; draw(); });
const endDrag = () => { drag = null; };
spin.addEventListener("pointerup", endDrag); spin.addEventListener("pointercancel", endDrag);
$("#demoAngle").addEventListener("input", e => { setPlaying(false); angle = (+e.target.value) * Math.PI / 180; draw(); });
$("#demoPlay").addEventListener("click", () => setPlaying(!playing));
addEventListener("resize", draw);

// ── 執行 ──
function options() {
  const args = [], n = parseInt($("#optSlices").value, 10);
  if (Number.isFinite(n) && n > 0) args.push("--slices", String(Math.min(128, n)));
  if ($("#optRound").checked) args.push("--round");
  if ($("#optNose").checked) args.push("--side-nose", "right");
  args.push("--colours", $("#optColours").value);
  return args;
}
let lastBytes = null;
let scrollAfter = false;
function run(bytes, name, fresh = true) {
  scrollAfter = fresh;
  lastBytes = bytes; srcName = (name || "views").replace(/\.[^.]+$/, "").replace(/[^\w一-鿿-]+/g, "-") || "views";
  demo.busy = true; demo.error = null; t0 = performance.now();
  document.querySelectorAll("#demo [data-sample]").forEach(b => { b.disabled = true; });
  setStatus(demo.runs ? "切片中…" : "第一次使用：下載瀏覽器裡的 Python（約 17 MB），之後都在你的電腦上算，圖不會上傳…");
  setBar(demo.runs ? 60 : 8);
  worker.postMessage({ type: "run", id: ++seq, bytes: bytes.slice(0), args: options() });
}
worker.onmessage = async ({ data }) => {
  if (data.id && data.id !== seq) return;
  if (data.type === "stage") {
    if (data.stage === "packages") { setStatus("載入影像工具（numpy、Pillow）…"); setBar(45); }
    if (data.stage === "carve") { setStatus("把四張圖刻成一層一層的切片…"); setBar(75); }
    return;
  }
  demo.busy = false; setBar(null);
  document.querySelectorAll("#demo [data-sample]").forEach(b => { b.disabled = false; if (b.dataset.label) { b.textContent = b.dataset.label; delete b.dataset.label; } });
  if (data.type === "error") {
    demo.error = data.message;
    setStatus(data.stage === "load" ? "瀏覽器裡的 Python 載入失敗：確認網路，或換一個瀏覽器再試。圖沒有被上傳。" : explainError(data.message), "err");
    return;
  }
  const { info, checks } = readLog(data.log);
  const blob = new Blob([data.slices], { type: "image/png" });
  strip = await createImageBitmap(blob); cur = info;
  demo.result = { info, ms: data.ms, slices: blob, check: new Blob([data.check], { type: "image/png" }), html: data.html, log: data.log };
  demo.checks = checks; demo.runs++;
  const sec = ((performance.now() - t0) / 1000).toFixed(1);
  setStatus(`切好了：${info.n} 層，每層 ${info.w}×${info.h} 像素。切片花 ${(data.ms / 1000).toFixed(1)} 秒（含載入共 ${sec} 秒），都在你的瀏覽器裡。`, "ok");
  const ul = $("#demoChecks"); ul.textContent = "";
  const items = checks.length ? checks : [{ kind: "ok", text: "四張圖的長、寬、高對得上，也沒有 1 像素細的零件。" }];
  for (const c of items) { const li = document.createElement("li"); li.dataset.kind = c.kind; li.textContent = c.text; ul.append(li); }
  const img = $("#demoCheckImg"); if (img.src.startsWith("blob:")) URL.revokeObjectURL(img.src);
  img.src = URL.createObjectURL(demo.result.check);
  $("#demoNote").textContent = `你的模型：${info.n} 層。左右拖著轉；改切法會自動重切。`;
  $("#demoOut").hidden = false;
  angle = 0.6; draw();
  if (!raf) tick();
  // 手機上結果在輸入下面：換新圖時捲過去（改切法時不捲，免得一直跳）
  if (scrollAfter && innerWidth < 900) $(".demo-spinbox").scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
};

function save(blob, name) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
$("#dlSlices").addEventListener("click", () => save(demo.result.slices, `${srcName}-slices-${demo.result.info.n}.png`));
$("#dlCheck").addEventListener("click", () => save(demo.result.check, `${srcName}-check.png`));
$("#dlViewer").addEventListener("click", () => save(new Blob([demo.result.html], { type: "text/html" }), `${srcName}-viewer.html`));
$("#dlSheet").addEventListener("click", () => {
  const info = demo.result.info, { W, H } = frameSize(info), c = document.createElement("canvas");
  c.width = W * 16; c.height = H; const ctx = c.getContext("2d");
  for (let f = 0; f < 16; f++) renderAt(ctx, info, f * Math.PI / 8, f * W);
  c.toBlob(b => save(b, `${srcName}-turntable-16x${W}x${H}.png`), "image/png");
});
$("#demoAgain").addEventListener("click", () => { $("#demoFile").value = ""; $("#demoFile").click(); });
// 改了切法就直接重切（已經有圖的話）
// 還沒選圖就改切法：拿紅色小車來切
for (const id of ["#optColours", "#optRound", "#optNose", "#optSlices"]) $(id).addEventListener("change", async () => {
  if (demo.busy) return;
  if (lastBytes) return run(lastBytes, srcName, false);
  const bytes = await (await fetch("lab/samples/car.png")).arrayBuffer();
  $("#demoSrc").src = "lab/samples/car.png"; $("#demoSrcFig").hidden = false;
  run(bytes, "car.png", false);
});

// ── 輸入：選檔、拖進來、貼上、範例 ──
async function fromFile(f) {
  if (!f) return;
  if (!/^image\//.test(f.type)) { setStatus("請用 PNG 或 JPG 圖片（四張視圖排成一列或 2×2）。", "err"); return; }
  if (f.size > 15 * 2 ** 20) { setStatus("圖片超過 15 MB：先縮小一點再試（像素圖不需要這麼大）。", "err"); return; }
  $("#demoSrc").src = URL.createObjectURL(f); $("#demoSrcFig").hidden = false;
  run(await f.arrayBuffer(), f.name);
}
$("#demoFile").addEventListener("change", e => fromFile(e.target.files[0]));
const drop = $("#demoDrop");
drop.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("demo-over"); });
drop.addEventListener("dragleave", () => drop.classList.remove("demo-over"));
drop.addEventListener("drop", e => { e.preventDefault(); drop.classList.remove("demo-over"); fromFile(e.dataTransfer.files[0]); });
addEventListener("paste", e => { const f = [...(e.clipboardData?.files || [])].find(x => /^image\//.test(x.type)); if (f) fromFile(f); });
document.querySelectorAll("#demo [data-sample]").forEach(b => b.addEventListener("click", async () => {
  $("#optSlices").value = b.dataset.slices || ""; $("#optRound").checked = b.dataset.round === "1";
  $("#optNose").checked = false; $("#optColours").value = "24";
  const r = await fetch(b.dataset.sample), bytes = await r.arrayBuffer();
  $("#demoSrc").src = b.dataset.sample; $("#demoSrcFig").hidden = false;
  b.dataset.label = b.textContent; b.textContent = "載入中…";
  run(bytes, b.dataset.sample.split("/").pop());
}));

// ── 一打開就有東西轉：用原版程式預先切好的紅色小車（不用載入 Python） ──
(async () => {
  try {
    const b = await (await fetch("fig/car-slices.png")).blob();
    if (cur) return;           // 讀者已經切好自己的圖
    strip = await createImageBitmap(b); cur = { n: 12, w: 14, h: 26 }; angle = 0.6; draw();
    if (!raf) tick();
  } catch (e) { /* 預覽失敗不影響原型 */ }
})();
