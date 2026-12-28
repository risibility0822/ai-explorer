// 原型「網頁去殼機」：抽正文、標題、作者、日期的是 webxtract（MIT，webxtract.browser.js 原封不動）；
// 讀者貼上／上傳／書籤傳送、逐段拿掉、去掉網址、打包下載是本集自己寫的。所有內容只在瀏覽器裡處理。
import { extract } from './webxtract.browser.js?v=0.0.7'
const $ = id => document.getElementById(id), KEY = 'ai-explorer-ep011-pack', MAX = 10 * 1024 * 1024
const SAMPLES = {
  ey: { file: 'sample-ey.txt', url: 'https://www.ey.gov.tw/Page/9277F759E41CCD91/db348069-f5fb-471c-a132-648e0f474bdf' },
  wiki: { file: 'sample-wiki.txt', url: 'https://zh.wikipedia.org/zh-tw/花生' },
  own: { file: '../ep-010-newmean-pii/index.html', url: 'https://risibility0822.github.io/ai-explorer/ep-010-newmean-pii/' },
}
let pack = [], sel = 0
const fmt = n => n.toLocaleString('en-US'), norm = s => (s || '').replace(/[\s\p{P}\p{S}]+/gu, '')
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e }
const SAY = ['hkStatus', 'hkDone', 'hkCut']   // 訊息寫在剛按的按鈕旁邊：放進來、帶走、檢查正文
const say = (t, err, at = 'hkStatus') => { for (const id of SAY) { $(id).textContent = id === at ? t : ''; $(id).dataset.kind = err ? 'err' : '' } }
const done = (t, err) => say(t, err, 'hkDone')
const reveal = (e, block) => { const r = e.getBoundingClientRect(); if (r.top < 0 || r.top > innerHeight * .6) e.scrollIntoView({ block, behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }) }

