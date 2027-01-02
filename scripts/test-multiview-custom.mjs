/**
 * v2.4.0 커스텀 멀티뷰 — 붙여넣은 유튜브 링크 파싱·워커 /video 응답 → 시작 시각 오프셋
 * 자동 계산·Holodex URL·±1/±10초 보정·레일(채널) 필터·보관함 링크(bg_clips) 저장 테스트.
 *
 * Run: npm test  (node scripts/test-multiview-custom.mjs)
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const readJSON = rel => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

/* ── 브라우저 없이 services 를 불러오기 위한 최소 스텁 ── */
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
  body: stubEl(), documentElement: stubEl(), head: stubEl(),
};
globalThis.window = globalThis;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
const LS = new Map();
globalThis.localStorage = {
  getItem: k => (LS.has(k) ? LS.get(k) : null),
  setItem: (k, v) => { LS.set(k, String(v)); },
  removeItem: k => { LS.delete(k); },
  key: i => Array.from(LS.keys())[i] ?? null,
  get length() { return LS.size; },
};
globalThis.fetch = (u) => {
  const s = String(u);
  if (s.includes('tag-rules.json')) return Promise.resolve({ ok: true, json: () => Promise.resolve(readJSON('data/tag-rules.json')) });
  if (s.includes('nijisanji-livers.json')) return Promise.resolve({ ok: true, json: () => Promise.resolve(readJSON('data/nijisanji-livers.json')) });
  const m = s.match(/data\/(channels|guests)\/([^?]+\.json)/);
  if (m) {
    const f = path.join(ROOT, 'data', m[1], m[2]);
    if (fs.existsSync(f)) return Promise.resolve({ ok: true, json: () => Promise.resolve(JSON.parse(fs.readFileSync(f, 'utf8'))) });
  }
  return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
};

const { loadTagRules } = await import('../src/services/tags.js');
const { loadLiverDict } = await import('../src/services/liver-dict.js');
const { S } = await import('../src/core/store.js');
const MV = await import('../src/services/multiview.js');
const P = await import('../src/services/playlists.js');
await loadTagRules();
await loadLiverDict();

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra !== undefined ? ' — ' + JSON.stringify(extra) : ''));
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* ── 1) 붙여넣은 글에서 유튜브 영상 ID 뽑기 ── */
const A = 'AAAAAAAAAAA', B = 'BBBBBBBBBBB', C = 'CCCCCCCCCCC', D = 'DDDDDDDDDDD';
ok(eq(MV.extractYouTubeIds(`https://www.youtube.com/watch?v=${A}\nhttps://youtu.be/${B}`), [A, B]), '1-a watch·youtu.be 주소 2개', MV.extractYouTubeIds(`https://www.youtube.com/watch?v=${A}\nhttps://youtu.be/${B}`));
ok(eq(MV.extractYouTubeIds(`https://www.youtube.com/watch?v=${A}&list=PL123&index=3 https://www.youtube.com/live/${B}?si=xyz https://m.youtube.com/shorts/${C} https://www.youtube.com/embed/${D}`), [A, B, C, D]), '1-b watch&list·live·shorts·embed');
ok(eq(MV.extractYouTubeIds(`https://www.youtube.com/watch?si=abc&v=${A}`), [A]), '1-c watch?si=…&v=ID');
ok(eq(MV.extractYouTubeIds(`https://music.youtube.com/watch?v=${A}\n${B}`), [A, B]), '1-d music.youtube · ID 만 쓴 줄');
ok(eq(MV.extractYouTubeIds(`https://www.youtube.com/watch?v=${A}\nhttps://youtu.be/${A} ${A}`), [A]), '1-e 같은 영상 중복 제거');
ok(eq(MV.extractYouTubeIds('그냥 글 https://example.com/x?v=123 https://holodex.net/multiview/abcdefghijk'), []), '1-f 유튜브가 아닌 주소는 무시');
ok(eq(MV.extractYouTubeIds(''), []), '1-g 빈 글');

