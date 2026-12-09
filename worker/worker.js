/* 아카이브 · YouTube 채널 1년치 프록시 (Cloudflare Worker, 무료 플랜)
 *
 * 쓰는 법
 *   GET /?q=@handle                     핸들로 조회
 *   GET /?q=UCxxxxxxxxxxxxxxxxxxxxxx    채널 ID로 조회
 *   GET /?url=https://www.youtube.com/@handle   유튜브 주소로 조회
 *   옵션: &days=3650 (기본 전체 기간, 최대 3650)  &maxPages=18 (기본 900개, 최대 24)  &pageToken=... (이어받기)
 *   GET /?health=1                      키가 살아있는지 확인(할당량 1)
 *
 * X(트위터) 트윗 한 건
 *   GET /x/tweet?url=https://x.com/{user}/status/{id}
 *   GET /x/tweet?id={id}
 *   → { ok, id, url, author, handle, avatar, date(KST), text, photos[], photoFull[], videoThumb, quote|null }
 *   api.fxtwitter.com 을 서버에서 대신 호출한다(키 필요 없음, 10분 캐시).
 *
 * 환경 변수(Secret): YT_API_KEY  — YouTube Data API v3 키 (코드에 하드코딩 금지)
 * 선택 변수: ALLOW_ORIGIN (기본 *), CACHE_TTL (초, 기본 1800)
 */

const YT = 'https://www.googleapis.com/youtube/v3';
const DEFAULT_DAYS = 3650;
const DEFAULT_MAX_PAGES = 18;   // 한 번에 18페이지 = 900개 (무료 플랜 subrequest 한도 50 안)

/* ── Holodex (지금 생방 · 24시간 내 예정) ─────────────────── */
const HOLODEX = 'https://holodex.net/api/v2';
const HOLODEX_TTL = 90;         // 초 — 생방 목록은 90초면 충분하다
const HOLODEX_DEFAULT_LIMIT = 50;

class UserError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function corsHeaders(env) {
  return {
    'Access-Control-Allow-Origin': (env && env.ALLOW_ORIGIN) || '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
  };
}

function json(body, status, env, extra) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders(env),
      ...(extra || {}),
    },
  });
}

function fail(err, env) {
  const status = err && err.status ? err.status : 500;
  return json({
    ok: false,
    error: {
      code: (err && err.code) || 'internal_error',
      message: (err && err.message) || '알 수 없는 오류',
    },
  }, status, env);
}

/* ── 입력 해석 ───────────────────────────────────────────── */

function parseTarget(params) {
  const q = (params.get('q') || '').trim();
  const cid = (params.get('channelId') || '').trim();
  const url = (params.get('url') || '').trim();
  let raw = cid || q || url;
  if (!raw) throw new UserError(400, 'missing_query', 'q=@handle 또는 channelId=UC... 또는 url=... 중 하나가 필요합니다.');

  // 유튜브 주소면 경로만 뽑는다
  if (/^https?:\/\//i.test(raw)) {
    let u;
    try { u = new URL(raw); } catch (e) { throw new UserError(400, 'bad_url', '주소를 읽을 수 없습니다.'); }
    const host = u.hostname.replace(/^www\./, '').toLowerCase();
    if (!/(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/.test(host)) {
      throw new UserError(400, 'not_youtube', '유튜브 주소가 아닙니다.');
    }
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts[0] === 'channel' && parts[1]) return { kind: 'id', value: parts[1] };
    if (parts[0] && parts[0].startsWith('@')) return { kind: 'handle', value: parts[0] };
    if (parts[0] === 'c' && parts[1]) return { kind: 'legacy', value: parts[1] };
    if (parts[0] === 'user' && parts[1]) return { kind: 'legacy', value: parts[1] };
    // /watch?v=... 처럼 채널을 알 수 없는 주소
    throw new UserError(400, 'no_channel_in_url', '이 주소에는 채널 정보가 없습니다. 채널 홈 주소(@핸들)를 넣어주세요.');
  }

  if (/^UC[\w-]{22}$/.test(raw)) return { kind: 'id', value: raw };
  if (raw.startsWith('@')) return { kind: 'handle', value: raw };
  // @ 없이 온 핸들도 그대로 시도(핸들 → 채널 ID 순)
  if (/^[\w.\-]{3,60}$/.test(raw)) return { kind: 'handle', value: raw };
  throw new UserError(400, 'bad_query', '채널 핸들(@name)이나 채널 ID(UC...)로 넣어주세요.');
}

