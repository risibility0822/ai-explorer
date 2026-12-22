"""用官方程式（commontraces cli 0.4.7 的規則＋commontraces-redactor 模型）清洗合成日誌，量每一層漏掉了什麼。

在沙盒裡跑：python lab/eval_python.py corpus out_py
  - 規則：cli/commontraces.py 的 Redactor().apply_structured（官方原樣 import）
  - 模型：模型 repo 的 infer.Redactor.predict（預設類別、門檻 0.5）＋ jsonsafe.apply，跟 redact.py 一樣
  - 兩層（both）：先規則、再把規則的輸出交給模型（本集原型的做法）
  - 三層（cli）：直接呼叫 cli 的 prep(path, use_model=True)：轉成 STS 格式 → 規則 → gitleaks 8.30.1（cli 自己下載並驗 SHA-256）→ 隱私模型（cli 固定的 revision b3b3e72）
  - cli_model_values.json：cli 的 model_values() 在規則輸出上找到的值，給瀏覽器版對答案
輸出：out_py/<檔名>.<層>.txt（給 parity 對答案，含金鑰形狀的值，只留在沙盒）、results.json（值已遮成前 4 碼＋長度）
"""
import hashlib, json, os, re, sys, time
sys.path.insert(0, '/work/src/commontraces/cli'); sys.path.insert(0, '/work/src/redactor')
import commontraces as ct
os.environ['COMMONTRACES_GITLEAKS'] = ct.gitleaks_install() if not os.environ.get('COMMONTRACES_GITLEAKS') else os.environ['COMMONTRACES_GITLEAKS']
from infer import Redactor as Model
import jsonsafe
from schema import DEFAULT_REDACT

CORPUS, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
truth = json.load(open(os.path.join(CORPUS, 'truth.json'), encoding='utf-8'))
model = Model('/work/src/redactor', backend='onnx', threads=4)

def mask(v): return v[:4] + '…' + f'({len(v)})'
KEYISH = ('API_KEY_', 'ENV_SECRET', 'BEARER', 'URL_PASSWORD', 'H_KEY_', 'H_UNLABELED', 'H_URL_PW')

def pieces(v):
    """值裡至少 4 個字元的片段（以空白與標點切開），用來看『部分外洩』"""
    return [p for p in re.split(r"[\s,.@()<>/:+\-]+", v) if len(p) >= 4]

def leak(value, variants, out):
    vs = [value] + (variants or [])
    if any(x in out for x in vs): return 'full'
    if any(p in out for p in pieces(value)): return 'partial'
    return 'none'

res = {'files': {}, 'planted': [], 'decoys': {}, 'timing': {}}
texts = {}
for fn in sorted(f for f in os.listdir(CORPUS) if f.endswith('.jsonl')):
    raw = open(os.path.join(CORPUS, fn), encoding='utf-8').read()
    t0 = time.time(); red = ct.Redactor(); rules_out = red.apply_structured(raw); t_rules = time.time() - t0
    t0 = time.time(); sp_raw = model.predict(raw, 0.5, DEFAULT_REDACT); model_out, _ = jsonsafe.apply(raw, sp_raw); t_model = time.time() - t0
    sp_both = model.predict(rules_out, 0.5, DEFAULT_REDACT); both_out, st = jsonsafe.apply(rules_out, sp_both)
    # 官方 cli 的整條流程：prep() = 轉成 STS 格式 → 規則 → gitleaks → 隱私模型（cli 固定的模型版本）
    cli_out, red2, _h = ct.prep(os.path.join(CORPUS, fn), use_model=True); ginfo = red2.gitleaks
    json.dump(ct.model_values(rules_out), open(os.path.join(OUT, f'{fn}.cli_model_values.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    texts[fn] = {'raw': raw, 'rules': rules_out, 'model': model_out, 'both': both_out, 'cli': cli_out}
    res['files'].setdefault('_gitleaks', []).append({'file': fn, 'ran': ginfo.get('ran'), 'replaced': ginfo.get('replaced'), 'why': ginfo.get('why')})
    for k, v in (('rules', rules_out), ('model', model_out), ('both', both_out)):
        open(os.path.join(OUT, f'{fn}.{k}.txt'), 'w', encoding='utf-8').write(v)
    json.dump([dict(s, text=rules_out[s['start']:s['end']]) for s in sp_both], open(os.path.join(OUT, f'{fn}.spans.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    json.dump(red.map, open(os.path.join(OUT, f'{fn}.rulesmap.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    res['files'][fn] = {'gitleaks_replaced': ginfo.get('replaced'), 'bytes': len(raw.encode()), 'rules_s': round(t_rules, 4), 'model_s': round(t_model, 3),
                        'rules_replaced': len(red.map), 'model_spans_on_rules_out': len(sp_both), 'json_still_broken': st['still_broken']}

for p in truth['planted']:
    tx = texts[p['file']]
    row = {'file': p['file'], 'category': p['category'], 'value': mask(p['value']) if p['category'].startswith(KEYISH) else p['value']}
    for k in ('rules', 'model', 'both', 'cli'): row[k] = leak(p['value'], p.get('variants'), tx[k])
    res['planted'].append(row)
for d in truth['decoys']:
    res['decoys'][d] = {k: sum(1 for tx in texts.values() if d in tx['raw'] and d not in tx[k]) for k in ('rules', 'model', 'both', 'cli')}
    res['decoys'][d]['present_in'] = sum(1 for tx in texts.values() if d in tx['raw'])

summ = {}
for k in ('rules', 'model', 'both', 'cli'):
    summ[k] = {'caught': sum(r[k] == 'none' for r in res['planted']), 'partial': sum(r[k] == 'partial' for r in res['planted']),
               'full_leak': sum(r[k] == 'full' for r in res['planted']), 'total': len(res['planted'])}
res['summary'] = summ
cats = sorted({r['category'] for r in res['planted']})
res['by_category'] = {c: {k: [r[k] for r in res['planted'] if r['category'] == c] for k in ('rules', 'model', 'both', 'cli')} for c in cats}
res['versions'] = {'cli': ct.__version__, 'model_repo_commit': 'cc2375359dcb08eac174f4cf2661fbf13150cff4', 'cli_repo_commit': 'd8ea94a5847146c818b7f94368c9d64060bb722f'}
json.dump(res, open(os.path.join(OUT, 'results.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(json.dumps(summ, indent=1))
for c in cats: print(c, {k: ''.join({'none': '·', 'partial': 'p', 'full': 'X'}[x] for x in v) for k, v in res['by_category'][c].items()})
print('decoys', json.dumps(res['decoys']))
