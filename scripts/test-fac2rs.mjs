/**
 * FAC2RS(팍투르즈) 멤버 식별 테스트 — 뤼에르 · 로뷔스트 이름·색·뱃지·필터 칩.
 *
 * Run: npm test  (node scripts/test-fac2rs.mjs)
 */
import fs from 'node:fs';
import { FAC2RS_CH_ID, FAC2RS_MEMBERS, fac2rsBadgeHtml, fac2rsFilterHtml, fac2rsMembersIn, fac2rsMembersOfItem, fac2rsSoloMember, isFac2rsItem, stripFac2rsPrefix } from '../src/core/fac2rs.js';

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

/* ── 단일 멤버만 확인되는 FAC2RS 항목 — FAC2RS 대신 그 멤버 뱃지 ── */
ok(fac2rsSoloMember({ ch: 'facs', title: '마작배 (H조)', summary: 'ロビュスト・ファクトゥール 참가' })?.key === 'robuste', '로뷔스트 단독 → 로뷔스트(파랑)');
ok(fac2rsSoloMember({ ch: 'facs', title: '마작배 (G조)', summary: 'リュール・ファクトゥール 참가' })?.key === 'lueur', '뤼에르 단독 → 뤼에르(핑크)');
ok(fac2rsSoloMember({ ch: 'facs', title: '신인 인랑', summary: '뤼에르·로뷔스트 둘 다 참가' }) === null, '둘 다면 FAC2RS 유지(null)');
ok(fac2rsSoloMember({ ch: 'facs', title: '마작 연습' }) === null, '멤버 미상이면 FAC2RS 유지(null)');
ok(fac2rsSoloMember({ ch: 'mana', title: '뤼에르' }) === null, 'FAC2RS 항목 아니면 null');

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

/* ── data/schedules.json — 마작배 2027 일정 분리·FAC2RS 멤버 표시 ── */
const scheds = JSON.parse(fs.readFileSync(new URL('../data/schedules.json', import.meta.url), 'utf8'));
const sById = id => scheds.find(s => s && s.id === id);
const mah = scheds.filter(s => /_mahjong$/.test(s.id || ''));
ok(mah.length >= 16, '마작배 일정 여러 개', mah.length);
ok(mah.every(s => Array.isArray(s.targets) && s.targets.length === 1 && s.targets[0] === s.ch), '마작배 일정 전부 targets 1명 별도');
ok(mah.filter(s => s.date === '2027-01-09').every(s => s.time === '13:00'), '마작배 DAY1 전부 1/9 13:00');
ok(mah.filter(s => s.date === '2027-01-10').every(s => s.time === '13:00'), '마작배 DAY2 전부 1/10 13:00');
for (const id of ['sched_20270109_1300_haru_mahjong', 'sched_20270109_1300_facs_lueur_mahjong', 'sched_20270109_1300_kanato_mahjong', 'sched_20270110_1300_mana_mahjong', 'sched_20270110_1300_isumi_mahjong', 'sched_20270110_1300_yuno_mahjong']) {
  ok(!!sById(id), '일정 존재 ' + id);
}
ok(fac2rsSoloMember(sById('sched_20270109_1300_facs_mahjong'))?.key === 'robuste', '01/09 H조 팍투르즈 = 로뷔스트(파랑) 단독');
ok(fac2rsSoloMember(sById('sched_20270109_1300_facs_lueur_mahjong'))?.key === 'lueur', '01/09 G조 팍투르즈 = 뤼에르(핑크) 단독');
ok(fac2rsSoloMember(sById('sched_20270106_2100_facs_jinjin_werewolf')) === null, '01/06 인랑 팍투르즈 = 둘 다 → FAC2RS');
ok(fac2rsMembersOfItem(sById('sched_20270106_2100_facs_jinjin_werewolf')).map(m => m.key).sort().join(',') === 'lueur,robuste', '01/06 인랑 뤼에르·로뷔스트 둘 다 뱃지');
ok(sById('sched_20270109_1300_facs_mahjong')?.ch === 'facs' && sById('sched_20270109_1300_taiga_mahjong')?.ch === 'taiga', '01/09 H조 타이가·팍투르즈 각자 채널');

if (fail.length) {
  console.error(`✗ fac2rs: ${fail.length} failed, ${pass} passed`);
  fail.forEach(f => console.error('  FAIL ' + f));
  process.exit(1);
}
console.log(`✓ fac2rs: ${pass} passed`);
