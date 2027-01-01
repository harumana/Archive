/**
 * Live Now 보강 — Holodex `/holodex/live` 에 빠진 내 채널(data/channels/*.json)의
 * 대기실·생방 후보를 Live Now(Favorites)에 합치는 규칙 테스트.
 *
 * 재현: 2027-01-01 19:55 KST `Live Now` Favorites 에 `skiphix` 20:00 대기실
 * (`hdOKrnnFg84`)이 없었다 — 채널 JSON·달력에는 있는데 Holodex 응답에 없었음.
 *
 * Run: npm test  (node scripts/test-live-supplement.mjs)
 */
import fs from 'node:fs';

/* ── 단위: 순수 모듈 ─────────────────────────────────────────────── */
import {
  SUPPLEMENT_AHEAD_MS,
  SUPPLEMENT_START_SLACK_MS,
  isSupplementShortOrClip,
  supplementCandidates,
  supplementLiveItems,
  supplementStartMs,
} from '../src/core/live-supplement.js';

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra ? ' — ' + extra : ''));
}

const KST = 9 * 3600 * 1000;
const kst = (y, mo, d, h, mi, s = 0) => Date.UTC(y, mo - 1, d, h, mi, s) - KST;
const NOW = kst(2027, 1, 1, 19, 55);
const SKIPHIX_YT = 'UCYdhSFt8rz4K8K4tXs8b-7g';
const SKIPHIX_CH = { id: 'skiphix', ytId: SKIPHIX_YT, aliases: ['skiphix'], branch: 'JP', photo: '' };
const MANA_CH = { id: 'mana', ytId: 'UCqXxS-9x9Ha_UiH6hG4kh5Q', aliases: ['mana'], branch: 'JP', photo: '' };
const CHANNELS = [SKIPHIX_CH, MANA_CH];

/* 실제 skiphix 채널 JSON 항목 그대로 — 2027-01-01 20:00 대기실 */
const SKIPHIX_ITEM = {
  id: 'hdOKrnnFg84', ch: 'skiphix', date: '2027-01-01', time: '20:00',
  pub: '2026-12-31T18:18:44+09:00',
  title: '【あけおめ】2027年餅つき初め＆オリジナル味付けのお餅を作ろう【 #SKIPHIX 】',
  duration: '', status: 'raw', src: 'rss', ytType: 'video'
};
const UPCOMING_REMOTE = {
  id: 'hdOKrnnFg84', title: SKIPHIX_ITEM.title, status: 'upcoming', liveStatus: 'upcoming',
  scheduledStartTime: '2027-01-01T11:00:00Z', actualStartTime: '', actualEndTime: '',
  durationSec: 0, start: '2027-01-01T11:00:00Z'
};
const LIVE_REMOTE = Object.assign({}, UPCOMING_REMOTE, {
  status: 'live', liveStatus: 'live', isLive: true,
  actualStartTime: '2027-01-01T11:00:07Z', start: '2027-01-01T11:00:07Z'
});
const PAST_REMOTE = Object.assign({}, UPCOMING_REMOTE, {
  status: 'past', liveStatus: 'none', isLive: false,
  actualStartTime: '2027-01-01T03:00:00Z', actualEndTime: '2027-01-01T04:30:00Z',
  scheduledStartTime: '2027-01-01T03:00:00Z', durationSec: 5400
});

/* 시작 시각 계산 */
ok(supplementStartMs(SKIPHIX_ITEM) === kst(2027, 1, 1, 20, 0), '시작 시각 20:00 KST');
ok(supplementStartMs({ date: '2027-01-01', time: '' }) === null, '시각 없음 → null');
ok(supplementStartMs({ date: '', time: '20:00' }) === null, '날짜 없음 → null');

