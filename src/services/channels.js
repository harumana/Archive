/**
 * Channel management: custom channel storage, catalog merging, overrides,
 * favourites, and per-channel scope loading.
 */

import { CATALOG_LIVER_IDS, CATALOG_UNIT_IDS, JJOO_CHANNEL_IDS, OGU_CHANNEL_IDS, PRESET_CATALOG_IDS, PRESET_KEY, SHORT_NAMES } from '../core/constants.js';
import { sheetBack } from '../core/dom.js';
import { activePreset, builtinEnabled, presetChannelIds, presetDefaultFav } from '../core/presets.js';
import { S } from '../core/store.js';
import { loadChannel, loadGuest, registerItems } from './api.js';
import { isChannelOn, isSubChannel, watchUnitIds } from './channel-model.js';
import { customCache, fetchAllCustom, fetchCustomChannel, isPersonal, toCustomItems } from './custom-videos.js';
import { scheduleSync } from './drive.js';
import { scheduleSubsSync } from './setlists.js';
import { requestRender } from '../core/bus.js';
import { store } from '../core/storage.js';

export function disableBuiltin(){
    store.setItem(PRESET_KEY, 'none');
    const pids = new Set(JJOO_CHANNEL_IDS.concat(OGU_CHANNEL_IDS));
    S.channels = S.channels.filter(c => !pids.has(c.id));
    pids.forEach(id => { delete S.chMap[id]; S.loadedCh.delete(id); });
    S.fav = S.fav.filter(id => !pids.has(id));
    if (S.curCh !== 'all' && pids.has(S.curCh)) S.curCh = S.fav[0] || 'all';
    saveFav();
  }

export function customChannels(){
    try {
      const arr = JSON.parse(store.getItem('bg_custom_ch') || '[]');
      const list = Array.isArray(arr) ? arr.filter(c => c && c.id && c.channelId) : [];
      let changed = false;
      const migKey = 'bg_mig_kuzuha_v40';
      const needFix = !store.getItem(migKey);
      list.forEach(c => {
        if (needFix && /kuzuha|葛葉|쿠즈하/i.test((c.name || '') + ' ' + (c.alias || '') + ' ' + (c.handle || ''))) {
          c.isUnit = false;
          c.members = [];
          c.group = '';
          changed = true;
          try {
            const ov = JSON.parse(store.getItem('bg_ch_ovr') || '{}');
            if (ov && ov[c.id]) { delete ov[c.id].isUnit; delete ov[c.id].members; delete ov[c.id].group; store.setItem('bg_ch_ovr', JSON.stringify(ov)); }
          } catch (_) {}
        }
        if (!c.isUnit && Array.isArray(c.members) && c.members.length) {
          c.members = [];
          changed = true;
        }
      });
      if (needFix) store.setItem(migKey, '1');
      if (changed) store.setItem('bg_custom_ch', JSON.stringify(list));
      return list;
    } catch (e) { return []; }
  }

export function saveCustomChannels(arr){
    store.setItem('bg_custom_ch', JSON.stringify(arr));
    scheduleSync(true);
    scheduleSubsSync();
  }

export function deleteCustomChannel(id){
    const c = customChannels().find(x => x.id === id);
    if (!c) return false;
    saveCustomChannels(customChannels().filter(x => x.id !== id));
    try { store.removeItem('ytch_' + c.channelId); } catch (e) {}
    S.channels = S.channels.filter(x => x.id !== id);
    delete S.chMap[id];
    dropChannelItems(id);
    S.fav = S.fav.filter(x => x !== id);
    if (!S.fav.length) S.fav = ['mana'];
    saveFav();
    if (S.curCh === id) {
      S.curCh = S.fav[0];
      sessionStorage.setItem('bg_ch', S.curCh);
    }
    return true;
  }

export async function refreshCustomChannel(c, full, onProgress){
    if (full) {
      const got = await fetchAllCustom(c, onProgress);
      const { items } = storeCustomChannel(c, got);
      dropChannelItems(c.id);
      registerItems(items);
      return { added: items.length, total: items.length };
    }

    const data = await fetchCustomChannel(c, '', null, { days: 3650, maxPages: 1 });
    const fresh = toCustomItems(c, data.videos);
    const prev = customCache(c.channelId);
    const prevItems = prev ? prev.items : [];
    const byId = new Map(prevItems.map(x => [x.id, x]));
    let added = 0;
    fresh.forEach(it => {
      const old = byId.get(it.id);
      if (!old) { byId.set(it.id, it); added++; return; }
      if (!old.time && it.time) old.time = it.time;
      if (!old.duration && it.duration) old.duration = it.duration;
    });
    const merged = Array.from(byId.values()).sort((a, b) => String(b.date + (b.time || '')).localeCompare(String(a.date + (a.time || ''))));
    try {
      store.setItem('ytch_' + c.channelId, JSON.stringify({
        fetchedAt: new Date().toISOString(), name: c.name, count: merged.length, items: merged
      }));
    } catch (e) { console.warn('incremental save fail', e); }
    registerItems(merged);
    return { added, total: merged.length };
  }

