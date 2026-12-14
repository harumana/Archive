/**
 * List filtering and search: the shared filter predicate plus the active-filter chips.
 */

import { SHORT_NAMES, TAB_NAMES } from '../core/constants.js';
import { S } from '../core/store.js';
import { ytVideoIdOf } from '../core/utils/text.js';
import { guestDisplayName, isShortOrClip, isUpcoming, matchItem } from '../services/channel-model.js';
import { allItems, extractHashtags, getMemo, isStar, isTodo, isWatched } from '../services/library.js';
import { LIVER_DICT } from '../services/liver-dict.js';
import { hitSearch, searchTermsCached } from '../services/search.js';
import { setlistHay } from '../services/setlists.js';
import { itemTitle, summaryText } from '../services/summaries.js';
import { getTags, tagKeysOf } from '../services/tags.js';

export function getFiltered(prefix){
    const q = S.query.trim().toLowerCase();
    return allItems().filter(it => {
      if (prefix) {
        if (!it.date || !it.date.startsWith(prefix)) return false;
      } else if (!q && !S.curHash && (!it.date || !it.date.startsWith(S.curMonth))) return false;
      if ((q || S.curHash) && !it.date) return false;
      return passCommonFilter(it, q);
    });
  }

export function passCommonFilter(it, q){
    if (it.isCustom && it.kind === 'memo') return false;

    const qVid = q ? ytVideoIdOf(S.query.trim()) : '';
    if (qVid) return it.id === qVid;
    if (!matchItem(it)) return false;
    if (!S.showShorts && isShortOrClip(it)) return false;
    if (S.doneOnly && !(summaryText(it) || it.status === 'done')) return false;
    if (S.curFilter === 'watched' && !isWatched(it.id)) return false;
    if (S.curFilter === 'unwatched' && (isWatched(it.id) || isUpcoming(it))) return false;
    if (S.fTodo && !isTodo(it.id)) return false;
    if (S.fStar && !isStar(it.id)) return false;
    if (S.curCat !== 'all' && !tagKeysOf(it).has(S.curCat)) return false;
    if (S.curHash && !extractHashtags(getMemo(it.id)).includes(S.curHash)) return false;
    if (q) {
      const ownLv = (LIVER_DICT.loaded && LIVER_DICT.chToKey && LIVER_DICT.chToKey.get(it.ch))
        ? LIVER_DICT.liverByKey.get(LIVER_DICT.chToKey.get(it.ch)) : null;
      const ownHay = `${TAB_NAMES[it.ch] || ''} ${SHORT_NAMES[it.ch] || ''} ${ownLv ? `${ownLv.ko || ''} ${ownLv.ja || ''}` : ''}`;
      const gHay = Array.isArray(it.guests) && it.guests.length
        ? it.guests.map(g => {
            const lk = (LIVER_DICT.chToKey && LIVER_DICT.chToKey.get(g)) || g;
            const lv = LIVER_DICT.loaded ? LIVER_DICT.liverByKey.get(lk) : null;
            return `${g} ${TAB_NAMES[g] || ''} ${SHORT_NAMES[g] || ''} ${guestDisplayName(g)} ${lv ? `${lv.ko || ''} ${lv.ja || ''}` : ''}`;
          }).join(' ')
        : '';
      const hay = [it.title, it.koTitle, itemTitle(it), it.summary, summaryText(it), getMemo(it.id), getTags(it).join(' '), (it.bullets || []).join(' '), setlistHay(it.id), ownHay, gHay].join(' ');
      if (!hitSearch(hay, searchTermsCached(q))) return false;
    }
    return true;
  }
