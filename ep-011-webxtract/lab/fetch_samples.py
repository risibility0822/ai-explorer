"""抓兩頁可以重新散布的真實網頁當原型範例（原封不動，只改副檔名成 .txt）。
行政院：政府資料開放授權條款第 1 版；維基百科：CC BY-SA 4.0。"""
import urllib.request, hashlib, json, urllib.parse
S = {'sample-ey.txt': 'https://www.ey.gov.tw/Page/9277F759E41CCD91/db348069-f5fb-471c-a132-648e0f474bdf',
     'sample-wiki.txt': 'https://zh.wikipedia.org/zh-tw/' + urllib.parse.quote('花生')}
out = {}
for f, u in S.items():
    b = urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0'}), timeout=30).read()
    open('/work/pages/' + f, 'wb').write(b); out[f] = dict(url=u, bytes=len(b), sha256=hashlib.sha256(b).hexdigest())
json.dump(out, open('/work/pages/samples.json', 'w'), indent=1); print(out)
