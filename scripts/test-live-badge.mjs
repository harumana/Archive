/**
 * 상세 시트·목록 카드의 LIVE/예정 딱지 테스트.
 *
 * 재현: 방송이 실시간 LIVE(홀로덱스 생방)로 떠 있는데도 상세 시트 태그 줄이
 * `[츠바사] [예정] [게임] [VCRSTORY]` 처럼 `예정`을 그대로 보여 줬다
 * (2026-12-26 PM 8:47 【VCR STORY】#7 · PM 9:00 시로세 이스미 ASMR).
 * 규칙:
 *  - isItemLive(it) 이면 상세·목록 카드 모두 `LIVE` 를 먼저 보여 주고 `예정` 은 숨긴다.
 *  - 이미 시작 시각이 지난 당일 방송(또는 시작 시각을 모르는 당일 raw 항목)은 예정이 아니다.
 *  - watched 체크된 방송에는 예정 딱지를 붙이지 않는다.
 *  - 실시간 LIVE 는 예정 → LIVE → 종료(isLive 해제·liveNowIds 제거) 흐름에서 사라진다.
 *  - 썸네일 없는 예고 카드(SVG)도 실시간 LIVE 상태를 넘겨받아 LIVE 로 그린다.
 *
 * Run: npm test  (node scripts/test-live-badge.mjs)
 */
const stubEl = (id) => ({
  id: id || '', value: '', textContent: '', innerHTML: '', hidden: false, style: {}, dataset: {},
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
  body: stubEl(), documentElement: stubEl(), head: stubEl()
};
globalThis.window = globalThis;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = () => {};
const LS = new Map();
globalThis.localStorage = {
  getItem: k => (LS.has(k) ? LS.get(k) : null),
  setItem: (k, v) => { LS.set(k, String(v)); },
  removeItem: k => { LS.delete(k); },
  key: i => Array.from(LS.keys())[i] ?? null,
  get length() { return LS.size; }
};
globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'node-test' }, configurable: true });
globalThis.fetch = () => Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });

const { S } = await import('../src/core/store.js');
const { store } = await import('../src/core/storage.js');
const { TODAY } = await import('../src/core/utils/format.js');
const { setLiveNowIds } = await import('../src/core/live-now.js');
const { isUpcoming } = await import('../src/services/channel-model.js');
const { epCardHtml } = await import('../src/features/list.js');
const { openDetail } = await import('../src/features/detail.js');
const { thumbSrc } = await import('../src/services/library.js');

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra !== undefined ? ' — ' + JSON.stringify(extra) : ''));
}

const pad2 = n => String(n).padStart(2, '0');
const dateOffset = days => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

/* ── isUpcoming — 오늘 시작 시각이 지났으면 예정 아님 ─────────── */
/* TODAY 기준 날짜로 시각을 만든다 — 12/26 고정이면 자정이 지난 다음 날부터 실패한다. */
const [ty, tm, td] = TODAY.split('-').map(Number);
const at = (h, m) => new Date(ty, tm - 1, td, h, m, 0);
const liveItem = { id: 'DuqU1mcdMdI', ch: 'tsubasa', date: TODAY, time: '20:47', title: '【VCR STORY】#7', duration: '' };
const isumiItem = { id: 'nDm2bDjXuGs', ch: 'isumi', date: TODAY, time: '21:00', title: '15万人記念ASMR', duration: '' };
/* 시작 시각이 언제나 이미 지난 오늘 방송(시트·카드가 실제 현재 시각으로 isUpcoming 을 부른다) */
const pastItem = { ...isumiItem, id: 'past_isumi', time: '00:00' };
ok(isUpcoming(liveItem, at(20, 0)) === true, '오늘 20:47 방송 — 20:00엔 예정');
ok(isUpcoming(liveItem, at(20, 47)) === false, '오늘 20:47 방송 — 시작 정각이면 예정 아님');
ok(isUpcoming(isumiItem, at(23, 11)) === false, '오늘 21:00 방송 — 23:11엔 예정 아님');
ok(isUpcoming(isumiItem, at(20, 59)) === true, '오늘 21:00 방송 — 1분 전엔 예정');
ok(isUpcoming({ ...isumiItem, date: dateOffset(1), time: '00:30' }, at(23, 11)) === true, '내일 방송은 예정');
ok(isUpcoming({ ...isumiItem, date: dateOffset(-1) }, at(23, 11)) === false, '어제 방송은 예정 아님');
ok(isUpcoming({ ...isumiItem, duration: '1:02:00' }, at(20, 0)) === false, 'duration 있으면 예정 아님');
ok(isUpcoming({ ...liveItem, time: '' }, at(10, 0)) === false, '오늘 시작 시각 없는 raw 항목은 예정 아님');
ok(isUpcoming({ ...liveItem, time: '', date: dateOffset(1) }, at(10, 0)) === true, '내일 시작 시각 없으면 예정');
ok(isUpcoming({ ...liveItem, isCustom: true }, at(10, 0)) === false, '커스텀 일정은 isUpcoming 대상 아님');

