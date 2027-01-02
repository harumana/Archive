/**
 * v2.4.1 멀티뷰 상세 시트 — 자동 묶음 카드 본문 탭으로 시트 열림 · 방송 카드 선택 체크박스
 * (전부→일부 2개→1개→0개) · 선택 시점만의 Holodex URL·버튼 상태 · 자동 묶음 오프셋 저장 ·
 * 보관함 즐겨찾기에서도 같은 시트 · 카드 본문 탭은 방송 상세(openDetail)/유튜브 폴백.
 *
 * Run: npm test  (node scripts/test-multiview-sheet.mjs)
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const readJSON = rel => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const readSrc = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

/* ── 브라우저 없이 services·features 를 부르기 위한 최소 스텁 ── */
const stubEl = () => ({
  id: '', value: '', textContent: '', innerHTML: '', hidden: false, style: {}, dataset: {},
  classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
  setAttribute() {}, getAttribute() { return null; }, appendChild() {},
  addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; },
  remove() {}, focus() {}, click() {}, closest() { return null; }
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
const { loadLiverDict } = await import('../src/services/liver-dict.js');
const { S } = await import('../src/core/store.js');
const MV = await import('../src/services/multiview.js');
await loadTagRules();
await loadLiverDict();
await MV.loadMultiviewExtra();

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra !== undefined ? ' — ' + JSON.stringify(extra) : ''));
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* 실제 아카이브 데이터 전체를 pool 로 적재 */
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

/* ── 1) 자동 묶음 키 ↔ 영상 id (id 안의 `_`·`-` 포함) ──
   v2.4.3 실측 보강 뒤에도 2시점인 묶음 — 2026-12-13 Portal 2 (하루 × 마나) ── */
const phA = byId('JWg_fyOxiFI'), phB = byId('zM7oZxKvqdc');
ok(!!phA && !!phB, '1-a Portal 2 두 영상 존재');
const phG = MV.multiviewGroup(phA, POOL);
ok(!!phG && phG.cells.length === 2, '1-b Portal 2(하루×마나) 2시점 자동 묶음');
const phKey = MV.multiviewKeyOf(phG.cells);
ok(phKey === 'mv_JWg_fyOxiFI_zM7oZxKvqdc', '1-c 키 = mv_ + 정렬 id (밑줄 포함 id)', phKey);
ok(eq(MV.videoIdsFromMultiviewKey(phKey).sort(), ['JWg_fyOxiFI', 'zM7oZxKvqdc'].sort()), '1-d 키에서 영상 id 복원', MV.videoIdsFromMultiviewKey(phKey));
const epIds = ['Fct_LKOhUdU', 'UQZouTH1qpg', 'iBU7cK-AE5k', 'NM-MjIpA1eE'];
const epKey = MV.multiviewKeyOf(epIds.map(id => ({ id })));
ok(eq(MV.videoIdsFromMultiviewKey(epKey).sort(), epIds.slice().sort()), '1-e 4개 id(밑줄·하이픈 섞임) 복원', MV.videoIdsFromMultiviewKey(epKey));
ok(eq(MV.videoIdsFromMultiviewKey('mvc_' + epIds.join('_')), []), '1-f mvc_ 커스텀 키는 자동 키가 아니다');
ok(eq(MV.videoIdsFromMultiviewKey('mv_bad'), []), '1-g 망가진 키는 []');
ok(eq(MV.videoIdsFromMultiviewKey(''), []), '1-h 빈 키는 []');

