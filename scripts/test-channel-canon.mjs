/**
 * 옛 커스텀 미러 채널(yt_<유튜브 채널ID>) 자동 통일 테스트.
 *
 * 재현: ?preset=jjoo 에서 레오·류익치로(야마다)·츠바사·루카·이스미를 유튜브 주소로
 * 다시 추가해 커스텀 채널(`yt_UC…`)로 저장해 둔 기기. 즐겨찾기·오버라이드·메모(커스텀
 * 일정)·요약·보관함 링크·가계부·시리즈 고정·공용 일정 타깃·직접 넣은 영상 링크에
 * 같은 라이버가 두 id 로 쪼개져 있으면 부팅 때 전부 공식 슬러그(reo·ryuichiro·tsubasa·
 * lucakaneshiro·isumi)로 한 번씩 합쳐지고, data/channels.json 에 없는 진짜 외부
 * 커스텀 채널만 yt_… 로 남아야 한다.
 *
 * Run: npm test  (node scripts/test-channel-canon.mjs)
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
const SS = new Map();
globalThis.sessionStorage = {
  getItem: k => (SS.has(k) ? SS.get(k) : null),
  setItem: (k, v) => { SS.set(k, String(v)); },
  removeItem: k => { SS.delete(k); }
};
const LS = new Map();
globalThis.localStorage = {
  getItem: k => (LS.has(k) ? LS.get(k) : null),
  setItem: (k, v) => { LS.set(k, String(v)); },
  removeItem: k => { LS.delete(k); },
  key: i => Array.from(LS.keys())[i] ?? null,
  get length() { return LS.size; }
};
globalThis.fetch = () => Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });

const DATA_DIR = new URL('../data/', import.meta.url);
const readData = rel => JSON.parse(fs.readFileSync(new URL(rel, DATA_DIR), 'utf8'));
const channelsDoc = readData('channels.json');
const schedulesDoc = readData('schedules.json');

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra !== undefined ? ' — ' + extra : ''));
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const REO_YT = 'UCcYrL_GQe8X8K2ARhw_Syww';
const RYU_YT = 'UCzHiiP2r1zyTr8A1-6HtQtw';
const TSU_YT = 'UCcswLVd6KGBf5mIdzeO83bA';
const LUKA_YT = 'UC7Gb7Uawe20QyFibhLl1lzA';
const ISU_YT = 'UCHVSA2OScyef9W7OwPGgJ9w';
const SAKA_YT = 'UCyXBNgCulibV9pRm3ZKpmoQ';
const EXT_YT = 'UCzzExternalChannel0001';
const YT = id => 'yt_' + id;
const EXT_ID = YT(EXT_YT);

const seed = () => {
  LS.clear(); SS.clear();
  LS.set('bg_preset', 'jjoo');
  LS.set('bg_custom_ch', JSON.stringify([
    { id: YT(REO_YT), channelId: REO_YT, name: '스메라기 레오', custom: true, isUnit: false },
    { id: YT(RYU_YT), channelId: RYU_YT, name: '야마다 류이치로', custom: true, isUnit: false },
    { id: YT(TSU_YT), channelId: TSU_YT, name: '하나카고 츠바사', custom: true, isUnit: false },
    { id: YT(LUKA_YT), channelId: LUKA_YT, name: '루카 카네시로', custom: true, isUnit: false },
    { id: YT(ISU_YT), channelId: ISU_YT, name: '시로세 이스미', custom: true, isUnit: false },
    { id: YT(SAKA_YT), channelId: SAKA_YT, name: '사카키 네스', custom: true, isUnit: false },
    { id: EXT_ID, channelId: EXT_YT, name: '진짜 외부 채널', custom: true, isUnit: false, handle: '@ext' }
  ]));
  LS.set('bg_fav_ch', JSON.stringify([
    'mana', 'haru', YT(REO_YT), 'taiga', YT(RYU_YT), YT(TSU_YT), 'reo',
    YT(LUKA_YT), YT(ISU_YT), YT(SAKA_YT), EXT_ID
  ]));
  LS.set('bg_ch_override', JSON.stringify({
    [YT(REO_YT)]: { color: '#f5b841', alias: '레오' },
    [YT(RYU_YT)]: { color: '#6faacf', group: 'RhyZyGy', alias: '야마다' },
    'mana': { alias: '마나' },
    [YT(TSU_YT)]: { color: '#818fbf', group: 'すぷれあ' },
    [EXT_ID]: { alias: '외부' }
  }));
  LS.set('bg_blocked_livers', JSON.stringify([YT(REO_YT), 'UCother']));
  LS.set('bg_fav_series', JSON.stringify([YT(REO_YT) + '::월요일 잡담', 'mana::아침', YT(REO_YT) + '::월요일 잡담']));
  LS.set('bg_custom_vid', JSON.stringify([
    { id: 'vid12345', title: 't', date: '2026-12-24', time: '20:00', targetChannels: [YT(REO_YT), EXT_ID], channelId: YT(REO_YT) }
  ]));
  LS.set('bg_clips', JSON.stringify({
    version: 1, gone: [],
    items: [{ id: 'cl1', url: 'https://x.com/a/status/1', oshi: [YT(RYU_YT), EXT_ID], title: '링크' }]
  }));
  LS.set('custom_ev_c_1', JSON.stringify({ id: 'c_1', isCustom: true, ch: YT(TSU_YT), kind: 'memo', date: '2026-12-24', title: '츠바사 스크랩' }));
  LS.set('custom_ev_c_2', JSON.stringify({ id: 'c_2', isCustom: true, ch: 'mana', kind: 'mengen', date: '2026-12-24', title: '마나 일정', targets: [YT(REO_YT), 'mana'] }));
  LS.set('summary_vid1', JSON.stringify({ ch: YT(REO_YT), date: '2026-12-24', text: '레오 요약', updatedAt: '2026-12-24T00:00:00Z' }));
  LS.set('bg_ledger', JSON.stringify([
    { id: 'lg1', date: '2026-12-24', title: '레오 굿즈', amount: 1000, cur: 'JPY', livers: [YT(REO_YT), YT(RYU_YT)], splits: { [YT(REO_YT)]: 600, [YT(RYU_YT)]: 400 }, updatedAt: '2026-12-24T00:00:00Z' },
    { id: 'lg2', date: '2026-12-23', title: '외부 굿즈', amount: 500, cur: 'JPY', livers: [YT(REO_YT), EXT_ID], updatedAt: '2026-12-23T00:00:00Z' }
  ]));
  LS.set('bg_ledger_meta', JSON.stringify({
    version: 1, categories: [], places: [],
    livers: {
      [YT(REO_YT)]: { name: '레오', updatedAt: '2026-01-01T00:00:00Z' },
      'reo': { name: '레오 공식', updatedAt: '2026-01-02T00:00:00Z' },
      [EXT_ID]: { name: '외부', updatedAt: '2026-01-01T00:00:00Z' }
    },
    deletedLedgerLivers: [YT(RYU_YT)],
    deletedLedgerIds: []
  }));
  SS.set('bg_ch', YT(REO_YT));
};

const JU = await import('../src/core/constants.js');
const { S } = await import('../src/core/store.js');
const channels = await import('../src/services/channels.js');
const { canonicalizeChannelIds } = await import('../src/services/channel-canon.js');
const { loadLedger, loadLedgerMeta } = await import('../src/services/ledger-store.js');
const { loadClips } = await import('../src/services/clips.js');
const cvMod = await import('../src/services/custom-videos.js');
const { loadCustomVideos, isPersonal } = cvMod;
const { loadSummaries } = await import('../src/services/summaries.js');
const { isSubChannel } = await import('../src/services/channel-model.js');

seed();
channels.setCatalogLivers(channelsDoc.channels);

/* 부팅과 같은 순서로 카탈로그·저장소를 올린다 */
const allow = new Set(JU.JJOO_CHANNEL_IDS);
channels.catalogExtraIds().forEach(id => { if (channels.catalogChannelById(id)) allow.add(id); });
S.channels = channelsDoc.channels.filter(c => allow.has(c.id));
S.channels.forEach(c => { if (JU.SHORT_NAMES[c.id]) c.name = JU.SHORT_NAMES[c.id]; S.chMap[c.id] = c; });
S.schedules = channels.canonicalizeScheduleList(schedulesDoc.concat([
  /* 7-2 픽스처: 공용 일정 파일의 reo·isumi 항목은 실제 방송 일정이 바뀔 때마다
     지워지므로(예: PR #44의 아카이브 정리), 미러 id 중복 타깃 정리는 테스트가
     직접 넣은 일정으로 검증한다. 실데이터 확인은 7-2b에서 따로 본다. */
  { id: 'sched_fixture_reo_isumi', ch: YT(REO_YT), targets: [YT(REO_YT), 'isumi', YT(ISU_YT)], date: '2026-12-20' }
]));
channels.loadChannelOverrides();
loadLedger(); loadLedgerMeta(); loadClips(); loadCustomVideos(); loadSummaries();