/* ── 상세 시트 태그 줄 ─────────────────────────────────────── */
S.items.set(liveItem.id, liveItem);
S.items.set(isumiItem.id, isumiItem);
S.items.set(pastItem.id, pastItem);
const sheetHtml = it => { openDetail(it); return els.get('sheetBody').innerHTML; };

setLiveNowIds([liveItem.id]);
const liveSheet = sheetHtml(liveItem);
ok(liveSheet.includes('<span class="tag live">LIVE</span>'), '상세 시트: LIVE 면 tag live 표시');
ok(!liveSheet.includes('class="tag up">예정<'), '상세 시트: LIVE 면 예정 딱지 숨김');

setLiveNowIds([]);
const pastSheet = sheetHtml(pastItem);
ok(!pastSheet.includes('class="tag up">예정<'), '상세 시트: 시작 시각 지난 당일 방송에 예정 없음');
ok(!pastSheet.includes('class="tag live">LIVE<'), '상세 시트: 생방 아니면 LIVE 없음');

const futureItem = { id: 'fut_0000001', ch: 'mana', date: dateOffset(1), time: '20:00', title: '내일 방송', duration: '' };
S.items.set(futureItem.id, futureItem);
ok(sheetHtml(futureItem).includes('<span class="tag up">예정</span>'), '상세 시트: 내일 방송은 예정');
store.setItem('watched_' + futureItem.id, '1');
ok(!sheetHtml(futureItem).includes('class="tag up">예정<'), '상세 시트: watched 면 예정 없음');
store.removeItem('watched_' + futureItem.id);

/* 정적 isLive: true 외부 생방(트위캐스 등)도 상세 시트 LIVE */
const extLive = { id: 'tc_1', ch: 'isumi', date: TODAY, time: '21:00', title: '트위캐스 생방', isLive: true, manual: true, manualUrl: 'https://twitcasting.tv/x' };
S.items.set(extLive.id, extLive);
const extSheet = sheetHtml(extLive);
ok(extSheet.includes('<span class="tag live">LIVE</span>') && !extSheet.includes('class="tag up">예정<'), '상세 시트: isLive 외부 생방도 LIVE·예정 숨김');

/* ── LIVE → 종료 흐름 ─────────────────────────────────────── */
setLiveNowIds([pastItem.id]);
ok(sheetHtml(pastItem).includes('<span class="tag live">LIVE</span>'), '흐름 LIVE: liveNowIds 에 들어오면 LIVE');
setLiveNowIds([]);
const ended = sheetHtml(pastItem);
ok(!ended.includes('class="tag live">LIVE<') && !ended.includes('class="tag up">예정<'), '흐름 종료: liveNowIds 에서 빠지면 LIVE·예정 모두 없음');
const endedWithDuration = { ...pastItem, duration: '1:02:00' };
S.items.set(pastItem.id, endedWithDuration);
ok(!sheetHtml(endedWithDuration).includes('class="tag up">예정<'), '흐름 종료: duration 채워지면 예정 없음');

/* ── 목록 카드 ────────────────────────────────────────────── */
setLiveNowIds([liveItem.id]);
const liveCard = epCardHtml(liveItem);
ok(liveCard.includes('<span class="tag live">LIVE</span>') && !liveCard.includes('class="tag up">예정<'), '목록 카드: LIVE 면 LIVE·예정 숨김');
setLiveNowIds([]);
const pastCard = epCardHtml(pastItem);
ok(!pastCard.includes('class="tag up">예정<'), '목록 카드: 시작 지난 당일 방송에 예정 없음');
const futureCard = epCardHtml(futureItem);
ok(futureCard.includes('<span class="tag up">예정</span>'), '목록 카드: 내일 방송은 예정');
store.setItem('watched_' + futureItem.id, '1');
ok(!epCardHtml(futureItem).includes('class="tag up">예정<'), '목록 카드: watched 면 예정 없음');
store.removeItem('watched_' + futureItem.id);

/* ── 예고 카드(SVG) 폴백 라벨 ─────────────────────────────── */
const schedNoThumb = { id: 'sched_live_x', ch: 'isumi', date: TODAY, time: '21:00', kind: 'etc', isCustom: true, isSchedule: true };
const before = decodeURIComponent(thumbSrc(schedNoThumb));
ok(before.includes('예정') && !before.includes('>LIVE<'), '예고 카드: 평소엔 예정 라벨');
setLiveNowIds(['sched_live_x']);
const during = decodeURIComponent(thumbSrc(schedNoThumb));
ok(during.includes('>LIVE<') && !during.includes('예정'), '예고 카드: 실시간 LIVE 면 SVG 라벨 LIVE');
setLiveNowIds([]);
ok(decodeURIComponent(thumbSrc(schedNoThumb)).includes('예정'), '예고 카드: LIVE 끝나면 라벨 원복');
const staticLive = { ...schedNoThumb, id: 'sched_is_live', isLive: true };
ok(decodeURIComponent(thumbSrc(staticLive)).includes('>LIVE<'), '예고 카드: 정적 isLive:true 호환 유지');

if (fail.length) {
  console.error(`live-badge: ${fail.length} failed, ${pass} passed`);
  fail.forEach(f => console.error('  FAIL ' + f));
  process.exit(1);
}
console.log(`live-badge: ${pass} checks passed`);
