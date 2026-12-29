// JSON 收件檢查台的核心：頁面（app.js）和 lab 的實驗、測試共用這一份。
// 規則來自 Claude 官方文件（2026-12-29 讀取），沒有對 Claude API 實測。
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { jsonrepair } from 'jsonrepair';

const DOC = 'https://platform.claude.com/docs/en/build-with-claude/structured-outputs/';
export const DOCS = {
  rules: DOC + 'schema-rules#unsupported-features',
  keywords: DOC + 'schema-rules#schema-keywords',
  regex: DOC + 'schema-rules#regex-patterns',
  keys: DOC + 'schema-rules#objects-with-arbitrary-keys',
  missing: DOC + 'troubleshooting#a-value-is-made-up-or-missing',
  array: DOC + 'troubleshooting#an-array-stops-after-its-first-item',
  failed: DOC + 'troubleshooting#schema-enforcement-failed',
};

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const typesOf = (s) => (Array.isArray(s.type) ? s.type : s.type ? [s.type] : []);
const clone = (x) => JSON.parse(JSON.stringify(x));

// ───────── 1. 送出前：檢查 schema ─────────
const OK_KEYS = new Set(['type', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'const', 'anyOf', 'allOf',
  '$ref', '$defs', 'definitions', 'default', 'format', 'pattern', 'minItems', 'minLength', 'maxLength',
  'title', 'description', '$schema', '$id', '$comment', 'examples', 'deprecated', 'readOnly', 'writeOnly']);
const NUMERIC = new Set(['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf']);
const ARRAY_LIMITS = new Set(['maxItems', 'uniqueItems', 'contains', 'minContains', 'maxContains', 'prefixItems']);
const LOOSE = new Set(['example', 'ge', 'gt', 'le', 'lt', 'multiple_of', 'max_digits', 'decimal_places']);
const STD_UNLISTED = new Set(['patternProperties', 'propertyNames', 'minProperties', 'maxProperties', 'dependentRequired', 'dependentSchemas',
  'if', 'then', 'else', 'unevaluatedProperties', 'unevaluatedItems', 'additionalItems', 'dependencies', 'contentEncoding', 'contentMediaType', 'contentSchema']);
const FORMATS = new Set(['date-time', 'time', 'date', 'duration', 'email', 'hostname', 'uri', 'ipv4', 'ipv6', 'uuid']);
const ANNOTATIONS = new Set(['title', 'description', 'default', '$comment', 'examples', 'deprecated', 'readOnly', 'writeOnly', '$defs', 'definitions', '$schema', '$id']);

// 走過每一個 schema 節點（屬性名稱不會被誤認成關鍵字）
export function walk(node, fn, path = '') {
  if (!isObj(node)) return;
  fn(node, path);
  for (const k of ['properties', '$defs', 'definitions', 'patternProperties', 'dependentSchemas']) {
    if (isObj(node[k])) for (const [n, s] of Object.entries(node[k])) walk(s, fn, `${path}/${k}/${n}`);
  }
  for (const k of ['anyOf', 'allOf', 'oneOf', 'prefixItems']) {
    if (Array.isArray(node[k])) node[k].forEach((s, i) => walk(s, fn, `${path}/${k}/${i}`));
  }
  for (const k of ['items', 'not', 'if', 'then', 'else', 'contains', 'additionalProperties', 'propertyNames']) {
    if (isObj(node[k])) walk(node[k], fn, `${path}/${k}`);
  }
}

const resolveRef = (root, ref) => {
  if (ref === '#') return root;
  if (typeof ref !== 'string' || !ref.startsWith('#/')) return undefined;
  return ref.slice(2).split('/').reduce((n, p) => (n == null ? undefined : n[decodeURIComponent(p).replace(/~1/g, '/').replace(/~0/g, '~')]), root);
};

// $defs 之間有沒有繞回自己
function recursiveRefs(root) {
  const bad = new Set();
  const visit = (node, stack, at) => walk(node, (n, p) => {
    if (typeof n.$ref !== 'string' || n.$ref === '#') return;
    if (stack.includes(n.$ref)) { bad.add(n.$ref); return; }
    const t = resolveRef(root, n.$ref);
    if (t && stack.length < 40) visit(t, [...stack, n.$ref], at + p);
  }, at);
  visit(root, [], '');
  return bad;
}

