"""v153 — 내가 만든 구간만 있는 방송도 Setlist 배지가 붙는지."""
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
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width":390,"height":844}, is_mobile=True, has_touch=True, color_scheme="dark")
    pg.add_init_script(INIT)
    pg.route("**/googleapis.com/**", lambda r: r.abort())
    pg.goto(URL); pg.wait_for_timeout(3200)
    pick = pg.evaluate("""() => {
      const cards = Array.from(document.querySelectorAll('.ep-card'));
      const c = cards.find(x => !x.querySelector('.tag.setlist'));
      return c ? {id: c.dataset.vid, tags: Array.from(c.querySelectorAll('.tag')).map(t=>t.textContent)} : null;
    }""")
    print('picked', json.dumps(pick, ensure_ascii=False))
    if pick and pick.get('id'):
        pg.evaluate("""id => localStorage.setItem('seg_' + id, JSON.stringify({v:1, updatedAt:new Date().toISOString(), items:[{id:'us_test1', title:'내가 만든 구간', start:60, end:120, updatedAt:new Date().toISOString()}]}))""", pick['id'])
        pg.reload(); pg.wait_for_timeout(3200)
        after = pg.evaluate("""id => {
          const c = document.querySelector('.ep-card[data-vid="' + id + '"]');
          return c ? {tags: Array.from(c.querySelectorAll('.tag')).map(t => t.textContent.trim())} : null;
        }""", pick['id'])
        print('after', json.dumps(after, ensure_ascii=False))
        # 상세에서도
        pg.evaluate("""id => document.querySelector('.ep-card[data-vid="' + id + '"]').click()""", pick['id'])
        pg.wait_for_timeout(800)
        print('detail', json.dumps(pg.evaluate("""() => ({
          tags: Array.from(document.querySelectorAll('.sheet-head .tag')).map(t => t.textContent.trim()),
          setlistBtn: !!document.getElementById('setlistBtn'),
          rows: (() => { document.getElementById('setlistBtn').click(); return 1; })(),
        })"""), ensure_ascii=False))
        pg.wait_for_timeout(900)
        print('panel', json.dumps(pg.evaluate("""() => ({
          open: !document.getElementById('setlistPanel').hidden,
          rows: document.querySelectorAll('.sl-row').length,
          title: (document.querySelector('.sl-row .sl-meta b')||{}).textContent,
        })"""), ensure_ascii=False))
        pg.screenshot(path="/workspace/browser/v153-seg-badge.png")
    b.close()