const changed = canonicalizeChannelIds();
channels.mergeCustomChannels();
channels.applyChannelOverrides();
S.fav = channels.loadFav();

/* ── 1. 커스텀 미러 → 공식 슬러그, 진짜 외부만 유지 ─────────────────── */
const customAfter = JSON.parse(LS.get('bg_custom_ch'));
ok(customAfter.length === 1 && customAfter[0].id === EXT_ID, '1-1 커스텀 목록에는 진짜 외부 채널 하나만', JSON.stringify(customAfter.map(c => c.id)));
ok(changed === true, '1-2 첫 통일은 변경 있음');
[S.channels.find(c => c.id === 'reo'), S.channels.find(c => c.id === 'ryuichiro'), S.channels.find(c => c.id === 'tsubasa'),
  S.channels.find(c => c.id === 'lucakaneshiro'), S.channels.find(c => c.id === 'isumi')].forEach((c, i) => {
  ok(!!c && !c.custom, '1-3 공식 카탈로그 채널이 범위에 올라옴 #' + (i + 1), c && c.id);
});
ok(S.channels.filter(c => c.id === 'reo').length === 1, '1-4 reo 채널 중복 없음');

/* ── 2. 즐겨찾기 순서·중복 ──────────────────────────────────────────── */
const fav = JSON.parse(LS.get('bg_fav_ch'));
const wantFav = ['mana', 'haru', 'reo', 'taiga', 'ryuichiro', 'tsubasa', 'lucakaneshiro', 'isumi', 'sakakiness', EXT_ID];
ok(eq(fav, wantFav), '2-1 즐겨찾기 순서 보존 · 중복 제거 · 공식 슬러그', JSON.stringify(fav));
ok(eq(S.fav, wantFav), '2-2 메모리 S.fav 도 같음', JSON.stringify(S.fav));
ok(!JSON.stringify(fav).includes(YT(REO_YT)), '2-3 옛 yt_ id 남지 않음');
ok(SS.get('bg_ch') === 'reo', '2-4 보던 채널 sessionStorage 도 slug', SS.get('bg_ch'));

