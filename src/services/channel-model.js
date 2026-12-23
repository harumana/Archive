/**
 * Channel model helpers: unit membership, aliases, sub-channel matching, and the
 * guest/collab resolution used when rendering cards.
 */

import { CATALOG_LIVER_IDS, SHORT_NAMES, TAB_NAMES, UNIT_MEMBERS } from '../core/constants.js';
import { S } from '../core/store.js';
import { TODAY } from '../core/utils/format.js';
import { catalogChannelById, catalogIdForYt, chOvr } from './channels.js';
import { isPersonal } from './custom-videos.js';
import { LIVER_DICT, dictLiverFor } from './liver-dict.js';

export function shortName(c){
    if (!c) return '';
    if (isSubChannel(c)) return unitLabel(c);
    return (c.alias || SHORT_NAMES[c.id] || c.name) || '';
  }

export function tabName(c){ return (c && (c.alias || TAB_NAMES[c.id] || c.name)) || ''; }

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
    if (CATALOG_LIVER_IDS.has(c.id)) return false;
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

export function matchItem(it){
    const targets = Array.isArray(it.targets) ? it.targets : null;
    if (S.curCh === 'all') {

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
    const mine = catalogAliasesOf(S.curCh);
    if (targets && targets.some(t => mine.includes(t))) return true;
    const list = [S.curCh].concat(watchUnitIds(S.curCh));
    if (list.includes(it.ch)) return true;
    if (it.ch === S.curCh) return true;
    /* 커스텀 미러 채널(yt_… ↔ isumi·reo …) 화면에서는 카탈로그 기본 채널 문서의 항목
       (트위캐스 등)도 이 채널 것으로 본다. */
    if (mine.includes(it.ch)) return true;
    if (watchUnitIds(S.curCh).includes(it.ch)) return true;
    if (Array.isArray(it.guests) && it.guests.some(g => mine.includes(g))) return true;
    return false;
  }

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
      /* 커스텀 채널(yt_…)이 카탈로그 라이버를 다시 추가한 채널이면 카탈로그 id 로 라벨을 찾는다 */
      const cat = catalogIdForYt(ch.channelId || ch.ytChannelId || '');
      if (!cat || cat === cid || S.chMap[cat]) return tabName(ch);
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
      const lvCat = dictLiverFor(catCh.ja, catCh.name);
      if (lvCat) return lvCat.ko || lvCat.ja || g;
      if (catCh.alias) return catCh.alias;
      const catJa = String(catCh.ja || '').trim();
      if (catJa && /[가-힣]/.test(catJa)) return catJa;
      return SHORT_NAMES[cid] || catJa || catCh.name || g;
    }
    return SHORT_NAMES[cid] || SHORT_NAMES[g] || g;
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
      const name = guestDisplayName(raw);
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

/* 화면에 띄운 내 채널의 짧은 이름 — 커스텀 채널(`yt_UC…`)은 카탈로그 기본 id의
   이름표(TAB_NAMES·SHORT_NAMES)를 빌리고, 없으면 채널 이름을 쓴다. */
function myChannelTabName(id){
    if (!id) return '';
    if (TAB_NAMES[id] || SHORT_NAMES[id]) return TAB_NAMES[id] || SHORT_NAMES[id];
    const c = S.chMap[id];
    const cat = c && catalogIdForYt(c.channelId || c.ytChannelId || '');
    if (cat && (TAB_NAMES[cat] || SHORT_NAMES[cat])) return TAB_NAMES[cat] || SHORT_NAMES[cat];
    return (c && (c.alias || c.name)) || id;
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
      if (cols.length) return '콜라보 · ' + cols.slice(0, searching ? 3 : 2).join(', ') + (searching && cols.length > 3 ? ` 외 ${cols.length - 3}` : '');
    }
    const base = it.chName || shortName(chObj(it)) || TAB_NAMES[it.ch] || SHORT_NAMES[it.ch] || it.ch;
    if (S.curCh && S.curCh !== 'all' && it.ch !== S.curCh && Array.isArray(it.guests) && it.guests.some(g => catalogAliasesOf(S.curCh).includes(g))) {
      const gn = myChannelTabName(S.curCh);
      return `${base} · ${gn} 출연`;
    }
    if (searching) {
      const cols = collabLiversOf(it);
      if (cols.length) {
        return `${base} · ${cols.slice(0, 3).join(', ')}${cols.length > 3 ? ` 외 ${cols.length - 3}` : ''}`;
      }
    }
    return base;
  }

function isShort(it){
    /* 수집기가 쇼츠로 판별한 영상(`/shorts/{vid}` 200)은 길이와 무관하게 쇼츠다.
       나머지는 백필 완료 전까지 기존 기준(수동 표시·#short·65초 이하)을 그대로 본다. */
    if (it.isShort === true) return true;
    if (it.manual && it.manualShort) return true;
    const t = (it.title || '').toLowerCase();
    if (t.includes('#short')) return true;
    const p = (it.duration || '').split(':').map(Number);
    return p.length === 2 && !isNaN(p[0]) && !isNaN(p[1]) && (p[0] * 60 + p[1]) <= 65;
  }

function isPerfCover(it){

    if (!/演奏切り抜き|演奏切抜き/.test(it.title || '')) return false;
    const p = (it.duration || '').split(':').map(Number);
    return p.length === 2 && !isNaN(p[0]) && !isNaN(p[1]) && (p[0] * 60 + p[1]) > 65;
  }

function isClip(it){
    if (it.kind === 'clip' || it.manualClip) return true;
    if (isPerfCover(it)) return false;
    return /切り抜き|きりぬき|切りぬき/.test(it.title || '');
  }

export function isShortOrClip(it){ return isShort(it) || isClip(it); }

export function isUpcoming(it){
    if (it.manual) return !it.isCustom && !it.duration && it.date && it.date > TODAY;
    return !it.isCustom && !it.duration && it.date && it.date >= TODAY;
  }
