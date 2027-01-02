/**
 * v2.4.3 실측 보강 멀티뷰 (`data/multiview-extra.json`) — 4인·3인 합방 누락 시점 반영 테스트.
 *
 * - data/multiview-extra.json 규격: 실측(actualStartSec) 그룹 24개(4인 16 · 3인 8) · 누락 항목 40개 · 5인 2건 excluded
 * - 11.28 Phasmophobia 4시점(마나·아유무·리리·야마다) · 12.25 Phasmophobia 4시점(VOLTACTION)
 * - VOLTACTION 4인 합방 13건 전부 cells.length === 4 (MH Wilds 46분 편차 포함)
 * - 제목 인원 명시 4인 2건(06.09 風雷叶鬼 · 2022.10.22 幻塔) → 4시점, ch='collab' 2건 개별 채널 승격
 * - 3인 보너스 8건 → 3시점, 실측 시작 시각 t·offsets·exact
 * - 5인 2건(OW · カメレオン)은 넣지 않음
 *
 * - v2.4.5: 자동 수집(auto:true) 묶음 3개 — 2027-01-01 13:03 볼택션 마크 하드코어 4시점
 *   (카나토·세라프·히바리·아키라) · 2026-12-30 R.E.P.O. すぷれあ 4시점 · 2026-12-27 有馬記念 3시점.
 *   기존 실측 보강 24묶음(4인 16 · 3인 8)·40항목·88시각은 그대로 보존된다.
 *
 * - v2.4.8: 2026-04-04 好きだ！ルイス — 마나 통방송(4cbzOL0iBgA · 13:01:22~19:37:14)을 두 라운드에 넣었다.
 *   18:04 敗者復活 = 카나토·루이스·유노·마나 4시점(t=1775293449) · 14:49 予選 = 차이카·루이스·유노·카나토·마나
 *   5시점(t=1775281743 · 공식 5🎞️ 2+3 레이아웃). 검증 묶음(groups)만 5시점까지 — 자동 추정은 4시점 상한 그대로.
 *   starts 1개 추가(107개) · 4시점 17 · 3시점 8 · 5시점 1.
 *
 * Run: npm test  (node scripts/test-multiview-extra.mjs)
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const readJSON = rel => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

/* ── 브라우저 없이 services 를 부르기 위한 최소 스텁 ── */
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
const { loadLiverDict } = await import('../src/services/liver-dict.js');
const { S } = await import('../src/core/store.js');
const MV = await import('../src/services/multiview.js');
const CM = await import('../src/services/channel-model.js');
await loadTagRules();
await loadLiverDict();

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra !== undefined ? ' — ' + JSON.stringify(extra) : ''));
}

const EXTRA = readJSON('data/multiview-extra.json');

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
/* 실측 보강 항목(누락 시점 + 자동 수집 항목)을 앱 loadMultiviewCatalog 처럼 pool 에 병합 —
   duration 이 비어 있던 아카이브 항목(kanato·seraph 등)도 보강 항목의 값으로 채워진다. */
(EXTRA.items || []).forEach(it => {
  if (!it || !it.id) return;
  const prev = poolMap.get(it.id);
  if (!prev) { poolMap.set(it.id, Object.assign({}, it)); return; }
  const next = Object.assign({}, prev);
  Object.keys(it).forEach(k => {
    const v = it[k];
    if (v === undefined || v === null || v === '') return;
    next[k] = v;
  });
  poolMap.set(it.id, next);
});
S.items = poolMap;
const POOL = Array.from(poolMap.values());
const byId = id => poolMap.get(id);

/* ── 1) 보강 파일 규격 ── */
ok(Array.isArray(EXTRA.groups) && EXTRA.groups.length === 30, '1-a 보강 묶음 30개 = 실측 24 + 자동 수집 3(v2.4.5) + 2026-04-04 검증 2(v2.4.7) + 26.11.26 ONELIFE 대형 1(v2.4.9)', EXTRA.groups && EXTRA.groups.length);
const MANUAL = EXTRA.groups.filter(g => !g.auto);
const AUTO = EXTRA.groups.filter(g => g.auto);
ok(MANUAL.length === 27 && MANUAL.slice(0, 24).every(g => !g.auto), '1-a2 기존 실측 묶음 24개 보존 + 2026-04-04 검증 묶음 2개(v2.4.7) + ONELIFE 대형 1개(v2.4.9)', MANUAL.length);
ok(AUTO.length === 3 && AUTO.map(g => g.id).sort().join(',') === 'mv-2026-12-27-horseracing,mv-2026-12-30-repo,mv-2027-01-01-minecraft', '1-a3 자동 수집 묶음 3개(v2.4.5)', AUTO.map(g => g.id));
ok(AUTO.every(g => /^auto_[234]in$/.test(g.category) && g.auto === true), '1-a4 자동 묶음 category auto_Nin · auto:true', AUTO.map(g => g.category));
const four = MANUAL.filter(g => g.videos.length === 4);
const three = MANUAL.filter(g => g.videos.length === 3);
const five = MANUAL.filter(g => g.videos.length === 5);
const large = MANUAL.filter(g => g.videos.length > 5);
ok(four.length === 17, '1-b 실측 4인 묶음 17개(16 + v2.4.8 04.04 13시작 敗者復活 4시점)', four.length);
ok(large.length === 1 && large[0].id === 'mv-2026-11-26-nijionelife' && large[0].category === 'verified_large' && large[0].videos.length === 11 && large[0].startAt === 1795690815,
  '1-b2 v2.4.9 대형 합방 1개 — 26.11.26 ONELIFE 11시점 · verified_large · startAt 1795690815(카나토 20:00:15 실측)', large.map(g => [g.id, g.category, g.videos.length, g.startAt]));