/* ── 2) 즐겨찾기 클립 → 자동 묶음 재구성 (시트 열기용) ── */
const phG2 = MV.multiviewGroupFromItems([phB, phA]);
ok(!!phG2 && eq(phG2.cells.map(c => c.id), ['JWg_fyOxiFI', 'zM7oZxKvqdc']), '2-a 항목 2개 → 시작 시각 오름차순 묶음', phG2 && phG2.cells.map(c => c.id));
ok(phG2.t === phG.t && phG2.exact === phG.exact && eq(phG2.offsets, [0, 0]), '2-b t·exact·offsets 가 자동 묶음과 같다', [phG2.t, phG2.exact]);
ok(MV.multiviewGroupFromItems([phA]) === null, '2-c 1개면 null');
ok(MV.multiviewGroupFromItems([phA, phA, phB]) && MV.multiviewGroupFromItems([phA, phA, phB]).cells.length === 2, '2-d 같은 id 중복 제거');
const epG = MV.multiviewGroup(byId('Fct_LKOhUdU'), POOL);
ok(!!epG && epG.cells.length === 4, '2-e 에페さい 4시점 자동 묶음');
const epG2 = MV.multiviewGroupFromItems(epIds.map(byId));
ok(!!epG2 && epG2.cells.length === 4 && eq(epG2.cells.map(c => c.id), epG.cells.map(c => c.id)), '2-f 4시점 재구성 순서 일치', epG2 && epG2.cells.map(c => c.id));

/* ── 3) 체크 선택 — 전부(4) → 일부(2) → 1 → 0 ── */
const A = 'AAAAAAAAAAA', B = 'BBBBBBBBBBB', C = 'CCCCCCCCCCC', D = 'DDDDDDDDDDD';
const cells = [
  { id: A, start: 1000, exact: true, offset: 0 },
  { id: B, start: 1010, exact: true, offset: 10 },
  { id: C, start: 1020, exact: true, offset: -5 },
  { id: D, start: 1030, exact: true, offset: 0 },
];
const all4 = new Set([A, B, C, D]);
const urlAll = MV.selectedMultiviewUrl(cells, all4);
ok(urlAll === `https://holodex.net/multiview/${encodeURIComponent('AAMMAAAAAAAAAAA,AMMMBBBBBBBBBBB,MAMMCCCCCCCCCCC,MMMMDDDDDDDDDDD')}?t=1000&offsets=0,10,-5,0`, '3-a 전부 선택 = 4시점 2×2 URL · offsets 순서', urlAll);
const sel2 = new Set([C, A]);
const url2AC = MV.selectedMultiviewUrl(cells, sel2);
ok(url2AC === `https://holodex.net/multiview/${encodeURIComponent('AAMYAAAAAAAAAAA,MAMYCCCCCCCCCCC')}?t=1000&offsets=0,-5`, '3-b A·C 선택 → 2시점 URL · 시작 시각 순 · offsets 재정렬', url2AC);
const url2BD = MV.selectedMultiviewUrl(cells, new Set([D, B]));
ok(url2BD === `https://holodex.net/multiview/${encodeURIComponent('AAMYBBBBBBBBBBB,MAMYDDDDDDDDDDD')}?t=1010&offsets=10,0`, '3-c B·D 선택 → t = 선택 중 가장 이른 1010 · offsets=10,0', url2BD);
const url3 = MV.selectedMultiviewUrl(cells, new Set([A, B, C]));
ok(url3 === `https://holodex.net/multiview/${encodeURIComponent('AAMMAAAAAAAAAAA,AMMMBBBBBBBBBBB,MAMMCCCCCCCCCCC')}?t=1000&offsets=0,10,-5`, '3-d 3개 선택 → 3시점 레이아웃', url3);
ok(MV.selectedMultiviewUrl(cells, new Set([A])) === '', '3-e 1개 선택은 멀티뷰 URL 없음');
ok(MV.selectedMultiviewUrl(cells, new Set()) === '', '3-f 0개 선택은 멀티뷰 URL 없음');
const p2 = MV.selectedMultiviewUrl(cells, new Set([A, B]), true);
ok(p2.includes(encodeURIComponent('AAYMAAAAAAAAAAA,AMYMBBBBBBBBBBB')), '3-g 세로 화면 2시점은 위아래 2단', p2);
const estCells = [
  { id: A, start: 2000, exact: false, offset: 0 },
  { id: B, start: 2010, exact: false, offset: 0 },
];
ok(MV.selectedMultiviewUrl(estCells, new Set([A, B])).includes('?t=2060&offsets=0,0'), '3-h 추정 시각이면 t = min + 60초', MV.selectedMultiviewUrl(estCells, new Set([A, B])));