/* ── 3. 채널 오버라이드(별칭·색·그룹) ─────────────────────────────── */
const ovr = JSON.parse(LS.get('bg_ch_override'));
ok(ovr['reo'] && ovr['reo'].alias === '레오' && ovr['reo'].color === '#f5b841', '3-1 reo 오버라이드 이동', JSON.stringify(ovr.reo));
ok(ovr['ryuichiro'] && ovr['ryuichiro'].alias === '야마다' && ovr['ryuichiro'].group === 'RhyZyGy' && ovr['ryuichiro'].color === '#6faacf', '3-2 ryuichiro 오버라이드 이동', JSON.stringify(ovr.ryuichiro));
ok(ovr['tsubasa'] && ovr['tsubasa'].group === 'すぷれあ' && ovr['tsubasa'].color === '#818fbf', '3-3 tsubasa 오버라이드 이동', JSON.stringify(ovr.tsubasa));
ok(ovr['mana'] && ovr['mana'].alias === '마나', '3-4 기존 mana 오버라이드 유지');
ok(ovr[EXT_ID] && ovr[EXT_ID].alias === '외부', '3-5 외부 채널 오버라이드 유지');
ok(!ovr[YT(REO_YT)] && !ovr[YT(RYU_YT)] && !ovr[YT(TSU_YT)], '3-6 옛 키 제거');
ok(S.chMap['reo'].alias === '레오' && S.chMap['ryuichiro'].alias === '야마다', '3-7 화면 채널에 적용', S.chMap['reo'].alias);
ok(S.chMap['ryuichiro'].color === '#6faacf' && S.chMap['tsubasa'].group === 'すぷれあ', '3-8 색·그룹도 적용');