export function storeCustomChannel(c, data){
    const items = toCustomItems(c, data.videos);
    let saved = true;
    try {
      store.setItem('ytch_' + c.channelId, JSON.stringify({
        fetchedAt: new Date().toISOString(),
        name: (data.channel && data.channel.title) || c.name,
        count: items.length,
        items
      }));
    } catch (e) {
      saved = false;
      console.warn('custom save fail', e);
    }
    return { items, saved };
  }

function dropChannelItems(cid){
    Array.from(S.items.keys()).forEach(k => {
      const it = S.items.get(k);
      if (it && it.ch === cid) S.items.delete(k);
    });
  }

let CATALOG_LIVER_BY_YT = new Map();
let CATALOG_CHANNEL_BY_ID = new Map();

export function setCatalogLivers(list){
    CATALOG_LIVER_BY_YT = new Map();
    CATALOG_CHANNEL_BY_ID = new Map();
    (list || []).forEach(c => {
      if (!c || !c.id) return;
      CATALOG_CHANNEL_BY_ID.set(c.id, c);
      const yid = c.ytChannelId || c.channelId;
      if (yid) CATALOG_LIVER_BY_YT.set(yid, c.id);
      /* data/channels.json 에는 두 프리셋 밖의 라이버(츠바사·루카·나기사 …)도 있다 —
         유닛·콜라보가 아니면 카탈로그 라이버로 인정해 게스트 색인·커스텀 미러 판정이 같게 동작한다. */
      if (!CATALOG_UNIT_IDS.has(c.id)) CATALOG_LIVER_IDS.add(c.id);
    });
  }

/* 카탈로그 채널 id → 채널 항목 (게스트 색인의 nagisatrout·usamirito 같은
   id 를 한글 라벨로 풀 때 쓴다). */
export function catalogChannelById(id){
    return (id && CATALOG_CHANNEL_BY_ID.get(String(id))) || null;
  }

/* 카탈로그 채널(커스텀으로 다시 추가한 채널 포함)의 유튜브 채널 ID → 기본 채널 id.
   커스텀 레오 채널(yt_UCcYrL_…)을 기본 `reo` 로 이어 표기·이름을 맞출 때 쓴다. */
export function catalogIdForYt(yt){
    return (yt && CATALOG_LIVER_BY_YT.get(String(yt))) || '';
  }

/* data/channels.json 의 카탈로그 채널과 같은 유튜브 채널이면 그 공식 슬러그
   (`reo`·`ryuichiro`·`tsubasa`·`isumi` …), 아니면 빈 문자열. */
export function officialCatalogIdForYt(yt){
    const cat = catalogIdForYt(yt);
    return (cat && CATALOG_CHANNEL_BY_ID.has(cat)) ? cat : '';
  }

/* 채널 id 하나를 정식 id 로 — 커스텀 채널 `yt_<유튜브 채널ID>` 가 카탈로그 채널과 같은
   채널이면 공식 슬러그로, 매핑에 없는 진짜 외부 채널이면 그대로 둔다. */
export function canonicalChannelId(id){
    const s = String(id == null ? '' : id);
    if (!s.startsWith('yt_')) return s;
    const cat = CATALOG_LIVER_BY_YT.get(s.slice(3)) || '';
    return (cat && CATALOG_CHANNEL_BY_ID.has(cat)) ? cat : s;
  }

/* 채널 id 배열을 정식 id 로 바꾸고 중복(공식 슬러그 + 옛 커스텀 미러)을 처음 위치
   기준으로 하나만 남긴다. */
export function canonicalChannelList(list){
    const out = [];
    const seen = new Set();
    (Array.isArray(list) ? list : []).forEach(x => {
      if (typeof x !== 'string' || !x) return;
      const id = canonicalChannelId(x);
      if (seen.has(id)) return;
      seen.add(id);
      out.push(id);
    });
    return out;
  }