/* ── YouTube 호출 ────────────────────────────────────────── */

async function ytGet(env, path, params) {
  const key = env && env.YT_API_KEY;
  if (!key) throw new UserError(500, 'no_api_key', '서버에 YT_API_KEY 가 설정되지 않았습니다.');
  const usp = new URLSearchParams(params);
  const res = await fetch(`${YT}/${path}?${usp.toString()}`, {
    headers: { 'x-goog-api-key': key, 'Accept': 'application/json' },
  });
  let data = null;
  try { data = await res.json(); } catch (e) { /* 아래에서 처리 */ }
  if (!res.ok) {
    const e = (data && data.error) || {};
    const reason = (e.errors && e.errors[0] && e.errors[0].reason) || e.status || `http_${res.status}`;
    let msg = e.message || `YouTube API 오류 (${res.status})`;
    if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') {
      msg = '오늘의 YouTube API 무료 할당량을 다 썼습니다. 내일(태평양시간 자정) 다시 시도해 주세요.';
    } else if (reason === 'keyInvalid' || reason === 'badRequest' && /API key/i.test(msg)) {
      msg = 'API 키가 올바르지 않습니다. 서버의 YT_API_KEY 를 확인해 주세요.';
    } else if (reason === 'ipRefererBlocked' || reason === 'forbidden') {
      msg = 'API 키 제한 때문에 이 서버에서 호출할 수 없습니다. 키 제한을 "없음" 또는 YouTube Data API v3 로 두고 IP 제한은 비워 주세요.';
    }
    throw new UserError(res.status === 404 ? 404 : (res.status === 403 ? 429 : 502), reason, msg);
  }
  return data || {};
}

async function resolveChannel(env, target) {
  const part = 'snippet,contentDetails';
  let data = null;

  if (target.kind === 'id') {
    data = await ytGet(env, 'channels', { part, id: target.value, maxResults: 1 });
  } else if (target.kind === 'handle') {
    const handle = target.value.startsWith('@') ? target.value : '@' + target.value;
    data = await ytGet(env, 'channels', { part, forHandle: handle, maxResults: 1 });
    if (!(data.items && data.items.length)) {
      data = await ytGet(env, 'channels', { part, forUsername: handle.replace(/^@/, ''), maxResults: 1 });
    }
    if (!(data.items && data.items.length)) {
      // 마지막 수단: 검색(100 units). 핸들 대소문자·특수문자 차이를 흡수한다.
      const s = await ytGet(env, 'search', {
        part: 'snippet', type: 'channel', q: handle, maxResults: 1,
      });
      const cid = s.items && s.items[0] && s.items[0].id && s.items[0].id.channelId;
      if (cid) data = await ytGet(env, 'channels', { part, id: cid, maxResults: 1 });
    }
  } else {
    // /c/이름, /user/이름 (옛 주소)
    data = await ytGet(env, 'channels', { part, forUsername: target.value, maxResults: 1 });
    if (!(data.items && data.items.length)) {
      const s = await ytGet(env, 'search', { part: 'snippet', type: 'channel', q: target.value, maxResults: 1 });
      const cid = s.items && s.items[0] && s.items[0].id && s.items[0].id.channelId;
      if (cid) data = await ytGet(env, 'channels', { part, id: cid, maxResults: 1 });
    }
  }

  const ch = data && data.items && data.items[0];
  if (!ch) throw new UserError(404, 'channel_not_found', '채널을 찾지 못했습니다. 핸들이나 주소를 확인해 주세요.');
  const uploads = (ch.contentDetails && ch.contentDetails.relatedPlaylists && ch.contentDetails.relatedPlaylists.uploads) || '';
  if (!uploads) throw new UserError(404, 'no_uploads', '이 채널의 업로드 목록을 열 수 없습니다.');
  return {
    id: ch.id,
    title: (ch.snippet && ch.snippet.title) || '',
    handle: (ch.snippet && ch.snippet.customUrl) || '',
    description: (ch.snippet && ch.snippet.description) || '',
    thumbnail: (ch.snippet && ch.snippet.thumbnails && (ch.snippet.thumbnails.medium || ch.snippet.thumbnails.default) || {}).url || '',
    uploads,
  };
}

/* ── 시간·길이 정리 ───────────────────────────────────────── */