/* ── 4. 여러 저장소 참조 ────────────────────────────────────────────── */
ok(eq(JSON.parse(LS.get('bg_blocked_livers')), ['reo', 'UCother']), '4-1 숨긴 라이버', LS.get('bg_blocked_livers'));
ok(eq(JSON.parse(LS.get('bg_fav_series')), ['reo::월요일 잡담', 'mana::아침']), '4-2 시리즈 고정 키', LS.get('bg_fav_series'));
const cv = JSON.parse(LS.get('bg_custom_vid'))[0];
ok(eq(cv.targetChannels, ['reo', EXT_ID]) && cv.channelId === 'reo', '4-3 직접 넣은 영상 링크 targets', JSON.stringify(cv));
ok(cvMod.customVideos.length === 1 && cvMod.customVideos[0].channelId === 'reo' && eq(cvMod.customVideos[0].targetChannels, ['reo', EXT_ID]), '4-4 메모리 customVideos 도 갱신', JSON.stringify(cvMod.customVideos));
const clip = JSON.parse(LS.get('bg_clips')).items[0];
ok(eq(clip.oshi, ['ryuichiro', EXT_ID]), '4-5 보관함 링크 oshi', JSON.stringify(clip.oshi));
ok(S.clipItems[0] && eq(S.clipItems[0].oshi, ['ryuichiro', EXT_ID]), '4-6 메모리 clipItems 도 갱신');
ok(JSON.parse(LS.get('custom_ev_c_1')).ch === 'tsubasa', '4-7 커스텀 일정 ch → tsubasa', LS.get('custom_ev_c_1'));
const c2 = JSON.parse(LS.get('custom_ev_c_2'));
ok(c2.ch === 'mana' && eq(c2.targets, ['reo', 'mana']), '4-8 커스텀 일정 chu 유지 · targets 통일', JSON.stringify(c2));
ok(JSON.parse(LS.get('summary_vid1')).ch === 'reo', '4-9 저장된 요약 ch → reo', LS.get('summary_vid1'));

/* ── 5. 가계부 ──────────────────────────────────────────────────────── */
const led = JSON.parse(LS.get('bg_ledger'));
ok(eq(led[0].livers, ['reo', 'ryuichiro']), '5-1 가계부 내역 livers', JSON.stringify(led[0].livers));
ok(led[0].splits['reo'] === 600 && led[0].splits['ryuichiro'] === 400, '5-2 splits 키도 slug', JSON.stringify(led[0].splits));
ok(eq(led[1].livers, ['reo', EXT_ID]), '5-3 외부 채널은 유지', JSON.stringify(led[1].livers));
const meta = JSON.parse(LS.get('bg_ledger_meta'));
ok(meta.livers['reo'] && meta.livers['reo'].name === '레오 공식', '5-4 메타 livers 충돌 시 최신 우선', JSON.stringify(meta.livers['reo']));
ok(meta.livers[EXT_ID] && !meta.livers[YT(REO_YT)], '5-5 메타 외부 유지 · 옛 키 제거');
ok(eq(meta.deletedLedgerLivers, ['ryuichiro']), '5-5b deletedLedgerLivers slug', JSON.stringify(meta.deletedLedgerLivers));
ok(S.ledgerEntries[0] && eq(S.ledgerEntries.find(e => e.id === 'lg1').livers, ['reo', 'ryuichiro']), '5-6 메모리 ledgerEntries 도 갱신');

/* ── 6. 프리셋 밖 공식 채널 추적 · 개인/유닛 판정 ──────────────────── */
const extras = JSON.parse(LS.get('bg_catalog_ch_jjoo') || '[]');
['reo', 'ryuichiro', 'tsubasa', 'lucakaneshiro', 'isumi'].forEach(id => ok(extras.includes(id), '6-1 bg_catalog_ch_jjoo 에 ' + id));
ok(!extras.includes('mana') && !extras.includes(EXT_ID), '6-2 프리셋 기본 채널·외부 채널은 추가 목록에 없음', JSON.stringify(extras));
ok(isPersonal('tsubasa') && isPersonal('lucakaneshiro'), '6-3 프리셋 밖 공식 라이버도 개인 채널');
ok(!isSubChannel(S.chMap['tsubasa']), '6-4 tsubasa 는 유닛 채널이 아님');
ok(S.chMap[EXT_ID] && S.chMap[EXT_ID].custom, '6-5 외부 채널은 커스텀으로 유지');
ok(channels.readCatalogExtras().includes('tsubasa'), '6-6 다음 부팅에서도 extras 를 읽음');

