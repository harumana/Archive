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
/* v2.4.7: にじエペさい2026 4시점은 다른 팀 오탐으로 분리돼 제외 — 4시점 픽스처를 2026-12-30 すぷれあ R.E.P.O. 로 교체 */
const epIds = ['NPIrpNYlX8s', 'r3UhDvqKNLs', 'kTdseqmKD6M', '3BAElgggvms'];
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
const epG = MV.multiviewGroup(byId('NPIrpNYlX8s'), POOL);
ok(!!epG && epG.cells.length === 4 && eq(epG.cells.map(c => c.id), epIds), '2-e 12.30 스플레아 R.E.P.O. 4시점 자동 묶음', epG && epG.cells.map(c => c.id));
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
ok(urlAll === `https://holodex.net/multiview/${encodeURIComponent('AAMMAAAAAAAAAAA,MAMMBBBBBBBBBBB,AMMMCCCCCCCCCCC,MMMMDDDDDDDDDDD')}?t=1000&offsets=0,10,-5,0`, '3-a 전부 선택 = 4시점 2×2 URL · offsets 순서', urlAll);
const sel2 = new Set([C, A]);
const url2AC = MV.selectedMultiviewUrl(cells, sel2);
ok(url2AC === `https://holodex.net/multiview/${encodeURIComponent('AAMYAAAAAAAAAAA,MAMYCCCCCCCCCCC')}?t=1000&offsets=0,-5`, '3-b A·C 선택 → 2시점 URL · 시작 시각 순 · offsets 재정렬', url2AC);
const url2BD = MV.selectedMultiviewUrl(cells, new Set([D, B]));
ok(url2BD === `https://holodex.net/multiview/${encodeURIComponent('AAMYBBBBBBBBBBB,MAMYDDDDDDDDDDD')}?t=1010&offsets=10,0`, '3-c B·D 선택 → t = 선택 중 가장 이른 1010 · offsets=10,0', url2BD);
const url3 = MV.selectedMultiviewUrl(cells, new Set([A, B, C]));
ok(url3 === `https://holodex.net/multiview/${encodeURIComponent('AAMYAAAAAAAAAAA,MAMMBBBBBBBBBBB,MMMMCCCCCCCCCCC')}?t=1000&offsets=0,10,-5`, '3-d 3개 선택 → 1+2 공식 3시점 레이아웃(v2.4.6)', url3);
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
const epPick = MV.selectedMultiviewUrl(epCells, new Set(['3BAElgggvms', 'NPIrpNYlX8s']));
ok(epPick.includes(encodeURIComponent('AAMYNPIrpNYlX8s,MAMY3BAElgggvms')), '3-j 4시점 중 첫·끝 선택 → 2시점', epPick);

/* v2.4.8: 세션보다 먼저 켜 둔 통방송 시점(마나 13:01)이 섞인 04.04 18:04 4시점 — 선택 URL 의 ?t= 는 패자부활 시작으로 핀 */
const lvG = MV.multiviewGroup(byId('7zzKjKXIoeE'), POOL);
const lvCells = lvG.cells.map((it, i) => ({ id: it.id, start: lvG.starts[i].sec, exact: lvG.starts[i].exact, offset: 0 }));
const lvAll = new Set(lvCells.map(c => c.id));
const lvPinned = MV.selectedMultiviewUrl(lvCells, lvAll, undefined, '22', lvG.cells.map(c => c.id), lvG.t);
ok(lvPinned === MV.holodexMultiviewUrl(lvG) && lvPinned.includes('?t=1775293449&offsets=0,0,0,0'), '3-k 04.04 18:04 마나 포함 4시점 선택 URL = 자동 URL (?t= 패자부활 시작)', lvPinned);
ok(MV.selectedMultiviewUrl(lvCells, lvAll, undefined, '22', lvG.cells.map(c => c.id)) === '' || MV.selectedMultiviewUrl(lvCells, lvAll, undefined, '22', lvG.cells.map(c => c.id)).includes('?t=1775275282'), '3-l syncAt 없는 일반 규칙은 min(마나 13:01) — 핀이 있어야 18:04 로 고정');
const lvNoMana = new Set(['7zzKjKXIoeE', 'VEYuBIgcgMI', 'Zxs88TzdfDg']);
ok(MV.selectedMultiviewUrl(lvCells, lvNoMana, undefined, '12', lvG.cells.map(c => c.id), lvG.t).includes('?t=1775293449'), '3-m 마나를 빼면 min(선택)=18:04:09 — 같은 ?t=', MV.selectedMultiviewUrl(lvCells, lvNoMana, undefined, '12', lvG.cells.map(c => c.id), lvG.t));
const yvG = MV.multiviewGroup(byId('hgCAwkyhiXI'), POOL);
const yvCells = yvG.cells.map((it, i) => ({ id: it.id, start: yvG.starts[i].sec, exact: yvG.starts[i].exact, offset: 0 }));
const yvUrl = MV.selectedMultiviewUrl(yvCells, new Set(yvCells.map(c => c.id)), undefined, '5', yvG.cells.map(c => c.id), yvG.t);
ok(yvUrl === MV.holodexMultiviewUrl(yvG) && yvUrl.includes('?t=1775281743&offsets=0,0,0,0,0'), '3-n 04.04 14:49 마나 포함 5시점 선택 URL = 자동 URL (5🎞️ · ?t= 14:49:03)', yvUrl);
/* 보관함 즐겨찾기 복원(multiviewGroupFromItems) — 04.04 18:04 4시점은 공유 시점(마나)이 byVideo 에서 予選을 가리켜도
   영상 구성이 맞는 louis 묶음을 찾아 startAt 핀·슬롯 순서를 그대로 돌려준다(v2.4.8) */
