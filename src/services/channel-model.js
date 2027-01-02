/**
 * Channel model helpers: unit membership, aliases, sub-channel matching, and the
 * guest/collab resolution used when rendering cards.
 */

import { CATALOG_LIVER_IDS, MECHA_KO, MV_SHORT_NAMES, SHORT_NAMES, TAB_NAMES, UNIT_MEMBERS } from '../core/constants.js';
import { S } from '../core/store.js';
import { TODAY } from '../core/utils/format.js';
import { catalogChannelById, catalogIdForYt, chOvr, isCatalogLiverId } from './channels.js';
import { isPersonal } from './custom-videos.js';
import { LIVER_DICT, dictLiverExact, dictLiverFor, dictShortKo } from './liver-dict.js';

/* 라이버·채널 표시 이름의 한 규칙 — 사용자 별칭(c.alias) → 한국어 이름(TAB_NAMES → 라이버
   사전 ko → 채널 이름 c.name) → 공식 유닛·영문 표기(SHORT_NAMES: FAC2RS·VOLTACTION·ChroNoiR·
   ROF-MAO·Oriens·RhyZyGy·VΔLZ·Speciale·3SKM) → id.
   개인 라이버 이름이 葛葉·叶 같은 일본어 원문이나 kuzuha 같은 영문 id 로 떨어지지 않게
   카드·상세·헤더·생방 라벨이 모두 이 함수 하나를 쓴다. 유닛은 공식 원문 그대로다. */
export function channelDisplayName(c){
    if (!c) return '';
    const id = c.id || '';
    const alias = String(c.alias || '').trim();
    if (alias) return alias;
    if (TAB_NAMES[id]) return TAB_NAMES[id];
    if (SHORT_NAMES[id]) return SHORT_NAMES[id];
    const nm = String(c.name || '').trim();
    if (c.custom) return nm || id;
    const lv = LIVER_DICT.loaded
      ? (LIVER_DICT.liverByKey.get(id)
        || LIVER_DICT.liverByKey.get(LIVER_DICT.chToKey && LIVER_DICT.chToKey.get(id))
        || dictLiverExact(c.ja, nm))
      : null;
    if (lv && lv.ko) return lv.ko;
    return nm || id;
  }

export function shortName(c){ return channelDisplayName(c); }

/* 보관함 멤버 필터 칩·백업 목록·멀티뷰 목록/시트의 짧은 이름 — 개인 라이버는 TAB_NAMES(마나·하루·타이가·레오…),
   TAB_NAMES 밖의 멀티뷰 참여 멤버는 MV_SHORT_NAMES(히바리·아키라·아유무·리리…), 유닛 채널은 채널 문서 이름(리지지·팍투르즈).
   나머지는 channelDisplayName 그대로. */
const MEMBER_SHORT = { facs: '팍투르즈', rhyzygy: '리지지' };
export function memberShortName(c){
    if (!c) return '';
    const id = c.id || '';
    if (MEMBER_SHORT[id]) return MEMBER_SHORT[id];
    if (TAB_NAMES[id]) return TAB_NAMES[id];
    if (MV_SHORT_NAMES[id]) return MV_SHORT_NAMES[id];
    /* v2.4.5 자동 수집 멤버 — 보강 channels{}(multiview-extra.json)의 짧은 이름(mvShort)을
       라이버 사전 풀네임보다 먼저 쓴다 (amamiya_kokoro → 코코로, takamiya_rion → 리온). */
    if (c.mvShort) return String(c.mvShort);
    return channelDisplayName(c);
  }

export function tabName(c){ return channelDisplayName(c); }

/* 이 기기의 채널(커스텀 미러 yt_… 포함) 이름 — channelDisplayName 과 같은 규칙에,
   커스텀 미러가 카탈로그 기본 라이버면 그 이름표를 빌린다. */
