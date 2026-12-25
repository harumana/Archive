/**
 * Google Drive sync: OAuth session handling, `archive-backup.json` upload and
 * download, and three-way merge of remote and local state.
 */

import { APP_VER, APP_VERSION, PRESET_JJOO, PRESET_KEY, PRESET_OGU, appVerNumOf } from '../core/constants.js';
import { S } from '../core/store.js';
import { GONE_DONE_KEY, GONE_KEY, goneKeys, loadGone, saveGone, savePayload } from './backup.js';
import { customChannels, normalizeCustomChannels } from './channels.js';
import { canonicalizeChannelIds } from './channel-canon.js';
import { mergeClipsPayload } from './clips.js';
import { CUSTOM_VID_KEY, mergeCustomVideos } from './custom-videos.js';
import { LEDGER_KEY, LEDGER_META_KEY, mergeLedgerRemote } from './ledger-store.js';
import { absorbCustomPhotos, forgetPhotos, photoMap, refreshCustomKey, stripCustomForLocal } from './photos.js';
import { SEG_PREFIX, mergeUserSegs } from './setlists.js';
import { SUM_PREFIX, loadSummaries, normSummaryRec, sumExtras, sumMap } from './summaries.js';
import { TAG_KEY, loadTags, normTagList, saveTagMap } from './tags.js';
import { store } from '../core/storage.js';

const OAUTH_CLIENT_ID = '913725697175-67u6qe3r7nl33hhcknfsr4n4svmdfs4g.apps.googleusercontent.com';

const DRIVE_FILE_NAME = 'archive-backup.json';

const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/drive'];

export const TOKEN_KEY = 'bg_g_session';

export const DRIVE_ON_KEY = 'bg_drive_on';

export const SYNC_KEY_RE = /^(watched_|todo_|star_|memo_|ts_|summary_|custom_ev_|seg_|bg_|liked_songs_)/;

export const syncState = { token: '', exp: 0, fileId: '', scopeIdx: 0, lastSaved: 0, busy: false, err: '', note: '', remoteVer: 0, gis: null };

function hasValidToken(){ return !!syncState.token && Date.now() < syncState.exp - 30000; }

export function driveConnected(){
    try { if (store.getItem(DRIVE_ON_KEY) === '1') return true; } catch (e) {}
    return hasValidToken();
  }

function loadGis(){
    if (window.google && window.google.accounts && window.google.accounts.oauth2) return Promise.resolve();
    if (syncState.gis) return syncState.gis;
    syncState.gis = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true; s.defer = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('구글 로그인 스크립트를 불러오지 못했어요.'));
      document.head.appendChild(s);
    });
    return syncState.gis;
  }

export function requestToken(interactive){
    return loadGis().then(() => new Promise((resolve, reject) => {
      const scope = DRIVE_SCOPES[Math.min(syncState.scopeIdx, DRIVE_SCOPES.length - 1)];
      const client = window.google.accounts.oauth2.initTokenClient({
        client_id: OAUTH_CLIENT_ID,
        scope,
        callback: (resp) => {
          if (resp && resp.access_token) {
            syncState.token = resp.access_token;
            syncState.exp = Date.now() + Number(resp.expires_in || 3500) * 1000;
            try {
              store.setItem(TOKEN_KEY, JSON.stringify({ t: syncState.token, e: syncState.exp, s: syncState.scopeIdx }));
              store.setItem(DRIVE_ON_KEY, '1');
            } catch (e) {}
            resolve(syncState.token);
          } else {
            const code = (resp && resp.error) || 'access_denied';
            const err = new Error(code === 'access_denied' ? '연결이 취소되었어요.' : `구글 연결에 실패했어요 (${code})`);
            err.code = code;
            reject(err);
          }
        },
        error_callback: (err) => {
          const e = new Error((err && err.message) || '구글 연결에 실패했어요.');
          e.code = (err && err.type) || 'error';
          reject(e);
        },
      });
      client.requestAccessToken(interactive ? { prompt: 'consent' } : { prompt: '' });
    })).catch(err => {
      if (err && /invalid_scope|invalid_request|bad_request/i.test(String(err.code || '') + ' ' + err.message) && syncState.scopeIdx < DRIVE_SCOPES.length - 1) {
        syncState.scopeIdx++;
        return requestToken(interactive);
      }
      throw err;
    });
  }

