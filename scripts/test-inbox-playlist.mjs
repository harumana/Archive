/**
 * 보관함 재생목록(Playlist) 저장소 · 기존 링크 마이그레이션 테스트.
 *
 * 재현: v2.2.82 이전 보관함은 `볼 예정`(todo_ 키 + 안 본 링크) · `즐겨찾기`(star_ 키 + 별표 링크)
 * 두 구간뿐이었다. v2.2.83 에서 재생목록 모델(기본 목록 2개 + 내 목록)로 바꾸면서도
 * 예전 `archive-backup.json`·기기 저장(bg_clips)이 그대로 살아나야 한다.
 *
 * Run: npm test  (node scripts/test-inbox-playlist.mjs)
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
const { loadClips, mergeClipsPayload } = await import('../src/services/clips.js');
const P = await import('../src/services/playlists.js');

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra !== undefined ? ' — ' + JSON.stringify(extra) : ''));
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* 방송 인덱스 픽스처 — findItemById 가 찾을 항목 */
S.items.set('vidA', {id: 'vidA', ch: 'mana', date: '2026-12-22', time: '22:00', title: 'A 방송', duration: '1:00:00'});
S.items.set('vidB', {id: 'vidB', ch: 'haru', date: '2026-12-24', time: '21:00', title: 'B 방송', duration: '0:30:00'});

/* 1. 예전 링크 마이그레이션 (playlists 없음) */
LS.set('bg_clips', JSON.stringify({version: 1, gone: [], items: [
  {id: 'c1', url: 'https://a.example/x', watched: false, starred: false, addedAt: '2026-12-20T00:00:00.000Z'},
  {id: 'c2', url: 'https://b.example/y', watched: true, starred: true, addedAt: '2026-12-21T00:00:00.000Z'},
  {id: 'c3', url: 'https://c.example/z', watched: false, starred: true, addedAt: '2026-12-22T00:00:00.000Z'},
  {id: 'c4', url: 'https://d.example/w', watched: true, starred: false, addedAt: '2026-12-19T00:00:00.000Z'}
]}));
loadClips();
const byId = id => S.clipItems.find(c => c.id === id);
ok(eq(byId('c1').playlists, ['later']), '1-a 안 본 링크 → 볼 예정', byId('c1').playlists);
ok(eq(byId('c2').playlists, ['star']), '1-b 별표 링크 → 즐겨찾기', byId('c2').playlists);
ok(eq(byId('c3').playlists, ['later', 'star']), '1-c 안 본 + 별표 링크 → 볼 예정·즐겨찾기 둘 다', byId('c3').playlists);
ok(eq(byId('c4').playlists, []), '1-d 본 비별표 링크는 어느 목록에도 없음', byId('c4').playlists);
const saved = JSON.parse(LS.get('bg_clips'));
ok(saved.items.every(c => Array.isArray(c.playlists)), '1-e 마이그레이션 결과가 저장됨');

/* 2. 드라이브에서 온 옛 링크(playlists 없음)도 합칠 때 채워진다 */
const merged = mergeClipsPayload({version: 1, items: [{id: 'c9', url: 'https://e.example/9', watched: false, starred: true, addedAt: '2026-12-23T00:00:00.000Z'}], gone: []});
ok(merged && eq(byId('c9').playlists, ['later', 'star']), '2 병합된 옛 링크에도 playlists 채움', byId('c9') && byId('c9').playlists);

/* 3. 내 목록 만들기 · 이름 바꾸기 */
P.loadPlaylists();
const l1 = P.createPlaylist('  자기 전 라디오  ');
ok(l1 && l1.id.indexOf('pl_') === 0 && l1.name === '자기 전 라디오', '3-a 새 목록 생성', l1);
ok(P.createPlaylist('   ') === null, '3-b 빈 이름은 거부');
P.loadPlaylists();
ok(P.customLists().length === 1 && P.customLists()[0].name === '자기 전 라디오', '3-c 저장 후 다시 읽어도 유지');
ok(P.renamePlaylist(l1.id, '자기 전 라디오2') && P.customList(l1.id).name === '자기 전 라디오2', '3-d 이름 바꾸기');

