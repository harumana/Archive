import os
from playwright.sync_api import sync_playwright
URL = os.environ.get("ARCHIVE_URL", "http://127.0.0.1:8811/") + "?preset=jjoo"
INIT = """
try{ localStorage.setItem('bg_drive_on','1');
 localStorage.setItem('bg_g_session', JSON.stringify({t:'fake', e: Date.now()+86400000, s:0}));
 localStorage.setItem('bg_preset','jjoo'); localStorage.setItem('bg_fav_ch', JSON.stringify(['mana','taiga']));
}catch(e){}
"""
def clip_of(pg, sel):
    return pg.evaluate("""(sel) => { const f=document.querySelector(sel); if(!f) return null; const r=f.getBoundingClientRect();
      return {x:r.x,y:r.y,width:r.width,height:r.height}; }""", sel)
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2, has_touch=True, is_mobile=True)
    pg.add_init_script(INIT); pg.route("**googleapis.com/**", lambda r: r.abort())
    pg.goto(URL); pg.wait_for_timeout(3000)
    pg.click('.tb-btn[data-tab="cal"]'); pg.wait_for_timeout(600)
    c = clip_of(pg, '.cal-foot')
    pg.screenshot(path="/workspace/browser/v125-foot-cal-now.png", clip=c)
    pg.click("#prevM"); pg.wait_for_timeout(700)
    c = clip_of(pg, '.cal-foot')
    pg.screenshot(path="/workspace/browser/v125-foot-cal-prev.png", clip=c)
    pg.screenshot(path="/workspace/browser/v125-cal-prev-full.png")
    pg.click('.tb-btn[data-tab="ledger"]'); pg.wait_for_timeout(900)
    pg.evaluate("""() => { const b=[...document.querySelectorAll('#ledgerPage [data-lgview]')].find(x=>x.dataset.lgview==='calendar'); if(b) b.click(); }""")
    pg.wait_for_timeout(900)
    pg.screenshot(path="/workspace/browser/v125-ledger-full.png")
    c = clip_of(pg, '.lg-cal-foot')
    pg.screenshot(path="/workspace/browser/v125-foot-lg-now.png", clip=c)
    pg.click("#lgPrevM"); pg.wait_for_timeout(800)
    c = clip_of(pg, '.lg-cal-foot')
    pg.screenshot(path="/workspace/browser/v125-foot-lg-prev.png", clip=c)
    print("ok")
    b.close()
