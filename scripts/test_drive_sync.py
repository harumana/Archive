#!/usr/bin/env python3
"""드라이브 동기화 안전장치 단위 테스트 — quickjs 로 app.js 의 실제 함수를 그대로 떼어다 돌린다.

검사하는 것
  1) 모르는 필드(extraField·tags 등)가 normSummaryRec → localSummaries → mergeRemote → savePayload 를 지나도 살아남는지
  2) 요약을 지우면 기록이 깨끗이 사라지는지
  3) drivePullThenPush 가 remote.appVer > 현재 버전이면 올리지 않고(당겨오기만) 그 반대·없음이면 올리는지
  4) 그 뒤 drivePush 도 새 백업을 덮어쓰지 않는지

쓰는 법: python3 scripts/test_drive_sync.py   (archive-web 디렉터리 기준)
"""
import json
import re
import sys
from pathlib import Path

from quickjs import Context

ROOT = Path(__file__).resolve().parent.parent
APP = ROOT / "app.js"
SW = ROOT / "sw.js"


def extract_fn(lines, name):
    heads = (f"  function {name}(", f"  async function {name}(")
    for i, line in enumerate(lines):
        if line.startswith(heads):
            for j in range(i + 1, len(lines)):
                if lines[j].rstrip() == "  }":
                    return "\n".join(lines[i:j + 1])
            raise SystemExit(f"[extract] {name}: 닫는 중괄호를 찾지 못함")
    raise SystemExit(f"[extract] {name}: 함수를 찾지 못함")


def extract_line(lines, needle):
    for line in lines:
        if needle in line:
            return line
    raise SystemExit(f"[extract] {needle!r} 를 찾지 못함")


def syntax_check(ctx, path):
    src = path.read_text()
    ctx.eval("globalThis.__SRC = %s;" % json.dumps(src))
    ctx.eval("globalThis.__SYNTAX_OK = true; try { new Function(globalThis.__SRC); }"
             " catch (e) { globalThis.__SYNTAX_OK = false; globalThis.__SYNTAX_ERR = String(e); }")
    if not ctx.eval("globalThis.__SYNTAX_OK"):
        raise SystemExit(f"[syntax] {path.name}: {ctx.eval('globalThis.__SYNTAX_ERR')}")
    print(f"[syntax] {path.name} OK ({len(src)} bytes)")