ok(three.length === 8, '1-c 실측 3인 묶음 8개(04.04 敗者復活에 마나가 들어 3→4시점)', three.length);
ok(five.length === 1 && five[0].id === 'mv-2026-04-04-marioka-yosen', '1-c1 실측 5인 묶음 1개 — v2.4.8 04.04 14:49 予選(마나 포함)', five.map(g => g.id));
ok(AUTO.filter(g => g.videos.length === 4).length === 2 && AUTO.filter(g => g.videos.length === 3).length === 1, '1-c2 자동 4시점 2 · 3시점 1', AUTO.map(g => g.videos.length));
const manualItems = EXTRA.items.filter(it => !it.auto);
const autoItems = EXTRA.items.filter(it => it.auto);
ok(manualItems.length === 48, '1-d 실측 누락 영상 항목 48개(43 + v2.4.9 ONELIFE 누락 4 + 레용 날짜 보정 1)', manualItems.length);
ok(autoItems.length === 6 && EXTRA.items.length === 54, '1-d2 자동 항목 6개(1/1 4 + 12/27 2) — 12/30 은 아카이브 항목 그대로 · 총 54', autoItems.length);
ok(Object.keys(EXTRA.starts).length === 118, '1-e 실측 시작 시각 118개 = 기존 107 + v2.4.9 ONELIFE 11', Object.keys(EXTRA.starts).length);
ok(EXTRA.excluded.length === 2 && EXTRA.excluded.some(x => x.id === 'mv-2026-02-22-ow-fullparty') && EXTRA.excluded.some(x => x.id === 'mv-2026-06-21-chameleon-5in'), '1-f 5인 2건은 excluded 로만', EXTRA.excluded.map(x => x.id));
ok(!EXTRA.groups.some(g => g.id === 'mv-2026-02-22-ow-fullparty' || g.id === 'mv-2026-06-21-chameleon-5in'), '1-g 5인 2건은 그룹에 없음');
ok(!EXTRA.groups.some(g => g.date === '2026-05-30'), '1-h 2026-05-30 にじパブジ大運動会(팀 혼합 오탐) 미포함');
ok(EXTRA.items.every(it => it.src === 'mv_extra' && it.ytType === 'live' && it.ch && it.ch !== 'collab' && it.ch !== 'manual'), '1-i 누락 항목 전부 src=mv_extra · ytType=live · 개별 ch');
ok(EXTRA.items.every(it => Number.isFinite(it.actualStartSec) && it.actualStartSec > 0 && it.durationSec >= 600), '1-j 누락 항목 전부 actualStartSec 실측 · 10분 이상');
ok(EXTRA.items.every(it => EXTRA.starts[it.id] === it.actualStartSec), '1-k starts[id] === actualStartSec');
ok(EXTRA.groups.every(g => g.videos.length >= 2 && g.videos.length <= (g.auto ? 4 : (g.category === 'verified_large' ? MV.MV_VERIFIED_LARGE_MAX_VIEWS : 5))), '1-l 모든 묶음 2~5시점(자동 수집 2~4 · verified_large 대형만 6~60 · 나머지 검증 5까지)');
ok(EXTRA.groups.filter(g => g.videos.length > 4).every(g => !g.auto && g.category === 'verified_large' ? g.category === 'verified_large' : (Number.isFinite(g.startAt) && g.startAt > 0)), '1-m 5시점 이상 묶음은 검증 묶음 + 세션 시작(startAt) 필수');
ok(EXTRA.groups.filter(g => g.videos.length > 5).every(g => g.category === 'verified_large' && Number.isFinite(g.startAt) && g.startAt > 0), '1-m2 6시점 이상은 verified_large + startAt 필수');
ok(MV.MV_VERIFIED_LARGE_MAX_VIEWS === 60 && MV.MV_LARGE_PICK_MAX === 5 && MV.MV_LARGE_DEFAULT_PICK === 4, '1-o 대형 합방 상한 상수 — 보관 60 · 체크 5 · 기본 4', [MV.MV_VERIFIED_LARGE_MAX_VIEWS, MV.MV_LARGE_PICK_MAX, MV.MV_LARGE_DEFAULT_PICK]);
ok(EXTRA.starts['4cbzOL0iBgA'] === 1775275282, '1-n 마나 통방송 4cbzOL0iBgA 실측 시작 1775275282(13:01:22)', EXTRA.starts['4cbzOL0iBgA']);

