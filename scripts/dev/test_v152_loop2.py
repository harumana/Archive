"""v152 구간 반복 동작 검증 (2) — 가짜 유튜브 플레이어로 구간 끝 처리만 또렷하게 확인.

  A. 반복 꺼짐 · 첫 곡 끝(s=120,e=324) → 다음 곡(492)으로 넘어간다
  B. 한 곡 반복 · 둘째 곡 끝(676) → 그 곡 시작(492)으로 되감는다
  C. 전체 반복 · 마지막 곡이 끝(영상 ENDED) → 첫 곡으로 돌아간다
  D. 반복 꺼짐 · 마지막 곡 끝(3450) → 그 자리에서 멈춘다
  E. -10초/+10초 · 구간 밖으로는 나가지 않는다
"""
import json, os
from playwright.sync_api import sync_playwright

URL = os.environ.get("ARCHIVE_URL", "http://127.0.0.1:8811/") + "?preset=jjoo"
VID = "hAhYNRsoleQ"

STUB = """
window.__yt = {log: [], player: null};
window.YT = { Player: function(id, cfg){
  const self = this;
  this.cfg = cfg; this.t = (cfg.playerVars && cfg.playerVars.start) || 0; this.state = -1;
  window.__yt.log.push({ev:'create', videoId:cfg.videoId, start:cfg.playerVars.start});
  window.__yt.player = this;
  setTimeout(function(){ cfg.events.onReady({target:self}); }, 20);
}};
window.YT.Player.prototype.seekTo = function(t){ this.t = t; window.__yt.log.push({ev:'seek', t:t}); };
window.YT.Player.prototype.playVideo = function(){ this.state = 1; window.__yt.log.push({ev:'play', t:this.t}); this.cfg.events.onStateChange({data:1, target:this}); };
window.YT.Player.prototype.pauseVideo = function(){ this.state = 2; window.__yt.log.push({ev:'pause', t:this.t}); this.cfg.events.onStateChange({data:2, target:this}); };
window.YT.Player.prototype.stopVideo = function(){ window.__yt.log.push({ev:'stop'}); };
window.YT.Player.prototype.destroy = function(){ window.__yt.log.push({ev:'destroy'}); };
window.YT.Player.prototype.getCurrentTime = function(){ return this.t; };
window.YT.Player.prototype.getDuration = function(){ return 3600; };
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
    pg = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, color_scheme="dark")
    pg.add_init_script(STUB)
    pg.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    pg.route("**/googleapis.com/**", lambda r: r.abort())
    pg.goto(URL)
    pg.wait_for_timeout(2600)
    pg.click("#toggleSearchBtn"); pg.wait_for_timeout(300)
    pg.fill("#searchInput", "阿吽のビーツ"); pg.wait_for_timeout(1000)
    pg.click('.ep-card[data-vid="%s"]' % VID); pg.wait_for_timeout(500)
    pg.click("#setlistBtn"); pg.wait_for_timeout(700)

    def pick(i):
        pg.evaluate("i => document.querySelectorAll('#setlistPanel .sl-row-main')[i].click()", i)
        pg.wait_for_timeout(350)

    def repeat_to(mode):
        for _ in range(4):
            t = pg.evaluate("document.getElementById('slRepeat').title")
            if t == {'off': '반복: 꺼짐', 'all': '반복: 전체', 'one': '반복: 한 구간'}[mode]:
                return
            pg.click("#slRepeat"); pg.wait_for_timeout(140)

    def clear(): pg.evaluate("window.__yt.log.length = 0")
    def log(): return pg.evaluate("window.__yt.log.slice()")
    def set_t(t):
        pg.evaluate("t => { window.__yt.player.t = t; }", t)
        pg.wait_for_timeout(420)
    def on_idx():
        return pg.evaluate("Array.from(document.querySelectorAll('#setlistPanel .sl-row')).findIndex(r => r.classList.contains('on'))")

    # A. 반복 꺼짐 · 첫 곡 끝 → 다음 곡
    repeat_to('off'); pick(0); clear()
    set_t(324.2)
    report["A_next_at_end"] = {"idx": on_idx(), "log": log()}

    # B. 한 곡 반복 · 둘째 곡 끝 → 되감기
    repeat_to('one'); pick(1); clear()
    set_t(676.2)
    report["B_loop_one"] = {"idx": on_idx(), "log": log(), "t": pg.evaluate("window.__yt.player.t")}

    # C. 전체 반복 · 마지막 곡 ENDED → 첫 곡
    repeat_to('all'); pick(6); clear()
    pg.evaluate("window.__yt.player.t = 3451; window.__yt.player.cfg.events.onStateChange({data:0,target:window.__yt.player})")
    pg.wait_for_timeout(400)
    report["C_wrap_all"] = {"idx": on_idx(), "log": log()}

    # D. 반복 꺼짐 · 마지막 곡 끝(3450)에서 멈춤
    repeat_to('off'); pick(6); clear()
    set_t(3450.2)
    report["D_stop_off"] = {"idx": on_idx(), "log": log(), "t": pg.evaluate("window.__yt.player.t")}

    # E. ±10초 — 구간 시작(3247) 아래로는 안 내려감
    pick(6); clear()
    set_t(3250)
    pg.click("#slBack10"); pg.wait_for_timeout(250)
    pg.evaluate("window.__yt.player.t = 3445;")
    pg.click("#slFwd10"); pg.wait_for_timeout(250)
    report["E_nudge"] = log()

    # F. 구간 추가 → 목록에 붙고 지우기 두 번 확인
    pg.click("#slAddBtn"); pg.wait_for_timeout(300)
    pg.fill("#slTitle", "테스트 구간")
    pg.fill("#slStart", "50:00"); pg.fill("#slEnd", "51:00")
    pg.click("#slSaveSeg"); pg.wait_for_timeout(500)
    report["F_saved"] = pg.evaluate("""() => ({
      rows: document.querySelectorAll('#setlistPanel .sl-row').length,
      saved: JSON.parse(localStorage.getItem('seg_hAhYNRsoleQ')).items.map(x => ({t:x.title,s:x.start,e:x.end})),
      idx: Array.from(document.querySelectorAll('#setlistPanel .sl-row')).findIndex(r => r.classList.contains('on')),
    })""")

    report["errors"] = errors
    b.close()

print(json.dumps(report, ensure_ascii=False, indent=1))
