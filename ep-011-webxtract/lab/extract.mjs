// 同一份 HTML 餵給三個工具，存下各自的標題、作者、日期、Markdown，以及時間（暖機後 5 次取中位數）。
import fs from 'node:fs'
import { extract } from '/work/t/node_modules/webxtract/dist/browser.js'
import { JSDOM } from '/work/t/node_modules/jsdom/lib/api.js'
import { parseHTML } from '/work/t/node_modules/linkedom/esm/index.js'
import R from '/work/t/node_modules/@mozilla/readability/index.js'
import Turndown from '/work/t/node_modules/turndown/lib/turndown.cjs.js'
import { Defuddle } from '/work/t/node_modules/defuddle/dist/node.js'
import { encode } from '/work/t/node_modules/gpt-tokenizer/esm/encoding/o200k_base.js'
const cap = JSON.parse(fs.readFileSync('/work/pages/capture.json')).pages
const tools = {
  webxtract: async (h, url) => { const r = await extract(h, { url, formats: ['markdown'] }); return { title: r.title, author: r.authors.join('、'), date: r.publishedAt, isArticle: r.isArticle, md: r.markdown } },
  readability: async (h, url) => { const { document } = parseHTML(h); const r = new R.Readability(document).parse(); return { title: r?.title, author: r?.byline, date: r?.publishedTime, md: r ? new Turndown().turndown(r.content) : '' } },
  defuddle: async (h, url) => { const { document } = parseHTML(h); const r = await Defuddle(document, url, { markdown: true, useAsync: false }); return { title: r.title, author: r.author, date: r.published, md: r.content } },
}
const out = {}
for (const [k, c] of Object.entries(cap)) {
  if (c.status !== 200) continue
  const h = fs.readFileSync(`/work/pages/${k}.html`, 'utf8')
  const o = out[k] = { url: c.url, htmlBytes: Buffer.byteLength(h), htmlTokens: encode(h, { allowedSpecial: 'all' }).length, visibleTokens: encode(fs.readFileSync(`/work/pages/${k}.txt`, 'utf8')).length }
  for (const [n, f] of Object.entries(tools)) {
    try {
      const ts = []; let r
      for (let i = 0; i < 7; i++) { const t = performance.now(); r = await f(h, c.url); if (i > 1) ts.push(performance.now() - t) }
      ts.sort((a, b) => a - b)
      o[n] = { ...r, md: r.md || '', ms: +ts[2].toFixed(1), tokens: encode(r.md || '').length }
    } catch (e) { o[n] = { error: String(e).slice(0, 200), md: '', tokens: 0 } }
  }
}
fs.writeFileSync('/work/pages/extracted.json', JSON.stringify(out, null, 1))
for (const [k, o] of Object.entries(out)) console.log(k, o.htmlTokens, ...Object.keys(tools).map(n => `${n}:${o[n].error || o[n].md.length + '字/' + o[n].tokens + 't/' + o[n].ms + 'ms'}`))
