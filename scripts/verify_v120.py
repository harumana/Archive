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
report = {}

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2, has_touch=True, is_mobile=True)
    pg.add_init_script(INIT)
    pg.route("**/googleapis.com/**", lambda r: r.abort())
    pg.goto(URL)
    pg.wait_for_timeout(2600)

    def m(tab=None, zoom=None):
        if tab:
            pg.click(f'.tb-btn[data-tab="{tab}"]'); pg.wait_for_timeout(650)
        if zoom:
            pg.click("#" + zoom); pg.wait_for_timeout(750)
        return pg.evaluate("""() => {
          const r = n => { const e = document.querySelector(n); if (!e) return null; const b = e.getBoundingClientRect();
            return {x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), hidden: !!e.hidden || getComputedStyle(e).display === 'none'}; };
          const slot = document.getElementById('monthTodaySlot');
          return {
            month: document.getElementById('monthLabel').textContent.trim(),
            mr: r('.month-row'), pill: r('#zoomPill'), slot: r('#monthTodaySlot'),
            slotHTML: slot ? slot.innerHTML.replace(/\s+/g, ' ').trim().slice(0, 60) : null,
            slotBlank: slot ? slot.classList.contains('blank') : null,
            legend: (() => { const f = document.querySelector('.cal-foot'); return f ? f.textContent.replace(/\s+/g, ' ').trim().slice(0, 40) : null; })(),
            tab: document.querySelector('.tb-btn.on') ? document.querySelector('.tb-btn.on').dataset.tab : null,
            scrollY: Math.round(window.scrollY),
            mrowTop: Math.round(document.querySelector('.month-row').getBoundingClientRect().top),
            hdrBottom: Math.round(document.querySelector('header.top').getBoundingClientRect().bottom),
            sideColParent: document.getElementById('sideCol').parentElement.id || document.getElementById('sideCol').parentElement.tagName,
            sideColTop: Math.round(document.getElementById('sideCol').getBoundingClientRect().top),
          };
        }""")

    # ── 방송 탭 이번 달
    pg.evaluate("window.scrollTo(0,0)")
    report["cal_this_month"] = m(tab="cal")
    pg.screenshot(path=SHOT + "v120-cal-top.png")

    # ── 방송 탭 다른 달 (↺ 오늘)
    pg.click("#prevM"); pg.wait_for_timeout(700)
    report["cal_prev_month"] = m()
    pg.screenshot(path=SHOT + "v120-cal-othermonth.png")
    pg.click("#nextM"); pg.wait_for_timeout(700)

    # ── 방송 탭 스크롤 (sticky)
    pg.evaluate("window.scrollTo(0,260)"); pg.wait_for_timeout(350)
    report["cal_scrolled"] = m()
    pg.screenshot(path=SHOT + "v120-cal-sticky.png")
    pg.evaluate("window.scrollTo(0,0)"); pg.wait_for_timeout(300)

    # ── 스크랩 탭 이번 달
    report["scrap_this_month"] = m(tab="scrap")
    pg.screenshot(path=SHOT + "v120-scrap-top.png")

    # ── 스크랩 탭 스크롤 — 연월 바가 목록 끝까지 따라오는지
    for y in (300, 620, 900):
        pg.evaluate(f"window.scrollTo(0,{y})"); pg.wait_for_timeout(320)
        report[f"scrap_scroll_{y}"] = m()
    pg.screenshot(path=SHOT + "v120-scrap-sticky.png")
    # 맨 끝 — 말려 올라가는지
    pg.evaluate("window.scrollTo(0, document.documentElement.scrollHeight)"); pg.wait_for_timeout(400)
    report["scrap_bottom"] = m()
    pg.screenshot(path=SHOT + "v120-scrap-bottom.png")
    pg.evaluate("window.scrollTo(0,0)"); pg.wait_for_timeout(300)

    # ── 스크랩 탭 다른 달
    pg.click("#prevM"); pg.wait_for_timeout(750)
    report["scrap_prev_month"] = m()
    pg.screenshot(path=SHOT + "v120-scrap-othermonth.png")
    pg.click("#nextM"); pg.wait_for_timeout(700)

    # ── 스크랩 연간 보기
    pg.click("#zoomYear"); pg.wait_for_timeout(900)
    report["scrap_year"] = m()
    pg.screenshot(path=SHOT + "v120-scrap-year.png")
    pg.evaluate("window.scrollTo(0,400)"); pg.wait_for_timeout(320)
    report["scrap_year_scrolled"] = m()
    pg.screenshot(path=SHOT + "v120-scrap-year-sticky.png")
    pg.evaluate("window.scrollTo(0,0)")
    pg.click("#zoomMonth"); pg.wait_for_timeout(600)

    # ── 방송 연간 보기
    pg.click('.tb-btn[data-tab="cal"]'); pg.wait_for_timeout(600)
    pg.click("#zoomYear"); pg.wait_for_timeout(900)
    report["cal_year"] = m()
    pg.screenshot(path=SHOT + "v120-cal-year.png")
    pg.click("#zoomMonth"); pg.wait_for_timeout(600)

    # ── 다른 탭에서 오늘 자리 숨김
    for t in ("series", "inbox", "ledger"):
        report[f"{t}_slot"] = m(tab=t)
    report["tabbar_back"] = m(tab="cal")

    print(json.dumps(report, ensure_ascii=False, indent=1))
    b.close()
