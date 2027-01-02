/**
 * Holodex 멀티뷰 싱크 바로가기 — 묶음 판정·레이아웃 인코딩·?t=·?offsets= 테스트.
 *
 * Run: npm test  (node scripts/test-multiview.mjs)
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
  if (s.includes('multiview-extra.json')) return Promise.resolve({ ok: true, json: () => Promise.resolve(readJSON('data/multiview-extra.json')) });
  const m = s.match(/data\/(channels|guests)\/([^?]+\.json)/);
  if (m) {
    const f = path.join(ROOT, 'data', m[1], m[2]);
    if (fs.existsSync(f)) return Promise.resolve({ ok: true, json: () => Promise.resolve(JSON.parse(fs.readFileSync(f, 'utf8'))) });
  }
  return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
};

const { loadTagRules } = await import('../src/services/tags.js');
const { loadLiverDict, LIVER_DICT } = await import('../src/services/liver-dict.js');
const { S } = await import('../src/core/store.js');
const MV = await import('../src/services/multiview.js');
const EXT = await import('../src/services/ext-live.js');
await loadTagRules();
await loadLiverDict();
await MV.loadMultiviewExtra();

/* 실제 아카이브 데이터 전체를 pool 로 적재 (즐겨찾기가 아닌 등록 채널 전체 기준) */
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
const byId = id => poolMap.get(id);

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra ? ' — ' + extra : ''));
}

/* ── 1) 실측 샘플: 2026-12-25 Phasmophobia (VOLTACTION 4인 — v2.4.3 실측 보강으로 4시점) ── */
const phA = byId('_lWfZdrDgJ8');
const phB = byId('MdwJn-TKUBQ');
ok(!!phA && !!phB, 'Phasmophobia 두 영상 존재');
const phG = MV.multiviewGroup(phA, POOL);
ok(!!phG && phG.cells.length === 4, 'Phasmophobia 12/25 4시점 묶음(카나토·세라프·히바리·아키라)', phG ? phG.cells.map(c => c.id).join(',') : 'null');
if (phG) {
  ok(phG.cells.map(c => c.id).join(',') === '_lWfZdrDgJ8,MdwJn-TKUBQ,Z9Warcmb3lo,FTk0jFUwbME', 'Phasmophobia 시작 시각 순서 4시점', phG.cells.map(c => c.id).join(','));
  ok(phG.cells.map(c => c.ch).join(',') === 'kanato,seraph,watarai_hibari,shikinagi_akira', 'Phasmophobia 시점별 ch(개별 채널 키)', phG.cells.map(c => c.ch).join(','));
  ok(phG.starts[0].sec === 1798196487 && phG.starts[1].sec === 1798196503 && phG.starts[2].sec === 1798196531 && phG.starts[3].sec === 1798196534, 'Phasmophobia start_actual 초 실측값 4개', JSON.stringify(phG.starts));
  ok(phG.t === 1798196487, 'Phasmophobia ?t= = 가장 이른 start_actual', String(phG.t));
  ok(phG.offsets.join(',') === '0,0,0,0', 'Phasmophobia offsets=0,0,0,0 (실시간 싱크)', phG.offsets.join(','));
  ok(phG.exact === true, 'Phasmophobia exact=true(실측)' );
  const url = MV.holodexMultiviewUrl(phG);
  ok(url === 'https://holodex.net/multiview/' + encodeURIComponent('AAMM_lWfZdrDgJ8,MAMMMdwJn-TKUBQ,AMMMZ9Warcmb3lo,MMMMFTk0jFUwbME') + '?t=1798196487&offsets=0,0,0,0', 'Phasmophobia Holodex URL 4시점 2×2', url);
}

/* ── 2) 2026-12-13 Portal 2 (하루 × 마나) ── */
const pG = MV.multiviewGroup(byId('JWg_fyOxiFI'), POOL);
ok(!!pG && pG.cells.length === 2, 'Portal2 2시점 묶음', pG ? String(pG.cells.length) : 'null');
if (pG) {
  ok(pG.cells[0].id === 'JWg_fyOxiFI' && pG.cells[1].id === 'zM7oZxKvqdc', 'Portal2 셀 순서', pG.cells.map(c => c.id).join(','));
  ok(pG.t === 1797166886, 'Portal2 ?t=', String(pG.t));
  ok(MV.holodexMultiviewUrl(pG) === 'https://holodex.net/multiview/AAMYJWg_fyOxiFI%2CMAMYzM7oZxKvqdc?t=1797166886&offsets=0,0', 'Portal2 URL', MV.holodexMultiviewUrl(pG));
}

/* ── 3) 2025-01-24 Content Warning (하루 × 마나) ── */
const cwG = MV.multiviewGroup(byId('FIwC5IB2geQ'), POOL);
ok(!!cwG && cwG.cells.length === 2, 'Content Warning 2시점 묶음', cwG ? String(cwG.cells.length) : 'null');
if (cwG) {
  ok(cwG.cells[0].id === 'FIwC5IB2geQ' && cwG.cells[1].id === 'lZgTd8YSU7w', 'Content Warning 셀 순서', cwG.cells.map(c => c.id).join(','));
  ok(cwG.t === 1737716462, 'Content Warning ?t=', String(cwG.t));
  ok(MV.holodexMultiviewUrl(cwG) === 'https://holodex.net/multiview/AAMYFIwC5IB2geQ%2CMAMYlZgTd8YSU7w?t=1737716462&offsets=0,0', 'Content Warning URL', MV.holodexMultiviewUrl(cwG));
}

/* ── 4) 단일 채널 송출 — 2화면 버튼 없음 ── */
ok(MV.multiviewGroup(byId('OEjsSr_AKrE'), POOL) === null, 'OEjsSr_AKrE(단일 채널) 버튼 없음');
ok(MV.multiviewButtonHtml(byId('OEjsSr_AKrE'), POOL, '<svg></svg>') === '', 'OEjsSr_AKrE 버튼 HTML 없음');

/* ── 5) 제외: Among Us · VCR · VALORANT ── */
for (const id of ['PkD5wkqwY8A', 'X94MvvjlCrM', 'ujRkkBGXPe0']) {
  ok(MV.multiviewGroup(byId(id), POOL) === null, `Among Us ${id} 제외`);
  ok(MV.multiviewEligible(byId(id)) === false, `Among Us ${id} eligible false`);
}
const vcr = POOL.find(x => /VCR\s*STORY/i.test(x.title || '') && x.time && x.date && !x.isShort);
ok(!!vcr && MV.multiviewEligible(vcr) === false, 'VCR STORY 제외', vcr && vcr.id);
const valo = POOL.find(x => /VALORANT/i.test(x.title || '') && x.time && x.date && !x.isShort && !x.isCustom);
ok(!!valo && MV.multiviewEligible(valo) === false, 'VALORANT 제외', valo && valo.id);

