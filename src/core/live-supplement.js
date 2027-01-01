/**
 * Live Now 보강 — Holodex `/holodex/live` 목록에서 빠진 내 채널(`data/channels/*.json`)의
 * 대기실·생방 후보를 `Live Now`(Favorites)에 합친다.
 *
 * 배경: Holodex 는 가끔 내 채널의 대기실·생방을 통째로 빼고 돌려준다(예: 2027-01-01 20:00
 * `skiphix` `hdOKrnnFg84` — RSS 로는 채널 JSON 에 들어와 달력에 잡히지만 Holodex 응답에는
 * 없었음). 채널 JSON 항목 중 시작 시각이 가까운(±24시간) 항목만 후보로 추려 워커
 * `/video` 로 실제 상태를 확인한 뒤, Holodex 목록·일정 병합에 없는 id 만 더한다.
 *
 * Pure on purpose: `features/live.js` 가 채널 목록·Holodex id·일정 영상 id 와 워커
 * `/video` 응답을 넘겨주므로 Node 에서 그대로 테스트할 수 있다.
 *
 * 규칙
 * - 후보: 11자 유튜브 id, 내 줄에 오르는 채널의 항목, 쇼츠·클립 아님, `duration` 없는
 *   항목(길이가 확정된 완료 방송 제외), 외부 생방(`isLive: true`·TwitCasting 등) 제외,
 *   시작 시각이 지금부터 -24시간 ~ +24시간 안(시각이 비면 오늘·어제 항목만).
 * - 확인: 워커 `/video` 응답의 `status` 가 `live` 면 생방, `upcoming` 이면 예정
 *   (`scheduledStartTime` 이 -10분 ~ +24시간 안일 때만). `past`·`none` 은 끝난 영상으로 뺀다.
 *   원격이 `live`/`upcoming` 이면 `duration` 이 확정된 항목이어도 예외로 남긴다.
 * - 워커 실패·응답 누락 fallback: 시작 시각이 미래(-10분 허용 ~ +24시간)인 항목만 예정으로
 *   올리고, 이미 시작한 항목은 실제 생방인지 확인할 수 없으므로 올리지 않는다(유령 LIVE 방지).
 */

import { kstDateOf, scheduleStartMs } from './schedule-live.js';

export const SUPPLEMENT_AHEAD_MS = 24 * 3600 * 1000;       // Holodex upcoming(hours=24)과 같은 창
export const SUPPLEMENT_START_SLACK_MS = 10 * 60 * 1000;   // 워커가 허용하는 시작 직후 여유
export const SUPPLEMENT_LOOKBACK_MS = 24 * 3600 * 1000;    // 이미 시작한 생방 후보를 찾는 범위

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const CLIP_RE = /切り抜き|切抜き|きりぬき|切りぬき|きり抜き/;

function parseMs(v){
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const t = Date.parse(String(v));
  return Number.isFinite(t) ? t : null;
}

function isoOf(ms){
  return Number.isFinite(ms) ? new Date(ms).toISOString() : '';
}

function shortSecs(d){
  const p = String(d || '').split(':').map(Number);
  if (p.length !== 2 || isNaN(p[0]) || isNaN(p[1])) return null;
  return p[0] * 60 + p[1];
}

/** Scheduled start (epoch ms) from `date` + `time` (KST). Missing/invalid time → null. */
export function supplementStartMs(it){
  if (!it) return null;
  return scheduleStartMs({ date: it.date, time: it.time });
}

/** 쇼츠·클립 — Live Now 보강 후보에서 뺀다. */
export function isSupplementShortOrClip(it){
  if (!it) return true;
  if (it.ytType === 'short') return true;
  if (it.isShort === true || it.manualShort === true) return true;
  const title = String(it.title || '');
  if (title.toLowerCase().includes('#short')) return true;
  if (it.kind === 'clip' || it.manualClip) return true;
  if (CLIP_RE.test(title)) {
    const sec = shortSecs(it.duration);
    if (!/演奏切り抜き|演奏切抜き/.test(title) || sec == null || sec <= 65) return true;
  }
  return false;
}

/* 유튜브 밖 생방(트위캐스·트위치 등 isLive: true, manualUrl)은 `externalLiveItems` 가 맡는다. */
function isExternalLiveItem(it){
  if (it.isLive === true) return true;
  if (it.manual || it.manualUrl) return true;
  const src = String(it.src || '');
  return src === 'twitcasting' || src === 'twitch';
}

function channelOfItem(it, channels){
  const keys = [it.ch].concat(Array.isArray(it.targets) ? it.targets : [])
    .filter(Boolean).map(String);
  if (!keys.length) return null;
  for (let i = 0; i < channels.length; i++) {
    const c = channels[i];
    if (!c) continue;
    const aliases = Array.isArray(c.aliases) ? c.aliases : [];
    if (keys.some(k => aliases.includes(k))) return c;
    if (c.ytId && keys.includes(String(c.ytId))) return c;
    if (c.id && keys.includes(String(c.id))) return c;
  }
  return null;
}