export function myChannelLabel(c){
    if (!c) return '';
    const alias = String(c.alias || '').trim();
    if (alias) return alias;
    const id = c.id || '';
    if (TAB_NAMES[id]) return TAB_NAMES[id];
    if (SHORT_NAMES[id]) return SHORT_NAMES[id];
    const cat = c.custom ? catalogIdForYt(c.channelId || c.ytChannelId || '') : '';
    if (cat && TAB_NAMES[cat]) return TAB_NAMES[cat];
    if (cat && SHORT_NAMES[cat]) return SHORT_NAMES[cat];
    return channelDisplayName(c);
  }

/* YouTube 채널 원문(it.chName — `夜見れな`·`本間ひまわり - Himawari Honma`)이 라이버
   사전의 라이버면 한국어 이름으로, 사전에 없는 외부 채널(`にじさんじ`·`ミューコミVR`)은
   원문 그대로. 앞머리 이름(`夜見れな / ...`·`- 영문명`)까지 정확히 같을 때만 바꾼다. */
export function channelTextName(raw){
    const s = String(raw == null ? '' : raw).trim();
    if (!s) return '';
    if (LIVER_DICT.loaded) {
      const hit = dictLiverExact(s)
        || dictLiverExact(s.split(/\s*[/／]\s*/)[0])
        || dictLiverExact(s.split(/\s*[-–—‐‑‒]\s*/)[0]);
      if (hit && hit.ko) return hit.ko;
    }
    return s;
  }

export function isChannelOn(id){ return (S.fav || []).includes(id); }

/* A custom channel added for a catalog liver (the custom 레오 channel
   `yt_UCcYrL_…` ↔ the built-in `reo`) answers to both ids: the guest index
   (`data/guests/*.json`) and collab entries name the catalog id, while this
   device may only hold the custom channel. */
export function catalogAliasesOf(id){
    if (!id) return [];
    const c = S.chMap[id];
    const cat = c && catalogIdForYt(c.channelId || c.ytChannelId || '');
    return (cat && cat !== id) ? [id, cat] : [id];
  }

/* Is this id one of my switched-on channels? A favourite custom channel also
   stands in for the catalog liver it mirrors (`reo`, `isumi`, …). */
export function isMyChannelOn(id){
    if (!id) return false;
    const fav = S.fav || [];
    if (fav.includes(id)) return true;
    for (let i = 0; i < fav.length; i++) {
      if (fav[i] !== id && catalogAliasesOf(fav[i]).includes(id)) return true;
    }
    return false;
  }

export function unitOf(ch){
    const c = S.chMap[ch];
    if (c && isSubChannel(c) && Array.isArray(c.members) && c.members.length) return [ch].concat(c.members.filter(x => x !== ch));
    const base = (UNIT_MEMBERS[ch] || [ch]).slice();
    if (c && !isSubChannel(c) && c.group) {
      String(c.group).split(/\s*[·・|,]\s*/).forEach(tok => {
        const sub = subChannelOf(tok);
        if (sub && !base.includes(sub.id)) base.push(sub.id);
      });
    }
    return base;
  }

function linkedUnits(memberId){
    const out = new Set();
    S.channels.forEach(c => {
      if (c.id === memberId || !isSubChannel(c)) return;
      if (Array.isArray(c.members) && c.members.includes(memberId)) { out.add(c.id); return; }
      if (c.group) {
        const sub = channelByToken(c.group);
        if (sub && sub.id === memberId) out.add(c.id);
      }
    });
    return Array.from(out);
  }

function chPrefOn(id, key){
    const ov = chOvr[id];
    return !(ov && ov[key] === false);
  }

export function inUnitCalOn(id){ return chPrefOn(id, 'inUnitCal'); }

export function unitScopeOn(id){ return chPrefOn(id, 'unitScope'); }

