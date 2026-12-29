// 動手腳測試：每一條官方規則、巢狀位置、以及常見的誤報
import assert from 'node:assert/strict';
import { lintSchema, fixSchema, triageAll, splitInput, costOf, fieldsOf, compile, pathLabel } from './engine.mjs';
const o = (properties, extra = {}) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false, ...extra });
const S = { type: 'string' };
const rejects = (s) => lintSchema(s).filter((x) => ['reject', 'maybe'].includes(x.level)).map((x) => x.code);
const has = (s, c, m) => assert.ok(rejects(s).includes(c), `${m || c}: ${rejects(s)}`);
let n = 0; const t = (name, f) => { f(); n++; };
t('乾淨的官方範例不報退件', () => assert.deepEqual(rejects(o({ name: S, ok: { type: 'boolean' } })), []));
for (const [code, node] of [['oneOf', { oneOf: [S] }], ['not', { type: 'string', not: { const: 'x' } }], ['numeric', { type: 'integer', minimum: 1 }], ['numeric', { type: 'number', multipleOf: 2 }],
  ['min-items', { type: 'array', items: S, minItems: 2 }], ['array-limit', { type: 'array', items: S, maxItems: 3 }], ['array-limit', { type: 'array', items: S, uniqueItems: true }],
  ['nonstandard', { type: 'string', nullable: true }], ['nonstandard', { type: 'string', 'x-order': 1 }], ['external-ref', { $ref: 'https://example.com/a.json' }], ['missing-ref', { $ref: '#/$defs/nope' }],
  ['enum-complex', { enum: [{ a: 1 }] }], ['anyof-sibling', { type: 'string', anyOf: [S] }], ['allof-conflict', { allOf: [{ type: 'string' }, { type: 'integer' }] }], ['allof-nested', { allOf: [{ anyOf: [S] }, S] }],
  ['format', { type: 'string', format: 'phone' }], ['pattern', { type: 'string', pattern: '^(?=a)' }], ['pattern', { type: 'string', pattern: '\\bfoo' }], ['pattern', { type: 'string', pattern: '(a)\\1' }],
  ['additional', { type: 'object', properties: { a: S }, required: ['a'] }], ['additional', o({ a: S }, { additionalProperties: true })], ['additional', o({}, { additionalProperties: S })], ['nonstandard', { ...o({ a: S }), example: {} }],
  ['unlisted', { type: 'object', additionalProperties: false, patternProperties: { a: S } }]]) {
  t(code, () => {
    has(o({ a: node }), code, `直接放 ${code}`);
    has(o({ l: { type: 'array', items: node } }), code, `清單裡 ${code}`);
    has({ ...o({ a: { $ref: '#/$defs/x' } }), $defs: { x: node } }, code, `$defs 裡 ${code}`);
    has(o({ a: { anyOf: [node, { type: 'null' }] } }), code, `anyOf 裡 ${code}`);
  });
}
t('$defs 遞迴', () => has({ ...o({ a: { $ref: '#/$defs/n' } }), $defs: { n: o({ kids: { type: 'array', items: { $ref: '#/$defs/n' } } }) } }, 'recursive'));
t('官方的永遠不符 schema：API 會收，但一定失敗', () => { const s = o({ next: { $ref: '#' } }); assert.deepEqual(rejects(s), []); assert.ok(lintSchema(s).some((x) => x.code === 'never' && x.level === 'fail')); });
t('不在支援清單的關鍵字只說可能', () => assert.ok(lintSchema({ ...o({ a: S }), patternProperties: { b: S } }).some((x) => x.code === 'unlisted' && x.level === 'maybe')));
t('位置標示：叫 items、properties 的欄位要留著', () => { assert.equal(pathLabel('/properties/items'), 'items'); assert.equal(pathLabel('/properties/items/items'), 'items › 每一筆'); assert.equal(pathLabel('/properties/items/items/properties/sku'), 'items › 每一筆 › sku'); assert.equal(pathLabel('/properties/properties'), 'properties'); assert.equal(pathLabel('#/$defs/n'), 'n'); assert.equal(pathLabel('/properties/a/anyOf/0'), 'a › 第 1 種'); assert.equal(pathLabel('/'), '整份'); });
t('必填清單的錯字不會默默刪掉', () => { const f = fixSchema({ ...o({ name: S }), required: ['name', 'emial'] }); assert.ok(f.required.includes('emial')); assert.ok(lintSchema(f).some((x) => x.code === 'required-unknown')); });
t('可以留空的自我引用不是永遠不符', () => assert.ok(!lintSchema(o({ next: { anyOf: [{ $ref: '#' }, { type: 'null' }] } })).some((x) => x.code === 'never')));
t('欄位剛好叫 oneOf、minimum、not 不誤報', () => assert.deepEqual(rejects(o({ oneOf: S, minimum: S, not: S, nullable: S, type: S, properties: S })), []));
t('同一個 $defs 用兩次不算遞迴', () => assert.deepEqual(rejects({ ...o({ a: { $ref: '#/$defs/x' }, b: { $ref: '#/$defs/x' } }), $defs: { x: S } }), []));
t('字數上限只提醒', () => { const l = lintSchema(o({ a: { type: 'string', maxLength: 5 } })); assert.ok(l.some((x) => x.code === 'length' && x.level === 'warn')); assert.deepEqual(rejects(o({ a: { type: 'string', maxLength: 5 } })), []); });
t('修完就不會被退，而且只動該動的', () => {
  const bad = { type: 'object', properties: { age: { type: 'integer', minimum: 0 }, tag: { type: 'string', nullable: true }, kind: { enum: ['a', 'b'] }, sub: { type: 'object', properties: { p: { type: 'string', format: 'phone' } } }, list: { type: 'array', minItems: 3, items: S } }, required: ['age', 'kind'] };
  const f = fixSchema(bad, ['/properties/kind']); assert.deepEqual(rejects(f), [], JSON.stringify(f));
  assert.deepEqual(f.properties.tag.type, ['string', 'null']); assert.ok(f.properties.kind.anyOf.some((x) => x.type === 'null')); assert.equal(f.properties.age.type, 'integer');
  assert.match(f.properties.age.description, /minimum: 0/); compile(f); assert.ok(bad.properties.age.minimum === 0, '不改原本的');
});
t('不替使用者改 additionalProperties: true（那是他要的）', () => has(fixSchema(o({ a: S }, { additionalProperties: true })), 'additional'));
t('修正後巢狀欄位也能勾', () => { const f = fixSchema(o({ a: o({ b: S }) }), ['/properties/a/properties/b']); assert.deepEqual(f.properties.a.properties.b.type, ['string', 'null']); });
// 收件
const schema = o({ name: S }); const msg = (stop, text, id, extra = {}) => ({ id, type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: text === null ? [] : [{ type: 'text', text }], stop_reason: stop, usage: { input_tokens: 1000, output_tokens: 100 }, ...extra });
const b = (recs) => triageAll(recs, schema).map((r) => r.bucket);
t('各種停止原因', () => assert.deepEqual(b([msg('end_turn', '{"name":"A"}', '1'), msg('schema_enforcement_failed', '{"name":"A"}', '2'), msg('max_tokens', '{"name":"A', '3'), msg('refusal', 'no', '4'), msg('tool_use', '{"name":"A"}', '5'), msg('brand_new', '{"name":"A"}', '6'), msg('schema_enforcement_failed', null, '7'), msg('end_turn', null, '8')]), ['use', 'retry', 'retry', 'human', 'human', 'human', 'retry', 'retry']));
t('格式對但停止原因不對，絕不進可用', () => { for (const s of ['schema_enforcement_failed', 'max_tokens', 'refusal', 'stop_sequence', 'pause_turn', 'length', 'x']) assert.notEqual(b([msg(s, '{"name":"A"}', '1')])[0], 'use', s); });
t('end_turn 但格式錯', () => assert.deepEqual(b([msg('end_turn', '{"name":1}', '1'), msg('end_turn', '{"name":"A","x":1}', '2'), msg('end_turn', 'Sure! {"name":"A"}', '3')]), ['retry', 'retry', 'retry']));
t('硬補陷阱', () => { const r = triageAll([msg('max_tokens', '{"name":"Alice Sm', '1')], schema)[0]; assert.equal(r.trap.passes, true); assert.equal(r.trap.value.name, 'Alice Sm'); assert.equal(r.value, undefined); });
t('最後一個文字區塊才算', () => { const m = msg('end_turn', 'x', '1'); m.content = [{ type: 'text', text: '{"name":"old"}' }, { type: 'text', text: '{"name":"new"}' }]; assert.equal(triageAll([m], schema)[0].value.name, 'new'); });
t('批次 succeeded 仍要看停止原因', () => { const w = (m, id) => ({ custom_id: id, result: { type: 'succeeded', message: m } }); assert.deepEqual(b([w(msg('schema_enforcement_failed', '{}', 'm'), 'a'), w(msg('end_turn', '{"name":"A"}', 'm'), 'b'), { custom_id: 'c', result: { type: 'expired' } }]), ['retry', 'use', 'retry']); });
t('同編號失敗兩次交給人；後來成功就算完成', () => { assert.deepEqual(b([msg('schema_enforcement_failed', null, 'q'), msg('schema_enforcement_failed', null, 'q')]), ['human', 'human']); assert.deepEqual(b([msg('schema_enforcement_failed', null, 'q'), msg('end_turn', '{"name":"A"}', 'q')]), ['done', 'use']); });
t('純文字沒有停止原因不進可用', () => assert.deepEqual(b(['{"name":"A"}']), ['human']));
t('OpenAI 相容格式', () => assert.deepEqual(b([{ choices: [{ finish_reason: 'stop', message: { content: '{"name":"A"}' } }] }, { choices: [{ finish_reason: 'length', message: { content: '{"name":"A' } }] }]), ['use', 'retry']));
t('OpenAI 批次檔與 Responses 格式', () => {
  const chat = (stop, content) => ({ model: 'm', choices: [{ finish_reason: stop, message: { content } }] }); const w = (body, id, extra = {}) => ({ id: 'batch_req', custom_id: id, response: { status_code: 200, body }, error: null, ...extra });
  const resp = (status, content, extra = {}) => ({ id: 'r', object: 'response', status, output: [{ type: 'reasoning' }, { type: 'message', content }], ...extra }); const out = (text) => [{ type: 'output_text', text }];
  assert.deepEqual(b([w(chat('stop', '{"name":"A"}'), 'a'), w(chat('length', '{"name":"A'), 'b'), { custom_id: 'c', response: { status_code: 500, body: { error: {} } }, error: null }, { custom_id: 'd', response: null, error: { code: 'batch_expired' } }]), ['use', 'retry', 'retry', 'retry']);
  assert.deepEqual(b([resp('completed', out('{"name":"A"}')), w(resp('completed', out('{"name":"A"}')), 'x'), { ...resp('incomplete', out('{"name":"A'), { incomplete_details: { reason: 'max_output_tokens' } }), id: 'y' }, { ...resp('completed', [{ type: 'refusal', refusal: 'no' }]), id: 'z' }]), ['use', 'use', 'retry', 'human']);
});
t('認不出的外層交給人，不叫人重送', () => assert.deepEqual(b([{ candidates: [{ content: {} }] }, { name: 'A' }]), ['human', 'human']));
t('每行都斷掉也是一行一筆', () => { assert.equal(splitInput('{"name":"A\n{"name":"B').length, 2); assert.equal(splitInput('{\n  "name": "A').length, 1); });
t('錯字不會誤報「包自己」；已經會被退就不再說送得出去', () => { const codes = (s) => lintSchema(s).map((x) => x.code); assert.ok(!codes({ ...o({ name: S }), required: ['name', 'emial'] }).includes('never')); const rec = { ...o({ a: { $ref: '#/$defs/n' } }), $defs: { n: o({ next: { $ref: '#/$defs/n' } }) } }; assert.ok(codes(rec).includes('recursive') && !codes(rec).includes('never')); });
t('請求本身有錯、拒答都給人看，暫時性錯誤才重送', () => { const w = (c) => ({ custom_id: `c${c}`, response: { status_code: c, body: { error: {} } }, error: null }); const ce = (type) => ({ custom_id: type, result: { type: 'errored', error: { type: 'error', error: { type } } } });
  assert.deepEqual(b([w(400), w(429), w(500), ce('invalid_request_error'), ce('api_error'), { choices: [{ finish_reason: 'stop', message: { content: null, refusal: 'no' } }] }]), ['human', 'retry', 'retry', 'human', 'retry', 'human']); });
t('費用', () => { const [r] = triageAll([msg('end_turn', '{"name":"A"}', '1')], schema); assert.equal(costOf(r).toFixed(6), '0.006000'); const [k] = triageAll([{ custom_id: 'a', result: { type: 'succeeded', message: msg('end_turn', '{"name":"A"}', '1') } }], schema); assert.equal(costOf(k).toFixed(6), '0.003000'); assert.equal(costOf({ ...r, model: 'other' }), null); });
t('貼上格式', () => { assert.equal(splitInput('[{"a":1},{"a":2}]').length, 2); assert.equal(splitInput('{"a":1}\n{"a":2}\n').length, 2); assert.equal(splitInput('{"a":1}\nbroken').length, 2); assert.equal(splitInput('{"name":\n"A').length, 1); assert.equal(splitInput('  ').length, 0); });
t('欄位清單', () => assert.equal(fieldsOf(o({ a: o({ b: S }) })).length, 2));
console.log(`通過 ${n} 組測試`);
