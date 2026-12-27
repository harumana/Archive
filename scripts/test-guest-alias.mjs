/**
 * 커스텀 채널 ↔ 카탈로그 라이버 게스트 색인 테스트.
 *
 * 재현: 2026-12-20 22:30 ミューコミVR(VMwvWlmcRKY)는 게스트 색인에
 * guests:['isumi','reo'] 로 적히는데, ?preset=jjoo 처럼 카탈로그 라이버를
 * 커스텀 채널(yt_UCcYrL_… 레오)로 다시 추가해 둔 기기에서는 그 id 가 내
 * 채널로 잡히지 않아 00:31 자동 수집 뒤 달력·목록에서 사라졌다.
 *
 * Run: npm test  (node scripts/test-guest-alias.mjs)
 */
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
globalThis.fetch = () => Promise.resolve({ ok: false, json: () => Promise.resolve(null), status: 404 });

const { S } = await import('../src/core/store.js');
const { setCatalogLivers } = await import('../src/services/channels.js');
const { catalogAliasesOf, isMyChannelOn, matchItem, chLabel, chObj, guestDisplayName, guestShortName, shortName, tabName, myChannelLabel, channelTextName } = await import('../src/services/channel-model.js');
const { allItems } = await import('../src/services/library.js');

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra ? ' — ' + extra : ''));
}

const REO_YT = 'UCcYrL_GQe8X8K2ARhw_Syww';
const CUSTOM_REO = 'yt_' + REO_YT;                 // 연주 님 커스텀 레오 채널
const ISUMI_YT = 'UCHVSA2OScyef9W7OwPGgJ9w';
const CUSTOM_ISUMI = 'yt_' + ISUMI_YT;

setCatalogLivers([
  { id: 'reo', ytChannelId: REO_YT },
  { id: 'isumi', ytChannelId: ISUMI_YT },
  { id: 'taiga', ytChannelId: 'UCxTIuegV_aaaaaaaaaaa' }
]);

function reset(scope) {
  S.items.clear();
  S.schedules = [];
  S.curCh = scope;
  S.fav = ['mana', 'haru', CUSTOM_REO];
  S.chMap = {
    mana: { id: 'mana', name: '마나' },
    haru: { id: 'haru', name: '하루' },
    [CUSTOM_REO]: { id: CUSTOM_REO, channelId: REO_YT, custom: true, isUnit: false, name: '스메라기 레오' },
    [CUSTOM_ISUMI]: { id: CUSTOM_ISUMI, channelId: ISUMI_YT, custom: true, isUnit: false, name: '시로세 이스미' }
  };
  S.channels = Object.values(S.chMap);
}

const collabItem = () => ({
  id: 'VMwvWlmcRKY', ch: 'collab', chName: 'ミューコミVR', guests: ['isumi', 'reo'],
  date: '2026-12-20', time: '22:31', title: 'にじさんじ 所属「#すぷれあ」から皇れおさん 城瀬いすみさん 登場!【#ミューコミVR】',
  duration: '', status: 'raw', src: 'holodex', pub: '2026-12-14T01:36:35+09:00'
});

/* ── 1. 카탈로그 별칭 ─────────────────────────────────────────── */
reset(CUSTOM_REO);
ok(JSON.stringify(catalogAliasesOf(CUSTOM_REO)) === JSON.stringify([CUSTOM_REO, 'reo']),
  '1-1 커스텀 레오 → [yt_…, reo]', JSON.stringify(catalogAliasesOf(CUSTOM_REO)));
ok(JSON.stringify(catalogAliasesOf('reo')) === JSON.stringify(['reo']), '1-2 기본 reo 는 그대로');
ok(isMyChannelOn('reo') === true, '1-3 즐겨찾기 커스텀 레오가 기본 reo 를 대신함');
ok(isMyChannelOn('isumi') === false, '1-4 안 켠 커스텀 이스미는 꺼짐');
ok(isMyChannelOn(CUSTOM_REO) === true, '1-5 커스텀 레오 자체도 켜짐');

