import { extract } from 'webxtract'

const page = `<nav><a href="/">首頁</a><a href="/hot">熱門</a></nav>
<article><h1>花生怎麼剝最快</h1><time datetime="2026-12-28">12 月 28 日</time>
<p>先捏住花生中間的凹痕，兩手往反方向輕輕一轉，殼就會裂成兩半。</p>
<p>剩下的薄膜用手指搓一搓就會掉，不必一顆一顆慢慢撕。</p></article>
<aside>猜你喜歡：十大零食排行榜</aside>`

const r = await extract(page, { formats: ['markdown'] })
console.log(r.title, r.publishedAt, r.isArticle)
console.log(r.markdown)
