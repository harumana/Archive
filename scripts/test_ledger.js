/* 가계부 코어(ledger-core.js) 단위 테스트 본문 — quickjs 에서 globalThis.LedgerCore 를 쓰고 돈다.
   실행: python3 scripts/test_ledger.py   (archive-web 디렉터리 기준) */
var L = globalThis.LedgerCore;
var __pass = 0, __fail = [], __log = [];

function ok(cond, name, extra) {
  if (cond) { __pass++; __log.push('PASS ' + name); }
  else { __fail.push(name + (extra ? ' — ' + extra : '')); __log.push('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}
function eq(a, b, name) { ok(JSON.stringify(a) === JSON.stringify(b), name, 'got ' + JSON.stringify(a) + ' want ' + JSON.stringify(b)); }
function near(a, b, name, eps) {
  var e = eps === undefined ? 0.01 : eps;
  ok(Math.abs(a - b) <= e, name, 'got ' + a + ' want ' + b);
}

function E(over) {
  var base = {
    id: 'e' + Math.random().toString(36).slice(2, 7),
    date: '2026-12-10', title: '테스트', amount: 1000, cur: 'JPY',
    rate: 9, kind: 'expense', livers: ['mana'], category: '굿즈', place: '니지스토어',
    createdAt: '2026-12-10T00:00:00.000Z', updatedAt: '2026-12-10T00:00:00.000Z'
  };
  var o = {};
  Object.keys(base).forEach(function (k) { o[k] = base[k]; });
  Object.keys(over || {}).forEach(function (k) { o[k] = over[k]; });
  return L.normEntry(o);
}
var TODAY = '2026-12-10';
function valueOfKRW(e) { return L.krwOf(e); }

/* ── 환율 ─────────────────────────────────────── */
(function () {
  near(L.krwOf(E({ amount: 1000, rate: 8.36 })), 8360, '환율: 엔 → 원');
  near(L.yenOf(E({ amount: 8360, cur: 'KRW', rate: 8.36 })), 1000, '환율: 원 → 엔');
  near(L.krwOf(E({ amount: 100, rate: 0 })), 100 * L.DEFAULT_JPY_KRW, '환율: rate 없으면 기본값');
  near(L.yenOf(E({ amount: L.DEFAULT_JPY_KRW * 100, cur: 'KRW', rate: 0 })), 100, '환율: 원 → 엔 기본값');
  eq(L.shortAmount(6600, 'JPY'), '¥6.6k', '짧은 금액: ¥6.6k');
  eq(L.shortAmount(14232, 'JPY'), '¥14.2k', '짧은 금액: ¥14.2k');
  eq(L.shortAmount(600, 'JPY'), '¥600', '짧은 금액: ¥600');
  eq(L.shortAmount(55800, 'KRW'), '₩5.6만', '짧은 금액: ₩5.6만');
  eq(L.shortAmount(123456, 'KRW'), '₩12만', '짧은 금액: ₩12만');
  eq(L.money(301058, 'JPY'), '¥301,058', '금액 콤마');
  eq(L.money(2516000, 'KRW'), '₩2,516,000', '원화 콤마');
})();

/* ── 기간·필터 ─────────────────────────────────── */
(function () {
  var list = [E({ date: '2026-12-01' }), E({ date: '2026-11-30' }), E({ date: '2025-12-31' })];
  eq(L.filterEntries(list, { period: 'month', today: TODAY }).length, 1, '기간: 이번 달');
  eq(L.filterEntries(list, { period: 'year', today: TODAY }).length, 2, '기간: 올해');
  eq(L.filterEntries(list, { period: 'all', today: TODAY }).length, 3, '기간: 전체');
  var f = [E({ category: '굿즈', place: '니지스토어' }), E({ category: '보이스', place: '메루메루' })];
  eq(L.filterEntries(f, { period: 'all', today: TODAY, cats: ['보이스'] }).length, 1, '필터: 카테고리');
  eq(L.filterEntries(f, { period: 'all', today: TODAY, places: ['니지스토어', '메루메루'] }).length, 2, '필터: 구매처');
})();

/* ── 합계 ─────────────────────────────────────── */
(function () {
  var list = [E({ amount: 1000, rate: 8 }), E({ amount: 500, rate: 8 }), E({ amount: 300, rate: 8, kind: 'sale' })];
  var s = L.sums(list, valueOfKRW, 'expense');
  near(s.expense, 12000, '합계: 총 지출');
  near(s.sale, 2400, '합계: 판매');
  near(s.net, 9600, '합계: 순지출');
  near(L.sums(list, valueOfKRW, 'expense').total, 12000, '합계: 총 지출 모드 total');
  near(L.sums(list, valueOfKRW, 'net').total, 9600, '합계: 순지출 모드 total');
})();

/* ── 라이버별 ─────────────────────────────────── */
(function () {
  var rows = L.groupByLiver([E({ amount: 3000, rate: 8, livers: ['mana', 'haru', 'ca'] })], valueOfKRW, 'expense');
  eq(rows.length, 3, '라이버별: 3명 분배 → 3행');
  rows.forEach(function (r) { near(r.value, 8000, '라이버별: 1/3 = 8000'); });

  rows = L.groupByLiver([
    E({ amount: 1000, livers: ['haru'] }),
    E({ amount: 5000, livers: ['mana'] }),
    E({ amount: 2000, livers: ['taiga'] }),
    E({ amount: 1000, livers: ['taiga'] })
  ], valueOfKRW, 'expense');
  eq(rows.map(function (r) { return r.key; }), ['mana', 'taiga', 'haru'], '라이버별: 지출 큰 순서 정렬');
  near(rows.reduce(function (s, r) { return s + r.pct; }, 0), 100, '라이버별: % 합 100');
  near(rows[0].pct, 5000 / 9000 * 100, '라이버별: % 값');

  rows = L.groupByLiver([E({ amount: 1000, livers: [] })], valueOfKRW, 'expense');
  eq(rows.length, 1, '라이버별: 라이버 없음 → 1행');
  eq(rows[0].key, '', '라이버별: 라이버 없음은 기타("")');

  rows = L.groupByLiver([E({ amount: 1000, livers: ['mana'] }), E({ amount: 400, livers: ['mana'], kind: 'sale' })], valueOfKRW, 'net');
  near(rows[0].value, 600 * 9, '라이버별: 순지출은 판매 차감');

  /* '기타'(key '')는 금액이 제일 커도 맨 아래 */
  rows = L.groupByLiver([
    E({ amount: 9000, livers: [] }),
    E({ amount: 1000, livers: ['mana'] }),
    E({ amount: 500, livers: ['haru'] })
  ], valueOfKRW, 'expense');
  eq(rows.map(function (r) { return r.key; }), ['mana', 'haru', ''], '라이버별: 기타는 금액과 상관없이 맨 아래');

  var unitOf = function (k) { return k === 'mana' ? 'u:oriens' : (k === 'taiga' ? 'u:rhyzygy' : ''); };
  var ur = L.groupByUnit([E({ amount: 1000, livers: ['mana'] }), E({ amount: 3000, livers: ['taiga'] })], valueOfKRW, 'expense', unitOf);
  eq(ur.map(function (r) { return r.key; }), ['u:rhyzygy', 'u:oriens'], '유닛별: 다시 묶고 정렬');
  near(ur[0].value, 27000, '유닛별: 유닛 합계');

  /* 유닛이 없는 라이버(toUnit → '')도 기타로 맨 아래 */
  var ur2 = L.groupByUnit([
    E({ amount: 8000, livers: ['solo'] }),
    E({ amount: 1000, livers: ['mana'] }),
    E({ amount: 2000, livers: ['taiga'] })
  ], valueOfKRW, 'expense', unitOf);
  eq(ur2.map(function (r) { return r.key; }), ['u:rhyzygy', 'u:oriens', ''], '유닛별: 유닛 없는 기타는 맨 아래');
})();

/* ── 도넛 ─────────────────────────────────────── */
(function () {
  var rows = L.groupByLiver([
    E({ amount: 1000, livers: ['a'] }), E({ amount: 3000, livers: ['b'] }), E({ amount: 6000, livers: ['c'] })
  ], valueOfKRW, 'expense');
  var arcs = L.donut(rows);
  eq(arcs.map(function (a) { return a.key; }), ['c', 'b', 'a'], '도넛: 큰 조각부터');
  near(arcs[0].start, 0, '도넛: 12시에서 시작');
  near(arcs[0].end, 0.6, '도넛: 첫 조각 60%');
  near(arcs[1].start, 0.6, '도넛: 두 번째 시작');
  near(arcs[arcs.length - 1].end, 1, '도넛: 누적 1.0');

  var neg = L.groupByLiver([E({ amount: 1000, livers: ['a'] }), E({ amount: 500, livers: ['b'], kind: 'sale' })], valueOfKRW, 'net');
  eq(L.donut(neg).map(function (a) { return a.key; }), ['a'], '도넛: 0·음수 조각 제외');

  /* 도넛도 기타를 마지막 조각으로 */
  var mix = L.groupByLiver([E({ amount: 9000, livers: [] }), E({ amount: 1000, livers: ['a'] })], valueOfKRW, 'expense');
  var mixArcs = L.donut(mix);
  eq(mixArcs.map(function (a) { return a.key; }), ['a', ''], '도넛: 기타는 마지막 조각');
  near(mixArcs[mixArcs.length - 1].end, 1, '도넛: 기타 조각이 12시에서 닫힘');
})();

/* ── 달력 ─────────────────────────────────────── */
(function () {
  var m = L.dayMap([
    E({ date: '2026-12-10', amount: 1000 }), E({ date: '2026-12-10', amount: 300, kind: 'sale' }),
    E({ date: '2026-12-04', amount: 500 })
  ], valueOfKRW);
  near(m['2026-12-10'].value, 700 * 9, '달력: 날짜 합계(판매 차감)');
  eq(m['2026-12-10'].count, 2, '달력: 날짜 건수');
  near(m['2026-12-04'].value, 500 * 9, '달력: 다른 날');

  var cells = L.monthGrid('2026-12');
  eq(cells.length % 7, 0, '달력: 7칸 배수');
  eq(cells[0], null, '달력: 12/1 앞 빈칸');
  eq(cells[1], null, '달력: 12/1 앞 빈칸 2');
  eq(cells[2], '2026-12-01', '달력: 12/1 은 화요일 칸');
  eq(cells[32], '2026-12-31', '달력: 12/31 자리');
  eq(cells.filter(function (x) { return !!x; }).length, 31, '달력: 12월 31일');

  eq(L.addMonth('2026-12', 1), '2027-01', '달력: 12월+1 → 다음 해 1월');
  eq(L.addMonth('2026-01', -1), '2025-12', '달력: 1월-1 → 지난 해 12월');
  eq(L.addMonth('2026-12', 12), '2027-12', '달력: 연 단위 이동');
  eq(L.addMonth('2026-12', -24), '2024-12', '달력: 여러 해 거슬러');
  ok(/^\d{4}-\d{2}$/.test(L.addMonth('bad', 0)), '달력: 잘못된 값은 이번 달 문자열');
})();

/* ── 배송 대기 ─────────────────────────────────── */
(function () {
  var p = L.pendingShipments([
    E({ title: '3월', shipMonth: '2027-03 상순' }),
    E({ title: '2-하', shipMonth: '2027-02 하순' }),
    E({ title: '2-상', shipMonth: '2027-02 상순' }),
    E({ title: '도착', shipMonth: '2027-01 상순', arrived: true }),
    E({ title: '없음' })
  ]);
  eq(p.map(function (e) { return e.title; }), ['2-상', '2-하', '3월'], '배송 대기: 미도착·빠른 순');
  eq(L.parseShipMonth('2027-03 상순'), { ym: '2027-03', part: 0 }, '발송월: 상순');
  eq(L.parseShipMonth('2027-03'), { ym: '2027-03', part: 0 }, '발송월: 상순 생략');
  ok(L.parseShipMonth('3월') === null, '발송월: 잘못된 값은 null');
})();

/* ── 백업 병합 ─────────────────────────────────── */
(function () {
  var a = [E({ id: 'x', amount: 1000, updatedAt: '2026-12-10T01:00:00Z' })];
  var b = [E({ id: 'x', amount: 2000, updatedAt: '2026-12-10T02:00:00Z' })];
  eq(L.mergeEntries(a, b, {})[0].amount, 2000, '병합: 새 원격이 이김');
  eq(L.mergeEntries(b, a, {})[0].amount, 2000, '병합: 새 로컬이 이김 (순서 무관)');

  var merged = L.mergeEntries([E({ id: 'keep' })], [E({ id: 'new' }), E({ id: 'gone' })], { gone: '2026-12-10T00:00:00Z' });
  eq(merged.map(function (e) { return e.id; }), ['keep', 'new'], '병합: 원격 추가 + 묘비 삭제');

  eq(L.mergeEntries([E({ id: 'a', date: '2026-11-01' })], [E({ id: 'b', date: '2026-12-01' })], {})
    .map(function (e) { return e.id; }), ['b', 'a'], '병합: 최신 날짜 순');

  var m = L.mergeMeta(
    { categories: ['굿즈'], places: [], livers: { k: { name: 'A', updatedAt: '2026-12-01' } }, gone: { g1: '2026-12-01' }, rates: { '2026-12-10': 8.3 } },
    { categories: ['굿즈', '응원'], places: ['기타'], livers: { k: { name: 'B', updatedAt: '2026-12-02' }, j: { name: 'J' } }, gone: { g1: '2026-12-03', g2: '2026-12-02' }, rates: { '2026-12-11': 8.4 } }
  );
  eq(m.categories, ['굿즈', '응원'], '메타: 카테고리 합집합');
  eq(m.places, ['기타'], '메타: 구매처 합집합');
  eq(m.livers.k.name, 'B', '메타: 라이버 새 기록');
  eq(m.livers.j.name, 'J', '메타: 라이버 추가');
  eq(m.gone.g1, '2026-12-03', '메타: 묘비 최신');
  eq(m.gone.g2, '2026-12-02', '메타: 묘비 추가');
  eq(m.rates['2026-12-11'], 8.4, '메타: 환율 캐시');
})();

/* ── 백업 직렬화 ───────────────────────────────── */
(function () {
  var entries = [E({ id: 'a', amount: 1234, livers: ['mana', 'haru'], note: '메모' })];
  var meta = { categories: ['굿즈', '응원'], places: ['메루메루'], livers: { 'c:x': { name: 'X', color: '#fff' } }, gone: {} };
  var payload = L.backupFields(entries, meta);
  ok(payload.ledger instanceof Array && payload.ledger.length === 1, '직렬화: ledger 배열');
  eq(payload.ledgerMeta.categories.length, 2, '직렬화: ledgerMeta.categories');
  var round = JSON.parse(JSON.stringify(payload));
  var back = L.readBackup(round);
  eq(back.entries.length, 1, '직렬화: 왕복 건수');
  eq(back.entries[0].amount, 1234, '직렬화: 왕복 금액');
  eq(back.entries[0].livers, ['mana', 'haru'], '직렬화: 왕복 라이버');
  eq(back.meta.categories, ['굿즈', '응원'], '직렬화: 왕복 카테고리');
  eq(back.meta.livers['c:x'].name, 'X', '직렬화: 왕복 커스텀 라이버');

  var dirty = L.readBackup({ ledger: [{ id: 'a', date: '2026-12-10', amount: 1, evil: '<script>' }, { id: 'b', date: 'nope' }] });
  eq(dirty.entries.length, 1, '직렬화: 잘못된 날짜는 버림');
  ok(dirty.entries[0].evil === undefined, '직렬화: 모르는 필드는 버림');

  var old = L.readBackup({ version: 1, keys: {} });
  eq(old.entries, [], '직렬화: ledger 없는 옛 백업');
  eq(old.meta.categories, [], '직렬화: 메타 없음');

  var ids = {}, uniq = true;
  for (var i = 0; i < 500; i++) { var id = L.newId(); if (ids[id]) uniq = false; ids[id] = 1; }
  ok(uniq, 'id 생성: 500개 겹침 없음');
})();

globalThis.__TEST_LOG = __log;
globalThis.__TEST_PASS = __pass;
globalThis.__TEST_FAIL = __fail;