const lvItems = ['7zzKjKXIoeE', 'VEYuBIgcgMI', 'Zxs88TzdfDg', '4cbzOL0iBgA'].map(id => byId(id));
const lvRestored = lvItems.every(Boolean) ? MV.multiviewGroupFromItems(lvItems) : null;
ok(!!lvRestored && lvRestored.cells.map(c => c.id).join(',') === '7zzKjKXIoeE,VEYuBIgcgMI,Zxs88TzdfDg,4cbzOL0iBgA' && lvRestored.t === 1775293449 && lvRestored.pinned === true, '3-o 즐겨찾기 복원 04.04 18:04 — louis 묶음·?t= 1775293449 핀', lvRestored && [lvRestored.cells.map(c => c.id).join(','), lvRestored.t]);
ok(!!lvRestored && lvRestored.cells.map(c => c.ch).join(',') === 'kanato,luis_cammy,yuno,mana', '3-p 즐겨찾기 복원 셸 ch — 로컬 collab 껍데기도 루이스 캐미로', lvRestored && lvRestored.cells.map(c => c.ch).join(','));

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
MV.adjustMultiviewOffset(epKey, 'NPIrpNYlX8s', 5);
ok(!('NPIrpNYlX8s' in MV.multiviewOffsetsOf(phKey)), '5-l 묶음 키별로 분리 저장');