/* ── 2) 보강 로더 ── */
await MV.loadMultiviewExtra();
ok(MV.multiviewExtraReady() === true, '2-a 보강 데이터 준비 true');
ok(MV.multiviewExtraItems().length === 54, '2-b 보강 항목 54개 노출(실측 48 + 자동 6)');
const chHibari = MV.multiviewExtraChannel('watarai_hibari');
const chRiri = MV.multiviewExtraChannel('yuuhi_riri');
const chQpi = MV.multiviewExtraChannel('kaminari_qpi');
ok(!!chHibari && chHibari.name === '히바리', '2-c 히바리 짧은 표시 이름', chHibari);
ok(!!chRiri && chRiri.name === '리리', '2-d 리리 짧은 표시 이름', chRiri);
ok(!!chQpi && chQpi.name === '큐피', '2-e 큐피(사전 밖) 짧은 표시 이름', chQpi);
ok(MV.multiviewExtraChannel('kanato') === null, '2-f 아카이브 채널(kanato)은 보강 채널 아님');
ok(MV.multiviewGroup(byId('NOPE_NOT_EXIST'), POOL) === null, '2-g 없는 앵커는 null');

/* ── 3) 2026-11-28 Phasmophobia 4시점 ── */
const ph1128 = MV.multiviewGroup(byId('wERLturgriE'), POOL);
ok(!!ph1128 && ph1128.cells.length === 4, '3-a 11.28 Phasmophobia 4시점', ph1128 && ph1128.cells.map(c => c.id).join(','));
if (ph1128) {
  ok(ph1128.cells.map(c => c.id).join(',') === 'wERLturgriE,BW7vbshlzp4,Y6DcesOVcg0,Ee7agF80d_Q', '3-b 11.28 시작 시각 순 4시점 id', ph1128.cells.map(c => c.id).join(','));
  ok(ph1128.cells.map(c => c.ch).join(',') === 'mana,senri_ayumu,yuuhi_riri,ryuichiro', '3-c 11.28 시점별 ch(마나·아유무·리리·야마다)', ph1128.cells.map(c => c.ch).join(','));
  ok(ph1128.starts.map(s => s.sec).join(',') === '1795867502,1795867509,1795867580,1795867730', '3-d 11.28 실측 시작 초', ph1128.starts.map(s => s.sec).join(','));
  ok(ph1128.starts.every(s => s.exact === true) && ph1128.exact === true, '3-e 11.28 전부 실측(exact)');
  ok(ph1128.t === 1795867502 && ph1128.offsets.join(',') === '0,0,0,0', '3-f 11.28 ?t=·offsets', [ph1128.t, ph1128.offsets]);
  const u = MV.holodexMultiviewUrl(ph1128);
  ok(u === 'https://holodex.net/multiview/' + encodeURIComponent('AAMMwERLturgriE,MAMMBW7vbshlzp4,AMMMY6DcesOVcg0,MMMMEe7agF80d_Q') + '?t=1795867502&offsets=0,0,0,0', '3-g 11.28 Holodex 4시점 URL', u);
  ok(MV.multiviewMembers(ph1128).join(',') === 'mana,senri_ayumu,yuuhi_riri,ryuichiro', '3-h 11.28 멤버 4명', MV.multiviewMembers(ph1128));
  ok(MV.multiviewGroupInRail(ph1128, 'mana') === true && MV.multiviewGroupInRail(ph1128, 'ryuichiro') === true, '3-i 레일 마나·야마다에 걸림');
}

/* ── 4) 2026-12-25 Phasmophobia 4시점 (VOLTACTION) ── */
const ph1225 = MV.multiviewGroup(byId('_lWfZdrDgJ8'), POOL);
ok(!!ph1225 && ph1225.cells.length === 4, '4-a 12.25 Phasmophobia 4시점', ph1225 && ph1225.cells.map(c => c.id).join(','));
if (ph1225) {
  ok(ph1225.cells.map(c => c.id).join(',') === '_lWfZdrDgJ8,MdwJn-TKUBQ,Z9Warcmb3lo,FTk0jFUwbME', '4-b 12.25 4시점 id 순서', ph1225.cells.map(c => c.id).join(','));
  ok(ph1225.cells.map(c => c.ch).join(',') === 'kanato,seraph,watarai_hibari,shikinagi_akira', '4-c 12.25 카나토·세라프·히바리·아키라', ph1225.cells.map(c => c.ch).join(','));
  ok(ph1225.t === 1798196487 && ph1225.exact === true, '4-d 12.25 t·exact', [ph1225.t, ph1225.exact]);
}

