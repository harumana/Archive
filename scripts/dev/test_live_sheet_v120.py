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
    pg.goto(URL); pg.wait_for_timeout(2500)
    cdp = pg.context.new_cdp_session(pg)
    out = {}
    # 지금 뭐 볼까 — 생방 칩/전체 버튼으로 연다
    pg.evaluate("""() => { const s = document.getElementById('liveStrip'); if (s) s.hidden = false; }""")
    clicked = pg.evaluate("""() => {
      const s = document.getElementById('liveStrip');
      const b = s && s.querySelector('button');
      if (!b) return null;
      b.click(); return b.textContent.trim().slice(0, 20);
    }""")
    pg.wait_for_timeout(900)
    out["liveOpen"] = {"clicked": clicked,
                       "open": pg.evaluate("() => document.getElementById('sheetBack').classList.contains('open')"),
                       "hasRoot": pg.evaluate("() => !!document.getElementById('liveSheetRoot')")}
    pg.screenshot(path="/workspace/browser/v120-sheet-live.png")
    # 스와이프로 닫기
    box = pg.evaluate("""() => { const r = document.getElementById('sheet').getBoundingClientRect(); return {x: Math.round(r.left+r.width/2), y: Math.round(r.top+18)}; }""")
    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": box["x"], "y": box["y"], "id": 1}]})
    for i in range(1, 12):
        cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": box["x"], "y": box["y"] + i*16, "id": 1}]})
        pg.wait_for_timeout(10)
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    pg.wait_for_timeout(500)
    out["liveSwipeClosed"] = not pg.evaluate("() => document.getElementById('sheetBack').classList.contains('open')")
    # 다시 열어 바깥 터치
    pg.evaluate("""() => { const b = document.querySelector('#liveStrip button'); if (b) b.click(); }""")
    pg.wait_for_timeout(800)
    pt = pg.evaluate("""() => { const back=document.getElementById('sheetBack'); const s=document.getElementById('sheet').getBoundingClientRect(); return {x: Math.round(back.getBoundingClientRect().width/2), y: Math.max(8, Math.round(s.top/2))}; }""")
    pg.touchscreen.tap(pt["x"], pt["y"]); pg.wait_for_timeout(450)
    out["liveBackdropClosed"] = not pg.evaluate("() => document.getElementById('sheetBack').classList.contains('open')")
    print(json.dumps(out, ensure_ascii=False, indent=1))
    b.close()