/* ── 6) 소스 — 자동 카드 본문 탭 → 시트, 우측 ↗ 는 바로 Holodex, 체크박스·openDetail ── */
const mvView = readSrc('src/features/multiview-view.js');
const autoBlock = mvView.slice(mvView.indexOf("box.querySelectorAll('[data-mvrow]')"), mvView.indexOf("box.querySelectorAll('[data-mvc]')"));
ok(autoBlock.includes('openMultiviewSheet(autoSheetModel(m))'), '6-a 자동 멀티뷰 카드 본문 탭 → 멀티뷰 시트', autoBlock.slice(0, 120));
ok(!autoBlock.includes('window.open'), '6-b 자동 카드 본문 탭은 더 이상 Holodex 새 탭을 바로 열지 않는다');
const extBlock = mvView.slice(mvView.indexOf("box.querySelectorAll('[data-mvext]')"), mvView.indexOf("box.querySelectorAll('[data-mvstar]')"));
ok(extBlock.includes('ev.stopPropagation()') && extBlock.includes("window.open(u, '_blank', 'noopener')"), '6-c 우측 ↗ 버튼은 바로 Holodex 새 탭 + 본문 탭과 분리');
ok(mvView.includes('role="checkbox"') && mvView.includes('aria-checked="${on ? \'true\' : \'false\'}"') && mvView.includes('data-mvgid="${esc(c.id)}"'), '6-d 그리드 칸마다 체크 토글(role=checkbox·aria-checked)');
ok(mvView.includes('const checked = new Set(model.cells.map(c => c.id));') && mvView.includes('checked.has(c.id)'), '6-e 기본 상태 — 묶인 방송 전부 체크');
ok(mvView.includes('ev.stopPropagation();') && mvView.includes('refreshOpenBtn();'), '6-f 체크 토글은 stopPropagation 으로 카드 본문 탭과 분리 · 버튼 실시간 갱신');
ok(mvView.includes('const st = multiviewOpenButtonState(checked.size);') && mvView.includes('b.textContent = st.label;') && mvView.includes('b.disabled = st.disabled;'), '6-g 버튼 라벨·비활성을 체크 개수로 갱신');
ok(mvView.includes('selectedMultiviewUrl(model.cells, checked, undefined, effectiveLayoutFor(ids.length), order, model.syncAt)') && mvView.includes("youtube.com/watch?v="), '6-h 열기 — 2개 이상 Holodex(선택 시점만·레이아웃·자리 순서·세션 시작 핀) · 1개는 유튜브');
ok(mvView.includes('openDetail(it)') && mvView.includes('findItemById(c.id)'), '6-i 카드 본문 탭 → 아카이브 방송이면 openDetail');
ok(mvView.includes('adjustMultiviewOffset(model.key, c.id, delta)'), '6-j 자동 묶음 오프셋 보정 저장');
ok(mvView.includes("model.kind === 'custom' ? `<button type=\"button\" class=\"mvs-del\" id=\"mvsDel\">삭제</button>` : ''"), '6-k 삭제는 커스텀만');
ok(mvView.includes('export function openMultiviewSheetForClip(rec)') && mvView.includes('isCustomMultiview(rec)') && mvView.includes('clipVideoIdsOf(rec)') && mvView.includes('videoIdsFromMultiviewKey(rec && rec.id)'), '6-l 보관함 즐겨찾기·holodex 멀티뷰 링크 → 같은 시트');
const inbox = readSrc('src/features/inbox.js');
ok(inbox.includes("openMultiviewSheetForClip, primeMultiviewPool } from './multiview-view.js'") && inbox.includes('if (c && openMultiviewSheetForClip(c)) return;'), '6-m 보관함 목록 행도 멀티뷰 클립이면 시트로');
const mvCss = readSrc('src/styles/multiview.css');
ok(mvCss.includes('.mvg-check') && mvCss.includes('.mvg-cell.is-on .mvg-check .ui-ic') && mvCss.includes('.mvg-cell:not(.is-on) img'), '6-n 체크 토글·미선택 흐림 CSS');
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

/* ── 8) v2.4.6: 레이아웃 6종(5시점 2+3 추가 v2.4.8) · Holodex 공식 인코딩 · 자리 스왑 · 저장 레이아웃 ── */
ok(eq(MV.MV_LAYOUT_IDS, ['22', 'lr', 'tb', '12', '13', '5']), '8-a 레이아웃 6종 순서(2×2·좌우·상하·1+2·1+3·2+3)');
ok(MV.MV_LAYOUTS['22'].slots.length === 4 && MV.MV_LAYOUTS.lr.slots.length === 2 && MV.MV_LAYOUTS.tb.slots.length === 2 && MV.MV_LAYOUTS['12'].slots.length === 3 && MV.MV_LAYOUTS['13'].slots.length === 4 && MV.MV_LAYOUTS['5'].slots.length === 5, '8-b 레이아웃별 슬롯 수 4·2·2·3·4·5');
const E = 'EEEEEEEEEEE';
ok(eq(MV.encodeMultiviewLayoutById('5', [A, B, C, D, E]), `AAMP${A},MAMP${B},APIJ${C},IPIJ${D},QPIJ${E}`), '8-b2 5시점 = Holodex 공식 5🎞️ 좌표(위 12×15 둘 · 아래 8×9 셋)');
ok(eq(MV.encodeMultiviewLayout([{ id: A }, { id: B }, { id: C }, { id: D }, { id: E }]), `AAMP${A},MAMP${B},APIJ${C},IPIJ${D},QPIJ${E}`), '8-b3 encodeMultiviewLayout 5셀 → 공식 5🎞️');
ok(MV.resolveMultiviewLayout('', 5) === '5' && MV.resolveMultiviewLayout('22', 5) === '5' && MV.resolveMultiviewLayout('5', 4) === '22', '8-b4 5시점 기본 5 · 다른 칸 수 레이아웃은 기본으로 폴백');
ok(eq(MV.encodeMultiviewLayoutById('22', [A, B, C, D]), `AAMM${A},MAMM${B},AMMM${C},MMMM${D}`), '8-c 2×2 = Holodex 공식 2x2🎞️ 좌표(읽기 순서 슬롯 AAMM,MAMM,AMMM,MMMM)');
ok(eq(MV.encodeMultiviewLayoutById('lr', [A, B]), `AAMY${A},MAMY${B}`), '8-d 좌우 2분할 = Holodex 공식 2🎞️ AAMY,MAMY');
ok(eq(MV.encodeMultiviewLayoutById('tb', [A, B]), `AAYM${A},AMYM${B}`), '8-e 상하 2분할 = AAYM,AMYM(24×12)');
ok(eq(MV.encodeMultiviewLayoutById('12', [A, B, C]), `AAMY${A},MAMM${B},MMMM${C}`), '8-f 1+2 = Holodex 공식 1🎞️+2 AAMY,MAMM,MMMM');
ok(eq(MV.encodeMultiviewLayoutById('13', [A, B, C, D]), `AAMY${A},MAMI${B},MIMI${C},MQMI${D}`), '8-g 1+3 = 왼쪽 큰 화면 1 + 우측 3단(8칸씩) AAMY,MAMI,MIMI,MQMI');
ok(MV.encodeMultiviewLayoutById('22', [A, B]) === '' && MV.encodeMultiviewLayoutById('nope', [A, B]) === '', '8-h 칸 수가 안 맞거나 없는 레이아웃 id 는 빈 문자열');
ok(eq(MV.multiviewLayoutsForCount(2), ['lr', 'tb']) && eq(MV.multiviewLayoutsForCount(3), ['12']) && eq(MV.multiviewLayoutsForCount(4), ['22', '13']) && eq(MV.multiviewLayoutsForCount(5), ['5']) && eq(MV.multiviewLayoutsForCount(6), []), '8-i 셀 수별 허용 레이아웃(5시점은 2+3 하나 · 6시점 이상 없음)');
ok(MV.resolveMultiviewLayout('', 2) === 'lr' && MV.resolveMultiviewLayout('', 3) === '12' && MV.resolveMultiviewLayout('', 4) === '22', '8-j 기본값 — 2시점 좌우 2분할 · 3시점 1+2 · 4시점 2×2');
ok(MV.resolveMultiviewLayout('13', 4) === '13' && MV.resolveMultiviewLayout('22', 4) === '22' && MV.resolveMultiviewLayout('tb', 2) === 'tb', '8-k 셀 수에 맞는 선택은 그대로');
ok(MV.resolveMultiviewLayout('22', 2) === 'lr' && MV.resolveMultiviewLayout('13', 3) === '12' && MV.resolveMultiviewLayout('tb', 4) === '22', '8-l 자동 폴백 — 2개만 체크+2×2 → 좌우 2분할 · 1+3+3개 → 1+2 · 상하+4개 → 2×2');

