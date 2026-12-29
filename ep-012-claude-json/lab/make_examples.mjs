// 產生頁面用的 examples.js：實跑紀錄（llama.cpp＋Qwen）、官方格式示意、會被退的 schema、切一刀
import fs from 'node:fs';
import { EMAILS, SCHEMAS } from './emails.mjs';
const runs = fs.readFileSync('out/sample_runs.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const slim = (r, id) => ({ custom_id: id, model: 'Qwen3.5-2B-Q4_K_M', choices: [{ finish_reason: r.response.choices[0].finish_reason, message: { role: 'assistant', content: r.response.choices[0].message.content } }], usage: { prompt_tokens: r.response.usage.prompt_tokens, completion_tokens: r.response.usage.completion_tokens } });
const real = runs.map((r) => slim(r, `mail-${String(r.email).padStart(2, '0')}`));
const msg = (id, stop, text, out) => ({ custom_id: id, result: { type: 'succeeded', message: { id: `msg_${id}`, type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: text === null ? [] : [{ type: 'text', text }], stop_reason: stop, stop_sequence: null, usage: { input_tokens: 412, output_tokens: out } } } });
const j = (name, email, plan) => JSON.stringify({ name, email, plan_interest: plan, demo_requested: true });
const { optional } = SCHEMAS;
const claude = [msg('lead-1', 'end_turn', j('John Smith', 'john@example.com', 'Enterprise'), 48), msg('lead-2', 'schema_enforcement_failed', '{"name":"Alice Sm', 210), msg('lead-3', 'max_tokens', '{"name":"Ben Ortiz","email":"ben@exam', 1024),
  msg('lead-4', 'refusal', 'I can’t help with that.', 22), msg('lead-5', 'schema_enforcement_failed', null, 180), msg('lead-5', 'schema_enforcement_failed', null, 176), msg('lead-6', 'end_turn', j('Mei Chen', 'mei@example.com', 'Team'), 47), { custom_id: 'lead-7', result: { type: 'expired' } }];
const messy = { type: 'object', properties: { invoice_no: { type: 'string', pattern: '^(?=INV)[A-Z0-9-]+$' }, buyer: { type: 'string', nullable: true }, total: { type: 'number', minimum: 0 }, currency: { type: 'string', enum: ['TWD', 'USD', 'JPY'] },
  items: { type: 'array', minItems: 2, items: { type: 'object', properties: { sku: { type: 'string' }, qty: { type: 'integer' }, note: { type: 'string' } }, required: ['sku', 'qty'] } } }, required: ['invoice_no', 'total', 'currency', 'items'] };
const X = {
  real: { schema: optional, records: real, note: '24 封信由開源小模型 Qwen3.5-2B 實際回答，其中 3 封故意切斷。這份格式只有名字必填。' },
  claude: { schema: optional, records: claude, note: '示意：照官方批次格式自己寫的 8 筆，不是 Claude 的輸出。' },
  messy: { schema: messy, records: [], note: '示意：故意寫錯幾處的發票 schema。' },
  knife: { schema: optional, value: EMAILS[0].truth, start: 38 },
};
fs.writeFileSync('out/examples.js', `window.INSPECT_EXAMPLES=${JSON.stringify(X)};\n`);
console.log('範例', real.length, claude.length);
