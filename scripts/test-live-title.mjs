/**
 * Live title matching unit tests.
 *
 * Run: npm test  (node scripts/test-live-title.mjs)
 *
 * The rule under test: a broadcast that airs on someone else's channel still
 * belongs on my strip when its title names a channel or unit I follow — and
 * ordinary words that merely contain a short name must not match. A unit channel
 * matches its own names only: a broadcast that names one member belongs to that
 * member (when that member is a channel of mine), never to the unit.
 */
import { buildLiveTitleTokens, capGuestLive, dictChannelNames, liveGuestLabel, liveNameList, matchLiveGuest, matchLiveGuests, matchLiveTitle } from '../src/core/live-title.js';

let pass = 0;
const fail = [];

function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra ? ' — ' + extra : ''));
}

/* Same normalisation the app's dictionary index uses. */
const norm = (s) => String(s == null ? '' : s).normalize('NFKC').toLowerCase()
  .replace(/[【】\[\](){}<>「」『』]/g, '')
  .replace(/[\s　]+/g, '');

const LIVERS = [
  {key: 'mana', ja: '緋八マナ', en: 'Hibachi Mana', ko: '히바치 마나', aliases: ['히바치', '마나', 'Mana']},
  {key: 'kanae', ja: '叶', en: 'Kanae', ko: '카나에', aliases: ['카나에']},
  {key: 'kanato', ja: '風楽奏斗', en: 'Fura Kanato', ko: '후우라 카나토', aliases: ['카나토']},
  {key: 'haru', ja: '甲斐田晴', en: 'Kaida Haru', ko: '카이다 하루', aliases: ['하루']},
];

const UNITS = [
  {key: 'facs', ja: 'FAC2RS(ファクトゥールズ)', en: 'FAC2RS', ko: '팍투르즈', yt: 'UCfacs',
    aliases: ['팍투르즈', 'FAC2RS', 'ファクトゥールズ'], members: ['lueur', 'robuste']},
  {key: 'voltaction', ja: 'VOLTACTION', en: 'VOLTACTION', ko: '볼텍션', yt: 'UCvoltaction',
    aliases: ['볼텍션', 'VOLTACTION', 'ボルタクション'], members: ['kanato', 'seraph', 'hibari', 'akira']},
  {key: 'vdlz', ja: 'VΔLZ', en: 'VΔLZ', ko: '발츠', yt: 'UCvdlz',
    aliases: ['발츠', 'VΔLZ', 'VDLZ'], members: ['nagao_kei', 'genzuki_tojiro', 'haru']},
  {key: 'oriens', ja: 'Oriens', en: 'Oriens', ko: '오리엔스', yt: 'UCoriens',
    aliases: ['오리엔스', 'Oriens', 'オリエンス'], members: ['usami_rito', 'saiki_ittetsu', 'mana']},
];

const DICT = {
  liverByYt: new Map(),
  liverByName: new Map(),
  unitByName: new Map(),
  units: UNITS,
};
LIVERS.forEach(it => {
  if (it.yt && !DICT.liverByYt.has(it.yt)) DICT.liverByYt.set(it.yt, it);
  [it.key, it.ja, it.ko, it.en].concat(it.aliases).filter(Boolean)
    .forEach(n => { if (!DICT.liverByName.has(norm(n))) DICT.liverByName.set(norm(n), it); });
});
UNITS.forEach(it => {
  [it.key, it.ja, it.ko, it.en].concat(it.aliases).filter(Boolean)
    .forEach(n => { if (!DICT.unitByName.has(norm(n))) DICT.unitByName.set(norm(n), it); });
});

const SHORT = {facs: 'FAC2RS', mana: '緋八マナ', kanae: '叶', kanato: '風楽奏斗', haru: '甲斐田晴',
  voltaction: 'VOLTACTION', vdlz: 'VΔLZ', oriens: 'Oriens'};

