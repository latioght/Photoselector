/* PhotoFirebase v1 — 포토 셀렉터 v16 Firebase 클라우드 동기화 (범용 모듈)
 * - 설정 → 클라우드 동기화 (Firebase) 화면에서 firebaseConfig(JSON/개별 항목)를 저장·수정·초기화
 * - SDK(firebase-app/firestore/storage-compat)는 "연결 테스트·동기화"를 누를 때만 동적 로드 → 기본 외부 요청 0건
 * - Firestore  photoSelector_photos/{id}   : 점수 · EXIF(시각·GPS·환경) · 앨범 · 보완점 · 리포트 요약 (슬림 JSON)
 *   Firestore  photoSelector_reports/summary : 종합 진단 요약 1건
 *   Storage    photoSelector_previews/{id}.webp : WebP 미리보기 (옵션: 미리보기 포함 — 기본 OFF, 무료 플랜 절약)
 * - 미니앱/오프라인 환경: SDK 로드 실패 시 에러 없이 안내만 남기고 내장 서버 DB(ps:rec:*)는 그대로 유지
 */
(function (root) {
  'use strict';
  var LS = 'ps:';
  var SDK_BASE = 'https://www.gstatic.com/firebasejs/10.12.2/';
  var SDK_FILES = ['firebase-app-compat.js', 'firebase-firestore-compat.js', 'firebase-storage-compat.js'];
  var COL_PHOTOS = 'photoSelector_photos';
  var COL_REPORT = 'photoSelector_reports';
  var STORAGE_PREVIEW = 'photoSelector_previews';

  /* 사용자가 새로 만든 전용 프로젝트(photoselector-e64b0) — 기본 프리셋으로 미리 입력 */
  var DEFAULT_FIREBASE_CONFIG = {
    apiKey: 'AIzaSyD-tFFvO1_N6ufWASXdwUYq4LqRt3UzenI',
    authDomain: 'photoselector-e64b0.firebaseapp.com',
    projectId: 'photoselector-e64b0',
    storageBucket: 'photoselector-e64b0.firebasestorage.app',
    messagingSenderId: '231469692623',
    appId: '1:231469692623:web:08e5cb0b473501cf5729ba',
    measurementId: 'G-DWF33Q6P4X'
  };
  var REQUIRED_FIELDS = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'appId'];

  var RULES_FIRESTORE = "rules_version = '2';\nservice cloud.firestore {\n  match /databases/{database}/documents {\n    // 포토 셀렉터 — 내 사진 기록(점수·EXIF·앨범·보완점·리포트 요약)\n    match /photoSelector_photos/{docId} {\n      allow read, write: if true;\n    }\n    // 포토 셀렉터 — 종합 리포트 요약\n    match /photoSelector_reports/{docId} {\n      allow read, write: if true;\n    }\n  }\n}";
  var RULES_STORAGE = "rules_version = '2';\nservice firebase.storage {\n  match /b/{bucket}/o {\n    // 포토 셀렉터 — WebP 미리보기 (\"미리보기 포함\" 옵션을 켰을 때만 사용)\n    match /photoSelector_previews/{file} {\n      allow read, write: if true;\n    }\n  }\n}";

  var st = {
    inited: false, sdkLoading: null, appReady: null, lastError: '', busy: false,
    dom: {}, autoTimer: null, pendingAuto: false, toastFn: null
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function lsGet(key, fb) { try { var raw = localStorage.getItem(LS + key); return raw == null ? fb : JSON.parse(raw); } catch (e) { return fb; } }
  function lsSet(key, v) { try { localStorage.setItem(LS + key, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function lsDel(key) { try { localStorage.removeItem(LS + key); } catch (e) {} }

  /* ---------------- config ---------------- */
  function cleanConfig(o, fallback) {
    var out = {};
    if (!o || typeof o !== 'object') return null;
    var src = o;
    if (o.firebaseConfig && typeof o.firebaseConfig === 'object') src = o.firebaseConfig;   // 콘솔 스니펫({ apiKey: ... }) 또는 { firebaseConfig: {...} }
    for (var i = 0; i < REQUIRED_FIELDS.length; i++) {
      var k = REQUIRED_FIELDS[i];
      if (typeof src[k] !== 'string' || !src[k].trim()) return null;
      out[k] = src[k].trim();
    }
    ['messagingSenderId', 'measurementId', 'databaseURL'].forEach(function (k2) {
      if (typeof src[k2] === 'string' && src[k2].trim()) out[k2] = src[k2].trim();
    });
    return out;
  }
  function parseConfigText(text) {
    var t = String(text || '').trim();
    if (!t) return { ok: false, err: '설정 내용이 비어 있습니다' };
    // 콘솔 스니펫(`const firebaseConfig = { ... };`)에서 객체 부분만 뽑아내기
    var m = t.match(/\{[\s\S]*\}/);
    if (!m) return { ok: false, err: 'JSON 객체({ ... })를 찾지 못했습니다' };
    var body = m[0];
    var obj = null;
    try { obj = JSON.parse(body); } catch (e1) {
      // 작은따옴표/키 따옴표 없는 JS 객체 리터럴 허용
      try {
        body = body.replace(/([{,]\s*)([A-Za-z_$][\w$]*)\s*:/g, '$1"$2":').replace(/'/g, '"').replace(/,(\s*[}\]])/g, '$1');
        obj = JSON.parse(body);
      } catch (e2) { return { ok: false, err: 'JSON 형식이 올바르지 않습니다 — 따옴표와 쉼표를 확인하세요' }; }
    }
    var cfg = cleanConfig(obj);
    if (!cfg) return { ok: false, err: '필수 항목(apiKey·authDomain·projectId·storageBucket·appId)이 빠졌습니다' };
    return { ok: true, cfg: cfg };
  }
  function getSavedConfig() { var c = lsGet('fb:config', null); return c && (c = cleanConfig(c)) ? c : null; }
  function getConfig() { return getSavedConfig() || cleanConfig(DEFAULT_FIREBASE_CONFIG); }
  function isCustomSaved() { return !!getSavedConfig(); }
  function getOpts() {
    var o = lsGet('fb:opts', null) || {};
    return {
      metaOnly: o.metaOnly === undefined ? true : !!o.metaOnly,
      includePreview: !!o.includePreview,
      autoSync: !!o.autoSync
    };
  }
  function setOpts(o) { return lsSet('fb:opts', { metaOnly: o.metaOnly !== false, includePreview: !!o.includePreview, autoSync: !!o.autoSync }); }

  /* ---------------- DOM <-> config ---------------- */
  var FIELD_IDS = { apiKey: 'fbApiKey', authDomain: 'fbAuthDomain', projectId: 'fbProjectId', storageBucket: 'fbStorageBucket', appId: 'fbAppId', messagingSenderId: 'fbSenderId' };
  function fillFormFromConfig(cfg) {
    var d = st.dom;
    if (!d.fbConfigJson) return;
    d.fbConfigJson.value = JSON.stringify(cfg, null, 2);
    Object.keys(FIELD_IDS).forEach(function (k) {
      var el = $(FIELD_IDS[k]); if (el) el.value = cfg[k] || '';
    });
  }
  function readFormConfig() {
    var d = st.dom;
    var txt = d.fbConfigJson ? d.fbConfigJson.value.trim() : '';
    // textarea 에 내용이 있으면 그 JSON이 유일한 기준(잘못된 JSON이면 오류 — 몰래 프리셋/개별값으로 대체하지 않음)
    if (txt) return parseConfigText(txt);
    var indiv = {};
    Object.keys(FIELD_IDS).forEach(function (k) { var el = $(FIELD_IDS[k]); if (el && el.value.trim()) indiv[k] = el.value.trim(); });
    var cfg2 = cleanConfig(indiv);
    if (cfg2) return { ok: true, cfg: cfg2 };
    return { ok: false, err: '설정 내용이 비어 있습니다' };
  }

  /* ---------------- SDK dynamic load ---------------- */
  function loadScriptOnce(url) {
    return new Promise(function (resolve, reject) {
      var sc = document.createElement('script');
      sc.src = url; sc.async = true;
      sc.onload = function () { resolve(true); };
      sc.onerror = function () { try { sc.remove(); } catch (e) {} reject(new Error('script load failed: ' + url)); };
      document.head.appendChild(sc);
      setTimeout(function () { if (!sc.__loaded) { /* keep pending — network may be slow */ } }, 0);
    });
  }
  function ensureSdk() {
    if (root.firebase && root.firebase.initializeApp && root.firebase.firestore) return Promise.resolve(root.firebase);
    if (st.sdkLoading) return st.sdkLoading;
    st.sdkLoading = new Promise(function (resolve) {
      var chain = Promise.resolve();
      SDK_FILES.forEach(function (fn) {
        chain = chain.then(function () {
          if (root.firebase && root.firebase.firestore && root.firebase.storage && fn !== SDK_FILES[0]) return true;
          return loadScriptOnce(SDK_BASE + fn);
        });
      });
      var guard = new Promise(function (_, rej) { setTimeout(function () { rej(new Error('firebase sdk load timeout')); }, 12000); });
      Promise.race([chain, guard]).then(function () {
        if (root.firebase && root.firebase.initializeApp) resolve(root.firebase);
        else resolve(null);
      }).catch(function (err) {
        st.lastError = String(err && err.message || err);
        st.sdkLoading = null;
        resolve(null);
      });
    });
    return st.sdkLoading;
  }
  function initFirebaseApp(fb, cfg) {
    try {
      if (!fb.apps || !fb.apps.length) fb.initializeApp(cfg);
      return fb.app();
    } catch (e) { return fb.app ? fb.app() : null; }
  }

  /* ---------------- slim payloads ---------------- */
  function docIdOf(id) { return String(id || '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 120) || 'unknown'; }
  function exShutter(t) { if (!t) return ''; return t >= 0.5 ? (Math.round(t * 10) / 10 + 's') : ('1/' + Math.round(1 / t) + 's'); }
  function slimPhotoDoc(r, reportBrief) {
    var ex = r.exif || {};
    var d = {
      s: Math.round(Number(r.total) || 0),
      g: String(r.grade || '').slice(0, 2),
      gn: String(r.genre || '').slice(0, 12),
      t: String(r.taken || '').slice(0, 10),
      ts: r.takenSrc === 'exif' ? 1 : 0,
      u: Math.floor(Date.now() / 1000)
    };
    if (r.albums && r.albums.length) d.al = r.albums.slice(0, 4).map(function (a) { return String(a).slice(0, 20); });
    if (r.note) d.n = String(r.note).slice(0, 120);
    if (r.low && r.low.length) d.fx = r.low.slice(0, 3).map(function (it) { return String(it.l || it.k || '').slice(0, 24); });
    var e = {};
    var cam = ((ex.make || '') + ' ' + (ex.model || '')).trim();
    if (cam) e.c = cam.slice(0, 28);
    if (ex.lens) e.l = String(ex.lens).slice(0, 28);
    if (ex.f) e.f = ex.f;
    if (ex.t) e.sh = exShutter(ex.t);
    if (ex.iso) e.iso = ex.iso;
    if (ex.foc) e.fl = ex.foc;
    if (ex.ev != null) e.ev = ex.ev;
    if (ex.dateTime) e.dt = String(ex.dateTime).slice(0, 16);
    if (ex.gps && isFinite(ex.gps.lat) && isFinite(ex.gps.lon)) e.gps = [Math.round(ex.gps.lat * 1e6) / 1e6, Math.round(ex.gps.lon * 1e6) / 1e6];
    if (r.env && r.env.length) e.env = r.env.slice(0, 3).map(function (x) { return String(x).slice(0, 24); });
    if (Object.keys(e).length) d.ex = e;
    if (r.human) d.rp = { gz: r.human.gaze, sp: r.human.space, pc: r.human.percep, wb: r.human.wbHarmony };
    if (reportBrief) d.rb = reportBrief;
    return d;
  }
  function slimReportSummary(model) {
    if (!model) return null;
    return {
      avg0: model.avg.v0, avgS: model.avg.s, n: model.counts.total, insta: model.counts.insta, local: model.counts.local,
      p90: model.p90, trend: model.overallTrend ? model.overallTrend.dir : '',
      top: (model.top3 || []).map(function (t) { return { id: t.id, ko: t.ko, lo: t.lo, hi: t.hi, n: t.cnt }; }),
      gain: model.totalGain, u: Math.floor(Date.now() / 1000)
    };
  }
  function getReportModel() {
    try { if (root.PSReport && root.PSReport.buildModel) return root.PSReport.buildModel(); } catch (e) {}
    return null;
  }
  function getLocalRecords() {
    try {
      if (root.PSApp && root.PSApp.getReportRecords) return root.PSApp.getReportRecords();
      if (root.PSApp && root.PSApp.getLocalRecords) return root.PSApp.getLocalRecords();
    } catch (e) {}
    return [];
  }

  /* ---------------- status / log ---------------- */
  function setStatus(txt, cls) {
    var el = st.dom.fbStatus; if (!el) return;
    el.textContent = txt;
    el.className = 'lr-tag' + (cls ? ' ' + cls : '');
  }
  function setLog(txt, cls) {
    var el = st.dom.fbLog; if (!el) return;
    el.textContent = txt;
    el.className = 'lr-log mono' + (cls ? ' ' + cls : '');
  }
  function timeoutWrap(p, ms) {
    return Promise.race([p, new Promise(function (_, rej) { setTimeout(function () { rej(new Error('timeout')); }, ms || 12000); })]);
  }
  function isOfflineError(err) {
    var m = String(err && (err.code || '') + ' ' + (err.message || err)).toLowerCase();
    return /network|offline|timeout|failed to fetch|unavailable|script load|sdk load|cannot|refused|blocked|err_/.test(m);
  }

  /* ---------------- actions ---------------- */
  function saveConfigFromForm(silent) {
    var res = readFormConfig();
    if (!res.ok) { setLog('저장 실패: ' + res.err, 'err'); if (!silent) toast('설정을 저장하지 못했어요: ' + res.err); return res; }
    lsSet('fb:config', res.cfg);
    st.appReady = null; st.sdkLoading = null;
    fillFormFromConfig(res.cfg);
    setStatus('저장됨 · ' + res.cfg.projectId, 'ok');
    setLog('설정을 저장했습니다 · projectId ' + res.cfg.projectId + ' · 연결 테스트를 눌러 확인하세요(누를 때만 SDK를 불러옵니다)', '');
    if (window.console) console.info('[firebase] config saved', res.cfg.projectId);
    if (!silent) toast('Firebase 설정을 저장했어요');
    return res;
  }
  function resetConfig() {
    lsDel('fb:config'); lsDel('fb:remote'); lsDel('fb:last'); lsDel('fb:opts');
    st.appReady = null; st.sdkLoading = null; st.lastError = '';
    st.dom.fbMetaOnly && (st.dom.fbMetaOnly.checked = true);
    st.dom.fbIncludePreview && (st.dom.fbIncludePreview.checked = false);
    st.dom.fbAutoSync && (st.dom.fbAutoSync.checked = false);
    fillFormFromConfig(DEFAULT_FIREBASE_CONFIG);
    setStatus('초기화됨 (기본 프리셋)', '');
    setLog('저장된 설정과 클라우드 캐시를 지우고 기본 프리셋(photoselector-e64b0)으로 되돌렸습니다. 내장 서버 DB(ps:rec:*)는 그대로 유지됩니다.');
    toast('Firebase 설정을 초기화했어요');
  }
  async function connectCore() {
    var cfg = getConfig();
    var res = parseConfigText(st.dom.fbConfigJson ? st.dom.fbConfigJson.value : '');
    if (res.ok) cfg = res.cfg;   // 저장 전 입력값이 유효하면 그 값으로 테스트
    var fb = await ensureSdk();
    if (!fb) {
      setStatus('오프라인', 'off');
      setLog('Firebase SDK를 불러오지 못했습니다(오프라인 · 미니앱 차단 환경). 내장 서버 DB(ps:rec:*)와 로컬 기록은 그대로 유지됩니다.', 'err');
      return { ok: false, reason: 'sdk_unavailable', cfg: cfg };
    }
    var app = initFirebaseApp(fb, cfg);
    st.appReady = app;
    return { ok: true, fb: fb, app: app, cfg: cfg, db: fb.firestore(), storage: fb.storage ? fb.storage() : null };
  }
  async function testConnection() {
    setBusy(true);
    setStatus('연결 확인 중…', '');
    setLog('SDK 로딩 · 연결 테스트 중…');
    try {
      var c = await connectCore();
      if (!c.ok) return { ok: false, reason: c.reason };
      var ref = c.db.collection(COL_PHOTOS).doc('__connection_test__');
      var payload = { ok: 1, probe: 'photo-selector-v16', u: Math.floor(Date.now() / 1000) };
      await timeoutWrap(ref.set(payload), 12000);
      var snap = await timeoutWrap(ref.get(), 12000);
      var readOk = !!(snap && snap.exists && snap.data() && snap.data().ok === 1);
      try { await ref.delete(); } catch (eDel) {}
      if (!readOk) throw new Error('read-back mismatch');
      setStatus('연결됨 · ' + c.cfg.projectId, 'ok');
      setLog('연결 테스트 성공 — Firestore 쓰기/읽기 확인 · projectId ' + c.cfg.projectId + ' · 컬렉션 ' + COL_PHOTOS + ' · Storage ' + (c.storage ? '준비됨' : '없음'));
      toast('Firebase 연결 테스트 성공');
      lsSet('fb:last', { at: Date.now(), ok: true, kind: 'test', projectId: c.cfg.projectId });
      return { ok: true, projectId: c.cfg.projectId, readOk: readOk };
    } catch (err) {
      st.lastError = String(err && (err.code || err.message) || err);
      if (isOfflineError(err)) {
        setStatus('오프라인', 'off');
        setLog('연결하지 못했습니다 — 오프라인/네트워크 차단 환경입니다. 내장 서버 DB(ps:rec:*)로 계속 동작합니다. (' + st.lastError + ')', 'err');
      } else {
        setStatus('연결 오류', 'off');
        setLog('연결 테스트 실패: ' + st.lastError + ' — 보안 규칙(Firestore Rules)과 프로젝트 ID를 확인하세요.', 'err');
      }
      return { ok: false, reason: 'error', error: st.lastError };
    } finally { setBusy(false); }
  }
  async function upload() {
    setBusy(true);
    setStatus('업로드 중…', '');
    setLog('SDK 로딩 · 업로드 준비 중…');
    try {
      var c = await connectCore();
      if (!c.ok) return { ok: false, reason: c.reason };
      var opts = getOpts();
      var recs = getLocalRecords();
      var model = getReportModel();
      var brief = model ? { g: model.totalGain, a: model.avg.v0, tp: (model.top3 || []).map(function (t) { return t.id; }) } : null;
      var done = 0, prevs = 0, fail = 0, bytes = 0;
      for (var i = 0; i < recs.length; i++) {
        var r = recs[i];
        var doc = slimPhotoDoc(r, brief);
        bytes += JSON.stringify(doc).length;
        try {
          await timeoutWrap(c.db.collection(COL_PHOTOS).doc(docIdOf(r.id)).set(doc), 15000);
          done++;
        } catch (e1) { if (isOfflineError(e1)) throw e1; fail++; }
        if (opts.includePreview && c.storage && root.PSApp && root.PSApp.getPhotoBlob) {
          try {
            var got = await root.PSApp.getPhotoBlob(r.id);
            if (got && got.blob) {
              await timeoutWrap(c.storage.ref(STORAGE_PREVIEW + '/' + docIdOf(r.id) + '.webp').put(got.blob), 20000);
              prevs++;
            }
          } catch (e2) { /* preview failure must not break metadata sync */ }
        }
        if (done && done % 8 === 0) setLog('업로드 중… ' + done + ' / ' + recs.length + '장 (메타데이터만 ' + Math.round(bytes / 1024) + 'KB' + (opts.includePreview ? ' · 미리보기 ' + prevs + '장' : '') + ')');
      }
      if (model) {
        try { await timeoutWrap(c.db.collection(COL_REPORT).doc('summary').set(slimReportSummary(model)), 12000); } catch (e3) {}
      }
      var msg = '업로드 완료 — ' + done + '장 메타데이터' + (fail ? ' (실패 ' + fail + '장)' : '') + ' · Firestore 약 ' + Math.max(1, Math.round(bytes / 1024)) + 'KB' +
        (opts.includePreview ? (' · Storage 미리보기 ' + prevs + '장') : ' · 미리보기 제외(메타데이터만)');
      setStatus('연결됨 · ' + c.cfg.projectId, 'ok');
      setLog(msg);
      toast('클라우드 업로드 완료 — ' + done + '장');
      lsSet('fb:last', { at: Date.now(), ok: true, kind: 'upload', count: done, previews: prevs, bytes: bytes, projectId: c.cfg.projectId });
      return { ok: true, count: done, previews: prevs, bytes: bytes, failed: fail };
    } catch (err) {
      st.lastError = String(err && (err.code || err.message) || err);
      setStatus(isOfflineError(err) ? '오프라인' : '업로드 오류', 'off');
      setLog('업로드하지 못했습니다: ' + st.lastError + ' — 내장 서버 DB(ps:rec:*)는 그대로 유지됩니다.', 'err');
      return { ok: false, reason: 'error', error: st.lastError };
    } finally { setBusy(false); }
  }
  async function download() {
    setBusy(true);
    setStatus('다운로드 중…', '');
    setLog('SDK 로딩 · 클라우드 기록 내려받는 중…');
    try {
      var c = await connectCore();
      if (!c.ok) return { ok: false, reason: c.reason };
      var snap = await timeoutWrap(c.db.collection(COL_PHOTOS).limit(400).get(), 15000);
      var docs = [];
      if (snap && snap.docs) snap.docs.forEach(function (d) { if (d.id === '__connection_test__') return; var o = d.data() || {}; o.id = d.id; docs.push(o); });
      var store = { at: Date.now(), projectId: c.cfg.projectId, docs: docs };
      lsSet('fb:remote', store);
      setStatus('연결됨 · ' + c.cfg.projectId, 'ok');
      setLog('다운로드 완료 — 클라우드 기록 ' + docs.length + '장을 기기에 캐시(ps:fb:remote)했습니다. (내 기기 기록은 그대로 유지)');
      toast('클라우드 기록 ' + docs.length + '장을 내려받았어요');
      lsSet('fb:last', { at: Date.now(), ok: true, kind: 'download', count: docs.length, projectId: c.cfg.projectId });
      return { ok: true, count: docs.length, docs: docs };
    } catch (err) {
      st.lastError = String(err && (err.code || err.message) || err);
      setStatus(isOfflineError(err) ? '오프라인' : '다운로드 오류', 'off');
      setLog('다운로드하지 못했습니다: ' + st.lastError + ' — 로컬 기록과 내장 서버 DB는 그대로 유지됩니다.', 'err');
      return { ok: false, reason: 'error', error: st.lastError };
    } finally { setBusy(false); }
  }
  function setBusy(on) {
    st.busy = on;
    ['fbTestBtn', 'fbUploadBtn', 'fbDownloadBtn', 'fbSaveBtn', 'fbResetBtn'].forEach(function (id) {
      var b = st.dom[id]; if (b) b.disabled = on;
    });
  }
  function toast(msg) {
    if (st.toastFn) { try { st.toastFn(msg); return; } catch (e) {} }
    if (root.PSApp && root.PSApp.toast) { try { root.PSApp.toast(msg); } catch (e2) {} }
  }

  /* 자동 동기화: photoSelector 기록이 저장될 때 호출(PSSync queueCloudSave) → 디바운스 8초 뒤 업로드 */
  function noteSaved(photoId) {
    if (!getOpts().autoSync) return;
    st.pendingAuto = true;
    if (st.autoTimer) return;
    st.autoTimer = setTimeout(function () {
      st.autoTimer = null;
      if (!st.pendingAuto || st.busy) return;
      st.pendingAuto = false;
      upload();
    }, 8000);
  }

  function copyFromEl(id) {
    var el = $(id); if (!el) return;
    var txt = el.textContent || '';
    function fb() { try { var ta = document.createElement('textarea'); ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); var ok = document.execCommand('copy'); document.body.removeChild(ta); return ok; } catch (e) { return false; } }
    var p = (navigator.clipboard && navigator.clipboard.writeText) ? navigator.clipboard.writeText(txt).then(function () { return true; }).catch(fb) : Promise.resolve(fb());
    Promise.resolve(p).then(function (ok) { toast(ok ? '규칙 예시를 복사했어요' : '복사에 실패했어요'); });
  }

  function bind() {
    var d = st.dom;
    if (d.fbSaveBtn) d.fbSaveBtn.addEventListener('click', function () { saveConfigFromForm(false); });
    if (d.fbResetBtn) d.fbResetBtn.addEventListener('click', resetConfig);
    if (d.fbTestBtn) d.fbTestBtn.addEventListener('click', function () { testConnection(); });
    if (d.fbUploadBtn) d.fbUploadBtn.addEventListener('click', function () { upload(); });
    if (d.fbDownloadBtn) d.fbDownloadBtn.addEventListener('click', function () { download(); });
    // 개별 항목 편집 → textarea 미러링
    Object.keys(FIELD_IDS).forEach(function (k) {
      var el = $(FIELD_IDS[k]); if (!el) return;
      el.addEventListener('change', function () {
        var indiv = {};
        Object.keys(FIELD_IDS).forEach(function (k2) { var e2 = $(FIELD_IDS[k2]); if (e2 && e2.value.trim()) indiv[k2] = e2.value.trim(); });
        var cfg = cleanConfig(indiv);
        if (cfg) { if (d.fbConfigJson) d.fbConfigJson.value = JSON.stringify(cfg, null, 2); setStatus('저장 필요', ''); }
      });
    });
    if (d.fbConfigJson) d.fbConfigJson.addEventListener('input', function () { setStatus('저장 필요', ''); });
    function optChange() {
      setOpts({
        metaOnly: d.fbMetaOnly ? d.fbMetaOnly.checked : true,
        includePreview: d.fbIncludePreview ? d.fbIncludePreview.checked : false,
        autoSync: d.fbAutoSync ? d.fbAutoSync.checked : false
      });
      if (d.fbIncludePreview && d.fbIncludePreview.checked && d.fbMetaOnly) { /* metaOnly stays informational toggle */ }
      setLog('동기화 옵션을 저장했습니다 — ' + ((d.fbIncludePreview && d.fbIncludePreview.checked) ? '메타데이터 + 미리보기(Storage)' : '메타데이터만(기본 · 무료 플랜 절약)') + ((d.fbAutoSync && d.fbAutoSync.checked) ? ' · 자동 동기화 ON' : ''));
    }
    ['fbMetaOnly', 'fbIncludePreview', 'fbAutoSync'].forEach(function (id) { if (d[id]) d[id].addEventListener('change', optChange); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-copy]'), function (btn) {
      btn.addEventListener('click', function () { copyFromEl(btn.getAttribute('data-copy')); });
    });
  }

  function onShow() {
    if (!st.inited) return;
    var cfg = getConfig();
    if (st.dom.fbConfigJson && !st.dom.fbConfigJson.value.trim()) fillFormFromConfig(cfg);
    var o = getOpts();
    if (st.dom.fbMetaOnly) st.dom.fbMetaOnly.checked = o.metaOnly;
    if (st.dom.fbIncludePreview) st.dom.fbIncludePreview.checked = o.includePreview;
    if (st.dom.fbAutoSync) st.dom.fbAutoSync.checked = o.autoSync;
    if (st.dom.fbStatus && (!st.dom.fbStatus.textContent || st.dom.fbStatus.textContent === '미연결')) {
      var last = lsGet('fb:last', null);
      if (last && last.ok && last.projectId) setStatus('저장됨 · ' + last.projectId, 'ok');
      else setStatus(isCustomSaved() ? '저장됨 · ' + cfg.projectId : '기본 프리셋 · ' + cfg.projectId, '');
    }
  }

  function init(opts) {
    if (st.inited) return;
    st.inited = true;
    if (opts && opts.toast) st.toastFn = opts.toast;
    ['fbStatus', 'fbConfigJson', 'fbApiKey', 'fbAuthDomain', 'fbProjectId', 'fbStorageBucket', 'fbAppId', 'fbSenderId',
      'fbSaveBtn', 'fbTestBtn', 'fbUploadBtn', 'fbDownloadBtn', 'fbResetBtn', 'fbLog', 'fbMetaOnly', 'fbIncludePreview', 'fbAutoSync',
      'fbRulesFirestore', 'fbRulesStorage'].forEach(function (id) { st.dom[id] = $(id); });
    if (st.dom.fbRulesFirestore) st.dom.fbRulesFirestore.textContent = RULES_FIRESTORE;
    if (st.dom.fbRulesStorage) st.dom.fbRulesStorage.textContent = RULES_STORAGE;
    fillFormFromConfig(getConfig());
    var o = getOpts();
    if (st.dom.fbMetaOnly) st.dom.fbMetaOnly.checked = o.metaOnly;
    if (st.dom.fbIncludePreview) st.dom.fbIncludePreview.checked = o.includePreview;
    if (st.dom.fbAutoSync) st.dom.fbAutoSync.checked = o.autoSync;
    var cfg0 = getConfig();
    setStatus(isCustomSaved() ? ('저장됨 · ' + cfg0.projectId) : ('기본 프리셋 · ' + cfg0.projectId), '');
    var last = lsGet('fb:last', null);
    if (last && last.ok) setLog('마지막 동기화: ' + ({ test: '연결 테스트', upload: '업로드 ' + (last.count || 0) + '장', download: '다운로드 ' + (last.count || 0) + '장' }[last.kind] || last.kind) + ' · ' + new Date(last.at).toLocaleString('ko-KR'));
    bind();
  }

  var api = {
    init: init,
    onShow: onShow,
    noteSaved: noteSaved,
    saveConfigFromForm: saveConfigFromForm,
    resetConfig: resetConfig,
    testConnection: testConnection,
    upload: upload,
    download: download,
    getConfig: getConfig,
    getSavedConfig: getSavedConfig,
    getOpts: getOpts,
    setOpts: setOpts,
    parseConfigText: parseConfigText,
    slimPhotoDoc: slimPhotoDoc,
    getRemoteDocs: function () { var s = lsGet('fb:remote', null); return s && s.docs ? s.docs : []; },
    ensureSdk: ensureSdk,
    DEFAULT_FIREBASE_CONFIG: DEFAULT_FIREBASE_CONFIG,
    RULES_FIRESTORE: RULES_FIRESTORE,
    RULES_STORAGE: RULES_STORAGE,
    COL_PHOTOS: COL_PHOTOS,
    COL_REPORT: COL_REPORT,
    STORAGE_PREVIEW: STORAGE_PREVIEW,
    _state: st
  };
  root.PSFirebase = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