/* ── 5) VOLTACTION 4인 합방 13건 전부 4시점 ── */
const VOLTA13 = [
  ['2026-12-25', 'mv-2026-12-25-phasmophobia', '_lWfZdrDgJ8'],
  ['2026-12-03', 'mv-2026-12-03-splatoon3-volta', 'oYiDdNm2ibw'],
  ['2026-11-24', 'mv-2026-11-24-meikyuu-kousha', 'ENj9s93VHnc'],
  ['2026-11-15', 'mv-2026-11-15-peak', 'RSXjzvydke4'],
  ['2026-07-10', 'mv-2026-07-10-dbd-volta', 'aSjOSm3upJs'],
  ['2026-04-13', 'mv-2026-04-13-dbd-volta', 'Tzfls_L_Hg4'],
  ['2025-02-28', 'mv-2025-02-28-mhwilds-volta', 'Xc4vQgaerMU'],
  ['2024-10-27', 'mv-2024-10-27-minecraft-hc-day2', 'MPcCr6pvdtc'],
  ['2024-10-26', 'mv-2024-10-26-minecraft-hc-day1', 'JoGdqdus7MI'],
  ['2024-07-13', 'mv-2024-07-13-apex-4nin', 'nQvyJBWx6xU'],
  ['2024-02-16', 'mv-2024-02-16-lethal-company', 'p0_WNIGxmlw'],
  ['2022-09-15', 'mv-2022-09-15-pubg-volta', 'bxX8_Acq2ds'],
  ['2022-07-23', 'mv-2022-07-23-minecraft-volta', 'ONVGqz1KE2w'],
];
VOLTA13.forEach(([date, gid, anchorId]) => {
  const gdef = EXTRA.groups.find(x => x.id === gid);
  const g = MV.multiviewGroup(byId(anchorId), POOL);
  ok(!!gdef && !!g && g.cells.length === 4, `5 ${date} ${gid} 4시점`, g ? g.cells.length : null);
  if (g && gdef) {
    ok(g.cells.map(c => c.id).join(',') === gdef.videos.join(','), `5 ${date} 셀 id = 실측 묶음 id`, g.cells.map(c => c.id).join(','));
    ok(new Set(g.cells.map(c => c.ch)).size === 4, `5 ${date} 시점 4명 서로 다른 채널`, g.cells.map(c => c.ch));
    ok(g.exact === true && g.offsets.join(',') === '0,0,0,0', `5 ${date} exact·offsets`, [g.exact, g.offsets]);
    ok(g.t === Math.min(...g.starts.map(s => s.sec)), `5 ${date} t = 가장 이른 실측 시작`, g.t);
  }
});

/* MH Wilds 46분 편차 — 18:00/18:30/18:30/18:46 그대로 4시점 */
const mhw = MV.multiviewGroup(byId('Xc4vQgaerMU'), POOL);
ok(!!mhw && mhw.cells.map(c => c.id).join(',') === 'Xc4vQgaerMU,OSir2TIZvV0,R6cA3C9ftnE,Fz2wcSY9uDI', '6-a MH Wilds 46분 편차 4시점 유지', mhw && mhw.cells.map(c => c.id).join(','));
ok(!!mhw && mhw.starts.map(s => s.sec).join(',') === '1740733223,1740735038,1740735043,1740735977', '6-b MH Wilds 실측 시작 초', mhw && mhw.starts.map(s => s.sec).join(','));
ok(!!mhw && mhw.t === 1740733223, '6-c MH Wilds t = 카나토 18:00:23', mhw && mhw.t);

/* ── 6) 제목 인원 명시 4인 2건 ── */
const sf6 = MV.multiviewGroup(byId('WPOyxWd8x1Q'), POOL);
ok(!!sf6 && sf6.cells.length === 4, '7-a 2026-06-09 風雷叶鬼 4시점', sf6 && sf6.cells.map(c => c.id).join(','));
if (sf6) {
  ok(sf6.cells.map(c => c.ch).join(',') === 'kanato,kaminari_qpi,onigaya_ten,kanae', '7-b 風雷叶鬼 4명(카나토·큐피·텐·카나에)', sf6.cells.map(c => c.ch).join(','));
  ok(sf6.cells.some(c => c.id === '7YrquUK2CXA' && c.ch === 'kaminari_qpi'), '7-c collab.json ch=collab 이던 神成きゅぴ를 개별 채널로 승격');
  ok(sf6.t === 1780997517, '7-d 風雷叶鬼 t = 카나토 18:31:57', sf6.t);
}
const tower = MV.multiviewGroup(byId('n5CRQUx_DAk'), POOL);
ok(!!tower && tower.cells.length === 4, '7-e 2022-10-22 幻塔 4시점', tower && tower.cells.map(c => c.id).join(','));
if (tower) {
  ok(tower.cells.map(c => c.ch).join(',') === 'haru,kanae,ibrahim,kuzuha', '7-f 幻塔 4명(하루·카나에·이브라힘·쿠즈하)', tower.cells.map(c => c.ch).join(','));
  ok(tower.cells.some(c => c.id === '68Za1XZRQ1c' && c.ch === 'ibrahim'), '7-g collab.json ch=collab 이던 イブラヒム을 개별 채널로 승격');
}

/* ── 7) 3인 보너스 8건 ── */
const THREE = [
  ['mv-2026-06-23-apex-fullparty', 'fM9vVt75Yf0', 'mana,inami_rai,reo'],
  ['mv-2026-08-23-howtofish-3in', 'NF4gPi9PfV0', 'kanato,reo,watarai_hibari'],
  ['mv-2026-03-10-apex-3in', 'tTkv62yt3D0', 'kanato,reo,watarai_hibari'],
  ['mv-2025-09-14-thefinals-3in', 're3l-rAHJjk', 'kanato,seraph,watarai_hibari'],
  ['mv-2025-01-07-tarkov-3in', 'fRskG41U_Xg', 'kanato,seraph,watarai_hibari'],
  ['mv-2026-06-07-eldenring-3in', 'e2Z1ZawJ55g', 'haru,kitami_yusei,reo'],
  ['mv-2026-01-14-zenless-3in', 'p85utQZxzFY', 'haru,kuzuha,shiina_yuika'],
  ['mv-2020-05-09-apex-3in', 'Xc7suzYdT-M', 'haru,kanae,naraka'],
];
THREE.forEach(([gid, anchorId, chs]) => {
  const g = MV.multiviewGroup(byId(anchorId), POOL);
  ok(!!g && g.cells.length === 3, `8 ${gid} 3시점`, g ? g.cells.length : null);
  ok(!!g && g.cells.map(c => c.ch).sort().join(',') === chs.split(',').sort().join(','), `8 ${gid} 멤버`, g && g.cells.map(c => c.ch));
});