/* 스왑(자리 순서) + 레이아웃 저장 → URL 반영·다시 열어도 유지 */
LS.delete(MV.MV_LAYOUT_KEY);
const k4 = MV.multiviewKeyOf([{id: A}, {id: B}, {id: C}, {id: D}]);
ok(eq(MV.multiviewLayoutState(k4), {order: [], layout: ''}), '8-m 저장 상태 초기엔 비어 있음');
MV.saveMultiviewLayoutState(k4, {layout: '13'});
ok(MV.multiviewLayoutState(k4).layout === '13' && MV.multiviewLayoutState(k4).order.length === 0, '8-n 레이아웃만 저장');
ok(eq(MV.multiviewOrderedIds(k4, [A, B, C, D]), [A, B, C, D]), '8-o 순서 저장 전엔 원래 순서');
const url13 = MV.selectedMultiviewUrl(cells, all4, undefined, MV.resolveMultiviewLayout(MV.multiviewLayoutState(k4).layout, 4));
ok(url13 === `https://holodex.net/multiview/${encodeURIComponent(`AAMY${A},MAMI${B},MIMI${C},MQMI${D}`)}?t=1000&offsets=0,10,-5,0`, '8-p 레이아웃 1+3 · 처음 순서 URL', url13);
/* 자리 스왑: A ↔ C (슬롯 0 ↔ 2) */
MV.saveMultiviewLayoutState(k4, {order: [C, B, A, D]});
ok(eq(MV.multiviewOrderedIds(k4, [A, B, C, D]), [C, B, A, D]), '8-q 저장한 자리 순서 복원');
const urlSwap = MV.selectedMultiviewUrl(cells, all4, undefined, '13', MV.multiviewOrderedIds(k4, [A, B, C, D]));
ok(urlSwap === `https://holodex.net/multiview/${encodeURIComponent(`AAMY${C},MAMI${B},MIMI${A},MQMI${D}`)}?t=1000&offsets=-5,10,0,0`, '8-r 스왑 후 슬롯 순서·offsets 재배치', urlSwap);
ok(urlSwap !== url13, '8-s 스왑으로 Holodex URL 이 바뀐다');
ok(MV.selectedMultiviewUrl(cells, new Set([C, A]), undefined, '22', [C, B, A, D]) === `https://holodex.net/multiview/${encodeURIComponent(`AAMY${C},MAMY${A}`)}?t=1000&offsets=-5,0`, '8-t 2×2 에서 2개만 체크 → 좌우 2분할 자동 폴백 + 스왑 순서 유지');
ok(MV.selectedMultiviewUrl(cells, new Set([C, B, A]), undefined, '13', [C, B, A, D]).includes(encodeURIComponent(`AAMY${C},MAMM${B},MMMM${A}`)), '8-u 1+3 에서 3개 체크 → 1+2 폴백 + 스왑 순서');
ok(MV.selectedMultiviewUrl(cells, new Set([A, B]), undefined, 'tb') === `https://holodex.net/multiview/${encodeURIComponent(`AAYM${A},AMYM${B}`)}?t=1000&offsets=0,10`, '8-v 상하 2분할 명시 선택');