/* ── 2. 커스텀 레오 채널 화면에서 게스트 색인 항목이 보임 ─────── */
reset(CUSTOM_REO);
const it2 = collabItem();
ok(matchItem(it2) === true, '2-1 커스텀 레오 화면: guests [isumi, reo] 표시');

reset('all');
ok(matchItem(collabItem()) === true, '2-2 전체 화면: 커스텀 레오 즐겨찾기로 표시');

reset('isumi');
S.curCh = CUSTOM_ISUMI;
S.fav = ['mana', 'haru', CUSTOM_ISUMI];
ok(matchItem(collabItem()) === true, '2-3 커스텀 이스미 화면: guests [isumi, reo] 표시');

reset('taiga');
ok(matchItem(collabItem()) === false, '2-4 관계없는 채널(타이가) 화면: 안 보임');

/* ── 3. 일정 카드는 화면에 보이는 실제 항목으로만 대체된다 ────── */
const sched = () => ({
  id: 'sched_20261220_2230_reo_mc1242', ch: REO_YT, targets: ['reo', CUSTOM_REO, 'isumi'],
  date: '2026-12-20', time: '22:30', title: 'ミューコミVR 게스트 출연 (스메라기 레오 · 시로세 이스미)',
  videoId: 'VMwvWlmcRKY', isLive: false, durationSec: 7590, kind: 'etc', isCustom: true, isSchedule: true
});

/* 3-1 실제 항목이 게스트 색인에 있고 커스텀 레오 화면에 걸리면 → 일정 대신 실제 항목 하나 */
reset(CUSTOM_REO);
S.items.set('VMwvWlmcRKY', collabItem());
S.schedules = [sched()];
const ids31 = allItems().map(x => x.id);
ok(ids31.includes('VMwvWlmcRKY'), '3-1 실제 항목 표시', JSON.stringify(ids31));
ok(!ids31.includes('sched_20261220_2230_reo_mc1242'), '3-2 중복 일정 카드는 숨김', JSON.stringify(ids31));

/* 3-2 실제 항목이 이 화면에 안 걸리면(예: guests 가 다른 채널) → 종료된 일정 카드가 남는다 */
reset('taiga');
S.fav = ['taiga'];
S.items.set('VMwvWlmcRKY', collabItem());
S.schedules = [sched()];
const ids32 = allItems().map(x => x.id);
ok(matchItem(S.items.get('VMwvWlmcRKY')) === false, '3-3 안 보이는 실제 항목은 이 화면에서 빠짐');
ok(ids32.includes('sched_20261220_2230_reo_mc1242'), '3-4 종료된 일정 카드로 남음', JSON.stringify(ids32));

/* ── 4. 실제 데이터 모양 (data/guests/reo.json) ───────────────── */
try {
  const fs = await import('node:fs');
  const doc = JSON.parse(fs.readFileSync(new URL('../data/guests/reo.json', import.meta.url), 'utf8'));
  const real = (doc.items || []).find(it => it.id === 'VMwvWlmcRKY');
  ok(!!real && Array.isArray(real.guests) && real.guests.includes('reo'), '4-1 data/guests/reo.json 에 레오 게스트로 등록됨');
  reset(CUSTOM_REO);
  S.items.set(real.id, real);
  ok(matchItem(S.items.get(real.id)) === true, '4-2 실제 데이터: 커스텀 레오 화면에 표시');
} catch (e) {
  fail.push('4-x 실제 데이터 검증 — ' + e.message);
}

/* ── 5. 커스텀 채널 화면의 게스트 출연 라벨 ───────────────────── */
reset(CUSTOM_REO);
const hostItem = { id: 'hostSk', ch: 'skm', chName: '3SKM', guests: ['reo'], date: '2026-12-16', title: 't' };
ok(chLabel(hostItem) === '3SKM · 레오', '5-1 커스텀 레오 → 카탈로그 이름표 "레오"', chLabel(hostItem));

