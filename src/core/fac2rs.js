/**
 * FAC2RS(팍투르즈) 멤버 구분 — 두 멤버(뤼에르 · 로뷔스트)가 유튜브 채널 하나를 같이 써서
 * 제목·본문에 나타난 이름으로 각자 공식 색(#FFBDC2 · #AED8F9)의 점·뱃지를 붙인다.
 * 공식 색은 채널 편집의 팍투르즈 컬러 버튼(v2.2.53)과 같은 값(FAC2RS_MEMBERS).
 */

import { esc } from './utils/format.js';

export const FAC2RS_CH_ID = 'facs';

export const FAC2RS_MEMBERS = [
  { key: 'lueur', name: '뤼에르', color: '#FFBDC2', re: /뤼에르|リュール|Lueur/i },
  { key: 'robuste', name: '로뷔스트', color: '#AED8F9', re: /로봇스트|로뷔스트|ロビュスト|Robuste/i }
];

/** 글(여러 개 이어 붙임)에 이름이 나오면 그 멤버들 — 없으면 빈 배열. */
export function fac2rsMembersIn(...texts){
  const hay = texts.filter(t => typeof t === 'string' && t).join(' ');
  if (!hay) return [];
  return FAC2RS_MEMBERS.filter(m => m.re.test(hay));
}

/** FAC2RS(팍투르즈) 채널 항목인가. */
export function isFac2rsItem(it){
  if (!it) return false;
  if (it.ch === FAC2RS_CH_ID) return true;
  if (Array.isArray(it.targets) && it.targets.includes(FAC2RS_CH_ID)) return true;
  return false;
}

/** 항목의 표시 제목·제목·메모에서 뤼에르·로뷔스트를 찾는다(팍투르즈 항목에서만). */
export function fac2rsMembersOfItem(it, titleText){
  if (!isFac2rsItem(it)) return [];
  const shown = titleText != null ? titleText : (it.koTitle || it.title || '');
  return fac2rsMembersIn(shown, it.title, it.summary);
}

/** FAC2RS 항목 중 멤버가 정확히 한 명만 확인되면 그 멤버 — 채널 이름(FAC2RS) 대신
    그 멤버의 공식 색 뱃지(핑크 뤼에르 · 파랑 로뷔스트)로 표시한다. 둘 다이거나 모르면 null. */
export function fac2rsSoloMember(it, titleText){
  if (!isFac2rsItem(it)) return null;
  const mems = fac2rsMembersOfItem(it, titleText);
  return mems.length === 1 ? mems[0] : null;
}

const PREFIX_RE = /^\s*[\[［(（【]\s*(?:뤼에르|로봇스트|로뷔스트|リュール|ロビュスト|Lueur|Robuste)\s*[\]］)）】]\s*/i;

/** 제목 앞 [뤼에르] / [로봇스트] 머리말 — 뱃지와 겹치지 않게 화면 표시에서만 뗀다(원본은 그대로). */
export function stripFac2rsPrefix(title){
  return String(title || '').replace(PREFIX_RE, '');
}

/** 작은 단색 점 + 짧은 이름 뱃지 (과한 장식 없이). */
export function fac2rsBadgeHtml(members){
  if (!members || !members.length) return '';
  return members.map(m =>
    `<span class="fac-badge" style="--fac:${m.color}"><i class="fac-dot" aria-hidden="true"></i>${esc(m.name)}</span>`).join('');
}

/** 스크랩 탭 필터 칩 — 전체 · 뤼에르 · 로뷔스트 (팍투르즈 채널일 때만 쓴다). */
export function fac2rsFilterHtml(activeKey){
  const cur = activeKey || '';
  const chip = (key, label, color) => `<button type="button" class="fac-chip${cur === key ? ' on' : ''}" data-fac2rs="${key}" aria-pressed="${cur === key ? 'true' : 'false'}">` +
    (color ? `<i class="fac-dot" style="--fac:${color}" aria-hidden="true"></i>` : '') + esc(label) + `</button>`;
  return `<div class="fac-chip-row" role="group" aria-label="FAC2RS 멤버 필터">` +
    chip('', '전체', '') + FAC2RS_MEMBERS.map(m => chip(m.key, m.name, m.color)).join('') + `</div>`;
}
