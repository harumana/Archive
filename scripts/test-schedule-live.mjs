/**
 * Schedule-linked LIVE entries (live strip `● 레오` pill for a guest slot on an
 * external channel, and a recording that stays up for its length).
 *
 * Run: npm test  (node scripts/test-schedule-live.mjs)
 *
 * Pure rules: a schedule links a YouTube video → slot must be mine (ch or one of
 * targets switched on), today/yesterday (KST), and the linked video's start must
 * match the slot (not an earlier reference video). Live while actually live or
 * within `start <= now <= start + durationSec`; falls back to 60 minutes only
 * when no duration is known; a known duration is a hard end.
 */
import {
  KST_OFFSET_MS,
  SCHEDULE_FALLBACK_SEC,
  SCHEDULE_MATCH_SLACK_MS,
  kstDateOf,
  scheduleInDateWindow,
  scheduleIsMine,
  scheduleLiveInfo,
  scheduleMatchesVideo,
  scheduleStartMs,
  scheduleVideoId,
  youtubeVideoId,
} from '../src/core/schedule-live.js';

let pass = 0;
const fail = [];

function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra ? ' — ' + extra : ''));
}

/* KST epoch helper: 2026-12-20 22:30:00 +09:00 */
const kst = (y, mo, d, h, mi, s = 0) => Date.UTC(y, mo - 1, d, h, mi, s) - KST_OFFSET_MS;

const REO_SCHED = {
  id: 'sched_20261220_2230_reo_mc1242',
  ch: 'yt_UCcYrL_GQe8X8K2ARhw_Syww',
  targets: ['reo', 'yt_UCcYrL_GQe8X8K2ARhw_Syww'],
  date: '2026-12-20',
  time: '22:30',
  title: 'ミューコミVR 게스트 출연 (스메라기 레오 · 시로세 이스미)',
  url: 'https://www.youtube.com/watch?v=VMwvWlmcRKY',
  videoId: 'VMwvWlmcRKY',
  durationSec: 7590,
  isLive: true,
};
const REO_ON = id => id === 'yt_UCcYrL_GQe8X8K2ARhw_Syww' || id === 'mana';

/* ── YouTube URL / 영상 ID 추출 ─────────────────────────────── */
ok(youtubeVideoId('https://www.youtube.com/watch?v=VMwvWlmcRKY') === 'VMwvWlmcRKY', 'watch?v=');
ok(youtubeVideoId('https://www.youtube.com/live/VMwvWlmcRKY?si=abc') === 'VMwvWlmcRKY', '/live/');
ok(youtubeVideoId('https://youtu.be/VMwvWlmcRKY') === 'VMwvWlmcRKY', 'youtu.be');
ok(youtubeVideoId('https://www.youtube.com/shorts/VMwvWlmcRKY') === 'VMwvWlmcRKY', '/shorts/');
ok(youtubeVideoId('https://www.youtube.com/embed/VMwvWlmcRKY') === 'VMwvWlmcRKY', '/embed/');
ok(youtubeVideoId('VMwvWlmcRKY') === 'VMwvWlmcRKY', 'bare id');
ok(youtubeVideoId('https://x.com/sumeragi_0o/status/2134589970002457005') === '', 'X post is not a video');
ok(youtubeVideoId('https://www.youtube.com/watch?v=short') === '', 'wrong length');
ok(youtubeVideoId('') === '' && youtubeVideoId(null) === '', 'empty');

ok(scheduleVideoId(REO_SCHED) === 'VMwvWlmcRKY', 'videoId field');
ok(scheduleVideoId({ url: 'https://www.youtube.com/watch?v=lAwzNYq4T9w' }) === 'lAwzNYq4T9w', 'YouTube url');
ok(scheduleVideoId({ url: 'https://x.com/a/status/1', videoUrl: 'https://youtu.be/VMwvWlmcRKY' }) === 'VMwvWlmcRKY', 'videoUrl beside X source');
ok(scheduleVideoId({ url: 'https://x.com/a/status/1' }) === '', 'X-only url → no video');

/* ── 시각·날짜 ─────────────────────────────────────────────── */
ok(scheduleStartMs(REO_SCHED) === kst(2026, 12, 20, 22, 30), '22:30 KST start');
ok(scheduleStartMs({ date: '2026-12-20', time: '미정' }) === null, '미정 → no start');
ok(scheduleStartMs({ date: '2026-12-20' }) === null, 'no time → no start');
ok(scheduleStartMs({ date: 'bad', time: '22:30' }) === null, 'bad date → no start');
ok(kstDateOf(kst(2026, 12, 20, 23, 59)) === '2026-12-20', 'KST date before midnight');
ok(kstDateOf(kst(2026, 12, 21, 0, 1)) === '2026-12-21', 'KST date after midnight');

