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
import { buildLiveTitleTokens, dictChannelNames, matchLiveTitle } from '../src/core/live-title.js';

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
  {key: 'mana', ja: '緋八マナ', en: 'Hibachi Mana', ko: '히바치 마나', aliases: []},
  {key: 'kanae', ja: '叶', en: 'Kanae', ko: '카나에', aliases: []},
  {key: 'kanato', ja: '風楽奏斗', en: 'Fura Kanato', ko: '후우라 카나토', aliases: []},
  {key: 'haru', ja: '甲斐田晴', en: 'Kaida Haru', ko: '카이다 하루', aliases: []},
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

if (fail.length) {
  console.error(`✗ ${fail.length} failed, ${pass} passed`);
  fail.forEach(f => console.error('  FAIL ' + f));
  process.exit(1);
}
console.log(`✓ live title matching: ${pass} passed`);
