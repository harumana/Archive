/**
 * 스크랩 제목 표시 정리.
 *
 * X 자동 스크랩 제목 앞에는 `마나 — ` · `[뤼에르] ` 처럼 라이버 이름이 붙어 있어
 * 카드 위 채널 라벨·FAC2RS 멤버 뱃지와 같은 말이 두 번 보인다. 원본 `title` 데이터는
 * 그대로 두고 화면 표시에서만 그 접두사를 뗀다. FAC2RS(팍투르즈)는 공용 채널이라
 * `FAC2RS — ` 와 멤버 이름(`뤼에르` · `로봇스트` · `로봇스트`) 접두사도 함께 뗀다.
 */

import { S } from '../core/store.js';
import { SHORT_NAMES, TAB_NAMES } from '../core/constants.js';
import { FAC2RS_CH_ID, FAC2RS_MEMBERS, isFac2rsItem } from '../core/fac2rs.js';

const FAC2RS_YT_ID = 'UCOlST3jJKEG3RIf_MYha58Q';
const FAC2RS_ALIASES = ['FAC2RS', '팍투르즈', '팩투르즈', '팍퇴르즈'];
const FAC2RS_MEMBER_ALIASES = [
  '뤼에르', '뤼르', '리유르', 'リュール', 'Lueur',
  '로봇스트', '로뷔스트', '로뷰스트', '로뷰', 'ロビュスト', 'Robuste'
];

/** 단독 라이버 채널과 공용 FAC2RS 채널(유튜브 채널 id 공유 포함) 판별. */
export function isFac2rsChannel(ch, item){
  if (!ch) return false;
  if (ch === FAC2RS_CH_ID) return true;
  if (item && isFac2rsItem(item)) return true;
  const c = S.chMap && S.chMap[ch];
  if (!c) return false;
  const yt = c.ytChannelId || c.channelId || '';
  if (yt && yt === FAC2RS_YT_ID) return true;
  return !!(yt && (S.channels || []).some(x => x && x.id === FAC2RS_CH_ID && x.ytChannelId === yt));
}

function escapeRe(s){
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 채널 이름·별칭 하나에서 후보 문자열과 낱말 토막(`하나카고 츠바사` → `츠바사`)을 모은다. */
function addName(set, raw){
  let s = String(raw == null ? '' : raw).trim();
  if (!s) return;
  s = s.replace(/^@/, '').replace(/[【\[［（(][^】\]］）)]*[】\]］）)]/g, ' ');
  s.split(/[\/／|｜]/).forEach(seg => {
    const part = seg.replace(/\s+/g, ' ').trim();
    if (part.length >= 2) set.add(part);
    part.split(/[\s・]+/).forEach(tok => {
      const t = tok.replace(/^[,，.]+|[,，.]+$/g, '').trim();
      if (t.length >= 2) set.add(t);
    });
  });
}

function namesForChannel(ch, item){
  const names = new Set();
  if (!ch) return names;
  const c = S.chMap && S.chMap[ch];
  const ytIds = new Set();
  if (c) {
    [c.alias, c.name, c.ja, c.en, c.ytName, c.handle].forEach(v => addName(names, v));
    if (c.ytChannelId) ytIds.add(c.ytChannelId);
    if (c.channelId) ytIds.add(c.channelId);
  }
  addName(names, TAB_NAMES[ch]);
  addName(names, SHORT_NAMES[ch]);
  /* 같은 유튜브 채널을 쓰는 카탈로그 채널 ↔ 커스텀 채널이 서로의 이름·탭 이름을 나눠 쓴다
     (커스텀 채널 `yt_…`의 스크랩 `레오 — …` ↔ 카탈로그 `reo`, 혹은 그 반대). */
  (S.channels || []).forEach(x => {
    if (!x) return;
    const xy = x.ytChannelId || x.channelId || '';
    const sameCh = x.id === ch;
    const sameYt = !!xy && ytIds.has(xy);
    if (!sameCh && !sameYt) return;
    if (sameYt) ytIds.add(xy);
    [x.alias, x.name, x.ja, x.en, x.ytName, x.handle].forEach(v => addName(names, v));
    addName(names, TAB_NAMES[x.id]);
    addName(names, SHORT_NAMES[x.id]);
  });
  if (isFac2rsChannel(ch, item)) {
    FAC2RS_ALIASES.forEach(n => names.add(n));
    FAC2RS_MEMBER_ALIASES.forEach(n => names.add(n));
    FAC2RS_MEMBERS.forEach(m => addName(names, m.name));
  }
  if (item && item.chName) addName(names, item.chName);
  return names;
}