function kst(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  // 한국은 연중 UTC+9 고정(서머타임 없음) — Intl 없이 계산해 어디서나 같은 결과
  const k = new Date(d.getTime() + 9 * 3600 * 1000);
  const p = n => String(n).padStart(2, '0');
  const date = `${k.getUTCFullYear()}-${p(k.getUTCMonth() + 1)}-${p(k.getUTCDate())}`;
  const time = `${p(k.getUTCHours())}:${p(k.getUTCMinutes())}`;
  const secs = `${time}:${p(k.getUTCSeconds())}`;
  return { date, time, iso: `${date}T${secs}+09:00` };
}

function isoDurationToSec(d) {
  if (!d) return 0;
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(d);
  if (!m) return 0;
  return (Number(m[1] || 0) * 86400) + (Number(m[2] || 0) * 3600) + (Number(m[3] || 0) * 60) + Math.round(Number(m[4] || 0));
}

function secToHms(sec) {
  if (!sec || sec < 0) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
}

function chunk(arr, n) {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

/* ── Holodex 정리 ─────────────────────────────────────────── */

function hxBranch(suborg) {
  const s = suborg || '';
  if (/EN(\s|$)/.test(s)) return 'EN';
  if (/KR(\s|$)/.test(s)) return 'KR';
  return 'JP';
}

function hxItem(v) {
  const ch = v.channel || {};
  return {
    id: v.id || '',
    title: String(v.title || '').trim(),
    chId: ch.id || v.channel_id || '',
    chName: String(ch.name || '').replace(/【[^】]*】/g, '').trim(),
    views: Math.max(0, Number(v.live_viewers) || 0),
    start: v.start_scheduled || '',       // 예정 시각(UTC ISO)
    actual: v.start_actual || '',         // 실제 시작(UTC ISO)
    status: v.status || '',
    type: v.type || '',
    branch: hxBranch(ch.suborg),
    photo: ch.photo || '',
    org: ch.org || '',
  };
}

async function hxGet(env, path, params) {
  const key = env && env.HOLODEX_API_KEY;
  if (!key) throw new UserError(500, 'no_api_key', '서버에 HOLODEX_API_KEY 가 설정되지 않았습니다.');
  const usp = new URLSearchParams(params);
  const res = await fetch(`${HOLODEX}/${path}?${usp.toString()}`, {
    headers: { 'X-APIKEY': key, 'Accept': 'application/json' },
  });
  let data = null;
  try { data = await res.json(); } catch (e) { /* 아래에서 처리 */ }
  if (!res.ok) {
    const msg = (data && (data.message || data.error)) || `Holodex API 오류 (${res.status})`;
    throw new UserError(res.status === 429 ? 429 : 502, 'holodex_error', String(msg));
  }
  return Array.isArray(data) ? data : [];
}

/* /holodex/live?org=Nijisanji&hours=24&limit=50
   → 지금 생방 + 지정 시간(기본 24시간) 안에 시작하는 예정만, 90초 캐시. */
async function handleHolodex(params, env) {
  const org = (params.get('org') || 'Nijisanji').trim();
  const hours = Math.min(72, Math.max(1, Number(params.get('hours')) || 24));
  const limit = Math.min(100, Math.max(1, Number(params.get('limit')) || HOLODEX_DEFAULT_LIMIT));

  const url = new URL(`https://archive-yt-proxy/holodex/live?org=${encodeURIComponent(org)}&hours=${hours}&limit=${limit}`);
  const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
  const cacheKey = new Request(url.toString(), { method: 'GET' });
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) {
      const res = new Response(hit.body, hit);
      res.headers.set('X-Archive-Cache', 'HIT');
      Object.entries(corsHeaders(env)).forEach(([k, v]) => res.headers.set(k, v));
      return res;
    }
  }

  const [liveRaw, upRaw] = await Promise.all([
    hxGet(env, 'live', { org, limit: String(limit) }),
    hxGet(env, 'live', { org, status: 'upcoming', limit: String(Math.max(limit, 50)) }),
  ]);

  const now = Date.now();
  const until = now + hours * 3600 * 1000;

  const live = liveRaw
    .map(hxItem)
    .filter(v => v.id && v.status === 'live' && v.type !== 'placeholder')
    .sort((a, b) => b.views - a.views);

  const upcoming = upRaw
    .map(hxItem)
    .filter(v => {
      if (!v.id || v.status !== 'upcoming' || v.type === 'placeholder') return false;
      const t = Date.parse(v.start);
      return Number.isFinite(t) && t > now - 10 * 60 * 1000 && t <= until;   // 24시간 뒤 프리챗·예정표는 뺀다
    })
    .sort((a, b) => String(a.start).localeCompare(String(b.start)));

  const body = {
    ok: true,
    org,
    hours,
    fetchedAt: new Date(now).toISOString(),
    counts: { live: live.length, upcoming: upcoming.length },
    live,
    upcoming,
  };
  const res = json(body, 200, env, { 'Cache-Control': `public, max-age=${HOLODEX_TTL}` });
  if (cache) { try { await cache.put(cacheKey, res.clone()); } catch (e) { /* 캐시 실패는 무시 */ } }
  return res;
}