def main():
    app_src = APP.read_text()
    lines = app_src.splitlines()

    app_version = None
    m = re.search(r"const APP_VERSION = '([^']+)';", app_src)
    if m:
        app_version = m.group(1)

    parts = []
    parts.append(extract_line(lines, "const SUM_PREFIX = "))
    parts.append(extract_line(lines, "const SUM_KNOWN_KEYS = "))
    for name in ("appVerNumOf", "ledgerBackupFields", "sumExtras", "normSummaryRec", "parseSummaryRaw", "loadSummaries",
                 "setSummary", "clearSummary", "localSummaries", "pickleRequest",
                 "loadGone", "saveGone", "goneKeys",
                 "savePayload", "mergeRemote", "drivePullThenPush", "drivePush"):
        parts.append(extract_fn(lines, name))
    code = "\n\n".join(parts)

    harness = r"""
var __fail = [], __pass = 0, __log = [];
function ok(cond, name, extra){
  if (cond) { __pass++; __log.push('PASS ' + name); }
  else { __fail.push(name + (extra ? ' — ' + extra : '')); __log.push('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}
function eq(a, b, name){ ok(JSON.stringify(a) === JSON.stringify(b), name, 'got ' + JSON.stringify(a) + ' want ' + JSON.stringify(b)); }

/* ── 브라우저 대역 ─────────────────────────────── */
var __store = {};
var localStorage = {
  get length(){ return Object.keys(__store).length; },
  key: function(i){ return Object.keys(__store)[i]; },
  getItem: function(k){ return Object.prototype.hasOwnProperty.call(__store, k) ? __store[k] : null; },
  setItem: function(k, v){ __store[k] = String(v); },
  removeItem: function(k){ delete __store[k]; }
};
function __resetStore(){ __store = {}; }

const APP_VERSION = __APP_VERSION__;
const TOKEN_KEY = 'bg_g_session';
const GONE_KEY = 'bg_gone';
const GONE_DONE_KEY = 'gone_done';
const TAG_KEY = 'bg_tags';
const LEDGER_KEY = 'bg_ledger';
const LEDGER_META_KEY = 'bg_ledger_meta';
const CUSTOM_VID_KEY = 'bg_custom_vid';
const PRESET_KEY = 'bg_preset';
const PRESET_JJOO = 'jjoo';
const PRESET_OGU = 'ogu';
const SYNC_KEY_RE = /^(watched_|todo_|star_|memo_|ts_|summary_|custom_ev_|bg_)/;

const S = { items: new Map(), manifest: null };
var LC = { backupFields: function(){ return {ledger: [], ledgerMeta: {version: 1, categories: [], places: [], livers: {}, deletedLedgerIds: []}}; } };
var ledgerEntries = [], ledgerMeta = {version: 1, categories: [], places: [], livers: {}, gone: {}};
function mergeLedgerRemote(){ return false; }
let clipItems = [], clipGone = {}, customVideos = [];
const syncState = { token: '', exp: 0, fileId: '', scopeIdx: 0, lastSaved: 0, busy: false, err: '', note: '', remoteVer: 0, gis: null };

function loadTags(){ return {}; }
function saveTagMap(){}
function normTagList(a){ return a; }
function mergeClipsPayload(){ return false; }
function customChannels(){ return []; }
function normalizeCustomChannels(){}
function activePreset(){ return PRESET_JJOO; }
function scheduleSync(){}
function ytUrlOf(){ return 'https://www.youtube.com/watch?v=vid1'; }
function fmtTime(t){ return t || ''; }
function fmtDur(d){ return d ? Math.round(d / 60) + '분' : ''; }
function chLabel(){ return '히바치 마나'; }
function itemTitle(it){ return (it && (it.koTitle || it.title)) || ''; }

let __connected = true, __tokenCalls = 0, __uploads = [], __downloads = 0, __remote = null;
function driveConnected(){ return __connected; }
async function ensureToken(){ __tokenCalls++; return 'tok'; }
async function downloadDrive(){ __downloads++; return __remote; }
async function uploadDrive(p){ __uploads.push(p); syncState.lastSaved = Date.now(); }
function __resetDrive(){ __uploads = []; __downloads = 0; __remote = null; __connected = true; __tokenCalls = 0; syncState.err = ''; syncState.note = ''; syncState.remoteVer = 0; }

/* ── app.js 에서 떼어 온 코드 ───────────────────── */
const APP_VER = appVerNumOf(APP_VERSION);
__CODE__

/* ── 테스트 ─────────────────────────────────────── */
(function(){
  /* 1. normSummaryRec 이 모르는 필드를 살린다 */
  var rec = normSummaryRec({text: '  요약 본문  ', updatedAt: '2026-12-10T00:00:00Z', source: 'pickle',
                            title: '원제목', koTitle: '한글 제목', extraField: 123, tags: ['a', 'b'], rating: 0});
  eq(rec.text, '요약 본문', 'norm: text 정규화');
  eq(rec.updatedAt, '2026-12-10T00:00:00Z', 'norm: updatedAt');
  eq(rec.source, 'pickle', 'norm: source');
  eq(rec.title, '원제목', 'norm: title');
  eq(rec.koTitle, '한글 제목', 'norm: koTitle');
  eq(rec.extraField, 123, 'norm: 모르는 숫자 필드 보존');
  eq(rec.tags, ['a', 'b'], 'norm: 모르는 배열 필드 보존');
  ok('rating' in rec && rec.rating === 0, 'norm: 0 값도 보존');
  ok(normSummaryRec({text: '', koTitle: ''}) === null, 'norm: 빈 기록은 null');

  /* 2. localStorage 에서 다시 읽어도(localSummaries 경유) 살아 있다 */
  __resetStore();
  localStorage.setItem('summary_vidA', JSON.stringify({text: 'A 요약', updatedAt: '2026-12-09T00:00:00Z', source: 'paste',
                                                      extraField: 123, tags: ['a'], ch: 'mana', date: '2026-12-09'}));
  loadSummaries();
  var ls = localSummaries();
  eq(ls.vidA.extraField, 123, 'localSummaries: 모르는 필드 보존');
  eq(ls.vidA.tags, ['a'], 'localSummaries: 배열 필드 보존');
  eq(ls.vidA.text, 'A 요약', 'localSummaries: text');
  eq(ls.vidA.ch, 'mana', 'localSummaries: ch (S.items 에 없어도 기록값 유지)');

  /* 3. savePayload 에 appVer 가 실린다 */
  var pay = savePayload();
  eq(pay.appVer, APP_VER, 'savePayload: appVer=현재 버전');
  eq(pay.version, 1, 'savePayload: 스키마 version 은 그대로 1');
  eq(pay.summaries.vidA.extraField, 123, 'savePayload: 모르는 필드 보존');
  eq(pay.summaries.vidA.tags, ['a'], 'savePayload: 배열 필드 보존');

  /* 4. mergeRemote — 원격이 더 새로우면 원격 + 로컬의 모르는 필드까지 합친다 */
  __resetStore();
  localStorage.setItem('summary_vidA', JSON.stringify({text: '옛 요약', updatedAt: '2026-12-08T00:00:00Z', source: 'paste',
                                                      localOnlyField: 'keep-me', extraField: 1}));
  loadSummaries();
  mergeRemote({summaries: {vidA: {text: '새 요약', updatedAt: '2026-12-10T00:00:00Z', source: 'pickle',
                                  extraField: 123, tags: ['a'], remoteOnlyField: true}}});
  var stored = JSON.parse(localStorage.getItem('summary_vidA'));
  eq(stored.text, '새 요약', 'mergeRemote: 새 원격 본문 채택');
  eq(stored.extraField, 123, 'mergeRemote: 원격의 모르는 필드 보존');
  eq(stored.tags, ['a'], 'mergeRemote: 원격 배열 필드 보존');
  eq(stored.localOnlyField, 'keep-me', 'mergeRemote: 로컬에만 있던 모르는 필드도 유지');
  eq(stored.remoteOnlyField, true, 'mergeRemote: 원격에만 있던 필드도 유지');
  eq(localSummaries().vidA.extraField, 123, 'mergeRemote 뒤 localSummaries 도 보존');

  /* 5. 원격이 더 오래됐어도 원격에만 있는 모르는 필드는 빈자리만 채운다 */
  __resetStore();
  localStorage.setItem('summary_vidB', JSON.stringify({text: '내 최신', updatedAt: '2026-12-10T00:00:00Z', source: 'paste', koTitle: '내 제목'}));
  loadSummaries();
  mergeRemote({summaries: {vidB: {text: '옛 본문', updatedAt: '2026-12-01T00:00:00Z', source: 'paste', rating: 5, koTitle: ''}}});
  var storedB = JSON.parse(localStorage.getItem('summary_vidB'));
  eq(storedB.text, '내 최신', 'mergeRemote(옛 원격): 내 본문 유지');
  eq(storedB.koTitle, '내 제목', 'mergeRemote(옛 원격): koTitle 지우지 않음');
  eq(storedB.rating, 5, 'mergeRemote(옛 원격): 원격에만 있던 필드 채움');

  /* 6. 요약을 지우면 기록이 깨끗이 사라진다 */
  __resetStore();
  localStorage.setItem('summary_vidC', JSON.stringify({text: '지울 요약', updatedAt: '2026-12-10T00:00:00Z', source: 'paste', extraField: 9}));
  loadSummaries();
  clearSummary('vidC');
  ok(localStorage.getItem('summary_vidC') === null, 'clearSummary: 저장 키 삭제');
  ok(!('vidC' in savePayload().summaries), 'clearSummary: savePayload 에서도 사라짐');

  /* 7. 모르는 필드가 붙은 기록도 지우면 사라진다 */
  __resetStore();
  localStorage.setItem('summary_vidD', JSON.stringify({text: 'x', koTitle: '', extraField: 1}));
  loadSummaries();
  ok(sumMap.vidD && sumMap.vidD.extraField === 1, 'load: koTitle 없이 모르는 필드만 있어도 기록 유지');
  clearSummary('vidD');
  eq(Object.keys(savePayload().summaries).length, 0, 'clearSummary: 남은 기록 없음');

  /* 8. setSummary 는 기존 모르는 필드를 잃지 않는다 */
  __resetStore();
  localStorage.setItem('summary_vidE', JSON.stringify({text: '처음', updatedAt: '2026-12-01T00:00:00Z', source: 'paste', extraField: 7, koTitle: '제목'}));
  loadSummaries();
  setSummary('vidE', '다시 쓴 요약', 'paste');
  var storedE = JSON.parse(localStorage.getItem('summary_vidE'));
  eq(storedE.text, '다시 쓴 요약', 'setSummary: 본문 갱신');
  eq(storedE.extraField, 7, 'setSummary: 모르는 필드 유지');
  eq(storedE.koTitle, '제목', 'setSummary: koTitle 유지');
})();

/* ── 10. 피클 요청 문구 ─────────────────────────── */
(function(){
  var req = pickleRequest({id: 'vid1', date: '2026-12-09', time: '21:00', duration: 5400, title: '원제목', koTitle: '한글 제목'});
  ok(req.indexOf('summaries["vid1"]') >= 0, 'pickleRequest: summaries[id] 지정', req);
  ok(/koTitle/.test(req), 'pickleRequest: koTitle 언급');
  ok(/\btext\b/.test(req), 'pickleRequest: text 언급');
  ok(req.indexOf("'│ '") >= 0, 'pickleRequest: 어록 │ 표기 안내');
  ok(req.indexOf('updatedAt') >= 0, 'pickleRequest: updatedAt 언급');
  ok(req.indexOf('붙여넣기') < 0, 'pickleRequest: 붙여넣기 안내 제거');
  ok(req.indexOf('archive-backup.json') >= 0, 'pickleRequest: 드라이브 파일 명시');
})();

/* ── 9. 버전 가드 (비동기) ───────────────────────── */
globalThis.__asyncDone = false;
globalThis.__runGuard = async function(){
  __resetStore();
  /* 9-1. 원격이 더 새 버전 → 올리지 않음 */
  __resetDrive();
  __remote = {appVer: APP_VER + 1, summaries: {vidG: {text: 'v101 요약', updatedAt: '2026-12-10T00:00:00Z', source: 'pickle', futureField: 'x'}}};
  await drivePullThenPush(false);
  eq(__uploads.length, 0, 'guard: 더 새 원격 → 업로드 안 함');
  eq(__downloads, 1, 'guard: 더 새 원격 → 받아오기는 함');
  eq(localSummaries().vidG.text, 'v101 요약', 'guard: 더 새 원격 → 내용은 합침');
  eq(localSummaries().vidG.futureField, 'x', 'guard: 더 새 원격 → 새 필드도 합침');
  ok(/더 새 버전/.test(syncState.note), 'guard: pull-only 안내 문구', syncState.note);
  eq(syncState.remoteVer, APP_VER + 1, 'guard: remoteVer 기록');

  /* 9-2. 그 상태에서 drivePush 도 막힘 */
  await drivePush();
  eq(__uploads.length, 0, 'guard: pull-only 뒤 drivePush 도 업로드 안 함');

  /* 9-3. 같은 버전 → 올림 */
  __resetStore(); __resetDrive();
  __remote = {appVer: APP_VER, summaries: {}};
  await drivePullThenPush(false);
  eq(__uploads.length, 1, 'guard: 같은 버전 → 업로드 함');
  eq(__uploads[0].appVer, APP_VER, 'guard: 올린 payload 에 현재 appVer');
  eq(syncState.note, '', 'guard: 같은 버전이면 안내 없음');

  /* 9-4. appVer 없음(옛 백업) → 올림 */
  __resetStore(); __resetDrive();
  __remote = {version: 1, summaries: {}};
  await drivePullThenPush(false);
  eq(__uploads.length, 1, 'guard: appVer 없음 → 업로드 함');

  /* 9-5. 문자열 버전 'v101' 도 더 새 버전으로 읽음 */
  __resetStore(); __resetDrive();
  __remote = {appVer: 'v' + (APP_VER + 1), summaries: {}};
  await drivePullThenPush(false);
  eq(__uploads.length, 0, 'guard: 문자열 버전도 더 새 버전으로 읽음');

  /* 9-6. 드라이브에 파일 없음(null) → 올림 */
  __resetStore(); __resetDrive();
  __remote = null;
  await drivePullThenPush(false);
  eq(__uploads.length, 1, 'guard: 원격 없음 → 업로드 함');

  /* 9-7. 예전 버전 백업(99) → 올림 */
  __resetStore(); __resetDrive();
  __remote = {appVer: Math.max(0, APP_VER - 1), summaries: {}};
  await drivePullThenPush(false);
  eq(__uploads.length, 1, 'guard: 예전 버전 → 업로드 함');

  globalThis.__asyncDone = true;
};
__runGuard();
"""

    harness = harness.replace("__APP_VERSION__", json.dumps(app_version)).replace("__CODE__", code)

    ctx = Context()
    syntax_check(ctx, APP)
    syntax_check(ctx, SW)

    ctx.eval(harness)
    guard = 0
    while ctx.execute_pending_job():
        guard += 1
        if guard > 10000:
            raise SystemExit("[run] pending job 이 끝나지 않음")
    done = ctx.eval("globalThis.__asyncDone")
    log = ctx.eval("JSON.stringify(__log)")
    fails = ctx.eval("JSON.stringify(__fail)")
    passes = ctx.eval("globalThis.__pass")
    log = json.loads(log) if isinstance(log, str) else log
    fails = json.loads(fails) if isinstance(fails, str) else fails
    for line in log:
        print("  " + line)
    print(f"[result] {passes} passed, {len(fails)} failed (async done: {done})")
    if fails or not done:
        print("[fail]", *fails, sep="\n  ")
        return 1
    # 버전 상수 확인
    sw = SW.read_text()
    m = re.search(r"const VERSION = '([^']+)';", sw)
    sw_ver = m.group(1) if m else None
    print(f"[version] app.js APP_VERSION={app_version} sw.js VERSION={sw_ver}")
    if not app_version or sw_ver != "archive-" + app_version:
        print(f"[fail] 버전 상수가 서로 맞지 않음 (app {app_version} / sw {sw_ver})")
        return 1
    print("[ok] 모든 테스트 통과")
    return 0


if __name__ == "__main__":
    sys.exit(main())