// 必填路徑上一直要求自己：沒有任何 JSON 可以符合
function neverMatches(root, node, stack = []) {
  if (!isObj(node)) return false;
  if (stack.includes(node)) return true;
  const s = [...stack, node];
  if (typeof node.$ref === 'string') { const t = resolveRef(root, node.$ref); if (t) return neverMatches(root, t, s); }
  if (Array.isArray(node.anyOf) && node.anyOf.length) return node.anyOf.every((x) => neverMatches(root, x, s));
  if (Array.isArray(node.allOf) && node.allOf.some((x) => neverMatches(root, x, s))) return true;
  const t = typesOf(node);
  if (t.length && !(t.length === 1 && t[0] === 'object')) return false;
  return (node.required || []).some((k) => isObj(node.properties?.[k]) && neverMatches(root, node.properties[k], s));
}

const allowsNull = (s, root, depth = 0) => {
  if (!isObj(s) || depth > 20) return false;
  if (typesOf(s).includes('null') || s.const === null || (Array.isArray(s.enum) && !s.type && s.enum.includes(null))) return true;
  if (Array.isArray(s.anyOf)) return s.anyOf.some((x) => allowsNull(x, root, depth + 1));
  if (typeof s.$ref === 'string') return allowsNull(resolveRef(root, s.$ref), root, depth + 1);
  return false;
};