/* 실제 자동 묶음 셀로 — 전부 선택 URL 이 자동 묶음 URL 과 같다 */
const phCells = phG.cells.map((it, i) => ({ id: it.id, start: phG.starts[i].sec, exact: phG.starts[i].exact, offset: 0 }));
ok(MV.selectedMultiviewUrl(phCells, new Set(phCells.map(c => c.id))) === MV.holodexMultiviewUrl(phG), '3-i 실제 묶음: 전부 선택 = 기존 자동 URL');
const epCells = epG.cells.map((it, i) => ({ id: it.id, start: epG.starts[i].sec, exact: epG.starts[i].exact, offset: 0 }));
const epPick = MV.selectedMultiviewUrl(epCells, new Set(['NM-MjIpA1eE', 'Fct_LKOhUdU']));
ok(epPick.includes(encodeURIComponent('AAMYFct_LKOhUdU,MAMYNM-MjIpA1eE')), '3-j 에페さい 4시점 중 첫·끝 선택 → 2시점', epPick);

/* ── 4) 버튼 상태 — 전부(4) / 일부(2) / 1 / 0 ── */
const st4 = MV.multiviewOpenButtonState(4), st2 = MV.multiviewOpenButtonState(2), st1 = MV.multiviewOpenButtonState(1), st0 = MV.multiviewOpenButtonState(0);
ok(st4.mode === 'multi' && st4.disabled === false && st4.label === '선택한 4개 멀티뷰 열기', '4-a 4개: 선택한 4개 멀티뷰 열기', st4);
ok(st2.mode === 'multi' && st2.disabled === false && st2.label === '선택한 2개 멀티뷰 열기', '4-b 2개: 선택한 2개 멀티뷰 열기', st2);
ok(st1.mode === 'single' && st1.disabled === false && st1.label === '선택한 1개 영상 열기', '4-c 1개: 선택한 1개 영상 열기', st1);
ok(st0.mode === 'none' && st0.disabled === true && st0.label === '2개 이상 선택', '4-d 0개: 비활성 · 2개 이상 선택', st0);

