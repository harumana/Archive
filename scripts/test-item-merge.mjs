/**
 * 항목 병합 테스트 — 같은 영상이 여러 문서(커스텀 채널 캐시 · 게스트 인덱스 · 채널 JSON)에
 * 나뉘어 들어와도 게스트·대상 채널 표시가 사라지지 않는지.
 *
 * Run: npm test  (node scripts/test-item-merge.mjs)
 *
 * 재현하던 상황: 드라이브 백업의 커스텀 채널(하나카고 츠바사, yt_UCcswLVd6KGBf5mIdzeO83bA)
 * 캐시가 `1j-Kh4XsdpE`(츠바사 미니라이브)를 guests 없이 먼저 넣고, 이어서
 * data/guests/taiga.json 이 같은 영상을 guests:['ryuichiro','taiga'] 로 넣었지만
 * registerItems 가 `summary` 없는 항목을 통째로 버려 타이가 달력에 뜨지 않았다.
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

const { S } = await import('../src/core/store.js');
const { registerItems, loadGuest } = await import('../src/services/api.js');
const { registerLiveItems } = await import('../src/services/live-cache.js');
const { matchItem } = await import('../src/services/channel-model.js');

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra ? ' — ' + extra : ''));
}

const CUSTOM_ID = 'yt_UCcswLVd6KGBf5mIdzeO83bA';   // 하나카고 츠바사 (연주 님 커스텀 채널)
const VID = '1j-Kh4XsdpE';                          // 2026-12-17 【ミニライブ】 아코 밴드
const TITLE = '【ミニライブ】一夜限りのアコースティックバンド演奏【花籠つばさ 戌亥とこ 伊波ライ 五木左京 山田龍一郎 神永タイガ / にじさんじ】';

/* 커스텀 채널 캐시 항목 — guests 없음 (toCustomItems 모양) */
const customItem = () => ({
  id: VID, ch: CUSTOM_ID, date: '2026-12-17', time: '18:30', title: TITLE,
  duration: '36:56', isCustomCh: true, mengen: false, src: ''
});
/* data/guests/taiga.json 항목 모양 — guests 있음, summary 없음 */
const guestItem = () => ({
  id: VID, ch: 'tsubasa', date: '2026-12-17', time: '18:30',
  pub: '2026-12-15T20:34:31+09:00', title: TITLE, duration: '36:56',
  status: 'raw', src: 'rss', guests: ['ryuichiro', 'taiga']
});

function reset(scope) {
  S.items.clear();
  S.curCh = scope || 'taiga';
  S.fav = ['mana', 'haru', 'taiga', 'sunny', 'kanae'];
  S.chMap = {};
  S.channels = [];
}

/* ── 1. 커스텀 캐시 → 게스트 인덱스 (실제 발생 순서) ───────────── */
reset('taiga');
registerItems([customItem()]);
ok(S.items.get(VID).guests === undefined, '1-1 커스텀 캐시 먼저: guests 없음');
registerItems([guestItem()]);
const m1 = S.items.get(VID);
ok(Array.isArray(m1.guests) && m1.guests.includes('taiga'), '1-2 게스트 인덱스 뒤 guests 유지', JSON.stringify(m1.guests));
ok(Array.isArray(m1.guests) && m1.guests.includes('ryuichiro'), '1-3 ryuichiro 도 유지', JSON.stringify(m1.guests));
ok(matchItem(m1) === true, '1-4 타이가 달력에 표시(matchItem)');
ok(m1.ch === CUSTOM_ID, '1-5 커스텀 채널 표기 유지', m1.ch);
ok(m1.isCustomCh === true, '1-6 isCustomCh 유지');
ok(m1.date === '2026-12-17' && m1.time === '18:30', '1-7 방송 날짜·시각 유지');
ok(m1.duration === '36:56', '1-8 재생시간 유지');

/* '전체' 스코프에서도 내 최애(타이가) 달력에 걸린다 */
S.curCh = 'all';
ok(matchItem(S.items.get(VID)) === true, '1-9 전체 스코프에서도 표시');

/* ── 2. 게스트 인덱스 → 커스텀 캐시 (반대 순서) ───────────────── */
reset('taiga');
registerItems([guestItem()]);
registerItems([customItem()]);
const m2 = S.items.get(VID);
ok(Array.isArray(m2.guests) && m2.guests.includes('taiga'), '2-1 반대 순서에서도 guests 유지', JSON.stringify(m2.guests));
ok(m2.ch === CUSTOM_ID && m2.isCustomCh === true, '2-2 커스텀 채널 표기 유지', m2.ch);
ok(matchItem(m2) === true, '2-3 타이가 달력에 표시');
ok(S.items.size === 1, '2-4 항목은 하나', String(S.items.size));