export function watchUnitIds(ch){
    const c = S.chMap[ch];
    if (c && isSubChannel(c)) {
      const out = new Set(unitOf(ch).slice(1).filter(id => inUnitCalOn(id)));

      S.channels.forEach(pc => {
        if (pc.id === ch || isSubChannel(pc)) return;
        if (unitOf(pc.id).includes(ch) && inUnitCalOn(pc.id)) out.add(pc.id);
      });
      return Array.from(out);
    }
    if (!unitScopeOn(ch)) return [];
    const out = new Set();
    unitOf(ch).forEach(id => { if (id !== ch) out.add(id); });
    linkedUnits(ch).forEach(id => out.add(id));
    return Array.from(out);
  }

export function subChannels(){
    return S.channels.filter(isSubChannel);
  }

export function isSubChannel(c){
    if (!c) return false;
    if (c.custom) return !!c.isUnit;
    /* 다른 프리셋의 기본 라이버(예: ?preset=jjoo 의 kuzuha)도 유닛이 아니라 개인 라이버다 —
       chObj 가 카탈로그에서 빌려 온 메타를 유닛 이름표(ChroNoiR 등)로 오판하지 않게. */
    if (CATALOG_LIVER_IDS.has(c.id) || isCatalogLiverId(c.id)) return false;
    return c.id !== 'collab' && !isPersonal(c.id);
  }

export function normKey(s){ return String(s == null ? '' : s).toLowerCase().replace(/[\s·・.,|/()\[\]-]/g, ''); }

export function subChannelOf(tok){
    const n = normKey(tok);
    if (!n) return null;
    const pool = subChannels();
    return pool.find(c => normKey(c.alias) === n)
        || pool.find(c => normKey(c.unit) === n)
        || pool.find(c => normKey(c.name) === n)
        || pool.find(c => normKey(SHORT_NAMES[c.id]) === n)
        || null;
  }

export function channelByToken(tok){
    const n = normKey(tok);
    if (!n) return null;
    const sub = subChannelOf(tok);
    if (sub) return sub;
    return S.channels.find(c => normKey(c.alias) === n)
        || S.channels.find(c => normKey(c.name) === n)
        || S.channels.find(c => normKey(SHORT_NAMES[c.id]) === n)
        || null;
  }

export function unitLabel(c){
    if (!c) return '';
    if (c.alias) return c.alias;
    if (c.custom) return c.name || '';
    return c.unit || c.name || '';
  }

export function unitTokensOf(c){
    if (!c) return [];
    if (c.group) {
      return String(c.group).split(/\s*[·・|,]\s*/).map(s => s.trim()).filter(tok => !!subChannelOf(tok));
    }
    return subChannels().filter(u => u.id !== c.id && (unitOf(c.id) || []).includes(u.id)).map(unitLabel);
  }

export function relatedSubChannels(mine){
    const pool = subChannels().filter(u => !S.fav.includes(u.id));
    if (!pool.length) return [];
    const want = new Set();
    (mine || []).forEach(c => unitTokensOf(c).forEach(tok => { const sub = subChannelOf(tok); if (sub) want.add(sub.id); }));
    if (S.curCh && S.curCh !== 'all' && !isPersonal(S.curCh) && S.curCh !== 'collab') want.add(S.curCh);
    return pool.filter(u => want.has(u.id)).concat(pool.filter(u => !want.has(u.id)));
  }

function matchAllItem(it){
    const targets = Array.isArray(it.targets) ? it.targets : null;
    if (isMyChannelOn(it.ch)) return true;
    if (targets && targets.some(isMyChannelOn)) return true;
    const meta = S.chMap[it.ch];
    if (meta && meta.isUnit && Array.isArray(meta.members) && meta.members.some(isMyChannelOn)) return true;
    if (meta && meta.group) {
      const sub = channelByToken(meta.group);
      if (sub && isMyChannelOn(sub.id)) return true;
    }
    const related = Array.from(CATALOG_LIVER_IDS).filter(pid => unitOf(pid).includes(it.ch));
    if (related.some(isMyChannelOn)) return true;
    if (Array.isArray(it.guests) && it.guests.some(isMyChannelOn)) return true;
    return false;
  }

