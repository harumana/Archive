/**
 * Liver dictionary: official names, colours, avatars, units, and search across
 * the full catalog of 268 Nijisanji members.
 */

import { resetSearchTermsCache } from './search.js';
import { APP_VERSION, MECHA_KO, SHORT_NAMES } from '../core/constants.js';
import { S } from '../core/store.js';
import { fetchJSON } from './api.js';
import { normName } from './x-post.js';

export const LIVER_DICT = {
    loaded: false, updated: '',
    livers: [], units: [],
    retired: new Set(),
    liverByKey: new Map(), liverByName: new Map(),
    unitByKey: new Map(), unitByName: new Map(),
    koHeadAmbiguous: new Set()
  };

function dictRowNames(it){
    return [it.key, it.ja, it.ko, it.en].concat(it.aliases || []).filter(Boolean).map(normName).filter(Boolean);
  }

function setLiverDict(doc){
    const livers = (doc && Array.isArray(doc.livers)) ? doc.livers.filter(x => x && x.key) : [];
    const units = (doc && Array.isArray(doc.units)) ? doc.units.filter(x => x && x.key) : [];
    LIVER_DICT.livers = livers;
    LIVER_DICT.units = units;
    LIVER_DICT.updated = String((doc && doc.updated) || '');
    LIVER_DICT.liverByKey = new Map();
    LIVER_DICT.liverByName = new Map();
    LIVER_DICT.liverByYt = new Map();
    LIVER_DICT.unitByKey = new Map();
    LIVER_DICT.unitByName = new Map();
    LIVER_DICT.keyToCh = new Map();
    LIVER_DICT.chToKey = new Map();
    /* liverByYt names the liver a youtube channel belongs to. A youtube id
       several livers share, or one that is a unit's channel, names no single
       liver — lueur_facteur·robuste_facteur both carry the FAC2RS unit
       channel — so those ids stay out of the map instead of resolving to the
       first member. */
    const ytCount = new Map();
    livers.forEach(it => { if (it.yt) ytCount.set(it.yt, (ytCount.get(it.yt) || 0) + 1); });
    const unitYts = new Set(units.map(u => u && u.yt).filter(Boolean));
    const ownLiverYt = it => !!it.yt && ytCount.get(it.yt) === 1 && !unitYts.has(it.yt);
    /* 짧은 이름으로 쓸 때 겹치는 이름(예: 나기사)은 잘라 쓰지 않는다 — ko 첫 토큰이
       두 명 이상에게 같은 라이버가 있으면 그 토큰을 모호한 이름으로 표시한다. */
    const koHeadCounts = new Map();
    livers.forEach(it => {
      const ko = String(it.ko || '').trim();
      if (!ko || ko.indexOf(' ') < 0) return;
      const head = ko.split(/\s+/)[0];
      koHeadCounts.set(head, (koHeadCounts.get(head) || 0) + 1);
    });
    LIVER_DICT.koHeadAmbiguous = new Set(
      Array.from(koHeadCounts.entries()).filter(([, n]) => n > 1).map(([head]) => head)
    );
    livers.forEach(it => {
      it._names = dictRowNames(it);
      const jaBase = String(it.ja || '').replace(/[（(][^）)]*[）)]\s*$/, '').trim();
      it._jaBase = jaBase;
      if (jaBase && jaBase.length <= 2) {
        const escRe = jaBase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        it._jaRe = new RegExp('(?:^|[\\s/／・,、&＆×x＋+【\\[「『(（])' + escRe + '(?:$|[\\s/／・,、&＆×x＋+】\\]」』)）])');
      } else {
        it._jaRe = null;
      }
      LIVER_DICT.liverByKey.set(it.key, it);
      if (ownLiverYt(it) && !LIVER_DICT.liverByYt.has(it.yt)) LIVER_DICT.liverByYt.set(it.yt, it);
      it._names.forEach(n => { if (!LIVER_DICT.liverByName.has(n)) LIVER_DICT.liverByName.set(n, it); });
      if (!it.units) it.units = [];
    });
    Object.keys(SHORT_NAMES).forEach(cid => {
      if (cid === 'collab') return;
      const lv = LIVER_DICT.liverByName.get(normName(SHORT_NAMES[cid]));
      if (lv && lv.key) {
        if (!LIVER_DICT.keyToCh.has(lv.key)) LIVER_DICT.keyToCh.set(lv.key, cid);
        if (!LIVER_DICT.chToKey.has(cid)) LIVER_DICT.chToKey.set(cid, lv.key);
      }
    });
    units.forEach(it => {
      it._names = dictRowNames(it);
      LIVER_DICT.unitByKey.set(it.key, it);
      it._names.forEach(n => { if (!LIVER_DICT.unitByName.has(n)) LIVER_DICT.unitByName.set(n, it); });
      if (!it.members) it.members = [];
    });
    LIVER_DICT.retired = new Set(livers.filter(it => it.graduated).map(it => it.key));
    LIVER_DICT.loaded = livers.length > 0;
    resetSearchTermsCache();
  }

export function isRetiredLiver(it){
    return !!(it && (it.graduated || (it.key && LIVER_DICT.retired.has(it.key))));
  }

export async function loadLiverDict(){
    try {
      const doc = await fetchJSON('data/nijisanji-livers.json?v=' + APP_VERSION);
      setLiverDict(doc);
    } catch (e) {
      console.warn('liver dict load fail', e);
    }
  }

