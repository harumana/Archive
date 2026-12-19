/**
 * Ledger liver ↔ channel resolution.
 *
 * A channel id usually means one liver (mana → 히바치 마나). Two channel shapes
 * break that: a unit channel (`voltaction`) is not a liver at all, and a unit's
 * channel can carry the members' youtube id as well — in the liver dictionary
 * `lueur_facteur` and `robuste_facteur` both point at the FAC2RS channel
 * (`fac2rs` / `facs`). A liver matched to a channel like that collapsed both
 * members into one ledger key (`facs`) and showed the first member's name.
 *
 * So matching a liver to a channel by youtube id skips unit channels and ids
 * several livers share: each member keeps its own `off:<ja>` key, and the unit
 * channel itself reads as the unit's name (`팍퇴르즈`).
 */

import { S } from '../core/store.js';
import { isSubChannel } from './channel-model.js';
import { LIVER_DICT, dictLabel } from './liver-dict.js';
import { normName } from './x-post.js';

export function channelYtId(c){
    return c ? (c.ytChannelId || c.channelId || '') : '';
  }

/* The dictionary unit a channel stands for — by channel id (`oriens`) or by
   the unit's youtube id (`fac2rs` ↔ the `facs` channel). */
export function dictUnitForChannel(c, dict = LIVER_DICT){
    if (!c) return null;
    const units = (dict && dict.units) || [];
    const id = String(c.id || '');
    const byId = id ? units.find(u => u && u.key === id) : null;
    if (byId) return byId;
    const yid = channelYtId(c);
    return (yid && units.find(u => u && u.yt && u.yt === yid)) || null;
  }

/* Every liver dictionary row whose `yt` is this youtube id. A length above one
   means the id belongs to a unit channel, not to one liver. */
export function liversWithYt(yid, dict = LIVER_DICT){
    if (!yid) return [];
    return ((dict && dict.livers) || []).filter(l => l && l.yt === yid);
  }

function isUnitYt(yid, dict){
    if (!yid) return false;
    const units = (dict && dict.units) || [];
    return units.some(u => u && u.yt && u.yt === yid);
  }

/* The channel is a unit's channel: a sub channel, a dictionary unit matched by
   id or youtube id, or a youtube id shared by several livers. */
export function isLedgerUnitChannel(c, dict = LIVER_DICT){
    if (!c || c.id === 'collab') return false;
    if (isSubChannel(c)) return true;
    if (dictUnitForChannel(c, dict)) return true;
    return liversWithYt(channelYtId(c), dict).length > 1;
  }

/* The unit name the ledger shows for a unit channel — the same English unit
   name the unit's common-goods row uses (`dictLabel(u, true)`: FAC2RS,
   VOLTACTION, ROF-MAO …). Empty for a channel that is no unit — the caller
   falls back to the channel's own name. */
export function ledgerUnitName(c, dict = LIVER_DICT){
    const u = dictUnitForChannel(c, dict);
    if (!u) return '';
    return dictLabel(u, true) || '';
  }

/* The liver's own channel among my channels, or null. A unit channel, or a
   youtube id several livers share, never counts as anyone's own channel: its
   members are written as `off:<ja>` instead. */
export function liverOwnChannelOf(l, channels = S.channels, dict = LIVER_DICT){
    if (!l) return null;
    const yid = l.yt || '';
    const ytOwn = !!yid && liversWithYt(yid, dict).length <= 1 && !isUnitYt(yid, dict);
    const names = [l.ja, l.ko, l.en].filter(Boolean).map(normName);
    return (channels || []).find(c => {
      if (!c || c.id === 'collab' || isLedgerUnitChannel(c, dict)) return false;
      if (ytOwn && (c.ytChannelId === yid || c.channelId === yid)) return true;
      return [c.name, c.ja, c.alias].filter(Boolean).map(normName).some(n => n && names.includes(n));
    }) || null;
  }

/* The ledger key a liver dictionary row is stored under: its own channel id,
   or `off:<ja>` for a liver without one (members of a unit channel land here). */
export function ledgerKeyForDictLiver(l, channels = S.channels, dict = LIVER_DICT){
    if (!l) return '';
    const ch = liverOwnChannelOf(l, channels, dict);
    return ch ? ch.id : 'off:' + (l.ja || l.ko || l.key || '');
  }