function driveFetch(path, opts){
    const o = Object.assign({}, opts || {});
    o.headers = Object.assign({ Authorization: 'Bearer ' + syncState.token }, (opts && opts.headers) || {});
    return fetch('https://www.googleapis.com/' + path, o);
  }

async function findDriveFile(){
    const q = encodeURIComponent(`name='${DRIVE_FILE_NAME}' and trashed=false`);
    const res = await driveFetch(`drive/v3/files?q=${q}&spaces=drive&fields=files(id,name,modifiedTime)`);
    if (!res.ok) throw new Error(`드라이브 파일을 찾지 못했어요 (${res.status})`);
    const d = await res.json();
    const f = (d.files || [])[0];
    return f ? f.id : '';
  }

async function downloadDrive(){
    const id = syncState.fileId || await findDriveFile();
    if (!id) return null;
    syncState.fileId = id;
    const res = await driveFetch(`drive/v3/files/${encodeURIComponent(id)}?alt=media`);
    if (!res.ok) return null;
    try { return await res.json(); } catch (e) { return null; }
  }

async function uploadDrive(payload){
    const body = JSON.stringify(payload);
    let id = syncState.fileId || await findDriveFile();
    if (id) {
      const res = await driveFetch(`upload/drive/v3/files/${encodeURIComponent(id)}?uploadType=media`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body
      });
      if (!res.ok) throw new Error(`드라이브 저장 실패 (${res.status})`);
    } else {
      const meta = JSON.stringify({ name: DRIVE_FILE_NAME, mimeType: 'application/json', appProperties: { app: 'archive-web' } });
      const form = new FormData();
      form.append('metadata', new Blob([meta], { type: 'application/json' }));
      form.append('file', new Blob([body], { type: 'application/json' }));
      const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
        method: 'POST', headers: { Authorization: 'Bearer ' + syncState.token }, body: form
      });
      if (!res.ok) throw new Error(`드라이브 파일 생성 실패 (${res.status})`);
      const d = await res.json();
      syncState.fileId = d.id || '';
    }
    syncState.lastSaved = Date.now();
  }

