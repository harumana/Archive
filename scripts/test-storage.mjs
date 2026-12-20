/**
 * 스토리지 파사드 테스트 — 어떤 키가 IndexedDB 로 가는지, localStorage 가 가득 차
 * setItem 이 던져도 앱이 멈추지 않고 세션 메모리로 버티는지 확인한다.
 *
 * Run: npm test  (node scripts/test-storage.mjs)
 */
const LS = new Map();
let full = false;
globalThis.localStorage = {
  getItem: k => (LS.has(k) ? LS.get(k) : null),
  setItem: (k, v) => {
    if (full && !LS.has(k)) { const e = new Error('The quota has been exceeded.'); e.name = 'QuotaExceededError'; throw e; }
    LS.set(k, String(v));
  },
  removeItem: k => { LS.delete(k); },
  key: i => Array.from(LS.keys())[i] ?? null,
  get length() { return LS.size; }
};

const { store, isIdbKey } = await import('../src/core/storage.js');

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra ? ` — ${extra}` : ''));
}

for (const k of ['summary_abc', 'watched_x', 'todo_x', 'star_x', 'memo_x', 'ts_x', 'seg_x', 'custom_ev_x', 'liked_songs_v1', 'ytch_UC123', 'ytlive_mana']) {
  ok(isIdbKey(k), `IndexedDB 대상 키: ${k}`);
}
for (const k of ['bg_preset', 'bg_fav_ch', 'bg_custom_ch', 'bg_tags', 'bg_ledger', 'gone_done', 'lg_view', '']) {
  ok(!isIdbKey(k), `localStorage 에 남는 키: ${k || '(빈 키)'}`);
}

/* IndexedDB 없이(초기화 전)도 예전처럼 localStorage 로 읽고 쓴다 */
store.setItem('bg_preset', 'jjoo');
ok(store.getItem('bg_preset') === 'jjoo', '작은 설정 읽기/쓰기');
store.setItem('watched_a', '1');
ok(store.getItem('watched_a') === '1', '미초기화 상태에선 데이터 키도 localStorage 로');
ok(store.keys().includes('watched_a') && store.keys().includes('bg_preset'), 'keys() 가 두 저장소 키를 함께');
store.removeItem('watched_a');
ok(store.getItem('watched_a') === null, 'removeItem');

/* localStorage 가 가득 차도 setItem 이 던지지 않고 세션 메모리로 기억한다 */
full = true;
let threw = false;
let ret = true;
try { ret = store.setItem('bg_done_only', '1'); } catch (e) { threw = true; }
ok(!threw, 'QuotaExceededError 를 밖으로 던지지 않음');
ok(ret === false, '저장 실패를 false 로 알려줌');
ok(store.getItem('bg_done_only') === '1', '실패한 값은 세션 메모리에서 읽힘');
ok(store.keys().includes('bg_done_only'), 'keys() 에 세션 메모리 키 포함');
store.removeItem('bg_done_only');
ok(store.getItem('bg_done_only') === null, '세션 메모리 값 삭제');

/* 이미 있는 키의 값을 바꾸는 저장(같은 키)도 실패해도 앱이 계속 동작해야 한다 */
store.setItem('bg_preset', 'ogu');
ok(store.getItem('bg_preset') === 'ogu', '가득 찬 상태에서도 기존 키 갱신 값이 읽힘');

console.log(`✓ storage facade: ${pass} passed, ${fail.length} failed`);
if (fail.length) { for (const f of fail) console.error('  ✗ ' + f); process.exit(1); }
