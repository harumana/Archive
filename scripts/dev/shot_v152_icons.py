"""v152 아이콘 확인 — Setlist 컨트롤 줄과 상세 액션 줄만 확대해서 찍는다."""
import os
from playwright.sync_api import sync_playwright

URL = os.environ.get("ARCHIVE_URL", "http://127.0.0.1:8811/") + "?preset=jjoo"
SHOT = "/workspace/browser/"
VID = "hAhYNRsoleQ"

INIT = """
try{
  localStorage.setItem('bg_drive_on','1');
  localStorage.setItem('bg_g_session', JSON.stringify({t:'fake', e: Date.now()+86400000, s:0}));
  localStorage.setItem('bg_preset','jjoo');
}catch(e){}
"""

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=3,
                    has_touch=True, is_mobile=True, color_scheme="dark")
    pg.add_init_script(INIT)
    pg.route("**/googleapis.com/**", lambda r: r.abort())
    pg.goto(URL)
    pg.wait_for_timeout(2600)
    pg.click("#toggleSearchBtn"); pg.wait_for_timeout(300)
    pg.fill("#searchInput", "阿吽のビーツ"); pg.wait_for_timeout(1000)
    pg.click('.ep-card[data-vid="%s"]' % VID); pg.wait_for_timeout(600)
    pg.locator(".sheet-actions").screenshot(path=SHOT + "v152-actions-zoom.png")
    pg.locator(".sum-head").screenshot(path=SHOT + "v152-sumhead-zoom.png")
    pg.click("#setlistBtn"); pg.wait_for_timeout(1500)
    pg.locator("#setlistPanel .sl-ctrl").screenshot(path=SHOT + "v152-ctrl-zoom.png")
    pg.locator("#setlistPanel").screenshot(path=SHOT + "v152-panel-zoom.png")
    b.close()
print("done")
