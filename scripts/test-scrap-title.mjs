/**
 * 스크랩 제목 접두사·해시태그 중복·컬러바 색 테스트.
 *
 * Run: npm test  (node scripts/test-scrap-title.mjs)
 */
import fs from 'node:fs';

/* ── 브라우저 없이 services/* 를 불러오기 위한 최소 스텁 ── */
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

const { S } = await import('../src/core/store.js');
const { FAC2RS_MEMBERS, fac2rsMembersIn } = await import('../src/core/fac2rs.js');
const { extractHashtags, scrapColorOf } = await import('../src/services/library.js');
const { stripScrapTitlePrefix, isFac2rsChannel } = await import('../src/services/scrap-title.js');

/* 실제 채널 카탈로그로 S.channels / S.chMap 구성 + 커스텀 채널 몇 개 */
const CHANNELS = JSON.parse(fs.readFileSync(new URL('../data/channels.json', import.meta.url), 'utf8')).channels;
const CUSTOM = [
  { id: 'yt_UCcYrL_GQe8X8K2ARhw_Syww', channelId: 'UCcYrL_GQe8X8K2ARhw_Syww', name: '스메라기 레오', custom: true, color: '#F5B841' },
  { id: 'yt_UCcswLVd6KGBf5mIdzeO83bA', channelId: 'UCcswLVd6KGBf5mIdzeO83bA', name: '하나카고 츠바사', custom: true, color: '#818FBF' },
  { id: 'yt_UCzHiiP2r1zyTr8A1-6HtQtw', channelId: 'UCzHiiP2r1zyTr8A1-6HtQtw', name: '山田龍一郎 / Yamada Ryuichiro【にじさんじ】', custom: true, color: '#6faacf' }
];
S.channels = CHANNELS.concat(CUSTOM);
S.chMap = Object.fromEntries(S.channels.map(c => [c.id, c]));
for (const c of S.channels) if (c.id === 'facs') { c.ytChannelId = 'UCOlST3jJKEG3RIf_MYha58Q'; }

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra ? ' — ' + extra : ''));
}
const strip = (title, ch) => stripScrapTitlePrefix(title, { ch });

/* ── 단독 채널: `라이버명 — ` · `[라이버명] ` 접두사 제거 ── */
ok(strip('마나 — 아침방송 종료! 컵 야키소바를 먹겠습니다', 'mana') === '아침방송 종료! 컵 야키소바를 먹겠습니다', '마나 — 제거');
ok(strip('마나(서브) — 반려견은 걱정 마, 임무 직전에 밥 챙겨 줬어', 'mana') === '반려견은 걱정 마, 임무 직전에 밥 챙겨 줬어', '마나(서브) — 제거');
ok(strip('하루 — 마나와의 콜라보 후기', 'haru') === '마나와의 콜라보 후기', '하루 — 제거');
ok(strip('하루 - ROF-MAO 크리스마스 3D 생방송', 'haru') === 'ROF-MAO 크리스마스 3D 생방송', '하루 - 제거');
ok(strip('타이가 — 「좋은 아침.」', 'taiga') === '「좋은 아침.」', '타이가 — 제거');
ok(strip('카나에 — 오늘도 다들 열심히 했네', 'kanae') === '오늘도 다들 열심히 했네', '카나에 — 제거');
ok(strip('카나토 — 시청 고마워! 다음 시즌도 힘내 볼게', 'kanato') === '시청 고마워! 다음 시즌도 힘내 볼게', '카나토 — 제거');
ok(strip('세라프 — 「뭐야 이거 무서워」', 'seraph') === '「뭐야 이거 무서워」', '세라프 — 제거');
ok(strip('SKI:PHIX — 팝업 운영 공지', 'skiphix') === '팝업 운영 공지', 'SKI:PHIX — 제거');
ok(strip('[마나] 아침 방송', 'mana') === '아침 방송', '[마나] 제거');
ok(strip('【카나에】 제목', 'kanae') === '제목', '【카나에】 제거');
ok(strip('마나 — 마나 — 두 번 붙은 제목', 'mana') === '두 번 붙은 제목', '중복 접두사 반복 제거');

/* ── 접두사가 아니면 그대로 ── */
const KEEP = [
  ['농원까지 있는 게임이라니… 내일 목요일은 휴방', 'haru', '접두사 없음'],
  ['아침밥 — 오늘의 메뉴', 'taiga', '라이버명 아닌 말'],
  ['마나-하루 — 콜라보 제목', 'mana', '붙여 쓴 하이픈은 그대로'],
  ['마나 — 아침방송', 'haru', '다른 채널 이름은 떼지 않음'],
  ['', 'mana', '빈 제목'],
  ['마나 — ', 'mana', '접두사만 있으면 그대로']
];
KEEP.forEach(([t, ch, label]) => ok(strip(t, ch) === t, label, JSON.stringify(strip(t, ch))));