/* ── 2) 워커 /video 응답 → 시작 시각 오프셋 자동 계산 ── */
const VK = (id, title, chName, chId, actual, sched) => ({
  id, title, chName, chId, status: 'past', liveStatus: 'none', isLive: false,
  start: actual || sched || '', scheduledStartTime: sched || '', actualStartTime: actual || '', actualEndTime: '', durationSec: 6000
});
/* 2026-03-14 #にじエペさい2026 (실제 워커 응답값) — 시작이 1분 남짓씩 다르다 */
const ENPEI = [
  VK('Fct_LKOhUdU', '【#にじエペさい2026】本番いくでーい w/ プティ３サキョ４', 'セラフ・ダズルガーデン', 'UCo7', '2026-03-14T09:01:16Z', '2026-03-14T09:00:00Z'),
  VK('UQZouTH1qpg', '【APEX】 #にじエペさい2026 一番楽しむのは', '風楽奏斗', 'UCka', '2026-03-14T09:02:24Z', '2026-03-14T09:00:00Z'),
  VK('iBU7cK-AE5k', '【APEX】2兆円獲得するぞ', 'Kuzuha Channel', 'UCku', '2026-03-14T09:03:48Z', ''),
  VK('NM-MjIpA1eE', '#にじエペさい2026 | チャカメロ行きますよ。', 'Kanae Channel', 'UCkn', '2026-03-14T09:07:29Z', '2026-03-14T09:15:00Z')
];
const g4 = MV.customMultiviewFromVideos(ENPEI);
ok(!!g4, '2-a 4개 영상 묶음 생성');
ok(eq(g4.cells.map(c => c.id), ['Fct_LKOhUdU', 'UQZouTH1qpg', 'iBU7cK-AE5k', 'NM-MjIpA1eE']), '2-b 시작 시각 오름차순 정렬', g4.cells.map(c => c.id));
ok(g4.cells.every(c => c.exact === true), '2-c actualStartTime 있으면 exact');
ok(g4.t === Math.floor(Date.parse('2026-03-14T09:01:16Z') / 1000), '2-d t = 가장 이른 실제 시작 시각', g4.t);
ok(g4.exact === true && g4.startKnown === true, '2-e exact·startKnown');
ok(eq(g4.cells.map(c => c.offset), [0, 0, 0, 0]), '2-f 초기 오프셋 0');
ok(g4.date === '2026-03-14' && g4.time === '18:01' && g4.clock === '18:01:16', '2-g KST 날짜·시각', [g4.date, g4.time, g4.clock]);
ok(g4.cells[1].chName === '風楽奏斗' && g4.cells[1].chId === 'UCka' && g4.cells[1].title.includes('にじエペさい'), '2-h 제목·채널 채움');
ok(g4.cells.every(c => c.memberId === '' && c.offset === 0), '2-i memberId 는 호출 쪽에서 채운다');

/* 입력 순서가 뒤섞여도 시작 시각 순으로 — 오프셋 배열 순서 = Holodex overlapVideos 순서 */
const gRev = MV.customMultiviewFromVideos([ENPEI[3], ENPEI[0], ENPEI[2], ENPEI[1]]);
ok(eq(gRev.cells.map(c => c.id), g4.cells.map(c => c.id)), '2-j 입력 순서와 무관하게 시작 시각 순');

/* 실제 시작 시각이 없고 예정 시각뿐이면 추정 — 60초 여유 (자동 묶음과 같은 규칙) */
const gSched = MV.customMultiviewFromVideos([
  VK(A, 'a', 'ca', 'u1', '', '2026-03-14T09:00:00Z'),
  VK(B, 'b', 'cb', 'u2', '', '2026-03-14T09:02:00Z')
]);
ok(gSched.exact === false && gSched.t === Math.floor(Date.parse('2026-03-14T09:00:00Z') / 1000) + 60, '2-k 예정 시각만 있으면 exact:false · t = min+60', gSched.t);
ok(gSched.cells.every(c => c.exact === false), '2-l 셀 exact false');

