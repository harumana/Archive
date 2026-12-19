/**
 * 가계부 라이버 검색 · 유닛 채널(FAC2RS) 분리 · 유닛 공통 항목 통합 테스트.
 *
 * Run: npm test  (node scripts/test-ledger-livers.mjs)
 *
 * `data/nijisanji-livers.json` 의 로뷔스트·뤼에르는 둘 다 FAC2RS 유닛 채널의
 * 유튜브 아이디(`UCOlST3jJKEG3RIf_MYha58Q`)를 `yt` 로 갖는다. 두 사람은 각자
 * `off:<ja>` 키로 남고, 유닛 채널(`facs`)과 `commonunit:fac2rs` 는 검색에서
 * 하나의 항목(`FAC2RS`, 영문 유닛 이름만)으로 합쳐져 중복되지 않는다.
 * 두 사람의 프로필 사진과 색은 서로 달라야 한다.
 */
import fs from 'node:fs';

const stubEl = () => ({
  id: '', value: '', textContent: '', innerHTML: '', style: {}, dataset: {},
  classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
  setAttribute() {}, getAttribute() { return null; }, appendChild() {},
  addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; },
  remove() {}, focus() {}, click() {}, closest() { return null; }
});
globalThis.document = {
  getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
  addEventListener() {}, createElement: () => stubEl(),
  body: stubEl(), documentElement: stubEl(), head: stubEl(), hidden: false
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

function readData(url) {
  const rel = String(url).split('?')[0];
  return JSON.parse(fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8'));
}
globalThis.fetch = async url => {
  try { const data = readData(url); return { ok: true, status: 200, json: async () => data }; }
  catch (e) { return { ok: false, status: 404, json: async () => null }; }
};

const { LIVER_DICT, loadLiverDict, dictUnitFor } = await import('../src/services/liver-dict.js');
const { S } = await import('../src/core/store.js');
const { SHORT_NAMES, JJOO_CHANNEL_IDS, OGU_CHANNEL_IDS } = await import('../src/core/constants.js');
const { lgFullName, lgLiverInfo, lgKeyForDictLiver } = await import('../src/features/ledger.js');
const { lvCandidates, unitPickState } = await import('../src/features/ledger-entry.js');
const { LC } = await import('../src/core/ledger-core.js');
const { ledgerKeyForDictLiver, ledgerUnitName, liverOwnChannelOf, liversWithYt, isLedgerUnitChannel } =
  await import('../src/services/ledger-livers.js');

await loadLiverDict();

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra ? ' — ' + extra : ''));
}
function eq(a, b, name) { ok(JSON.stringify(a) === JSON.stringify(b), name, 'got ' + JSON.stringify(a) + ' want ' + JSON.stringify(b)); }

const SHARED_YT = 'UCOlST3jJKEG3RIf_MYha58Q';
const CH_DOC = readData('data/channels.json');

function usePreset(name) {
  LS.set('bg_preset', name);
  const allow = new Set(name === 'ogu' ? OGU_CHANNEL_IDS : JJOO_CHANNEL_IDS);
  /* boot.js 와 같은 모양: 채널 목록 → SHORT_NAMES 덮어쓰기 → chMap */
  S.channels = CH_DOC.channels.filter(c => allow.has(c.id)).map(c => Object.assign({}, c));
  S.chMap = {};
  S.channels.forEach(c => { if (SHORT_NAMES[c.id]) c.name = SHORT_NAMES[c.id]; S.chMap[c.id] = c; });
  S.ledgerMeta = { version: 1, categories: [], places: [], livers: {}, gone: {}, rates: {} };
}

const lueur = LIVER_DICT.liverByKey.get('lueur_facteur');
const robuste = LIVER_DICT.liverByKey.get('robuste_facteur');
const mana = LIVER_DICT.liverByKey.get('hibachi_mana');
const kuzuha = LIVER_DICT.liverByKey.get('kuzuha');
const isumi = LIVER_DICT.liverByKey.get('shirose_isumi');

const KEYS = {
  lueur: 'off:' + lueur.ja,
  robuste: 'off:' + robuste.ja
};

