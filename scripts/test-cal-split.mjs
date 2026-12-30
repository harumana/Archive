/**
 * 방송 달력 상하 2분할(시안 A) 테스트 — 일반 방송 달력(!isScrapCal)에서 하루에 실제 방송이
 * 2개 이상이면 `cal-photo-grid split-v` 로 위아래 2장을 보여 주고, 1장이면 단일 썸네일을 유지한다.
 *  - 쇼츠(isShort · ytType 'short')는 실제 방송을 밀어내지 않는다(12/30 하루 달력).
 *  - 시각 오름차순, 빈 time 은 뒤, 같은 시각은 id 순. thumbSrc 중복은 1장만. 최대 2장.
 *  - 스크랩 달력의 기존 g2/g3/g4 는 그대로다.
 *
 * Run: npm test  (node scripts/test-cal-split.mjs)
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

['calGrid', 'monthLabel', 'dayLives', 'epList', 'listTitle', 'listCount'].forEach(elOf);

const { S } = await import('../src/core/store.js');
const { renderCalendar } = await import('../src/features/calendar.js');

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra !== undefined ? ' — ' + JSON.stringify(extra) : ''));
}

const mana = { id: 'mana', name: '히바치 마나', alias: '마나', color: '#F5B841' };
const haru = { id: 'haru', name: '카이다 하루', alias: '하루', color: '#64C8F0' };
S.channels = [mana, haru];
S.chMap = { mana, haru };
S.curCh = 'all';
S.tab = 'cal';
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

const cellOf = (html, ds) => {
  const i = html.indexOf(`data-day="${ds}"`);
  if (i < 0) return '';
  const start = html.lastIndexOf('<div class="day-cell', i);
  const next = html.indexOf('<div class="day-cell', i + 1);
  return html.slice(start, next < 0 ? html.length : next);
};
const imgsOf = (cell) => [...cell.matchAll(/<img src="([^"]+)"/g)].map(m => m[1]);
const ytid = (id) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

/* ── 1. 12/30 — 쇼츠 2개(시간 없음)가 있어도 실제 방송 2개가 시각 순으로 상하 2분할 ── */
const d30 = [
  { id: 'rrMjakq2pZI', ch: 'haru', date: '2026-12-30', time: '', title: '【踊ってみた】', duration: '0:16', isShort: true, ytType: 'short' },
  { id: 'P8AaWocur4I', ch: 'mana', date: '2026-12-30', time: '', title: '絶対逆の夜の踊り子', duration: '0:14', isShort: true, ytType: 'short' },
  { id: 'OEjsSr_AKrE', ch: 'mana', date: '2026-12-30', time: '21:00', title: '연말 호바세', duration: '', ytType: 'live' },
  { id: 'a0dsQXIVFE0', ch: 'haru', date: '2026-12-30', time: '14:00', title: '100만인 내구', duration: '', ytType: 'live' }
];
renderCalendar(d30);
const c30 = cellOf(EL.calGrid.innerHTML, '2026-12-30');
ok(c30.includes('cal-photo-grid split-v'), '12/30: 상하 2분할(split-v) 렌더링', c30);
ok(!c30.includes('cal-photo-grid g2'), '12/30: 스크랩 g2 클래스는 쓰지 않음');
const i30 = imgsOf(c30);
ok(i30.length === 2, '12/30: 썸네일 2장', i30);
ok(i30[0] === ytid('a0dsQXIVFE0') && i30[1] === ytid('OEjsSr_AKrE'),
  '12/30: 시각 오름차순 — 위 14:00(a0dsQXIVFE0) / 아래 21:00(OEjsSr_AKrE)', i30);
ok(!c30.includes('rrMjakq2pZI') && !c30.includes('P8AaWocur4I'), '12/30: 쇼츠 썸네일은 뽑지 않음');
ok(c30.includes('<span class="cnt-badge">4</span>'), '12/30: cnt-badge 개수는 그대로(4)', c30.slice(0, 300));