const CHANNELS = [
  {id: 'mana', name: '히바치 마나', ja: '緋八マナ', ytChannelId: 'UCmana'},
  {id: 'kanae', name: '카나에', ja: '叶', ytChannelId: 'UCkanae'},
  {id: 'kanato', name: '후우라 카나토', ja: '風楽奏斗', ytChannelId: 'UCkanato'},
  {id: 'haru', name: '카이다 하루', ja: '甲斐田晴', ytChannelId: 'UCharu'},
  {id: 'facs', name: '팍투르즈', ja: 'FAC2RS', ytChannelId: 'UCfacs'},
  {id: 'voltaction', name: '볼텍션', ja: 'VOLTACTION', ytChannelId: 'UCvoltaction'},
  {id: 'vdlz', name: 'VΔLZ', ja: 'VΔLZ', ytChannelId: 'UCvdlz'},
  {id: 'oriens', name: '오리엔스', ja: 'Oriens', ytChannelId: 'UCoriens'},
  {id: 'collab', name: '공식·타 채널 콜라보', ja: '公式・他チャンネル'},
];

/* Extras as the app builds them — through the dictionary, not by hand. */
const EXTRAS = new Map();
CHANNELS.forEach(c => {
  if (!c.id) return;
  const names = [c.ja, c.name, c.alias, SHORT[c.id]].map(norm).filter(Boolean);
  const got = dictChannelNames(c.ytChannelId || c.channelId || '', names, DICT);
  if (got.length) EXTRAS.set(c.id, got);
});

const TABLE = buildLiveTitleTokens(CHANNELS, SHORT, EXTRAS);
const hit = (title) => {
  const ch = matchLiveTitle(title, TABLE);
  return ch ? ch.id : null;
};

/* ── 잡아야 하는 제목 ─────────────────────────────── */
ok(hit('【にじさんじ新人ライバー】FAC2RSからのお届け便!【#FAC2RS特番】') === 'facs', '공식 채널 특방: FAC2RS');
ok(hit('【FAC2RS】新ユニット') === 'facs', '대괄호 유닛명');
ok(hit('【ファクトゥールズ】1周年') === 'facs', '유닛 가타카나 별칭');
ok(hit('【#fac2rs特番】') === 'facs', '해시태그 소문자');
ok(hit('【緋八マナ】ゲスト出演') === 'mana', '일본어 풀네임');
ok(hit('Hibachi Mana joins') === 'mana', '영문 풀네임');
ok(hit('【叶/にじさんじ】雑談') === 'kanae', '한 글자 이름도 구분자와 함께면');
ok(hit('【VΔLZ】3Dライブ') === 'vdlz', '유닛 이름 VΔLZ');
ok(hit('VΔLZ 3D LIVE') === 'vdlz', '유닛 영문명');
ok(hit('【ボルタクション】コラボ') === 'voltaction', '유닛 가타카나 별칭');
ok(hit('【Oriens】新衣装') === 'oriens', '유닛 이름 Oriens');
ok(hit('【風楽奏斗】ゲスト出演') === 'kanato', '유닛 멤버 개인명은 그 멤버 채널로');
ok(hit('【甲斐田晴】雑談') === 'haru', '여러 유닛에 걸친 멤버도 개인 채널로');

/* ── 유닛으로 잡히면 안 되는 제목 (구성원 개인 방송) ────────── */
ok(hit('【長尾景】sobosuba') === null, 'VΔLZ 구성원 長尾景은 VΔLZ로 잡히지 않음');
ok(hit('【月見草トウジロウ】新衣装') === null, 'VΔLZ 구성원은 유닛으로 잡히지 않음');
ok(hit('【宇佐見リト】ゼルダの伝説') === null, 'Oriens 구성원 宇佐美リト는 Oriens로 잡히지 않음');
ok(hit('リュール・ファクトゥール ゲスト') === null, 'FAC2RS 구성원은 FAC2RS로 잡히지 않음');
ok(hit('【渡会雲雀】VCR STORY') === null, 'VOLTACTION 구성원은 VOLTACTION으로 잡히지 않음');

/* ── 잡으면 안 되는 제목 ─────────────────────────── */
ok(hit('【にじさんじ】全体告知') === null, '공식 채널 이름만으로는 매칭 없음');
ok(hit('マナーを守って楽しくゲーム') === null, 'マナ가 マナー 안에서 걸리지 않음');
ok(hit('【紅葉】秋の風景') === null, '叶이 紅葉 안에서 걸리지 않음');
ok(hit('【ハル】ゲーム') === null, '사전에 없는 별칭');
ok(hit('MANAGER 探し') === null, '짧은 영문 이름이 다른 단어 안에서 걸리지 않음');
ok(hit('') === null, '빈 제목');

