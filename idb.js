/* PhotoStore v5 — IndexedDB persistence for 포토 셀렉터.
 * DB: photo_selector_v5 (v2: v17 LUT 사용자 프리셋 스토어 추가)
 *   photos      : { id, name, folder, size, w, h, order, savedAt, raw, hist, exif,
 *                   override, note, genreManual, focus, kind? }  (metadata + analysis)
 *   thumbs      : { id, blob }   compact card thumbnails — ≤360px long side, WebP/JPEG (~15–30KB)
 *   views       : { id, blob }   screen previews — fit inside 1080×2340 (portrait) / 2340×1080 (landscape), WebP/JPEG q0.84
 *   insta       : { id, kind, date, name, score, ... raw }  Instagram tab records
 *   instaThumbs : { id, blob }
 *   lutPresets  : { id, name, presetId, strength, grainOn, halationOn, cubeName?, cube?{size,data}, savedAt }  v17 사용자 커스텀 LUT 프리셋
 * Falls back to "unavailable" (memory-only) when IndexedDB is missing or blocked. */
(function (root) {
  'use strict';
  var DB_NAME = 'photo_selector_v5';
  var DB_VER = 2;
  var db = null;
  var available = false;
  var lastError = '';
  var STORES = ['photos', 'thumbs', 'views', 'insta', 'instaThumbs', 'lutPresets'];

  function open() {
    return new Promise(function (resolve) {
      if (db) { resolve(true); return; }
      if (typeof indexedDB === 'undefined' || !indexedDB) { available = false; lastError = 'IndexedDB 미지원'; resolve(false); return; }
      var req;
      try { req = indexedDB.open(DB_NAME, DB_VER); }
      catch (e) { available = false; lastError = String(e && e.message || e); resolve(false); return; }
      req.onupgradeneeded = function () {
        var d = req.result;
        STORES.forEach(function (s) {
          if (!d.objectStoreNames.contains(s)) {
            try { d.createObjectStore(s, { keyPath: 'id' }); } catch (e) {}
          }
        });
      };
      req.onsuccess = function () { db = req.result; available = true; resolve(true); };
      req.onerror = function () { available = false; lastError = String((req.error && req.error.message) || 'open error'); resolve(false); };
      req.onblocked = function () { available = false; lastError = 'blocked'; resolve(false); };
    });
  }

  function isAvailable() { return !!db && available; }

  function txDone(t) {
    return new Promise(function (res, rej) {
      t.oncomplete = function () { res(); };
      t.onerror = function () { rej(t.error || new Error('tx error')); };
      t.onabort = function () { rej(t.error || new Error('tx abort')); };
    });
  }
  function reqP(r) {
    return new Promise(function (res, rej) {
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
  }

  /* ---- photos ---- */
  function putPhoto(rec) {
    if (!db) return Promise.resolve(false);
    try {
      var t = db.transaction('photos', 'readwrite');
      t.objectStore('photos').put(rec);
      return txDone(t).then(function () { return true; }).catch(function (e) { lastError = String(e && e.message || e); return false; });
    } catch (e) { lastError = String(e && e.message || e); return Promise.resolve(false); }
  }
  /* Batch: photos + thumbs + views in one transaction. entries: [{rec, thumb, view}] */
  async function putBatch(entries) {
    if (!db) await open();
    if (!db || !entries || !entries.length) return false;
    try {
      var t = db.transaction(['photos', 'thumbs', 'views'], 'readwrite');
      var sp = t.objectStore('photos'), st = t.objectStore('thumbs'), sv = t.objectStore('views');
      entries.forEach(function (e) {
        if (e.rec) sp.put(e.rec);
        if (e.thumb) st.put({ id: e.id, blob: e.thumb });
        if (e.view) sv.put({ id: e.id, blob: e.view });
      });
      return txDone(t).then(function () { return true; }).catch(function (err) { lastError = String(err && err.message || err); return false; });
    } catch (e) { lastError = String(e && e.message || e); return Promise.resolve(false); }
  }
  async function getAllPhotos() {
    if (!db) await open();
    if (!db) return [];
    try { return reqP(db.transaction('photos', 'readonly').objectStore('photos').getAll()).catch(function () { return []; }); }
    catch (e) { return Promise.resolve([]); }
  }
  async function getAllThumbs() {
    if (!db) await open();
    if (!db) return [];
    try { return reqP(db.transaction('thumbs', 'readonly').objectStore('thumbs').getAll()).catch(function () { return []; }); }
    catch (e) { return Promise.resolve([]); }
  }
  async function getView(id) {
    if (!db) await open();
    if (!db) return null;
    try {
      return reqP(db.transaction('views', 'readonly').objectStore('views').get(id)).then(function (r) { return r ? r.blob : null; }).catch(function () { return null; });
    } catch (e) { return Promise.resolve(null); }
  }
  function deletePhoto(id) {
    if (!db) return Promise.resolve(false);
    try {
      var t = db.transaction(['photos', 'thumbs', 'views'], 'readwrite');
      t.objectStore('photos').delete(id); t.objectStore('thumbs').delete(id); t.objectStore('views').delete(id);
      return txDone(t).then(function () { return true; }).catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }
  function clearAll() {
    if (!db) return Promise.resolve(false);
    try {
      var t = db.transaction(['photos', 'thumbs', 'views'], 'readwrite');
      ['photos', 'thumbs', 'views'].forEach(function (s) { t.objectStore(s).clear(); });
      return txDone(t).then(function () { return true; }).catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }

  /* ---- insta ---- */
  async function putInstaBatch(entries) {
    if (!db) await open();
    if (!db || !entries || !entries.length) return false;
    try {
      var t = db.transaction(['insta', 'instaThumbs'], 'readwrite');
      var si = t.objectStore('insta'), st = t.objectStore('instaThumbs');
      entries.forEach(function (e) {
        if (e.rec) si.put(e.rec);
        if (e.thumb) st.put({ id: e.id, blob: e.thumb });
      });
      return txDone(t).then(function () { return true; }).catch(function (err) { lastError = String(err && err.message || err); return false; });
    } catch (e) { lastError = String(e && e.message || e); return Promise.resolve(false); }
  }
  async function getAllInsta() {
    if (!db) await open();
    if (!db) return [];
    try { return reqP(db.transaction('insta', 'readonly').objectStore('insta').getAll()).catch(function () { return []; }); }
    catch (e) { return Promise.resolve([]); }
  }
  async function getAllInstaThumbs() {
    if (!db) await open();
    if (!db) return [];
    try { return reqP(db.transaction('instaThumbs', 'readonly').objectStore('instaThumbs').getAll()).catch(function () { return []; }); }
    catch (e) { return Promise.resolve([]); }
  }
  function putInsta(rec, thumb) {
    return putInstaBatch([{ id: rec.id, rec: rec, thumb: thumb || null }]);
  }
  function deleteInsta(id) {
    if (!db) return Promise.resolve(false);
    try {
      var t = db.transaction(['insta', 'instaThumbs'], 'readwrite');
      t.objectStore('insta').delete(id); t.objectStore('instaThumbs').delete(id);
      return txDone(t).then(function () { return true; }).catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }
  function clearInsta() {
    if (!db) return Promise.resolve(false);
    try {
      var t = db.transaction(['insta', 'instaThumbs'], 'readwrite');
      t.objectStore('insta').clear(); t.objectStore('instaThumbs').clear();
      return txDone(t).then(function () { return true; }).catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }

  /* v16 저장소 관리: 미리보기 캐시 전체 크기(바이트)와 미리보기만 비우기 */
  async function getAllViews() {
    if (!db) await open();
    if (!db) return [];
    try { return reqP(db.transaction('views', 'readonly').objectStore('views').getAll()).catch(function () { return []; }); }
    catch (e) { return []; }
  }
  function clearViews() {
    if (!db) return Promise.resolve(false);
    try {
      var t = db.transaction(['views'], 'readwrite');
      t.objectStore('views').clear();
      return txDone(t).then(function () { return true; }).catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }

  /* v17: 사용자 커스텀 LUT 프리셋 (IndexedDB 영속화) */
  async function putLutPreset(rec) {
    if (!db) await open();
    if (!db || !rec || !rec.id) return false;
    try {
      var t = db.transaction('lutPresets', 'readwrite');
      t.objectStore('lutPresets').put(rec);
      return txDone(t).then(function () { return true; }).catch(function (e) { lastError = String(e && e.message || e); return false; });
    } catch (e) { lastError = String(e && e.message || e); return false; }
  }
  async function getAllLutPresets() {
    if (!db) await open();
    if (!db) return [];
    try { return reqP(db.transaction('lutPresets', 'readonly').objectStore('lutPresets').getAll()).catch(function () { return []; }); }
    catch (e) { return []; }
  }
  function deleteLutPreset(id) {
    if (!db) return Promise.resolve(false);
    try {
      var t = db.transaction('lutPresets', 'readwrite');
      t.objectStore('lutPresets').delete(id);
      return txDone(t).then(function () { return true; }).catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }

  root.PhotoStore = {
    DB_NAME: DB_NAME,
    open: open,
    isAvailable: isAvailable,
    lastError: function () { return lastError; },
    putPhoto: putPhoto,
    putBatch: putBatch,
    getAllPhotos: getAllPhotos,
    getAllThumbs: getAllThumbs,
    getView: getView,
    deletePhoto: deletePhoto,
    clearAll: clearAll,
    getAllViews: getAllViews,
    clearViews: clearViews,
    putInsta: putInsta,
    putInstaBatch: putInstaBatch,
    getAllInsta: getAllInsta,
    getAllInstaThumbs: getAllInstaThumbs,
    deleteInsta: deleteInsta,
    clearInsta: clearInsta,
    putLutPreset: putLutPreset,
    getAllLutPresets: getAllLutPresets,
    deleteLutPreset: deleteLutPreset
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
