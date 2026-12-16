// indicator_fp.py 的另一半：用 engine.js 比對事件，並用「舊邏輯」（修正前的 matchIndicators）算同一批事件來對照。
// 用法：node indicator_fp_node.js <job.json> <out.json>；job = {lines:[combined 格式的行], benign:[事件]}
const fs = require("fs"), path = require("path");
const AAD = require(path.join(__dirname, "..", "engine.js"));
const root = path.join(__dirname, "..");
const rules = JSON.parse(fs.readFileSync(path.join(root, "data", "rules.json"), "utf8")).rules;
const items = JSON.parse(fs.readFileSync(path.join(root, "data", "indicators.json"), "utf8")).items;
const job = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const idx = AAD.buildIndex(items);

// 修正前的邏輯：User-Agent 與網址指標一律子字串、一律算「標出」；IP 是線索
function oldMatch(ev) {
  const out = [];
  const ua = ev["cs-user-agent"] != null ? String(ev["cs-user-agent"]).toLowerCase() : null;
  if (ua) for (const it of items) if (it.type === "user_agent" && ua.includes(it.value.toLowerCase())) out.push({ tier: "indicator", item: it });
  const uri = ev["c-uri"] != null ? String(ev["c-uri"]) : null;
  if (uri) for (const it of items) if (it.type === "uri_string" && uri.includes(it.value)) out.push({ tier: "indicator", item: it });
  if (ev["c-ip"] != null) for (const it of items) if (it.type === "ipv4" && it.value === ev["c-ip"]) out.push({ tier: "clue", item: it });
  return out;
}

// 第一輪審查後的邏輯（只有信心 low 或上游說是常見單字的才降成線索）：只用在「第二輪審查後新增的測試組」做對照
const EXACT = /\bexact user[- ]?agent\b|match the whole|whole (user|header)/i, WEAK_URI = /common word|\bgeneric\b|common path/i;
function round1Match(ev) {
  const out = [];
  const ua = ev["cs-user-agent"] != null ? String(ev["cs-user-agent"]).toLowerCase() : null;
  const uri = ev["c-uri"] != null ? String(ev["c-uri"]) : null;
  for (const it of items) {
    if (it.type === "user_agent" && ua && (EXACT.test(it.context || "") ? ua === it.value.toLowerCase() : ua.includes(it.value.toLowerCase()))) out.push({ tier: it.confidence === "low" ? "clue" : "indicator", item: it });
    else if (it.type === "uri_string" && uri && uri.includes(it.value)) out.push({ tier: it.confidence === "low" || WEAK_URI.test(it.context || "") ? "clue" : "indicator", item: it });
  }
  return out;
}

function run(events, present) {
  const active = rules.filter(r => AAD.ruleCheckable(r, present));
  const rows = [];
  for (const ev of events) {
    const ruleHits = active.filter(r => AAD.evalRule(r, ev)).map(r => ({ id: r.id, title: r.title }));
    const nu = AAD.matchIndicators(ev, idx), od = oldMatch(ev), r1 = round1Match(ev);
    const key = m => m.item.type + ":" + m.item.value;
    rows.push({
      ua: ev["cs-user-agent"] || "", uri: ev["c-uri"] || "",
      rules: ruleHits,
      oldCounted: od.filter(m => m.tier === "indicator").map(key), oldClue: od.filter(m => m.tier === "clue").map(key),
      round1Counted: r1.filter(m => m.tier === "indicator").map(key),
      newCounted: nu.filter(m => m.tier === "indicator").map(key), newClue: nu.filter(m => m.tier === "clue").map(key),
    });
  }
  return { checkableRules: active.length, rows };
}

const lines = job.lines;
const fmt = AAD.detectFormat(lines);
const present = AAD.presentFields(lines, fmt);
const events = lines.map(l => AAD.parseLine(l, fmt));
const heldFmt = AAD.detectFormat(job.heldout);
const heldEvents = job.heldout.map(l => AAD.parseLine(l, heldFmt));
// 乾淨流量是 Sigma 欄位的事件：跟 parity.py 一樣，所有規則都評估（缺的欄位就是沒有）
const allFields = new Set(rules.flatMap(r => r.fields));

// 對照組：每一筆「算標出」的 User-Agent／網址指標，拿它自己的值當請求，還是要被標出來（修正沒有把真的偵測弄丟）
const controls = { tested: 0, counted: 0, demoted: 0, missed: [] };
for (const it of items) {
  if (it.type !== "user_agent" && it.type !== "uri_string") continue;
  const ev = it.type === "user_agent" ? { "cs-user-agent": it.value, "c-uri": "/" } : { "cs-user-agent": "Mozilla/5.0", "c-uri": it.value };
  const m = AAD.matchIndicators(ev, idx);
  const weak = [...idx.ua, ...idx.uri].some(e => e.item === it && e.weak);
  if (weak) { controls.demoted++; continue; }
  controls.tested++;
  if (m.some(x => x.tier === "indicator" && x.item === it)) controls.counted++; else controls.missed.push(it.type + ":" + it.value);
}
fs.writeFileSync(process.argv[3], JSON.stringify({ format: fmt, ua: run(events, present), benign: run(job.benign, allFields), heldout: run(heldEvents, AAD.presentFields(job.heldout, heldFmt)), controls }));