/* 지금 보고 있는 채널 화면(S.curCh)에 항목이 걸리는지 보는 필터를 만든다. 목록 한 번을
   거를 때 채널 단위 계산(별칭·유닛 묶음 watchUnitIds)을 항목마다 되풀이하지 않도록
   한 번만 해 둔다 — 한 채널 보기에서 항목 수천 개를 거를 때 이것이 가장 컸다. */
export function itemMatcher(){
    if (S.curCh === 'all') return matchAllItem;
    const curCh = S.curCh;
    const mine = catalogAliasesOf(curCh);
    const units = watchUnitIds(curCh);
    return it => {
      const targets = Array.isArray(it.targets) ? it.targets : null;
      if (targets && targets.some(t => mine.includes(t))) return true;
      if (it.ch === curCh || mine.includes(it.ch) || units.includes(it.ch)) return true;
      /* 커스텀 미러 채널(yt_… ↔ isumi·reo …) 화면에서는 카탈로그 기본 채널 문서의 항목
         (트위캐스 등)도 이 채널 것으로 본다. */
      if (Array.isArray(it.guests) && it.guests.some(g => mine.includes(g))) return true;
      return false;
    };
  }

export function matchItem(it){ return itemMatcher()(it); }

export function chObj(it){
    let meta = it ? S.chMap[it.ch] : null;
    /* 공용 일정은 targets 에 여러 채널을 담을 수 있다 — 이 기기의 프리셋에 ch 가 없으면
       targets 중 아는 채널의 이름·색을 빌려 온다(레오 일정을 기본 reo·커스텀 채널 양쪽에). */
    if (!meta && it && Array.isArray(it.targets)) {
      const tid = it.targets.find(id => S.chMap[id]);
      if (tid) meta = S.chMap[tid];
    }
    /* 다른 프리셋의 기본 채널(예: ?preset=jjoo 의 kuzuha)은 S.chMap 에 없다 —
       카탈로그에서 실제 이름·색을 빌려 와 영문 id·하늘색 폴백으로 떨어지지 않게. */
    if (!meta && it) meta = catalogChannelById(it.ch);
    return meta || {id: it.ch, name: it.ch, color: '#64C8F0', emoji: ''};
  }

function chRank(id){
    const i = S.fav.indexOf(id);
    if (i >= 0) return i;
    const j = S.channels.findIndex(c => c.id === id);
    return 500 + (j < 0 ? 999 : j);
  }

export function coverOf(list){
    if (!list || !list.length) return null;
    return list.slice().sort((a, b) => {
      const ra = chRank(a.ch), rb = chRank(b.ch);
      if (ra !== rb) return ra - rb;
      const da = a.status === 'done' ? 0 : 1, db = b.status === 'done' ? 0 : 1;
      if (da !== db) return da - db;
      return String(b.date || '').localeCompare(String(a.date || ''));
    })[0];
  }

export function guestDisplayName(g){
    let cid = (LIVER_DICT.keyToCh && LIVER_DICT.keyToCh.get(g)) || g;
    const ch = S.chMap[cid] || S.chMap[g];
    if (ch) {
      const alias = String(ch.alias || '').trim();
      if (alias) return alias;
      /* 커스텀 채널(yt_…)이 카탈로그 라이버를 다시 추가한 채널이면 카탈로그 id 로 라벨을 찾는다 */
      const cat = catalogIdForYt(ch.channelId || ch.ytChannelId || '');
      if (!cat || cat === cid || S.chMap[cat]) return channelDisplayName(ch);
      cid = cat;
    }
    if (TAB_NAMES[cid]) return TAB_NAMES[cid];
    const lv = LIVER_DICT.loaded ? (LIVER_DICT.liverByKey.get(cid) || LIVER_DICT.liverByKey.get(LIVER_DICT.chToKey && LIVER_DICT.chToKey.get(cid))) : null;
    if (lv) return lv.ko || lv.ja || g;
    /* 게스트 색인의 카탈로그 채널 id (nagisatrout·usamirito …)는 라이버 사전의 이름·별칭으로 푼다 */
    const lvName = dictLiverFor(cid, g);
    if (lvName) return lvName.ko || lvName.ja || g;
    const catCh = catalogChannelById(cid) || catalogChannelById(g);
    if (catCh) {
      if (catCh.alias) return catCh.alias;
      const lvCat = dictLiverFor(catCh.ja, catCh.name);
      if (lvCat) return lvCat.ko || lvCat.ja || g;
      const catJa = String(catCh.ja || '').trim();
      if (catJa && /[가-힣]/.test(catJa)) return catJa;
      return SHORT_NAMES[cid] || catJa || catCh.name || g;
    }
    return SHORT_NAMES[cid] || SHORT_NAMES[g] || g;
  }

