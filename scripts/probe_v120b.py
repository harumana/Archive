import json, os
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
    pg.wait_for_timeout(2200)

    def snap(label):
        return pg.evaluate("""(label) => {
          const hdr = document.querySelector('header.top');
          const mr = document.querySelector('.month-row');
          const gh = document.querySelector('.grass-head');
          const col = document.getElementById('calCol');
          const mb = mr ? mr.getBoundingClientRect() : null;
          return {label, scrollY: Math.round(window.scrollY),
                  docH: document.documentElement.scrollHeight,
                  maxScroll: document.documentElement.scrollHeight - innerHeight,
                  hdrBottom: Math.round(hdr.getBoundingClientRect().bottom),
                  mrowTop: mb ? Math.round(mb.top) : null,
                  mrowH: mb ? Math.round(mb.height) : null,
                  mrowPos: mr ? getComputedStyle(mr).position : null,
                  mrowTopCss: mr ? getComputedStyle(mr).top : null,
                  grassTop: gh ? Math.round(gh.getBoundingClientRect().top) : null,
                  grassPos: gh ? getComputedStyle(gh).position : null,
                  colBottom: Math.round(col.getBoundingClientRect().bottom),
                  mrowHVar: getComputedStyle(document.documentElement).getPropertyValue('--mrow-h')};
        }""", label)

    res = {}
    for tab, zoombtn in (("cal", "zoomMonth"), ("cal", "zoomYear"), ("scrap", "zoomMonth"), ("scrap", "zoomYear")):
        pg.click(f'.tb-btn[data-tab="{tab}"]')
        pg.wait_for_timeout(600)
        pg.click("#" + zoombtn)
        pg.wait_for_timeout(700)
        pg.evaluate("window.scrollTo(0,0)")
        pg.wait_for_timeout(250)
        rows = [snap(f"{tab}/{zoombtn}/top")]
        for frac in (0.4, 0.8, 1.0):
            pg.evaluate("(f)=>window.scrollTo(0, (document.documentElement.scrollHeight-innerHeight)*f)", frac)
            pg.wait_for_timeout(300)
            rows.append(snap(f"{tab}/{zoombtn}/{frac}"))
        res[f"{tab}/{zoombtn}"] = rows
    print(json.dumps(res, ensure_ascii=False, indent=1))
    b.close()