/* ── 5) 자동 묶음 오프셋 저장 + URL ?offsets= 반영 ── */
LS.delete(MV.AUTO_MV_OFFSET_KEY);
ok(eq(MV.multiviewOffsetsOf(phKey), {}), '5-a 처음엔 저장된 오프셋 없음');
ok(MV.adjustMultiviewOffset(phKey, 'zM7oZxKvqdc', 10) === 10, '5-b +10초 저장');
ok(MV.adjustMultiviewOffset(phKey, 'zM7oZxKvqdc', -1) === 9, '5-c −1초 → 9');
ok(MV.adjustMultiviewOffset(phKey, 'zM7oZxKvqdc', 1) === 10, '5-d +1초 → 10');
ok(MV.adjustMultiviewOffset(phKey, 'JWg_fyOxiFI', -10) === -10, '5-e 다른 셀 −10초');
ok(MV.multiviewOffsetsOf(phKey)['JWg_fyOxiFI'] === -10 && MV.multiviewOffsetsOf(phKey)['zM7oZxKvqdc'] === 10, '5-f 영상별 저장', MV.multiviewOffsetsOf(phKey));
const phUrlAdj = MV.autoMultiviewUrl(phG);
ok(phUrlAdj === `https://holodex.net/multiview/${encodeURIComponent('AAMYJWg_fyOxiFI,MAMYzM7oZxKvqdc')}?t=1797166886&offsets=-10,10`, '5-g 자동 묶음 URL 에 저장 오프셋', phUrlAdj);
const phCellsAdj = phCells.map(c => ({ ...c, offset: MV.multiviewOffsetsOf(phKey)[c.id] || 0 }));
ok(MV.selectedMultiviewUrl(phCellsAdj, new Set(['zM7oZxKvqdc', 'JWg_fyOxiFI'])) === phUrlAdj, '5-h 시트 선택 URL 도 같은 오프셋');
ok(MV.adjustMultiviewOffset(phKey, 'zM7oZxKvqdc', -10) === 0 && !('zM7oZxKvqdc' in MV.multiviewOffsetsOf(phKey)), '5-i 0 되면 항목 제거');
for (let i = 0; i < 100; i++) MV.adjustMultiviewOffset(phKey, 'zM7oZxKvqdc', 10);
ok(MV.multiviewOffsetsOf(phKey)['zM7oZxKvqdc'] === MV.CUSTOM_MV_OFFSET_LIMIT, '5-j 오프셋 상한 고정', MV.multiviewOffsetsOf(phKey)['zM7oZxKvqdc']);
ok(MV.adjustMultiviewOffset('', 'zM7oZxKvqdc', 1) === null && MV.adjustMultiviewOffset(phKey, '', 1) === null, '5-k 빈 키·id 는 null');
/* 다른 묶음 키는 섞이지 않는다 */
MV.adjustMultiviewOffset(epKey, 'Fct_LKOhUdU', 5);
ok(!('Fct_LKOhUdU' in MV.multiviewOffsetsOf(phKey)), '5-l 묶음 키별로 분리 저장');

/* ── 6) 소스 — 자동 카드 본문 탭 → 시트, 우측 ↗ 는 바로 Holodex, 체크박스·openDetail ── */
const mvView = readSrc('src/features/multiview-view.js');
const autoBlock = mvView.slice(mvView.indexOf("box.querySelectorAll('[data-mvrow]')"), mvView.indexOf("box.querySelectorAll('[data-mvc]')"));
ok(autoBlock.includes('openMultiviewSheet(autoSheetModel(m))'), '6-a 자동 멀티뷰 카드 본문 탭 → 멀티뷰 시트', autoBlock.slice(0, 120));
ok(!autoBlock.includes('window.open'), '6-b 자동 카드 본문 탭은 더 이상 Holodex 새 탭을 바로 열지 않는다');
const extBlock = mvView.slice(mvView.indexOf("box.querySelectorAll('[data-mvext]')"), mvView.indexOf("box.querySelectorAll('[data-mvstar]')"));
ok(extBlock.includes('ev.stopPropagation()') && extBlock.includes("window.open(u, '_blank', 'noopener')"), '6-c 우측 ↗ 버튼은 바로 Holodex 새 탭 + 본문 탭과 분리');
ok(mvView.includes("data-mvcheck=\"${i}\"") && mvView.includes('role="checkbox"') && mvView.includes('aria-checked="${on ? \'true\' : \'false\'}"'), '6-d 카드마다 체크박스(role=checkbox·aria-checked)');
ok(mvView.includes('const checked = new Set(model.cells.map(c => c.id));') && mvView.includes('mvCellHtml(c, i, true)'), '6-e 기본 상태 — 묶인 방송 전부 체크');
ok(mvView.includes('ev.stopPropagation();') && mvView.includes('refreshOpenBtn();'), '6-f 체크 토글은 stopPropagation 으로 카드 본문 탭과 분리 · 버튼 실시간 갱신');
ok(mvView.includes('const st = multiviewOpenButtonState(checked.size);') && mvView.includes('b.textContent = st.label;') && mvView.includes('b.disabled = st.disabled;'), '6-g 버튼 라벨·비활성을 체크 개수로 갱신');
ok(mvView.includes('selectedMultiviewUrl(model.cells, checked)') && mvView.includes("youtube.com/watch?v="), '6-h 열기 — 2개 이상 Holodex(선택 시점만) · 1개는 유튜브');
ok(mvView.includes('openDetail(it)') && mvView.includes('findItemById(c.id)'), '6-i 카드 본문 탭 → 아카이브 방송이면 openDetail');
ok(mvView.includes('adjustMultiviewOffset(model.key, c.id, delta)'), '6-j 자동 묶음 오프셋 보정 저장');
ok(mvView.includes("model.kind === 'custom' ? `<button type=\"button\" class=\"mvs-del\" id=\"mvsDel\">삭제</button>` : ''"), '6-k 삭제는 커스텀만');
ok(mvView.includes('export function openMultiviewSheetForClip(rec)') && mvView.includes('isCustomMultiview(rec)') && mvView.includes('videoIdsFromMultiviewKey(rec.id)'), '6-l 보관함 즐겨찾기 등 다른 곳에서 멀티뷰 클립 → 같은 시트');
const inbox = readSrc('src/features/inbox.js');
ok(inbox.includes("import { openMultiviewSheetForClip } from './multiview-view.js';") && inbox.includes('if (c && openMultiviewSheetForClip(c)) return;'), '6-m 보관함 목록 행도 멀티뷰 클립이면 시트로');
const mvCss = readSrc('src/styles/multiview.css');
ok(mvCss.includes('.mvs-check') && mvCss.includes('.mvs-check.on .ui-ic') && mvCss.includes('.mvs-cell:not(.is-on)'), '6-n 체크박스·미선택 흐림 CSS');
ok(mvCss.includes('.mvs-open:disabled'), '6-o 비활성 버튼 CSS');