/* 콜라보 출연 배지처럼 여러 이름이 한 줄에 늘어설 때 쓰는 짧은 게스트 이름 —
   사용자 별칭 → TAB_NAMES/SHORT_NAMES(채널 이름표) → 라이버 사전의 짧은 이름
   (dictShortKo: koShort → MECHA_KO → 서양권 EN 첫 토큰) 순으로 고른다. */
export function guestShortName(g){
    if (!g) return '';
    let cid = (LIVER_DICT.keyToCh && LIVER_DICT.keyToCh.get(g)) || g;
    /* 커스텀 미러 채널 id(`yt_<채널ID>`)가 게스트로 적힌 항목은 카탈로그 라이버로 푼다 */
    if (!S.chMap[cid] && /^yt_/.test(g)) {
      const catId = catalogIdForYt(g.slice(3));
      if (catId) cid = catId;
    }
    const ch = S.chMap[cid] || S.chMap[g];
    if (ch) {
      const alias = String(ch.alias || '').trim();
      if (alias) return alias;
      if (TAB_NAMES[cid]) return TAB_NAMES[cid];
      if (SHORT_NAMES[cid]) return SHORT_NAMES[cid];
      const cat = catalogIdForYt(ch.channelId || ch.ytChannelId || '');
      if (cat && cat !== cid) cid = cat;
    }
    if (TAB_NAMES[cid]) return TAB_NAMES[cid];
    const full = guestDisplayName(g);
    if (LIVER_DICT.loaded) {
      const lv = LIVER_DICT.liverByKey.get(cid)
        || LIVER_DICT.liverByKey.get(LIVER_DICT.chToKey && LIVER_DICT.chToKey.get(cid))
        || dictLiverExact(cid, full, g);
      if (lv) return dictShortKo(lv) || lv.ko || full;
    }
    const catCh = catalogChannelById(cid) || catalogChannelById(g);
    if (catCh) {
      if (catCh.alias) return String(catCh.alias).trim();
      const ja = String(catCh.ja || '').trim();
      if (ja && MECHA_KO[ja]) return MECHA_KO[ja];
      if (catCh.id && TAB_NAMES[catCh.id]) return TAB_NAMES[catCh.id];
    }
    return full;
  }

function collabLiversOf(it){
    if (!it) return [];
    const seen = new Set();
    const out = [];
    const addKey = (raw) => {
      if (!raw) return;
      const cid = (LIVER_DICT.keyToCh && LIVER_DICT.keyToCh.get(raw)) || raw;
      const lkey = (LIVER_DICT.chToKey && LIVER_DICT.chToKey.get(cid)) || raw;
      if (seen.has(cid) || seen.has(lkey)) return;
      seen.add(cid);
      seen.add(lkey);
      const name = guestShortName(raw);
      if (name && !out.includes(name)) out.push(name);
    };
    if (it.ch && it.ch !== 'collab') {
      seen.add(it.ch);
      const ownKey = LIVER_DICT.chToKey && LIVER_DICT.chToKey.get(it.ch);
      if (ownKey) seen.add(ownKey);
    }
    if (Array.isArray(it.guests)) it.guests.forEach(addKey);
    const title = String(it.title || '');
    if (title && LIVER_DICT.loaded) {
      for (let i = 0; i < LIVER_DICT.livers.length; i++) {
        const lv = LIVER_DICT.livers[i];
        if (!lv._jaBase) continue;
        if (seen.has(lv.key)) continue;
        const cid = LIVER_DICT.keyToCh && LIVER_DICT.keyToCh.get(lv.key);
        if (cid && seen.has(cid)) continue;
        const hit = lv._jaRe ? lv._jaRe.test(title) : (lv._jaBase.length >= 3 && title.indexOf(lv._jaBase) >= 0);
        if (hit) addKey(lv.key);
      }
    }
    return out;
  }

