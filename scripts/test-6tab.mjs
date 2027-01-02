/**
 * v2.4.0 6탭 개편 구조 테스트 — 하단 6탭 순서·아이콘, 세로 레일 대상(방송·리스트·곡·스크랩),
 * 리스트 [시리즈|멀티뷰] 세그먼트, 곡 탭 2줄 상단(♡ 가 ▶ 바로 왼쪽), 보관함 2열 타일.
 *
 * Run: npm test  (node scripts/test-6tab.mjs)
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

/* ── 브라우저 없이 feature 모듈을 부르기 위한 최소 스텁 ── */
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
globalThis.sessionStorage = globalThis.localStorage;
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'node-test' }, configurable: true });
globalThis.location = { search: '', href: '', pathname: '' };
globalThis.history = { replaceState() {} };

const { isRailTab } = await import('../src/features/channels.js');
const { seriesView } = await import('../src/features/series.js');
const { S } = await import('../src/core/store.js');

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra !== undefined ? ' — ' + JSON.stringify(extra) : ''));
}

const html = read('index.html');
const tabsCss = read('src/styles/tabs.css');

/* ── 1) 하단 6탭 바 ── */
const tabbar = html.slice(html.indexOf('<nav class="tabbar"'), html.indexOf('</nav>', html.indexOf('<nav class="tabbar"')));
const tabRe = /<button[^>]*class="tb-btn[^"]*"[^>]*data-tab="([a-z]+)"[^>]*aria-label="([^"]+)"[^>]*>([\s\S]*?)<\/button>/g;
const tabs = [];
let m;
while ((m = tabRe.exec(tabbar))) tabs.push({ tab: m[1], aria: m[2], html: m[3] });
ok(tabs.length === 6, '1-a 하단 탭 6개', tabs.map(t => t.tab));
ok(JSON.stringify(tabs.map(t => t.tab)) === JSON.stringify(['cal', 'series', 'songs', 'inbox', 'scrap', 'ledger']), '1-b 탭 순서 방송·리스트·곡·보관함·스크랩·가계부', tabs.map(t => t.tab));
const labels = tabs.map(t => (t.html.match(/<span>([^<]+)<\/span>/) || [])[1]);
ok(JSON.stringify(labels) === JSON.stringify(['방송', '리스트', '곡', '보관함', '스크랩', '가계부']), '1-c 탭 이름표', labels);
ok(tabs.every(t => t.aria === (t.html.match(/<span>([^<]+)<\/span>/) || [])[1]), '1-d aria-label = 이름표');
ok(tabs.every(t => /<svg[^>]*viewBox="0 0 24 24"/.test(t.html) && !/fill="(?!none)/.test(t.html)), '1-e 전부 단색 선 SVG(fill 없음)');
const songsTab = tabs.find(t => t.tab === 'songs');
ok((songsTab.html.match(/<circle /g) || []).length === 2 && (songsTab.html.match(/<path /g) || []).length === 1, '1-f 곡 탭은 2잇단음표 선 아이콘(기둥 1 · 머리 2)');
ok(/\.tabbar\{[\s\S]*?grid-template-columns:repeat\(6,minmax\(0,1fr\)\)/.test(tabsCss), '1-g 탭바 6열 그리드');
ok(/\.tb-btn span\{white-space:nowrap\}/.test(tabsCss), '1-h 탭 이름 줄바꿈 금지');

/* ── 2) 세로 라이버 레일 대상 ── */
ok(isRailTab('cal') === true && isRailTab('series') === true && isRailTab('songs') === true && isRailTab('scrap') === true, '2-a 방송·리스트·곡·스크랩은 세로 레일');
ok(isRailTab('inbox') === false && isRailTab('ledger') === false && isRailTab('settings') === false, '2-b 보관함·가계부·설정은 레일 없음');

/* ── 3) 리스트 탭 — [시리즈 | 멀티뷰] 세그먼트 ── */
const seg = html.slice(html.indexOf('id="seriesViewSeg"'), html.indexOf('</div>', html.indexOf('id="seriesViewSeg"')));
ok(seg.includes('data-sview="series"') && seg.includes('data-sview="multiview"'), '3-a 세그먼트 시리즈·멀티뷰');
ok(!html.includes('data-sview="setlist"'), '3-b 歌 세그먼트 제거');
ok(/>시리즈<\/button>/.test(seg) && />멀티뷰<\/button>/.test(seg), '3-c 세그먼트 이름표');
ok(html.includes('aria-label="시리즈 · 멀티뷰 보기"'), '3-d 세그먼트 aria-label');
/* 예전에 저장된 bg_series_view='setlist' 는 시리즈로 — 'multiview' 만 멀티뷰 */
LS.set('bg_series_view', 'multiview'); S.seriesView = undefined;
ok(seriesView() === 'multiview', '3-e bg_series_view=multiview → 멀티뷰');
LS.set('bg_series_view', 'setlist'); S.seriesView = undefined;
ok(seriesView() === 'series', '3-f 옛 setlist 값은 시리즈로');
LS.delete('bg_series_view'); S.seriesView = undefined;
ok(seriesView() === 'series', '3-g 기본은 시리즈');

/* ── 4) 곡 탭 — 독립 탭 · 2줄 상단 ── */
const setlist = read('src/features/setlist.js');
const topAt = setlist.indexOf('<div class="slg-top">');
const topEnd = setlist.indexOf('<div class="slg-list" id="slgList">');
const topHtml = setlist.slice(topAt, topEnd);
ok(topAt > 0 && topEnd > topAt, '4-a 곡 탭 상단 slg-top 블록');
ok(topHtml.includes('id="slgQ"') && topHtml.includes('placeholder="곡 · 원곡 · 라이버"'), '4-b 1줄 검색창 placeholder');
ok(topHtml.indexOf('class="slg-search"') < topHtml.indexOf('class="slg-count-row"'), '4-c 검색창이 첫 줄');
ok(topHtml.includes('id="slgCount"'), '4-d 2줄 왼쪽 N종·M곡 카운트');
const iLike = topHtml.indexOf('id="toggleLikeSongsBtn"');
const iPlay = topHtml.indexOf('id="slgPlayBtn"');
const iShuf = topHtml.indexOf('id="slgShufBtn"');
const iSort = topHtml.indexOf('id="slgSortWrap"');
ok(iLike > 0 && iPlay > iLike && iShuf > iPlay && iSort > iShuf, '4-e ♡ ▶ 🔀 최신순 순서');
const likeEnd = topHtml.indexOf('</button>', iLike);
const playOpen = topHtml.lastIndexOf('<button', iPlay);
ok(likeEnd > iLike && playOpen > likeEnd && !topHtml.slice(likeEnd + 9, playOpen).includes('<'), '4-f ♡ 는 ▶ 바로 왼쪽(사이에 다른 요소 없음)');
ok(topHtml.includes('class="like-tool"'), '4-g ♡ 는 like-tool');
ok(!/id="toggleLikeSongsBtn"/.test(html) && !/id="slgPlayBtn"/.test(html) && !/id="slgShufBtn"/.test(html), '4-h 옛 월 줄(month-row)의 곡 버튼 제거 — id 중복 없음');
const slCss = read('src/styles/setlist.css');
ok(/\.slg-search\{[\s\S]*?height:38px[\s\S]*?border-radius:12px/.test(slCss), '4-i 검색창 높이 38 · radius 12');
ok(/\.slg-top\{display:flex;flex-direction:column;/.test(slCss), '4-j slg-top 세로 2줄');
ok(!/\.slg-tools/.test(slCss), '4-k 옛 slg-tools 규칙 제거');

/* ── 5) 보관함 — 단일 2열 그리드 타일 ── */
const inbox = read('src/features/inbox.js');
ok(/function newListTileHtml\(\)/.test(inbox) && inbox.includes('pl-newcard') && inbox.includes('<span>새 목록</span>'.replace(/<\/?span>/g, '')), '5-a + 새 목록 타일');
ok(/lists\.map\(listTileHtml\)\.join\(''\) \+\s*newListTileHtml\(\)/.test(inbox), '5-b 내 목록 타일들이 같은 그리드 + 마지막 새 목록');
const homeStart = inbox.indexOf('function renderInboxHome(page){');
const homeEnd = inbox.indexOf('function renderInboxList(page, listId){');
const homeSrc = inbox.slice(homeStart, homeEnd).replace(/\/\*[\s\S]*?\*\//g, '');
ok(!homeSrc.includes('멀티뷰') && !homeSrc.includes('pl-sec-head') && !homeSrc.includes('pl-newrow') && !homeSrc.includes('pl-mylist') && !homeSrc.includes('내 목록'), '5-c 멀티뷰 타일·내 목록 헤더·전폭 새 목록 행 제거');
ok(homeSrc.indexOf("pinnedCardHtml('later')") < homeSrc.indexOf("pinnedCardHtml('star')") && homeSrc.indexOf("pinnedCardHtml('star')") < homeSrc.indexOf('folderCardHtml(FOLDER_MENGEN'), '5-d 1줄 볼 예정 · 즐겨찾기 → 그다음 멘겐 백업');
/* 링크 담기 시트의 담을 목록 — 멘겐 백업은 남고 멀티뷰 모아보기 칩은 빠진다 */
const addSheet = inbox.slice(inbox.indexOf('export function openAddLinkSheet'));
ok(addSheet.includes("const ids = ['later', 'star', FOLDER_MENGEN].concat(customLists().map(l => l.id));"), '5-e 링크 담기 칩 — 멘겐 백업 유지 · 멀티뷰 칩 제거');
ok(!addSheet.includes('FOLDER_MULTIVIEW') && !inbox.slice(inbox.indexOf('export function openClipSheet')).includes('FOLDER_MULTIVIEW'), '5-f 링크 수정 시트에도 멀티뷰 칩 없음');
ok(inbox.includes("export function isBuiltinFolder(id){\n    return id === FOLDER_MENGEN;"), '5-g 멀티뷰는 보관함 기본 폴더에서 빠짐');
ok(!inbox.includes('renderMultiviewFolder'), '5-h 보관함 멀티뷰 폴더 화면 제거');

/* ── 6) 커스텀 멀티뷰 버튼 · 시트 ── */
const mvView = read('src/features/multiview-view.js');
ok(mvView.includes('id="mvNewBtn"') && mvView.includes('멀티뷰 만들기'), '6-a + 멀티뷰 만들기 버튼');
ok(mvView.includes('proxyless') === false && mvView.includes('PROXY_BASE') && mvView.includes('/video?ids='), '6-b 워커 /video?ids= 로 영상 조회');
ok(mvView.includes("data-mvstep=\"-10\"") && mvView.includes("data-mvstep=\"-1\"") && mvView.includes("data-mvstep=\"1\"") && mvView.includes("data-mvstep=\"10\""), '6-c 영상별 ±1초 · ±10초 보정');
ok(mvView.includes('adjustCustomMultiview(model.rec, i, delta)') && mvView.includes('saveClips()'), '6-d 보정값 저장');
ok(mvView.includes('id="mvsStar"') && mvView.includes('id="mvsDel"') && mvView.includes('id="mvsOpen"'), '6-e 즐겨찾기·삭제·Holodex 열기');
ok(mvView.includes('role="checkbox"') && mvView.includes('mvg-check') && mvView.includes('data-mvgid='), '6-f v2.4.6 미니 그리드 칸 선택 토글(role=checkbox)');
ok(mvView.includes('data-mvext=') && mvView.includes('pl-mvext'), '6-g v2.4.1 카드 우측 열기(↗) 버튼은 바로 Holodex');

/* ── 7) 탭 목록 — boot · events · render ── */
for (const f of ['src/app/boot.js', 'src/app/events.js']) {
  const src = read(f);
  ok(/\['cal', 'series', 'songs', 'scrap', 'inbox', 'ledger', 'settings'\]/.test(src), `7-a ${f} 탭 목록에 songs`);
}
const render = read('src/app/render.js');
ok(render.includes("if (tab === 'series' || tab === 'songs') { renderSeriesPage(); return; }"), '7-b 곡 탭은 renderSeriesPage 경유');
ok(render.includes("mrow.style.display = (tab === 'songs') ? 'none' : '';"), '7-c 곡 탭은 월 줄 숨김');
ok(render.includes("sortWrap.hidden = (S.tab !== 'series')"), '7-d 리스트 탭 두 보기 모두 정렬 컨트롤');
ok(!/slSearchOpen|isSetlistView/.test(render), '7-e 옛 歌 보기 분기 제거');
ok(!/slSearchOpen/.test(read('src/app/events.js')), '7-f events 옛 歌 검색 분기 제거');

console.log(fail.length
  ? 'FAILED\n  ' + fail.join('\n  ')
  : `6탭 개편 테스트 통과 — ${pass}건`);
process.exit(fail.length ? 1 : 0);
