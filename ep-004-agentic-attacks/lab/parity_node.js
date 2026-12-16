// parity.py 的另一半：用 engine.js（跟網頁同一份）評估同樣的事件。
// 用法：node parity_node.js <job.json> <out.json>；job = {rules, fixtures:[{rule,event}], benign:[event], log:[line]}
const fs = require("fs"), path = require("path");
const AAD = require(path.join(__dirname, "..", "engine.js"));
const job = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const rules = JSON.parse(fs.readFileSync(job.rules, "utf8")).rules;
const byId = Object.fromEntries(rules.map(r => [r.id, r]));
const hitsOf = ev => rules.filter(r => AAD.evalRule(r, ev)).map(r => r.id);
const fmt = AAD.detectFormat(job.log);
const events = job.log.map(l => (l.trim() ? AAD.parseLine(l, fmt) : null));
fs.writeFileSync(process.argv[3], JSON.stringify({
  fixtures: job.fixtures.map(c => AAD.evalRule(byId[c.rule], c.event)),
  benign: job.benign.map(hitsOf),
  logFormat: fmt,
  logEvents: events,
  logHits: events.map(e => (e ? hitsOf(e) : [])),
}));
