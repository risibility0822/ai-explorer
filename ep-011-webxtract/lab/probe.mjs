// 檢查失手的地方：日期原始值、多拿了什麼、少了什麼、純文字與去網址後的 token 數。
import fs from 'node:fs'
import { extract } from '/work/t/node_modules/webxtract/dist/browser.js'
import { encode } from '/work/t/node_modules/gpt-tokenizer/esm/encoding/o200k_base.js'
const cap = JSON.parse(fs.readFileSync('/work/pages/capture.json')).pages, X = JSON.parse(fs.readFileSync('/work/pages/extracted.json'))
export const slim = md => md.replace(/!\[[^\]]*\]\((?:[^()]|\([^)]*\))*\)/g, '').replace(/\[([^\]]*)\]\((?:[^()]|\([^)]*\))*\)/g, '$1').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim()
const out = {}
for (const k of Object.keys(X)) {
  const r = await extract(fs.readFileSync(`/work/pages/${k}.html`, 'utf8'), { url: cap[k].url, formats: ['markdown'] })
  out[k] = { slimTokens: encode(slim(r.markdown)).length, mdTokens: encode(r.markdown).length, raw: r.publishedAtRaw, date: r.publishedAt, isArticle: r.isArticle, conf: r.isArticleConfidence, type: r.extractorType }
  console.log(k, JSON.stringify(out[k]))
}
const v = Object.values(out).map(o => o.slimTokens).sort((a, b) => a - b); console.log('median slim', (v[7] + v[8]) / 2)
fs.writeFileSync('/work/pages/probe.json', JSON.stringify(out, null, 1))
const n = s => s.replace(/[\W_]+/gu, '')
const lines = fs.readFileSync('/work/pages/huli.txt', 'utf8').split('\n').filter(s => s.trim().length > 12); const flat = X.huli.webxtract.md.replace(/\s/g, '')
console.log('huli missing:', lines.filter(l => !flat.includes(l.trim().slice(0, 12).replace(/\s/g, ''))).map(s => s.slice(0, 60)).slice(0, 40))
for (const k of ['ettoday', 'playpcesor', 'cna', 'twreporter']) console.log('== tail', k, slim(X[k].webxtract.md).slice(-420))
