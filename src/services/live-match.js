/**
 * Live channel matching wired to the app: my channels plus the names the liver
 * dictionary knows for them, cached until either changes.
 *
 * `features/live.js` uses this for broadcasts that are not started on my own
 * channel — a guest slot, a collab partner's viewpoint, or a special on the
 * official channel — so they still land in the strip and the sheet. Only the
 * channels on my strip take part (`liveMineChannels`): a unit channel switched off
 * is not mine here, and its broadcasts stay in the `All Streams` list. A station
 * on such a unit channel is the one exception, and `core/live-station.js` keeps
 * it under `Favorites`.
 */

import { SHORT_NAMES } from '../core/constants.js';
import { buildLiveTitleTokens, dictChannelNames, matchLiveGuests } from '../core/live-title.js';
import { S } from '../core/store.js';
import { channelTextName, isChannelOn, isSubChannel } from './channel-model.js';
import { LIVER_DICT } from './liver-dict.js';
import { normName } from './x-post.js';

/** にじさんじ official channel — specials air here for every unit. */
const OFFICIAL_CHANNEL_IDS = new Set(['UCX7YkU9nEeaoZbkVLVajcMg']);

const CACHE_MAX = 400;

let table = null;
let tableSig = '';
const matchCache = new Map();

/* A unit channel (Speciale, VΔLZ, 3SKM, …), as opposed to a liver's own channel.
   The catalogue entries of the member channels I added (하나카고 츠바사, 渚トラウト)
   lost their `custom` flag, so `isSubChannel` alone reads them as units; the
   liver dictionary tells a liver's channel from a unit's. */
export function isUnitChannel(c){
  if (!c || !c.id || c.id === 'collab') return true;
  if (c.isUnit) return true;
  if (!isSubChannel(c)) return false;
  if (!LIVER_DICT.loaded) return true;
  const yid = c.ytChannelId || c.channelId;
  return !(yid && LIVER_DICT.liverByYt && LIVER_DICT.liverByYt.has(yid));
}

/**
 * The channels that count as mine on the live strip and in `Favorites`:
 * my livers and custom channels always, a unit channel only while it is switched
 * on in the channel settings. A broadcast of a channel left off stays in the
 * `All Streams` list.
 */
export function liveMineChannels(){
  return (S.channels || []).filter(c => c && c.id && c.id !== 'collab' && (isChannelOn(c.id) || !isUnitChannel(c)));
}

/* Names the dictionary knows for this channel. A unit channel keeps only the
   unit's own names: its members' broadcasts are not unit broadcasts. */
function dictNamesOf(c){
  if (!LIVER_DICT.loaded || !c) return [];
  const names = [c.ja, c.name, c.alias, SHORT_NAMES[c.id]].map(normName).filter(Boolean);
  const yid = c.ytChannelId || c.channelId || '';
  return dictChannelNames(yid, names, LIVER_DICT);
}

function signature(){
  const chans = liveMineChannels();
  let sig = chans.map(c => [c.id, c.ytChannelId || c.channelId || '', c.alias || '', c.name || ''].join(':')).join('|');
  sig += '#' + (LIVER_DICT.loaded ? `${LIVER_DICT.updated}:${LIVER_DICT.livers.length}` : '0');
  return sig;
}

function tokenTable(){
  const sig = signature();
  if (table && sig === tableSig) return table;
  const chans = liveMineChannels();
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
  return matchLiveChannels(item)[0] || null;
}

/** Every channel of mine the broadcast's title names, longest name first. */
export function matchLiveChannels(item){
  if (!item || !item.title) return [];
  const t = tokenTable();
  if (t.myIds.has(item.chId)) return [];
  const key = `${item.chId || ''}|${item.title}`;
  if (matchCache.has(key)) return matchCache.get(key);
  const chs = matchLiveGuests(item, t);
  if (matchCache.size >= CACHE_MAX) matchCache.clear();
  matchCache.set(key, chs);
  return chs;
}

/** Where a matched broadcast actually airs — `니지산지 공식`, or its channel's owner. */
export function liveSourceTag(item){
  if (!item) return '';
  if (OFFICIAL_CHANNEL_IDS.has(item.chId)) return '니지산지 공식';
  const lv = LIVER_DICT.liverByYt && LIVER_DICT.liverByYt.get(item.chId);
  const nm = lv ? String(lv.ko || lv.en || lv.ja || '').trim() : '';
  return nm || channelTextName(String(item.chName || '').split('/')[0].trim());
}