/* 쇼츠·클립 판별 */
ok(isSupplementShortOrClip({ ytType: 'short', title: '보통 제목' }) === true, 'ytType short → 쇼츠');
ok(isSupplementShortOrClip({ isShort: true, title: '보통 제목' }) === true, 'isShort → 쇼츠');
ok(isSupplementShortOrClip({ title: '내 방송 #Shorts' }) === true, '#shorts 제목 → 쇼츠');
ok(isSupplementShortOrClip({ title: '【切り抜き】어떤 방송' }) === true, '切り抜き → 클립');
ok(isSupplementShortOrClip({ ytType: 'video', title: '【あけおめ】餅つき' }) === false, '일반 방송은 아님');

/* 후보 추리기 */
const cands = supplementCandidates([SKIPHIX_ITEM], { channels: CHANNELS, nowMs: NOW, skipIds: [] });
ok(cands.length === 1 && cands[0].item.id === 'hdOKrnnFg84' && cands[0].ch.id === 'skiphix', '1-1 skiphix 대기실이 후보로 추려짐');
ok(cands[0] && cands[0].startMs === kst(2027, 1, 1, 20, 0), '1-2 후보 시작 시각 유지');

/* Map(S.items) 입력도 받는다 */
const asMap = new Map([[SKIPHIX_ITEM.id, SKIPHIX_ITEM]]);
ok(supplementCandidates(asMap, { channels: CHANNELS, nowMs: NOW, skipIds: [] }).length === 1, '1-3 S.items Map 입력');

/* 중복 ID — Holodex·일정 병합에 이미 있으면 뺀다 */
ok(supplementCandidates([SKIPHIX_ITEM], { channels: CHANNELS, nowMs: NOW, skipIds: ['hdOKrnnFg84'] }).length === 0, '2-1 Holodex·일정에 같은 id → 제외');
ok(supplementCandidates([SKIPHIX_ITEM], { channels: CHANNELS, nowMs: NOW, skipIds: new Set(['hdOKrnnFg84']) }).length === 0, '2-2 Set skipIds 도 제외');
ok(supplementCandidates([SKIPHIX_ITEM], { channels: CHANNELS, nowMs: NOW, skipIds: ['otherVid001'] }).length === 1, '2-3 다른 id 만 있으면 유지');

/* 내 채널이 아니면 제외 */
ok(supplementCandidates([Object.assign({}, SKIPHIX_ITEM, { id: 'isumiVid001', ch: 'isumi' })], { channels: CHANNELS, nowMs: NOW }).length === 0, '3-1 내 줄에 없는 채널 → 제외');
ok(supplementCandidates([SKIPHIX_ITEM], { channels: [], nowMs: NOW }).length === 0, '3-2 채널 목록이 비면 제외');
/* 커스텀 미러(yt_…)가 카탈로그 id 별칭을 가진 경우 */
const MIRROR = [{ id: 'yt_' + SKIPHIX_YT, ytId: SKIPHIX_YT, aliases: ['yt_' + SKIPHIX_YT, 'skiphix'] }];
const mc = supplementCandidates([SKIPHIX_ITEM], { channels: MIRROR, nowMs: NOW });
ok(mc.length === 1 && mc[0].ch.id === 'yt_' + SKIPHIX_YT, '3-3 커스텀 미러가 카탈로그 id 항목을 받음');

/* 쇼츠·클립·외부 생방·완료 영상 제외 */
const shortItem = Object.assign({}, SKIPHIX_ITEM, { id: 'shortVid001', ytType: 'short', isShort: true });
const clipItem = Object.assign({}, SKIPHIX_ITEM, { id: 'clipVid0001', title: '【切り抜き】테스트' });
const durItem = Object.assign({}, SKIPHIX_ITEM, { id: 'doneVid0001', duration: '1:02:03' });
const extItem = Object.assign({}, SKIPHIX_ITEM, { id: 'tc_844387098', isLive: true });
ok(supplementCandidates([shortItem], { channels: CHANNELS, nowMs: NOW }).length === 0, '4-1 쇼츠 제외');
ok(supplementCandidates([clipItem], { channels: CHANNELS, nowMs: NOW }).length === 0, '4-2 클립 제외');
ok(supplementCandidates([durItem], { channels: CHANNELS, nowMs: NOW }).length === 0, '4-3 duration 확정(완료) 영상 제외');
ok(supplementCandidates([extItem], { channels: CHANNELS, nowMs: NOW }).length === 0, '4-4 외부 생방(isLive) 제외');