/* 4. 기본 목록 담기/빼기 (방송) */
ok(P.addToList('later', 'v:vidA') === true, '4-a 볼 예정에 방송 담기');
ok(store.getItem('todo_vidA') === '1' && P.isInList('later', 'v:vidA'), '4-b 예전 todo_ 키 그대로 사용');
ok(P.addToList('later', 'v:vidA') === false, '4-c 이미 담긴 건 false');
ok(P.addToList('star', 'v:vidB') === true && store.getItem('star_vidB') === '1', '4-d 즐겨찾기는 star_ 키');
ok(P.removeFromList('later', 'v:vidA') === true && store.getItem('todo_vidA') === null, '4-e 빼기 → 키 삭제');

/* 5. 내 목록 담기/빼기 (방송 · 링크) */
ok(P.addToList(l1.id, 'v:vidA') === true, '5-a 내 목록에 방송 담기');
ok(P.addToList(l1.id, 'v:vidB') === true, '5-b 두 번째 방송');
ok(P.addToList(l1.id, 'c:c1') === true, '5-c 내 목록에 링크 담기');
ok(P.addToList(l1.id, 'c:c1') === false, '5-d 같은 링크 중복 false');
ok(P.customList(l1.id).items.length === 2, '5-e 내 목록 items — 방송 2개(링크는 레코드 playlists 에 산다)', P.customList(l1.id).items);
ok(P.addToList(l1.id, 'c:c4') === true && P.isInList(l1.id, 'c:c4'), '5-f 목록에 없던 본 링크도 담을 수 있음');
ok(P.removeFromList(l1.id, 'c:c4') === true && !P.isInList(l1.id, 'c:c4'), '5-g 빼기 → 링크 레코드는 남고 목록에서만 빠짐');
ok(!!byId('c4'), '5-h 링크 레코드 유실 없음');

/* 6. 링크를 기본 목록에 담고 빼면 starred 동기화 */
ok(P.addToList('star', 'c:c1') === true && byId('c1').starred === true, '6-a 링크 → 즐겨찾기 starred true');
ok(P.removeFromList('star', 'c:c1') === true && byId('c1').starred === false, '6-b 링크 빼면 starred false');
ok(eq(byId('c1').playlists, ['later', l1.id]), '6-c 링크가 남은 목록은 볼 예정 + 내 목록', byId('c1').playlists);

/* 7. 목록 안 항목 = 최신순 섞기, 개수 */
const entries = P.playlistEntries(l1.id);
ok(eq(entries.map(e => e.key), ['v:vidB', 'v:vidA', 'c:c1']), '7-a 방송·링크 최신순 섞기', entries.map(e => e.key));
const counts = P.playlistCounts(l1.id);
ok(counts.total === 3 && counts.video === 2 && counts.link === 1, '7-b 방송 n · 링크 m 개수', counts);
ok(P.playlistCounts('later').link === 3, '7-c 볼 예정에 마이그레이션된 링크 포함(c1·c3·c9)', P.playlistCounts('later'));
ok(P.missingVideoCount() === 0, '7-d 인덱스에 있는 방송만 담김');
S.items.set('ghost', {id: 'ghost', date: '2026-01-01', time: '00:00'});
P.addToList(l1.id, 'v:ghost');
S.items.delete('ghost');
ok(P.missingVideoCount() === 1, '7-e 인덱스에 없는 방송은 missing 으로 셈');

/* 8. 내 목록 삭제 → 링크 playlists 에서도 제거 */
ok(P.deletePlaylist(l1.id) === true, '8-a 목록 삭제');
ok(P.customLists().length === 0 && !P.playlistExists(l1.id), '8-b 목록 목록에서 사라짐');
ok(eq(byId('c1').playlists, ['later']), '8-c 링크의 playlists 에서도 빠짐(볼 예정만 남음)', byId('c1').playlists);

/* 9. 전체 항목 수(중복 제거) */
ok(P.inboxTotalCount() === 5, '9 전체 항목 수 — 놓인 항목 중복 1회만(vidB·c1·c2·c3·c9)', P.inboxTotalCount());

