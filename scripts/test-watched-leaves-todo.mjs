/**
 * 시청 완료 → `볼 예정` 자동 제거 테스트.
 *
 * 방송(`toggleWatched`)과 링크/클립(`toggleClipWatched`) 모두 미시청 → 시청 완료로 바뀔 때
 * `볼 예정`(later)에서 빠져야 한다. 즐겨찾기(star)·내 목록은 건드리지 않고, 시청 완료를
 * 해제해 미시청으로 되돌릴 때는 다시 담지 않는다. v2.2.82 이전 `playlists` 없는 링크도 호환.
 *
 * Run: npm test  (node scripts/test-watched-leaves-todo.mjs)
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
Object.defineProperty(globalThis, 'navigator', {value: {userAgent: 'node-test'}, configurable: true});

const { S } = await import('../src/core/store.js');
const { store } = await import('../src/core/storage.js');
const { toggleWatched, isWatched, isTodo } = await import('../src/services/library.js');
const { loadClips, toggleClipWatched, clipById } = await import('../src/services/clips.js');
const P = await import('../src/services/playlists.js');

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra !== undefined ? ' — ' + JSON.stringify(extra) : ''));
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* 방송 픽스처 */
S.items.set('vidW1', {id: 'vidW1', ch: 'mana', date: '2026-12-26', time: '12:00', title: 'W1 방송', duration: '0:40:00'});
S.items.set('vidW2', {id: 'vidW2', ch: 'haru', date: '2026-12-25', time: '21:00', title: 'W2 방송', duration: '0:30:00'});
S.items.set('vidW3', {id: 'vidW3', ch: 'taiga', date: '2026-12-24', time: '20:00', title: 'W3 방송', duration: '0:20:00'});

P.loadPlaylists();
const my = P.createPlaylist('자기 전 라디오');

/* 1. 방송: 시청 완료 → 볼 예정에서 자동 제거, 즐겨찾기·내 목록은 유지 */
P.addToList('later', 'v:vidW1');
P.addToList('star', 'v:vidW1');
P.addToList(my.id, 'v:vidW1');
ok(isTodo('vidW1') && store.getItem('star_vidW1') === '1' && P.isInList(my.id, 'v:vidW1'), '1-0 준비: 볼 예정·즐겨찾기·내 목록에 담김');
toggleWatched('vidW1');
ok(isWatched('vidW1') === true, '1-a 시청 완료로 바뀜');
ok(store.getItem('todo_vidW1') === null && isTodo('vidW1') === false, '1-b 볼 예정(todo_)에서 자동 제거', store.getItem('todo_vidW1'));
ok(P.isInList('later', 'v:vidW1') === false && P.listVideoKeys('later').length === 0, '1-c 볼 예정 목록·개수에서 빠짐', P.listVideoKeys('later'));
ok(store.getItem('star_vidW1') === '1' && P.isInList('star', 'v:vidW1'), '1-d 즐겨찾기(star_)는 그대로');
ok(P.isInList(my.id, 'v:vidW1'), '1-e 내 목록(커스텀)은 그대로');

/* 2. 방송: 시청 완료 해제 → 미시청 복귀, 볼 예정으로 다시 담지 않음 */
toggleWatched('vidW1');
ok(isWatched('vidW1') === false, '2-a 미시청으로 되돌아감');
ok(store.getItem('todo_vidW1') === null && !P.isInList('later', 'v:vidW1'), '2-b 미시청 복귀 시 볼 예정에 재추가 안 함');
ok(P.isInList('star', 'v:vidW1') && P.isInList(my.id, 'v:vidW1'), '2-c 즐겨찾기·내 목록 유지');
ok(P.playlistCounts(my.id).video === 1, '2-d 내 목록 개수 그대로', P.playlistCounts(my.id));

/* 3. 방송: 다시 담고 또 시청 완료 → 또 빠짐 / 볼 예정에 없던 방송은 영향 없음 */
P.addToList('later', 'v:vidW1');
toggleWatched('vidW1');
ok(isWatched('vidW1') && !isTodo('vidW1'), '3-a 다시 담은 뒤에도 시청 완료 시 제거');
P.addToList('star', 'v:vidW2');
toggleWatched('vidW2');
ok(isWatched('vidW2') && store.getItem('todo_vidW2') === null && P.isInList('star', 'v:vidW2'), '3-b 볼 예정에 없던 방송은 시청 완료해도 즐겨찾기만 유지(todo 생성 안 함)');
toggleWatched('vidW2');
ok(!isWatched('vidW2') && store.getItem('todo_vidW2') === null, '3-c 미시청 복귀에도 todo 생성 안 함');

