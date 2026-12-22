/**
 * 공용 예정 일정(data/schedules.json) 수정 폼의 순수 도우미.
 *
 * 수정 화면 입력값을 서버(/api/schedules)가 받는 스키마로 정리·검증한다.
 * 여기서는 화면·저장소를 모르고, Node 테스트에서 그대로 불러 쓴다.
 */

import { youtubeVideoId } from './schedule-live.js';

export const SCHED_TITLE_MAX = 120;
export const SCHED_SUMMARY_MAX = 1000;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const TIME_TEXT_RE = /^[0-9A-Za-z\uAC00-\uD7A3 ]{1,8}$/;
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const URL_RE = /^https?:\/\/[^\s<>"']+$/;
const CTRL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

function isRealDate(s){
  if (!DATE_RE.test(s)) return false;
  const y = Number(s.slice(0, 4)), m = Number(s.slice(5, 7)), d = Number(s.slice(8, 10));
  if (y < 2000 || y > 2100) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** 수정 화면의 링크 칸에 처음 채울 값 — videoId 가 있으면 짧은 유튜브 링크로 보여 준다. */
export function scheduleLinkOf(sc){
  if (!sc) return '';
  const vid = String(sc.videoId || '').trim();
  if (VIDEO_ID_RE.test(vid)) return `https://youtu.be/${vid}`;
  return String(sc.url || '');
}

/**
 * 링크 칸 입력을 { url, videoId } 로 바꾼다.
 * 유튜브 링크면 11자리 영상 ID를 꺼내고, 11자리 ID만 적었으면 youtu.be 주소로 만든다.
 * 유튜브가 아닌 주소(X 게시물 등)는 그대로 url 에만 둔다. 빈 칸이면 둘 다 빈다.
 */
export function parseScheduleLink(raw){
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return { url: '', videoId: '' };
  if (VIDEO_ID_RE.test(s)) return { url: `https://youtu.be/${s}`, videoId: s };
  const vid = youtubeVideoId(s);
  if (vid) return { url: s, videoId: vid };
  return { url: s, videoId: '' };
}

/**
 * 수정 폼 값 검사·정리.
 * @param {{date?:string, time?:string, title?:string, link?:string, summary?:string}} form
 * @returns {{ok:true, value:{date:string,time:string,title:string,videoId:string,url:string,summary:string}}
 *          |{ok:false, error:'invalid_date'|'invalid_time'|'invalid_title'|'invalid_link'|'invalid_summary'}}
 */
export function scheduleFormPayload(form){
  const f = form || {};

  const date = String(f.date || '').trim();
  if (!isRealDate(date)) return { ok: false, error: 'invalid_date' };

  const time = String(f.time || '').trim();
  if (time && !TIME_RE.test(time) && !TIME_TEXT_RE.test(time)) return { ok: false, error: 'invalid_time' };

  const title = String(f.title || '').trim();
  if (!title || title.length > SCHED_TITLE_MAX || CTRL_RE.test(title) || /[<>]/.test(title)) {
    return { ok: false, error: 'invalid_title' };
  }

  const linkRaw = String(f.link || '').trim();
  if (linkRaw) {
    const okLink = VIDEO_ID_RE.test(linkRaw) || (URL_RE.test(linkRaw) && !CTRL_RE.test(linkRaw));
    if (!okLink) return { ok: false, error: 'invalid_link' };
  }
  const { url, videoId } = parseScheduleLink(linkRaw);

  const summary = String(f.summary || '').trim();
  if (summary.length > SCHED_SUMMARY_MAX || CTRL_RE.test(summary) || /[<>]/.test(summary)) {
    return { ok: false, error: 'invalid_summary' };
  }

  return { ok: true, value: { date, time, title, videoId, url, summary } };
}

/** 수정 폼에서 보여 줄 링크 칸 아래 안내문. */
export function scheduleLinkHint(raw){
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return '유튜브 링크를 넣으면 영상 ID와 썸네일이 자동으로 붙어요';
  const { videoId, url } = parseScheduleLink(s);
  if (videoId) return `영상 ID ${videoId} · 썸네일이 자동으로 붙어요`;
  if (URL_RE.test(url)) return '유튜브 링크가 아니어서 영상 ID는 비워 둬요';
  return 'youtu.be/… 주소나 11자리 영상 ID를 넣어 주세요';
}
