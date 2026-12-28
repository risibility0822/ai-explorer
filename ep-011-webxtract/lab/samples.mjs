import fs from 'node:fs'
import { extract } from '/work/t/node_modules/webxtract/dist/browser.js'
const S = JSON.parse(fs.readFileSync('/work/pages/samples.json')); const out = {}
for (const f of Object.keys(S)) { const r = await extract(fs.readFileSync('/work/pages/' + f, 'utf8'), { url: S[f].url, formats: ['markdown'] }); out[f] = r; console.log(f, r.title, r.authors, r.publishedAt, r.isArticle, r.isArticleConfidence, r.markdown.length, '\n', r.markdown.slice(0, 900), '\n...\n', r.markdown.slice(-500)) }
fs.writeFileSync('/work/pages/samples_out.json', JSON.stringify(Object.fromEntries(Object.entries(out).map(([k, r]) => [k, { title: r.title, date: r.publishedAt, markdown: r.markdown }])), null, 1))
// huli 那一頁少了什麼
const X = JSON.parse(fs.readFileSync('/work/pages/extracted.json')); const n = s => s.replace(/[\s`*\\_>#-]/g, '')
const flat = n(X.huli.webxtract.md); const miss = fs.readFileSync('/work/pages/huli.txt', 'utf8').split('\n').map(s => s.trim()).filter(s => s.length > 8 && !flat.includes(n(s).slice(0, 14)))
console.log('HULI 少', miss.length, miss.map(s => s.length).reduce((a, b) => a + b, 0), miss.map(s => s.slice(0, 50)))
