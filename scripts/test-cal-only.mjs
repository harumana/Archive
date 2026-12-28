/**
 * calOnly 스크랩 테스트 — 캘린더 calEmoji 배지로만 보이고 목록·검색·개수에서는 숨김.
 *
 * `calOnly: true` 가 달린 커스텀 스크랩(예: 니치아사 가위바위보 ✌️)은
 *  - 캘린더 칸 왼쪽 아래 calEmoji 배지에는 잡히고,
 *  - 스크랩 목록(renderMemoList)·그날 스크랩(renderDayLives)·검색 결과·총 건수·잔디 카운트에서는 빠진다.
 * `calOnly` 가 없는 일반 스크랩·한줄 후기는 그대로다.
 *
 * Run: npm test  (node scripts/test-cal-only.mjs)
 */
const stubEl = (id) => ({
  id: id || '', value: '', textContent: '', innerHTML: '', hidden: false, style: {}, dataset: {},
  classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
  setAttribute() {}, getAttribute() { return null; }, appendChild() {},
  addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; },
  remove() {}, focus() {}, click() {}
});

const EL = {};
const elOf = (id) => (EL[id] = EL[id] || stubEl(id));
globalThis.document = {
  getElementById: id => (id in EL ? EL[id] : null),
  querySelector: () => null, querySelectorAll: () => [],
  addEventListener() {}, createElement: () => stubEl(),
  body: stubEl(), documentElement: stubEl(), head: stubEl()
};
globalThis.window = globalThis;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'node-test' }, configurable: true });
const LS = new Map();
globalThis.localStorage = {
  getItem: k => (LS.has(k) ? LS.get(k) : null),
  setItem: (k, v) => { LS.set(k, String(v)); },
  removeItem: k => { LS.delete(k); },
  key: i => Array.from(LS.keys())[i] ?? null,
  get length() { return LS.size; }
};

/* dom.js 는 import 시점에 getElementById 로 요소를 캐시한다 — 필요한 것만 미리 만들어 둔다. */
['calGrid', 'monthLabel', 'dayLives', 'epList', 'listTitle', 'listCount'].forEach(elOf);

const { S } = await import('../src/core/store.js');
const { store } = await import('../src/core/storage.js');
const { memoEntriesViewed } = await import('../src/features/scrap.js');
const { renderCalendar } = await import('../src/features/calendar.js');
const { renderMemoList } = await import('../src/features/list.js');
const { getFiltered } = await import('../src/features/filters.js');

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra !== undefined ? ' — ' + JSON.stringify(extra) : ''));
}

/* ── 픽스처 ─────────────────────────────────────── */
const mana = { id: 'mana', name: '히바치 마나', alias: '마나', color: '#F5B841' };
S.channels = [mana];
S.chMap = { mana };
S.curCh = 'all';
S.tab = 'scrap';
S.zoom = 'month';
S.curMonth = '2026-12';
S.query = '';
S.curHash = '';
S.tagPick = '';
S.curFilter = 'all';
S.curCat = 'all';
S.fTodo = false;
S.fStar = false;
S.doneOnly = false;
S.showShorts = true;
S.selectedDay = '';
S.schedules = [];

/* 일반 방송 + 한줄 후기(memo_) */
S.items.set('vidReg1', { id: 'vidReg1', ch: 'mana', date: '2026-12-10', time: '12:00', title: '일반 방송', duration: '1:00:00' });
store.setItem('memo_vidReg1', '한줄 후기 메모');

/* 커스텀 스크랩 — 일반(calOnly 없음) */
const REG_ID = 'custom_ev_mana_scrap_reg';
store.setItem(REG_ID, JSON.stringify({
  id: REG_ID, isCustom: true, kind: 'memo', ch: 'mana', date: '2026-12-11', time: '09:00',
  title: '일반 스크랩', summary: '일반 스크랩 메모', updatedAt: '2026-12-11T00:00:00Z'
}));

/* 커스텀 스크랩 — calOnly: false + calEmoji (일반 항목과 똑같이 목록·캘린더 배지 모두) */
const EMOJI_REG_ID = 'custom_ev_mana_emoji_reg';
store.setItem(EMOJI_REG_ID, JSON.stringify({
  id: EMOJI_REG_ID, isCustom: true, kind: 'memo', ch: 'mana', date: '2026-12-12', time: '10:00',
  title: '이모지 스크랩', summary: '이모지 메모', calEmoji: '🎲', calOnly: false, updatedAt: '2026-12-12T00:00:00Z'
}));

