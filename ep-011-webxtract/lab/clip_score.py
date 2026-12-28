import json, sys
sys.argv = ['x']; src = open('/work/lab/score.py').read().split('rows = {}')[0]; exec(src)
C = json.load(open('/work/pages/clip_extracted.json')); out = {}
for k, l in L.items():
    g = grams(reference(k, l)); h = grams(plain(C[k]['md'])); hit = sum((g & h).values()); rec, pre = hit / sum(g.values()), hit / max(1, sum(h.values()))
    out[k] = dict(f1=round(2 * rec * pre / (rec + pre), 3) if hit else 0, recall=round(rec, 3), precision=round(pre, 3), title=norm(C[k].get('title')) == norm(l['title']), titleGot=C[k].get('title'), date=C[k].get('date'), isArticle=C[k].get('isArticle'))
    print(k, out[k])
s = dict(meanF1=round(sum(v['f1'] for v in out.values()) / len(out), 3), pass90=sum(v['f1'] >= .9 for v in out.values()), title=sum(v['title'] for v in out.values()), date=sum(v['date'] == L[k]['date'] for k, v in out.items()))
print(s); json.dump(dict(summary=s, pages=out), open('/work/pages/clip_scores.json', 'w'), ensure_ascii=False, indent=1)
