/**
 * 공용 예정 일정 수정·삭제 Pages Function 테스트 — functions/api/schedules.js
 *
 * GitHub API 를 가짜 fetch 로 흉내 내고, Origin 제한 · 스키마 검증 · id 확인 ·
 * workflow_dispatch(schedule-edit.yml) 호출 내용을 확인한다.
 *
 * Run: npm test  (node scripts/test-schedules-api.mjs)
 */
import { onRequestOptions, onRequestPost, validatePayload, applyScheduleUpdate, youtubeVideoId } from '../functions/api/schedules.js';

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra ? ` — ${extra}` : ''));
}

const ORIGIN = 'https://niji-arc-2629.pages.dev';

/* ── 가짜 GitHub API ──────────────────────────────────────── */
let fileText = '';
const ghCalls = [];
let dispatchStatus = 204;
let readStatus = 200;

function resetFile(list){
  fileText = JSON.stringify(list, null, 2) + '\n';
  ghCalls.length = 0;
  dispatchStatus = 204;
  readStatus = 200;
}

globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  const method = String(init.method || 'GET').toUpperCase();
  ghCalls.push({ url: u, method, headers: init.headers || {}, body: init.body || '' });
  if (u.startsWith('https://api.github.com/repos/harumana/Archive/contents/data/schedules.json')) {
    if (readStatus !== 200) return new Response('{}', { status: readStatus });
    const content = Buffer.from(fileText, 'utf8').toString('base64');
    return new Response(JSON.stringify({ sha: 'sha-0', content, encoding: 'base64' }), { status: 200 });
  }
  if (u === 'https://api.github.com/repos/harumana/Archive/actions/workflows/schedule-edit.yml/dispatches') {
    if (method !== 'POST') return new Response('{}', { status: 405 });
    if (dispatchStatus !== 204) return new Response(JSON.stringify({ message: 'nope' }), { status: dispatchStatus });
    return new Response(null, { status: 204 });
  }
  return new Response('{}', { status: 404 });
};