export function sameIdList(a, b){
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

/* 항목의 채널 참조(ch · targets · guests)를 정식 id 로 바꾼다(제자리 수정). */
export function canonicalizeItemRefs(it){
    if (!it || typeof it !== 'object') return false;
    let changed = false;
    if (typeof it.ch === 'string') {
      const c = canonicalChannelId(it.ch);
      if (c !== it.ch) { it.ch = c; changed = true; }
    }
    ['targets', 'guests'].forEach(k => {
      if (!Array.isArray(it[k])) return;
      const next = canonicalChannelList(it[k]);
      if (!sameIdList(it[k], next)) { it[k] = next; changed = true; }
    });
    return changed;
  }

/* 공용 일정(data/schedules.json)은 파일을 고치지 않고 읽을 때만 id 를 정식 슬러그로
   맞춘다 — 옛 커스텀 레오(`yt_UCcYrL…`) 타깃도 공식 `reo` 로 이어진다. */
export function canonicalizeScheduleItem(sc){
    if (!sc || typeof sc !== 'object') return sc;
    const copy = Object.assign({}, sc);
    return canonicalizeItemRefs(copy) ? copy : sc;
  }

export function canonicalizeScheduleList(list){
    if (!Array.isArray(list)) return list;
    let any = false;
    const out = list.map(sc => { const next = canonicalizeScheduleItem(sc); if (next !== sc) any = true; return next; });
    return any ? out : list;
  }

/* 이 기기 화면에 있는 카탈로그 라이버인가 — 유닛·콜라보는 빼고, 같은 유튜브 채널의
   커스텀 채널은 이미 슬러그로 합쳐졌으므로 제외한다. */
export function isCatalogLiverId(id){
    const s = String(id || '');
    if (!s) return false;
    const c = S.chMap[s];
    if (!c || c.custom) return false;
    return CATALOG_LIVER_IDS.has(s) || (CATALOG_CHANNEL_BY_ID.has(s) && !CATALOG_UNIT_IDS.has(s));
  }

/* 프리셋 밖의 공식 채널(예: ?preset=jjoo 의 isumi·tsubasa·ryuichiro)을 이 기기 채널
   목록에 더한 기록 — 채널 id 목록으로 프리셋별로 저장한다. */
export function catalogExtraKey(){
    return 'bg_catalog_ch_' + (activePreset() || 'none');
  }

export function readCatalogExtras(){
    try {
      const a = JSON.parse(store.getItem(catalogExtraKey()) || '[]');
      return Array.isArray(a) ? a.filter(x => typeof x === 'string' && x) : [];
    } catch (e) { return []; }
  }

function addCatalogExtra(id){
    if (!id || presetChannelIds().includes(id)) return false;
    const cur = readCatalogExtras();
    if (cur.includes(id)) return false;
    try { store.setItem(catalogExtraKey(), JSON.stringify(cur.concat([id]))); return true; }
    catch (e) { return false; }
  }

/* 공식 카탈로그 채널을 이 기기 채널 목록(S.channels·S.chMap)에 올린다. 이미 있으면 그대로
   돌려주고, 프리셋 밖이면 bg_catalog_ch_<preset> 에 남겨 다음 부팅에도 남게 한다. */
export function ensureCatalogChannel(id){
    const cat = catalogChannelById(id);
    if (!cat) return null;
    let c = S.chMap[id];
    if (!c) {
      if (SHORT_NAMES[id]) cat.name = SHORT_NAMES[id];
      c = cat;
      S.channels.push(c);
      S.chMap[id] = c;
    }
    applyChannelOverride(id);
    if (builtinEnabled()) addCatalogExtra(id);
    return c;
  }

/* 부팅 때 프리셋 id 말고도 이 기기에 있어야 할 카탈로그 id — 저장된 추가 목록,
   곧 공식 채널로 옮겨질 커스텀 미러 기록, 즐겨찾기에 이미 적힌 카탈로그 id. */
export function catalogExtraIds(){
    const out = new Set();
    readCatalogExtras().forEach(id => out.add(id));
    try {
      const raw = JSON.parse(store.getItem('bg_custom_ch') || '[]');
      (Array.isArray(raw) ? raw : []).forEach(c => {
        const cat = c && c.channelId ? officialCatalogIdForYt(c.channelId) : '';
        if (cat) out.add(cat);
      });
    } catch (e) {}
    try {
      const fav = JSON.parse(store.getItem('bg_fav_ch') || 'null');
      (Array.isArray(fav) ? fav : []).forEach(id => {
        const c = canonicalChannelId(id);
        if (c !== id) out.add(c);
        else if (CATALOG_CHANNEL_BY_ID.has(c)) out.add(c);
      });
    } catch (e) {}
    return out;
  }

export function normalizeCustomChannels(){
    let list = null;
    try { list = JSON.parse(store.getItem('bg_custom_ch') || '[]'); } catch (e) { return []; }
    if (!Array.isArray(list) || !list.length || !CATALOG_LIVER_BY_YT.size) return [];
    const bad = new Set();
    const keep = list.filter(c => {
      if (!c || !c.channelId) return true;
      const catId = CATALOG_LIVER_BY_YT.get(c.channelId);
      if (catId && CATALOG_LIVER_IDS.has(catId) && c.isUnit) { bad.add(c.id); return false; }
      return true;
    });
    if (!bad.size) return [];
    try {
      store.setItem('bg_custom_ch', JSON.stringify(keep));
      const favRaw = JSON.parse(store.getItem('bg_fav_ch') || 'null');
      if (Array.isArray(favRaw)) {
        const fav2 = favRaw.filter(id => !bad.has(id));
        if (fav2.length !== favRaw.length) store.setItem('bg_fav_ch', JSON.stringify(fav2));
      }
    } catch (e) { return []; }
    console.warn('dropped stale custom channel records', Array.from(bad));
    return Array.from(bad);
  }

export function mergeCustomChannels(){
    const dropped = normalizeCustomChannels();
    if (dropped.length) {
      const gone = new Set(dropped);
      S.channels = S.channels.filter(c => !gone.has(c.id));
      dropped.forEach(id => { delete S.chMap[id]; });
    }
    customChannels().forEach(c => {
      if (!S.chMap[c.id]) { S.channels.push(c); S.chMap[c.id] = c; }
      applyChannelOverride(c.id);
      const cache = customCache(c.channelId);
      if (cache) registerItems(cache.items);
    });
  }

export function refreshStaleCustom(){
    const list = customChannels().filter(c => isChannelOn(c.id));
    if (!list.length) return;
    const idle = window.requestIdleCallback || (cb => setTimeout(cb, 800));
    idle(async () => {
      for (const c of list) {
        const cache = customCache(c.channelId);
        const age = cache ? Date.now() - new Date(cache.fetchedAt).getTime() : Infinity;
        if (age < 12 * 3600 * 1000) continue;
        try {
          if (!cache) {
            const got = await fetchAllCustom(c);
            const { items } = storeCustomChannel(c, got);
            dropChannelItems(c.id);
            registerItems(items);
          } else {
            await refreshCustomChannel(c, false);
          }
        } catch (e) { console.warn('custom refresh fail', c.id, e); }
      }
      requestRender();
    }, {timeout: 4000});
  }

export const allChannelIds = () => S.channels.map(c => c.id);

function scopeChannels(ch){
    if (ch === 'all') return allChannelIds();
    const ids = new Set([ch]);
    watchUnitIds(ch).forEach(id => ids.add(id));
    return allChannelIds().filter(id => ids.has(id));
  }

/* 게스트 색인(data/guests/<id>.json)은 카탈로그 라이버 id 로 적혀 있다 —
   커스텀 채널이 카탈로그 라이버를 다시 추가한 채널(커스텀 레오 yt_UCcYrL_… ↔ `reo`)이면
   그 기본 id 의 색인도 함께 읽는다. */
function guestCatalogIdsFor(cid){
    if (!cid) return [];
    const out = [];
    if (CATALOG_LIVER_IDS.has(cid)) out.push(cid);
    const c = S.chMap[cid];
    const cat = c && catalogIdForYt(c.channelId || c.ytChannelId || '');
    if (cat && cat !== cid && CATALOG_LIVER_IDS.has(cat)) out.push(cat);
    return out;
  }

/* 수동 새로고침(↻)이 다시 읽을 카탈로그 채널 문서 id — 켜 둔 카탈로그 채널과,
   커스텀 미러 채널(yt_… ↔ isumi·reo …)이 가리키는 기본 채널을 합집합으로 모은다. */
export function catalogRefreshIds(){
    if (!builtinEnabled()) return [];
    const ids = new Set();
    Array.from(S.loadedCh).forEach(id => { if ((CATALOG_LIVER_IDS.has(id) || CATALOG_CHANNEL_BY_ID.has(id)) && isChannelOn(id)) ids.add(id); });
    const seen = new Set();
    (S.fav || []).concat(Array.from(S.loadedCh)).forEach(cid => {
      if (!cid || seen.has(cid)) return;
      seen.add(cid);
      const c = S.chMap[cid];
      if (!c || !c.custom || !isChannelOn(cid)) return;
      const cat = catalogIdForYt(c.channelId || c.ytChannelId || '');
      if (cat && cat !== cid && PRESET_CATALOG_IDS.has(cat)) ids.add(cat);
    });
    return Array.from(ids);
  }

export async function ensureScope(ch){
    await Promise.all(scopeChannels(ch).map(loadChannel));
    if (ch !== 'all') {
      for (const gid of guestCatalogIdsFor(ch)) await loadGuest(gid);
    }
  }

export async function ensureAll(){ await Promise.all(allChannelIds().map(loadChannel)); }

export function prefetchRest(){
    if (!S.channels.length) return;
    const idle = window.requestIdleCallback || (cb => setTimeout(cb, 400));
    const rest = allChannelIds().filter(id => !S.loadedCh.has(id));
    const guestIds = new Set();
    Object.keys(S.chMap).forEach(id => guestCatalogIdsFor(id).forEach(g => guestIds.add(g)));
    const guests = Array.from(guestIds).filter(id => !S.loadedGuest.has(id));
    let i = 0;
    const step = () => {
      if (i >= rest.length) {
        Promise.all(guests.map(loadGuest)).then(() => { if (!sheetBack.classList.contains('open')) requestRender(); });
        return;
      }
      loadChannel(rest[i++]).then(() => idle(step, {timeout: 2000}));
    };
    idle(step, {timeout: 2000});
  }

const CH_OVR_KEY = 'bg_ch_override';

export let chOvr = {};

export function loadChannelOverrides(){
    try { chOvr = JSON.parse(store.getItem(CH_OVR_KEY) || '{}') || {}; } catch (e) { chOvr = {}; }
    return chOvr;
  }

function channelOverride(id){ return chOvr[id] || null; }

function applyChannelOverride(id){
    const c = S.chMap[id] || S.channels.find(x => x.id === id);
    if (!c) return c;
    if (c._baseColor === undefined) {
      c._baseColor = c.color;
      c._baseName = c.name;
      c._baseIsUnit = !!c.isUnit;
      c._baseGroup = c.group || '';
      c._baseMembers = Array.isArray(c.members) ? c.members.slice() : null;
    }
    const ov = chOvr[id] || {};
    c.alias = ov.alias || '';
    c.color = ov.color || c._baseColor;
    c.isUnit = (ov.isUnit !== undefined) ? !!ov.isUnit : c._baseIsUnit;
    c.group = ov.group || c._baseGroup || '';
    c.members = Array.isArray(ov.members) ? ov.members.slice() : (c._baseMembers || []);
    return c;
  }

export function applyChannelOverrides(){ S.channels.forEach(c => applyChannelOverride(c.id)); }

export function saveChannelOverride(id, patch){
    const cur = Object.assign({}, chOvr[id] || {});
    if ('alias' in patch) { const a = String(patch.alias || '').trim().slice(0, 40); if (a) cur.alias = a; else delete cur.alias; }
    if ('color' in patch) { const cl = String(patch.color || ''); if (/^#[0-9a-f]{6}$/i.test(cl)) cur.color = cl.toLowerCase(); else delete cur.color; }
    if ('isUnit' in patch) { cur.isUnit = !!patch.isUnit; }
    if ('group' in patch) { const g = String(patch.group || '').trim().slice(0, 30); if (g) cur.group = g; else delete cur.group; }
    if ('members' in patch) { const m = (patch.members || []).filter(Boolean).slice(0, 20); if (m.length) cur.members = m; else delete cur.members; }
    if ('inUnitCal' in patch) { if (patch.inUnitCal === false) cur.inUnitCal = false; else delete cur.inUnitCal; }
    if ('unitScope' in patch) { if (patch.unitScope === false) cur.unitScope = false; else delete cur.unitScope; }
    if (Object.keys(cur).length) chOvr[id] = cur; else delete chOvr[id];
    try { store.setItem(CH_OVR_KEY, JSON.stringify(chOvr)); } catch (e) {}
    applyChannelOverride(id);
    scheduleSync();
  }

export function resetChannelOverride(id){
    delete chOvr[id];
    try { store.setItem(CH_OVR_KEY, JSON.stringify(chOvr)); } catch (e) {}
    applyChannelOverride(id);
    scheduleSync();
  }

export function saveFav(){
    store.setItem('bg_fav_ch', JSON.stringify(S.fav));
    scheduleSync();
    scheduleSubsSync();
  }

export function loadFav(){
    try {
      const raw = JSON.parse(store.getItem('bg_fav_ch') || 'null');
      if (Array.isArray(raw)) {
        const ids = raw.filter(id => isPersonal(id) || isSubChannel(S.chMap[id]));
        if (ids.length) return ids;
      }
    } catch (e) {}
    if (!builtinEnabled()) return [];
    return presetDefaultFav().slice();
  }