/* 시작 시각이 아예 없는 업로드 영상 — 가장 이른 시작에 맞추고 추정으로 */
const gNoStart = MV.customMultiviewFromVideos([
  VK(C, 'c', 'cc', 'u3', '', ''),
  VK(D, 'd', 'cd', 'u4', '2026-03-14T09:05:00Z', '')
]);
ok(gNoStart.cells[0].start === Math.floor(Date.parse('2026-03-14T09:05:00Z') / 1000), '2-m 시작 시각 없는 셀은 가장 이른 시작으로');
ok(gNoStart.exact === false && gNoStart.t === Math.floor(Date.parse('2026-03-14T09:05:00Z') / 1000) + 60, '2-n 추정 섞이면 t = min+60');

ok(MV.customMultiviewFromVideos([ENPEI[0]]) === null, '2-o 1개면 null');
ok(MV.customMultiviewFromVideos(ENPEI.concat([VK('EEEEEEEEEEE', 'e', 'ce', 'u5', '2026-03-14T09:09:00Z', '')])) === null, '2-p 5개면 null');
ok(MV.customMultiviewFromVideos([{ id: 'bad', title: 'x' }, ENPEI[0]]) === null, '2-q 11자 영상 ID 가 아닌 건 버린다');

/* ── 3) 저장 레코드 (bg_clips 링크) ── */
const rec4 = MV.customMultiviewRecord(g4, '2027-01-02T07:00:00.000Z');
ok(rec4.id === 'mvc_Fct_LKOhUdU_NM-MjIpA1eE_UQZouTH1qpg_iBU7cK-AE5k', '3-a id = mvc_ + 정렬한 영상 id', rec4.id);
ok(rec4.kind === 'multiview' && rec4.playlists.length === 0 && rec4.starred === false, '3-b 링크 레코드 기본값');
ok(rec4.thumb === 'https://i.ytimg.com/vi/Fct_LKOhUdU/mqdefault.jpg', '3-c 썸네일은 첫 셀');
ok(rec4.customMv && rec4.customMv.v === 1 && rec4.customMv.cells.length === 4 && rec4.customMv.t === g4.t, '3-d customMv 저장');
ok(rec4.addedAt === '2027-01-02T07:00:00.000Z' && rec4.updatedAt === rec4.addedAt, '3-e addedAt/updatedAt');
ok(MV.isCustomMultiview(rec4) === true && MV.isCustomMultiview({ id: 'mv_a_b', url: 'x' }) === false && MV.isCustomMultiview(null) === false, '3-f isCustomMultiview');
ok(MV.customMultiviewRecord(gSched, '2027-01-02T07:00:00.000Z').customMv.date === '2026-03-14', '3-g 시작 시각에서 날짜');
const noStartRec = MV.customMultiviewRecord(gNoStart, '2027-01-02T07:00:00.000Z');
ok(noStartRec.customMv.date === '2026-03-14', '3-h 시작 시각 없어도 date 있음');
const recNoDate = MV.customMultiviewRecord(MV.customMultiviewFromVideos([
  { id: A, title: 'a', chName: 'ca', chId: 'u1' }, { id: B, title: 'b', chName: 'cb', chId: 'u2' }
]), '2027-01-02T07:00:00.000Z');
ok(recNoDate && recNoDate.customMv.date === '2027-01-02' && recNoDate.customMv.time === '07:00', '3-i 시작 시각이 전혀 없으면 만든 시각을 날짜로', recNoDate && recNoDate.customMv);

/* ── 4) Holodex URL · ±1/±10초 보정 ── */
const urlPortrait4 = MV.customMultiviewUrl(rec4, true);
ok(urlPortrait4 === `https://holodex.net/multiview/${encodeURIComponent('AAMMFct_LKOhUdU,MAMMUQZouTH1qpg,AMMMiBU7cK-AE5k,MMMMNM-MjIpA1eE')}?t=${g4.t}&offsets=0,0,0,0`, '4-a 4시점 2×2 레이아웃 URL', urlPortrait4);

