"""拿人工標的答案（labels.json：正文從哪一行到哪一行、標題、作者、日期）替三個工具打分。
正文分數跟 webxtract 作者的中文測法一樣：去掉標點空白後，比相鄰兩個字的重疊（F1）。
recall＝正文留住多少，precision＝拿到的東西有多少真的是正文。只輸出分數，不輸出文章內容。"""
import json, re, sys
from collections import Counter
L = json.load(open('/work/lab/labels.json')); X = json.load(open('/work/pages/extracted.json'))
def plain(md):
    md = re.sub(r'^---\n.*?\n---\n', '', md, flags=re.S)
    md = re.sub(r'!\[[^\]]*\]\((?:[^()]|\([^)]*\))*\)', ' ', md)
    md = re.sub(r'\[([^\]]*)\]\((?:[^()]|\([^)]*\))*\)', r'\1', md)
    return re.sub(r'<[^>]+>', ' ', md)
norm = lambda s: re.sub(r'[\W_]+', '', s or '').lower()
def grams(s): s = norm(s); return Counter(s[i:i + 2] for i in range(len(s) - 1))
def reference(k, l):
    lines = [x.strip() for x in open(f'/work/pages/{k}.txt') if x.strip()]
    a = next(i for i, x in enumerate(lines) if x.startswith(l['from']))
    b = max(i for i, x in enumerate(lines) if x.startswith(l['to']))
    assert b >= a, k
    return '\n'.join(x for x in lines[a:b + 1] if not any(x.startswith(d) for d in l['drop']))
rows = {}
for k, l in L.items():
    ref = reference(k, l); g = grams(ref); o = X[k]
    r = rows[k] = dict(refChars=len(norm(ref)), htmlBytes=o['htmlBytes'], htmlTokens=o['htmlTokens'], visibleTokens=o['visibleTokens'], tools={})
    for t in ('webxtract', 'readability', 'defuddle'):
        e = o[t]; h = grams(plain(e['md'])); hit = sum((g & h).values())
        rec, pre = hit / sum(g.values()), hit / max(1, sum(h.values()))
        r['tools'][t] = dict(f1=round(2 * rec * pre / (rec + pre), 3) if hit else 0, recall=round(rec, 3), precision=round(pre, 3), ms=e.get('ms'), tokens=e['tokens'],
            title=norm(l['title']) == norm(e.get('title')), titleGot=e.get('title'),
            author=(norm(l['author']) in norm(e.get('author'))) if l['author'] else not e.get('author'), authorGot=e.get('author'),
            date=str(e.get('date') or '')[:10] == l['date'], dateGot=e.get('date'), isArticle=e.get('isArticle'), error=e.get('error'))
med = lambda v: sorted(v)[len(v) // 2] if len(v) % 2 else (sorted(v)[len(v) // 2 - 1] + sorted(v)[len(v) // 2]) / 2
S = {t: dict(meanF1=round(sum(r['tools'][t]['f1'] for r in rows.values()) / len(rows), 3), pass90=sum(r['tools'][t]['f1'] >= .9 for r in rows.values()), meanRecall=round(sum(r['tools'][t]['recall'] for r in rows.values()) / len(rows), 3), meanPrecision=round(sum(r['tools'][t]['precision'] for r in rows.values()) / len(rows), 3),
     title=sum(r['tools'][t]['title'] for r in rows.values()), author=sum(r['tools'][t]['author'] for r in rows.values()), date=sum(r['tools'][t]['date'] for r in rows.values()), medianMs=med([r['tools'][t]['ms'] for r in rows.values()]), medianTokens=med([r['tools'][t]['tokens'] for r in rows.values()])) for t in ('webxtract', 'readability', 'defuddle')}
S['pages'] = len(rows); S['medianHtmlTokens'] = med([r['htmlTokens'] for r in rows.values()]); S['medianVisibleTokens'] = med([r['visibleTokens'] for r in rows.values()])
S['sum'] = dict(html=sum(r['htmlTokens'] for r in rows.values()), visible=sum(r['visibleTokens'] for r in rows.values()), webxtract=sum(r['tools']['webxtract']['tokens'] for r in rows.values()))
json.dump(dict(summary=S, pages=rows), open('/work/pages/scores.json', 'w'), ensure_ascii=False, indent=1)
print(json.dumps(S, ensure_ascii=False, indent=0))
for k, r in rows.items():
    print(k, r['refChars'], r['htmlTokens'], r['visibleTokens'], *[f"| {v['f1']} r{v['recall']} p{v['precision']} T{int(v['title'])}A{int(v['author'])}D{int(v['date'])}" for v in r['tools'].values()])
    for t, v in r['tools'].items():
        for f in ('title', 'author', 'date'):
            if not v[f]: print('     ', t, f, repr(v[f + 'Got'])[:110])
