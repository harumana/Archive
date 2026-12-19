/**
 * Ledger core unit tests.
 *
 * Run: npm test  (node scripts/test-ledger.mjs)
 */
import { LC as L } from '../src/core/ledger-core.js';

let __pass = 0;
const __fail = [];
const __log = [];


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

/* ── 라이버별 직접 입력(splits) ──────────────────── */
(function () {
  var e = E({ amount: 3000, livers: ['a', 'b', 'c'], splits: {a: 1000, b: 2000, c: 0} });
  eq(e.splits, {a: 1000, b: 2000}, 'splits: 0인 사람은 저장 안 함');
  var rows = L.groupByLiver([e], valueOfKRW, 'expense');
  near(rows.find(function (r) { return r.key === 'a'; }).value, 9000, 'splits: a 몫 1/3이 아닌 직접 금액');
  near(rows.find(function (r) { return r.key === 'b'; }).value, 18000, 'splits: b 몫 2배');
  near(rows.reduce(function (s, r) { return s + r.value; }, 0), 27000, 'splits: 합은 기록 금액 그대로');
  eq(rows.map(function (r) { return r.key; }), ['b', 'a'], 'splits: 0원 라이버는 행을 만들지 않음');

  /* 합이 금액과 달라도 비율로 나눠지고 총액은 변하지 않는다 */
  var e2 = E({ amount: 3000, livers: ['a', 'b'], splits: {a: 1000, b: 1000} });
  near(L.splitItemForLiver(e2, 'a', valueOfKRW), 13500, 'splits: 합이 모자라도 반반 비율');
  near(L.splitItemForLiver(e2, 'a', valueOfKRW) + L.splitItemForLiver(e2, 'b', valueOfKRW), 27000, 'splits: 비율 합 = 금액');

  /* 라이버 1명이면 splits 는 쓰지 않는다 */
  var e3 = E({ amount: 1000, livers: ['a'], splits: {a: 500} });
  ok(e3.splits === undefined, 'splits: 라이버 1명은 저장 안 함');
  near(L.splitItemForLiver(e3, 'a', valueOfKRW), 9000, 'splits: 1명은 전액');

  /* 고른 라이버에 없는 키·음수·문자열 쓰레기는 버린다 */
  var e4 = E({ amount: 2000, livers: ['a', 'b'], splits: {a: 1500, b: -3, z: 500, q: '많이'} });
  eq(e4.splits, {a: 1500}, 'splits: 없는 키·음수·비숫자 제거');

  /* 유닛별에서도 직접 입력 금액을 쓴다 */
  var unitOf = function (k) { return k === 'a' || k === 'b' ? 'u:x' : 'u:y'; };
  var ur = L.groupByUnit([E({ amount: 1000, livers: ['a', 'c'], splits: {a: 900, c: 100} })], valueOfKRW, 'expense', unitOf);
  eq(ur.map(function (r) { return r.key; }), ['u:x', 'u:y'], 'splits: 유닛별도 직접 금액 순서');
  near(ur[0].value, 900 * 9, 'splits: 유닛별 직접 금액 합');
  near(ur[1].value, 100 * 9, 'splits: 유닛별 나머지');

  /* fitSplits — 총액에 부족분은 마지막, 넘치면 뒤에서부터 0 밑으로 안 내려간다 */
  var fit = L.fitSplits({a: 1000, b: 1000}, ['a', 'b', 'c'], 3000);
  eq(fit, {a: 1000, b: 1000, c: 1000}, 'fitSplits: 빈 칸은 마지막이 받는다');
  var fit2 = L.fitSplits({a: 5000, b: 1000, c: 1000}, ['a', 'b', 'c'], 3000);
  eq(fit2, {a: 3000, b: 0, c: 0}, 'fitSplits: 넘치면 뒤에서 깎고 0 밑으로는 안 감');
  var fit3 = L.fitSplits({a: 0.5, b: 0.5}, ['a', 'b'], 1);
  eq(fit3, {a: 0.5, b: 0.5}, 'fitSplits: 소수 금액도 센트 단위로 맞춤');
  near(Object.keys(fit3).reduce(function (s, k) { return s + fit3[k]; }, 0), 1, 'fitSplits: 합 = 총액');
})();