// ── 文字處理 ──
const URLPART = '\\((?:[^()]|\\([^)]*\\))*\\)'
const slim = md => md.replace(new RegExp('!\\[[^\\]]*\\]' + URLPART, 'g'), '').replace(new RegExp('\\[([^\\]]*)\\]' + URLPART, 'g'), '$1').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim()
function blocks(md) { // 用空行切段，但不切開 ``` 圍起來的程式碼
  const out = []; let cur = [], fence = false
  for (const line of md.split('\n')) {
    if (/^\s*```/.test(line)) fence = !fence
    if (!line.trim() && !fence) { if (cur.length) out.push(cur.join('\n')); cur = [] } else cur.push(line)
  }
  if (cur.length) out.push(cur.join('\n'))
  return out
}
const plain = t => /^\s*```/.test(t) ? t.replace(/^\s*```.*$/gm, '').trim() : t.replace(/\\([^\w\s])/g, (_, c) => String.fromCharCode(0xE000 + c.charCodeAt(0))).replace(/\[\^[^\]\n]{1,40}\]/g, '').replace(/(\*\*|`)(?=\S)([^\n]{1,2000}?)\1/g, '$2').replace(/(^|[^\w*])[*_](?=[^\s_])([^*_\n]+?)[*_](?![\w*])/g, '$1$2').replace(/^(\s*)[-*]\s+/gm, '$1• ').replace(/^>\s?/gm, '').replace(/ +(?=[，。、；：！？）」』])/g, '').replace(/[\uE000-\uE0FF]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xE000))   // 只改畫面，複製的內容不變
const body = p => p.blocks.filter((_, i) => !p.off.includes(i)).join('\n\n')
const forAI = p => [`# ${p.title || '（沒有標題）'}`, [p.url && `來源：${p.url}`, p.author && `作者：${p.author}`, p.date && `日期：${p.date}`].filter(Boolean).join('\n'), slim(body(p))].filter(Boolean).join('\n\n')
const forNote = p => ['---', `title: ${JSON.stringify(p.title || '')}`, p.author && `author: ${JSON.stringify(p.author)}`, p.date && `published: ${p.date}`, p.url && `source: ${JSON.stringify(p.url)}`, 'tags: [web-clip]', '---', '', body(p), ''].filter(x => x !== null && x !== undefined && x !== false && !(x === '' && 0)).join('\n')
const safeName = s => (s || '網頁').replace(/[\\/:*?"<>|#^[\]\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || '網頁'

// ── 讀網頁 ──
function findUrl(doc, html) {
  const saved = html.slice(0, 2000).match(/saved from url=\(\d+\)(https?:\/\/[^\s>]+)/)
  return saved?.[1] || doc.querySelector('link[rel=canonical]')?.getAttribute('href') || doc.querySelector('meta[property="og:url"]')?.content || ''
}
function shellOf(doc, md) { // 頁面上看得到、但沒有留在結果裡的文字
  doc.querySelectorAll('script,style,noscript,template,svg,iframe').forEach(n => n.remove())
  const kept = norm(md), seen = new Set(), out = [], w = doc.createTreeWalker(doc.body || doc, NodeFilter.SHOW_TEXT)
  while (w.nextNode()) { const t = w.currentNode.data.trim().replace(/\s+/g, ' '), n = norm(t); if (n.length < 2 || seen.has(n) || kept.includes(n)) continue; seen.add(n); out.push(t.slice(0, 40)) }
  return out
}
async function read(html, url, extra = {}) {
  if (!html.trim()) throw Error('這裡面沒有內容。')
  if (new Blob([html]).size > MAX) throw Error('這一頁超過 10 MB，webxtract 不收。請只複製文章那一段再貼上。')
  const doc = new DOMParser().parseFromString(html, 'text/html')
  url = /^https?:\/\//.test(url || '') ? url : findUrl(doc, html); if (!/^https?:\/\//.test(url)) url = ''
  const r = await extract(html, { url: url || null, formats: ['markdown'] })
  const md = (r.markdown || '').trim()
  if (norm(md).length < 20) throw Error('找不到文章。這頁可能要登入，或內容還沒載入完。請在原網頁全選、複製，再貼到這裡。')
  const shell = shellOf(doc, r.title + md)
  return { title: r.title || '', author: r.authors.join('、'), date: r.publishedAt || '', utc: /T.*(Z|\+00:?00)$/.test(r.publishedAtRaw || ''), isArticle: r.isArticle, url, src: html.length, blocks: blocks(md), off: [], shell: shell.slice(0, 80), shellMore: Math.max(0, shell.length - 80), ...extra }
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(pack.filter(p => !p.auto))); return true } catch (e) { return false } }
async function add(html, url, extra) {
  say('去殼中…')
  try {
    const p = await read(html, url, extra)
    pack = pack.filter(x => !x.auto); const same = p.url ? pack.findIndex(x => x.url === p.url) : -1
    if (same >= 0) { pack[same] = p; sel = same } else { pack.push(p); sel = pack.length - 1 }
    const ok = save(); draw()
    say((same >= 0 ? '這頁已經在裡面，換成新的了。' : `去好了，現在有 ${pack.length} 頁。`) + (ok ? '' : ' 這台瀏覽器存不下了，請先下載，關掉就會消失。'))
    if (!p.auto) reveal($('hkOut'), 'start')
    return p
  } catch (e) { say(e.code ? 'webxtract 讀不了這一頁：' + e.message : e.message, true) }
}

// ── 畫面 ──
let copied
const copyLabel = () => { $('hkCopy').textContent = pack.length > 1 ? `複製給 AI（${pack.length} 頁）` : '複製給 AI' }
function newRow(i) {
  const change = f => () => { const p = pack[sel]; p.off = f(p); save(); draw() }
  const rest = change(p => [...new Set([...p.off, ...p.blocks.map((_, j) => j).filter(j => j >= i)])])
  return el('div', {}, el('span', { className: 'demo-tx' }),
    el('button', { type: 'button', onclick: change(p => p.off.includes(i) ? p.off.filter(x => x !== i) : [...p.off, i]) }),
    el('button', { type: 'button', textContent: '以下全拿掉', onclick: () => { rest(); say('這段和後面的都拿掉了。按下面的「全部放回來」可以復原。', false, 'hkCut') } }))
}
function draw() {
  $('hkEmpty').hidden = pack.length > 0; $('hkResult').hidden = !pack.length
  const own = pack.length && !pack[0].auto
  $('hkList').replaceChildren(...(pack.length > 1 ? pack.map((p, i) => { const b = el('button', { type: 'button', textContent: p.title || '（沒有標題）', onclick: () => { sel = i; draw() } }); b.setAttribute('aria-pressed', i === sel); return b }) : []))
  if (!pack.length) return
  sel = Math.min(sel, pack.length - 1); const p = pack[sel]
  $('hkTitle').value = p.title; $('hkAuthor').value = p.author; $('hkDate').value = /^\d{4}-\d\d-\d\d$/.test(p.date) ? p.date : ''
  $('hkUtc').hidden = !p.utc; $('hkNotArticle').hidden = p.isArticle
  const n = slim(body(p)).length, pct = Math.min(99.9, Math.floor((1 - n / p.src) * 1000) / 10)
  $('hkPct').textContent = pct > 0 ? `${pct}% 是殼` : '幾乎沒有殼'
  $('hkFrom').textContent = `放進來 ${fmt(p.src)} 字`; $('hkTo').textContent = `正文 ${fmt(n)} 字`
  $('hkKernel').style.width = Math.max(.6, Math.min(100, n / p.src * 100)) + '%'
  const box = $('hkBody'), last = p.blocks.length - 1   // 列就地更新，不重建：按完按鈕，焦點和捲動位置都還在
  while (box.children.length > last + 1) box.lastChild.remove()
  p.blocks.forEach((b, i) => {
    const row = box.children[i] || box.appendChild(newRow(i)), [text, one, rest] = row.children
    const off = p.off.includes(i), t = slim(b) || '（圖片）', head = t.match(/^(#{1,6})\s+(.*)/s)
    row.className = 'demo-block' + (off ? ' off' : '')
    text.textContent = plain(head ? head[2] : t); row.hidden = !slim(b); text.style.fontWeight = head ? 700 : ''
    one.textContent = off ? '放回來' : '拿掉'; one.setAttribute('aria-label', (off ? '放回來：' : '拿掉：') + t.slice(0, 20))
    rest.hidden = i === 0 || i === last; rest.setAttribute('aria-label', '從這段開始全部拿掉：' + t.slice(0, 20))
  })
  $('hkRestore').hidden = !p.off.length
  const pics = p.blocks.filter(b => !slim(b)).length; $('hkPics').hidden = !pics; $('hkPics').textContent = `另外有 ${pics} 段只有圖片，這裡不列；下載筆記時會附上圖片網址。`
  $('hkShellSum').textContent = `看剝掉的殼（${fmt(p.shell.length + p.shellMore)} 段文字）`
  $('hkShell').replaceChildren(...p.shell.map(s => el('span', { textContent: s })), ...(p.shellMore ? [el('span', { textContent: `還有 ${fmt(p.shellMore)} 段` })] : []))
  copyLabel()
  $('hkSaveNote').textContent = pack.length > 1 ? '下載筆記（zip）' : '下載筆記（.md）'
  $('hkRemove').hidden = $('hkClear').hidden = !own
}
for (const [id, k] of [['hkTitle', 'title'], ['hkAuthor', 'author'], ['hkDate', 'date']]) $(id).addEventListener('change', e => { pack[sel][k] = e.target.value.trim(); if (k === 'date') pack[sel].utc = false; save(); draw() })

// ── 帶走 ──
function crc32(b) { let c, r = ~0; for (let i = 0; i < b.length; i++) { c = (r ^ b[i]) & 255; for (let k = 0; k < 8; k++) c = c & 1 ? c >>> 1 ^ 0xEDB88320 : c >>> 1; r = r >>> 8 ^ c } return ~r >>> 0 }
function zip(files) { // 只打包不壓縮的 zip
  const parts = [], dir = []; let at = 0, dirSize = 0; const enc = new TextEncoder(), d = new Date(), time = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, day = d.getFullYear() - 1980 << 9 | d.getMonth() + 1 << 5 | d.getDate()
  for (const [name, text] of files) {
    const n = enc.encode(name), b = enc.encode(text), crc = crc32(b)
    const common = v => { v.setUint16(2, 0x800, true); v.setUint16(6, time, true); v.setUint16(8, day, true); v.setUint32(10, crc, true); v.setUint32(14, b.length, true); v.setUint32(18, b.length, true); v.setUint16(22, n.length, true) }
    const h = new Uint8Array(30), hv = new DataView(h.buffer); hv.setUint32(0, 0x04034b50, true); hv.setUint16(4, 20, true); common(new DataView(h.buffer, 4))
    const c = new Uint8Array(46), cv = new DataView(c.buffer); cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); common(new DataView(c.buffer, 6)); cv.setUint32(42, at, true)
    parts.push(h, n, b); dir.push(c, n); at += 30 + n.length + b.length; dirSize += 46 + n.length
  }
  const e = new Uint8Array(22), v = new DataView(e.buffer); v.setUint32(0, 0x06054b50, true); v.setUint16(8, files.length, true); v.setUint16(10, files.length, true); v.setUint32(12, dirSize, true); v.setUint32(16, at, true)
  return new Blob([...parts, ...dir, e], { type: 'application/zip' })
}
function download(blob, name) { const a = el('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000) }
const mdBlob = t => new Blob([t], { type: 'text/markdown;charset=utf-8' })
const allForAI = () => pack.map(forAI).join('\n\n---\n\n') + '\n'
$('hkCopy').onclick = async () => { const t = allForAI(); try { await navigator.clipboard.writeText(t); done(`已複製 ${pack.length} 頁，共 ${fmt(t.length)} 字，可以貼給 AI 了。`); $('hkCopy').textContent = '已複製'; clearTimeout(copied); copied = setTimeout(copyLabel, 2000) } catch (e) { done('瀏覽器不讓網頁寫剪貼簿，請改按「下載一份（給 AI）」。', true) } }
$('hkSaveAI').onclick = () => { download(mdBlob(allForAI()), pack.length > 1 ? `閱讀包-${pack.length}頁.md` : safeName(pack[0].title) + '.md'); done('下載好了：純文字，圖片和連結網址都拿掉了。') }
$('hkSaveNote').onclick = () => {
  if (pack.length === 1) download(mdBlob(forNote(pack[0])), safeName(pack[0].title) + '.md')
  else { const used = {}; download(zip(pack.map(p => { const n = safeName(p.title), k = used[n] = (used[n] || 0) + 1; return [n + (k > 1 ? ` ${k}` : '') + '.md', forNote(p)] })), '網頁筆記.zip') }
  done('下載好了：保留連結和圖片網址，開頭附上標題、作者、日期、來源。')
}
$('hkRestore').onclick = () => { pack[sel].off = []; save(); draw(); say('全部放回來了。', false, 'hkCut') }
$('hkRemove').onclick = () => { pack.splice(sel, 1); save(); draw(); say('這一頁移除了。', false, pack.length ? 'hkDone' : 'hkStatus') }
$('hkClear').onclick = () => { pack = []; sel = 0; save(); draw(); say('清空了。'); reveal($('hkPaste'), 'center') }

// ── 進來的三條路 ──
const looksHtml = t => /^\s*(<!doctype|<!--|<(html|head|body|main|article|section|div|p|h1|meta)\b)/i.test(t)
$('hkPaste').addEventListener('paste', e => {
  e.preventDefault(); const h = e.clipboardData.getData('text/html'), t = e.clipboardData.getData('text/plain'), url = $('hkUrl').value.trim()
  const html = looksHtml(t) ? t : h
  if (!html) { say(/^\s*https?:\/\/\S+\s*$/.test(t) ? '這是網址，瀏覽器不讓這個頁面替你去抓。請打開它，全選、複製，再貼到這裡。' : '這次只貼到純文字，看不出哪裡是正文。請在原網頁按全選再複製。', true); return }
  add(html, url).then(p => { if (p) $('hkUrl').value = '' })
})
$('hkPaste').addEventListener('input', e => { e.target.value = ''; say('請用貼上的，不用打字。', true) })
const decode = buf => { const m = new TextDecoder('latin1').decode(buf.slice(0, 4096)).match(/charset=["']?([\w-]+)/i); try { return new TextDecoder(m?.[1] || 'utf-8').decode(buf) } catch (e) { return new TextDecoder().decode(buf) } }
async function files(list) {
  let bad = []
  for (const f of list) { if (!/\.(html?|xhtml|txt)$/i.test(f.name)) { bad.push(f.name); continue } const p = await add(decode(await f.arrayBuffer()), ''); if (!p) bad.push(f.name) }
  if (bad.length) say(`這些讀不了：${bad.join('、')}。請存成「網頁，僅 HTML」（.html）再試。`, true)
}
$('hkFile').onchange = e => { files([...e.target.files]).then(() => { e.target.value = '' }) }
const stage = document.querySelector('.demo-stage')
stage.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault() })
stage.addEventListener('drop', e => { if (e.dataTransfer.files.length) { e.preventDefault(); files([...e.dataTransfer.files]) } })
async function sample(k, extra) { const s = SAMPLES[k]; say('載入範例…'); try { const r = await fetch(s.file); if (!r.ok) throw 0; return await add(await r.text(), s.url, extra) } catch (e) { say('範例載入失敗，請重新整理再試。', true) } }
document.querySelectorAll('[data-sample]').forEach(b => b.onclick = () => sample(b.dataset.sample))

// ── 書籤按鈕：在別的網頁上按一下，把那一頁傳過來 ──
const HOME = location.origin + location.pathname
$('hkMark').href = 'javascript:' + encodeURIComponent(`(()=>{const w=open(${JSON.stringify(HOME + '#from-bookmark')});if(!w)return;const f=e=>{if(e.source===w&&e.origin===${JSON.stringify(location.origin)}&&e.data==='husk-ready'){removeEventListener('message',f);w.postMessage({husk:document.documentElement.outerHTML,url:location.href},${JSON.stringify(location.origin)})}};addEventListener('message',f)})()`)
$('hkMark').onclick = e => { e.preventDefault(); say('這顆要拖到瀏覽器的書籤列，之後在別的網頁上按它。') }
const fromMark = location.hash === '#from-bookmark'
if (fromMark) {
  let got = false
  addEventListener('message', e => { if (got || e.source !== window.opener || typeof e.data?.husk !== 'string') return; got = true; history.replaceState(null, '', location.pathname); add(e.data.husk, String(e.data.url || '')) })
  window.opener?.postMessage('husk-ready', '*'); say('等那一頁傳過來…')
  setTimeout(() => { if (!got) say('那個網站擋住了傳送。請回到那一頁全選、複製，再貼到這裡。', true) }, 4000)
}
try { pack = (JSON.parse(localStorage.getItem(KEY)) || []).filter(p => Array.isArray(p?.blocks) && Array.isArray(p.off) && Array.isArray(p.shell)) } catch (e) { pack = [] }
sel = Math.max(0, pack.length - 1); draw()
window.__qaReady = pack.length || fromMark ? Promise.resolve() : sample('ey', { auto: true }).then(() => say('先放一頁範例。貼上你的網頁，就會換掉它。'))
