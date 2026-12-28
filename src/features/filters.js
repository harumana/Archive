/**
 * List filtering and search: the shared filter predicate plus the active-filter chips.
 */

import { SHORT_NAMES, TAB_NAMES } from '../core/constants.js';
import { requestRender, requestTab } from '../core/bus.js';
import { S } from '../core/store.js';
import { setLoading } from '../core/ui.js';
import { ytVideoIdOf } from '../core/utils/text.js';
import { guestDisplayName, isShortOrClip, isUpcoming, itemMatcher, matchItem } from '../services/channel-model.js';
import { allChannelIds, ensureAll } from '../services/channels.js';
import { allItems, extractHashtags, getMemo, isStar, isTodo, isWatched } from '../services/library.js';
import { LIVER_DICT } from '../services/liver-dict.js';
import { hashtagQuery, hitSearch, searchTermsCached } from '../services/search.js';
import { setlistHay, setlistSongMatch } from '../services/setlists.js';
import { hasSummary, itemTitle, summaryText } from '../services/summaries.js';
import { getTags, itemHasTag, tagKeysOf } from '../services/tags.js';

export function getFiltered(prefix){
    const q = S.query.trim().toLowerCase();
    /* 검색어·해시태그·태그 모아보기는 달(월) 구분 없이 전체 기간에서 찾는다. */
    const wide = !!(q || S.curHash || S.tagPick);
    const match = itemMatcher();
    return allItems().filter(it => {
      if (prefix) {
        if (!it.date || !it.date.startsWith(prefix)) return false;
      } else if (!wide && (!it.date || !it.date.startsWith(S.curMonth))) return false;
      if (wide && !it.date) return false;
      return passCommonFilter(it, q, match);
    });
  }

export function passCommonFilter(it, q, match){
    if (it.isCustom && it.kind === 'memo') return false;

    /* `#태그` 로 시작하는 검색어는 일반 텍스트 검색 대신 태그 칩 모아보기와 같은 기준
       — 그 항목의 실제 태그(getTags)에 그 태그가 붙었는지 — 로 거른다.
       `#`만 입력했으면 tagQ 가 '' 라서 아무 검색도 걸지 않는다(전체 목록 그대로). */
    const tagQ = hashtagQuery(q);
    const plainQ = tagQ === null ? q : '';
    const qVid = plainQ ? ytVideoIdOf(S.query.trim()) : '';
    if (qVid) return it.id === qVid;
    if (!(match ? match(it) : matchItem(it))) return false;
    if (!S.showShorts && isShortOrClip(it)) return false;
    if (S.doneOnly && !hasSummary(it)) return false;
    if (S.curFilter === 'watched' && !isWatched(it.id)) return false;
    if (S.curFilter === 'unwatched' && (isWatched(it.id) || isUpcoming(it))) return false;
    if (S.fTodo && !isTodo(it.id)) return false;
    if (S.fStar && !isStar(it.id)) return false;
    if (S.curCat !== 'all' && !tagKeysOf(it).has(S.curCat)) return false;
    if (S.tagPick && !getTags(it).includes(S.tagPick)) return false;
    if (S.curHash && !extractHashtags(getMemo(it.id)).includes(S.curHash)) return false;
    if (tagQ) {
      if (!itemHasTag(it, tagQ)) return false;
    } else if (plainQ) {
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
      const terms = searchTermsCached(plainQ);
      // 세트리스트 곡은 한자 곡명을 한글 읽기로도 찾는다(별도 짧은 hay 로 비교 — 긴 hay 를 늘리지 않으려고).
      if (!hitSearch(hay, terms) && !setlistSongMatch(it.id, terms)) return false;
    }
    return true;
  }

/* 태그 칩(방송 카드·상세 시트)을 누르면 그 태그가 붙은 방송만 모아 본다 —
   검색어처럼 달 구분을 풀고 전체 기간에서 거르며, 채널·종류 같은 다른 필터는 그대로 쓴다. */
export function pickTagFilter(tag){
    const t = String(tag == null ? '' : tag).trim();
    if (!t) return;
    S.tagPick = t;
    if (S.tab !== 'cal') requestTab('cal');
    if (S.loadedCh.size < allChannelIds().length) {
      setLoading(true);
      ensureAll().then(() => { setLoading(false); requestRender(); })
        .catch(() => { setLoading(false); requestRender(); });
    } else {
      requestRender();
    }
  }