/* ── 사전: 공유·유닛 유튜브 아이디 ────────────────────── */
(function () {
  eq(liversWithYt(SHARED_YT).map(l => l.key).sort(), ['lueur_facteur', 'robuste_facteur'], '사전: FAC2RS 채널을 두 라이버가 공유');
  ok(!LIVER_DICT.liverByYt.has(SHARED_YT), 'liverByYt: 공유 아이디는 어느 한 사람에게도 붙지 않음');
  ok(LIVER_DICT.liverByYt.get(mana.yt) === mana, 'liverByYt: 개인 채널 아이디는 그대로 매칭');
  let bad = 0;
  const unitYts = new Set(LIVER_DICT.units.map(u => u.yt).filter(Boolean));
  const counts = new Map();
  LIVER_DICT.livers.forEach(l => { if (l.yt) counts.set(l.yt, (counts.get(l.yt) || 0) + 1); });
  LIVER_DICT.livers.forEach(l => {
    const own = !!l.yt && counts.get(l.yt) === 1 && !unitYts.has(l.yt);
    if (own && LIVER_DICT.liverByYt.get(l.yt) !== l) bad++;
    if (!own && LIVER_DICT.liverByYt.has(l.yt)) bad++;
  });
  eq(bad, 0, 'liverByYt: 한 사람만 쓰는 아이디만 매칭 (유닛·공유 아이디 제외)');
})();

