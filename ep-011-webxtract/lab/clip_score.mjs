// 「全選複製再貼上」拿到的 HTML，丟給 webxtract，存成跟主測試同樣的格式，再用 score.py 的算法打分。
import fs from 'node:fs'
import { extract } from '/work/t/node_modules/webxtract/dist/browser.js'
const X = JSON.parse(fs.readFileSync('/work/pages/extracted.json')); const out = {}
for (const k of Object.keys(X)) { try { const r = await extract(fs.readFileSync(`/work/clip/${k}.html`, 'utf8'), { formats: ['markdown'] }); out[k] = { title: r.title, date: r.publishedAt, author: r.authors.join('、'), isArticle: r.isArticle, md: r.markdown } } catch (e) { out[k] = { error: String(e), md: '' } } }
fs.writeFileSync('/work/pages/clip_extracted.json', JSON.stringify(out))
console.log('huli 程式碼還在嗎：貼上', out.huli.md.includes('1013904223'), '整頁', X.huli.webxtract.md.includes('1013904223'), 'readability', X.huli.readability.md.includes('1013904223'), 'defuddle', X.huli.defuddle.md.includes('1013904223'))
