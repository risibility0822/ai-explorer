"""瀏覽器版（本集 engine.js）跟官方 Python（cli 0.4.7）對答案，並量瀏覽器裡的速度。在沙盒裡跑：

  python lab/parity.py site corpus out_py out_js

site/ 是網站的一份副本（vendor/onnxruntime-web-1.31.1、ep/ 底下放本集的 engine.js、rules.json、tokenizers bundle）。
步驟：起一個本機 http 伺服器 → Playwright 開 Chromium → 在頁面裡呼叫 window.CTEngine。
  1. 規則：同一份原始檔，JS 的 applyStructured 換掉的值與編號 vs Python 的 Redactor().map
  2. 模型：同一批文字欄位（JS 的 textFields 從原始檔取出），JS 標出的「確定」片段 vs cli 的 onnx_spans（分數 ≥ 0.5）
  3. 漏網：瀏覽器整條流程（規則 → 模型）與加上必藏字詞後，192 個埋入值還剩幾個完整留在檔案裡
輸出：out_js/parity.json（金鑰形狀的值只留前 4 碼）
"""
import functools, http.server, json, os, sys, threading, time
from playwright.sync_api import sync_playwright
sys.path.insert(0, '/work/src/commontraces/cli')
import commontraces as ct
from collections import Counter

SITE, CORPUS, PY, OUT = sys.argv[1:5]
os.makedirs(OUT, exist_ok=True)
truth = json.load(open(os.path.join(CORPUS, 'truth.json'), encoding='utf-8'))
KEYISH = ('API_KEY_', 'ENV_SECRET', 'BEARER', 'URL_PASSWORD', 'H_KEY_', 'H_UNLABELED', 'H_URL_PW')
def mask(v): return v[:4] + '…' + f'({len(v)})'

open(os.path.join(SITE, 'ep', 'harness.html'), 'w').write("""<!doctype html><meta charset=utf-8><title>harness</title>
<script src="../vendor/onnxruntime-web-1.31.1/ort.wasm.min.js"></script><script src="tokenizers-0.2.0.bundle.js"></script><script src="engine.js"></script>""")

handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=SITE)
handler.log_message = lambda *a: None
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8765), handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()

files = sorted(f for f in os.listdir(CORPUS) if f.endswith('.jsonl'))
res = {'rules': {}, 'model': {}, 'leaks': {}, 'timing': {}}
with sync_playwright() as p:
    b = p.chromium.launch(args=['--disable-dev-shm-usage'])
    pg = b.new_page()
    pg.on('console', lambda m: print('console:', m.text) if m.type == 'error' else None)
    pg.goto('http://127.0.0.1:8765/ep/harness.html')
    pg.evaluate("async () => CTEngine.setRules(await (await fetch('rules.json')).json())")
    t0 = time.time()
    pg.evaluate("() => CTEngine.loadModel()")
    res['timing']['model_load_s'] = round(time.time() - t0, 1)
    for fn in files:
        raw = open(os.path.join(CORPUS, fn), encoding='utf-8').read()
        py_map = json.load(open(os.path.join(PY, f'{fn}.rulesmap.json'), encoding='utf-8'))
        js_map = pg.evaluate("raw => { const r = new CTEngine.Redactor(); r.applyStructured(raw); return Object.fromEntries(r.map); }", raw)
        same = js_map == py_map
        res['rules'][fn] = {'py': len(py_map), 'js': len(js_map), 'identical': same,
                            'only_py': [mask(k) for k in py_map if k not in js_map], 'only_js': [mask(k) for k in js_map if k not in py_map]}
        t0 = time.time()
        fields = pg.evaluate("async t => CTEngine.fieldSpans(t)", raw)
        dt = time.time() - t0
        js_c, py_c, nchar = Counter(), Counter(), 0
        for f in fields:
            nchar += len(f['text'])
            js_c.update((x['value'], x['label']) for x in f['spans'])
            py_c.update((f['text'][x['start']:x['end']], x['label']) for x in ct.onnx_spans(f['text']) if x['score'] >= 0.5)
        both = sum((js_c & py_c).values())
        res['model'][fn] = {'fields': len(fields), 'py': sum(py_c.values()), 'js': sum(js_c.values()), 'both': both,
                            'only_py': sorted(map(list, (py_c - js_c).keys())), 'only_js': sorted(map(list, (js_c - py_c).keys()))}
        res['timing'][fn] = {'chars': nchar, 'model_s': round(dt, 2)}
    # 漏網：瀏覽器整條流程
    hide = ['ana', 'Bluebird', '阿明', 'ec2-34-201-17-8.compute-1.amazonaws.com']
    for fn in files:
        raw = open(os.path.join(CORPUS, fn), encoding='utf-8').read()
        outs = pg.evaluate("""async ([raw, hide]) => {
            const r = new CTEngine.Redactor(); let out = r.applyStructured(raw);
            out = r.applyValues(out, (await CTEngine.modelValues(out)).vals, 'model');
            const mine = r.applyValues(out, hide.map(w => [w, 'PRIVATE']), 'mine', 2);
            const hs = CTEngine.hints(out).map(h => h.value);
            const r2 = new CTEngine.Redactor(); let o2 = r2.applyStructured(raw);
            o2 = r2.applyValues(o2, (await CTEngine.modelValues(o2)).vals, 'model');
            const withHints = r2.applyValues(o2, hs.map(w => [w, 'PRIVATE']), 'hint', 2);
            return { out, mine, withHints, hints: hs };
        }""", [raw, hide])
        res['leaks'][fn] = outs
    b.close()
