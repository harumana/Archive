"""v2.2.39 검증 — 커스텀 채널(하나카고 츠바사) 캐시가 게스트 없이 먼저 들어와도
data/guests/taiga.json 의 guests 가 살아남아 타이가 달력 2026-12-17 에 3건(미니라이브 포함)이 뜨는지.

수정 전 빌드(ARCHIVE_URL_BEFORE)와 수정 후 빌드(ARCHIVE_URL)를 같은 조건으로 열어 비교한다.
"""
import json, os, sys
from playwright.sync_api import sync_playwright

AFTER = os.environ.get("ARCHIVE_URL", "http://127.0.0.1:8811/")
BEFORE = os.environ.get("ARCHIVE_URL_BEFORE", "")
SHOT = "/workspace/browser/"

CUSTOM_ID = "yt_UCcswLVd6KGBf5mIdzeO83bA"
YT_ID = "UCcswLVd6KGBf5mIdzeO83bA"
VID = "1j-Kh4XsdpE"
TITLE = "【ミニライブ】一夜限りのアコースティックバンド演奏【花籠つばさ 戌亥とこ 伊波ライ 五木左京 山田龍一郎 神永タイガ / にじさんじ】"

INIT = """
(() => {
  const CUSTOM_ID = %s, YT_ID = %s, VID = %s, TITLE = %s;
  try {
    localStorage.setItem('bg_drive_on', '1');          // 드라이브 게이트 통과(토큰은 심지 않음)
    localStorage.setItem('bg_preset', 'jjoo');
    localStorage.setItem('bg_fav_ch', JSON.stringify(['mana','haru','taiga','sunny','kanae', CUSTOM_ID]));
    localStorage.setItem('bg_custom_ch', JSON.stringify([
      {id: CUSTOM_ID, channelId: YT_ID, ytChannelId: YT_ID, name: '하나카고 츠바사', alias: '츠바사',
       custom: true, isUnit: false, members: [], group: '', addedAt: '2026-12-15T00:00:00.000Z'}
    ]));
    // 커스텀 채널 캐시 — guests 없이 들어온다(문제의 조건)
    localStorage.setItem('ytch_' + YT_ID, JSON.stringify({
      fetchedAt: '2026-12-18T00:00:00.000Z', name: '하나카고 츠바사', count: 1,
      items: [{id: VID, ch: CUSTOM_ID, date: '2026-12-17', time: '18:30', title: TITLE,
               duration: '36:56', isCustomCh: true, mengen: false, src: ''}]
    }));
  } catch (e) {}
})();
""" % (json.dumps(CUSTOM_ID), json.dumps(YT_ID), json.dumps(VID), json.dumps(TITLE))


def run(pg, url, tag, ch='taiga'):
    pg.goto(url + "?preset=jjoo", wait_until="load")
    pg.wait_for_timeout(1200)
    pg.evaluate("ch => { sessionStorage.setItem('bg_ch', ch); sessionStorage.removeItem('bg_day'); }", ch)
    pg.reload(wait_until="load")
    pg.wait_for_timeout(6000)                      # ensureScope + prefetchRest(게스트 문서) 대기
    day = pg.query_selector('.day-cell[data-day="2026-12-17"]')
    out = {"tag": tag, "url": url, "scope": ch}
    out["day_found"] = day is not None
    out["badge"] = pg.evaluate("""() => { const d = document.querySelector('.day-cell[data-day="2026-12-17"]');
        const b = d && d.querySelector('.cnt-badge'); return b ? b.textContent.trim() : ''; }""")
    # 그 날 카드 목록(달력 아래 '오늘의 방송' 목록)에서 실제 항목 수·제목
    pg.click('.day-cell[data-day="2026-12-17"]')
    pg.wait_for_timeout(1200)
    out["head"] = pg.evaluate("() => { const h = document.querySelector('#dayLives .dl-head b'); return h ? h.innerText.trim() : ''; }")
    out["cards"] = pg.evaluate("""() => Array.from(document.querySelectorAll('#dayLives .dl-card')).map(c => ({
        id: c.dataset.id,
        title: (c.querySelector('.dl-title') || {}).innerText || '',
        tm: (c.querySelector('.dl-tm') || {}).innerText || '' }))""")
    out["has_mini"] = pg.evaluate("""() => (document.getElementById('dayLives') || document.body).innerText.includes('ミニライブ')""")
    out["cur_ch"] = pg.evaluate("() => sessionStorage.getItem('bg_ch')")
    out["chip"] = pg.evaluate("""() => { const a = document.querySelector('.ch-av.on, .ch-av.active, .ch-av.sel');
        return a ? a.innerText.trim().split('\\n')[0] : ''; }""")
    out["version"] = pg.evaluate("() => (document.querySelector('.app-ver, #appVer, .ver') || {}).textContent || ''")
    # 커스텀 채널 화면에서도 이 영상이 남아 있는지(소속 ch 를 뺏기지 않았는지)
    pg.click('.day-cell[data-day="2026-12-17"]')
    pg.wait_for_timeout(300)
    pg.screenshot(path=SHOT + "v2239-%s.png" % tag, full_page=False)
    return out


report = {"after": None, "before": None, "errors": []}
with sync_playwright() as p:
    b = p.chromium.launch()
    for tag, url in (("before", BEFORE), ("after", AFTER)):
        if not url:
            continue
        ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                            has_touch=True, is_mobile=True, color_scheme="dark")
        ctx.add_init_script(INIT)
        pg = ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append("pageerror: " + str(e)))
        pg.on("console", lambda m: errs.append("console.error: " + m.text) if m.type == "error" else None)
        pg.route("**/googleapis.com/**", lambda r: r.abort())
        pg.route("**/accounts.google.com/**", lambda r: r.abort())
        report[tag] = run(pg, url, tag)
        report[tag]["errors"] = [e for e in errs if "googleapis" not in e and "accounts.google" not in e][:6]
        # 같은 조건에서 커스텀 채널 화면으로 열었을 때도 그 영상이 남아 있는지
        report[tag + "_custom"] = run(pg, url, tag + "-custom", CUSTOM_ID)
        ctx.close()
    b.close()

print(json.dumps(report, ensure_ascii=False, indent=1))