/* 시각 창 — 과거·먼 미래 제외 */
const oldItem = Object.assign({}, SKIPHIX_ITEM, { id: 'oldVid00001', date: '2026-12-30', time: '20:00' });
const farItem = Object.assign({}, SKIPHIX_ITEM, { id: 'farVid00001', date: '2027-07-07', time: '21:00' });
const laterItem = Object.assign({}, SKIPHIX_ITEM, { id: 'laterVid001', date: '2027-01-02', time: '20:01' });
const edgeItem = Object.assign({}, SKIPHIX_ITEM, { id: 'edgeVid0001', date: '2027-01-02', time: '19:54' });
ok(supplementCandidates([oldItem], { channels: CHANNELS, nowMs: NOW }).length === 0, '5-1 이틀 전 항목 제외');
ok(supplementCandidates([farItem], { channels: CHANNELS, nowMs: NOW }).length === 0, '5-2 24시간보다 먼 예정표 제외');
ok(supplementCandidates([laterItem], { channels: CHANNELS, nowMs: NOW }).length === 0, '5-3 24시간 + 1분 뒤 제외');
ok(supplementCandidates([edgeItem], { channels: CHANNELS, nowMs: NOW }).length === 1, '5-4 24시간 안(19:54)은 포함');

/* 시각 없는 항목은 오늘·어제만 후보 */
const noTimeToday = Object.assign({}, SKIPHIX_ITEM, { id: 'noTimeVid01', time: '' });
const noTimeOld = Object.assign({}, SKIPHIX_ITEM, { id: 'noTimeOld01', date: '2026-12-30', time: '' });
ok(supplementCandidates([noTimeToday], { channels: CHANNELS, nowMs: NOW }).length === 1, '6-1 오늘 시각 없음 → 후보(원격 확인용)');
ok(supplementCandidates([noTimeOld], { channels: CHANNELS, nowMs: NOW }).length === 0, '6-2 어제 이전 시각 없음 → 제외');

/* ── 최종 아이템 — 원격 상태 반영 ─────────────────────────────── */
const resUp = supplementLiveItems(cands, { hdOKrnnFg84: UPCOMING_REMOTE }, NOW);
ok(resUp.live.length === 0 && resUp.upcoming.length === 1, '7-1 원격 upcoming → 예정 1건');
const up0 = resUp.upcoming[0];
ok(up0 && up0.id === 'hdOKrnnFg84' && up0.status === 'upcoming', '7-2 예정 아이템 id·status');
ok(up0 && up0.chId === SKIPHIX_YT, '7-3 chId 는 내 채널 유튜브 ID(내 줄 판정·이름 표시용)', up0 && up0.chId);
ok(up0 && up0.start === '2027-01-01T11:00:00.000Z', '7-4 scheduledStartTime 반영', up0 && up0.start);
ok(up0 && up0.title === SKIPHIX_ITEM.title, '7-5 제목 유지');

const resLive = supplementLiveItems(cands, { hdOKrnnFg84: LIVE_REMOTE }, NOW);
ok(resLive.live.length === 1 && resLive.upcoming.length === 0, '8-1 원격 live → 생방 1건');
ok(resLive.live[0] && resLive.live[0].status === 'live' && resLive.live[0].actual === '2027-01-01T11:00:07.000Z', '8-2 actualStartTime 반영');
ok(supplementLiveItems(cands, { hdOKrnnFg84: Object.assign({}, LIVE_REMOTE, { liveViewers: 1234 }) }, NOW).live[0].views === 1234, '8-3 liveViewers 가 있으면 views 에 반영');