const rec2 = MV.customMultiviewRecord(MV.customMultiviewFromVideos([
  VK(A, 'a', 'ca', 'u1', '2026-03-14T09:01:16Z', ''),
  VK(B, 'b', 'cb', 'u2', '2026-03-14T09:01:43Z', '')
]), '2027-01-02T07:00:00.000Z');
const urlP2 = MV.customMultiviewUrl(rec2, true);
const urlL2 = MV.customMultiviewUrl(rec2, false);
ok(urlP2 === `https://holodex.net/multiview/${encodeURIComponent(`AAMY${A},MAMY${B}`)}?t=${Math.floor(Date.parse('2026-03-14T09:01:16Z') / 1000)}&offsets=0,0`, '4-b v2.4.6: 2시점 기본은 좌우 2분할(AAMY,MAMY)', urlP2);
ok(urlL2.includes(encodeURIComponent(`AAMY${A},MAMY${B}`)), '4-c 가로 2시점은 좌우(AAMY,MAMY)', urlL2);
/* 저장한 레이아웃(상하 2분할)이 커스텀 URL 에 반영된다 */
MV.saveMultiviewLayoutState(rec2.id, {layout: 'tb'});
const urlTb2 = MV.customMultiviewUrl(rec2, true);
ok(urlTb2 === `https://holodex.net/multiview/${encodeURIComponent(`AAYM${A},AMYM${B}`)}?t=${Math.floor(Date.parse('2026-03-14T09:01:16Z') / 1000)}&offsets=0,0`, '4-b2 저장한 상하 2분할 레이아웃 → AAYM,AMYM', urlTb2);
MV.saveMultiviewLayoutState(rec2.id, {layout: ''});

const before = rec2.updatedAt;
ok(MV.adjustCustomMultiview(rec2, 1, 10) === true, '4-d 두 번째 영상 +10초');
ok(rec2.customMv.cells[1].offset === 10 && rec2.customMv.cells[0].offset === 0, '4-e offset 저장');
ok(rec2.url.endsWith('?t=' + Math.floor(Date.parse('2026-03-14T09:01:16Z') / 1000) + '&offsets=0,10'), '4-f 보정값이 URL offsets 에', rec2.url);
ok(rec2.updatedAt >= before, '4-g updatedAt 갱신');
MV.adjustCustomMultiview(rec2, 1, -1);
MV.adjustCustomMultiview(rec2, 1, 1);
ok(rec2.customMv.cells[1].offset === 10, '4-h −1/ +1 왕복');
MV.adjustCustomMultiview(rec2, 0, -10);
ok(rec2.customMv.cells[0].offset === -10, '4-i 첫 영상 −10초');
ok(MV.adjustCustomMultiview(rec2, 5, 1) === false, '4-j 없는 셀 인덱스는 false');
for (let i = 0; i < 100; i++) MV.adjustCustomMultiview(rec2, 0, 10);
ok(rec2.customMv.cells[0].offset === MV.CUSTOM_MV_OFFSET_LIMIT, '4-k 오프셋 상한 고정', rec2.customMv.cells[0].offset);
const u3 = MV.customMultiviewUrl(rec2, true);
ok(u3.endsWith('&offsets=' + MV.CUSTOM_MV_OFFSET_LIMIT + ',10'), '4-l 보정 후 URL offsets 순서 = 셀 순서', u3);