/* 4. 방송: 이미 시청 완료 + 예전 상태로 볼 예정에 남아 있어도 미시청 복귀는 건드리지 않음 */
store.setItem('watched_vidW3', '1');
store.setItem('todo_vidW3', '1');
toggleWatched('vidW3');
ok(!isWatched('vidW3') && store.getItem('todo_vidW3') === '1', '4 이미 있던 todo_ 는 미시청 복귀에서 그대로(재추가 아님)');
store.removeItem('todo_vidW3');
store.removeItem('watched_vidW3');

/* 링크/클립 픽스처 — v2.2.82 이전 playlists 없는 레코드 포함 */
LS.set('bg_clips', JSON.stringify({version: 1, gone: [], items: [
  {id: 'c1', url: 'https://a.example/x', watched: false, starred: true, playlists: ['later', 'star', my.id], addedAt: '2026-12-20T00:00:00.000Z'},
  {id: 'c2', url: 'https://b.example/y', watched: false, starred: false, addedAt: '2026-12-21T00:00:00.000Z'},
  {id: 'c3', url: 'https://c.example/z', watched: true, starred: true, addedAt: '2026-12-22T00:00:00.000Z'},
  {id: 'c4', url: 'https://d.example/w', watched: false, starred: false, playlists: ['later'], addedAt: '2026-12-23T00:00:00.000Z'}
]}));
loadClips();
ok(eq(clipById('c2').playlists, ['later']) && eq(clipById('c3').playlists, ['star']), '5-0 마이그레이션: 옛 링크 c2→볼 예정, c3(시청됨)→즐겨찾기만');

/* 5. 링크: 완료 체크 → later 제거, 즐겨찾기·내 목록 유지 */
ok(toggleClipWatched('c1') === true, '5-a toggleClipWatched 성공');
ok(clipById('c1').watched === true, '5-b watched true');
ok(eq(clipById('c1').playlists, ['star', my.id]), '5-c later 만 빠지고 star·내 목록 유지', clipById('c1').playlists);
ok(clipById('c1').starred === true, '5-d starred 유지');
ok(P.playlistCounts('later').link === 2, '5-e 볼 예정 링크 개수 반영(c2·c4 만)', P.playlistCounts('later'));

/* 6. 링크: 완료 해제 → 미시청 복귀, later 재추가 안 함 */
toggleClipWatched('c1');
ok(clipById('c1').watched === false, '6-a watched false 로 복귀');
ok(eq(clipById('c1').playlists, ['star', my.id]), '6-b 미시청 복귀에도 later 재추가 안 함', clipById('c1').playlists);

/* 7. 볼 예정에만 있던 링크 · 옛 레코드 */
toggleClipWatched('c4');
ok(clipById('c4').watched === true && eq(clipById('c4').playlists, []), '7-a later 만 있던 링크 → 빈 playlists', clipById('c4').playlists);
toggleClipWatched('c4');
ok(clipById('c4').watched === false && eq(clipById('c4').playlists, []), '7-b 해제해도 빈 playlists 유지');
toggleClipWatched('c2');
ok(clipById('c2').watched === true && eq(clipById('c2').playlists, []), '7-c 옛 링크(마이그레이션된 later)도 시청 완료 시 제거', clipById('c2').playlists);
toggleClipWatched('c3');
ok(clipById('c3').watched === false && eq(clipById('c3').playlists, ['star']), '7-d 옛 시청완료 링크 해제 시 later 추가 안 함', clipById('c3').playlists);

/* 8. 아직 마이그레이션 전인 playlists 없는 링크 객체도 호환 */
S.clipItems.push({id: 'c5', url: 'https://e.example/v', watched: false, starred: false, addedAt: '2026-12-24T00:00:00.000Z'});
delete S.clipItems[S.clipItems.length - 1].playlists;
toggleClipWatched('c5');
ok(clipById('c5').watched === true && eq(clipById('c5').playlists, []), '8-a playlists 없던 미시청 링크 → 완료 시 later 남지 않음', clipById('c5').playlists);
ok(toggleClipWatched('no-such-clip') === false, '8-b 없는 링크 id 는 false');

/* 9. 저장 확인 — 바뀐 목록이 localStorage(bg_clips)에 남음 */
const saved = JSON.parse(LS.get('bg_clips'));
const sc1 = saved.items.find(c => c.id === 'c1');
const sc5 = saved.items.find(c => c.id === 'c5');
ok(sc1 && eq(sc1.playlists, ['star', my.id]), '9-a c1 저장 상태에 later 없음', sc1 && sc1.playlists);
ok(sc5 && eq(sc5.playlists, []), '9-b c5 저장 상태 빈 playlists', sc5 && sc5.playlists);
ok(P.playlistCounts('later').link === 0 && P.playlistCounts('later').video === 0, '9-c 볼 예정 비었음', P.playlistCounts('later'));

if (fail.length) {
  console.error('FAIL ' + fail.length + '\n' + fail.map(x => '  - ' + x).join('\n'));
  process.exit(1);
}
console.log('watched-leaves-todo: ' + pass + ' checks passed');
