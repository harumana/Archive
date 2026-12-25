/**
 * 커스텀 미러 채널(yt_… ↔ 카탈로그 라이버)의 카탈로그 문서 동기화 테스트.
 *
 * 재현: ?preset=jjoo 에서 시로세 이스미를 커스텀 유튜브 채널(yt_UCHVSA2…)로 다시
 * 추가해 둔 기기. 트위캐스 생방(tc_844387098)은 data/channels/isumi.json 에만 있는데
 * loadChannel(cid) 이 커스텀 채널이면 customCache(유튜브 RSS)만 읽고 끝나서
 * data/channels/isumi.json 을 불러오지 않았고, matchItem 도 ch:'isumi' 항목을
 * 커스텀 채널(yt_…) 화면에서 걸러 냈다.
 *
 * Run: npm test  (node scripts/test-custom-mirror.mjs)
 */
import fs from 'node:fs';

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

const DATA_DIR = new URL('../data/', import.meta.url);
const readData = rel => JSON.parse(fs.readFileSync(new URL(rel, DATA_DIR), 'utf8'));

const channelsDoc = readData('channels.json');
const isumiDoc = readData('channels/isumi.json');
const isumiGuestDoc = readData('guests/isumi.json');

const fetchCalls = [];
const failIds = new Set();
globalThis.fetch = (url) => {
  const u = String(url);
  fetchCalls.push(u);
  const cm = u.match(/^data\/channels\/([^/]+)\.json$/);
  if (cm) {
    const id = decodeURIComponent(cm[1]);
    if (failIds.has(id)) return Promise.resolve({ ok: false, status: 503, json: () => Promise.resolve(null) });
    try {
      const doc = readData('channels/' + id + '.json');
      /* 트위캐스 생방은 수집기가 끝나면 isLive:false 로 내린다 — LIVE 표시 유지 검사는
         생방 중 상태를 고정해 데이터 시점에 흔들리지 않게 한다. */
      if (id === 'isumi') (doc.items || []).forEach(it => { if (it && it.id === 'tc_844387098') it.isLive = true; });
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(doc) });
    } catch (e) {
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
    }
  }
  const gm = u.match(/^data\/guests\/([^/]+)\.json$/);
  if (gm) {
    const id = decodeURIComponent(gm[1]);
    try {
      const doc = readData('guests/' + id + '.json');
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(doc) });
    } catch (e) {
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
    }
  }
  return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
};

const { S } = await import('../src/core/store.js');
const { loadChannel, registerItems } = await import('../src/services/api.js');
const { setCatalogLivers, catalogRefreshIds, catalogIdForYt } = await import('../src/services/channels.js');
const { matchItem, chLabel } = await import('../src/services/channel-model.js');
const { JJOO_CHANNEL_IDS, OGU_CHANNEL_IDS, PERSONAL_IDS, OGU_PERSONAL_IDS, PRESET_CATALOG_IDS } = await import('../src/core/constants.js');

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra ? ' — ' + extra : ''));
}

const ISUMI_YT = 'UCHVSA2OScyef9W7OwPGgJ9w';
const CUSTOM_ISUMI = 'yt_' + ISUMI_YT;
const TC_ID = 'tc_844387098';
const TC_THUMB = './data/assets/thumbs/tc_844387098.jpg';
const CUSTOM_CACHE_KEY = 'ytch_' + ISUMI_YT;

setCatalogLivers(channelsDoc.channels);

function reset(opt){
  const o = opt || {};
  const customId = o.customId || CUSTOM_ISUMI;
  const ytId = o.channelId || ISUMI_YT;
  const name = o.name || '시로세 이스미';
  S.items.clear();
  S.loadedCh = new Set();
  S.loadedGuest = new Set();
  S.inflight = {};
  S.schedules = [];
  S.curCh = customId;
  S.fav = ['mana', 'haru', customId];
  S.chMap = {
    mana: { id: 'mana', name: '마나' },
    haru: { id: 'haru', name: '하루' },
    [customId]: { id: customId, channelId: ytId, custom: true, isUnit: false, name }
  };
  S.channels = Object.values(S.chMap);
  fetchCalls.length = 0;
  failIds.clear();
  LS.set('bg_preset', o.preset || 'jjoo');
  LS.set('ytch_' + ytId, JSON.stringify({
    fetchedAt: '2026-12-22T14:00:00.000Z', name, count: 1,
    items: [{ id: 'ytVid00001', ch: customId, date: '2026-12-21', time: '20:00', title: '유튜브 방송', duration: '1:00:00', isCustomCh: true, mengen: false, src: '' }]
  }));
}