/* ── X(트위터) 트윗 한 건 ──────────────────────────────── */
const FXT = 'https://api.fxtwitter.com';
const X_TTL = 600;              // 초 — 트윗 본문은 잘 안 바뀐다

function xTweetId(params) {
  const raw = (params.get('id') || params.get('url') || params.get('tweet') || '').trim();
  if (!raw) throw new UserError(400, 'missing_tweet', 'id=... 또는 url=https://x.com/.../status/... 중 하나가 필요합니다.');
  if (/^\d{6,25}$/.test(raw)) return raw;
  let u;
  try { u = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw); } catch (e) { throw new UserError(400, 'bad_url', '트윗 주소를 읽을 수 없습니다.'); }
  const host = u.hostname.replace(/^www\./i, '').toLowerCase();
  if (!/(^|\.)(x\.com|twitter\.com|fxtwitter\.com|vxtwitter\.com)$/.test(host)) {
    throw new UserError(400, 'not_x', 'X(트위터) 주소가 아닙니다.');
  }
  const m = u.pathname.match(/\/status(?:es)?\/(\d{6,25})/);
  if (!m) throw new UserError(400, 'no_tweet_id', '이 주소에는 트윗 번호가 없습니다.');
  return m[1];
}

/* 트위터 이미지 주소 크기만 바꾼다 (?name=small|medium|large|orig) */
function xImg(url, size) {
  if (!url) return '';
  try {
    const u = new URL(url);
    u.searchParams.set('name', size);
    return u.toString();
  } catch (e) { return url; }
}

function xPhotosOf(m) {
  const list = (m && (m.photos || m.all)) || [];
  return list.filter(x => x && x.type === 'photo' && x.url).map(x => x.url);
}

function xQuoteOf(q) {
  if (!q || !q.id) return null;
  const a = q.author || {};
  const photos = xPhotosOf(q.media).map(u => xImg(u, 'small'));
  return {
    id: String(q.id),
    url: q.url || '',
    author: String(a.name || '').trim(),
    handle: String(a.screen_name || '').trim(),
    text: String(q.text || '').trim(),
    photo: photos[0] || '',
  };
}

async function handleXTweet(params, env) {
  const id = xTweetId(params);
  const url = new URL(`https://archive-yt-proxy/x/tweet?id=${id}`);
  const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
  const cacheKey = new Request(url.toString(), { method: 'GET' });
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) {
      const res = new Response(hit.body, hit);
      res.headers.set('X-Archive-Cache', 'HIT');
      Object.entries(corsHeaders(env)).forEach(([k, v]) => res.headers.set(k, v));
      return res;
    }
  }

  let r = null;
  try {
    r = await fetch(`${FXT}/i/status/${id}`, { headers: { 'Accept': 'application/json', 'User-Agent': 'archive-web/1.0' } });
  } catch (e) {
    throw new UserError(502, 'x_fetch_failed', '트윗을 가져오지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
  }
  let data = null;
  try { data = await r.json(); } catch (e) { /* 아래에서 처리 */ }
  if (!r.ok || !data || !data.tweet) {
    const st = (data && data.code) || r.status;
    if (st === 404) throw new UserError(404, 'tweet_not_found', '트윗을 찾지 못했습니다. 삭제·비공개 트윗일 수 있어요.');
    throw new UserError(502, 'x_api_error', `트윗을 가져오지 못했습니다. (${st || r.status})`);
  }

  const t = data.tweet;
  const a = t.author || {};
  const media = t.media || null;
  const k = kst(new Date((t.created_timestamp || 0) * 1000).toISOString());
  const photos = xPhotosOf(media);
  const videos = (media && media.videos) || [];
  const vid = videos[0] || null;

  const body = {
    ok: true,
    id: String(t.id || id),
    url: t.url || `https://x.com/i/status/${id}`,
    author: String(a.name || '').trim(),
    handle: String(a.screen_name || '').trim(),
    avatar: String(a.avatar_url || ''),
    date: k ? k.date : '',
    time: k ? k.time : '',
    datetime: k ? k.iso : '',
    text: String(t.text || '').trim(),
    lang: t.lang || '',
    photos: photos.map(u => xImg(u, 'large')),
    photoFull: photos.map(u => xImg(u, 'orig')),
    videoThumb: vid ? String(vid.thumbnail_url || '') : '',
    videoUrl: vid ? String(vid.url || '') : '',
    hasMedia: !!(photos.length || vid),
    quote: xQuoteOf(t.quote),
    fetchedAt: new Date().toISOString(),
  };

  const res = json(body, 200, env, { 'Cache-Control': `public, max-age=${X_TTL}` });
  if (cache) { try { await cache.put(cacheKey, res.clone()); } catch (e) { /* 캐시 실패는 무시 */ } }
  return res;
}

