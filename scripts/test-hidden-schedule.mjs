/**
 * 공용 예정 일정 숨기기 테스트 — isSchedule 일정을 브라우저 로컬 저장(hidden_sched_ids)으로
 * 숨기고 되살리는 흐름을 확인한다. 공용 data/schedules.json(S.schedules)은 건드리지 않고,
 * 드라이브 백업 키 규칙(SYNC_KEY_RE) 밖이라 '내 화면에서만' 숨겨진다.
 *
 * Run: npm test  (node scripts/test-hidden-schedule.mjs)
 */
const stubEl = () => ({
  id: '', value: '', textContent: '', innerHTML: '', style: {}, dataset: {},
  classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
  setAttribute() {}, getAttribute() { return null; }, appendChild() {},
  addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; },
  remove() {}, focus() {}, click() {}
});
globalThis.document = {
  getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
  addEventListener() {}, createElement: () => stubEl(),
  body: stubEl(), documentElement: stubEl(), head: stubEl()
};
globalThis.window = globalThis;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
const LS = new Map();
globalThis.localStorage = {
  getItem: k => (LS.has(k) ? LS.get(k) : null),
  setItem: (k, v) => { LS.set(k, String(v)); },
  removeItem: k => { LS.delete(k); },
  key: i => Array.from(LS.keys())[i] ?? null,
  get length() { return LS.size; }
};
globalThis.fetch = () => Promise.resolve({ ok: false, json: () => Promise.resolve(null), status: 404 });

const { store, isIdbKey } = await import('../src/core/storage.js');
const { S } = await import('../src/core/store.js');
const { SYNC_KEY_RE } = await import('../src/services/drive.js');
const {
  allItems, hiddenSchedIds, hiddenSchedules, hideSched, isSchedHidden, restoreAllScheds, restoreSched
} = await import('../src/services/library.js');

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra ? ` — ${extra}` : ''));
}

const schedA = {
  id: 'sched_20261231_2000_nijigaku24', ch: 'mana', targets: ['mana'],
  date: '2026-12-31', time: '20:00', title: '학원24시 체육제', isSchedule: true
};
const schedB = {
  id: 'sched_20270121_concert_rhyzygy', ch: 'taiga', targets: ['taiga'],
  date: '2027-01-21', time: '19:00', title: '제5회 정기 연주회', isSchedule: true
};

S.curCh = 'all';
S.items = new Map();
S.schedules = [schedA, schedB];

/* ── 1. 기본 상태 ──────────────────────────────────────────── */
ok(hiddenSchedIds().length === 0, '1-1 처음에는 숨긴 일정 없음');
ok(hiddenSchedules().length === 0, '1-2 hiddenSchedules 빈 배열');
ok(allItems().filter(x => x.isSchedule).length === 2, '1-3 숨기기 전 공용 일정 2건 표시');

/* ── 2. 숨기기 ─────────────────────────────────────────────── */
hideSched(schedA.id);
ok(isSchedHidden(schedA.id) === true, '2-1 숨김 표시');
ok(isSchedHidden(schedB.id) === false, '2-2 다른 일정은 그대로');
ok(hiddenSchedIds().join(',') === schedA.id, '2-3 숨긴 id 배열에 저장');
ok(store.getItem('hidden_sched_ids') === JSON.stringify([schedA.id]), '2-4 store(hidden_sched_ids) 로컬 저장');
ok(allItems().some(x => x.id === schedA.id) === false, '2-5 allItems(달력·목록)에서 숨김 일정 제외');
ok(allItems().some(x => x.id === schedB.id) === true, '2-6 안 숨긴 일정은 유지');
ok(S.schedules.length === 2 && S.schedules[0] === schedA, '2-7 공용 S.schedules 는 그대로');
ok(hiddenSchedules().map(x => x.id).join(',') === schedA.id, '2-8 복원 목록에 숨긴 일정만');

hideSched(schedA.id);
ok(hiddenSchedIds().filter(x => x === schedA.id).length === 1, '2-9 같은 일정 두 번 숨겨도 중복 없음');

/* ── 3. 복원 ───────────────────────────────────────────────── */
restoreSched(schedA.id);
ok(isSchedHidden(schedA.id) === false, '3-1 복원 후 숨김 해제');
ok(store.getItem('hidden_sched_ids') === null, '3-2 마지막 복원 시 키 삭제');
ok(allItems().some(x => x.id === schedA.id) === true, '3-3 복원한 일정이 다시 표시');

hideSched(schedA.id);
hideSched(schedB.id);
ok(hiddenSchedules().length === 2, '3-4 두 건 숨김');
restoreAllScheds();
ok(hiddenSchedIds().length === 0, '3-5 모두 복원 후 배열 비움');
ok(allItems().filter(x => x.isSchedule).length === 2, '3-6 모두 복원 후 두 일정 표시');

/* ── 4. 저장 키 성격 ───────────────────────────────────────── */
ok(!SYNC_KEY_RE.test('hidden_sched_ids'), '4-1 드라이브 백업 키 규칙 밖 — 내 화면에서만 숨김');
ok(!isIdbKey('hidden_sched_ids'), '4-2 작은 로컬 키(localStorage)');

/* ── 5. 방어 ───────────────────────────────────────────────── */
store.setItem('hidden_sched_ids', '{not json');
ok(hiddenSchedIds().length === 0, '5-1 깨진 저장값은 빈 배열로 폴백');
store.removeItem('hidden_sched_ids');

hideSched('sched_gone_from_data');
ok(hiddenSchedules().length === 0, '5-2 공용 목록에 없는 id 는 복원 목록에 안 뜸');
restoreAllScheds();

console.log(`✓ hidden schedule: ${pass} passed, ${fail.length} failed`);
if (fail.length) { for (const f of fail) console.error('  ✗ ' + f); process.exit(1); }
