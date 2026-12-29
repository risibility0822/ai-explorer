// 沙盒：同一批信、同一個種子，跑四種設定（有沒有鎖格式 × 准不准留空），再跑切斷與「永遠不符」兩個測試
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { EMAILS, SCHEMAS } from './emails.mjs';
fs.mkdirSync('out', { recursive: true });
const srv = spawn('/work/llama.cpp/build/bin/llama-server', ['-m', '/work/qwen2b.gguf', '-c', '2048', '-np', '1', '-t', '4', '--cache-ram', '0', '--no-repack', '--jinja', '--reasoning-budget', '0', '--port', '8099'], { stdio: ['ignore', fs.openSync('out/server.log', 'w'), fs.openSync('out/server.log', 'a')] });
const U = 'http://127.0.0.1:8099';
for (let i = 0; i < 120; i++) { try { if ((await fetch(U + '/health')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 1000)); }
const ask = async (text, schema, grammar, seed, temperature, max_tokens = 300) => {
  const body = { model: 'Qwen3.5-2B-Q4_K_M', seed, temperature, max_tokens, chat_template_kwargs: { enable_thinking: false },
    messages: [{ role: 'user', content: `Extract the key information from this email: ${text}\n\nReply with only JSON that follows this JSON schema:\n${JSON.stringify(schema)}` }] };
  if (grammar) body.response_format = { type: 'json_schema', json_schema: { name: 'contact', strict: true, schema } };
  const t = Date.now(); const r = await fetch(U + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json(); return { status: r.status, ms: Date.now() - t, response: j };
};
if (process.argv[2] === 'sample') { // 頁面的「24 封信實跑」：只有名字必填、鎖格式、溫度 0；第 2、5、8 封字數上限設 20，故意切斷
  const o = [];
  for (let i = 0; i < EMAILS.length; i++) { const max = [2, 5, 8].includes(i + 1) ? 20 : 300; o.push(JSON.stringify({ email: i + 1, max_tokens: max, ...(await ask(EMAILS[i].text, SCHEMAS.optional, true, 0, 0, max)) })); }
  fs.writeFileSync('out/sample_runs.jsonl', o.join('\n') + '\n'); srv.kill(); process.exit(0);
}
const seeds = (process.argv[2] || '0').split(',').map(Number);
const out = fs.createWriteStream(process.argv[3] || 'out/runs.jsonl');
for (const seed of seeds) for (const variant of ['required', 'nullable']) for (const grammar of [false, true]) for (let i = 0; i < EMAILS.length; i++) {
  const r = await ask(EMAILS[i].text, SCHEMAS[variant], grammar, seed, seed === 0 ? 0 : 0.7);
  out.write(JSON.stringify({ email: i + 1, variant, grammar, seed, temperature: seed === 0 ? 0 : 0.7, ...r }) + '\n');
}
if (seeds.includes(0)) {
  const cut = [];
  for (let i = 0; i < 8; i++) cut.push({ email: i + 1, max_tokens: 24, ...(await ask(EMAILS[i].text, SCHEMAS.required, true, 0, 0, 24)) });
  fs.writeFileSync('out/cut_runs.json', JSON.stringify(cut, null, 1));
  const never = { type: 'object', properties: { next: { $ref: '#' } }, required: ['next'], additionalProperties: false };
  fs.writeFileSync('out/never.json', JSON.stringify(await ask('hello', never, true, 0, 0, 200), null, 1));
}
out.end(() => { srv.kill(); process.exit(0); });