/* ── 달러(USD) ───────────────────────────────── */
(function () {
  var u = E({ amount: 10, cur: 'USD', rate: 9, usdRate: 1450 });
  near(L.krwOf(u), 14500, 'USD: 원화 환산');
  near(L.yenOf(u), 10 * 1450 / 9, 'USD: 엔화 환산');
  near(L.usdOf(E({ amount: 900, cur: 'JPY' })), 900 * 9 / 1450, 'USD: 엔 → 달러');
  near(L.usdOf(E({ amount: 14500, cur: 'KRW' })), 10, 'USD: 원 → 달러');
  near(L.valueIn(u, 'USD'), 10, 'USD: 그대로');
  near(L.valueIn(u, 'KRW'), 14500, 'USD: valueIn 원');
  /* usdRate 가 없으면 기본값으로 계산 */
  near(L.krwOf(E({ amount: 10, cur: 'USD' })), 10 * L.DEFAULT_USD_KRW, 'USD: 환율 없으면 기본값');
  eq(L.money(1234, 'USD'), '$1,234', 'USD: 금액 표기');
  eq(L.shortAmount(15.5, 'USD'), '$15.5', 'USD: 짧은 금액 소수');
  eq(L.shortAmount(2500, 'USD'), '$2.5k', 'USD: 짧은 금액 k');
  ok(L.CUR.indexOf('USD') >= 0, 'USD: CUR 목록에 달러');
})();

/* ── 배송비 제외 필터 ─────────────────────────── */
(function () {
  var list = [
    E({ category: '굿즈', amount: 1000 }),
    E({ category: '배송비', amount: 500 }),
    E({ category: '현지배송비', amount: 500 }),
    E({ category: '해외배송비', amount: 2000 })
  ];
  eq(L.filterEntries(list, {period: 'all', today: TODAY, noShip: true}).length, 1, '배송비 제외: 품목만 남음');
  near(L.sums(L.filterEntries(list, {period: 'all', today: TODAY, noShip: true}), valueOfKRW, 'expense').total, 9000, '배송비 제외: 합계도 품목만');
  eq(L.filterEntries(list, {period: 'all', today: TODAY}).length, 4, '배송비 제외: 끄면 그대로');
  ok(L.isShipEntry(list[2]) && !L.isShipEntry(list[0]), '배송비 제외: isShipEntry');
})();

/* ── 주문내역 복붙 파서 ─────────────────────── */
(function () {
  var livers = [
    {key: 'hibachi_mana', ja: '緋八マナ', ko: '히바치 마나', en: 'Hibachi Mana', aliases: ['히바치 마나', '緋八マナ', 'Hibachi Mana', '히바치', '마나']},
    {key: 'watarai_hibari', ja: '渡会雲雀', ko: '와타라이 히바리', en: 'Watarai Hibari', aliases: ['와타라이 히바리', '渡会雲雀', 'Watarai Hibari', '히바리', 'Hibari']}
  ];
  var jp = [
    'ご注文ありがとうございます',
    '注文番号: SN000014090965',
    '注文日: 2026年12月10日',
    '商品名: にじさんじ マスコット 緋八マナ',
    '商品金額 ¥6,000',
    '送料 682円',
    '合計 ¥6,682'
  ].join('\n');
  var r = L.parseOrderText(jp, livers);
  eq(r.date, '2026-12-10', '주문파서: 日付');
  eq(r.orderNo, 'SN000014090965', '주문파서: 주문번호');
  eq(r.cur, 'JPY', '주문파서: 통화');
  near(r.amount, 6000, '주문파서: 총액-배송비 = 본품');
  near(r.localShip, 682, '주문파서: 현지배송비 분리');
  eq(r.place, '니지스토어', '주문파서: 구매처');
  ok(r.title.indexOf('マスコット') >= 0, '주문파서: 품목');
  eq(r.livers.length, 1, '주문파서: 라이버 1명');
  eq(r.livers[0].key, 'hibachi_mana', '주문파서: 라이버 매칭');

  var kr = '[번개장터] 거래 알림\n주문번호 P1234567890123\n2026/12/09\n상품명: 히바리 아크릴 스탠드\n상품 금액 25,000원\n배송비 3,000원\n총액 28,000원';
  var k = L.parseOrderText(kr, livers);
  eq(k.date, '2026-12-09', '주문파서: 원화 날짜');
  eq(k.orderNo, 'P1234567890123', '주문파서: P 주문번호');
  eq(k.cur, 'KRW', '주문파서: 원화');
  near(k.amount, 25000, '주문파서: 원화 본품');
  near(k.localShip, 3000, '주문파서: 원화 배송비');
  eq(k.place, '번장', '주문파서: 번개장터');
  eq(k.livers[0].key, 'watarai_hibari', '주문파서: 별칭 히바리');

  var usd = 'Order confirmation\nOrder number SHOP-2026121012\nDate: 2026-12-01\nItem: Nijisanji acrylic stand (Hibari)\nSubtotal $14.07\nShipping $6.00\nTotal $20.07';
  var u = L.parseOrderText(usd, livers);
  eq(u.cur, 'USD', '주문파서: 달러');
  near(u.amount, 14.07, '주문파서: 소계를 총액과 헷갈리지 않음');
  near(u.localShip, 6, '주문파서: 달러 배송비');
  eq(u.orderNo, 'SHOP-2026121012', '주문파서: 영문 주문번호');

  var intl = '2026.12.03\n商品: にじさんじ 缶バッジ\n商品代金 3,600円\n海外配送料 ¥2,000\n合計 ¥5,600';
  var i = L.parseOrderText(intl, livers);
  near(i.amount, 3600, '주문파서: 해외배송비도 본품에서 뺀다');
  near(i.intlShip, 2000, '주문파서: 해외배송비 분리');

  var empty = L.parseOrderText('', livers);
  eq(empty.amount, 0, '주문파서: 빈 글은 0');
  eq(empty.date, '', '주문파서: 빈 글 날짜 없음');
})();

