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

const { loadSummaries, summaryText, hasSummary, hasPublicSummary, loadPublicSummaryIndex, ensurePublicSummary, publicSummaryRec, itemTitle } = await import('../src/services/summaries.js');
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

/* 공용 요약 — 인덱스는 부팅 때 한 번, 본문은 상세를 열 때 지연 로딩 */
const pub = { id: 'ytPubl1cAAA', ch: 'mana', date: '2026-12-19', title: '원문 제목' };
const pubLocal = { id: 'ytLocal1111', ch: 'mana', date: '2026-12-19', title: '로컬 우선' };
const fetched = [];
globalThis.fetch = (url) => {
  fetched.push(String(url));
  if (String(url) === 'data/summaries/index.json') {
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([pub.id, pubLocal.id]) });
  }
  if (String(url) === 'data/summaries/ytPubl1cAAA.json') {
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({
      ch: 'mana', date: '2026-12-19', title: '원문 제목', koTitle: '한글 공용 제목',
      text: '[한줄 요약]\n공용 요약 본문이다.', updatedAt: '2026-12-20T00:00:00+09:00', source: 'pickle'
    }) });
  }
  return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
};
ok(hasSummary(pub) === false, '공용 인덱스 전에는 요약 없음');
await loadPublicSummaryIndex();
ok(hasPublicSummary(pub.id) === true, '공용 인덱스 로드');
ok(hasSummary(pub) === true, '본문 없이 인덱스만으로 요약 있음(초록 점)');
ok(summaryText(pub) === '', '지연 로딩 전 본문은 비어 있음', summaryText(pub));
ok(itemTitle(pub) === '원문 제목', '지연 로딩 전에는 원제 표시', itemTitle(pub));
const pubBefore = summarySectionHtml(pub);
ok(pubBefore.includes('공용 요약을 불러오는 중'), '상세 요약칸에 로딩 문구');
ok(!hasSummary({ id: pub.id, isSchedule: true }), '일정에는 공용 id 가 겹쳐도 요약으로 안 셈');
await ensurePublicSummary(pub.id);
ok(summaryText(pub) === '[한줄 요약]\n공용 요약 본문이다.', '상세 열면 공용 본문 로드', summaryText(pub));
ok(itemTitle(pub) === '한글 공용 제목', '로드 후 공용 koTitle 사용', itemTitle(pub));
ok(!!publicSummaryRec(pub.id), '메모리 캐시 보관');
const pubAfter = summarySectionHtml(pub);
ok(pubAfter.includes('공용 요약 본문이다.'), '상세 요약칸에 공용 본문 표시');
ok(!pubAfter.includes('sumClear'), '로컬 기록 없는 공용 요약에는 지우기 버튼 없음');
const before = fetched.filter(u => u.includes('ytPubl1cAAA')).length;
await ensurePublicSummary(pub.id);
ok(fetched.filter(u => u.includes('ytPubl1cAAA')).length === before, '두 번째 호출은 메모리 캐시');

/* 로컬(내가 고친) 요약이 있으면 공용보다 우선 */
LS.set('summary_ytLocal1111', JSON.stringify({ text: '내가 고친 요약', updatedAt: '2026-12-19T00:00:00+09:00', source: 'paste', koTitle: '내 제목' }));
loadSummaries();
ok(summaryText(pubLocal) === '내가 고친 요약', '로컬 요약 우선');
ok(itemTitle(pubLocal) === '내 제목', '로컬 koTitle 우선');
ok(hasSummary(pubLocal) === true, '로컬 요약 있음');

if (fail.length) {
  console.error(`요약 테스트 실패 ${fail.length}건`);
  fail.forEach(f => console.error('  ✗ ' + f));
  process.exit(1);
}
console.log(`요약 테스트 통과 — ${pass}건`);
