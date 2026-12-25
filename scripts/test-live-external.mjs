/**
 * 외부 생방 항목(트위캐스 등 `isLive: true`)의 상단 LIVE 바·왼쪽 레일 빨간 점 테스트.
 *
 * 재현: data/channels/isumi.json 의 tc_844387098(isLive: true, manualUrl, thumb)이
 * ?preset=jjoo(커스텀 미러 yt_…)에서도, ?preset=ogu(카탈로그 isumi)에서도 상단 LIVE 바에
 * `● 이스미` 로 뜨고 왼쪽 레일 아바타에 빨간 점이 붙어야 한다. 방송이 끝나 수집기가
 * isLive: false 로 내리면 둘 다 사라져야 한다. 특정 채널·id 하드코딩 없이 어떤
 * 카탈로그/외부 항목이어도 같은 규칙으로 동작한다.
 *
 * Run: npm test  (node scripts/test-live-external.mjs)
 */
import fs from 'node:fs';

const stubEl = (id) => ({
  id: id || '', value: '', textContent: '', innerHTML: '', hidden: false, style: {}, dataset: {},
  get childElementCount() { return 0; },
  classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
  setAttribute() {}, getAttribute() { return null; }, appendChild() {},
  addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; },
  remove() {}, focus() {}, click() {}
});
const els = new Map();
const docEvents = [];
globalThis.document = {
  getElementById: id => {
    if (!els.has(id)) els.set(id, stubEl(id));
    return els.get(id);
  },
  querySelector: () => null, querySelectorAll: () => [],
  addEventListener() {}, createElement: () => stubEl(),
  dispatchEvent: ev => { docEvents.push(ev); return true; },
  body: stubEl(), documentElement: stubEl(), head: stubEl()
};
globalThis.CustomEvent = class CustomEvent {
  constructor(type, opts) { this.type = type; this.detail = opts && opts.detail; }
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
Object.defineProperty(globalThis, 'navigator', {
  value: { mediaSession: null, wakeLock: null, userAgent: 'node-test' }, configurable: true
});
const livePayload = { live: [], upcoming: [] };
globalThis.fetch = url => {
  const u = String(url);
  if (u.includes('/holodex/live')) {
    return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true, live: livePayload.live, upcoming: livePayload.upcoming }) });
  }
  if (u.includes('/video?')) {
    return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true, videos: [] }) });
  }
  return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
};

const DATA_DIR = new URL('../data/', import.meta.url);
const readData = rel => JSON.parse(fs.readFileSync(new URL(rel, DATA_DIR), 'utf8'));
const channelsDoc = readData('channels.json');
const isumiDoc = readData('channels/isumi.json');

const { S } = await import('../src/core/store.js');
const { EVENTS, on } = await import('../src/core/bus.js');
const { TODAY } = await import('../src/core/utils/format.js');
const { setCatalogLivers } = await import('../src/services/channels.js');
const { registerItems } = await import('../src/services/api.js');
const { externalLiveItems, renderLiveStrip } = await import('../src/features/live.js');
const { setLiveNowIds, isItemLive } = await import('../src/core/live-now.js');
const { renderCalendar } = await import('../src/features/calendar.js');
const { epCardHtml } = await import('../src/features/list.js');

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra ? ' — ' + extra : ''));
}

const ISUMI_YT = 'UCHVSA2OScyef9W7OwPGgJ9w';
const CUSTOM_ISUMI = 'yt_' + ISUMI_YT;
const MANA_YT = channelsDoc.channels.find(c => c.id === 'mana').ytChannelId;
const YT_LIVE_ID = 'ytLiveMana01';
const TC_ID = 'tc_844387098';
const TC_URL = 'https://twitcasting.tv/shiro_isumyan/movie/844387098';
const TC_REAL = isumiDoc.items.find(it => it.id === TC_ID);
/* 생방 중일 때의 상태로 고정 — 수집기는 방송이 끝나면 실제 데이터의 isLive 를 false 로 내린다. */
const TC = Object.assign({}, TC_REAL, { isLive: true });

setCatalogLivers(channelsDoc.channels);

const strip = els.get('liveStrip') || document.getElementById('liveStrip');

function railEvent() {
  const evs = docEvents.filter(e => e && e.type === 'archive:live');
  return evs.length ? (evs[evs.length - 1].detail || []) : null;
}

