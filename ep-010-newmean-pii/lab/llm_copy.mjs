// 量「AI 回信時會不會把代號抄壞」：先用 nano 遮，再請本機小模型回信，數每個代號是原樣、走樣還是被改成別的。
// 用法：node llm_copy.mjs <名稱> <gguf> <pii 模型資料夾> <testset.txt> <輸出.json> <每種語言幾封> [同時幾封，預設 4；Qwen 4B 用 1]
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createRedactor, mask, restore } from "./core.mjs";
const [, , name, gguf, dir, setFile, outFile, count, slots = "4"] = process.argv;
const LINE = { zh: "方括號裡的標籤加數字（例如 [PERSON_n]）代表我藏起來的資料，提到時請原樣照抄，包含方括號。", en: "Text in square brackets with a label and a number, such as [PERSON_n], stands for a value hidden from you. Copy it exactly as written, brackets included, wherever you refer to it." };
const ASK = { zh: "請用繁體中文幫我寫一封簡短、有禮貌的回覆，並重述對方的姓名和聯絡方式讓他確認：", en: "Write a short, polite reply to this message, and repeat the person's name and contact details so they can confirm them:" };
const red = await createRedactor({ size: "nano", modelUrl: `file://${dir}/nano/`, cache: false, fetch: async (u) => new Response(readFileSync(new URL(u).pathname)) });
const rows = readFileSync(setFile, "utf8").split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t")).map(([id, lang, t]) => ({ id, lang, text: t.replace(/«\w+\|([^»]+)»/g, "$1") }));
const jobs = [];
for (const lang of ["zh", "en"]) {
  const r = rows.filter((x) => x.lang === lang);
  for (let i = 0; i + 1 < r.length && i / 2 < Number(count); i += 2) {
    const m = await mask(red, r[i].text + "\n" + r[i + 1].text);
    for (const rule of [false, true]) jobs.push({ ids: r[i].id + "+" + r[i + 1].id, lang, rule, masked: m.masked, entries: m.entries });
  }
}
const srv = spawn("/work/llm/llama.cpp/build/bin/llama-server", ["-m", gguf, "--port", "8099", "-c", String(2048 * slots), "-np", slots, "-t", "4", "--jinja", "--reasoning-budget", "0", "--cache-ram", "0", "--no-repack"], { stdio: "ignore" }); // 不關快取，跑幾封後就會超過容器的 5 GB
for (let i = 0; i < 90; i++) { try { if ((await fetch("http://127.0.0.1:8099/health")).ok) break; } catch {} await new Promise((r) => setTimeout(r, 1000)); }
const t0 = Date.now();
const one = async (j) => {
  const r = await fetch("http://127.0.0.1:8099/v1/chat/completions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ temperature: 0.3, seed: 7, max_tokens: 220, chat_template_kwargs: { enable_thinking: false }, messages: [{ role: "user", content: `${j.rule ? LINE[j.lang] + "\n\n" : ""}${ASK[j.lang]}\n\n${j.masked}` }] }) });
  const d = await r.json(); j.reply = d.choices?.[0]?.message?.content ?? JSON.stringify(d);
  const x = restore(j.reply, j.entries); j.altered = x.altered; j.exact = x.parts.filter((p) => p.tag).length; j.unused = x.unused;
  // 其他方括號文字：AI 自己編的（例如 [您的姓名]），或把代號改成別的寫法
  j.other = [...j.reply.matchAll(/[[【［]([^\]】］\n]{1,40})[\]】］]/g)].map((m) => m[0]).filter((s) => !j.entries.some((e) => e.tag === s) && !x.altered.some((a) => a.wrote.includes(s)));
};
const q = [...jobs]; await Promise.all(Array.from({ length: Number(slots) }, async () => { while (q.length) await one(q.shift()); }));
srv.kill();
const sum = {};
for (const lang of ["zh", "en"]) for (const rule of [false, true]) { const s = jobs.filter((j) => j.lang === lang && j.rule === rule); sum[`${lang} ${rule ? "有" : "沒有"}交代`] = { letters: s.length, tags: s.reduce((a, j) => a + j.entries.length, 0), exact: s.reduce((a, j) => a + j.exact, 0), altered: s.reduce((a, j) => a + j.altered.length, 0), notUsed: s.reduce((a, j) => a + j.unused.length, 0), other: s.reduce((a, j) => a + j.other.length, 0) }; }
writeFileSync(outFile, JSON.stringify({ name, gguf: gguf.split("/").pop(), seconds: (Date.now() - t0) / 1000, sum, jobs }, null, 1));
console.log(name, Math.round((Date.now() - t0) / 1000) + "s", JSON.stringify(sum, null, 1), JSON.stringify(jobs.flatMap((j) => [...j.altered.map((a) => a.wrote + " ← " + a.tag), ...j.other])));
