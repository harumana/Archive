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
  return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
};

const { loadTagRules } = await import('../src/services/tags.js');
const { loadLiverDict, LIVER_DICT } = await import('../src/services/liver-dict.js');
const { S } = await import('../src/core/store.js');
const MV = await import('../src/services/multiview.js');
const EXT = await import('../src/services/ext-live.js');
await loadTagRules();
await loadLiverDict();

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

/* ── 1) 실측 샘플: 2026-12-25 Phasmophobia (카나토 × 세라프) ── */
const phA = byId('_lWfZdrDgJ8');
const phB = byId('MdwJn-TKUBQ');
ok(!!phA && !!phB, 'Phasmophobia 두 영상 존재');
const phG = MV.multiviewGroup(phA, POOL);
ok(!!phG && phG.cells.length === 2, 'Phasmophobia 2시점 묶음', phG ? phG.cells.map(c => c.id).join(',') : 'null');
if (phG) {
  ok(phG.cells[0].id === '_lWfZdrDgJ8' && phG.cells[1].id === 'MdwJn-TKUBQ', 'Phasmophobia 시작 시각 순서', phG.cells.map(c => c.id).join(','));
  ok(phG.starts[0].sec === 1798196487 && phG.starts[1].sec === 1798196503, 'Phasmophobia start_actual 초 실측값', JSON.stringify(phG.starts));
  ok(phG.t === 1798196487, 'Phasmophobia ?t= = 가장 이른 start_actual', String(phG.t));
  ok(phG.offsets.join(',') === '0,0', 'Phasmophobia offsets=0,0 (실시간 싱크)', phG.offsets.join(','));
  const url = MV.holodexMultiviewUrl(phG);
  ok(url === 'https://holodex.net/multiview/AAMY_lWfZdrDgJ8%2CMAMYMdwJn-TKUBQ?t=1798196487&offsets=0,0', 'Phasmophobia Holodex URL', url);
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
  'AAMMAAAAAAAAAAA,AMMMBBBBBBBBBBB,MAMMCCCCCCCCCCC,MMMMDDDDDDDDDDD', '4셀 2x2 프리셋 AAMM,AMMM,MAMM,MMMM');
ok(MV.encodeMultiviewLayout([{ id: 'AAAAAAAAAAA' }, { id: 'BBBBBBBBBBB' }, { id: 'CCCCCCCCCCC' }]) ===
  'AAMMAAAAAAAAAAA,AMMMBBBBBBBBBBB,MAMMCCCCCCCCCCC', '3셀 2x2 (빈 칸 1)');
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

/* ── 결과 ── */
if (fail.length) {
  console.error(`multiview tests FAILED: ${fail.length} failed, ${pass} passed`);
  fail.forEach(f => console.error('  ✗ ' + f));
  process.exit(1);
}
console.log(`multiview tests passed: ${pass}`);
