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
BACKS = ["sheetBack", "editBack", "pickBack", "ymBack"]

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2, has_touch=True, is_mobile=True)
    pg.add_init_script(INIT)
    pg.route("**/googleapis.com/**", lambda r: r.abort())
    pg.goto(URL)
    pg.wait_for_timeout(2400)
    cdp = pg.context.new_cdp_session(pg)

    def touch(kind, points):
        cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})

    def opened():
        return pg.evaluate("(ids)=>ids.filter(i=>document.getElementById(i)&&document.getElementById(i).classList.contains('open'))", BACKS)

    def tab(t):
        pg.click(f'.tb-btn[data-tab="{t}"]'); pg.wait_for_timeout(450)

    # 편집(라이버 선택) 시트 — 길어서 스크롤된다
    tab("cal"); pg.click("#chips .avchip:last-child"); pg.wait_for_timeout(700)
    info = pg.evaluate("""() => {
      const s = document.getElementById('pickSheet');
      return {scrollH: s.scrollHeight, clientH: s.clientHeight, canScroll: s.scrollHeight > s.clientHeight + 4};
    }""")
    print("pick sheet:", info)
    # 내부 스크롤을 내린 상태에서 아래로 스와이프 → 닫히면 안 되고, 시트도 따라오면 안 됨
    pg.evaluate("document.getElementById('pickSheet').scrollTop = 220")
    pg.wait_for_timeout(300)
    box = pg.evaluate("""() => { const r=document.getElementById('pickSheet').getBoundingClientRect(); return {x: Math.round(r.left+r.width/2), y: Math.round(r.top+200)}; }""")
    touch("touchStart", [{"x": box["x"], "y": box["y"], "id": 1}])
    for i in range(1, 15):
        touch("touchMove", [{"x": box["x"], "y": box["y"] + i * 12, "id": 1}])
        pg.wait_for_timeout(9)
    mid = pg.evaluate("""() => { const s=document.getElementById('pickSheet'); return {tf: s.style.transform || '(none)', st: s.scrollTop}; }""")
    touch("touchEnd", [])
    pg.wait_for_timeout(420)
    after = pg.evaluate("""() => { const s=document.getElementById('pickSheet'); return {tf: s.style.transform || '(none)', st: s.scrollTop}; }""")
    print(json.dumps({"scrolled_then_swipe": {"mid": mid, "after": after, "open": opened()}}, ensure_ascii=False))

    # 스크롤을 맨 위로 되돌리고 스와이프 → 닫혀야
    pg.evaluate("document.getElementById('pickSheet').scrollTop = 0")
    pg.wait_for_timeout(250)
    touch("touchStart", [{"x": box["x"], "y": box["y"], "id": 1}])
    for i in range(1, 15):
        touch("touchMove", [{"x": box["x"], "y": box["y"] + i * 13, "id": 1}])
        pg.wait_for_timeout(9)
        if i == 7:
            midshot = pg.evaluate("""() => { const s=document.getElementById('pickSheet'); return s.style.transform || '(none)'; }""")
            pg.screenshot(path="/workspace/browser/probe-drag-mid.png")
    touch("touchEnd", [])
    pg.wait_for_timeout(430)
    print(json.dumps({"top_then_swipe": {"midTransform": midshot, "open": opened()}}, ensure_ascii=False))

    # 짧게 내렸다 놓기 — 따라오다가 복귀
    pg.click("#chips .avchip:last-child"); pg.wait_for_timeout(600)
    touch("touchStart", [{"x": box["x"], "y": box["y"], "id": 1}])
    for i in range(1, 9):
        touch("touchMove", [{"x": box["x"], "y": box["y"] + i * 5, "id": 1}])
        pg.wait_for_timeout(12)
    mid2 = pg.evaluate("""() => { const s=document.getElementById('pickSheet'); return s.style.transform || '(none)'; }""")
    touch("touchEnd", [])
    pg.wait_for_timeout(500)
    after2 = pg.evaluate("""() => { const s=document.getElementById('pickSheet'); return s.style.transform || '(none)'; }""")
    print(json.dumps({"short": {"midTransform": mid2, "after": after2, "open": opened()}}, ensure_ascii=False))
    b.close()