/* ── jjoo 프리셋 ─────────────────────────────────────── */
usePreset('jjoo');
(function () {
  const facs = S.chMap.facs;
  ok(!!facs, 'jjoo: facs 채널 있음');
  ok(isLedgerUnitChannel(facs), 'jjoo: facs 는 유닛 채널로 판별');
  eq(ledgerUnitName(facs), 'FAC2RS', 'jjoo: facs 유닛 이름은 영문 FAC2RS');
  eq(lgFullName(facs), 'FAC2RS', 'jjoo: lgFullName(facs) = FAC2RS (뤼에르 아님)');
  eq(lgLiverInfo('facs').name, 'FAC2RS', 'jjoo: 기존 facs 키 기록도 FAC2RS 로 표시');
  eq(lgLiverInfo('facs').color, '#FFBDC2', 'jjoo: facs 색 그대로');
  /* 다른 유닛 채널 키 기록도 영문 유닛 이름으로 표시 */
  eq(lgLiverInfo('voltaction').name, 'VOLTACTION', 'jjoo: 기존 voltaction 키는 VOLTACTION');
  eq(lgLiverInfo('chronoir').name, 'ChroNoiR', 'jjoo: 기존 chronoir 키는 ChroNoiR');
  eq(lgLiverInfo('rofmao').name, 'ROF-MAO', 'jjoo: 기존 rofmao 키는 ROF-MAO');
  eq(lgLiverInfo('skm').name, '3SKM', 'jjoo: 기존 skm 키는 3SKM');
  eq(lgLiverInfo('unit:fac2rs').name, 'FAC2RS', 'jjoo: 유닛별 차트 unit:fac2rs 키는 FAC2RS');
  eq(lgLiverInfo('__common').name, '유닛 공통 (미분류)', 'jjoo: 미분류 유닛 차트 줄 이름');

  eq(lgKeyForDictLiver(lueur), KEYS.lueur, 'jjoo: 뤼에르 키 = off:リュール・ファクトゥール');
  eq(lgKeyForDictLiver(robuste), KEYS.robuste, 'jjoo: 로뷔스트 키 = off:ロビュスト・ファクトゥール');
  eq(lgLiverInfo(KEYS.lueur).name, '뤼에르 팍퇴르', 'jjoo: 뤼에르 개인 키 이름');
  eq(lgLiverInfo(KEYS.robuste).name, '로뷔스트 팍퇴르', 'jjoo: 로뷔스트 개인 키 이름');
  eq(lgLiverInfo(KEYS.robuste).color, '#AED8F9', 'jjoo: 로뷔스트 개인 색');
  ok(lgLiverInfo(KEYS.lueur).color === '#FFBDC2' && KEYS.lueur !== KEYS.robuste, 'jjoo: 뤼에르·로뷔스트 다른 키·다른 색');

  eq(lgKeyForDictLiver(mana), 'mana', 'jjoo: 마나는 개인 채널 키 mana');
  ok(lgKeyForDictLiver(kuzuha) === 'off:' + kuzuha.ja, 'jjoo: 채널 없는 쿠즈하는 off 키');

  /* 검색 */
  let rows = lvCandidates('로뷔');
  eq(rows.map(r => r.key), [KEYS.robuste], '검색 로뷔: 로뷔스트 한 건');
  eq(rows[0].name, '로뷔스트 팍퇴르', '검색 로뷔: 이름이 로뷔스트 팍퇴르');
  ok(!rows.some(r => r.key === 'facs'), '검색 로뷔: facs(뤼에르) 섞이지 않음');

  /* 줄임·오타 별칭: 뤼르 / 로뷰 / 로뷰스트 / 로뷔 */
  eq(lvCandidates('뤼르').map(r => r.key), [KEYS.lueur], "검색 뤼르: 뤼에르 팍퇴르 한 건");
  eq(lvCandidates('뤼르')[0].name, '뤼에르 팍퇴르', "검색 뤼르: 이름은 뤼에르 팍퇴르");
  eq(lvCandidates('뤼르 팍퇴르').map(r => r.key), [KEYS.lueur], '검색 뤼르 팍퇴르: 뤼에르 한 건');
  eq(lvCandidates('로뷰').map(r => r.key), [KEYS.robuste], '검색 로뷰: 로뷔스트 팍퇴르 한 건');
  eq(lvCandidates('로뷰')[0].name, '로뷔스트 팍퇴르', '검색 로뷰: 이름은 로뷔스트 팍퇴르');
  eq(lvCandidates('로뷰스트').map(r => r.key), [KEYS.robuste], '검색 로뷰스트: 로뷔스트 한 건');
  eq(lvCandidates('로뷰스트 팍퇴르').map(r => r.key), [KEYS.robuste], '검색 로뷰스트 팍퇴르: 로뷔스트 한 건');
  eq(lvCandidates('로뷔').map(r => r.key), [KEYS.robuste], '검색 로뷔: 로뷔스트 한 건 (기존)');

  rows = lvCandidates('뤼에르');
  eq(rows.map(r => r.key), [KEYS.lueur], '검색 뤼에르: 뤼에르 한 건');
  eq(rows[0].name, '뤼에르 팍퇴르', '검색 뤼에르: 이름');

  rows = lvCandidates('팍퇴르');
  const named = rows.map(r => r.name);
  ok(named.includes('뤼에르 팍퇴르'), '검색 팍퇴르: 뤼에르 팍퇴르 포함');
  ok(named.includes('로뷔스트 팍퇴르'), '검색 팍퇴르: 로뷔스트 팍퇴르 포함');
  ok(named.includes('FAC2RS'), '검색 팍퇴르: FAC2RS 포함 (영문 유닛 이름)');
  ok(!named.some(n => n.includes('공통 굿즈')), '검색 팍퇴르: 이름에 공통 굿즈 없음');
  eq(rows.map(r => r.key).sort(), ['commonunit:fac2rs', KEYS.lueur, KEYS.robuste].sort(),
    '검색 팍퇴르: 유닛 항목 1건 + 두 멤버 = 3건만 (중복 없음)');
  eq(rows.find(r => r.key === 'commonunit:fac2rs').name, 'FAC2RS', '검색 팍퇴르: 합쳐진 유닛 항목 이름은 유닛 이름만');
  eq(rows.find(r => r.key === 'commonunit:fac2rs').commonUnit, 'FAC2RS', '검색 팍퇴르: 합쳐진 유닛 항목 commonUnit=FAC2RS');
  eq(rows.find(r => r.key === 'commonunit:fac2rs').sub, '유닛 공통', '검색 팍퇴르: 유닛 항목 보조 설명은 유닛 공통');
  ok(!rows.some(r => r.key === 'facs'), '검색 팍퇴르: facs 채널이 따로 중복 노출되지 않음');
  ok(!rows.some(r => r.key === 'facs' || r.name === '팍퇴르즈'), '검색 팍퇴르: 유닛 채널 행이 따로 뜨지 않음');
  eq(rows.filter(r => r.name === 'FAC2RS').length, 1, '검색 팍퇴르: FAC2RS 항목은 한 번만');

  /* 영문 유닛 이름·채널 id 로도 같은 한 건 */
  eq(lvCandidates('FAC2RS').map(r => r.key).sort(), ['commonunit:fac2rs', KEYS.lueur, KEYS.robuste].sort(),
    '검색 FAC2RS: 유닛 1건 + 두 멤버');
  eq(lvCandidates('facs').map(r => r.key), ['commonunit:fac2rs'], '검색 facs: 합쳐진 유닛 항목 1건');
  eq(lvCandidates('facs')[0].name, 'FAC2RS', '검색 facs: 이름은 FAC2RS');

  /* 두 사람의 프사·색이 서로 달라야 한다 */
  ok(lueur.avatar && robuste.avatar, '사전: 뤼에르·로뷔스트 둘 다 프사 있음');
  ok(lueur.avatar !== robuste.avatar, '사전: 뤼에르·로뷔스트 프사가 서로 다름');
  ok(!lueur.avatar.includes('yt3.googleusercontent.com/n1RijxpOxZx0hYtOvXhp4WDi'), '사전: 뤼에르가 FAC2RS 유닛 프사를 쓰지 않음');
  ok(!robuste.avatar.includes('yt3.googleusercontent.com/n1RijxpOxZx0hYtOvXhp4WDi'), '사전: 로뷔스트가 FAC2RS 유닛 프사를 쓰지 않음');
  eq([lueur.color, robuste.color], ['#FFBDC2', '#AED8F9'], '사전: 뤼에르 #FFBDC2 · 로뷔스트 #AED8F9');
  const luRow = rows.find(r => r.key === KEYS.lueur), roRow = rows.find(r => r.key === KEYS.robuste);
  ok(luRow.avatar !== roRow.avatar, '검색 팍퇴르: 두 멤버 행 프사가 다름');
  ok(luRow.color !== roRow.color, '검색 팍퇴르: 두 멤버 행 색이 다름');
  ok(lgLiverInfo(KEYS.lueur).avatar !== lgLiverInfo(KEYS.robuste).avatar, 'lgLiverInfo: 두 멤버 프사가 다름');
  ok(lgLiverInfo(KEYS.lueur).color !== lgLiverInfo(KEYS.robuste).color, 'lgLiverInfo: 두 멤버 색이 다름');
  {
    const byAv = new Map();
    let dup = 0;
    LIVER_DICT.livers.forEach(l => {
      if (!l.avatar) return;
      if (byAv.has(l.avatar)) dup++;
      byAv.set(l.avatar, l.key);
    });
    eq(dup, 0, '사전 전수: 라이버 프사 URL 을 두 사람이 같이 쓰지 않음');
  }

  /* 검색어 없이 열었을 때도 유닛 항목은 한 번만 */
  rows = lvCandidates('');
  const facRows = rows.filter(r => r.key === 'facs' || r.key === 'commonunit:fac2rs' || r.name.includes('FAC2RS'));
  eq(facRows.map(r => r.key), ['commonunit:fac2rs'], '목록: 유닛 항목은 한 번만');
  eq(facRows[0].name, 'FAC2RS', '목록: 유닛 항목 이름 FAC2RS');
  ok(!rows.some(r => r.key === 'facs'), '목록: facs 채널 행 없음');

  /* 다른 유닛: '볼텍' → 유닛 항목 1건 + 멤버들만 */
  rows = lvCandidates('볼텍');
  eq(rows.map(r => r.key).sort(), ['commonunit:voltaction', 'kanato', 'off:四季凪アキラ', 'off:渡会雲雀', 'seraph'].sort(),
    '검색 볼텍: VOLTACTION 1건 + 멤버 4명');
  eq(rows.find(r => r.key === 'commonunit:voltaction').name, 'VOLTACTION', '검색 볼텍: 유닛 항목 이름');
  ok(!rows.some(r => r.key === 'voltaction'), '검색 볼텍: voltaction 채널이 따로 뜨지 않음');

  /* '로프' → ROF-MAO 1건 + 현역 멤버 3명 (졸업 켄모치 제외) */
  rows = lvCandidates('로프');
  eq(rows.map(r => r.key).sort(), ['commonunit:rof_mao', 'haru', 'off:加賀美ハヤト', 'off:不破湊'].sort(),
    '검색 로프: ROF-MAO 1건 + 멤버 3명');
  eq(rows.find(r => r.key === 'commonunit:rof_mao').name, 'ROF-MAO', '검색 로프: 유닛 항목 이름');
  ok(!rows.some(r => r.key === 'rofmao'), '검색 로프: rofmao 채널이 따로 뜨지 않음');

  /* '3skm' → 3SKM 1건 + 멤버 3명 */
  rows = lvCandidates('3skm');
  eq(rows.map(r => r.key).sort(), ['commonunit:3skm', 'off:北見遊征', 'off:魁星', 'off:榊ネス'].sort(),
    '검색 3skm: 3SKM 1건 + 멤버 3명');
  eq(rows.find(r => r.key === 'commonunit:3skm').name, '3SKM', '검색 3skm: 유닛 항목 이름');

  /* '크로노와' → ChroNoiR 1건 + 멤버 2명 */
  rows = lvCandidates('크로노와');
  eq(rows.map(r => r.key).sort(), ['commonunit:chronoir', 'kanae', 'off:葛葉'].sort(),
    '검색 크로노와: ChroNoiR 1건 + 멤버 2명');
  eq(rows.find(r => r.key === 'commonunit:chronoir').name, 'ChroNoiR', '검색 크로노와: 유닛 항목 이름');

  /* 유닛 항목을 고르면 멤버로 쪼개지 않고 미분류(unassignedCommon)로 저장된다 */
  {
    const uRow = lvCandidates('팍퇴르').find(r => r.key === 'commonunit:fac2rs');
    ok(!!uRow && uRow.commonUnit === 'FAC2RS', '유닛 선택: 후보의 commonUnit 이 FAC2RS');
    ok(!String(uRow.name).includes('공통 굿즈'), '유닛 선택: 후보 이름에는 공통 굿즈 없이 유닛 이름만');
    const st = unitPickState(uRow.commonUnit);
    eq(st, {unassignedCommon: true, commonUnit: 'FAC2RS', livers: [], splits: null},
      '유닛 선택: unassignedCommon=true · commonUnit=FAC2RS · livers 비움(미분류)');
    const e = LC.normEntry(Object.assign({id: 'u1', date: '2026-12-19', title: '팍퇴르즈 굿즈', amount: 2000, cur: 'KRW'}, st));
    ok(e.unassignedCommon === true, '유닛 선택: 저장 기록에 unassignedCommon 보존');
    eq(e.commonUnit, 'FAC2RS', '유닛 선택: 저장 기록 commonUnit=FAC2RS');
    eq(e.livers, [], '유닛 선택: 저장 기록 livers 비어 있음 (아직 멤버에 안 나눔)');
    ok(!e.splits, '유닛 선택: 저장 기록 splits 없음');
    const grouped = LC.groupByLiver([e], x => x.amount, 'expense', {});
    eq(grouped.map(r => r.key), ['__common'], '유닛 선택: 라이버별 차트에 미분류(__common) 한 줄로 잡힘');
    eq(grouped[0].value, 2000, '유닛 선택: 미분류 금액은 전액');
    eq(lgLiverInfo(grouped[0].key).name, '유닛 공통 (미분류)', '유닛 선택: 차트 미분류 줄 이름은 유닛 공통 (미분류)');
    ok(!grouped.some(r => r.key === KEYS.lueur || r.key === KEYS.robuste), '유닛 선택: 아직 멤버별로 나뉘지 않음');

    /* 차트 분류하기 → 멤버에게 나누면(1/N) 멤버별 행으로 바뀐다 */
    const keys = [KEYS.lueur, KEYS.robuste];
    const total = Math.abs(Number(e.amount) || 0);
    const splits = LC.fitSplits({[KEYS.lueur]: total / 2, [KEYS.robuste]: total / 2}, keys, total);
    const done = LC.normEntry(Object.assign({}, e, {
      unassignedCommon: false, livers: keys, splits,
      commonUnit: e.commonUnit || 'FAC2RS', updatedAt: new Date().toISOString()
    }));
    ok(!done.unassignedCommon, '분류하기: 적용하면 unassignedCommon 해제');
    eq(done.livers.slice().sort(), keys.slice().sort(), '분류하기: 적용하면 livers 에 멤버 키');
    const g2 = LC.groupByLiver([done], x => x.amount, 'expense', {});
    eq(g2.map(r => r.key).sort(), keys.slice().sort(), '분류하기: 차트에 멤버별 두 줄로 잡힘');
    ok(g2.every(r => r.value === 1000), '분류하기: 멤버별 1/N (2000 → 1000씩)');
    ok(!g2.some(r => r.key === '__common'), '분류하기: 미분류 줄 없음');
  }

  /* 저장된 commonUnit='FAC2RS' 가 유닛으로 다시 풀림 */
  eq(dictUnitFor('FAC2RS') && dictUnitFor('FAC2RS').key, 'fac2rs', 'commonUnit FAC2RS → 사전 유닛 fac2rs');

  /* 전수: 어떤 라이버도 유닛 채널로 매칭되지 않음 */
  let leaked = 0;
  LIVER_DICT.livers.forEach(l => {
    const ch = liverOwnChannelOf(l);
    if (ch && isLedgerUnitChannel(ch)) leaked++;
  });
  eq(leaked, 0, '전수: 어느 라이버도 유닛 채널을 제 개인 채널로 갖지 않음');
  ok(!LIVER_DICT.livers.some(l => liverOwnChannelOf(l) && liverOwnChannelOf(l).id === 'facs'),
    '전수: facs 를 제 개인 채널로 매칭하는 라이버 없음 (두 멤버 포함)');
})();

