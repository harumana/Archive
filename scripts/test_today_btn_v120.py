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
# v125 — '오늘' 자리는 연월 바가 아니라 달력 아래 범례(.cal-foot) 안에 있다:
#   이번 달 `● 오늘`, 다른 달 `↺ 오늘` 버튼(누르면 이번 달 복귀). 年 보기는 다른 해일 때만 잔디 헤더에 ↺.
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2, has_touch=True, is_mobile=True)
    pg.add_init_script(INIT)
    pg.route("**googleapis.com/**", lambda r: r.abort())
    pg.goto(URL); pg.wait_for_timeout(2400)
    out = {}
    month = lambda: pg.evaluate("() => document.getElementById('monthLabel').textContent.trim()")
    legend = lambda: pg.evaluate("""() => {
      const el = document.getElementById('calTodayLegend');
      return {exists: !!el, text: el ? el.textContent.trim() : '',
              now: !!(el && el.querySelector('.lg-today-now')),
              btn: !!(el && el.querySelector('#monthTodayBtn')),
              inMonthRow: !!document.querySelector('.month-row #calTodayLegend'),
              slot: !!document.getElementById('monthTodaySlot')};
    }""")
    # 방송 탭: 이번 달은 범례의 `● 오늘`, 다른 달은 `↺ 오늘`
    pg.click('.tb-btn[data-tab="cal"]'); pg.wait_for_timeout(600)
    out["cal_now"] = legend()
    pg.click("#prevM"); pg.wait_for_timeout(600)
    out["cal_prev"] = {"month": month(), **legend()}
    if pg.evaluate("() => !!document.getElementById('monthTodayBtn')"):
        pg.click("#monthTodayBtn"); pg.wait_for_timeout(700)
    out["cal_after_today_btn"] = {"month": month(), **legend()}
    # 스크랩 탭 동일
    pg.click('.tb-btn[data-tab="scrap"]'); pg.wait_for_timeout(600)
    pg.click("#prevM"); pg.wait_for_timeout(600)
    out["scrap_prev"] = {"month": month(), **legend()}
    if pg.evaluate("() => !!document.getElementById('monthTodayBtn')"):
        pg.click("#monthTodayBtn"); pg.wait_for_timeout(700)
    out["scrap_after_today_btn"] = {"month": month(), **legend()}
    # 스크랩 연간: 다른 해 → 잔디 헤더의 ↺ 오늘 (이번 해면 버튼 없음)
    pg.click("#zoomYear"); pg.wait_for_timeout(800)
    out["scrap_year_now"] = {"label": month(), "btn": pg.evaluate("() => !!document.getElementById('grassTodayBtn')")}
    pg.click("#prevM"); pg.wait_for_timeout(800)
    out["scrap_year_prev"] = {"label": month(), "btn": pg.evaluate("() => !!document.getElementById('grassTodayBtn')")}
    if pg.evaluate("() => !!document.getElementById('grassTodayBtn')"):
        pg.click("#grassTodayBtn"); pg.wait_for_timeout(800)
    out["scrap_year_back"] = {"label": month(), "btn": pg.evaluate("() => !!document.getElementById('grassTodayBtn')")}
    print(json.dumps(out, ensure_ascii=False, indent=1))
    fails = []
    if not out["cal_now"]["now"] or out["cal_now"]["btn"]:
        fails.append("방송 이번 달 범례가 ● 오늘 이 아니다")
    if out["cal_now"]["slot"] or out["cal_now"]["inMonthRow"]:
        fails.append("연월 바에 오늘 슬롯이 남아 있다")
    if not out["cal_prev"]["btn"]:
        fails.append("방송 다른 달에 ↺ 오늘 없음")
    if not out["cal_after_today_btn"]["now"]:
        fails.append("방송 오늘 복귀 실패")
    if not out["scrap_prev"]["btn"]:
        fails.append("스크랩 다른 달에 ↺ 오늘 없음")
    if not out["scrap_after_today_btn"]["now"]:
        fails.append("스크랩 오늘 복귀 실패")
    if out["scrap_year_prev"]["btn"] is not True:
        fails.append("스크랩 年 다른 해에 ↺ 오늘 없음")
    if out["scrap_year_back"]["btn"] is not False:
        fails.append("스크랩 年 오늘 복귀 실패")
    if fails:
        print("\n[FAIL]\n  ✗ " + "\n  ✗ ".join(fails)); raise SystemExit(1)
    print("\nv125 달력 범례 오늘 버튼 — ALL PASSED")
    b.close()
