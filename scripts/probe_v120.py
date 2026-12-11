import json, os, sys
from playwright.sync_api import sync_playwright

URL = os.environ.get("ARCHIVE_URL", "http://127.0.0.1:8811/") + "?preset=jjoo"

INIT = """
try{
  localStorage.setItem('bg_drive_on','1');
  localStorage.setItem('bg_g_session', JSON.stringify({t:'fake', e: Date.now()+86400000, s:0}));
  localStorage.setItem('bg_preset','jjoo');
}catch(e){}
"""

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2, has_touch=True, is_mobile=True)
    pg.add_init_script(INIT)
    pg.route("**/googleapis.com/**", lambda r: r.abort())
    pg.goto(URL)
    pg.wait_for_timeout(2500)
    print("gate:", pg.evaluate("!!document.getElementById('authGate')"))

    def measure(tab):
        pg.click(f'.tb-btn[data-tab="{tab}"]')
        pg.wait_for_timeout(900)
        info = pg.evaluate("""() => {
          const hdr = document.querySelector('header.top');
          const col = document.getElementById('calCol');
          const mr = document.querySelector('.month-row');
          return {
            scrollY: window.scrollY,
            docH: document.documentElement.scrollHeight,
            hdrBottom: hdr.getBoundingClientRect().bottom,
            hdrH: getComputedStyle(document.documentElement).getPropertyValue('--hdr-h'),
            colTop: col.getBoundingClientRect().top,
            colBottom: col.getBoundingClientRect().bottom,
            colH: col.getBoundingClientRect().height,
            mrTop: mr.getBoundingClientRect().top,
            mrPos: getComputedStyle(mr).position,
            mrTopCss: getComputedStyle(mr).top,
            calBoxH: document.getElementById('calBox').getBoundingClientRect().height,
            dayLivesH: document.getElementById('dayLives').getBoundingClientRect().height,
          };
        }""")
        out = {"atTop": info, "scrolls": {}}
        for y in (200, 400, 600):
            pg.evaluate(f"window.scrollTo(0,{y})")
            pg.wait_for_timeout(350)
            out["scrolls"][y] = pg.evaluate("""() => {
              const hdr = document.querySelector('header.top');
              const mr = document.querySelector('.month-row');
              return {scrollY: Math.round(window.scrollY),
                      hdrBottom: Math.round(hdr.getBoundingClientRect().bottom),
                      mrTop: Math.round(mr.getBoundingClientRect().top)};
            }""")
        pg.evaluate("window.scrollTo(0,0)")
        pg.wait_for_timeout(300)
        return out

    print(json.dumps({"cal": measure("cal"), "scrap": measure("scrap")}, ensure_ascii=False, indent=1))
    b.close()
