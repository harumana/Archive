/**
 * Schedule-linked LIVE entries: a calendar schedule entry (`data/schedules.json`)
 * that links a YouTube video — a guest slot on another channel's broadcast, or a
 * recording released at the scheduled time — joins the LIVE strip while the video
 * is actually live/premiering or until its length (`durationSec`) has passed from
 * the scheduled start.
 *
 * Pure on purpose: the caller passes `isOn(channelId)` (switched-on channels) and
 * the fresh per-video status the proxy returned (`/video?ids=…`), so this module
 * runs and is tested in Node with no app state.
 */

export const KST_OFFSET_MS = 9 * 3600 * 1000;
export const SCHEDULE_FALLBACK_SEC = 3600;              // durationSec unknown → 60 minutes
export const SCHEDULE_MATCH_SLACK_MS = 6 * 3600 * 1000; // a linked video belongs to the slot within ±6h

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const YT_URL_RE = /^https?:\/\/(?:[a-z0-9-]+\.)*(?:youtube\.com|youtu\.be)\//i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * 11-character YouTube video id from a YouTube URL (watch / live / shorts /
 * embed / youtu.be), or from a bare 11-character id. '' for anything else.
 *
 * @param {string} raw
 * @returns {string}
 */
export function youtubeVideoId(raw){
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return '';
  if (VIDEO_ID_RE.test(s)) return s;
  if (!YT_URL_RE.test(s)) return '';
  let u;
  try { u = new URL(s); } catch (e) { return ''; }
  const host = u.hostname.replace(/^www\./i, '').toLowerCase();
  let id = '';
  if (host === 'youtu.be') {
    id = u.pathname.split('/').filter(Boolean)[0] || '';
  } else {
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts[0] === 'watch') id = u.searchParams.get('v') || '';
    else if (parts[0] === 'live' || parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'v') id = parts[1] || '';
  }
  id = String(id || '').replace(/[^A-Za-z0-9_-]/g, '');
  return VIDEO_ID_RE.test(id) ? id : '';
}

/**
 * The YouTube video a schedule entry links: explicit `videoId`, then
 * `videoUrl`, then a YouTube `url`. A non-YouTube `url` (an X post) gives ''.
 *
 * @param {Object} sc
 * @returns {string}
 */
export function scheduleVideoId(sc){
  if (!sc || typeof sc !== 'object') return '';
  const direct = String(sc.videoId || '').trim();
  if (VIDEO_ID_RE.test(direct)) return direct;
  const fromVid = youtubeVideoId(sc.videoUrl);
  if (fromVid) return fromVid;
  return youtubeVideoId(sc.url);
}

/**
 * KST calendar date (`YYYY-MM-DD`) for an epoch time.
 *
 * @param {number} ms
 * @returns {string}
 */
export function kstDateOf(ms){
  if (!Number.isFinite(ms)) return '';
  const k = new Date(ms + KST_OFFSET_MS);
  const p = n => String(n).padStart(2, '0');
  return `${k.getUTCFullYear()}-${p(k.getUTCMonth() + 1)}-${p(k.getUTCDate())}`;
}

/**
 * Scheduled start (epoch ms) from `date` + `time` (KST). Time `미정` or missing
 * gives null — such a schedule is only shown while the video is actually live.
 *
 * @param {Object} sc
 * @returns {number|null}
 */
export function scheduleStartMs(sc){
  if (!sc || !DATE_RE.test(String(sc.date || ''))) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(sc.time || '').trim());
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  if (h > 24 || min > 59) return null;
  const [y, mo, d] = sc.date.split('-').map(Number);
  return Date.UTC(y, mo - 1, d, h, min, 0) - KST_OFFSET_MS;
}

/**
 * Whether the schedule entry belongs to a channel the user has switched on:
 * `ch`, or one of its `targets` (a custom channel on one preset, a built-in
 * liver on the other).
 *
 * @param {Object} sc
 * @param {Function} isOn  `isChannelOn` in the app
 * @returns {boolean}
 */
export function scheduleIsMine(sc, isOn){
  if (!sc || typeof sc !== 'object' || typeof isOn !== 'function') return false;
  if (sc.ch && isOn(sc.ch)) return true;
  return Array.isArray(sc.targets) && sc.targets.some(id => !!id && isOn(id));
}

/**
 * Today or yesterday (KST) — a show that crosses midnight stays on the strip
 * for the "yesterday" side while the clock is past 00:00.
 *
 * @param {Object} sc
 * @param {number} nowMs
 * @returns {boolean}
 */