/* ── 2. 실제 방송 1개 + 쇼츠 — 단일 썸네일은 쇼츠가 아니라 실제 방송 ── */
const d31 = [
  { id: 'shortOnlyHere', ch: 'haru', date: '2026-12-31', time: '', title: '쇼츠', duration: '0:20', isShort: true, ytType: 'short' },
  { id: 'broadcastOne', ch: 'mana', date: '2026-12-31', time: '20:00', title: '단독 방송', duration: '', ytType: 'live' }
];
renderCalendar(d31);
const c31 = cellOf(EL.calGrid.innerHTML, '2026-12-31');
ok(!c31.includes('split-v'), '12/31: 1장이면 분할하지 않음', c31);
const i31 = imgsOf(c31);
ok(i31.length === 1 && i31[0] === ytid('broadcastOne'), '12/31: 단일 썸네일 = 실제 방송(쇼츠 아님)', i31);

/* ── 3. 같은 시각은 id 순, 빈 time 은 뒤, 최대 2장 ── */
const d15 = [
  { id: 'zzzNoTime', ch: 'mana', date: '2026-12-15', time: '', title: '시간 없음', duration: '1:00:00' },
  { id: 'bbb', ch: 'mana', date: '2026-12-15', time: '09:00', title: '비', duration: '1:00:00' },
  { id: 'aaa', ch: 'mana', date: '2026-12-15', time: '09:00', title: '에이', duration: '1:00:00' }
];
renderCalendar(d15);
const c15 = cellOf(EL.calGrid.innerHTML, '2026-12-15');
const i15 = imgsOf(c15);
ok(c15.includes('split-v') && i15.length === 2, '12/15: 2장 분할', i15);
ok(i15[0] === ytid('aaa') && i15[1] === ytid('bbb'),
  '12/15: 같은 시각(09:00)은 id 순, 빈 time 은 뒤로 밀려 잘림', i15);

/* ── 4. thumbSrc 중복 제거 ── */
const d16 = [
  { id: 'x1', ch: 'mana', date: '2026-12-16', time: '10:00', title: '중복1', duration: '1:00:00', thumb: 'https://i.ytimg.com/vi/same/mqdefault.jpg' },
  { id: 'x2', ch: 'mana', date: '2026-12-16', time: '11:00', title: '중복2', duration: '1:00:00', thumb: 'https://i.ytimg.com/vi/same/mqdefault.jpg' },
  { id: 'x3', ch: 'mana', date: '2026-12-16', time: '12:00', title: '고유', duration: '1:00:00' }
];
renderCalendar(d16);
const c16 = cellOf(EL.calGrid.innerHTML, '2026-12-16');
const i16 = imgsOf(c16);
ok(c16.includes('split-v') && i16.length === 2, '12/16: 중복 제거 후 2장', i16);
ok(i16[0] === 'https://i.ytimg.com/vi/same/mqdefault.jpg' && i16[1] === ytid('x3'),
  '12/16: 같은 thumbSrc 는 한 번만', i16);

/* ── 5. 스크랩 달력의 기존 g2 는 그대로 ── */
S.tab = 'scrap';
const scrapItems = [
  { id: 'custom_ev_mana_s1', isCustom: true, kind: 'memo', ch: 'mana', date: '2026-12-10', time: '09:00', title: '스크랩1',
    imgs: ['https://example.com/a.jpg'] },
  { id: 'custom_ev_mana_s2', isCustom: true, kind: 'memo', ch: 'mana', date: '2026-12-10', time: '10:00', title: '스크랩2',
    imgs: ['https://example.com/b.jpg'] }
];
renderCalendar(scrapItems);
const c10 = cellOf(EL.calGrid.innerHTML, '2026-12-10');
ok(c10.includes('cal-photo-grid g2') && !c10.includes('split-v'), '스크랩 달력: 기존 g2 유지(무변경)', c10);
const i10 = imgsOf(c10);
ok(i10.length === 2 && i10[0] === 'https://example.com/a.jpg' && i10[1] === 'https://example.com/b.jpg',
  '스크랩 달력: g2 두 장 순서 그대로', i10);

