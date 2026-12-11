import json, os
from playwright.sync_api import sync_playwright

URL = os.environ.get("ARCHIVE_URL", "http://127.0.0.1:8811/") + "?preset=jjoo"
INIT = """
try{
  localStorage.setItem('bg_drive_on','1');
  localStorage.setItem('bg_g_session', JSON.stringify({t:'fake', e: Date.now()+86400000, s:0}));
  localStorage.setItem('bg_preset','jjoo');
  const notes = ['오늘 방송 진짜 웃겼음','노래 파트 미쳤다','이 장면 캡처해두기','하루 요약 정리','다음 방송 예고 확인','굿즈 얘기 나옴','기타 연주 좋았다','콜라보 기대'];
  for (let i = 0; i < 8; i++) {
    localStorage.setItem('custom_ev_seed' + i, JSON.stringify({id:'seed'+i, isCustom:true, ch:'mana', kind:'memo', date:'2026-12-' + String(3+i).padStart(2,'0'), title: notes[i], summary: notes[i], url:'', customImg:'', imgs:[], status:'done'}));
  }
}catch(e){}
"""
BACKS = ["sheetBack", "editBack", "pickBack", "ymBack"]

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2, has_touch=True, is_mobile=True)
    pg.add_init_script(INIT)
    pg.route("**/googleapis.com/**", lambda r: r.abort())
    pg.goto(URL)
    pg.wait_for_timeout(2500)
    cdp = pg.context.new_cdp_session(pg)

    def touch(kind, points):
        cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})

    def swipe(x, y0, y1, steps=14, hold=9):
        touch("touchStart", [{"x": x, "y": y0, "id": 1}])
        pg.wait_for_timeout(hold)
        for i in range(1, steps + 1):
            y = y0 + (y1 - y0) * i / steps
            touch("touchMove", [{"x": x, "y": round(y), "id": 1}])
            pg.wait_for_timeout(hold)
        touch("touchEnd", [])
        pg.wait_for_timeout(430)

    def opened():
        return pg.evaluate("(ids)=>ids.filter(i=>document.getElementById(i)&&document.getElementById(i).classList.contains('open'))", BACKS)

    def reset_open():
        pg.evaluate("document.querySelectorAll('.sheet-back.open').forEach(b=>b.classList.remove('open'))")
        pg.evaluate("document.querySelectorAll('.sheet').forEach(s=>{s.style.transform='';s.style.transition=''})")
        pg.wait_for_timeout(260)

    def tab(t):
        pg.click(f'.tb-btn[data-tab="{t}"]')
        pg.wait_for_timeout(450)

    def tap_backdrop():
        pt = pg.evaluate("""() => {
          const back = [...document.querySelectorAll('.sheet-back.open')].pop();
          if (!back) return null;
          const sh = back.querySelector('.sheet');
          const b = back.getBoundingClientRect();
          const s = sh ? sh.getBoundingClientRect() : null;
          return {x: Math.round(b.width / 2), y: Math.max(8, Math.round((s ? s.top : b.height / 2) / 2))};
        }""")
        if not pt: return "NO_SHEET"
        pg.touchscreen.tap(pt["x"], pt["y"])
        pg.wait_for_timeout(420)
        return opened()

    def body_point():
        return pg.evaluate("""() => {
          const el = [...document.querySelectorAll('.sheet-back.open')].pop();
          if (!el) return null;
          const sh = el.querySelector('.sheet');
          const box = sh.getBoundingClientRect();
          return {x: Math.round(box.left + box.width / 2), y: Math.round(box.top + 22), sheetTop: Math.round(box.top), sheetH: Math.round(box.height), y2: Math.round(box.top + Math.min(box.height - 40, 200))};
        }""")

    def open_detail():
        tab("cal"); pg.click("#epList .ep-card")
    def open_clip():
        tab("inbox"); pg.click("#pageFab")
    def open_video():
        tab("cal"); pg.click("#pageFab")
    def open_pick():
        tab("cal"); pg.click("#chips .avchip:last-child")
    def open_ledger():
        tab("ledger"); pg.wait_for_timeout(700); pg.click("#lgFab, .lg-fab")
    def open_ym():
        tab("cal"); pg.click("#monthLabel")
    def open_memo():
        tab("scrap"); pg.click("#pageFab")

    plan = [
        ("방송 상세", open_detail, "body"),
        ("링크 저장", open_clip, "body"),
        ("영상 추가", open_video, "body"),
        ("편집(라이버 선택)", open_pick, "body"),
        ("가계부 입력", open_ledger, "body"),
        ("연월 휠", open_ym, "handle"),
        ("새 스크랩", open_memo, "body"),
    ]

    out = []
    for name, opener, where in plan:
        r = {"case": name}
        opener(); pg.wait_for_timeout(600)
        r["open"] = opened()
        if not r["open"]:
            out.append(r); reset_open(); continue
        bp = body_point()
        r["geom"] = bp
        if bp:
            y = bp["sheetTop"] + (10 if where == "handle" else 60)
            swipe(bp["x"], y, y + 170)
            r["swipe170"] = opened()
        reset_open()

        opener(); pg.wait_for_timeout(600)
        bp = body_point()
        if bp:
            y = bp["sheetTop"] + (10 if where == "handle" else 60)
            swipe(bp["x"], y, y + 36)
            r["swipe36"] = opened()
            r["snapBackT"] = pg.evaluate("""() => { const s=[...document.querySelectorAll('.sheet-back.open .sheet')].pop(); return s? (s.style.transform||'(none)') : null; }""")
        reset_open()

        opener(); pg.wait_for_timeout(600)
        r["tapBack"] = tap_backdrop()
        reset_open()
        out.append(r)

    print(json.dumps(out, ensure_ascii=False, indent=1))
    b.close()