const resPast = supplementLiveItems(cands, { hdOKrnnFg84: PAST_REMOTE }, NOW);
ok(resPast.live.length === 0 && resPast.upcoming.length === 0, '9-1 원격 past → 유령 LIVE 없이 제외');
const liveEnded = Object.assign({}, LIVE_REMOTE, { actualEndTime: '2027-01-01T10:50:00Z' });
ok(supplementLiveItems(cands, { hdOKrnnFg84: liveEnded }, NOW).live.length === 0, '9-2 status live 라도 actualEndTime 이 지났으면 제외');

/* 원격이 upcoming 이어도 예정 시각이 창 밖이면 제외 */
const farUpcoming = Object.assign({}, UPCOMING_REMOTE, { scheduledStartTime: '2027-01-03T11:00:00Z' });
ok(supplementLiveItems(cands, { hdOKrnnFg84: farUpcoming }, NOW).upcoming.length === 0, '9-3 원격 upcoming 이라도 24시간 밖 → 제외');

/* duration 확정 항목이라도 원격이 live/upcoming 이면 예외로 유지 */
const durCand = [{ item: durItem, ch: SKIPHIX_CH, startMs: kst(2027, 1, 1, 20, 0) }];
ok(supplementLiveItems(durCand, { doneVid0001: Object.assign({}, LIVE_REMOTE, { id: 'doneVid0001' }) }, NOW).live.length === 1, '10-1 duration 있어도 원격 live 면 예외 유지');
ok(supplementLiveItems(durCand, { doneVid0001: Object.assign({}, PAST_REMOTE, { id: 'doneVid0001' }) }, NOW).live.length === 0, '10-2 duration 있고 원격 past 면 제외');
ok(supplementLiveItems(durCand, {}, NOW).upcoming.length === 0, '10-3 duration 항목은 워커 실패 fallback 에서도 제외');

/* 워커 실패 fallback — 미래 예정만 upcoming, 이미 시작한 항목·시각 없음은 제외 */
const fbUp = supplementLiveItems(cands, {}, NOW);
ok(fbUp.live.length === 0 && fbUp.upcoming.length === 1 && fbUp.upcoming[0].start === '2027-01-01T11:00:00.000Z', '11-1 워커 실패: 미래 시작 항목은 예정으로 표시');
const startedCand = [{ item: Object.assign({}, SKIPHIX_ITEM, { time: '18:00' }), ch: SKIPHIX_CH, startMs: kst(2027, 1, 1, 18, 0) }];
ok(supplementLiveItems(startedCand, {}, NOW).live.length === 0 && supplementLiveItems(startedCand, {}, NOW).upcoming.length === 0, '11-2 워커 실패: 이미 시작한 항목은 유령 LIVE 로 올리지 않음');
const soonCand = [{ item: Object.assign({}, SKIPHIX_ITEM, { time: '19:50' }), ch: SKIPHIX_CH, startMs: kst(2027, 1, 1, 19, 50) }];
ok(supplementLiveItems(soonCand, {}, NOW).upcoming.length === 1, '11-3 시작 10분 안(-10분 여유)은 예정으로 허용');
const noTimeCand = [{ item: noTimeToday, ch: SKIPHIX_CH, startMs: null }];
ok(supplementLiveItems(noTimeCand, {}, NOW).upcoming.length === 0, '11-4 시각 없는 항목은 워커 실패 fallback 에서 제외');
ok(supplementLiveItems(noTimeCand, { noTimeVid01: Object.assign({}, LIVE_REMOTE, { id: 'noTimeVid01' }) }, NOW).live.length === 1, '11-5 시각 없어도 원격 live 면 생방');
ok(SUPPLEMENT_AHEAD_MS === 24 * 3600 * 1000 && SUPPLEMENT_START_SLACK_MS === 10 * 60 * 1000, '11-6 창 상수(24시간·10분)');

