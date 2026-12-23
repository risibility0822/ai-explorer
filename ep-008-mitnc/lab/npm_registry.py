"""80 個有 package.json 的 MITNC repo，用名稱去 npm registry 查有沒有發布、最新版是什麼授權。只讀公開 API，在主機上跑（標準函式庫）：python3 ep-008-mitnc/lab/npm_registry.py"""
import json,urllib.request,urllib.parse
from concurrent.futures import ThreadPoolExecutor
r=[x for x in json.load(open('ep-008-mitnc/lab/out/sample.json')) if 'package.json' in x['meta']]
def q(x):
    o={'repo':x['repo'],'name':x.get('npm_name'),'private':x.get('private')}
    if x.get('private') or not x.get('npm_name'): return o
    try:
        d=json.load(urllib.request.urlopen('https://registry.npmjs.org/'+urllib.parse.quote(x['npm_name'],safe='@'),timeout=12)); v=d['dist-tags']['latest']; m=d['versions'][v]
        repo=json.dumps(m.get('repository') or '')
        o.update(on_npm=True,same_repo=x['repo'].lower() in repo.lower(),latest=v,published=d['time'][v][:10],npm_license=m.get('license'))
    except Exception as e: o['on_npm']=False; o['err']=str(e)[:40]
    return o
with ThreadPoolExecutor(8) as ex: rows=list(ex.map(q,r))
json.dump(rows,open('ep-008-mitnc/lab/out/npm_registry.json','w'),ensure_ascii=False,indent=1)
print('private',sum(bool(x['private']) for x in rows),'on npm same repo',[ (x['name'],x['latest'],x['published'],x['npm_license']) for x in rows if x.get('same_repo')])
