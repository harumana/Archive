/**
 * FAC2RS(팍투르즈) 멤버 식별 테스트 — 뤼에르 · 로뷔스트 이름·색·뱃지·필터 칩.
 *
 * Run: npm test  (node scripts/test-fac2rs.mjs)
 */
import { FAC2RS_CH_ID, FAC2RS_MEMBERS, fac2rsBadgeHtml, fac2rsFilterHtml, fac2rsMembersIn, fac2rsMembersOfItem, isFac2rsItem, stripFac2rsPrefix } from '../src/core/fac2rs.js';

let pass = 0;
const fail = [];
function ok(cond, name) {
  if (cond) pass++;
  else fail.push(name);
}

ok(FAC2RS_CH_ID === 'facs', '채널 id facs');
ok(FAC2RS_MEMBERS.length === 2, '멤버 둘');
ok(FAC2RS_MEMBERS[0].name === '뤼에르' && FAC2RS_MEMBERS[0].color === '#FFBDC2', '뤼에르 색 #FFBDC2');
ok(FAC2RS_MEMBERS[1].name === '로뷔스트' && FAC2RS_MEMBERS[1].color === '#AED8F9', '로뷔스트 색 #AED8F9');

/* ── 이름 찾기 ─────────────────────────────────────────── */
const keys = arr => arr.map(m => m.key).join(',');
ok(keys(fac2rsMembersIn('【雑談】リュール視点')) === 'lueur', '일본어 リュール → 뤼에르');
ok(keys(fac2rsMembersIn('ロビュスト視点')) === 'robuste', '일본어 ロビュスト → 로뷔스트');
ok(keys(fac2rsMembersIn('[뤼에르] 오늘 방송')) === 'lueur', '[뤼에르] 머리말');
ok(keys(fac2rsMembersIn('[로봇스트] 클립')) === 'robuste', '[로봇스트] 표기');
ok(keys(fac2rsMembersIn('로뷔스트랑 합방')) === 'robuste', '로뷔스트 표기');
ok(keys(fac2rsMembersIn('Lueur Facteur stream')) === 'lueur', 'Lueur');
ok(keys(fac2rsMembersIn('Robuste Facteur stream')) === 'robuste', 'Robuste');
ok(keys(fac2rsMembersIn('リュール・ファクトゥール / ロビュスト・ファクトゥール / にじさんじ')) === 'lueur,robuste', '둘 다 나오면 둘 다');
ok(fac2rsMembersIn('').length === 0 && fac2rsMembersIn(null, undefined).length === 0, '빈 글은 빈 배열');
ok(fac2rsMembersIn('카나에 방송').length === 0, '다른 라이버 이름은 없음');

/* ── 항목 판별 ─────────────────────────────────────────── */
ok(isFac2rsItem({ ch: 'facs' }) === true, 'ch facs');
ok(isFac2rsItem({ ch: 'mana', targets: ['mana', 'facs'] }) === true, 'targets 에 facs');
ok(isFac2rsItem({ ch: 'mana', targets: ['mana'] }) === false, '다른 채널');
ok(isFac2rsItem(null) === false, 'null');
ok(fac2rsMembersOfItem({ ch: 'mana', title: '뤼에르 합방' }, '뤼에르 합방').length === 0, '다른 채널 제목에 뤼에르가 있어도 뱃지 없음');
ok(keys(fac2rsMembersOfItem({ ch: 'facs', title: '【雑談】リュール視点' })) === 'lueur', '팍투르즈 항목 제목에서 찾음');
ok(keys(fac2rsMembersOfItem({ ch: 'facs', title: '주간 방송', summary: '뤼에르가 말했어요' }, '주간 방송')) === 'lueur', '요약(메모)에서도 찾음');
ok(keys(fac2rsMembersOfItem({ ch: 'facs', title: 'x' }, '[로봇스트] 클립')) === 'robuste', '표시 제목 기준');

/* ── [머리말] 정리 ─────────────────────────────────────── */
ok(stripFac2rsPrefix('[뤼에르] 아침 방송') === '아침 방송', '[뤼에르] 머리말 제거');
ok(stripFac2rsPrefix('[로봇스트] 메모') === '메모', '[로봇스트] 머리말 제거');
ok(stripFac2rsPrefix('【뤼에르】 제목') === '제목', '【뤼에르】 머리말 제거');
ok(stripFac2rsPrefix('그냥 제목 [뤼에르]') === '그냥 제목 [뤼에르]', '머리말이 아니면 그대로');
ok(stripFac2rsPrefix('') === '', '빈 제목');

/* ── HTML ───────────────────────────────────────────── */
const mem = fac2rsMembersIn('뤼에르 로뷔스트');
const html = fac2rsBadgeHtml(mem);
ok(html.includes('#FFBDC2') && html.includes('뤼에르') && html.includes('#AED8F9') && html.includes('로뷔스트'), '뱃지에 색·이름');
ok(html.includes('fac-dot') && html.includes('fac-badge'), '뱃지 클래스');
ok(fac2rsBadgeHtml([]) === '', '멤버 없으면 빈 문자열');
const bar = fac2rsFilterHtml('lueur');
ok(bar.includes('전체') && bar.includes('뤼에르') && bar.includes('로뷔스트') && bar.includes('data-fac2rs=""') && bar.includes('data-fac2rs="lueur"') && bar.includes('data-fac2rs="robuste"'), '필터 칩 3개');
ok(bar.includes('class="fac-chip on" data-fac2rs="lueur"'), '선택된 칩 on');
ok(fac2rsFilterHtml('').includes('class="fac-chip on" data-fac2rs=""'), '전체 기본 선택');

if (fail.length) {
  console.error(`✗ fac2rs: ${fail.length} failed, ${pass} passed`);
  fail.forEach(f => console.error('  FAIL ' + f));
  process.exit(1);
}
console.log(`✓ fac2rs: ${pass} passed`);
