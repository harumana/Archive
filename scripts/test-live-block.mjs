/**
 * Hidden-liver rule for the live sheet (All Streams).
 *
 * Run: npm test  (node scripts/test-live-block.mjs)
 *
 * The rule: a liver on the hidden list disappears from `All Streams`, but a
 * stream that already belongs to my strip — its title named a favourite or unit
 * — stays, so a favourite never disappears because its collab partner is hidden.
 */
import { isLiveBlocked, normalizeBlocked, toggleLiveBlock, visibleLiveStreams } from '../src/core/live-block.js';

let pass = 0;
const fail = [];

function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra ? ' — ' + extra : ''));
}

/* ── 목록 다루기 ─────────────────────────────────── */
ok(normalizeBlocked(null).length === 0, 'null 은 빈 목록');
ok(normalizeBlocked(['UCa', ' UCa ', '', 'UCb', null, 'UCb']).join(',') === 'UCa,UCb', '공백·빈 값·중복 정리');
ok(normalizeBlocked('UCa').length === 0, '배열이 아니면 빈 목록');
ok(toggleLiveBlock([], 'UCa').join(',') === 'UCa', '추가');
ok(toggleLiveBlock(['UCa', 'UCb'], 'UCa').join(',') === 'UCb', '해제');
ok(toggleLiveBlock(['UCa'], '') .join(',') === 'UCa', '빈 ID 는 아무것도 바꾸지 않음');
ok(toggleLiveBlock(['UCa'], 'UCa').length === 0, '마지막 하나를 해제하면 빈 목록');
ok(isLiveBlocked(['UCa'], 'UCa') === true, '숨김 확인');
ok(isLiveBlocked(['UCa'], 'UCb') === false, '다른 채널은 아님');
ok(isLiveBlocked([], '') === false, '빈 ID 는 아님');
const before = ['UCa'];
toggleLiveBlock(before, 'UCb');
ok(before.length === 1, '원본 배열은 그대로');

/* ── All Streams 필터 ─────────────────────────────── */
const items = [
  {id: 'v1', chId: 'UCa', title: '【雑談】오늘의 잡담'},
  {id: 'v2', chId: 'UCb', title: '【Portal 2】마나 군과 탈출'},
  {id: 'v3', chId: 'UCc', title: '【歌枠】노래'},
];
ok(visibleLiveStreams(items, [], null).length === 3, '숨김 없으면 그대로');
ok(visibleLiveStreams(items, ['UCa'], null).map(x => x.id).join(',') === 'v2,v3', '숨긴 라이버 방송만 빠짐');
ok(visibleLiveStreams(items, ['UCa', 'UCc'], null).map(x => x.id).join(',') === 'v2', '여러 명 숨김');
ok(visibleLiveStreams(items, ['UCb'], x => x.id === 'v2').map(x => x.id).join(',') === 'v1,v2,v3', 'Favorites 로 올라온 방송은 숨기지 않음');
ok(visibleLiveStreams(items, ['UCa', 'UCb', 'UCc'], x => x.id === 'v2').map(x => x.id).join(',') === 'v2', '최애 매칭만 남음');
ok(visibleLiveStreams([], ['UCa']).length === 0, '빈 목록');
ok(visibleLiveStreams(items, [], null).map(x => x.id).join(',') === 'v1,v2,v3', '원래 순서 유지');
ok(visibleLiveStreams([null, {id: 'v9'}, {id: 'v10', chId: 'UCa'}], ['UCa']).map(x => x.id).join(',') === 'v9', '항목 없는 자리는 버림');

if (fail.length) {
  console.error(`✗ ${fail.length} failed, ${pass} passed`);
  fail.forEach(f => console.error('  FAIL ' + f));
  process.exit(1);
}
console.log(`✓ live blocked livers: ${pass} passed`);
