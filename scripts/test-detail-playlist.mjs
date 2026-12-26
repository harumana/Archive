/**
 * 상세 시트 '담을 목록' 패널 HTML 테스트.
 *
 * v2.2.84: 방송 상세 시트에서 사용자가 만든 내 목록(bg_playlists)에 바로 담고 뺄 수 있는
 * 칩 패널(detailPlaylistPanelHtml)을 추가했다.
 * v2.2.85: 바로 위 버튼 줄에 이미 볼 예정(북마크)·즐겨찾기(별) 아이콘이 있어 중복이므로
 * '담을 목록' 패널에서는 볼 예정·즐겨찾기 칩을 빼고 내 목록 칩 + '+ 새 목록'만 보여 준다.
 * 칩은 지금 멤버십(isInList)을 그대로 반영하고, 항목 키는 'v:<영상ID>' 를 쓴다.
 *
 * Run: npm test  (node scripts/test-detail-playlist.mjs)
 */
const stubEl = (id) => ({
  id: id || '', value: '', textContent: '', innerHTML: '', hidden: false, style: {}, dataset: {},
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
globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
Object.defineProperty(globalThis, 'navigator', {value: {userAgent: 'node-test'}, configurable: true});

const { S } = await import('../src/core/store.js');
const { store } = await import('../src/core/storage.js');
const P = await import('../src/services/playlists.js');
const { detailPlaylistChipsHtml, detailPlaylistPanelHtml } = await import('../src/features/detail.js');

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra !== undefined ? ' — ' + JSON.stringify(extra) : ''));
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* 픽스처 — 방송 하나, 볼 예정·내 목록 2개(하나엔 담김) */
S.items.set('vidDetail1', {id: 'vidDetail1', ch: 'mana', date: '2026-12-26', time: '12:00', title: '상세 방송', duration: '0:21:00'});
store.setItem('todo_vidDetail1', '1');
store.setItem('star_vidDetail1', '1');
LS.set(P.PL_KEY, JSON.stringify({version: 1, lists: [
  {id: 'pl_radio', name: '자기 전 라디오', createdAt: '2026-12-20T00:00:00Z', items: [{k: 'v:vidDetail1', at: '2026-12-22T00:00:00Z'}]},
  {id: 'pl_work', name: '작업용', createdAt: '2026-12-22T00:00:00Z', items: []}
]}));
P.loadPlaylists();

const key = 'v:vidDetail1';
const chips = detailPlaylistChipsHtml(key);
const order = [...chips.matchAll(/data-dpl="([^"]+)"/g)].map(m => m[1]);
ok(eq(order, ['pl_radio', 'pl_work']), '칩 순서 = 내 목록만(볼 예정·즐겨찾기 없음)', order);
ok(!chips.includes('data-dpl="later"'), '볼 예정 칩 없음 (위 북마크 아이콘과 중복이라 제거)');
ok(!chips.includes('data-dpl="star"'), '즐겨찾기 칩 없음 (위 별 아이콘과 중복이라 제거)');
ok(!chips.includes('볼 예정') && !chips.includes('즐겨찾기'), '볼 예정·즐겨찾기 문구도 없음');
ok(/class="dt-pl-chip on" data-dpl="pl_radio"/.test(chips), '담긴 내 목록 칩은 on');
ok(/class="dt-pl-chip" data-dpl="pl_work"/.test(chips), '빈 내 목록 칩은 off');
ok(chips.includes('id="detailPlNewBtn"') && chips.includes('새 목록'), '인라인 새 목록 칩');
ok(chips.includes('pl_radio" aria-pressed="true">자기 전 라디오</button>'), '목록 이름 표시');

const closed = detailPlaylistPanelHtml({id: 'vidDetail1'}, false);
ok(closed.includes('id="detailPlPanel" hidden'), '닫힌 패널은 hidden');
ok(closed.includes('id="detailPlChips"') && closed.includes('id="detailPlNewIn"') && closed.includes('id="detailPlNewOk"'), '패널 구성 — 칩·새 목록 입력·만들기');
const open = detailPlaylistPanelHtml({id: 'vidDetail1'}, true);
ok(!open.includes('id="detailPlPanel" hidden'), '열린 패널은 hidden 없음');
ok(!open.includes('data-dpl="later"') && !open.includes('data-dpl="star"'), '패널 칩에도 볼 예정·즐겨찾기 없음');

/* 담기/빼기 뒤 상태가 칩에 그대로 반영 */
P.addToList('pl_work', key);
ok(/class="dt-pl-chip on" data-dpl="pl_work"/.test(detailPlaylistChipsHtml(key)), '작업용에 담으면 칩 on');
P.removeFromList('pl_radio', key);
ok(/class="dt-pl-chip" data-dpl="pl_radio"/.test(detailPlaylistChipsHtml(key)), '자기 전 라디오에서 빼면 칩 off');

/* 새 목록을 만들면 칩 목록에 바로 모인다 */
const made = P.createPlaylist('새벽 라디오');
P.addToList(made.id, key);
const after = detailPlaylistChipsHtml(key);
ok(after.includes('새벽 라디오') && after.includes(`data-dpl="${made.id}" aria-pressed="true"`), '새 목록 칩이 바로 담긴 상태로 추가');

/* detail.js 가 내보내는 패널은 항목 키를 'v:' 로 붙인다 */
ok(detailPlaylistPanelHtml({id: 'vidDetail1'}, true).includes(`data-dpl="pl_radio"`), '패널은 영상 키(v:<id>) 멤버십을 읽음');

if (fail.length) {
  console.error(`상세 재생목록 패널 테스트 실패 ${fail.length}건`);
  fail.forEach(f => console.error('  ✗ ' + f));
  process.exit(1);
}
console.log(`detail-playlist: ${pass} checks passed`);
