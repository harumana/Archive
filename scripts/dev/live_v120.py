import json
from playwright.sync_api import sync_playwright

URL = "https://harumana.github.io/Archive/?preset=jjoo"
INIT = """
try{
  localStorage.setItem('bg_drive_on','1');
  localStorage.setItem('bg_g_session', JSON.stringify({t:'fake', e: Date.now()+86400000, s:0}));
}catch(e){}
"""
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2, has_touch=True, is_mobile=True)
    pg.add_init_script(INIT)
    pg.route("**://*.googleapis.com/**", lambda r: r.abort())
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)[:160]))
    pg.goto(URL, wait_until="load")
    pg.wait_for_timeout(3500)
    info = {}
    info["url"] = pg.url
    info["slotBlank"] = pg.evaluate("() => { const s=document.getElementById('monthTodaySlot'); return s ? s.classList.contains('blank') : null; }")
    info["slotHTML"] = pg.evaluate("() => (document.getElementById('monthTodaySlot')||{}).innerHTML || ''")
    info["sticky"] = pg.evaluate("""() => { window.scrollTo(0,260); const mr=document.querySelector('.month-row'), h=document.querySelector('header.top'); return {scrollY: Math.round(window.scrollY), mrTop: Math.round(mr.getBoundingClientRect().top), hdrBottom: Math.round(h.getBoundingClientRect().bottom)}; }""")
    pg.click('.tb-btn[data-tab="scrap"]'); pg.wait_for_timeout(900)
    info["scrapSideParent"] = pg.evaluate("() => document.getElementById('sideCol').parentElement.id || document.getElementById('sideCol').parentElement.tagName")
    pg.evaluate("window.scrollTo(0,400)"); pg.wait_for_timeout(400)
    info["scrapSticky"] = pg.evaluate("""() => { const mr=document.querySelector('.month-row'), h=document.querySelector('header.top'); return {scrollY: Math.round(window.scrollY), mrTop: Math.round(mr.getBoundingClientRect().top), hdrBottom: Math.round(h.getBoundingClientRect().bottom)}; }""")
    pg.screenshot(path="/workspace/browser/v120-live-scrap.png")
    cdp = pg.context.new_cdp_session(pg)
    pg.click('.tb-btn[data-tab="cal"]'); pg.wait_for_timeout(700)
    pg.click("#pageFab"); pg.wait_for_timeout(800)
    box = pg.evaluate("""() => { const r = document.getElementById('sheet').getBoundingClientRect(); return {x: Math.round(r.left + r.width/2), y: Math.round(r.top + 18)}; }""")
    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": box["x"], "y": box["y"], "id": 1}]})
    for i in range(1, 12):
        cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": box["x"], "y": box["y"] + i * 15, "id": 1}]})
        pg.wait_for_timeout(10)
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    pg.wait_for_timeout(500)
    info["liveSwipeClosed"] = pg.evaluate("() => !document.getElementById('sheetBack').classList.contains('open')")
    info["errors"] = errs
    print(json.dumps(info, ensure_ascii=False, indent=1))
    b.close()