export function scheduleInDateWindow(sc, nowMs){
  if (!sc || !DATE_RE.test(String(sc.date || '')) || !Number.isFinite(nowMs)) return false;
  const today = kstDateOf(nowMs);
  const yesterday = kstDateOf(nowMs - 24 * 3600 * 1000);
  return sc.date === today || sc.date === yesterday;
}

/**
 * Whether a linked video's start belongs to this schedule slot. A schedule entry
 * often links an earlier video of the liver as a reference (e.g. "tomorrow's
 * stream" pointing at today's), so a video from another day is not this slot.
 *
 * @param {Object} sc
 * @param {number|null} videoStartMs
 * @returns {boolean}
 */
export function scheduleMatchesVideo(sc, videoStartMs){
  if (videoStartMs == null || !Number.isFinite(videoStartMs)) return true;
  if (!sc || !DATE_RE.test(String(sc.date || ''))) return false;
  const s = scheduleStartMs(sc);
  if (s != null) return Math.abs(videoStartMs - s) <= SCHEDULE_MATCH_SLACK_MS;
  return kstDateOf(videoStartMs) === sc.date;
}

function parseMs(v){
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const t = Date.parse(String(v));
  return Number.isFinite(t) ? t : null;
}

/**
 * Evaluate one schedule entry for the LIVE strip.
 *
 * - A real live/premiere (`remote.status === 'live'`) counts as live.
 * - A recording released at the scheduled time stays up for its length:
 *   `start <= now <= start + durationSec` (`durationSec` from the fresh video
 *   status, else the schedule entry, else a 60-minute fallback).
 * - When `durationSec` is known the window is the hard end: once
 *   `start + durationSec` has passed the entry drops, even if the last status
 *   check still said live.
 *
 * @param {Object} sc  schedule entry (`data/schedules.json`)
 * @param {Object|null} remote  `/video?ids=…` item for this video, if any
 * @param {number} nowMs
 * @param {Function} isOn  `isChannelOn`
 * @returns {Object|null} null when not a candidate; else
 *   `{videoId, active, live, startMs, endMs, durationSec, durationKnown, title, start, actual}`
 */
export function scheduleLiveInfo(sc, remote, nowMs, isOn){
  if (!sc || !Number.isFinite(nowMs)) return null;
  if (!scheduleIsMine(sc, isOn)) return null;
  if (!scheduleInDateWindow(sc, nowMs)) return null;
  const videoId = scheduleVideoId(sc);
  if (!videoId) return null;

  const r = remote && typeof remote === 'object' ? remote : null;
  const rStart = r ? parseMs(r.actualStartTime || r.scheduledStartTime || r.start || r.startTime) : null;
  const sStart = scheduleStartMs(sc);
  if (r && rStart != null && !scheduleMatchesVideo(sc, rStart)) return null;

  const startMs = sStart != null ? sStart : rStart;
  const rDur = r && Number(r.durationSec) > 0 ? Number(r.durationSec) : 0;
  const sDur = Number(sc.durationSec) > 0 ? Number(sc.durationSec) : 0;
  const durationSec = rDur || sDur || SCHEDULE_FALLBACK_SEC;
  const durationKnown = !!(rDur || sDur);
  const endMs = startMs != null ? startMs + durationSec * 1000 : null;
  const rStatus = r ? String(r.status || r.liveStatus || '').toLowerCase() : '';
  const remoteLive = rStatus === 'live';
  const hintLive = sc.isLive === true;

  let active = false;
  if (startMs != null) {
    const inWindow = nowMs >= startMs && nowMs <= endMs;
    /* A real live/premiere can start a little early — still live. After the
       window end it is a hard stop when the length is known (the timer drops it
       at `start + durationSec`); with only the 60-minute fallback an actually
       live stream keeps the slot up. */
    if (durationKnown) active = inWindow || (remoteLive && nowMs < startMs);
    else active = inWindow || remoteLive;
  } else {
    active = r ? remoteLive : hintLive;
  }

  const actual = r ? String(r.actualStartTime || r.actual || '') : '';
  return {
    videoId,
    active,
    live: remoteLive,
    startMs,
    endMs,
    durationSec,
    durationKnown,
    title: (r && r.title) || String(sc.title || '').trim(),
    start: startMs != null ? new Date(startMs).toISOString() : '',
    actual,
  };
}