/* ── 6) OUTLIER(2026-12-15, VΔLZ × すぷれあ = 7인) — 제외 ── */
const outA = byId('GzL1Wtiz6Qc');
ok(!!outA, 'OUTLIER 항목 존재');
ok(MV.multiviewGroup(outA, POOL) === null, 'OUTLIER 7인 합방 제외');
ok(MV.participantEstimate([{ ch: 'x', title: '【OUTLIER】VΔLZ＆すぷれあ' }]) > 4, '제목 유닛명(VΔLZ+すぷれあ) 인원 7 판정');

/* ── 7) FAC2RS 12/25 각자 다른 솔로 방송은 오탐 제외, 12/21 쌍둥이 따로 시점은 묶음 ── */
const facTaiga = byId('b0Hwk-z8tHA'); /* 2026-12-25 21:20 taiga 크리스마스 파티(솔로) */
const facRayon = byId('WJeqLQ2AJ-c'); /* 2026-12-25 21:46 rayon 마리오 파티(솔로) */
ok(MV.multiviewGroup(facTaiga, POOL) === null, 'FAC2RS 12/25 taiga 솔로 오탐 제외');
ok(MV.multiviewGroup(facRayon, POOL) === null, 'FAC2RS 12/25 rayon 솔로 오탐 제외');

const twinA = byId('aPDeV4nVCqM'); /* 2026-12-21 19:00 違う冬のぼくら リュール視点 */
const twinB = byId('8AlSQS5JC88'); /* 2026-12-21 19:00 違う冬のぼくら ロビュスト視点 */
ok(!!twinA && !!twinB, 'FAC2RS 쌍둥이 12/21 양쪽 시점 존재');
const twinG = MV.multiviewGroup(twinA, POOL);
ok(!!twinG && twinG.cells.length === 2, 'FAC2RS 쌍둥이 12/21 같은 채널 2시점 묶음', twinG ? twinG.cells.map(c => c.id).join(',') : 'null');
const twinG2 = MV.multiviewGroup(twinB, POOL);
ok(!!twinG2 && twinG2.cells.length === 2, 'FAC2RS 쌍둥이 12/21 반대 앵커 같은 묶음');

/* ── 8) 레이아웃 인코딩 — 공식 프리셋 포맷 ── */
ok(MV.encodeMultiviewLayout([{ id: 'AAAAAAAAAAA' }, { id: 'BBBBBBBBBBB' }], false) === 'AAMYAAAAAAAAAAA,MAMYBBBBBBBBBBB', '2셀 가로 좌우 프리셋 AAMY,MAMY');
ok(MV.encodeMultiviewLayout([{ id: 'AAAAAAAAAAA' }, { id: 'BBBBBBBBBBB' }], true) === 'AAYMAAAAAAAAAAA,AMYMBBBBBBBBBBB', '2셀 세로 위아래 프리셋 AAYM,AMYM');
ok(MV.encodeMultiviewLayout([{ id: 'AAAAAAAAAAA' }, { id: 'BBBBBBBBBBB' }, { id: 'CCCCCCCCCCC' }, { id: 'DDDDDDDDDDD' }]) ===
  'AAMMAAAAAAAAAAA,MAMMBBBBBBBBBBB,AMMMCCCCCCCCCCC,MMMMDDDDDDDDDDD', '4셀 2x2 공식 좌표(읽기 순서 슬롯 AAMM,MAMM,AMMM,MMMM)');
ok(MV.encodeMultiviewLayout([{ id: 'AAAAAAAAAAA' }, { id: 'BBBBBBBBBBB' }, { id: 'CCCCCCCCCCC' }]) ===
  'AAMYAAAAAAAAAAA,MAMMBBBBBBBBBBB,MMMMCCCCCCCCCCC', '3셀 1+2 공식 프리셋 AAMY,MAMM,MMMM (v2.4.6)');
ok(MV.encodeMultiviewLayoutById('13', ['AAAAAAAAAAA', 'BBBBBBBBBBB', 'CCCCCCCCCCC', 'DDDDDDDDDDD']) ===
  'AAMYAAAAAAAAAAA,MAMIBBBBBBBBBBB,MIMICCCCCCCCCCC,MQMIDDDDDDDDDDD', '4셀 1+3 (왼쪽 1 + 우측 3)');
ok(MV.encodeMultiviewLayout([{ id: 'AAAAAAAAAAA' }]) === '', '1셀은 인코딩 없음');

/* ── 9) 합성 5인 이상 제외 (등록 채널 2개여도 유닛명으로 7인) ── */
const fakeA = { id: 'AAAAAAAAAAA', ch: 'kanato', date: '2026-12-01', time: '21:00', title: '【OUTLIER】VΔLZ×すぷれあ', duration: '1:00:00', status: 'raw', ytType: 'live' };
const fakeB = { id: 'BBBBBBBBBBB', ch: 'seraph', date: '2026-12-01', time: '21:01', title: '【OUTLIER】VΔLZ×すぷれあ 2', duration: '1:00:00', status: 'raw', ytType: 'live' };
ok(MV.participantEstimate([fakeA, fakeB]) >= 7, '합성 OUTLIER 인원 7');
ok(MV.multiviewGroup(fakeA, [fakeA, fakeB]) === null, '합성 7인 묶음 제외');

/* ── 10) 보관함 멀티뷰 모아보기 — 전체 묶음 찾기(중복 제거)·멤버 추출 ── */
const gsSmall = MV.multiviewGroups([byId('JWg_fyOxiFI'), byId('zM7oZxKvqdc'), byId('OEjsSr_AKrE')]);
ok(gsSmall.length === 1, 'multiviewGroups: Portal 2 두 시점 → 묶음 1개', gsSmall.length);
ok(gsSmall.length === 1 && gsSmall[0].cells.map(c => c.id).join(',') === 'JWg_fyOxiFI,zM7oZxKvqdc', 'multiviewGroups: 시작 시각 순 셀', gsSmall[0] && gsSmall[0].cells.map(c => c.id));
ok(gsSmall.length === 1 && MV.multiviewMembers(gsSmall[0]).slice().sort().join(',') === 'haru,mana', 'multiviewMembers: 하루·마나', gsSmall[0] && MV.multiviewMembers(gsSmall[0]));
const gsTwin = MV.multiviewGroups([byId('8AlSQS5JC88'), byId('aPDeV4nVCqM')]);
ok(gsTwin.length === 1 && MV.multiviewMembers(gsTwin[0]).join(',') === 'facs', 'multiviewMembers: 쌍둥이 두 시점은 팍투르즈 하나', gsTwin[0] && MV.multiviewMembers(gsTwin[0]));
ok(MV.multiviewGroups([byId('OEjsSr_AKrE')]).length === 0, 'multiviewGroups: 단일 방송은 묶음 없음');

