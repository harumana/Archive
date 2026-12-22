/**
 * 공용 예정 일정 수정 폼 도우미 테스트 — 링크(videoId 자동 추출)와 폼 검사.
 *
 * Run: npm test  (node scripts/test-schedule-edit.mjs)
 */
import {
  parseScheduleLink, scheduleFormPayload, scheduleLinkHint, scheduleLinkOf,
  SCHED_SUMMARY_MAX, SCHED_TITLE_MAX
} from '../src/core/schedule-edit.js';

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra ? ` — ${extra}` : ''));
}

/* ── 1. 링크 칸 초기값 ─────────────────────────────────────── */
ok(scheduleLinkOf({ videoId: 'lW-NJl2AYPQ', url: 'https://www.youtube.com/live/lW-NJl2AYPQ' }) === 'https://youtu.be/lW-NJl2AYPQ', '1-1 videoId 가 있으면 짧은 링크로');
ok(scheduleLinkOf({ url: 'https://www.youtube.com/watch?v=IZicbqra1Sc' }) === 'https://www.youtube.com/watch?v=IZicbqra1Sc', '1-2 url 만 있으면 그대로');
ok(scheduleLinkOf({ url: 'https://x.com/a/status/1' }) === 'https://x.com/a/status/1', '1-3 유튜브 아닌 url 도 그대로 보여 줌');
ok(scheduleLinkOf({}) === '' && scheduleLinkOf(null) === '', '1-4 링크 없으면 빈 칸');

/* ── 2. 링크 → videoId 자동 추출 ───────────────────────────── */
let r = parseScheduleLink('https://youtu.be/lW-NJl2AYPQ');
ok(r.videoId === 'lW-NJl2AYPQ' && r.url === 'https://youtu.be/lW-NJl2AYPQ', '2-1 youtu.be');
r = parseScheduleLink('https://www.youtube.com/watch?v=IZicbqra1Sc&t=30');
ok(r.videoId === 'IZicbqra1Sc', '2-2 watch?v=');
r = parseScheduleLink('https://www.youtube.com/live/lW-NJl2AYPQ?si=abc');
ok(r.videoId === 'lW-NJl2AYPQ', '2-3 live');
r = parseScheduleLink('https://youtube.com/shorts/abcdefghijk');
ok(r.videoId === 'abcdefghijk', '2-4 shorts');
r = parseScheduleLink('lW-NJl2AYPQ');
ok(r.videoId === 'lW-NJl2AYPQ' && r.url === 'https://youtu.be/lW-NJl2AYPQ', '2-5 11자리 ID만 넣으면 youtu.be 주소로');
r = parseScheduleLink('https://x.com/Lueur_Facteur/status/2133809456148574696');
ok(r.videoId === '' && r.url === 'https://x.com/Lueur_Facteur/status/2133809456148574696', '2-6 X 링크는 영상 ID 없이 url 만');
r = parseScheduleLink('   ');
ok(r.url === '' && r.videoId === '', '2-7 빈 칸');
r = parseScheduleLink('https://www.youtube.com/watch?v=short');
ok(r.videoId === '', '2-8 11자가 아닌 영상 ID 는 버림');

/* ── 3. 폼 검사 ────────────────────────────────────────────── */
const good = { date: '2026-12-23', time: '20:00', title: ' 제6회 밀리시라 스파6 챌린지 ', link: 'https://youtu.be/lW-NJl2AYPQ', summary: ' 12/23(수) 20:00 출연  ' };
let c = scheduleFormPayload(good);
ok(c.ok === true, '3-1 정상 폼');
if (c.ok) {
  ok(c.value.date === '2026-12-23' && c.value.time === '20:00', '3-2 날짜·시각');
  ok(c.value.title === '제6회 밀리시라 스파6 챌린지', '3-3 제목 앞뒤 공백 정리');
  ok(c.value.videoId === 'lW-NJl2AYPQ' && c.value.url === 'https://youtu.be/lW-NJl2AYPQ', '3-4 링크 → videoId');
  ok(c.value.summary === '12/23(수) 20:00 출연', '3-5 메모 정리');
}
c = scheduleFormPayload(Object.assign({}, good, { time: '미정' }));
ok(c.ok && c.value.time === '미정', '3-6 시각 "미정" 허용');
c = scheduleFormPayload(Object.assign({}, good, { time: '밤' }));
ok(c.ok && c.value.time === '밤', '3-7 시각 "밤" 허용');
c = scheduleFormPayload(Object.assign({}, good, { time: '' }));
ok(c.ok && c.value.time === '', '3-8 시각 빈 칸 허용');
c = scheduleFormPayload(Object.assign({}, good, { time: '25:00' }));
ok(!c.ok && c.error === 'invalid_time', '3-9 25:00 거절');
c = scheduleFormPayload(Object.assign({}, good, { date: '2026-02-31' }));
ok(!c.ok && c.error === 'invalid_date', '3-10 없는 날짜 거절');
c = scheduleFormPayload(Object.assign({}, good, { title: '   ' }));
ok(!c.ok && c.error === 'invalid_title', '3-11 제목 없음 거절');
c = scheduleFormPayload(Object.assign({}, good, { title: '가'.repeat(SCHED_TITLE_MAX + 1) }));
ok(!c.ok && c.error === 'invalid_title', '3-12 제목 120자 초과 거절');
c = scheduleFormPayload(Object.assign({}, good, { title: 'a < b' }));
ok(!c.ok && c.error === 'invalid_title', '3-13 제목 < > 거절');
c = scheduleFormPayload(Object.assign({}, good, { link: 'javascript:alert(1)' }));
ok(!c.ok && c.error === 'invalid_link', '3-14 javascript: 링크 거절');
c = scheduleFormPayload(Object.assign({}, good, { link: '' }));
ok(c.ok && c.value.videoId === '' && c.value.url === '', '3-15 링크 비우기');
c = scheduleFormPayload(Object.assign({}, good, { summary: '메'.repeat(SCHED_SUMMARY_MAX + 1) }));
ok(!c.ok && c.error === 'invalid_summary', '3-16 메모 1000자 초과 거절');
c = scheduleFormPayload(Object.assign({}, good, { summary: 'a > b' }));
ok(!c.ok && c.error === 'invalid_summary', '3-17 메모 < > 거절');
c = scheduleFormPayload(Object.assign({}, good, { summary: '' }));
ok(c.ok && c.value.summary === '', '3-18 메모 비우기');

/* ── 4. 링크 안내문 ────────────────────────────────────────── */
ok(scheduleLinkHint('').includes('유튜브 링크를 넣으면'), '4-1 빈 칸 안내');
ok(scheduleLinkHint('https://youtu.be/lW-NJl2AYPQ').includes('lW-NJl2AYPQ'), '4-2 영상 ID 표시');
ok(scheduleLinkHint('https://x.com/a/status/1').includes('유튜브 링크가 아니'), '4-3 유튜브 아닌 링크 안내');
ok(scheduleLinkHint('not a link').includes('youtu.be'), '4-4 잘못된 링크 안내');

if (fail.length) {
  console.error(`✗ schedule edit: ${fail.length} failed, ${pass} passed`);
  fail.forEach(f => console.error('  FAIL ' + f));
  process.exit(1);
}
console.log(`✓ schedule edit: ${pass} passed`);
