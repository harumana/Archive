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

    # ── 좁은 화면: 탭 전환을 반복해도 목록 칸이 한 번만 옮겨지고 제자리로 돌아오는지
    pg = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2, has_touch=True, is_mobile=True)
    pg.add_init_script(INIT)
    pg.route("**/googleapis.com/**", lambda r: r.abort())
    pg.goto(URL); pg.wait_for_timeout(2400)
    out = {}
    def where():
        return pg.evaluate("""() => {
          const s = document.getElementById('sideCol');
          return {parent: s.parentElement.id || s.parentElement.tagName,
                  copies: document.querySelectorAll('#sideCol').length,
                  eps: document.querySelectorAll('#epList').length,
                  mainKids: [...document.querySelector('main.wrap').children].map(k=>k.id||k.tagName)};
        }""")
    seq = []
    for t in ("scrap", "inbox", "scrap", "cal", "scrap", "ledger", "cal", "scrap", "series", "scrap"):
        pg.click(f'.tb-btn[data-tab="{t}"]'); pg.wait_for_timeout(420)
        w = where(); w["tab"] = t; seq.append(w)
    out["seq"] = seq
    # 스크랩 탭에서 스크랩 목록이 정상으로 그려지는지
    pg.click('.tb-btn[data-tab="scrap"]'); pg.wait_for_timeout(500)
    out["scrapListOK"] = pg.evaluate("""() => {
      const l = document.getElementById('epList');
      return {cards: l.querySelectorAll('.ep-card, .dl-card, .mc-card').length, html: l.innerHTML.length, title: document.getElementById('listTitle').textContent};
    }""")
    pg.close()

    # ── 넓은 화면: 원래 2열 그대로인지
    pg2 = b.new_page(viewport={"width": 1100, "height": 900}, device_scale_factor=2)
    pg2.add_init_script(INIT)
    pg2.route("**/googleapis.com/**", lambda r: r.abort())
    pg2.goto(URL); pg2.wait_for_timeout(2400)
    pg2.click('.tb-btn[data-tab="scrap"]'); pg2.wait_for_timeout(700)
    out["wide"] = pg2.evaluate("""() => {
      const s = document.getElementById('sideCol'), c = document.getElementById('calCol');
      const sb = s.getBoundingClientRect(), cb = c.getBoundingClientRect();
      return {sideParent: s.parentElement.id || s.parentElement.tagName,
              sideX: Math.round(sb.x), calRight: Math.round(cb.right),
              sidePos: getComputedStyle(s).position};
    }""")
    pg2.screenshot(path="/workspace/browser/v120-wide-scrap.png")

    # ── 좁은 화면으로 다시 줄였을 때(회전)
    pg2.set_viewport_size({"width": 390, "height": 844}); pg2.wait_for_timeout(600)
    out["after_resize"] = pg2.evaluate("""() => {
      const s = document.getElementById('sideCol');
      return {sideParent: s.parentElement.id || s.parentElement.tagName, tab: document.querySelector('.tb-btn.on').dataset.tab};
    }""")
    print(json.dumps(out, ensure_ascii=False, indent=1))
    b.close()
