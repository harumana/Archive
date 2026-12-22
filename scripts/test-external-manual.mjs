/**
 * 비유튜브 수동 외부 링크(트위캐스 등) · 잠금화면 Media Session 메타데이터 테스트.
 *
 * 외부 링크 항목은 유튜브 임베드 대상이 아니어야 하고(playableVideoId ''), 썸네일이 비면
 * 유튜브 썸네일 주소가 아니라 채널 색 예고 카드로 그려야 하며, 재생 중에는 곡 정보를
 * MediaMetadata 로 넘겨야 한다.
 *
 * Run: npm test (node scripts/test-external-manual.mjs)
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
const mediaSession = { metadata: null, playbackState: '' };
Object.defineProperty(globalThis, 'navigator', {
  value: { mediaSession, wakeLock: null, userAgent: 'node-test' },
  configurable: true
});
globalThis.MediaMetadata = class MediaMetadata {
  constructor(o) { Object.assign(this, o); }
};

const { S } = await import('../src/core/store.js');
S.chMap = { mana: { id: 'mana', name: '마나', alias: '마나', color: '#64C8F0' } };

const { externalVideoId, isExternalManual, isYtUrl, playableVideoId, ytUrlOf } = await import('../src/core/utils/format.js');
const { thumbSrc, isSchedFallbackThumb, hasRealThumb } = await import('../src/services/library.js');
const { setMediaSessionFor, clearMediaSession } = await import('../src/features/player.js');
const cv = await import('../src/services/custom-videos.js');

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra ? ' — ' + extra : ''));
}

/* ── 1. 외부 URL ID ───────────────────────────────────────────── */
const extUrl = 'https://twitcasting.tv/shiro_isumyan/movie/123456789';
const extUrl2 = 'https://twitcasting.tv/shiro_isumyan/movie/987654321';
const extId = externalVideoId(extUrl);
ok(/^[A-Za-z0-9_-]{6,32}$/.test(extId), '1-1 외부 ID는 허용 문자 6~32자', extId);
ok(extId.length !== 11, '1-2 외부 ID는 유튜브 ID 길이(11자)가 아님', extId);
ok(extId === externalVideoId('  ' + extUrl + ' '), '1-3 같은 URL 은 같은 ID(결정적)');
ok(extId !== externalVideoId(extUrl2), '1-4 다른 URL 은 다른 ID');

/* ── 2. 외부 링크 판별 ────────────────────────────────────────── */
ok(isYtUrl('https://www.youtube.com/watch?v=abcdefghijk') === true, '2-1 유튜브 URL');
ok(isYtUrl(extUrl) === false, '2-2 트위캐스 URL 은 유튜브가 아님');
const extItem = {
  id: extId, ch: 'mana', date: '2026-12-22', time: '21:00', title: '트위캐스 방송',
  manual: true, manualUrl: extUrl, manualThumb: '', targets: ['mana'], duration: ''
};
ok(isExternalManual(extItem) === true, '2-3 외부 수동 항목 판별');
ok(isExternalManual({ manual: true, manualUrl: 'https://www.youtube.com/watch?v=abcdefghijk' }) === false,
  '2-4 유튜브 수동 항목은 외부가 아님');
ok(isExternalManual({ id: 'abcdefghijk' }) === false, '2-5 일반 항목은 외부가 아님');
ok(ytUrlOf(extItem) === extUrl, '2-6 ytUrlOf 는 manualUrl 반환');

/* ── 3. 재생 대상 판별(임베드 금지) ───────────────────────────── */
ok(playableVideoId(extItem) === '', '3-1 외부 수동 항목은 재생 가능 ID 없음');
ok(playableVideoId({ id: 'abcdefghijk', manual: true, manualUrl: extUrl }) === '',
  '3-2 ID 가 11자여도 외부 manualUrl 이면 임베드 대상 아님');
ok(playableVideoId({ id: 'abcdefghijk', manual: true, manualUrl: 'https://www.youtube.com/watch?v=abcdefghijk' }) === 'abcdefghijk',
  '3-3 유튜브 수동 항목은 그대로 재생 가능');
ok(playableVideoId({ id: 'abcdefghijk' }) === 'abcdefghijk', '3-4 일반 영상 그대로');

/* ── 4. 썸네일 없는 외부 항목 ─────────────────────────────────── */
const th = thumbSrc(extItem);
ok(th.startsWith('data:image/svg+xml'), '4-1 썸네일 없는 외부 항목은 채널 색 예고 카드', th.slice(0, 32));
ok(!th.includes('i.ytimg.com'), '4-2 유튜브 썸네일 주소를 만들지 않음');
ok(isSchedFallbackThumb(extItem) === true && hasRealThumb(extItem) === false,
  '4-3 썸네일 없는 외부 항목은 달력 예고 카드');