/* 같은 id 두 번 들어와도 한 번만 */
const twice = supplementLiveItems([cands[0], cands[0]], { hdOKrnnFg84: UPCOMING_REMOTE }, NOW);
ok(twice.upcoming.length === 1, '12-1 같은 id 중복 제거');

/* ══════ 통합: 실제 라이브 기능·실데이터(skiphix) ══════════════════ */

const stubEl = (id) => ({
  id: id || '', value: '', textContent: '', innerHTML: '', hidden: false, style: {}, dataset: {},
  get childElementCount() { return 0; },
  classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
  setAttribute() {}, getAttribute() { return null; }, appendChild() {},
  addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; },
  remove() {}, focus() {}, click() {}
});
const els = new Map();
const docEvents = [];
globalThis.document = {
  getElementById: id => {
    if (!els.has(id)) els.set(id, stubEl(id));
    return els.get(id);
  },
  querySelector: () => null, querySelectorAll: () => [],
  addEventListener() {}, createElement: () => stubEl(),
  dispatchEvent: ev => { docEvents.push(ev); return true; },
  body: stubEl(), documentElement: stubEl(), head: stubEl()
};
globalThis.CustomEvent = class CustomEvent {
  constructor(type, opts) { this.type = type; this.detail = opts && opts.detail; }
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
Object.defineProperty(globalThis, 'navigator', {
  value: { mediaSession: null, wakeLock: null, userAgent: 'node-test' }, configurable: true
});

const livePayload = { live: [], upcoming: [] };
const videoPayload = { videos: [] };
let videoFail = false;
let lastVideoIds = '';
globalThis.fetch = url => {
  const u = String(url);
  if (u.includes('/holodex/live')) {
    return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true, live: livePayload.live, upcoming: livePayload.upcoming }) });
  }
  if (u.includes('/video?')) {
    lastVideoIds = decodeURIComponent((u.match(/ids=([^&]*)/) || [])[1] || '');
    if (videoFail) return Promise.resolve({ ok: false, status: 503, json: () => Promise.resolve(null) });
    return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true, videos: videoPayload.videos }) });
  }
  return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
};

const DATA_DIR = new URL('../data/', import.meta.url);
const readData = rel => JSON.parse(fs.readFileSync(new URL(rel, DATA_DIR), 'utf8'));
const channelsDoc = readData('channels.json');
const skiphixDoc = readData('channels/skiphix.json');
const REAL_SKIPHIX = skiphixDoc.items.find(it => it.id === 'hdOKrnnFg84');

const { S } = await import('../src/core/store.js');
const { setCatalogLivers } = await import('../src/services/channels.js');
const { registerItems } = await import('../src/services/api.js');
setCatalogLivers(channelsDoc.channels);

let caseNo = 0;
async function freshLive() {
  caseNo++;
  return import(`../src/features/live.js?supp=${caseNo}`);
}

function p2(n) { return String(n).padStart(2, '0'); }
function kstDT(ms) {
  const k = new Date(ms + KST);
  return {
    date: `${k.getUTCFullYear()}-${p2(k.getUTCMonth() + 1)}-${p2(k.getUTCDate())}`,
    time: `${p2(k.getUTCHours())}:${p2(k.getUTCMinutes())}:${p2(k.getUTCSeconds())}`
  };
}
function kstHM(ms) {
  const k = new Date(ms + KST);
  return `${p2(k.getUTCHours())}:${p2(k.getUTCMinutes())}`;
}

function resetState(items) {
  S.items.clear();
  S.schedules = [];
  S.tab = 'cal';
  S.subsBooted = false;
  S.fav = ['skiphix', 'mana'];
  S.chMap = {
    skiphix: { id: 'skiphix', name: '스키픽스', ytChannelId: SKIPHIX_YT },
    mana: { id: 'mana', name: '히바치 마나', ytChannelId: 'UCqXxS-9x9Ha_UiH6hG4kh5Q' }
  };
  S.channels = Object.values(S.chMap);
  S.loadedCh.clear();
  S.loadedCh.add('skiphix');
  S.loadedCh.add('mana');
  registerItems(items);
  docEvents.length = 0;
  const strip = document.getElementById('liveStrip');
  strip.innerHTML = '';
  strip.dataset.sig = '';
  document.getElementById('sheetBody').innerHTML = '';
}

