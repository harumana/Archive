/**
 * 공용 예정 일정(data/schedules.json) 수정·삭제 — Cloudflare Pages Function
 *
 *   POST /api/schedules
 *     { action: 'update', id, date, time, title, videoId, url, summary }
 *     { action: 'delete', id }
 *
 * GITHUB_TOKEN 은 Pages 프로젝트 환경변수(Secret)로만 두고 브라우저에는 절대 내보내지 않는다.
 * Origin 헤더가 https://niji-arc-2629.pages.dev (또는 로컬 개발 서버)일 때만 받고,
 * 허용한 두 액션과 정해진 스키마 필드만 검증해 GitHub Contents API 로 main 에 커밋한다.
 * 실수로 지운 일정은 GitHub 커밋 히스토리에서 언제든 되살릴 수 있다.
 */

const REPO = 'harumana/Archive';
const FILE_PATH = 'data/schedules.json';
const BRANCH = 'main';
const GH_API = 'https://api.github.com';

const ALLOWED_ORIGINS = new Set([
  'https://niji-arc-2629.pages.dev',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
]);

const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const TIME_TEXT_RE = /^[0-9A-Za-z\uAC00-\uD7A3 ]{1,8}$/;   // '미정' · '밤' 처럼 시각 대신 짧은 말
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const URL_RE = /^https?:\/\/[^\s<>"']{1,400}$/;
const YT_URL_RE = /^https?:\/\/(?:[a-z0-9-]+\.)*(?:youtube\.com|youtu\.be)\//i;
const CTRL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

const MAX_BODY = 12000;
const MAX_TITLE = 120;
const MAX_SUMMARY = 1000;
const RETRIES = 3;

/* ── 응답 도우미 ───────────────────────────────────────────── */

function corsHeaders(origin){
  const h = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    h['Access-Control-Allow-Origin'] = origin;
    h['Vary'] = 'Origin';
  }
  return h;
}

function json(status, body, origin){
  return new Response(JSON.stringify(body), {
    status,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, corsHeaders(origin)),
  });
}

function originOf(request){
  return String((request.headers && request.headers.get('Origin')) || '');
}

export function originAllowed(request){
  return ALLOWED_ORIGINS.has(originOf(request));
}

export async function onRequestOptions(context){
  const origin = originOf(context.request);
  if (!ALLOWED_ORIGINS.has(origin)) return json(403, { ok: false, error: 'forbidden_origin' }, '');
  const headers = corsHeaders(origin);
  headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
  headers['Access-Control-Allow-Headers'] = 'Content-Type';
  headers['Access-Control-Max-Age'] = '600';
  return new Response(null, { status: 204, headers });
}

/* ── 입력 검증 ─────────────────────────────────────────────── */

function isRealDate(s){
  if (!DATE_RE.test(s)) return false;
  const y = Number(s.slice(0, 4)), m = Number(s.slice(5, 7)), d = Number(s.slice(8, 10));
  if (y < 2000 || y > 2100) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** 11자리 유튜브 영상 ID를 링크(watch / live / shorts / embed / youtu.be)나 ID 자체에서 꺼낸다. */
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
 * 요청 본문을 검증해 정해진 필드만 돌려준다.
 * @returns {{ok:true, value:Object}|{ok:false, error:string}}
 */
export function validatePayload(body){
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'bad_request' };
  const action = body.action;
  if (action !== 'update' && action !== 'delete') return { ok: false, error: 'bad_action' };
  const id = typeof body.id === 'string' ? body.id : '';
  if (!ID_RE.test(id)) return { ok: false, error: 'invalid_id' };
  if (action === 'delete') return { ok: true, value: { action, id } };

  const date = typeof body.date === 'string' ? body.date.trim() : '';
  if (!isRealDate(date)) return { ok: false, error: 'invalid_date' };

  const time = typeof body.time === 'string' ? body.time.trim() : '';
  if (time && !TIME_RE.test(time) && !TIME_TEXT_RE.test(time)) return { ok: false, error: 'invalid_time' };

  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (!title || title.length > MAX_TITLE || CTRL_RE.test(title) || /[<>]/.test(title)) {
    return { ok: false, error: 'invalid_title' };
  }

  const videoId = typeof body.videoId === 'string' ? body.videoId.trim() : '';
  if (videoId && !VIDEO_ID_RE.test(videoId)) return { ok: false, error: 'invalid_video_id' };

  const url = typeof body.url === 'string' ? body.url.trim() : '';
  if (url && (!URL_RE.test(url) || CTRL_RE.test(url))) return { ok: false, error: 'invalid_url' };

  const summary = typeof body.summary === 'string' ? body.summary.trim() : '';
  if (summary.length > MAX_SUMMARY || CTRL_RE.test(summary) || /[<>]/.test(summary)) {
    return { ok: false, error: 'invalid_summary' };
  }

  return { ok: true, value: { action, id, date, time, title, videoId, url, summary } };
}

/* ── 일정 한 건에 수정값 반영 ──────────────────────────────── */

