"""v2.2.20 검증 — 【演奏切り抜き】 완곡 연주 커버가 歌 목록에 보이고, 0:59 클립은 계속 숨는지."""
import json, os
from playwright.sync_api import sync_playwright

URL = os.environ.get("ARCHIVE_URL", "http://127.0.0.1:8811/") + "?preset=jjoo"
SHOT = "/workspace/browser/"
INIT = """
try{
  localStorage.setItem('bg_drive_on','1');
  localStorage.setItem('bg_g_session', JSON.stringify({t:'fake', e: Date.now()+86400000, s:0}));
  localStorage.setItem('bg_preset','jjoo');
}catch(e){}
"""
CARDS = """() => Array.from(document.querySelectorAll('#slgList .slg-card')).map(c => {
    const t = c.querySelector('.slg-t b'); const n = c.querySelector('.slg-c');
    return (t ? t.textContent.trim() : '') + ' | ' + (n ? n.textContent.trim() : ''); })"""
report, errors = {}, []
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                    has_touch=True, is_mobile=True, color_scheme="dark")
    pg.add_init_script(INIT)
    pg.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    pg.on("console", lambda m: errors.append("console.error: " + m.text) if m.type == "error" else None)
    pg.route("**/googleapis.com/**", lambda r: r.abort())
    pg.goto(URL)
    pg.wait_for_timeout(3500)

    def open_songs():
        if not pg.is_visible("#slgList"):
            pg.click('.tb-btn[data-tab="series"]'); pg.wait_for_timeout(900)
            pg.click('#seriesViewSeg .mode-btn[data-sview="setlist"]'); pg.wait_for_timeout(1500)
        if not pg.is_visible("#slgQ"):
            pg.click("#toggleSearchBtn"); pg.wait_for_timeout(600)

    def q(v):
        open_songs()
        pg.evaluate("""(v) => { const i=document.getElementById('slgQ'); i.focus(); i.value=v; i.dispatchEvent(new Event('input',{bubbles:true})); }""", v)
        pg.wait_for_timeout(1400)

    open_songs()
    report["mana_scope"] = pg.evaluate("() => (document.getElementById('slgCount')||{}).textContent")

    # 채널 칩 '전체'
    pg.evaluate("""() => { const c = Array.from(document.querySelectorAll('.ch-av, .chp, button')).find(e => e.textContent.trim() === '전체'); if (c) c.click(); }""")
    pg.wait_for_timeout(1200)
    open_songs()
    report["all_scope"] = pg.evaluate("() => (document.getElementById('slgCount')||{}).textContent")

    q("演奏切り抜き")
    report["perf_count"] = pg.evaluate("() => (document.getElementById('slgCount')||{}).textContent")
    report["perf_cards"] = pg.evaluate(CARDS)
    pg.screenshot(path=SHOT + "v2220-slg-perf9.png")

    q("Hurrah")
    report["hurrah"] = pg.evaluate(CARDS)
    report["errors"] = errors
    print(json.dumps(report, ensure_ascii=False, indent=1))
    b.close()