const tick = (ms = 30) => new Promise(r => setTimeout(r, ms));

/* ── 13. 실제 skiphix 데이터 모양 ─────────────────────────────── */
ok(!!REAL_SKIPHIX && REAL_SKIPHIX.date === '2027-01-01' && REAL_SKIPHIX.time === '20:00' && REAL_SKIPHIX.duration === '' && REAL_SKIPHIX.ch === 'skiphix',
  '13-1 data/channels/skiphix.json 에 hdOKrnnFg84 (2027-01-01 20:00, duration "")', REAL_SKIPHIX && JSON.stringify({ d: REAL_SKIPHIX.date, t: REAL_SKIPHIX.time, dur: REAL_SKIPHIX.duration }));

/* ── 14. Holodex 생방에 빠졌지만 워커 /video 가 live → LIVE 바·Favorites 에 뜬다 ── */
{
  const now = Date.now();
  const startMs = now - 5 * 60 * 1000;
  const dt = kstDT(startMs);
  const item = Object.assign({}, REAL_SKIPHIX, { date: dt.date, time: dt.time.slice(0, 5) });
  const manaId = 'manaLive001';
  livePayload.live = [{
    id: manaId, chId: 'UCqXxS-9x9Ha_UiH6hG4kh5Q', chName: '緋八マナ', title: '마나 생방 테스트',
    status: 'live', type: 'stream', org: 'Nijisanji', views: 500, start: new Date(now - 30 * 60000).toISOString(),
    actual: new Date(now - 30 * 60000).toISOString(), branch: 'JP', photo: ''
  }];
  livePayload.upcoming = [];
  videoPayload.videos = [{
    id: 'hdOKrnnFg84', title: item.title, status: 'live', liveStatus: 'live', isLive: true,
    start: new Date(startMs + 7000).toISOString(), scheduledStartTime: new Date(startMs).toISOString(),
    actualStartTime: new Date(startMs + 7000).toISOString(), actualEndTime: '', durationSec: 0
  }];
  videoFail = false;
  resetState([item]);
  const { renderLiveStrip } = await freshLive();
  const strip = document.getElementById('liveStrip');
  renderLiveStrip();
  await tick();
  const html = strip.innerHTML;
  ok(html.includes('data-lv="hdOKrnnFg84"') && html.includes('ls-pill is-live'), '14-1 Holodex 에 없어도 LIVE 바에 skiphix 생방 알약', html.slice(0, 300));
  ok(html.includes('<i class="ls-dot"></i>스키픽스'), '14-2 알약 라벨은 스키픽스', html.slice(0, 500));
  ok(html.includes(`data-lv="${manaId}"`), '14-3 Holodex 생방(마나)은 그대로');
  ok(lastVideoIds.split(',').includes('hdOKrnnFg84'), '14-4 워커 /video 배치 요청에 후보 id 포함', lastVideoIds);
  const rail = docEvents.filter(e => e && e.type === 'archive:live').slice(-1)[0];
  ok(!!rail && Array.isArray(rail.detail) && rail.detail.includes('skiphix'), '14-5 왼쪽 레일 빨간 점에 skiphix', rail && JSON.stringify(rail.detail));
  /* Live Now 시트 Favorites 에도 합쳐진다 */
  document.getElementById('liveAllBtn').onclick();
  const sheet = document.getElementById('sheetBody').innerHTML;
  ok(sheet.includes('hdOKrnnFg84') && sheet.includes('스키픽스'), '14-6 Live Now 시트에 skiphix 카드', sheet.slice(0, 300));
  ok((sheet.match(/data-lv="hdOKrnnFg84"/g) || []).length === 0 && sheet.includes('lv-card') && sheet.includes('<b class="lv-badge">LIVE</b>'), '14-7 Favorites 카드 LIVE 배지');
  ok(sheet.includes('생방 2'), '14-8 Favorites 머리말 생방 2(마나+스키픽스)', (sheet.match(/생방 \d+ · 예정 \d+/) || [])[0] || '');
}