/* 자동 묶음 URL 도 저장 레이아웃·자리 순서를 따른다 (2시점 Portal 2) */
LS.delete(MV.MV_LAYOUT_KEY);
ok(MV.holodexMultiviewUrl(phG).includes(encodeURIComponent('AAMYJWg_fyOxiFI,MAMYzM7oZxKvqdc')), '8-w 기본 2시점은 좌우 2분할');
MV.saveMultiviewLayoutState(phKey, {layout: 'tb'});
ok(MV.holodexMultiviewUrl(phG).includes(encodeURIComponent('AAYMJWg_fyOxiFI,AMYMzM7oZxKvqdc')), '8-x 저장한 상하 2분할이 자동 묶음 URL 에 반영');
MV.saveMultiviewLayoutState(phKey, {layout: 'tb', order: ['zM7oZxKvqdc', 'JWg_fyOxiFI']});
const phSwapped = MV.holodexMultiviewUrl(phG);
ok(phSwapped.includes(encodeURIComponent('AAYMzM7oZxKvqdc,AMYMJWg_fyOxiFI')), '8-y 자동 묶음 자리 스왑 → URL 슬롯 순서 바뀜', phSwapped);
const phAutoSwapped = MV.autoMultiviewUrl(phG);
ok(phAutoSwapped.includes(encodeURIComponent('AAYMzM7oZxKvqdc,AMYMJWg_fyOxiFI')) && phAutoSwapped.endsWith('&offsets=600,-10'), '8-z autoMultiviewUrl 도 같은 스왑 순서 + 저장 오프셋', phAutoSwapped);
LS.delete(MV.MV_LAYOUT_KEY);