const MATCHER_CACHE = new Map();

function matcherFor(names){
  const list = Array.from(names).filter(Boolean);
  const key = list.slice().sort().join('\u0001');
  const hit = MATCHER_CACHE.get(key);
  if (hit) return hit;
  const alt = list.sort((a, b) => b.length - a.length).map(escapeRe).join('|');
  const one = `(?:${alt})`;
  const group = `${one}(?:\\s*[·・,，/&+×]\\s*${one})*`;
  /* `[뤼에르] …` · `【마나】 …` */
  const reBracket = new RegExp(`^\\s*[\\[［【(（]\\s*${group}\\s*[\\]］】)）]\\s*`, 'i');
  /* `마나 — …` · `마나 - …` · `마나(서브) — …` — 하이픈은 낱말 사이로 볼 때만(마나-하루 같은 말은 그대로) */
  const reDash = new RegExp(`^\\s*${group}(?:\\s*[（(][^）)]{1,16}[）)])?\\s*(?:[—–―‒−]\\s*|\\s+-\\s*|-\\s+)\\s*`, 'i');
  const entry = [reBracket, reDash];
  if (MATCHER_CACHE.size > 300) MATCHER_CACHE.clear();
  MATCHER_CACHE.set(key, entry);
  return entry;
}

/**
 * 화면에 보여 줄 스크랩 제목 — 맨 앞의 `라이버명 — ` / `[라이버명] ` 접두사만 뗀다.
 * 원본 `title`은 건드리지 않으며, 떼면 빈 문자열이 되는 경우는 그대로 둔다.
 * @param {string} title 원본 제목
 * @param {{ch?:string, chName?:string, targets?:string[]}|string} it 항목(또는 채널 id)
 */
export function stripScrapTitlePrefix(title, it){
  const raw = String(title == null ? '' : title);
  const ch = typeof it === 'string' ? it : (it && it.ch);
  const item = typeof it === 'string' ? { ch } : (it || {});
  if (!raw.trim() || !ch) return raw;
  const names = namesForChannel(ch, item);
  if (!names.size) return raw;
  const [reBracket, reDash] = matcherFor(names);
  let out = raw;
  let changed = false;
  for (let i = 0; i < 3; i++) {
    const cur = out.trim();
    const next = cur.replace(reBracket, '').replace(reDash, '').trim();
    if (!next || next === cur) break;
    out = next;
    changed = true;
  }
  return changed ? out : raw;
}

/* 피드 카드(방송 목록) 전용 — 제목 맨 끝의 본인 크레딧 괄호(`【にじさんじ/緋八マナ】`)를 숨긴다.
   괄호 뒤에 붙은 `#해시태그` 꼬리도 함께 뗀다. 합방 상대가 `&`·`＆` 로 적힌 크레딧은 구분이
   필요해 그대로 두고, 다 떼어 빈 문자열이 되면 원본을 유지한다. 원본 title·상세 시트·검색은 그대로. */
/* 제목이 번역 제목(koTitle)일 때는 `【니지산지/히바치 마나】`·`[…/니지산지]` 처럼 한국어 크레딧·대괄호로
   오므로 한국어 크레딧 이름과 `[…]` 괄호도 함께 본다. */
const CARD_CREDIT_RE = /にじさんじ|NIJISANJI|すぷれあ|스푸레아|스프레아|ROF-MAO|VOLTACTION|VΔLZ|ChroNoiR|Oriens|Dytica|니지산지|오리엔스|크로노아|디티카|로프마오|볼트액션|발츠/i;
const CARD_CREDIT_TAIL_RE = /\s*[【\[]([^】\]]*)[】\]]((?:\s*#[^\s#]+)*)\s*$/;

export function stripCardCreditTitle(title){
    let out = String(title == null ? '' : title);
    if (!out.trim()) return out;
    for (let i = 0; i < 3; i++) {
      const m = CARD_CREDIT_TAIL_RE.exec(out);
      if (!m) break;
      const inner = m[1];
      if (!CARD_CREDIT_RE.test(inner) || /[&＆]/.test(inner)) break;
      const next = out.slice(0, m.index).trim();
      if (!next) break;
      out = next;
    }
    return out;
  }