/* ── 6. 클립(切り抜き)도 2분할 후보에서 제외 (v2.3.12) ── */
S.tab = 'cal';
const d19 = [
  { id: 'clipTen', ch: 'mana', date: '2026-12-19', time: '10:00', title: '【マナ/にじさんじ/切り抜き】面白いシーン', duration: '0:40' },
  { id: 'liverOne', ch: 'mana', date: '2026-12-19', time: '20:00', title: '단독 방송', duration: '1:00:00', ytType: 'live' }
];
renderCalendar(d19);
const c19 = cellOf(EL.calGrid.innerHTML, '2026-12-19');
ok(!c19.includes('split-v'), '12/19: 실제 방송 1개 + 클립이면 분할하지 않음', c19);
const i19 = imgsOf(c19);
ok(i19.length === 1 && i19[0] === ytid('liverOne'), '12/19: 단일 썸네일 = 실제 방송(클립 아님)', i19);
const d18 = [
  { id: 'clipTen2', ch: 'mana', date: '2026-12-18', time: '10:00', title: '【マナ/にじさんじ/切り抜き】하이라이트', duration: '0:40' },
  { id: 'liverB', ch: 'mana', date: '2026-12-18', time: '21:00', title: '밤 방송', duration: '1:00:00', ytType: 'live' },
  { id: 'liverA', ch: 'haru', date: '2026-12-18', time: '14:00', title: '낮 방송', duration: '1:00:00', ytType: 'live' }
];
renderCalendar(d18);
const c18 = cellOf(EL.calGrid.innerHTML, '2026-12-18');
const i18 = imgsOf(c18);
ok(c18.includes('split-v') && i18.length === 2, '12/18: 실제 방송 2개면 클립과 무관하게 분할', i18);
ok(i18[0] === ytid('liverA') && i18[1] === ytid('liverB'), '12/18: 클립을 뺀 실제 방송 2장이 시각 순', i18);

/* ── 7. 일별 스트립 정렬 — 실제 방송 먼저, 클립·쇼츠는 뒤, 시각 오름차순·빈 시각 후순위·id 순 ── */
const idsIn = (html) => [...html.matchAll(/class="dl-card" data-id="([^"]+)"/g)].map(m => m[1]);
S.selectedDay = '2026-12-30';
renderCalendar(d30);
const dl30 = idsIn(EL.dayLives.innerHTML);
ok(dl30.length === 4, '12/30 스트립: 카드 4개', dl30);
ok(dl30[0] === 'a0dsQXIVFE0' && dl30[1] === 'OEjsSr_AKrE',
  '12/30 스트립: 실제 방송 2개가 시각 순으로 먼저(14:00 → 21:00)', dl30);
ok(dl30[2] === 'P8AaWocur4I' && dl30[3] === 'rrMjakq2pZI',
  '12/30 스트립: 시간 없는 쇼츠 2개는 뒤(id 순)', dl30);
const d20 = [
  { id: 'clipB', ch: 'mana', date: '2026-12-20', time: '09:00', title: '【마나/切り抜き】아침 클립', duration: '0:40' },
  { id: 'liverZ', ch: 'mana', date: '2026-12-20', time: '21:00', title: '밤 방송', duration: '1:00:00', ytType: 'live' },
  { id: 'shortZ', ch: 'haru', date: '2026-12-20', time: '', title: '쇼츠', duration: '0:16', isShort: true, ytType: 'short' },
  { id: 'liverY', ch: 'haru', date: '2026-12-20', time: '14:00', title: '낮 방송', duration: '1:00:00', ytType: 'live' },
  { id: 'clipA', ch: 'haru', date: '2026-12-20', time: '21:00', title: '【하루/切り抜き】밤 클립', duration: '0:40' }
];
S.selectedDay = '2026-12-20';
renderCalendar(d20);
const dl20 = idsIn(EL.dayLives.innerHTML);
ok(JSON.stringify(dl20) === JSON.stringify(['liverY', 'liverZ', 'clipB', 'clipA', 'shortZ']),
  '12/20 스트립: 실제 방송(시각 순) → 클립·쇼츠(시각 순, 빈 시각은 맨 뒤)', dl20);
S.selectedDay = '';

console.log(`cal-split: ${pass} passed, ${fail.length} failed`);
if (fail.length) { fail.forEach(f => console.log('  ✗ ' + f)); process.exit(1); }
