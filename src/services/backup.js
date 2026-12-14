/**
 * Backup payload assembly and tombstone tracking for keys deleted on another device.
 */

import { APP_VER } from '../core/constants.js';
import { activePreset } from '../core/presets.js';
import { S } from '../core/store.js';
import { customChannels } from './channels.js';
import { customVideos } from './custom-videos.js';
import { SYNC_KEY_RE, TOKEN_KEY } from './drive.js';
import { LEDGER_KEY, LEDGER_META_KEY, ledgerBackupFields } from './ledger-store.js';
import { backupValueOf } from './photos.js';
import { localSummaries } from './summaries.js';
import { loadTags } from './tags.js';

export const GONE_KEY = 'bg_gone';

export const GONE_DONE_KEY = 'gone_done';

export function loadGone(){
    try {
      const o = JSON.parse(localStorage.getItem(GONE_KEY) || '{}');
      return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {};
    } catch (e) { return {}; }
  }

export function saveGone(map){
    try { localStorage.setItem(GONE_KEY, JSON.stringify(map)); } catch (e) {}
  }

export function goneKeys(){ return new Set(Object.keys(loadGone()).filter(k => k !== GONE_KEY && SYNC_KEY_RE.test(k))); }

export function markGone(key){
    if (!key || !SYNC_KEY_RE.test(key)) return;
    const g = loadGone();
    g[key] = new Date().toISOString();
    saveGone(g);
  }

export function clearGone(key){
    const g = loadGone();
    if (g[key] === undefined) return;
    delete g[key];
    saveGone(g);
    try {
      const done = JSON.parse(localStorage.getItem(GONE_DONE_KEY) || '[]');
      const next = (Array.isArray(done) ? done : []).filter(k => k !== key);
      localStorage.setItem(GONE_DONE_KEY, JSON.stringify(next));
    } catch (e) {}
  }

export function savePayload(){
    const lgBack = ledgerBackupFields();
    const out = {
      version: 1,
      appVer: APP_VER,
      updatedAt: new Date().toISOString(),
      preset: activePreset(),
      customChannels: customChannels(),
      customVideos: customVideos,
      summaries: localSummaries(),
      tags: loadTags(),
      clips: {version: 1, items: S.clipItems, gone: S.clipGone},
      ledger: lgBack.ledger,
      ledgerMeta: lgBack.ledgerMeta,
      keys: {}
    };
    const goneSet = goneKeys();
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || k === TOKEN_KEY) continue;
      if (k === LEDGER_KEY || k === LEDGER_META_KEY) continue;

      if (SYNC_KEY_RE.test(k) && !goneSet.has(k)) {
        const v = backupValueOf(k, localStorage.getItem(k));
        if (v !== null) out.keys[k] = v;
      }
    }
    return out;
  }