const T_LIVE = kst(2026, 12, 20, 22, 54);
ok(scheduleInDateWindow(REO_SCHED, T_LIVE) === true, 'today is in window');
ok(scheduleInDateWindow(REO_SCHED, kst(2026, 12, 21, 0, 10)) === true, 'yesterday (past midnight) still in window');
ok(scheduleInDateWindow(REO_SCHED, kst(2026, 12, 22, 0, 10)) === false, 'two days later is out');
ok(scheduleInDateWindow(REO_SCHED, kst(2026, 12, 19, 23, 50)) === false, 'before the date is out');

/* ── 내 채널 여부 ─────────────────────────────────────────── */
ok(scheduleIsMine(REO_SCHED, REO_ON) === true, 'targets: custom reo channel on');
ok(scheduleIsMine(REO_SCHED, id => id === 'reo') === true, 'ch/targets: built-in reo on (지은 프리셋)');
ok(scheduleIsMine(REO_SCHED, id => id === 'mana') === false, 'not switched on → not mine');
ok(scheduleIsMine(REO_SCHED, null) === false, 'no predicate → not mine');
ok(scheduleIsMine({ ch: 'kanae' }, id => id === 'kanae') === true, 'ch alone');

/* ── 링크된 영상이 그 일정 슬롯의 것인가 ─────────────────────── */
ok(scheduleMatchesVideo(REO_SCHED, kst(2026, 12, 20, 22, 31, 13)) === true, 'actual start 22:31 matches 22:30 slot');
ok(scheduleMatchesVideo(REO_SCHED, kst(2026, 12, 19, 20, 52)) === false, 'previous day reference video rejected');
ok(scheduleMatchesVideo(REO_SCHED, kst(2026, 12, 20, 7, 0)) === false, 'same-day morning video (15h off) rejected');
const MANA_UNDATED = { date: '2026-12-21', time: '미정', url: 'https://www.youtube.com/watch?v=smp72NYFX4c' };
ok(scheduleMatchesVideo(MANA_UNDATED, kst(2026, 12, 20, 7, 1, 45)) === false, '미정 slot: other day rejected');
ok(scheduleMatchesVideo(MANA_UNDATED, kst(2026, 12, 21, 0, 5)) === true, '미정 slot: same day ok');
ok(SCHEDULE_MATCH_SLACK_MS === 6 * 3600 * 1000, 'slack is 6h');

/* ── 실시간 판정 ─────────────────────────────────────────── */
const remoteLive = {
  id: 'VMwvWlmcRKY', status: 'live', liveStatus: 'live',
  actualStartTime: '2026-12-20T13:31:13Z', scheduledStartTime: '2026-12-20T13:30:00Z',
  durationSec: 0, title: 'にじさんじ 所属「#すぷれあ」から皇れおさん 城瀬いすみさん 登場!【#ミューコミVR】',
};
const remoteEnded = Object.assign({}, remoteLive, {
  status: 'past', liveStatus: 'none', actualEndTime: '2026-12-20T15:37:00Z', durationSec: 7590,
});

let info = scheduleLiveInfo(REO_SCHED, remoteLive, T_LIVE, REO_ON);
ok(info && info.active === true, 'live at 22:54 → active');
ok(info.videoId === 'VMwvWlmcRKY' && info.live === true, 'video id and live flag');
ok(info.durationSec === 7590 && info.durationKnown === true, 'schedule durationSec used while live');
ok(info.endMs === kst(2026, 12, 20, 22, 30) + 7590 * 1000, 'end = start + durationSec');
ok(info.title.includes('ミューコミVR'), 'remote title preferred');

const remoteUpcoming = Object.assign({}, remoteLive, { status: 'upcoming', liveStatus: 'upcoming', actualStartTime: '', scheduledStartTime: '2026-12-20T13:30:00Z' });
ok(scheduleLiveInfo(REO_SCHED, remoteUpcoming, kst(2026, 12, 20, 22, 0), REO_ON).active === false, 'before start, upcoming → hidden');
ok(scheduleLiveInfo(REO_SCHED, remoteLive, kst(2026, 12, 20, 22, 20), REO_ON).active === true, 'actually live 10 min early → shown');

