import json, os
from playwright.sync_api import sync_playwright
URL = os.environ.get("ARCHIVE_URL", "http://127.0.0.1:8811/") + "?preset=jjoo"
INIT = """
try{
  localStorage.setItem('bg_drive_on','1');
  localStorage.setItem('bg_g_session', JSON.stringify({t:'fake', e: Date.now()+86400000, s:0}));
  localStorage.setItem('bg_preset','jjoo');
  localStorage.setItem('custom_ev_seed0', JSON.stringify({id:'seed0', isCustom:true, ch:'mana', kind:'memo', date:'2026-12-03', title:'오늘 방송 진짜 웃겼음', summary:'오늘 방송 진짜 웃겼음', url:'', customImg:'', imgs:[], status:'done'}));
}catch(e){}
"""
errs = []
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width":390,"height":844}, device_scale_factor=2, is_mobile=True, has_touch=True, color_scheme="dark")
    pg.add_init_script(INIT)
    pg.on("pageerror", lambda e: errs.append("pageerror: " + str(e)))
    pg.route("**//googleapis.com/**", lambda r: r.abort())
    pg.goto(URL); pg.wait_for_timeout(2600)
    pg.click('.tb-btn[data-tab="scrap"]'); pg.wait_for_timeout(1000)
    print("cards:", pg.evaluate("document.querySelectorAll('.memo-card').length"))
    pg.click('.memo-card'); pg.wait_for_timeout(800)
    print("memo modal:", json.dumps(pg.evaluate("""() => {
      const q = s => document.querySelector(s);
      return {
        hasWatchSeg: !!q('#watchSeg'),
        actLeft: !!q('.act-row.bottom .act-left'),
        hasSetlist: !!q('#setlistBtn'),
        star: !!q('#starBtn .st-svg'),
        topIcons: document.querySelectorAll('.act-row.top .btn-ico').length,
      };
    }"""), ensure_ascii=False))
    pg.screenshot(path="/workspace/browser/v152-memo-detail.png")
    print("errors:", errs)
    b.close()
