import Ajv from 'ajv';
const schema = { type: 'object', properties: { name: { type: ['string', 'null'] } }, required: ['name'], additionalProperties: false };
const ok = new Ajv().compile(schema);

function accept(reply) {
  if (reply.stop_reason !== 'end_turn') return { use: false, why: reply.stop_reason }; // 丟掉，不要硬補
  const text = reply.content.filter((b) => b.type === 'text').at(-1)?.text;
  let data;
  try { data = JSON.parse(text); } catch { return { use: false, why: '不是完整的 JSON' }; }
  return ok(data) ? { use: true, data } : { use: false, why: '格式不合' };
}

const reply = { stop_reason: 'schema_enforcement_failed', content: [{ type: 'text', text: '{"name":"Alice Sm' }] };
console.log(accept(reply)); // { use: false, why: 'schema_enforcement_failed' }
