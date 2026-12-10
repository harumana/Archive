#!/usr/bin/env python3
"""가계부 코어(ledger-core.js) + 백업 연결 단위 테스트.

검사하는 것
  1) ledger-core.js 문법과 집계·정렬·환율·달력·백업 병합 (scripts/test_ledger.js)
  2) app.js 안의 savePayload 가 ledger·ledgerMeta 를 싣고, bg_ledger 키를 keys 에 중복으로 넣지 않는지
  3) app.js · ledger-core.js · index.html 문법

쓰는 법: python3 scripts/test_ledger.py   (archive-web 디렉터리 기준)
"""
import json
import re
import sys
from pathlib import Path

from quickjs import Context

ROOT = Path(__file__).resolve().parent.parent
APP = ROOT / "app.js"
CORE = ROOT / "ledger-core.js"
CASES = ROOT / "scripts" / "test_ledger.js"
INDEX = ROOT / "index.html"
STYLE = ROOT / "style.css"


def fail(msg):
    print(f"[FAIL] {msg}")
    sys.exit(1)


def syntax_js(src, name):
    ctx = Context()
    ctx.eval("globalThis.__SRC = %s;" % json.dumps(src))
    ctx.eval("globalThis.__OK = true; try { new Function(globalThis.__SRC); } catch (e) { globalThis.__OK = false; globalThis.__ERR = String(e); }")
    if not ctx.eval("globalThis.__OK"):
        fail(f"{name} 문법: {ctx.eval('globalThis.__ERR')}")
    print(f"[syntax] {name} OK ({len(src)} bytes)")


def extract_fn(lines, name):
    heads = (f"  function {name}(", f"  async function {name}(")
    for i, line in enumerate(lines):
        if line.startswith(heads):
            for j in range(i + 1, len(lines)):
                if lines[j].rstrip() == "  }":
                    return "\n".join(lines[i:j + 1])
            fail(f"extract {name}: 닫는 중괄호를 찾지 못함")
    fail(f"extract {name}: 함수를 찾지 못함")