/* ── 11) ext-live 저장소 변경 감지 ── */
EXT.setCalendarExtLiveItems([]);
ok(EXT.setCalendarExtLiveItems([{ id: 'X', ch: 'kanae', date: '2026-12-30', time: '18:00', title: 't' }]) === true, 'ext-live 첫 설정 변경됨');
ok(EXT.setCalendarExtLiveItems([{ id: 'X', ch: 'kanae', date: '2026-12-30', time: '18:00', title: 't' }]) === false, 'ext-live 같은 목록은 변경 없음');
ok(EXT.getCalendarExtLiveItems().length === 1, 'ext-live 저장 확인');
EXT.setCalendarExtLiveItems([]);

/* ── 12) v2.3.16: 비-생방송·MV·커버·짧은 영상·솔로 표기 제외 ── */
const mvItem = byId('j1b6bt9YGHk'); /* 【MV】Promised Future / Oriens (3:26) */
ok(!!mvItem && MV.multiviewEligible(mvItem) === false, 'MV 영상 후보 제외');
const coverItem = byId('1Gt7WdpLwuw'); /* 僕にできること cover 5:08, ytType video */
ok(!!coverItem && MV.multiviewEligible(coverItem) === false, '커버(ytType video·5분) 후보 제외');
const utatte = byId('sWltd408AsI'); /* 【歌ってみた】ファタール Cover 3:40 */
ok(!!utatte && MV.multiviewEligible(utatte) === false, '歌ってみた 후보 제외');
const clipItem = byId('YIcddTjShp4'); /* 【演奏切り抜き】2:14 */
ok(!!clipItem && MV.multiviewEligible(clipItem) === false, '클립·커버 후보 제외');
ok(MV.multiviewEligible({ id: 'AAAAAAAAAAA', ch: 'kanato', date: '2026-12-01', time: '20:00', duration: '45:00', title: '【MV】테스트' }) === false, '제목 MV 후보 제외');
ok(MV.multiviewEligible({ id: 'BBBBBBBBBBB', ch: 'kanato', date: '2026-12-01', time: '20:00', duration: '45:00', title: '노래 Cover 테스트' }) === false, '제목 Cover 후보 제외');
ok(MV.multiviewEligible({ id: 'CCCCCCCCCCC', ch: 'kanato', date: '2026-12-01', time: '20:00', duration: '45:00', title: '【프리미어 공개】테스트' }) === false, '프리미어 후보 제외');
ok(MV.multiviewEligible({ id: 'DDDDDDDDDDD', ch: 'kanato', date: '2026-12-01', time: '20:00', duration: '45:00', title: '테스트 방송 #shorts' }) === false, '쇼츠 해시태그 후보 제외');
ok(MV.multiviewEligible({ id: 'EEEEEEEEEEE', ch: 'kanato', date: '2026-12-01', time: '20:00', duration: '9:30', title: '짧은 방송' }) === false, '10분 미만 짧은 영상 후보 제외');
ok(MV.multiviewEligible({ id: 'FFFFFFFFFFF', ch: 'kanato', date: '2026-12-01', time: '20:00', duration: '5:00', title: '예고 영상' }) === false, '5분 예고 영상 후보 제외');
ok(MV.multiviewEligible({ id: 'GGGGGGGGGGG', ch: 'kanato', date: '2026-12-01', time: '20:00', duration: '1:10:00', title: '【マイクラ】初　ソ　ロ　マ　イ　ク　ラ' }) === false, 'ソロ 표기 방송 후보 제외');
ok(MV.multiviewEligible({ id: 'HHHHHHHHHHH', ch: 'kanato', date: '2026-12-01', time: '20:00', duration: '1:10:00', title: '【ボイス】新作紹介' }) === false, '보이스 홍보 후보 제외');

/* ── 13) v2.3.16: 같은 게임·같은 유닛이어도 시간만 겹친 무관한 방송은 묶지 않는다 ── */
ok(MV.multiviewGroup(byId('j1b6bt9YGHk'), POOL) === null, 'MV + 다른 방송 묶지 않음');
ok(MV.multiviewGroup(byId('DxndhU0HNp0'), POOL) === null, 'Oriens MV 시점의 호러게임 방송 단독');
ok(MV.multiviewGroup(byId('KZeGdGBjO9U'), POOL) === null, 'ChroNoiR 프로그램 + 타이가 크리스마스 파티(시간만 겹침) 제외');
ok(MV.multiviewGroup(byId('OT_WutpTOWo'), POOL) === null, '타이가 크리스마스 파티 단독');
ok(MV.multiviewGroup(byId('Ot-iPZQesV8'), POOL) === null, 'RhyZyGy 정기연주회 + 타이가 생일잡담(시간만 겹침) 제외');
ok(MV.multiviewGroup(byId('r2ILyoOmbqs'), POOL) === null, 'RhyZyGy 연주회 + 커버(짧은 영상) 제외');
ok(MV.multiviewGroup(byId('8voVB-hL69E'), POOL) === null, '마인크래프트 단독(세라프) — 솔로 표기 칸나토와 제외');
ok(MV.multiviewGroup(byId('q0uo8Rbuui4'), POOL) === null, '마리오카트 전날 연습 칸나토·세라프(합방 표기 없음) 제외');
ok(MV.multiviewGroup(byId('R6nW3dmr_4Q'), POOL) === null, '스플래툰3 2024-11-16 칸나토·세라프 솔로 제외');
ok(MV.multiviewGroup(byId('RkxEW-SOAnA'), POOL) === null, 'Valheim 2022-11-02 칸나토·세라프 제외');
ok(MV.multiviewGroup(byId('MZ3_SgqXxRk'), POOL) === null, '2022-07-16 초배신 릴레이(시각 다름) 제외');
const relayGs = MV.multiviewGroups(POOL).filter(g => g.cells.some(c => c.id === 'MZ3_SgqXxRk'));
ok(relayGs.length === 0, '초배신 릴레이 3건 어디에도 묶이지 않음', relayGs.length);