/* ── 6. 사카키 네스 — 커스텀 채널과 게스트 색인 ─────────────── */
try {
  const fs = await import('node:fs');
  const chDoc = JSON.parse(fs.readFileSync(new URL('../data/channels.json', import.meta.url), 'utf8'));
  const ness = (chDoc.channels || []).find(c => c.id === 'sakakiness');
  ok(!!ness && ness.ytChannelId === 'UCyXBNgCulibV9pRm3ZKpmoQ' && ness.unit === '3SKM' && ness.ja === '榊ネス',
    '6-1 channels.json 사카키 네스 항목(3SKM·榊ネス)');
  const { CATALOG_LIVER_IDS } = await import('../src/core/constants.js');
  ok(CATALOG_LIVER_IDS.has('sakakiness'), '6-2 CATALOG_LIVER_IDS 에 sakakiness');
  const gdoc = JSON.parse(fs.readFileSync(new URL('../data/guests/sakakiness.json', import.meta.url), 'utf8'));
  ok((gdoc.items || []).length > 50, '6-3 guests/sakakiness.json 게스트 색인', String((gdoc.items || []).length));
  setCatalogLivers(chDoc.channels);
  const customNess = 'yt_' + ness.ytChannelId;
  S.items.clear(); S.schedules = []; S.curCh = customNess; S.fav = [customNess];
  S.chMap = { [customNess]: { id: customNess, channelId: ness.ytChannelId, custom: true, isUnit: false, name: '사카키 네스' } };
  S.channels = Object.values(S.chMap);
  const gi = (gdoc.items || []).find(it => it.ch !== 'collab') || (gdoc.items || [])[0];
  ok(matchItem(gi) === true, '6-4 커스텀 네스 채널 화면에 게스트 색인 항목 표시', gi && gi.id);
} catch (e) {
  fail.push('6-x 사카키 네스 검증 — ' + e.message);
}

/* ── 7. 카탈로그 게스트 id → 한글 라벨 (nagisatrout 등) ────────── */
try {
  const fs = await import('node:fs');
  const chDoc = JSON.parse(fs.readFileSync(new URL('../data/channels.json', import.meta.url), 'utf8'));
  const liverDoc = JSON.parse(fs.readFileSync(new URL('../data/nijisanji-livers.json', import.meta.url), 'utf8'));
  globalThis.fetch = (url) => String(url).includes('nijisanji-livers.json')
    ? Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(liverDoc) })
    : Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
  const { loadLiverDict } = await import('../src/services/liver-dict.js');
  await loadLiverDict();
  setCatalogLivers(chDoc.channels);
  S.items.clear(); S.schedules = []; S.curCh = 'all';
  S.fav = ['mana'];
  S.chMap = { mana: { id: 'mana', name: '마나' } };
  S.channels = Object.values(S.chMap);
  const item = {
    id: 'aaWSrYJznMM', ch: 'collab', chName: '天宮 こころ', guests: ['mana', 'nagisatrout'],
    date: '2026-02-23', title: '✯┊3D弾き語り凸待ち┊にじさんじのみんなと ゆったり弾き語り。'
  };
  const label = chLabel(item);
  ok(label === '콜라보 · 마나, 나기사', '7-1 nagisatrout → 나기사 (짧은 이름)', label);
  ok(guestDisplayName('nagisatrout') === '나기사 트라우트', '7-2 guestDisplayName nagisatrout', guestDisplayName('nagisatrout'));
  ok(guestDisplayName('usamirito') === '우사미 리토', '7-3 guestDisplayName usamirito', guestDisplayName('usamirito'));
  ok(guestDisplayName('saikiittetsu') === '사이키 잇테츠', '7-4 guestDisplayName saikiittetsu', guestDisplayName('saikiittetsu'));
  ok(guestDisplayName('tsubasa') === '하나카고 츠바사', '7-5 guestDisplayName tsubasa', guestDisplayName('tsubasa'));
} catch (e) {
  fail.push('7-x 카탈로그 게스트 라벨 검증 — ' + e.message);
}