/* ── ogu 프리셋 ──────────────────────────────────────── */
usePreset('ogu');
(function () {
  eq(lgFullName(S.chMap.facs), 'FAC2RS', 'ogu: lgFullName(facs) = FAC2RS');
  eq(lgKeyForDictLiver(lueur), KEYS.lueur, 'ogu: 뤼에르 키 off');
  eq(lgKeyForDictLiver(robuste), KEYS.robuste, 'ogu: 로뷔스트 키 off');
  eq(lgKeyForDictLiver(isumi), 'isumi', 'ogu: 이스미는 채널 키 isumi');
  ok(lgKeyForDictLiver(kuzuha) === 'kuzuha', 'ogu: 쿠즈하는 채널 키 kuzuha');
  eq(lvCandidates('로뷔').map(r => r.key), [KEYS.robuste], 'ogu 검색 로뷔: 로뷔스트');
  let rows = lvCandidates('팍퇴르');
  eq(rows.map(r => r.key).sort(), ['commonunit:fac2rs', KEYS.lueur, KEYS.robuste].sort(),
    'ogu 검색 팍퇴르: 유닛 1건 + 두 멤버 (중복 없음)');
  eq(rows.find(r => r.key === 'commonunit:fac2rs').name, 'FAC2RS', 'ogu 검색 팍퇴르: FAC2RS');
  eq(lvCandidates('뤼르').map(r => r.key), [KEYS.lueur], 'ogu 검색 뤼르: 뤼에르');
  eq(lvCandidates('로뷰').map(r => r.key), [KEYS.robuste], 'ogu 검색 로뷰: 로뷔스트');
  ok(!rows.some(r => r.key === 'facs'), 'ogu 검색 팍퇴르: facs 중복 없음');
  rows = lvCandidates('');
  const facRows = rows.filter(r => r.key === 'facs' || r.name.includes('FAC2RS'));
  eq(facRows.map(r => r.key), ['commonunit:fac2rs'], 'ogu 목록: 유닛 항목 한 번만');
})();

