/**
 * 공용 일정 중복 숨김 테스트 — 지난 '시간 미정' 예고가 실제 방송 옆에 남던 문제.
 *
 * Run: npm test  (node scripts/test-schedule-dedupe.mjs)
 *
 * 12/25 마나 칸에 실제 방송(`IPewBMjGiK0`, 「クリパ」 22:02)과 예고 카드
 * `sched_20261225_mana_xmas`(time 미정, 「크리스마스 방송 (22~23시쯤 시작 예정)」)가
 * 나란히 2개로 떴다. 시각이 '미정'이라 ±90분 비교가 건너뛰어지고, 키워드 クリスマス 도
 * 실제 제목 クリパ 와 안 맞아 숨김 규칙(scheduleMatchedByReal)을 빠져나갔다.
 * 지난 날짜의 시간 미정 예고는 그날 그 채널 방송이 잡히면 실현된 것으로 본다.
 */
import fs from 'node:fs';

/* ── 브라우저 없이 services/library.js 를 불러오기 위한 최소 스텁 ── */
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

const { S } = await import('../src/core/store.js');
const { allItems } = await import('../src/services/library.js');
const { matchItem } = await import('../src/services/channel-model.js');

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra ? ' — ' + extra : ''));
}

/* KST 오늘 기준 날짜 문자열 */
function kstDate(offsetDays = 0) {
  const d = new Date(Date.now() + 9 * 3600 * 1000 + offsetDays * 86400 * 1000);
  const p = n => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}
const TODAY = kstDate(0);
const PAST = kstDate(-1);
const FUTURE = kstDate(1);

S.chMap = { mana: { id: 'mana', name: '히바치 마나', color: '#64C8F0' }, usamirito: { id: 'usamirito', name: '우사미 리토', color: '#64C8F0' } };
S.channels = Object.values(S.chMap);
S.fav = ['mana'];
S.curCh = 'mana';
S.curMonth = PAST.slice(0, 7);

function setItems(items) {
  S.items = new Map(items.map(it => [it.id, it]));
}
function setSchedules(list) { S.schedules = list; }
function visibleIds() {
  return allItems().filter(it => matchItem(it)).map(it => it.id);
}

const XMAS_SCHED = {
  id: 'sched_xmas', ch: 'mana', targets: ['mana'], date: PAST, time: '미정',
  title: '크리스마스 방송 (22~23시쯤 시작 예정)', matchKeywords: ['クリスマス', '雑談', '크리스마스'],
  isCustom: true, isSchedule: true
};
const XMAS_REAL = {
  id: 'IPewBMjGiK0', ch: 'mana', date: PAST, time: '22:02',
  title: '【クリパ】しようやお前ら集合な🎄🎅🏻【にじさんじ/緋八マナ】'
};

/* ── 1. 12/25 마나 재현: 지난 날짜 · 시간 미정 · 키워드 불일치 ── */
setItems([XMAS_REAL]);
setSchedules([XMAS_SCHED]);
ok(!visibleIds().includes('sched_xmas'), '지난 날짜 시간 미정 예고 — 실제 방송이 있으면 숨김', JSON.stringify(visibleIds()));
ok(visibleIds().includes('IPewBMjGiK0'), '실제 방송은 남는다');

/* ── 2. 그날 그 채널 방송이 없으면 진짜 미수집 예고로 남긴다 ── */
setItems([]);
ok(visibleIds().includes('sched_xmas'), '지난 날짜여도 실제 방송이 없으면 예고 유지');
setItems([{ id: 'other', ch: 'usamirito', date: PAST, time: '20:00', title: '우사미 리토 방송' }]);
ok(visibleIds().includes('sched_xmas'), '다른 채널 방송으로는 지우지 않는다');

/* ── 3. 오늘·미래 예고는 그날 다른(키워드 안 맞는) 방송이 있어도 남긴다 ── */
const futureSched = Object.assign({}, XMAS_SCHED, { id: 'sched_future', date: FUTURE });
setItems([{ id: 'morning', ch: 'mana', date: FUTURE, time: '07:00', title: '【朝活】아침 방송' }]);
setSchedules([futureSched]);
ok(visibleIds().includes('sched_future'), '미래 날짜 시간 미정 예고 — 키워드 불일치면 숨기지 않음');
const todaySched = Object.assign({}, XMAS_SCHED, { id: 'sched_today', date: TODAY });
setItems([{ id: 'noon', ch: 'mana', date: TODAY, time: '12:00', title: '점심 잡담' }]);
setSchedules([todaySched]);
ok(visibleIds().includes('sched_today'), '오늘 시간 미정 예고 — 지난 날짜가 아니면 유지');