function resetJjoo() {
  LS.set('bg_preset', 'jjoo');
  S.items.clear();
  S.schedules = [];
  S.tab = 'cal';
  S.subsBooted = false;
  S.curCh = CUSTOM_ISUMI;
  S.fav = ['mana', CUSTOM_ISUMI];
  S.chMap = {
    mana: { id: 'mana', name: '마나', alias: '마나', channelId: MANA_YT },
    [CUSTOM_ISUMI]: { id: CUSTOM_ISUMI, channelId: ISUMI_YT, custom: true, isUnit: false, name: '시로세 이스미' }
  };
  S.channels = Object.values(S.chMap);
  docEvents.length = 0;
  strip.innerHTML = '';
  strip.dataset.sig = '';
}

function resetOgu() {
  LS.set('bg_preset', 'ogu');
  S.items.clear();
  S.schedules = [];
  S.tab = 'cal';
  S.subsBooted = false;
  S.curCh = 'isumi';
  S.fav = ['isumi', 'reo'];
  S.chMap = {
    isumi: { id: 'isumi', channelId: ISUMI_YT, name: '城瀬いすみ' },
    reo: { id: 'reo', channelId: 'UCcYrL_GQe8X8K2ARhw_Syww', name: '皇れお' }
  };
  S.channels = Object.values(S.chMap);
  docEvents.length = 0;
  strip.innerHTML = '';
  strip.dataset.sig = '';
}

const tick = () => new Promise(r => setTimeout(r, 20));

/* ── 1. 실제 데이터 모양 ─────────────────────────────────────────── */
ok(!!TC_REAL && TC_REAL.manual === true && TC_REAL.manualUrl === TC_URL && TC_REAL.src === 'twitcasting' && !!TC_REAL.thumb && typeof TC_REAL.isLive === 'boolean',
  '1-1 isumi.json 의 tc_844387098 은 manualUrl · thumb · twitcasting 항목', TC_REAL && JSON.stringify({ isLive: TC_REAL.isLive, src: TC_REAL.src }));

/* ── 2. ?preset=jjoo — 커스텀 미러 채널(yt_…) ───────────────────── */
resetJjoo();
/* 유튜브 Holodex 생방(마나)도 같이 떠 있는 상황 — 두 생방이 같은 바·점에 올라야 한다. */
livePayload.live = [{ id: YT_LIVE_ID, chId: MANA_YT, chName: '緋八マナ', title: '유튜브 생방 테스트', status: 'live', type: 'stream', org: 'Nijisanji', views: 321 }];
registerItems([TC]);
const extJ = externalLiveItems(null, []);
ok(extJ.length === 1 && extJ[0].id === TC_ID, '2-1 jjoo: 외부 생방 항목 1건', JSON.stringify(extJ.map(x => x.id)));
ok(extJ[0] && extJ[0].extChannelId === CUSTOM_ISUMI, '2-2 jjoo: 커스텀 미러 채널 id(yt_…)에 붙음', extJ[0] && extJ[0].extChannelId);
ok(extJ[0] && extJ[0].liveLabel === '이스미', '2-3 jjoo: 표시 이름은 이스미', extJ[0] && extJ[0].liveLabel);
ok(extJ[0] && extJ[0].manualUrl === TC_URL, '2-4 jjoo: manualUrl 유지', extJ[0] && extJ[0].manualUrl);

renderLiveStrip();
await tick();
let html = strip.innerHTML;
ok(html.includes(`data-lv="${TC_ID}"`) && html.includes('ls-pill is-live'), '2-5 jjoo: LIVE 바에 생방 알약', html.slice(0, 200));
ok(html.includes('<i class="ls-dot"></i>이스미'), '2-6 jjoo: ● 이스미 알약', html.slice(0, 400));
ok(html.includes(`data-lv="${YT_LIVE_ID}"`) && html.includes('<i class="ls-dot"></i>마나'), '2-6b jjoo: 유튜브 생방 ● 마나 알약', html.slice(0, 400));
ok(html.includes('ls-lead"><i class="ls-dot"></i>LIVE'), '2-7 jjoo: 맨 앞 LIVE 표시', html.slice(0, 200));
let rail = railEvent();
ok(Array.isArray(rail) && rail.includes(CUSTOM_ISUMI) && rail.includes('mana'), '2-8 jjoo: 레일 빨간 점에 커스텀 미러 id·유튜브 생방 채널', JSON.stringify(rail));
ok(isItemLive({ id: YT_LIVE_ID, ch: 'mana', title: '유튜브 생방 테스트' }) === true, '2-9 jjoo: 유튜브 생방도 통합 LIVE 상태에 올라감');
ok(isItemLive({ id: TC_ID, ch: 'isumi', isLive: true }) === true, '2-10 jjoo: 외부 항목도 LIVE');