/* ── 본체 ────────────────────────────────────────────────── */

async function handleRequest(request, env) {
  const url = new URL(request.url);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(env) });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return json({ ok: false, error: { code: 'method_not_allowed', message: 'GET 만 지원합니다.' } }, 405, env, { Allow: 'GET, OPTIONS' });
  }

  const params = url.searchParams;

  // X(트위터) 트윗 한 건 — fxtwitter를 서버에서 대신 부른다
  if (/\/x\/tweet\/?$/.test(url.pathname) || params.get('tweet') || params.get('tw')) {
    try {
      return await handleXTweet(params, env);
    } catch (e) {
      return fail(e, env);
    }
  }

  // Holodex 생방·예정 — 키는 서버 시크릿(HOLODEX_API_KEY)으로만 쓴다
  if (/\/holodex\/live\/?$/.test(url.pathname)) {
    try {
      return await handleHolodex(params, env);
    } catch (e) {
      return fail(e, env);
    }
  }

  // 상태 확인: 키가 살아있는지만 본다(1 unit)
  if (params.get('health') === '1') {
    try {
      const d = await ytGet(env, 'channels', { part: 'id', id: 'UCqXxS-9x9Ha_UiH6hG4kh5Q', maxResults: 1 });
      return json({ ok: true, apiKey: 'working', sampleChannel: (d.items && d.items[0] && d.items[0].id) || null }, 200, env);
    } catch (e) {
      return fail(e, env);
    }
  }

  // 이미지 프록시: ?img=<유튜브 아바타 URL> — 캔버스로 대표 색을 뽑을 수 있게 CORS 붙여 그대로 돌려준다
  if (params.get('img')) {
    const raw = params.get('img');
    let u;
    try { u = new URL(raw); } catch (e) { return fail(new UserError(400, 'bad_img', '이미지 주소가 올바르지 않습니다.'), env); }
    if (!/^(yt3\.ggpht\.com|yt3\.googleusercontent\.com|lh3\.googleusercontent\.com)$/i.test(u.hostname)) {
      return fail(new UserError(400, 'img_host', '허용되지 않은 이미지 호스트입니다.'), env);
    }
    const r = await fetch(u.toString(), { cf: { cacheTtl: 86400, cacheEverything: true } });
    if (!r.ok) return fail(new UserError(r.status === 404 ? 404 : 502, 'img_fetch', '이미지를 가져오지 못했습니다.'), env);
    const ct = r.headers.get('content-type') || 'image/jpeg';
    if (!/^image\//i.test(ct)) return fail(new UserError(400, 'img_type', '이미지가 아닙니다.'), env);
    return new Response(r.body, {
      headers: { 'Content-Type': ct, 'Cache-Control': 'public, max-age=86400', ...corsHeaders(env) },
    });
  }

  if (!params.get('q') && !params.get('channelId') && !params.get('url')) {
    return json({
      ok: true,
      name: 'archive-yt-proxy',
      usage: {
        handle: '/?q=@KaminagaTaiga',
        channelId: '/?channelId=UCxTIuegV_Vqx11ctdeezPRQ',
        url: '/?url=https://www.youtube.com/@KaminagaTaiga',
        options: { days: `${DEFAULT_DAYS} (기본 = 전체 기간, 최대 3650)`, maxPages: `${DEFAULT_MAX_PAGES} (기본, 1페이지=50개, 최대 24)`, pageToken: '이어받기 토큰(응답의 nextPageToken)' },
        health: '/?health=1',
      },
    }, 200, env);
  }

  const ttl = Math.max(0, Number(env && env.CACHE_TTL ? env.CACHE_TTL : 1800));
  const cache = (typeof caches !== 'undefined' && caches && caches.default) ? caches.default : null;
  const cacheKey = new Request(url.toString(), { method: 'GET' });
  if (ttl > 0 && cache) {
    const hit = await cache.match(cacheKey);
    if (hit) {
      const res = new Response(hit.body, hit);
      res.headers.set('X-Archive-Cache', 'HIT');
      Object.entries(corsHeaders(env)).forEach(([k, v]) => res.headers.set(k, v));
      return res;
    }
  }

  try {
    const target = parseTarget(params);
    const days = Math.min(3650, Math.max(1, Number(params.get('days')) || DEFAULT_DAYS));
    const maxPages = Math.min(24, Math.max(1, Number(params.get('maxPages')) || DEFAULT_MAX_PAGES));
    const startToken = (params.get('pageToken') || '').trim();

    const channel = await resolveChannel(env, target);
    const now = new Date();
    const from = new Date(now.getTime() - days * 86400000);

    // 1) 업로드 재생목록을 최근 것부터 훑는다 (1 unit / 페이지)
    const found = [];
    const seenIds = new Set();
    let pageToken = startToken;
    let pages = 0;
    let truncated = false;
    let tooOld = false;

    // 재생목록 한 항목을 found 에 넣는다. 이미 있으면 건너뛰고, 기간보다 오래됐으면 'old'.
    const collect = (sn, cd, member) => {
      const vid = cd && cd.videoId;
      if (!vid || seenIds.has(vid)) return '';
      const s = sn || {};
      const title = s.title || '';
      if (title === 'Private video' || title === 'Deleted video') return '';
      const published = (cd && cd.videoPublishedAt) || s.publishedAt || '';
      const d = new Date(published);
      if (!isNaN(d.getTime()) && d < from) return 'old';
      seenIds.add(vid);
      found.push({
        id: vid,
        title,
        publishedAt: published,
        thumb: (s.thumbnails && (s.thumbnails.medium || s.thumbnails.high || s.thumbnails.default) || {}).url || '',
        member: !!member,
      });
      return 'ok';
    };

    while (pages < maxPages) {
      const pl = await ytGet(env, 'playlistItems', {
        part: 'snippet,contentDetails',
        playlistId: channel.uploads,
        maxResults: '50',
        ...(pageToken ? { pageToken } : {}),
      });
      pages++;
      const items = pl.items || [];
      for (const it of items) {
        if (collect(it.snippet, it.contentDetails, false) === 'old') { tooOld = true; break; }
      }
      pageToken = pl.nextPageToken || '';
      if (tooOld || !pageToken) break;
      if (pages >= maxPages && pageToken) truncated = true;
    }

    /* 1b) 멤버십 전용 재생목록(UUMO...)도 함께 읽는다.
       이어받기(pageToken) 호출에서는 건너뛰어 같은 영상이 겹치지 않게 한다.
       재생목록이 없거나 권한이 없으면 API 오류를 삼키고, 그때는 재생목록 RSS(최근 15개)로 보완한다. */
    const umoPlaylist = /^UC[\w-]{22}$/.test(channel.id) ? 'UUMO' + channel.id.slice(2) : '';
    const umo = { playlist: umoPlaylist, tried: false, included: false, source: '', count: 0, error: '' };
    if (umoPlaylist && !startToken) {
      umo.tried = true;
      const uMax = Math.min(4, maxPages);   // subrequest 한도(무료 50) 안에서 4페이지(200개)까지
      try {
        let uTok = '';
        let uPages = 0;
        let uStop = false;
        while (uPages < uMax && !uStop) {
          const pl = await ytGet(env, 'playlistItems', {
            part: 'snippet,contentDetails',
            playlistId: umoPlaylist,
            maxResults: '50',
            ...(uTok ? { pageToken: uTok } : {}),
          });
          uPages++;
          for (const it of (pl.items || [])) {
            if (collect(it.snippet, it.contentDetails, true) === 'old') { uStop = true; break; }
          }
          uTok = pl.nextPageToken || '';
          if (!uTok) break;
        }
        pages += uPages;
        umo.included = true;
        umo.source = 'api';
      } catch (e) {
        umo.error = (e && e.code) || 'error';
        try {
          const feed = await fetch(`https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(umoPlaylist)}`, {
            headers: { 'Accept': 'application/xml,text/xml' },
          });
          if (feed.ok) {
            const xml = await feed.text();
            for (const ent of xml.split('<entry>').slice(1)) {
              const vid = xmlTag(ent, 'yt:videoId');
              if (!vid) continue;
              const title = decodeXml(xmlTag(ent, 'title'));
              const published = xmlTag(ent, 'published');
              const thumb = (ent.match(/<media:thumbnail[^>]*url="([^"]+)"/) || [])[1] || '';
              collect({ title, publishedAt: published, thumbnails: { medium: { url: thumb } } }, { videoId: vid, videoPublishedAt: published }, true);
            }
            umo.included = true;
            umo.source = 'rss';
          }
        } catch (e2) { /* RSS 도 실패하면 없는 셈 친다 */ }
      }
      umo.count = found.filter(v => v.member).length;
    }

    // 2) 영상 길이·실제 방송 시작 시각 (1 unit / 50개) — 멤버십 전용 영상은 API 상세를 건너뛴다
    const detail = new Map();
    for (const ids of chunk(found.filter(v => !v.member).map(v => v.id), 50)) {
      const r = await ytGet(env, 'videos', {
        part: 'contentDetails,liveStreamingDetails,snippet',
        id: ids.join(','),
        maxResults: '50',
      });
      (r.items || []).forEach(v => detail.set(v.id, v));
    }

    const videos = found.map(v => {
      const d = detail.get(v.id) || {};
      const cd = d.contentDetails || {};
      const live = d.liveStreamingDetails || {};
      const sn = d.snippet || {};
      const liveKind = sn.liveBroadcastContent || ''; // live | upcoming | none
      const startRaw = live.actualStartTime || live.scheduledStartTime || null;
      const startK = kst(startRaw);
      const pubK = kst(v.publishedAt);
      const sec = isoDurationToSec(cd.duration);
      return {
        id: v.id,
        title: v.title,
        member: !!v.member,
        mengen: !!v.member,
        src: v.member ? 'mo' : '',
        thumb: v.thumb || (sn.thumbnails && sn.thumbnails.medium && sn.thumbnails.medium.url) || '',
        publishedAt: v.publishedAt,
        publishedDate: pubK ? pubK.date : '',
        publishedTime: pubK ? pubK.time : '',
        startTime: startK ? startK.iso : '',
        date: startK ? startK.date : (pubK ? pubK.date : ''),
        time: startK ? startK.time : '',
        duration: secToHms(sec),
        durationSec: sec,
        durationIso: cd.duration || '',
        live: liveKind === 'live',
        upcoming: liveKind === 'upcoming',
        liveStatus: liveKind || 'none',
        embeddable: cd.embeddable !== false,
      };
    }).sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt)));

    const body = {
      ok: true,
      channel: {
        id: channel.id,
        title: channel.title,
        handle: channel.handle,
        thumbnail: channel.thumbnail,
      },
      range: { days, from: from.toISOString(), to: now.toISOString() },
      count: videos.length,
      truncated,
      pages,
      nextPageToken: truncated ? pageToken : '',
      umo,
      quotaUsed: 1 /*channels*/ + pages /*playlistItems*/ + Math.ceil(found.filter(v => !v.member).length / 50) /*videos*/,
      fetchedAt: now.toISOString(),
      videos,
    };

    const res = json(body, 200, env, ttl > 0 ? { 'Cache-Control': `public, max-age=${ttl}` } : {});
    if (ttl > 0 && cache) {
      try { await cache.put(cacheKey, res.clone()); } catch (e) { /* 캐시 실패는 무시 */ }
    }
    return res;
  } catch (e) {
    return fail(e, env);
  }
}

function xmlTag(xml, name) {
  const m = new RegExp('<' + name + '[^>]*>([\\s\\S]*?)</' + name + '>').exec(xml || '');
  return m ? m[1] : '';
}

function decodeXml(s) {
  return String(s == null ? '' : s)
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
}

export default {
  async fetch(request, env, ctx) {
    return handleRequest(request, env);
  },
};

export { handleRequest, handleHolodex, handleXTweet, xTweetId, parseTarget, isoDurationToSec, secToHms, kst, hxBranch };
