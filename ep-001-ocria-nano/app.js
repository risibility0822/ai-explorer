// 原型「截表」：表格截圖 → 可以改的表格 → CSV／貼進 Excel。OCR 在 worker.js（背景執行緒）裡跑，檔案不離開瀏覽器。
import { toCSV, toMarkdown } from "./grid.mjs";

const $ = id => document.getElementById(id);
const els = { file: $("demoFile"), drop: $("demoDrop"), status: $("demoStatus"), bar: $("demoBar"), out: $("demoOut"), table: $("demoTable"),
  img: $("demoImg"), mark: $("demoMark"), fig: $("demoFig"), legend: $("demoLegend"), csv: $("demoCsv"), tsv: $("demoTsv"), md: $("demoMd"), again: $("demoAgain"), hint: $("demoHint"), peek: $("demoPeek") };
const STAGES = { wasm: "1/3 載入讀表引擎（23 MB，只有第一次要下載）", models: "2/3 從 Hugging Face 下載 OCRia-nano 模型（12.5 MB，只有第一次）",
  ocr: "3/3 讀字中，一般表格 2–5 秒", again: "3/3 字太大或太小，換個 dpi（放大的程度）再讀一次" };
const FLAG = { empty: "空白：別列都有字，可能漏讀", digit: "個位數：同一欄有漏讀，這格也對一下", low: "模型自己也不確定：可能讀錯" };

let worker = null, job = 0, grid = null, page = null, imgURL = null, ticking = null, t0 = 0, name = "table";

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  worker.onmessage = ({ data }) => {
    if (data.type === "stage") { setStatus(STAGES[data.stage], true); els.bar.firstElementChild.style.width = { wasm: "15%", models: "40%", ocr: "70%", again: "85%" }[data.stage]; }
    else if (data.type === "result" && data.id === job) show(data);
    else if (data.type === "error") fail(data);
  };
  worker.onerror = e => fail({ message: e.message || "worker" });
  return worker;
}

function setStatus(text, busy, kind = "") {
  els.status.textContent = text; els.status.dataset.kind = kind;
  els.bar.hidden = !busy; els.drop.setAttribute("aria-busy", busy ? "true" : "false");
  clearInterval(ticking);
  if (busy) { const base = text; ticking = setInterval(() => { els.status.textContent = `${base}…已經 ${Math.round((performance.now() - t0) / 1000)} 秒`; }, 1000); }
}

function fail(d) {
  const m = String(d.message || "");
  const why = /fetch|network|Failed to|load/i.test(m) && d.stage === "load"
    ? "模型下載失敗：確認網路通，或你的網路擋了 huggingface.co。檔案沒有被上傳。"
    : /NO_PAGE|decode|format|unsupported|Invalid|PDF/i.test(m)
      ? "讀不了這個檔案：請用 PNG、JPG，或第一頁是表格的 PDF。iPhone 的 HEIC 請先轉成 JPG。"
      : `出錯了（${m.slice(0, 80)}）。換一張圖再試，或重新整理頁面。`;
  setStatus(why, false, "err");
  if (d.stage === "load") worker = null;
}

async function run(blob, label) {
  name = (label || "table").replace(/\.[a-z0-9]+$/i, "").replace(/[^\w一-鿿-]+/g, "_") || "table";
  if (blob.size > 15e6) return setStatus("檔案超過 15 MB：先裁到只剩表格再試。", false, "err");
  const isImg = /^image\//.test(blob.type);
  if (imgURL) URL.revokeObjectURL(imgURL);
  imgURL = isImg ? URL.createObjectURL(blob) : null;
  els.fig.hidden = !isImg; if (isImg) els.img.src = imgURL;
  els.mark.hidden = true; els.out.hidden = true; els.peek.hidden = true;
  t0 = performance.now(); job++;
  setStatus(STAGES.ocr, true); els.bar.firstElementChild.style.width = "10%";
  getWorker().postMessage({ type: "parse", id: job, mime: blob.type, bytes: await blob.arrayBuffer() });
}