/* ── 8) multiviewGroups 전수 — 실측 묶음이 그대로 하나씩, 중복·혼합 없음 ──
   v2.4.8: 마나 통방송 4cbzOL0iBgA 는 04.04 予選·敗者復活 두 세션에 함께 걸린다 — 영상 목록이 같은 묶음이
   정확히 1개씩 있고, 겹침은 그 공유 시점 하나뿐이어야 한다. */
const groups = MV.multiviewGroups(POOL);
EXTRA.groups.forEach(gdef => {
  const want = gdef.videos.slice().sort().join(',');
  const same = groups.filter(g => g.cells.map(c => c.id).slice().sort().join(',') === want);
  ok(same.length === 1, `9 ${gdef.id} 목록에 정확히 1묶음`, same.length);
  const hits = groups.filter(g => g.cells.some(c => gdef.videos.includes(c.id)));
  const extraHits = hits.filter(g => g.cells.map(c => c.id).slice().sort().join(',') !== want);
  const other = (gdef.id === 'mv-2026-04-04-marioka-louis' ? 'nMlBSKvT238,5Q-ngKmxyvs,Yd7Hn6q0gyQ,hgCAwkyhiXI,4cbzOL0iBgA'
    : (gdef.id === 'mv-2026-04-04-marioka-yosen' ? '7zzKjKXIoeE,VEYuBIgcgMI,Zxs88TzdfDg,4cbzOL0iBgA' : '')).split(',').filter(Boolean).sort().join(',');
  const sharedOk = !!other && extraHits.every(g => g.cells.map(c => c.id).slice().sort().join(',') === other);
  ok(extraHits.length === 0 || sharedOk, `9 ${gdef.id} 다른 시점 섞임 없음(겹춬은 마나 통방송뿐)`, hits.map(g => g.cells.map(c => c.id).join('+')).join(' / '));
});
ok(!groups.some(g => g.cells.some(c => c.id === 'BW7vbshlzp4' && g.cells.length !== 4)), '9-b 11.28 누락 시점이 4시점 아닌 묶음에 안 끼임');

/* ── 9) 전체 카탈로그 로더 — 보강 항목 병합 + collab 승격 ── */
S.manifest = readJSON('data/manifest.json');
const catalog = await MV.loadMultiviewCatalog();
const catById = new Map(catalog.map(x => [x.id, x]));
ok(catalog.length > 23000, '10-a 전체 카탈로그 > 23,000건', catalog.length);
ok(catById.has('BW7vbshlzp4') && catById.get('BW7vbshlzp4').ch === 'senri_ayumu' && catById.get('BW7vbshlzp4').src === 'mv_extra', '10-b 카탈로그에 보강 누락 시점 병합', catById.get('BW7vbshlzp4') && catById.get('BW7vbshlzp4').ch);
ok(catById.has('7YrquUK2CXA') && catById.get('7YrquUK2CXA').ch === 'kaminari_qpi', '10-c 카탈로그에서 collab → kaminari_qpi 승격', catById.get('7YrquUK2CXA') && catById.get('7YrquUK2CXA').ch);
ok(Array.isArray(catById.get('7YrquUK2CXA').guests) && catById.get('7YrquUK2CXA').guests.includes('kanato'), '10-d 승격 뒤에도 guests:kanato 유지(레일 걸림)', catById.get('7YrquUK2CXA').guests);
const gsCat = MV.multiviewGroups(catalog);
const phCat = gsCat.filter(g => g.cells.some(c => c.id === 'wERLturgriE'));
ok(phCat.length === 1 && phCat[0].cells.length === 4, '10-e 카탈로그 풀에서 11.28 Phasmophobia 4시점', phCat.map(g => g.cells.length));
ok(gsCat.length === 124, '10-f 전체 묶음 124개 (v2.4.7 팀 불일치 오탐 22묶음 분리 후)', gsCat.length);
ok(!gsCat.some(g => g.cells.some(c => MV.MV_NIJIMENMA_RE.test(`${c.title || ''} ${c.koTitle || ''}`))), '10-g 전체 카탈로그 묶음에 니지멘마 0개');