function mergeRemote(remote){
    if (!remote) return false;
    let changed = false;

    const remoteSums = (remote && remote.summaries) || {};
    Object.keys(remoteSums).forEach(id => {
      const rec = normSummaryRec(remoteSums[id]);
      if (!rec) return;
      const local = sumMap[id];
      const newer = !local || (rec.updatedAt && (!local.updatedAt || rec.updatedAt > local.updatedAt));
      const gainKo = !!(rec.koTitle && (!local || !local.koTitle));

      const gainExtra = !!(local && Object.keys(sumExtras(rec)).some(k => local[k] === undefined));
      if (!newer && !gainKo && !gainExtra) return;

      const merged = newer
        ? Object.assign({}, sumExtras(local), rec, {
            title: rec.title || (S.items.get(id) ? (S.items.get(id).koTitle || S.items.get(id).title) : ''),
            koTitle: rec.koTitle || (local && local.koTitle) || ''
          })
        : Object.assign({}, sumExtras(rec), local, {koTitle: rec.koTitle || (local && local.koTitle) || ''});
      try {
        store.setItem(SUM_PREFIX + id, JSON.stringify(merged));
        sumMap[id] = merged;
        changed = true;
      } catch (e) {}
    });
    const keys = remote.keys || {};
    let tagsFromKeys = false;

    const remoteGone = (() => {
      try {
        const raw = keys[GONE_KEY];
        const o = raw ? JSON.parse(raw) : {};
        return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {};
      } catch (e) { return {}; }
    })();
    const goneMap = loadGone();
    let goneChanged = false;
    Object.keys(remoteGone).forEach(k => {
      if (goneMap[k] === undefined || String(remoteGone[k]) > String(goneMap[k])) { goneMap[k] = remoteGone[k]; goneChanged = true; }
    });
    if (goneChanged) { saveGone(goneMap); changed = true; }
    const goneSet = goneKeys();

    Object.keys(keys).forEach(k => {
      if (k.indexOf(SEG_PREFIX) !== 0) return;
      if (goneSet.has(k)) return;
      const vid = k.slice(SEG_PREFIX.length);
      if (!/^[A-Za-z0-9_-]{11}$/.test(vid)) return;
      let robj = null;
      try { robj = JSON.parse(keys[k] || 'null'); } catch (e) { robj = null; }
      if (robj && Array.isArray(robj.items) && mergeUserSegs(vid, robj.items)) changed = true;
    });
    Object.keys(keys).forEach(k => {
      if (!SYNC_KEY_RE.test(k) || k === 'bg_custom_ch' || k === 'bg_preset' || k === CUSTOM_VID_KEY) return;
      if (k === LEDGER_KEY || k === LEDGER_META_KEY) return;
      if (k === GONE_KEY) return;
      if (k.indexOf(SEG_PREFIX) === 0) return;
      if (goneSet.has(k)) return;

      if (k.indexOf('custom_ev_') === 0) {
        let robj = null; try { robj = JSON.parse(keys[k] || 'null'); } catch (e) { robj = null; }
        if (!robj || !robj.id) return;
        const hadPhotos = !!(photoMap.get(robj.id) && photoMap.get(robj.id).imgs.length);
        absorbCustomPhotos(robj);
        const rawLocal = store.getItem(k);
        if (rawLocal === null) {
          try { store.setItem(k, JSON.stringify(stripCustomForLocal(robj))); changed = true; } catch (e) {}
        } else {
          let lobj = null; try { lobj = JSON.parse(rawLocal); } catch (e) { lobj = null; }
          const fixXKind = !!(lobj && lobj.kind === 'x' && robj.kind === 'memo');
          const newer = !!(robj.updatedAt && (!lobj || !lobj.updatedAt || robj.updatedAt > lobj.updatedAt));
          if (fixXKind || newer) {
            try { store.setItem(k, JSON.stringify(stripCustomForLocal(robj))); changed = true; } catch (e) {}
          } else if (!hadPhotos && photoMap.has(robj.id)) {
            if (refreshCustomKey(k)) changed = true;
          }
        }
        return;
      }
      if (k === 'liked_songs_v1') {
        let rArr = null; try { rArr = JSON.parse(keys[k] || 'null'); } catch (e) { rArr = null; }
        if (!Array.isArray(rArr)) return;
        let lArr = []; try { lArr = JSON.parse(store.getItem(k) || '[]'); } catch (e) { lArr = []; }
        if (!Array.isArray(lArr)) lArr = [];
        const keyOf = x => String((x && x.vid) || '') + '@' + Math.floor(Number(x && x.start) || 0);
        const seen = new Set(lArr.map(keyOf));
        let added = false;
        rArr.forEach(x => {
          if (!x || !x.vid) return;
          const xk = keyOf(x);
          if (!seen.has(xk)) { seen.add(xk); lArr.push(x); added = true; }
        });
        if (added) {
          try { store.setItem(k, JSON.stringify(lArr)); changed = true; } catch (e) {}
        }
        return;
      }
      if (store.getItem(k) === null) {
        store.setItem(k, keys[k]);
        changed = true;
        if (k === TAG_KEY) tagsFromKeys = true;
      }
    });

    if (goneSet.size) {
      let done = [];
      try { done = JSON.parse(store.getItem(GONE_DONE_KEY) || '[]'); } catch (e) {}
      const doneSet = new Set(Array.isArray(done) ? done : []);
      let doneChanged = false;
      goneSet.forEach(k => {
        if (doneSet.has(k)) return;
        try {
          if (store.getItem(k) !== null) { store.removeItem(k); changed = true; }
          if (k.indexOf('custom_ev_') === 0) forgetPhotos(k.slice(10));
          doneSet.add(k); doneChanged = true;
        } catch (e) {}
      });
      if (doneChanged) { try { store.setItem(GONE_DONE_KEY, JSON.stringify(Array.from(doneSet))); } catch (e) {} }
    }
    if (tagsFromKeys) loadTags(true);

    const remoteTags = (remote && remote.tags) || {};
    let tagsMerged = false;
    Object.keys(remoteTags).forEach(id => {
      const v = remoteTags[id];
      if (!Array.isArray(v)) return;
      const mine = loadTags();
      if (mine[id] !== undefined) return;
      mine[id] = normTagList(v);
      changed = true;
      tagsMerged = true;
    });
    if (tagsMerged) saveTagMap(true);

    if (remote.clips && mergeClipsPayload(remote.clips)) changed = true;

    if (remote.customVideos && mergeCustomVideos(remote.customVideos)) changed = true;
    if (keys[CUSTOM_VID_KEY] !== undefined) {
      try { if (mergeCustomVideos(JSON.parse(keys[CUSTOM_VID_KEY]))) changed = true; } catch (e) {}
    }
    try {
      const local = customChannels();
      const byId = new Map(local.map(c => [c.channelId, c]));
      let chAdded = false;
      (remote.customChannels || []).forEach(c => {
        if (c && c.channelId && !byId.has(c.channelId)) { byId.set(c.channelId, c); changed = true; chAdded = true; }
      });
      if (chAdded) store.setItem('bg_custom_ch', JSON.stringify(Array.from(byId.values())));
      if (byId.size) {
        let favNow = [];
        try { favNow = JSON.parse(store.getItem('bg_fav_ch') || '[]'); } catch (_) {}
        if (!Array.isArray(favNow) || !favNow.length) {
          store.setItem('bg_fav_ch', JSON.stringify(Array.from(byId.values()).map(c => c.id)));
          changed = true;
        }
      }
    } catch (e) {}

    if (mergeLedgerRemote(remote)) changed = true;
    normalizeCustomChannels();
    /* 드라이브 백업에서 온 옛 yt_… 미러·참조도 여기서 전부 공식 슬러그로 합친다 */
    if (canonicalizeChannelIds()) changed = true;
    if (!store.getItem(PRESET_KEY) && (remote.preset === PRESET_JJOO || remote.preset === PRESET_OGU)) { store.setItem(PRESET_KEY, remote.preset); changed = true; }
    if (changed) { loadSummaries(); loadTags(true); }
    return changed;
  }