/* ── 1. 커스텀 미러 채널이 data/channels/isumi.json 을 읽는다 ───────────── */
reset();
await loadChannel(CUSTOM_ISUMI);
ok(fetchCalls.filter(u => u === 'data/channels/isumi.json').length === 1, '1-1 isumi.json 을 한 번 읽음', JSON.stringify(fetchCalls));
ok(S.loadedCh.has(CUSTOM_ISUMI), '1-2 커스텀 채널 loadedCh');
ok(S.loadedCh.has('isumi'), '1-3 기본 채널 isumi 도 loadedCh');
ok(S.items.has('ytVid00001'), '1-4 커스텀 캐시(유튜브) 항목 유지');
const tc = S.items.get(TC_ID);
ok(!!tc, '1-5 트위캐스 항목 등록');
ok(tc && tc.ch === 'isumi', '1-6 카탈로그 항목 ch=isumi', tc && tc.ch);
ok(tc && tc.thumb === TC_THUMB, '1-7 썸네일 유지', tc && tc.thumb);
ok(tc && tc.isLive === true, '1-8 LIVE 표시 유지', tc && String(tc.isLive));
ok(tc && tc.date === '2026-12-22' && tc.time === '23:29', '1-9 12/22 시각 유지', tc && (tc.date + ' ' + tc.time));
ok(tc && tc.src === 'twitcasting', '1-10 src=twitcasting 유지', tc && tc.src);

/* ── 2. 커스텀 미러 채널 화면 / 전체 화면에서 트위캐스 항목이 걸린다 ──── */
S.curCh = CUSTOM_ISUMI;
ok(matchItem(tc) === true, '2-1 커스텀 이스미 화면: tc_844387098 표시');
S.curCh = 'all';
ok(matchItem(tc) === true, '2-2 전체 화면: 즐겨찾기 커스텀 이스미로 표시');
S.curCh = 'mana';
ok(matchItem(tc) === false, '2-3 관계없는 채널(마나) 화면: 안 보임');
S.curCh = CUSTOM_ISUMI;
ok(matchItem({ id: 'otherCh1', ch: 'reo', date: '2026-12-22', title: 't' }) === false, '2-4 다른 카탈로그 채널(reo) 항목은 안 보임');
ok(chLabel(tc) === '이스미', '2-5 커스텀 이스미 화면의 카탈로그 항목 라벨', chLabel(tc));

/* ── 3. 이미 읽힌 기본 채널은 두 번 읽지 않고, 두 번째 로드도 요청 없음 ── */
reset();
await loadChannel(CUSTOM_ISUMI);
fetchCalls.length = 0;
S.loadedCh.delete(CUSTOM_ISUMI);   /* 커스텀 채널만 새로 다시 읽을 때 — 기본 isumi 문서는 이미 로드됨 */
await loadChannel(CUSTOM_ISUMI);
ok(fetchCalls.length === 0, '3-1 isumi 가 이미 로드돼 있으면 재요청 없음', JSON.stringify(fetchCalls));
ok(S.loadedCh.has(CUSTOM_ISUMI), '3-2 커스텀 채널 loadedCh');
ok(S.items.get(TC_ID).thumb === TC_THUMB, '3-3 이미 등록된 항목 유지');

reset();
await loadChannel(CUSTOM_ISUMI);
await loadChannel(CUSTOM_ISUMI);
ok(fetchCalls.filter(u => u === 'data/channels/isumi.json').length === 1, '3-4 같은 채널을 두 번 불러도 한 번만 요청');
ok(S.items.get(TC_ID).isLive === true, '3-5 트위캐스 항목 유지');

/* ── 4. 동시에 부를 때도 한 번만 요청한다 ───────────────────────────────── */
reset();
await Promise.all([loadChannel(CUSTOM_ISUMI), loadChannel(CUSTOM_ISUMI)]);
ok(fetchCalls.filter(u => u === 'data/channels/isumi.json').length === 1, '4-1 동시 호출에도 isumi.json 한 번만 요청', JSON.stringify(fetchCalls));

/* ── 5. isumi.json 이 실패해도 커스텀 캐시 항목은 보이고 loadedCh 는 완료 ─ */
reset();
failIds.add('isumi');
await loadChannel(CUSTOM_ISUMI);
ok(S.loadedCh.has(CUSTOM_ISUMI), '5-1 실패해도 커스텀 채널 loadedCh 완료');
ok(S.items.has('ytVid00001'), '5-2 실패해도 커스텀 캐시 항목은 표시');
ok(!S.loadedCh.has('isumi'), '5-3 실패한 기본 채널은 loadedCh 에 안 넣음(다음 재시도 가능)');

