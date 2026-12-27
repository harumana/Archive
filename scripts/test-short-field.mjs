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

const { isShortOrClip, isShort, isClip, ytTypeOf, isLiveArchive } = await import('../src/services/channel-model.js');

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
ok(isShortOrClip({ duration: '1:00', title: '60초 정각' }) === true,
  '2-2 60초 정각은 쇼츠');
ok(isShortOrClip({ duration: '1:01', title: '61초 일반 영상' }) === false,
  '2-2b 60초 초과는 쇼츠 아님(65초 폴백 제거)');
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

/* ── 4. 60초 이하 예외 키워드 — 쇼츠 아님 ──────────────────── */
const exc1 = { duration: '0:28', title: '【歌ってみた】ホムンクルス／風楽奏斗 cover' };
ok(isShort(exc1) === false && isShortOrClip(exc1) === false, '4-1 0:28 歌ってみた cover → 쇼츠 아님');
ok(isShort({ duration: '0:40', title: '「叶 2nd LIVE 孤独 -solitude-」ティザー映像' }) === false, '4-2 0:40 티저 → 쇼츠 아님');
ok(isShort({ duration: '0:42', title: '【告知PV】2026年12月「ウィンターデート2026ボイス」' }) === false, '4-3 0:42 告知PV → 쇼츠 아님');
ok(isShort({ duration: '0:34', title: 'メメント - VACHSS Music Video' }) === false, '4-4 0:34 Music Video → 쇼츠 아님');
ok(isShort({ duration: '0:27', title: '#3SKM #Magic MV' }) === false, '4-5 0:27 MV → 쇼츠 아님');
ok(isShort({ duration: '0:20', title: '「新曲」試聴 / XFD' }) === false, '4-6 0:20 試聴·XFD → 쇼츠 아님');
ok(isShort({ duration: '0:48', title: '#にじさんじスポーツ王決定戦 予告編' }) === false, '4-7 0:48 予告 → 쇼츠 아님');
ok(isShort({ duration: '0:25', title: '「睨めっ娘」ちょっと歌ってみた' }) === false, '4-8 0:25 커버(歌ってみた) → 쇼츠 아님');
ok(isShort({ duration: '0:35', title: 'しゃがめばいけんだこいつｗ【風楽奏斗／にじさんじ】' }) === true, '4-9 0:35 일반 클립 → 쇼츠');
ok(isShort({ duration: '0:42', title: '逆に的な I LOVE YOU 踊ってみた' }) === true, '4-10 0:42 댄스 → 쇼츠');
ok(isShort({ isShort: true, duration: '0:17', title: 'キティ / 歌ってみた【榊ネス】#shorts' }) === true, '4-11 isShort:true 는 예외 키워드여도 쇼츠');

/* ── 5. 클립(切り抜き) 식별 ─────────────────────────────────── */
ok(isClip({ title: '【にじさんじ/叶/切り抜き】面白いシーン' }) === true, '5-1 /切り抜き → 클립');
ok(isClip({ title: '【ChroNoiR公式切り抜き】爆笑シーン' }) === true, '5-2 공식切り抜き → 클립');
ok(isClip({ title: '【甲斐田晴切抜き】まとめ' }) === true, '5-3 切抜き → 클립');
ok(isClip({ title: 'きりぬき ハイライト' }) === true, '5-4 きりぬき → 클립');
ok(isClip({ title: '【長期】雑談' }) === false, '5-5 일반 방송은 클립 아님');
ok(isClip({ title: '【演奏切り抜き】弾き語り Full', duration: '3:20' }) === false, '5-6 演奏切り抜き 65초 초과는 클립 아님');

/* ── 6. YouTube 공식 유형 ytType (UUSH·UULV·UULF) 최우선 ─────── */
ok(ytTypeOf({ ytType: 'short' }) === 'short' && ytTypeOf({ ytType: 'live' }) === 'live'
  && ytTypeOf({ ytType: 'video' }) === 'video', '6-1 ytType short/live/video 인식');
ok(ytTypeOf({ ytType: 'weird' }) === '' && ytTypeOf({}) === '' && ytTypeOf(null) === '', '6-2 모르는 값·없음은 빈 문자열');
ok(isShort({ ytType: 'short', duration: '2:50', title: '長い쇼츠 #shorts' }) === true,
  '6-3 공식 UUSH(short) 는 길이 2:50 이어도 쇼츠');
ok(isShort({ ytType: 'short', duration: '0:40', title: '【MV】ティザー 歌ってみた' }) === true,
  '6-4 공식 UUSH 는 예외 키워드·제목과 무관하게 쇼츠');
ok(isShort({ ytType: 'video', duration: '0:45', title: '짧은 일반 영상' }) === false,
  '6-5 공식 UULF(video) 는 60초 이하라도 쇼츠 아님');
ok(isShort({ ytType: 'live', duration: '0:40', title: '#short 생방 다시보기' }) === false,
  '6-6 공식 UULV(live) 는 제목 #short여도 쇼츠 아님');
ok(isShort({ ytType: 'video', isShort: true, duration: '1:00', title: 'ytType 이 isShort 필드보다 우선' }) === false,
  '6-7 공식 유형이 isShort 필드보다 우선');
ok(isShort({ duration: '0:45', title: 'ytType 없는 과거 영상' }) === true,
  '6-8 ytType 없는 영상은 기존 추정 폴백');
ok(isShort({ isShort: true, duration: '12:34', title: 'ytType 없는 옛 쇼츠', ytType: '' }) === true,
  '6-9 ytType 빈 문자열은 없는 것으로 보고 폴백');
ok(isLiveArchive({ ytType: 'live' }) === true && isLiveArchive({ ytType: 'video' }) === false
  && isLiveArchive({ ytType: 'short' }) === false && isLiveArchive({}) === false, '6-10 isLiveArchive 는 UULV 만');
ok(isClip({ ytType: 'short', title: '【切り抜き】쇼츠 클립' }) === true
  && isClip({ ytType: 'video', title: '【切り抜き】클립' }) === true
  && isClip({ ytType: 'live', title: '【切り抜き】' }) === true,
  '6-11 클립(切り抜き) 판별은 기존 제목 규칙 그대로');
ok(isShortOrClip({ ytType: 'video', duration: '0:45', title: '짧은 일반 영상' }) === false,
  '6-12 쇼츠/클립 끄기 필터에도 공식 유형 반영');

if (fail.length) {
  console.error(`\n쇼츠 필드 테스트 실패 ${fail.length}건 / 통과 ${pass}건`);
  fail.forEach(f => console.error('  ✗ ' + f));
  process.exit(1);
}
console.log(`쇼츠 필드 테스트 통과 ${pass}건`);