/* ── 14) v2.3.16: 진짜 같은 방송은 유지·전체 색인에서 확장 ── */
const phG2 = MV.multiviewGroup(byId('_lWfZdrDgJ8'), POOL);
ok(!!phG2 && phG2.cells.length === 4, 'Phasmophobia 12/25 4시점 유지(v2.4.3)', phG2 && phG2.cells.map(c => c.id).join(','));
const meiG = MV.multiviewGroup(byId('ENj9s93VHnc'), POOL);
ok(!!meiG && meiG.cells.map(c => c.id).join(',') === 'ENj9s93VHnc,oX0ngGVY_wU,tvgrwem5hvY,0PiLvMfeTRs', '迷宮校舎 4시점(VOLTACTION) 유지·확장', meiG && meiG.cells.map(c => c.id).join(','));
const splG = MV.multiviewGroup(byId('oYiDdNm2ibw'), POOL);
ok(!!splG && splG.cells.length === 4 && splG.cells.some(c => c.id === 'amR-zXbpnKQ') && splG.cells.some(c => c.id === 'j6HbkMi0cpg') && splG.cells.some(c => c.id === 'SkZbYKBHhHg'), 'Splatoon3(ヴォルタ) 4시점 유지·확장', splG && splG.cells.map(c => c.id).join(','));
/* v2.4.7: にじエペさい2026 본선 4시점은 네 팀(セラフ·風楽奏斗·葛葉·叶)이 달라 한 묶음이 아니다 */
const epG = MV.multiviewGroup(byId('Fct_LKOhUdU'), POOL);
ok(epG === null, 'v2.4.7 にじエペさい2026 4시점(네 팀)은 묶지 않음', epG && epG.cells.map(c => c.id).join(','));
ok(MV.multiviewGroup(byId('UQZouTH1qpg'), POOL) === null && MV.multiviewGroup(byId('iBU7cK-AE5k'), POOL) === null && MV.multiviewGroup(byId('NM-MjIpA1eE'), POOL) === null,
  'v2.4.7 にじエペさい2026 다른 팀 시점 전부 묶음 없음');
const oniG = MV.multiviewGroup(byId('AZYURNlGjdA'), POOL);
ok(!!oniG && oniG.cells.length === 2 && oniG.cells.some(c => c.id === 'aiXq6mMHbmU' && c.ch === 'nagisatrout'),
  '프리셋 밖 채널(渚トラウト)도 전체 색인에서 함께 묶임', oniG && oniG.cells.map(c => c.id + ':' + c.ch).join(','));
const gtaG = MV.multiviewGroup(byId('gJeNfFBXRG0'), POOL);
ok(!!gtaG && gtaG.cells.length === 3 && gtaG.cells.some(c => c.id === 'f1HheGxbh88') && gtaG.cells.some(c => c.id === 'PlSjJX4FaeI'),
  '#にじGTA 최종일 3시점(마나·카나토·세라프)', gtaG && gtaG.cells.map(c => c.id).join(','));
const st6G = MV.multiviewGroup(byId('91D-gGkWvOI'), POOL);
ok(!!st6G && st6G.cells.length === 2 && st6G.cells.some(c => c.id === 'kaU8c6LYbOc'), '스토6 스크림(공통 게스트 쿠즈하) 2시점');
const lolG = MV.multiviewGroup(byId('pHl50HU2j0E'), POOL);
ok(!!lolG && lolG.cells.length === 2 && lolG.cells.some(c => c.id === 'Hn5j8n8h6DY'), 'LOL 카나에·쿠즈하(서로 언급) 2시점');

/* ── 14-b) v2.4.4: 니지멘마(#にじメンマイクラ) 멀티뷰 자동 묶기 제외 ── */
const menItems = POOL.filter(x => MV.MV_NIJIMENMA_RE.test(`${x.title || ''} ${x.koTitle || ''}`));
ok(menItems.length === 44, 'v2.4.4 니지멘마 원본 방송 44건', menItems.length);
ok(menItems.every(x => !/ラーメン|Ramen/i.test(x.title || '')), 'v2.4.4 니지멘마 44건에 라멘 게임 없음');
ok(menItems.every(x => MV.multiviewEligible(x) === false), 'v2.4.4 니지멘마 44건 전부 멀티뷰 후보 제외');
const menGs = MV.multiviewGroups(POOL).filter(g => g.cells.some(c => MV.MV_NIJIMENMA_RE.test(`${c.title || ''} ${c.koTitle || ''}`)));
ok(menGs.length === 0, 'v2.4.4 니지멘마 자동 묶음 0개', menGs.map(g => g.cells.map(c => c.id).join('+')).join(' / '));
for (const id of ['9AeDiw9pGAs', '__aJDmcj5q4', 'GTeHAZZ46fY', 'mDxXGvhBJ4Q', 'SNNB7L1hTH8', 'G13C_rTblq0', 'j14v5eER0bY', 'xXLrfObtYSM']) {
  ok(!!byId(id) && MV.multiviewGroup(byId(id), POOL) === null, `v2.4.4 니지멘마 ${id} 묶음 없음`);
}
const mkMv = (id, title) => ({ id, ch: 'kanato', date: '2026-12-01', time: '20:00', duration: '1:00:00', title, status: 'raw', ytType: 'live' });
ok(MV.multiviewEligible(mkMv('AAAAAAAAAAA', '【マイクラ】#にじメンマイクラ 今日から')) === false, 'v2.4.4 #にじメンマイクラ 제외');
ok(MV.multiviewEligible(mkMv('BBBBBBBBBBB', '【マイクラ】にじメンマイクラ 2日目')) === false, 'v2.4.4 にじメンマイクラ(해시태그 없음) 제외');
ok(MV.multiviewEligible(mkMv('CCCCCCCCCCC', '【Minecraft】#ニジメンマイクラ 3日目')) === false, 'v2.4.4 ニジメンマイクラ(가타카나) 제외');
ok(MV.multiviewEligible(mkMv('DDDDDDDDDDD', '【마인크래프트】#니지멘마인크래프트 4일차')) === false, 'v2.4.4 니지멘마(한국어 제목) 제외');
ok(MV.multiviewEligible(mkMv('EEEEEEEEEEE', '【Japanese Ramen Simulator】メンマが美味しいお店が好き。With タイガ')) === true, 'v2.4.4 라멘 게임 メンマが美味しい는 제외 아님');
ok(MV.multiviewEligible(mkMv('FFFFFFFFFFF', 'ラーメンマスターとして【にじさんじ】')) === true, 'v2.4.4 ラーメンマスター는 제외 아님');
ok(MV.multiviewEligible(byId('TcZaRt6gDKc')) === true, 'v2.4.4 실제 라멘 게임(メンマが美味しい) 후보 유지');
const ramenG = MV.multiviewGroup(byId('TcZaRt6gDKc'), POOL);
ok(!!ramenG && ramenG.cells.length === 2 && ramenG.cells.some(c => c.id === 'HyXIsTH102k'), 'v2.4.4 타이가×야마다 라멘 게임 2시점 묶음 유지', ramenG && ramenG.cells.map(c => c.id).join(','));

