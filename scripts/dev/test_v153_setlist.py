"""v153 검증 — Setlist 자동 태그·필터 + 시리즈|Setlist 둘러보기(곡 묶음) + 공연 클릭 재생."""
import json, os
from playwright.sync_api import sync_playwright

URL = os.environ.get("ARCHIVE_URL", "http://127.0.0.1:8811/") + "?preset=jjoo"
SHOT = "/workspace/browser/"
VID = "hAhYNRsoleQ"

INIT = """
try{
  localStorage.setItem('bg_drive_on','1');
  localStorage.setItem('bg_g_session', JSON.stringify({t:'fake', e: Date.now()+86400000, s:0}));
  localStorage.setItem('bg_preset','jjoo');
}catch(e){}
"""
report = {}
errors = []
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                    has_touch=True, is_mobile=True, color_scheme="dark")
    pg.add_init_script(INIT)
    pg.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    pg.on("console", lambda m: errors.append("console.error: " + m.text) if m.type == "error" else None)
    pg.route("**/googleapis.com/**", lambda r: r.abort())
    pg.goto(URL)
    pg.wait_for_timeout(3200)

    # ── 1. 카드의 Setlist 배지
    pg.click("#toggleSearchBtn"); pg.wait_for_timeout(300)
    pg.fill("#searchInput", "阿吽のビーツ"); pg.wait_for_timeout(1200)
    report["card_badge"] = pg.evaluate("""() => {
      const c = document.querySelector('.ep-card[data-vid="%s"]');
      return c ? {tags: Array.from(c.querySelectorAll('.tag')).map(t => t.textContent.trim())} : null;
    }""" % VID)

    # ── 2. 방송 필터의 Setlist 칩
    pg.click("#searchClr"); pg.wait_for_timeout(400)
    pg.click("#toggleFilterBtn"); pg.wait_for_timeout(300)
    report["filter_chip"] = pg.evaluate("""() => !!document.querySelector('.cpill[data-cat="setlist"]')""")
    pg.click('.cpill[data-cat="setlist"]'); pg.wait_for_timeout(900)
    pg.click("#toggleFilterBtn"); pg.wait_for_timeout(400)
    pg.click("#prevM"); pg.wait_for_timeout(900)          # Setlist 있는 11월로
    report["filter_result"] = pg.evaluate("""() => {
      const cards = Array.from(document.querySelectorAll('.ep-card'));
      return {n: cards.length, withBadge: cards.filter(c => c.querySelector('.tag.setlist')).length,
              sample: cards.slice(0,4).map(c => c.dataset.vid)};
    }""")
    pg.screenshot(path=SHOT + "v153-filter-setlist.png")
    pg.click("#nextM"); pg.wait_for_timeout(700)
    # 필터 해제
    pg.click("#toggleFilterBtn"); pg.wait_for_timeout(250)
    pg.click('.cpill[data-cat="all"]'); pg.wait_for_timeout(400)
    pg.click("#toggleFilterBtn"); pg.wait_for_timeout(250)

    # ── 3. 시리즈 탭 → 시리즈 | Setlist 토글
    pg.click('.tb-btn[data-tab="series"]'); pg.wait_for_timeout(900)
    report["toggle"] = pg.evaluate("""() => {
      const seg = document.getElementById('seriesViewSeg');
      return {
        visible: seg ? getComputedStyle(document.getElementById('seriesHead')).display !== 'none' : false,
        labels: seg ? Array.from(seg.querySelectorAll('[data-sview]')).map(b => b.textContent.trim()) : [],
        on: seg ? seg.querySelector('.mode-btn.on').textContent.trim() : null,
        cards: document.querySelectorAll('.sr-card').length,
      };
    }""")
    pg.screenshot(path=SHOT + "v153-series-toggle.png")

    pg.click('#seriesViewSeg [data-sview="setlist"]'); pg.wait_for_timeout(1200)
    report["browse"] = pg.evaluate("""() => ({
      search: !!document.getElementById('slgQ'),
      sorts: Array.from(document.querySelectorAll('[data-slsort]')).map(b => b.textContent.trim()),
      chips: Array.from(document.querySelectorAll('#slgChips .cpill')).slice(0,12).map(b => b.textContent.trim()),
      chipOn: (document.querySelector('#slgChips .cpill.on')||{}).textContent,
      count: (document.querySelector('.slg-count')||{}).textContent,
      groups: document.querySelectorAll('.slg-card').length,
      firstTitles: Array.from(document.querySelectorAll('.slg-t b')).slice(0,3).map(e => e.textContent),
      sortOn: (document.querySelector('.slg-sort .mode-btn.on')||{}).textContent,
      seriesCards: document.querySelectorAll('.sr-card').length,
    })""")
    pg.screenshot(path=SHOT + "v153-setlist-browse.png")

    # ── 4. 곡 검색 → 펼치기
    pg.fill("#slgQ", "阿吽のビーツ"); pg.wait_for_timeout(700)
    report["search"] = pg.evaluate("""() => ({
      groups: document.querySelectorAll('.slg-card').length,
      title: (document.querySelector('.slg-t b')||{}).textContent,
      cnt: (document.querySelector('.slg-c')||{}).textContent,
      perfCount: document.querySelectorAll('.slg-perf').length,
    })""")
    pg.evaluate("document.querySelector('.slg-head').click()"); pg.wait_for_timeout(600)
    report["expanded"] = pg.evaluate("""() => ({
      perfs: Array.from(document.querySelectorAll('.slg-perf')).map(b => ({
        d: b.querySelector('.slg-pd').textContent,
        b: b.querySelector('.slg-pb').textContent.slice(0, 24),
        t: b.querySelector('.slg-pt').textContent,
        vid: b.dataset.vid,
      })),
    })""")
    pg.screenshot(path=SHOT + "v153-setlist-expanded.png")

    # ── 5. 공연 클릭 → 상세 + Setlist 패널 + 그 구간
    pg.evaluate("document.querySelectorAll('.slg-perf')[0].click()")
    pg.wait_for_timeout(2200)
    report["perf_open"] = pg.evaluate("""() => {
      const q = s => document.querySelector(s);
      const on = document.querySelector('.sl-row.on .sl-meta b');
      return {
        sheetOpen: document.getElementById('sheetBack').classList.contains('open'),
        panelOpen: q('#setlistPanel') ? !q('#setlistPanel').hidden : false,
        btnOn: q('#setlistBtn') ? q('#setlistBtn').classList.contains('is-on') : null,
        now: (q('#slNow')||{}).textContent,
        selected: on ? on.textContent : null,
        title: (q('.sheet-title')||{}).textContent,
        rows: document.querySelectorAll('.sl-row').length,
        seek: (q('#slCur')||{}).textContent,
        dur: (q('#slDur')||{}).textContent,
      };
    }""")
    pg.screenshot(path=SHOT + "v153-perf-detail.png")

    # ── 6. 정렬 · 라이버 칩
    pg.click("#closeSheet"); pg.wait_for_timeout(600)
    pg.click('.tb-btn[data-tab="series"]'); pg.wait_for_timeout(800)
    pg.fill("#slgQ", ""); pg.wait_for_timeout(700)
    pg.evaluate("document.querySelectorAll('[data-slsort]')[2].click()"); pg.wait_for_timeout(900)   # 많이 부른 순
    report["sort_count"] = pg.evaluate("""() => ({
      on: document.querySelector('.slg-sort .mode-btn.on').textContent,
      top: Array.from(document.querySelectorAll('.slg-c')).slice(0,4).map(e => e.textContent),
      titles: Array.from(document.querySelectorAll('.slg-t b')).slice(0,3).map(e => e.textContent),
    })""")
    pg.screenshot(path=SHOT + "v153-sort-count.png")
    pg.evaluate("document.querySelectorAll('[data-slsort]')[1].click()"); pg.wait_for_timeout(900)   # 가나다순
    report["sort_name"] = pg.evaluate("""() => Array.from(document.querySelectorAll('.slg-t b')).slice(0,4).map(e => e.textContent)""")

    # 라이버 칩 '전체'
    pg.evaluate("Array.from(document.querySelectorAll('#slgChips .cpill')).find(b => b.textContent.trim()==='전체').click()")
    pg.wait_for_timeout(1100)
    report["liver_all"] = pg.evaluate("""() => ({
      count: (document.querySelector('.slg-count')||{}).textContent,
      groups: document.querySelectorAll('.slg-card').length,
      chips: Array.from(document.querySelectorAll('#slgChips .cpill')).map(b => b.textContent.trim()),
    })""")
    pg.screenshot(path=SHOT + "v153-liver-all.png")

    report["errors"] = errors
    b.close()

print(json.dumps(report, ensure_ascii=False, indent=1))