/* ── 7. 공용 일정 타깃 정규화(파일은 안 고침) ───────────────────────── */
const tsuSched = S.schedules.find(x => x.id === 'sched_20261227_0430_tsubasa');
ok(tsuSched && tsuSched.ch === 'tsubasa' && eq(tsuSched.targets, ['tsubasa', 'yuno']), '7-1 일정 ch·targets 정규화', tsuSched && JSON.stringify([tsuSched.ch, tsuSched.targets]));
const reoSched = S.schedules.find(x => x.id === 'sched_fixture_reo_isumi');
ok(reoSched && reoSched.ch === 'reo' && eq(reoSched.targets, ['reo', 'isumi']), '7-2 reo·isumi 중복 타깃 정리', reoSched && JSON.stringify([reoSched.ch, reoSched.targets]));
/* 실제 공용 일정 파일에도 같은 정규화가 걸린다 — 현재 남아 있는 reo 항목의 미러 타깃이
   공식 슬러그 하나로 접히는지 확인한다(항목이 없는 시기에는 건너뜀). */
const reoLive = S.schedules.find(x => x.ch === 'reo' && Array.isArray(x.targets) && x.targets.includes('reo'));
ok(!reoLive || (reoLive.targets.filter(t => t === 'reo').length === 1 && !JSON.stringify(reoLive.targets).includes('yt_UC')), '7-2b 실제 공용 일정의 미러 타깃 중복 제거', reoLive && JSON.stringify(reoLive.targets));
ok(!JSON.stringify(S.schedules).includes('yt_UC'), '7-3 메모리 일정에 yt_UC 없음');

/* ── 8. 멱등성 ──────────────────────────────────────────────────────── */
const snapshot = () => JSON.stringify(['bg_custom_ch', 'bg_fav_ch', 'bg_ch_override', 'bg_blocked_livers', 'bg_fav_series',
  'bg_custom_vid', 'bg_clips', 'custom_ev_c_1', 'custom_ev_c_2', 'summary_vid1', 'bg_ledger', 'bg_ledger_meta', 'bg_catalog_ch_jjoo']
  .map(k => [k, LS.get(k)]));
const before = snapshot();
const changed2 = canonicalizeChannelIds();
ok(changed2 === false, '8-1 두 번째 호출은 변경 없음', changed2);
ok(snapshot() === before, '8-2 저장 값 그대로');
ok(eq(channels.canonicalChannelList([YT(REO_YT), 'reo', 'mana']), ['reo', 'mana']), '8-3 canonicalChannelList 순서·중복');

/* ── 9. 공식 채널 재추가 시 기존 슬러그 재사용 ─────────────────────── */
ok(channels.officialCatalogIdForYt(REO_YT) === 'reo', '9-1 유튜브 채널 ID → reo');
ok(channels.officialCatalogIdForYt(RYU_YT) === 'ryuichiro', '9-2 → ryuichiro');
ok(channels.officialCatalogIdForYt(TSU_YT) === 'tsubasa', '9-3 → tsubasa');
ok(channels.officialCatalogIdForYt(LUKA_YT) === 'lucakaneshiro', '9-4 → lucakaneshiro');
ok(channels.officialCatalogIdForYt(ISU_YT) === 'isumi', '9-5 → isumi');
ok(channels.officialCatalogIdForYt(EXT_YT) === '', '9-6 외부 채널은 매핑 없음');
const beforeLen = S.channels.length;
const reoAgain = channels.ensureCatalogChannel('isumi');
ok(reoAgain && reoAgain.id === 'isumi' && S.channels.length === beforeLen, '9-7 이미 있는 공식 채널은 중복 생성 없이 재사용');
ok(channels.canonicalChannelId(YT(EXT_YT)) === EXT_ID, '9-8 매핑 없는 yt_ 는 그대로');
ok(channels.canonicalChannelId(YT(REO_YT)) === 'reo', '9-9 매핑 있는 yt_ 는 slug');

/* ── 10. 실제 data/channels.json 의 다섯 라이버 매핑 확인 ───────────── */
const chById = new Map(channelsDoc.channels.map(c => [c.id, c]));
['reo', 'ryuichiro', 'tsubasa', 'lucakaneshiro', 'isumi'].forEach(id => {
  const c = chById.get(id);
  ok(!!c && !!c.ytChannelId && channels.officialCatalogIdForYt(c.ytChannelId) === id, '10 ' + id + ' 매핑');
});

if (fail.length) {
  console.error(`\n채널 id 정식화 테스트 실패 ${fail.length}건 / 통과 ${pass}건`);
  fail.forEach(f => console.error('  ✗ ' + f));
  process.exit(1);
}
console.log(`채널 id 정식화 테스트 통과 ${pass}건`);
