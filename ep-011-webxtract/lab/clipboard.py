"""模擬讀者的動作：打開頁面 → 全選 → 複製 → 貼到輸入框，存下貼上事件拿到的 text/html，看原型的「貼上」這條路靠不靠得住。
頁面用先前存下的 HTML（不連網），所以跟主測試是同一份內容。"""
import asyncio, json, os
from playwright.async_api import async_playwright
cap = json.load(open('/work/pages/capture.json'))['pages']; os.makedirs('/work/clip', exist_ok=True)
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(args=['--disable-dev-shm-usage', '--no-sandbox'])
        for k, c in cap.items():
            if c.get('status') != 200: continue
            x = await b.new_context(java_script_enabled=True, viewport={'width': 1280, 'height': 900}); p = await x.new_page()
            html = open(f'/work/pages/{k}.html').read()
            async def h(r):
                if r.request.is_navigation_request() and r.request.frame == p.main_frame:
                    await r.fulfill(body=html if 'paste.test' not in r.request.url else '<textarea id=t></textarea><script>t.onpaste=e=>{window.H=e.clipboardData.getData("text/html")}</script>', content_type='text/html; charset=utf-8', headers={'content-security-policy': "script-src 'unsafe-inline'"} if 'paste.test' in r.request.url else {'content-security-policy': "script-src 'none'"})
                else: await r.abort()
            await x.route('**/*', h)
            try:
                await p.goto(c['url'], wait_until='domcontentloaded'); await p.wait_for_timeout(300)
                await p.keyboard.press('Control+a'); await p.keyboard.press('Control+c')
                await p.goto('https://paste.test/'); await p.click('#t'); await p.keyboard.press('Control+v')
                s = await p.evaluate('window.H||""'); open(f'/work/clip/{k}.html', 'w').write(s); print(k, len(s))
            except Exception as e: print(k, 'ERR', str(e)[:120])
            await x.close()
        await b.close()
asyncio.run(main())
