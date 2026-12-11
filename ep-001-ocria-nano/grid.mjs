// 把 OCRia-nano 讀到的文字（每段字有座標 x, y, width, height 與信心分數）排回表格。
// 這是本集自己寫的分組規則，不是 LiteParse 的功能：網頁（worker.js）和 lab/bench_tables.mjs 用的是同一個檔案。
// 做法：1. 中心高度相近的字放同一列；2. 一段字裡有空白就切開，依字元位置估計每段的位置；
//      3. 最常見的段數當欄數，用那些列的欄位置找出欄與欄的分界；4. 標出要人工確認的格子。

const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

/** @param {{text:string,x:number,y:number,width:number,height:number,confidence?:number}[]} items */
export function toGrid(items, opts = {}) {
  const its = items.map(t => ({ ...t, text: String(t.text || "").trim() })).filter(t => t.text && t.width > 0 && t.height > 0);
  if (!its.length) return { rows: [], cols: 0, flagged: 0 };
  const h = median(its.map(t => t.height));
  const minConf = opts.minConfidence ?? 0.9;

  // 1. 分列：依中心高度排序，跟目前這一列的平均中心差不到半個字高就算同一列
  const rows = [];
  for (const t of [...its].sort((a, b) => (a.y + a.height / 2) - (b.y + b.height / 2))) {
    const cy = t.y + t.height / 2, r = rows[rows.length - 1];
    if (r && Math.abs(cy - r.cy) < h * 0.5) { r.items.push(t); r.cy = r.items.reduce((s, i) => s + i.y + i.height / 2, 0) / r.items.length; }
    else rows.push({ cy, items: [t] });
  }

  // 2. 分欄：每一列先把字依空白切成小段（OCR 常把相鄰兩格讀成一段，例如「2 2,400」）；
  //    最常見的段數就是欄數 k；拿剛好 k 段的那些列，算出每一欄左右邊的中位數，兩欄之間的中點就是分界
  const segs = rows.map(r => r.items.flatMap(split).sort((a, b) => a.x - b.x));
  const counts = {}; segs.forEach(s => { counts[s.length] = (counts[s.length] || 0) + 1; });
  const k = +Object.entries(counts).sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
  const typical = segs.filter(s => s.length === k);
  const lefts = [...Array(k)].map((_, j) => median(typical.map(s => s[j].x)));
  const rights = [...Array(k)].map((_, j) => median(typical.map(s => s[j].x + s[j].w)));
  const cuts = lefts.slice(1).map((l, j) => (rights[j] + l) / 2);
  const x0 = Math.min(...its.map(t => t.x)), x1 = Math.max(...its.map(t => t.x + t.width));
  const edges = [...Array(k)].map((_, j) => [j ? cuts[j - 1] : x0, j < k - 1 ? cuts[j] : x1]);
  const colOf = cx => { let j = 0; while (j < cuts.length && cx > cuts[j]) j++; return j; };

  // 3. 填格子
  // 每格記下它在原圖上的位置（box：x, y, 寬, 高），空白格用「這一欄 × 這一列」的範圍，方便在原圖上指出來
  const grid = rows.map(r => {
    const top = Math.min(...r.items.map(i => i.y)), bottom = Math.max(...r.items.map(i => i.y + i.height));
    const cells = edges.map(([a, b]) => ({ text: "", conf: 1, box: [a, top, b - a, bottom - top], hit: null }));
    for (const p of r.items.sort((a, b) => a.x - b.x).flatMap(split)) {
      const c = cells[colOf(p.x + p.w / 2)];
      c.text = c.text ? c.text + " " + p.text : p.text; c.conf = Math.min(c.conf, p.conf);
      c.hit = c.hit ? [Math.min(c.hit[0], p.x), Math.min(c.hit[1], p.y), Math.max(c.hit[2], p.x + p.w), Math.max(c.hit[3], p.y + p.h)] : [p.x, p.y, p.x + p.w, p.y + p.h];
    }
    for (const c of cells) { if (c.hit) c.box = [c.hit[0], c.hit[1], c.hit[2] - c.hit[0], c.hit[3] - c.hit[1]]; delete c.hit; }
    return cells;
  });

  // 4. 標出要確認的格子：這一欄別的列都有字但這格空白（可能漏讀）；信心低；
  //    個位數只有在同一欄也有空白格時才標（issue #615：漏讀的常是單獨的數字，旁邊讀到的個位數也要對一下）
  const filled = edges.map((_, ci) => grid.filter(r => r[ci].text).length);
  const holes = edges.map((_, ci) => grid.some((r, ri) => ri > 0 && !r[ci].text && filled[ci] >= (grid.length - 1) * 0.5));
  let flagged = 0;
  grid.forEach((r, ri) => r.forEach((c, ci) => {
    c.flags = [];
    if (!c.text && ri > 0 && filled[ci] >= (grid.length - 1) * 0.5) c.flags.push("empty");
    if (/^\d$/.test(c.text) && holes[ci]) c.flags.push("digit");
    if (c.text && c.conf < minConf) c.flags.push("low");
    if (c.flags.length) flagged++;
  }));
  return { rows: grid, cols: edges.length, flagged };
}

// 一段字裡如果有寬的空白（OCR 把兩格讀成一段），依字元位置估計每一小段的 x
function split(t) {
  const conf = typeof t.confidence === "number" ? t.confidence : 1;
  const words = t.text.split(/\s+/).filter(Boolean);
  if (words.length < 2) return [{ text: t.text, x: t.x, w: t.width, y: t.y, h: t.height, conf }];
  const total = t.text.length, out = []; let pos = 0;
  for (const w of words) {
    const at = t.text.indexOf(w, pos); pos = at + w.length;
    out.push({ text: w, x: t.x + t.width * at / total, w: t.width * w.length / total, y: t.y, h: t.height, conf });
  }
  return out;
}

export const toCSV = grid => grid.map(r => r.map(c => /[",\n]/.test(c.text) ? `"${c.text.replace(/"/g, '""')}"` : c.text).join(",")).join("\r\n");
export const toMarkdown = grid => grid.length ? [grid[0], grid[0].map(() => ({ text: "---" })), ...grid.slice(1)]
  .map(r => "| " + r.map(c => c.text.replace(/\|/g, "\\|")).join(" | ") + " |").join("\n") : "";

// 字的大小會影響讀不讀得到：lab 的實測（lab/out/bench-*.json）顯示，字被放到約 33 像素高時，單獨的「1」全部讀得到；
// 放到 50 像素以上就全部漏掉（issue #615 的現象）。先用 200 dpi 讀一次，量字高，不在 26–40 像素之間就換一個 dpi 再讀一次。
export const FIRST_DPI = 200, TARGET_PX = 33;
export function nextDpi(items, dpi) {
  const hs = items.filter(t => String(t.text || "").trim()).map(t => t.height);
  if (hs.length < 3) return null;
  const px = median(hs) * dpi / 72;
  if (px >= 26 && px <= 40) return null;
  return Math.round(Math.min(400, Math.max(72, dpi * TARGET_PX / px)));
}
