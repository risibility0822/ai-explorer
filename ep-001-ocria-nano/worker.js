// 在背景執行緒跑 LiteParse WASM＋OCRia-nano：OCR 只用一條執行緒，放在主畫面會讓整頁卡住。
// 收：{type:"parse", id, bytes, mime}；回：{type:"stage"|"result"|"error", …}
import init, { LiteParse, OcriaNano } from "../vendor/liteparse-wasm-2.23.3/liteparse_wasm.js";
import { toGrid, nextDpi, FIRST_DPI } from "./grid.mjs";

let ocria = null, loading = null;
const parsers = new Map();
const parserAt = dpi => {
  if (!parsers.has(dpi)) parsers.set(dpi, LiteParse.withOcriaNano({ ocrEnabled: true, outputFormat: "json", maxPages: 1, dpi }, ocria));
  return parsers.get(dpi);
};

async function load() {
  postMessage({ type: "stage", stage: "wasm" });
  await init({ module_or_path: new URL("../vendor/liteparse-wasm-2.23.3/liteparse_wasm_bg.wasm", import.meta.url) });
  postMessage({ type: "stage", stage: "models" });
  // 模型從 Hugging Face 的 v1.5.0 下載（偵測＋拉丁文＋中日韓辨識器，約 12.5 MB），LiteParse 會核對每個檔案的大小與 sha256
  ocria = await OcriaNano.fromUrl({ scripts: ["latin", "cjk"], layout: false });
}

// 圖片先畫到畫布再存成 PNG：不管原本是 JPG、WebP 或帶了什麼 dpi 資訊，LiteParse 都當成同一種（150 dpi），dpi 的換算才一致
async function normalize(bytes, mime) {
  if (!/^image\//.test(mime)) return new Uint8Array(bytes);
  const bmp = await createImageBitmap(new Blob([bytes], { type: mime }));
  const c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0);
  return new Uint8Array(await (await c.convertToBlob({ type: "image/png" })).arrayBuffer());
}

onmessage = async ({ data }) => {
  if (data.type !== "parse") return;
  try {
    loading ??= load(); await loading;
    postMessage({ type: "stage", stage: "ocr", id: data.id });
    const t = performance.now(), bytes = await normalize(data.bytes, data.mime || "");
    let dpi = FIRST_DPI, r = await parserAt(dpi).parse(bytes);
    const again = r.pages[0] && nextDpi(r.pages[0].textItems, dpi);
    if (again) { postMessage({ type: "stage", stage: "again", id: data.id }); dpi = again; r = await parserAt(dpi).parse(bytes); }
    const page = r.pages[0];
    if (!page) throw new Error("NO_PAGE");
    const items = page.textItems.map(({ text, x, y, width, height, confidence }) => ({ text, x, y, width, height, confidence }));
    postMessage({ type: "result", id: data.id, ms: Math.round(performance.now() - t), dpi, page: { width: page.width, height: page.height }, items, grid: toGrid(items) });
  } catch (e) {
    const stage = ocria ? "parse" : "load";
    if (!ocria) loading = null; // 模型沒載成功：下次再試
    postMessage({ type: "error", id: data.id, stage, message: String(e && e.message || e) });
  }
};