def main():
    core_src = CORE.read_text()
    app_src = APP.read_text()
    css_src = STYLE.read_text()
    syntax_js(core_src, "ledger-core.js")
    syntax_js(app_src, "app.js")

    # ── 1. 코어 테스트 ──────────────────────────────
    ctx = Context()
    ctx.eval(core_src)
    ctx.eval(CASES.read_text())
    log = json.loads(ctx.eval("JSON.stringify(globalThis.__TEST_LOG)"))
    passed = ctx.eval("globalThis.__TEST_PASS")
    failed = json.loads(ctx.eval("JSON.stringify(globalThis.__TEST_FAIL)"))
    for line in log:
        print(line)
    print(f"\n[core] {passed} passed, {len(failed)} failed")
    if failed:
        for f in failed:
            print("   ✗ " + f)
        sys.exit(1)

    # ── 2. savePayload 에 ledger 가 실리는지 ─────────
    lines = app_src.splitlines()
    m = re.search(r"const APP_VERSION = '([^']+)';", app_src)
    app_version = m.group(1) if m else "v0"

    harness = r"""
var __store = {};
var localStorage = {
  get length(){ return Object.keys(__store).length; },
  key: function(i){ return Object.keys(__store)[i]; },
  getItem: function(k){ return Object.prototype.hasOwnProperty.call(__store, k) ? __store[k] : null; },
  setItem: function(k, v){ __store[k] = String(v); },
  removeItem: function(k){ delete __store[k]; }
};
const APP_VERSION = __APP_VERSION__;
const APP_VER = appVerNumOf(APP_VERSION);
const TOKEN_KEY = 'bg_g_session';
const GONE_KEY = 'bg_gone';
const SYNC_KEY_RE = /^(watched_|todo_|star_|memo_|ts_|summary_|custom_ev_|bg_)/;
let clipItems = [], clipGone = {}, customVideos = [];
const LEDGER_KEY = 'bg_ledger', LEDGER_META_KEY = 'bg_ledger_meta';
const ledgerEntries = [
  {id: 'a', date: '2026-12-10', title: '굿즈', amount: 6682, cur: 'JPY', rate: 8.36, kind: 'expense',
   livers: ['mana'], category: '굿즈', place: '니지스토어', shipMonth: '2027-03 상순', arrived: false,
   note: '', orderNo: 'SN1', groupTotal: 0, createdAt: '2026-12-10T00:00:00Z', updatedAt: '2026-12-10T00:00:00Z'}
];
const ledgerMeta = {categories: ['굿즈'], places: ['니지스토어'], livers: {}, gone: {}};
function activePreset(){ return 'jjoo'; }
function customChannels(){ return []; }
function localSummaries(){ return {}; }
function loadTags(){ return {}; }
function goneKeys(){ return new Set(); }
const photoMap = new Map();
var LedgerCore = { backupFields: function(entries, meta){
  return { ledger: entries.slice(), ledgerMeta: {
    version: 1, categories: meta.categories, places: meta.places, livers: meta.livers, gone: meta.gone } };
} };
var LC = LedgerCore;
__CODE__
/* v125 — 사진은 IndexedDB 에 있고 백업에는 다시 합쳐 싣는다 :
   가벼운 localStorage 값(imgRef·imgN) + photoMap 의 사진 → keys 에 imgs 로 */
__store['custom_ev_x1'] = JSON.stringify({id:'x1', isCustom:true, kind:'memo', date:'2026-12-10',
  title:'t', imgs:[], customImg:'', imgRef:1, imgN:2});
photoMap.set('x1', {imgs:['data:img-1','data:img-2']});
var pay = savePayload();
globalThis.__PAY = JSON.stringify(pay);
"""
    harness = harness.replace("__APP_VERSION__", json.dumps(app_version))
    parts = [extract_fn(lines, "appVerNumOf"), extract_fn(lines, "ledgerBackupFields"),
             extract_fn(lines, "backupValueOf"), extract_fn(lines, "savePayload")]
    harness = harness.replace("__CODE__", "\n".join(parts))
    ctx2 = Context()
    ctx2.eval(harness)
    pay = json.loads(ctx2.eval("globalThis.__PAY"))
    assert pay.get("appVer") and pay["appVer"] > 0, "appVer"
    assert isinstance(pay.get("ledger"), list) and len(pay["ledger"]) == 1, "savePayload: ledger 배열"
    assert pay["ledger"][0]["id"] == "a", "savePayload: ledger 내용"
    assert pay["ledgerMeta"]["categories"] == ["굿즈"], "savePayload: ledgerMeta"
    assert LEDGER_KEYS_OK(pay), "savePayload: bg_ledger 를 keys 에 중복으로 넣지 않음"
    cv = json.loads((pay.get("keys") or {})["custom_ev_x1"])
    assert cv["imgs"] == ["data:img-1", "data:img-2"], "savePayload: IndexedDB 사진을 백업에 다시 합침"
    assert cv["customImg"] == "", "savePayload: customImg 중복 사본을 싣지 않음"
    assert "imgRef" not in cv and "imgN" not in cv, "savePayload: 기기 전용 표시(imgRef·imgN)를 백업에 싣지 않음"
    print("[app] savePayload → ledger / ledgerMeta · 스크랩 사진 합치기 OK")

    # ── 2b. mergeLedgerRemote — 드라이브 병합이 기록을 지우지 않는지 ──
    ctx3 = Context()
    ctx3.eval(core_src)
    merge_src = extract_fn(lines, "mergeLedgerRemote")
    merge_harness = r"""
var __store = {};
var localStorage = {
  get length(){ return Object.keys(__store).length; },
  key: function(i){ return Object.keys(__store)[i]; },
  getItem: function(k){ return Object.prototype.hasOwnProperty.call(__store, k) ? __store[k] : null; },
  setItem: function(k, v){ __store[k] = String(v); },
  removeItem: function(k){ delete __store[k]; }
};
var LC = globalThis.LedgerCore;
const LEDGER_KEY = 'bg_ledger', LEDGER_META_KEY = 'bg_ledger_meta';
var ledgerEntries = [];
var ledgerMeta = LC.normMeta(null);
const __merge = __MERGE__;
function __reset(local, meta, store){
  ledgerEntries = LC.normEntries(local || []);
  ledgerMeta = LC.normMeta(meta || null);
  __store = {};
  Object.keys(store || {}).forEach(function(k){ __store[k] = store[k]; });
}
function __saved(){ return JSON.parse(__store[LEDGER_KEY] || 'null'); }
function __ids(){ return ledgerEntries.map(function(e){ return e.id; }).sort().join(','); }
var __pass2 = 0, __fail2 = [];
function ok2(c, n, x){ if (c) __pass2++; else __fail2.push(n + (x ? ' — ' + x : '')); }
var A = {id:'a', date:'2026-12-10', amount:1000, cur:'JPY', rate:9, livers:['mana'], updatedAt:'2026-12-10T01:00:00Z'};
var B = {id:'b', date:'2026-12-09', amount:2000, cur:'JPY', rate:9, livers:['haru'], updatedAt:'2026-12-09T01:00:00Z'};
var A2 = {id:'a', date:'2026-12-10', amount:1500, cur:'JPY', rate:9, livers:['mana'], updatedAt:'2026-12-10T05:00:00Z'};

/* 1) 원격에 ledger 가 없는 옛 백업 — 이 기기 기록 그대로 */
__reset([A, B], {categories:['굿즈']});
ok2(__merge({version:1, keys:{}}) === false, '옛 백업: 변경 없음');
ok2(__ids() === 'a,b', '옛 백업: 기록 유지');

/* 2) 원격 ledger 가 빈 배열 — 지우지 않는다 */
__reset([A, B], {});
ok2(__merge({ledger:[], ledgerMeta:{}}) === false, '빈 원격: 변경 없음');
ok2(__ids() === 'a,b', '빈 원격: 기록 유지');

/* 3) 이 기기가 비었고 원격에 기록 — 받아온다 */
__reset([], {});
ok2(__merge({ledger:[A, B], ledgerMeta:{categories:['굿즈'], deletedLedgerIds:[]}}) === true, '빈 기기: 병합됨');
ok2(__ids() === 'a,b', '빈 기기: 원격 기록 채택');
ok2((__saved() || []).length === 2, '빈 기기: localStorage 저장');

/* 4) 같은 id — 이 기기가 더 새로우면 그대로, 원격이 더 새로우면 원격 */
__reset([A, B], {});
__merge({ledger:[{id:'a', date:'2026-12-10', amount:9999, cur:'JPY', rate:9, updatedAt:'2026-12-09T00:00:00Z'}]});
ok2(ledgerEntries.filter(function(e){return e.id==='a';})[0].amount === 1000, '같은 id: 내 것이 더 새로움 유지');
__merge({ledger:[A2]});
ok2(ledgerEntries.filter(function(e){return e.id==='a';})[0].amount === 1500, '같은 id: 더 새 원격 채택');
ok2(__ids() === 'a,b', '같은 id: 다른 기록은 유지');

/* 5) 묘비(deletedLedgerIds) 로만 삭제 — 지운 것은 다시 안 살아난다 */
__reset([A, B], {gone:{}}, {});
__merge({ledger:[A, B], ledgerMeta:{deletedLedgerIds:['b']}});
ok2(__ids() === 'a', '묘비: 지운 기록 삭제');
__merge({ledger:[A, B], ledgerMeta:{deletedLedgerIds:[]}});
ok2(__ids() === 'a', '묘비: 옛 원격이 되살리지 않음');
ok2(JSON.parse(__store[LEDGER_META_KEY]).deletedLedgerIds.indexOf('b') >= 0, '묘비: 메타에 기록');

/* 6) 메타(카테고리·구매처·라이버) 합집합 */
__reset([], {categories:['굿즈'], places:['니지스토어'], livers:{}}, {});
__merge({ledger:[], ledgerMeta:{categories:['응원'], places:['메루메루'], livers:{'c:x':{name:'X', color:'#fff'}}}});
ok2(ledgerMeta.categories.join(',') === '굿즈,응원', '메타: 카테고리 합집합');
ok2(ledgerMeta.places.join(',') === '니지스토어,메루메루', '메타: 구매처 합집합');
ok2(!!ledgerMeta.livers['c:x'], '메타: 커스텀 라이버');
ok2(__ids() === '', '메타만 있어도 기록은 안 생김');
"""
    merge_harness = merge_harness.replace("__MERGE__", merge_src)
    ctx3.eval(merge_harness)
    p2 = ctx3.eval("globalThis.__pass2")
    f2 = json.loads(ctx3.eval("JSON.stringify(globalThis.__fail2)"))
    print(f"[merge] {p2} passed, {len(f2)} failed")
    if f2:
        for x in f2:
            print("   ✗ " + x)
        sys.exit(1)

    # ── 3. index.html 에 가계부 탭·설정 기어가 있는지 ──
    html = INDEX.read_text()
    for needle in ('data-tab="ledger"', 'id="settingsBtn"', 'id="ledgerPage"', 'ledger-core.js'):
        if needle not in html:
            fail(f"index.html: {needle} 없음")
    if 'data-tab="settings"' in html:
        fail("index.html: 하단 탭에 설정 버튼이 남아 있음")
    print("[html] 가계부 탭 · 설정 기어 · ledger-core.js 로드 OK")

    # ── 4. 『기타』 행이 닫힘('')과 엮이지 않는지 ──
    #   행 펼침 키(openBucket)는 null = 닫힘, '' = 기타 행. 닫을 때 ''를 넣으면 기타가 저절로 열린다.
    if "openBucket: null" not in app_src:
        fail("app.js: openBucket 초기값은 null — ''(기타)와 섮이면 안 된다")
    if "openBucket = ''" in app_src:
        fail("app.js: openBucket 에 '' 를 넣는 곳이 남아 있다 (기타 행이 저절로 열림)")
    if "S.ledger.openBucket !== null" not in app_src:
        fail("app.js: 행 펼침 표시가 null 가드를 거치지 않는다")
    print("[app] 기타 행 닫힘(openBucket=null) OK")

    # ── 5. v114 공통 굿즈 분류하기 배선 ──
    for needle in ('id="lgCommonBtn"', 'id="lgCommonPill"', 'unassignedCommon',
                   'COMMON_KEY', 'data-ccapply', 'commonunit:'):
        if needle not in app_src:
            fail(f"app.js: 공통 굿즈 분류({needle}) 배선 없음")
    if 'COMMON_KEY' not in core_src:
        fail("ledger-core.js: COMMON_KEY 없음")
    print("[app] 공통 굿즈 분류하기(차트 바·달력 알약·분류 시트·입력 시트) OK")

    # ── 6. v115/v125 가계부 달력 '오늘' 버튼 배선 ──
    #   이번 달·해엔 달력 아래 범례에 `● 오늘` 표시, 다른 달·해엔 같은 자리가 `↺ 오늘` 버튼.
    #   누르면 오늘 연·월 + 오늘 날짜 선택. 연·월 라벨은 폭을 고정해 옆 月|年 토글이 움직이지 않는다.
    for piece, label in (
        ('id="lgTodayLegend"', "오늘 자리 범례"),
        ('id="lgTodayBtn"', "오늘 버튼 markup"),
        ("t.id === 'lgTodayBtn'", "오늘 버튼 클릭 처리"),
        ('lg-today-now', "이번 달 `● 오늘` 표시"),
        ('lg-today on', "다른 달 `↺ 오늘` 버튼"),
        ("S.ledger.calMonth = TODAY.slice(0, 7)", "오늘 연·월로 이동"),
        ("S.ledger.day = TODAY", "오늘 날짜 선택"),
    ):
        if piece not in app_src:
            fail(f"app.js: 가계부 달력 오늘({label}) 배선 없음")
    for piece, label in (
        ('.lg-cal-foot', "가계부 달력 범례 줄"),
        ('font-variant-numeric:tabular-nums', "연·월 숫자 폭 고정"),
        ('width:70px', "연·월 라벨 폭 고정"),
    ):
        if piece not in css_src:
            fail(f"style.css: {label}({piece}) 없음")
    print("[app] 가계부 달력 오늘(이번 달 ● / 다른 달 ↺·오늘 연월 이동·오늘 선택) OK")

    # ── 7. v118 플로팅 ＋ 통일 · 방송 달력 '오늘' · 본문 안 ＋ 버튼 제거 ──
    for piece, label in (
        ("$('pageFab')", '방송·스크랩 플로팅 ＋'),
        ('function syncPageFab', '＋ 탭별 표시·숨김'),
        ("$('calTodayLegend')", '방송 달력 오늘 범례'),
        ("$('monthTodayBtn')", '방송 달력 ↺ 오늘 버튼'),
        ('function syncMonthToday', '오늘 자리 갱신'),
        ('function gotoTodayInCalendar', '오늘로 돌아오기'),
        ('function bindChipReorder', '라이버 칩 꾹 눌러 순서'),
        ('data-dict-sort', '가나다 정순·역순 토글'),
        ('시청완료', '잔디 보기 이름(전체·시청완료)'),
    ):
        if piece not in app_src:
            fail(f"app.js: v118({label}) 배선 없음")
    if 'id="pageFab"' not in html or 'id="calTodayLegend"' not in html:
        fail("index.html: v118 플로팅 ＋ 또는 오늘 범례 없음")
    if 'monthTodaySlot' in html or 'id="monthTodaySlot"' in app_src:
        fail("v125: 연월 바의 '오늘' 슬롯(monthTodaySlot)이 남아 있다 — 범례로 옮겨야 한다")
    for gone in ('dlVideoBtn', 'dlAddBtn', 'dlMemoAddBtn', 'memoAddBtn', 'memo-add'):
        if gone in app_src or gone in html:
            fail(f"v118: 본문 안 ＋ 버튼({gone}) 이 남아 있다")
    for piece, label in (
        ('.fab-add', '플로팅 ＋'),
        ('.cal-foot #calTodayLegend[hidden]', '오늘 범례 숨김'),
        ('overflow-x:clip', 'sticky 살리는 clip'),
        ('position:sticky;top:var(--hdr-h', '연월 바 sticky'),
        ('.cc-dict-sort', '가나다 정순·역순 토글'),
    ):
        if piece not in css_src:
            fail(f"style.css: v118 {label}({piece}) 없음")
    print("[app] v118 플로팅 ＋·방송 달력 오늘·칩 순서·가나다 토글·sticky OK")

    # ── 8. v119 보관함 탭 플로팅 ＋ · 스크랩 탭 ●/↺ 오늘 ──
    if "const on = tab === 'inbox'" not in app_src:
        fail("app.js: v119 보관함 탭에서 플로팅 ＋ 켜기 없음")
    if "if (S.tab === 'inbox') openClipSheet(null);" not in app_src:
        fail("app.js: v119 보관함 ＋ → 링크 저장 시트 배선 없음")
    if "clipAddBtn" in app_src:
        fail("app.js: v119 보관함 본문 '링크 저장' 버튼(clipAddBtn) 이 남아 있다")
    if "const on = tab === 'cal' || tab === 'scrap';" not in app_src:
        fail("app.js: v119 스크랩 탭 ●/↺ 오늘 자리 없음")
    print("[app] v119 보관함 플로팅 ＋·링크 저장 버튼 제거·스크랩 오늘 자리 OK")

    # ── 9. v120 바텀시트 바깥 터치/스와이프 닫기 · 오늘 중복 제거 ──
    for piece, label in (
        ("const NO_DRAG =", '스와이프 제외 컨트롤'),
        ('function atSheetTop', '스크롤 맨 위에서만 내려오기'),
        ('const CLOSE_PX = 84;', '아래로 밀어 닫기 기준'),
        ('const FLICK_V = 0.65;', '빠르게 튕겨 닫기'),
        ('function closeFor', '스와이프 닫기 마무리(시트별 close 함수)'),
        ('function watchHeaderSize', '헤더 높이 바뀜 감지'),
        ("legend.innerHTML = atNow", '이번 달 ● ↔ 다른 달 ↺ 전환'),
    ):
        if piece not in app_src:
            fail(f"app.js: v120({label}) 배선 없음")
    for piece, label in (
        ('.grass-head .grass-today{margin-left:auto}', '年 다른 해 ↺ 오늘 자리'),
        ('.lg-cal-foot .lg-today,', '범례 안 ↺ 오늘 버튼 크기'),
        ('.sheet.dragging{transition:none}', '드래그 중 전환 끔'),
    ):
        if piece not in css_src:
            fail(f"style.css: v120 {label}({piece}) 없음")
    # 모든 시트(4개)가 같은 바깥 터치 닫기·스와이프 닫기를 타는지
    for back in ('sheetBack', 'editBack', 'pickBack', 'ymBack'):
        if f"bindBackdropClose({back}," not in app_src:
            fail(f"app.js: v120 {back} 바깥 터치 닫기 배선 없음")
        if f'id="{back}"' not in html:
            fail(f"index.html: v120 {back} 없음")
    print("[app] v120 스크랩 sticky·시트 바깥 터치/스와이프 닫기·오늘 중복 제거 OK")

    print("\nALL TESTS PASSED")


def LEDGER_KEYS_OK(pay):
    keys = pay.get("keys") or {}
    return "bg_ledger" not in keys and "bg_ledger_meta" not in keys


if __name__ == "__main__":
    main()
