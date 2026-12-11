import json, os
from playwright.sync_api import sync_playwright

BASE = os.environ.get("ARCHIVE_URL", "http://127.0.0.1:8811/")
URL = BASE + "?preset=jjoo"

SEED = """
try{
  localStorage.setItem('bg_drive_on','1');
  localStorage.setItem('bg_g_session', JSON.stringify({t:'fake', e: Date.now()+86400000, s:0}));
  localStorage.setItem('bg_preset','jjoo');
  const notes = ['오늘 방송 진짜 웃겼음 ㅋㅋ', '노래 파트 미쳤다', '이 장면 캡처해두기', '하루 요약 정리', '다음 방송 예고 확인', '굿즈 얘기 나옴', '기타 연주 좋았다', '콜라보 기대'];
  for (let i = 0; i < 8; i++) {
    const d = String(3 + i).padStart(2, '0');
    localStorage.setItem('custom_ev_seed' + i, JSON.stringify({id:'seed'+i, isCustom:true, ch:'mana', kind:'memo', date:'2026-12-' + d, title: notes[i], summary: notes[i], url:'', customImg:'', imgs:[], status:'done'}));
  }
}catch(e){}
"""

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2, has_touch=True, is_mobile=True)
    pg.add_init_script(SEED)
    pg.route("**/googleapis.com/**", lambda r: r.abort())
    pg.goto(URL)
    pg.wait_for_timeout(2500)
    pg.click('.tb-btn[data-tab="scrap"]')
    pg.wait_for_timeout(900)
    info = pg.evaluate("""() => ({docH: document.documentElement.scrollHeight,
       colH: Math.round(document.getElementById('calCol').getBoundingClientRect().height),
       listH: Math.round(document.getElementById('epList').getBoundingClientRect().height)})""")
    print(json.dumps(info, ensure_ascii=False))
    for y in (0, 300, 600, 900):
        pg.evaluate(f"window.scrollTo(0,{y})")
        pg.wait_for_timeout(300)
        got = pg.evaluate("""() => {
          const mr = document.querySelector('.month-row');
          const hdr = document.querySelector('header.top');
          return {scrollY: Math.round(window.scrollY), mrTop: Math.round(mr.getBoundingClientRect().top), hdrBottom: Math.round(hdr.getBoundingClientRect().bottom)};
        }""")
        print(json.dumps(got, ensure_ascii=False))
        pg.screenshot(path=f"/workspace/browser/probe-scrap-{y}.png")
    b.close()
