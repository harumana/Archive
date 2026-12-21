/**
 * 쇼츠 전용 필드 `isShort: true` 분리 테스트.
 *
 * 수집기가 `/shorts/{vid}` 로 판별한 영상은 실제 길이가 65초를 넘어도(예: 2:50 쇼츠)
 * `isShort: true` 로 쇼츠·클립 취급되고, 기존 데이터(0:59 · #short · manualShort)와
 * `演奏切り抜き` 65초 초과 예외는 그대로 동작해야 한다.
 *
 * Run: npm test  (node scripts/test-short-field.mjs)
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

const { isShortOrClip } = await import('../src/services/channel-model.js');

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra ? ' — ' + extra : ''));
}

/* ── 1. 새 isShort 필드 ───────────────────────────────────────── */
ok(isShortOrClip({ isShort: true, duration: '2:50', title: 'POP制作🛍️ #ろふまお #ROFMAO' }) === true,
  '1-1 isShort:true 면 65초 초과 길이여도 쇼츠');
ok(isShortOrClip({ isShort: true, title: '제목에 표시 없음' }) === true,
  '1-2 isShort:true 는 제목·길이와 무관');
ok(isShortOrClip({ isShort: 'true', duration: '12:34', title: '일반 방송' }) === false,
  '1-3 문자열 "true" 는 isShort 로 보지 않음');
ok(isShortOrClip({ isShort: false, duration: '12:34', title: '일반 방송' }) === false,
  '1-4 isShort:false 일반 방송');

/* ── 2. 기존 기준 하위 호환 ───────────────────────────────────── */
ok(isShortOrClip({ duration: '0:59', title: '백필 전 쇼츠' }) === true,
  '2-1 0:59 길이 폴백 유지');
ok(isShortOrClip({ duration: '1:05', title: '65초 이하' }) === true,
  '2-2 65초 이하 폴백 유지');
ok(isShortOrClip({ title: '방송 #shorts', duration: '1:30' }) === true,
  '2-3 #short 제목 유지');
ok(isShortOrClip({ manual: true, manualShort: true, duration: '12:34', title: '수동' }) === true,
  '2-4 manualShort 유지');

/* ── 3. 클립·연주 커버 예외 유지 ──────────────────────────────── */
ok(isShortOrClip({ duration: '12:34', title: '【切り抜き】雑談ハイライト' }) === true,
  '3-1 切り抜き 클립 숨김 유지');
ok(isShortOrClip({ duration: '12:34', title: '【演奏切り抜き】弾き語り Full' }) === false,
  '3-2 演奏切り抜き 65초 초과 완곡 예외 유지');
ok(isShortOrClip({ duration: '0:40', title: '【演奏切り抜き】弾き語り' }) === true,
  '3-3 65초 이하 演奏切り抜き는 쇼츠로 숨김');
ok(isShortOrClip({ isShort: true, duration: '2:30', title: '【演奏切り抜き】弾き語り' }) === true,
  '3-4 isShort:true 면 演奏切り抜き라도 쇼츠');
ok(isShortOrClip({ duration: '12:34', title: '쿠로노와 정식 방송' }) === false,
  '3-5 일반 정식 영상 보존');

if (fail.length) {
  console.error(`\n쇼츠 필드 테스트 실패 ${fail.length}건 / 통과 ${pass}건`);
  fail.forEach(f => console.error('  ✗ ' + f));
  process.exit(1);
}
console.log(`쇼츠 필드 테스트 통과 ${pass}건`);