/* ── 9) v2.4.6 시트 소스·CSS — 미니 그리드·레이아웃 칩·드래그/키보드 스왑·44px 슬림 리스트·하단 고정 도크 ── */
ok(mvView.includes('class="mvg" id="mvgGrid"') && mvView.includes('class="mvg-chips" id="mvgChips"') && mvView.includes('id="mvlList"'), '9-a 시트 구성 — 미니 그리드 · 레이아웃 칩 · 슬림 리스트');
ok(mvView.includes('칸을 눌러 체크·해제 · 길게 끌어 자리 바꾸기'), '9-b 힌트 1줄 문구');
ok(mvView.includes('data-mvlayout="${id}"') && mvView.includes('MV_LAYOUT_ICONS') && mvView.includes('aria-pressed="${on ? \'true\' : \'false\'}"'), '9-c 레이아웃 선택 칩 5개(단색 선 SVG·aria-pressed)');
ok(mvView.includes("gridEl.addEventListener('pointerdown'") && mvView.includes("gridEl.addEventListener('pointermove'") && mvView.includes("gridEl.addEventListener('pointerup'") && mvView.includes('touch ? 380 : 160'), '9-d 포인터 드래그 · 터치 롱프레스');
ok(mvView.includes("ev.key === 'Enter' || ev.key === ' '") && mvView.includes("ev.key === 'ArrowLeft'"), '9-e 키보드/접근성 폴백 — Enter 체크 · 화살표 자리 이동');
ok(mvView.includes('saveMultiviewLayoutState(model.key, {order})') && mvView.includes('saveMultiviewLayoutState(model.key, {layout: id})') && mvView.includes('multiviewOrderedIds(model.key'), '9-f 스왑·레이아웃 선택 localStorage 저장·복원');
ok(mvView.includes('animateGridSwap') && mvCss.includes('.mvg-cell.is-dragging') && mvCss.includes('.mvg-cell.is-drop'), '9-g 스왑 시각 피드백(FLIP·드래그/드롭 상태 CSS)');
ok(mvView.includes('data-mvgid="${esc(c.id)}"') && mvView.includes('data-slot="${slot}"') && mvView.includes('grid-column:${s[0] + 1}'), '9-h 그리드 칸이 Holodex 슬롯 좌표(24×24) 그대로 배치');
ok(mvView.includes('class="mvs-dock"') && mvCss.includes('.mvs-dock{') && mvCss.includes('position:sticky'), '9-i 하단 고정 버튼 도크');
ok(mvView.includes('class="mvl-row"') && mvView.includes('class="mvl-body" data-mvlbody="${i}"') && mvView.includes('data-mvstep="-10"') && mvView.includes('data-mvstep="10"'), '9-j 44px 슬림 행 — 본문 탭 상세 · −10/−1/+1/+10 오프셋');
ok(mvView.includes('if (idx >= 0) rows.push') && mvView.includes('if (!checked.has(id)) return;'), '9-k 아래 리스트는 체크된 영상만 슬롯 순서대로');
ok(mvView.includes("model.kind === 'custom' ? `<button type=\"button\" class=\"mvs-del\" id=\"mvsDel\">삭제</button>` : ''"), '9-l 커스텀 삭제 버튼 유지');
ok(mvCss.includes('.mvg{') && mvCss.includes('aspect-ratio:16/9') && mvCss.includes('background:#0c0e12') && mvCss.includes('border-radius:17px'), '9-m CSS 16:9 다크 캔버스 #0c0e12 라운드 17px');
ok(mvCss.includes('.mvg-chips{display:grid;grid-template-columns:repeat(5,minmax(0,1fr))'), '9-n CSS 레이아웃 칩 가로 5열');
ok(mvCss.includes('.mvg-check{') && mvCss.includes('width:22px;height:22px') && mvCss.includes('.mvg-badge{') && mvCss.includes('.mvg-cell:not(.is-on) img'), '9-o CSS 22px 체크 토글 · 이름 뱃지 · 해제 dimmed');
ok(mvCss.includes('.mvl-row{') && mvCss.includes('height:44px') && mvCss.includes('.mvl-thumb{') && mvCss.includes('width:56px'), '9-p CSS 44px 행 · 56px 썸네일');


/* ── 10) v2.4.7: 연도 포함 날짜(YY.MM.DD HH:MM) · 미니 그리드 contain · 보관함 멀티뷰 행 ── */
ok(mvView.includes("return d.slice(2, 4) + '.' + d.slice(5, 7) + '.' + d.slice(8, 10);"), '10-a whenText = YY.MM.DD (연도 포함)');
const wWhen = (() => { const m = /function whenText\(date\)\{[\s\S]*?\n\}/.exec(mvView); return m ? m[0] : ''; })();
ok(!!wWhen && wWhen.includes("slice(2, 4)"), '10-b 목록 행·시트 헤더 공통 whenText 가 YY.MM.DD 반환');
ok(mvCss.includes('.mvg-cell img{width:100%;height:100%;object-fit:contain') && mvCss.includes('.mvg-cell-in{') && /\.mvg-cell-in\{[^}]*background:#0c0e12/.test(mvCss) && !/\.mvg-cell img\{[^}]*object-fit:cover/.test(mvCss),
  '10-c 미니 그리드 칸 img = object-fit:contain + 다크(#0c0e12) 레터박스');
const inboxSrc = readSrc('src/features/inbox.js');
const inboxCss = readSrc('src/styles/inbox.css');
ok(mvView.includes('export function multiviewClipInfo(rec)') && readSrc('src/services/multiview.js').includes('export function videoIdsFromHolodexMultiviewUrl(url)'), '10-d 보관함 멀티뷰 링크 판별(레코드·holodex 주소) 헬퍼');
ok(inboxSrc.includes('function multiviewEntryHtml(e, mv, done)') && inboxSrc.includes("const mv = multiviewClipInfo(c);") && inboxSrc.includes('pl-ithumb is-mv') && inboxSrc.includes('mqdefault.jpg') && inboxSrc.includes('pl-kind\">멀티뷰</span>') && inboxSrc.includes('pl-imem'),
  '10-e 보관함 멀티뷰 행 — 분할 썸네일 · 멀티뷰 뱃지 · 짧은 이름');