/* ── 합성: 유닛 사전 항목 없는 공유 아이디·유닛 아이디·평범한 개인 채널 ── */
usePreset('jjoo');
(function () {
  const shared = { livers: [
    { key: 'a1', ja: 'A甲', ko: '에이', yt: 'UCshared' },
    { key: 'a2', ja: 'B乙', ko: '비', yt: 'UCshared' }
  ], units: [] };
  const chShared = [{ id: 'mana', name: '마나', ja: 'マナ', ytChannelId: 'UCshared' }];
  ok(liverOwnChannelOf(shared.livers[0], chShared, shared) === null, '합성: 공유 아이디 채널은 개인 채널 아님(사전 유닛 없이)');
  eq(ledgerKeyForDictLiver(shared.livers[1], chShared, shared), 'off:B乙', '합성: 공유 아이디 멤버는 off 키');

  const unitOnly = { livers: [{ key: 'u1', ja: 'C丙', ko: '씨', yt: 'UCunit' }],
    units: [{ key: 'uni', ko: '유닛', en: 'UNIT', yt: 'UCunit' }] };
  const chUnit = [{ id: 'mana', name: '마나', ja: 'マナ', ytChannelId: 'UCunit' }];
  ok(liverOwnChannelOf(unitOnly.livers[0], chUnit, unitOnly) === null, '합성: 유닛 아이디 채널은 개인 채널 아님');
  eq(ledgerUnitName(chUnit[0], unitOnly), 'UNIT', '합성: 유닛 아이디 채널 이름은 영문 유닛 이름');

  const own = { livers: [{ key: 'o1', ja: 'D丁', ko: '디', yt: 'UCown' }], units: [] };
  const chOwn = [{ id: 'mana', name: '마나', ja: 'マナ', ytChannelId: 'UCown' }];
  eq(liverOwnChannelOf(own.livers[0], chOwn, own) && liverOwnChannelOf(own.livers[0], chOwn, own).id, 'mana', '합성: 한 사람만 쓰는 아이디는 개인 채널');
  eq(ledgerKeyForDictLiver(own.livers[0], chOwn, own), 'mana', '합성: 평범한 라이버 키는 채널 id');
})();

for (const f of fail) console.log('FAIL ' + f);
console.log(`\n${fail.length ? '✗' : '✓'} ${pass} passed, ${fail.length} failed`);
if (fail.length) process.exit(1);
