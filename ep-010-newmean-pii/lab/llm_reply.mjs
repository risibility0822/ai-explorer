// 替三個內建範例產生示範回覆：遮好的文字交給 Qwen3.5-4B，原樣存下輸出，不修改。
// 用法：node llm_reply.mjs <gguf> <pii 模型資料夾> <examples.js> <輸出.json>
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createRedactor, mask } from "./core.mjs";
const [, , gguf, dir, exFile, outFile] = process.argv;
const window = {}; new Function("window", readFileSync(exFile, "utf8"))(window);
const red = await createRedactor({ size: "nano", modelUrl: `file://${dir}/nano/`, cache: false, fetch: async (u) => new Response(readFileSync(new URL(u).pathname)) });
const LINE = { zh: "方括號裡的標籤加數字（例如 [PERSON_n]）代表我藏起來的資料，提到時請原樣照抄，包含方括號。", en: "Text in square brackets with a label and a number, such as [PERSON_n], stands for a value hidden from you. Copy it exactly as written, brackets included, wherever you refer to it." };
const ASK = { mail: "我是客服。請用繁體中文寫一封簡短的回信給這位客人，答應換貨，並重述收件人、地址和聯絡電話請對方確認：", chat: "請用繁體中文把這段對話整理成待辦清單，每一項寫清楚誰要做什麼：", en: "I run support. Write a short reply to this customer that agrees to the replacement and repeats the name, phone and shipping address so they can confirm them:" };
const srv = spawn("/work/llm/llama.cpp/build/bin/llama-server", ["-m", gguf, "--port", "8098", "-c", "4096", "-t", "4", "--jinja", "--reasoning-budget", "0"], { stdio: "ignore" });
for (let i = 0; i < 90; i++) { try { if ((await fetch("http://127.0.0.1:8098/health")).ok) break; } catch {} await new Promise((r) => setTimeout(r, 1000)); }
const out = {};
for (const [k, x] of Object.entries(window.EXAMPLES)) {
  const m = await mask(red, x.text), prompt = `${LINE[k === "en" ? "en" : "zh"]}\n\n${ASK[k]}\n\n${m.masked}`;
  const d = await (await fetch("http://127.0.0.1:8098/v1/chat/completions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ temperature: 0.3, seed: 7, max_tokens: 400, chat_template_kwargs: { enable_thinking: false }, messages: [{ role: "user", content: prompt }] }) })).json();
  out[k] = { prompt, masked: m.masked, tags: m.entries.map((e) => [e.tag, e.value]), reply: d.choices[0].message.content, finish: d.choices[0].finish_reason };
  console.log(`== ${k}\n${m.masked}\n--\n${out[k].reply}\nhints ${m.hints}`);
}
srv.kill(); writeFileSync(outFile, JSON.stringify(out, null, 1));
