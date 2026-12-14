/**
 * Photo storage: IndexedDB persistence, image downscaling, and the migration of
 * legacy base64 photos out of `localStorage`.
 */

const PHOTO_DB = 'archive-photos';

const PHOTO_STORE = 'photos';

export const photoMap = new Map();

let photoDbPromise = null;

let photoWriteChain = Promise.resolve();

function openPhotoDb(){
    if (photoDbPromise) return photoDbPromise;
    photoDbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error('indexedDB 없음')); return; }
      let req;
      try { req = indexedDB.open(PHOTO_DB, 1); } catch (e) { reject(e); return; }
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PHOTO_STORE)) db.createObjectStore(PHOTO_STORE, {keyPath: 'id'});
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('indexedDB 열기 실패'));
      req.onblocked = () => reject(new Error('indexedDB 차단됨'));

      setTimeout(() => reject(new Error('indexedDB 응답 없음')), 4000);
    }).catch(err => {
      try { console.warn('[archive] 사진 저장소를 열지 못했어요 — 예전처럼 localStorage 에 담아요', err); } catch (e) {}
      return null;
    });
    return photoDbPromise;
  }

export async function idbPhotoPut(rec){
    const db = await openPhotoDb();
    if (!db) return false;
    return new Promise(resolve => {
      try {
        const tx = db.transaction(PHOTO_STORE, 'readwrite');
        tx.objectStore(PHOTO_STORE).put(rec);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch (e) { resolve(false); }
    });
  }

async function idbPhotoGet(id){
    const db = await openPhotoDb();
    if (!db) return null;
    return new Promise(resolve => {
      try {
        const req = db.transaction(PHOTO_STORE, 'readonly').objectStore(PHOTO_STORE).get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
  }

async function idbPhotoAll(){
    const db = await openPhotoDb();
    if (!db) return [];
    return new Promise(resolve => {
      try {
        const req = db.transaction(PHOTO_STORE, 'readonly').objectStore(PHOTO_STORE).getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => resolve([]);
      } catch (e) { resolve([]); }
    });
  }

async function idbPhotoDel(id){
    const db = await openPhotoDb();
    if (!db) return false;
    return new Promise(resolve => {
      try {
        const tx = db.transaction(PHOTO_STORE, 'readwrite');
        tx.objectStore(PHOTO_STORE).delete(id);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) { resolve(false); }
    });
  }

export async function loadPhotoIndex(){
    const rows = await idbPhotoAll();
    rows.forEach(r => {
      if (!r || !r.id || !Array.isArray(r.imgs) || !r.imgs.length) return;
      if (photoMap.has(r.id)) return;
      photoMap.set(r.id, {imgs: r.imgs, updatedAt: r.updatedAt || ''});
    });
    return photoMap.size;
  }

function queuePhotoWrite(id){
    const ph = photoMap.get(id);
    if (!ph) return;
    const rec = {id, imgs: ph.imgs.slice(), updatedAt: ph.updatedAt || new Date().toISOString()};
    photoWriteChain = photoWriteChain.then(() => idbPhotoPut(rec)).catch(() => false);
  }

export function forgetPhotos(id){
    if (!id) return;
    photoMap.delete(id);
    photoWriteChain = photoWriteChain.then(() => idbPhotoDel(id)).catch(() => false);
  }

function splitPhotosOf(obj){
    const imgs = Array.isArray(obj && obj.imgs) ? obj.imgs.filter(Boolean) : [];
    if (!imgs.length && obj && obj.customImg) imgs.push(obj.customImg);
    return imgs;
  }

export function absorbCustomPhotos(obj){
    if (!obj || !obj.id) return false;
    const imgs = splitPhotosOf(obj);
    if (!imgs.length) return false;
    const cur = photoMap.get(obj.id);
    if (cur && cur.imgs && cur.imgs.length >= imgs.length) return true;
    photoMap.set(obj.id, {imgs: imgs.slice(), updatedAt: new Date().toISOString()});
    queuePhotoWrite(obj.id);
    return true;
  }

export function stripCustomForLocal(obj){
    const ph = photoMap.get(obj.id);
    const imgs = (ph && ph.imgs) ? ph.imgs : [];
    const out = Object.assign({}, obj, {imgs: [], customImg: ''});
    delete out.imgRef; delete out.imgN;
    if (imgs.length) { out.imgRef = 1; out.imgN = imgs.length; }
    else if (obj && obj.customImg) out.customImg = obj.customImg;
    return out;
  }

export function backupValueOf(k, raw){
    if (!k || k.indexOf('custom_ev_') !== 0) return raw;
    let obj;
    try { obj = JSON.parse(raw || 'null'); } catch (e) { return raw; }
    if (!obj || !obj.id) return raw;
    const inline = Array.isArray(obj.imgs) ? obj.imgs.filter(Boolean) : [];
    const ph = photoMap.get(obj.id);
    const imgs = inline.length ? inline : ((ph && ph.imgs) ? ph.imgs : []);
    if (!imgs.length && obj.imgRef) return null;
    const out = Object.assign({}, obj);
    delete out.imgRef; delete out.imgN;
    if (imgs.length) { out.imgs = imgs.slice(); out.customImg = ''; }
    else { out.imgs = []; }
    return JSON.stringify(out);
  }

export function storeCustomKey(k, raw){
    let obj;
    try { obj = JSON.parse(raw || 'null'); } catch (e) { return false; }
    if (!obj || !obj.id) return false;
    absorbCustomPhotos(obj);
    try { localStorage.setItem(k, JSON.stringify(stripCustomForLocal(obj))); return true; }
    catch (e) { return false; }
  }

export function refreshCustomKey(k){
    let raw = null; try { raw = localStorage.getItem(k); } catch (e) { return false; }
    if (raw === null) return false;
    let obj; try { obj = JSON.parse(raw); } catch (e) { return false; }
    if (!obj || !obj.id) return false;
    const next = JSON.stringify(stripCustomForLocal(obj));
    if (next === raw) return false;
    try { localStorage.setItem(k, next); return true; } catch (e) { return false; }
  }

export async function migratePhotosToIdb(){
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.indexOf('custom_ev_') === 0) keys.push(k);
    }
    let moved = 0;
    const t0 = Date.now();
    for (const k of keys) {
      if (Date.now() - t0 > 6000) break;
      let obj;
      try { obj = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { continue; }
      if (!obj || !obj.id) continue;
      const imgs = splitPhotosOf(obj);
      if (!imgs.length) continue;
      const rec = {id: obj.id, imgs, updatedAt: new Date().toISOString()};
      if (!(await idbPhotoPut(rec))) continue;
      const back = await idbPhotoGet(obj.id);
      if (!back || !Array.isArray(back.imgs) || back.imgs.length !== imgs.length) continue;
      photoMap.set(obj.id, {imgs: back.imgs, updatedAt: rec.updatedAt});
      try { localStorage.setItem(k, JSON.stringify(stripCustomForLocal(obj))); moved++; } catch (e) {}
    }
    return moved;
  }

function drawToJpeg(img, maxSide, quality){
    let w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    const long = Math.max(w, h);
    if (long > maxSide) {
      const k = maxSide / long;
      w = Math.round(w * k); h = Math.round(h * k);
    }
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, w); cv.height = Math.max(1, h);
    const ctx = cv.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(img, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/jpeg', quality);
  }

export async function compressImageFile(file, maxSide, quality){
    const side = maxSide || 900, q = quality || 0.78;
    if (window.createImageBitmap) {
      let bmp = null;
      try { bmp = await createImageBitmap(file, {imageOrientation: 'from-image'}); } catch (e) { bmp = null; }
      if (bmp) {
        try { return drawToJpeg(bmp, side, q); }
        finally { try { if (bmp.close) bmp.close(); } catch (e) {} }
      }
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => { try { resolve(drawToJpeg(img, side, q)); } catch (e) { reject(e); } };
        img.onerror = reject;
        img.src = reader.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

export function shrinkDataUrl(dataUrl, maxSide, quality){
    return new Promise(resolve => {
      if (!dataUrl) { resolve(''); return; }
      const img = new Image();
      img.onload = () => { try { resolve(drawToJpeg(img, maxSide, quality)); } catch (e) { resolve(dataUrl); } };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });
  }
