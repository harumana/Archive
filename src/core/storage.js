/**
 * Persistent key-value store for the archive app.
 *
 * Bulky user data (episode summaries, synced records, per-channel caches) lives
 * in IndexedDB and is mirrored in memory, so the rest of the app keeps reading
 * it synchronously through a localStorage-like facade. Small preferences stay in
 * localStorage, written defensively: a QuotaExceededError is caught and the
 * value is kept for the session instead of breaking rendering or Drive sync.
 *
 * Call `initStorage()` once during boot (it is async) before reading data: it
 * hydrates the in-memory mirror and moves bulky keys left in localStorage by
 * earlier versions into IndexedDB, then clears them to free space.
 */

const DB_NAME = 'archive-kv';
const DB_VERSION = 1;
const STORE = 'kv';

/* Keys stored in IndexedDB: the user records the Drive backup carries, plus the
   bulky per-channel caches (custom channel list, live/upcoming cache). */
const IDB_PREFIXES = [
  'summary_', 'watched_', 'todo_', 'star_', 'memo_', 'ts_', 'seg_',
  'custom_ev_', 'liked_songs_', 'ytch_', 'ytlive_'
];

export function isIdbKey(k){
    if (!k) return false;
    for (let i = 0; i < IDB_PREFIXES.length; i++) if (k.startsWith(IDB_PREFIXES[i])) return true;
    return false;
  }

let db = null;
let idbOK = false;

/* IndexedDB-backed keys mirrored here so synchronous reads keep working. */
const mem = new Map();

/* Small keys whose localStorage write failed (quota) — kept for this session. */
const localFallback = new Map();

/* Queued IndexedDB writes: key → string, or null for delete. */
let pendingWrites = new Map();
let flushScheduled = false;
let flushChain = Promise.resolve();

function openDb(){
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') { reject(new Error('indexedDB 없음')); return; }
      let req;
      try { req = indexedDB.open(DB_NAME, DB_VERSION); } catch (e) { reject(e); return; }
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, {keyPath: 'k'});
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('indexedDB 열기 실패'));
      req.onblocked = () => reject(new Error('indexedDB 차단됨'));
      setTimeout(() => reject(new Error('indexedDB 응답 없음')), 5000);
    });
  }

function readAllRows(){
    return new Promise(resolve => {
      try {
        const req = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => resolve([]);
      } catch (e) { resolve([]); }
    });
  }

function writeChunk(rows){
    return new Promise(resolve => {
      if (!rows.length) { resolve(true); return; }
      try {
        const tx = db.transaction(STORE, 'readwrite');
        const st = tx.objectStore(STORE);
        rows.forEach(([k, v]) => { if (v === null) st.delete(k); else st.put({k, v}); });
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch (e) { resolve(false); }
    });
  }

async function writeRows(rows){
    const CHUNK = 400;
    for (let i = 0; i < rows.length; i += CHUNK) {
      const ok = await writeChunk(rows.slice(i, i + CHUNK));
      if (!ok) return false;
    }
    return true;
  }

function scheduleFlush(){
    if (flushScheduled) return;
    flushScheduled = true;
    flushChain = flushChain.then(async () => {
      flushScheduled = false;
      if (!pendingWrites.size) return;
      const batch = Array.from(pendingWrites.entries());
      pendingWrites = new Map();
      const ok = await writeRows(batch);
      if (!ok) {
        try { console.warn('[archive] IndexedDB 저장 실패 — 이번 세션 동안은 메모리에만 유지해요'); } catch (e) {}
      }
    }).catch(() => {});
  }

/** Resolves once every queued IndexedDB write has been committed. */
export function flushStorage(){ return flushChain; }

/**
 * Opens IndexedDB, mirrors its rows into memory, and migrates bulky keys that
 * older versions had stored in localStorage (freeing the quota they occupied).
 */
export async function initStorage(){
    if (idbOK) return true;
    try {
      db = await openDb();
      idbOK = true;
    } catch (e) {
      db = null; idbOK = false;
      try { console.warn('[archive] IndexedDB 를 열지 못해 예전 저장소를 계속 씁니다', e); } catch (_) {}
      return false;
    }

    const rows = await readAllRows();
    rows.forEach(r => { if (r && typeof r.k === 'string' && typeof r.v === 'string') mem.set(r.k, r.v); });

    const legacyKeys = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (isIdbKey(k)) legacyKeys.push(k);
      }
    } catch (e) {}
    if (!legacyKeys.length) return true;

    const rowsToWrite = [];
    legacyKeys.forEach(k => {
      let v = null;
      try { v = localStorage.getItem(k); } catch (e) { v = null; }
      if (v === null) return;
      if (!mem.has(k)) { mem.set(k, v); rowsToWrite.push([k, v]); }
    });
    const ok = await writeRows(rowsToWrite);
    if (!ok) {
      /* Keep the localStorage copies so nothing is lost; the memory mirror still
         serves this session and the next boot retries the migration. */
      try { console.warn('[archive] 저장소 이전을 마치지 못했어요 — 다음에 다시 시도해요'); } catch (e) {}
      return false;
    }
    legacyKeys.forEach(k => { try { localStorage.removeItem(k); } catch (e) {} });
    try { console.info('[archive] 큰 데이터를 IndexedDB 로 옮겼어요 (' + legacyKeys.length + '개 키)'); } catch (e) {}
    return true;
  }

function localGet(k){
    if (localFallback.has(k)) return localFallback.get(k);
    try { return localStorage.getItem(k); } catch (e) { return null; }
  }

function localSet(k, v){
    try {
      localStorage.setItem(k, v);
      localFallback.delete(k);
      return true;
    } catch (e) {
      localFallback.set(k, v);
      try { console.warn('[archive] 로컬 저장소 쓰기 실패 — ' + k + ' 값은 이번 세션에만 기억해요', e && e.name); } catch (_) {}
      return false;
    }
  }

export const store = {
    get length(){ return this.keys().length; },

    key(i){
      const list = this.keys();
      return i >= 0 && i < list.length ? list[i] : null;
    },

    keys(){
      const out = [];
      const seen = new Set();
      if (idbOK) {
        for (const k of mem.keys()) { out.push(k); seen.add(k); }
      }
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (!k || seen.has(k)) continue;
          if (idbOK && isIdbKey(k)) continue;   /* legacy copy already served from mem */
          out.push(k); seen.add(k);
        }
      } catch (e) {}
      for (const k of localFallback.keys()) {
        if (!seen.has(k)) { out.push(k); seen.add(k); }
      }
      return out;
    },

    getItem(k){
      if (!k) return null;
      if (idbOK && isIdbKey(k)) return mem.has(k) ? mem.get(k) : null;
      return localGet(k);
    },

    setItem(k, v){
      if (!k) return false;
      const s = String(v);
      if (idbOK && isIdbKey(k)) {
        mem.set(k, s);
        pendingWrites.set(k, s);
        scheduleFlush();
        return true;
      }
      return localSet(k, s);
    },

    removeItem(k){
      if (!k) return;
      if (idbOK && isIdbKey(k)) {
        mem.delete(k);
        pendingWrites.set(k, null);
        scheduleFlush();
        return;
      }
      localFallback.delete(k);
      try { localStorage.removeItem(k); } catch (e) {}
    },
  };

/** True when the store runs on IndexedDB (after a successful initStorage). */
export function storageBackendIsIdb(){ return idbOK; }
