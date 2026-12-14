/**
 * Live channel matching wired to the app: my channels plus the names the liver
 * dictionary knows for them, cached until either changes.
 *
 * `features/live.js` uses this for broadcasts that are not started on my own
 * channel — a guest slot or a special on the official channel — so they still
 * land in the strip and the sheet.
 */

import { SHORT_NAMES } from '../core/constants.js';
import { buildLiveTitleTokens, matchLiveTitle } from '../core/live-title.js';
import { S } from '../core/store.js';
import { LIVER_DICT } from './liver-dict.js';
import { normName } from './x-post.js';

/** にじさんじ official channel — specials air here for every unit. */
const OFFICIAL_CHANNEL_IDS = new Set(['UCX7YkU9nEeaoZbkVLVajcMg']);

const CACHE_MAX = 400;

let table = null;
let tableSig = '';
const matchCache = new Map();

/* Exact names and channel ids only: the dictionary's fuzzy lookup matches a
   short alias inside a longer name (ROF-MAO contains mao), which is wrong here. */
function dictLiverOf(c){
  const yid = c.ytChannelId || c.channelId;
  if (yid && LIVER_DICT.liverByYt && LIVER_DICT.liverByYt.has(yid)) return LIVER_DICT.liverByYt.get(yid);
  const names = [c.ja, c.name, c.alias, SHORT_NAMES[c.id]];
  for (const n of names) {
    const hit = LIVER_DICT.liverByName.get(normName(n));
    if (hit) return hit;
  }
  return null;
}

function dictUnitOf(c){
  const yid = c.ytChannelId || c.channelId;
  if (yid) {
    const byYt = LIVER_DICT.units.find(u => u && u.yt && u.yt === yid);
    if (byYt) return byYt;
  }
  const names = [c.ja, c.name, c.alias, SHORT_NAMES[c.id]];
  for (const n of names) {
    const hit = LIVER_DICT.unitByName.get(normName(n));
    if (hit) return hit;
  }
  return null;
}

function dictNamesOf(c){
  const out = [];
  if (!LIVER_DICT.loaded || !c) return out;
  const lv = dictLiverOf(c);
  if (lv) {
    [lv.ja, lv.en, lv.ko].forEach(n => { if (n) out.push(n); });
    (lv.aliases || []).forEach(n => out.push(n));
  }
  const un = dictUnitOf(c);
  if (un) {
    [un.ja, un.en, un.ko].forEach(n => { if (n) out.push(n); });
    (un.aliases || []).forEach(n => out.push(n));
    /* A unit special often names one member instead of the unit. */
    (un.members || []).forEach(key => {
      const m = LIVER_DICT.liverByKey.get(key);
      if (!m) return;
      [m.ja, m.en].forEach(n => { if (n) out.push(n); });
    });
  }
  return out;
}

function signature(){
  const chans = S.channels || [];
  let sig = chans.map(c => c && [c.id, c.ytChannelId || c.channelId || '', c.alias || '', c.name || ''].join(':')).join('|');
  sig += '#' + (LIVER_DICT.loaded ? `${LIVER_DICT.updated}:${LIVER_DICT.livers.length}` : '0');
  return sig;
}

function tokenTable(){
  const sig = signature();
  if (table && sig === tableSig) return table;
  const extras = new Map();
  (S.channels || []).forEach(c => {
    if (!c || !c.id) return;
    const names = dictNamesOf(c);
    if (names.length) extras.set(c.id, names);
  });
  table = buildLiveTitleTokens(S.channels || [], SHORT_NAMES, extras);
  tableSig = sig;
  matchCache.clear();
  return table;
}

/** The channel of mine this broadcast belongs to by its title, or null. */
export function matchLiveChannel(item){
  if (!item || !item.title) return null;
  const t = tokenTable();
  if (t.myIds.has(item.chId)) return null;
  const key = `${item.chId || ''}|${item.title}`;
  if (matchCache.has(key)) return matchCache.get(key);
  const ch = matchLiveTitle(item.title, t);
  if (matchCache.size >= CACHE_MAX) matchCache.clear();
  matchCache.set(key, ch);
  return ch;
}

/** Where a matched broadcast actually airs — `공식`, or the channel's owner. */
export function liveSourceTag(item){
  if (!item) return '';
  if (OFFICIAL_CHANNEL_IDS.has(item.chId)) return '공식';
  const lv = LIVER_DICT.liverByYt && LIVER_DICT.liverByYt.get(item.chId);
  const nm = lv ? String(lv.ko || lv.en || lv.ja || '').trim() : '';
  return nm || String(item.chName || '').split('/')[0].trim();
}