/* ── 8. 다른 프리셋 라이버 항목 — 카탈로그 이름·색, 유닛 오판 금지 ── */
try {
  const fs = await import('node:fs');
  const chDoc = JSON.parse(fs.readFileSync(new URL('../data/channels.json', import.meta.url), 'utf8'));
  setCatalogLivers(chDoc.channels);
  LS.set('bg_preset', 'jjoo');
  S.items.clear(); S.schedules = [];
  S.curCh = 'kanae';
  S.fav = ['mana', 'haru', 'taiga', 'sunny', 'kanae'];
  S.chMap = {
    mana: { id: 'mana', name: '緋八マナ' },
    kanae: { id: 'kanae', name: '叶' }
  };
  S.channels = Object.values(S.chMap);
  /* 실제 jjoo 프리셋에는 없는 ogu 기본 라이버 kuzuha 항목 (ti1VjMP9i1Q) */
  const cross = {
    id: 'ti1VjMP9i1Q', ch: 'kuzuha', date: '2026-12-23', time: '21:00',
    title: '【#にじZIPPO】ZIPPOとコラボしちゃいます【叶と】', guests: ['kanae']
  };
  const ch = chObj(cross);
  ok(ch.name === '쿠즈하' && ch.color === '#C95A6B', '8-1 다른 프리셋 라이버 chObj → 카탈로그 이름·색', JSON.stringify({name: ch.name, color: ch.color}));
  ok(chLabel(cross) === '쿠즈하 · 카나에', '8-2 다른 프리셋 라이버 chLabel → 쿠즈하 · 카나에', chLabel(cross));

  /* 8-3 단일 채널 카드 — 개인 라이버는 전부 한국어, 유닛은 공식 원문 */
  S.curCh = 'all';
  const card = ch => chLabel({ id: 'card01', ch, date: '2026-12-23', title: 't' });
  ok(card('kuzuha') === '쿠즈하', '8-3a 다른 프리셋 라이버 카드 → 쿠즈하', card('kuzuha'));
  ok(card('mana') === '마나', '8-3b 카드 mana → 마나 (창에 緋八マナ가 있어도)', card('mana'));
  ok(card('kanae') === '카나에', '8-3c 카드 kanae → 카나에 (창에 叶이 있어도)', card('kanae'));
  ok(card('ryuichiro') === '야마다', '8-3d 카드 ryuichiro → 야마다', card('ryuichiro'));
  ok(card('taiga') === '타이가', '8-3e 카드 taiga → 타이가', card('taiga'));
  ok(card('isumi') === '이스미', '8-3f 카드 isumi → 이스미', card('isumi'));
  ok(card('facs') === 'FAC2RS' && card('voltaction') === 'VOLTACTION' && card('chronoir') === 'ChroNoiR'
    && card('rofmao') === 'ROF-MAO' && card('oriens') === 'Oriens' && card('rhyzygy') === 'RhyZyGy'
    && card('vdlz') === 'VΔLZ' && card('speciale') === 'Speciale' && card('skm') === '3SKM',
    '8-3g 유닛 카드는 공식 원문 그대로', JSON.stringify(['facs','voltaction','chronoir','rofmao','oriens','rhyzygy','vdlz','speciale','skm'].map(card)));
  ok(shortName({ id: 'mana', name: '緋八マナ' }) === '마나' && tabName({ id: 'kanae', name: '叶' }) === '카나에'
    && shortName({ id: 'kuzuha', name: '쿠즈하', ja: '葛葉' }) === '쿠즈하',
    '8-3h shortName/tabName 도 같은 규칙 → 마나·카나에·쿠즈하', JSON.stringify([shortName({ id: 'mana', name: '緋八マナ' }), tabName({ id: 'kanae', name: '叶' })]));
  ok(myChannelLabel({ id: 'yt_X', custom: true, channelId: chDoc.channels.find(c => c.id === 'mana').ytChannelId, name: '히바치 마나' }) === '마나',
    '8-3i 커스텀 미러 채널 라벨도 카탈로그 한국어 이름표', myChannelLabel({ id: 'yt_X', custom: true, channelId: chDoc.channels.find(c => c.id === 'mana').ytChannelId, name: '히바치 마나' }));

  /* 8-4 사용자 별칭이 모든 규칙보다 먼저 */
  S.chMap.kanae.alias = '내 카나에';
  ok(card('kanae') === '내 카나에', '8-4a 사용자 별칭 우선 (카드)', card('kanae'));
  S.curCh = 'kanae';
  ok(chLabel(cross) === '쿠즈하 · 내 카나에', '8-4b 사용자 별칭이 출연 배지에도 적용', chLabel(cross));
  S.curCh = 'all';
  delete S.chMap.kanae.alias;

  /* 8-5 외부 YouTube 채널 원문(it.chName) — 사전에 있는 라이버는 한국어, 없는 채널은 원문 */
  ok(channelTextName('夜見れな') === '요루미 레나', '8-5a chName 夜見れな → 요루미 레나', channelTextName('夜見れな'));
  ok(channelTextName('本間ひまわり - Himawari Honma') === '혼마 히마와리', '8-5b 영문 병기 chName → 혼마 히마와리', channelTextName('本間ひまわり - Himawari Honma'));
  ok(channelTextName('戌亥とこ -Inui Toko') === '이누이 토코', '8-5c 戌亥とこ → 이누이 토코 (엉뚱한 퍼지 매치 없음)', channelTextName('戌亥とこ -Inui Toko'));
  ok(channelTextName('にじさんじ') === 'にじさんじ' && channelTextName('ミューコミVR') === 'ミューコミVR',
    '8-5d 사전에 없는 외부 채널은 원문 그대로', channelTextName('にじさんじ'));
  ok(chLabel({ id: 'c9', ch: 'collab', chName: '夜見れな', date: '2026-12-23', title: 't', guests: [] }) === '요루미 레나',
    '8-5e 콜라보 항목 chName → 한국어 라벨', chLabel({ id: 'c9', ch: 'collab', chName: '夜見れな', date: '2026-12-23', title: 't', guests: [] }));
} catch (e) {
  fail.push('8-x 다른 프리셋 라이버 라벨 검증 — ' + e.message);
}