/* ── 4. 기존 규칙 유지: 시각 ±90분 · 키워드 · videoId ── */
setItems([{ id: 'real22', ch: 'mana', date: PAST, time: '22:00', title: '무관한 제목' }]);
setSchedules([Object.assign({}, XMAS_SCHED, { id: 'sched_time', time: '21:00' })]);
ok(!visibleIds().includes('sched_time'), '시각 ±90분 안의 실제 방송 → 숨김');

setItems([{ id: 'real12', ch: 'mana', date: PAST, time: '12:00', title: '무관한 제목' }]);
setSchedules([Object.assign({}, XMAS_SCHED, { id: 'sched_time2', time: '21:00' })]);
ok(visibleIds().includes('sched_time2'), '90분 넘는 다른 방송 + 키워드 불일치 → 유지');

setItems([{ id: 'real_kw', ch: 'mana', date: PAST, time: '12:00', title: '크리스마스 특집' }]);
setSchedules([Object.assign({}, XMAS_SCHED, { id: 'sched_kw', time: '21:00' })]);
ok(!visibleIds().includes('sched_kw'), '제목 키워드 일치 → 숨김');

setItems([{ id: 'vid12345678', ch: 'mana', date: PAST, time: '12:00', title: '무관한 제목' }]);
setSchedules([Object.assign({}, XMAS_SCHED, { id: 'sched_vid', time: '21:00', videoId: 'vid12345678' })]);
ok(!visibleIds().includes('sched_vid'), 'videoId 일치 → 숨김');

/* ── 5. noTimeMatch 예고는 지난 날짜여도 다른 방송으로 지우지 않는다 ── */
setItems([XMAS_REAL]);
setSchedules([Object.assign({}, XMAS_SCHED, { id: 'sched_ntm', noTimeMatch: true })]);
ok(visibleIds().includes('sched_ntm'), 'noTimeMatch 예고 → 지난 날짜여도 유지');

/* ── 6. 실제 데이터: 12/25 마나 1개 · 12/27 마나 2개(둘 다 실제 방송) ── */
{
  const scheds = JSON.parse(fs.readFileSync(new URL('../data/schedules.json', import.meta.url), 'utf8'));
  const mana = JSON.parse(fs.readFileSync(new URL('../data/channels/mana.json', import.meta.url), 'utf8')).items;
  const rito = JSON.parse(fs.readFileSync(new URL('../data/channels/usamirito.json', import.meta.url), 'utf8')).items;
  ok(!scheds.some(s => s && s.id === 'sched_20261225_mana_xmas'), 'schedules.json 에 12/25 마나 중복 예고 없음');
  setItems(mana.concat(rito));
  setSchedules(scheds);
  const d25 = allItems().filter(it => matchItem(it) && it.date === '2026-12-25' && it.ch === 'mana');
  ok(d25.length === 1 && d25[0].id === 'IPewBMjGiK0', '실데이터 12/25 마나 = 실제 방송 1개', JSON.stringify(d25.map(x => x.id)));
  /* 12/27 은 당일이라 실제 방송이 더 들어올 수 있다 — 예고 카드 없이 실제 방송만 보이는지만 본다.
     (20:42 자동 수집에서 저녁 방송 BNlBqJuqbqg 가 추가되며 '정확히 2개' 고정 검사가 깨졌다.) */
  const d27 = allItems().filter(it => matchItem(it) && it.date === '2026-12-27');
  const d27ids = d27.map(x => x.id).sort();
  ok(d27.length >= 2 && d27ids.includes('IMA8QE3Sz9g') && d27ids.includes('w--zCML1-8o'),
    '실데이터 12/27 마나 = 실제 방송(리토 라디오 게스트 + 07:00 아침방송 포함)', JSON.stringify(d27ids));
  ok(!d27.some(x => x.isSchedule), '실데이터 12/27 마나에 예고 카드 없음', JSON.stringify(d27.filter(x => x.isSchedule).map(x => x.id)));
}

if (fail.length) {
  console.error(`일정 중복 숨김 테스트 실패 ${fail.length}건`);
  fail.forEach(f => console.error('  ✗ ' + f));
  process.exit(1);
}
console.log(`일정 중복 숨김 테스트 통과 — ${pass}건`);