/* ── 한 주문 안의 부대비용(현지·해외배송비·수수료) ─────── */
(function () {
  var e = E({
    amount: 1000, cur: 'JPY', rate: 9, usdRate: 1450, livers: ['a'],
    localShipping: {amount: 682, currency: 'JPY'},
    intlShipping: {amount: 2, currency: 'USD'},
    fee: {amount: 3000, currency: 'KRW'}
  });
  eq(e.localShipping, {amount: 682, currency: 'JPY'}, '부대비용: 현지배송 저장');
  eq(e.fee, {amount: 3000, currency: 'KRW'}, '부대비용: 수수료 저장');
  var t = L.entryTotals(e, 'KRW');
  near(t.goods, 9000, '부대비용: 본품');
  near(t.ship, 682 * 9 + 2 * 1450, '부대비용: 배송비 합(엔+달러)');
  near(t.fee, 3000, '부대비용: 수수료');
  near(t.total, 9000 + 682 * 9 + 2 * 1450 + 3000, '부대비용: 합계');
  near(L.entryTotalIn(e, 'KRW', {excludeShipping: true}), 9000 + 3000, '부대비용: 배송비 제외 합계');

  var rows = L.groupByLiver([e], valueOfKRW, 'expense', {cur: 'KRW'});
  eq(rows.map(function (r) { return r.key; }), ['a', ''], '부대비용: 본품은 라이버, 부대비용은 기타');
  near(rows.find(function (r) { return r.key === 'a'; }).value, 9000, '부대비용: 라이버 몫은 본품만');
  near(rows.find(function (r) { return r.key === ''; }).value, 682 * 9 + 2 * 1450 + 3000, '부대비용: 기타에 배송비+수수료');

  var rowsNoShip = L.groupByLiver([e], valueOfKRW, 'expense', {cur: 'KRW', excludeShipping: true});
  near(rowsNoShip.find(function (r) { return r.key === ''; }).value, 3000, '부대비용: 배송비 제외면 기타에 수수료만');

  /* 유닛별도 부대비용은 기타로 */
  var ur = L.groupByUnit([e], valueOfKRW, 'expense', function (k) { return k === 'a' ? 'u:x' : ''; }, {cur: 'KRW'});
  eq(ur.map(function (r) { return r.key; }), ['u:x', ''], '부대비용: 유닛별 — 본품은 유닛, 부대비용은 기타');

  /* 값이 0/없는 항목은 저장하지 않는다 */
  var z = E({amount: 1000, localShipping: {amount: 0, currency: 'JPY'}, fee: null});
  ok(z.localShipping === undefined && z.fee === undefined, '부대비용: 0·빈 값은 생략');

  /* 달력 날짜 합계도 부대비용 포함 */
  var dm = L.dayMap([e], function (x) { return L.entryTotalIn(x, 'KRW'); });
  near(dm['2026-12-10'].value, 9000 + 682 * 9 + 2 * 1450 + 3000, '부대비용: 날짜 합계에 포함');

  /* 기존 단독 배송비 건도 배송비 제외 필터에서 빠진다 */
  var legacy = E({category: '현지배송비', amount: 5000, livers: []});
  near(L.filterEntries([e, legacy], {period: 'all', today: TODAY, excludeShipping: true}).length, 1, '부대비용: 단독 배송비 건도 제외');
})();


