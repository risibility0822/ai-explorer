// 在背景執行緒用 Pyodide（瀏覽器裡的 Python）跑原版 sprite-stacking 的 views_to_slices.py，畫面才不會卡住。
// 收：{type:"run", id, bytes, args}；回：{type:"stage"|"result"|"error", …}
import { loadPyodide } from "../vendor/pyodide-314.0.8/pyodide.mjs";

let py = null, loading = null;

async function load() {
  postMessage({ type: "stage", stage: "python" });
  py = await loadPyodide({ indexURL: new URL("../vendor/pyodide-314.0.8/", import.meta.url).href });
  postMessage({ type: "stage", stage: "packages" });
  await py.loadPackage(["numpy", "pillow"]);
  // 原版程式會讀同資料夾的 viewer.html 當互動檢視器的範本，兩個一起放進 /sts/
  py.FS.mkdirTree("/sts");
  for (const f of ["views_to_slices.py", "viewer.html"])
    py.FS.writeFile("/sts/" + f, await (await fetch(new URL("sts/" + f, import.meta.url))).text());
}

const RUN = `
import sys, runpy
sys.argv = list(ARGS)
try:
    runpy.run_path("/sts/views_to_slices.py", run_name="__main__")
except SystemExit as e:
    if e.code not in (0, None): raise
`;

onmessage = async ({ data }) => {
  if (data.type !== "run") return;
  let log = "";
  try {
    loading ??= load(); await loading;
    postMessage({ type: "stage", stage: "carve", id: data.id });
    for (const f of ["/slices.png", "/check.png", "/viewer.html"]) { try { py.FS.unlink(f); } catch (e) { /* 第一次沒有 */ } }
    py.FS.writeFile("/in.png", new Uint8Array(data.bytes));
    py.setStdout({ batched: s => { log += s + "\n"; } });
    py.setStderr({ batched: s => { log += s + "\n"; } });
    py.globals.set("ARGS", py.toPy(["views_to_slices.py", "/in.png", "/slices.png", "--preview", "/check.png", "--html", "/viewer.html", ...data.args]));
    const t = performance.now();
    await py.runPythonAsync(RUN);
    const ms = Math.round(performance.now() - t);
    const slices = py.FS.readFile("/slices.png"), check = py.FS.readFile("/check.png");
    const html = py.FS.readFile("/viewer.html", { encoding: "utf8" });
    postMessage({ type: "result", id: data.id, ms, log, slices, check, html }, [slices.buffer, check.buffer]);
  } catch (e) {
    if (!py) loading = null; // Python 沒載成功：下次再試
    const msg = String(e && e.message || e);
    // Python 的錯誤訊息最後一行才是重點（前面是呼叫堆疊）
    const last = msg.trim().split("\n").filter(Boolean).pop() || msg;
    postMessage({ type: "error", id: data.id, stage: py ? "carve" : "load", message: last, log });
  }
};
