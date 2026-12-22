/** 일정 카드 썸네일·LIVE 라벨 테스트 — videoId/isLive 있는 외부 출연 일정.
 * 재현: 2026-12-20 22:30 ミューコミVR 게스트 출연 일정은 videoId(VMwvWlmcRKY)와
 * isLive:true 가 있는데도 달력·목록에서 썸네일 없는 '예정' 카드로 떴다.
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
globalThis.matchMedia = () => ({ matches: true, addEventListener() {} });
const LS = new Map();
globalThis.localStorage = {
  getItem: k => (LS.has(k) ? LS.get(k) : null),
  setItem: (k, v) => { LS.set(k, String(v)); },
  removeItem: k => { LS.delete(k); },
  key: i => Array.from(LS.keys())[i] ?? null,
  get length() { return LS.size; }
};
globalThis.fetch = () => Promise.resolve({ ok: false, json: () => Promise.resolve(null), status: 404 });

const { thumbSrc, isSchedFallbackThumb, hasRealThumb } = await import('../src/services/library.js');
const { customFallbackThumb } = await import('../src/core/utils/format.js');

let fail = 0;
const ok = (cond, name) => { console.log((cond ? 'ok' : 'FAIL') + ' - ' + name); if (!cond) fail++; };

const live = { id: 'sched_20261220_2230_reo_mc1242', ch: 'yt_UCcYrL_GQe8X8K2ARhw_Syww',
  date: '2026-12-20', time: '22:30', videoId: 'VMwvWlmcRKY', isLive: true,
  kind: 'etc', isCustom: true, isSchedule: true };
ok(thumbSrc(live) === 'https://i.ytimg.com/vi/VMwvWlmcRKY/mqdefault.jpg', 'videoId 있으면 유튜브 썸네일');
ok(isSchedFallbackThumb(live) === false, 'videoId 있으면 예고 카드 아님');
ok(hasRealThumb(live) === true, '달력 대표 썸네일로 쓸 수 있음');

const noVid = { id: 'sched_x', date: '2999-01-01', time: '19:00', kind: 'etc', isCustom: true, isSchedule: true };
ok(isSchedFallbackThumb(noVid) === true, 'videoId 없으면 기존 예고 카드 유지');
ok(decodeURIComponent(thumbSrc(noVid)).includes('예정'), '미래 일정 라벨은 예정 유지');

const liveNoVid = { ...noVid, date: '2026-12-20', isLive: true };
ok(decodeURIComponent(customFallbackThumb(liveNoVid, '#e88', true)).includes('LIVE'), 'isLive면 라벨 LIVE');

const withThumb = { ...live, thumb: './data/assets/radio-24h-2026.jpg' };
ok(thumbSrc(withThumb) === './data/assets/radio-24h-2026.jpg', '기존 thumb가 videoId보다 우선');

/* 사진 없는 텍스트 스크랩(kind: memo) — 폴백 카드 라벨이 '예정'이 아니라 '스크랩' */
const memoNoPhoto = { id: 'custom_ev_memo_1', date: '2999-01-01', time: '01:12', kind: 'memo', isCustom: true, summary: '아직 안 잤어?' };
const memoFallback = decodeURIComponent(thumbSrc(memoNoPhoto));
ok(memoFallback.includes('스크랩'), '사진 없는 스크랩 폴백 라벨은 스크랩');
ok(!memoFallback.includes('예정'), '사진 없는 스크랩 폴백에 예정 라벨 없음');
const oldMemo = { ...memoNoPhoto, date: '2000-01-01' };
ok(decodeURIComponent(thumbSrc(oldMemo)).includes('스크랩'), '지난 스크랩 폴백 라벨도 스크랩');

process.exit(fail ? 1 : 0);
