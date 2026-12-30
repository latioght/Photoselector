/* 포토 셀렉터 — 앱 로직 v14
 * v14: 상세 뷰어에 히스토그램·클리핑 경고 토글(clipping.js) — 하이라이트 날림 빨강 · 섀도우 뭉개짐 파랑 오버레이와 %.
 *      bridgePhoto 에 촬영일(takenMs·taken·takenSrc·savedAt)을 노출해 연간 결산·중복 정리 모듈이 쓴다.
 * v13: 온디바이스 YuNet 얼굴 검출(ai-face.js) 연동 — 분석 시 얼굴 수·박스·장면 분류·얼굴 초점·여백 점수를 raw.aiFace 에 저장하고
 *      scoreFor 에서 채점 보정, 상세/인스펙터에 얼굴 N명 검출 (YuNet) 토글 오버레이 표시.
 *      삼성 갤러리식 날짜별 묶기(전체/연도/월/일·요일) + 스티키 날짜 헤더. 신규 도구 5종 패널은 각 모듈이 담당.
 * v12: APK 전용 모듈 연결 — 장비 프로필(gear.js) · 노출계(light-meter.js) · 천체 플래너(astro-planner.js) ·
 *      XMP 사이드카(xmp.js) · 필름 롤(film-roll.js) · 비교 루페(loupe.js) · 인스타 3×3(ig-grid.js) ·
 *      공통 보안 유틸(safe.js). 사진 레코드에 필름 롤 메타(filmMeta)를 함께 저장한다.
 * v11: 스튜디오 2D 파노라마(상하좌우 전방향 NCC·스패닝 트리·타일 미세 이동) · EXIF 프레임 스튜디오(템플릿 6종·브랜드 벡터 로고 14종·비율 5종·일괄 저장) — studio.js 전담
 * v10: Adobe Lightroom 정통 UI(리포트·설정 뷰) · 인간 시각 평가 엔진 v8 연동(지각 대비·시선 유도·여백) ·
 *      개선 리포트(종합 진단·장면별 성적표·점수 향상 로드맵·출사 미션 체크리스트·Markdown/TXT 내보내기) ·
 *      Firebase 클라우드 동기화(설정 UI·동적 SDK 로드·메타데이터 기본) · Worker 분석에 analyzeVision 포함 ·
 * v9: 최대 10,000장 일괄 가져오기(청크 IDB 커밋 · 코어 기반 Worker 풀 최대 4개 · 즉시 ImageBitmap.close/파일 참조 해제) ·
 *     커스텀 앨범(만들기/이름 변경/삭제 · 선택 모드로 담기·이동·빼기 · 갤러리 앨범 저장 MediaStore/ZIP) ·
 *     EXIF 풀 판독(촬영 일시 ISO · GPS 십진수/지도 링크 · 촬영 환경 태그) + 인스타 723장 그래프/기록 자동 병합(주간/월간/연간 · 소스 토글) ·
 *     온디바이스 비전 엔진 v7(Saliency · 보케 품질 · 롤오프/DR · 60-30-10 배색 · Hough-lite 기울기 · EXIF 인식 채점 · 전문가 코멘트) ·
 *     숫자 전용 모던 고딕(번들 Inter + lining/tabular-nums + tnum/lnum/cv05)
 * v8: Worker 풀 기반 비동기 분석(메인 스레드 블로킹 0) · 분석 중 실시간 그리드 스트리밍 ·
 *     2단 캐시(360px 카드 썸네일 + 1080×2340 / 2340×1080 WebP q0.84 미리보기) ·
 *     백그라운드 탭 지속(MessageChannel 양유) + 페이지 타이틀/Android 알림 진행률 ·
 *     숫자 전용 모던 고딕체(Inter + Noto Sans KR/Pretendard · tabular-nums) · Lightroom/Evoto 스타일 Ps 모노그램 아이콘
 * v7: 2,000장 일괄 가져오기 · 경로 기반 앨범 자동 분류/카드 뷰 · 데스크톱 3단 인스펙터(Lightroom식)
 * v6: @latioght 723장 분석(insta-analysis.js) + 서버 DB(미니앱 state) 동기화 —
 *     평가 기록(점수·등급·보완점·픽/제외·메모·태그·폴더·촬영일·EXIF)을 사진별 키 ps:rec:<id>로
 *     자동 디바운스 저장, 앱 시작 시 서버 DB에서 로드(없으면 내장 시드) + 상단 동기화 상태 표시.
 * v5: IndexedDB 영속화(사진·점수·썸네일·메모·구도30·EXIF → 나가도 그대로), 1000장 대량
 *     고속 파이프라인(createImageBitmap resize 480px 분석 + 속도/ETA), 캐논 피킹(R/Y/B)·
 *     지브라·RGB 히스토그램, 구도 30지표·크롭 제안, 실루엣/하이키/로우키/고대비 보호,
 *     급별 ZIP 앨범 내보내기, EXIF 프레임, 인스타 탭. */