/* ── 7) v2.4.4: 목록 행·시트 멤버 이름 단축 · 목록 칩 줄바꿈 ── */
ok(mvCss.includes('.mv-tab .pl-imem{flex:1 0 100%;display:inline-flex;flex-wrap:wrap;') && mvCss.includes('.mv-tab .pl-imem .pl-ich{flex:none;max-width:100%;overflow:visible;text-overflow:clip}'), '7-a 목록 멤버 칩 flex-wrap · 말줄임 해제 CSS');
ok(mvView.includes('name: memberShortName(c) || shortName(c) || id') && mvView.includes('who: memberShortName(ch) || shortName(ch) || ch.name'), '7-b 목록 행·시트 셀 모두 memberShortName 사용');
const CH = await import('../src/services/channel-model.js');
const CONST = await import('../src/core/constants.js');
ok(CONST.MV_SHORT_NAMES.watarai_hibari === '히바리' && CONST.MV_SHORT_NAMES.shikinagi_akira === '아키라' && CONST.MV_SHORT_NAMES.senri_ayumu === '아유무' && CONST.MV_SHORT_NAMES.yuuhi_riri === '리리', '7-c MV_SHORT_NAMES 짧은 이름 맵');
ok(CH.memberShortName({ id: 'watarai_hibari' }) === '히바리' && CH.memberShortName({ id: 'kanato' }) === '카나토' && CH.memberShortName({ id: 'ryuichiro' }) === '야마다', '7-d memberShortName — 짧은 이름·기존 TAB_NAMES 유지');
const phG3 = MV.multiviewGroup(byId('_lWfZdrDgJ8'), POOL);
const phNames = phG3 ? MV.multiviewMembers(phG3).map(id => CH.memberShortName(Object.assign({ id }, MV.multiviewExtraChannel(id) || {}))) : [];
ok(phNames.join(',') === '카나토,세라프,히바리,아키라', '7-e 12.25 4시점 멤버 이름 단축', phNames);

console.log(fail.length
  ? 'FAILED\n  ' + fail.join('\n  ')
  : `멀티뷰 상세 시트 테스트 통과 — ${pass}건`);
process.exit(fail.length ? 1 : 0);
