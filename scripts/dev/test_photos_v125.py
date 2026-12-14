#!/usr/bin/env python3
"""v125 — 스크랩 사진을 IndexedDB 로 분리 · customImg 중복 제거 · 큰 백업 복원 · 달력 범례 '오늘' 자리.

검사하는 것
  1) 옛 저장본(custom_ev_ 안에 base64 사진)이 앱을 켜는 순간 IndexedDB 로 옮겨지고
     localStorage 에는 글자·메타 + imgRef/imgN 만 남는지 (5MB 한도 탈출)
  2) 같은 사진을 customImg 와 imgs[0] 에 두 번 담지 않는지 (백업 크기 절반)
  3) 사진이 있는 스크랩이 달력 칸·상세 시트에 정상으로 그려지는지, 새로고침 뒤에도 그런지
  4) 4MB 급 사진을 담은 백업 JSON 을 '복원하기'로 넣어도 QuotaExceededError 없이
     localStorage 는 가볍게, 사진은 저장소에 들어가는지
  5) 다른 키(watched_·memo_·summary_·bg_tags·ledger)가 100% 그대로인지
  6) 방송·스크랩 달력과 가계부 달력의 '오늘' 자리가 연월 바가 아니라 아래 범례에 있고,
     이번 달은 `● 오늘`, 다른 달은 `↺ 오늘` 버튼인지 (누르면 이번 달로 복귀)

쓰는 법: scripts/run_pw.sh scripts/test_photos_v125.py
"""
import json
import os
import tempfile

from playwright.sync_api import sync_playwright

URL = os.environ.get("ARCHIVE_URL", "http://127.0.0.1:8811/") + "?preset=jjoo"

# 페이지 스크립트보다 먼저 돈다 — 한 번만 심는다(새로고침 때 다시 심지 않는다)
SEED = r"""
try {
  if (!localStorage.getItem('__v125_seeded')) {
    localStorage.clear();
    localStorage.setItem('bg_drive_on', '1');
    localStorage.setItem('bg_g_session', JSON.stringify({t: 'fake', e: Date.now() + 86400000, s: 0}));
    localStorage.setItem('bg_preset', 'jjoo');
    localStorage.setItem('bg_fav_ch', JSON.stringify(['mana']));
    /* 큰 사진 두 장(노이즈는 잘 압축되지 않아 base64 가 수 MB 가 된다) */
    function noise(w, h) {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const x = c.getContext('2d');
      const d = x.createImageData(w, h);
      for (let i = 0; i < d.data.length; i += 4) {
        d.data[i] = (Math.random() * 255) | 0;
        d.data[i + 1] = (Math.random() * 255) | 0;
        d.data[i + 2] = (Math.random() * 255) | 0;
        d.data[i + 3] = 255;
      }
      x.putImageData(d, 0, 0);
      return c.toDataURL('image/jpeg', 0.9);
    }
    const a = noise(1200, 900), b = noise(900, 1200);
    const today = new Date().toLocaleDateString('sv-SE');   /* YYYY-MM-DD (기기 시간대) */
    /* 옛 저장본: 같은 사진이 customImg 와 imgs[0] 에 두 번 (용량 2배) */
    localStorage.setItem('custom_ev_c1', JSON.stringify({
      id: 'c1', isCustom: true, ch: 'mana', kind: 'memo', date: today, time: '21:00',
      title: 'v125 테스트 스크랩', summary: '사진 두 장', url: '',
      customImg: a, imgs: [a, b], status: 'done'
    }));
    /* 옛 저장본 2: imgs 없이 customImg 만 (아주 옛 스키마) */
    localStorage.setItem('custom_ev_c2', JSON.stringify({
      id: 'c2', isCustom: true, ch: 'taiga', kind: 'memo', date: today, time: '09:30',
      title: 'customImg 만 있는 스크랩', summary: '', url: '',
      customImg: b, status: 'done'
    }));
    /* 지켜져야 하는 다른 기록들 */
    localStorage.setItem('watched_abc', '1');
    localStorage.setItem('todo_def', '1');
    localStorage.setItem('star_ghi', '1');
    localStorage.setItem('memo_abc', '한줄 후기');
    localStorage.setItem('ts_abc', '12:34');
    localStorage.setItem('summary_abc', JSON.stringify({text: '요약 본문', updatedAt: '2026-12-10T00:00:00Z'}));
    localStorage.setItem('bg_tags', JSON.stringify({abc: ['노래']}));
    localStorage.setItem('bg_gone', JSON.stringify({}));
    localStorage.setItem('bg_ledger', JSON.stringify([
      {id: 'l1', date: today, title: '굿즈', amount: 1000, cur: 'JPY', rate: 9, kind: 'expense', livers: ['mana'], category: '굿즈'}
    ]));
    localStorage.setItem('bg_ledger_meta', JSON.stringify({categories: ['굿즈'], places: [], livers: [], gone: {}}));
    localStorage.setItem('__v125_seeded', '1');
  }
} catch (e) { window.__seedErr = String(e); }
"""