/* ── 14-c) v2.4.7: 팀 태그 불일치 가드 · 전수 오탐 분리 · 04.04 好きだ！ルイス 3시점 ── */
/* (1) 합성 — `#○○WIN` 팀 태그가 다르면 같은 해시태그·같은 세션이어도 절대 안 잇는다 */
const mkTeamItem = (id, ch, title, time, dur) => ({id, ch, date: '2026-06-01', time, duration: dur, title, status: 'raw', ytType: 'live'});
const tA = mkTeamItem('TeamAAAAAA1', 'kanato', '【#にじイカ祭り2026】本番！ #わんおぺWIN', '15:00', '1:30:00');
const tB = mkTeamItem('TeamBBBBBB2', 'kanae', '【#にじイカ祭り2026】本番！ D4P4WIN', '15:02', '1:31:00');
const tC = mkTeamItem('TeamCCCCCC3', 'seraph', '【#にじイカ祭り2026】本番！ #わんおぺWIN', '15:03', '1:29:00');
ok(MV.teamTagKeysOf(tA).includes('わんおぺ') && MV.teamTagKeysOf(tB).includes('d4p4'), 'v2.4.7 제목의 #○○WIN·○○WIN 팀 태그 추출', [MV.teamTagKeysOf(tA), MV.teamTagKeysOf(tB)]);
ok(MV.teamTagConflict(tA, tB) === true, 'v2.4.7 서로 다른 #○○WIN 팀 태그 → 충돌');
ok(MV.teamTagConflict(tA, tC) === false, 'v2.4.7 같은 #○○WIN 팀 태그 → 충돌 아님');
const teamG1 = MV.multiviewGroup(tA, [tA, tB, tC]);
ok(!!teamG1 && teamG1.cells.map(c => c.id).sort().join(',') === 'TeamAAAAAA1,TeamCCCCCC3', 'v2.4.7 다른 #○○WIN 팀 분리 — 같은 팀 2시점만 묶임', teamG1 && teamG1.cells.map(c => c.id).join(','));
ok(MV.multiviewGroup(tB, [tA, tB, tC]) === null, 'v2.4.7 다른 #○○WIN 팀 단독 시점은 묶음 없음');
/* カニハンWIN → 제목의 「カニハンコ」 를 같은 팀으로 읽는다(세라프) */
const tKan1 = mkTeamItem('Kanihanko01', 'seraph', '【#にじイカ祭り2025】今年はカニハンコで優勝らしいですよ', '15:44', '1:42:00');
const tKan2 = mkTeamItem('Kanihanko02', 'mana', '【スプラ】#カニハンWIN #にじイカ祭り2025', '15:45', '1:50:00');
const tKiru = mkTeamItem('Kirunipa001', 'sakakiness', '【#にじイカ祭り2025】#きるにぱ5WIN 大会DAY2', '15:47', '1:28:00');
ok(MV.teamTagConflict(tKan1, tKiru, ['カニハン', 'きるにぱ5']) === true, 'v2.4.7 제목의 カニハンコ 로 カニハン팀 추정 → きるにぱ5와 충돌');
const kanG = MV.multiviewGroup(tKan1, [tKan1, tKan2, tKiru]);
ok(!!kanG && kanG.cells.map(c => c.id).join(',') === 'Kanihanko01,Kanihanko02', 'v2.4.7 #カニハンWIN 팀(セラフ+マナ) 유지 · #きるにぱ5WIN 제외', kanG && kanG.cells.map(c => c.id).join(','));
/* (2) 실데이터 — 2025-12-14 / 12-13 にじイカ祭り2025: セラフ+マナ 2시점만, ネス·ハル 제외 */
const ika14A = MV.multiviewGroup(byId('PkM5dGARr5w'), POOL);
ok(!!ika14A && ika14A.cells.map(c => c.id).join(',') === 'PkM5dGARr5w,CUXivQ0OoLs', 'v2.4.7 12.14 Splatoon3 = 세라프 + 마나 2시점', ika14A && ika14A.cells.map(c => c.id).join(','));
ok(MV.multiviewGroup(byId('CUXivQ0OoLs'), POOL).cells.map(c => c.id).join(',') === 'PkM5dGARr5w,CUXivQ0OoLs', 'v2.4.7 12.14 마나 앵커도 같은 2시점');
ok(MV.multiviewGroup(byId('UcQ8uDXqftc'), POOL) === null, 'v2.4.7 12.14 네스(다른 팀 #きるにぱ5WIN) 제외');
const ika13A = MV.multiviewGroup(byId('fTb5qs1N36Y'), POOL);
ok(!!ika13A && ika13A.cells.map(c => c.id).join(',') === 'fTb5qs1N36Y,KEtnGVBgSwo', 'v2.4.7 12.13 DAY1 = 세라프 + 마나 2시점', ika13A && ika13A.cells.map(c => c.id).join(','));
ok(MV.multiviewGroup(byId('lFEMJbQal4A'), POOL) === null && MV.multiviewGroup(byId('TloK5Y1HumA'), POOL) === null, 'v2.4.7 12.13 네스·하루(다른 팀) 제외');
/* (3) 실데이터 — 블록으로 분리한 다른 팀 오탐 전부 0건 + 남는 같은 팀 묶음 */
for (const [id, label] of [
  ['9tdxXnNY-i0', '26.11.07 にじイカ祭り2026 ネス'], ['5_HW6rUxhaA', '26.11.07 にじイカ祭り2026 山田'],
  ['RvZu4n9CML0', '26.11.07 にじイカ祭り2026 タイガ'], ['2HBuPEy-cvs', '26.11.07 にじイカ祭り2026 セラフ'],
  ['gFI1Bb44M3g', '26.10.25 #にじEX_OW 奏斗'], ['nX3buhb--II', '26.10.25 #にじEX_OW 叶'],
  ['DlnLG3f8tms', '26.08.21 サカフェス れお'],
  ['3GoCB_mRYfQ', '26.05.30 パブジ れお'], ['wvbPH3zpD-E', '26.05.30 パブジ 奏斗'], ['1J_9-rpdPzw', '26.05.30 パブジ 葛葉'],
  ['vTMQGNlFZkQ', '26.04.02 マリカ杯 연습 れお'], ['D-qOl9eZkjA', '26.04.02 マリカ杯 연습 ゆの'],
  ['Fct_LKOhUdU', '26.03.14 エペさい セラフ'], ['UQZouTH1qpg', '26.03.14 エペさい 奏斗'], ['iBU7cK-AE5k', '26.03.14 エペさい 葛葉'], ['NM-MjIpA1eE', '26.03.14 エペさい 叶'],
  ['HKTMUj9x1XY', '26.03.13 エペさい 奏斗'], ['QmE0CtV6QXg', '26.03.13 エペさい セラフ'],
  ['CT_FSCpm83Y', '25.12.27 ロクフリ セラフ'], ['uPKVpkJF0fc', '25.12.27 ロクフリ 奏斗'], ['6A_K1wBrKVA', '25.12.27 ロクフリ ネス'],
  ['Q0buRt_okPs', '25.12.21 KZHCUP 奏斗'], ['HBXSw3P3meM', '25.12.21 KZHCUP 叶'],
  ['DSxiM-ybQ48', '25.05.22 占領戦 奏斗'], ['YUhP9n4MYeA', '25.05.22 占領戦 セラフ'],
  ['KOk7sUNb9Nk', '25.05.21 占領戦 奏斗'], ['KsRfd73u4Co', '25.05.21 占領戦 ネス'],
  ['_XMsdKsfqGA', '25.05.20 占領戦 ネス'], ['KGK_FnyozZs', '25.05.20 占領戦 セラフ'], ['DoSBpEoFVfU', '25.05.20 占領戦 奏斗'],
  ['Z8NsLn7UEpw', '25.04.08 ARK 奏斗'], ['7QY_FhmntQw', '25.04.08 ARK はる'],
  ['66xuBmu7LtA', '24.11.24 イカ祭り 奏斗'], ['oZRv5m2bAoQ', '24.11.24 イカ祭り はる'],
  ['o0_JEFWBCk4', '24.11.22 イカ祭り セラフ'], ['m-5C7ErPHGc', '24.11.22 イカ祭り はる'],
  ['jLi922y4-PU', '24.11.19 イカ祭り はる'], ['uu6T0Z4JzvY', '24.11.19 イカ祭り ネス'],
  ['IfZceMr6GtQ', '24.01.12 エペさい 奏斗'], ['4zId4trsODw', '24.01.12 エペさい マナ'], ['C7awy9hBZmY', '24.01.12 エペさい セラフ'], ['rLiZ6NAf8dY', '24.01.12 エペさい 叶'],
  ['pzTtoH5pcpk', '22.10.16 スプラ祭り はる'], ['bKUH09PMUAE', '22.10.16 スプラ祭り 奏斗'],
  ['GNMVDa2WJ9E', '22.04.17 V最協S4 はる'], ['xdb9ON0BDF0', '22.04.17 V最協S4 叶'],
]) ok(MV.multiviewGroup(byId(id), POOL) === null, `v2.4.7 다른 팀 오탐 분리 — ${label}`, byId(id) && MV.multiviewGroup(byId(id), POOL) && MV.multiviewGroup(byId(id), POOL).cells.map(c => c.ch).join(','));
const sakafesG = MV.multiviewGroup(byId('zGn-XmBni5s'), POOL);
ok(!!sakafesG && sakafesG.cells.map(c => c.id).join(',') === 'vhQxhg9HDac,zGn-XmBni5s', 'v2.4.7 26.08.21 サカフェス = いすみ+ゆの 2시점(れお 제외)', sakafesG && sakafesG.cells.map(c => c.id).join(','));
const seichiG = MV.multiviewGroup(byId('d8ayq_PCFxE'), POOL);
ok(!!seichiG && seichiG.cells.map(c => c.id).join(',') === 'd8ayq_PCFxE,wcDKYfzzu-c', 'v2.4.7 25.05.21 占領戦 = 叶+세라프(西팀) 2시점', seichiG && seichiG.cells.map(c => c.id).join(','));
/* (4) 2026-04-04 好きだ！ルイス — v2.4.8: 18:04 敗者復活 4시점(카나토·루이스·유노 + 마나 통방송) /
   14:49 予選 5시점(차이카·루이스·유노·카나토 + 마나 통방송). 마나 4cbzOL0iBgA = 13:01:22~19:37:14 통방송을
   두 라운드의 시점으로 넣고, ?t= 는 각 라운드 시작(18:04:09 · 14:49:03)으로 핀 — Holodex 싱크 바가 그 순간에 맞춘다. */