ok(inboxSrc.includes("if (c && openMultiviewSheetForClip(c)) return;") && inboxSrc.includes('data-mvclip="1"'), '10-f 행 본문 탭 = 멀티뷰 그리드 시트(기존 완료·⋯ 버튼 유지)');
ok(inboxSrc.includes('kickMultiviewPool()') && mvView.includes('export function primeMultiviewPool(cb)'), '10-g 전체 색인 준비되면 보관함 멀티뷰 행 다시 그림');
ok(inboxCss.includes('.pl-item.is-mvrow .pl-imem{flex:1 0 100%') && inboxCss.includes('.pl-item.is-mvrow .pl-ithumb.is-mv .pl-cell img{object-fit:contain'), '10-h 보관함 멀티뷰 행 CSS — 이름 둘째 줄 · 썸네일 contain');
ok(inboxSrc.includes("sheetHeadHtml(isVideo ? '방송' : (mvInfo ? '멀티뷰' : '링크'), '')"), '10-i ⋯ 메뉴 시트 제목도 멀티뷰');
ok(MV.videoIdsFromHolodexMultiviewUrl('https://holodex.net/multiview/AAMYJWg_fyOxiFI%2CMAMYzM7oZxKvqdc?t=1797166886&offsets=0,0').join(',') === 'JWg_fyOxiFI,zM7oZxKvqdc', '10-j holodex 멀티뷰 URL → 영상 id 복원');
ok(MV.videoIdsFromHolodexMultiviewUrl('https://example.com/x').length === 0, '10-k holodex 멀티뷰 주소가 아니면 []');
const favP = MV.parseMultiviewFavoriteTitle('멀티뷰 26.12.13 22:01 · 하루 · 마나 — 【Portal2】 두 사람');
ok(favP.when === '26.12.13 22:01' && favP.names.join(',') === '하루,마나' && favP.title === '【Portal2】 두 사람', '10-l 즐겨찾기 제목에서 연도 포함 시각·이름·제목 복원', favP);
ok(MV.parseMultiviewFavoriteTitle('일반 제목').when === '' && MV.parseMultiviewFavoriteTitle('').names.length === 0, '10-m 멀티뷰 즐겨찾기 제목이 아니면 빈 값');
ok(mvView.includes('export function multiviewClipInfo(rec)') && mvView.includes("when = (whenText(first.date) + (first.time ? ' ' + String(first.time).slice(0, 5) : '')).trim();") && mvView.includes("members.push({id: it.ch, name, color: c.color || '#8b93a3'})") && mvView.includes('sort((a, b) => ((a.st && a.st.sec) || 0) - ((b.st && b.st.sec) || 0)'), '10-n multiviewClipInfo — 시작 시각 순으로 연도 포함 시각·짧은 이름·제목 구성');
ok(mvView.includes('mvg-lic') && mvCss.includes('object-position:center'), '10-o contain 정렬 center');
/* v2.4.8: 보관함 멀티뷰 행도 통방송 시점이 낀 묶음에서 세션 시각을 보여준다 — 저장된 즐겨찾기 제목의 YY.MM.DD 시각 우선 */
const VIEW = await import('../src/features/multiview-view.js');
const favRec = {
  id: MV.multiviewKeyOf(['7zzKjKXIoeE', 'VEYuBIgcgMI', 'Zxs88TzdfDg', '4cbzOL0iBgA'].map(id => ({ id }))),
  url: 'https://holodex.net/multiview/x?t=1775293449&offsets=0,0,0,0',
  title: '멀티뷰 26.04.04 18:04 · 카나토 · 루이스 · 유노 · 마나 — 好きだ！ルイス', watched: false, starred: true, playlists: ['star'],
};
const favInfo = VIEW.multiviewClipInfo(favRec);
ok(!!favInfo && favInfo.count === 4 && favInfo.when === '26.04.04 18:04', '10-p v2.4.8 보관함 멀티뷰 행 시각 = 세션 시각(18:04), 마나 통방송 13:01 아님', favInfo && [favInfo.count, favInfo.when]);