JS_STATE = r"""
() => {
  const size = (s) => new Blob([s == null ? '' : s]).size;
  let total = 0;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    total += size(k) + size(localStorage.getItem(k));
  }
  const raw = localStorage.getItem('custom_ev_c1');
  let obj = null; try { obj = JSON.parse(raw); } catch (e) {}
  return {
    total,
    c1Len: size(raw),
    c1: obj ? {imgs: (obj.imgs || []).length, imgRef: obj.imgRef || 0, imgN: obj.imgN || 0,
               hasCustomImg: !!obj.customImg, title: obj.title, date: obj.date} : null,
    keys: {
      watched: localStorage.getItem('watched_abc'),
      todo: localStorage.getItem('todo_def'),
      star: localStorage.getItem('star_ghi'),
      memo: localStorage.getItem('memo_abc'),
      ts: localStorage.getItem('ts_abc'),
      summary: localStorage.getItem('summary_abc'),
      tags: localStorage.getItem('bg_tags'),
      ledger: (localStorage.getItem('bg_ledger') || '').length,
    },
    slotGone: !document.getElementById('monthTodaySlot'),
  };
}
"""

JS_IDB = r"""
() => new Promise(res => {
  let out = {rows: [], error: ''};
  let r;
  try { r = indexedDB.open('archive-photos', 1); } catch (e) { return res({rows: [], error: String(e)}); }
  r.onerror = () => res({rows: [], error: 'open'});
  r.onsuccess = () => {
    const db = r.result;
    if (!db.objectStoreNames.contains('photos')) return res({rows: [], error: 'no-store'});
    const q = db.transaction('photos', 'readonly').objectStore('photos').getAll();
    q.onsuccess = () => {
      out.rows = (q.result || []).map(x => ({
        id: x.id, n: (x.imgs || []).length,
        len: (x.imgs || []).join('').length,
        head: String((x.imgs || [])[0] || '').slice(0, 22),
      }));
      res(out);
    };
    q.onerror = () => res({rows: [], error: 'getAll'});
  };
})
"""