/* ── 6. 커스텀 캐시가 같은 id 로 먼저 들어와도 thumb·isLive 가 남는다 ───── */
reset();
registerItems([{ id: TC_ID, ch: CUSTOM_ISUMI, date: '2026-12-22', time: '23:29', title: '커스텀 캐시 모양', isCustomCh: true }]);
registerItems([{ id: TC_ID, ch: 'isumi', date: '2026-12-22', time: '23:29', title: '誕生日カウントダウンをする不憫な男 笑顔。', thumb: TC_THUMB, isLive: true, src: 'twitcasting' }]);
const merged = S.items.get(TC_ID);
ok(merged && merged.thumb === TC_THUMB && merged.isLive === true, '6-1 병합 뒤에도 thumb·isLive 유지', JSON.stringify(merged));
ok(merged && merged.isCustomCh === true && merged.ch === CUSTOM_ISUMI, '6-2 커스텀 채널 표기(isCustomCh·ch) 유지', merged && merged.ch);

/* ── 7. 수동 새로고침(↻) 대상 id — 미러 채널의 기본 문서 포함, 중복 없음 ─ */
reset();
S.loadedCh.add('mana');
S.loadedCh.add(CUSTOM_ISUMI);
const ids = catalogRefreshIds();
ok(ids.includes('mana'), '7-1 켜 둔 기본 채널 포함', JSON.stringify(ids));
ok(ids.includes('isumi'), '7-2 커스텀 미러의 기본 채널 isumi 포함', JSON.stringify(ids));
ok(ids.length === 2 && new Set(ids).size === 2, '7-3 중복 없음', JSON.stringify(ids));

/* 기본 isumi 도 로드돼 있어도 isumi 는 한 번만 */
S.loadedCh.add('isumi'); S.fav.push('isumi');
ok(catalogRefreshIds().filter(id => id === 'isumi').length === 1, '7-4 기본 채널과 미러가 겹쳐도 한 번');

/* 프리셋이 꺼져 있으면 빈 목록 */
LS.delete('bg_preset');
ok(JSON.stringify(catalogRefreshIds()) === '[]', '7-5 builtinEnabled=false 면 빈 목록');
LS.set('bg_preset', 'jjoo');

/* ── 8. 실제 데이터 확인 — data/channels/isumi.json 의 tc_844387098 ─────── */
const real = (isumiDoc.items || []).find(it => it.id === TC_ID);
ok(!!real && real.ch === 'isumi' && real.thumb === TC_THUMB && real.src === 'twitcasting' && typeof real.isLive === 'boolean',
  '8-1 실제 isumi.json 항목 모양', real && JSON.stringify({ ch: real.ch, thumb: real.thumb, src: real.src, isLive: real.isLive }));
ok(fs.existsSync(new URL('assets/thumbs/tc_844387098.jpg', DATA_DIR)), '8-2 썸네일 파일 존재');

/* ── 9. 두 프리셋 모든 라이버의 YouTube 채널 id ↔ 카탈로그 id 매핑 ────── */
const chById = new Map(channelsDoc.channels.map(c => [c.id, c]));
const presetIds = new Set(JJOO_CHANNEL_IDS.concat(OGU_CHANNEL_IDS, PERSONAL_IDS, OGU_PERSONAL_IDS));
const badMap = [];
presetIds.forEach(id => {
  const c = chById.get(id);
  if (!c) { badMap.push(id + ':channels.json 없음'); return; }
  const yt = c.ytChannelId || c.channelId || '';
  if (!yt) return;   /* collab — YouTube 채널 없음 */
  if (catalogIdForYt(yt) !== id) badMap.push(id + '→' + catalogIdForYt(yt));
});
ok(badMap.length === 0, '9-1 두 프리셋 모든 라이버의 YouTube 채널 id → 카탈로그 id 매핑', badMap.join(', '));
const wantIds = ['ryuichiro', 'isumi', 'reo', 'yuno', 'kuzuha', 'taiga', 'facs', 'rhyzygy', 'splare', 'chronoir',
  'mana', 'haru', 'kanato', 'seraph', 'kanae', 'sunny', 'skiphix', 'sakakiness',
  'voltaction', 'rofmao', 'oriens', 'vdlz', 'speciale', 'skm', 'seitokai'];
const missingIds = wantIds.filter(id => !PRESET_CATALOG_IDS.has(id));
ok(missingIds.length === 0, '9-2 PRESET_CATALOG_IDS 에 두 프리셋 라이버·유닛 포함', missingIds.join(', '));