/* ── 9. 콜라보 출연 배지 3명 + 짧은 이름 (v2.2.79) ──────────────── */
try {
  const fs = await import('node:fs');
  const chDoc = JSON.parse(fs.readFileSync(new URL('../data/channels.json', import.meta.url), 'utf8'));
  const liverDoc = JSON.parse(fs.readFileSync(new URL('../data/nijisanji-livers.json', import.meta.url), 'utf8'));
  const collabDoc = JSON.parse(fs.readFileSync(new URL('../data/channels/collab.json', import.meta.url), 'utf8'));
  setCatalogLivers(chDoc.channels);
  S.items.clear(); S.schedules = []; S.curCh = 'all'; S.query = '';
  S.fav = ['mana'];
  S.chMap = { mana: { id: 'mana', name: '마나' }, kanae: { id: 'kanae', name: '카나에' } };
  S.channels = Object.values(S.chMap);

  const mi = (guests, extra) => Object.assign({ id: 'c9', ch: 'collab', chName: 'テスト', date: '2026-12-23', title: 't', guests }, extra || {});
  ok(chLabel(mi(['mana', 'kanae', 'taiga'])) === '콜라보 · 마나, 카나에, 타이가',
    '9-1 평소에도 3명까지 표시', chLabel(mi(['mana', 'kanae', 'taiga'])));
  ok(chLabel(mi(['mana', 'kanae', 'taiga', 'haru'])) === '콜라보 · 마나, 카나에, 타이가 외 1',
    '9-2 4명 이상이면 외 N', chLabel(mi(['mana', 'kanae', 'taiga', 'haru'])));

  const shortCases = [
    ['lucakaneshiro', '루카'], ['luca_kaneshiro', '루카'], ['vox_akuma', '복스'], ['shu_yamino', '슈'],
    ['ryuichiro', '야마다'], ['yamada_ryuichiro', '야마다'], ['kagami_hayato', '카가미'], ['fuwa_minato', '후와'],
    ['usamirito', '리토'], ['usami_rito', '리토'], ['saikiittetsu', '잇테츠'], ['saiki_ittetsu', '잇테츠'],
    ['akagiwen', '웬'], ['akagi_wen', '웬'], ['sakakiness', '네스'], ['sakaki_ness', '네스'],
    ['nagisatrout', '나기사'], ['nagisa_trout', '나기사'], ['lauren_iroas', '로렌'],
    ['yorumi_rena', '레나'], ['honma_himawari', '히마와리']
  ];
  const badShort = shortCases.filter(([g, want]) => guestShortName(g) !== want)
    .map(([g, want]) => `${g}: ${guestShortName(g)} (기대 ${want})`);
  ok(!badShort.length, '9-3 확정 짧은 이름 매핑', badShort.join(' / '));

  /* 사전에 짧은 이름이 없는 일본어 이름·1자 토큰은 풀네임 그대로 (무리한 일괄 절단 금지) */
  ok(guestShortName('shiina_yuika') === '시이나 유이카', '9-4a 일본어 이름은 풀네임 유지', guestShortName('shiina_yuika'));
  ok(guestShortName('yu_q_wilson') === '유 Q. 윌슨', '9-4b 1자 토큰 유 Q. 윌슨은 풀네임 유지', guestShortName('yu_q_wilson'));
  ok(guestDisplayName('lucakaneshiro') === '루카 카네시로' && guestShortName('lucakaneshiro') === '루카',
    '9-4c guestDisplayName 은 기존 풀네임 유지 · 짧은 이름은 guestShortName');

  /* 사용자 별칭 우선 */
  S.chMap.mana.alias = '내 마나';
  ok(chLabel(mi(['mana', 'kanae'])) === '콜라보 · 내 마나, 카나에', '9-5a 사용자 별칭이 짧은 이름보다 먼저', chLabel(mi(['mana', 'kanae'])));
  delete S.chMap.mana.alias;

  /* 367g3VsoGWg — 슈 추가 + 실제 데이터 라벨 */
  const lux = (collabDoc.items || []).find(x => x.id === '367g3VsoGWg');
  ok(!!lux && Array.isArray(lux.guests) && lux.guests.includes('lucakaneshiro') && lux.guests.includes('shu_yamino'),
    '9-6a 367g3VsoGWg guests 에 lucakaneshiro·shu_yamino', JSON.stringify(lux && lux.guests));
  ok(!!lux && chLabel(lux) === '콜라보 · 루카, 슈, 복스', '9-6b 367g3VsoGWg 라벨 = 콜라보 · 루카, 슈, 복스', lux && chLabel(lux));

  /* 라이버 사전: nagisa_arcinia 삭제(268명) · 나기사 충돌 없음 */
  ok((liverDoc.livers || []).length === 268 && liverDoc.count && liverDoc.count.livers === 268,
    '9-7a 라이버 사전 268명', String((liverDoc.livers || []).length));
  ok(!(liverDoc.livers || []).some(l => l.key === 'nagisa_arcinia'), '9-7b nagisa_arcinia 삭제');
  ok((liverDoc.livers || []).some(l => l.key === 'nagisa_trout' && l.koShort === '나기사'), '9-7c nagisa_trout koShort 나기사');
  const { LIVER_DICT } = await import('../src/services/liver-dict.js');
  ok(LIVER_DICT.koHeadAmbiguous.size === 0, '9-7d 나기사 동명이인 충돌 없음', JSON.stringify([...LIVER_DICT.koHeadAmbiguous]));
} catch (e) {
  fail.push('9-x 콜라보 배지 짧은 이름 검증 — ' + e.message);
}