/* ── FAC2RS(팍투르즈): FAC2RS · 멤버 이름 접두사 · 공동 글 ── */
ok(isFac2rsChannel('facs', { ch: 'facs' }) === true, 'facs 채널 판별');
ok(isFac2rsChannel('mana', { ch: 'mana' }) === false, '다른 채널은 아님');
ok(strip('뤼에르 — 「좋아, 파스타 먹고 방송 틀도 잡았으니 나도 잘게」', 'facs') === '「좋아, 파스타 먹고 방송 틀도 잡았으니 나도 잘게」', '뤼에르 — 제거');
ok(strip('로뷔스트 — 「돌아갈게.」', 'facs') === '「돌아갈게.」', '로뷔스트 — 제거');
ok(strip('로봇스트 — 「좋은 아침」', 'facs') === '「좋은 아침」', '로봇스트 표기 — 제거');
ok(strip('FAC2RS — 공지', 'facs') === '공지', 'FAC2RS — 제거');
ok(strip('[뤼에르] 오늘 방송', 'facs') === '오늘 방송', '[뤼에르] 머리말 제거');
ok(strip('[로봇스트] 메모', 'facs') === '메모', '[로봇스트] 머리말 제거');
ok(strip('【뤼에르】 제목', 'facs') === '제목', '【뤼에르】 머리말 제거');
ok(strip('뤼에르·로뷔스트 — 공동 공지', 'facs') === '공동 공지', '멤버 둘 — 제거');
ok(strip('[뤼에르·로봇스트] 합방 공지', 'facs') === '합방 공지', '[뤼에르·로봇스트] 제거');
ok(strip('마라탕 먹고 행복해', 'facs') === '마라탕 먹고 행복해', 'facs 접두사 없는 메모 그대로');
ok(strip('뤼에르가 말했어', 'facs') === '뤼에르가 말했어', '이름이 문장 안에 있으면 그대로');
ok(fac2rsMembersIn('[뤼에르·로봇스트] 합방 공지').map(m => m.key).join(',') === 'lueur,robuste', '공동 글 두 멤버 뱃지');
ok(fac2rsMembersIn('뤼에르·로뷔스트 — 공동 공지').map(m => m.key).join(',') === 'lueur,robuste', '공동 글(뤼에르·로뷔스트) 두 멤버');

/* ── 커스텀 채널 ↔ 카탈로그 라이버 이름 ── */
ok(strip('레오 — 「오늘은 23시쯤 방송 』', 'yt_UCcYrL_GQe8X8K2ARhw_Syww') === '「오늘은 23시쯤 방송 』', '커스텀 레오 채널 — 제거');
ok(strip('츠바사 — 카쿠즈케 마리카 후기', 'yt_UCcswLVd6KGBf5mIdzeO83bA') === '카쿠즈케 마리카 후기', '커스텀 츠바사 채널 — 제거');
ok(strip('류이치로 — 좋은 아침입니다', 'yt_UCzHiiP2r1zyTr8A1-6HtQtw') === '좋은 아침입니다', '커스텀 류이치로 채널 — 제거');
ok(strip('네스 — 「춤추지 않았습니다!!!」', 'sakakiness') === '「춤추지 않았습니다!!!」', '네스 — 제거');
ok(strip('마나 — 아침방송', 'yt_UCcYrL_GQe8X8K2ARhw_Syww') === '마나 — 아침방송', '다른 커스텀 채널은 그대로');

/* ── 해시태그 중복 제거(대소문자 무시) ── */
ok(extractHashtags('APEX LEGENDS #Peace祭\n#Peace祭 #peace祭 #PEACE祭 #Peace祭').join(',') === '#Peace祭', 'Peace祭 중복 제거');
ok(extractHashtags('#하나 #둘 #하나 #셋').join(',') === '#하나,#둘,#셋', '해시태그 순서 유지·중복 제거');
ok(extractHashtags('태그 없음').length === 0, '해시태그 없음');

/* ── 스크랩 카드 세로 바 색 ── */
ok(scrapColorOf({ ch: 'mana' }, []) === '#64C8F0', '마나 공식 컬러');
ok(scrapColorOf({ ch: 'facs' }, [FAC2RS_MEMBERS[0]]) === '#FFBDC2', '뤼에르 컬러');
ok(scrapColorOf({ ch: 'facs' }, [FAC2RS_MEMBERS[1]]) === '#AED8F9', '로뷔스트 컬러');
ok(scrapColorOf({ ch: 'facs' }, FAC2RS_MEMBERS) === 'linear-gradient(180deg, #FFBDC2 0 50%, #AED8F9 50% 100%)', '공동 글 두 색 반반');
ok(scrapColorOf({ ch: 'unknown_ch' }, []) === 'var(--line)', '컬러 없는 채널은 회색');

if (fail.length) {
  console.error(`✗ scrap-title: ${fail.length} failed, ${pass} passed`);
  fail.forEach(f => console.error('  FAIL ' + f));
  process.exit(1);
}
console.log(`✓ scrap-title: ${pass} passed`);