export function dictLiverFor(...names){
    if (!LIVER_DICT.loaded) return null;
    const list = [];
    names.forEach(n => {
      const s = String(n == null ? '' : n).trim();
      if (!s) return;
      list.push(normName(s), normName(s.replace(/^(off|c|unit|yt_):/, '')));
    });
    const flat = list.filter(Boolean);
    for (const n of flat) { const hit = LIVER_DICT.liverByName.get(n); if (hit) return hit; }

    for (const n of flat) {
      if (n.length < 3) continue;
      for (const it of LIVER_DICT.livers) {
        if (it._names.some(c => c.length >= 3 && (n.includes(c) || c.includes(n)))) return it;
      }
    }
    return null;
  }

/* 여러 표기 중 라이버 사전에 정확히 있는 것 하나 — 표시 이름 변환 전용(부분 일치 없음).
   자유 문장처럼 생긴 채널 원문(`戌亥とこ -Inui Toko`·`린도 미코토`)이 엉뚱한 라이버로
   넘어가지 않게 전체 이름이 정확히 같을 때만 찾는다. */
export function dictLiverExact(...names){
    if (!LIVER_DICT.loaded) return null;
    for (const raw of names) {
      const n = normName(raw);
      if (!n) continue;
      const hit = LIVER_DICT.liverByName.get(n);
      if (hit) return hit;
    }
    return null;
  }

/* 라이버의 짧은 콜라보·게스트 표시 이름 — 1) 사전에 확정한 koShort 를 최우선으로,
   2) 기존 메카 이름표(MECHA_KO: 山田龍一郎→야마다, 不破湊→후와 …), 3) 서양권 EN 이름
   (ja 가 라틴 문자)만 공백 앞 첫 토큰을 쓴다 — aliases 에 독립 별칭으로 등록돼 있고
   2자 이상이며 다른 라이버와 겹치지 않을 때만. 일본어 이름(かな·한자)은 성이 앞이라
   첫 토큰을 떼지 않고 koShort/MECHA_KO 가 없으면 ko 풀네임 그대로 둔다. */
export function dictShortKo(lv){
    if (!lv) return '';
    if (lv.koShort) return String(lv.koShort).trim();
    const ko = String(lv.ko || '').trim();
    if (!ko) return lv.ja || lv.en || lv.key || '';
    if (lv.ja && MECHA_KO[lv.ja]) return MECHA_KO[lv.ja];
    if (ko.indexOf(' ') < 0) return ko;
    const ja = String(lv.ja || '');
    if (!ja || /[^\x00-\x7f]/.test(ja)) return ko;
    const head = ko.split(/\s+/)[0];
    const aliases = Array.isArray(lv.aliases) ? lv.aliases : [];
    if (head.length >= 2 && aliases.includes(head) && !LIVER_DICT.koHeadAmbiguous.has(head)) return head;
    return ko;
  }

export function dictUnitFor(...names){
    if (!LIVER_DICT.loaded) return null;
    const flat = names.filter(Boolean).map(normName).filter(Boolean);
    for (const n of flat) {
      const hit = LIVER_DICT.unitByName.get(n) || LIVER_DICT.unitByKey.get(String(n));
      if (hit) return hit;
    }
    for (const n of flat) {
      if (n.length < 3) continue;
      for (const it of LIVER_DICT.units) {
        if (it._names.some(c => c.length >= 3 && (n.includes(c) || c.includes(n)))) return it;
      }
    }
    return null;
  }

export function dictLabel(it, unit){
    if (!it) return '';
    if (unit) return it.en || it.ko || it.ja || it.key;
    return it.ko || it.en || it.ja || it.key;
  }

export function dictUnitChannelId(u){
    if (!u) return '';
    const chans = S.channels || [];
    if (u.yt) {
      const byYt = chans.find(c => c && c.ytChannelId === u.yt);
      if (byYt) return byYt.id;
    }
    const byKey = chans.find(c => c && c.id === u.key);
    if (byKey) return byKey.id;
    const names = (u._names || []).filter(n => n.length >= 3);
    const byName = chans.find(c => {
      if (!c) return false;
      return [c.ja, c.name, c.alias].filter(Boolean).map(normName).some(n => names.includes(n));
    });
    return byName ? byName.id : u.key;
  }

export function dictUnitOfLiver(liverKey, liverName){
    const l = dictLiverFor(liverKey, liverName);
    if (!l || !l.units || !l.units.length) return null;
    return LIVER_DICT.unitByKey.get(l.units[0]) || null;
  }

export function dictSearch(q, kind){
    const nq = normName(q || '');
    const pool = kind === 'unit' ? LIVER_DICT.units : LIVER_DICT.livers;
    const rows = [];
    pool.forEach(it => {
      const names = it._names || [];
      let score = -1;
      if (!nq) score = 4;
      else if (names.includes(nq)) score = 0;
      else if (names.some(n => n.startsWith(nq))) score = 1;
      else if (names.some(n => n.includes(nq))) score = 2;
      if (score < 0) return;
      rows.push({it, score});
    });
    rows.sort((a, b) => (a.score - b.score)
      || String(a.it.ko || a.it.en || '').localeCompare(String(b.it.ko || b.it.en || ''), 'ko'));
    return rows.map(x => x.it);
  }