/* ── 3. 빈 메타는 채우고, 있는 요약은 지키고, 더 새로운 값은 받는다 ── */
reset('taiga');
S.items.set(VID, Object.assign(guestItem(), {summary: '미니라이브 요약', koTitle: '하룻밤 한정 아코 밴드'}));
registerItems([Object.assign(customItem(), {title: TITLE + ' (수정)'})]);
const m3 = S.items.get(VID);
ok(m3.summary === '미니라이브 요약', '3-1 기존 요약 유지', m3.summary);
ok(m3.koTitle === '하룻밤 한정 아코 밴드', '3-2 한국어 제목 유지');
ok(m3.title === TITLE + ' (수정)', '3-3 새 제목은 반영', m3.title);
ok(Array.isArray(m3.guests) && m3.guests.includes('taiga'), '3-4 guests 유지');
ok(m3.duration === '36:56', '3-5 재생시간 유지');

reset('taiga');
const noDur = guestItem();
delete noDur.duration;
registerItems([noDur]);
registerItems([customItem()]);
ok(S.items.get(VID).duration === '36:56', '3-6 비어 있던 재생시간은 채운다');

/* ── 4. targets 는 합집합, 중복 없음 ─────────────────────────── */
reset('taiga');
registerItems([Object.assign(guestItem(), {targets: ['rhyzygy']})]);
registerItems([Object.assign(customItem(), {targets: ['oriens', 'rhyzygy']})]);
const m4 = S.items.get(VID);
ok(Array.isArray(m4.targets) && m4.targets.length === 2 && m4.targets.includes('rhyzygy') && m4.targets.includes('oriens'),
  '4-1 targets 합집합(중복 제거)', JSON.stringify(m4.targets));

/* ── 5. 게스트 인덱스 여러 개가 겹쳐도 중복 없이 쌓인다 ─────────── */
reset('taiga');
registerItems([Object.assign(guestItem(), {guests: ['taiga']})]);
registerItems([Object.assign(guestItem(), {guests: ['taiga', 'ryuichiro']})]);
registerItems([Object.assign(guestItem(), {guests: ['ryuichiro']})]);
const m5 = S.items.get(VID);
ok(JSON.stringify(m5.guests) === JSON.stringify(['taiga', 'ryuichiro']), '5-1 guests 중복 없음', JSON.stringify(m5.guests));

/* ── 6. 생방 캐시는 이미 있는 항목을 덮지 않는다 ──────────────── */
reset('taiga');
registerItems([Object.assign(guestItem(), {summary: '요약'})]);
const added = registerLiveItems([{id: VID, ch: 'tsubasa', date: '2026-12-17', time: '18:30', title: TITLE, liveRecent: true}]);
const m6 = S.items.get(VID);
ok(added === 0, '6-1 이미 있는 항목은 새로 세지 않음', String(added));
ok(Array.isArray(m6.guests) && m6.guests.includes('taiga'), '6-2 생방 캐시가 guests 를 지우지 않음');
ok(m6.summary === '요약', '6-3 생방 캐시가 요약을 지우지 않음');

/* ── 7. 실제 데이터 모양 확인 (data/guests/taiga.json) ─────────── */
try {
  const fs = await import('node:fs');
  const doc = JSON.parse(fs.readFileSync(new URL('../data/guests/taiga.json', import.meta.url), 'utf8'));
  const real = (doc.items || []).find(it => it.id === VID);
  ok(!!real && Array.isArray(real.guests) && real.guests.includes('taiga'), '7-1 data/guests/taiga.json 에 타이가 게스트로 등록됨');
  reset('taiga');
  registerItems([customItem()]);
  registerItems(doc.items);
  const m7 = S.items.get(VID);
  ok(Array.isArray(m7.guests) && m7.guests.includes('taiga'), '7-2 실제 게스트 문서 병합 뒤 타이가 표시');
  ok(matchItem(m7) === true, '7-3 matchItem 통과');
} catch (e) {
  fail.push('7-x 실제 데이터 검증 — ' + e.message);
}

/* ── 결과 ───────────────────────────────────────────────────── */
if (fail.length) {
  console.error(`\n항목 병합 테스트 실패 ${fail.length}건 / 통과 ${pass}건`);
  fail.forEach(f => console.error('  ✗ ' + f));
  process.exit(1);
}
console.log(`항목 병합 테스트 통과 ${pass}건`);