/* 커스텀 스크랩 — calOnly: true (캘린더 ✌️ 배지로만) */
const CAL_ID = 'custom_ev_mana_nichiasa_janken_20261227';
store.setItem(CAL_ID, JSON.stringify({
  id: CAL_ID, isCustom: true, kind: 'memo', ch: 'mana', date: '2026-12-27', time: '06:00',
  title: '니치아사 가위바위보', summary: '✌️ 승리', calEmoji: '✌️', calOnly: true, updatedAt: '2026-12-27T00:00:00Z'
}));

/* 같은 날 일반 스크랩이 있는 calOnly (그날 개수·목록엔 일반 스크랩만) */
const CAL2_ID = 'custom_ev_mana_calonly_with_reg';
store.setItem(CAL2_ID, JSON.stringify({
  id: CAL2_ID, isCustom: true, kind: 'memo', ch: 'mana', date: '2026-12-20', time: '07:00',
  title: '가위바위보 보너스', summary: '🤘', calEmoji: '🤘', calOnly: true, updatedAt: '2026-12-20T00:00:00Z'
}));
store.setItem('custom_ev_mana_reg_same_day', JSON.stringify({
  id: 'custom_ev_mana_reg_same_day', isCustom: true, kind: 'memo', ch: 'mana', date: '2026-12-20', time: '21:00',
  title: '같은 날 일반 스크랩', summary: '같은 날 메모', updatedAt: '2026-12-20T00:00:00Z'
}));

const cellOf = (html, ds) => {
  const i = html.indexOf(`data-day="${ds}"`);
  if (i < 0) return '';
  const start = html.lastIndexOf('<div class="day-cell', i);
  const next = html.indexOf('<div class="day-cell', i + 1);
  return html.slice(start, next < 0 ? html.length : next);
};

/* ── 1. 목록·검색 경로(memoEntriesViewed 기본값)에서 calOnly 제외 ── */
const listEntries = memoEntriesViewed({ prefix: '2026-12' });
const listIds = listEntries.map(e => e.id);
ok(!listIds.includes(CAL_ID) && !listIds.includes(CAL2_ID), '목록: calOnly 항목 제외', listIds);
ok(listIds.includes(REG_ID) && listIds.includes(EMOJI_REG_ID) && listIds.includes('vidReg1'),
  '목록: 일반 스크랩·한줄 후기·calOnly:false 항목은 유지', listIds);
ok(listEntries.length === 4, '목록: calOnly 2건이 빠진 4건', listEntries.length);

const calEntries = memoEntriesViewed({ prefix: '2026-12', includeCalOnly: true });
ok(calEntries.map(e => e.id).includes(CAL_ID) && calEntries.length === 6,
  '캘린더용(includeCalOnly): calOnly 항목 포함', calEntries.map(e => e.id));

/* ── 2. 캘린더: calOnly 는 calEmoji 배지로만 ── */
S.selectedDay = '2026-12-27';
renderCalendar(calEntries.map(e => e.item));
const calHtml = EL.calGrid.innerHTML;
const cell27 = cellOf(calHtml, '2026-12-27');
ok(cell27.includes('cal-emoji-mark') && cell27.includes('✌️'), '캘린더: calOnly 날에 calEmoji 배지 표시', cell27);
ok(!cell27.includes('day-nophoto') && !cell27.includes('cnt-badge'), '캘린더: calOnly 날에는 사진·개수 표시 없음', cell27);
ok(!cell27.includes('has') && !cell27.includes('스크랩'), '캘린더: calOnly 항목은 그날 스크랩으로 세지 않음', cell27);
ok(!cell27.includes('니치아사 가위바위보'), '캘린더: calOnly 제목은 칸에 안 뜸');

/* calOnly 날은 그날 스크랩 목록도 비어 있음 */
ok(EL.dayLives.innerHTML.includes('스크랩 0개') && !EL.dayLives.innerHTML.includes(CAL_ID),
  '그날 스크랩: calOnly 는 목록·개수에 없음', EL.dayLives.innerHTML.slice(0, 120));

/* calOnly 가 아닌 일반 항목은 그대로 */
const cell11 = cellOf(calHtml, '2026-12-11');
ok(/class="day-cell[^"]*\bhas\b/.test(cell11) && cell11.includes('day-nophoto'),
  '캘린더: 일반 스크랩 날은 기존처럼 has·사진없음 표시', cell11);
