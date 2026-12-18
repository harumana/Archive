/**
 * 요약 테스트 — 일정(예고·직접 추가)의 `it.summary` 는 일정 메모이므로 방송 요약으로
 * 세지 않는다. 달력 초록 점·리스트 요약 배지·요약 필터에 잡히지 않아야 한다.
 *
 * Run: npm test  (node scripts/test-summary.mjs)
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
globalThis.fetch = () => Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });

const { loadSummaries, summaryText } = await import('../src/services/summaries.js');
const { summarySectionHtml } = await import('../src/features/summary.js');

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra ? ' — ' + extra : ''));
}

const sched = { id: 'sched_20261227_0230_mana', ch: 'mana', date: '2026-12-27', time: '02:30',
  title: '24시간 라디오 릴레이 【리토와 마나는 떠들고 싶어!】', summary: '02:30~04:30 마나 × 우사미 리토', isSchedule: true };
const custom = { id: 'custom_ev_1', date: '2026-12-27', title: '직접 추가', summary: '일정 메모', isCustom: true };
const normal = { id: 'yt_normal', ch: 'mana', date: '2026-12-27', title: '일반 방송', summary: '원래 요약 텍스트' };

loadSummaries();
ok(summaryText(sched) === '', '일정 예고: it.summary 를 방송 요약으로 세지 않음', summaryText(sched));
ok(summaryText(custom) === '', '직접 추가 일정: it.summary 를 방송 요약으로 세지 않음', summaryText(custom));
ok(summaryText(normal) === '원래 요약 텍스트', '일반 방송: it.summary 유지', summaryText(normal));
ok(summaryText(null) === '', 'null 안전');

/* 일정에 사용자가 직접 방송 요약을 입력한 경우는 그대로 나와야 한다 */
LS.set('summary_sched_20261227_0230_mana', JSON.stringify({ text: '직접 입력한 방송 요약', updatedAt: '2026-12-18T00:00:00Z', source: 'paste' }));
loadSummaries();
ok(summaryText(sched) === '직접 입력한 방송 요약', '일정: 직접 입력한 방송 요약은 표시', summaryText(sched));

/* 상세 요약 편집창이 일정 메모를 요약 초기값·되돌리기 대상으로 쓰지 않는지 */
const schedHtml = summarySectionHtml(sched);
ok(!schedHtml.includes('02:30~04:30 마나 × 우사미 리토'), '일정 상세 편집창에 일정 메모가 요약 초기값으로 안 들어감');
ok(schedHtml.includes('지우기') && !schedHtml.includes('원래 요약으로'), '일정: 되돌리기 버튼이 아니라 지우기', '');
const customHtml = summarySectionHtml(custom);
ok(customHtml.includes('일정 메모') && customHtml.includes('<h4>메모</h4>'), '직접 추가 일정: 메모 칸으로만 표시');
ok(!customHtml.includes('sumEditBtn') && !customHtml.includes('원래 요약으로'), '직접 추가 일정: 방송 요약 편집 UI 없음');

const normalHtml = summarySectionHtml(normal);
ok(normalHtml.includes('원래 요약 텍스트'), '일반 방송: 원래 요약이 편집창에 유지');
const normalRec = { id: 'yt_normal2', ch: 'mana', date: '2026-12-27', title: '일반 방송2', summary: '원래 요약2' };
LS.set('summary_yt_normal2', JSON.stringify({ text: '내가 고친 요약', updatedAt: '2026-12-18T00:00:00Z', source: 'paste' }));
loadSummaries();
const normalRecHtml = summarySectionHtml(normalRec);
ok(normalRecHtml.includes('원래 요약으로'), '일반 방송: 원래 요약이 있으면 되돌리기 가능');
const schedRecHtml = summarySectionHtml(sched);
ok(schedRecHtml.includes('지우기') && !schedRecHtml.includes('원래 요약으로'), '일정: 요약을 직접 입력해도 되돌리기 대상 없음');

if (fail.length) {
  console.error(`요약 테스트 실패 ${fail.length}건`);
  fail.forEach(f => console.error('  ✗ ' + f));
  process.exit(1);
}
console.log(`요약 테스트 통과 — ${pass}건`);