(function () {
  'use strict';

  var E = window.PhotoEngine;
  var Z = window.ZipReader;
  var X = window.PhotoExif;
  var IDB = window.PhotoStore;
  var ZW = window.ZipWriter;
  var INSTA = window.PhotoInsta;

  var LS = 'ps:';
  var MAX_BATCH = 10000;
  var IDB_COMMIT = 32;   // v9: IndexedDB 배치 커밋 청크(장) — 10,000장에서도 트랜잭션이 가볍게
  /* v8 two-tier cache: card thumb ≤360px long side (≈15–30KB), preview fit inside
   * 1080×2340 (portrait) / 2340×1080 (landscape), no upscale, WebP q0.84 (JPEG fallback). */
  var ANALYSIS_LONG = 480;
  var THUMB_LONG = 360;
  var THUMB_Q = 0.74;
  var PREVIEW_Q = 0.84;
  var PREVIEW_MAX_W = 2340, PREVIEW_MAX_H = 2340;
  /* Preview target box: portrait (h ≥ w) 1080×2340, landscape (w > h) 2340×1080.
   * Aspect preserved, fit inside, never upscale. */
  function previewTarget(ow, oh) {
    var maxW = (ow > oh) ? 2340 : 1080;
    var maxH = (ow > oh) ? 1080 : 2340;
    var s = Math.min(1, maxW / ow, maxH / oh);
    return { w: Math.max(1, Math.round(ow * s)), h: Math.max(1, Math.round(oh * s)), scale: s };
  }
  var IMG_EXT_RE = /\.(jpe?g|png|webp|heic|heif|avif|bmp|gif)$/i;
  var METRICS = E.METRICS;
  var LABELS = E.LABELS;
  var SHORT = E.SHORT_LABELS || { sharp: '초점', exposure: '노출', composition: '구도', color: '색감', wb: '색온도' };
  var GENRES = E.GENRES;
  var GENRE_ORDER = E.GENRE_ORDER;
  var TAGS = ['흔들림', '초점 나감', '노출 과다', '노출 부족', '색온도 차가움', '색온도 따뜻함', '구도 아쉬움', '배경 정리', '과포화', '삼분할 OK', '구도 좋음', '셀렉 확정', '보정 필요', '재촬영'];
  var RULE_MODES = [
    { id: 'threshold', label: '기준 점수', unit: '점 이상', def: 50, min: 30, max: 95 },
    { id: 'percent', label: '상위 %', unit: '%', def: 20, min: 1, max: 100 },
    { id: 'count', label: '상위 N장', unit: '장', def: 10, min: 1, max: 999 },
    { id: 'manual', label: '수동', unit: '', def: 0, min: 0, max: 0 }
  ];
  var RULE_QUICK = [50, 75, 80, 90];
  var SORTS = [
    { id: 'total', label: '종합 점수순' },
    { id: 'sharp', label: '초점순' },
    { id: 'composition', label: '구도순' },
    { id: 'color', label: '색감순' },
    { id: 'wb', label: '색온도순' },
    { id: 'exposure', label: '노출순' },
    { id: 'mood', label: '감성·무드순' },
    { id: 'name', label: '파일명순' },
    { id: 'order', label: '촬영(추가)순' }
  ];
  var FILTERS = [
    { id: 'all', label: '전체' },
    { id: 'selected', label: '추천' },
    { id: 'burstbest', label: '연사 베스트' },
    { id: 'needs', label: '보완' }
  ];
  var SORT_KEYS = { total: 'total', sharp: 'sharp', composition: 'composition', color: 'color', wb: 'wb', exposure: 'exposure', mood: 'mood' };

  var state = {
    tab: 'analyze',
    photos: [],
    saved: new Map(),
    nextOrder: 1,
    preset: 'auto',
    weights: Object.assign({}, E.PRESETS.balanced.weights),
    rule: { mode: 'threshold', value: 50 },
    filter: 'all',
    genreFilter: 'all',
    folderFilter: 'all',
    hideBurstDup: false,
    sort: 'total',
    viewIds: [],
    recordIds: [],
    burstGroups: [],
    busy: false,
    paused: false,
    cancelRequested: false,
    pauseWaiters: [],
    importReport: { failed: [], zipSkipped: [], dupSkipped: 0, storageFail: 0 },
    storageFull: false,
    dbAvailable: false,
    dbLoaded: false,
    restoredCount: 0,
    persistQueue: [],
    persistTimer: null,
    persistBusy: false,
    persistFail: 0,
    imgFormat: 'image/webp',
    imgFormatReady: null,
    workerLanes: 0,
    cloudRecords: [],
    cloudOnly: [],
    legacyLoaded: false,
    inspectId: null,
    dateGroup: 'all',   // v13: 날짜별 묶기 (all | year | month | day)
    /* v9: 커스텀 앨범 · 선택 모드 */
    albums: [],
    albumFilter: 'all',
    selectMode: false,
    selectedIds: new Set(),
    albumSheet: { open: false, mode: 'new', targetIds: [], renameId: null }
  };

  var detail = null;
  var burstView = null;
  var noteTimer = null;
  var toastTimer = null;
  var progressHideTimer = null;
  var armTimer = null;
  var armedDelId = null;
  var armedAlbumDel = null;
  var armAlbumTimer = null;
  var dragDepth = 0;
  var analysisCanvas = document.createElement('canvas');
  var analysisCtx = null;

  var dom = {};

  /* ---------------------------------------------------------------- */
  /* small helpers                                                     */
  /* ---------------------------------------------------------------- */

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function fmtDate(ts) {
    var d = new Date(ts || 0);
    return d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function fmtDay() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function isoDayOf(ms) {
    var d = new Date(ms || Date.now());
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function fmtDayTime(ms) {
    var d = new Date(ms || 0);
    return d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function fmtBytes(b) {
    if (!b && b !== 0) return '';
    if (b < 1024) return b + 'B';
    if (b < 1048576) return Math.round(b / 1024) + 'KB';
    return (b / 1048576).toFixed(1) + 'MB';
  }
  function thumbStatsNow() {
    var n = 0, bytes = 0, orig = 0, pv = 0;
    state.photos.forEach(function (p) {
      if (p.thumbBlob) { n++; bytes += p.thumbBlob.size; }
      if (p._previewSize) pv += p._previewSize;
      orig += p.size || 0;
    });
    return { n: n, bytes: bytes, avg: n ? bytes / n : 0, orig: orig, preview: pv };
  }
  function yieldTaskPlaceholder() {}
  /* v8: yield to the task queue without requestAnimationFrame — rAF stops in background
   * tabs, while MessageChannel tasks keep running (analysis continues off-screen). */
  var _yieldQ = [], _yieldCh = null;
  function yieldTask() {
    if (typeof MessageChannel === 'function') {
      return new Promise(function (res) {
        if (!_yieldCh) {
          _yieldCh = new MessageChannel();
          _yieldCh.port1.onmessage = function () { var r = _yieldQ.shift(); if (r) r(); };
        }
        _yieldQ.push(res);
        _yieldCh.port2.postMessage(0);
      });
    }
    return new Promise(function (res) { setTimeout(res, 0); });
  }
  var BASE_TITLE = 'Photoselector';
  function setProgressTitle(done, total, mode) {
    try {
      if (mode && total > 0) document.title = (mode === 'pause' ? '(일시정지 ' : '(') + done + '/' + total + ') ' + BASE_TITLE;
      else document.title = BASE_TITLE;
    } catch (e) {}
  }
  function psAndroid() { try { return (typeof window.PSAndroid !== 'undefined' && window.PSAndroid) ? window.PSAndroid : null; } catch (e) { return null; } }
  function notifStart(done, total) { var a = psAndroid(); if (a && a.startAnalysisProgress) { try { a.startAnalysisProgress(done, total); } catch (e) {} } }
  function notifUpdate(done, total) { var a = psAndroid(); if (a && a.updateAnalysisProgress) { try { a.updateAnalysisProgress(done, total); } catch (e) {} } }
  function notifFinish(done, total) { var a = psAndroid(); if (a && a.finishAnalysisProgress) { try { a.finishAnalysisProgress(done, total); } catch (e) {} } }
  function notifCancel() { var a = psAndroid(); if (a && a.cancelAnalysisProgress) { try { a.cancelAnalysisProgress(); } catch (e) {} } }
  function lsGet(key, fallback) {
    try { var raw = localStorage.getItem(LS + key); return raw == null ? fallback : JSON.parse(raw); }
    catch (e) { return fallback; }
  }
  function lsSet(key, value) {
    try { localStorage.setItem(LS + key, JSON.stringify(value)); return true; }
    catch (e) { return false; }
  }
  function toast(msg) {
    dom.toast.textContent = msg;
    dom.toast.classList.add('is-on');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { dom.toast.classList.remove('is-on'); toastTimer = null; }, 2200);
  }
  function hashStr(s) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  }
  function fileId(file) {
    return 'f' + hashStr((file.name || '') + '|' + (file.size || 0) + '|' + (file.lastModified || 0)) + '-' + (file.size || 0).toString(36);
  }
  function isImageName(name) {
    return IMG_EXT_RE.test(name || '');
  }
  function isImageFile(file) {
    if (!file) return false;
    if (file.type && file.type.indexOf('image/') === 0) return true;
    return isImageName(file.name || '');
  }
  /* Directory part of a relative path: '여수여행/DCIM/a.jpg' -> '여수여행/DCIM' */
  function folderOfPath(relPath) {
    var s = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
    var i = s.lastIndexOf('/');
    return i <= 0 ? '' : s.slice(0, i);
  }
  function shortFolder(f) {
    if (!f) return '';
    return f.length > 42 ? '…' + f.slice(-41) : f;
  }

  /* ---------------------------------------------------------------- */
  /* 서버 DB 동기화 (미니앱 state = localStorage, 사진별 키 ps:rec:<id>)    */
  /* ---------------------------------------------------------------- */

  var CLOUD_PREFIX = 'ps:rec:';
  var SYNC = { cloud: false, saving: false, timer: null, pending: {}, lastOk: 0, lastErr: '' };

  function isCloudContext() {
    try {
      var p = location.protocol, h = location.host;
      if (p === 'file:' || p === 'content:' || p === 'blob:') return false;
      if (h === 'photoselector.local') return false;
      if (window.AndroidDownload) return false;
      return true;
    } catch (e) { return false; }
  }

  function setSyncChip(status) {
    if (!dom.syncChip) return;
    var c = dom.syncChip;
    c.classList.remove('is-saving', 'is-local', 'is-off');
    var txt = '서버 저장됨';
    if (status === 'saving') { txt = '저장 중…'; c.classList.add('is-saving'); }
    else if (status === 'saved') { txt = '서버 저장됨'; }
    else if (status === 'local') { txt = '오프라인 로컬'; c.classList.add('is-local'); c.title = '이 버전(단독 HTML·APK)은 이 기기의 로컬 저장소에만 저장돼요'; }
    else if (status === 'off') { txt = '저장 불가'; c.classList.add('is-off'); }
    c.dataset.status = status;
    var t = c.querySelector ? c.querySelector('.sync-txt') : null;
    if (t) t.textContent = txt; else c.textContent = txt;
  }

  function cloudRecordOf(p) {
    var g = genreOfPhoto(p);
    var sc = p.scores || {};
    var ex = (p.exif && p.exif.found) ? p.exif : ((p.raw && p.raw.exif && p.raw.exif.found) ? p.raw.exif : null);
    var exif = null;
    if (ex) {
      exif = {
        make: ex.make || '', model: ex.model || '', lens: ex.lens || '',
        focal: ex.focalLength || 0, focal35: ex.focalLength35 || 0, f: ex.fNumber || 0,
        shutter: ex.exposureTime || 0, iso: ex.iso || 0,
        ev: ex.hasExposureBias ? ex.exposureBias : null,
        wb: ex.wbText || '', flash: !!ex.flash, metering: ex.meteringText || '', colorSpace: ex.colorSpaceText || '',
        date: String(ex.dateTimeOriginal || ex.dateTime || '').replace(/^(\d{4}):(\d{2}):(\d{2}).*$/, '$1.$2.$3'),
        dateIso: ex.dateIso || '', dateText: ex.dateTimeText || '', takenMs: ex.takenMs || 0,
        gps: ex.gps ? {
          lat: ex.gps.lat, lon: ex.gps.lon, latText: ex.gps.latText, lonText: ex.gps.lonText,
          decimalText: ex.gps.decimalText, altText: ex.gps.altText || '', mapsUrl: ex.gps.mapsUrl, osmUrl: ex.gps.osmUrl
        } : null,
        env: (ex.envTags || []).slice(0, 6), envSummary: ex.envSummary || ''
      };
    }
    var exExpert = sc.expert || null;
    return {
      v: 9, id: p.id, name: p.name, folder: p.folder || '', size: p.size || 0, w: p.w || 0, h: p.h || 0,
      order: p.order || 0, savedAt: p.savedAt || Date.now(),
      takenMs: p.takenMs || 0, takenSrc: p.takenSrc || '', taken: p.taken || '',
      albums: (p.albums || []).slice(),
      total: sc.total, grade: sc.grade,
      parts: { sharp: sc.sharp, exposure: sc.exposure, composition: sc.composition, color: sc.color, wb: sc.wb, mood: sc.mood },
      genre: g, genreManual: p.genreManual || null,
      exif: exif,
      expert: exExpert ? { why: exExpert.why, strengths: (exExpert.strengths || []).slice(0, 2), fixes: (exExpert.fixes || []).slice(0, 3) } : null,
      warnings: ((p.diag && p.diag.warnings) || []).map(function (w) { return w.text; }).slice(0, 4),
      recipe: (p.recipe || []).map(function (r) { return r.title + ': ' + r.action; }).slice(0, 2),
      override: p.override || null, selected: isSelected(p),
      note: { tags: ((p.note && p.note.tags) || []).slice(), text: (p.note && p.note.text) || '' }
    };
  }

  function queueCloudSave(p) {
    if (!p || !p.id) return;
    if (window.PSFirebase && window.PSFirebase.noteSaved) { try { window.PSFirebase.noteSaved(p.id); } catch (eFB) {} }
    if (!isCloudContext()) { setSyncChip('local'); return; }
    SYNC.pending[p.id] = cloudRecordOf(p);
    setSyncChip('saving');
    if (SYNC.timer) clearTimeout(SYNC.timer);
    SYNC.timer = setTimeout(function () { SYNC.timer = null; flushCloudSave(); }, 650);
  }

  function flushCloudSave() {
    var keys = Object.keys(SYNC.pending);
    if (!keys.length) return;
    var any = false, ok = true;
    keys.forEach(function (id) {
      var rec = SYNC.pending[id];
      delete SYNC.pending[id];
      if (!rec) return;
      try { localStorage.setItem(CLOUD_PREFIX + id, JSON.stringify(rec)); any = true; }
      catch (e) { ok = false; SYNC.lastErr = String(e && e.name || e); }
    });
    if (!ok && !any) { setSyncChip('off'); return; }
    SYNC.lastOk = Date.now();
    setSyncChip(ok ? 'saved' : 'off');
    // 목록 갱신 (기록 탭)
    if (state.tab === 'records') renderRecords();
  }

  function cloudRemove(id) {
    if (!id || !isCloudContext()) return;
    delete SYNC.pending[id];
    try { localStorage.removeItem(CLOUD_PREFIX + id); SYNC.lastOk = Date.now(); setSyncChip('saved'); }
    catch (e) { setSyncChip('off'); }
  }

  function cloudReadAll(includeLegacy) {
    var out = [], seen = {};
    if (!isCloudContext()) return out;
    try {
      for (var k = 0; k < localStorage.length; k++) {
        var key = localStorage.key(k);
        if (!key) continue;
        var isRec = key.indexOf(CLOUD_PREFIX) === 0;
        var isLegacy = includeLegacy && key.indexOf('ps:item:') === 0;
        if (!isRec && !isLegacy) continue;
        try {
          var rec = JSON.parse(localStorage.getItem(key) || 'null');
          if (!rec || !rec.id || typeof rec.total !== 'number') continue;
          if (seen[rec.id]) continue;
          seen[rec.id] = true;
          if (isLegacy) {
            rec = {
              v: 4, legacy: true, id: rec.id, name: rec.name || 'photo', folder: rec.folder || '',
              w: rec.w || 0, h: rec.h || 0, savedAt: rec.savedAt || 0,
              total: rec.total, grade: rec.grade || '', parts: null, genre: null, exif: null,
              warnings: [], recipe: [], override: rec.override || null,
              note: (rec.note && typeof rec.note === 'object') ? { tags: rec.note.tags || [], text: rec.note.text || '' } : { tags: [], text: '' }
            };
          }
          out.push(rec);
        } catch (e) { }
      }
    } catch (e2) { }
    out.sort(function (a, b) { return (b.savedAt || 0) - (a.savedAt || 0); });
    return out;
  }

  function renderCloudRecords() {
    var wrap = dom.cloudRecWrap, box = dom.cloudRecList;
    if (!wrap || !box) return;
    var byId = {};
    state.photos.forEach(function (p) { byId[p.id] = true; });
    var only = state.cloudRecords.filter(function (r) { return !byId[r.id]; });
    state.cloudOnly = only;
    wrap.hidden = only.length === 0;
    if (dom.cloudRecCount) dom.cloudRecCount.textContent = only.length + '장';
    if (!only.length) { box.innerHTML = ''; return; }
    var h = '';
    only.slice(0, 80).forEach(function (r) {
      var g = r.genre && GENRES[r.genre] ? GENRES[r.genre].name : '';
      var bits = [];
      if (g) bits.push(g);
      if (r.folder) bits.push(shortFolder(r.folder));
      if (r.override === 'pick') bits.push('수동 픽');
      else if (r.override === 'exclude') bits.push('제외');
      else if (r.selected) bits.push('추천');
      if (r.note && r.note.tags && r.note.tags.length) bits.push('태그 ' + r.note.tags.length);
      if (r.exif && (r.exif.model || r.exif.make)) bits.push([r.exif.make, r.exif.model].filter(Boolean).join(' '));
      if (r.exif && r.exif.date) bits.push(String(r.exif.date).slice(0, 10));
      h += '<div class="rec rec-cloud" data-id="' + esc(r.id) + '">' +
        '<div class="rec-score grade-' + esc(r.grade || 'D') + '"><span class="sn">' + r.total + '</span><span class="gr">' + esc(r.grade || '') + '</span></div>' +
        '<div class="rec-main"><p class="rec-name">' + esc(r.name) + '<span class="rec-cloud-badge"><svg class="ic" aria-hidden="true"><use href="#glyph-cloud"></use></svg>동기화' + (r.legacy ? ' · v4' : '') + '</span></p>' +
        '<p class="rec-sub">' + esc(fmtDate(r.savedAt || 0)) + (bits.length ? ' · ' + esc(bits.join(' · ')) : '') + '</p>' +
        (r.note && r.note.text ? '<p class="rec-sub rec-cloud-note">' + esc(r.note.text) + '</p>' : '') +
        ((r.warnings && r.warnings.length) || (r.recipe && r.recipe.length) ? '<p class="rec-sub">' + esc(((r.warnings || [])[0] || (r.recipe || [])[0] || '')) + '</p>' : '') +
        '</div></div>';
    });
    if (only.length > 80) h += '<p class="rec-empty">최근 80장만 표시했어요 — 서버 DB에 ' + only.length + '장이 더 있어요.</p>';
    box.innerHTML = h;
  }

  /* ---------------------------------------------------------------- */
  /* settings                                                          */
  /* ---------------------------------------------------------------- */

  function sanitizeWeights(w) {
    if (!w || typeof w !== 'object') return null;
    var out = {}, any = false;
    for (var i = 0; i < METRICS.length; i++) {
      var m = METRICS[i];
      var v = Number(w[m]);
      if (!isFinite(v)) return null;
      v = Math.min(100, Math.max(0, v));
      out[m] = v;
      if (v > 0) any = true;
    }
    return any ? out : null;
  }

  function loadSettings() {
    var preset = lsGet('cfg:preset', 'auto');
    if (preset === 'custom') {
      var w = sanitizeWeights(lsGet('cfg:weights', null));
      if (w) { state.preset = 'custom'; state.weights = w; }
      else { state.preset = 'auto'; state.weights = Object.assign({}, E.PRESETS.balanced.weights); }
    } else if (E.PRESETS[preset]) {
      state.preset = preset;
      state.weights = Object.assign({}, (E.PRESETS[preset].weights || E.PRESETS.balanced.weights));
    } else {
      state.preset = 'auto';
      state.weights = Object.assign({}, E.PRESETS.balanced.weights);
    }

    var rule = lsGet('cfg:rule', null);
    if (rule && typeof rule === 'object') {
      var mode = RULE_MODES.find(function (m) { return m.id === rule.mode; });
      if (mode) {
        if (mode.id === 'manual') state.rule = { mode: 'manual', value: 0 };
        else {
          var v = Math.round(Number(rule.value));
          if (!isFinite(v)) v = mode.def;
          state.rule = { mode: mode.id, value: Math.min(mode.max, Math.max(mode.min, v)) };
        }
      }
    }
    var view = lsGet('cfg:view', null);
    if (view && typeof view === 'object') {
      if (SORTS.some(function (s) { return s.id === view.sort; })) state.sort = view.sort;
      if (FILTERS.some(function (f) { return f.id === view.filter; })) state.filter = view.filter;
      if (view.genreFilter === 'all' || GENRES[view.genreFilter]) state.genreFilter = view.genreFilter;
      if (typeof view.hideBurstDup === 'boolean') state.hideBurstDup = view.hideBurstDup;
    }

    // one-time v2 migration: old v1 settings (manual preset, 75pt threshold)
    if (!lsGet('cfg:v2', false)) {
      if (preset === 'balanced' || preset === 'astro' || preset === 'portrait' || preset === 'landscape' || preset === 'custom') {
        state.preset = 'auto';
        state.weights = Object.assign({}, E.PRESETS.balanced.weights);
      }
      lsSet('cfg:v2', true);
      lsSet('cfg:preset', state.preset);
    }
    // v5 migration: v4의 엄격 기본값 70점 → 새 기준 50점(잘 찍는다+)
    if (!lsGet('cfg:v5', false)) {
      if (state.rule.mode === 'threshold' && state.rule.value === 70) state.rule = { mode: 'threshold', value: 50 };
      lsSet('cfg:v5', true);
      saveRule();
    }
  }

  function saveView() { lsSet('cfg:view', { sort: state.sort, filter: state.filter, genreFilter: state.genreFilter, hideBurstDup: state.hideBurstDup }); }
  function saveRule() { lsSet('cfg:rule', state.rule); }

  /* ---------------------------------------------------------------- */
  /* genre + scoring helpers                                           */
  /* ---------------------------------------------------------------- */

  function autoGenreOf(raw) {
    var r = raw && raw.sceneAuto ? raw : E.normalizeRaw(raw);
    return (r && r.sceneAuto && GENRES[r.sceneAuto.genre]) ? r.sceneAuto.genre : 'street';
  }
  function autoConfOf(raw) {
    var r = raw && raw.sceneAuto ? raw : E.normalizeRaw(raw);
    return (r && r.sceneAuto && typeof r.sceneAuto.conf === 'number') ? r.sceneAuto.conf : 0;
  }
  function genreOfPhoto(p) {
    if (p.genreManual && GENRES[p.genreManual]) return p.genreManual;
    return autoGenreOf(p.raw);
  }
  function genreOfRecord(rec) {
    if (rec.genreManual && GENRES[rec.genreManual]) return rec.genreManual;
    if (rec.genreAuto && GENRES[rec.genreAuto]) return rec.genreAuto;
    return autoGenreOf(rec.raw);
  }
  function scoreOptsFor(genre) {
    return { genre: genre, weights: state.preset === 'auto' ? null : state.weights };
  }
  function scoreFor(raw, genre) {
    var base = E.scoreRaw(raw, scoreOptsFor(genre));
    // v13: YuNet 얼굴 검출이 있으면 얼굴 초점·여백 실측값을 점수에 반영한다 (없으면 엔진 v8 점수 그대로)
    if (base && raw && raw.aiFace && raw.aiFace.ok && window.PSAIFace && window.PSAIFace.applyToScores) {
      try { return window.PSAIFace.applyToScores(base, raw, genre); } catch (eAF) { return base; }
    }
    return base;
  }
  function genreLabel(id) { return GENRES[id] ? GENRES[id].name : '거리·스냅'; }

  /* ---------------------------------------------------------------- */
  /* persisted records — IndexedDB (photo_selector_v5)                  */
  /* ---------------------------------------------------------------- */

  function ensureNote(rec) {
    if (!rec.note || typeof rec.note !== 'object') rec.note = { tags: [], text: '' };
    if (!Array.isArray(rec.note.tags)) rec.note.tags = [];
    if (typeof rec.note.text !== 'string') rec.note.text = '';
    return rec.note;
  }

  function recordOf(p) {
    return {
      id: p.id, name: p.name, folder: p.folder || '', size: p.size || 0, w: p.w, h: p.h,
      order: p.order, savedAt: p.savedAt || Date.now(),
      takenMs: p.takenMs || 0, takenSrc: p.takenSrc || '', taken: p.taken || '',
      albums: (p.albums || []).slice(),
      raw: p.raw, hist: p.hist || null,
      exif: (p.exif && p.exif.found) ? p.exif : (p.raw && p.raw.exif) || null,
      override: p.override || null,
      filmMeta: p.filmMeta || null,
      note: { tags: (p.note && p.note.tags || []).slice(), text: (p.note && p.note.text) || '' },
      genreManual: p.genreManual || null,
      focus: p.focus || null,
      total: p.scores ? p.scores.total : p.total, grade: p.scores ? p.scores.grade : p.grade,
      hasThumb: !!p.thumb, thumbSize: (p.thumbBlob && p.thumbBlob.size) || 0,
      previewSize: (p._previewSize != null) ? p._previewSize : 0,
      previewW: (p._previewW != null) ? p._previewW : 0, previewH: (p._previewH != null) ? p._previewH : 0,
      v8: true
    };
  }

  /* Queue a save; batched into a single IndexedDB transaction per ~12 photos / 700ms */
  function persistPhoto(p, opts) {
    if (!p) return false;
    p.savedAt = p.savedAt || Date.now();
    queueCloudSave(p);
    if (!state.dbAvailable) { return false; }
    var e = { id: p.id, rec: recordOf(p), thumb: null, view: null };
    if (p._pendingThumb) { e.thumb = p._pendingThumb; p._pendingThumb = null; }
    if (p._pendingPreview) { e.view = p._pendingPreview; p._pendingPreview = null; }
    state.persistQueue.push(e);
    if (state.persistQueue.length >= 12) { flushPersistQueue(); }
    else if (!state.persistTimer) {
      state.persistTimer = setTimeout(function () { state.persistTimer = null; flushPersistQueue(); }, 700);
    }
    return true;
  }

  async function flushPersistQueue() {
    if (state.persistBusy) return;
    if (!state.persistQueue.length) return;
    if (!state.dbAvailable) { state.persistQueue.length = 0; return; }
    state.persistBusy = true;
    try {
      /* v9: 청크 배치 커밋 — 10,000장도 작은 트랜잭션으로 나눠 커밋하고 사이사이 양보 */
      while (state.persistQueue.length) {
        var batch = state.persistQueue.splice(0, Math.min(IDB_COMMIT, state.persistQueue.length));
        var ok = true;
        try {
          ok = await IDB.putBatch(batch);
        } catch (eBatch) { ok = false; }
        if (!ok) { state.persistFail += batch.length; if (typeof IDB.lastError === 'function' && IDB.lastError()) state.storageFull = true; }
        if (state.persistQueue.length) await yieldTask();
      }
    } finally {
      state.persistBusy = false;
    }
    if (state.persistQueue.length) {
      if (!state.persistTimer) state.persistTimer = setTimeout(function () { state.persistTimer = null; flushPersistQueue(); }, 60);
    } else {
      saveLightSummary();
    }
  }

  function saveLightSummary() {
    lsSet('summary', { v: 5, count: state.photos.length, selected: state.photos.filter(isSelected).length, updatedAt: Date.now() });
  }

  async function deletePersisted(id) {
    cloudRemove(id);
    if (state.dbAvailable) { try { await IDB.deletePhoto(id); } catch (e) {} }
  }

  async function clearStore() {
    state.persistQueue.length = 0;
    state.photos.forEach(function (p) { cloudRemove(p.id); });
    if (state.dbAvailable) { try { await IDB.clearAll(); } catch (e) {} }
    saveLightSummary();
    renderCloudRecords();
  }

  /* Restore the whole library from IndexedDB on app start (survives leaving the app). */
  async function loadFromStore() {
    if (!IDB) { state.dbAvailable = false; return; }
    state.dbAvailable = await IDB.open();
    if (!state.dbAvailable) {
      toast('IndexedDB를 쓸 수 없어 이번 세션은 메모리에만 보관해요');
      return;
    }
    var recs = [], thumbs = [];
    try { recs = await IDB.getAllPhotos(); } catch (e) { recs = []; }
    try { thumbs = await IDB.getAllThumbs(); } catch (e) { thumbs = []; }
    if (!recs.length) { state.dbLoaded = true; return; }
    var tmap = new Map();
    thumbs.forEach(function (t) { if (t && t.id && t.blob) tmap.set(t.id, t.blob); });
    recs.sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
    var maxOrder = 0;
    recs.forEach(function (rec) {
      if (!rec || !rec.id || !rec.raw) return;
      var raw = E.normalizeRaw(rec.raw) || rec.raw;
      var tb = tmap.get(rec.id);
      var url = '';
      if (tb) { try { url = URL.createObjectURL(tb); } catch (e) { url = ''; } }
      var note = ensureNote(rec);
      var photo = {
        id: rec.id, name: rec.name || 'photo', folder: rec.folder || '', size: rec.size || 0,
        w: rec.w || 0, h: rec.h || 0, order: rec.order || (maxOrder + 1), savedAt: rec.savedAt || Date.now(),
        blob: null, srcFile: null, ownBlob: false, thumb: url, thumbBlob: tb || null,
        raw: raw, hist: rec.hist || null, exif: (rec.exif && rec.exif.found) ? rec.exif : (raw.exif || null),
        focus: rec.focus || null,
        takenMs: rec.takenMs || (rec.exif && rec.exif.found && rec.exif.takenMs) || rec.savedAt || 0,
        takenSrc: rec.takenSrc || ((rec.exif && rec.exif.found && rec.exif.takenMs) ? 'exif' : 'imported'),
        taken: rec.taken || '',
        albums: Array.isArray(rec.albums) ? rec.albums.slice() : [],
        override: (rec.override === 'pick' || rec.override === 'exclude') ? rec.override : null,
        filmMeta: (rec.filmMeta && typeof rec.filmMeta === 'object') ? rec.filmMeta : null,
        note: { tags: (note.tags || []).slice(), text: note.text || '' },
        genreManual: GENRES[rec.genreManual] ? rec.genreManual : null,
        el: null, els: null, scores: null, diag: null, recipe: null, rank: 0,
        burstGroup: null, burstBest: false, burstSize: 0, burstRankInGroup: 0,
        restored: true
      };
      if (photo.order > maxOrder) maxOrder = photo.order;
      state.photos.push(photo);
    });
    state.nextOrder = Math.max(state.nextOrder, maxOrder + 1);
    state.restoredCount = state.photos.length;
    state.dbLoaded = true;
    recomputeAll();
    state.photos.forEach(function (p) { buildCard(p); });
  }

  function updateRecCount() {
    var base = (window.PSInstaAnalysis && window.PSInstaAnalysis.photoCount) ? window.PSInstaAnalysis.photoCount() : 0;
    if (dom.recCount) dom.recCount.textContent = String(base + state.photos.length);
    if (dom.recDevicePill) dom.recDevicePill.textContent = state.photos.length + '장';
    if (dom.recPill && base) dom.recPill.textContent = (base + state.photos.length) + '장';
  }
  /* v9: 로컬 사진 분석 결과를 인스타 탭 그래프·기록(주간/월간/연간 · 소스 필터)에 자동 병합 */
  function refreshInstaLocal() {
    try {
      if (window.PSInstaAnalysis && window.PSInstaAnalysis.refreshLocal) window.PSInstaAnalysis.refreshLocal();
    } catch (eR) {}
    updateRecCount();
  }

  /* ---------------------------------------------------------------- */
  /* scoring / selection                                               */
  /* ---------------------------------------------------------------- */

  function recomputeAll() {
    state.photos.forEach(function (p) {
      var g = genreOfPhoto(p);
      p.scores = scoreFor(p.raw, g);
      p.diag = E.diagnose(p.raw, p.scores);
      p.recipe = E.buildRecipe ? E.buildRecipe(p.raw, p.scores) : [];
    });
    computeRanks();
    computeBursts();
  }

  function computeRanks() {
    var sorted = state.photos.slice().sort(function (a, b) {
      return (b.scores.total - a.scores.total) || (a.order - b.order);
    });
    sorted.forEach(function (p, i) { p.rank = i; });
  }

  /* 연사·유사 사진 그리기: dHash + 색상 히스토그램으로 그룹을 만들고,
   * 그룹마다 종합점수·초점·노출 기준 베스트 1컷을 고른다. */
  function computeBursts() {
    var groups = [];
    if (state.photos.length >= 2 && E.groupBursts) {
      groups = E.groupBursts(state.photos.map(function (p) { return { id: p.id, raw: p.raw, scores: p.scores }; }));
    }
    state.burstGroups = groups;
    state.photos.forEach(function (p) {
      p.burstGroup = null; p.burstBest = false; p.burstSize = 0; p.burstRankInGroup = 0;
    });
    groups.forEach(function (gr, gi) {
      var members = gr.ids.map(photoById).filter(Boolean);
      var ranked = members.slice().sort(function (a, b) {
        var d = E.burstScore(b.scores) - E.burstScore(a.scores);
        if (Math.abs(d) > 1e-9) return d;
        return (b.scores.total - a.scores.total) || (a.order - b.order);
      });
      ranked.forEach(function (p, ri) {
        p.burstGroup = gi;
        p.burstSize = members.length;
        p.burstBest = p.id === gr.bestId;
        p.burstRankInGroup = ri + 1;
      });
      gr.members = ranked.map(function (p) { return p.id; });
      gr.bestName = (photoById(gr.bestId) || {}).name || '';
    });
  }

  function burstById(gi) {
    gi = Number(gi);
    for (var i = 0; i < state.burstGroups.length; i++) if (i === gi) return state.burstGroups[i];
    return null;
  }

  function isSelected(p) {
    if (p.override === 'pick') return true;
    if (p.override === 'exclude') return false;
    var r = state.rule;
    if (r.mode === 'threshold') return p.scores.total >= r.value;
    if (r.mode === 'percent') return p.rank < Math.max(1, Math.ceil(state.photos.length * r.value / 100));
    if (r.mode === 'count') return p.rank < r.value;
    return false;
  }

  function ruleLabel() {
    var r = state.rule;
    if (r.mode === 'threshold') return '기준 ' + r.value + '점 이상';
    if (r.mode === 'percent') return '상위 ' + r.value + '%';
    if (r.mode === 'count') return '상위 ' + r.value + '장';
    return '수동 선택만';
  }

  function photoById(id) {
    for (var i = 0; i < state.photos.length; i++) if (state.photos[i].id === id) return state.photos[i];
    return null;
  }

  function getData(id) {
    var p = photoById(id);
    if (p) return { id: id, photo: p, rec: null };
    var rec = state.saved.get(id);
    if (rec) return { id: id, photo: null, rec: rec };
    return null;
  }

  /* ---------------------------------------------------------------- */
  /* list / view                                                       */
  /* ---------------------------------------------------------------- */

  function comparePhotos(a, b) {
    var s = state.sort;
    if (s === 'name') return String(a.name).localeCompare(String(b.name), 'ko', { numeric: true });
    if (s === 'order') return (a.order - b.order);
    var key = SORT_KEYS[s] || 'total';
    var d = ((b.scores && b.scores[key]) || 0) - ((a.scores && a.scores[key]) || 0);
    if (d !== 0) return d;
    return (((b.scores && b.scores.total) || 0) - ((a.scores && a.scores.total) || 0)) || (a.order - b.order);
  }

  function sortPhotos(list) {
    return list.slice().sort(comparePhotos);
  }

  /* ---- v8: live streaming — completed cards appear in the grid immediately ---- */

  function photoMatchesView(p) {
    if (state.albumFilter !== 'all' && !photoInAlbum(p, state.albumFilter)) return false;
    if (state.genreFilter !== 'all' && genreOfPhoto(p) !== state.genreFilter) return false;
    if (state.folderFilter !== 'all') {
      var pf = p.folder || '';
      if (state.folderFilter === '__none__') { if (pf !== '') return false; }
      else if (pf !== state.folderFilter) return false;
    }
    if (state.hideBurstDup && p.burstGroup != null && !p.burstBest) return false;
    return matchesFilter(p, state.filter);
  }

  var liveUiTimer = null;
  function liveUiRefreshNow() {
    if (liveUiTimer) { clearTimeout(liveUiTimer); liveUiTimer = null; }
    computeRanks();
    if (state.dateGroup !== 'all' && state.tab === 'analyze') { applyView(); return; }
    renderFolderChips();
    renderAlbums();
    updateBurstControls();
    updateCounts();
    renderInspector();
    state.photos.forEach(function (p) { if (p.el) updateCard(p); });
  }
  function scheduleLiveUiRefresh() {
    if (liveUiTimer) return;
    liveUiTimer = setTimeout(function () { liveUiTimer = null; liveUiRefreshNow(); }, 320);
  }

  /* Add one finished photo to the live grid: build its card and insert it at the
   * position the current sort/filter asks for (binary search over state.viewIds). */
  function liveAddPhoto(p) {
    if (!p) return;
    buildCard(p);
    if (state.tab === 'analyze' && photoMatchesView(p) && state.dateGroup === 'all') {
      var lo = 0, hi = state.viewIds.length;
      while (lo < hi) {
        var mid = (lo + hi) >> 1;
        var mp = photoById(state.viewIds[mid]);
        if (!mp || comparePhotos(p, mp) < 0) hi = mid; else lo = mid + 1;
      }
      state.viewIds.splice(lo, 0, p.id);
      var ref = dom.grid.children[lo] || null;
      if (p.el.parentNode !== dom.grid || p.el.nextSibling !== ref) dom.grid.insertBefore(p.el, ref);
    }
    scheduleLiveUiRefresh();
  }

  function matchesFilter(p, f) {
    if (f === 'selected') return isSelected(p);
    if (f === 'burstbest') return p.burstGroup != null && !!p.burstBest;
    if (f === 'sa') return p.scores.grade === 'S' || p.scores.grade === 'A';
    if (f === 'b') return p.scores.grade === 'B';
    if (f === 'needs') return E.needsWork(p.scores);
    return true;
  }

  function filterPhotos() {
    var list = state.photos.filter(function (p) {
      if (state.albumFilter !== 'all' && !photoInAlbum(p, state.albumFilter)) return false;
      if (state.genreFilter !== 'all' && genreOfPhoto(p) !== state.genreFilter) return false;
      if (state.folderFilter !== 'all') {
        var pf = p.folder || '';
        if (state.folderFilter === '__none__') { if (pf !== '') return false; }
        else if (pf !== state.folderFilter) return false;
      }
      if (state.hideBurstDup && p.burstGroup != null && !p.burstBest) return false;
      return matchesFilter(p, state.filter);
    });
    return sortPhotos(list);
  }

  function renderGridFromState() {
    dom.grid.innerHTML = '';
    state.photos.forEach(function (p) { p.el = null; p.els = null; buildCard(p); });
    folderSig = '';
  }

  /* v13: 삼성 갤러리식 날짜별 묶기 — EXIF DateTimeOriginal(takenMs) 우선, 없으면 파일 수정일, 그것도 없으면 가져온 시각 */
  function dateMsOf(p) {
    if (!p) return 0;
    if (p.takenMs) return p.takenMs;
    if (p.exif && p.exif.takenMs) return p.exif.takenMs;
    if (p.raw && p.raw.exif && p.raw.exif.takenMs) return p.raw.exif.takenMs;
    return p.savedAt || 0;
  }
  var DOW_KO = ['일', '월', '화', '수', '목', '금', '토'];
  function dateGroupKeyOf(ms, mode) {
    var dt = new Date(ms || 0);
    var y = dt.getFullYear(), m = dt.getMonth() + 1, d = dt.getDate();
    if (mode === 'year') return { key: String(y), label: y + '년', sort: y * 10000 };
    if (mode === 'month') return { key: y + '-' + pad2(m), label: y + '년 ' + m + '월', sort: y * 10000 + m * 100 };
    return { key: y + '-' + pad2(m) + '-' + pad2(d), label: y + '년 ' + m + '월 ' + d + '일 (' + DOW_KO[dt.getDay()] + ')', sort: y * 10000 + m * 100 + d };
  }
  /* 날짜 모드일 때는 최신 촬영일 우선(내림차순)으로 정렬한다 */
  function sortByDateDesc(list) {
    return list.slice().sort(function (a, b) {
      var d = dateMsOf(b) - dateMsOf(a);
      if (d !== 0) return d;
      return (b.order || 0) - (a.order || 0);
    });
  }
  function applyDateGroupUI() {
    if (dom.dateGroupSeg) Array.prototype.forEach.call(dom.dateGroupSeg.querySelectorAll('[data-dategroup]'), function (b) {
      var on = b.getAttribute('data-dategroup') === state.dateGroup;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    if (dom.dateGroupBar) dom.dateGroupBar.classList.toggle('is-on', state.dateGroup !== 'all');
  }
  function setDateGroup(mode) {
    if (['all', 'year', 'month', 'day'].indexOf(mode) === -1) mode = 'all';
    state.dateGroup = mode;
    try { localStorage.setItem('ps:dateGroup:v1', mode); } catch (e) {}
    applyDateGroupUI();
    applyView();
    return mode;
  }
  function dateHeaderEl(label, count, sub) {
    var el = document.createElement('div');
    el.className = 'date-header';
    el.setAttribute('role', 'heading');
    el.setAttribute('aria-level', '2');
    el.innerHTML = '<span class="dh-label">' + esc(label) + '</span><span class="dh-count mono">' + count + '장' + (sub ? ' · ' + esc(sub) : '') + '</span>';
    return el;
  }

  function applyView() {
    var list = filterPhotos();
    var grouped = state.dateGroup !== 'all';
    if (grouped) list = sortByDateDesc(list);
    state.viewIds = list.map(function (p) { return p.id; });
    var keep = new Set();
    var lastKey = null, groupCount = 0, firstLabel = '', curHead = null, curCnt = 0;
    list.forEach(function (p) {
      if (!p.el) return;
      updateCard(p);
      keep.add(p.el);
      if (grouped) {
        var g = dateGroupKeyOf(dateMsOf(p), state.dateGroup);
        if (g.key !== lastKey) {
          lastKey = g.key; groupCount++; if (groupCount === 1) firstLabel = g.label;
          curHead = dateHeaderEl(g.label, 0);
          curHead.dataset.groupKey = g.key;
          curCnt = 0;
          keep.add(curHead);
          dom.grid.appendChild(curHead);
        }
        curCnt++;
        curHead.dataset.count = String(curCnt);
        curHead.querySelector('.dh-count').textContent = curCnt + '장';
      }
      dom.grid.appendChild(p.el);
    });
    Array.prototype.slice.call(dom.grid.children).forEach(function (c) {
      if (!keep.has(c)) c.remove();
    });
    if (dom.dateGroupInfo) {
      if (grouped) dom.dateGroupInfo.textContent = groupCount + '개 묶음 · 최신 ' + (firstLabel || '—');
      else dom.dateGroupInfo.textContent = state.photos.length ? (state.photos.length + '장 · 날짜 묶기 꺼짐') : '';
    }
    renderFolderChips();
    renderAlbums();
    updateBurstControls();
    updateCounts();
    renderInspector();
  }

  function countFilter(id) {
    var n = 0;
    state.photos.forEach(function (p) { if (matchesFilter(p, id)) n++; });
    return n;
  }
  function countGenre(id) {
    var n = 0;
    state.photos.forEach(function (p) { if (id === 'all' || genreOfPhoto(p) === id) n++; });
    return n;
  }

  function folderKeyOf(p) { return p.folder || ''; }
  function folderCounts() {
    var map = new Map();
    state.photos.forEach(function (p) {
      var k = folderKeyOf(p);
      map.set(k, (map.get(k) || 0) + 1);
    });
    return map;
  }

  var folderSig = '';
  function renderFolderChips() {
    var counts = folderCounts();
    var keys = Array.from(counts.keys()).sort(function (a, b) { return a.localeCompare(b, 'ko'); });
    var sig = keys.join('\u0001') + '|' + keys.map(function (k) { return counts.get(k); }).join(',') + '|' + state.folderFilter;
    if (state.folderFilter !== 'all' && state.folderFilter !== '__none__' && !counts.has(state.folderFilter)) state.folderFilter = 'all';
    var show = keys.length >= 2;
    dom.folderRow.hidden = !show;
    if (!show) { state.folderFilter = 'all'; return; }
    if (sig === folderSig) return;
    folderSig = sig;
    var h = '<button type="button" class="chip' + (state.folderFilter === 'all' ? ' is-on' : '') + '" data-folder="all" aria-pressed="' + (state.folderFilter === 'all' ? 'true' : 'false') + '">모든 폴더 <span class="cnt">' + state.photos.length + '</span></button>';
    keys.forEach(function (k) {
      var label = k === '' ? '개별 선택' : shortFolder(k);
      var key = k === '' ? '__none__' : k;
      var on = state.folderFilter === key;
      h += '<button type="button" class="chip folder-chip' + (on ? ' is-on' : '') + '" data-folder="' + esc(key) + '" aria-pressed="' + (on ? 'true' : 'false') + '" title="' + esc(k || '개별 선택') + '"><span class="fname">' + esc(label) + '</span> <span class="cnt">' + counts.get(k) + '</span></button>';
    });
    dom.folderChips.innerHTML = h;
  }

  /* ---------------------------------------------------------------- */
  /* v7: 앨범 자동 분류 · 앨범별 보기 (경로의 폴더명으로 묶음)              */
  /* ---------------------------------------------------------------- */

  function photoAlbumKey(p) { return p.folder || ''; }
  function albumLabel(key) {
    if (!key) return '개별 선택';
    var segs = String(key).replace(/\\/g, '/').split('/').filter(Boolean);
    return segs.length ? segs[segs.length - 1] : key;
  }
  function albumAvgLabel(avg) { return (Math.round((avg || 0) * 10) / 10).toFixed(1); }

  function albumStats() {
    var map = new Map();
    state.photos.forEach(function (p) {
      var k = photoAlbumKey(p);
      var it = map.get(k);
      if (!it) { it = { key: k, count: 0, sum: 0, cover: null }; map.set(k, it); }
      it.count++; it.sum += (p.scores ? p.scores.total : 0);
      if (!it.cover && p.thumb) it.cover = p.thumb;
    });
    var keys = Array.from(map.keys()).sort(function (a, b) {
      if (a === '') return 1; if (b === '') return -1;
      return a.localeCompare(b, 'ko');
    });
    var items = [];
    (function () {
      var n = state.photos.length, sum = 0;
      state.photos.forEach(function (p) { sum += (p.scores ? p.scores.total : 0); });
      var top = state.photos.slice().sort(function (a, b) { return (b.scores ? b.scores.total : 0) - (a.scores ? a.scores.total : 0); })[0];
      items.push({ key: 'all', label: '전체 사진', sub: '모든 앨범', count: n, avg: n ? sum / n : 0, cover: top ? top.thumb : null });
    })();
    keys.forEach(function (k) {
      var it = map.get(k);
      items.push({ key: k === '' ? '__none__' : k, label: albumLabel(k), sub: k || '폴더 정보 없음', count: it.count, avg: it.sum / it.count, cover: it.cover });
    });
    return { items: items, keys: keys };
  }

  function customAlbumItems() {
    return state.albums.map(function (a) {
      var list = albumPhotos(a.id);
      var sum = 0, cover = null;
      list.forEach(function (p) { sum += (p.scores ? p.scores.total : 0); if (!cover && p.thumb) cover = p.thumb; });
      return { key: 'al:' + a.id, id: a.id, custom: true, label: a.name, sub: '내 앨범 · ' + list.length + '장', count: list.length, avg: list.length ? sum / list.length : 0, cover: cover };
    });
  }

  function albumCardHtml(it) {
    var on = it.custom ? (state.albumFilter === it.id) : (state.folderFilter === it.key);
    var cov = it.cover
      ? '<span class="al-cover-wrap"><img class="al-cover" src="' + esc(it.cover) + '" alt="" loading="lazy"></span>'
      : '<span class="al-cover-wrap al-cover-empty"><svg class="glyph" aria-hidden="true"><use href="#glyph-album"></use></svg></span>';
    var card = '<button type="button" class="album-card' + (on ? ' is-on' : '') + '" data-album="' + esc(it.key) + '" aria-pressed="' + (on ? 'true' : 'false') + '" title="' + esc(it.sub) + '">' +
      cov +
      '<span class="al-body"><span class="al-name">' + esc(it.label) + (it.custom ? '<span class="album-badge">내 앨범</span>' : '') + '</span>' +
      '<span class="al-meta mono">' + it.count + '장 · 평균 ' + albumAvgLabel(it.avg) + '점</span></span>' +
      '</button>';
    if (!it.custom) return card;
    return '<div class="album-item" data-album-item="' + esc(it.id) + '">' + card +
      '<div class="album-ops">' +
      '<button type="button" class="album-op" data-album-op="rename" data-id="' + esc(it.id) + '" aria-label="' + esc(it.label) + ' 이름 바꾸기">이름</button>' +
      '<button type="button" class="album-op is-export" data-album-op="export" data-id="' + esc(it.id) + '" aria-label="' + esc(it.label) + ' 갤러리 앨범으로 저장">갤러리 저장</button>' +
      '<button type="button" class="album-op" data-album-op="delete" data-id="' + esc(it.id) + '" aria-label="' + esc(it.label) + ' 삭제">삭제</button>' +
      '</div></div>';
  }

  function renderAlbums() {
    var ast = albumStats();
    var keys = ast.keys;
    var hasFolderAlbums = keys.length >= 2 || (keys.length === 1 && keys[0] !== '');
    var show = state.photos.length > 0;
    var customItems = customAlbumItems();
    var folderItems = hasFolderAlbums ? ast.items.slice(1) : [];
    var allCards = show ? [albumCardHtml(ast.items[0])].concat(customItems.map(albumCardHtml), folderItems.map(albumCardHtml)).join('') : '';
    if (dom.albumBarWrap) dom.albumBarWrap.hidden = !show;
    if (dom.albumBar) dom.albumBar.innerHTML = allCards;
    var albumN = customItems.length + folderItems.length;
    if (dom.albumBarCount) dom.albumBarCount.textContent = show ? (albumN + '개 앨범 · ' + state.photos.length + '장') : '';
    if (dom.albumList) dom.albumList.innerHTML = show ? allCards : '<p class="lp-note">사진을 불러오면 폴더 앨범이 자동 분류되고, 새 앨범을 만들어 담을 수 있어요.</p>';
    if (dom.lpAlbumCount) dom.lpAlbumCount.textContent = show ? (albumN + '개') : '';
    if (dom.lpFilterNote) {
      if (!state.photos.length) dom.lpFilterNote.textContent = '아직 불러온 사진이 없어요.';
      else {
        dom.lpFilterNote.textContent = '전체 ' + state.photos.length + '장 · 셀렉 ' + countFilter('selected') + '장 · 보완 ' + countFilter('needs') + '장' +
          (state.genreFilter !== 'all' ? ' · 장면 ' + genreLabel(state.genreFilter) : '') +
          (state.albumFilter !== 'all' && albumById(state.albumFilter) ? ' · 앨범 ' + albumById(state.albumFilter).name : '');
      }
    }
  }

  function setFolderFilter(key) {
    state.folderFilter = key || 'all';
    folderSig = '';
    renderFolderChips();
    applyView();
  }

  /* ---------------------------------------------------------------- */
  /* v9: 커스텀 앨범 — 만들기 · 이름 변경 · 삭제 · 담기/이동/빼기 · 갤러리 저장  */
  /* ---------------------------------------------------------------- */

  function sanitizeAlbumName(name) {
    return String(name == null ? '' : name).replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30);
  }
  function newAlbumId() { return 'al' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36); }
  function albumById(id) {
    for (var i = 0; i < state.albums.length; i++) if (state.albums[i].id === id) return state.albums[i];
    return null;
  }
  function loadAlbums() {
    var raw = lsGet('albums', []);
    state.albums = [];
    if (Array.isArray(raw)) {
      raw.forEach(function (a) {
        if (a && a.id && a.name) state.albums.push({ id: String(a.id), name: sanitizeAlbumName(a.name) || '앨범', createdAt: a.createdAt || Date.now(), updatedAt: a.updatedAt || Date.now() });
      });
    }
  }
  function saveAlbums() {
    if (SYNC.cloud) setSyncChip('saving');
    var ok = lsSet('albums', state.albums);
    if (SYNC.cloud) setSyncChip(ok ? 'saved' : 'off');
  }
  function albumNameExists(name, exceptId) {
    var n = name.toLowerCase();
    return state.albums.some(function (a) { return a.id !== exceptId && a.name.toLowerCase() === n; });
  }
  function createAlbum(rawName) {
    var name = sanitizeAlbumName(rawName);
    if (!name) return { ok: false, error: '앨범 이름을 입력해 주세요' };
    if (albumNameExists(name)) return { ok: false, error: '같은 이름의 앨범이 이미 있어요' };
    var a = { id: newAlbumId(), name: name, createdAt: Date.now(), updatedAt: Date.now() };
    state.albums.push(a);
    saveAlbums();
    return { ok: true, album: a };
  }
  function renameAlbum(id, rawName) {
    var a = albumById(id); if (!a) return { ok: false, error: '앨범을 찾지 못했어요' };
    var name = sanitizeAlbumName(rawName);
    if (!name) return { ok: false, error: '앨범 이름을 입력해 주세요' };
    if (albumNameExists(name, id)) return { ok: false, error: '같은 이름의 앨범이 이미 있어요' };
    a.name = name; a.updatedAt = Date.now();
    saveAlbums();
    return { ok: true, album: a };
  }
  function deleteAlbum(id) {
    var idx = -1;
    for (var i = 0; i < state.albums.length; i++) if (state.albums[i].id === id) { idx = i; break; }
    if (idx < 0) return null;
    var name = state.albums[idx].name;
    state.albums.splice(idx, 1);
    if (state.albumFilter === id) state.albumFilter = 'all';
    state.photos.forEach(function (p) {
      if (p.albums && p.albums.indexOf(id) !== -1) { p.albums = p.albums.filter(function (x) { return x !== id; }); persistPhoto(p); }
    });
    saveAlbums();
    return name;
  }
  function photoInAlbum(p, id) { return !!(p && p.albums && p.albums.indexOf(id) !== -1); }
  function albumPhotos(id) { return state.photos.filter(function (p) { return photoInAlbum(p, id); }); }
  function togglePhotoAlbum(p, id) {
    if (!p || !albumById(id)) return false;
    if (!Array.isArray(p.albums)) p.albums = [];
    var i = p.albums.indexOf(id);
    if (i === -1) p.albums.push(id); else p.albums.splice(i, 1);
    persistPhoto(p);
    return i === -1;
  }
  function applyAlbumToSelection(mode, albumId) {
    var ids = state.selectedIds ? Array.from(state.selectedIds) : [];
    var n = 0;
    ids.forEach(function (id) {
      var p = photoById(id); if (!p) return;
      if (!Array.isArray(p.albums)) p.albums = [];
      if (mode === 'add') { if (p.albums.indexOf(albumId) === -1) { p.albums.push(albumId); persistPhoto(p); n++; } }
      else if (mode === 'move') { if (p.albums.length !== 1 || p.albums[0] !== albumId) { p.albums = [albumId]; persistPhoto(p); n++; } }
    });
    return n;
  }
  function removeSelectedFromAlbums() {
    var ids = state.selectedIds ? Array.from(state.selectedIds) : [];
    var n = 0;
    ids.forEach(function (id) {
      var p = photoById(id); if (!p || !p.albums || !p.albums.length) return;
      if (state.albumFilter !== 'all') p.albums = p.albums.filter(function (x) { return x !== state.albumFilter; });
      else p.albums = [];
      persistPhoto(p); n++;
    });
    return n;
  }
  function setSelectMode(on) {
    state.selectMode = !!on;
    document.body.classList.toggle('select-mode', state.selectMode);
    if (!on) state.selectedIds.clear();
    if (dom.selectModeBtn) {
      dom.selectModeBtn.setAttribute('aria-pressed', state.selectMode ? 'true' : 'false');
      dom.selectModeBtn.classList.toggle('is-on', state.selectMode);
      var sp = dom.selectModeBtn.querySelector('span'); if (sp) sp.textContent = state.selectMode ? '선택 종료' : '선택';
    }
    state.photos.forEach(function (p) { if (p.el) p.el.classList.toggle('is-checked', state.selectMode && state.selectedIds.has(p.id)); });
    updateSelectionUI();
  }
  function togglePhotoSelection(p) {
    if (!p) return;
    if (state.selectedIds.has(p.id)) state.selectedIds.delete(p.id); else state.selectedIds.add(p.id);
    if (p.el) p.el.classList.toggle('is-checked', state.selectedIds.has(p.id));
    updateSelectionUI();
  }
  function updateSelectionUI() {
    var n = state.selectedIds ? state.selectedIds.size : 0;
    if (dom.selectBar) dom.selectBar.hidden = !state.selectMode;
    if (dom.selCount) dom.selCount.textContent = String(n);
    ['selAddAlbum', 'selMoveAlbum', 'selRemoveAlbum'].forEach(function (k) { if (dom[k]) dom[k].disabled = n === 0; });
  }
  function bodyLockRefresh() {
    var open = !!detail || (dom.addBackdrop && !dom.addBackdrop.hidden) || (dom.filterBackdrop && !dom.filterBackdrop.hidden) ||
      (dom.burstBackdrop && !dom.burstBackdrop.hidden) || (dom.albumBackdrop && !dom.albumBackdrop.hidden);
    document.body.classList.toggle('sheet-open', open);
  }
  function openAlbumSheet(mode, targetIds, opts) {
    opts = opts || {};
    state.albumSheet = { open: true, mode: mode, targetIds: (targetIds || []).slice(), renameId: opts.renameId || null, fromSelection: !!opts.fromSelection };
    if (dom.albumBackdrop) dom.albumBackdrop.hidden = false;
    document.body.classList.add('sheet-open');
    if (dom.albumNewName && mode !== 'rename') dom.albumNewName.value = '';
    renderAlbumSheet();
    setTimeout(function () { try { dom.albumNewName.focus(); } catch (e) {} }, 60);
  }
  function closeAlbumSheet() {
    if (dom.albumBackdrop) dom.albumBackdrop.hidden = true;
    state.albumSheet.open = false;
    bodyLockRefresh();
  }
  function renderAlbumSheet() {
    var sh = state.albumSheet;
    var isPick = sh.mode === 'add' || sh.mode === 'move';
    var title = sh.mode === 'rename' ? '앨범 이름 바꾸기' : (sh.mode === 'add' ? '앨범에 담기' : (sh.mode === 'move' ? '앨범으로 이동' : '새 앨범 만들기'));
    if (dom.albumSheetTitle) dom.albumSheetTitle.textContent = title;
    var note = '';
    if (isPick) note = '사진 ' + sh.targetIds.length + '장을 ' + (sh.mode === 'move' ? '이 앨범으로 옮겨요 (기존 내 앨범 연결은 해제)' : '고른 앨범에 담아요') + '. 앨범을 누르면 바로 적용돼요.';
    else if (sh.mode === 'rename') note = '새 이름을 입력하고 “이름 저장”을 누르세요.';
    else note = '앨범 이름을 입력하고 “만들기”를 누르세요. 만든 뒤 사진을 담을 수 있어요.';
    if (dom.albumSheetNote) dom.albumSheetNote.textContent = note;
    var html = '';
    if (isPick) {
      if (!state.albums.length) html = '<p class="lp-note">아직 내 앨범이 없어요 — 아래에서 새 앨범을 만들어 바로 담아 보세요.</p>';
      state.albums.forEach(function (a) {
        html += '<button type="button" class="album-pick-item" data-pick-album="' + esc(a.id) + '"><span>' + esc(a.name) + '</span><span class="ap-count mono">' + albumPhotos(a.id).length + '장</span></button>';
      });
    } else if (sh.mode === 'new' && state.albums.length) {
      html = '<p class="lp-note">이미 있는 내 앨범 ' + state.albums.length + '개 — 사진을 고른 뒤 “앨범에 담기”로 담거나 아래에서 새로 만드세요.</p>';
    }
    if (dom.albumSheetList) dom.albumSheetList.innerHTML = html;
    if (sh.mode === 'rename') {
      var a = albumById(sh.renameId);
      if (dom.albumNewName) dom.albumNewName.value = a ? a.name : '';
      if (dom.albumNewCreate) dom.albumNewCreate.textContent = '이름 저장';
    } else if (dom.albumNewCreate) {
      dom.albumNewCreate.textContent = sh.mode === 'add' ? '새 앨범 만들어 담기' : (sh.mode === 'move' ? '새 앨범 만들어 이동' : '만들기');
    }
  }
  function applyAlbumTargets(mode, albumId) {
    var sh = state.albumSheet;
    var a = albumById(albumId); if (!a) return;
    var ids = (sh.targetIds || []).slice();
    if (sh.fromSelection) {
      var changed = applyAlbumToSelection(mode, albumId);
      setSelectMode(false);
      applyView();
      toast('"' + a.name + '"' + (mode === 'move' ? '으로 ' : '에 ') + ids.length + '장 ' + (mode === 'move' ? '옮겼어요' : '담았어요') + (mode === 'add' && changed < ids.length ? ' (새로 담김 ' + changed + '장)' : (mode === 'move' && changed < ids.length ? ' (이미 그 앨범 ' + (ids.length - changed) + '장)' : '')));
    } else {
      var okN = 0;
      ids.forEach(function (id) {
        var p = photoById(id); if (!p) return;
        if (!Array.isArray(p.albums)) p.albums = [];
        if (mode === 'move') p.albums = [albumId];
        else if (p.albums.indexOf(albumId) === -1) p.albums.push(albumId);
        persistPhoto(p); updateCard(p); okN++;
      });
      toast('"' + a.name + '"' + (mode === 'move' ? '으로 ' : '에 ') + okN + '장 ' + (mode === 'move' ? '옮겼어요' : '담았어요'));
    }
    state.albumSheet.targetIds = [];
    renderAlbums();
    if (detail) renderDetail();
  }
  function submitAlbumSheet() {
    var sh = state.albumSheet;
    var val = dom.albumNewName ? dom.albumNewName.value : '';
    if (sh.mode === 'rename') {
      var r = renameAlbum(sh.renameId, val);
      if (!r.ok) { toast(r.error); return; }
      closeAlbumSheet(); renderAlbums(); if (detail) renderDetail();
      toast('앨범 이름을 "' + r.album.name + '"(으)로 바꿨어요');
      return;
    }
    var res = createAlbum(val);
    if (!res.ok) { toast(res.error); return; }
    var a = res.album;
    if (sh.mode === 'add' || sh.mode === 'move') {
      applyAlbumTargets(sh.mode, a.id);
      closeAlbumSheet();
    } else {
      closeAlbumSheet();
      renderAlbums(); applyView(); if (detail) renderDetail();
      toast('앨범 "' + a.name + '"을(를) 만들었어요');
    }
  }
  function handleAlbumOp(btn) {
    var op = btn.dataset.albumOp, id = btn.dataset.id;
    var a = albumById(id); if (!a) return;
    if (op === 'rename') { openAlbumSheet('rename', [], { renameId: id }); return; }
    if (op === 'export') { exportAlbumToGallery(id); return; }
    if (op === 'delete') {
      if (armedAlbumDel === id) {
        clearTimeout(armAlbumTimer); armedAlbumDel = null;
        var nm = deleteAlbum(id);
        renderAlbums(); applyView(); if (detail) renderDetail();
        toast('앨범 "' + nm + '"을(를) 삭제했어요 (사진은 그대로 남아 있어요)');
      } else {
        if (armedAlbumDel) { var prev = document.querySelector('.album-op.is-armed'); if (prev) { prev.classList.remove('is-armed'); prev.textContent = '삭제'; } }
        clearTimeout(armAlbumTimer); armedAlbumDel = id;
        btn.classList.add('is-armed'); btn.textContent = '정말 삭제?';
        armAlbumTimer = setTimeout(function () { armedAlbumDel = null; var b = document.querySelector('.album-op.is-armed'); if (b) { b.classList.remove('is-armed'); b.textContent = '삭제'; } }, 2800);
      }
    }
  }
  function blobToDataUrl(blob) {
    return new Promise(function (resolve, reject) {
      try {
        var fr = new FileReader();
        fr.onload = function () { resolve(String(fr.result || '')); };
        fr.onerror = function () { reject(fr.error || new Error('read error')); };
        fr.readAsDataURL(blob);
      } catch (e) { reject(e); }
    });
  }
  function downloadBlob(filename, blob) {
    try {
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = filename; a.style.display = 'none';
      document.body.appendChild(a); a.click();
      setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} a.remove(); }, 8000);
    } catch (e) { toast('내보내기를 시작하지 못했어요'); }
  }
  async function exportAlbumToGallery(albumId) {
    var album = albumById(albumId); if (!album) return;
    var photos = albumPhotos(albumId);
    if (!photos.length) { toast('앨범 "' + album.name + '"에 사진이 없어요'); return; }
    var safe = (ZW && ZW.safeName) ? ZW.safeName(album.name) : String(album.name).replace(/[\\/:*?"<>|]/g, '_');
    var A = psAndroid();
    if (A && typeof A.saveToGalleryAlbum === 'function') {
      toast('갤러리 앨범 "Pictures/포토셀렉터/' + safe + '"로 저장 중… 0 / ' + photos.length);
      var saved = 0, failed = 0;
      for (var i = 0; i < photos.length; i++) {
        var p = photos[i];
        try {
          var got = await getPhotoBlob(p);
          if (!got || !got.blob) { failed++; continue; }
          var dataUrl = await blobToDataUrl(got.blob);
          var ext = /image\/png/.test(got.blob.type) ? '.png' : (/image\/webp/.test(got.blob.type) ? '.webp' : '.jpg');
          var baseName = String(p.name || ('photo_' + (i + 1))).replace(/\.[^.]+$/, '');
          var fname = (ZW && ZW.safeName) ? ZW.safeName(baseName + ext) : (baseName + ext);
          var r = A.saveToGalleryAlbum(album.name, fname, dataUrl);
          if (Number(r) === 1 || r === true) saved++; else failed++;
        } catch (eS) { failed++; }
        if ((i % 3) === 0 || i === photos.length - 1) toast('갤러리 앨범 저장 중… ' + (i + 1) + ' / ' + photos.length);
        if ((i & 3) === 3) await yieldTask();
      }
      toast(saved + '장을 갤러리 앨범 "Pictures/포토셀렉터/' + safe + '"에 저장했어요' + (failed ? ' · ' + failed + '장 실패' : ''));
      return;
    }
    /* 웹/미니앱 폴백: 앨범 폴더를 담은 ZIP 다운로드 (압축을 풀면 폴더명이 갤러리 앨범이 됨) */
    toast('앨범 "' + album.name + '" ZIP으로 내보내는 중… (' + photos.length + '장)');
    var entries = [];
    for (var j = 0; j < photos.length; j++) {
      var ph = photos[j];
      var got2 = await getPhotoBlob(ph);
      if (!got2 || !got2.blob) continue;
      var ext2 = /image\/png/.test(got2.blob.type) ? '.png' : (/image\/webp/.test(got2.blob.type) ? '.webp' : '.jpg');
      var bn = String(ph.name || ('photo_' + (j + 1))).replace(/\.[^.]+$/, '');
      entries.push({ name: safe + '/' + pad2(j + 1) + '_' + (ZW ? ZW.safeName(bn + ext2) : (bn + ext2)), blob: got2.blob });
      if ((j & 3) === 3) await yieldTask();
    }
    if (!entries.length) { toast('내보낼 사진이 없어요'); return; }
    try {
      var zip = await ZW.create(entries);
      downloadBlob('포토셀렉터_앨범_' + safe + '.zip', zip.blob);
      state.lastZipExport = { album: album.name, files: entries.length, bytes: zip.size, folder: safe, previews: entries.slice(0, 5).map(function (e) { return e.name; }) };
      toast('앨범 "' + album.name + '" ' + entries.length + '장을 ZIP으로 내보냈어요 — 압축을 풀면 "' + album.name + '" 폴더가 갤러리 앨범이 돼요');
    } catch (eZ) { toast((eZ && eZ.message) || 'ZIP을 만들지 못했어요'); }
  }

  /* ---------------------------------------------------------------- */
  /* v7: 데스크톱 인스펙터 (점수 · 히스토그램 · EXIF · 보완점)              */
  /* ---------------------------------------------------------------- */

  function fmtScore(v) { return (Math.round((Number(v) || 0) * 10) / 10).toFixed(1); }

  function inspectorPhoto() {
    if (state.inspectId) { var p0 = photoById(state.inspectId); if (p0) return p0; }
    if (state.viewIds && state.viewIds.length) { var p1 = photoById(state.viewIds[0]); if (p1) return p1; }
    return state.photos[0] || null;
  }

  function renderInspector() {
    var box = dom.inspector; if (!box) return;
    var p = inspectorPhoto();
    if (!p) {
      box.innerHTML = '<div class="insp-empty"><svg class="glyph" aria-hidden="true"><use href="#glyph-gallery"></use></svg><p>사진을 불러오면 점수 · 히스토그램 · EXIF · 보완점이 여기에 표시돼요.</p></div>';
      if (dom.rpBadge) dom.rpBadge.textContent = '—';
      return;
    }
    state.inspectId = p.id;
    var s = p.scores || {};
    var g = genreOfPhoto(p);
    var status = p.override === 'pick' ? '픽' : (p.override === 'exclude' ? '제외' : (isSelected(p) ? '셀렉' : '미선택'));
    if (dom.rpBadge) dom.rpBadge.textContent = '#' + (state.photos.indexOf(p) + 1);
    var parts = [['초점', s.sharp], ['노출', s.exposure], ['구도', s.composition], ['색감', s.color], ['색온도', s.wb], ['무드', s.mood]];
    var h = '';
    h += '<div class="insp-photo"><img src="' + esc(p.thumb || '') + '" alt="' + esc(p.name) + '"></div>';
    h += '<p class="insp-name mono">' + esc(p.name) + '</p>';
    h += '<div class="insp-score-row">' +
      '<span class="insp-score mono grade-' + esc(s.grade || 'D') + '">' + fmtScore(s.total) + '</span>' +
      '<span class="insp-grade grade-' + esc(s.grade || 'D') + '">' + esc(s.grade || '–') + '</span>' +
      '<span class="insp-status">' + status + '</span></div>';
    h += '<p class="insp-sub mono">' + esc(genreLabel(g)) + (p.folder ? ' · ' + esc(shortFolder(p.folder)) : '') + (p.w ? ' · ' + p.w + '×' + p.h : '') + '</p>';
    h += '<div class="insp-parts">' + parts.map(function (pr) {
      var v = Math.max(0, Math.min(100, Number(pr[1]) || 0));
      return '<div class="insp-part"><span class="ip-name">' + pr[0] + '</span><span class="ip-track"><i style="width:' + v.toFixed(0) + '%"></i></span><span class="ip-val mono">' + Math.round(v) + '</span></div>';
    }).join('') + '</div>';
    h += '<section class="insp-sec"><h3 class="insp-h">히스토그램</h3><div class="insp-hist-wrap"><canvas id="rpHist" class="insp-hist" aria-label="RGB·휘도 히스토그램"></canvas></div></section>';
    var ex = (p.exif && p.exif.found) ? p.exif : ((p.raw && p.raw.exif && p.raw.exif.found) ? p.raw.exif : null);
    h += '<section class="insp-sec"><h3 class="insp-h">EXIF · 촬영 환경 · GPS</h3>';
    if (ex) {
      var rows = [];
      var body = [ex.make, ex.model].filter(Boolean).join(' ').trim();
      if (body) rows.push(['바디', body]);
      if (ex.lens) rows.push(['렌즈', ex.lens]);
      if (ex.focalLength35 || ex.focalLength) rows.push(['초점거리', ex.focalLength35 ? ex.focalLength35 + 'mm (35mm 환산)' : ex.focalLength + 'mm']);
      if (ex.fNumber) rows.push(['조리개', 'f/' + ex.fNumber]);
      if (ex.exposureTime) rows.push(['셔터', ex.exposureTime >= 1 ? ex.exposureTime + 's' : '1/' + Math.round(1 / ex.exposureTime) + 's']);
      if (ex.iso) rows.push(['ISO', String(ex.iso)]);
      if (ex.hasExposureBias && Math.abs(ex.exposureBias) >= 0.05) rows.push(['노출보정', (ex.exposureBias > 0 ? '+' : '') + ex.exposureBias.toFixed(1) + ' EV']);
      if (ex.dateTimeText || ex.dateTimeOriginal || ex.dateTime) rows.push(['촬영일', ex.dateTimeText || String(ex.dateTimeOriginal || ex.dateTime).replace(/^(\d{4}):(\d{2}):(\d{2}).*$/, '$1.$2.$3')]);
      if (ex.gps) rows.push(['GPS', ex.gps.latText + ', ' + ex.gps.lonText]);
      if (ex.wbText) rows.push(['WB', ex.wbText + (ex.flash ? ' · 플래시' : '')]);
      h += rows.length ? '<dl class="insp-exif">' + rows.map(function (r) { return '<div><dt>' + r[0] + '</dt><dd class="mono">' + esc(r[1]) + '</dd></div>'; }).join('') + '</dl>' : '<p class="insp-none mono">EXIF 정보 없음</p>';
      var envI = (X && X.envTags) ? X.envTags(ex) : (ex.envTags || []);
      if (envI.length) h += '<div class="exif-env-tags insp-env">' + envI.map(function (t) { return '<span class="exif-env-tag">' + esc(t) + '</span>'; }).join('') + '</div>';
      if (ex.gps) h += '<a class="exif-map-link" href="' + esc(ex.gps.mapsUrl) + '" rel="noopener noreferrer">지도에서 보기 ↗</a>';
    } else {
      h += '<p class="insp-none mono">EXIF 정보 없음</p>';
    }
    h += '</section>';
    var rec = (p.recipe || []).slice(0, 4);
    h += '<section class="insp-sec"><h3 class="insp-h">보완점</h3>';
    if (rec.length) {
      h += '<ol class="insp-recipe">' + rec.map(function (r) { return '<li><b>' + esc(r.title || '') + '</b><span>' + esc(r.action || '') + '</span></li>'; }).join('') + '</ol>';
    } else if (p.diag && p.diag.warnings && p.diag.warnings.length) {
      h += '<ul class="insp-recipe">' + p.diag.warnings.slice(0, 4).map(function (w) { return '<li><span>' + esc(w.text || w) + '</span></li>'; }).join('') + '</ul>';
    } else {
      h += '<p class="insp-none">기록된 보완점이 없어요.</p>';
    }
    h += '</section>';
    /* v9: 전문가 코멘트 (강점 1~2줄 + 보완 TOP 3) */
    var exExpert = (s && s.expert) || (E.expertComment ? E.expertComment(p.raw, s) : null);
    if (exExpert) {
      h += '<section class="insp-sec"><h3 class="insp-h">전문가 코멘트</h3>';
      if (exExpert.why) h += '<p class="insp-none" style="color:var(--muted)">' + esc(exExpert.why) + '</p>';
      if (exExpert.strengths && exExpert.strengths.length) h += '<ul class="insp-recipe">' + exExpert.strengths.map(function (sline) { return '<li><span>' + esc(sline) + '</span></li>'; }).join('') + '</ul>';
      if (exExpert.fixes && exExpert.fixes.length) h += '<ol class="insp-recipe">' + exExpert.fixes.map(function (fline) { return '<li><span>' + esc(fline) + '</span></li>'; }).join('') + '</ol>';
      h += '</section>';
    }
    /* v13: YuNet 얼굴 검출 요약 + 오버레이 열기 */
    var fai = p.raw && p.raw.aiFace;
    h += '<section class="insp-sec"><h3 class="insp-h">얼굴 검출 (YuNet)</h3>';
    if (fai && fai.ok) {
      if (fai.count > 0) {
        var ftop = fai.faces && fai.faces[0] ? Math.round(fai.faces[0].score * 100) : 0;
        h += '<p class="insp-face-line">얼굴 <b>' + fai.count + '명</b> 검출 (YuNet) · ' + esc(fai.sceneLabel || '') + ' · ' + ftop + '% · ' + fai.ms + 'ms</p>';
        h += '<p class="insp-face-sub mono">얼굴 초점 ' + fai.faceSharp + ' · 여백 ' + fai.spaceScore + (fai.clipped ? ' · 잘림 ' + fai.clipped : '') + '</p>';
      } else {
        h += '<p class="insp-face-line">얼굴 0명 (YuNet · ' + fai.ms + 'ms)</p>';
      }
      h += '<button type="button" class="btn btn-sm" id="inspFaceBtn" data-face-id="' + esc(p.id) + '">상세에서 박스 오버레이 보기</button>';
    } else if (fai && fai.fallback) {
      h += '<p class="insp-face-line">YuNet 사용 불가 — 기존 휴리스틱으로 평가</p>';
    } else {
      h += '<p class="insp-none mono">얼굴 검출 데이터 없음 (v13 이전 분석)</p>';
    }
    h += '</section>';
    box.innerHTML = h;
    var cv = $('rpHist');
    if (cv && p.hist) { try { drawHistogram(cv, p.hist); } catch (e) {} }
  }

  function updateBurstControls() {
    var groups = state.burstGroups || [];
    var hiddenN = 0;
    state.photos.forEach(function (p) { if (p.burstGroup != null && !p.burstBest) hiddenN++; });
    dom.burstRow.hidden = groups.length === 0;
    dom.burstGroupCount.textContent = String(groups.length);
    dom.burstHideCount.textContent = String(hiddenN);
    dom.burstDedupBtn.classList.toggle('is-on', state.hideBurstDup);
    dom.burstDedupBtn.setAttribute('aria-pressed', state.hideBurstDup ? 'true' : 'false');
  }

  function updateCounts() {
    FILTERS.forEach(function (f) {
      var el = $('fcount-' + f.id);
      if (el) el.textContent = String(countFilter(f.id));
    });
    GENRE_ORDER.forEach(function (g) {
      var el = $('gcount-' + g);
      if (el) el.textContent = String(countGenre(g));
    });
    var gall = $('gcount-all');
    if (gall) gall.textContent = String(state.photos.length);
    updateSummary();
  }

  function updateSummary() {
    var n = state.photos.length;
    var sel = countFilter('selected');
    var needs = countFilter('needs');
    var sum = 0;
    state.photos.forEach(function (p) { sum += p.scores.total; });
    var avg = n ? Math.round(sum / n) : 0;
    var gf = state.genreFilter === 'all' ? '' : ' · 장면 ' + genreLabel(state.genreFilter);
    var ff = (state.folderFilter !== 'all' && dom.folderRow && !dom.folderRow.hidden)
      ? ' · 앨범 ' + (state.folderFilter === '__none__' ? '개별 선택' : albumLabel(state.folderFilter)) : '';
    var af = (state.albumFilter !== 'all' && albumById(state.albumFilter)) ? ' · 내 앨범 ' + albumById(state.albumFilter).name : '';
    var grp = (state.burstGroups && state.burstGroups.length) ? ' · 연사 그룹 ' + state.burstGroups.length + '개' : '';
    var dedup = state.hideBurstDup ? ' · 연사 중복 제외' : '';
    dom.summaryLine.textContent = '전체 ' + n + '장 · 셀렉 ' + sel + '장 · 평균 ' + avg + '점 · 보완 필요 ' + needs + '장 · ' + ruleLabel() + gf + ff + af + grp + dedup;
    if (dom.headSummary) {
      dom.headSummary.textContent = n ? ('총 ' + n + '장 · 셀렉 ' + sel + '장 · 평균 ' + avg + '점') : '셀렉 · EXIF/GPS · 구도30 · 커스텀 앨범 · 스튜디오 · 인스타 병합 그래프';
    }
    if (dom.selTabCount) dom.selTabCount.textContent = String(n ? sel + '/' + n : 0);
    if (dom.filterDot) {
      var nonDef = state.genreFilter !== 'all' || state.folderFilter !== 'all' || state.albumFilter !== 'all' || state.sort !== 'total' ||
        state.rule.mode !== 'threshold' || state.rule.value !== 50 || state.preset !== 'auto' || state.hideBurstDup;
      dom.filterDot.hidden = !nonDef;
    }
  }

  /* ---------------------------------------------------------------- */
  /* cards                                                             */
  /* ---------------------------------------------------------------- */

  function buildCard(p) {
    var card = document.createElement('article');
    card.className = 'card';
    card.tabIndex = 0;
    card.dataset.id = p.id;
    card.setAttribute('role', 'button');

    var thumb = document.createElement('div');
    thumb.className = 'thumb';
    var img = document.createElement('img');
    img.src = p.thumb;
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.draggable = false;
    thumb.appendChild(img);

    var badge = document.createElement('div');
    badge.className = 'score-badge';
    var num = document.createElement('span');
    num.className = 'score-num';
    var gr = document.createElement('span');
    gr.className = 'grade';
    badge.appendChild(num);
    badge.appendChild(gr);
    thumb.appendChild(badge);

    /* v9: 선택 모드 체크 표시 */
    var chk = document.createElement('span');
    chk.className = 'card-check';
    chk.setAttribute('aria-hidden', 'true');
    chk.innerHTML = '<svg class="glyph" aria-hidden="true"><use href="#glyph-check"></use></svg>';
    thumb.appendChild(chk);

    var tags = document.createElement('div');
    tags.className = 'thumb-tags';
    var folderTag = document.createElement('span');
    folderTag.className = 'folder-tag';
    tags.appendChild(folderTag);
    var genreTag = document.createElement('span');
    genreTag.className = 'genre-tag';
    tags.appendChild(genreTag);
    thumb.appendChild(tags);

    var burstTag = document.createElement('span');
    burstTag.className = 'burst-tag';
    thumb.appendChild(burstTag);

    var actions = document.createElement('div');
    actions.className = 'card-actions';
    var starBtn = document.createElement('button');
    starBtn.type = 'button';
    starBtn.className = 'act star';
    starBtn.dataset.act = 'pick';
    starBtn.setAttribute('aria-label', '수동 픽');
    starBtn.innerHTML = '<svg class="glyph" aria-hidden="true"><use href="#glyph-star"></use></svg>';
    var xBtn = document.createElement('button');
    xBtn.type = 'button';
    xBtn.className = 'act x';
    xBtn.dataset.act = 'exclude';
    xBtn.setAttribute('aria-label', '제외');
    xBtn.innerHTML = '<svg class="glyph" aria-hidden="true"><use href="#glyph-x"></use></svg>';
    actions.appendChild(starBtn);
    actions.appendChild(xBtn);
    thumb.appendChild(actions);

    var meta = document.createElement('div');
    meta.className = 'card-meta';
    var name = document.createElement('p');
    name.className = 'card-name';
    name.textContent = p.name;
    var subLine = document.createElement('p');
    subLine.className = 'card-subtags';
    var flags = document.createElement('div');
    flags.className = 'card-flags';
    meta.appendChild(name);
    meta.appendChild(subLine);
    meta.appendChild(flags);

    card.appendChild(thumb);
    card.appendChild(meta);

    p.el = card;
    p.els = { img: img, badge: badge, num: num, grade: gr, star: starBtn, x: xBtn, flags: flags, genreTag: genreTag, folderTag: folderTag, burstTag: burstTag, subtags: subLine, check: chk };
    updateCard(p);
  }

  function updateCard(p) {
    if (!p || !p.el || !p.scores) return;
    var s = p.scores;
    var g = genreOfPhoto(p);
    p.els.num.textContent = String(s.total);
    p.els.grade.textContent = s.grade;
    p.els.badge.className = 'score-badge grade-' + s.grade;
    p.els.genreTag.textContent = genreLabel(g) + (p.genreManual ? ' · 수동' : '');
    p.els.genreTag.className = 'genre-tag' + (p.genreManual ? ' is-manual' : '');
    if (p.folder) {
      p.els.folderTag.textContent = p.folder;
      p.els.folderTag.hidden = false;
    } else {
      p.els.folderTag.textContent = '';
      p.els.folderTag.hidden = true;
    }
    var st = (p.raw && Array.isArray(p.raw.subtags)) ? p.raw.subtags : [];
    p.els.subtags.textContent = st.length ? st.join(' · ') : '';
    p.els.subtags.hidden = !st.length;
    var inBurst = p.burstGroup != null;
    p.el.classList.toggle('has-burst', inBurst);
    if (inBurst) {
      p.els.burstTag.hidden = false;
      p.els.burstTag.textContent = p.burstBest ? '추천 1등' : '연사 ' + p.burstSize + '장';
      p.els.burstTag.className = 'burst-tag' + (p.burstBest ? ' is-best' : '');
    } else {
      p.els.burstTag.hidden = true;
      p.els.burstTag.textContent = '';
    }
    var sel = isSelected(p);
    p.el.classList.toggle('is-selected', sel);
    p.el.classList.toggle('is-picked', p.override === 'pick');
    p.el.classList.toggle('is-excluded', p.override === 'exclude');
    p.el.classList.toggle('is-checked', !!(state.selectMode && state.selectedIds && state.selectedIds.has(p.id)));
    p.els.star.classList.toggle('is-on', p.override === 'pick');
    p.els.x.classList.toggle('is-on', p.override === 'exclude');

    var warnN = p.diag ? p.diag.warnings.length : 0;
    var hasNote = !!(p.note && ((p.note.text && p.note.text.trim()) || (p.note.tags && p.note.tags.length)));
    var flags = '';
    if (sel && p.override !== 'pick') flags += '<span class="flag-sel">셀렉</span>';
    if (warnN) flags += '<span class="flag-warn">보완 ' + warnN + '</span>';
    if (hasNote) flags += '<span class="flag-note">메모</span>';
    if (!flags) flags = '<span>초점 ' + s.sharp + ' · 색감 ' + s.color + '</span>';
    p.els.flags.innerHTML = flags;
    p.el.setAttribute('aria-label', p.name + ' · ' + s.total + '점 ' + s.grade + ' · ' + genreLabel(g) + (p.folder ? ' · 폴더 ' + p.folder : '') + (inBurst ? (p.burstBest ? ' · 연사 추천 1등' : ' · 연사 ' + p.burstSize + '장 중 ' + p.burstRankInGroup + '위') : '') + (sel ? ' · 셀렉됨' : '') + (p.override === 'exclude' ? ' · 제외됨' : ''));
  }

  function toggleOverride(p, mode) {
    p.override = p.override === mode ? null : mode;
    persistPhoto(p);
    updateCard(p);
    updateCounts();
    if (state.inspectId === p.id) renderInspector();
    if (detail && detail.id === p.id) renderDetail();
  }

  /* ---------------------------------------------------------------- */
  /* histogram + analysis helpers                                      */
  /* ---------------------------------------------------------------- */

  function buildHist(data, n) {
    var cr = new Float32Array(64), cg = new Float32Array(64), cb = new Float32Array(64), cy = new Float32Array(64);
    for (var i = 0, p = 0; i < n; i++, p += 4) {
      var r = data[p], g = data[p + 1], b = data[p + 2];
      var y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      cr[r >> 2]++; cg[g >> 2]++; cb[b >> 2]++;
      cy[Math.min(63, y >> 2)]++;
    }
    var max = 1;
    for (var k = 0; k < 64; k++) {
      if (cr[k] > max) max = cr[k];
      if (cg[k] > max) max = cg[k];
      if (cb[k] > max) max = cb[k];
      if (cy[k] > max) max = cy[k];
    }
    function norm(arr) {
      var out = new Array(64);
      for (var j = 0; j < 64; j++) out[j] = Math.round(Math.sqrt(arr[j] / max) * 255);
      return out;
    }
    return { r: norm(cr), g: norm(cg), b: norm(cb), y: norm(cy) };
  }

  function drawHistogram(canvas, hist) {
    var rect = canvas.getBoundingClientRect();
    var cssW = Math.max(180, Math.round(rect.width || 300));
    var cssH = 96;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    ctx.strokeStyle = 'rgba(155,163,180,0.14)';
    ctx.lineWidth = 1;
    for (var g = 1; g < 4; g++) {
      var gx = Math.round(cssW * g / 4) + 0.5;
      ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, cssH); ctx.stroke();
    }
    if (!hist || !hist.y) return;
    ctx.globalCompositeOperation = 'lighter';
    function chan(arr, color) {
      if (!arr) return;
      ctx.beginPath();
      ctx.moveTo(0, cssH);
      for (var i = 0; i < arr.length; i++) {
        var x = (i + 0.5) / arr.length * cssW;
        var y = cssH - (arr[i] / 255) * (cssH - 4);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(cssW, cssH);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    }
    chan(hist.y, 'rgba(242,244,248,0.20)');
    chan(hist.r, 'rgba(248,113,113,0.50)');
    chan(hist.g, 'rgba(52,211,153,0.42)');
    chan(hist.b, 'rgba(96,165,250,0.55)');
    ctx.globalCompositeOperation = 'source-over';
  }

  async function loadSource(blob) {
    if (typeof createImageBitmap === 'function') {
      try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch (e) { /* try next */ }
      try { return await createImageBitmap(blob); } catch (e) { /* fall through */ }
    }
    var url = URL.createObjectURL(blob);
    try {
      var img = new Image();
      await new Promise(function (res, rej) {
        img.onload = function () { res(); };
        img.onerror = function () { rej(new Error('decode failed')); };
        img.src = url;
      });
      var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
      var c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0);
      return c;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /* Release a decoded source immediately (ImageBitmap.close, or clear a big canvas). */
  function releaseSource(src) {
    if (!src) return;
    try { if (typeof src.close === 'function') src.close(); } catch (e) {}
    try { if (typeof src.getContext === 'function') { src.width = 0; src.height = 0; } } catch (e2) {}
  }

  function canvasToBlob(canvas, type, q) {
    return new Promise(function (res) {
      try {
        if (typeof canvas.toBlob === 'function') canvas.toBlob(function (b) { res(b || null); }, type, q);
        else res(null);
      } catch (e) { res(null); }
    });
  }
  function dataUrlToBlob(dataUrl) {
    try {
      var parts = dataUrl.split(',');
      var mime = /:(.*?);/.exec(parts[0])[1];
      var bin = atob(parts[1]);
      var arr = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return new Blob([arr], { type: mime });
    } catch (e) { return null; }
  }

  /* Downscale the decoded source into a compact JPEG Blob and free the canvas. */
  async function scaleBlob(src, ow, oh, maxSide, q) {
    var s = Math.min(1, maxSide / Math.max(ow, oh));
    var w = Math.max(1, Math.round(ow * s)), h = Math.max(1, Math.round(oh * s));
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    var ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, w, h);
    var blob = await canvasToBlob(c, 'image/jpeg', q);
    if (!blob) {
      try { blob = dataUrlToBlob(c.toDataURL('image/jpeg', q)); } catch (e) { blob = null; }
    }
    c.width = 0; c.height = 0;
    return blob;
  }

  function classifyDecodeError(name, err) {
    var ext = (String(name || '').match(/\.[a-z0-9]+$/i) || [''])[0].toLowerCase();
    if (ext === '.heic' || ext === '.heif') return 'HEIC/HEIF — 이 기기 브라우저에서 디코딩할 수 없어요';
    if (ext === '.avif') return 'AVIF — 이 기기 브라우저에서 디코딩할 수 없어요';
    if (err && /format|decode|image|unsupported|source|empty/i.test(String(err.message || err))) return '손상되었거나 지원하지 않는 이미지 형식';
    return '이미지를 열지 못했어요';
  }

  async function canvasBlob(c, type, q) {
    var b = await canvasToBlob(c, type, q);
    if (!b) { try { b = dataUrlToBlob(c.toDataURL(type, q)); } catch (e) { b = null; } }
    return b;
  }

  /* ---------------------------------------------------------------- */
  /* v8: analysis worker pool — pixel analysis & histogram off the UI   */
  /* ---------------------------------------------------------------- */

  var PSWORK = (function () {
    // v9: CPU 코어 기반 Worker 풀 — 최대 4개(코어-1, 최소 1개)
    var cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) ? navigator.hardwareConcurrency : 4;
    var MAX_W = Math.max(1, Math.min(4, (cores || 4) - 1));
    var workers = [], queue = [], jobs = {}, seq = 1;
    var enabled = false, initTried = false, blobUrl = null;

    var glue = '\nself.onmessage=function(ev){var d=ev.data;if(!d||!d.__ps)return;try{var data=new Uint8ClampedArray(d.buf);var E=self.PhotoEngine;var t0=performance.now();var raw=E.analyzePixels(data,d.w,d.h);if(!raw)throw new Error("analysis failed");try{raw.vision=E.analyzeVision?E.analyzeVision(data,d.w,d.h,raw):null;}catch(e0){raw.vision=null;}var focus=null;try{focus=E.focusMap?E.focusMap(data,d.w,d.h):null;}catch(e1){focus=null;}try{raw.comp30=E.analyzeComp30?E.analyzeComp30(data,d.w,d.h,raw):null;}catch(e2){raw.comp30=null;}try{raw.style=E.analyzeStyle?E.analyzeStyle(raw):null;}catch(e3){raw.style=null;}if(E.applyStyleSubtags)E.applyStyleSubtags(raw);var cr=new Float64Array(64),cg=new Float64Array(64),cb=new Float64Array(64),cy=new Float64Array(64);var n=d.w*d.h;for(var i=0,p=0;i<n;i++,p+=4){var r=data[p],g=data[p+1],b=data[p+2];var y=0.2126*r+0.7152*g+0.0722*b;cr[r>>2]++;cg[g>>2]++;cb[b>>2]++;cy[Math.min(63,y>>2)]++;}var mx=1;for(var k=0;k<64;k++){if(cr[k]>mx)mx=cr[k];if(cg[k]>mx)mx=cg[k];if(cb[k]>mx)mx=cb[k];if(cy[k]>mx)mx=cy[k];}function norm(a){var o=new Array(64);for(var j=0;j<64;j++)o[j]=Math.round(Math.sqrt(a[j]/mx)*255);return o;}self.postMessage({__psr:1,id:d.id,raw:raw,focus:focus,hist:{r:norm(cr),g:norm(cg),b:norm(cb),y:norm(cy)},ms:Math.round((performance.now()-t0)*10)/10});}catch(err){self.postMessage({__psr:1,id:d.id,error:String(err&&err.message||err)});}};\n';

    function init() {
      if (initTried) return;
      initTried = true;
      if (typeof Worker !== 'function') return;
      var srcs = [];
      if (typeof window.__PS_ENGINE_SRC__ === 'string' && window.__PS_ENGINE_SRC__) {
        try {
          blobUrl = URL.createObjectURL(new Blob([window.__PS_ENGINE_SRC__, glue], { type: 'text/javascript' }));
          srcs.push(blobUrl);
        } catch (e) { blobUrl = null; }
      } else if (!/^file:|^content:/.test(location.protocol)) {
        srcs.push('engine-worker.js');   // served next to index.html (mini-app / APK / PWA)
      }
      if (!srcs.length) return;
      for (var i = 0; i < MAX_W; i++) {
        try {
          var w = new Worker(srcs[0]);
          w.__busy = false; w.__jobId = null;
          (function (wk) {
            wk.onmessage = function (ev) { onMessage(ev, wk); };
            wk.onerror = function (ev) { onError(wk, ev); };
          })(w);
          workers.push(w);
        } catch (e) { break; }
      }
      enabled = workers.length > 0;
    }
    function dropWorker(wk) {
      var idx = workers.indexOf(wk);
      if (idx >= 0) workers.splice(idx, 1);
      var idq = queue.indexOf(wk);
      if (idq >= 0) queue.splice(idq, 1);
      if (jobs[wk.__jobId]) { var jj = jobs[wk.__jobId]; delete jobs[wk.__jobId]; try { jj.reject(new Error('worker error')); } catch (e) {} }
      wk.__busy = false; wk.__jobId = null;
      try { wk.terminate(); } catch (e2) {}
      if (!workers.length) enabled = false;
    }
    function onError(wk, ev) {
      try { if (ev && ev.preventDefault) ev.preventDefault(); } catch (e) {}
      dropWorker(wk);
      if (window.console) console.warn('analysis worker error', ev && ev.message);
    }
    function onMessage(ev, wk) {
      var d = ev.data;
      if (!d || !d.__psr) return;
      var job = jobs[d.id];
      delete jobs[d.id];
      wk.__busy = false; wk.__jobId = null;
      if (job) {
        if (d.error) job.reject(new Error(d.error));
        else job.resolve({ raw: d.raw, focus: d.focus, hist: d.hist, ms: d.ms });
      }
      pump();
    }
    function pump() {
      while (queue.length) {
        var wk = null;
        for (var i = 0; i < workers.length; i++) if (!workers[i].__busy) { wk = workers[i]; break; }
        if (!wk) return;
        var job = queue.shift();
        wk.__busy = true; wk.__jobId = job.id;
        var msg = { __ps: 1, id: job.id, buf: job.buf, w: job.w, h: job.h };
        try { wk.postMessage(msg, [job.buf]); }
        catch (e) {
          try { wk.postMessage(msg); } catch (e2) { wk.__busy = false; wk.__jobId = null; delete jobs[job.id]; job.reject(e2); continue; }
        }
      }
    }
    function run(buf, w, h) {
      init();
      if (!enabled) return Promise.reject(new Error('worker unavailable'));
      return new Promise(function (resolve, reject) {
        var id = seq++;
        var job = { id: id, buf: buf, w: w, h: h, resolve: resolve, reject: reject };
        jobs[id] = job;
        queue.push(job);
        pump();
      });
    }
    function count() { init(); return workers.length; }
    return { run: run, workerCount: count };
  })();

  /* Analyze an RGBA buffer: Worker pool first (parallel, off the UI thread);
   * main-thread fallback yields to the task queue before/after so the UI paints. */
  async function analyzeImageData(buffer, w, h, imgData) {
    if (PSWORK.workerCount() > 0) {
      try {
        var res = await PSWORK.run(buffer, w, h);
        res.via = 'worker';
        return res;
      } catch (eW) { /* fall through to main thread */ }
    }
    await yieldTask();
    var data = (imgData && imgData.data && imgData.data.length) ? imgData.data : new Uint8ClampedArray(buffer);
    var raw = E.analyzePixels(data, w, h);
    if (!raw) return { raw: null, via: 'main' };
    try { raw.vision = E.analyzeVision ? E.analyzeVision(data, w, h, raw) : null; } catch (eV) { raw.vision = null; }
    var focus = null; try { focus = E.focusMap ? E.focusMap(data, w, h) : null; } catch (eF) { focus = null; }
    try { raw.comp30 = E.analyzeComp30 ? E.analyzeComp30(data, w, h, raw) : null; } catch (eC) { raw.comp30 = null; }
    try { raw.style = E.analyzeStyle ? E.analyzeStyle(raw) : null; } catch (eS) { raw.style = null; }
    if (E.applyStyleSubtags) E.applyStyleSubtags(raw);
    var hist = buildHist(data, w * h);
    await yieldTask();
    return { raw: raw, focus: focus, hist: hist, ms: 0, via: 'main' };
  }

  function detectImageFormat() {
    if (state.imgFormatReady) return state.imgFormatReady;
    state.imgFormatReady = new Promise(function (resolve) {
      try {
        var c = document.createElement('canvas'); c.width = 8; c.height = 8;
        canvasToBlob(c, 'image/webp', 0.8).then(function (b) {
          var ok = !!(b && b.type === 'image/webp' && b.size > 0);
          state.imgFormat = ok ? 'image/webp' : 'image/jpeg';
          resolve(state.imgFormat);
        }).catch(function () { state.imgFormat = 'image/jpeg'; resolve('image/jpeg'); });
      } catch (e) { state.imgFormat = 'image/jpeg'; resolve('image/jpeg'); }
    });
    return state.imgFormatReady;
  }

  /* Decode straight to the analysis size with createImageBitmap resize options.
   * Header dims come from EXIF / JPEG SOF / PNG IHDR — no full-size decode. */
  async function decodeForAnalysis(file, exif, headBuf, targetLong) {
    var dims = null;
    if (X && X.imageDims && headBuf) { try { dims = X.imageDims(headBuf); } catch (e0) { dims = null; } }
    if (!dims && exif && exif.pixelX && exif.pixelY) dims = { w: exif.pixelX, h: exif.pixelY, type: 'exif' };
    var ow = dims ? dims.w : 0, oh = dims ? dims.h : 0;
    if (exif && exif.orientation >= 5 && exif.orientation <= 8) { var t = ow; ow = oh; oh = t; }
    if (typeof createImageBitmap === 'function' && ow && oh) {
      var sc = Math.min(1, targetLong / Math.max(ow, oh));
      var tw = Math.max(1, Math.round(ow * sc)), th = Math.max(1, Math.round(oh * sc));
      try {
        var bmp = await createImageBitmap(file, sc < 1
          ? { imageOrientation: 'from-image', resizeWidth: tw, resizeHeight: th, resizeQuality: 'high' }
          : { imageOrientation: 'from-image' });
        return { src: bmp, ow: ow, oh: oh, resized: sc < 1 };
      } catch (e1) { /* fall through */ }
      try {
        var bmp2 = await createImageBitmap(file, { imageOrientation: 'from-image' });
        return { src: bmp2, ow: bmp2.width, oh: bmp2.height, resized: false };
      } catch (e2) { /* fall through */ }
    }
    var src = await loadSource(file);
    return { src: src, ow: src.width || src.naturalWidth || ow, oh: src.height || src.naturalHeight || oh, resized: false };
  }

  /* v8: decode the preview bitmap at its target box (native resize during decode). */
  async function decodePreviewBitmap(file, ow, oh) {
    if (typeof createImageBitmap !== 'function' || !ow || !oh) return null;
    var pt = previewTarget(ow, oh);
    try {
      var bmp = await createImageBitmap(file, pt.scale < 1
        ? { imageOrientation: 'from-image', resizeWidth: pt.w, resizeHeight: pt.h, resizeQuality: 'high' }
        : { imageOrientation: 'from-image' });
      return { bmp: bmp, w: pt.w, h: pt.h };
    } catch (e) { return null; }
  }

  function nowMs() { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); }

  async function processOne(item) {
    var file = item.file;
    var t0 = nowMs();
    // EXIF + dims from the first 256KB (no full decode)
    var headBuf = null, exif = null;
    if (file && typeof file.slice === 'function') {
      try { headBuf = await file.slice(0, Math.min(file.size || 262144, 262144)).arrayBuffer(); } catch (eH) { headBuf = null; }
    }
    if (X && X.parse && headBuf) { try { exif = X.parse(headBuf); } catch (eX) { exif = null; } }
    if (!exif) exif = X && X.empty ? X.empty() : { found: false };

    var fmt = await detectImageFormat();
    var dec = await decodeForAnalysis(file, exif, headBuf, ANALYSIS_LONG);
    var ow = dec.ow, oh = dec.oh;
    if (!ow || !oh) { releaseSource(dec.src); throw new Error('empty image'); }
    // v8: preview decode starts now (native async) so it overlaps bitmap analysis
    var previewDecP = decodePreviewBitmap(file, ow, oh).catch(function () { return null; });
    try {
      // 1) analysis canvas at ≤480px long side — drawn straight from the decoded bitmap
      var asc = Math.min(1, ANALYSIS_LONG / Math.max(ow, oh));
      var aw = Math.max(1, Math.round(ow * asc)), ah = Math.max(1, Math.round(oh * asc));
      var ac = document.createElement('canvas');
      ac.width = aw; ac.height = ah;
      var actx = ac.getContext('2d', { willReadFrequently: true });
      actx.imageSmoothingEnabled = true; actx.imageSmoothingQuality = 'high';
      actx.drawImage(dec.src, 0, 0, aw, ah);
      var imgData = actx.getImageData(0, 0, aw, ah);
      ac.width = 0; ac.height = 0;

      // 2) card thumbnail ≤360px long side (q0.74) — the only blob kept in memory for cards
      var tsc = Math.min(1, THUMB_LONG / Math.max(ow, oh));
      var tw = Math.max(1, Math.round(ow * tsc)), th = Math.max(1, Math.round(oh * tsc));
      var tc = document.createElement('canvas'); tc.width = tw; tc.height = th;
      var tctx = tc.getContext('2d');
      tctx.imageSmoothingEnabled = true; tctx.imageSmoothingQuality = 'high';
      tctx.drawImage(dec.src, 0, 0, tw, th);
      releaseSource(dec.src); dec.src = null;   // original bitmap freed before analysis/encode
      var thumbBlob = await canvasBlob(tc, fmt, THUMB_Q);
      tc.width = 0; tc.height = 0;

      // 2.5) v13: 온디바이스 YuNet 얼굴 검출 — 분석 버퍼가 Worker 로 넘어가(전송)기 전에 실행한다
      var aiFace = null;
      if (window.PSAIFace && window.PSAIFace.analyze) {
        try { aiFace = await window.PSAIFace.analyze(imgData.data, aw, ah); } catch (eAF) { aiFace = null; }
      }
      // 3) pixel analysis in a worker (or task-yielded main-thread fallback)
      var res = await analyzeImageData(imgData.data.buffer, aw, ah, imgData);
      imgData = null;
      var raw = res.raw, focus = res.focus || null, hist = res.hist || null;
      if (!raw) throw new Error('analysis failed');
      if (aiFace) raw.aiFace = aiFace;
      if (E.attachExif) E.attachExif(raw, exif); else raw.exif = (exif && exif.found) ? exif : null;

      // 4) preview ≤1080×2340 (portrait) / 2340×1080 (landscape), q0.84 → IndexedDB 'views'
      var previewBlob = null, previewW = 0, previewH = 0;
      try {
        var pd = await previewDecP;
        if (pd && pd.bmp) {
          previewW = pd.w; previewH = pd.h;
          var pc = document.createElement('canvas'); pc.width = pd.w; pc.height = pd.h;
          var pctx = pc.getContext('2d');
          pctx.imageSmoothingEnabled = true; pctx.imageSmoothingQuality = 'high';
          pctx.drawImage(pd.bmp, 0, 0, pd.w, pd.h);
          try { if (typeof pd.bmp.close === 'function') pd.bmp.close(); } catch (eP0) {}
          pd.bmp = null;
          previewBlob = await canvasBlob(pc, fmt, PREVIEW_Q);
          pc.width = 0; pc.height = 0;
        }
      } catch (eP) { previewBlob = null; }
      if (!previewBlob) { previewW = tw; previewH = th; }

      var thumbUrl = thumbBlob ? URL.createObjectURL(thumbBlob) : '';
      // v9: EXIF 촬영 일시가 있으면 그 날짜·시각, 없으면 파일 수정일(lastModified) → 가져온 시각 순으로 기록
      var takenMs = 0, takenSrc = 'imported';
      if (exif && exif.found && exif.takenMs) { takenMs = exif.takenMs; takenSrc = 'exif'; }
      else if (file.lastModified) { takenMs = file.lastModified; takenSrc = 'mtime'; }
      else { takenMs = Date.now(); takenSrc = 'imported'; }
      var photo = {
        id: item.id,
        name: file.name || ('photo-' + state.nextOrder),
        folder: item.folder || '',
        size: file.size || 0,
        w: ow, h: oh,
        blob: null,
        srcFile: null,                 // v8: original bytes are never retained
        ownBlob: false,
        thumb: thumbUrl,
        thumbBlob: thumbBlob || null,
        _pendingThumb: thumbBlob || null,
        _pendingPreview: previewBlob || null,
        _previewSize: previewBlob ? previewBlob.size : 0,
        _previewW: previewW, _previewH: previewH,
        raw: raw,
        hist: hist,
        exif: (exif && exif.found) ? exif : null,
        takenMs: takenMs, takenSrc: takenSrc, taken: isoDayOf(takenMs),
        albums: [],
        focus: focus,
        override: null,
        note: { tags: [], text: '' },
        genreManual: null,
        order: state.nextOrder++,
        savedAt: Date.now(),
        el: null, els: null, scores: null, diag: null, recipe: null, rank: 0,
        burstGroup: null, burstBest: false, burstSize: 0, burstRankInGroup: 0
      };
      photo.scores = scoreFor(photo.raw, genreOfPhoto(photo));
      photo.diag = E.diagnose(photo.raw, photo.scores);
      photo.recipe = E.buildRecipe ? E.buildRecipe(photo.raw, photo.scores) : [];
      photo.ms = Math.round((nowMs() - t0) * 10) / 10;
      photo.msAnalysis = res.ms;
      photo.via = res.via;
      state.photos.push(photo);
      persistPhoto(photo, { silent: true, bulk: true });
      return photo;
    } catch (err) {
      releaseSource(dec.src);
      throw err;
    }
  }

  function setBusyUI(busy) {
    [dom.addBtn, dom.clearBtn, dom.folderBtn, dom.zipBtn, dom.addFolderBtn, dom.addZipBtn, dom.addPickBtn].forEach(function (b) {
      if (b) b.disabled = busy;
    });
  }
  function showProgress(label, done, total) {
    if (progressHideTimer) { clearTimeout(progressHideTimer); progressHideTimer = null; }
    dom.progressWrap.hidden = false;
    state.progressLabelBase = label;
    dom.progressLabel.textContent = label;
    setProgress(done, total);
  }
  function setProgress(done, total) {
    state.progressDone = done;
    state.progressTotal = total;
    dom.progressCount.textContent = done + ' / ' + total;
    dom.progressBar.style.width = (total ? Math.round(done / total * 100) : 0) + '%';
  }
  function fmtEta(sec) {
    if (!isFinite(sec) || sec < 0) return '';
    if (sec < 60) return Math.round(sec) + '초';
    var m = Math.floor(sec / 60), s = Math.round(sec % 60);
    return m + '분 ' + (s < 10 ? '0' : '') + s + '초';
  }
  function setProgressSpeed(done, total, elapsedMs) {
    if (!dom.progressSpeed) return;
    if (done <= 0) { dom.progressSpeed.textContent = ''; return; }
    var sp = done / Math.max(0.001, elapsedMs / 1000);
    var eta = sp > 0 ? (total - done) / sp : 0;
    dom.progressSpeed.textContent = sp.toFixed(1) + '장/초 · 남은 시간 ' + (done >= total ? '완료' : fmtEta(eta));
  }
  function scheduleProgressHide(ms) {
    if (progressHideTimer) clearTimeout(progressHideTimer);
    progressHideTimer = setTimeout(function () { dom.progressWrap.hidden = true; progressHideTimer = null; }, ms);
  }

  /* ---- pause / resume / cancel ---- */

  function waitIfPaused() {
    if (!state.paused || state.cancelRequested) return Promise.resolve();
    return new Promise(function (res) { state.pauseWaiters.push(res); });
  }
  function wakePauseWaiters() {
    var ws = state.pauseWaiters;
    state.pauseWaiters = [];
    ws.forEach(function (w) { try { w(); } catch (e) {} });
  }
  function togglePause() {
    if (!state.busy) return;
    if (state.cancelRequested) return;
    state.paused = !state.paused;
    dom.progressPause.textContent = state.paused ? '재개' : '일시정지';
    dom.progressPause.classList.toggle('is-on', state.paused);
    dom.progressWrap.classList.toggle('is-paused', state.paused);
    if (state.paused) {
      dom.progressLabel.textContent = '일시정지됨';
      setProgressTitle(state.progressDone || 0, state.progressTotal || 0, 'pause');
      dom.progressPause.classList.add('is-on');
    } else {
      dom.progressLabel.textContent = state.progressLabelBase || '분석 중';
      setProgressTitle(state.progressDone || 0, state.progressTotal || 0, 'run');
      wakePauseWaiters();
    }
  }
  function requestCancel() {
    if (!state.busy) return;
    state.cancelRequested = true;
    dom.progressCancel.disabled = true;
    dom.progressLabel.textContent = '취소하는 중…';
    wakePauseWaiters();
  }

  /* ---- import report (skipped entries / failures) ---- */

  function resetImportReport() {
    state.importReport = { failed: [], zipSkipped: [], dupSkipped: 0, storageFail: 0 };
    dom.importInfo.hidden = true;
    dom.importSkipDetails.hidden = true;
    dom.importSkipList.innerHTML = '';
  }
  function pushFailure(name, folder, reason) {
    state.importReport.failed.push({ name: name, folder: folder || '', reason: reason });
  }
  function pushZipSkip(name, reason) {
    state.importReport.zipSkipped.push({ name: name, reason: reason });
  }
  function renderImportInfo() {
    var rep = state.importReport;
    var zipN = rep.zipSkipped.length;
    var failN = rep.failed.length;
    var parts = [];
    if (zipN) parts.push('ZIP 항목 ' + zipN + '개');
    if (failN) parts.push('사진 ' + failN + '장');
    if (rep.storageFail) parts.push('기록 저장 못함 ' + rep.storageFail + '장');
    if (!parts.length) { dom.importInfo.hidden = true; return; }
    var reasonMap = {};
    rep.failed.forEach(function (f) { reasonMap[f.reason] = (reasonMap[f.reason] || 0) + 1; });
    rep.zipSkipped.forEach(function (z) { var k = 'ZIP · ' + z.reason; reasonMap[k] = (reasonMap[k] || 0) + 1; });
    var rParts = Object.keys(reasonMap).map(function (k) { return esc(k) + ' ' + reasonMap[k]; });
    dom.importInfoLine.innerHTML = '<b>건너뜀</b> — ' + esc(parts.join(' · ')) + (rParts.length ? ' (' + rParts.join(' · ') + ')' : '');
    dom.importInfo.hidden = false;
    var rows = [];
    rep.zipSkipped.forEach(function (z) { rows.push(z.name + ' — ' + z.reason); });
    rep.failed.forEach(function (f) { rows.push((f.folder ? f.folder + '/' : '') + f.name + ' — ' + f.reason); });
    if (rep.storageFail) rows.push('기록 저장 공간 부족으로 ' + rep.storageFail + '장은 기록 탭에 저장하지 못했어요 (화면 점수는 그대로 보여요)');
    if (rows.length) {
      dom.importSkipDetails.hidden = false;
      var html = rows.slice(0, 200).map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('');
      if (rows.length > 200) html += '<li>…외 ' + (rows.length - 200) + '건</li>';
      dom.importSkipList.innerHTML = html;
    } else {
      dom.importSkipDetails.hidden = true;
    }
  }

  /* ---- shared analysis loop (busy state already set) ---- */

  async function runAnalysis(todo, ctx) {
    ctx = ctx || {};
    var total = todo.length, done = 0, failed = 0, canceled = false;
    var labelBase = ctx.labelBase || '분석 중';
    setBusyUI(true);
    document.body.classList.add('is-analyzing');
    updateWorkspaceVisibility();
    dom.progressPause.hidden = false;
    dom.progressPause.disabled = false;
    dom.progressPause.textContent = '일시정지';
    dom.progressPause.classList.remove('is-on');
    dom.progressWrap.classList.remove('is-paused');
    dom.progressCancel.hidden = false;
    dom.progressCancel.disabled = false;
    state.paused = false;
    showProgress(labelBase, 0, total);
    dom.progressCurrent.textContent = '';
    var started = nowMs();
    var nextIdx = 0;
    // v8: worker pool (pixel analysis) + async decode/encode lanes
    var wc = 0; try { wc = PSWORK.workerCount(); } catch (eW) { wc = 0; }
    var lanes = wc > 0 ? Math.min(5, wc + 2) : 2;
    state.workerLanes = lanes;
    // Android foreground-service notification + background-tab page title
    notifStart(0, total);
    setProgressTitle(0, total, 'run');
    var lastNotif = 0;
    function onTick() {
      setProgress(done, total);
      setProgressSpeed(done, total, nowMs() - started);
      var now = nowMs();
      if (now - lastNotif >= 180 || done === total) {
        lastNotif = now;
        notifUpdate(done, total);
        setProgressTitle(done, total, state.paused ? 'pause' : 'run');
      }
    }
    async function lane() {
      while (true) {
        if (state.cancelRequested) { canceled = true; return; }
        if (state.paused) { dom.progressPause.textContent = '재개'; await waitIfPaused(); }
        if (state.cancelRequested) { canceled = true; return; }
        var i = nextIdx++;
        if (i >= todo.length) return;
        var it = todo[i];
        dom.progressCurrent.textContent = (it.folder ? shortFolder(it.folder) + ' · ' : '') + ((it.file && it.file.name) || '');
        var photo = null;
        try {
          photo = await processOne(it);
        } catch (err) {
          failed++;
          pushFailure((it.file && it.file.name) || '이름 없음', it.folder || '', classifyDecodeError(it.file && it.file.name, err));
          if (window.console) console.warn('photo analysis failed:', it.file && it.file.name, err);
        } finally {
          try { it.file = null; } catch (e0) {}   // release the original file reference immediately
        }
        if (photo) liveAddPhoto(photo);             // v8: card streams into the grid right away
        done++;
        onTick();
        // v8: task-queue yield — keeps running in background tabs (rAF would pause there)
        await yieldTask();
      }
    }
    var laneList = [];
    for (var li = 0; li < lanes; li++) laneList.push(lane());
    await Promise.all(laneList);
    await flushPersistQueue();
    if (liveUiTimer) { clearTimeout(liveUiTimer); liveUiTimer = null; }
    recomputeAll();
    state.photos.forEach(function (p) { if (!p.el) buildCard(p); });
    applyView();
    finishBusy();
    state.lastRunCanceled = canceled;
    renderImportInfo();
    if (canceled) {
      notifCancel();
      setProgressTitle(0, total, null);
      showProgress('취소됨', done, total);
      scheduleProgressHide(2600);
      toast('분석을 취소했어요 · ' + done + '장은 그대로 남아 있어요');
    } else {
      notifFinish(done, total);
      setProgressTitle(0, total, null);
      var bits = [];
      if (ctx.dupSkipped) bits.push('이미 분석한 ' + ctx.dupSkipped + '장 건너뜀');
      if (ctx.batchSkipped) bits.push('1회 한도 ' + MAX_BATCH + '장 초과 ' + ctx.batchSkipped + '장은 다음에');
      if (failed) bits.push(failed + '장 읽지 못함');
      if (ctx.zipSkippedCount) bits.push('ZIP 항목 ' + ctx.zipSkippedCount + '개 건너뜀');
      if (state.persistFail) bits.push('기기 저장 ' + state.persistFail + '장 실패');
      var okN = total - failed;
      var el = nowMs() - started;
      var ts = thumbStatsNow();
      showProgress(failed ? ('분석 완료 · ' + okN + '장 성공') : '분석 완료', total, total);
      scheduleProgressHide(1600);
      toast(okN + '장 분석 완료 · ' + (okN / Math.max(0.001, el / 1000)).toFixed(1) + '장/초' +
        (ts.n ? ' · 카드 썸네일 평균 ' + Math.max(1, Math.round(ts.avg / 1024)) + 'KB' : '') +
        (bits.length ? ' · ' + bits.join(' · ') : ''));
    }
    updateWorkspaceVisibility();
    if (state.tab === 'records') renderRecords();
    saveLightSummary();
    refreshInstaLocal();
  }

  function finishBusy() {
    state.busy = false;
    state.paused = false;
    state.cancelRequested = false;
    wakePauseWaiters();
    setBusyUI(false);
    document.body.classList.remove('is-analyzing');
    dom.progressWrap.classList.remove('is-paused');
    dom.progressPause.hidden = true;
    dom.progressCancel.hidden = true;
  }

  /* ---- import entry points: gallery / folder / ZIP / drop ---- */

  async function addItems(items, opts) {
    if (state.busy) { toast('지금 분석 중이에요. 끝나면 추가해 주세요'); return; }
    var seen = new Set();
    state.photos.forEach(function (p) { seen.add(p.id); });
    var todo = [], dup = 0, over = 0;
    items.forEach(function (it) {
      if (!it || !it.file) return;
      var id = it.id || fileId(it.file);
      if (seen.has(id)) { dup++; return; }
      seen.add(id);
      if (todo.length >= MAX_BATCH) { over++; return; }
      todo.push({ file: it.file, id: id, folder: it.folder || '', fromZip: !!it.fromZip });
    });
    if (!todo.length) {
      toast(dup ? '이미 분석한 사진이에요' : '가져올 사진이 없어요');
      renderImportInfo();
      return;
    }
    if (over) toast('한 번에 최대 ' + MAX_BATCH + '장까지 — 앞의 ' + MAX_BATCH + '장을 분석할게요 (' + over + '장은 다음에)');
    if (!(opts && opts.keepReport)) resetImportReport();
    state.importReport.dupSkipped += dup;
    state.busy = true;
    state.paused = false;
    state.cancelRequested = false;
    await runAnalysis(todo, { dupSkipped: dup, batchSkipped: over, zipSkippedCount: (opts && opts.zipSkippedCount) || 0 });
  }

  function handleFolderFiles(fileList) {
    if (state.busy) { toast('지금 분석 중이에요. 끝나면 추가해 주세요'); return; }
    var arr = Array.prototype.slice.call(fileList || []);
    var imgs = [], nonImg = 0;
    arr.forEach(function (f) {
      if (!f) return;
      if (!isImageName(f.name || '')) { nonImg++; return; }
      imgs.push({ file: f, folder: folderOfPath(f.webkitRelativePath || '') });
    });
    if (!imgs.length) { toast('이 폴더에는 사진이 없어요 (JPG · PNG · WebP · HEIC 등)'); return; }
    addItems(imgs);
  }

  async function importZipFiles(fileList) {
    if (state.busy) { toast('지금 분석 중이에요. 끝나면 추가해 주세요'); return; }
    var arr = Array.prototype.slice.call(fileList || []).filter(function (f) {
      return f && (/\.zip$/i.test(f.name || '') || /zip/i.test(f.type || ''));
    });
    if (!arr.length) { toast('ZIP 파일이 없어요'); return; }
    if (!Z || !Z.listImages) { toast('ZIP 읽기 기능을 불러오지 못했어요'); return; }
    resetImportReport();
    state.busy = true;
    state.paused = false;
    state.cancelRequested = false;
    setBusyUI(true);
    updateWorkspaceVisibility();
    dom.progressPause.hidden = false;
    dom.progressPause.disabled = false;
    dom.progressPause.textContent = '일시정지';
    dom.progressPause.classList.remove('is-on');
    dom.progressCancel.hidden = false;
    dom.progressCancel.disabled = false;
    showProgress('ZIP 압축 풀기 준비 중…', 0, 0);
    dom.progressCurrent.textContent = '';

    // Phase 1: list every image entry in the ZIP(s)
    var jobs = [];
    for (var zi = 0; zi < arr.length; zi++) {
      var zf = arr[zi];
      dom.progressCurrent.textContent = zf.name;
      try {
        var listed = await Z.listImages(zf);
        listed.skipped.forEach(function (s) { pushZipSkip(zf.name + ' → ' + s.name, s.reason); });
        listed.images.forEach(function (e) { jobs.push({ zipFile: zf, entry: e }); });
      } catch (err) {
        pushZipSkip(zf.name, (err && err.message) || 'ZIP을 읽지 못했어요');
      }
      await yieldTask();
    }
    var total = jobs.length;
    var canceled = false;
    if (!total) {
      finishBusy();
      scheduleProgressHide(80);
      renderImportInfo();
      updateWorkspaceVisibility();
      toast('ZIP 안에 사진이 없어요' + (state.importReport.zipSkipped.length ? ' · 건너뛴 항목 ' + state.importReport.zipSkipped.length + '개' : ''));
      return;
    }
    var cap = Math.min(total, MAX_BATCH);
    var over = total - cap;
    if (over > 0) toast('한 번에 최대 ' + MAX_BATCH + '장까지 — 앞의 ' + MAX_BATCH + '장을 분석할게요 (' + over + '장은 다음에)');
    /* v9: 10,000장 ZIP 도 OOM 없이 — 48장씩 압축 해제 → 분석을 반복 (해제분은 분석 즉시 해제) */
    var ZIP_CHUNK = 48;
    var seen = new Set();
    state.photos.forEach(function (p) { seen.add(p.id); });
    var dup = 0, cursor = 0;
    while (cursor < cap && !canceled) {
      var chunkEnd = Math.min(cap, cursor + ZIP_CHUNK);
      showProgress('ZIP 압축 해제 중…', cursor, total);
      var items = [];
      for (var j = cursor; j < chunkEnd; j++) {
        if (state.cancelRequested) { canceled = true; break; }
        var job = jobs[j];
        dom.progressCurrent.textContent = shortFolder(job.zipFile.name) + ' → ' + job.entry.name;
        try {
          var ex = await Z.extractImage(job.zipFile, job.entry);
          items.push({ file: ex.file, folder: ex.folder, fromZip: true });
        } catch (err) {
          pushZipSkip(job.zipFile.name + ' → ' + job.entry.name, (err && err.message) || '압축 해제 실패');
        }
        setProgress(j + 1, total);
        if ((j & 7) === 7) await yieldTask();
      }
      cursor = chunkEnd;
      if (canceled) break;
      if (!items.length) continue;
      var todo = [];
      items.forEach(function (it) {
        var id = fileId(it.file);
        if (seen.has(id)) { dup++; return; }
        seen.add(id);
        todo.push({ file: it.file, id: id, folder: it.folder, fromZip: true });
      });
      items = null;
      if (!todo.length) continue;
      state.busy = false;            // runAnalysis 가 setBusyUI·진행률을 다시 잡도록
      state.cancelRequested = false;
      await runAnalysis(todo, { dupSkipped: 0, batchSkipped: (cursor >= cap && over > 0) ? over : 0, zipSkippedCount: state.importReport.zipSkipped.length });
      todo = null;
      if (state.lastRunCanceled) { canceled = true; break; }
      await yieldTask();
    }
    state.importReport.dupSkipped += dup;
    if (canceled) {
      finishBusy();
      renderImportInfo();
      updateWorkspaceVisibility();
      showProgress('취소됨', cursor, total);
      scheduleProgressHide(2400);
      toast('ZIP 가져오기를 취소했어요');
      return;
    }
    finishBusy();
    renderImportInfo();
    updateWorkspaceVisibility();
  }

  /* Recursive DataTransferItem folder walk (webkitGetAsEntry). */
  function dropEntryFiles(entry, out) {
    return new Promise(function (resolve) {
      if (!entry) { resolve(); return; }
      if (entry.isFile) {
        entry.file(function (f) {
          out.push({ file: f, folder: folderOfPath(entry.fullPath || ''), path: entry.fullPath || f.name });
          resolve();
        }, function () { resolve(); });
      } else if (entry.isDirectory) {
        var reader = entry.createReader();
        var all = [];
        (function readBatch() {
          reader.readEntries(function (batch) {
            if (!batch || !batch.length) {
              (async function () {
                for (var i = 0; i < all.length; i++) await dropEntryFiles(all[i], out);
                resolve();
              })();
              return;
            }
            for (var i = 0; i < batch.length; i++) all.push(batch[i]);
            readBatch();
          }, function () { resolve(); });
        })();
      } else {
        resolve();
      }
    });
  }

  async function collectDrop(dt) {
    var items = dt.items;
    if (items && items.length && typeof items[0].webkitGetAsEntry === 'function') {
      var entries = [];
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        if (it.kind !== 'file') continue;
        var en = it.webkitGetAsEntry ? it.webkitGetAsEntry() : null;
        if (en) entries.push(en);
      }
      if (entries.length) {
        var out = [];
        for (var j = 0; j < entries.length; j++) await dropEntryFiles(entries[j], out);
        return out;
      }
    }
    return Array.prototype.slice.call(dt.files || []).map(function (f) {
      return { file: f, folder: folderOfPath(f.webkitRelativePath || ''), path: f.name };
    });
  }

  async function handleDrop(dt) {
    if (state.busy) { toast('지금 분석 중이에요. 끝나면 추가해 주세요'); return; }
    var list;
    try { list = await collectDrop(dt); } catch (e) { list = []; }
    if (!list.length) { toast('가져올 파일이 없어요'); return; }
    var zips = [], files = [];
    list.forEach(function (x) {
      if (/\.zip$/i.test(x.file.name || '')) zips.push(x.file);
      else files.push(x);
    });
    if (zips.length) {
      await importZipFiles(zips);
      if (!files.length) return;
      if (state.busy) return;
    }
    var imgs = files.filter(function (x) { return isImageName(x.file.name || '') || isImageFile(x.file); });
    if (!imgs.length) { if (!zips.length) toast('이미지 파일이 없어요'); return; }
    addItems(imgs.map(function (x) { return { file: x.file, folder: x.folder }; }));
  }

  /* ---------------------------------------------------------------- */
  /* detail sheet                                                      */
  /* ---------------------------------------------------------------- */

  function flashSaved() {
    dom.dSaved.textContent = '기기에 저장됨';
    clearTimeout(flashSaved._t);
    flashSaved._t = setTimeout(function () { dom.dSaved.textContent = ''; }, 1400);
  }

  function saveNoteText() {
    if (!detail) return;
    var d = getData(detail.id);
    if (!d || !d.photo) return;
    var note = d.photo.note;
    note.text = dom.dNote.value;
    persistPhoto(d.photo);
    updateCard(d.photo);
    flashSaved();
  }

  function flushNote() {
    if (!detail) return;
    if (noteTimer) { clearTimeout(noteTimer); noteTimer = null; }
    var d = getData(detail.id);
    if (!d || !d.photo) return;
    var note = d.photo.note;
    var val = dom.dNote.value;
    if (note.text !== val) {
      note.text = val;
      persistPhoto(d.photo);
      updateCard(d.photo);
    }
  }

  function waitPersistIdle(maxMs) {
    return new Promise(function (resolve) {
      var t0 = nowMs();
      (function check() {
        if (!state.persistBusy && !state.persistQueue.length) { resolve(); return; }
        if (state.persistQueue.length && !state.persistBusy) { flushPersistQueue(); }
        if (nowMs() - t0 >= (maxMs || 1500)) { resolve(); return; }
        setTimeout(check, 40);
      })();
    });
  }

  /* Preview blob (1080×2340 / 2340×1080 WebP q0.84) — in-session pending queue, else IndexedDB. */
  async function getPreviewBlob(photo) {
    if (!photo) return null;
    for (var i = 0; i < state.persistQueue.length; i++) {
      var e = state.persistQueue[i];
      if (e && e.id === photo.id && e.view) return e.view;
    }
    if (photo._previewBlob) return photo._previewBlob;
    if (state.dbAvailable) {
      if (state.persistBusy || state.persistQueue.length) {
        try { await waitPersistIdle(1800); } catch (e0) {}
      }
      try { var v = await IDB.getView(photo.id); if (v) return v; } catch (e1) {}
    }
    return null;
  }

  /* Best available image for detail / EXIF frame / ZIP album:
   *  - persisted / queued preview (≤1080×2340 or 2340×1080, q0.84)
   *  - otherwise the 360px card thumbnail blob
   *  (v8 never keeps original files in memory — released right after analysis) */
  async function getPhotoBlob(photo) {
    if (!photo) return null;
    var pv = await getPreviewBlob(photo);
    if (pv) return { blob: pv, full: false, preview: true };
    if (photo.thumbBlob) return { blob: photo.thumbBlob, full: false, preview: false };
    if (photo.srcFile) return { blob: photo.srcFile, full: true, preview: false };
    return null;
  }

  function openDetail(id, listIds) {
    var d = getData(id);
    if (!d) return;
    var list = (listIds && listIds.length ? listIds : [id]).filter(function (x) { return !!getData(x); });
    if (list.indexOf(id) === -1) list.unshift(id);
    detail = { id: id, list: list, idx: list.indexOf(id), overlay: 'none', url: null, urlFor: null, hist: null,
      peakingColor: 'R', zebra: false, cropPreview: false, faceOverlay: false, clipOverlay: false, sample: null, sampleFor: null, imgFull: false };
    try { window.dispatchEvent(new CustomEvent('ps-detail-open', { detail: { id: id } })); } catch (eDO) {}
    document.body.classList.add('sheet-open');
    dom.backdrop.hidden = false;
    state.inspectId = id;
    renderInspector();
    renderDetail();
    dom.dBody.scrollTop = 0;
    try { dom.dClose.focus({ preventScroll: true }); } catch (e) { dom.dClose.focus(); }
  }

  function closeDetail() {
    if (!detail) { dom.backdrop.hidden = true; document.body.classList.remove('sheet-open'); return; }
    flushNote();
    try { window.dispatchEvent(new CustomEvent('ps-detail-close')); } catch (eDC) {}
    if (detail.url) { try { URL.revokeObjectURL(detail.url); } catch (e) {} }
    var wasRecordView = state.tab === 'records';
    detail = null;
    dom.backdrop.hidden = true;
    document.body.classList.remove('sheet-open');
    dom.dImg.removeAttribute('src');
    dom.dViewer.classList.remove('show-grid', 'show-heat', 'show-zebra', 'show-crop', 'show-face', 'show-clip');
    try { dom.dHeat.width = 0; dom.dHeat.height = 0; } catch (eH) {}
    try { if (dom.dFace) { dom.dFace.width = 0; dom.dFace.height = 0; } } catch (eFa) {}
    try { if (window.PSClipping) window.PSClipping.clear(dom.dClip, dom.dClipInfo); else if (dom.dClip) { dom.dClip.width = 0; dom.dClip.height = 0; } } catch (eCl) {}
    try { if (dom.dZebra) { dom.dZebra.width = 0; dom.dZebra.height = 0; } } catch (eZ) {}
    if (wasRecordView) renderRecords();
    if (dom.tabEditor && dom.tabEditor.classList.contains('is-on')) { try { switchTab('analyze'); } catch (eTE) {} }
  }

  function detailGo(dir) {
    if (!detail) return;
    flushNote();
    var ni = detail.idx + dir;
    if (ni < 0 || ni >= detail.list.length) return;
    detail.idx = ni;
    detail.id = detail.list[ni];
    state.inspectId = detail.id;
    renderInspector();
    dom.dBody.scrollTop = 0;
    renderDetail();
  }

  function detailOverride(mode) {
    if (!detail) return;
    flushNote();
    var d = getData(detail.id);
    if (!d || !d.photo) return;
    var cur = d.photo.override;
    var next = cur === mode ? null : mode;
    d.photo.override = next;
    persistPhoto(d.photo);
    updateCard(d.photo);
    updateCounts();
    state.inspectId = d.photo.id;
    renderInspector();
    renderDetail();
  }

  function detailSetGenre(genreId) {
    if (!detail) return;
    flushNote();
    var d = getData(detail.id);
    if (!d || !d.photo) return;
    var next = (genreId && GENRES[genreId]) ? genreId : null;
    d.photo.genreManual = next;
    recomputeAll();
    persistPhoto(d.photo);
    updateCard(d.photo);
    applyView();
    if (state.tab === 'records') renderRecords();
    renderDetail();
    refreshInstaLocal();
    flashSaved();
    toast(next ? '장면을 ' + genreLabel(next) + '(으)로 바꿔 다시 채점했어요' : '자동 분류로 되돌렸어요');
  }

  function subFillClass(v) { return v >= 82 ? '' : (v >= 60 ? ' mid' : ' low'); }

  /* ---- v5 overlay modes: 원본 / 구도 가이드 / 캐논 초점 피킹(R·Y·B) + 지브라 ---- */

  var PEAK_COLORS = {
    R: { name: '빨강', r: 255, g: 42, b: 42 },
    Y: { name: '노랑', r: 255, g: 232, b: 0 },
    B: { name: '파랑', r: 60, g: 140, b: 255 }
  };

  function syncOverlay() {
    if (!detail) return;
    var mode = detail.overlay || 'none';
    dom.dViewer.classList.toggle('show-grid', mode === 'grid');
    dom.dViewer.classList.toggle('show-heat', mode === 'heat');
    dom.dViewer.classList.toggle('show-zebra', !!detail.zebra);
    dom.dViewer.classList.toggle('show-crop', !!detail.cropPreview);
    dom.dViewer.classList.toggle('show-face', !!detail.faceOverlay);
    dom.dViewer.classList.toggle('show-clip', !!detail.clipOverlay);
    if (dom.dOvFace) {
      dom.dOvFace.classList.toggle('is-on', !!detail.faceOverlay);
      dom.dOvFace.setAttribute('aria-pressed', detail.faceOverlay ? 'true' : 'false');
    }
    if (dom.dOvClip) {
      dom.dOvClip.classList.toggle('is-on', !!detail.clipOverlay);
      dom.dOvClip.setAttribute('aria-pressed', detail.clipOverlay ? 'true' : 'false');
    }
    [[dom.dOvNone, 'none'], [dom.dOvGrid, 'grid'], [dom.dOvHeat, 'heat']].forEach(function (p) {
      if (!p[0]) return;
      var on = mode === p[1];
      p[0].classList.toggle('is-on', on);
      p[0].setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    [['dPeakR', 'R'], ['dPeakY', 'Y'], ['dPeakB', 'B']].forEach(function (pair) {
      var el = dom[pair[0]];
      if (!el) return;
      var on = detail.peakingColor === pair[1];
      el.classList.toggle('is-on', on);
      el.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (dom.dZebraToggle) {
      dom.dZebraToggle.classList.toggle('is-on', !!detail.zebra);
      dom.dZebraToggle.setAttribute('aria-pressed', detail.zebra ? 'true' : 'false');
    }
    if (dom.dCropToggle) {
      dom.dCropToggle.classList.toggle('is-on', !!detail.cropPreview);
      dom.dCropToggle.setAttribute('aria-pressed', detail.cropPreview ? 'true' : 'false');
    }
    var d = getData(detail.id);
    var photo = d && d.photo;
    var hasFocus = !!(photo && photo.focus);
    if (mode === 'heat') {
      if (hasFocus) {
        dom.dHeatNote.hidden = true;
        dom.dHeatInfo.hidden = false;
        dom.dHeatInfo.textContent = '캐논 피킹(' + PEAK_COLORS[detail.peakingColor].name + ') · 선명 영역 ' + Math.round((photo.focus.sharpShare || 0) * 100) + '% · 피크 (' + Math.round((photo.focus.peakX || 0) * 100) + '%, ' + Math.round((photo.focus.peakY || 0) * 100) + '%) — 해당 색 = 초점 맞은 부분';
      } else {
        dom.dHeatNote.hidden = false;
        dom.dHeatNote.textContent = '이 사진은 초점 피킹 데이터가 없어요 — 같은 사진을 다시 넣어 분석하면 피킹을 볼 수 있어요.';
        dom.dHeatInfo.hidden = true;
      }
    } else {
      dom.dHeatNote.hidden = true;
      dom.dHeatInfo.hidden = true;
    }
    // crop overlay position
    var c30 = photo && photo.raw && photo.raw.comp30;
    if (dom.dCrop && c30 && c30.crop && c30.crop.box) {
      var b = c30.crop.box;
      dom.dCrop.style.left = (b.x0 * 100) + '%';
      dom.dCrop.style.top = (b.y0 * 100) + '%';
      dom.dCrop.style.width = ((b.x1 - b.x0) * 100) + '%';
      dom.dCrop.style.height = ((b.y1 - b.y0) * 100) + '%';
      var lbl = dom.dCropLabel || dom.dCrop;
      dom.dCrop.dataset.label = c30.crop.none ? '크롭 불필요' : ('크롭 ' + c30.crop.Lp + '/' + c30.crop.Rp + '/' + c30.crop.Tp + '/' + c30.crop.Bp + '%');
    }
    if (detail.faceOverlay) drawFace(); else { try { if (dom.dFace) { dom.dFace.width = 0; dom.dFace.height = 0; } } catch (eFc) {} }
    if (detail.clipOverlay) drawClip(); else if (window.PSClipping) window.PSClipping.clear(dom.dClip, dom.dClipInfo);
  }

  /* ---- v14: 히스토그램·클리핑 경고 오버레이 (하이라이트 빨강 · 섀도우 파랑) ---- */
  function drawClip() {
    if (!detail || !detail.clipOverlay) return;
    if (!window.PSClipping || !dom.dImg || !dom.dImg.naturalWidth) return;
    var frame = dom.dFrame;
    if (!frame || frame.hidden || !frame.clientWidth) {
      if (window.PSClipping) window.PSClipping.clear(dom.dClip, dom.dClipInfo);
      return;
    }
    detail.clipStats = window.PSClipping.draw(dom.dImg, frame, dom.dClip, dom.dClipInfo);
  }
  function setClipOverlay(on) {
    if (!detail) return;
    detail.clipOverlay = !!on;
    syncOverlay();
    if (detail.clipOverlay) drawClip();
    else if (window.PSClipping) window.PSClipping.clear(dom.dClip, dom.dClipInfo);
  }

  /* ---- v13: YuNet 얼굴 검출 오버레이 · 상세/인스펙터 문구 ---- */
  function faceSummaryText(photo) {
    var ai = photo && photo.raw && photo.raw.aiFace;
    if (!ai) return '얼굴 검출 데이터 없음 (v13 이전 분석)';
    if (ai.fallback) return 'YuNet 사용 불가 — 기존 피부톤·얼굴 신뢰도 휴리스틱으로 평가했어요';
    if (!ai.count) return '얼굴 0명 검출 (YuNet · ' + ai.ms + 'ms)';
    var top = ai.faces && ai.faces[0] ? Math.round(ai.faces[0].score * 100) : 0;
    return '얼굴 ' + ai.count + '명 검출 (YuNet) · ' + (ai.sceneLabel || '') + ' · 최고 점수 ' + top + '% · ' + ai.ms + 'ms';
  }
  function drawFace() {
    if (!detail || !detail.faceOverlay) return;
    var d = getData(detail.id);
    var photo = d && d.photo;
    var cv = dom.dFace;
    if (!photo || !cv) return;
    var fw = dom.dFrame.clientWidth, fh = dom.dFrame.clientHeight;
    if (!fw || !fh) return;
    var ai = photo.raw && photo.raw.aiFace;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(fw * dpr); cv.height = Math.round(fh * dpr);
    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, fw, fh);
    if (!ai || !ai.ok || !ai.faces) return;
    var lw = Math.max(2, Math.round(fw / 220));
    ai.faces.forEach(function (f, i) {
      var x = f.x * fw, y = f.y * fh, w = f.w * fw, h = f.h * fh;
      var col = i === 0 ? '#378EF0' : '#F5A623';
      // 박스 + 모서리 강조
      ctx.lineWidth = lw; ctx.strokeStyle = col;
      ctx.strokeRect(x, y, w, h);
      ctx.fillStyle = 'rgba(0,0,0,.55)';
      var label = '#' + (i + 1) + ' ' + Math.round(f.score * 100) + '%';
      ctx.font = '600 ' + Math.max(10, Math.round(fw / 38)) + 'px Inter, sans-serif';
      var tw = ctx.measureText(label).width + 8;
      var th = Math.max(14, Math.round(fw / 30));
      var ly = y - th - 2 < 0 ? y + 2 : y - th - 2;
      ctx.fillRect(x, ly, tw, th);
      ctx.fillStyle = '#FFFFFF'; ctx.textBaseline = 'middle';
      ctx.fillText(label, x + 4, ly + th / 2 + 0.5);
      // 5점 키포인트 (눈 2·코·입꼬리 2)
      if (f.kps && f.kps.length) {
        ctx.fillStyle = col;
        f.kps.forEach(function (pt) {
          ctx.beginPath(); ctx.arc(pt[0] * fw, pt[1] * fh, Math.max(2, lw * 0.9), 0, Math.PI * 2); ctx.fill();
        });
      }
    });
    if (dom.dFaceInfo) {
      dom.dFaceInfo.hidden = false;
      dom.dFaceInfo.textContent = faceSummaryText(photo) + (ai.count ? ' · 얼굴 초점 ' + ai.faceSharp + '점 · 여백 ' + ai.spaceScore + '점' + (ai.clipped ? ' · 가장자리 잘림 ' + ai.clipped + '명' : '') : '');
    }
  }
  function setFaceOverlay(on) {
    if (!detail) return;
    detail.faceOverlay = !!on;
    syncOverlay();
    if (detail.faceOverlay) drawFace();
  }
  function openDetailFace(id) {
    openDetail(id, state.viewIds);
    if (detail) { detail.faceOverlay = true; syncOverlay(); drawFace(); }
  }
  /* v13: 상세 시트의 YuNet 얼굴 검출 카드 내용 갱신 */
  function renderFaceBox(photo, raw) {
    var box = dom.dFaceBox, body = dom.dFaceBoxBody;
    if (!box || !body) return;
    var ai = raw && raw.aiFace;
    if (!ai) { box.hidden = true; body.innerHTML = ''; return; }
    box.hidden = false;
    if (ai.fallback) {
      body.innerHTML = '<p class="face-line">YuNet 얼굴 검출을 쓸 수 없어 <b>기존 피부톤·얼굴 신뢰도 휴리스틱</b>으로 평가했습니다.<br><span class="mono face-dim">' + esc(ai.reason || '') + '</span></p>';
      return;
    }
    var top = ai.faces && ai.faces[0] ? Math.round(ai.faces[0].score * 100) : 0;
    var h = '';
    if (ai.count > 0) {
      h += '<p class="face-line"><b>얼굴 ' + ai.count + '명 검출 (YuNet)</b> · ' + esc(ai.sceneLabel || '') + '</p>';
      h += '<div class="face-stats">' +
        '<span class="face-stat"><em>최고 점수</em><b class="mono">' + top + '%</b></span>' +
        '<span class="face-stat"><em>얼굴 초점</em><b class="mono">' + ai.faceSharp + '점</b></span>' +
        '<span class="face-stat"><em>얼굴 여백</em><b class="mono">' + ai.spaceScore + '점</b></span>' +
        '<span class="face-stat"><em>처리 시간</em><b class="mono">' + ai.ms + 'ms</b></span>' +
        '</div>';
      h += '<p class="face-dim mono">' + ai.count + '명 · ' + ai.scene + ' · ' + esc(ai.model || 'yunet_2023mar.onnx') + ' · 잘림 ' + (ai.clipped || 0) + '명 · 여백 최소 ' + Math.round((ai.edgeMargin || 0) * 100) + '%</p>';
      var sc = photo && photo.scores && photo.scores.aiFace;
      if (sc) h += '<p class="face-dim mono">점수 반영: 초점 ' + (sc.deltaSharp > 0 ? '+' : '') + sc.deltaSharp + ' · 구도 ' + (sc.deltaComp > 0 ? '+' : '') + sc.deltaComp + ' · 종합 ' + (sc.deltaTotal > 0 ? '+' : '') + sc.deltaTotal + '</p>';
      h += '<button type="button" class="btn btn-sm face-toggle-btn" id="dFaceToggle2">' + (detail && detail.faceOverlay ? '박스 오버레이 끄기' : '박스 오버레이 보기') + '</button>';
    } else {
      h += '<p class="face-line">얼굴 0명 (YuNet · ' + ai.ms + 'ms) — 인물이 없거나 얼굴이 보이지 않는 컷이에요.</p>';
    }
    body.innerHTML = h;
  }

  function setOverlay(mode) {
    if (!detail) return;
    detail.overlay = mode;
    syncOverlay();
    if (mode === 'heat') drawHeat();
    else { try { dom.dHeat.width = 0; dom.dHeat.height = 0; } catch (e) {} }
  }

  function drawHeat() {
    if (!detail || detail.overlay !== 'heat') return;
    var d = getData(detail.id);
    var photo = d && d.photo;
    var cv = dom.dHeat;
    if (!photo || !photo.focus) return;
    var fw = dom.dFrame.clientWidth, fh = dom.dFrame.clientHeight;
    if (!fw || !fh) return;
    var f = photo.focus;
    var pc = PEAK_COLORS[detail.peakingColor] || PEAK_COLORS.R;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(fw * dpr);
    cv.height = Math.round(fh * dpr);
    var off = document.createElement('canvas');
    off.width = f.gw; off.height = f.gh;
    var octx = off.getContext('2d');
    var idata = octx.createImageData(f.gw, f.gh);
    var vals = f.values;
    for (var i = 0; i < vals.length; i++) {
      var v = vals[i] / 255;
      var p = i * 4;
      if (v < 0.10) { idata.data[p + 3] = 0; continue; }
      idata.data[p] = pc.r;
      idata.data[p + 1] = pc.g;
      idata.data[p + 2] = pc.b;
      idata.data[p + 3] = Math.round(30 + 215 * Math.min(1, v * 1.05));
    }
    octx.putImageData(idata, 0, 0);
    var ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(off, 0, 0, cv.width, cv.height);
    cv.dataset.drawn = '1';
    cv.dataset.color = detail.peakingColor;
  }

  /* Sample the displayed detail image at ~320px: Canon RGB histogram + zebra mask. */
  function sampleDetailPixels() {
    if (!dom.dImg.naturalWidth || !dom.dImg.naturalHeight) return null;
    var sw = 320, sh = Math.max(1, Math.round(sw * dom.dImg.naturalHeight / dom.dImg.naturalWidth));
    var c = document.createElement('canvas'); c.width = sw; c.height = sh;
    var ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(dom.dImg, 0, 0, sw, sh);
    var d = ctx.getImageData(0, 0, sw, sh).data;
    var hr = new Uint32Array(256), hg = new Uint32Array(256), hb = new Uint32Array(256), hy = new Uint32Array(256);
    var n = sw * sh, clipHi = 0, clipLo = 0, zebra = 0;
    var sr2 = 0, sg2 = 0, sb2 = 0, sy2 = 0;
    for (var i = 0, p = 0; i < n; i++, p += 4) {
      var r = d[p], g = d[p + 1], b = d[p + 2];
      var yv = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
      if (yv > 255) yv = 255;
      hr[r]++; hg[g]++; hb[b]++; hy[yv]++;
      sr2 += r; sg2 += g; sb2 += b; sy2 += yv;
      if (yv >= 248) { clipHi++; zebra++; }
      if (yv <= 7) clipLo++;
    }
    return { w: sw, h: sh, data: d, hr: hr, hg: hg, hb: hb, hy: hy, n: n, clipHi: clipHi / n, clipLo: clipLo / n, zebra: zebra / n,
      meanR: Math.round(sr2 / n), meanG: Math.round(sg2 / n), meanB: Math.round(sb2 / n), meanY: Math.round(sy2 / n) };
  }

  function drawZebra() {
    if (!detail || !dom.dZebra) return;
    var cv = dom.dZebra;
    var fw = dom.dFrame.clientWidth, fh = dom.dFrame.clientHeight;
    if (!fw || !fh) return;
    var sm = detail.sample;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(fw * dpr); cv.height = Math.round(fh * dpr);
    var ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, cv.width, cv.height);
    if (!sm || !detail.zebra) { cv.dataset.drawn = '0'; return; }
    var off = document.createElement('canvas'); off.width = sm.w; off.height = sm.h;
    var octx = off.getContext('2d');
    var idata = octx.createImageData(sm.w, sm.h);
    var d = sm.data;
    for (var y = 0; y < sm.h; y++) {
      for (var x = 0; x < sm.w; x++) {
        var i = y * sm.w + x, p = i * 4;
        var yv = Math.round(0.2126 * d[p] + 0.7152 * d[p + 1] + 0.0722 * d[p + 2]);
        if (yv >= 248 && ((x + y) % 7) < 4) {
          idata.data[p] = 255; idata.data[p + 1] = 60; idata.data[p + 2] = 60; idata.data[p + 3] = 215;
        }
      }
    }
    octx.putImageData(idata, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off, 0, 0, cv.width, cv.height);
    cv.dataset.drawn = '1';
  }

  /* Canon live-view style RGB + luminance histogram (black box, thin grid, clipping markers). */
  function drawCanonHist() {
    var canvas = dom.dCanonHist;
    if (!canvas) return;
    var sm = detail && detail.sample;
    var rect = canvas.getBoundingClientRect();
    var cssW = Math.max(220, Math.round(rect.width || 320));
    var cssH = 124;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = 'rgba(6,7,9,0.92)';
    ctx.fillRect(0, 0, cssW, cssH);
    ctx.fillStyle = 'rgba(255,255,255,0.045)';
    for (var gx = 0; gx < 8; gx++) for (var gy = 0; gy < 5; gy++) {
      ctx.fillRect(Math.round(gx * cssW / 4), Math.round(gy * cssH / 4), 2, 2);
    }
    // grid lines (Canon live view: thin dark lines at quarters)
    ctx.strokeStyle = 'rgba(190,196,206,0.16)';
    ctx.lineWidth = 1;
    for (var g = 1; g < 4; g++) {
      var x = Math.round(cssW * g / 4) + 0.5;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, cssH); ctx.stroke();
      var y = Math.round(cssH * g / 4) + 0.5;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(cssW, y); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.34)';
    ctx.strokeRect(0.5, 0.5, cssW - 1, cssH - 1);
    if (!sm) return;
    // luminance area (soft white)
    function drawArr(arr, fill, stroke) {
      ctx.beginPath();
      ctx.moveTo(0, cssH);
      for (var i = 0; i < 256; i++) {
        var v = Math.sqrt(arr[i] / sm.n) * 2.4;
        if (v > 1) v = 1;
        ctx.lineTo(i / 255 * cssW, cssH - v * (cssH - 10));
      }
      ctx.lineTo(cssW, cssH); ctx.closePath();
      ctx.fillStyle = fill; ctx.fill();
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.2; ctx.stroke(); }
    }
    drawArr(sm.hy, 'rgba(235,238,244,0.20)', 'rgba(235,238,244,0.72)');
    drawArr(sm.hr, 'rgba(255,72,72,0.26)', 'rgba(255,92,92,0.95)');
    drawArr(sm.hg, 'rgba(64,220,120,0.24)', 'rgba(86,235,140,0.95)');
    drawArr(sm.hb, 'rgba(80,150,255,0.26)', 'rgba(110,170,255,0.95)');
    // clipping markers: left (shadow) / right (highlight) triangles
    function marker(x, y, dir, color) {
      ctx.beginPath();
      ctx.moveTo(x, y); ctx.lineTo(x + dir * 9, y); ctx.lineTo(x, y + 9); ctx.closePath();
      ctx.fillStyle = color; ctx.fill();
    }
    var hiHot = sm.clipHi >= 0.005, loHot = sm.clipLo >= 0.005;
    marker(1, cssH - 1, 1, loHot ? '#4da3ff' : 'rgba(120,130,150,0.35)');
    marker(cssW - 1, cssH - 1, -1, hiHot ? '#ff4d4d' : 'rgba(120,130,150,0.35)');
    // top-right luminance numeric
    ctx.font = '10px "Inter", "Noto Sans KR", "Pretendard", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,110,110,0.95)'; ctx.fillText('R' + sm.meanR, 4, 11);
    ctx.fillStyle = 'rgba(110,225,150,0.95)'; ctx.fillText('G' + sm.meanG, 40, 11);
    ctx.fillStyle = 'rgba(120,170,255,0.95)'; ctx.fillText('B' + sm.meanB, 76, 11);
    ctx.fillStyle = 'rgba(230,234,242,0.82)'; ctx.fillText('Y' + sm.meanY, 112, 11);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,110,110,0.95)'; ctx.fillText('HI ' + (sm.clipHi * 100).toFixed(1) + '%', cssW - 4, 11);
    ctx.fillStyle = 'rgba(110,170,255,0.95)'; ctx.fillText('LO ' + (sm.clipLo * 100).toFixed(1) + '%', cssW - 4, 23);
    ctx.textAlign = 'left';
    canvas.dataset.drawn = '1';
  }

  function onDetailImageLoad() {
    if (!detail) return;
    var d = getData(detail.id);
    var photo = d && d.photo;
    if (!photo) return;
    // sample the preview image once it is shown (detail.url = preview blob)
    if (!detail.urlFor || detail.urlFor !== photo.id) {
      if (dom.dImg.src && detail.url && dom.dImg.src === detail.url) { /* full view */ }
      else return;
    }
    detail.sample = sampleDetailPixels();
    detail.sampleFor = photo.id;
    var clip = dom.dCanonClip;
    if (clip && detail.sample) {
      clip.textContent = '하이라이트 ' + (detail.sample.clipHi * 100).toFixed(1) + '% · 섀도우 ' + (detail.sample.clipLo * 100).toFixed(1) + '% · 지브라 영역 ' + (detail.sample.zebra * 100).toFixed(1) + '%';
    }
    drawCanonHist();
    drawZebra();
    if (detail.overlay === 'heat') drawHeat();
    if (detail.faceOverlay) drawFace();
    if (detail.clipOverlay) drawClip();
    renderCompButtonsState();
  }

  function renderCompButtonsState() {
    if (dom.dCompCropNote && detail) {
      var d = getData(detail.id);
      var c30 = d && d.photo && d.photo.raw && d.photo.raw.comp30;
      if (c30 && c30.crop) {
        var rot = (c30.crop.rotation && Math.abs(c30.crop.rotation) >= 0.8) ? (' · 회전 보정 ' + (c30.crop.rotation > 0 ? '시계 ' : '시계 반대 ') + Math.abs(c30.crop.rotation).toFixed(1) + '°') : '';
        dom.dCompCropNote.textContent = c30.crop.text + rot;
      }
    }
  }

  function renderExifTable(exif) {
    var box = dom.dExifTable;
    if (!box) return;
    if (!exif || !exif.found) {
      box.innerHTML = '<p class="exif-empty">이 사진에는 EXIF 촬영 정보가 없어요 (스크린샷·합성·편집본이거나 EXIF가 제거된 이미지).</p>';
      if (dom.dExifSummary) dom.dExifSummary.textContent = 'EXIF 없음';
      return;
    }
    var evTxt = '—';
    if (exif.hasExposureBias) {
      if (Math.abs(exif.exposureBias) >= 0.05) evTxt = (exif.exposureBias > 0 ? '+' : '') + exif.exposureBias.toFixed(1) + ' EV — ' + (exif.exposureBias > 0 ? '역광 보정' : '노출 억제') + ' 태그';
      else evTxt = '0.0 EV';
    }
    var rows = [
      ['카메라 바디', (X.bodyText && X.bodyText(exif)) || '—'],
      ['렌즈', (X.lensText && X.lensText(exif)) || '—'],
      ['초점거리', ((X.focalText && X.focalText(exif)) || '—') + (exif.focalLength35 ? ' · 35mm 환산 ' + exif.focalLength35 + 'mm' : '')],
      ['조리개', (X.apertureText && X.apertureText(exif)) || '—'],
      ['셔터스피드', (X.shutterText && X.shutterText(exif)) || '—'],
      ['ISO', exif.iso ? String(exif.iso) : '—'],
      ['노출보정', evTxt],
      ['측광·프로그램', [exif.meteringText, (exif.programText && exif.programText !== '미정의') ? exif.programText : ''].filter(Boolean).join(' · ') || '—'],
      ['노출 모드', exif.exposureModeText || '—'],
      ['화이트밸런스', exif.wbText || '—'],
      ['플래시', exif.flashText || '—'],
      ['색공간', exif.colorSpaceText || '—'],
      ['촬영일시', ((exif.dateTimeText || exif.dateTimeOriginal || exif.dateTime) || '—') + (exif.dateIso ? ' · ISO ' + exif.dateIso : '')],
      ['방향 태그', exif.orientation ? (exif.orientation + ' · ' + exif.orientationText) : '—'],
      ['해상도(EXIF)', exif.pixelX && exif.pixelY ? (exif.pixelX + '×' + exif.pixelY) : '—']
    ];
    if (exif.software) rows.push(['소프트웨어', exif.software]);
    if (exif.bodySerial) rows.push(['바디 시리얼', exif.bodySerial]);
    var html = rows.map(function (r) {
      return '<div class="exif-row2"><span class="ex-k">' + esc(r[0]) + '</span><span class="ex-v mono">' + esc(r[1]) + '</span></div>';
    }).join('');
    /* v9: GPS 좌표 · 지도 링크 · 촬영 환경 태그 */
    if (exif.gps) {
      var g = exif.gps;
      html += '<div class="exif-row2 exif-gps-row"><span class="ex-k">GPS 위치</span><span class="ex-v mono">' +
        esc(g.latText + ', ' + g.lonText) +
        '<span class="exif-sub">' + esc(g.decimalText) + (g.altText ? ' · 고도 ' + esc(g.altText) : '') + ' · ' + esc(g.latDms) + ' / ' + esc(g.lonDms) + '</span>' +
        '<span class="exif-sub"><a class="exif-map-link" href="' + esc(g.mapsUrl) + '" rel="noopener noreferrer" data-map="google">구글 지도에서 보기 ↗</a> · <a class="exif-map-link" href="' + esc(g.osmUrl) + '" rel="noopener noreferrer" data-map="osm">OSM</a> · <a class="exif-map-link" href="' + esc(g.naverUrl) + '" rel="noopener noreferrer" data-map="naver">네이버지도</a></span>' +
        '</span></div>';
    }
    var envL = (X && X.envTags) ? X.envTags(exif) : (exif.envTags || []);
    if (envL.length) {
      html += '<div class="exif-row2 exif-env-row"><span class="ex-k">촬영 환경</span><span class="ex-v"><span class="exif-env-tags">' +
        envL.map(function (t) { return '<span class="exif-env-tag">' + esc(t) + '</span>'; }).join('') + '</span></span></div>';
    }
    box.innerHTML = html;
    if (dom.dExifSummary) {
      var es = (X.envSummary && X.envSummary(exif)) || '';
      dom.dExifSummary.textContent = ((X.bodyText && X.bodyText(exif)) || 'EXIF') + (exif.lens ? ' · ' + exif.lens : '') + (es ? ' · ' + es : '');
    }
  }

  function renderComp30Detail(raw) {
    var c30 = raw && raw.comp30;
    var summaryBox = dom.dCompSummary;
    var listBox = dom.dCompList;
    var cropNote = dom.dCompCropNote;
    if (!listBox) return;
    if (!c30 || !c30.items) {
      if (summaryBox) summaryBox.innerHTML = '<p class="comp-empty">구도 30지표는 이 사진을 v5로 다시 분석하면 표시돼요 (v4에서 저장된 기록에는 없어요).</p>';
      listBox.innerHTML = '';
      if (cropNote) cropNote.textContent = '';
      if (dom.compSummary) dom.compSummary.textContent = '30지표 · 데이터 없음';
      if (dom.compCount) dom.compCount.textContent = '0개';
      if (dom.dCropToggle) { dom.dCropToggle.disabled = true; dom.dCropToggle.hidden = true; }
      return;
    }
    var st = c30.strengths || [], im = c30.improvements || [];
    function li(it, cls) {
      return '<li class="comp-top-item ' + cls + '"><span class="ct-label">' + esc(it.label) + '</span><span class="ct-score mono">' + it.score + '</span><span class="ct-note">' + esc(it.note) + '</span></li>';
    }
    var sh = '<div class="comp-tops">';
    sh += '<div class="comp-col"><h4 class="comp-h good">구도 강점 TOP 3</h4><ul>' + (st.length ? st.map(function (it) { return li(it, 'good'); }).join('') : '<li class="comp-top-item">—</li>') + '</ul></div>';
    sh += '<div class="comp-col"><h4 class="comp-h bad">개선할 구도 TOP 3</h4><ul>' + (im.length ? im.map(function (it) { return li(it, 'bad'); }).join('') : '<li class="comp-top-item good">개선할 구도 없음 — 모두 72점 이상</li>') + '</ul></div>';
    sh += '</div>';
    if (summaryBox) summaryBox.innerHTML = sh;
    if (cropNote) cropNote.textContent = c30.crop.text;
    if (dom.dCropToggle) { dom.dCropToggle.disabled = false; dom.dCropToggle.hidden = false; }
    var lh = '';
    c30.items.forEach(function (it, i) {
      var cls = subFillClass(it.score);
      lh += '<li class="sub comp-item">' +
        '<div class="sub-top"><span class="sub-label"><span class="ci-num mono">' + (i + 1) + '</span>' + esc(it.label) + '</span><span class="sub-val ' + cls + '">' + it.score + '</span></div>' +
        '<div class="sub-bar"><div class="sub-fill' + cls + '" style="width:' + Math.max(2, it.score) + '%"></div></div>' +
        '<p class="sub-raw mono">' + esc(it.raw) + '</p>' +
        '<p class="sub-note">' + esc(it.note) + '</p>' +
        '</li>';
    });
    listBox.innerHTML = lh;
    if (dom.compSummary) dom.compSummary.textContent = '30지표 · 구조 ' + c30.structure + ' · 균형 ' + c30.balance + ' · 정리 ' + c30.hygiene + ' · 공간 ' + c30.space;
    if (dom.compCount) dom.compCount.textContent = c30.items.length + '개';
  }

  function renderDetail() {
    if (!detail) return;
    var d = getData(detail.id);
    if (!d) { closeDetail(); return; }
    var photo = d.photo, rec = d.rec;
    var name, w, h, size, raw, hist, note, override, scores, diag;
    var genre, autoGenre, autoConf;
    if (photo) {
      name = photo.name; w = photo.w; h = photo.h; size = photo.size;
      raw = photo.raw; hist = photo.hist; note = photo.note; override = photo.override;
      genre = genreOfPhoto(photo); autoGenre = autoGenreOf(raw); autoConf = autoConfOf(raw);
      scores = photo.scores; diag = photo.diag;
    } else {
      name = rec.name; w = rec.w; h = rec.h; size = rec.size;
      raw = rec.raw; hist = rec.hist; note = ensureNote(rec); override = rec.override;
      genre = genreOfRecord(rec); autoGenre = (rec.genreAuto && GENRES[rec.genreAuto]) ? rec.genreAuto : autoGenreOf(raw); autoConf = typeof rec.genreConf === 'number' ? rec.genreConf : autoConfOf(raw);
      scores = scoreFor(raw, genre);
      diag = E.diagnose(raw, scores);
    }

    // image: 360px card thumb immediately, then the 1080×2340 / 2340×1080 preview from IndexedDB
    if (photo) {
      dom.dFrame.hidden = false;
      dom.dNoImg.hidden = true;
      var wantId = photo.id;
      if (detail.urlFor === wantId && detail.url) {
        dom.dImg.src = detail.url;
      } else {
        if (photo.thumb) dom.dImg.src = photo.thumb;
        else dom.dImg.removeAttribute('src');
        detail.urlFor = null;
        detail.sample = null; detail.sampleFor = null;
        detail.imgToken = (detail.imgToken || 0) + 1;
        var token = detail.imgToken;
        getPhotoBlob(photo).then(function (res) {
          if (!detail || detail.id !== wantId || detail.imgToken !== token) return;
          if (!res || !res.blob) return;
          if (detail.url) { try { URL.revokeObjectURL(detail.url); } catch (e) {} }
          detail.url = URL.createObjectURL(res.blob);
          detail.urlFor = wantId;
          detail.imgFull = !!res.full;
          dom.dImg.src = detail.url;
        });
      }
    } else {
      if (detail.url) { try { URL.revokeObjectURL(detail.url); } catch (e) {} }
      detail.url = null;
      detail.urlFor = null;
      dom.dImg.removeAttribute('src');
      dom.dFrame.hidden = true;
      dom.dNoImg.hidden = false;
    }

    dom.dTitle.textContent = name;
    dom.dDims.textContent = (w && h) ? (w + '×' + h + (size ? ' · ' + fmtBytes(size) : '')) : '';
    dom.dTotal.textContent = String(scores.total);
    dom.dGrade.textContent = scores.grade;
    dom.dBigScore.className = 'big-score grade-' + scores.grade;

    var gi = E.gradeInfo(scores.grade);
    var giTxt = gi.range + ' ' + gi.title + ' — ' + gi.desc;
    if (scores.appliedCap != null) giTxt += ' · 상한 ' + scores.appliedCap + '점 적용';
    dom.dGradeInfo.textContent = giTxt;

    var isSel;
    if (photo) {
      isSel = isSelected(photo);
      var sorted = state.photos.slice().sort(function (a, b) { return (b.scores.total - a.scores.total) || (a.order - b.order); });
      var rank = sorted.findIndex(function (x) { return x.id === photo.id; }) + 1;
      dom.dRank.textContent = state.photos.length + '장 중 ' + rank + '위 · ' + ruleLabel();
    } else {
      isSel = override === 'pick';
      dom.dRank.textContent = '저장된 기록 · 현재 설정으로 다시 계산한 점수';
    }
    var statusCls, statusTxt;
    if (override === 'pick') { statusCls = 'sel'; statusTxt = '수동 픽'; isSel = true; }
    else if (override === 'exclude') { statusCls = 'excl'; statusTxt = '제외됨'; isSel = false; }
    else if (isSel) { statusCls = 'sel'; statusTxt = '셀렉됨'; }
    else { statusCls = 'none'; statusTxt = '미선택'; }
    dom.dStatus.className = 'status-chip ' + statusCls;
    dom.dStatus.textContent = statusTxt;

    // folder badge
    var folderName = photo ? (photo.folder || '') : (rec.folder || '');
    if (folderName) { dom.dFolder.textContent = folderName; dom.dFolder.hidden = false; }
    else { dom.dFolder.textContent = ''; dom.dFolder.hidden = true; }

    // TOP-3 correction recipe (top of the sheet body)
    var recipe = (photo && photo.recipe) ? photo.recipe : (E.buildRecipe ? E.buildRecipe(raw, scores) : []);
    var rh = '';
    (recipe || []).forEach(function (r, ri) {
      rh += '<li class="recipe-item"><span class="recipe-num">' + (ri + 1) + '</span><div class="recipe-body">' +
        '<p class="recipe-title">' + esc(r.title) + '</p>' +
        '<p class="recipe-action">' + esc(r.action) + '</p>' +
        '<p class="recipe-why">' + esc(r.why) + '</p></div></li>';
    });
    dom.dRecipe.innerHTML = rh;

    // v5: EXIF full chip + rotation tag + EXIF table
    var exif = photo ? photo.exif : (rec.exif || (raw && raw.exif));
    dom.dExifChip.textContent = (X && X.fullChip) ? X.fullChip(exif) : ((X && X.chip) ? X.chip(exif) : ((exif && exif.found) ? 'EXIF 있음' : 'EXIF 없음'));
    if (exif && exif.found) {
      var exifTitle = [exif.make, exif.model, exif.lens].filter(Boolean).join(' · ');
      dom.dExifChip.title = exifTitle || '촬영 정보';
    } else dom.dExifChip.title = '';
    if (exif && exif.found && exif.orientation && exif.orientation !== 1) {
      dom.dRotChip.hidden = false;
      dom.dRotChip.textContent = (exif.orientationText || '회전') + (exif.rotationDeg ? ' ' + exif.rotationDeg + '°' : '');
    } else {
      dom.dRotChip.hidden = true;
      dom.dRotChip.textContent = '';
    }
    renderExifTable(exif);
    detail.overlay = detail.overlay || 'none';
    detail.hist = hist;
    syncOverlay();

    // genre box
    var autoTxt = '자동 분류: ' + genreLabel(autoGenre) + ' · 신뢰도 ' + autoConf + '%';
    if (autoGenre === 'street' && autoConf === 0) autoTxt = '자동 분류: 구버전 기록 (장르 미분석) — 수동으로 골라 주세요';
    dom.dGenreAuto.textContent = autoTxt;
    var gh = '';
    gh += '<button type="button" class="chip genre-chip' + (!(photo ? photo.genreManual : rec.genreManual) ? ' is-on' : '') + '" data-genre="" aria-pressed="' + (!(photo ? photo.genreManual : rec.genreManual) ? 'true' : 'false') + '">자동</button>';
    GENRE_ORDER.forEach(function (gid) {
      var on = genre === gid && !!(photo ? photo.genreManual : rec.genreManual);
      gh += '<button type="button" class="chip genre-chip' + (on ? ' is-on' : '') + '" data-genre="' + gid + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(genreLabel(gid)) + '</button>';
    });
    dom.dGenreChips.innerHTML = gh;
    var subtags = (raw && Array.isArray(raw.subtags)) ? raw.subtags : [];
    dom.dSubtags.innerHTML = subtags.map(function (t) { return '<span class="subtag">' + esc(t) + '</span>'; }).join('');
    renderFaceBox(photo, raw);
    if (dom.dFaceInfo) {
      var aiD = raw && raw.aiFace;
      if (detail.faceOverlay && aiD) { dom.dFaceInfo.hidden = false; dom.dFaceInfo.textContent = faceSummaryText(photo || { raw: raw }); }
      else dom.dFaceInfo.hidden = true;
    }
    var wArr = [];
    METRICS.forEach(function (m) { wArr.push(SHORT[m] + ' ' + Math.round((scores.weights[m] || 0) * 100)); });
    dom.dWeights.textContent = '적용 가중치(' + genreLabel(genre) + ') — ' + wArr.join(' · ') + (state.preset === 'auto' ? ' · 장르 자동' : ' · 사용자 프리셋');

    // burst group box + relative evaluation vs the group's best shot
    detail.burstGroup = null;
    detail.burstIds = null;
    if (photo && photo.burstGroup != null && state.burstGroups[photo.burstGroup]) {
      var grp = state.burstGroups[photo.burstGroup];
      detail.burstGroup = photo.burstGroup;
      detail.burstIds = grp.members.slice();
      dom.dBurstBox.hidden = false;
      var bestP = photoById(grp.bestId);
      var btxt = '연사 그룹 ' + (photo.burstGroup + 1) + ' · ' + photo.burstSize + '장 중 <b>' + photo.burstRankInGroup + '위</b>' +
        (photo.burstBest ? ' — <b>추천 1등</b>' : ' · 추천 1등: ' + esc(grp.bestName || ''));
      if (bestP && !photo.burstBest) {
        var dT = photo.scores.total - bestP.scores.total;
        var dS = photo.scores.sharp - bestP.scores.sharp;
        var dE = photo.scores.exposure - bestP.scores.exposure;
        btxt += '<br><span class="diff">베스트 대비 종합 ' + (dT > 0 ? '+' : '') + dT + ' · 초점 ' + (dS > 0 ? '+' : '') + dS + ' · 노출 ' + (dE > 0 ? '+' : '') + dE + '</span>';
      } else if (bestP) {
        btxt += '<br><span class="diff">그룹 안에서 종합점수·초점·노출 기준 가장 좋은 컷</span>';
      }
      dom.dBurstText.innerHTML = btxt;
      dom.dBurstCompare.textContent = '그룹 ' + photo.burstSize + '장 나란히 비교';
    } else {
      dom.dBurstBox.hidden = true;
    }

    // 5-colour palette
    var pal = (raw && Array.isArray(raw.palette)) ? raw.palette : [];
    if (pal.length) {
      dom.dPaletteSection.hidden = false;
      dom.dPalette.innerHTML = pal.map(function (c) {
        var hex = E.rgbHex ? E.rgbHex(c) : '#000000';
        return '<div class="swatch" title="' + hex + ' · ' + (c.share || 0) + '%"><i style="background:' + hex + '"></i><span>' + hex + '</span></div>';
      }).join('');
    } else {
      dom.dPaletteSection.hidden = true;
      dom.dPalette.innerHTML = '';
    }

    // v5: composition 30 detail + crop suggestion
    renderComp30Detail(raw, photo);
    if (detail.sample && detail.sampleFor === detail.id) { drawCanonHist(); drawZebra(); }
    requestAnimationFrame(function () {
      if (!detail || detail.id !== d.id) return;
      if (detail.sample && detail.sampleFor === detail.id) { drawCanonHist(); drawZebra(); }
    });

    // metrics with sub-metrics
    var mh = '';
    METRICS.forEach(function (m) {
      var v = scores[m];
      var cls = v >= 82 ? '' : (v >= 60 ? ' mid' : ' low');
      var wtxt = Math.round((scores.weights[m] || 0) * 100) + '%';
      var sub = scores.subs && scores.subs[m] ? scores.subs[m].items : [];
      mh += '<div class="metric-block">' +
        '<div class="metric">' +
        '<span class="m-name">' + LABELS[m] + '</span>' +
        '<div class="m-bar"><div class="m-fill' + cls + '" style="width:' + Math.max(2, v) + '%"></div></div>' +
        '<span class="m-val">' + v + '</span>' +
        '<span class="m-detail">가중치 ' + wtxt + ' · 세부 ' + sub.length + '항목</span>' +
        '</div>';
      if (sub.length) {
        mh += '<ul class="subs">';
        sub.forEach(function (it) {
          var icls = subFillClass(it.score);
          mh += '<li class="sub">' +
            '<div class="sub-top"><span class="sub-label">' + esc(it.label) + '</span><span class="sub-val ' + icls + '">' + it.score + '</span></div>' +
            '<div class="sub-bar"><div class="sub-fill' + icls + '" style="width:' + Math.max(2, it.score) + '%"></div></div>' +
            '<p class="sub-raw mono">' + esc(it.raw) + '</p>' +
            '<p class="sub-note">' + esc(it.note) + '</p>' +
            '</li>';
        });
        mh += '</ul>';
      }
      mh += '</div>';
    });
    dom.dMetrics.innerHTML = mh;
    var subTotal = 0;
    METRICS.forEach(function (m) { if (scores.subs && scores.subs[m]) subTotal += scores.subs[m].items.length; });
    if (dom.metricsSummary) dom.metricsSummary.textContent = subTotal + '개 항목 · 5개 큰 항목';

    // diagnosis
    var dh = '';
    (diag.warnings || []).forEach(function (x) { dh += '<li class="diag-item warn"><span class="dot"></span><span>' + esc(x.text) + '</span></li>'; });
    (diag.strengths || []).forEach(function (x) { dh += '<li class="diag-item good"><span class="dot"></span><span>' + esc(x.text) + '</span></li>'; });
    (diag.infos || []).forEach(function (x) { dh += '<li class="diag-item info"><span class="dot"></span><span>' + esc(x.text) + '</span></li>'; });
    dom.dDiag.innerHTML = dh;
    if (dom.diagSummary) dom.diagSummary.textContent = '보완 ' + (diag.warnings || []).length + ' · 강점 ' + (diag.strengths || []).length + ' · 참고 ' + (diag.infos || []).length;

    // tags
    var th = '';
    TAGS.forEach(function (t) {
      var on = note.tags.indexOf(t) !== -1;
      th += '<button type="button" class="chip tag' + (on ? ' is-on' : '') + '" data-tag="' + esc(t) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(t) + '</button>';
    });
    dom.dTags.innerHTML = th;

    // note
    if (noteTimer) { clearTimeout(noteTimer); noteTimer = null; }
    dom.dNote.value = note.text || '';
    dom.dSaved.textContent = '';

    // v9: 전문가 코멘트 (강점 1~2줄 + 보완 TOP 3 구체 수치)
    var expert = (scores && scores.expert) || (E.expertComment ? E.expertComment(raw, scores) : null);
    if (dom.dExpertWhy) dom.dExpertWhy.textContent = expert && expert.why ? expert.why : '';
    if (dom.dExpertGood) dom.dExpertGood.innerHTML = (expert && expert.strengths && expert.strengths.length)
      ? expert.strengths.map(function (sline) { return '<li>' + esc(sline) + '</li>'; }).join('')
      : '<li>강점 지표를 계산하지 못했어요</li>';
    if (dom.dExpertFixes) dom.dExpertFixes.innerHTML = (expert && expert.fixes && expert.fixes.length)
      ? expert.fixes.map(function (fline) { return '<li>' + esc(fline) + '</li>'; }).join('') : '';

    // v9: 내 앨범 칩 (담기/빼기 토글 + 새 앨범)
    var pAlb = photo ? (photo.albums || []) : (rec && rec.albums ? rec.albums : []);
    if (dom.dAlbumCount) dom.dAlbumCount.textContent = pAlb.length ? (pAlb.length + '개 앨범에 담김') : '아직 담긴 앨범 없음';
    if (dom.dAlbums) {
      var ah = '';
      state.albums.forEach(function (a) {
        var on = pAlb.indexOf(a.id) !== -1;
        ah += '<button type="button" class="chip album-chip' + (on ? ' is-on' : '') + '" data-dalbum="' + esc(a.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(a.name) + ' <span class="cnt">' + albumPhotos(a.id).length + '</span></button>';
      });
      ah += '<button type="button" class="chip album-new-chip" data-dalbum-new="1"><svg class="glyph" aria-hidden="true" style="width:14px;height:14px;vertical-align:-2px"><use href="#glyph-plus"></use></svg> 새 앨범</button>';
      dom.dAlbums.innerHTML = ah;
    }

    // footer
    dom.dPick.classList.toggle('is-on', override === 'pick');
    dom.dExcl.classList.toggle('is-on-x', override === 'exclude');
    dom.dPickLbl.textContent = override === 'pick' ? '픽 해제' : '픽';
    dom.dExclLbl.textContent = override === 'exclude' ? '제외 해제' : '제외';
    dom.dPick.setAttribute('aria-pressed', override === 'pick' ? 'true' : 'false');
    dom.dExcl.setAttribute('aria-pressed', override === 'exclude' ? 'true' : 'false');

    dom.dPrev.disabled = detail.idx <= 0;
    dom.dNext.disabled = detail.idx >= detail.list.length - 1;

    requestAnimationFrame(function () {
      if (!detail || detail.id !== d.id) return;
      if (dom.histBox && dom.histBox.open) drawHistogram(dom.dHist, hist, genre);
      if (detail.overlay === 'heat') drawHeat();
    });
  }

  /* ---------------------------------------------------------------- */
  /* records view                                                      */
  /* ---------------------------------------------------------------- */

  function renderRecords() {
    if (SYNC.cloud && !state.legacyLoaded) {
      state.legacyLoaded = true;
      try { state.cloudRecords = cloudReadAll(true); } catch (eL) { }
    }
    var recs = state.photos.slice().sort(function (a, b) { return (b.savedAt || 0) - (a.savedAt || 0); });
    updateRecCount();
    dom.recEmpty.hidden = recs.length > 0;
    var sum = 0, pickN = 0;
    recs.forEach(function (r) {
      sum += r.scores ? r.scores.total : 0;
      if (r.override === 'pick') pickN++;
    });
    var ts = thumbStatsNow();
    dom.recSummary.textContent = recs.length
      ? ('이 기기에 저장된 기록 ' + recs.length + '장 · 평균 ' + Math.round(sum / recs.length) + '점 · 수동 픽 ' + pickN + '장 — IndexedDB에 360px 카드 썸네일(평균 ' + Math.max(1, Math.round(ts.avg / 1024)) + 'KB)과 화면용 미리보기(최대 1080×2340 / 2340×1080)가, 서버 DB에 점수·메모·픽·태그가 사진별로 저장돼요.')
      : '이 기기에 아직 저장된 기록이 없어요. 사진을 분석하면 점수·선택·메모가 기기(IndexedDB)와 서버 DB에 남습니다.';
    renderCloudRecords();

    dom.recordList.innerHTML = '';
    state.recordIds = recs.map(function (r) { return r.id; });
    recs.forEach(function (rec) {
      var g = genreOfPhoto(rec);
      var sc = rec.scores || scoreFor(rec.raw, g);
      var note = rec.note || { tags: [], text: '' };
      var bits = [genreLabel(g)];
      if (rec.folder) bits.push(shortFolder(rec.folder));
      if (rec.override === 'pick') bits.push('수동 픽');
      else if (rec.override === 'exclude') bits.push('제외');
      if (note.tags.length) bits.push('태그 ' + note.tags.length);
      if (note.text && note.text.trim()) bits.push('메모');
      if (rec.exif && rec.exif.found) {
        bits.push((X.chip ? X.chip(rec.exif) : 'EXIF'));
        var esR = (X.envSummary && X.envSummary(rec.exif)) || '';
        if (esR) bits.push(esR);
        if (rec.exif.gps) bits.push('GPS ' + rec.exif.gps.latText + ', ' + rec.exif.gps.lonText);
      }
      if (rec.takenMs) bits.push('촬영 ' + fmtDayTime(rec.takenMs) + (rec.takenSrc === 'mtime' ? ' (파일 수정일)' : rec.takenSrc === 'imported' ? ' (가져온 시각)' : ' (EXIF)'));
      if (rec.albums && rec.albums.length) { var aNames = rec.albums.map(function (aid) { var a = albumById(aid); return a ? a.name : ''; }).filter(Boolean); if (aNames.length) bits.push('앨범 ' + aNames.join(', ')); }
      var row = document.createElement('div');
      row.className = 'rec';
      row.tabIndex = 0;
      row.dataset.id = rec.id;
      row.setAttribute('role', 'button');
      row.innerHTML =
        '<div class="rec-score grade-' + sc.grade + '"><span class="sn">' + sc.total + '</span><span class="gr">' + sc.grade + '</span></div>' +
        '<div class="rec-main"><p class="rec-name">' + esc(rec.name) + '</p>' +
        '<p class="rec-sub">' + esc(fmtDate(rec.savedAt || 0)) + (bits.length ? ' · ' + esc(bits.join(' · ')) : '') + '</p></div>' +
        '<button type="button" class="rec-del" data-del="' + esc(rec.id) + '">삭제</button>';
      dom.recordList.appendChild(row);
    });
  }

  /* ---------------------------------------------------------------- */
  /* export                                                            */
  /* ---------------------------------------------------------------- */

  function csvCell(v) {
    var s = v == null ? '' : String(v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function gradeLine(g) {
    var gi = E.gradeInfo(g);
    return g + ' ' + gi.range + ' ' + gi.title + ' — ' + gi.desc;
  }

  function buildCsv(list, onlySelected) {
    var rows = [['파일명', '폴더', '셀렉', '픽/제외', '장면', '자동분류', '신뢰도%', '종합점수', '등급', '등급기준', '초점', '노출', '구도', '색감', '색온도', '감성·무드', 'EXIF 촬영정보', '촬영일시(EXIF)', 'GPS', '촬영환경', '내 앨범', '보완필요', '자동보완점', '서브태그', '연사그룹', '추천1등', '보정레시피', '태그', '내메모']];
    list.forEach(function (p) {
      var sel = isSelected(p);
      if (onlySelected && !sel) return;
      var sc = p.scores;
      var g = genreOfPhoto(p);
      var warn = (p.diag.warnings || []).map(function (w) { return w.text; }).join(' / ');
      var rec = (p.recipe || []).map(function (r, i) { return (i + 1) + '. ' + r.title + ': ' + r.action; }).join(' / ');
      var exP = p.exif || (p.raw && p.raw.exif) || null;
      var gpsTxt = (exP && exP.gps) ? (exP.gps.decimalText + ' | ' + exP.gps.mapsUrl) : '';
      var envTxt = (exP && exP.envTags) ? exP.envTags.join(' / ') : '';
      var albTxt = (p.albums || []).map(function (aid) { var a = albumById(aid); return a ? a.name : ''; }).filter(Boolean).join(', ');
      rows.push([
        p.name, p.folder || '', sel ? 'Y' : 'N', p.override === 'pick' ? '픽' : (p.override === 'exclude' ? '제외' : ''),
        genreLabel(g) + (p.genreManual ? ' (수동)' : ''),
        genreLabel(autoGenreOf(p.raw)), autoConfOf(p.raw),
        sc.total, sc.grade, gradeLine(sc.grade),
        sc.sharp, sc.exposure, sc.composition, sc.color, sc.wb, sc.mood != null ? sc.mood : '',
        (X && X.fullChip) ? X.fullChip(exP) : '',
        (exP && (exP.dateTimeText || exP.dateIso)) || (p.takenMs ? (fmtDayTime(p.takenMs) + (p.takenSrc === 'exif' ? ' (EXIF)' : p.takenSrc === 'mtime' ? ' (파일 수정일)' : ' (가져온 시각)')) : ''),
        gpsTxt, envTxt, albTxt,
        E.needsWork(sc) ? 'Y' : 'N', warn,
        ((p.raw && p.raw.subtags) || []).join(' '),
        p.burstGroup != null ? ('그룹 ' + (p.burstGroup + 1) + ' (' + p.burstSize + '장 중 ' + p.burstRankInGroup + '위)') : '',
        p.burstGroup != null ? (p.burstBest ? 'Y' : 'N') : '',
        rec,
        (p.note.tags || []).join(' '), (p.note.text || '').replace(/\s*\n\s*/g, ' ')
      ]);
    });
    return '\uFEFF' + rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n');
  }

  function buildTxt(list) {
    var selN = list.filter(isSelected).length;
    var lines = [];
    lines.push('Photoselector · 보완점 요약');
    lines.push(fmtDate(Date.now()) + ' · 전체 ' + list.length + '장 · 셀렉 ' + selN + '장 · 규칙 ' + ruleLabel());
    lines.push('');
    lines.push('━━ 등급 기준 (프로 작가 기준) ━━');
    E.GRADE_ORDER.forEach(function (g) { lines.push('  ' + gradeLine(g)); });
    lines.push('');
    var groups = [
      { name: '셀렉', items: list.filter(function (p) { return isSelected(p); }) },
      { name: '제외', items: list.filter(function (p) { return !isSelected(p) && p.override === 'exclude'; }) },
      { name: '후보', items: list.filter(function (p) { return !isSelected(p) && p.override !== 'exclude'; }) }
    ];
    groups.forEach(function (g) {
      if (!g.items.length) return;
      lines.push('━━ ' + g.name + ' ' + g.items.length + '장 ━━');
      g.items.forEach(function (p) {
        var gid = genreOfPhoto(p);
        lines.push('[' + p.scores.total + '점 ' + p.scores.grade + '] ' + p.name + ' — ' + genreLabel(gid) + (p.genreManual ? ' (수동)' : '') + ' · 자동 ' + genreLabel(autoGenreOf(p.raw)) + ' ' + autoConfOf(p.raw) + '%');
        if (p.folder) lines.push('  폴더: ' + p.folder);
        if (p.raw && p.raw.subtags && p.raw.subtags.length) lines.push('  자동 서브태그: ' + p.raw.subtags.join(', '));
        if (p.burstGroup != null) lines.push('  연사 그룹: ' + (p.burstGroup + 1) + '번 · ' + p.burstSize + '장 중 ' + p.burstRankInGroup + '위' + (p.burstBest ? ' (추천 1등)' : ''));
        lines.push('  등급기준: ' + gradeLine(p.scores.grade));
        lines.push('  세부점수: 초점 ' + p.scores.sharp + ' · 노출 ' + p.scores.exposure + ' · 구도 ' + p.scores.composition + ' · 색감 ' + p.scores.color + ' · 색온도 ' + p.scores.wb + ' · 감성 ' + (p.scores.mood != null ? p.scores.mood : '—'));
        var ex1 = p.exif || (p.raw && p.raw.exif);
        if (ex1 && ex1.found && X && X.fullChip) lines.push('  EXIF: ' + X.fullChip(ex1));
        if (ex1 && ex1.found) {
          if (ex1.dateTimeText || ex1.dateIso) lines.push('  촬영 일시: ' + (ex1.dateTimeText || ex1.dateIso) + (ex1.dateIso ? ' (' + ex1.dateIso + ')' : ''));
          if (ex1.gps) lines.push('  GPS: ' + ex1.gps.decimalText + ' (' + ex1.gps.latText + ', ' + ex1.gps.lonText + ') · ' + ex1.gps.mapsUrl);
          if (ex1.envTags && ex1.envTags.length) lines.push('  촬영 환경: ' + ex1.envTags.join(' · '));
        }
        if (p.albums && p.albums.length) { var pabN = p.albums.map(function (aid) { var a = albumById(aid); return a ? a.name : ''; }).filter(Boolean); if (pabN.length) lines.push('  내 앨범: ' + pabN.join(', ')); }
        var c30 = p.raw && p.raw.comp30;
        if (c30 && c30.items) {
          lines.push('  구도 30지표 — 강점: ' + (c30.strengths || []).map(function (it) { return it.label + ' ' + it.score; }).join(', ') + ' / 개선: ' + ((c30.improvements && c30.improvements.length) ? c30.improvements.map(function (it) { return it.label + ' ' + it.score; }).join(', ') : '없음'));
          if (c30.crop && c30.crop.text) lines.push('  크롭 제안: ' + c30.crop.text);
        }
        if (p.raw && p.raw.style && p.raw.style.tags && p.raw.style.tags.length) lines.push('  스타일: ' + p.raw.style.tags.join(' · '));
        if (p.recipe && p.recipe.length) {
          lines.push('  보정 레시피 TOP 3:');
          p.recipe.forEach(function (r, i) { lines.push('   ' + (i + 1) + '. ' + r.title + ': ' + r.action + ' — ' + r.why); });
        }
        if (p.note.tags && p.note.tags.length) lines.push('  내 태그: ' + p.note.tags.join(', '));
        if (p.note.text && p.note.text.trim()) lines.push('  내 메모: ' + p.note.text.trim().replace(/\n/g, '\n            '));
        var wn = p.diag.warnings || [];
        if (wn.length) {
          lines.push('  자동 보완점:');
          wn.forEach(function (w) { lines.push('   · ' + w.text); });
        } else {
          lines.push('  자동 보완점 없음');
        }
        lines.push('');
      });
    });
    return lines.join('\n');
  }

  function downloadText(filename, text, mime) {
    try {
      var blob = new Blob([text], { type: mime + ';charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} a.remove(); }, 5000);
    } catch (e) {
      toast('내보내기를 시작하지 못했어요');
    }
  }

  /* v5: JSON 백업 */
  function buildJson(list) {
    var data = {
      app: 'Photoselector', version: 9, exportedAt: new Date().toISOString(),
      rule: { mode: state.rule.mode, value: state.rule.value, label: ruleLabel() },
      preset: state.preset, weights: state.weights,
      count: list.length,
      photos: list.map(function (p) {
        var sc = p.scores, g = genreOfPhoto(p);
        return {
          name: p.name, folder: p.folder || '', size: p.size || 0, width: p.w, height: p.h,
          selected: isSelected(p), override: p.override || null,
          genre: g, genreManual: p.genreManual || null, genreAuto: autoGenreOf(p.raw), genreConf: autoConfOf(p.raw),
          total: sc.total, grade: sc.grade,
          scores: { sharp: sc.sharp, exposure: sc.exposure, composition: sc.composition, color: sc.color, wb: sc.wb, mood: sc.mood != null ? sc.mood : null },
          exif: p.exif || (p.raw && p.raw.exif) || null,
          takenMs: p.takenMs || 0, takenSrc: p.takenSrc || '', taken: p.taken || '',
          gps: (p.exif && p.exif.gps) || ((p.raw && p.raw.exif && p.raw.exif.gps) || null),
          envTags: (p.exif && p.exif.envTags) || ((p.raw && p.raw.exif && p.raw.exif.envTags) || []),
          albums: (p.albums || []).map(function (aid) { var a = albumById(aid); return a ? { id: a.id, name: a.name } : null; }).filter(Boolean),
          expert: (sc.expert || null),
          style: (p.raw && p.raw.style) || null,
          comp30: (p.raw && p.raw.comp30) ? {
            structure: p.raw.comp30.structure, balance: p.raw.comp30.balance, hygiene: p.raw.comp30.hygiene, space: p.raw.comp30.space,
            crop: p.raw.comp30.crop ? { text: p.raw.comp30.crop.text, box: p.raw.comp30.crop.box, rotation: p.raw.comp30.crop.rotation } : null,
            items: p.raw.comp30.items.map(function (it) { return { key: it.key, label: it.label, score: it.score, raw: it.raw }; })
          } : null,
          subtags: (p.raw && p.raw.subtags) || [],
          palette: (p.raw && p.raw.palette) || [],
          burst: p.burstGroup != null ? { group: p.burstGroup + 1, size: p.burstSize, rank: p.burstRankInGroup, best: !!p.burstBest } : null,
          recipe: p.recipe || [],
          warnings: ((p.diag && p.diag.warnings) || []).map(function (w) { return w.text; }),
          note: { tags: (p.note && p.note.tags) || [], text: (p.note && p.note.text) || '' }
        };
      })
    };
    return JSON.stringify(data, null, 2);
  }

  function openCopySheet() {
    toast('요약 복사 버튼은 v4에서 ‘보완점 TXT’로 합쳤어요');
  }
  function closeCopySheet() {}

  /* ---------------------------------------------------------------- */
  /* burst compare sheet                                               */
  /* ---------------------------------------------------------------- */

  function openBurstSheet(onlyGroup) {
    if (!state.burstGroups.length) { toast('연사로 묶인 유사 사진이 없어요'); return; }
    burstView = { only: (typeof onlyGroup === 'number' ? onlyGroup : null) };
    dom.burstBackdrop.hidden = false;
    document.body.classList.add('sheet-open');
    renderBurstSheet();
    dom.burstBody.scrollTop = 0;
  }

  function closeBurstSheet() {
    if (dom.burstBackdrop.hidden) return;
    dom.burstBackdrop.hidden = true;
    burstView = null;
    if (!detail && (!dom.addBackdrop || dom.addBackdrop.hidden) && (!dom.filterBackdrop || dom.filterBackdrop.hidden)) document.body.classList.remove('sheet-open');
  }

  function renderBurstSheet() {
    if (!dom.burstBackdrop || dom.burstBackdrop.hidden) return;
    var groups = state.burstGroups || [];
    var list = groups.map(function (g, i) { return { g: g, i: i }; });
    if (burstView && burstView.only != null) list = list.filter(function (x) { return x.i === burstView.only; });
    var totalPhotos = 0;
    list.forEach(function (x) { totalPhotos += x.g.size; });
    dom.burstSub.textContent = '비슷한 컷을 64비트 dHash + 색상 히스토그램으로 자동으로 묶었어요 — 그룹 ' + list.length + '개 · ' + totalPhotos + '장. 카드를 누르면 그 그룹 안에서 상세 비교·픽을 할 수 있어요.';
    var h = '';
    list.forEach(function (x) {
      var g = x.g;
      var best = photoById(g.bestId);
      h += '<section class="bgroup">' +
        '<div class="bgroup-head"><h3 class="bgroup-title">연사 그룹 ' + (x.i + 1) + ' · ' + g.size + '장</h3>' +
        '<span class="bgroup-best">추천 1등: ' + esc(g.bestName || '') + '</span></div>' +
        '<div class="bcards">';
      g.members.forEach(function (id) {
        var p = photoById(id);
        if (!p) return;
        var dT = best ? p.scores.total - best.scores.total : 0;
        var dS = best ? p.scores.sharp - best.scores.sharp : 0;
        var dE = best ? p.scores.exposure - best.scores.exposure : 0;
        var delta = p.burstBest ? '그룹 베스트' :
          ('종합 ' + (dT > 0 ? '+' : '') + dT + ' · 초점 ' + (dS > 0 ? '+' : '') + dS + ' · 노출 ' + (dE > 0 ? '+' : '') + dE);
        h += '<div class="bcard' + (p.burstBest ? ' is-best' : '') + '" role="button" tabindex="0" data-id="' + esc(p.id) + '" data-group="' + x.i + '" aria-label="' + esc(p.name + ' · ' + p.scores.total + '점 ' + p.scores.grade + (p.burstBest ? ' · 추천 1등' : '')) + '">' +
          '<div class="bthumb"><img src="' + p.thumb + '" alt="" loading="lazy" decoding="async" draggable="false">' +
          '<span class="bscore">' + p.scores.total + ' ' + p.scores.grade + '</span>' +
          (p.burstBest ? '<span class="bbest">추천 1등</span>' : '') + '</div>' +
          '<div class="bbody"><p class="bname">' + esc(p.name) + '</p>' +
          '<p class="bdelta">' + delta + '</p>' +
          '<p class="bmeta">초점 ' + p.scores.sharp + ' · 노출 ' + p.scores.exposure + ' · 구도 ' + p.scores.composition + ' · 색감 ' + p.scores.color + '</p></div></div>';
      });
      h += '</div></section>';
    });
    dom.burstGroups.innerHTML = h;
  }

  function openBurstDetail(id) {
    var p = photoById(id);
    if (!p) return;
    var ids = (p.burstGroup != null && state.burstGroups[p.burstGroup]) ? state.burstGroups[p.burstGroup].members.slice() : [id];
    closeBurstSheet();
    openDetail(id, ids);
  }

  /* ---------------------------------------------------------------- */
  /* static UI (chips, sliders, selects)                               */
  /* ---------------------------------------------------------------- */

  function renderPresetState() {
    Array.prototype.forEach.call(dom.presetChips.children, function (b) {
      var on = b.dataset.preset === state.preset;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function renderSliders() {
    Array.prototype.forEach.call(dom.weightSliders.querySelectorAll('input[type="range"]'), function (inp) {
      var m = inp.dataset.metric;
      inp.value = Math.min(60, Math.max(0, Math.round(state.weights[m] || 0)));
    });
    renderSliderValues();
  }

  function renderSliderValues() {
    if (state.preset === 'auto') {
      dom.weightSummary.textContent = '장르별 자동 가중치 사용 중';
      var spans = dom.weightSliders.querySelectorAll('[data-val]');
      Array.prototype.forEach.call(spans, function (sp) { sp.textContent = '자동'; });
      return;
    }
    var w = E.normalizeWeights(state.weights);
    var parts = [];
    METRICS.forEach(function (m) {
      var pv = Math.round(w[m] * 100);
      var span = dom.weightSliders.querySelector('[data-val="' + m + '"]');
      if (span) span.textContent = pv + '%';
      parts.push(SHORT[m] + ' ' + pv);
    });
    dom.weightSummary.textContent = parts.join(' · ');
  }

  function renderRuleUI() {
    Array.prototype.forEach.call(dom.ruleChips.children, function (b) {
      var on = b.dataset.rule === state.rule.mode;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var mode = RULE_MODES.find(function (m) { return m.id === state.rule.mode; });
    dom.ruleValueWrap.hidden = state.rule.mode === 'manual';
    dom.ruleQuick.hidden = state.rule.mode !== 'threshold';
    if (mode && state.rule.mode !== 'manual') {
      dom.ruleValue.value = state.rule.value;
      dom.ruleValue.min = String(mode.min);
      dom.ruleValue.max = String(mode.max);
      dom.ruleUnit.textContent = mode.unit;
    }
    Array.prototype.forEach.call(dom.ruleQuick.children, function (b) {
      var on = state.rule.mode === 'threshold' && Number(b.dataset.quick) === state.rule.value;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (dom.ruleSlider) {
      var isThr = state.rule.mode === 'threshold';
      dom.ruleSlider.hidden = !isThr;
      if (isThr) {
        dom.ruleSlider.min = String(mode && mode.min != null ? mode.min : 60);
        dom.ruleSlider.max = String(mode && mode.max != null ? mode.max : 95);
        dom.ruleSlider.value = String(state.rule.value);
      }
    }
  }

  function renderFilterUI() {
    if (dom.segBar) {
      Array.prototype.forEach.call(dom.segBar.children, function (b) {
        var on = b.dataset.filter === state.filter;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
    }
    Array.prototype.forEach.call(dom.genreChips.children, function (b) {
      var on = b.dataset.genre === state.genreFilter;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function buildStaticUI() {
    // preset chips ('auto' first, then manual presets)
    Object.keys(E.PRESETS).forEach(function (k) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip';
      b.dataset.preset = k;
      b.textContent = E.PRESETS[k].name;
      b.addEventListener('click', function () { applyPreset(k); });
      dom.presetChips.appendChild(b);
    });

    // weight sliders
    METRICS.forEach(function (m) {
      var row = document.createElement('label');
      row.className = 'slider-row';
      var nm = document.createElement('span');
      nm.className = 'sl-name';
      nm.textContent = LABELS[m];
      var inp = document.createElement('input');
      inp.type = 'range';
      inp.min = '0'; inp.max = '60'; inp.step = '1';
      inp.dataset.metric = m;
      inp.value = Math.round(state.weights[m] || 0);
      inp.setAttribute('aria-label', LABELS[m] + ' 가중치');
      inp.addEventListener('input', function () { onSliderInput(m, inp.value); });
      var val = document.createElement('span');
      val.className = 'sl-val';
      val.dataset.val = m;
      row.appendChild(nm); row.appendChild(inp); row.appendChild(val);
      dom.weightSliders.appendChild(row);
    });

    // rule chips
    RULE_MODES.forEach(function (m) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip';
      b.dataset.rule = m.id;
      b.textContent = m.label;
      b.addEventListener('click', function () { setRuleMode(m.id); });
      dom.ruleChips.appendChild(b);
    });

    // quick threshold buttons 70+ / 80+ / 90+
    RULE_QUICK.forEach(function (v) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip quick-chip';
      b.dataset.quick = String(v);
      b.textContent = v + '+';
      b.setAttribute('aria-label', '셀렉 기준 ' + v + '점 이상');
      b.addEventListener('click', function () { setRuleThreshold(v); });
      dom.ruleQuick.appendChild(b);
    });

    // genre filter chips
    var allG = document.createElement('button');
    allG.type = 'button';
    allG.className = 'chip';
    allG.dataset.genre = 'all';
    allG.innerHTML = '모든 장면 <span class="cnt" id="gcount-all">0</span>';
    allG.addEventListener('click', function () { setGenreFilter('all'); });
    dom.genreChips.appendChild(allG);
    GENRE_ORDER.forEach(function (gid) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip';
      b.dataset.genre = gid;
      b.innerHTML = esc(genreLabel(gid)) + ' <span class="cnt" id="gcount-' + gid + '">0</span>';
      b.addEventListener('click', function () { setGenreFilter(gid); });
      dom.genreChips.appendChild(b);
    });

    // sort select
    SORTS.forEach(function (s) {
      var o = document.createElement('option');
      o.value = s.id;
      o.textContent = s.label;
      dom.sortSelect.appendChild(o);
    });

    // grade legend
    var lh = '';
    E.GRADE_ORDER.forEach(function (g) {
      var info = E.gradeInfo(g);
      lh += '<li class="grade-row grade-row-' + g + '">' +
        '<span class="grade-mark grade-' + g + '">' + g + '</span>' +
        '<span class="grade-range mono">' + info.range + '</span>' +
        '<span class="grade-title">' + esc(info.title) + '</span>' +
        '<span class="grade-desc">' + esc(info.desc) + '</span>' +
        '</li>';
    });
    dom.gradeLegend.innerHTML = lh;
    dom.gradeSummary.textContent = 'S 90+ · A 80+ · B 70+ · C 55+ · D <55';

    renderPresetState();
    renderSliders();
    renderRuleUI();
    renderFilterUI();
    dom.sortSelect.value = state.sort;
  }

  function applyPreset(id) {
    if (!E.PRESETS[id]) return;
    state.preset = id;
    state.weights = Object.assign({}, (E.PRESETS[id].weights || E.PRESETS.balanced.weights));
    lsSet('cfg:preset', id);
    lsSet('cfg:weights', state.weights);
    renderPresetState();
    renderSliders();
    recomputeAll();
    applyView();
    if (state.tab === 'records') renderRecords();
    if (detail) renderDetail();
    refreshInstaLocal();
  }

  function onSliderInput(metric, rawVal) {
    var v = Math.min(60, Math.max(0, Math.round(Number(rawVal) || 0)));
    state.weights[metric] = v;
    state.preset = 'custom';
    lsSet('cfg:preset', 'custom');
    lsSet('cfg:weights', state.weights);
    renderPresetState();
    renderSliderValues();
    recomputeAll();
    applyView();
    refreshInstaLocal();
  }

  function setRuleMode(id) {
    var mode = RULE_MODES.find(function (m) { return m.id === id; });
    if (!mode) return;
    state.rule = { mode: id, value: id === 'manual' ? 0 : mode.def };
    saveRule();
    renderRuleUI();
    applyView();
    if (detail) renderDetail();
  }

  function setRuleThreshold(v) {
    state.rule = { mode: 'threshold', value: v };
    saveRule();
    renderRuleUI();
    applyView();
    if (detail) renderDetail();
  }

  function setGenreFilter(gid) {
    state.genreFilter = gid;
    saveView();
    renderFilterUI();
    applyView();
  }

  /* ---------------------------------------------------------------- */
  /* tabs / workspace visibility                                       */
  /* ---------------------------------------------------------------- */

  function updateWorkspaceVisibility() {
    var has = state.photos.length > 0 || state.busy;
    dom.emptyState.hidden = has;
    dom.workspace.hidden = !has;
  }

  function switchTab(tab) {
    state.tab = tab;
    var isAnalyze = tab === 'analyze', isStudio = tab === 'studio', isRecords = tab === 'records', isInsta = tab === 'insta';
    var isReport = tab === 'report', isSettings = tab === 'settings';
    var isAnalysisGroup = isReport || isInsta || isRecords;   // v14: 분석 그룹(리포트·인스타·기록)
    function setTb(btn, on) {
      if (!btn) return;
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    setTb(dom.tabAnalyze, isAnalyze);
    setTb(dom.tabStudio, isStudio);
    setTb(dom.tabReport, isAnalysisGroup);
    setTb(dom.tabEditor, false);
    setTb(dom.tabSettings, isSettings);
    setTb(dom.tabInsta, isInsta);
    setTb(dom.tabRecords, isRecords);
    if (dom.lrSubnav) {
      dom.lrSubnav.hidden = !isAnalysisGroup;
      Array.prototype.forEach.call(dom.lrSubnav.querySelectorAll('[data-subtab]'), function (b) {
        var on = b.getAttribute('data-subtab') === tab;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
    if (dom.settingsBtn) {
      dom.settingsBtn.classList.toggle('is-on', isSettings);
      dom.settingsBtn.setAttribute('aria-pressed', isSettings ? 'true' : 'false');
    }
    dom.viewAnalyze.hidden = !isAnalyze;
    if (dom.viewStudio) dom.viewStudio.hidden = !isStudio;
    if (dom.viewInsta) dom.viewInsta.hidden = !isInsta;
    if (dom.viewReport) dom.viewReport.hidden = !isReport;
    if (dom.viewSettings) dom.viewSettings.hidden = !isSettings;
    dom.viewRecords.hidden = !isRecords;
    if (isRecords) { renderRecords(); if (window.PSInstaAnalysis && window.PSInstaAnalysis.onShow) { try { window.PSInstaAnalysis.onShow(); } catch (e0) {} } }
    else if (isAnalyze) applyView();
    else if (isReport) { if (window.PSReport && window.PSReport.onShow) { try { window.PSReport.onShow(); } catch (eR) {} } }
    else if (isSettings) { if (window.PSFirebase && window.PSFirebase.onShow) { try { window.PSFirebase.onShow(); } catch (eS) {} } }
    else if (isInsta) { if (INSTA && INSTA.onShow) { try { INSTA.onShow(); } catch (e) {} } if (window.PSInstaAnalysis && window.PSInstaAnalysis.onShow) { try { window.PSInstaAnalysis.onShow(); } catch (e1) {} } }
    else if (isStudio && window.PhotoStudio && window.PhotoStudio.onShow) {
      try { window.PhotoStudio.onShow(); } catch (e) {}
    }
    try { window.scrollTo(0, 0); } catch (e2) {}
  }

  /* ---------------------------------------------------------------- */
  /* events                                                            */
  /* ---------------------------------------------------------------- */

  function onPickFiles(fileList) {
    var arr = Array.prototype.slice.call(fileList || []);
    var imgs = arr.filter(isImageFile);
    if (!imgs.length) { toast('이미지 파일이 없어요'); return; }
    addItems(imgs.map(function (f) { return { file: f, folder: '' }; }));
  }

  function hasFiles(ev) {
    if (!ev.dataTransfer) return false;
    var types = ev.dataTransfer.types;
    if (!types) return false;
    for (var i = 0; i < types.length; i++) if (types[i] === 'Files') return true;
    return false;
  }

  /* v14: 편집 탭 — 현재 관심 사진(마지막으로 본 사진 → 셀렉 → 최고점)을 라이트룸 스타일 편집기로 연다 */
  function openEditorTab() {
    var id = (state.inspectId && getData(state.inspectId)) ? state.inspectId : null;
    if (!id) {
      var sel = state.photos.filter(isSelected);
      if (sel.length) id = sel[0].id;
    }
    if (!id && state.photos.length) {
      var top = state.photos.slice().sort(function (a, b) { return (b.scores.total - a.scores.total) || (a.order - b.order); })[0];
      id = top.id;
    }
    if (!id) { toast('먼저 사진을 추가해 주세요'); switchTab('analyze'); return false; }
    switchTab('analyze');
    openDetail(id, state.viewIds && state.viewIds.length ? state.viewIds : [id]);
    if (dom.tabEditor) { dom.tabEditor.classList.add('is-on'); dom.tabEditor.setAttribute('aria-selected', 'true'); }
    if (dom.tabAnalyze) { dom.tabAnalyze.classList.remove('is-on'); dom.tabAnalyze.setAttribute('aria-selected', 'false'); }
    return true;
  }

  function bindEvents() {
    dom.tabAnalyze.addEventListener('click', function () { switchTab('analyze'); });
    if (dom.tabEditor) dom.tabEditor.addEventListener('click', function () { openEditorTab(); });
    if (dom.tabSettings) dom.tabSettings.addEventListener('click', function () { switchTab('settings'); });
    if (dom.lrSubnav) dom.lrSubnav.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-subtab]') : null;
      if (b) switchTab(b.getAttribute('data-subtab'));
    });
    if (dom.tabStudio) dom.tabStudio.addEventListener('click', function () { switchTab('studio'); });
    if (dom.tabReport) dom.tabReport.addEventListener('click', function () { switchTab('report'); });
    if (dom.tabInsta) dom.tabInsta.addEventListener('click', function () { switchTab('insta'); });
    dom.tabRecords.addEventListener('click', function () { switchTab('records'); });
    var v12Grid = document.getElementById('v12Hub');
    if (v12Grid) v12Grid.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-v12-tool]') : null;
      if (b) openStudioTool(b.getAttribute('data-v12-tool'));
    });
    if (dom.settingsBtn) dom.settingsBtn.addEventListener('click', function () { switchTab(state.tab === 'settings' ? 'analyze' : 'settings'); });

    function syncBodyLock() {
      var open = !!detail || (dom.addBackdrop && !dom.addBackdrop.hidden) || (dom.filterBackdrop && !dom.filterBackdrop.hidden) ||
        (dom.burstBackdrop && !dom.burstBackdrop.hidden);
      document.body.classList.toggle('sheet-open', open);
    }
    function openAddSheet() {
      dom.addBackdrop.hidden = false;
      syncBodyLock();
    }
    function closeAddSheet() {
      dom.addBackdrop.hidden = true;
      syncBodyLock();
    }
    function openFilterSheet() {
      dom.filterBackdrop.hidden = false;
      renderRuleUI();
      renderFilterUI();
      syncBodyLock();
    }
    function closeFilterSheet() {
      dom.filterBackdrop.hidden = true;
      syncBodyLock();
    }

    dom.folderBtn.addEventListener('click', function () { dom.folderInput.click(); });
    dom.zipBtn.addEventListener('click', function () { dom.zipInput.click(); });
    dom.dropzone.addEventListener('click', function () { dom.fileInput.click(); });
    dom.dropzone.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); dom.fileInput.click(); }
    });
    dom.addBtn.addEventListener('click', openAddSheet);
    dom.addClose.addEventListener('click', closeAddSheet);
    dom.addBackdrop.addEventListener('mousedown', function (ev) { if (ev.target === dom.addBackdrop) closeAddSheet(); });
    dom.addPickBtn.addEventListener('click', function () { closeAddSheet(); dom.fileInput.click(); });
    dom.addFolderBtn.addEventListener('click', function () { closeAddSheet(); dom.folderInput.click(); });
    dom.addZipBtn.addEventListener('click', function () { closeAddSheet(); dom.zipInput.click(); });
    dom.filterBtn.addEventListener('click', openFilterSheet);
    dom.filterClose.addEventListener('click', closeFilterSheet);
    dom.filterDone.addEventListener('click', closeFilterSheet);
    dom.filterBackdrop.addEventListener('mousedown', function (ev) { if (ev.target === dom.filterBackdrop) closeFilterSheet(); });
    if (dom.segBar) {
      dom.segBar.addEventListener('click', function (ev) {
        var b = ev.target.closest ? ev.target.closest('[data-filter]') : null;
        if (!b) return;
        state.filter = b.dataset.filter;
        saveView();
        renderFilterUI();
        applyView();
      });
    }
    if (dom.ruleSlider) {
      dom.ruleSlider.addEventListener('input', function () {
        var v = Math.round(Number(dom.ruleSlider.value));
        if (!isFinite(v)) return;
        setRuleThreshold(v);
      });
    }
    dom.fileInput.addEventListener('change', function () {
      onPickFiles(dom.fileInput.files);
      dom.fileInput.value = '';
    });
    dom.folderInput.addEventListener('change', function () {
      handleFolderFiles(dom.folderInput.files);
      dom.folderInput.value = '';
    });
    dom.zipInput.addEventListener('change', function () {
      importZipFiles(dom.zipInput.files);
      dom.zipInput.value = '';
    });
    dom.progressPause.addEventListener('click', function () { togglePause(); });
    dom.progressCancel.addEventListener('click', function () { requestCancel(); });

    dom.folderChips.addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('button[data-folder]') : null;
      if (!btn) return;
      setFolderFilter(btn.dataset.folder || 'all');
    });
    function onAlbumClick(ev) {
      var opBtn = ev.target.closest ? ev.target.closest('[data-album-op]') : null;
      if (opBtn) { ev.stopPropagation(); handleAlbumOp(opBtn); return; }
      var btn = ev.target.closest ? ev.target.closest('[data-album]') : null;
      if (!btn) return;
      var key = btn.dataset.album;
      if (key === 'all') {
        state.albumFilter = 'all'; state.folderFilter = 'all'; folderSig = '';
        renderFolderChips(); applyView(); return;
      }
      if (key.indexOf('al:') === 0) {
        var aid = key.slice(3);
        state.albumFilter = (state.albumFilter === aid) ? 'all' : aid;
        state.folderFilter = 'all'; folderSig = '';
        renderFolderChips();
      } else {
        state.albumFilter = 'all';
        state.folderFilter = (state.folderFilter === key) ? 'all' : key; folderSig = '';
        renderFolderChips();
      }
      applyView();
    }
    if (dom.albumBar) dom.albumBar.addEventListener('click', onAlbumClick);
    if (dom.albumList) dom.albumList.addEventListener('click', onAlbumClick);

    /* v9: 커스텀 앨범 · 선택 모드 이벤트 */
    if (dom.lpNewAlbumBtn) dom.lpNewAlbumBtn.addEventListener('click', function () { openAlbumSheet('new', []); });
    if (dom.albumNewBtn) dom.albumNewBtn.addEventListener('click', function () { openAlbumSheet('new', []); });
    if (dom.albumSheetClose) dom.albumSheetClose.addEventListener('click', closeAlbumSheet);
    if (dom.albumSheetDone) dom.albumSheetDone.addEventListener('click', closeAlbumSheet);
    if (dom.albumBackdrop) dom.albumBackdrop.addEventListener('mousedown', function (ev) { if (ev.target === dom.albumBackdrop) closeAlbumSheet(); });
    if (dom.albumNewCreate) dom.albumNewCreate.addEventListener('click', submitAlbumSheet);
    if (dom.albumNewName) dom.albumNewName.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); submitAlbumSheet(); } });
    if (dom.albumSheetList) dom.albumSheetList.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-pick-album]') : null;
      if (!b) return;
      var mode = state.albumSheet.mode === 'move' ? 'move' : 'add';
      applyAlbumTargets(mode, b.dataset.pickAlbum);
      closeAlbumSheet();
    });
    if (dom.selectModeBtn) dom.selectModeBtn.addEventListener('click', function () {
      setSelectMode(!state.selectMode);
      if (state.selectMode) toast('선택 모드 — 사진을 눌러 고른 뒤 앨범에 담기·이동·빼기를 눌러요');
    });
    if (dom.selCancel) dom.selCancel.addEventListener('click', function () { setSelectMode(false); });
    if (dom.selAddAlbum) dom.selAddAlbum.addEventListener('click', function () {
      if (!state.selectedIds.size) { toast('사진을 먼저 골라 주세요'); return; }
      openAlbumSheet('add', Array.from(state.selectedIds), { fromSelection: true });
    });
    if (dom.selMoveAlbum) dom.selMoveAlbum.addEventListener('click', function () {
      if (!state.selectedIds.size) { toast('사진을 먼저 골라 주세요'); return; }
      openAlbumSheet('move', Array.from(state.selectedIds), { fromSelection: true });
    });
    if (dom.selRemoveAlbum) dom.selRemoveAlbum.addEventListener('click', function () {
      if (!state.selectedIds.size) { toast('사진을 먼저 골라 주세요'); return; }
      var n = removeSelectedFromAlbums();
      setSelectMode(false); applyView();
      toast(n ? (n + '장을 내 앨범에서 뺐어요') : '빼낼 앨범 연결이 없어요');
    });
    if (dom.dAlbums) dom.dAlbums.addEventListener('click', function (ev) {
      if (!detail) return;
      var d0 = getData(detail.id);
      if (!d0 || !d0.photo) { toast('저장된 기록에서는 앨범 편집을 할 수 없어요 — 사진을 다시 불러와 주세요'); return; }
      var newBtn = ev.target.closest ? ev.target.closest('[data-dalbum-new]') : null;
      if (newBtn) { openAlbumSheet('add', [d0.photo.id], {}); return; }
      var btn = ev.target.closest ? ev.target.closest('[data-dalbum]') : null;
      if (!btn) return;
      var aid = btn.dataset.dalbum;
      var a = albumById(aid); if (!a) return;
      var added = togglePhotoAlbum(d0.photo, aid);
      updateCard(d0.photo); renderAlbums(); renderDetail();
      toast('"' + a.name + '"' + (added ? '에 담았어요' : '에서 뺐어요'));
    });
    if (dom.lpFilterBtn) dom.lpFilterBtn.addEventListener('click', openFilterSheet);
    if (dom.lpInstaBtn) dom.lpInstaBtn.addEventListener('click', function () { switchTab('insta'); });

    dom.burstDedupBtn.addEventListener('click', function () {
      state.hideBurstDup = !state.hideBurstDup;
      saveView();
      applyView();
      var hiddenN = 0;
      state.photos.forEach(function (p) { if (p.burstGroup != null && !p.burstBest) hiddenN++; });
      toast(state.hideBurstDup ? '연사 중복 ' + hiddenN + '장을 숨기고 그룹별 베스트만 보여요' : '연사 중복 사진도 다시 보여요');
    });
    dom.burstCompareBtn.addEventListener('click', function () { openBurstSheet(null); });
    dom.dBurstCompare.addEventListener('click', function () {
      if (detail && detail.burstGroup != null) openBurstSheet(detail.burstGroup);
    });
    dom.burstClose.addEventListener('click', function () { closeBurstSheet(); });
    dom.burstDone.addEventListener('click', function () { closeBurstSheet(); });
    dom.burstBackdrop.addEventListener('mousedown', function (ev) {
      if (ev.target === dom.burstBackdrop) closeBurstSheet();
    });
    dom.burstGroups.addEventListener('click', function (ev) {
      var card = ev.target.closest ? ev.target.closest('.bcard') : null;
      if (card) openBurstDetail(card.dataset.id);
    });
    dom.burstGroups.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      var card = ev.target.closest ? ev.target.closest('.bcard') : null;
      if (!card) return;
      ev.preventDefault();
      openBurstDetail(card.dataset.id);
    });

    dom.clearBtn.addEventListener('click', function () {
      if (state.busy) return;
      // release blob URLs held by photo thumbs
      state.photos.forEach(function (p) {
        if (p.thumb) { try { URL.revokeObjectURL(p.thumb); } catch (e) {} }
      });
      state.photos = [];
      state.burstGroups = [];
      state.folderFilter = 'all';
      state.albumFilter = 'all';
      setSelectMode(false);
      folderSig = '';
      dom.grid.innerHTML = '';
      state.viewIds = [];
      if (detail) closeDetail();
      if (burstView) closeBurstSheet();
      resetImportReport();
      clearStore();
      updateRecCount();
      updateWorkspaceVisibility();
      applyView();
      refreshInstaLocal();
      toast('목록과 IndexedDB 저장본을 모두 비웠어요 — 다시 들어오면 빈 화면으로 시작해요');
    });

    dom.resetOverrides.addEventListener('click', function () {
      var n = 0;
      state.photos.forEach(function (p) { if (p.override) { p.override = null; persistPhoto(p); n++; } });
      applyView();
      toast(n ? n + '장의 픽·제외를 초기화했어요' : '초기화할 픽·제외가 없어요');
    });

    dom.ruleValue.addEventListener('input', function () {
      var mode = RULE_MODES.find(function (m) { return m.id === state.rule.mode; });
      if (!mode || mode.id === 'manual') return;
      var v = Math.round(Number(dom.ruleValue.value));
      if (!isFinite(v)) return;
      v = Math.min(mode.max, Math.max(mode.min, v));
      if (v === state.rule.value) return;
      state.rule.value = v;
      saveRule();
      if (dom.ruleSlider) dom.ruleSlider.value = String(v);
      applyView();
    });
    dom.ruleValue.addEventListener('blur', function () { renderRuleUI(); });

    dom.sortSelect.addEventListener('change', function () {
      state.sort = dom.sortSelect.value;
      saveView();
      applyView();
    });

    // grid actions
    dom.grid.addEventListener('click', function (ev) {
      var actBtn = ev.target.closest ? ev.target.closest('button.act') : null;
      var card = ev.target.closest ? ev.target.closest('.card') : null;
      if (!card) return;
      var p = photoById(card.dataset.id);
      if (!p) return;
      if (actBtn) {
        ev.stopPropagation();
        toggleOverride(p, actBtn.dataset.act);
        return;
      }
      if (state.selectMode) { togglePhotoSelection(p); return; }
      openDetail(p.id, state.viewIds);
    });
    dom.grid.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      var t = ev.target;
      if (t.closest && t.closest('button')) return;
      var card = t.closest ? t.closest('.card') : null;
      if (!card) return;
      ev.preventDefault();
      openDetail(card.dataset.id, state.viewIds);
    });

    // record list
    dom.recordList.addEventListener('click', function (ev) {
      var delBtn = ev.target.closest ? ev.target.closest('.rec-del') : null;
      if (delBtn) {
        var id = delBtn.dataset.del;
        if (armedDelId === id) {
          clearTimeout(armTimer);
          armedDelId = null;
          var dp = photoById(id);
          if (dp) {
            if (dp.thumb) { try { URL.revokeObjectURL(dp.thumb); } catch (e0) {} }
            if (dp.el) dp.el.remove();
            state.photos = state.photos.filter(function (x) { return x.id !== id; });
            recomputeAll(); renderGridFromState(); applyView();
          }
          deletePersisted(id);
          renderRecords();
          refreshInstaLocal();
          if (detail && detail.id === id) closeDetail();
          updateWorkspaceVisibility();
          toast('사진과 저장 기록을 삭제했어요');
        } else {
          if (armedDelId) {
            var prevBtn = dom.recordList.querySelector('.rec-del.armed');
            if (prevBtn) { prevBtn.classList.remove('armed'); prevBtn.textContent = '삭제'; }
          }
          clearTimeout(armTimer);
          armedDelId = id;
          delBtn.classList.add('armed');
          delBtn.textContent = '정말 삭제?';
          armTimer = setTimeout(function () {
            armedDelId = null;
            var b = dom.recordList.querySelector('.rec-del.armed');
            if (b) { b.classList.remove('armed'); b.textContent = '삭제'; }
          }, 2600);
        }
        return;
      }
      var row = ev.target.closest ? ev.target.closest('.rec') : null;
      if (row) openDetail(row.dataset.id, state.recordIds);
    });
    dom.recordList.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      var row = ev.target.closest ? ev.target.closest('.rec') : null;
      if (!row || (ev.target.closest && ev.target.closest('button'))) return;
      ev.preventDefault();
      openDetail(row.dataset.id, state.recordIds);
    });

    // detail sheet
    dom.dClose.addEventListener('click', function () { closeDetail(); });
    dom.backdrop.addEventListener('mousedown', function (ev) {
      if (ev.target === dom.backdrop) closeDetail();
    });
    dom.dOvNone.addEventListener('click', function () { setOverlay('none'); });
    dom.dOvGrid.addEventListener('click', function () { setOverlay('grid'); });
    dom.dOvHeat.addEventListener('click', function () { setOverlay('heat'); });
    if (dom.dOvFace) dom.dOvFace.addEventListener('click', function () { if (detail) setFaceOverlay(!detail.faceOverlay); });
    if (dom.dOvClip) dom.dOvClip.addEventListener('click', function () { if (detail) setClipOverlay(!detail.clipOverlay); });
    if (dom.dFaceBox) dom.dFaceBox.addEventListener('click', function (ev) { var b = ev.target.closest ? ev.target.closest('#dFaceToggle2') : null; if (b) setFaceOverlay(!detail.faceOverlay); });
    if (dom.inspector) dom.inspector.addEventListener('click', function (ev) {
      var fb = ev.target.closest ? ev.target.closest('#inspFaceBtn') : null;
      if (!fb) return;
      var pid = fb.getAttribute('data-face-id');
      if (pid) openDetailFace(pid);
    });
    if (dom.dateGroupSeg) dom.dateGroupSeg.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-dategroup]') : null;
      if (b) setDateGroup(b.getAttribute('data-dategroup'));
    });
    dom.dImg.addEventListener('load', onDetailImageLoad);
    // v5: Canon peaking colour R/Y/B + zebra + crop preview + EXIF frame
    [['dPeakR', 'R'], ['dPeakY', 'Y'], ['dPeakB', 'B']].forEach(function (pair) {
      var el = dom[pair[0]];
      if (!el) return;
      el.addEventListener('click', function () {
        if (!detail) return;
        detail.peakingColor = pair[1];
        syncOverlay();
        if (detail.overlay === 'heat') drawHeat();
      });
    });
    if (dom.dZebraToggle) dom.dZebraToggle.addEventListener('click', function () {
      if (!detail) return;
      detail.zebra = !detail.zebra;
      if (detail.zebra && !detail.sample) detail.sample = sampleDetailPixels();
      syncOverlay();
      drawZebra();
    });
    if (dom.dCropToggle) dom.dCropToggle.addEventListener('click', function () {
      if (!detail) return;
      detail.cropPreview = !detail.cropPreview;
      syncOverlay();
    });
    if (dom.dExifFrameBtn) dom.dExifFrameBtn.addEventListener('click', function () {
      if (!detail) return;
      var d0 = getData(detail.id);
      if (!d0 || !d0.photo) return;
      var pid = d0.photo.id;
      if (!(window.PhotoStudio && window.PhotoStudio.openExifFor)) { toast('EXIF 프레임 기능을 불러오지 못했어요'); return; }
      closeDetail();
      switchTab('studio');
      window.PhotoStudio.openExifFor(pid);
    });
    if (dom.histBox) dom.histBox.addEventListener('toggle', function () {
      if (dom.histBox.open && detail && detail.hist) {
        requestAnimationFrame(function () { drawHistogram(dom.dHist, detail.hist); });
      }
    });
    // v4: 좌우 스와이프로 이전/다음 사진
    (function () {
      var sx = 0, sy = 0, tracking = false;
      dom.dViewer.addEventListener('touchstart', function (ev) {
        if (!ev.touches || ev.touches.length !== 1) { tracking = false; return; }
        tracking = true; sx = ev.touches[0].clientX; sy = ev.touches[0].clientY;
      }, { passive: true });
      dom.dViewer.addEventListener('touchend', function (ev) {
        if (!tracking) return; tracking = false;
        var t = ev.changedTouches && ev.changedTouches[0];
        if (!t) return;
        var dx = t.clientX - sx, dy = t.clientY - sy;
        if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.4) detailGo(dx < 0 ? 1 : -1);
      }, { passive: true });
    })();
    dom.dPick.addEventListener('click', function () { detailOverride('pick'); });
    dom.dExcl.addEventListener('click', function () { detailOverride('exclude'); });
    dom.dPrev.addEventListener('click', function () { detailGo(-1); });
    dom.dNext.addEventListener('click', function () { detailGo(1); });
    dom.dNote.addEventListener('input', function () {
      if (!detail) return;
      if (noteTimer) clearTimeout(noteTimer);
      noteTimer = setTimeout(function () { noteTimer = null; saveNoteText(); }, 450);
    });
    dom.dGenreChips.addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('button[data-genre]') : null;
      if (!btn || !detail) return;
      detailSetGenre(btn.dataset.genre || null);
    });
    dom.dTags.addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('button[data-tag]') : null;
      if (!btn || !detail) return;
      var d = getData(detail.id);
      if (!d || !d.photo) return;
      var note = d.photo.note;
      var tag = btn.dataset.tag;
      var i = note.tags.indexOf(tag);
      if (i === -1) note.tags.push(tag); else note.tags.splice(i, 1);
      persistPhoto(d.photo); updateCard(d.photo);
      var on = i === -1;
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      flashSaved();
      updateCounts();
    });
    document.addEventListener('keydown', function (ev) {
      if (!detail) return;
      if (ev.key === 'Escape') { closeDetail(); }
      else if (ev.key === 'ArrowLeft') { detailGo(-1); }
      else if (ev.key === 'ArrowRight') { detailGo(1); }
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && dom.burstBackdrop && !dom.burstBackdrop.hidden) { closeBurstSheet(); return; }
      if (ev.key === 'Escape' && dom.albumBackdrop && !dom.albumBackdrop.hidden) { closeAlbumSheet(); return; }
      if (ev.key === 'Escape' && dom.addBackdrop && !dom.addBackdrop.hidden) { dom.addBackdrop.hidden = true; syncBodyLock(); return; }
      if (ev.key === 'Escape' && dom.filterBackdrop && !dom.filterBackdrop.hidden) { dom.filterBackdrop.hidden = true; syncBodyLock(); }
    });
    window.addEventListener('pagehide', flushNote);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') flushNote();
    });

    // exports
    dom.exportCsvSel.addEventListener('click', function () {
      var list = sortPhotos(state.photos);
      if (!list.some(isSelected)) { toast('셀렉된 사진이 없어요 · 규칙을 바꾸거나 픽을 눌러 주세요'); return; }
      downloadText('포토셀렉터_셀렉_' + fmtDay() + '.csv', buildCsv(list, true), 'text/csv');
      toast('셀렉 목록 CSV를 내보냈어요');
    });
    dom.exportCsvAll.addEventListener('click', function () {
      var list = sortPhotos(state.photos);
      if (!list.length) { toast('내보낼 사진이 없어요'); return; }
      downloadText('포토셀렉터_전체_' + fmtDay() + '.csv', buildCsv(list, false), 'text/csv');
      toast(list.length + '장 전체 CSV를 내보냈어요');
    });
    dom.exportJson.addEventListener('click', function () {
      var list = sortPhotos(state.photos);
      if (!list.length) { toast('내보낼 사진이 없어요'); return; }
      downloadText('포토셀렉터_백업_' + fmtDay() + '.json', buildJson(list), 'application/json');
      toast(list.length + '장 JSON 백업을 내보냈어요');
    });
    dom.exportTxt.addEventListener('click', function () {
      var list = sortPhotos(state.photos);
      if (!list.length) { toast('내보낼 사진이 없어요'); return; }
      downloadText('포토셀렉터_보완점요약_' + fmtDay() + '.txt', buildTxt(list), 'text/plain');
      toast('보완점 요약 TXT를 내보냈어요');
    });
    if (dom.copySummary) dom.copySummary.addEventListener('click', openCopySheet);

    // drag & drop anywhere
    window.addEventListener('dragenter', function (ev) {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      dragDepth++;
      dom.dropzone.classList.add('is-over');
    });
    window.addEventListener('dragover', function (ev) {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'copy';
    });
    window.addEventListener('dragleave', function (ev) {
      if (!hasFiles(ev)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (!dragDepth) dom.dropzone.classList.remove('is-over');
    });
    window.addEventListener('drop', function (ev) {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      dragDepth = 0;
      dom.dropzone.classList.remove('is-over');
      if (state.tab !== 'analyze') switchTab('analyze');
      handleDrop(ev.dataTransfer);
    });
  }

  /* ---------------------------------------------------------------- */
  /* init                                                              */
  /* ---------------------------------------------------------------- */

  function cacheDom() {
    ['headSummary', 'tabAnalyze', 'tabEditor', 'tabStudio', 'tabReport', 'tabInsta', 'tabRecords', 'tabSettings', 'lrSubnav', 'recCount', 'selTabCount', 'viewAnalyze', 'viewStudio', 'viewInsta', 'viewReport', 'viewSettings', 'settingsBtn', 'viewRecords',
      'emptyState', 'dropzone', 'folderBtn', 'zipBtn',
      'importInfo', 'importInfoLine', 'importSkipDetails', 'importSkipList',
      'workspace', 'progressWrap', 'progressLabel', 'progressCount', 'progressSpeed', 'progressBar', 'progressPause', 'progressCurrent', 'progressCancel',
      'addBtn', 'addBackdrop', 'addClose', 'addPickBtn', 'addFolderBtn', 'addZipBtn',
      'filterBtn', 'filterDot', 'filterBackdrop', 'filterClose', 'filterDone',
      'segBar', 'clearBtn', 'folderRow', 'folderChips', 'presetChips', 'weightBox', 'weightSummary', 'weightSliders', 'ruleChips',
      'ruleValueWrap', 'ruleValue', 'ruleUnit', 'ruleQuick', 'ruleSlider', 'resetOverrides', 'gradeBox', 'gradeSummary', 'gradeLegend',
      'burstRow', 'burstDedupBtn', 'burstHideCount', 'burstCompareBtn', 'burstGroupCount',
      'genreChips', 'sortSelect', 'summaryLine', 'grid',
      'exportCsvSel', 'exportCsvAll', 'exportJson', 'exportTxt', 'fileInput', 'folderInput', 'zipInput', 'recSummary',
      'recordList', 'recEmpty', 'backdrop', 'dTitle', 'dClose', 'dBody', 'dViewer', 'dFrame', 'dImg', 'dGrid', 'dHeat', 'dHeatNote', 'dHeatInfo',
      'dZebra', 'dCrop', 'dCropLabel', 'dPeakR', 'dPeakY', 'dPeakB', 'dZebraToggle', 'dCropToggle', 'dCanonHist', 'dCanonClip',
      'dExifTable', 'dExifSummary', 'dExifFrameBtn', 'dCompSummary', 'dCompList', 'dCompCropNote', 'compSummary', 'compCount', 'compBox',
      'dNoImg', 'dDims', 'dBigScore', 'dTotal', 'dGrade', 'dGradeInfo', 'dRank', 'dStatus', 'dFolder', 'dHist',
      'dRecipe', 'dRecipeBox', 'dPaletteSection', 'dPalette', 'dBurstBox', 'dBurstText', 'dBurstCompare',
      'dMetrics', 'metricsBox', 'metricsSummary', 'dDiag', 'diagBox', 'diagSummary', 'histBox', 'dTags', 'dNote', 'dSaved', 'dPick', 'dPickLbl', 'dExcl', 'dExclLbl', 'dPrev', 'dNext', 'toast',
      'dOvNone', 'dOvGrid', 'dOvHeat', 'dExifChip', 'dRotChip', 'dFace', 'dOvFace', 'dFaceInfo', 'dFaceBox', 'dFaceBoxBody',
      'dOvClip', 'dClip', 'dClipInfo', 'dExportBtn', 'dToolStrip', 'lrToneCanvas',
      'dateGroupSeg', 'dateGroupBar', 'dateGroupInfo',
      'burstBackdrop', 'burstClose', 'burstBody', 'burstSub', 'burstGroups', 'burstDone',
      'dGenreAuto', 'dGenreChips', 'dSubtags', 'dWeights',
      'syncChip', 'recPill', 'recDevicePill', 'cloudRecWrap', 'cloudRecList', 'cloudRecCount',
      'albumBarWrap', 'albumBar', 'albumBarCount', 'albumList', 'lpAlbumCount', 'lpFilterNote', 'inspector', 'rpBadge',
      'lpNewAlbumBtn', 'albumNewBtn', 'selectModeBtn', 'selectBar', 'selCount', 'selAddAlbum', 'selMoveAlbum', 'selRemoveAlbum', 'selCancel',
      'albumBackdrop', 'albumSheetTitle', 'albumSheetNote', 'albumSheetList', 'albumNewName', 'albumNewCreate', 'albumSheetClose', 'albumSheetDone',
      'dExpertBox', 'dExpertWhy', 'dExpertGood', 'dExpertFixes', 'dAlbumBox', 'dAlbums', 'dAlbumCount'
    ].forEach(function (id) { dom[id] = $(id); });
  }

  function bridgePhoto(p) {
    return { id: p.id, name: p.name, folder: p.folder || '', w: p.w, h: p.h, scores: p.scores, exif: p.exif, raw: p.raw,
      burstGroup: p.burstGroup, burstBest: p.burstBest, burstSize: p.burstSize,
      override: p.override, selected: isSelected(p), filmMeta: p.filmMeta || null,
      total: p.scores ? p.scores.total : 0, grade: p.scores ? p.scores.grade : 'D',
      note: p.note ? p.note.text : '', noteTags: (p.note && p.note.tags) || [], hasFile: !!p.srcFile,
      ms: p.ms || 0, msAnalysis: p.msAnalysis || 0, via: p.via || '', thumbSize: (p.thumbBlob && p.thumbBlob.size) || 0, previewSize: p._previewSize || 0, previewW: p._previewW || 0, previewH: p._previewH || 0, size: p.size || 0,
      takenMs: p.takenMs || p.savedAt || 0, taken: p.taken || '', takenSrc: p.takenSrc || '', savedAt: p.savedAt || 0 };
  }

  function albumKeyOf(p, key) {
    if (key === 'PICK') return p.override === 'pick' || isSelected(p);
    return !!(p.scores && p.scores.grade === key);
  }
  function albumCounts() {
    var c = { S: 0, A: 0, B: 0, C: 0, D: 0, PICK: 0 };
    state.photos.forEach(function (p) {
      if (p.scores && c[p.scores.grade] != null) c[p.scores.grade]++;
      if (p.override === 'pick' || isSelected(p)) c.PICK++;
    });
    return c;
  }
  function albumPhotoIds(key) {
    return state.photos.filter(function (p) { return albumKeyOf(p, key); })
      .sort(function (a, b) { return ((b.scores.total - a.scores.total) || (a.order - b.order)); })
      .map(function (p) { return p.id; });
  }
  /* v12: 스튜디오 탭으로 전환하고 해당 도구 패널을 연다 (홈 허브 버튼용) */
  function openStudioTool(tool) {
    switchTab('studio');
    if (window.PhotoStudio && window.PhotoStudio.openTool) {
      try { window.PhotoStudio.openTool(tool); } catch (e) {}
    }
    try { window.scrollTo(0, 0); } catch (e2) {}
  }

  /* v12: 비교 루페 · XMP 등에서 쓰는 픽/제외 플래그 직접 설정 */
  function setOverride(id, mode) {
    var p = photoById(id);
    if (!p) return false;
    p.override = (mode === 'pick' || mode === 'exclude') ? mode : null;
    persistPhoto(p);
    updateCard(p);
    updateCounts();
    if (state.inspectId === p.id) renderInspector();
    if (detail && detail.id === p.id) renderDetail();
    refreshInstaLocal();
    return true;
  }

  /* v12: 필름 롤 메타(카메라·필름·ISO·현상소·촬영일)를 여러 사진에 한 번에 기록 */
  function applyFilmMeta(ids, meta) {
    if (!Array.isArray(ids) || !meta) return 0;
    var n = 0;
    ids.forEach(function (id) {
      var p = photoById(id);
      if (!p) return;
      p.filmMeta = {
        rollId: meta.rollId || '', rollName: meta.rollName || '', camera: meta.camera || '',
        filmName: meta.filmName || '', iso: meta.iso || 0, lab: meta.lab || '',
        date: meta.date || '', note: meta.note || '', appliedAt: Date.now()
      };
      persistPhoto(p);
      n++;
    });
    if (n) refreshInstaLocal();
    return n;
  }

  function getThumbUrl(id) {
    var p = photoById(id);
    return p ? (p.thumb || '') : '';
  }

  /* v12: 테스트·모듈용 — 지정한 사진들만 선택 상태로 만든다 */
  function selectPhotosByIds(ids) {
    if (!Array.isArray(ids)) return 0;
    setSelectMode(true);
    state.selectedIds.clear();
    ids.forEach(function (id) { if (photoById(id)) state.selectedIds.add(id); });
    state.photos.forEach(function (p) { if (p.el) p.el.classList.toggle('is-checked', state.selectedIds.has(p.id)); });
    updateSelectionUI();
    return state.selectedIds.size;
  }

  function getSelectedIds() {
    return state.selectedIds ? Array.from(state.selectedIds) : [];
  }

  async function photoBlobFor(id) {
    var p = photoById(id);
    if (!p) return null;
    var r = await getPhotoBlob(p);
    if (!r || !r.blob) return null;
    return { blob: r.blob, full: !!r.full, name: p.name };
  }

  /* v13: EXIF · filmMeta · 촬영일 수동 보정 — 캡션에서 확인한 촬영 장소·장비를 기록하거나 잘못된 EXIF 를 고칠 때 */
  function patchPhotoMeta(id, patch) {
    var p = photoById(id);
    if (!p || !patch || typeof patch !== 'object') return false;
    var ex = (p.exif && typeof p.exif === 'object') ? p.exif : { found: false };
    if (patch.exif && typeof patch.exif === 'object') {
      Object.keys(patch.exif).forEach(function (k) { if (k !== 'gps') ex[k] = patch.exif[k]; });
      ex.found = true;
      if (patch.exif.gps && typeof patch.exif.gps === 'object' && isFinite(patch.exif.gps.lat) && isFinite(patch.exif.gps.lon)) {
        var la = Math.round(Number(patch.exif.gps.lat) * 1e6) / 1e6, lo = Math.round(Number(patch.exif.gps.lon) * 1e6) / 1e6;
        ex.gps = {
          lat: la, lon: lo, latRef: la < 0 ? 'S' : 'N', lonRef: lo < 0 ? 'W' : 'E',
          latText: Math.abs(la).toFixed(5) + '°' + (la < 0 ? 'S' : 'N'), lonText: Math.abs(lo).toFixed(5) + '°' + (lo < 0 ? 'W' : 'E'),
          decimalText: la.toFixed(6) + ', ' + lo.toFixed(6), alt: null,
          place: patch.exif.gps.place || patch.exif.place || '',
          mapsUrl: 'https://www.google.com/maps?q=' + la.toFixed(6) + ',' + lo.toFixed(6),
          osmUrl: 'https://www.openstreetmap.org/?mlat=' + la.toFixed(6) + '&mlon=' + lo.toFixed(6) + '#map=16/' + la.toFixed(6) + '/' + lo.toFixed(6),
          naverUrl: 'https://map.naver.com/p?c=' + lo.toFixed(6) + ',' + la.toFixed(6) + ',16'
        };
      }
      p.exif = ex;
      if (p.raw) p.raw.exif = ex;
      if (E.attachExif) { try { E.attachExif(p.raw, ex); } catch (e1) {} }
    }
    if (patch.filmMeta && typeof patch.filmMeta === 'object') p.filmMeta = Object.assign({}, patch.filmMeta);
    if (patch.takenMs) { p.takenMs = Number(patch.takenMs); p.takenSrc = patch.takenSrc || 'manual'; p.taken = isoDayOf(p.takenMs); }
    recomputeAll();
    if (p.el) updateCard(p);
    applyView();
    if (detail && detail.id === p.id) renderDetail();
    if (state.tab === 'records') renderRecords();
    persistPhoto(p);
    refreshInstaLocal();
    return true;
  }

  function init() {
    cacheDom();
    loadSettings();
    loadAlbums();
    try { var dg0 = localStorage.getItem('ps:dateGroup:v1'); if (dg0 === 'year' || dg0 === 'month' || dg0 === 'day') state.dateGroup = dg0; } catch (eDG) {}
    buildStaticUI();
    bindEvents();
    applyDateGroupUI();
    SYNC.cloud = isCloudContext();
    setSyncChip(SYNC.cloud ? 'saved' : 'local');
    try { detectImageFormat(); } catch (eFmt) {}   // v8: probe WebP encode support early
    if (window.PSInstaAnalysis && window.PSInstaAnalysis.init) { try { window.PSInstaAnalysis.init(); } catch (eA) { if (window.console) console.warn('insta analysis init failed', eA); } }
    updateRecCount();
    updateWorkspaceVisibility();
    applyView();
    if (SYNC.cloud) { state.cloudRecords = cloudReadAll(); renderCloudRecords(); }
    window.addEventListener('beforeunload', function () { if (SYNC.timer) { clearTimeout(SYNC.timer); SYNC.timer = null; flushCloudSave(); } });
    document.addEventListener('visibilitychange', function () { if (document.hidden && SYNC.timer) { clearTimeout(SYNC.timer); SYNC.timer = null; flushCloudSave(); } });
    window.PSSync = {
      saving: function () { if (isCloudContext()) setSyncChip('saving'); },
      saved: function (ok) { if (!isCloudContext()) { setSyncChip('local'); return; } setSyncChip(ok === false ? 'off' : 'saved'); if (ok !== false) SYNC.lastOk = Date.now(); },
      isCloud: function () { return SYNC.cloud; },
      cloudRecords: function () { return cloudReadAll(true); },
      status: function () { return dom.syncChip ? dom.syncChip.textContent : ''; }
    };
    window.PSApp = {
      toast: toast,
      switchTab: switchTab,
      getSelectedPhotos: function () { return state.photos.filter(isSelected).map(bridgePhoto); },
      getAllPhotos: function () { return state.photos.map(bridgePhoto); },
      getPhoto: function (id) { var p = photoById(id); return p ? bridgePhoto(p) : null; },
      getAlbumCounts: albumCounts,
      getAlbumPhotoIds: albumPhotoIds,
      getPhotoBlob: photoBlobFor,
      isDbAvailable: function () { return state.dbAvailable; },
      getThumbStats: thumbStatsNow,
      getImageFormat: function () { return state.imgFormat; },
      getEngineInfo: function () { return { version: E.VERSION, workers: (function () { try { return PSWORK.workerCount(); } catch (e) { return 0; } })(), lanes: state.workerLanes, format: state.imgFormat }; },
      /* v9: 커스텀 앨범 · 병합 그래프 · 배치 한도 API */
      getBatchLimit: function () { return MAX_BATCH; },
      getLocalRecords: function () {
        return state.photos.map(function (p) {
          var ex = (p.exif && p.exif.found) ? p.exif : ((p.raw && p.raw.exif && p.raw.exif.found) ? p.raw.exif : null);
          var sc = p.scores || {};
          return {
            id: p.id, name: p.name, folder: p.folder || '', w: p.w, h: p.h,
            total: sc.total != null ? sc.total : 0, grade: sc.grade || '',
            takenMs: p.takenMs || p.savedAt || Date.now(), takenSrc: p.takenSrc || 'imported', taken: p.taken || isoDayOf(p.takenMs || p.savedAt || Date.now()),
            env: (ex && ex.envTags) ? ex.envTags.slice(0, 4) : [],
            envSummary: (ex && ex.envSummary) ? ex.envSummary : '',
            gps: (ex && ex.gps) ? { latText: ex.gps.latText, lonText: ex.gps.lonText, mapsUrl: ex.gps.mapsUrl } : null,
            dateTimeText: (ex && ex.dateTimeText) ? ex.dateTimeText : '',
            albums: (p.albums || []).slice(),
            override: p.override || null, selected: isSelected(p)
          };
        });
      },
      /* v10: 리포트 엔진용 상세 레코드 (점수 6지표 · 장르 · EXIF · 인간 시각 요약 · 약점 항목) */
      getReportRecords: function () {
        function lowItems(sc) {
          var out = [];
          if (!sc || !sc.subs) return out;
          ['sharp', 'exposure', 'composition', 'color', 'wb', 'mood'].forEach(function (gg) {
            var its = (sc.subs[gg] && sc.subs[gg].items) || [];
            for (var i = 0; i < its.length; i++) {
              if (its[i].score < 62) out.push({ g: gg, k: its[i].key, s: its[i].score, l: its[i].label });
            }
          });
          return out.sort(function (a, b) { return a.s - b.s; }).slice(0, 4);
        }
        return state.photos.map(function (p) {
          var sc = p.scores || {};
          var ex = (p.exif && p.exif.found) ? p.exif : ((p.raw && p.raw.exif && p.raw.exif.found) ? p.raw.exif : null);
          var vi = (p.raw && p.raw.vision) || null;
          var hum = (vi && vi.human) || null;
          var genre = sc.genre || (p.raw && p.raw.sceneAuto && p.raw.sceneAuto.genre) || 'street';
          return {
            id: p.id, name: p.name, folder: p.folder || '', w: p.w, h: p.h,
            total: sc.total != null ? sc.total : 0, grade: sc.grade || '',
            genre: genre, genreName: genreLabel(genre),
            taken: p.taken || isoDayOf(p.takenMs || p.savedAt || Date.now()), takenMs: p.takenMs || p.savedAt || 0, takenSrc: p.takenSrc || 'imported',
            sharp: sc.sharp != null ? sc.sharp : 0, exposure: sc.exposure != null ? sc.exposure : 0,
            composition: sc.composition != null ? sc.composition : 0, color: sc.color != null ? sc.color : 0,
            wb: sc.wb != null ? sc.wb : 0, mood: sc.mood != null ? sc.mood : 0,
            tiltDeg: (vi && vi.tilt && vi.tilt.axis !== 'none') ? vi.tilt.deg : ((p.raw && p.raw.composition) ? (p.raw.composition.tiltDeg || 0) : 0),
            low: lowItems(sc),
            human: hum ? {
              gaze: hum.gazeScore, space: hum.spaceScore, percep: hum.percepScore, wbHarmony: hum.wbHarmony, skin: hum.skinMemory,
              hdr: hum.percep ? hum.percep.hdrArtif : 0, edgeClip: hum.space ? hum.space.edgeClip : 0, negSpace: hum.space ? hum.space.negSpace : 0,
              leading: hum.space ? hum.space.leadingShare : 0, timeBand: hum.colorMood ? hum.colorMood.timeBand : 'unknown', timeSrc: hum.colorMood ? hum.colorMood.timeSrc : 'none'
            } : null,
            exif: ex ? {
              make: ex.make || '', model: ex.model || '', lens: ex.lens || '', f: ex.fNumber || 0, t: ex.exposureTime || 0,
              iso: ex.iso || 0, foc: ex.focalLength35 || ex.focalLength || 0, ev: ex.hasExposureBias ? ex.exposureBias : null,
              dateTime: ex.dateTimeOriginal || ex.dateTime || '', gps: ex.gps ? { lat: ex.gps.lat, lon: ex.gps.lon } : null
            } : null,
            env: (ex && ex.envTags) ? ex.envTags.slice(0, 4) : [],
            albums: (p.albums || []).map(function (id) { var a = albumById(id); return a ? a.name : ''; }).filter(Boolean),
            note: (p.note && p.note.text) || '', override: p.override || null, selected: isSelected(p), ms: p.ms || 0
          };
        });
      },
      getAlbums: function () { return state.albums.map(function (a) { return { id: a.id, name: a.name, count: albumPhotos(a.id).length }; }); },
      createAlbum: createAlbum,
      renameAlbum: renameAlbum,
      deleteAlbum: deleteAlbum,
      togglePhotoAlbum: function (photoId, albumId) { var p = photoById(photoId); return p ? togglePhotoAlbum(p, albumId) : false; },
      getPhotoAlbums: function (photoId) { var p = photoById(photoId); return p ? (p.albums || []).slice() : []; },
      exportAlbumToGallery: exportAlbumToGallery,
      setSelectMode: setSelectMode,
      getSelectedCount: function () { return state.selectedIds.size; },
      /* v12 API — 장비·노출계·필름 롤·루페·IG·XMP 모듈용 */
      getSelectedIds: getSelectedIds,
      selectPhotos: selectPhotosByIds,
      setOverride: setOverride,
      applyFilmMeta: applyFilmMeta,
      getThumbUrl: getThumbUrl,
      downloadBlob: downloadBlob,
      openStudioTool: openStudioTool,
      openEditorTab: openEditorTab,
      getDetailId: function () { return detail ? detail.id : null; },
      /* v13 API — 날짜 묶기 · 얼굴 오버레이 · 메타 보정 */
      setDateGroup: setDateGroup,
      getDateGroup: function () { return state.dateGroup; },
      openDetail: function (id) { openDetail(id, state.viewIds); },
      openDetailFace: openDetailFace,
      patchPhotoMeta: patchPhotoMeta,
      getAlbumFilter: function () { return state.albumFilter; },
      getLastZipExport: function () { return state.lastZipExport || null; }
    };
    if (INSTA && INSTA.init) { try { INSTA.init({ toast: toast }); } catch (e) {} }
    if (window.PSReport && window.PSReport.init) { try { window.PSReport.init({ toast: toast }); } catch (eR0) {} }
    if (window.PSFirebase && window.PSFirebase.init) { try { window.PSFirebase.init({ toast: toast }); } catch (eF0) {} }
    loadFromStore().then(function () {
      updateRecCount();
      if (SYNC.cloud) { state.cloudRecords = cloudReadAll(); renderCloudRecords(); }
      updateWorkspaceVisibility();
      applyView();
      refreshInstaLocal();
      if (state.restoredCount) toast('이전 사진 ' + state.restoredCount + '장을 IndexedDB에서 복원했어요');
      try { window.dispatchEvent(new Event('ps-restored')); } catch (e) {}
    }).catch(function (e) { if (window.console) console.warn('restore failed', e); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
