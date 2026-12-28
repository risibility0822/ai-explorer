// huli 那一頁：每個 <pre> 裡的程式碼，三個工具各留下幾塊。
import fs from 'node:fs'
import { JSDOM } from '/work/t/node_modules/jsdom/lib/api.js'
import { extract } from '/work/t/node_modules/webxtract/dist/browser.js'
const X = JSON.parse(fs.readFileSync('/work/pages/extracted.json')).huli, n = s => s.replace(/[\s\\]/g, '')
const h = fs.readFileSync('/work/pages/huli.html', 'utf8')
const d = new JSDOM(h).window.document
const pre = [...d.querySelectorAll('td.code pre, pre')].filter(p => !p.closest('.gutter')).map(p => n(p.textContent)).filter(s => s.length > 5)
const out = { blocks: pre.length }
for (const t of ['webxtract', 'readability', 'defuddle']) out[t] = pre.filter(s => n(X[t].md).includes(s)).length
console.log(out, d.querySelector('figure.highlight, .code')?.outerHTML.slice(0, 400))
fs.writeFileSync('/work/pages/codeblock.json', JSON.stringify(out))
// 自己寫的最小重現：同一段程式碼，有行號表格 vs 沒有
const para = '<p>這一段是說明文字，長度要夠，讓工具知道這是一篇正常的文章，而不是選單或廣告。我們接著看下面的程式碼。</p>'
const page = c => `<html><head><title>測試</title></head><body><article><h1>測試程式碼</h1>${para}${para}${c}${para}${para}</article></body></html>`
const A = '<pre><code>const answer = 42;\nconsole.log(answer);</code></pre>'
const B = '<figure class="highlight js"><table><tr><td class="gutter"><pre><span class="line">1</span><br><span class="line">2</span><br></pre></td><td class="code"><pre><span class="line">const answer = 42;</span><br><span class="line">console.log(answer);</span><br></pre></td></tr></table></figure>'
for (const [k, c] of [['一般 pre', A], ['Hexo 行號表格', B]]) console.log(k, (await extract(page(c), { formats: ['markdown'] })).markdown.includes('answer = 42'))