function makeRequest(body, opts = {}){
  const headers = {};
  if (opts.origin !== null) headers['Origin'] = opts.origin === undefined ? ORIGIN : opts.origin;
  headers['Content-Type'] = 'application/json';
  return new Request('https://niji-arc-2629.pages.dev/api/schedules', {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function call(body, opts = {}){
  const env = opts.token === null ? {} : { GITHUB_TOKEN: opts.token === undefined ? 'gh-test-token' : opts.token };
  const res = await onRequestPost({ request: makeRequest(body, opts), env });
  let data = null;
  try { data = await res.json(); } catch (e) {}
  return { status: res.status, data, res };
}

function dispatches(){
  return ghCalls.filter(c => c.url.endsWith('/actions/workflows/schedule-edit.yml/dispatches')).map(c => {
    const b = JSON.parse(c.body);
    return Object.assign({ ref: b.ref, payload: JSON.parse(Buffer.from(b.inputs.payload, 'base64').toString('utf8')) }, { auth: c.headers.Authorization });
  });
}

const BASE = [
  {
    id: 'sched_20261223_2000_taiga_sf6', ch: 'taiga', targets: ['taiga'],
    date: '2026-12-23', time: '20:00', title: '제6회 밀리시라 스파6 챌린지',
    summary: '12/23(수) 20:00 출연', matchKeywords: ['スト６', '스파6'],
    url: 'https://www.youtube.com/live/lW-NJl2AYPQ', videoId: 'lW-NJl2AYPQ',
    isLive: true, durationSec: 3600, kind: 'etc', isCustom: true, isSchedule: true
  },
  {
    id: 'sched_20261231_2000_nijigaku24', ch: 'mana', targets: ['mana'],
    date: '2026-12-31', time: '20:00', title: '학원24시 체육제', summary: '송년 방송',
    matchKeywords: ['24時間'], kind: 'event', isCustom: true, isSchedule: true
  },
];

/* ── 1. Origin 제한 ───────────────────────────────────────── */
resetFile(BASE);
let r = await call({ action: 'delete', id: BASE[0].id }, { origin: 'https://evil.example' });
ok(r.status === 403 && r.data.error === 'forbidden_origin', '1-1 다른 Origin 403');
ok(ghCalls.length === 0, '1-2 거절된 요청은 GitHub 를 부르지 않음');
r = await call({ action: 'delete', id: BASE[0].id }, { origin: null });
ok(r.status === 403 && r.data.error === 'forbidden_origin', '1-3 Origin 없음 403');
r = await call({ action: 'delete', id: BASE[0].id }, { origin: 'https://niji-arc-2629.pages.dev.evil.com' });
ok(r.status === 403, '1-4 주소가 살짝 다른 Origin 403');
r = await call({ action: 'delete', id: BASE[0].id }, { origin: 'http://localhost:5173' });
ok(r.status === 200 && r.data.ok === true, '1-5 로컬 개발 Origin 허용');

/* ── 2. 환경 설정 · 본문 ──────────────────────────────────── */
resetFile(BASE);
r = await call({ action: 'delete', id: BASE[0].id }, { token: null });
ok(r.status === 500 && r.data.error === 'server_misconfigured', '2-1 GITHUB_TOKEN 없으면 500 server_misconfigured');
r = await call('{not json');
ok(r.status === 400 && r.data.error === 'bad_json', '2-2 깨진 JSON 400');
r = await call({ action: 'create', id: BASE[0].id });
ok(r.status === 400 && r.data.error === 'bad_action', '2-3 create 같은 모르는 action 400');
r = await call({ action: 'delete', id: '../etc/passwd' });
ok(r.status === 400 && r.data.error === 'invalid_id', '2-4 이상한 id 400');
r = await call({ action: 'update', id: BASE[0].id, date: '2026-12-23', time: '20:00', title: '   ' });
ok(r.status === 400 && r.data.error === 'invalid_title', '2-5 빈 제목 400');
r = await call({ action: 'update', id: BASE[0].id, date: '2026-13-40', time: '20:00', title: 'ok' });
ok(r.status === 400 && r.data.error === 'invalid_date', '2-6 잘못된 날짜 400');
r = await call({ action: 'update', id: BASE[0].id, date: '2026-12-23', time: '99:99', title: 'ok' });
ok(r.status === 400 && r.data.error === 'invalid_time', '2-7 잘못된 시각 400');
r = await call({ action: 'update', id: BASE[0].id, date: '2026-12-23', time: '20:00', title: 'ok', videoId: 'too-short' });
ok(r.status === 400 && r.data.error === 'invalid_video_id', '2-8 잘못된 videoId 400');
r = await call({ action: 'update', id: BASE[0].id, date: '2026-12-23', time: '20:00', title: 'ok', url: 'javascript:alert(1)' });
ok(r.status === 400 && r.data.error === 'invalid_url', '2-9 javascript: url 400');
r = await call({ action: 'update', id: BASE[0].id, date: '2026-12-23', time: '20:00', title: 'ok', summary: 'x'.repeat(1001) });
ok(r.status === 400 && r.data.error === 'invalid_summary', '2-10 메모 1000자 초과 400');
ok(dispatches().length === 0, '2-11 잘못된 요청은 워크플로를 깨우지 않음');

/* ── 3. 수정 ──────────────────────────────────────────────── */
resetFile(BASE);
const updBody = {
  action: 'update', id: BASE[0].id,
  date: '2026-12-24', time: '21:30', title: '제6회 밀리시라 스파6 챌린지 (변경)',
  videoId: 'abcdefghijk', url: 'https://youtu.be/abcdefghijk', summary: '새 메모',
  ch: 'hacked', isLive: true, durationSec: 1, isSchedule: false,
};
r = await call(updBody);
ok(r.status === 200 && r.data.ok === true && r.data.action === 'update' && r.data.queued === true, '3-1 수정 200 queued');
let it = r.data.item;
ok(it.date === '2026-12-24' && it.time === '21:30', '3-2 응답 item 날짜·시각 반영');
ok(it.title === '제6회 밀리시라 스파6 챌린지 (변경)' && it.summary === '새 메모', '3-3 응답 item 제목·메모 반영');
ok(it.videoId === 'abcdefghijk' && it.url === 'https://youtu.be/abcdefghijk', '3-4 응답 item 영상 링크 반영');
ok(it.ch === 'taiga' && JSON.stringify(it.targets) === '["taiga"]' && JSON.stringify(it.matchKeywords) === '["スト６","스파6"]', '3-5 응답 item 나머지 필드 보존');
ok(it.isSchedule === true && it.kind === 'etc' && it.isCustom === true, '3-6 허용 안 한 필드(isSchedule 등)는 못 바꿈');
ok(it.isLive === undefined && it.durationSec === undefined, '3-7 영상이 바뀌면 예전 생방 상태·길이 제거');
ok(JSON.parse(fileText)[0].title === BASE[0].title, '3-8 서버 함수는 파일을 직접 쓰지 않음(커밋은 워크플로)');
let ds = dispatches();
ok(ds.length === 1 && ds[0].ref === 'main', '3-9 workflow_dispatch 한 번, ref main');
ok(ds[0].auth === 'Bearer gh-test-token', '3-10 서버 토큰으로 dispatch');
ok(JSON.stringify(ds[0].payload) === JSON.stringify({ action: 'update', id: BASE[0].id, date: '2026-12-24', time: '21:30', title: '제6회 밀리시라 스파6 챌린지 (변경)', videoId: 'abcdefghijk', url: 'https://youtu.be/abcdefghijk', summary: '새 메모' }), '3-11 dispatch payload 는 허용 필드만');
ok(r.res.headers.get('Access-Control-Allow-Origin') === ORIGIN && r.res.headers.get('Cache-Control') === 'no-store', '3-12 응답 헤더(Origin·no-store)');

/* 같은 영상이면 isLive·durationSec 유지 */
resetFile(BASE);
r = await call({ action: 'update', id: BASE[0].id, date: '2026-12-23', time: '20:00', title: '제목만 수정', videoId: 'lW-NJl2AYPQ', url: 'https://www.youtube.com/live/lW-NJl2AYPQ', summary: BASE[0].summary });
ok(r.status === 200 && r.data.item.title === '제목만 수정', '3-13 같은 영상으로 제목만 수정');
ok(r.data.item.isLive === true && r.data.item.durationSec === 3600, '3-14 같은 영상이면 생방 상태·길이 유지');
r = await call({ action: 'update', id: BASE[0].id, date: '2026-12-23', time: '20:00', title: '링크 지움', videoId: '', url: '', summary: BASE[0].summary });
ok(r.status === 200 && r.data.item.videoId === undefined && r.data.item.url === undefined, '3-15 링크 비우면 videoId·url 제거');
ok(r.data.item.isLive === undefined && r.data.item.durationSec === undefined, '3-16 링크 비우면 생방 상태·길이 제거');

/* 시각 '미정' · 제목 속 기호 허용 */
resetFile(BASE);
r = await call({ action: 'update', id: BASE[1].id, date: '2027-01-01', time: '미정', title: '새해 첫 방송 【雑談】', videoId: '', url: '', summary: '1/1 예정' });
ok(r.status === 200 && r.data.item.time === '미정', '3-17 시각 "미정" 수정 허용');

/* 없는 id */
resetFile(BASE);
r = await call({ action: 'update', id: 'sched_nope', date: '2026-12-23', time: '20:00', title: 'ok' });
ok(r.status === 404 && r.data.error === 'not_found', '3-18 없는 id 수정 404');
ok(dispatches().length === 0, '3-19 없는 id 는 dispatch 안 함');

/* ── 4. 삭제 ──────────────────────────────────────────────── */
resetFile(BASE);
r = await call({ action: 'delete', id: BASE[0].id });
ok(r.status === 200 && r.data.ok === true && r.data.action === 'delete' && r.data.id === BASE[0].id && r.data.queued === true, '4-1 삭제 200');
ds = dispatches();
ok(ds.length === 1 && JSON.stringify(ds[0].payload) === JSON.stringify({ action: 'delete', id: BASE[0].id }), '4-2 삭제 dispatch payload');
r = await call({ action: 'delete', id: BASE[0].id });
ok(r.status === 200 && dispatches().length === 2, '4-3 같은 삭제 요청은 매번 dispatch(워크플로가 최신 파일에서 처리)');
resetFile(BASE);
r = await call({ action: 'delete', id: 'sched_gone' });
ok(r.status === 404 && r.data.error === 'not_found', '4-4 없는 id 삭제 404');

/* ── 5. GitHub 실패 처리 ──────────────────────────────────── */
resetFile(BASE);
readStatus = 403;
r = await call({ action: 'delete', id: BASE[0].id });
ok(r.status === 502 && r.data.error === 'read_failed', '5-1 파일 읽기 실패 502 read_failed');
resetFile(BASE);
dispatchStatus = 403;
r = await call({ action: 'delete', id: BASE[0].id });
ok(r.status === 502 && r.data.error === 'dispatch_failed', '5-2 dispatch 실패 502 dispatch_failed');

/* ── 6. 순수 함수 ─────────────────────────────────────────── */
ok(youtubeVideoId('https://www.youtube.com/watch?v=IZicbqra1Sc&t=1') === 'IZicbqra1Sc', '6-1 youtubeVideoId watch');
ok(youtubeVideoId('https://youtu.be/lW-NJl2AYPQ') === 'lW-NJl2AYPQ', '6-2 youtubeVideoId youtu.be');
ok(youtubeVideoId('https://x.com/a/status/1') === '', '6-3 youtubeVideoId X 링크');
ok(validatePayload(null).error === 'bad_request', '6-4 validatePayload null');
ok(validatePayload({ action: 'delete', id: 'a b' }).error === 'invalid_id', '6-5 id 공백 거절');
const applied = applyScheduleUpdate({ id: 'x', ch: 'mana', title: 't' }, { date: '2026-12-24', time: '', title: 'n', summary: '', videoId: '', url: '' });
ok(applied.ch === 'mana' && applied.title === 'n' && applied.url === undefined && applied.videoId === undefined, '6-6 applyScheduleUpdate 빈 링크 정리');

/* ── 7. OPTIONS ──────────────────────────────────────────── */
let opt = await onRequestOptions({ request: new Request('https://niji-arc-2629.pages.dev/api/schedules', { method: 'OPTIONS', headers: { Origin: ORIGIN } }) });
ok(opt.status === 204 && opt.headers.get('Access-Control-Allow-Origin') === ORIGIN && opt.headers.get('Access-Control-Allow-Methods').includes('POST'), '7-1 OPTIONS 허용 Origin');
opt = await onRequestOptions({ request: new Request('https://niji-arc-2629.pages.dev/api/schedules', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }) });
ok(opt.status === 403, '7-2 OPTIONS 다른 Origin 403');

if (fail.length) {
  console.error(`✗ schedules api: ${fail.length} failed, ${pass} passed`);
  fail.forEach(f => console.error('  FAIL ' + f));
  process.exit(1);
}
console.log(`✓ schedules api: ${pass} passed`);