/* ── 15. Holodex 에 없는 대기실 → upcoming, 중복·쇼츠·과거는 빠진다 ── */
{
  const now = Date.now();
  const upStart = now + 15 * 60 * 1000;
  const dtUp = kstDT(upStart);
  const itemUp = Object.assign({}, REAL_SKIPHIX, { id: 'hdOKrnnFg84', date: dtUp.date, time: dtUp.time.slice(0, 5) });
  /* Holodex 에 이미 있는 같은 id(다른 대기실) — 보강 대상에서 빠져야 중복 0 */
  const dupId = 'dupVid00001';
  const dtDup = kstDT(now + 25 * 60 * 1000);
  const itemDup = Object.assign({}, REAL_SKIPHIX, { id: dupId, date: dtDup.date, time: dtDup.time.slice(0, 5) });
  const dupHx = {
    id: dupId, chId: SKIPHIX_YT, chName: 'SKI:PHIX', title: '이미 Holodex 에 있는 대기실',
    status: 'upcoming', type: 'stream', org: 'Nijisanji', views: 0, start: new Date(now + 25 * 60 * 1000).toISOString(),
    actual: '', branch: 'JP', photo: ''
  };
  const shortItem = Object.assign({}, REAL_SKIPHIX, { id: 'shortVid001', ytType: 'short', isShort: true, date: dtUp.date, time: dtUp.time.slice(0, 5) });
  const pastItem = Object.assign({}, REAL_SKIPHIX, { id: 'pastVid0001', date: kstDT(now - 2 * 3600 * 1000).date, time: kstHM(now - 2 * 3600 * 1000) });
  const otherItem = Object.assign({}, REAL_SKIPHIX, { id: 'otherVid001', ch: 'isumi', date: dtUp.date, time: dtUp.time.slice(0, 5) });
  livePayload.live = [];
  livePayload.upcoming = [dupHx];
  videoPayload.videos = [
    { id: 'hdOKrnnFg84', title: itemUp.title, status: 'upcoming', liveStatus: 'upcoming',
      scheduledStartTime: new Date(Math.floor(upStart / 60000) * 60000).toISOString(), actualStartTime: '', actualEndTime: '', durationSec: 0 },
    { id: 'pastVid0001', status: 'past', liveStatus: 'none', scheduledStartTime: new Date(now - 2 * 3600 * 1000).toISOString(), actualEndTime: new Date(now - 3600 * 1000).toISOString(), durationSec: 3600 }
  ];
  videoFail = false;
  resetState([itemUp, itemDup, shortItem, pastItem, otherItem]);
  const { renderLiveStrip } = await freshLive();
  const strip = document.getElementById('liveStrip');
  renderLiveStrip();
  await tick();
  const html = strip.innerHTML;
  const pillTime = kstHM(Math.floor(upStart / 60000) * 60000);
  ok(html.includes('data-lv="hdOKrnnFg84"') && html.includes('ls-pill is-up'), '15-1 Holodex 에 없어도 예정 알약', html.slice(0, 300));
  ok(html.includes(`<span class="ls-tm">${pillTime}</span>스키픽스`), '15-2 예정 시각·라벨', html.slice(0, 600));
  ok((html.match(/data-lv="dupVid00001"/g) || []).length === 1, '15-3 Holodex 에 이미 있는 id 는 중복 추가 안 함', (html.match(/data-lv="dupVid00001"/g) || []).length + '');
  ok(!html.includes('shortVid001'), '15-4 쇼츠는 예정으로 안 뜸');
  ok(!html.includes('pastVid0001'), '15-5 끝난 영상(원격 past)은 안 뜸');
  ok(!html.includes('otherVid001'), '15-6 내 채널이 아닌 항목(isumi)은 안 뜸');
  document.getElementById('liveAllBtn').onclick();
  const sheet = document.getElementById('sheetBody').innerHTML;
  const badgeRe = new RegExp(`<b class="lv-badge up">(?:내일 )?${pillTime}</b>`);
  ok(sheet.includes('hdOKrnnFg84') && badgeRe.test(sheet), '15-7 Live Now 시트 Favorites 에 예정 카드', sheet.slice(0, 400));
  ok((sheet.match(/href="https:\/\/www\.youtube\.com\/watch\?v=dupVid00001"/g) || []).length === 1, '15-8 중복 id 카드는 1장만');
  ok(sheet.includes('예정 2'), '15-9 Favorites 머리말 예정 2(중복 대기실+보강 skiphix)', (sheet.match(/생방 \d+ · 예정 \d+/) || [])[0] || '');
}