/* ── 사전 이름 수집: 유닛은 유닛 이름만 ─────────────── */
const volta = dictChannelNames('UCvoltaction', ['voltaction'], DICT);
ok(volta.includes('VOLTACTION') && volta.includes('ボルタクション'), '유닛 이름·별칭은 담김');
ok(!volta.includes('風楽奏斗') && !volta.includes('Fura Kanato'), '유닛 구성원 개인명은 담기지 않음');
const vdlz = dictChannelNames('UCvdlz', ['vΔlz'], DICT);
ok(vdlz.includes('VΔLZ') && !vdlz.includes('甲斐田晴'), 'VΔLZ도 구성원 이름 없이');
const kanae = dictChannelNames('UCkanae', ['叶'], DICT);
ok(kanae.includes('叶') && kanae.includes('카나에'), '개인 채널은 자기 이름·별칭을 담음');

/* ── 내 채널이 직접 연 방송은 제목 매칭 대상이 아니다 ─────── */
ok(TABLE.myIds.has('UCmana'), '내 채널 ID 수집');
ok(TABLE.myIds.has('UCfacs'), '유닛 채널 ID 수집');
ok(!TABLE.myIds.has(''), '빈 ID는 담지 않음');
ok(TABLE.tokens.every(t => t.ch.id !== 'collab'), '콜라보 채널은 매칭에서 제외');

/* ── 상대 시점: 내 최애 방송이 켜져 있어도 따로 잡힌다 ─────── */
const guestOf = (chId, title) => {
  const ch = matchLiveGuest({chId, title}, TABLE);
  return ch ? ch.id : null;
};
ok(guestOf('UCpartner', '【Portal 2】마나 군과 탈출ゲーム') === 'mana', '상대 채널·마나 이름 제목 → 마나 게스트 시점');
ok(guestOf('UCpartner', '【Portal 2】마나 군과 탈출ゲーム') === 'mana', '같은 제목을 다시 물어도 그대로(본인 방송 상태와 무관)');
ok(guestOf('UCmana', '【緋八マナ】雑談') === null, '마나 본인 채널 방송은 게스트로 세지 않음(채널로 직접 붙음)');
ok(guestOf('UCharu', '【緋八マナ】雑談') === null, '내 채널은 ID로 먼저 붙으므로 제목 매칭 전에 제외');
ok(guestOf('UCpartner', '【甲斐田晴/にじさんじ】마나와 대화') === 'haru', '여러 이름이 있으면 긴 이름 우선');
ok(guestOf('UCpartner', '') === null, '제목 없는 상대 시점은 매칭 없음');

/* 대회·대형 합방 제목도 키워드로 막지 않는다 — 한도로만 조절한다. */
ok(guestOf('UCpartner', '【APEX】마나 군과 대회 본선') === 'mana', '대회 제목도 막지 않음');
ok(guestOf('UCpartner', 'にじさんじGTA マナと逃走中') === null, '일본어 표기 マナ는 사전 별칭에 없으면 걸리지 않음');
ok(guestOf('UCpartner', '【GTA】마나와 함께') === 'mana', '대형 합방 제목도 막지 않음(한도로 조절)');
ok(guestOf('UCpartner', '【ポータル2】マナと脱出ゲーム') === null, '카타카나 マナ는 사전 별칭이 아니라 매칭 없음');
ok(guestOf('UCpartner', '【雑談】ひばち まなとおしゃべり') === null, '일본어 별칭이 없으면 띄어 쓴 표기도 매칭 없음');

/* ── 조사가 붙은 한국어/일본어 표기 ─────────────────── */
ok(guestOf('UCpartner', '마나와 2인 협동') === 'mana', '마나와 (조사 わ·과)');
ok(guestOf('UCpartner', '마나가 말 걸기') === 'mana', '마나가 (조사 가)');
ok(guestOf('UCpartner', '오늘은 마나랑 게임') === 'mana', '마나랑 (조사 랑)');
ok(guestOf('UCpartner', '마나미와는 다르게') === null, '마나미 같은 다른 이름 안에서는 걸리지 않음');

