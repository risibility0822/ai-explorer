// 分享前體檢：介面。所有處理都在這個分頁裡，檔案不會送到任何地方（模型檔是從 Hugging Face 下載到你的瀏覽器）。
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const E = window.CTEngine;
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const LAYER = { rules: "規則", model: "AI 模型", mine: "你的字詞" };
  const WORDS_KEY = "ep007-hide-words";
  const st = { raw: "", name: "", modelCache: new Map(), keep: new Set(), result: null, busy: false };

  const ready = fetch("rules.json").then((r) => { if (!r.ok) throw new Error("rules.json " + r.status); return r.json(); }).then(E.setRules);
  window.__qaReady = ready;

  const status = (msg, kind) => { const s = $("ctStatus"); s.textContent = msg || ""; s.dataset.kind = kind || ""; };
  const bar = (frac) => { $("ctBar").hidden = frac == null; if (frac != null) $("ctBar").firstElementChild.style.width = Math.round(frac * 100) + "%"; };
  const words = () => $("ctWords").value.split("\n").map((w) => w.trim()).filter((w) => w.length >= 2);
  try { $("ctWords").value = localStorage.getItem(WORDS_KEY) || ""; } catch {}
  const saveWords = () => { try { localStorage.setItem(WORDS_KEY, $("ctWords").value); } catch {} };

  // ---------- 輸入 ----------
  $("ctFile").addEventListener("change", async (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > 25 * 1024 * 1024) { status("這個檔案超過 25 MB。先用 head 或編輯器切一段出來再試。", "err"); return; }
    st.raw = await f.text(); st.name = f.name; $("ctPaste").value = ""; st.keep.clear();
    $("ctFileName").textContent = `已選 ${f.name}（${Math.max(1, Math.round(f.size / 1024))} KB）`;
    status("檔案讀好了，按「開始體檢」。");
  });
  $("ctPaste").addEventListener("input", () => { if ($("ctPaste").value) { st.raw = ""; st.name = ""; $("ctFileName").textContent = ""; $("ctFile").value = ""; } });
  $("ctSample").addEventListener("click", () => {
    $("ctPaste").value = window.CTSample(); st.raw = ""; st.name = "sample-session.jsonl"; st.keep.clear();
    $("ctFileName").textContent = "已載入範例（合成的 Claude Code 日誌，裡面的人、帳號、金鑰都是假的）";
    run(true);
  });
  $("ctRun").addEventListener("click", () => run(true));
  $("ctWords").addEventListener("change", () => { saveWords(); if (st.result) run(); });
  $("ctModel").addEventListener("change", () => { if (st.result) run(); });

  // ---------- 主流程：規則 → 模型 → 你的字詞 → 你說要留的放回去 ----------
  // 窄螢幕上輸入區很長：按下去先捲到狀態列（看得到下載進度），完成後捲到結果
  const narrow = () => matchMedia("(max-width: 760px)").matches;
  const goTo = (id) => { if (narrow()) $(id).scrollIntoView({ block: "start", behavior: "smooth" }); };
  async function run(scroll) {
    if (st.busy) return;
    const text = st.raw || $("ctPaste").value;
    if (!text.trim()) { status("先選一個檔案、貼上一段日誌，或按「載入範例」。", "err"); return; }
    st.busy = true; $("ctRun").disabled = true; $("ctSample").disabled = true;
    if (scroll) goTo("ctStatus");
    try {
      await ready;
      const t0 = performance.now();
      const [body, held] = E.holdPictures(text);
      const r = new E.Redactor();
      let out = r.applyStructured(body);
      let unsure = [], modelNote = "";
      if ($("ctModel").checked) {
        let got = st.modelCache.get(out);
        if (!got) {
          status("載入 AI 隱私模型…"); bar(0);
          try {
            await E.loadModel((a, b) => { status(`下載 AI 隱私模型：${(a / 1e6).toFixed(0)} / ${(b / 1e6).toFixed(0)} MB（只有第一次）`); bar(a / b); });
          } catch (err) {
            throw new Error(`模型下載失敗（${err.message}）。檢查網路後再按一次；或先取消勾選「AI 隱私模型」，只跑規則。`);
          }
          got = await E.modelValues(out, (f) => { status(`AI 模型逐段閱讀中：${Math.round(f * 100)}%`); bar(f); });
          if (st.modelCache.size > 4) st.modelCache.clear();
          st.modelCache.set(out, got);
        }
        out = r.applyValues(out, got.vals, "model");
        unsure = got.unsure;
      } else modelNote = "這次沒開 AI 模型：只有規則在找。人名、地址、帳號名稱大多要模型才抓得到。";
      out = r.applyValues(out, words().map((w) => [w, "PRIVATE"]), "mine", 2);
      // 你取消勾選的：把佔位符換回原值（在 JSON 字串裡要用跳脫過的寫法）
      const isJson = (() => { try { JSON.parse(body.split("\n").find((l) => l.trim()) || ""); return true; } catch { return false; } })();
      for (const it of r.items()) if (st.keep.has(it.value)) out = out.split(it.ph).join(isJson ? JSON.stringify(it.value).slice(1, -1) : it.value);
      const mine = new Set(words());
      const hints = E.hints(out).filter((h) => !mine.has(h.value));
      const final = E.putPictures(out, held);
      st.result = { r, final, hints, unsure, pictures: held.length, ms: performance.now() - t0, modelNote, isJson };
      render();
      status(st.result.ms < 100 ? "體檢完成，不到 0.1 秒就洗完。" : `體檢完成，花了 ${(st.result.ms / 1000).toFixed(1)} 秒。`, "ok"); bar(null);
      if (scroll) goTo("ctOut");
    } catch (err) {
      status(err.message, "err"); bar(null);
    } finally { st.busy = false; $("ctRun").disabled = false; $("ctSample").disabled = false; }
  }

  // ---------- 結果 ----------
  function render() {
    const { r, final, hints, unsure, pictures, modelNote } = st.result;
    const items = r.items();
    const count = (l) => items.filter((i) => i.layer === l && !st.keep.has(i.value)).length;
    $("ctEmpty").hidden = true; $("ctResult").hidden = false;
    $("ctNRules").textContent = count("rules"); $("ctNModel").textContent = $("ctModel").checked ? count("model") : "—";
    $("ctNMine").textContent = count("mine"); $("ctNLook").textContent = hints.length + unsure.length;
    $("ctNote").textContent = [modelNote, pictures ? `檔案裡有 ${pictures} 張圖：這裡不讀圖，圖片原樣保留，發布前自己看一遍。` : ""].filter(Boolean).join(" ");

    // 請你看一眼：漏網提示＋模型半信半疑的
    const look = [...hints.map((h) => ({ value: h.value, why: h.why })), ...unsure.map((u) => ({ value: u.value, why: `AI 模型覺得可能是${u.label}（${Math.round(u.score * 100)}%，不到 50% 所以沒換）` }))].filter((x, i, all) => all.findIndex((y) => y.value === x.value) === i);
    $("ctLookWrap").hidden = !look.length;
    $("ctLook").innerHTML = look.slice(0, 30).map((x, i) => `<li><span class="demo-val">${esc(x.value)}</span><span class="demo-why">${esc(x.why)}</span><button type="button" data-add="${i}">加入必藏</button></li>`).join("");
    $("ctLook").querySelectorAll("[data-add]").forEach((b) => b.addEventListener("click", () => {
      const v = look[+b.dataset.add].value; const ws = words(); if (!ws.includes(v)) $("ctWords").value = [...ws, v].join("\n");
      saveWords(); run();
    }));

    // 換掉的清單
    $("ctListN").textContent = items.length;
    $("ctList").innerHTML = items.map((it, i) => `<tr><td><label class="demo-chk"><input type="checkbox" data-i="${i}" ${st.keep.has(it.value) ? "" : "checked"} aria-label="換掉 ${esc(it.shown)}"></label></td><td><code class="demo-ph">${esc(it.ph)}</code></td><td class="demo-val">${esc(it.shown)}</td><td class="demo-layer">${LAYER[it.layer]}</td><td class="demo-times">${it.times}</td></tr>`).join("");
    $("ctList").querySelectorAll("input[data-i]").forEach((c) => c.addEventListener("change", () => {
      const v = items[+c.dataset.i].value; if (c.checked) st.keep.delete(v); else st.keep.add(v); run();
    }));

    // 預覽（清洗後的樣子，佔位符依層上色）
    const lay = new Map(items.map((i) => [i.ph, i.layer]));
    const shown = final.length > 30000 ? final.slice(0, 30000) : final;
    $("ctPreview").innerHTML = esc(shown).replace(/\[[A-Z_]+_\d+\]/g, (m) => `<mark class="demo-m demo-m-${lay.get(m) || "rules"}">${m}</mark>`) + (final.length > 30000 ? "\n…（預覽只顯示前 30000 字，下載的檔案是完整的）" : "");
  }

  // ---------- 帶走 ----------
  const download = (name, text, type) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); };
  const base = () => (st.name || "session.jsonl").replace(/\.(jsonl|json|txt|log)$/i, "");
  $("ctDl").addEventListener("click", () => { if (st.result) download(base() + ".cleaned" + (st.result.isJson ? ".jsonl" : ".txt"), st.result.final, "application/x-ndjson"); });
  $("ctCopy").addEventListener("click", async () => {
    if (!st.result) return;
    try { await navigator.clipboard.writeText(st.result.final); $("ctCopy").textContent = "已複製"; } catch { $("ctCopy").textContent = "請手動選取預覽"; }
    setTimeout(() => ($("ctCopy").textContent = "複製清洗後的內容"), 1600);
  });
  $("ctReport").addEventListener("click", () => {
    if (!st.result) return;
    const { r, hints, unsure } = st.result, items = r.items().filter((i) => !st.keep.has(i.value));
    const lines = ["分享前體檢報告（不含原值，可以跟檔案一起附上）", `日期：${new Date().toISOString().slice(0, 10)}`,
      `規則 ${items.filter((i) => i.layer === "rules").length} 個、AI 模型 ${items.filter((i) => i.layer === "model").length} 個、你的字詞 ${items.filter((i) => i.layer === "mine").length} 個值被換成佔位符。`,
      `沒處理、留給人看的：漏網提示 ${hints.length} 個、模型半信半疑 ${unsure.length} 個。`, "",
      ...items.map((i) => `${i.ph}\t${LAYER[i.layer]}\t出現 ${i.times} 次`), "",
      "提醒：這是原型。commontraces 的 cli 另外還有 gitleaks 一層，這裡沒有。金鑰被貼進對話過就當它外洩了：去換一把新的。"];
    download(base() + ".report.txt", lines.join("\n") + "\n", "text/plain");
  });
})();