/* ── 10. 사용자 채널 별칭이 it.chName 원문보다 먼저 · 출연 접미사 없음 (v2.3.3) ── */
try {
  const fs = await import('node:fs');
  const chDoc = JSON.parse(fs.readFileSync(new URL('../data/channels.json', import.meta.url), 'utf8'));
  setCatalogLivers(chDoc.channels);
  const ritoCat = (chDoc.channels || []).find(c => c.id === 'usamirito');
  ok(!!ritoCat && !!ritoCat.ytChannelId, '10-0 channels.json usamirito 항목', ritoCat && ritoCat.ytChannelId);

  /* 마나 화면에서 리토 채널 항목(guests:['mana']) — it.chName 이 박혀 있어도 별칭이 먼저 */
  S.items.clear(); S.schedules = []; S.query = ''; S.curCh = 'mana'; S.fav = ['mana'];
  S.chMap = {
    mana: { id: 'mana', name: '緋八マナ' },
    usamirito: { id: 'usamirito', name: '宇佐美リト', alias: '리토' }
  };
  S.channels = Object.values(S.chMap);
  const ritoItem = {
    id: 'w--zCML1-8o', ch: 'usamirito', chName: '우사미 리토', guests: ['mana'],
    date: '2026-12-27', time: '02:29', title: '【雑談ラジオ】#にじ24ラジオ でリトとマナはべしゃりたい with 緋八マナ【宇佐美リト/にじさんじ】'
  };
  ok(chLabel(ritoItem) === '리토 · 마나', '10-1 chName 보다 사용자 별칭 우선 → "리토 · 마나"', chLabel(ritoItem));
  ok(!chLabel(ritoItem).includes('출연'), '10-2 출연 접미사 없음', chLabel(ritoItem));
  delete S.chMap.usamirito.alias;
  ok(chLabel(ritoItem) === '우사미 리토 · 마나', '10-3 별칭 없으면 원래대로 우사미 리토 · 마나', chLabel(ritoItem));

  /* 카탈로그 id 항목인데 이 기기에는 커스텀 미러(yt_…)만 있고 거기에 별칭을 둔 경우 */
  S.chMap = { mana: { id: 'mana', name: '緋八マナ' } };
  S.channels = [
    S.chMap.mana,
    { id: 'yt_' + ritoCat.ytChannelId, channelId: ritoCat.ytChannelId, custom: true, name: '宇佐美リト', alias: '리토' }
  ];
  ok(chLabel(ritoItem) === '리토 · 마나', '10-4 커스텀 미러 별칭도 it.chName 보다 먼저', chLabel(ritoItem));

  /* 별칭이 없는 일반 항목은 기존 그대로 */
  S.chMap = { mana: { id: 'mana', name: '緋八マナ' }, kanae: { id: 'kanae', name: '叶' } };
  S.channels = Object.values(S.chMap);
  S.curCh = 'kanae';
  S.fav = ['mana', 'kanae'];
  const crossNoAlias = {
    id: 'ti1VjMP9i1Q', ch: 'kuzuha', date: '2026-12-23', time: '21:00',
    title: '【#にじZIPPO】ZIPPOとコラボしちゃいます【叶と】', guests: ['kanae']
  };
  ok(chLabel(crossNoAlias) === '쿠즈하 · 카나에', '10-5 별칭 없는 다른 프리셋 라이버 → 쿠즈하 · 카나에', chLabel(crossNoAlias));
} catch (e) {
  fail.push('10-x 사용자 별칭 우선 검증 — ' + e.message);
}

if (fail.length) {
  console.error(`\n게스트 별칭 테스트 실패 ${fail.length}건 / 통과 ${pass}건`);
  fail.forEach(f => console.error('  ✗ ' + f));
  process.exit(1);
}
console.log(`게스트 별칭 테스트 통과 ${pass}건`);