/* ── 3. isLive: false 로 내려가면 사라진다 ────────────────────────── */
registerItems([{ id: TC_ID, ch: 'isumi', isLive: false }]);
ok(externalLiveItems(null, []).length === 0, '3-1 isLive: false 면 외부 생방 목록에서 빠짐');
docEvents.length = 0;
strip.dataset.sig = '';
renderLiveStrip();
html = strip.innerHTML;
ok(!html.includes(TC_ID), '3-2 LIVE 바에서 이스미 알약 사라짐', html.slice(0, 200));
ok(html.includes(YT_LIVE_ID), '3-2b 유튜브 생방 알약은 그대로');
rail = railEvent();
ok(Array.isArray(rail) && !rail.includes(CUSTOM_ISUMI), '3-3 레일 빨간 점에서 이스미 빠짐', JSON.stringify(rail));
ok(Array.isArray(rail) && rail.includes('mana'), '3-4 유튜브 생방 채널의 점은 유지', JSON.stringify(rail));

/* ── 4. ?preset=ogu — 카탈로그 isumi ─────────────────────────────── */
resetOgu();
registerItems([TC]);
const extO = externalLiveItems(null, []);
ok(extO.length === 1 && extO[0].extChannelId === 'isumi' && extO[0].liveLabel === '이스미',
  '4-1 ogu: 카탈로그 isumi 에 붙어 이스미', JSON.stringify(extO.map(x => [x.id, x.extChannelId, x.liveLabel])));
strip.dataset.sig = '';
renderLiveStrip();
html = strip.innerHTML;
ok(html.includes(`data-lv="${TC_ID}"`) && html.includes('<i class="ls-dot"></i>이스미'), '4-2 ogu: LIVE 바에 ● 이스미', html.slice(0, 400));
rail = railEvent();
ok(Array.isArray(rail) && rail.includes('isumi'), '4-3 ogu: 레일 빨간 점 이벤트에 isumi', JSON.stringify(rail));

/* ── 5. 하드코딩 없음 — 다른 채널(레오)의 외부 생방도 같은 규칙 ──── */
registerItems([{
  id: 'tc_999000111', ch: 'reo', date: '2026-12-23', time: '01:00', title: '테스트 외부 생방',
  manual: true, manualUrl: 'https://twitcasting.tv/reo_ex/movie/999000111', isLive: true,
  src: 'twitcasting', thumb: './data/assets/thumbs/tc_844387098.jpg'
}]);
const extR = externalLiveItems(null, []);
ok(extR.some(x => x.id === 'tc_999000111' && x.extChannelId === 'reo' && x.liveLabel === '레오'),
  '5-1 다른 채널(레오) 외부 생방도 포함', JSON.stringify(extR.map(x => [x.id, x.extChannelId, x.liveLabel])));
strip.dataset.sig = '';
renderLiveStrip();
html = strip.innerHTML;
ok(html.includes('data-lv="tc_999000111"') && html.includes('<i class="ls-dot"></i>레오'), '5-2 LIVE 바에 ● 레오', html.slice(0, 500));

/* ── 6. 중복 방지 — 유튜브 생방 목록·skipIds 에 같은 id 가 있으면 뺀다 ─ */
ok(externalLiveItems({ live: [{ id: TC_ID }], upcoming: [] }, []).every(x => x.id !== TC_ID),
  '6-1 유튜브 생방 목록에 같은 id 가 있으면 중복으로 넣지 않음');
ok(externalLiveItems({ live: [], upcoming: [{ id: 'tc_999000111' }] }, []).every(x => x.id !== 'tc_999000111'),
  '6-1b 예정 목록에 같은 id 가 있어도 뺌');
ok(externalLiveItems(null, [TC_ID]).every(x => x.id !== TC_ID), '6-2 skipIds 의 id 도 빼고');

/* ── 7. 채널 문서가 부팅 뒤 늦게 읽혀도 렌더 요청 (isLive 필드 감지) ─ */
let renders = 0;
const off = on(EVENTS.RENDER, () => { renders++; });
S.subsBooted = true;
registerItems([{ id: 'tc_222333444', ch: 'isumi', isLive: true, manual: true, manualUrl: 'https://twitcasting.tv/x/movie/222333444' }]);
ok(renders === 1, '7-1 isLive 항목 등록 시 requestRender', renders);
registerItems([{ id: 'ytVid00001', ch: 'isumi', title: '보통 영상' }]);
ok(renders === 1, '7-2 isLive 없는 항목은 렌더 요청 없음', renders);
off();
S.subsBooted = false;