/* 화면에 띄운 내 채널의 이름 — S.chMap 의 채널이면 myChannelLabel (별칭 → 한국어 이름 →
   커스텀 미러의 카탈로그 이름표), 채널이 없으면 카탈로그 이름표·라이버 사전 이름. */
function myChannelTabName(id){
    if (!id) return '';
    const c = S.chMap[id];
    if (c) return myChannelLabel(c) || id;
    if (TAB_NAMES[id]) return TAB_NAMES[id];
    if (SHORT_NAMES[id]) return SHORT_NAMES[id];
    const cat = catalogChannelById(id);
    return (cat && channelDisplayName(cat)) || id;
  }

/* 이 기기에서 그 항목의 채널(또는 그 라이버를 유튜브 주소로 다시 추가한 커스텀 미러
   채널)에 붙인 사용자 별칭 — 없으면 ''. S.chMap 직접 항목 → 공용 일정 targets →
   카탈로그 id(it.ch)를 같은 유튜브 채널로 다시 추가한 커스텀 미러 순으로 찾는다. */
function localChannelAlias(it){
    if (!it) return '';
    const ids = [it.ch].concat(Array.isArray(it.targets) ? it.targets : []);
    for (let i = 0; i < ids.length; i++) {
      const c = S.chMap[ids[i]];
      const a = String((c && c.alias) || '').trim();
      if (a) return a;
    }
    if (!it.ch) return '';
    const chans = S.channels || [];
    for (let i = 0; i < chans.length; i++) {
      const c = chans[i];
      if (!c || !c.custom) continue;
      if (catalogIdForYt(c.channelId || c.ytChannelId || '') !== it.ch) continue;
      const a = String(c.alias || '').trim();
      if (a) return a;
    }
    return '';
  }

export function chLabel(it){
    const searching = !!(S.query && S.query.trim());
    /* 커스텀 미러 채널(yt_… ↔ isumi·reo …) 화면에서는 카탈로그 기본 채널 문서의 항목
       (트위캐스 등)도 이 채널 이름으로 표시한다. */
    if (S.curCh && S.curCh !== 'all' && it.ch !== S.curCh && catalogAliasesOf(S.curCh).includes(it.ch)) {
      return myChannelTabName(S.curCh);
    }
    if (it.ch === 'collab') {
      const cols = collabLiversOf(it);
      if (cols.length) return '콜라보 · ' + cols.slice(0, 3).join(', ') + (cols.length > 3 ? ` 외 ${cols.length - 3}` : '');
    }
    /* 사용자 별칭(c.alias)이 it.chName 원문보다 먼저 — 별칭을 둔 채널의 항목이
       YouTube 원문 이름으로 덮이지 않게. */
    const base = localChannelAlias(it) || channelTextName(it.chName) || channelDisplayName(chObj(it)) || it.ch;
    if (S.curCh && S.curCh !== 'all' && it.ch !== S.curCh && Array.isArray(it.guests) && it.guests.some(g => catalogAliasesOf(S.curCh).includes(g))) {
      const gn = myChannelTabName(S.curCh);
      return `${base} · ${gn}`;
    }
    if (searching) {
      const cols = collabLiversOf(it);
      if (cols.length) {
        return `${base} · ${cols.slice(0, 3).join(', ')}${cols.length > 3 ? ` 외 ${cols.length - 3}` : ''}`;
      }
    }
    return base;
  }

