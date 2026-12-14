"""v152 검증 — 상세 시트 정리(단색 아이콘·Setlist) + 썸네일 인라인 재생 + Setlist 구간 반복.

돌리는 법:  bash scripts/run_pw.sh scripts/test_v152_setlist.py
"""
import json, os
from playwright.sync_api import sync_playwright

URL = os.environ.get("ARCHIVE_URL", "http://127.0.0.1:8811/") + "?preset=jjoo"
SHOT = "/workspace/browser/"
VID = "hAhYNRsoleQ"          # 2026-11-20 마나 신의상 노래방 — Setlist 7곡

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
                    has_touch=True, is_mobile=True,
                    color_scheme="dark")
    pg.add_init_script(INIT)
    pg.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    pg.on("console", lambda m: errors.append("console." + m.type + ": " + m.text) if m.type == "error" else None)
    pg.route("**/accounts.google.com/**", lambda r: r.abort())
    pg.route("**/googleapis.com/**", lambda r: r.abort())
    pg.goto(URL)
    pg.wait_for_timeout(3000)

    # ── 1. 곡 제목 검색 → 그 방송이 잡히는가
    pg.click("#toggleSearchBtn")
    pg.wait_for_timeout(350)
    pg.fill("#searchInput", "阿吽のビーツ")
    pg.wait_for_timeout(1200)
    report["search_ids"] = pg.eval_on_selector_all(".ep-card", "els => els.map(e => e.dataset.vid).slice(0, 6)")

    # ── 2. 상세 시트 열기
    pg.click('.ep-card[data-vid="%s"]' % VID)
    pg.wait_for_timeout(700)

    report["modal"] = pg.evaluate("""() => {
      const q = s => document.querySelector(s);
      const txt = s => { const e = q(s); return e ? e.textContent.replace(/\\s+/g,' ').trim() : null; };
      const top = q('.act-row.top');
      const bot = q('.act-row.bottom');
      const svgs = n => n ? Array.from(n.querySelectorAll('svg')).map(s => s.outerHTML.slice(0,60)) : [];
      return {
        topIcons: svgs(top),
        topText: top ? top.textContent.replace(/\\s+/g,' ').trim() : null,
        copyBtn: !!q('#copyBtn'),
        copyIsSvg: !!(q('#copyBtn') && q('#copyBtn').querySelector('svg')),
        watchSeg: txt('#watchSeg'),
        bmSvg: !!(q('#todoBtn') && q('#todoBtn').querySelector('.bm-svg')),
        starSvg: !!(q('#starBtn') && q('#starBtn').querySelector('.st-svg')),
        starText: q('#starBtn') ? q('#starBtn').textContent.trim() : null,
        setlistText: txt('#setlistBtn'),
        setlistSvg: !!(q('#setlistBtn') && q('#setlistBtn').querySelector('svg')),
        setlistInBottom: !!(q('.act-row.bottom #setlistBtn')),
        sumLabel: txt('.sum-head .sum-label'),
        sumTools: Array.from(document.querySelectorAll('.sum-head .sum-tool')).map(e => e.textContent.trim()),
        emptyTutorial: document.body.innerHTML.indexOf('아직 요약이 없어요') >= 0,
        pickleInRow2: !!q('.act-row.bottom #pickleBtn'),
        emojiIcons: /[\\u{1F300}-\\u{1FAFF}]/u.test((q('.sheet-actions')||{}).textContent || ''),
        panelHidden: (q('#setlistPanel')||{}).hidden,
        heroImg: !!q('#heroThumb img'),
        heroPlayOverlay: !!q('#heroThumb .play, #heroThumb button, #heroThumb svg'),
      };
    }""")
    pg.screenshot(path=SHOT + "v152-detail-clean.png")

    # ── 3. 썸네일 누르면 그 자리에서 유튜브 재생 (커스텀 컨트롤 없이)
    pg.click("#heroThumb")
    pg.wait_for_timeout(1400)
    report["thumb_play"] = pg.evaluate("""() => {
      const f = document.querySelector('#heroThumb iframe');
      return {
        iframe: !!f,
        src: f ? f.getAttribute('src') : null,
        controlBarShown: !!(document.querySelector('.sl-ctrl') && !document.querySelector('#setlistPanel').hidden),
        heroButtons: document.querySelectorAll('#heroThumb button').length,
      };
    }""")
    pg.screenshot(path=SHOT + "v152-thumb-inline.png")

    # ── 4. Setlist 패널
    pg.click("#setlistBtn")
    pg.wait_for_timeout(1800)
    report["setlist"] = pg.evaluate("""() => {
      const q = s => document.querySelector(s);
      const panel = q('#setlistPanel');
      return {
        open: panel ? !panel.hidden : false,
        btnOn: q('#setlistBtn').classList.contains('is-on'),
        ctrlButtons: panel ? panel.querySelectorAll('.sl-ctrl button').length : 0,
        ctrlOrder: panel ? Array.from(panel.querySelectorAll('.sl-ctrl button')).map(b => b.id) : [],
        ctrlSvgs: panel ? Array.from(panel.querySelectorAll('.sl-ctrl button svg')).length : 0,
        rows: panel ? panel.querySelectorAll('.sl-row').length : 0,
        firstThree: panel ? Array.from(panel.querySelectorAll('.sl-meta b')).slice(0,3).map(e => e.textContent) : [],
        rowTimes: panel ? Array.from(panel.querySelectorAll('.sl-t')).slice(0,3).map(e => e.textContent) : [],
        now: (q('#slNow')||{}).textContent,
        sub: (q('#slSub')||{}).textContent,
        seek: !!q('#slSeek'),
        times: [(q('#slCur')||{}).textContent, (q('#slDur')||{}).textContent],
        playerFrame: !!document.querySelector('#heroThumb iframe'),
        note: (q('#slNote') && !q('#slNote').hidden) ? q('#slNote').textContent : null,
        addBtn: (q('#slAddBtn')||{}).textContent,
      };
    }""")
    pg.screenshot(path=SHOT + "v152-setlist-open.png")

    # ── 5. + 구간 추가 폼
    pg.click("#slAddBtn")
    pg.wait_for_timeout(400)
    report["addform"] = pg.evaluate("""() => {
      const q = s => document.querySelector(s);
      const f = q('#slAddForm');
      return {
        visible: f ? !f.hidden : false,
        inputs: ['#slTitle','#slStart','#slEnd'].map(s => !!q(s)),
        nowButtons: ['#slStartNow','#slEndNow'].map(s => (q(s)||{}).textContent),
        startPrefill: (q('#slStart')||{}).value,
        save: (q('#slSaveSeg')||{}).textContent,
      };
    }""")
    pg.screenshot(path=SHOT + "v152-setlist-addform.png")

    # ── 6. 구간 저장/삭제 (로컬 저장 + 드라이브 백업 키)
    pg.fill("#slTitle", "테스트 구간")
    pg.fill("#slStart", "2:00")
    pg.fill("#slEnd", "3:00")
    pg.click("#slSaveSeg")
    pg.wait_for_timeout(600)
    report["saved_seg"] = pg.evaluate("""() => {
      const raw = localStorage.getItem('seg_hAhYNRsoleQ');
      const o = raw ? JSON.parse(raw) : null;
      return {
        key: !!raw,
        count: o ? o.items.length : 0,
        item: o && o.items[0] ? {title:o.items[0].title, start:o.items[0].start, end:o.items[0].end} : null,
        rows: document.querySelectorAll('#setlistPanel .sl-row').length,
        delBtns: document.querySelectorAll('#setlistPanel .sl-row-del').length,
      };
    }""")
    pg.screenshot(path=SHOT + "v152-setlist-saved.png")

    # ── 7. 다시 그려도(미/완 토글) 패널이 살아 있는가
    pg.click('#watchSeg [data-watch="1"]')
    pg.wait_for_timeout(1500)
    report["after_rerender"] = pg.evaluate("""() => {
      const q = s => document.querySelector(s);
      return {
        panelOpen: q('#setlistPanel') ? !q('#setlistPanel').hidden : false,
        rows: document.querySelectorAll('#setlistPanel .sl-row').length,
        btnOn: q('#setlistBtn').classList.contains('is-on'),
      };
    }""")

    # ── 8. Setlist 닫기 → 썸네일 복귀
    pg.click("#setlistBtn")
    pg.wait_for_timeout(700)
    report["closed"] = pg.evaluate("""() => ({
      panelHidden: document.querySelector('#setlistPanel').hidden,
      heroImg: !!document.querySelector('#heroThumb img'),
      heroFrame: !!document.querySelector('#heroThumb iframe'),
    })""")
    pg.screenshot(path=SHOT + "v152-setlist-closed.png")

    # ── 9. 콘솔 오류 / manifest
    report["errors"] = errors
    b.close()

print(json.dumps(report, ensure_ascii=False, indent=1))