/** 欄位路徑 → 人看得懂的位置。只拿掉關鍵字，剛好叫 items 的欄位要留著。 */
export function pathLabel(path) {
  const out = []; const p = path.replace(/^#/, '').split('/').filter(Boolean);
  for (let i = 0; i < p.length; i++) {
    if (['properties', '$defs', 'definitions', 'patternProperties', 'dependentSchemas'].includes(p[i])) { i++; if (i < p.length) out.push(p[i]); }
    else if (['anyOf', 'allOf', 'oneOf', 'prefixItems'].includes(p[i])) { i++; out.push(`第 ${+p[i] + 1} 種`); }
    else out.push(p[i] === 'items' ? '每一筆' : p[i]);
  }
  return out.join(' › ') || '整份';
}

/** 回傳 [{level, code, path, msg, doc}]。reject＝文件說會回 400；fail＝API 會收但一定失敗；maybe＝不在支援清單，文件沒明說會不會退；warn＝要小心。 */
export function lintSchema(root) {
  const out = [];
  const add = (level, code, path, msg, doc = DOCS.rules) => out.push({ level, code, path: path || '/', msg, doc });
  if (!isObj(root)) { add('reject', 'not-object', '', 'schema 要是一個 JSON 物件'); return out; }
  for (const r of recursiveRefs(root)) add('reject', 'recursive', r, `${r} 會繞回自己；改成平的清單，每一筆記自己的上層`);
  if (!out.length && neverMatches(root, root)) add('fail', 'never', '', '必填欄位一直要求再包一層自己，沒有任何 JSON 能符合', DOCS.failed);

  walk(root, (n, p) => {
    const keys = Object.keys(n);
    const objectish = typesOf(n).includes('object') || 'properties' in n;
    for (const k of keys) {
      if (k === 'oneOf') add('reject', 'oneOf', p, '不支援 oneOf，改用 anyOf');
      else if (k === 'not') add('reject', 'not', p, '不支援 not');
      else if (NUMERIC.has(k)) add('reject', 'numeric', p, `不支援 ${k}；寫進說明文字，回來再自己檢查`);
      else if (ARRAY_LIMITS.has(k)) add('reject', 'array-limit', p, `陣列不支援 ${k}`);
      else if (LOOSE.has(k)) {
        if (objectish || 'anyOf' in n || '$ref' in n) add('reject', 'nonstandard', p, `${k} 不是 JSON Schema 的關鍵字`, DOCS.keywords);
        else add('warn', 'not-enforced', p, `${k} 會被接受，但不會照著做`, DOCS.keywords);
      } else if (STD_UNLISTED.has(k)) add('maybe', 'unlisted', p, `${k} 不在官方的支援清單裡`);
      else if (!OK_KEYS.has(k)) add('reject', 'nonstandard', p, k === 'nullable' ? 'nullable 會被退，改成 type 清單加上 null' : `${k} 不是 JSON Schema 的關鍵字`, DOCS.keywords);
    }
    if ('minItems' in n && ![0, 1].includes(n.minItems)) add('reject', 'min-items', p, 'minItems 只能是 0 或 1');
    if ('minLength' in n || 'maxLength' in n) add('warn', 'length', p, '字數上下限會被接受，但不會照著做，回來要自己量');
    if (typeof n.$ref === 'string') {
      if (n.$ref === '#') add('warn', 'root-ref', p, '指回整份 schema：API 會收，但官方說不支援巢狀自己');
      else if (!n.$ref.startsWith('#')) add('reject', 'external-ref', p, '不能引用外部網址的 schema');
      else if (resolveRef(root, n.$ref) === undefined) add('reject', 'missing-ref', p, `找不到 ${n.$ref}`);
    }
    if (Array.isArray(n.enum) && n.enum.some((v) => typeof v === 'object' && v !== null)) add('reject', 'enum-complex', p, 'enum 裡只能放文字、數字、真假或 null');
    if (typeof n.const === 'object' && n.const !== null) add('reject', 'enum-complex', p, 'const 只能放文字、數字、真假或 null');
    if (Array.isArray(n.enum)) {
      const low = n.enum.filter((v) => typeof v === 'string').map((v) => v.toLowerCase());
      if (new Set(low).size !== low.length) add('warn', 'enum-case', p, '有選項只差大小寫，5.5 和更早的模型可能選錯');
    }
    if (Array.isArray(n.anyOf) && keys.some((k) => k !== 'anyOf' && !ANNOTATIONS.has(k))) add('reject', 'anyof-sibling', p, 'anyOf 旁邊不能再放 type、properties 這類條件');
    if (Array.isArray(n.allOf)) {
      if (n.allOf.length > 1 && n.allOf.some((s) => isObj(s) && ('$ref' in s || 'anyOf' in s || 'allOf' in s))) add('reject', 'allof-nested', p, 'allOf 有兩個以上時，裡面不能直接放 $ref、anyOf 或 allOf');
      const ts = n.allOf.filter(isObj).map(typesOf).filter((t) => t.length);
      if (ts.length > 1 && !ts[0].some((t) => ts.every((x) => x.includes(t)))) add('reject', 'allof-conflict', p, 'allOf 裡的 type 互相衝突');
    }
    if (typeof n.format === 'string' && !FORMATS.has(n.format)) add('reject', 'format', p, `format「${n.format}」不在支援清單裡`);
    if (typeof n.pattern === 'string') {
      if (/\(\?[=!<]/.test(n.pattern) || /\\[1-9]/.test(n.pattern) || /\\[bB]/.test(n.pattern)) add('reject', 'pattern', p, '這個比對式用了不支援的寫法（往前後看、回頭引用或字界）', DOCS.regex);
    }
    if (objectish) {
      if (n.additionalProperties !== false) add('reject', 'additional', p, '物件要寫 additionalProperties: false');
      const props = isObj(n.properties) ? n.properties : {};
      if (!Object.keys(props).length) add('warn', 'empty-object', p, '沒列出任何欄位，只會回 {}；改成 key／value 的清單', DOCS.keys);
      const req = new Set(Array.isArray(n.required) ? n.required : []);
      for (const k of req) if (!(k in props)) add('reject', 'required-unknown', p, `必填的「${k}」沒有列在欄位裡，而多的欄位又不准出現`);
      for (const [k, s] of Object.entries(props)) {
        const fp = `${p}/properties/${k}`;
        if (!req.has(k)) add('warn', 'optional', fp, '選填：就算原文有寫，也可能被跳過', DOCS.missing);
        else if (!allowsNull(s, root) && !typesOf(s).includes('boolean') && !typesOf(s).includes('array') && !typesOf(s).includes('object') && !('const' in s)) {
          add('warn', 'may-invent', fp, '必填又不准留空：原文沒寫時，可能會編一個', DOCS.missing);
        }
      }
    }
    if (isObj(n.items) && isObj(n.items.properties)) {
      const names = Object.keys(n.items.properties);
      const last = n.items.properties[names.at(-1)];
      if (isObj(last) && typesOf(last).includes('string') && !last.enum && !last.format && !last.pattern) add('warn', 'array-last', `${p}/items/properties/${names.at(-1)}`, '每筆最後一欄如果是長文字，清單可能只回一筆就停；後面再放一個短的必填欄位', DOCS.array);
    }
  });
  return out;
}

/** 列出使用者可以勾「原文可能沒有」的欄位 */
export function fieldsOf(root) {
  const f = [];
  walk(root, (n, p) => {
    if (!isObj(n.properties)) return;
    for (const [k, s] of Object.entries(n.properties)) f.push({ path: `${p}/properties/${k}`, name: k, nullable: allowsNull(s, root), required: (n.required || []).includes(k) });
  });
  return f;
}

function makeNullable(s) {
  if (!isObj(s)) return s;
  if ('enum' in s || 'const' in s || 'allOf' in s || '$ref' in s || !s.type) {
    if (Array.isArray(s.anyOf)) return { ...s, anyOf: [...s.anyOf, { type: 'null' }] };
    const { description, title, ...rest } = s;
    return { ...(title && { title }), ...(description && { description }), anyOf: [rest, { type: 'null' }] };
  }
  return { ...s, type: [...typesOf(s), 'null'] };
}

/** 修正會被退的寫法；maybeMissing＝使用者說原文可能沒有的欄位路徑。改不了的留給 lintSchema 報。 */
export function fixSchema(input, maybeMissing = []) {
  const root = clone(input);
  const missing = new Set(maybeMissing);
  const nodes = [];
  walk(root, (n, p) => nodes.push([n, p]));
  const note = (n, t) => { n.description = n.description ? `${n.description}（${t}）` : t; };
  for (const [n] of nodes) {
    for (const k of [...NUMERIC, 'maxItems', 'uniqueItems']) if (k in n) { note(n, `${k}: ${n[k]}`); delete n[k]; }
    if ('minItems' in n && ![0, 1].includes(n.minItems)) { note(n, `minItems: ${n.minItems}`); n.minItems = 1; }
    if ('oneOf' in n && !('anyOf' in n)) { n.anyOf = n.oneOf; delete n.oneOf; }
    if (typeof n.format === 'string' && !FORMATS.has(n.format)) { note(n, `format: ${n.format}`); delete n.format; }
    for (const k of Object.keys(n)) if (k !== 'nullable' && k !== 'not' && k !== 'oneOf' && !OK_KEYS.has(k) && !STD_UNLISTED.has(k) && !ARRAY_LIMITS.has(k)) { note(n, `${k}: ${JSON.stringify(n[k])}`); delete n[k]; }
    if (typesOf(n).includes('object') || 'properties' in n) {
      if (!isObj(n.additionalProperties) && n.additionalProperties !== true) n.additionalProperties = false;
    }
  }
  // 由深到淺處理 null，路徑才不會跑掉
  for (const [n, p] of nodes.reverse()) {
    if (!isObj(n.properties)) continue;
    const req = new Set(n.required || []);
    for (const k of Object.keys(n.properties)) {
      const s = n.properties[k];
      const wants = missing.has(`${p}/properties/${k}`) || !req.has(k) || (isObj(s) && s.nullable === true);
      if (isObj(s)) delete s.nullable;
      if (wants && !allowsNull(s, root)) n.properties[k] = makeNullable(s);
    }
    // 必填清單裡有、欄位裡沒有的名字可能是打錯字：留著，讓 lintSchema 提醒
    n.required = [...Object.keys(n.properties), ...[...req].filter((k) => !(k in n.properties))];
  }
  return root;
}

// ───────── 2. 收到後：逐筆分三堆 ─────────
export function compile(schema) {
  const s = clone(schema);
  delete s.$schema; delete s.$id;
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  addFormats(ajv);
  return ajv.compile(s);
}

// 每百萬 token 的美元價（輸入、輸出、讀快取）；官方價目頁 2026-12-29。寫快取以 5 分鐘版 1.25 倍算，批次打對折。
export const PRICES = { 'claude-opus-5-6': [4, 20, 0.2], 'claude-sonnet-5-6': [2, 10, 0.1] };

const REASONS = {
  schema_enforcement_failed: ['retry', '停止原因是「沒照格式」。整筆丟掉，重送一次'],
  max_tokens: ['retry', '寫到字數上限被切斷。調高 max_tokens 再重送'],
  length: ['retry', '被切斷，也可能是格式沒對上，這種介面分不出來'],
  model_context_window_exceeded: ['human', '內容塞滿了。先把輸入縮短，照原樣重送沒有用'],
  refusal: ['human', '模型拒絕回答。照原樣重送通常沒有用，請人看'],
  content_filter: ['human', '被內容過濾擋下，請人看'],
  stop_sequence: ['retry', '碰到停止字串就停了，JSON 可能不完整'],
  tool_use: ['human', 'AI 要求執行動作，不是交回資料（原型未做）'],
  tool_calls: ['human', 'AI 要求執行動作，不是交回資料（原型未做）'],
  pause_turn: ['retry', '還沒講完就暫停，要接著送才會有結果'],
};

/** 認得：Claude 回覆與批次結果、OpenAI 的 Chat Completions、Responses 與批次結果；其他物件當成沒有外層的資料。 */
export function readRecord(rec, i) {
  const base = { id: `第 ${i + 1} 筆`, stop: null, text: null, model: null, usage: null, kind: 'text', problem: null };
  if (typeof rec === 'string') return { ...base, text: rec };
  if (!isObj(rec)) return { ...base, text: JSON.stringify(rec) };
  let id = rec.custom_id || base.id;
  let m = rec;
  if (isObj(rec.result) && rec.result.type) {
    if (rec.result.type !== 'succeeded') { const e = rec.result.error?.error?.type || rec.result.error?.type; return { ...base, id, kind: 'batch', stop: rec.result.type, resend: rec.result.type === 'expired' || (rec.result.type === 'errored' && e !== 'invalid_request_error'), problem: e === 'invalid_request_error' ? '請求本身有錯，照原樣重送沒有用' : `批次結果是 ${rec.result.type}，沒有回覆` }; }
    m = rec.result.message;
  }
  if (isObj(rec.response) && 'body' in rec.response) { // OpenAI 批次檔
    if (rec.error || rec.response.status_code >= 400 || !isObj(rec.response.body)) { const c = rec.response.status_code, own = c >= 400 && c < 500 && c !== 408 && c !== 429; return { ...base, id, kind: 'batch', stop: 'errored', resend: !own, problem: own ? `請求本身有錯（HTTP ${c}），照原樣重送沒有用` : '這一筆的請求失敗，沒有回覆' }; }
    m = rec.response.body;
  } else if (rec.custom_id && isObj(rec.error)) return { ...base, id, kind: 'batch', stop: 'errored', resend: true, problem: '這一筆的請求失敗，沒有回覆' };
  if (isObj(m) && m.object === 'response' && Array.isArray(m.output)) { // OpenAI Responses
    const parts = m.output.flatMap((o) => (o?.type === 'message' && Array.isArray(o.content) ? o.content : []));
    const texts = parts.filter((c) => c?.type === 'output_text');
    const why = m.incomplete_details?.reason;
    const stop = parts.some((c) => c?.type === 'refusal') ? 'refusal' : m.status === 'completed' ? (!texts.length && m.output.some((o) => o?.type === 'function_call') ? 'tool_calls' : 'stop') : why === 'max_output_tokens' ? 'max_tokens' : why || m.status || 'unknown';
    return { ...base, id: rec.custom_id || m.id || id, kind: 'openai', stop, text: texts.length ? texts.map((c) => c.text).join('') : null, model: m.model || null, usage: m.usage || null };
  }
  if (isObj(m) && Array.isArray(m.content) && 'stop_reason' in m) {
    const t = m.content.filter((b) => b && b.type === 'text');
    return { ...base, id: rec.custom_id || m.id || id, kind: m === rec ? 'claude' : 'batch', stop: m.stop_reason, text: t.length ? t.at(-1).text : null, model: m.model || null, usage: m.usage || null };
  }
  if (isObj(m) && Array.isArray(m.choices) && m.choices[0]) {
    const c = m.choices[0];
    return { ...base, id: rec.custom_id || m.id || id, kind: 'openai', stop: c.message?.refusal ? 'refusal' : c.finish_reason, text: c.message?.content ?? c.message?.refusal ?? null, model: m.model || null, usage: m.usage ? { input_tokens: m.usage.prompt_tokens, output_tokens: m.usage.completion_tokens } : null };
  }
  return { ...base, id, kind: 'bare', text: JSON.stringify(rec) };
}

const errText = (validate) => validate.errors.slice(0, 3).map((e) => {
  const at = e.instancePath || '最外層';
  if (e.keyword === 'required') return `${at} 少了「${e.params.missingProperty}」`;
  if (e.keyword === 'additionalProperties') return `${at} 多了「${e.params.additionalProperty}」`;
  if (e.keyword === 'type') return `${at} 型別要是 ${[].concat(e.params.type).join(' 或 ')}`;
  if (e.keyword === 'enum') return `${at} 不在選項裡`;
  return `${at} 不符合 ${e.keyword}`;
}).join('；');

/** 硬補：修復工具會補成什麼、補完會不會通過格式檢查（只拿來示警，不會當成結果） */
export function patchTrap(text, validate) {
  try { const value = JSON.parse(jsonrepair(text)); return { value, passes: !!validate(value) }; } catch { return null; }
}

export function triage(rec, i, validate) {
  const r = readRecord(rec, i);
  const res = { ...r, bucket: 'human', why: '', value: undefined, trap: null };
  let parsed; let parseOk = false;
  if (typeof r.text === 'string') { try { parsed = JSON.parse(r.text); parseOk = true; } catch { /* 不是完整的 JSON */ } }
  if (!parseOk && r.text) res.trap = patchTrap(r.text, validate);
  if (r.problem) return { ...res, bucket: r.resend ? 'retry' : 'human', why: r.problem };
  if (r.stop && r.stop !== 'end_turn' && r.stop !== 'stop') {
    const [bucket, why] = REASONS[r.stop] || ['human', `沒看過的停止原因 ${r.stop}，先不要用`];
    return { ...res, bucket, why };
  }
  if (r.text === null) return { ...res, bucket: 'retry', why: '回覆裡沒有文字' };
  if (!parseOk) return { ...res, bucket: 'retry', why: '不是完整的 JSON' };
  if (r.kind === 'bare' && !validate(parsed)) return { ...res, why: `認不出是哪種回覆，直接當資料看又不合格式（${errText(validate)}）。先別重送，確認貼的是什麼` };
  if (!validate(parsed)) return { ...res, bucket: 'retry', why: `格式不合：${errText(validate)}` };
  if (!r.stop) return { ...res, bucket: 'human', value: parsed, why: '格式對，但沒附停止原因，看不出有沒有被切斷' };
  return { ...res, bucket: 'use', value: parsed, why: '正常結束，格式也對' };
}

/** 整批：同一個編號失敗兩次以上，就別再重送，改交給人（官方步驟 3、4）。 */
export function triageAll(records, schema) {
  const validate = compile(schema);
  const rows = records.map((r, i) => triage(r, i, validate));
  const fails = new Map();
  for (const r of rows) if (r.bucket === 'retry') fails.set(r.id, (fails.get(r.id) || 0) + 1);
  const used = new Set(rows.filter((r) => r.bucket === 'use').map((r) => r.id));
  for (const r of rows) {
    if (r.bucket !== 'retry') continue;
    if (used.has(r.id)) { r.bucket = 'done'; r.why = `${r.why}（重送的那筆已經成功）`; }
    else if (fails.get(r.id) > 1) { r.bucket = 'human'; r.why = `已經失敗 ${fails.get(r.id)} 次，先對照提示詞和 schema 要的欄位一不一樣，不要再重送`; }
  }
  return rows;
}

export function costOf(r) {
  const p = PRICES[r.model];
  if (!p || !r.usage) return null;
  const u = r.usage;
  const usd = ((u.input_tokens || 0) * p[0] + (u.cache_creation_input_tokens || 0) * p[0] * 1.25 + (u.cache_read_input_tokens || 0) * p[2] + (u.output_tokens || 0) * p[1]) / 1e6;
  return r.kind === 'batch' ? usd / 2 : usd;
}

/** 貼上的文字 → 一筆一筆：JSON 陣列、單一物件、JSONL，或每行一段純文字 */
export function splitInput(text) {
  const t = text.trim();
  if (!t) return [];
  try {
    const v = JSON.parse(t);
    return Array.isArray(v) ? v : [v];
  } catch { /* 往下當成一行一筆 */ }
  const lines = t.split(/\r?\n/).filter((l) => l.trim());
  const parsed = lines.map((l) => { try { return JSON.parse(l); } catch { return undefined; } });
  // 每行都從 { 開始，就算全部斷掉也是一行一筆
  if (parsed.some(isObj) || (lines.length > 1 && lines.every((l) => /^\s*\{\s*\S/.test(l)))) return lines.map((l, i) => (parsed[i] === undefined ? l : parsed[i]));
  return [t];
}
