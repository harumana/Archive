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
const epG = MV.multiviewGroup(byId('Fct_LKOhUdU'), POOL);
ok(!!epG && epG.cells.length === 4 && ['Fct_LKOhUdU', 'UQZouTH1qpg', 'iBU7cK-AE5k', 'NM-MjIpA1eE'].every(id => epG.cells.some(c => c.id === id)),
  'にじエペさい2026 4시점 전부 묶임', epG && epG.cells.map(c => c.id).join(','));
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