/* ── 16. 워커 /video 실패 — 미래 예정만 fallback, 시작한 항목은 유령 LIVE 금지 ── */
{
  const now = Date.now();
  const futureStart = now + 40 * 60 * 1000;
  const dtF = kstDT(futureStart);
  const futureItem = Object.assign({}, REAL_SKIPHIX, { id: 'futVid00001', date: dtF.date, time: dtF.time.slice(0, 5) });
  const startedItem = Object.assign({}, REAL_SKIPHIX, { id: 'liveGhost01', date: kstDT(now - 60 * 60 * 1000).date, time: kstHM(now - 60 * 60 * 1000) });
  livePayload.live = [];
  livePayload.upcoming = [];
  videoPayload.videos = [];
  videoFail = true;
  resetState([futureItem, startedItem]);
  const { renderLiveStrip } = await freshLive();
  const strip = document.getElementById('liveStrip');
  renderLiveStrip();
  await tick();
  const html = strip.innerHTML;
  const pillTime = kstHM(Math.floor(futureStart / 60000) * 60000);
  ok(html.includes('data-lv="futVid00001"') && html.includes('ls-pill is-up'), '16-1 워커 실패 시 미래 예정은 fallback 으로 예정 표시', html.slice(0, 400));
  ok(html.includes(`<span class="ls-tm">${pillTime}</span>스키픽스`), '16-2 fallback 예정 시각·라벨');
  ok(!html.includes('liveGhost01'), '16-3 워커 실패 시 이미 시작한 항목은 유령 LIVE 로 안 올림', html.slice(0, 400));
  document.getElementById('liveAllBtn').onclick();
  const sheet = document.getElementById('sheetBody').innerHTML;
  ok(sheet.includes('futVid00001') && !sheet.includes('liveGhost01'), '16-4 시트 Favorites 도 fallback 예정만');
}

/* ── 17. Holodex 실패 시 기존 실패 UI 유지(보강이 오류를 가리지 않음) ── */
{
  const saved = globalThis.fetch;
  globalThis.fetch = url => {
    const u = String(url);
    if (u.includes('/holodex/live')) return Promise.resolve({ ok: false, status: 502, json: () => Promise.resolve(null) });
    if (u.includes('/video?')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true, videos: [] }) });
    return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
  };
  resetState([]);
  const strip = document.getElementById('liveStrip');
  strip.dataset.sig = '';
  const { renderLiveStrip } = await freshLive();
  renderLiveStrip();
  await tick();
  ok(strip.innerHTML.includes('다시 시도'), '17-1 Holodex 실패 → 다시 시도 UI 그대로', strip.innerHTML.slice(0, 200));
  globalThis.fetch = saved;
}

if (fail.length) {
  console.error(`FAILED (${fail.length}):`);
  fail.forEach(f => console.error('  ' + f));
  process.exit(1);
}
console.log(`Live Now 보강 테스트 통과 ${pass}건`);
process.exit(0);
