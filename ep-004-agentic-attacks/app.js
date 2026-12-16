/* 日誌健檢的畫面：讀日誌（檔案、貼上、範例）→ 分批檢查（不卡畫面）→ 分組列出命中 → 帶走 CSV 與 nginx 片段。
   檢查本身在 engine.js；這裡只管輸入、進度、畫面。日誌裡的字串一律用 textContent，不用 innerHTML。 */
{
const AAD = window.AAD;
const $ = id => document.getElementById(id);
const REPO = "https://github.com/ThreatDefence/agentic-attack-detections";
const MAX_HITS = 20000;      // ponytail: 最多保存 2 萬筆命中（CSV 與畫面用）；計數不受限。要更多就改成邊掃邊寫檔
const SHOW_FIRST = 5, SHOW_MAX = 100, SHOW_CARDS = 5;   // 每組先列 5 項，每項點開看 5 行
const CONF = { high: "高", medium: "中", low: "低" };
const FMT = {
  combined: "nginx／Apache 預設格式", common: "最舊的通用格式（沒有 User-Agent 和 Referer）", vhost_combined: "Apache 含網域格式",
  caddy_json: "Caddy JSON", sigma_jsonl: "Sigma 欄位的 JSON Lines", unknown: "認不得的格式"
};
const FIELD = { "cs-headers": "瀏覽器附帶的資訊（標頭）", "cs-host": "網域（Host）", "cs-referer": "Referer", "cs-user-agent": "User-Agent", "cs-method": "請求方法", "cs-uri-stem": "路徑", "cs-uri-query": "查詢字串", "sc-status": "狀態碼" };
const LEVEL = { critical: ["極高", 4], high: ["高", 3], medium: ["中", 2], low: ["低", 1], informational: ["資訊", 0] };
const UA_FIELDS = new Set(["cs-user-agent", "c-useragent"]);

const S = { rules: null, ind: null, idx: null, runs: 0, busy: false, error: false, token: 0, result: null };
window.__demo = { get runs() { return S.runs; }, get busy() { return S.busy; }, get error() { return S.error; }, get result() { return S.result; } };

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const safeUrl = u => (/^https?:\/\//i.test(u || "") ? u : null);
const cut = (s, n) => (s == null ? "" : s.length > n ? s.slice(0, n) + "…" : s);
const tick = () => new Promise(r => setTimeout(r, 0));
const ruleUrl = r => `${REPO}/blob/${S.rules.commit}/${r.file.split("/").map(encodeURIComponent).join("/")}`;

// ───────── 載入規則與指標 ─────────
window.__qaReady = Promise.all([fetch("data/rules.json").then(r => r.json()), fetch("data/indicators.json").then(r => r.json())]).then(([rules, ind]) => {
  S.rules = rules; S.ind = ind; S.idx = AAD.buildIndex(ind.items);
  setStatus("");
  if (pending) { const p = pending; pending = null; p(); }
}).catch(e => { setStatus("規則檔載入失敗：" + e.message, true); throw e; });
let pending = null;   // 規則還沒載好就按了：載好再跑

function setStatus(msg, err) { const s = $("demoStatus"); s.textContent = msg; s.classList.toggle("err", !!err); }
function setProgress(p) { const b = $("demoBar"); b.hidden = p == null; if (p != null) { b.firstElementChild.style.width = Math.round(p * 100) + "%"; b.setAttribute("aria-valuenow", Math.round(p * 100)); } }

// ───────── 讀入：每次最多 500 行一批 ─────────
async function* chunksOfText(text) {
  const lines = text.split(/\r?\n/);
  if (lines[lines.length - 1] === "") lines.pop();   // 結尾的換行不算一行
  for (let i = 0; i < lines.length; i += 500) yield { lines: lines.slice(i, i + 500), progress: Math.min(1, (i + 500) / lines.length) };
}
async function* chunksOfFile(file) {
  const reader = file.stream().getReader(), dec = new TextDecoder("utf-8");
  let carry = "", read = 0, out = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (value) { read += value.length; carry += dec.decode(value, { stream: true }); }
    if (done) carry += dec.decode();
    const parts = carry.split(/\r?\n/);
    carry = done ? "" : parts.pop();
    if (done && parts[parts.length - 1] === "") parts.pop();
    for (const p of parts) out.push(p);
    if (out.length >= 500 || done) {
      if (out.length || done) yield { lines: out, progress: done ? 1 : Math.min(0.99, read / Math.max(1, file.size)) };
      out = [];
    }
    if (done) return;
  }
}

// ───────── 檢查 ─────────
async function scan(source, label, scroll) {
  if (!S.rules) { pending = () => scan(source, label, scroll); setStatus("規則還在載入…"); return; }
  const me = ++S.token;
  S.busy = true; S.error = false; S.result = null;
  $("demoOut").hidden = true; $("demoEmpty").hidden = false;
  setStatus("正在檢查…"); setProgress(0);
  const gen = source.file ? chunksOfFile(source.file) : chunksOfText(source.text);
  const rules = S.rules.rules;
  let fmt = null, active = [], skipped = [], present = null;
  let lineNo = 0, parsed = 0, unparsed = 0, flagged = 0, clueLines = 0;
  const ips = new Set(), clueIps = new Set(), hits = [], byKey = new Map();
  let total = 0, truncated = false;
  const add = (key, make, hit) => {
    let g = byKey.get(key);
    if (!g) { g = Object.assign(make(), { count: 0, hits: [] }); byKey.set(key, g); }
    g.count++; total++;
    if (hits.length < MAX_HITS) { g.hits.push(hit); hits.push(hit); } else truncated = true;
  };
  try {
    for await (const chunk of gen) {
      if (me !== S.token) return;   // 有人換了輸入：這一次作廢
      if (fmt === null) {
        fmt = AAD.detectFormat(chunk.lines);
        if (fmt === "unknown") break;
        present = AAD.presentFields(chunk.lines, fmt);
        active = rules.filter(r => AAD.ruleCheckable(r, present));
        skipped = rules.filter(r => !AAD.ruleCheckable(r, present));
        $("demoFmt").replaceChildren(document.createTextNode("認出的格式："), el("b", null, FMT[fmt]));
      }
      for (const line of chunk.lines) {
        lineNo++;
        if (!line.trim()) continue;
        const ev = AAD.parseLine(line, fmt);
        if (!ev) { unparsed++; continue; }
        parsed++;
        let any = false, clue = false;
        const room = hits.length < MAX_HITS;
        const hit = kind => ({ line: lineNo, time: ev.time || "", ip: ev["c-ip"] || "", method: ev["cs-method"] || "", uri: cut(ev["c-uri"], 300), status: ev["sc-status"] == null ? "" : ev["sc-status"], ua: cut(ev["cs-user-agent"], 200), kind });
        for (const r of active) {
          if (!AAD.evalRule(r, ev)) continue;
          any = true;
          add("r:" + r.id, () => ({ kind: "rule", rule: r }), Object.assign(hit("rule"), { rule: r, frags: room ? AAD.fragments(r, ev) : [] }));
        }
        for (const m of AAD.matchIndicators(ev, S.idx)) {
          const it = m.item;
          if (m.tier === "indicator") { any = true; add("i:" + it.type + ":" + it.value, () => ({ kind: "indicator", item: it, exact: AAD.isExact(S.idx, it) }), Object.assign(hit("indicator"), { item: it, frags: [it.value] })); }
          else { clue = true; add("c:" + it.type + ":" + it.value, () => ({ kind: "clue", item: it, exact: AAD.isExact(S.idx, it) }), Object.assign(hit("clue"), { item: it, frags: it.type === "ipv4" ? [] : [it.value] })); }
        }
        if (any) { flagged++; ips.add(ev["c-ip"] || ""); }
        if (clue) { clueLines++; clueIps.add(ev["c-ip"]); }
      }
      setProgress(chunk.progress); setStatus(`正在檢查… 已讀 ${lineNo.toLocaleString()} 行`);
      await tick();
    }
  } catch (e) {
    if (me !== S.token) return;
    S.busy = false; S.error = true; setProgress(null); setStatus("讀檔失敗：" + e.message, true); return;
  }
  if (me !== S.token) return;
  setProgress(null); S.busy = false;
  if (fmt === null || fmt === "unknown") {
    S.error = true;
    $("demoFmt").textContent = fmt === null ? "沒有讀到任何行。" : "認不得這個格式。";
    setStatus(fmt === null ? "這份輸入是空的。" : "認不得這個格式。支援：nginx／Apache 的 combined 與 common、Apache vhost_combined、Caddy JSON，以及已經是 Sigma 欄位名稱的 JSON Lines。", true);
    return;
  }
  S.runs++;
  S.result = { label, fmt, lines: lineNo, parsed, unparsed, flagged, flaggedIps: ips.size, clueLines, clueIps: clueIps.size, checked: active.length, skipped: skipped.length, total, truncated, hits, groups: [...byKey.values()], skippedRules: skipped, present: [...present] };
  setStatus(`檢查完了：${label}，讀了 ${lineNo.toLocaleString()} 行。`);
  render(S.result);
  // 窄螢幕：結果在輸入下面，跑完把結果帶到眼前（只有按鈕或選檔觸發時；打字貼上時不搶畫面）
  if (scroll && matchMedia("(max-width:899px)").matches) $("demoResultHead").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth", block: "start" });
}

// ───────── 畫面 ─────────
const sortGroups = (a, b) => ((LEVEL[(b.rule || {}).level] || [0, 0])[1] - (LEVEL[(a.rule || {}).level] || [0, 0])[1]) || b.count - a.count;

function sectionOf(g) {
  if (g.kind === "clue") return "clue";
  if (g.kind === "indicator") return "ioc";
  return g.rule.group;   // framework | behavior | general
}
const SECTIONS = [
  ["framework", "已公開的 AI 攻擊工具", "規則是照某個攻擊工具留下的痕跡（自報的名稱、探測的網址）寫的。"],
  ["behavior", "AI 助理的行為", "不是某個攻擊工具，而是 AI 助理幫人做事時留下的痕跡：索取設定檔、命令列工具讀網頁、往映像庫寫東西，各一種。"],
  ["general", "一般攻擊手法", "任何攻擊者都會做的事，不一定是 AI。"],
  ["ioc", "公開報告列出的指標", "別人通報過的 User-Agent 與網址片段，拿來比對你的日誌。"]
];

// 把命中的片段用 <mark> 標出來（找不到、被截掉的就不標）
function marked(parent, text, frags) {
  const low = text.toLowerCase(), r = [];
  for (const f of frags || []) { const i = f ? low.indexOf(f.toLowerCase()) : -1; if (i >= 0) r.push([i, i + f.length]); }
  r.sort((x, y) => x[0] - y[0]);
  const m = [];
  for (const x of r) { const l = m[m.length - 1]; if (l && x[0] <= l[1]) l[1] = Math.max(l[1], x[1]); else m.push([...x]); }
  let pos = 0;
  for (const [s, e] of m) { if (s > pos) parent.append(text.slice(pos, s)); parent.append(el("mark", null, text.slice(s, e))); pos = e; }
  if (pos < text.length) parent.append(text.slice(pos));
  return parent;
}

function lineItem(h) {
  const li = el("li");
  const head = el("div", "h");
  head.append(el("span", "ln", "#" + h.line));
  if (h.time) head.append(el("span", null, h.time));
  head.append(marked(el("span"), h.ip, h.kind === "clue" && h.item.type === "ipv4" ? [h.ip] : []));
  if (h.status !== "") head.append(el("span", null, String(h.status)));
  const rq = marked(el("span", "rq"), (h.method ? h.method + " " : "") + h.uri, h.frags);
  li.append(head, rq);
  if (h.ua) { const ua = el("span", "ua"); ua.append("User-Agent："); marked(ua, h.ua, h.frags); li.append(ua); }
  return li;
}

// 規則標題的中文（一般手法與 AI 助理這兩組只有 9 條，手寫；框架專屬的規則用「<框架> 的…」自動推）
const ZH = {
  "db776558-1bca-5ae6-abc9-be4454830251": "AI 助理的設定檔或憑證檔，被向網站索取",
  "4577e6ef-bed6-54e3-8414-5970cd3a36da": "AI 助理的命令列工具讀網頁時的自報名稱",
  "5d869fd4-60e2-5f21-a676-2ddb7b511c66": "往容器映像庫寫入攻擊 agent 命名的映像",
  "ab9714e8-5e93-5834-aab2-cda9b16d810e": "用雙重編碼或反斜線繞過防護的路徑穿越",
  "78ba682f-dd9b-592c-a387-3bd2c619e06b": "網址參數帶沒簽名的 JWT（alg none）",
  "ddedefcd-de57-50e3-85d7-7c3d37d76a70": "從外部呼叫 Next.js 的重新驗證或草稿 API",
  "b35adb1f-942d-5f58-9285-b6e6338ba7bd": "上傳資料夾裡的 PHP 檔被成功執行",
  "83ea3921-fe34-58ae-b87a-c4a5773627c2": "網址參數裡帶雲端中繼資料或本機位址（SSRF）",
  "11edf1dc-e52b-55f2-9d08-db9c563701b6": "有人請求 WSUS 的管理或同步服務"
};

// 標題：指標與線索用「比對到的字串」；規則用中文標題
function cardTitle(g) {
  if (g.kind === "rule") {
    const r = g.rule;
    if (ZH[r.id]) return ZH[r.id];
    const w = (r.framework || "AI 助理") + (/[\x00-\x7f]$/.test(r.framework || "AI 助理") ? " " : "");   // 英文名字後面空一格，中文的不空
    const ua = r.fields.filter(f => UA_FIELDS.has(f)).length;
    return ua === 0 ? `${w}的探測路徑或參數` : ua === r.fields.length ? `${w}的自報名稱` : `${w}的名稱與探測路徑`;
  }
  const it = g.item;
  if (it.type === "ipv4") return "IP 位址 " + it.value;
  if (it.type === "user_agent") return "自報名稱" + (g.exact ? "就是 " : "是 ") + it.value;
  return "網址含 " + it.value;
}

function hitCard(g) {
  const card = el("details", "demo-hit");
  const sum = el("summary"), meta = el("div", "meta"), links = el("p", "meta");
  let sub, link, linkText;
  if (g.kind === "rule") {
    const lv = LEVEL[g.rule.level] || [g.rule.level || "?", 0];
    sub = g.rule.title;
    meta.append(el("span", "demo-lv " + (g.rule.level || ""), (lv[1] >= 3 ? "▲ " : lv[1] === 2 ? "● " : "○ ") + "嚴重度" + lv[0]));
    link = ruleUrl(g.rule); linkText = "規則原文（GitHub）";
  } else {
    const it = g.item;
    sub = (it.framework ? it.framework + " 的" : "") + "公開指標" + (it.source ? "，" + it.source : "");
    meta.append(el("span", "demo-lv", "信心" + (CONF[it.confidence] || "?")));
    if (it.reported) meta.append(el("span", null, "通報日 " + it.reported));
    link = safeUrl(it.source_url); linkText = "出處：" + (it.source || "來源");
  }
  meta.append(el("span", null, "共 " + g.count.toLocaleString() + " 行"));
  sum.append(el("h5", null, cardTitle(g)), el("p", "sub", sub), meta);
  card.append(sum);
  if (link) { const a = el("a", null, linkText); a.href = link; a.target = "_blank"; a.rel = "noopener noreferrer"; links.append(a); card.append(links); }
  const ol = el("ol", "demo-lines");
  const shown = Math.min(g.hits.length, SHOW_FIRST);
  for (let i = 0; i < shown; i++) ol.append(lineItem(g.hits[i]));
  card.append(ol);
  const rest = Math.min(g.hits.length, SHOW_MAX) - shown;
  if (rest > 0) {
    const b = el("button", "demo-more", `再看 ${rest} 行${g.count > SHOW_MAX ? `（共 ${g.count.toLocaleString()} 行，畫面只列前 ${SHOW_MAX} 行，其餘在 CSV）` : ""}`);
    b.type = "button";
    b.addEventListener("click", () => { for (let i = shown; i < shown + rest; i++) ol.append(lineItem(g.hits[i])); b.remove(); });
    card.append(b);
  }
  return card;
}

function render(R) {
  $("demoEmpty").hidden = true; $("demoOut").hidden = false;
  const sum = $("demoSum"); sum.replaceChildren();
  const item = (cls, dt, dd, unit) => { const d = el("div", cls); const v = el("dd", "num", dd); if (unit) v.append(el("small", null, unit)); d.append(el("dt", null, dt), v); sum.append(d); };
  item("big" + (R.flagged > 0 ? " hot" : ""), "標出", R.flagged.toLocaleString(), "行");
  item("", "讀了", R.lines.toLocaleString(), R.unparsed ? `行（${R.unparsed} 行讀不懂）` : "行");
  item("", "涉及 IP", R.flaggedIps.toLocaleString(), "個");
  item("", "檢查規則", `${R.checked} / ${R.checked + R.skipped}`, R.skipped ? `${R.skipped} 條缺欄位` : "");

  const v = $("demoVerdict"); v.replaceChildren();
  const matched = R.groups.filter(g => g.kind !== "clue").length;
  const clueN = R.groups.filter(g => g.kind === "clue").length;
  if (R.flagged === 0) {
    v.append(el("b", null, "沒有命中。"), document.createTextNode(`這份日誌的 ${R.parsed.toLocaleString()} 行裡，沒有一行符合 ${R.checked} 條已檢查的規則或可靠的公開指標。`
      + (R.skipped ? `另外 ${R.skipped} 條規則需要這份日誌沒有的欄位，沒有檢查（見下面）。` : "")
      + "沒命中只代表沒看到已公開的痕跡，不代表沒被打過。"));
  } else {
    v.append(el("b", null, `符合 ${matched} 條規則或指標。`), document.createTextNode("命中不等於被入侵：請對照其他活動再判斷。"
      + (R.truncated ? `命中太多，畫面與 CSV 只保存前 ${MAX_HITS.toLocaleString()} 筆（共 ${R.total.toLocaleString()} 筆）。` : "")));
  }
  if (clueN) v.append(document.createTextNode(`另有 ${R.clueLines.toLocaleString()} 行只算線索，沒算進標出的行（見下面）。`));

  // 帶走
  R.snippet = nginxSnippet(R);
  $("dlCsv").disabled = R.hits.length === 0;
  $("cpNginx").disabled = !R.snippet.count;
  $("cpNginx").textContent = "複製 nginx 封鎖片段";
  $("demoSnipWrap").hidden = !R.snippet.count;
  $("demoSnippet").textContent = R.snippet.text;

  // 命中分組
  const box = $("demoHits"); box.replaceChildren();
  for (const [key, name, note] of SECTIONS) {
    const gs = R.groups.filter(g => sectionOf(g) === key).sort(sortGroups);
    if (!gs.length) continue;
    const sec = el("div", "demo-grp");
    sec.append(el("h4", null, `${name}（${gs.length} 項）`), el("p", null, note));
    gs.forEach((g, i) => { const c = hitCard(g); c.hidden = i >= SHOW_CARDS; sec.append(c); });
    if (gs.length > SHOW_CARDS) {
      const b = el("button", "demo-more", `再看 ${gs.length - SHOW_CARDS} 項`); b.type = "button";
      b.addEventListener("click", () => { sec.querySelectorAll(".demo-hit[hidden]").forEach(c => { c.hidden = false; }); b.remove(); });
      sec.append(b);
    }
    box.append(sec);
  }
  const clues = R.groups.filter(g => g.kind === "clue").sort((a, b) => b.count - a.count);
  if (clues.length) {
    const d = el("details", "demo-clues");
    d.append(el("summary", null, `只是線索（信心不夠高）：${clues.length} 項、${R.clueLines.toLocaleString()} 行`));
    d.append(el("p", null, "網址片段要信心「高」、User-Agent 要信心不是「低」才算標出，其餘和公開報告裡出現過的 IP 位址一律只算線索。線索不算標出的行，不進 nginx 封鎖片段；CSV 裡會註明是線索。IP 可能是雲端主機，早就換人用了。"));
    for (const g of clues.slice(0, 50)) d.append(hitCard(g));
    if (clues.length > 50) d.append(el("p", "demo-more-note", `還有 ${clues.length - 50} 項沒列出，完整的在 CSV。`));
    box.append(d);
  }

  // 沒檢查的規則
  const sk = $("demoSkipped");
  sk.hidden = R.skipped === 0;
  if (R.skipped) {
    const miss = new Map();
    for (const r of R.skippedRules) for (const f of r.fields) if (!R.present.includes(f)) miss.set(f, (miss.get(f) || 0) + 1);
    $("demoSkipSum").textContent = `這份日誌缺欄位，無法檢查：${R.skipped} 條規則（不是「沒命中」）`;
    const body = $("demoSkipBody"); body.replaceChildren();
    body.append(el("p", null, "缺的欄位：" + [...miss].map(([f, n]) => `${FIELD[f] || f}（${n} 條規則）`).join("、") + "。"));
    const ul = el("ul");
    for (const r of R.skippedRules) ul.append(el("li", null, r.title));
    body.append(ul);
  }
}

// ───────── 帶走：CSV 與 nginx 片段 ─────────
// CSV：日誌是攻擊者寫得出來的，開頭是 = + - @ 的欄位在試算表裡會被當公式，前面補一個 '
const csvCell = v => { let s = String(v == null ? "" : v); if (/^[=+\-@\t\r]/.test(s) && s !== "-") s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };

function csvOf(R) {
  const rows = [["line", "time", "ip", "method", "uri", "status", "ua", "kind", "rule_id", "title", "framework", "level", "source_url"]];
  for (const h of R.hits) {
    if (h.kind === "rule") rows.push([h.line, h.time, h.ip, h.method, h.uri, h.status, h.ua, "rule", h.rule.id, h.rule.title, h.rule.framework || "", h.rule.level || "", ruleUrl(h.rule)]);
    else rows.push([h.line, h.time, h.ip, h.method, h.uri, h.status, h.ua, h.kind, h.item.type + ":" + h.item.value, h.item.context || "", h.item.framework || "", h.item.confidence || "", h.item.source_url || ""]);
  }
  return "﻿" + rows.map(r => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

// nginx：只放「證據就是 User-Agent 本身」的：只看 User-Agent 的規則命中的那串，和高、中信心的 User-Agent 指標。
// 一般瀏覽器長相（Mozilla/5.0 (…）的 UA 一律不放：擋它會擋到所有用同一版瀏覽器的訪客。線索不放。
// 為了不用處理 nginx 設定檔的跳脫規則：UA 裡的「.」寫成 \.，其他不是英數字、空白、_ / : , = - 的字元換成 "." 通配（比原文稍寬、但不會破壞設定檔）
const BROWSERISH = /^Mozilla\/5\.0 \(/;
const ngxPattern = (ua, anchor) => "~*" + (anchor ? "^" : "") + ua.split(/[^\x00-\x7f]+/).map(p => p.replace(/[^A-Za-z0-9 _\/:,=-]/g, c => (c === "." ? "\\." : "."))).join(".*") + (anchor ? "$" : "");
function nginxSnippet(R) {
  const seen = new Map();   // pattern → 為什麼
  const put = (pat, why) => { if (!seen.has(pat) && seen.size < 100) seen.set(pat, why.replace(/\s+/g, " ")); };
  for (const h of R.hits) {
    const ua = (h.ua || "").trim();
    const usable = ua && ua !== "-" && ua.length < 200 && !BROWSERISH.test(ua);   // 被截斷的長 UA 也不做
    if (h.kind === "rule") {
      if (usable && h.rule.fields.every(f => UA_FIELDS.has(f))) put(ngxPattern(ua, true), h.rule.title);
    } else if (h.kind === "indicator" && h.item.type === "user_agent") {
      const v = h.item.value;
      if (usable) put(ngxPattern(ua, true), "公開指標：" + v);
      else if (v.length >= 8 && !BROWSERISH.test(v)) put(ngxPattern(v, false), "公開指標：" + v);   // 日誌那行是瀏覽器長相，只放指標本身
    }
  }
  const commit = S.rules.commit.slice(0, 7);
  const head = [`# 起點而已，貼進去之前請逐行檢查：命中不等於被入侵，可能誤擋。`, `# 由日誌健檢依 ThreatDefence/agentic-attack-detections（MIT）規則 commit ${commit} 產生，只用到這份日誌裡命中的 User-Agent；一般瀏覽器的 UA 與線索不放。`];
  if (!seen.size) return { count: 0, text: head.join("\n") + "\n# 這份日誌沒有可以做成 User-Agent 封鎖的命中。\n" };
  const body = [...seen].map(([pat, why]) => `    "${pat}" 1;   # ${why}`);
  const text = [...head, "# 放在 http { } 裡：", "map $http_user_agent $aad_block {", "    default 0;", ...body, "}", "# 放在 server { } 裡：", "if ($aad_block) { return 403; }", ""].join("\n");
  return { count: seen.size, text };
}

function download(name, text, type) {
  const a = el("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
$("dlCsv").addEventListener("click", () => S.result && download("aad-report.csv", csvOf(S.result), "text/csv;charset=utf-8"));
$("cpNginx").addEventListener("click", async () => {
  const b = $("cpNginx"), t = $("demoSnippet").textContent;
  try { await navigator.clipboard.writeText(t); b.textContent = "已複製"; } catch (e) { $("demoSnipWrap").open = true; const r = document.createRange(); r.selectNodeContents($("demoSnippet")); const s = getSelection(); s.removeAllRanges(); s.addRange(r); b.textContent = "請手動複製（已選取）"; }
  setTimeout(() => { b.textContent = "複製 nginx 封鎖片段"; }, 2200);
});

// ───────── 輸入 ─────────
function reset() {
  S.token++; S.busy = false; S.error = false; S.result = null;
  $("demoOut").hidden = true; $("demoEmpty").hidden = false; setProgress(null); setStatus("");
  $("demoFmt").textContent = "還沒有日誌。";
}
async function fromFile(file) {
  if (/\.(gz|tgz|zip|bz2|xz)$/i.test(file.name)) { reset(); S.error = true; setStatus("原型還不能讀壓縮檔：請先解壓縮（gunzip access.log.gz）再放進來。", true); return; }
  $("demoText").value = "";
  $("demoFmt").textContent = `讀取 ${file.name}（${(file.size / 1048576).toFixed(file.size > 1048576 ? 1 : 2)} MB）…`;
  await scan({ file }, file.name, true);
}
async function fromText(label, scroll) {
  const text = $("demoText").value;
  if (!text.trim()) { reset(); return; }
  await scan({ text }, label || "貼上的文字", scroll);
}

$("demoFile").addEventListener("change", e => { const f = e.target.files[0]; if (f) fromFile(f); e.target.value = ""; });
const drop = $("demoDrop");
for (const t of ["dragenter", "dragover"]) drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add("over"); });
for (const t of ["dragleave", "drop"]) drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove("over"); });
drop.addEventListener("drop", e => { const f = e.dataTransfer && e.dataTransfer.files[0]; if (f) fromFile(f); });

// 貼上：輸入法選字中不跑（compositionstart～compositionend），停手 0.6 秒後才檢查
let timer = null, composing = false;
const later = () => { clearTimeout(timer); timer = setTimeout(() => { if (!composing) fromText(); }, 600); };
$("demoText").addEventListener("compositionstart", () => { composing = true; clearTimeout(timer); });
$("demoText").addEventListener("compositionend", () => { composing = false; later(); });
$("demoText").addEventListener("input", e => { if (!e.isComposing && !composing) later(); });

$("demoSample").addEventListener("click", async () => {
  setStatus("載入範例…");
  try {
    const t = await (await fetch("samples/sample-access.log")).text();
    $("demoText").value = t;
    await fromText("範例（合成日誌）", true);
  } catch (e) { S.error = true; setStatus("範例載入失敗：" + e.message, true); }
});
$("demoClear").addEventListener("click", () => { $("demoText").value = ""; reset(); });
}