/* ── 게스트 시점 한도: 내 채널당 5개 ─────────────────── */
const guestItem = (chId, n, views) => ({id: `${chId}-${n}`, chId, title: `【Portal 2】마나 군과 탈출 ${n}`, views});
const many = [guestItem('UCpartner', 1, 120), guestItem('UCpartner', 2, 980), guestItem('UCpartner', 3, 300),
  guestItem('UCpartner', 4, 40), guestItem('UCpartner', 5, 700), guestItem('UCpartner', 6, 55), guestItem('UCpartner', 7, 900)];
const manyKept = capGuestLive(many, x => (matchLiveGuest(x, TABLE) || {}).id, 5);
ok(manyKept.length === 5, '같은 채널로 7개 시점이 걸려도 5개만', `kept ${manyKept.length}`);
ok(manyKept.map(x => x.id).join(',') === 'UCpartner-1,UCpartner-2,UCpartner-3,UCpartner-5,UCpartner-7', '시청자수 많은 순으로 5개, 원래 순서 유지');
ok(!manyKept.some(x => x.id === 'UCpartner-4' || x.id === 'UCpartner-6'), '잃은 시점은 목록으로 돌아감');
const small = many.slice(0, 4);
ok(capGuestLive(small, x => (matchLiveGuest(x, TABLE) || {}).id, 5).length === 4, '4인 파티 시점은 하나도 잃지 않음');
const mixed = many.concat([{id: 'k1', chId: 'UCkanae_fan', title: '【카나에】오늘의 잡담', views: 10}]);
ok(capGuestLive(mixed, x => (matchLiveGuest(x, TABLE) || {}).id, 5).length === 6, '한도는 채널별 — 마나 5개 + 카나에 1개');
ok(capGuestLive([], x => x.chId, 5).length === 0, '빈 목록');
ok(capGuestLive(many, x => x.chId, 2).length === 2, '한도를 2로 두면 2개');

/* ── 표기: 어디서 여는지 먼저, 내 채널은 괄호 뒤 ────────── */
ok(liveGuestLabel('카이다 하루', '마나') === '카이다 하루(마나)', '상대 채널(내 최애), 괄호 앞 공백 없음');
ok(liveGuestLabel('니지산지 공식', 'FAC2RS') === '니지산지 공식(FAC2RS)', '공식 채널(유닛)');
ok(liveGuestLabel('로렌 이로아스', '하루 · 마나') === '로렌 이로아스(하루 · 마나)', '여러 최애는 · 로 연결');
ok(liveGuestLabel('', '마나') === '마나', '출처를 모르면 내 채널 이름만');
ok(liveGuestLabel('카이다 하루', '') === '카이다 하루', '내 채널을 모르면 출처만');

/* ── 한 제목에 여러 내 채널: 모두 모아 중복 없이 ────────── */
const both = matchLiveGuests({chId: 'UCpartner', title: '【甲斐田晴/緋八マナ】マナとハルで協力プレイ'}, TABLE).map(c => c.id);
ok(both.join(',') === 'mana,haru', '하루·마나 둘 다 잡힘', both.join(','));
ok(new Set(both).size === both.length, '중복 없음');
ok(matchLiveGuests({chId: 'UCpartner', title: '【緋八マナ】마나 단독'}, TABLE).length === 1, '한 명만 나오면 하나');
ok(liveNameList(['하루', '마나'], 2) === '하루 · 마나', '두 명은 그대로 연결');
ok(liveNameList(['하루', '마나', '카나에'], 2) === '하루 · 마나 외 1', '세 명 이상은 외 N 으로 단축');
ok(liveNameList([], 2) === '', '이름이 없으면 빈 문자열');

if (fail.length) {
  console.error(`✗ ${fail.length} failed, ${pass} passed`);
  fail.forEach(f => console.error('  FAIL ' + f));
  process.exit(1);
}
console.log(`✓ live title matching: ${pass} passed`);
