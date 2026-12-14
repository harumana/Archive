/**
 * Shared application state.
 *
 * `S` is the single mutable store the app reads from: the current scope
 * (channel / month / tab), the loaded item index, UI flags, and the caches that
 * several features write to. Persisted values live in storage and are hydrated
 * by the service layer; nothing here is serialised as a whole.
 */

import { DEFAULT_FAV } from './constants.js';
import { TODAY } from './utils/format.js';

export const S = {
  // catalog + loaded data
  channels: [],
  chMap: {},
  manifest: null,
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
  query: '',
  fTodo: false,
  fStar: false,
  showShorts: localStorage.getItem('bg_show_shorts') !== '0',
  doneOnly: localStorage.getItem('bg_done_only') === '1',
  selectedDay: '',
  grassMode: localStorage.getItem('bg_grass_mode') || 'all',
  expandedSeries: {},
  tab: 'cal',
  zoom: 'month',

  // inbox ("볼 예정 | 즐겨찾기" segment, loading flags)
  inboxSeg: localStorage.getItem('bg_inbox_seg') || 'later',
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
  detailYtBase: '',
  detailYtId: '',
  sheetMode: '',
  tagEditOpenId: '',
  tagFocusNext: false,

  // caches shared between services and features
  setlistMap: null,
  setlistMeta: {},
  setlistPromise: null,
  clipItems: [],
  clipGone: [],
  clipDelPending: '',
  ledgerEntries: [],
  ledgerMeta: { version: 1, categories: [], places: [], livers: {}, gone: {}, rates: {} },
  lgLvOutside: null,
  searchTermsCache: { q: null, terms: [] },
  subsBooted: false,
};
