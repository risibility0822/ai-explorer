"""在沙盒的 Chromium 打開每個網址，存下「讀者看到的那一頁」的 HTML（渲染後的 DOM）。
每個網站從 RSS 清單最前面幾篇裡取一篇，在跑任何抽取工具之前就選好，選完沒有換過。HTML 有著作權，不放進 repo。"""
import asyncio, json, time, os
from playwright.async_api import async_playwright
U = json.load(open('/work/lab/urls.json')); os.makedirs('/work/pages', exist_ok=True)
async def one(b, sem, k, u, out):
    async with sem:
        c = await b.new_context(locale='zh-TW', viewport={'width': 1280, 'height': 900})
        p = await c.new_page()
        try:
            r = await p.goto(u, wait_until='domcontentloaded', timeout=25000)
            await p.wait_for_timeout(3500)
            h = await p.evaluate("document.documentElement.outerHTML")
            open(f'/work/pages/{k}.html', 'w').write(h)
            t = await p.evaluate("document.body.innerText")
            open(f'/work/pages/{k}.txt', 'w').write(t)
            out[k] = dict(url=p.url, status=r.status, htmlBytes=len(h.encode()), visibleChars=len(t), title=await p.title())
        except Exception as e: out[k] = dict(url=u, error=str(e)[:150])
        await c.close()
async def main():
    out = {}; sem = asyncio.Semaphore(4)
    async with async_playwright() as pw:
        b = await pw.chromium.launch(args=['--disable-dev-shm-usage', '--no-sandbox'])
        await asyncio.gather(*[one(b, sem, k, u, out) for k, u in U]); await b.close()
    json.dump(dict(capturedAt=time.strftime('%Y-%m-%d %H:%M UTC', time.gmtime()), pages=out), open('/work/pages/capture.json', 'w'), ensure_ascii=False, indent=1)
    for k, v in out.items(): print(k, v)
asyncio.run(main())