/* ── 8-b) v2.4.4: 멀티뷰 목록·시트 멤버 이름 단축 (성 빼고 이름만) ── */
const shortNameOf = id => CM.memberShortName(Object.assign({id}, MV.multiviewExtraChannel(id) || {}));
const SHORT_CASES = [
  ['watarai_hibari', '히바리'], ['shikinagi_akira', '아키라'], ['yuuhi_riri', '리리'], ['senri_ayumu', '아유무'],
  ['inami_rai', '라이'], ['kitami_yusei', '키타미'], ['kaminari_qpi', '큐피'], ['onigaya_ten', '텐'],
  ['shiina_yuika', '유이카'], ['naraka', '나라카'], ['ibrahim', '이브라힘'],
  ['nagisatrout', '나기사'], ['tsubasa', '츠바사'],
  ['mana', '마나'], ['haru', '하루'], ['taiga', '타이가'], ['kanato', '카나토'], ['seraph', '세라프'],
  ['ryuichiro', '야마다'], ['kanae', '카나에'], ['reo', '레오'], ['isumi', '이스미'], ['yuno', '유노'], ['kuzuha', '쿠즈하']
];
const badShort = SHORT_CASES.filter(([id, want]) => shortNameOf(id) !== want).map(([id, want]) => `${id}: ${shortNameOf(id)} (기대 ${want})`);
ok(!badShort.length, '8b-a 멀티뷰 멤버 짧은 이름 매핑', badShort.join(' / '));
ok(ph1128 && MV.multiviewMembers(ph1128).map(shortNameOf).join(',') === '마나,아유무,리리,야마다', '8b-b 11.28 목록 멤버 이름 (마나·아유무·리리·야마다)', ph1128 && MV.multiviewMembers(ph1128).map(shortNameOf));
ok(!!ph1225 && MV.multiviewMembers(ph1225).map(shortNameOf).join(',') === '카나토,세라프,히바리,아키라', '8b-c 12.25 목록 멤버 이름 (카나토·세라프·히바리·아키라)', ph1225 && MV.multiviewMembers(ph1225).map(shortNameOf));
const extraGroupNames = groups.filter(g => g.cells.some(c => c.id && EXTRA.groups.some(x => x.videos.includes(c.id))));
const longNames = [];
extraGroupsLong: for (const g of groups) {
  if (!g.cells.some(c => EXTRA.groups.some(x => x.videos.includes(c.id)))) continue;
  for (const id of MV.multiviewMembers(g)) {
    const nm = shortNameOf(id);
    if (!nm || nm.length > 4 || /\s/.test(nm)) { longNames.push(id + ':' + nm); break extraGroupsLong; }
  }
}
ok(longNames.length === 0, '8b-d 실측 보강 24묶음 멤버 이름 전부 4자 이내·공백 없음(말줄임 여유)', longNames.slice(0, 6));
ok(extraGroupNames.length === 30, '8b-e 보강 30묶음(실측 24 + 자동 3 + v2.4.7 04.04 2 + v2.4.9 ONELIFE 1) 전부 매칭', extraGroupNames.length);
const mvCssSrc = fs.readFileSync(path.join(ROOT, 'src/styles/multiview.css'), 'utf8');
ok(/\.mv-tab \.pl-imem\{[^}]*flex-wrap:wrap[^}]*white-space:normal/.test(mvCssSrc), '8b-f 목록 멤버 칩 줄바꿈 허용(flex-wrap)');
ok(/\.mv-tab \.pl-imem \.pl-ich\{[^}]*overflow:visible[^}]*text-overflow:clip/.test(mvCssSrc), '8b-g 목록 멤버 칩 말줄임 해제');