def main():
    errors = []
    out = {}
    tmpdir = tempfile.mkdtemp(prefix="v125-")
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                        has_touch=True, is_mobile=True)
        pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        pg.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
        pg.add_init_script(SEED)
        pg.route("**googleapis.com/**", lambda r: r.abort())
        pg.goto(URL)
        pg.wait_for_timeout(3500)

        out["before"] = pg.evaluate(JS_STATE)
        out["idb1"] = pg.evaluate(JS_IDB)

        # ── 스크랩 탭: 달력 칸 사진 · 상세 시트 사진
        pg.click('.tb-btn[data-tab="scrap"]')
        pg.wait_for_timeout(700)
        out["scrap"] = pg.evaluate(r"""() => {
          const cells = [...document.querySelectorAll('#calGrid .day-cell.has')];
          const imgs = [...document.querySelectorAll('#calGrid img')].map(i => i.getAttribute('src') || '');
          const list = document.getElementById('epList');
          return {
            cellsWithPhoto: cells.filter(c => c.querySelector('img')).length,
            imgCount: imgs.length,
            dataImgs: imgs.filter(s => s.startsWith('data:image')).length,
            grid: !!document.querySelector('#calGrid .cal-photo-grid'),
            listCards: list.querySelectorAll('.dl-memo, .ep-card').length,
          };
        }""")
        # 날짜 칸 → 그날 스크랩 카드 클릭 → 상세 시트 사진
        try:
            pg.click("#calGrid .day-cell.has", timeout=3000)
            pg.wait_for_timeout(500)
            pg.click(".dl-memo", timeout=3000)
            pg.wait_for_timeout(600)
            out["detail"] = pg.evaluate(r"""() => {
              const hero = document.querySelector('.hero-thumb img');
              const gal = [...document.querySelectorAll('.img-gallery img')].map(i => i.getAttribute('src') || '');
              return {open: !!document.querySelector('.sheet.open, #sheetBack.open'),
                      hero: hero ? (hero.getAttribute('src') || '').slice(0, 22) : '',
                      gallery: gal.length};
            }""")
            pg.keyboard.press("Escape")
            pg.wait_for_timeout(300)
        except Exception as e:
            out["detail"] = {"error": str(e)[:160]}

        # ── 새로고침 뒤에도 그대로 (IndexedDB 영속)
        pg.reload()
        pg.wait_for_timeout(3000)
        pg.click('.tb-btn[data-tab="scrap"]')
        pg.wait_for_timeout(700)
        out["afterReload"] = pg.evaluate(r"""() => {
          const imgs = [...document.querySelectorAll('#calGrid img')].map(i => i.getAttribute('src') || '');
          return {dataImgs: imgs.filter(s => s.startsWith('data:image')).length, total: imgs.length};
        }""")
        out["state2"] = pg.evaluate(JS_STATE)

        # ── 4MB 급 사진 백업 복원 (QuotaExceededError 없이)
        payload = pg.evaluate(r"""() => {
          function noise(w, h) {
            const c = document.createElement('canvas'); c.width = w; c.height = h;
            const x = c.getContext('2d'); const d = x.createImageData(w, h);
            for (let i = 0; i < d.data.length; i += 4) {
              d.data[i] = (Math.random() * 255) | 0; d.data[i + 1] = (Math.random() * 255) | 0;
              d.data[i + 2] = (Math.random() * 255) | 0; d.data[i + 3] = 255;
            }
            x.putImageData(d, 0, 0);
            return c.toDataURL('image/jpeg', 0.92);
          }
          const a = noise(1500, 1200), b = noise(1200, 1500);
          const today = new Date().toLocaleDateString('sv-SE');
          /* '복원하기'는 localStorage 키-값 평탄 객체(+summaries)를 받는다 */
          return JSON.stringify({
            'custom_ev_c3': JSON.stringify({id: 'c3', isCustom: true, ch: 'haru', kind: 'memo',
              date: today, time: '18:00', title: '복원한 큰 사진', summary: '4MB 급',
              customImg: a, imgs: [a, b], status: 'done'}),
            'memo_c3': '복원 후에도 남는 메모',
            'summaries': {'abc': {text: '요약 본문', updatedAt: '2026-12-10T00:00:00Z'}},
          });
        }""")
        path = os.path.join(tmpdir, "archive-backup-v125.json")
        with open(path, "w", encoding="utf-8") as f:
            f.write(payload)
        out["payloadMB"] = round(len(payload.encode()) / 1048576, 2)
        pg.click('#settingsBtn')
        pg.wait_for_timeout(700)
        # 설정 → 공유·백업 접이식 열기
        pg.evaluate(r"""() => {
          const d = document.querySelector('details.set-sec[data-sec="backup"]');
          if (d) d.open = true;
        }""")
        pg.wait_for_timeout(300)
        pg.set_input_files("#importFile", path)
        pg.wait_for_timeout(2500)
        out["import"] = pg.evaluate(r"""() => {
          const raw = localStorage.getItem('custom_ev_c3');
          let o = null; try { o = JSON.parse(raw); } catch (e) {}
          return {
            msg: (document.getElementById('backupMsg') || {}).textContent || '',
            len: raw ? raw.length : 0,
            imgs: o ? (o.imgs || []).length : -1,
            imgRef: o ? (o.imgRef || 0) : 0,
            imgN: o ? (o.imgN || 0) : 0,
            memo: localStorage.getItem('memo_c3'),
            summary: !!localStorage.getItem('summary_abc'),
            total: (() => { let t = 0; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); t += k.length + (localStorage.getItem(k) || '').length; } return t; })(),
          };
        }""")
        out["idb3"] = pg.evaluate(JS_IDB)
        pg.click('.tb-btn[data-tab="scrap"]')
        pg.wait_for_timeout(800)
        out["importRender"] = pg.evaluate(r"""() => {
          const imgs = [...document.querySelectorAll('#calGrid img')].map(i => i.getAttribute('src') || '');
          return {dataImgs: imgs.filter(s => s.startsWith('data:image')).length, total: imgs.length};
        }""")

        # ── 달력 범례 '오늘' 자리 (방송 → 스크랩 → 가계부)
        pg.click('.tb-btn[data-tab="cal"]')
        pg.wait_for_timeout(700)
        def legend():
            return pg.evaluate(r"""() => {
              const el = document.getElementById('calTodayLegend');
              const yb = document.querySelector('.month-row');
              return {
                exists: !!el,
                text: el ? el.textContent.trim() : '',
                hasNow: !!(el && el.querySelector('.lg-today-now')),
                hasBtn: !!(el && el.querySelector('#monthTodayBtn')),
                slotInMonthRow: !!(yb && yb.querySelector('#monthTodaySlot')),
                label: (document.getElementById('monthLabel') || {}).textContent || '',
              };
            }""")
        out["calNow"] = legend()
        pg.click("#prevM")
        pg.wait_for_timeout(700)
        out["calPrev"] = legend()
        if out["calPrev"].get("hasBtn"):
            pg.click("#monthTodayBtn")
            pg.wait_for_timeout(700)
        out["calBack"] = legend()
        # 年 보기 — 이번 해는 버튼 없음, 다른 해는 잔디 헤더에 ↺ 오늘
        pg.click("#zoomYear")
        pg.wait_for_timeout(700)
        out["grassNowYear"] = pg.evaluate(r"""() => ({
          btn: !!document.querySelector('.grass-head #grassTodayBtn'),
          head: !!document.querySelector('.grass-head'),
        })""")
        pg.click("#prevM")
        pg.wait_for_timeout(700)
        out["grassPrevYear"] = pg.evaluate(r"""() => {
          const b = document.querySelector('.grass-head #grassTodayBtn');
          return {btn: !!b, label: (document.getElementById('monthLabel') || {}).textContent || ''};
        }""")
        if out["grassPrevYear"].get("btn"):
            pg.click(".grass-head #grassTodayBtn")
            pg.wait_for_timeout(700)
        out["grassBack"] = pg.evaluate(r"""() => ({
          label: (document.getElementById('monthLabel') || {}).textContent || '',
          btn: !!document.querySelector('.grass-head #grassTodayBtn'),
        })""")

        # 가계부 달력
        pg.click('.tb-btn[data-tab="ledger"]')
        pg.wait_for_timeout(900)
        pg.evaluate(r"""() => {
          const b = [...document.querySelectorAll('#ledgerPage [data-lgview]')].find(x => x.dataset.lgview === 'calendar');
          if (b) b.click();
        }""")
        pg.wait_for_timeout(800)
        def lglegend():
            return pg.evaluate(r"""() => {
              const el = document.getElementById('lgTodayLegend');
              return {
                exists: !!el,
                text: el ? el.textContent.trim() : '',
                hasNow: !!(el && el.querySelector('.lg-today-now')),
                hasBtn: !!(el && el.querySelector('#lgTodayBtn')),
                foot: !!document.querySelector('.lg-cal-foot'),
                slot: !!document.getElementById('lgTodaySlot'),
              };
            }""")
        out["lgNow"] = lglegend()
        pg.click("#lgPrevM")
        pg.wait_for_timeout(800)
        out["lgPrev"] = lglegend()
        if out["lgPrev"].get("hasBtn"):
            pg.click("#lgTodayBtn")
            pg.wait_for_timeout(800)
        out["lgBack"] = lglegend()

        pg.screenshot(path="/workspace/browser/v125-cal-foot.png")

        # ══ 시나리오 B — 드라이브 백업(큰 사진 6MB)을 그대로 받아오는 경우 ══
        #   실제 구글 대신 upload/drive 응답을 가로채 '새 기록 + 사진이 빈 기존 스크랩'을 내려보낸다.
        remote = {}
        up = {}

        def make_remote():
            return pg.evaluate(r"""() => {
              function noise(w, h) {
                const c = document.createElement('canvas'); c.width = w; c.height = h;
                const x = c.getContext('2d'); const d = x.createImageData(w, h);
                for (let i = 0; i < d.data.length; i += 4) {
                  d.data[i] = (Math.random() * 255) | 0; d.data[i + 1] = (Math.random() * 255) | 0;
                  d.data[i + 2] = (Math.random() * 255) | 0; d.data[i + 3] = 255;
                }
                x.putImageData(d, 0, 0);
                return c.toDataURL('image/jpeg', 0.9);
              }
              const a = noise(1400, 1100), b = noise(1100, 1400), c = noise(1200, 1200), d = noise(1300, 1000);
              const today = new Date().toLocaleDateString('sv-SE');
              return JSON.stringify({
                version: 1, appVer: 125, updatedAt: new Date().toISOString(), preset: 'jjoo',
                customChannels: [], customVideos: [], tags: {}, clips: {version: 1, items: [], gone: {}},
                ledger: [], ledgerMeta: {categories: [], places: [], livers: {}, gone: {}},
                summaries: {abc: {text: '드라이브 요약', updatedAt: '2026-12-11T00:00:00Z'}},
                keys: {
                  bg_fav_ch: JSON.stringify(['mana']),
                  bg_tags: JSON.stringify({abc: ['노래']}),
                  watched_abc: '1',
                  memo_abc: '드라이브 후기',
                  'custom_ev_r1': JSON.stringify({id: 'r1', isCustom: true, ch: 'mana', kind: 'memo',
                    date: today, time: '20:00', title: '드라이브 새 스크랩', summary: '',
                    customImg: a, imgs: [a, b], status: 'done'}),
                  /* 사진만 빠진 채 이 기기에 이미 있는 스크랩 — 원격 사진으로 되살아나야 한다 */
                  'custom_ev_r2': JSON.stringify({id: 'r2', isCustom: true, ch: 'mana', kind: 'memo',
                    date: today, time: '21:00', title: '사진 되살리기', summary: '',
                    customImg: c, imgs: [c, d], status: 'done'})
                }
              });
            }""")

        def route_drive(route):
            url = route.request.url
            if 'upload/drive/v3/files' in url:
                try:
                    up['body'] = route.request.post_data
                except Exception:
                    up['body'] = ''
                route.fulfill(status=200, content_type='application/json',
                              body=json.dumps({'id': 'f1', 'name': 'archive-backup.json'}))
                return
            if '/drive/v3/files/' in url and 'alt=media' in url:
                route.fulfill(status=200, content_type='application/json', body=remote.get('body', '{}'))
                return
            if '/drive/v3/files?' in url:
                route.fulfill(status=200, content_type='application/json',
                              body=json.dumps({'files': [{'id': 'f1', 'name': 'archive-backup.json',
                                                          'modifiedTime': '2026-12-11T02:10:00Z'}]}))
                return
            route.fulfill(status=200, content_type='application/json', body='{}')

        remote['body'] = make_remote()
        out['remoteMB'] = round(len(remote['body'].encode()) / 1048576, 2)
        b.close()          # 시나리오 B 는 저장소가 섞이지 않게 새 브라우저로
        b = p.chromium.launch()
        pg2 = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                         has_touch=True, is_mobile=True)
        pg2.on("pageerror", lambda e: errors.append("pageerror(B): " + str(e)))
        pg2.on("console", lambda m: errors.append("console(B): " + m.text) if m.type == "error" else None)
        pg2.add_init_script(r"""
try {
  if (!localStorage.getItem('__v125b_seeded')) {
    localStorage.clear();
    localStorage.setItem('bg_drive_on', '1');
    localStorage.setItem('bg_g_session', JSON.stringify({t: 'fake', e: Date.now() + 86400000, s: 0}));
    localStorage.setItem('bg_preset', 'jjoo');
    localStorage.setItem('bg_fav_ch', JSON.stringify(['mana']));
    /* 사진이 비어 있는 스크랩 — 원격 백업의 사진으로 되살아나야 한다 */
    localStorage.setItem('custom_ev_r2', JSON.stringify({id: 'r2', isCustom: true, ch: 'mana',
      kind: 'memo', date: new Date().toLocaleDateString('sv-SE'), time: '21:00',
      title: '사진 되살리기', summary: '', imgs: [], customImg: '', imgRef: 1, imgN: 2}));
    /* 사진이 사라진 스크랩(원격에도 없음) — 빈 사본을 올려 사진을 지우지 않도록 백업에서 빠져야 한다 */
    localStorage.setItem('custom_ev_lost', JSON.stringify({id: 'lost', isCustom: true, ch: 'mana',
      kind: 'memo', date: new Date().toLocaleDateString('sv-SE'), title: '사진 잃음', summary: '',
      imgs: [], customImg: '', imgRef: 1, imgN: 2}));
    localStorage.setItem('__v125b_seeded', '1');
  }
} catch (e) {}
""")
        pg2.route("**googleapis.com/**", route_drive)
        pg2.goto(URL)
        pg2.wait_for_timeout(6000)
        out['drive'] = pg2.evaluate(r"""() => {
          function sz(s){ return new Blob([s == null ? '' : s]).size; }
          let total = 0;
          for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); total += sz(k) + sz(localStorage.getItem(k)); }
          const r = (id) => { try { return JSON.parse(localStorage.getItem('custom_ev_' + id) || 'null'); } catch (e) { return null; } };
          return {
            total,
            r1: r('r1'), r2: r('r2'),
            watched: localStorage.getItem('watched_abc'),
            memo: localStorage.getItem('memo_abc'),
            summary: (localStorage.getItem('summary_abc') || '').length,
            tags: localStorage.getItem('bg_tags'),
            notice: (document.getElementById('driveMsg') || {}).textContent || '',
          };
        }""")
        out['driveIdb'] = pg2.evaluate(JS_IDB)
        pg2.click('.tb-btn[data-tab="scrap"]')
        pg2.wait_for_timeout(900)
        out['driveScrap'] = pg2.evaluate(r"""() => {
          const imgs = [...document.querySelectorAll('#calGrid img')].map(i => i.getAttribute('src') || '');
          return {dataImgs: imgs.filter(s => s.startsWith('data:image')).length, total: imgs.length};
        }""")
        pg2.reload()
        pg2.wait_for_timeout(4000)
        out['driveReload'] = pg2.evaluate(r"""() => {
          function sz(s){ return new Blob([s == null ? '' : s]).size; }
          let total = 0;
          for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); total += sz(k) + sz(localStorage.getItem(k)); }
          return {total};
        }""")
        # 앱이 드라이브로 되올린 백업(사진 다시 합침 · customImg 중복 없음) 확인
        try:
            body = json.loads(up.get('body') or '{}')
            keys = body.get('keys') or {}
            r1 = json.loads(keys.get('custom_ev_r1') or '{}')
            r2 = json.loads(keys.get('custom_ev_r2') or '{}')
            out['upload'] = {
                'keys': len(keys),
                'r1imgs': len(r1.get('imgs') or []),
                'r1custom': r1.get('customImg', 'x'),
                'r1ref': 'imgRef' in r1,
                'r2imgs': len(r2.get('imgs') or []),
                'lost': 'custom_ev_lost' in keys,
                'appVer': body.get('appVer'),
            }
        except Exception as e:
            out['upload'] = {'error': str(e)[:160]}
        pg2.screenshot(path="/workspace/browser/v125-drive-pull.png")
        b.close()

    out["consoleErrors"] = [e for e in errors if 'googleapis' not in e and 'ERR_FAILED' not in e][:8]

    # ── 판정
    fails = []
    def ok(cond, msg):
        if not cond:
            fails.append(msg)

    b0 = out["before"]
    ok(b0["c1"] and b0["c1"]["imgs"] == 0, "옛 스크랩 사진이 localStorage 에 남아 있다(imgs)")
    ok(b0["c1"] and b0["c1"]["imgRef"] == 1 and b0["c1"]["imgN"] == 2, "사진 있음 표시(imgRef·imgN) 없음")
    ok(b0["c1"] and not b0["c1"]["hasCustomImg"], "customImg 중복 사본이 남아 있다")
    ok(b0["c1Len"] < 2000, f"localStorage 스크랩 값이 아직 크다 ({b0['c1Len']}B)")
    ok(b0["total"] < 400000, f"localStorage 전체가 아직 크다 ({b0['total']}B)")
    ids = {r["id"]: r for r in out["idb1"]["rows"]}
    ok(ids.get("c1", {}).get("n") == 2, f"IndexedDB 에 c1 사진 2장 없음 {out['idb1']}")
    ok(ids.get("c2", {}).get("n") == 1, f"customImg 만 있던 스크랩이 사진 저장소로 안 갔다 {out['idb1']}")
    ok(ids.get("c1", {}).get("head", "").startswith("data:image"), "IndexedDB 사진이 data URL 이 아니다")
    k = b0["keys"]
    ok(k["watched"] == "1" and k["todo"] == "1" and k["star"] == "1", "시청·보관·★ 표시가 사라졌다")
    ok(k["memo"] == "한줄 후기" and k["ts"] == "12:34", "메모·타임스탬프가 사라졌다")
    ok(k["summary"] and "요약 본문" in k["summary"], "요약이 사라졌다")
    ok(k["tags"] and "노래" in k["tags"], "태그가 사라졌다")
    ok(k["ledger"] and k["ledger"] > 10, "가계부 기록이 사라졌다")
    ok(b0["slotGone"], "연월 바의 monthTodaySlot 이 아직 있다")
    s = out["scrap"]
    ok(s["dataImgs"] >= 1 and s["cellsWithPhoto"] >= 1, f"달력 칸에 사진이 안 그려졌다 {s}")
    ok((out.get("detail") or {}).get("hero", "").startswith("data:image"), f"상세 시트 사진 없음 {out.get('detail')}")
    r = out["afterReload"]
    ok(r["dataImgs"] >= 1, f"새로고침 뒤 달력 사진이 사라졌다 {r}")
    ok(out["state2"]["total"] < 400000, "새로고침 뒤 localStorage 가 다시 커졌다")
    imp = out["import"]
    ok(imp["imgs"] == 0 and imp["imgRef"] == 1 and imp["imgN"] == 2, f"복원한 스크랩이 가볍지 않다 {imp}")
    ok(imp["len"] < 4000, f"복원한 스크랩 값이 크다 ({imp['len']}B)")
    ok(imp["total"] < 900000, f"복원 뒤 localStorage 전체가 크다 ({imp['total']}B)")
    ok(imp["memo"] == "복원 후에도 남는 메모", "복원 뒤 다른 키가 사라졌다")
    ok(imp["summary"] is True, "복원 뒤 요약이 사라졌다")
    ids3 = {r["id"]: r for r in out["idb3"]["rows"]}
    ok(ids3.get("c3", {}).get("n") == 2, f"복원한 큰 사진 2장이 저장소에 없다 {out['idb3']}")
    ok(out["payloadMB"] >= 3.0, f"시험용 백업이 충분히 크지 않다 ({out['payloadMB']}MB)")
    ok(out["importRender"]["dataImgs"] >= 1, f"복원한 스크랩 사진이 안 그려졌다 {out['importRender']}")

    ok(out["calNow"]["exists"] and out["calNow"]["hasNow"] and not out["calNow"]["hasBtn"],
       f"방송 달력 이번 달 범례가 `● 오늘` 이 아니다 {out['calNow']}")
    ok(not out["calNow"]["slotInMonthRow"], "방송 달력 연월 바에 오늘 슬롯이 남아 있다")
    ok(out["calPrev"]["hasBtn"], f"방송 달력 다른 달에 `↺ 오늘` 이 없다 {out['calPrev']}")
    ok(out["calBack"]["hasNow"] and not out["calBack"]["hasBtn"], f"`↺ 오늘` 로 이번 달 복귀 실패 {out['calBack']}")
    ok(not out["grassNowYear"]["btn"], f"年 이번 해에 불필요한 버튼이 있다 {out['grassNowYear']}")
    ok(out["grassPrevYear"]["btn"], f"年 다른 해에 `↺ 오늘` 이 없다 {out['grassPrevYear']}")
    ok(not out["grassBack"]["btn"], f"年 `↺ 오늘` 복귀 실패 {out['grassBack']}")
    ok(out["lgNow"]["foot"] and out["lgNow"]["hasNow"] and not out["lgNow"]["hasBtn"],
       f"가계부 이번 달 범례가 `● 오늘` 이 아니다 {out['lgNow']}")
    ok(not out["lgNow"]["slot"], "가계부 연월 바에 오늘 슬롯이 남아 있다")
    ok(out["lgPrev"]["hasBtn"], f"가계부 다른 달에 `↺ 오늘` 이 없다 {out['lgPrev']}")
    ok(out["lgBack"]["hasNow"], f"가계부 `↺ 오늘` 복귀 실패 {out['lgBack']}")

    # ── 시나리오 B: 드라이브 백업(큰 사진) 복원
    dr = out["drive"]
    ok(out["remoteMB"] >= 4.0, f"원격 백업이 충분히 크지 않다 ({out['remoteMB']}MB)")
    ok(dr["r1"] and (dr["r1"].get("imgs") or []) == [] and dr["r1"].get("imgRef") == 1 and dr["r1"].get("imgN") == 2,
       f"원격 새 스크랩이 가볍게 들어오지 않았다 {dr.get('r1')}")
    ok(dr["r2"] and dr["r2"].get("imgRef") == 1, f"사진 빈 스크랩이 갱신되지 않았다 {dr.get('r2')}")
    ok(dr["total"] < 1500000, f"드라이브 병합 뒤 localStorage 가 크다 ({dr['total']}B)")
    dids = {r["id"]: r for r in out["driveIdb"]["rows"]}
    ok(dids.get("r1", {}).get("n") == 2, f"원격 스크랩 사진이 저장소로 안 갔다 {out['driveIdb']}")
    ok(dids.get("r2", {}).get("n") == 2, f"빈 스크랩 사진이 되살아나지 않았다 {out['driveIdb']}")
    ok(dr["watched"] == "1" and dr["memo"] == "드라이브 후기", "드라이브 병합에서 기존 기록이 사라졌다")
    ok(dr["tags"] and "노래" in dr["tags"], "드라이브 병합에서 태그가 사라졌다")
    ok(dr["summary"] > 0, "드라이브 병합에서 요약이 사라졌다")
    ok(out["driveScrap"]["dataImgs"] >= 1, f"드라이브에서 온 스크랩 사진이 안 그려졌다 {out['driveScrap']}")
    ok(out["driveReload"]["total"] < 1500000, f"새로고침 뒤 localStorage 가 커졌다 {out['driveReload']}")
    upj = out.get("upload") or {}
    ok(upj.get("r1imgs") == 2, f"되올린 백업에 사진이 다시 합쳐지지 않았다 {upj}")
    ok(upj.get("r1custom") == "", f"되올린 백업에 customImg 중복 사본이 실렸다 {upj}")
    ok(upj.get("r1ref") is False, f"되올린 백업에 기기 전용 imgRef 가 실렸다 {upj}")
    ok(upj.get("r2imgs") == 2, f"되올린 백업에 되살린 사진이 없다 {upj}")
    ok(upj.get("lost") is False, f"사진을 잃은 스크랩의 빈 사본이 백업에 실렸다 {upj}")

    print(json.dumps(out, ensure_ascii=False, indent=1))
    if fails:
        print("\n[FAIL]")
        for f in fails:
            print("  ✗ " + f)
        raise SystemExit(1)
    print("\nv125 사진 저장소 · 중복 제거 · 큰 백업 복원 · 달력 범례 오늘 — ALL PASSED")


if __name__ == "__main__":
    main()
