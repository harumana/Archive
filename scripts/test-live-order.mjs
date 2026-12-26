/**
 * Live Now > Favorites 정렬 순서 테스트.
 *
 * 재현: 즐겨찾기 채널이 여럿 생방 중일 때 sortMineLive 가 즐겨찾기 개인 채널을
 * 전부 0점으로 묶고 시청자 수(views) 내림차순으로만 정렬해, 사용자가 저장해 둔
 * 즐겨찾기 순서(S.fav = bg_fav_ch 배열)를 무시했다.
 * 규칙: 즐겨찾기 개인 → 즐겨찾기 유닛 → 내 채널 → 유닛 순 그룹 안에서,
 *       즐겨찾기 그룹은 저장한 순서가 먼저, 순서가 같거나 없을 때만 시청자 수 내림차순.
 *
 * Run: npm test  (node scripts/test-live-order.mjs)
 */
const stubEl = (id) => ({
  id: id || '', value: '', textContent: '', innerHTML: '', hidden: false, style: {}, dataset: {},
  get childElementCount() { return 0; },
  classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
  setAttribute() {}, getAttribute() { return null; }, appendChild() {},
  addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; },
  remove() {}, focus() {}, click() {}
});
const els = new Map();
globalThis.document = {
  getElementById: id => {
    if (!els.has(id)) els.set(id, stubEl(id));
    return els.get(id);
  },
  querySelector: () => null, querySelectorAll: () => [],
  addEventListener() {}, createElement: () => stubEl(),
  dispatchEvent: () => true,
  body: stubEl(), documentElement: stubEl(), head: stubEl()
};
globalThis.CustomEvent = class CustomEvent {
  constructor(type, opts) { this.type = type; this.detail = opts && opts.detail; }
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
Object.defineProperty(globalThis, 'navigator', {
  value: { mediaSession: null, wakeLock: null, userAgent: 'node-test' }, configurable: true
});
globalThis.fetch = () => Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });

const { S } = await import('../src/core/store.js');
const { liveFavRank, sortMineLive } = await import('../src/features/live.js');

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra ? ' — ' + extra : ''));
}

const map = new Map([
  ['UCisumi', {id: 'isumi'}],
  ['UCryu', {id: 'ryuichiro'}],
  ['UCtaiga', {id: 'taiga'}],
  ['UCreo', {id: 'reo'}],
  ['UCyuno', {id: 'yuno'}],
  ['UCfacs', {id: 'facs', isUnit: true}],
  ['UCkuzuha', {id: 'kuzuha'}],
  ['UCother', {id: 'other'}],
  ['UCotherUnit', {id: 'otherUnit', isUnit: true}],
]);
const live = (id, chId, views, extra) => Object.assign({id, chId, views, status: 'live', title: 't'}, extra || {});
const names = list => list.map(x => (typeof x === 'string' ? x : x.id)).join(',');

/* 1. 즐겨찾기 순서가 시청자 수보다 먼저 */
S.fav = ['isumi', 'ryuichiro', 'taiga', 'reo', 'yuno', 'facs', 'kuzuha'];
const pool = [
  live('kuzuha', 'UCkuzuha', 5200),
  live('yuno', 'UCyuno', 900),
  live('reo', 'UCreo', 2600),
  live('taiga', 'UCtaiga', 120),
  live('isumi', 'UCisumi', 30),
];
const out = sortMineLive(pool, map).map(x => x.id);
ok(names(out) === 'isumi,taiga,reo,yuno,kuzuha', '1-a 즐겨찾기 저장 순서대로 정렬(시청자 수 무시)', names(out));

/* 2. 저장 순서를 바꾸면 결과도 바뀐다 */
S.fav = ['kuzuha', 'isumi', 'reo', 'taiga', 'yuno'];
const out2 = sortMineLive(pool, map).map(x => x.id);
ok(names(out2) === 'kuzuha,isumi,reo,taiga,yuno', '1-b 저장 순서 변경 반영', names(out2));

/* 3. 즐겨찾기 밖 채널은 시청자 수가 많아도 즐겨찾기 뒤, 그 안에서는 시청자 수 내림차순 */
S.fav = ['isumi', 'taiga'];
const mixed = [
  live('otherBig', 'UCother', 99000),
  live('taiga', 'UCtaiga', 100),
  live('otherSmall', 'UCother', 5),
  live('isumi', 'UCisumi', 20),
  live('otherMid', 'UCother', 700),
].map((x, i) => Object.assign(x, {id: x.id}));
const out3 = sortMineLive(mixed, map).map(x => x.id);
ok(names(out3) === 'isumi,taiga,otherBig,otherMid,otherSmall', '2 즐겨찾기 뒤 비즐겨찾기는 시청자 수 내림차순', names(out3));

/* 4. 같은 즐겨찾기 순서(같은 채널의 여러 방송)는 시청자 수 내림차순 */
S.fav = ['isumi', 'taiga'];
const dup = [
  live('isumiA', 'UCisumi', 30),
  live('isumiB', 'UCisumi', 300),
  live('taigaA', 'UCtaiga', 50),
].map(x => Object.assign(x, {id: x.id}));
const out4 = sortMineLive(dup, map).map(x => x.id);
ok(names(out4) === 'isumiB,isumiA,taigaA', '3 같은 채널은 시청자 수 내림차순', names(out4));

/* 5. 유닛 즐겨찾기(facs)는 개인 즐겨찾기 뒤, 그 안에서도 저장 순서 */
S.fav = ['facs', 'isumi', 'taiga'];
const withUnit = [
  live('facs', 'UCfacs', 999999),
  live('isumi', 'UCisumi', 30),
  live('taiga', 'UCtaiga', 120),
];
const out5 = sortMineLive(withUnit, map).map(x => x.id);
ok(names(out5) === 'isumi,taiga,facs', '4 유닛 즐겨찾기는 개인 즐겨찾기 뒤', names(out5));

/* 6. 상시 Station 은 그대로 맨 뒤 */
S.fav = ['isumi', 'taiga'];
const withStation = [
  live('station', 'UCisumi', 50000, {title: 'X Station'}),
  live('taiga', 'UCtaiga', 120),
];
const out6 = sortMineLive(withStation, map).map(x => x.id);
ok(names(out6) === 'taiga,station', '5 상시 Station 은 뒤', names(out6));

/* 7. 그룹 점수는 그대로 (개인 0 · 유닛 1 · 내 채널 2 · 유닛 3 · 내 채널 아님 9) */
S.fav = ['isumi', 'facs'];
ok(liveFavRank(live('a', 'UCisumi', 1), map) === 0, '6-a 개인 즐겨찾기 rank 0');
ok(liveFavRank(live('a', 'UCfacs', 1), map) === 1, '6-b 유닛 즐겨찾기 rank 1');
ok(liveFavRank(live('a', 'UCother', 1), map) === 2, '6-c 내 채널(비즐겨찾기) rank 2');
ok(liveFavRank(live('a', 'UCotherUnit', 1), map) === 3, '6-d 유닛(비즐겨찾기) rank 3');

if (fail.length) {
  console.error('FAIL ' + fail.length + '\n' + fail.map(x => '  - ' + x).join('\n'));
  process.exit(1);
}
console.log('live-order: ' + pass + ' checks passed');