/* ── 5) 즐겨찾기 — 같은 bg_clips 레코드의 playlists 로 토글 ── */
S.clipItems = [rec4, rec2];
ok(P.addToList('star', 'c:' + rec4.id) === true && rec4.playlists.includes('star') && rec4.starred === true, '5-a 즐겨찾기 담기');
ok(P.removeFromList('star', 'c:' + rec4.id) === true && rec4.playlists.length === 0 && rec4.starred === false, '5-b 즐겨찾기 빼기');
ok(P.inboxTotalCount() === 0, '5-c 목록에 안 담긴 커스텀 멀티뷰는 보관함 개수에 안 세진다', P.inboxTotalCount());
P.addToList('star', 'c:' + rec4.id);
ok(P.inboxTotalCount() === 1 && P.playlistCounts('star').link === 1, '5-d 즐겨찾기 담으면 보관함에 링크 1', P.inboxTotalCount());

/* ── 6) 레일(채널) 필터 — 실제 아카이브 데이터로 ── */
const chMeta = readJSON('data/channels.json');
S.channels = chMeta.channels;
S.chMap = {};
chMeta.channels.forEach(c => { S.chMap[c.id] = c; });
const poolMap = new Map();
for (const dir of ['channels', 'guests']) {
  for (const f of fs.readdirSync(path.join(ROOT, 'data', dir))) {
    if (!f.endsWith('.json')) continue;
    const doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', dir, f), 'utf8'));
    (doc.items || []).forEach(it => { if (it && it.id && !poolMap.has(it.id)) poolMap.set(it.id, it); });
  }
}
S.items = poolMap;
const POOL = Array.from(poolMap.values());
const phA = poolMap.get('_lWfZdrDgJ8');
const phG = phA ? MV.multiviewGroup(phA, POOL) : null;
ok(!!phG, '6-a 실제 12.25 Phasmophobia 묶음');
ok(MV.multiviewGroupInRail(phG, 'kanato') === true, '6-b 카나토 고르면 카나토 묶음');
ok(MV.multiviewGroupInRail(phG, 'seraph') === true, '6-c 세라프 고르면');
ok(MV.multiviewGroupInRail(phG, 'voltaction') === true, '6-d 유닛 VOLTACTION 고르면 소속 묶음');
ok(MV.multiviewGroupInRail(phG, 'mana') === false, '6-e 마나 고르면 안 뜬다');
ok(MV.multiviewGroupInRail(phG, 'all') === true, '6-f 전체는 항상');

/* 커스텀 레코드 — memberId(채널 id) · chId(유튜브 채널 id) 로 맞춘다 */
const cRec = MV.customMultiviewRecord(MV.customMultiviewFromVideos([
  VK(A, 'a', '風楽奏斗 / Fura Kanato', 'UCC7rRD6P7RQcx0hKv9RQP4w', '2026-03-14T09:01:16Z', ''),
  VK(B, 'b', '외부 채널', 'UC_external_0000000000', '2026-03-14T09:01:43Z', '')
]), '2027-01-02T07:00:00.000Z');
cRec.customMv.cells[0].memberId = 'kanato';
ok(MV.customMultiviewInRail(cRec, 'kanato') === true, '6-g 커스텀 memberId 카나토');
ok(MV.customMultiviewInRail(cRec, 'mana') === false, '6-h 커스텀 마나 아님');
ok(MV.customMultiviewInRail(cRec, 'all') === true, '6-i 커스텀 전체');
const cRecYt = MV.customMultiviewRecord(MV.customMultiviewFromVideos([
  VK(A, 'a', 'a', 'UCC7rRD6P7RQcx0hKv9RQP4w', '2026-03-14T09:01:16Z', ''),
  VK(B, 'b', 'b', 'UC_external_0000000000', '2026-03-14T09:01:43Z', '')
]), '2027-01-02T07:00:00.000Z');
ok(MV.customMultiviewInRail(cRecYt, 'kanato') === true, '6-j memberId 없어도 유튜브 채널 id 로 카나토');
ok(MV.customMultiviewInRail(cRecYt, 'seraph') === false, '6-k 다른 멤버는 아님');

console.log(fail.length
  ? 'FAILED\n  ' + fail.join('\n  ')
  : `커스텀 멀티뷰 테스트 통과 — ${pass}건`);
process.exit(fail.length ? 1 : 0);