/* 1분 이하 영상의 쇼츠 예외 — 뮤직비디오·커버·PV·티저·공지·예고·시음·XFD 등은
   60초 이하라도 쇼츠가 아니다. */
const SHORT_EXCEPT_RE = /(?:^|[^a-z])(?:mv|pv)(?:[^a-z]|$)|music\s*video|ミュージックビデオ|ミュージック・ビデオ|歌ってみた|歌わせていただき|커버|カバー|\bcover\b|티저|ティザー|teaser|告知|予告|試聴|xfd/i;

function shortSecs(d){
    const p = String(d || '').split(':').map(Number);
    if (p.length !== 2 || isNaN(p[0]) || isNaN(p[1])) return null;
    return p[0] * 60 + p[1];
  }

function isShort(it){
    /* YouTube 공식 유형(ytType)이 있으면 그걸 먼저 믿는다 — 숨은 재생목록 UUSH(쇼츠만)·
       UULV(라이브 아카이브)·UULF(일반 영상) 중 UUSH 에 있어 100% 쇼츠다. ytType 이 없는
       과거 영상만 아래 추정으로 폴백한다. */
    const ytType = ytTypeOf(it);
    if (ytType) return ytType === 'short';
    /* 수집기가 쇼츠로 판별한 영상(`/shorts/{vid}` 200)은 길이와 무관하게 쇼츠다.
       나머지는 60초 이하 + 예외 키워드(MV·歌ってみた·PV·티저·告知 등) 없음이면 쇼츠,
       백필 전 데이터는 기존 표시(수동 표시·#short)를 그대로 본다. */
    if (it.isShort === true) return true;
    if (it.manual && it.manualShort) return true;
    const title = it.title || '';
    if (title.toLowerCase().includes('#short')) return true;
    const sec = shortSecs(it.duration);
    if (sec == null || sec > 60) return false;
    return !SHORT_EXCEPT_RE.test(title);
  }

/* YouTube 공식 유형 — 숨은 재생목록 UUSH(쇼츠)·UULV(라이브 아카이브)·UULF(일반 영상)을
   fetch_rss.py 가 읽어 항목에 남긴 `ytType: 'short' | 'live' | 'video'`. 값이 없으면 ''. */
export function ytTypeOf(it){
    const t = it && it.ytType;
    return (t === 'short' || t === 'live' || t === 'video') ? t : '';
  }

/* 공식 라이브 아카이브(UULV) — 실제 생방의 다시보기다 (편집 영상·커버 UULF 와 구분). */
export function isLiveArchive(it){ return ytTypeOf(it) === 'live'; }

function isPerfCover(it){

    if (!/演奏切り抜き|演奏切抜き/.test(it.title || '')) return false;
    const sec = shortSecs(it.duration);
    return sec != null && sec > 65;
  }

function isClip(it){
    if (it.kind === 'clip' || it.manualClip) return true;
    if (isPerfCover(it)) return false;
    return /切り抜き|切抜き|きりぬき|切りぬき|きり抜き/.test(it.title || '');
  }

export { isShort, isClip };

export function isShortOrClip(it){ return isShort(it) || isClip(it); }

/* 오늘 날짜 항목의 시작 시각(KST HH:MM)이 이미 지났는지 — 지났으면 예정이 아니다.
   시작 시각이 비어 있는 당일 항목은 예정 대기소가 아니라 이미 올라온 영상(RSS raw)이라
   예정으로 보지 않는다. */
function todayStartPassed(it, now){
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(it.time || '').trim());
    if (!m) return true;
    const n = now instanceof Date ? now : new Date();
    return (Number(m[1]) * 60 + Number(m[2])) <= (n.getHours() * 60 + n.getMinutes());
  }

export function isUpcoming(it, now){
    if (!it || it.isCustom) return false;
    if (it.manual) return !!(it.date && !it.duration && it.date > TODAY);
    if (it.duration || !it.date || it.date < TODAY) return false;
    if (it.date > TODAY) return true;
    return !todayStartPassed(it, now);
  }