/**
 * Holodex 목록에 빠진 내 채널의 대기실·생방 후보.
 *
 * @param {Map|Iterable|Array} items  `S.items` (또는 항목 배열)
 * @param {Object} ctx
 * @param {Array} ctx.channels  `[{id, ytId, aliases, branch, photo}]` — 내 줄에 오르는 채널
 * @param {number} ctx.nowMs
 * @param {Set|Array} [ctx.skipIds]  Holodex `live`·`upcoming` 과 일정 병합에 이미 있는 영상 id
 * @returns {Array} `[{item, ch, startMs}]`
 */
export function supplementCandidates(items, ctx){
  const c0 = ctx || {};
  const nowMs = Number.isFinite(c0.nowMs) ? c0.nowMs : Date.now();
  const channels = Array.isArray(c0.channels) ? c0.channels : [];
  const skip = c0.skipIds instanceof Set ? c0.skipIds : new Set(c0.skipIds || []);
  const list = items instanceof Map ? Array.from(items.values()) : Array.from(items || []);
  const todayK = kstDateOf(nowMs);
  const yestK = kstDateOf(nowMs - 24 * 3600 * 1000);
  const out = [];
  const seen = new Set();
  list.forEach(it => {
    if (!it || !it.id) return;
    const id = String(it.id);
    if (!VIDEO_ID_RE.test(id) || skip.has(id) || seen.has(id)) return;
    if (isExternalLiveItem(it)) return;
    if (isSupplementShortOrClip(it)) return;
    if (String(it.duration || '').trim() !== '') return;   /* 길이가 확정된 완료 방송 */
    const ch = channelOfItem(it, channels);
    if (!ch) return;
    const startMs = supplementStartMs(it);
    if (startMs != null) {
      if (startMs < nowMs - SUPPLEMENT_LOOKBACK_MS) return;   /* 너무 오래전에 시작한 과거 항목 */
      if (startMs > nowMs + SUPPLEMENT_AHEAD_MS) return;      /* 24시간보다 먼 예정표·머나먼 날짜 */
    } else if (it.date !== todayK && it.date !== yestK) {
      return;
    }
    seen.add(id);
    out.push({ item: it, ch, startMs });
  });
  return out;
}

/**
 * 후보를 워커 `/video` 응답으로 걸러 Holodex 아이템 모양의 `live`·`upcoming` 목록으로 만든다.
 *
 * @param {Array} cands  `supplementCandidates` 결과
 * @param {Object} remoteById  `/video?ids=…` 응답 `videos` 를 id 로 색인한 객체 (실패 시 `{}`)
 * @param {number} nowMs
 * @returns {{live: Array, upcoming: Array}}
 */
export function supplementLiveItems(cands, remoteById, nowMs){
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  const byId = remoteById && typeof remoteById === 'object' ? remoteById : {};
  const live = [], upcoming = [];
  const seen = new Set();
  (Array.isArray(cands) ? cands : []).forEach(cand => {
    if (!cand || !cand.item || !cand.item.id) return;
    const it = cand.item;
    const ch = cand.ch || {};
    const id = String(it.id);
    if (seen.has(id)) return;
    const r = byId[id] && typeof byId[id] === 'object' ? byId[id] : null;
    const rStatus = r ? String(r.status || r.liveStatus || '').toLowerCase() : '';
    const hasDur = String(it.duration || '').trim() !== '';
    const startMs = Number.isFinite(cand.startMs) ? cand.startMs : supplementStartMs(it);
    const rStart = r ? parseMs(r.scheduledStartTime || r.start || r.startTime) : null;
    const rActual = r ? parseMs(r.actualStartTime || r.start) : null;
    const rEnd = r ? parseMs(r.actualEndTime) : null;
    const base = {
      id,
      title: (r && r.title) || String(it.title || '').trim(),
      chId: String(ch.ytId || ch.id || ''),
      chName: '',
      views: r ? Math.max(0, Number(r.liveViewers || r.views) || 0) : 0,
      type: 'stream',
      branch: ch.branch || 'JP',
      photo: ch.photo || '',
      org: 'Nijisanji',
      source: 'channel'
    };

    if (r && rStatus === 'live' && !(rEnd != null && rEnd <= now)) {
      seen.add(id);
      live.push(Object.assign(base, {
        status: 'live',
        start: isoOf(rStart != null ? rStart : startMs),
        actual: isoOf(rActual != null ? rActual : (rStart != null ? rStart : startMs))
      }));
      return;
    }
    if (r && rStatus === 'upcoming') {
      const sched = rStart != null ? rStart : startMs;
      if (sched == null) return;
      if (sched <= now - SUPPLEMENT_START_SLACK_MS || sched > now + SUPPLEMENT_AHEAD_MS) return;
      seen.add(id);
      upcoming.push(Object.assign(base, {
        status: 'upcoming',
        start: isoOf(sched),
        actual: ''
      }));
      return;
    }
    if (r) return;   /* past·none — 끝난 영상 */
    /* 워커 실패·응답 누락 fallback: 예정 시각이 미래인 항목만 예정으로. */
    if (hasDur) return;
    if (startMs == null) return;
    if (startMs <= now - SUPPLEMENT_START_SLACK_MS || startMs > now + SUPPLEMENT_AHEAD_MS) return;
    seen.add(id);
    upcoming.push(Object.assign(base, {
      status: 'upcoming',
      start: isoOf(startMs),
      actual: ''
    }));
  });
  return { live, upcoming };
}
