/**
 * Manually added videos (nothing to do with a channel feed).
 * Stored locally and in the Drive backup, merged by id and tombstones.
 */

import { PROXY_BASE } from '../core/constants.js';
import { presetPersonalIds } from '../core/presets.js';
import { customChannels, isCatalogLiverId } from './channels.js';
import { scheduleSync } from './drive.js';
import { store } from '../core/storage.js';

const customIds = () => customChannels().map(c => c.id);

export const isPersonal = id => presetPersonalIds().includes(id) || customIds().includes(id) || isCatalogLiverId(id);

export const CUSTOM_VID_KEY = 'bg_custom_vid';

const VID_ID_RE = /^[A-Za-z0-9_-]{6,32}$/;

const VID_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const VID_TIME_RE = /^\d{2}:\d{2}$/;

export let customVideos = [];

function normCustomVideo(v){
    if (!v || typeof v !== 'object') return null;
    const id = String(v.id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
    if (!VID_ID_RE.test(id)) return null;
    let targets = Array.isArray(v.targetChannels) ? v.targetChannels
      : (typeof v.targetChannels === 'string' ? v.targetChannels.split(',') : []);
    targets = targets.map(x => String(x == null ? '' : x).trim()).filter((x, i, a) => !!x && a.indexOf(x) === i);
    if (!targets.length && v.channelId) targets = [String(v.channelId)];

    return Object.assign({}, v, {
      id,
      title: String(v.title == null ? '' : v.title).trim().slice(0, 240),
      date: VID_DATE_RE.test(String(v.date || '')) ? String(v.date) : '',
      time: VID_TIME_RE.test(String(v.time || '')) ? String(v.time) : '',
      channelId: targets[0] || '',
      targetChannels: targets,
      thumb: String(v.thumb == null ? '' : v.thumb),
      url: String(v.url == null ? '' : v.url),
      duration: String(v.duration == null ? '' : v.duration),
      short: v.short === true,
      addedAt: String(v.addedAt || v.updatedAt || ''),
      updatedAt: String(v.updatedAt || v.addedAt || ''),
      deletedAt: String(v.deletedAt || '')
    });
  }

export function loadCustomVideos(){
    let o = null;
    try { o = JSON.parse(store.getItem(CUSTOM_VID_KEY) || 'null'); } catch (e) { o = null; }
    const arr = Array.isArray(o) ? o : (o && Array.isArray(o.items) ? o.items : []);
    const byId = new Map();
    arr.forEach(raw => { const v = normCustomVideo(raw); if (v) byId.set(v.id, v); });
    customVideos = Array.from(byId.values());
    return customVideos;
  }

function saveCustomVideos(silent){
    try { store.setItem(CUSTOM_VID_KEY, JSON.stringify(customVideos)); }
    catch (e) { console.warn('custom video save fail', e); }
    if (!silent) scheduleSync(true);
  }

export const liveCustomVideos = () => customVideos.filter(v => !v.deletedAt && !!v.date && (v.targetChannels.length > 0 || !!v.channelId));

export function customVideoById(id){ return customVideos.find(v => v.id === id && !v.deletedAt) || null; }

export function manualTargetsOf(v){
    return (v.targetChannels && v.targetChannels.length ? v.targetChannels : (v.channelId ? [v.channelId] : [])).slice();
  }

export function upsertCustomVideo(patch, replaceTargets){
    const rec = normCustomVideo(patch);
    if (!rec) return null;
    const now = new Date().toISOString();
    const i = customVideos.findIndex(v => v.id === rec.id);
    if (i < 0) {
      rec.addedAt = rec.addedAt || now;
      rec.updatedAt = now;
      rec.deletedAt = '';
      customVideos.push(rec);
    } else {
      const prev = customVideos[i];
      const targets = replaceTargets
        ? rec.targetChannels.slice()
        : prev.targetChannels.concat(rec.targetChannels).filter((x, j, a) => a.indexOf(x) === j);
      customVideos[i] = Object.assign({}, prev, rec, {
        targetChannels: targets,
        channelId: targets[0] || rec.channelId,
        addedAt: prev.addedAt || rec.addedAt || now,
        deletedAt: '',
        updatedAt: now
      });
    }
    saveCustomVideos();
    return customVideos.find(v => v.id === rec.id) || rec;
  }

export function deleteCustomVideo(id){
    const i = customVideos.findIndex(v => v.id === id && !v.deletedAt);
    if (i < 0) return false;
    const now = new Date().toISOString();
    customVideos[i] = Object.assign({}, customVideos[i], {deletedAt: now, updatedAt: now});
    saveCustomVideos();
    return true;
  }

export function mergeCustomVideos(src){
    const arr = Array.isArray(src) ? src : (src && Array.isArray(src.items) ? src.items : []);
    if (!arr.length) return false;
    const byId = new Map(customVideos.map(v => [v.id, v]));
    let changed = false;
    arr.forEach(raw => {
      const v = normCustomVideo(raw);
      if (!v) return;
      const mine = byId.get(v.id);
      if (!mine) { byId.set(v.id, v); changed = true; return; }
      if (String(v.updatedAt || v.addedAt || '') > String(mine.updatedAt || mine.addedAt || '')) {
        byId.set(v.id, v);
        changed = true;
      }
    });
    if (changed) { customVideos = Array.from(byId.values()); saveCustomVideos(true); }
    return changed;
  }

export function manualAugmentItem(it, v){
    return Object.assign({}, it, {
      manual: true,
      targets: manualTargetsOf(v),
      manualUrl: v.url || '',
      manualThumb: v.thumb || '',
      manualShort: !!v.short
    });
  }

export function manualItem(v){
    const targets = manualTargetsOf(v);
    return {
      id: v.id,
      ch: v.channelId || targets[0] || 'mana',
      date: v.date,
      time: v.time || '',
      title: v.title || '',
      duration: v.duration || '',
      manual: true,
      targets,
      manualUrl: v.url || '',
      manualThumb: v.thumb || '',
      manualShort: !!v.short
    };
  }

export function proxyBase(){ return (store.getItem('bg_proxy') || PROXY_BASE).replace(/\/+$/, ''); }

export function customCache(channelId){
    try {
      const o = JSON.parse(store.getItem('ytch_' + channelId) || 'null');
      return o && Array.isArray(o.items) ? o : null;
    } catch (e) { return null; }
  }

export function toCustomItems(c, videos){
    return (videos || []).map(v => ({
      id: v.id,
      ch: c.id,
      date: v.date || v.publishedDate || '',
      time: v.time || '',
      title: v.title || '',
      duration: v.duration || '',
      isCustomCh: true,
      mengen: v.mengen === true || v.member === true,
      src: (v.mengen === true || v.member === true) ? 'mo' : ''
    })).filter(it => it.id && it.date);
  }

export async function fetchCustomChannel(c, pageToken, onProgress, opts){
    const base = proxyBase();
    if (!base) throw new Error('서버 주소가 아직 설정되지 않았어요.');
    const q = c.channelId || c.handle || c.ytChannelId;
    const o = opts || {};
    const days = o.days || 3650;
    const maxPages = o.maxPages || 18;
    const url = `${base}/?q=${encodeURIComponent(q)}&days=${days}&maxPages=${maxPages}` +
      (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '');
    const res = await fetch(url, {cache: 'no-store'});
    let data = null;
    try { data = await res.json(); } catch (e) {}
    if (!res.ok || !data || data.ok !== true) {
      throw new Error((data && data.error && data.error.message) || `서버 응답 오류 (${res.status})`);
    }
    if (onProgress) onProgress(data);
    return data;
  }

export async function fetchAllCustom(c, onProgress, firstPage){
    let token = '';
    let all = [];
    let channel = null;
    let guard = 0;
    let truncated = false;
    const fetchPage = async () => {
      const data = await fetchCustomChannel(c, token, onProgress);
      channel = channel || data.channel || null;
      all = all.concat(data.videos || []);
      token = data.nextPageToken || '';
      truncated = !!data.truncated;
      if (onProgress) onProgress({ collected: all.length, done: !token });
    };
    if (firstPage) {
      all = Array.isArray(firstPage.videos) ? firstPage.videos.slice() : [];
      channel = firstPage.channel || null;
      token = firstPage.nextPageToken || '';
      truncated = !!firstPage.truncated;
      if (token && onProgress) onProgress({ collected: all.length, done: false });
      while (token && guard++ < 14) await fetchPage();
    } else {
      do { await fetchPage(); } while (token && ++guard < 15);
    }
    return { videos: all, channel, truncated };
  }