/* ── 10) v2.4.5: 자동 수집(auto) 묶음 3개 — Holodex 시뮬캐스트로 잡은 진짜 합방 ── */
const AUTO_CASES = [
  {
    gid: 'mv-2027-01-01-minecraft', date: '2027-01-01', time: '13:03',
    videos: ['jCdR_uXwcDI', 'J2meC1Im6Ok', 'DFcE6bHZNwg', 'dgEkOz4nw_Q'],
    chs: ['kanato', 'seraph', 'watarai_hibari', 'shikinagi_akira'],
    names: ['카나토', '세라프', '히바리', '아키라'],
    secs: [1798776180, 1798776223, 1798776228, 1798776301],
  },
  {
    gid: 'mv-2026-12-30-repo', date: '2026-12-30', time: '12:02',
    videos: ['NPIrpNYlX8s', 'r3UhDvqKNLs', 'kTdseqmKD6M', '3BAElgggvms'],
    chs: ['yuno', 'isumi', 'reo', 'tsubasa'],
    names: ['유노', '이스미', '레오', '츠바사'],
  },
  {
    gid: 'mv-2026-12-27-horseracing', date: '2026-12-27', time: '14:32',
    videos: ['gATnVlSq160', 'tpwn805xXfg', 'yfMTQ7pbAL8'],
    chs: ['sakakiness', 'amamiya_kokoro', 'takamiya_rion'],
    names: ['네스', '코코로', '리온'],
  },
];
AUTO_CASES.forEach((tc, i) => {
  const gdef = EXTRA.groups.find(x => x.id === tc.gid);
  ok(!!gdef && gdef.videos.join(',') === tc.videos.join(',') && gdef.date === tc.date && gdef.time === tc.time, `11-${i}a ${tc.gid} 묶음 videos 시작 시각 순 · 날짜/시각`, gdef && [gdef.date, gdef.time, gdef.videos.join(',')]);
  const g = MV.multiviewGroup(byId(tc.videos[0]), POOL);
  ok(!!g && g.cells.length === tc.videos.length, `11-${i}b ${tc.gid} ${tc.videos.length}시점`, g && g.cells.map(c => c.id).join(','));
  if (!g) return;
  ok(g.cells.map(c => c.id).join(',') === tc.videos.join(','), `11-${i}c ${tc.gid} 셀 id 순서`, g.cells.map(c => c.id).join(','));
  ok(g.cells.map(c => c.ch).join(',') === tc.chs.join(','), `11-${i}d ${tc.gid} 시점 채널`, g.cells.map(c => c.ch).join(','));
  ok(MV.multiviewMembers(g).map(shortNameOf).join(',') === tc.names.join(','), `11-${i}e ${tc.gid} 멤버 짧은 이름`, MV.multiviewMembers(g).map(shortNameOf));
  ok(g.exact === true && g.offsets.join(',') === tc.videos.map(() => 0).join(','), `11-${i}f ${tc.gid} 실측 시작 시각·offsets`, [g.exact, g.offsets]);
  ok(g.t === g.starts[0].sec && g.starts.every(s => s.exact === true), `11-${i}g ${tc.gid} t = 가장 이른 실측 시작`, g.t);
  if (tc.secs) ok(g.starts.map(s => s.sec).join(',') === tc.secs.join(','), `11-${i}h ${tc.gid} 실측 시작 초`, g.starts.map(s => s.sec).join(','));
  if (tc.videos.length === 4) {
    const u = MV.holodexMultiviewUrl(g);
    ok(u.includes(`?t=${g.t}&offsets=0,0,0,0`) && u.includes('/multiview/'), `11-${i}i ${tc.gid} Holodex 4시점 URL`, u);
  }
  const hits = groups.filter(x => x.cells.some(c => tc.videos.includes(c.id)));
  ok(hits.length === 1 && hits[0].cells.map(c => c.id).join(',') === tc.videos.join(','), `11-${i}j ${tc.gid} multiviewGroups 에 정확히 1묶음`, hits.map(h => h.cells.map(c => c.id).join('+')));
});
/* 1/1 볼택션 4시점 — duration 빈칸이던 카나토·세라프 아카이브 항목을 자동 항목이 채운다 */
const voltaAutoItems = EXTRA.items.filter(it => it.auto && ['jCdR_uXwcDI', 'J2meC1Im6Ok', 'DFcE6bHZNwg', 'dgEkOz4nw_Q'].includes(it.id));
ok(voltaAutoItems.length === 4, '11-0a 1/1 4시점 전부 auto 항목(카나토·세라프 duration 빈칸 보완 포함)', voltaAutoItems.map(it => it.id));
ok(voltaAutoItems.every(it => it.durationSec >= 600 && it.duration && it.actualStartSec === EXTRA.starts[it.id] && it.ytType === 'live' && it.src === 'mv_extra'), '11-0b 1/1 auto 항목 durationSec·actualStartSec·starts 일치', voltaAutoItems.map(it => [it.id, it.durationSec]));
ok(voltaAutoItems[0].ch === 'kanato' && voltaAutoItems[1].ch === 'seraph', '11-0c 카나토·세라프 auto 항목은 아카이브 ch 유지', voltaAutoItems.map(it => it.ch));
ok(byId('jCdR_uXwcDI').duration === '7:51:37' && byId('jCdR_uXwcDI').ch === 'kanato' && byId('jCdR_uXwcDI').time === '13:03', '11-0d pool 병합 후 jCdR_uXwcDI duration·ch·time', [byId('jCdR_uXwcDI').duration, byId('jCdR_uXwcDI').ch, byId('jCdR_uXwcDI').time]);
/* 12/30 R.E.P.O. — 아카이브 자동 3시점(유노·이스미·레오)에 츠바사 시점까지 4시점으로 보강 */
const repoT = MV.multiviewGroup(byId('3BAElgggvms'), POOL);
ok(!!repoT && repoT.cells.length === 4 && repoT.cells.some(c => c.id === '3BAElgggvms'), '11-2k 12/30 すぷれあ R.E.P.O. — 츠바사 시점 포함 4시점', repoT && repoT.cells.map(c => c.id));
ok(!EXTRA.items.some(it => it.id === '3BAElgggvms') && !!byId('3BAElgggvms').duration && byId('3BAElgggvms').auto !== true, '11-2l 12/30 은 아카이브 항목 그대로(보강 items 미추가)', byId('3BAElgggvms').duration);
const autoLong = [];
AUTO.forEach(gdef => {
  const g = MV.multiviewGroup(byId(gdef.videos[0]), POOL);
  if (!g) return;
  for (const id of MV.multiviewMembers(g)) {
    const nm = shortNameOf(id);
    if (!nm || nm.length > 4 || /\s/.test(nm)) autoLong.push(id + ':' + nm);
  }
});
ok(autoLong.length === 0, '11-3 자동 묶음 멤버 짧은 이름 전부 4자 이내·공백 없음', autoLong);
ok(EXTRA.channels.amamiya_kokoro && EXTRA.channels.amamiya_kokoro.name === '코코로' && EXTRA.channels.takamiya_rion && EXTRA.channels.takamiya_rion.name === '리온', '11-4 자동 추가 채널 표시 이름(코코로·리온)', [EXTRA.channels.amamiya_kokoro, EXTRA.channels.takamiya_rion]);
ok(EXTRA.groups.every(g => !g.auto || (g.videos.length >= 2 && g.videos.length <= 4)), '11-5 자동 묶음 전부 2~4시점');
ok(EXTRA.items.every(it => !it.auto || (it.auto === true && it.ch && it.ch !== 'collab' && it.ch !== 'manual')), '11-6 자동 항목 전부 개별 ch');