const louisG = MV.multiviewGroup(byId('7zzKjKXIoeE'), POOL);
ok(!!louisG && louisG.cells.map(c => c.id).join(',') === '7zzKjKXIoeE,VEYuBIgcgMI,Zxs88TzdfDg,4cbzOL0iBgA', 'v2.4.8 26.04.04 18:04 好きだ！ルイス = 카나토+루이스+유노+마나 4시점', louisG && louisG.cells.map(c => c.id).join(','));
ok(!!louisG && louisG.cells.map(c => c.ch).join(',') === 'kanato,luis_cammy,yuno,mana', 'v2.4.8 04.04 18:04 시점별 ch(마나 포함)', louisG && louisG.cells.map(c => c.ch).join(','));
ok(!!louisG && louisG.t === 1775293449 && louisG.exact === true && louisG.pinned === true, 'v2.4.8 04.04 18:04 ?t= = 패자부활 시작 실측(카나토 18:04:09) — 마나 13:01:22 아님', louisG && [louisG.t, louisG.exact, louisG.pinned]);
ok(!!louisG && louisG.starts.map(s => s.sec).join(',') === '1775293449,1775293633,1775293801,1775275282', 'v2.4.8 04.04 18:04 실측 시작 초(마나 13:01:22 포함)', louisG && louisG.starts.map(s => s.sec).join(','));
ok(!!louisG && louisG.offsets.join(',') === '0,0,0,0', 'v2.4.8 04.04 18:04 offsets 0 — t 기준 경과로 저절로 맞는다', louisG && louisG.offsets);
const louisUrl = louisG ? MV.holodexMultiviewUrl(louisG) : '';
ok(louisUrl === 'https://holodex.net/multiview/' + encodeURIComponent('AAMM7zzKjKXIoeE,MAMMVEYuBIgcgMI,AMMMZxs88TzdfDg,MMMM4cbzOL0iBgA') + '?t=1775293449&offsets=0,0,0,0', 'v2.4.8 04.04 18:04 Holodex 4시점 URL(2×2·t=1775293449)', louisUrl);
const louisYosen = MV.multiviewGroup(byId('hgCAwkyhiXI'), POOL);
ok(!!louisYosen && louisYosen.cells.map(c => c.id).join(',') === 'nMlBSKvT238,5Q-ngKmxyvs,Yd7Hn6q0gyQ,hgCAwkyhiXI,4cbzOL0iBgA', 'v2.4.8 26.04.04 14:49 予選 好きだ！ルイス = 차이카+루이스+유노+카나토+마나 5시점', louisYosen && louisYosen.cells.map(c => c.id).join(','));
ok(!!louisYosen && louisYosen.t === 1775281743 && louisYosen.pinned === true && louisYosen.exact === true, 'v2.4.8 04.04 14:49 ?t= = 予選 시작 실측(차이카 14:49:03)', louisYosen && [louisYosen.t, louisYosen.pinned, louisYosen.exact]);
const yosenUrl = louisYosen ? MV.holodexMultiviewUrl(louisYosen) : '';
ok(yosenUrl === 'https://holodex.net/multiview/' + encodeURIComponent('AAMPnMlBSKvT238,MAMP5Q-ngKmxyvs,APIJYd7Hn6q0gyQ,IPIJhgCAwkyhiXI,QPIJ4cbzOL0iBgA') + '?t=1775281743&offsets=0,0,0,0,0', 'v2.4.8 04.04 14:49 Holodex 5시점 URL(공식 5🎞️ 2+3 좌표)', yosenUrl);
ok(MV.videoIdsFromHolodexMultiviewUrl(yosenUrl).length === 5, 'v2.4.8 04.04 14:49 URL 에서 5시점 id 복원');
const louisCh = MV.multiviewMembers(louisG).map(id => MV.multiviewExtraChannel(id));
ok(MV.multiviewExtraChannel('luis_cammy').mvShort === '루이스' && MV.multiviewExtraChannel('hanabatake_chaika').mvShort === '차이카', 'v2.4.7 루이스·차이카 짧은 표시 이름', [MV.multiviewExtraChannel('luis_cammy'), MV.multiviewExtraChannel('hanabatake_chaika')]);
ok(louisG.cells.length === 4 && MV.participantEstimate(louisG.cells) <= MV.MV_VERIFIED_MAX_VIEWS, 'v2.4.8 04.04 18:04 4시점 · 참여 인원 상한 5 이내');
ok(louisYosen.cells.length === 5 && MV.participantEstimate(louisYosen.cells) === 5, 'v2.4.8 04.04 14:49 5시점 · 참여 인원 5 = 검증 묶음 상한 5', MV.participantEstimate(louisYosen.cells));
ok(MV.multiviewGroup(byId('4cbzOL0iBgA'), POOL) === louisYosen || (MV.multiviewGroup(byId('4cbzOL0iBgA'), POOL).cells.length === 5), 'v2.4.8 마나 통방송 4cbzOL0iBgA 앵커 = 予選 5시점 묶음');
ok(!MV.multiviewGroup(byId('7zzKjKXIoeE'), POOL).cells.some(c => c.id === 'nMlBSKvT238'), 'v2.4.8 18:04 묶음에 予選 시점(차이카) 안 섞임');

