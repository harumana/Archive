/**
 * Live title matching unit tests.
 *
 * Run: npm test  (node scripts/test-live-title.mjs)
 *
 * The rule under test: a broadcast that airs on someone else's channel still
 * belongs on my strip when its title names a channel, unit, or member I follow
 * — and ordinary words that merely contain a short name must not match.
 */
import { buildLiveTitleTokens, matchLiveTitle } from '../src/core/live-title.js';

let pass = 0;
const fail = [];

function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra ? ' — ' + extra : ''));
}

const SHORT = {facs: 'FAC2RS', mana: '緋八マナ', kanae: '叶', rofmao: 'ROF-MAO', voltaction: 'VOLTACTION'};

const CHANNELS = [
  {id: 'mana', name: '히바치 마나', ja: '緋八マナ', ytChannelId: 'UCmana'},
  {id: 'kanae', name: '카나에', ja: '叶', ytChannelId: 'UCkanae'},
  {id: 'facs', name: '팍투르즈', ja: 'FAC2RS', ytChannelId: 'UCfacs'},
  {id: 'rofmao', name: '로후마오', ja: 'ROF-MAO', ytChannelId: 'UCrofmao'},
  {id: 'voltaction', name: '볼텍션', ja: 'VOLTACTION', ytChannelId: 'UCvoltaction'},
  {id: 'collab', name: '공식·타 채널 콜라보', ja: '公式・他チャンネル'},
];

/* Unit members reach a title even when only the member is named. */
const EXTRA = new Map([
  ['mana', ['Hibachi Mana']],
  ['facs', ['リュール・ファクトゥール', 'ロビュスト・ファクトゥール']],
  ['voltaction', ['風楽奏斗', 'ボルタクション']],
]);

const TABLE = buildLiveTitleTokens(CHANNELS, SHORT, EXTRA);
const hit = (title) => {
  const ch = matchLiveTitle(title, TABLE);
  return ch ? ch.id : null;
};

/* ── 잡아야 하는 제목 ─────────────────────────────── */
ok(hit('【にじさんじ新人ライバー】FAC2RSからのお届け便!【#FAC2RS特番】') === 'facs', '공식 채널 특방: FAC2RS');
ok(hit('【FAC2RS】新ユニット') === 'facs', '대괄호 유닛명');
ok(hit('リュール・ファクトゥール ゲスト') === 'facs', '유닛 멤버 이름');
ok(hit('【緋八マナ】ゲスト出演') === 'mana', '일본어 풀네임');
ok(hit('Hibachi Mana joins') === 'mana', '영문 풀네임');
ok(hit('【叶/にじさんじ】雑談') === 'kanae', '한 글자 이름도 구분자와 함께면');
ok(hit('ROF-MAO 3D LIVE') === 'rofmao', '유닛 영문명');
ok(hit('【ボルタクション】コラボ') === 'voltaction', '유닛 가타카나 별칭');
ok(hit('【風楽奏斗】ゲスト') === 'voltaction', '유닛 멤버');
ok(hit('【#fac2rs特番】') === 'facs', '해시태그 소문자');

/* ── 잡으면 안 되는 제목 ─────────────────────────── */
ok(hit('【にじさんじ】全体告知') === null, '공식 채널 이름만으로는 매칭 없음');
ok(hit('マナーを守って楽しくゲーム') === null, 'マナ가 マナー 안에서 걸리지 않음');
ok(hit('【紅葉】秋の風景') === null, '叶이 紅葉 안에서 걸리지 않음');
ok(hit('【ハル】ゲーム') === null, '사전에 없는 별칭');
ok(hit('MANAGER 探し') === null, '짧은 영문 이름이 다른 단어 안에서 걸리지 않음');
ok(hit('') === null, '빈 제목');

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