function show(d) {
  grid = d.grid.rows; page = d.page;
  if (!grid.length) return setStatus("這張圖裡沒有讀到字。試試更清楚、字更大的截圖。", false, "err");
  const n = { empty: 0, digit: 0, low: 0 };
  const wide = t => [...t].reduce((a, ch) => a + (/[\u2e80-\uffff]/.test(ch) ? 2 : 1), 0);
  const colW = grid[0].map((_, ci) => Math.max(3, ...grid.map(r => wide(r[ci].text))));
  els.table.replaceChildren(...grid.map((row, ri) => {
    const tr = document.createElement("tr");
    row.forEach((c, ci) => {
      const td = document.createElement(ri ? "td" : "th"), inp = document.createElement("input");
      inp.value = c.text; inp.size = colW[ci]; inp.dataset.r = ri; inp.dataset.c = ci; inp.setAttribute("aria-label", `第 ${ri + 1} 列第 ${ci + 1} 欄${c.flags.length ? "（要確認：" + c.flags.map(f => FLAG[f]).join("、") + "）" : ""}`);
      c.flags.forEach(f => { td.classList.add("demo-f-" + f); n[f]++; });
      if (c.flags.length) td.dataset.flag = c.flags.includes("empty") ? "空" : c.flags.includes("digit") ? "1?" : "~";
      inp.addEventListener("focus", () => point(c.box));
      inp.addEventListener("input", () => { c.text = inp.value; td.className = ""; delete td.dataset.flag; });
      td.append(inp); tr.append(td);
    });
    return tr;
  }));
  const total = n.empty + n.digit + n.low;
  els.legend.replaceChildren(...[["empty", "空"], ["digit", "1?"], ["low", "~"]].filter(([k]) => n[k]).map(([k, s]) => {
    const li = document.createElement("li"); li.innerHTML = `<b>${s}</b>`; li.append(` ${FLAG[k]}：${n[k]} 格`); return li;
  }));
  if (!total) { const li = document.createElement("li"); li.textContent = "沒有要特別確認的格子（還是建議對一下原圖）。"; els.legend.append(li); }
  if (/^[\d\/.,:-]+$/.test(grid[0][0].text)) { const li = document.createElement("li"); li.textContent = "表頭可能漏讀了：第一列看起來是資料，下載前確認一下。"; els.legend.append(li); }
  els.out.hidden = false; els.hint.hidden = true; els.peek.hidden = true;
  const where = imgURL ? "點一下格子，表格上方會放大原圖的那一段讓你對照。" : "";
  setStatus(`讀好了：${grid.length} 列 × ${grid[0].length} 欄，花了 ${(d.ms / 1000).toFixed(1)} 秒。${total ? `有 ${total} 格標了紅筆記號。${where}` : where}`, false, "ok");
}

// 點格子 → (1) 表格上方放大原圖裡那一段（手機上不用捲去找原圖）；(2) 原圖上框出位置
// 座標換算：OCR 的頁面寬高 → 圖片的像素 → 畫面上顯示的大小
function point(box) {
  if (!box || !imgURL || !page || !els.img.naturalWidth) return;
  const k = els.img.naturalWidth / page.width, pad = box[3] * 1.2;
  const sy = Math.max(0, (box[1] - pad) * k), sh = Math.min(els.img.naturalHeight - sy, (box[3] + pad * 2) * k);
  const w = els.peek.parentElement.clientWidth || 320, scale = Math.min(w / els.img.naturalWidth, 2);
  const dpr = devicePixelRatio || 1, cw = els.img.naturalWidth * scale, ch = sh * scale;
  els.peek.width = Math.round(cw * dpr); els.peek.height = Math.round(ch * dpr); els.peek.style.width = `${cw}px`; els.peek.style.height = `${ch}px`;
  const g = els.peek.getContext("2d"); g.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
  g.drawImage(els.img, 0, sy, els.img.naturalWidth, sh, 0, 0, els.img.naturalWidth, sh);
  g.strokeStyle = getComputedStyle(els.peek).color; g.lineWidth = 3 / scale;
  g.strokeRect(box[0] * k - 3, box[1] * k - sy - 3, box[2] * k + 6, box[3] * k + 6);
  els.peek.hidden = false;
  const s = els.img.clientWidth / page.width, t = els.img.clientHeight / page.height, m = 3;
  Object.assign(els.mark.style, { left: `${box[0] * s - m}px`, top: `${box[1] * t - m}px`, width: `${box[2] * s + m * 2}px`, height: `${box[3] * t + m * 2}px` });
  els.mark.hidden = false;
}

const save = (text, file, type) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = file; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
const copy = async (text, btn) => { const old = btn.textContent; try { await navigator.clipboard.writeText(text); btn.textContent = "已複製"; } catch { btn.textContent = "請改用下載"; } setTimeout(() => btn.textContent = old, 1600); };
els.csv.addEventListener("click", () => save("\ufeff" + toCSV(grid), `${name}.csv`, "text/csv"));
els.tsv.addEventListener("click", () => copy(grid.map(r => r.map(c => c.text.replace(/[\t\n]/g, " ")).join("\t")).join("\n"), els.tsv));
els.md.addEventListener("click", () => copy(toMarkdown(grid), els.md));
els.again.addEventListener("click", () => { els.file.value = ""; els.file.click(); });

els.file.addEventListener("change", () => { const f = els.file.files[0]; if (f) run(f, f.name); });
["dragenter", "dragover"].forEach(e => els.drop.addEventListener(e, ev => { ev.preventDefault(); els.drop.classList.add("demo-over"); }));
["dragleave", "drop"].forEach(e => els.drop.addEventListener(e, ev => { ev.preventDefault(); els.drop.classList.remove("demo-over"); }));
els.drop.addEventListener("drop", ev => { const f = ev.dataTransfer.files[0]; if (f) run(f, f.name); });
document.addEventListener("paste", ev => {
  if (ev.target.closest && ev.target.closest("input,textarea")) return;
  const f = [...(ev.clipboardData?.files || [])].find(x => /^image\//.test(x.type));
  if (f) { ev.preventDefault(); run(f, "pasted"); }
});
document.querySelectorAll("[data-sample]").forEach(b => b.addEventListener("click", async () => {
  const r = await fetch(b.dataset.sample); run(await r.blob(), b.dataset.sample.split("/").pop());
}));
let lastW = innerWidth; // 只在寬度改變時藏起放大圖（手機捲動時網址列收起也會觸發 resize）
addEventListener("resize", () => { if (innerWidth === lastW) return; lastW = innerWidth; els.mark.hidden = true; els.peek.hidden = true; });
window.__demo = { get grid() { return grid; } };