/* ── 11) v2.4.9: 대형 합방(verified_large) — 전원 리스트 체크박스 · 기본 4명 · 최대 5명 ── */
ok(mvView.includes("function isLargeGroup(g){ return !!(g && g.category === 'verified_large'); }") && mvView.includes('large: isLargeGroup(g)'), '11-a 대형 합방 판별 · autoDisplay/autoSheetModel large');
const mvSvcSrc = readSrc('src/services/multiview.js');
ok(mvSvcSrc.includes('export function multiviewLargeDefaultPick(cells){') && mvSvcSrc.includes('fav.forEach(id => add((cells || []).find(c => c && c.ch === id)))') && mvSvcSrc.includes('if (c && preset[c.ch]) add(c)') && mvSvcSrc.includes('MV_LARGE_DEFAULT_PICK') && mvView.includes('function largeDefaultPickIds(cells){ return multiviewLargeDefaultPick(cells); }'), '11-b 기본 체크 = 프리셋 최애 → 프리셋 채널 → 나머지 순 최대 4명(서비스 헬퍼)');
ok(mvView.includes('if (isLarge) {\n    checked.clear();\n    largeDefaultPickIds(model.cells).forEach(id => checked.add(id));\n  }'), '11-c 대형 합방 시트 기본 체크 4명 이하');
ok(mvView.includes('if (on && checked.size >= MV_LARGE_PICK_MAX)') && mvView.includes('toast(`최대 ${MV_LARGE_PICK_MAX}명까지 고를 수 있어요`)'), '11-d 5명 초과 체크 안내');
ok(mvView.includes('data-mvtoggle="${i}"') && mvView.includes("class=\"mvl-check${isOn ? ' on' : ''}\"") && mvView.includes('role="checkbox" aria-checked="${isOn ? \'true\' : \'false\'}"'), '11-e 하단 전원 리스트 — 체크박스(role=checkbox·aria-checked)');
ok(mvView.includes("listEl.innerHTML = model.cells.map((c, i) => mvListRowHtml(c, i, checked.has(c.id), true)).join('');"), '11-f 대형 합방 리스트 = 전원');
ok(mvView.includes('체크된 시점만. 0~1개면 안내') && mvView.includes('한 명 더 체크하면 멀티뷰 배치가 보여요') && mvView.includes('아래에서 보고 싶은 라이버를 체크해 보세요') && mvView.includes('class="mvg-empty"'), '11-g 미니 그리드 = 체크된 시점만 · 0~1개 안내');
ok(mvView.includes('const def = MV_LAYOUTS[resolveMultiviewLayout(layoutPref, ids.length)];'), '11-h 대형 합방 그리드 = 체크 수에 맞는 기존 레이아웃(2~5칸)');
ok(mvView.includes('const n = isLarge ? checked.size : groupSize;') && mvView.includes("if (isLarge && n < 2) { chipsEl.innerHTML = ''; return; }"), '11-i 레이아웃 칩도 체크 수 기준');
ok(mvView.includes('관심 라이버를 체크해 고르세요 · ${checked.size}/${MV_LARGE_PICK_MAX} 선택'), '11-j 힌트 = 선택 수/최대 5 안내');
ok(mvView.includes('function largeDefaultUrl(g){') && mvView.includes('m.large ? largeDefaultUrl(m.g) : autoMultiviewUrl(m.g)') && mvView.includes('const starUrl = m.large ? (largeDefaultUrl(m.g) || m.url) : m.url;'), '11-k 목록 ↗·즐겨찾기 = 대형 합방 기본 선택 URL');
ok(mvView.includes('function clipIdsOk(ids){') && mvView.includes('ids.length <= MV_VERIFIED_LARGE_MAX_VIEWS && ids.some(id => multiviewLargeGroupVideo(id))'), '11-l 보관함 즐겨찾기 11시점 복원 허용(대형 합방만)');
ok(mvCss.includes('.mvg.is-empty{') && mvCss.includes('.mvg-empty{') && mvCss.includes('.mvl-check{') && mvCss.includes('.mvl-check.on{') && mvCss.includes('.mvl-row[data-pick="1"]{'), '11-m CSS — 그리드 안내·리스트 체크박스·슬림 행');
ok(mvSvcSrc.includes('if (c && pick.length < MV_LARGE_DEFAULT_PICK && !pick.includes(c.id)) pick.push(c.id);'), '11-n 기본 체크 상한 4명');
ok(mvSvcSrc.includes('export function multiviewGroupUrl(g, portrait){') && mvSvcSrc.includes("if (g.cells.length <= MV_VERIFIED_MAX_VIEWS) return holodexMultiviewUrl(g, portrait);") && mvSvcSrc.includes('const url = multiviewGroupUrl(g);'), '11-o 묶음 열기 URL — 5시점 이하는 전체 · 대형 합방은 기본 선택 4명(상세 버튼 포함)');

console.log(fail.length
  ? 'FAILED\n  ' + fail.join('\n  ')
  : `멀티뷰 상세 시트 테스트 통과 — ${pass}건`);
process.exit(fail.length ? 1 : 0);