/* ── 10. 야마다 류이치로(ryuichiro) — jjoo 프리셋에서 커스텀 미러 채널 ─── */
const RYU_YT = chById.get('ryuichiro').ytChannelId;
const CUSTOM_RYU = 'yt_' + RYU_YT;
reset({ customId: CUSTOM_RYU, channelId: RYU_YT, name: '야마다 류이치로', preset: 'jjoo' });
await loadChannel(CUSTOM_RYU);
ok(fetchCalls.filter(u => u === 'data/channels/ryuichiro.json').length === 1, '10-1 커스텀 야마다 채널이 data/channels/ryuichiro.json 을 읽음', JSON.stringify(fetchCalls));
const ryuDoc = readData('channels/ryuichiro.json');
const ryuItem = (ryuDoc.items || []).find(it => it.ch === 'ryuichiro') || (ryuDoc.items || [])[0];
ok(!!ryuItem && !!S.items.get(ryuItem.id), '10-2 야마다 카탈로그 항목 등록');
ok(matchItem(S.items.get(ryuItem.id)) === true, '10-3 커스텀 야마다(yt_…) 화면에 야마다 항목 표시');
ok(chLabel(S.items.get(ryuItem.id)) === '야마다', '10-4 커스텀 야마다 화면 라벨은 야마다', chLabel(S.items.get(ryuItem.id)));
S.curCh = 'all';
ok(matchItem(S.items.get(ryuItem.id)) === true, '10-5 전체 화면(즐겨찾기 포함)에도 표시');
S.curCh = CUSTOM_RYU;
ok(catalogRefreshIds().includes('ryuichiro'), '10-6 수동 새로고침 대상에 ryuichiro 포함', JSON.stringify(catalogRefreshIds()));

/* ── 11. jjoo 프리셋 라이버(마나)를 ogu 프리셋에 커스텀 채널로 추가 ────── */
const MANA_YT = chById.get('mana').ytChannelId;
const CUSTOM_MANA = 'yt_' + MANA_YT;
reset({ customId: CUSTOM_MANA, channelId: MANA_YT, name: '히바치 마나', preset: 'ogu' });
S.fav = ['haru', CUSTOM_MANA];   /* 기본 카탈로그 mana 는 즐겨찾기에 없이 미러로만 */
await loadChannel(CUSTOM_MANA);
ok(fetchCalls.filter(u => u === 'data/channels/mana.json').length === 1, '11-1 ogu 프리셋에서 커스텀 마나가 data/channels/mana.json 을 읽음', JSON.stringify(fetchCalls));
const manaDoc = readData('channels/mana.json');
const manaItem = (manaDoc.items || []).find(it => it.ch === 'mana') || (manaDoc.items || [])[0];
ok(!!manaItem && S.items.get(manaItem.id) && matchItem(S.items.get(manaItem.id)) === true, '11-2 ogu 프리셋 커스텀 마나 화면에 마나 항목 표시');
S.curCh = 'all';
ok(matchItem(S.items.get(manaItem.id)) === true, '11-3 ogu 프리셋 전체 화면에도 표시');
S.curCh = CUSTOM_MANA;
ok(catalogRefreshIds().includes('mana'), '11-4 수동 새로고침 대상에 mana 포함', JSON.stringify(catalogRefreshIds()));

/* ── 12. 프리셋 유닛 채널(RhyZyGy)도 커스텀 미러로 공유된다 ─────────────── */
const RHY_YT = chById.get('rhyzygy').ytChannelId;
const CUSTOM_RHY = 'yt_' + RHY_YT;
reset({ customId: CUSTOM_RHY, channelId: RHY_YT, name: 'RhyZyGy', preset: 'jjoo' });
S.fav = ['haru', CUSTOM_RHY];
await loadChannel(CUSTOM_RHY);
ok(fetchCalls.filter(u => u === 'data/channels/rhyzygy.json').length === 1, '12-1 커스텀 유닛 채널(rhyzygy)도 data/channels/rhyzygy.json 을 읽음', JSON.stringify(fetchCalls));
const rhyDoc = readData('channels/rhyzygy.json');
const rhyItem = (rhyDoc.items || []).find(it => it.ch === 'rhyzygy') || (rhyDoc.items || [])[0];
ok(!!rhyItem && S.items.get(rhyItem.id) && matchItem(S.items.get(rhyItem.id)) === true, '12-2 커스텀 rhyzygy 화면에 항목 표시');
S.curCh = 'all';
ok(matchItem(S.items.get(rhyItem.id)) === true, '12-3 전체 화면에도 표시');
S.curCh = CUSTOM_RHY;
ok(catalogRefreshIds().includes('rhyzygy'), '12-4 수동 새로고침 대상에 rhyzygy 포함', JSON.stringify(catalogRefreshIds()));

if (fail.length) {
  console.error(`\n커스텀 미러 채널 테스트 실패 ${fail.length}건 / 통과 ${pass}건`);
  fail.forEach(f => console.error('  ✗ ' + f));
  process.exit(1);
}
console.log(`커스텀 미러 채널 테스트 통과 ${pass}건`);