/* ── 12) v2.4.9: 26.11.26 #にじONELIFE 대형 합방(verified_large · 11시점) ── */
const ongDef = EXTRA.groups.find(g => g.id === 'mv-2026-11-26-nijionelife');
ok(!!ongDef && ongDef.category === 'verified_large' && ongDef.videos.length === 11 && ongDef.videos.every(id => EXTRA.starts[id] > 0) && ongDef.startAt === 1795690815,
  '12-a ONELIFE 묶음 정의 — verified_large · 11시점 · 전부 starts 실측 · startAt 1795690815', ongDef && [ongDef.category, ongDef.videos.length, ongDef.startAt]);
const ongG = MV.multiviewGroup(byId('jjQY_kefPX4'), POOL);
ok(!!ongG && ongG.cells.length === 11 && ongG.large === true && ongG.category === 'verified_large' && ongG.t === 1795690815 && ongG.pinned === true && ongG.exact === true,
  '12-b ONELIFE 앵커 → 대형 11시점 묶음 · ?t= startAt 1795690815 핀 · exact', ongG && [ongG.cells.length, ongG.t, ongG.pinned]);
ok(!!ongG && MV.multiviewMembers(ongG).map(shortNameOf).join(',') === '카나토,나가오,야마다,카나에,레오,츠바사,다이치,웬,이스미,레용,쿠즈하',
  '12-c ONELIFE 11명 짧은 이름', ongG && MV.multiviewMembers(ongG).map(shortNameOf));
ok(!!ongG && MV.multiviewGroupInRail(ongG, 'kanae') === true && MV.multiviewGroupInRail(ongG, 'kuzuha') === true && MV.multiviewGroupInRail(ongG, 'mana') === false,
  '12-d ONELIFE 레일 걸림 — kanae·kuzuha yes, 불참 mana no');
const ongExtraIds = ['t5BdSnYiWd4', 'nPbqGJTrPjY', '_5EG6b66MK8', 'O-IdoF9u1iU'];
ok(ongExtraIds.every(id => EXTRA.items.some(it => it.id === id && it.src === 'mv_extra' && it.ytType === 'live' && it.durationSec >= 600)),
  '12-e ONELIFE 누락 시점 4개(츠바사·아카기 웬·다이치·나가오) 보강 항목', EXTRA.items.filter(it => ongExtraIds.includes(it.id)).map(it => it.ch));
ok(EXTRA.items.some(it => it.id === 'tMP4fSEYJt8' && it.date === '2026-11-26' && it.ch === 'rayon_y4t4') && byId('tMP4fSEYJt8').date === '2026-11-26' && byId('tMP4fSEYJt8').time === '19:58',
  '12-f 레용 tMP4fSEYJt8 날짜 보정 2026-11-26 19:58(아카이브 11-27 → 실측)', [byId('tMP4fSEYJt8').date, byId('tMP4fSEYJt8').time]);
ok(MV.multiviewLargeGroupVideo('jjQY_kefPX4') === true && MV.multiviewLargeGroupVideo('4cbzOL0iBgA') === false && MV.multiviewLargeGroupVideo('NOPE') === false,
  '12-g multiviewLargeGroupVideo — 대형 합방 시점만 true');
const ongRestored = ongG ? MV.multiviewGroupFromItems(ongG.cells.map(c => byId(c.id))) : null;
ok(!!ongRestored && ongRestored.cells.length === 11 && ongRestored.t === 1795690815 && ongRestored.pinned === true && ongRestored.large === true && ongRestored.cells.map(c => c.id).join(',') === ongG.cells.map(c => c.id).join(','),
  '12-h 즐겨찾기 복원(11항목) — ONELIFE 묶음·?t= 핀·순서 그대로', ongRestored && [ongRestored.cells.length, ongRestored.t]);
const ongKey = ongG ? MV.multiviewKeyOf(ongG.cells) : '';
ok(MV.videoIdsFromMultiviewKey(ongKey).length === 11 && MV.videoIdsFromMultiviewKey(ongKey).slice().sort().join(',') === (ongDef ? ongDef.videos.slice().sort().join(',') : ''),
  '12-i ONELIFE 묶음 키 ↔ 11개 영상 id 복원', ongKey.slice(0, 40));
const ongHits = groups.filter(x => x.cells.some(c => ongDef && ongDef.videos.includes(c.id)));
ok(ongHits.length === 1 && ongHits[0].cells.length === 11, '12-j 목록(multiviewGroups)에 ONELIFE 대형 묶음 정확히 1개', ongHits.map(h => h.cells.length));
const ongCat = gsCat.filter(g => g.cells.some(c => c.id === 'jjQY_kefPX4'));
ok(ongCat.length === 1 && ongCat[0].cells.length === 11, '12-k 카탈로그 풀에서도 ONELIFE 1묶음 11시점', ongCat.map(g => g.cells.length));
ok(gsCat.some(g => g.cells.some(c => c.id === '7zzKjKXIoeE')) && gsCat.some(g => g.cells.some(c => c.id === 'nMlBSKvT238')), '12-l 기존 04.04 묶음(4시점·5시점) 보존');

console.log(fail.length
  ? `실측 보강 멀티뷰 테스트 FAILED: ${fail.length}건\n  ` + fail.join('\n  ')
  : `실측 보강 멀티뷰 테스트 통과 — ${pass}건`);
process.exit(fail.length ? 1 : 0);