/* ── v114: 유닛 공통 분류(unassignedCommon · commonUnit) ── */
(function () {
  /* 저장·복원에서 필드가 살아남는다 */
  var e = E({unassignedCommon: true, commonUnit: 'ROF-MAO', livers: []});
  ok(e.unassignedCommon === true, '공통: normEntry 가 unassignedCommon 보존');
  eq(e.commonUnit, 'ROF-MAO', '공통: normEntry 가 commonUnit 보존');
  ok(E({unassignedCommon: false}).unassignedCommon === undefined, '공통: false 는 필드를 남기지 않음');

  /* 백업 병합에서도 잃지 않는다 */
  var m = L.mergeEntries(
    [E({id: 'c1', unassignedCommon: true, commonUnit: 'ROF-MAO', livers: [], updatedAt: '2026-12-10T00:00:00.000Z'})],
    [E({id: 'c1', unassignedCommon: true, commonUnit: 'ROF-MAO', livers: [], updatedAt: '2026-12-10T01:00:00.000Z'})], {}
  );
  ok(m[0].unassignedCommon === true && m[0].commonUnit === 'ROF-MAO', '공통: 병합에서 필드 보존');
  var bk = L.readBackup({ledger: [{id: 'c2', date: '2026-11-16', title: 'x', amount: 12300, cur: 'JPY',
    livers: [], unassignedCommon: true, commonUnit: 'ROF-MAO'}]});
  ok(bk.entries[0].unassignedCommon === true, '공통: 백업에서 읽어도 보존');

  /* 총 지출·월 합계·달력에는 그대로 들어간다 */
  var c = E({id: 'cc', amount: 12300, livers: [], unassignedCommon: true, commonUnit: 'ROF-MAO'});
  near(L.sums([c], valueOfKRW, 'expense').total, 12300 * 9, '공통: 총 지출에 포함');
  var dm = L.dayMap([c], valueOfKRW);
  near(dm['2026-12-10'].value, 12300 * 9, '공통: 달력 일별 합계에 포함');

  /* 라이버별 차트에서는 COMMON_KEY 한 줄 */
  var rows = L.groupByLiver([c], valueOfKRW, 'expense', {});
  eq(rows.map(function (r) { return r.key; }), ['__common'], '공통: 차트에 COMMON_KEY 한 줄');
  near(rows[0].value, 12300 * 9, '공통: 차트 금액');
  eq(rows[0].count, 1, '공통: 건수 1');

  /* 부대비용도 같은 줄로 모인다 */
  var c2 = E({id: 'cc2', amount: 10000, livers: [], unassignedCommon: true,
    localShipping: {amount: 500, currency: 'JPY'}, fee: {amount: 300, currency: 'JPY'}});
  var rows2 = L.groupByLiver([c2], valueOfKRW, 'expense', {cur: 'KRW'});
  eq(rows2.map(function (r) { return r.key; }), ['__common'], '공통: 부대비용도 COMMON_KEY 로');
  near(rows2[0].value, (10000 + 500 + 300) * 9, '공통: 부대비용 포함 금액');

  /* 정렬: 보통 라이버 → 유닛 공통 → 기타 */
  var mixed = [
    E({id: 'a1', livers: ['mana'], amount: 1000}),
    E({id: 'a2', livers: [], amount: 5000}),
    E({id: 'a3', livers: [], amount: 100, unassignedCommon: true, commonUnit: 'ROF-MAO'})
  ];
  eq(L.groupByLiver(mixed, valueOfKRW, 'expense', {}).map(function (r) { return r.key; }),
    ['mana', '__common', ''], '공통: 유닛 공통은 기타 바로 위');

  /* 분류를 마치면(unassignedCommon 없이 livers) 라이버 행으로 간다 */
  var done = E({id: 'd1', amount: 12300, livers: ['a', 'b'], splits: {a: 4100, b: 8200}, commonUnit: 'ROF-MAO'});
  var rows3 = L.groupByLiver([done], valueOfKRW, 'expense', {});
  eq(rows3.map(function (r) { return r.key; }).sort(), ['a', 'b'], '공통: 분류 뒤에는 라이버별로 이동');
  ok(rows3.every(function (r) { return r.key !== '__common'; }), '공통: 분류 뒤 COMMON_KEY 사라짐');

  /* 미분류가 없으면 차트에 빈 줄도 없다 */
  var rows4 = L.groupByLiver([E({id: 'x1', livers: ['mana']})], valueOfKRW, 'expense', {});
  ok(rows4.every(function (r) { return r.key !== '__common'; }), '공통: 미분류 없으면 줄 없음');

  /* commonUnit 은 40자까지만 */
  eq(L.normEntry({id: 'long', date: '2026-12-10', commonUnit: 'x'.repeat(60)}).commonUnit.length, 40, '공통: commonUnit 40자 제한');
})();


for (const line of __log) console.log(line);
console.log(`
${__fail.length ? '✗' : '✓'} ${__pass} passed, ${__fail.length} failed`);
if (__fail.length) process.exit(1);