srv.shutdown()

rows = []
for t in truth['planted']:
    o = res['leaks'][t['file']]
    vs = [t['value']] + t.get('variants', [])
    rows.append({'file': t['file'], 'category': t['category'], 'value': mask(t['value']) if t['category'].startswith(KEYISH) else t['value'],
                 'browser': 'full' if any(v in o['out'] for v in vs) else 'none',
                 'browser_with_words': 'full' if any(v in o['mine'] for v in vs) else 'none',
                 'browser_with_hints': 'full' if any(v in o['withHints'] for v in vs) else 'none',
                 'hinted': any(v in h or h in v for h in o['hints'] for v in vs) if any(v in o['out'] for v in vs) else None})
hints_all = {fn: o['hints'] for fn, o in res['leaks'].items()}
all_hints = sorted({h for o in res['leaks'].values() for h in o['hints']})
res['leaks'] = rows
res['hints'] = hints_all
res['summary'] = {
    'rules_identical_files': sum(v['identical'] for v in res['rules'].values()), 'files': len(files),
    'model_spans_py': sum(v['py'] for v in res['model'].values()), 'model_spans_js': sum(v['js'] for v in res['model'].values()),
    'model_spans_both': sum(v['both'] for v in res['model'].values()),
    'browser_full_leaks': sum(r['browser'] == 'full' for r in rows), 'browser_with_words_full_leaks': sum(r['browser_with_words'] == 'full' for r in rows),
    'browser_with_hints_full_leaks': sum(r['browser_with_hints'] == 'full' for r in rows),
    'hints_distinct': all_hints,
    'planted': len(rows),
    'model_chars_total': sum(v['chars'] for k, v in res['timing'].items() if isinstance(v, dict)),
    'model_s_total': round(sum(v['model_s'] for k, v in res['timing'].items() if isinstance(v, dict)), 2)}
json.dump(res, open(os.path.join(OUT, 'parity.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(json.dumps(res['summary'], ensure_ascii=False, indent=1))
print('leaks:', [(r['file'], r['category'], r['value'], r['hinted']) for r in rows if r['browser'] == 'full'])
print('with hints:', [(r['category'], r['value']) for r in rows if r['browser_with_hints'] == 'full'])
print('with words:', [(r['category'], r['value']) for r in rows if r['browser_with_words'] == 'full'])
for fn, v in res['model'].items():
    if v['only_py'] or v['only_js']: print(fn, 'only_py', v['only_py'][:6], 'only_js', v['only_js'][:6])
for fn, v in res['rules'].items():
    if not v['identical']: print(fn, v)