/* ── 8. 유튜브 생방도 같은 기준 — isItemLive ─────────────────────── */
resetOgu();
ok(setLiveNowIds(['ytLive00001']) === true, '8-1 생방 id 집합 게시');
ok(isItemLive({ id: 'ytLive00001', title: '유튜브 생방' }) === true, '8-2 지금 생방 중인 유튜브 id 는 LIVE');
ok(isItemLive({ id: 'ytOther0001', title: '다른 영상' }) === false, '8-3 생방 아닌 id 는 아님');
ok(isItemLive({ id: 'tc_x', isLive: true }) === true, '8-4 외부 isLive: true 는 그대로 LIVE');
ok(isItemLive(null) === false && isItemLive({}) === false, '8-5 항목·id 없으면 아님');
ok(setLiveNowIds(['ytLive00001']) === false, '8-6 같은 집합이면 변경 없음');
ok(setLiveNowIds([]) === true && !isItemLive({ id: 'ytLive00001' }), '8-7 생방이 끝나 빠지면 LIVE 해제');

/* ── 9. 달력 칸·하루 목록·목록 카드의 빨간 LIVE 표시 ─────────────── */
resetOgu();
const ytLiveItem = { id: 'ytLive00001', ch: 'isumi', date: TODAY, time: '23:00', title: '유튜브 생방 테스트', duration: '', status: 'raw', src: 'rss', thumb: './data/assets/thumbs/tc_844387098.jpg' };
const ytVodItem = { id: 'ytVod000001', ch: 'isumi', date: TODAY, time: '20:00', title: '지난 영상 테스트', duration: '1:00:00', status: 'raw', src: 'rss', thumb: './data/assets/thumbs/tc_844387098.jpg' };
S.curMonth = TODAY.slice(0, 7);
S.selectedDay = TODAY;
S.curCh = 'isumi';
const calGrid = els.get('calGrid') || document.getElementById('calGrid');
const dayLives = els.get('dayLives') || document.getElementById('dayLives');

setLiveNowIds(['ytLive00001']);
calGrid.innerHTML = ''; dayLives.innerHTML = '';
renderCalendar([ytLiveItem, ytVodItem]);
ok((calGrid.innerHTML.match(/cnt-badge live/g) || []).length === 1, '9-1 오늘 칸에 빨간 LIVE 뱃지 1개(유튜브 생방)', (calGrid.innerHTML.match(/cnt-badge[^<]*/g) || []).join(','));
ok((dayLives.innerHTML.match(/dl-live/g) || []).length === 1, '9-2 하루 목록 카드에 LIVE 1개', dayLives.innerHTML.slice(0, 200));
ok(epCardHtml(ytLiveItem).includes('<span class="tag live">LIVE</span>'), '9-3 목록 카드에 LIVE 딱지');
ok(!epCardHtml(ytVodItem).includes('tag live'), '9-4 생방 아닌 영상에는 LIVE 딱지 없음');

/* 생방이 끝나면(수집기·Holodex 갱신) 뱃지가 사라진다 */
setLiveNowIds([]);
calGrid.innerHTML = ''; dayLives.innerHTML = '';
renderCalendar([ytLiveItem, ytVodItem]);
ok(!calGrid.innerHTML.includes('cnt-badge live'), '9-5 생방이 끝나면 달력 칸 LIVE 뱃지 사라짐');
ok(!dayLives.innerHTML.includes('dl-live'), '9-6 하루 목록 LIVE 딱지 사라짐');
ok(!epCardHtml(ytLiveItem).includes('tag live'), '9-7 목록 카드 LIVE 딱지 사라짐');

/* 외부 isLive: true(트위캐스)는 유튜브 생방 목록 없이도 같은 뱃지 */
calGrid.innerHTML = ''; dayLives.innerHTML = '';
renderCalendar([Object.assign({}, TC, { date: TODAY })]);
ok((calGrid.innerHTML.match(/cnt-badge live|sched-tag live/g) || []).length >= 1, '9-8 외부 isLive: true 항목도 같은 빨간 LIVE 뱃지', calGrid.innerHTML.slice(0, 300));
ok(dayLives.innerHTML.includes('<span class="dl-live">LIVE</span>'), '9-9 외부 항목도 하루 목록에 같은 dl-live');
ok(epCardHtml(TC).includes('<span class="tag live">LIVE</span>'), '9-10 외부 항목도 목록 카드에 같은 tag live');

if (fail.length) {
  console.error(`\n외부 생방 LIVE 바·레일 점 테스트 실패 ${fail.length}건 / 통과 ${pass}건`);
  fail.forEach(f => console.error('  ✗ ' + f));
  process.exit(1);
}
console.log(`외부 생방 LIVE 바·레일 점 테스트 통과 ${pass}건`);
process.exit(0);
