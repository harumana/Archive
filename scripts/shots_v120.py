import json, os
from playwright.sync_api import sync_playwright

URL = os.environ.get("ARCHIVE_URL", "http://127.0.0.1:8811/") + "?preset=jjoo"
SHOT = "/workspace/browser/"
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
    pg.goto(URL); pg.wait_for_timeout(2500)
    cdp = pg.context.new_cdp_session(pg)
    out = {}

    def touch(kind, points):
        cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})

    def rows(tab):
        pg.click(f'.tb-btn[data-tab="{tab}"]'); pg.wait_for_timeout(550)
        return pg.evaluate("""() => {
          const r = n => { const b = document.querySelector(n).getBoundingClientRect(); return {y: Math.round(b.y), h: Math.round(b.height), x: Math.round(b.x), w: Math.round(b.width)}; };
          return {mr: r('.month-row'), pill: r('#zoomPill'), slot: r('#monthTodaySlot'), dow: r('.dow'), month: document.getElementById('monthLabel').textContent.trim()};
        }""")

    out["cal_dec"] = rows("cal")
    pg.click("#prevM"); pg.wait_for_timeout(650)
    out["cal_nov"] = pg.evaluate("""() => {
      const r = n => { const b = document.querySelector(n).getBoundingClientRect(); return {y: Math.round(b.y), h: Math.round(b.height), x: Math.round(b.x), w: Math.round(b.width)}; };
      return {mr: r('.month-row'), pill: r('#zoomPill'), slot: r('#monthTodaySlot'), dow: r('.dow'), month: document.getElementById('monthLabel').textContent.trim()};
    }""")
    pg.click("#nextM"); pg.wait_for_timeout(600)

    out["scrap_dec"] = rows("scrap")
    pg.click("#prevM"); pg.wait_for_timeout(650)
    out["scrap_nov"] = pg.evaluate("""() => {
      const r = n => { const b = document.querySelector(n).getBoundingClientRect(); return {y: Math.round(b.y), h: Math.round(b.height), x: Math.round(b.x), w: Math.round(b.width)}; };
      return {mr: r('.month-row'), pill: r('#zoomPill'), slot: r('#monthTodaySlot'), dow: r('.dow'), month: document.getElementById('monthLabel').textContent.trim()};
    }""")
    pg.click("#nextM"); pg.wait_for_timeout(600)

    # ── 시트 스크린샷 + 스와이프 중간 컷
    def shot_sheet(name, opener):
        opener(); pg.wait_for_timeout(700)
        pg.screenshot(path=SHOT + f"v120-sheet-{name}.png")
        # 스와이프 중간
        box = pg.evaluate("""() => {
          const el = [...document.querySelectorAll('.sheet-back.open')].pop();
          if (!el) return null;
          const r = el.querySelector('.sheet').getBoundingClientRect();
          return {x: Math.round(r.left + r.width / 2), y: Math.round(r.top + 16)};
        }""")
        if not box:
            return "NO_SHEET"
        touch("touchStart", [{"x": box["x"], "y": box["y"], "id": 1}])
        for i in range(1, 9):
            touch("touchMove", [{"x": box["x"], "y": box["y"] + i * 11, "id": 1}])
            pg.wait_for_timeout(10)
        tf = pg.evaluate("""() => { const s=[...document.querySelectorAll('.sheet-back.open .sheet')].pop(); return s ? (s.style.transform||'(none)') : null; }""")
        if name in ("link", "video", "detail", "ledger"):
            pg.screenshot(path=SHOT + f"v120-swipe-{name}.png")
        touch("touchEnd", [])
        pg.wait_for_timeout(430)
        closed = pg.evaluate("(ids)=>ids.filter(i=>document.getElementById(i)&&document.getElementById(i).classList.contains('open'))", BACKS)
        pg.evaluate("document.querySelectorAll('.sheet-back.open').forEach(b=>b.classList.remove('open'))")
        pg.evaluate("document.querySelectorAll('.sheet').forEach(s=>{s.style.transform='';s.style.transition='';})")
        pg.wait_for_timeout(260)
        return {"midTransform": tf, "closed": closed}

    def open_detail():
        pg.click('.tb-btn[data-tab="cal"]'); pg.wait_for_timeout(500); pg.click("#epList .ep-card")
    def open_link():
        pg.click('.tb-btn[data-tab="inbox"]'); pg.wait_for_timeout(500); pg.click("#pageFab")
    def open_video():
        pg.click('.tb-btn[data-tab="cal"]'); pg.wait_for_timeout(500); pg.click("#pageFab")
    def open_edit():
        pg.click('.tb-btn[data-tab="cal"]'); pg.wait_for_timeout(500); pg.click("#chips .avchip:last-child")
    def open_ledger():
        pg.click('.tb-btn[data-tab="ledger"]'); pg.wait_for_timeout(800); pg.click("#lgFab, .lg-fab")
    def open_ym():
        pg.click('.tb-btn[data-tab="cal"]'); pg.wait_for_timeout(500); pg.click("#monthLabel")
    def open_memo():
        pg.click('.tb-btn[data-tab="scrap"]'); pg.wait_for_timeout(500); pg.click("#pageFab")

    for nm, fn in (("detail", open_detail), ("link", open_link), ("video", open_video), ("edit", open_edit), ("ledger", open_ledger), ("ym", open_ym), ("memo", open_memo)):
        try:
            out[nm] = shot_sheet(nm, fn)
        except Exception as e:
            out[nm] = "ERR " + str(e)[:120]
    print(json.dumps(out, ensure_ascii=False, indent=1))
    b.close()
