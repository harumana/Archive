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
    pg.wait_for_timeout(2500)

    def opened():
        return pg.evaluate("(ids)=>ids.filter(i=>document.getElementById(i)&&document.getElementById(i).classList.contains('open'))", BACKS)

    def backdrop_click():
        # 시트 바깥(어두운 배경) — 위쪽 여백
        box = pg.evaluate("""() => {
          const back = [...document.querySelectorAll('.sheet-back.open')].pop();
          if (!back) return null;
          const sh = back.querySelector('.sheet');
          const b = back.getBoundingClientRect();
          const s = sh ? sh.getBoundingClientRect() : null;
          return {x: Math.round(b.width/2), y: Math.max(6, Math.round((s ? s.top : b.height/2) / 2))};
        }""")
        if not box:
            return False
        pg.mouse.click(box["x"], box["y"])
        pg.wait_for_timeout(320)
        return True

    def case(name, steps, close_check=None):
        res = {"case": name}
        try:
            steps()
            pg.wait_for_timeout(600)
            res["opened"] = opened()
            if not res["opened"]:
                res["result"] = "OPEN_FAILED"
            else:
                backdrop_click()
                res["after"] = opened()
                res["result"] = "CLOSED" if not res["after"] else "STILL_OPEN"
        except Exception as e:
            res["result"] = "ERR: " + str(e)[:160]
        print(json.dumps(res, ensure_ascii=False))
        # reset
        pg.evaluate("document.querySelectorAll('.sheet-back.open').forEach(b=>b.classList.remove('open'))")
        pg.wait_for_timeout(200)

    def tab(t):
        pg.click(f'.tb-btn[data-tab="{t}"]')
        pg.wait_for_timeout(500)

    # 1) 방송 상세
    def s_detail():
        tab("cal")
        pg.click("#epList .ep-card")
    case("방송 상세", s_detail)

    # 2) 링크 저장 (보관함 FAB)
    def s_clip():
        tab("inbox")
        pg.click("#pageFab")
    case("링크 저장", s_clip)

    # 3) 영상 추가 (방송 FAB)
    def s_video():
        tab("cal")
        pg.click("#pageFab")
    case("영상 추가", s_video)

    # 4) 편집(라이버 선택) — 상단 ✎ 칩
    def s_pick():
        tab("cal")
        pg.click(".avchip.more, #chips .avchip:last-child")
    case("편집(라이버 선택)", s_pick)

    # 5) 가계부 입력 (가계부 FAB)
    def s_ledger():
        tab("ledger")
        pg.wait_for_timeout(800)
        pg.click("#lgFab, .lg-fab")
    case("가계부 입력", s_ledger)

    # 6) 연월 휠
    def s_ym():
        tab("cal")
        pg.click("#monthLabel")
    case("연월 휠", s_ym)

    # 7) 스크랩 새 메모
    def s_memo():
        tab("scrap")
        pg.click("#pageFab")
    case("새 스크랩", s_memo)

    # 8) 설정 시트(⚙)
    def s_settings():
        pg.click("#settingsBtn")
    case("설정(탭)", s_settings)

    b.close()