export function applyScheduleUpdate(item, v){
  const next = Object.assign({}, item);
  next.date = v.date;
  next.time = v.time;
  next.title = v.title;
  next.summary = v.summary;
  if (v.url) next.url = v.url; else delete next.url;
  if (v.videoId) next.videoId = v.videoId; else delete next.videoId;

  /* 영상이 바뀌면 예전 영상 기준으로 채워진 생방 상태·길이는 지운다(수집기가 새 영상으로 다시 채움). */
  const oldVid = String(item.videoId || '').trim() || youtubeVideoId(item.url);
  const newVid = v.videoId || youtubeVideoId(v.url);
  if (oldVid !== newVid) {
    delete next.isLive;
    delete next.durationSec;
  }
  return next;
}

/* ── GitHub Contents API ───────────────────────────────────── */

function ghHeaders(token){
  return {
    'Authorization': 'Bearer ' + token,
    'Accept': 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'niji-archive-schedules',
  };
}

function ghError(status, code){
  const e = new Error(code);
  e.ghStatus = status;
  e.code = code;
  return e;
}

function decodeB64Utf8(b64){
  const bin = atob(String(b64 || '').replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function encodeB64Utf8(text){
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
  }
  return btoa(bin);
}

async function readSchedules(token){
  const res = await fetch(`${GH_API}/repos/${REPO}/contents/${FILE_PATH}?ref=${BRANCH}`, {
    headers: ghHeaders(token),
  });
  if (!res.ok) throw ghError(res.status, 'read_failed');
  const doc = await res.json();
  let list;
  try { list = JSON.parse(decodeB64Utf8(doc.content)); } catch (e) { throw ghError(502, 'bad_data'); }
  if (!Array.isArray(list)) throw ghError(502, 'bad_data');
  return { sha: doc.sha, list };
}

/* sha 가 그 사이 바뀌었으면(다른 커밋과 충돌) 다시 읽어 재시도하라는 표시로 409/422 를 올린다. */
async function writeSchedules(token, sha, list, message){
  const content = JSON.stringify(list, null, 2) + '\n';
  const res = await fetch(`${GH_API}/repos/${REPO}/contents/${FILE_PATH}`, {
    method: 'PUT',
    headers: Object.assign({ 'Content-Type': 'application/json' }, ghHeaders(token)),
    body: JSON.stringify({ message, content: encodeB64Utf8(content), sha, branch: BRANCH }),
  });
  if (res.status === 409 || res.status === 422) {
    const e = ghError(res.status, 'conflict');
    e.retry = true;
    throw e;
  }
  if (!res.ok) throw ghError(res.status, 'write_failed');
  let out = {};
  try { out = await res.json(); } catch (e) {}
  return (out && out.commit && out.commit.sha) || '';
}

async function mutateSchedules(token, v){
  for (let attempt = 0; attempt < RETRIES; attempt++) {
    const { sha, list } = await readSchedules(token);
    const idx = list.findIndex(x => x && typeof x === 'object' && x.id === v.id);
    if (idx < 0) throw ghError(404, 'not_found');

    const next = list.slice();
    let item = null;
    let message;
    if (v.action === 'update') {
      item = applyScheduleUpdate(list[idx], v);
      next[idx] = item;
      message = `fix(schedules): 공용 일정 수정 — ${v.title.slice(0, 60)}`;
    } else {
      next.splice(idx, 1);
      const oldTitle = String(list[idx].title || '').slice(0, 60);
      message = `fix(schedules): 공용 일정 삭제 — ${oldTitle}`;
    }

    try {
      const commit = await writeSchedules(token, sha, next, message);
      if (v.action === 'update') return { ok: true, action: 'update', id: v.id, item, commit };
      return { ok: true, action: 'delete', id: v.id, commit };
    } catch (e) {
      if (e && e.retry) continue;
      throw e;
    }
  }
  throw ghError(409, 'conflict');
}

/* ── 진입점 ───────────────────────────────────────────────── */

export async function onRequestPost(context){
  const { request, env } = context;
  const origin = originOf(request);
  if (!ALLOWED_ORIGINS.has(origin)) return json(403, { ok: false, error: 'forbidden_origin' }, '');

  const token = String((env && env.GITHUB_TOKEN) || '').trim();
  if (!token) return json(500, { ok: false, error: 'server_misconfigured' }, origin);

  let raw = '';
  try { raw = await request.text(); } catch (e) { return json(400, { ok: false, error: 'bad_request' }, origin); }
  if (!raw || raw.length > MAX_BODY) return json(400, { ok: false, error: 'bad_request' }, origin);

  let body;
  try { body = JSON.parse(raw); } catch (e) { return json(400, { ok: false, error: 'bad_json' }, origin); }

  const checked = validatePayload(body);
  if (!checked.ok) return json(400, { ok: false, error: checked.error }, origin);

  try {
    const out = await mutateSchedules(token, checked.value);
    return json(200, out, origin);
  } catch (e) {
    const code = (e && e.code) || 'github_error';
    if (code === 'not_found') return json(404, { ok: false, error: 'not_found' }, origin);
    if (code === 'conflict') return json(409, { ok: false, error: 'conflict' }, origin);
    return json(502, { ok: false, error: code }, origin);
  }
}
