/**
 * 공용 예정 일정(data/schedules.json) 수정·삭제 요청.
 *
 * 브라우저에는 GitHub 토큰이 없다. 같은 주소의 Cloudflare Pages Function
 * `/api/schedules` 가 서버 쪽 GITHUB_TOKEN 으로 커밋하고, 성공하면 돌려준 일정으로
 * 이 화면의 `S.schedules` 도 바로 맞춘다.
 */

import { S } from '../core/store.js';
import { canonicalizeScheduleItem } from './channels.js';

async function postSchedule(body){
  let res;
  try {
    res = await fetch('/api/schedules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
    });
  } catch (e) {
    const err = new Error('network');
    err.code = 'network';
    throw err;
  }
  let data = null;
  try { data = await res.json(); } catch (e) {}
  if (!res.ok || !data || !data.ok) {
    const err = new Error((data && data.error) || ('http_' + res.status));
    err.code = (data && data.error) || ('http_' + res.status);
    throw err;
  }
  return data;
}

export function updateSharedSchedule(id, payload){
  return postSchedule(Object.assign({ action: 'update', id }, payload));
}

export function deleteSharedSchedule(id){
  return postSchedule({ action: 'delete', id });
}

/** 서버가 돌려준 일정으로 이 화면의 공용 일정 목록을 바로 바꾼다. */
export function applyScheduleUpdateLocal(item){
  if (!item || !item.id) return;
  item = canonicalizeScheduleItem(item);
  const list = Array.isArray(S.schedules) ? S.schedules.slice() : [];
  const i = list.findIndex(x => x && x.id === item.id);
  if (i >= 0) list[i] = item;
  else list.push(item);
  S.schedules = list;
}

export function applyScheduleDeleteLocal(id){
  S.schedules = (Array.isArray(S.schedules) ? S.schedules : []).filter(x => !(x && x.id === id));
}

/** 실패 코드를 화면에 띄울 짧은 말로. */
export function scheduleApiErrorText(err){
  const c = String((err && err.code) || '');
  if (c === 'not_found') return '이미 삭제됐거나 없는 일정이에요';
  if (c === 'network') return '인터넷 연결을 확인해 주세요';
  if (c === 'forbidden_origin' || c === 'http_403') return '지금 주소에서는 저장할 수 없어요';
  if (c === 'server_misconfigured') return '공용 저장 기능이 아직 준비되지 않았어요';
  if (c === 'conflict') return '다른 사람이 방금 고쳤어요. 다시 시도해 주세요';
  if (c.indexOf('invalid_') === 0 || c === 'bad_action' || c === 'bad_request' || c === 'bad_json' || c === 'http_400') {
    return '입력값을 확인해 주세요';
  }
  return '공용 저장에 실패했어요. 잠시 뒤 다시 해보세요';
}