async function ensureToken(interactiveIfNeeded){
    if (hasValidToken()) return syncState.token;
    if (!driveConnected()) return '';
    try { return await requestToken(false); }
    catch (e) {
      if (interactiveIfNeeded) return await requestToken(true);
      throw e;
    }
  }

export async function drivePullThenPush(interactive){
    if (!driveConnected()) return false;
    await ensureToken(!!interactive);
    const remote = await downloadDrive();
    const remoteVer = appVerNumOf(remote && remote.appVer);
    if (remoteVer) syncState.remoteVer = remoteVer;
    mergeRemote(remote);

    if (remoteVer > APP_VER) {
      syncState.note = `드라이브에 더 새 버전(${remoteVer})의 기록이 있어요. 이 기기(${APP_VERSION})는 받아오기만 하고 덮어쓰지 않았어요.`;
      syncState.err = '';
      try { console.info('[archive] newer remote appVer', remoteVer, '> local', APP_VER, '- pull only'); } catch (e) {}
      return true;
    }
    await uploadDrive(savePayload());
    syncState.err = '';
    syncState.note = '';
    return true;
  }

async function drivePush(){
    if (!driveConnected() || syncState.busy) return false;

    if (syncState.remoteVer > APP_VER) {
      syncState.note = `드라이브에 더 새 버전(${syncState.remoteVer})의 기록이 있어요. 이 기기(${APP_VERSION})는 올리지 않고 기기에만 저장했어요.`;
      return false;
    }
    syncState.busy = true;
    try {
      await ensureToken(false);
      await uploadDrive(savePayload());
      syncState.err = '';
      return true;
    }
    catch (e) { syncState.err = (e && e.message) || '저장 실패'; return false; }
    finally { syncState.busy = false; }
  }

let syncTimer = null;

export function scheduleSync(immediate){
    if (!driveConnected()) return;
    clearTimeout(syncTimer);
    if (immediate) { drivePush(); return; }
    syncTimer = setTimeout(() => { drivePush(); }, 4000);
  }

export function restoreSyncSession(){
    let raw = null;
    try { raw = store.getItem(TOKEN_KEY); } catch (e) {}
    if (raw) {
      try {
        const o = JSON.parse(raw);
        if (o && o.t && o.e && Date.now() < o.e - 30000) {
          syncState.token = o.t; syncState.exp = o.e; syncState.scopeIdx = o.s || 0;
          return true;
        }
      } catch (e) {}
    }
    return driveConnected();
  }