const endAt = info.endMs;
ok(scheduleLiveInfo(REO_SCHED, remoteLive, endAt - 1000, REO_ON).active === true, '1s before end → still shown');
ok(scheduleLiveInfo(REO_SCHED, remoteLive, endAt + 1000, REO_ON).active === false, 'after start+durationSec → drops even with stale live status');
const afterEnd = kst(2026, 12, 21, 0, 40);
ok(scheduleLiveInfo(REO_SCHED, remoteEnded, afterEnd, REO_ON).active === false, 'after end (yesterday date still in window) → hidden');

/* durationSec 없음 → 60분 fallback, 실제 생방이면 계속 표시 */
const NO_DUR = Object.assign({}, REO_SCHED, { durationSec: undefined, isLive: undefined });
const short = scheduleLiveInfo(NO_DUR, remoteLive, kst(2026, 12, 20, 22, 54), REO_ON);
ok(short.durationKnown === false && short.durationSec === SCHEDULE_FALLBACK_SEC, 'fallback 60 minutes');
ok(scheduleLiveInfo(NO_DUR, null, kst(2026, 12, 20, 23, 29), REO_ON).active === true, 'fallback window (59m) → shown');
ok(scheduleLiveInfo(NO_DUR, null, kst(2026, 12, 20, 23, 31), REO_ON).active === false, 'fallback window (61m) with no status → hidden');
ok(scheduleLiveInfo(NO_DUR, remoteLive, kst(2026, 12, 20, 23, 50), REO_ON).active === true, 'long actual live past 60m → still shown');
ok(scheduleLiveInfo(NO_DUR, remoteLive, kst(2026, 12, 21, 0, 30), REO_ON).active === true, 'actual live over 2h → shown');

/* 시간 미정 일정 — 실제 생방 / 수집된 isLive 힌트로만 */
const KANAE_UNDATED = {
  id: 'sched_20261220_kanae_stream', ch: 'kanae', targets: ['kanae'], date: '2026-12-20', time: '미정',
  title: 'VCRSTORY 접속', url: 'https://www.youtube.com/watch?v=lAwzNYq4T9w',
};
const kanaeNoStatus = scheduleLiveInfo(KANAE_UNDATED, null, T_LIVE, id => id === 'kanae');
ok(!kanaeNoStatus || kanaeNoStatus.active === false, '미정, no status and no hint → hidden');
ok(scheduleLiveInfo(KANAE_UNDATED, { status: 'past', start: '2026-12-19T11:52:23Z', durationSec: 22140 }, T_LIVE, id => id === 'kanae') === null, '미정 slot: yesterday reference video rejected');
ok(scheduleLiveInfo(KANAE_UNDATED, { status: 'live', actualStartTime: '2026-12-20T13:00:00Z', durationSec: 0 }, T_LIVE, id => id === 'kanae').active === true, '미정 + same-day live → active');
ok(scheduleLiveInfo(KANAE_UNDATED, { status: 'past', start: '2026-12-20T12:00:00Z', durationSec: 4000 }, T_LIVE, id => id === 'kanae').active === false, '미정 + ended same-day video past its length → hidden');
const HINT = Object.assign({}, KANAE_UNDATED, { isLive: true });
ok(scheduleLiveInfo(HINT, null, T_LIVE, id => id === 'kanae').active === true, '미정 + isLive hint (no remote) → active');

/* 링크 영상이 슬롯과 다른 날(참고용 이전 방송)이면 소식 없음 */
const REO_REF = Object.assign({}, REO_SCHED, { url: 'https://www.youtube.com/watch?v=iqh0_9-mOdc', videoId: undefined });
ok(scheduleLiveInfo(REO_REF, { status: 'past', start: '2026-12-19T07:01:34Z', durationSec: 7661 }, T_LIVE, REO_ON) === null, 'wrong-day linked video → null');

/* 꺼 둔 채널 / 날짜 밖 */
ok(scheduleLiveInfo(REO_SCHED, remoteLive, T_LIVE, id => id === 'mana') === null, 'channel off → null');
ok(scheduleLiveInfo(REO_SCHED, remoteLive, kst(2026, 12, 22, 22, 40), REO_ON) === null, 'date out of window → null');
ok(scheduleLiveInfo({ date: '2026-12-20', time: '22:30', ch: 'reo', targets: ['reo'] }, null, T_LIVE, id => id === 'reo') === null, 'no video URL → null');

if (fail.length) {
  console.error(`✗ ${fail.length} failed, ${pass} passed`);
  fail.forEach(f => console.error('  FAIL ' + f));
  process.exit(1);
}
console.log(`✓ schedule live: ${pass} passed`);