const cell12 = cellOf(calHtml, '2026-12-12');
ok(cell12.includes('cal-emoji-mark') && cell12.includes('🎲') && /\bhas\b/.test(cell12),
  '캘린더: calOnly:false + calEmoji 항목은 배지·스크랩 모두 표시', cell12);
const cell10 = cellOf(calHtml, '2026-12-10');
ok(/\bhas\b/.test(cell10) && !cell10.includes('cal-emoji-mark'), '캘린더: calEmoji 없는 일반 방송은 배지 없음', cell10);

/* 같은 날 일반 스크랩 + calOnly: 배지는 뜨고, 개수·목록은 일반 스크랩만 */
const cell20 = cellOf(calHtml, '2026-12-20');
ok(cell20.includes('cal-emoji-mark') && cell20.includes('🤘'), '캘린더: 같은 날 calOnly 배지 표시', cell20);
ok(cell20.includes('day-nophoto') && !cell20.includes('cnt-badge'),
  '캘린더: 같은 날 calOnly 는 개수(1개 초과)에 안 더해짐', cell20);
S.selectedDay = '2026-12-20';
renderCalendar(calEntries.map(e => e.item));
ok(EL.dayLives.innerHTML.includes('스크랩 1개') && EL.dayLives.innerHTML.includes('같은 날 일반 스크랩')
  && !EL.dayLives.innerHTML.includes('가위바위보 보너스'),
  '그날 스크랩: 같은 날 calOnly 는 빼고 일반 스크랩만', EL.dayLives.innerHTML.slice(0, 160));

/* ── 3. 스크랩 목록(renderMemoList): 카드·총 건수·월별 개수에서 calOnly 제외 ── */
S.selectedDay = '';
renderMemoList(listEntries, { byMonth: true });
const memoHtml = EL.epList.innerHTML;
ok(EL.listCount.textContent === '4건', '목록 총 건수: calOnly 제외 4건', EL.listCount.textContent);
ok(!memoHtml.includes(CAL_ID) && !memoHtml.includes('니치아사 가위바위보') && !memoHtml.includes(CAL2_ID),
  '스크랩 목록: calOnly 카드 없음');
ok(memoHtml.includes(REG_ID) && memoHtml.includes(EMOJI_REG_ID) && memoHtml.includes('data-mid="vidReg1"'),
  '스크랩 목록: 일반 스크랩·calOnly:false·한줄 후기 카드는 그대로');
ok(memoHtml.includes('12월 스크랩 <em>4개</em>'), '월별 스크랩 개수에도 calOnly 제외', (memoHtml.match(/12월 스크랩[^<]*<em>[^<]*<\/em>/) || [''])[0]);

/* ── 4. 검색 결과에서도 calOnly 제외 ── */
S.query = '가위바위보';
const searchList = memoEntriesViewed({ prefix: '2026-12' });
ok(!searchList.some(e => e.id === CAL_ID || e.id === CAL2_ID), '스크랩 검색: calOnly 숨김', searchList.map(e => e.id));
renderMemoList(searchList);
ok(EL.listCount.textContent === '0건' && !EL.epList.innerHTML.includes(CAL_ID),
  '스크랩 검색 결과: calOnly 안 뜸 · 0건', EL.listCount.textContent);
/* 캘린더용 경로에는 검색어가 맞는 calOnly 의 배지가 남는다 */
const calSearch = memoEntriesViewed({ prefix: '2026-12', includeCalOnly: true });
ok(calSearch.map(e => e.id).includes(CAL_ID), '캘린더 경로: 검색어에 맞는 calOnly 는 포함');

/* 방송(피드) 탭 getFiltered — calOnly 커스텀 스크랩은 일반 피드/검색에 나오지 않는다 */
S.query = '';
const feedItems = getFiltered();
ok(!feedItems.some(it => it.id === CAL_ID || it.id === CAL2_ID || it.id === REG_ID),
  '피드 목록: 커스텀 스크랩(calOnly 포함) 안 나옴', feedItems.map(it => it.id));

if (fail.length) {
  console.error(`cal-only 테스트 실패 ${fail.length}건`);
  fail.forEach(f => console.error('  ✗ ' + f));
  process.exit(1);
}
console.log(`cal-only: ${pass} checks passed`);