/* ── 14-b) v2.4.9: 26.11.26 #にじONELIFE 대형 합방 — verified_large 11시점 ──
   공식 20:00 시작 직후 첫 세션 시점(카나토 20:00:15 = startAt 1795690815)보다 먼저 켜 둔 7개 시점
   (레오 19:41 … 쿠즈하 19:59)은 목록 표시를 세션 시점(카나토 20:00)으로 두기 위해 뒤로 보내고,
   ?t= 는 세션 시작(startAt)으로 핀한다.
   전체 11시점은 Holodex 레이아웃 밖 — 시트에서 최대 5명을 체크해 연다(기본 4명). */
const ong = MV.multiviewGroup(byId('jjQY_kefPX4'), POOL);
ok(!!ong && ong.cells.length === 11 && ong.category === 'verified_large' && ong.large === true, 'v2.4.9 26.11.26 ONELIFE 11시점 verified_large 묶음', ong && [ong.cells.length, ong.category]);
if (ong) {
  ok(ong.cells.map(c => c.id).join(',') === 'jjQY_kefPX4,O-IdoF9u1iU,P_R_FapO_vE,wXlVIO7VW9w,fK66WmoEgm0,t5BdSnYiWd4,_5EG6b66MK8,nPbqGJTrPjY,lzMTsBK_ccc,tMP4fSEYJt8,aRQac4HHMXA',
    'v2.4.9 ONELIFE 11시점 순서 — 20:00 이후 세션 시점 먼저 · 세션 전 시작 시점은 뒤', ong.cells.map(c => c.id).join(','));
  ok(ong.cells.map(c => c.ch).join(',') === 'kanato,nagaokei,ryuichiro,kanae,reo,tsubasa,tsukaharadaichi_y4t4,akagiwen,isumi,rayon_y4t4,kuzuha',
    'v2.4.9 ONELIFE 11명 ch — 등록 채널 참여자 전원', ong.cells.map(c => c.ch).join(','));
  ok(ong.starts.map(s => s.sec).join(',') === '1795690815,1795690856,1795690927,1795691000,1795689663,1795690295,1795690618,1795690676,1795690682,1795690682,1795690761',
    'v2.4.9 ONELIFE 실측 시작 초 11개', ong.starts.map(s => s.sec).join(','));
  ok(ong.starts.every(s => s.exact === true) && ong.exact === true && ong.offsets.every(o => o === 0), 'v2.4.9 ONELIFE 전부 실측(exact)·offsets 0', [ong.exact, ong.offsets.join(',')]);
  ok(ong.t === 1795690815 && ong.pinned === true, 'v2.4.9 ONELIFE ?t= = 세션 시작 startAt 20:00:15 KST(1795690815)', [ong.t, ong.pinned]);
  ok(ong.cells[0].date === '2026-11-26' && String(ong.cells[0].time) === '20:00', 'v2.4.9 ONELIFE 목록 행 시각 26.11.26 20:00', [ong.cells[0].date, ong.cells[0].time]);
  ok(ong.cells[5].ch === 'tsubasa' && ong.cells[6].ch === 'tsukaharadaichi_y4t4' && ong.cells[7].ch === 'akagiwen' && ong.cells[3].ch === 'kanae',
    'v2.4.9 ONELIFE 누락 시점 4개(츠바사·다이치·아카기 웬·나가오)가 보강 항목으로 합류', ong.cells.map(c => c.ch).join(','));
  ok(ong.cells.find(c => c.ch === 'rayon_y4t4').date === '2026-11-26' && ong.cells.find(c => c.ch === 'rayon_y4t4').time === '19:58',
    'v2.4.9 레용 tMP4fSEYJt8 날짜 보정 — 아카이브 11-27 → 실측 11-26 19:58', [ong.cells.find(c => c.ch === 'rayon_y4t4').date, ong.cells.find(c => c.ch === 'rayon_y4t4').time]);
  ok(MV.holodexMultiviewUrl(ong) === '', 'v2.4.9 ONELIFE 11시점 전체는 Holodex 레이아웃 밖(빈 문자열) — 선택 시점만 연다');
  const ongCells = ong.cells.map((it, i) => ({ id: it.id, ch: it.ch, start: ong.starts[i].sec, exact: true, offset: 0 }));
  const ongOrder = ong.cells.map(c => c.id);
  ok(MV.multiviewGroupUrl(ong) === 'https://holodex.net/multiview/' + encodeURIComponent('AAMMjjQY_kefPX4,MAMMO-IdoF9u1iU,AMMMP_R_FapO_vE,MMMMwXlVIO7VW9w') + '?t=1795690815&offsets=0,0,0,0',
    'v2.4.9 multiviewGroupUrl(대형 합방) = 기본 선택 4명 URL(상세 버튼·즐겨찾기 공용)', MV.multiviewGroupUrl(ong));
  ok(MV.multiviewButtonHtml(byId('jjQY_kefPX4'), POOL, '<svg></svg>').includes('jjQY_kefPX4%2CMAMMO-IdoF9u1iU') && MV.multiviewButtonHtml(byId('jjQY_kefPX4'), POOL, '<svg></svg>').includes('11시점 싱크'),
    'v2.4.9 상세 페이지 멀티뷰 버튼 — 대형 합방도 기본 4명 URL 로 살아 있다');
  const jjPick = new Set(['jjQY_kefPX4', 'O-IdoF9u1iU', 'P_R_FapO_vE', 'wXlVIO7VW9w']);
  const jjUrl = MV.selectedMultiviewUrl(ongCells, jjPick, undefined, '22', ongOrder, ong.t);
  ok(jjUrl === 'https://holodex.net/multiview/' + encodeURIComponent('AAMMjjQY_kefPX4,MAMMO-IdoF9u1iU,AMMMP_R_FapO_vE,MMMMwXlVIO7VW9w') + '?t=1795690815&offsets=0,0,0,0',
    'v2.4.9 ONELIFE jjoo 기본 4명(카나토·나가오·야마다·카나에) — 전부 startAt 이후라 ?t= = 가장 이른 선택 = startAt 20:00:15', jjUrl);
  const oguPick = new Set(['lzMTsBK_ccc', 'P_R_FapO_vE', 'fK66WmoEgm0', 'aRQac4HHMXA']);
  const oguUrl = MV.selectedMultiviewUrl(ongCells, oguPick, undefined, '22', ongOrder, ong.t);
  ok(oguUrl === 'https://holodex.net/multiview/' + encodeURIComponent('AAMMP_R_FapO_vE,MAMMfK66WmoEgm0,AMMMlzMTsBK_ccc,MMMMaRQac4HHMXA') + '?t=1795690815&offsets=0,0,0,0',
    'v2.4.9 ONELIFE ogu 기본 4명(이스미·야마다·레오·쿠즈하) — 세션 전 시점(isumi 19:58)이 있어 ?t= = startAt 20:00:15 핀', oguUrl);
  ok(MV.selectedMultiviewUrl(ongCells, new Set(ong.cells.slice(0, 6).map(c => c.id)), undefined, '22', ongOrder, ong.t) === '', 'v2.4.9 6명 이상 선택 URL 은 없다(최대 5명)');
  const ong3 = MV.selectedMultiviewUrl(ongCells, new Set(['jjQY_kefPX4', 'wXlVIO7VW9w', 'lzMTsBK_ccc']), undefined, '12', ongOrder, ong.t);
  ok(ong3.includes(encodeURIComponent('AAMYjjQY_kefPX4,MAMMwXlVIO7VW9w,MMMMlzMTsBK_ccc')) && ong3.includes('?t=1795690815'), 'v2.4.9 ONELIFE 3명 선택 = 1+2 · 세션 전 시점 섞이면 ?t= 핀', ong3);
}
const fake6 = ['AAAAAAAAAAA', 'BBBBBBBBBBB', 'CCCCCCCCCCC', 'DDDDDDDDDDD', 'EEEEEEEEEEE', 'FFFFFFFFFFF'].map((id, i) => ({ id, ch: 'x' + i, date: '2026-01-01', time: '20:0' + i, duration: '1:00:00', title: 't' }));
ok(MV.multiviewGroupFromItems(fake6) === null, 'v2.4.9 검증 묶음이 아닌 6시점은 복원 거부(자동 상한 유지)');

/* ── 15) v2.3.16: 전체 채널·게스트 색인 로더 ── */
S.manifest = readJSON('data/manifest.json');
const itemsBefore = S.items.size;
const catalog = await MV.loadMultiviewCatalog();
ok(catalog.length > 23000, '전체 카탈로그 풀 > 23,000건', catalog.length);
ok(catalog.some(x => x.id === 'aiXq6mMHbmU'), '전체 풀에 프리셋 밖 게스트 색인 항목 포함');
ok(S.items.size === itemsBefore, '전체 풀 로드가 S.items 를 오염시키지 않음', S.items.size);
ok(MV.multiviewCatalogReady() === true, '카탈로그 준비 상태 true');

/* ── 결과 ── */
if (fail.length) {
  console.error(`multiview tests FAILED: ${fail.length} failed, ${pass} passed`);
  fail.forEach(f => console.error('  ✗ ' + f));
  process.exit(1);
}
console.log(`multiview tests passed: ${pass}`);