/* 10. loadPlaylists 가 깨진 값 방어 */
LS.set('bg_playlists', JSON.stringify({version: 1, lists: [
  {id: 'later', name: '볼 예정(무시)'},
  {id: 'pl_bad'},
  {id: 'pl_ok', name: '정상', items: [{k: 'v:vidA'}, {k: 'bad'}, null]}
]}));
P.loadPlaylists();
ok(P.customLists().length === 1 && P.customLists()[0].id === 'pl_ok', '10-a 기본 목록 id · 깨진 항목 거르기', P.customLists().map(l => l.id));
ok(P.customList('pl_ok').items.length === 1, '10-b 유효 항목만 남음');

/* 11. 링크 전용 기본 폴더 — 멘겐 백업(mengen-backup) · 멀티뷰 모아보기(multiview) */
ok(P.playlistExists('mengen-backup') === true && P.playlistExists('multiview') === true, '11-a 링크 전용 기본 목록 존재');
ok(P.playlistName('mengen-backup') === '멘겐 백업' && P.playlistName('multiview') === '멀티뷰 모아보기', '11-b 이름', [P.playlistName('mengen-backup'), P.playlistName('multiview')]);
ok(P.isDefaultList('mengen-backup') === false && P.isClipList('mengen-backup') === true, '11-c 방송 키 기본 목록(later/star)과 구분');
ok(P.addToList('mengen-backup', 'v:vidA') === false && eq(P.listVideoKeys('mengen-backup'), []), '11-d 방송 키는 링크 전용 폴더에 못 담음');
S.clipItems.push({id: 'c10', url: 'https://holodex.net/multiview/x', title: '멀티뷰 링크', watched: false, starred: false, playlists: [], addedAt: '2026-12-26T00:00:00.000Z', updatedAt: '2026-12-26T00:00:00.000Z'});
ok(P.addToList('mengen-backup', 'c:c10') === true, '11-e 링크를 멘겐 백업에 담기');
ok(eq(byId('c10').playlists, ['mengen-backup']) && byId('c10').starred === false, '11-f 클립 playlists 에만 실리고 starred 는 그대로', byId('c10').playlists);
ok(P.addToList('multiview', 'c:c10') === true && eq(byId('c10').playlists, ['mengen-backup', 'multiview']), '11-g 멀티뷰 모아보기에도 담기');
ok(eq(P.listClipIds('mengen-backup'), ['c10']) && eq(P.listClipIds('multiview'), ['c10']), '11-h 폴더 목록에 링크 포함');
const mvEntries = P.playlistEntries('multiview');
ok(mvEntries.length === 1 && mvEntries[0].type === 'link' && mvEntries[0].clip.id === 'c10', '11-i 폴더 안 항목 = 링크 1건', mvEntries.map(e => e.key));
ok(P.playlistCounts('mengen-backup').link === 1 && P.playlistCounts('mengen-backup').video === 0, '11-j 폴더 건수(링크 1)');
ok(P.removeFromList('mengen-backup', 'c:c10') === true && eq(byId('c10').playlists, ['multiview']), '11-k 멘겐 백업에서만 빼기');
ok(P.removeFromList('multiview', 'c:c10') === true && eq(P.listClipIds('multiview'), []), '11-l 멀티뷰에서도 빼기');
LS.set('bg_playlists', JSON.stringify({version: 1, lists: [
  {id: 'mengen-backup', name: '가짜'}, {id: 'multiview', name: '가짜2'}, {id: 'pl_x', name: '진짜', items: []}
]}));
P.loadPlaylists();
ok(P.customLists().length === 1 && P.customLists()[0].id === 'pl_x', '11-m 링크 전용 기본 id 는 내 목록으로 못 만듦', P.customLists().map(l => l.id));

if (fail.length) {
  console.error('FAIL ' + fail.length + '\n' + fail.map(x => '  - ' + x).join('\n'));
  process.exit(1);
}
console.log('inbox-playlist: ' + pass + ' checks passed');