const extWithThumb = Object.assign({}, extItem, { manualThumb: 'https://example.com/thumb.jpg' });
ok(thumbSrc(extWithThumb) === 'https://example.com/thumb.jpg', '4-4 썸네일이 있으면 그대로 사용');
ok(isSchedFallbackThumb(extWithThumb) === false && hasRealThumb(extWithThumb) === true,
  '4-5 썸네일 있는 외부 항목은 실제 썸네일 카드');
const ytManual = { id: 'abcdefghijk', manual: true, manualUrl: 'https://www.youtube.com/watch?v=abcdefghijk', manualThumb: '' };
ok(thumbSrc(ytManual) === 'https://i.ytimg.com/vi/abcdefghijk/mqdefault.jpg',
  '4-6 유튜브 수동 항목 썸네일 기존 동작 유지');

/* ── 5. Media Session 메타데이터 ──────────────────────────────── */
setMediaSessionFor(extItem, null);
ok(mediaSession.metadata && mediaSession.metadata.title === '트위캐스 방송',
  '5-1 외부 항목 제목', mediaSession.metadata && mediaSession.metadata.title);
ok(mediaSession.metadata && mediaSession.metadata.artist === '마나',
  '5-2 아티스트는 채널 한글명', mediaSession.metadata && mediaSession.metadata.artist);
ok(!mediaSession.metadata || !mediaSession.metadata.artwork,
  '5-3 썸네일 URL 이 없으면 artwork 를 넣지 않음');

const ytItem = { id: 'abcdefghijk', ch: 'mana', title: '방송 제목', manual: true, manualUrl: 'https://www.youtube.com/watch?v=abcdefghijk' };
setMediaSessionFor(ytItem, { title: 'オリオンをなぞる', singers: '緋八マナ', orig: '' });
ok(mediaSession.metadata && mediaSession.metadata.title === 'オリオンをなぞる',
  '5-4 곡 구간 재생 시 곡 제목', mediaSession.metadata && mediaSession.metadata.title);
ok(mediaSession.metadata && mediaSession.metadata.artist === '緋八マナ',
  '5-5 가창자 문자열', mediaSession.metadata && mediaSession.metadata.artist);
ok(mediaSession.metadata && Array.isArray(mediaSession.metadata.artwork)
  && mediaSession.metadata.artwork[0].src === 'https://i.ytimg.com/vi/abcdefghijk/mqdefault.jpg',
  '5-6 유튜브 썸네일 URL 은 artwork 로 포함');

setMediaSessionFor(ytItem, null);
ok(mediaSession.metadata && mediaSession.metadata.title === '방송 제목',
  '5-7 구간이 없으면 방송 제목');
setMediaSessionFor(ytItem, { title: '다른 곡', singers: '' });
ok(mediaSession.metadata && mediaSession.metadata.title === '다른 곡', '5-8 다른 곡으로 전환 시 제목 갱신');

clearMediaSession();
ok(mediaSession.metadata === null, '5-9 정지·닫기 시 metadata null');
ok(mediaSession.playbackState === 'none', '5-10 정지 시 playbackState none');

/* ── 6. 외부 링크 저장·조회 ────────────────────────────────────── */
const saved = cv.upsertCustomVideo({
  id: extId, title: '트위캐스 방송', date: '2026-12-22', time: '21:00',
  channelId: 'mana', targetChannels: ['mana'], thumb: '',
  url: extUrl, manual: true, manualUrl: extUrl, duration: '', short: false
}, true);
ok(!!saved && saved.id === extId, '6-1 외부 항목 저장');
ok(saved && saved.url === extUrl && saved.manual === true && saved.manualUrl === extUrl,
  '6-2 url · manual · manualUrl 저장');
ok(saved && saved.title === '트위캐스 방송' && saved.date === '2026-12-22' && saved.time === '21:00'
  && saved.channelId === 'mana' && saved.thumb === '', '6-3 제목·날짜·시각·채널·빈 썸네일');
const item = cv.manualItem(saved);
ok(item.manual === true && item.manualUrl === extUrl && item.id === extId && item.ch === 'mana',
  '6-4 manualItem 이 manual·manualUrl 을 채움');
ok(playableVideoId(item) === '', '6-5 저장된 외부 항목도 임베드 대상 아님');
ok(cv.liveCustomVideos().some(v => v.id === extId), '6-6 달력 목록에 포함');
ok(cv.deleteCustomVideo(extId) === true && !cv.liveCustomVideos().some(v => v.id === extId),
  '6-7 삭제 후 목록에서 빠짐');

if (fail.length) {
  console.error(`\n외부 링크·Media Session 테스트 실패 ${fail.length}건 / 통과 ${pass}건`);
  fail.forEach(f => console.error('  ✗ ' + f));
  process.exit(1);
}
console.log(`외부 링크·Media Session 테스트 통과 ${pass}건`);
