/**
 * Shared application state.
 *
 * `S` is the single mutable store the app reads from: the current scope
 * (channel / month / tab), the loaded item index, UI flags, and the caches that
 * several features write to. Persisted values live in storage and are hydrated
 * by the service layer; nothing here is serialised as a whole.
 */

import { DEFAULT_FAV } from './constants.js';
import { normalizeBlocked } from './live-block.js';
import { TODAY } from './utils/format.js';
import { store } from './storage.js';

/* Livers hidden from the live sheet's `All Streams`, kept as yt channel ids so
   the Drive backup (`bg_` keys) carries them between devices. */
function readBlockedLive(){
  try { return normalizeBlocked(JSON.parse(store.getItem('bg_blocked_livers') || '[]')); }
  catch (e) { return []; }
}

export const S = {
  // catalog + loaded data
  channels: [],
  chMap: {},
  manifest: null,
  schedules: [],
  items: new Map(),
  loadedCh: new Set(),
  loadedGuest: new Set(),
  inflight: {},

  // scope
  fav: DEFAULT_FAV.slice(),
  curCh: 'mana',
  curMonth: TODAY.slice(0, 7),
  curFilter: 'all',
  curCat: 'all',
  curHash: '',
  /* 태그 칩을 눌러 고른 태그(모아 보기) — 그 태그가 붙은 방송만 전체 기간에서 거른다. */
  tagPick: '',
  query: '',
  fTodo: false,
  fStar: false,
  showShorts: store.getItem('bg_show_shorts') !== '0',
  doneOnly: store.getItem('bg_done_only') === '1',
  blockedLive: readBlockedLive(),
  selectedDay: '',
  grassMode: store.getItem('bg_grass_mode') || 'all',
  expandedSeries: {},
  tab: 'cal',
  zoom: 'month',

  // inbox ("보관함" 재생목록: '' = 홈, 'later' | 'star' | 'pl_…' = 목록 안, 종류 필터, 로딩 플래그)
  inboxList: '',
  inboxType: 'all',
  inboxMember: '',
  inboxLoading: false,
  inboxTried: false,

  // expense tracker view options (records live in the ledger store)
  ledger: {
    view: 'chart', period: 'all', cur: 'JPY', net: false, byUnit: false, noShip: false,
    filterOpen: false, cats: [], places: [], openBucket: null,
    calMonth: TODAY.slice(0, 7), day: '', lgZoom: 'month',
  },

  // detail / player state shared between the detail, player, and sheet modules
  detailOpenId: '',
  detailPlOpenId: '',
  detailYtBase: '',
  detailYtId: '',
  sheetMode: '',
  tagEditOpenId: '',
  tagFocusNext: false,

  // caches shared between services and features
  setlistMap: null,
  setlistMeta: {},
  unplayableVids: {},
  setlistPromise: null,
  clipItems: [],
  clipGone: [],
  clipDelPending: '',
  playlists: [],
  ledgerEntries: [],
  ledgerMeta: { version: 1, categories: [], places: [], livers: {}, gone: {}, rates: {} },
  lgLvOutside: null,
  searchTermsCache: { q: null, terms: [] },
  subsBooted: false,
};
