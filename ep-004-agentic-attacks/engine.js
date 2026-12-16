/* 日誌健檢的引擎：解析存取日誌的一行、用編譯好的 Sigma 規則比對、比對公開的指標。
   瀏覽器裡是 window.AAD，node 裡是 module.exports（lab/parity.py 用 node 跑同一份程式）。
   規則樹的格式見 data/rules.json（lab/compile_rules.py 產生）：
   節點 {and:[…]} {or:[…]} {not:節點} {f:欄位, v:[比對器…]}；比對器 {re,i} {rx,flags} {null} {num} {bool} {cidr}。
   語意跟上游 tests/sigma/run_tests.py 一樣：欄位不存在時，值比對都是 false（只有 null 比對是 true）；欄位是串列時任一個符合就算。 */
(function (root) {
  "use strict";

  // ───────── 解析 ─────────
  // 存取日誌的引號欄位：nginx 會把 " 寫成 \x22，Apache 寫成 \"，兩種都吃；內容照原樣保留（不做 URL 解碼）
  const Q = '"((?:[^"\\\\]|\\\\.)*)"';
  const RE_COMBINED = new RegExp("^(\\S+) \\S+ \\S+ \\[([^\\]]*)\\] " + Q + " (\\d{3}|-) (\\S+) " + Q + " " + Q + "\\s*$");
  const RE_COMMON = new RegExp("^(\\S+) \\S+ \\S+ \\[([^\\]]*)\\] " + Q + " (\\d{3}|-) (\\S+)\\s*$");
  const RE_VHOST = new RegExp("^(\\S+) (\\S+) \\S+ \\S+ \\[([^\\]]*)\\] " + Q + " (\\d{3}|-) (\\S+) " + Q + " " + Q + "\\s*$");

  const SIGMA_KEYS = ["cs-uri-stem", "cs-uri-query", "cs-user-agent", "c-useragent", "cs-method", "c-uri", "sc-status", "cs-host", "cs-referer", "c-ip"];

  function tryJson(line) {
    const t = line.trim();
    if (t[0] !== "{") return null;
    try { const o = JSON.parse(t); return o && typeof o === "object" && !Array.isArray(o) ? o : null; } catch (e) { return null; }
  }

  function detectOne(line) {
    const o = tryJson(line);
    if (o) {
      if (o.request && typeof o.request === "object") return "caddy_json";
      if (SIGMA_KEYS.some(k => k in o)) return "sigma_jsonl";
      return "unknown";
    }
    if (RE_COMBINED.test(line)) return "combined";
    if (RE_VHOST.test(line)) return "vhost_combined";
    if (RE_COMMON.test(line)) return "common";
    return "unknown";
  }

  // 取前面幾行投票；格式只要有一行不是（例如被 400 請求的亂碼行）不影響，多數決
  function detectFormat(sampleLines) {
    const n = {};
    let seen = 0;
    for (const l of sampleLines) {
      if (!l || !l.trim()) continue;
      const f = detectOne(l);
      n[f] = (n[f] || 0) + 1;
      if (++seen >= 200) break;
    }
    let best = "unknown", top = 0;
    for (const f of Object.keys(n)) if (f !== "unknown" && n[f] > top) { best = f; top = n[f]; }
    return best;
  }

  // 請求行 "GET /a?b=1 HTTP/1.1" → method、uri（路徑＋查詢，照記錄的樣子）；亂碼或 "-" 就是沒有
  function splitRequest(req) {
    const m = /^([A-Za-z]+) (.+?)(?: (HTTP\/\d(?:\.\d)?))?$/.exec(req);
    return m ? { method: m[1], uri: m[2] } : null;
  }

  // cs-uri-query 的寫法跟上游 fixtures 一樣：不含開頭的 ?，沒有查詢字串就是 ""
  function addRequest(ev, method, uri) {
    if (method == null || uri == null) return;
    ev["cs-method"] = method;
    ev["c-uri"] = uri;
    const q = uri.indexOf("?");
    ev["cs-uri-stem"] = q < 0 ? uri : uri.slice(0, q);
    ev["cs-uri-query"] = q < 0 ? "" : uri.slice(q + 1);
  }

  function addTail(ev, status, ref, ua) {
    if (status !== "-") ev["sc-status"] = Number(status);
    ev["cs-referer"] = ref;
    ev["cs-user-agent"] = ua;
    ev["c-useragent"] = ua;
  }

  function parseLine(line, fmt) {
    let m;
    const ev = {};
    if (fmt === "combined" || fmt === "common" || fmt === "vhost_combined") {
      let host = null, ip, time, req, status, ref = null, ua = null;
      if (fmt === "combined") { if (!(m = RE_COMBINED.exec(line))) return null; [, ip, time, req, status, , ref, ua] = m; }
      else if (fmt === "common") { if (!(m = RE_COMMON.exec(line))) return null; [, ip, time, req, status] = m; }
      else { if (!(m = RE_VHOST.exec(line))) return null; [, host, ip, time, req, status, , ref, ua] = m; host = host.replace(/:\d+$/, ""); }
      ev["c-ip"] = ip;
      ev.time = time;
      const r = splitRequest(req);
      if (r) addRequest(ev, r.method, r.uri);
      if (host != null) ev["cs-host"] = host;
      if (ref != null) addTail(ev, status, ref, ua); else if (status !== "-") ev["sc-status"] = Number(status);
      return ev;
    }
    if (fmt === "caddy_json") {
      const o = tryJson(line);
      if (!o || !o.request) return null;
      const r = o.request, h = r.headers || {};
      const first = k => { const v = h[k] || h[k.toLowerCase()]; return Array.isArray(v) ? v[0] : v; };
      ev["c-ip"] = r.client_ip || r.remote_ip || "";
      if (typeof o.ts === "number") ev.time = new Date(o.ts * 1000).toISOString();
      addRequest(ev, r.method, r.uri);
      if (r.host) ev["cs-host"] = r.host;
      const ua = first("User-Agent"), ref = first("Referer");
      if (typeof o.status === "number") ev["sc-status"] = o.status;
      // 沒有 Referer／User-Agent 標頭：combined 日誌這種情況寫 "-"，這裡也一樣，欄位才算「有」
      ev["cs-referer"] = ref != null ? ref : "-";
      ev["cs-user-agent"] = ev["c-useragent"] = ua != null ? ua : "-";
      return ev;
    }
    if (fmt === "sigma_jsonl") {
      const o = tryJson(line);
      if (!o) return null;
      return Object.assign(ev, o);   // 已經是 Sigma 的欄位名稱
    }
    return null;
  }

  // 這份日誌有哪些欄位：看前面幾行解析出來有什麼
  // ponytail: 只看前 200 行；sigma_jsonl 若欄位後面才出現會被當成缺欄位。要更準就掃完整份再決定
  function presentFields(lines, fmt) {
    const s = new Set();
    let n = 0;
    for (const l of lines) {
      if (!l || !l.trim()) continue;
      const ev = parseLine(l, fmt);
      if (ev) for (const k of Object.keys(ev)) s.add(k);
      if (++n >= 200) break;
    }
    return s;
  }

  // ───────── 規則比對 ─────────
  const NUM = /^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\s*$/;

  function ipv4(s) {
    const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
    if (!m) return null;
    const p = m.slice(1).map(Number);
    if (p.some(x => x > 255)) return null;
    return ((p[0] * 256 + p[1]) * 256 + p[2]) * 256 + p[3];
  }

  function inCidr(actual, cidr) {
    const [base, bitsStr] = cidr.split("/");
    const a = ipv4(actual), b = ipv4(base);
    if (a === null || b === null) return false;   // ponytail: 只支援 IPv4 的 CIDR；規則裡目前沒有 IPv6
    const bits = bitsStr === undefined ? 32 : Number(bitsStr);
    const size = Math.pow(2, 32 - bits);
    return Math.floor(a / size) === Math.floor(b / size);
  }

  function regexOf(m) {
    if (m._re) return m._re;
    return (m._re = m.re !== undefined ? new RegExp(m.re, "s" + (m.i ? "i" : "")) : new RegExp(m.rx, m.flags || ""));
  }

  function matcherHit(m, actual) {
    if (m.null) return actual === null || actual === undefined;
    if (actual === null || actual === undefined) return false;
    if (m.re !== undefined) return regexOf(m).test(String(actual));
    if (m.rx !== undefined) return regexOf(m).test(String(actual));
    if (m.num !== undefined) {
      if (typeof actual === "number") return actual === m.num;
      return NUM.test(String(actual)) && Number(actual) === m.num;
    }
    if (m.bool !== undefined) return (typeof actual === "string" ? actual.length > 0 : Boolean(actual)) === m.bool;
    if (m.cidr !== undefined) return inCidr(String(actual), m.cidr);
    return false;
  }

  function nodeHit(n, ev) {
    if (n.and) return n.and.every(x => nodeHit(x, ev));
    if (n.or) return n.or.some(x => nodeHit(x, ev));
    if (n.not) return !nodeHit(n.not, ev);
    const actual = ev[n.f];
    const list = Array.isArray(actual) ? actual : [actual];
    return list.some(a => n.v.some(m => matcherHit(m, a)));
  }

  function evalRule(rule, event) {
    return rule.tree.some(t => nodeHit(t, event));
  }

  // 規則用到的欄位這份日誌都有，才算「檢查得了」；少一個就不能說「沒命中」
  function ruleCheckable(rule, present) {
    if (rule.jsUnsupported) return false;
    return rule.fields.every(f => present.has(f));
  }

  // ───────── 公開指標（IOC）─────────
  // 上游在 context 裡寫明「Exact User-Agent」「match the whole header」的 User-Agent 指標，要整串相等；其他是子字串。
  // 只有這些算偵測：User-Agent 指標信心不是 low、網址指標信心是 high 而且上游沒說是「common word」「generic」。其餘（含所有 IP）只當線索。
  const EXACT = /\bexact user[- ]?agent\b|match the whole|whole (user|header)/i;
  const WEAK_URI = /common word|\bgeneric\b|common path/i;

  function buildIndex(items) {
    const idx = { ua: [], uri: [], ip: new Map() };
    for (const it of items) {
      if (it.type === "user_agent") idx.ua.push({ needle: it.value.toLowerCase(), item: it, exact: EXACT.test(it.context || ""), weak: it.confidence === "low" });
      else if (it.type === "uri_string") idx.uri.push({ needle: it.value, item: it, weak: it.confidence !== "high" || WEAK_URI.test(it.context || "") });
      else if (it.type === "ipv4") { const a = idx.ip.get(it.value); if (a) a.push(it); else idx.ip.set(it.value, [it]); }
    }
    return idx;
  }

  // 回傳 [{tier:"indicator"|"clue", item}]：indicator 才算「標出」；clue 只是線索（信心低的字串、IP）
  function matchIndicators(event, idx) {
    const out = [];
    const ua = event["cs-user-agent"] != null ? String(event["cs-user-agent"]).toLowerCase() : null;
    if (ua) for (const e of idx.ua) if (e.exact ? ua === e.needle : ua.includes(e.needle)) out.push({ tier: e.weak ? "clue" : "indicator", item: e.item });
    const uri = event["c-uri"] != null ? String(event["c-uri"]) : null;
    if (uri) for (const e of idx.uri) if (uri.includes(e.needle)) out.push({ tier: e.weak ? "clue" : "indicator", item: e.item });
    const hits = event["c-ip"] != null ? idx.ip.get(String(event["c-ip"])) : null;
    if (hits) for (const item of hits) out.push({ tier: "clue", item });
    return out;
  }

  // ───────── 命中的片段（畫面上用 <mark> 標出）─────────
  // 規則的字串比對編成 ^(?:.*字面.*)$ 的樣子：把「字面」取回來，在事件的值裡找出它實際出現的位置
  function literalOf(src) {
    if (!src.startsWith("^(?:") || !src.endsWith(")$")) return null;
    const s = src.slice(4, -2).replace(/^\.\*/, "").replace(/\.\*$/, "");
    if (/[.*+?()[\]{}|^$]/.test(s.replace(/\\./g, ""))) return null;   // 中間還有萬用字元：不是單純的字面
    return s.replace(/\\(.)/g, "$1");
  }
  function fragments(rule, ev) {
    const out = [];
    const walk = n => {
      if (n.and) n.and.forEach(walk);
      else if (n.or) n.or.forEach(walk);
      else if (n.not) return;
      else {
        const val = ev[n.f];
        for (const v of Array.isArray(val) ? val : [val]) {
          if (v === null || v === undefined) continue;
          const s = String(v);
          for (const m of n.v) {
            if (m.re !== undefined) {
              const lit = literalOf(m.re);
              if (lit && lit.length >= 2) { const i = m.i ? s.toLowerCase().indexOf(lit.toLowerCase()) : s.indexOf(lit); if (i >= 0) out.push(s.substr(i, lit.length)); }
            } else if (m.rx !== undefined) { const r = regexOf(m).exec(s); if (r && r[0] && r[0].length <= 80) out.push(r[0]); }
          }
        }
      }
    };
    rule.tree.forEach(walk);
    return [...new Set(out)];
  }

  const isExact = (idx, item) => idx.ua.some(e => e.item === item && e.exact);

  const AAD = { detectFormat, parseLine, presentFields, evalRule, ruleCheckable, buildIndex, matchIndicators, fragments, isExact };
  if (typeof module !== "undefined" && module.exports) module.exports = AAD; else root.AAD = AAD;
})(typeof window !== "undefined" ? window : globalThis);
