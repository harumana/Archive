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
    pg.goto(URL); pg.wait_for_timeout(2500)
    cdp = pg.context.new_cdp_session(pg)
    out = {}

    def touch(kind, pts):
        cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": pts})

    def opened():
        return pg.evaluate("(ids)=>ids.filter(i=>document.getElementById(i)&&document.getElementById(i).classList.contains('open'))", BACKS)

    # ── 1. 라이버 순서 꾹 눌러 바꾸기(≡) 가 시트 밀어 닫기와 부딪히지 않는가
    pg.click('.tb-btn[data-tab="cal"]'); pg.wait_for_timeout(500)
    pg.click("#chips .avchip:last-child"); pg.wait_for_timeout(700)
    fav_before = pg.evaluate("() => { try { return JSON.parse(localStorage.getItem('bg_fav_ch')||'null'); } catch(e){ return null; } }")
    row = pg.evaluate("""() => {
      const r = document.querySelectorAll('#pickBody .ch-row[data-onrow="1"]')[1];
      if (!r) return null;
      const b = r.getBoundingClientRect();
      return {x: Math.round(b.left + 40), y: Math.round(b.top + b.height/2), h: Math.round(b.height)};
    }""")
    if row:
        touch("touchStart", [{"x": row["x"], "y": row["y"], "id": 1}])
        pg.wait_for_timeout(320)                      # 꾹 누르기
        for i in range(1, 7):
            touch("touchMove", [{"x": row["x"], "y": row["y"] - i * 12, "id": 1}])
            pg.wait_for_timeout(16)
        state = pg.evaluate("""() => ({
          sheetTf: (document.getElementById('pickSheet').style.transform || '(none)'),
          sorting: document.body.classList.contains('ch-sorting'),
          rowTf: (() => { const r = document.querySelector('#pickBody .ch-row.sorting'); return r ? r.style.transform : null; })()
        })""")
        touch("touchEnd", [])
        pg.wait_for_timeout(500)
        fav_after = pg.evaluate("() => { try { return JSON.parse(localStorage.getItem('bg_fav_ch')||'null'); } catch(e){ return null; } }")
        out["sort"] = {"state": state, "open": opened(), "favBefore": fav_before, "favAfter": fav_after}
    else:
        out["sort"] = "NO_ROW"

    pg.evaluate("document.querySelectorAll('.sheet-back.open').forEach(b=>b.classList.remove('open'))")
    pg.evaluate("document.querySelectorAll('.sheet').forEach(s=>{s.style.transform='';s.style.transition='';})")
    pg.wait_for_timeout(300)

    # ── 2. 영상 추가 시트: 칩 누르기 = 선택 토글 (드래그로 새지 않는가)
    pg.click("#pageFab"); pg.wait_for_timeout(700)
    chip = pg.evaluate("""() => {
      const c = [...document.querySelectorAll('#sheetBody [data-cv-tg]')].find(e => e.offsetHeight > 0);
      if (!c) return null;
      const b = c.getBoundingClientRect();
      return {x: Math.round(b.left + b.width/2), y: Math.round(b.top + b.height/2), cls: c.className, label: c.textContent.trim()};
    }""")
    if chip:
        on_before = pg.evaluate("(sel) => document.querySelectorAll(sel).length", ".on")
        pg.touchscreen.tap(chip["x"], chip["y"])
        pg.wait_for_timeout(400)
        out["chip_tap"] = {"chip": chip, "openAfter": opened(),
                           "stateAfter": pg.evaluate("""() => [...document.querySelectorAll('#sheetBody [data-cv-tg].on')].map(e=>e.textContent.trim()).slice(0,5)""")}
    else:
        out["chip_tap"] = "NO_CHIP"

    # ── 3. 가계부 시트: 취소 버튼으로 닫히는가
    pg.evaluate("document.querySelectorAll('.sheet-back.open').forEach(b=>b.classList.remove('open'))")
    pg.click('.tb-btn[data-tab="ledger"]'); pg.wait_for_timeout(800)
    pg.click("#lgFab, .lg-fab"); pg.wait_for_timeout(700)
    btn = pg.evaluate("""() => {
      const s = document.getElementById('sheet');
      const b = [...s.querySelectorAll('button')].find(x => x.textContent.trim() === '취소');
      if (!b) return null;
      const r = b.getBoundingClientRect();
      return {x: Math.round(r.left + r.width/2), y: Math.round(r.top + r.height/2)};
    }""")
    if btn:
        pg.touchscreen.tap(btn["x"], btn["y"]); pg.wait_for_timeout(450)
        out["ledger_cancel"] = opened()
    else:
        out["ledger_cancel"] = "NO_BTN"

    # ── 4. 상세 시트의 버튼(★ 등) 이 드래그 없이 눌리는가
    pg.evaluate("document.querySelectorAll('.sheet-back.open').forEach(b=>b.classList.remove('open'))")
    pg.click('.tb-btn[data-tab="cal"]'); pg.wait_for_timeout(500)
    pg.click("#epList .ep-card"); pg.wait_for_timeout(700)
    star = pg.evaluate("""() => {
      const b = document.querySelector('#sheetBody .sheet-actions button, #sheetBody .mini-act');
      if (!b) return null;
      const r = b.getBoundingClientRect();
      return {x: Math.round(r.left + r.width/2), y: Math.round(r.top + r.height/2), txt: b.textContent.trim().slice(0,8), wasOn: b.classList.contains('on')};
    }""")
    if star:
        pg.touchscreen.tap(star["x"], star["y"]); pg.wait_for_timeout(450)
        out["detail_button"] = {"btn": star, "openAfter": opened(),
                                "nowOn": pg.evaluate("""() => { const b = document.querySelector('#sheetBody .sheet-actions button.on, #sheetBody .mini-act.on'); return !!b; }""")}
    else:
        out["detail_button"] = "NO_BTN"

    print(json.dumps(out, ensure_ascii=False, indent=1))
    b.close()
