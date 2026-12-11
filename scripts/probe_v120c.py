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

JS_CHAIN = """() => {
  const mr = document.querySelector('.month-row');
  const out = [];
  let el = mr;
  while (el) {
    const cs = getComputedStyle(el);
    out.push({el: el.tagName + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).join('.') : ''),
              position: cs.position, overflowX: cs.overflowX, overflowY: cs.overflowY,
              transform: cs.transform, filter: cs.filter, contain: cs.contain, willChange: cs.willChange,
              height: Math.round(el.getBoundingClientRect().height)});
    el = el.parentElement;
  }
  return out;
}"""

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2, has_touch=True, is_mobile=True)
    pg.add_init_script(INIT)
    pg.route("**/googleapis.com/**", lambda r: r.abort())
    pg.goto(URL)
    pg.wait_for_timeout(2200)
    pg.click('.tb-btn[data-tab="cal"]')
    pg.wait_for_timeout(600)
    print("== month view chain ==")
    print(json.dumps(pg.evaluate(JS_CHAIN), ensure_ascii=False, indent=1))
    pg.click("#zoomYear")
    pg.wait_for_timeout(1200)
    print("== year view chain ==")
    print(json.dumps(pg.evaluate(JS_CHAIN), ensure_ascii=False, indent=1))
    print(pg.evaluate("""() => {
      const g = document.getElementById('grassBox');
      const kids = [...g.children].map(k => ({cls:k.className, h: Math.round(k.getBoundingClientRect().height)}));
      return {grassH: Math.round(g.getBoundingClientRect().height), kids: kids.slice(0,10), grassHTMLlen: g.innerHTML.length};
    }"""))
    b.close()
