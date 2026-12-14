/**
 * Live channel matching wired to the app: my channels plus the names the liver
 * dictionary knows for them, cached until either changes.
 *
 * `features/live.js` uses this for broadcasts that are not started on my own
 * channel — a guest slot or a special on the official channel — so they still
 * land in the strip and the sheet. Only channels switched on (in `S.fav`) take
 * part: a channel I turned off is not mine for the strip, and its broadcasts
 * stay in the `🌐 니지산지 지금 생방` list.
 */

import { SHORT_NAMES } from '../core/constants.js';
import { buildLiveTitleTokens, dictChannelNames, matchLiveTitle } from '../core/live-title.js';
import { S } from '../core/store.js';
import { isChannelOn } from './channel-model.js';
import { LIVER_DICT } from './liver-dict.js';
import { normName } from './x-post.js';

/** にじさんじ official channel — specials air here for every unit. */
const OFFICIAL_CHANNEL_IDS = new Set(['UCX7YkU9nEeaoZbkVLVajcMg']);

const CACHE_MAX = 400;

let table = null;
let tableSig = '';
const matchCache = new Map();

/* Names the dictionary knows for this channel. A unit channel keeps only the
   unit's own names: its members' broadcasts are not unit broadcasts. */
function dictNamesOf(c){
  if (!LIVER_DICT.loaded || !c) return [];
  const names = [c.ja, c.name, c.alias, SHORT_NAMES[c.id]].map(normName).filter(Boolean);
  const yid = c.ytChannelId || c.channelId || '';
  return dictChannelNames(yid, names, LIVER_DICT);
}

/* The channels that count as mine here: switched on, in `S.fav`. */
function onChannels(){
  return (S.channels || []).filter(c => c && c.id && isChannelOn(c.id));
}

function signature(){
  const chans = onChannels();
  let sig = chans.map(c => [c.id, c.ytChannelId || c.channelId || '', c.alias || '', c.name || ''].join(':')).join('|');
  sig += '#' + (LIVER_DICT.loaded ? `${LIVER_DICT.updated}:${LIVER_DICT.livers.length}` : '0');
  return sig;
}

function tokenTable(){
  const sig = signature();
  if (table && sig === tableSig) return table;
  const chans = onChannels();
  const extras = new Map();
  chans.forEach(c => {
    const names = dictNamesOf(c);
    if (names.length) extras.set(c.id, names);
  });
  table = buildLiveTitleTokens(chans, SHORT_NAMES, extras);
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
