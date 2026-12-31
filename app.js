/* 포토 셀렉터 — 앱 로직 v14
 * v14: 상세 뷰어에 히스토그램·클리핑 경고 토글(clipping.js) — 하이라이트 날림 빨강 · 섀도우 뭉개짐 파랑 오버레이와 %.
 *      bridgePhoto 에 촬영일(takenMs·taken·takenSrc·savedAt)을 노출해 연간 결산·중복 정리 모듈이 쓴다.
 * v13: 온디바이스 YuNet 얼굴 검출(ai-face.js) 연동 — 분석 시 얼굴 수·박스·장면 분류·얼굴 초점·여백 점수를 raw.aiFace 에 저장하고
 *      scoreFor 에서 채점 보정, 상세/인스펙터에 얼굴 N명 검출 (YuNet) 토글 오버레이 표시.
 *      삼성 갤러리식 날짜별 묶기(전체/연도/월/일·요일) + 스티키 날짜 헤더. 신규 도구 5종 패널은 각 모듈이 담당.
 * v16: 5탭 중심 재배치(라이브러리·편집·도구·분석·설정) · 잡기능 정리 · 사진 1탭 즉시 코멘트 히어로 ·
 *      온디바이스 AI 확장(YuNet 얼굴 + NanoDet 객체 검출 + MobileNetV3 장면 분류) · 확장 비교 지표 ·
 *      큐(Append) 파이프라인 + 백그라운드 미리보기 캐시 · 미리보기 WebP 비동기 분리 · 설정 저장소 관리.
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
  /* v18: 사용자에게 보이는 점수는 전부 -100~200 단일 체계(PSScoreScale) — 원시 0~100 지표는 내부 계산용 */
  var SS = window.PSScoreScale;
  function SD(v) { return SS ? SS.toDisplay(v) : Math.round((Number(v) || 0) * 3 - 100); }
  function SD1(v) { return SS ? SS.toDisplay1(v) : Math.round(((Number(v) || 0) * 3 - 100) * 10) / 10; }
  function dSD(d) { return Math.round((Number(d) || 0) * 3 * 10) / 10; }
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
    { id: 'threshold', label: '기준 점수', unit: '점 이상', def: 50, min: -100, max: 200 },
    { id: 'percent', label: '상위 %', unit: '%', def: 20, min: 1, max: 100 },
    { id: 'count', label: '상위 N장', unit: '장', def: 10, min: 1, max: 999 },
    { id: 'manual', label: '수동', unit: '', def: 0, min: 0, max: 0 }
  ];
  var RULE_QUICK = [50, 100, 125, 170];   // v18: -100~200 표시 점수 기준 (50 잘 찍는다 · 100 · 125 하이 아마추어 · 170 S)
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
    /* v16: 큐(Append) 파이프라인 상태 */
    queue: [],                 // 대기 중 항목 { file, id, folder, fromZip }
    queueActive: false,        // 큐 펌프 실행 중
    queueDone: 0, queueFailed: 0, queueTotal: 0, queueProcessing: 0,
    processingIds: new Set(),
    queueRunStart: 0, queueBenchItems: [],
    zipPending: 0,             // ZIP 압축 해제 공급자 수
    blobQueue: [], blobBusy: false,   // v16: 미리보기 WebP 캐시 백그라운드 큐
    lastBench: null,
    lastRunCanceled: false,
    aiPrewarmed: false,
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
        '<div class="rec-score grade-' + esc(r.grade || 'D') + '"><span class="sn">' + SD(r.total) + '</span><span class="gr">' + esc(r.grade || '') + '</span></div>' +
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
    // v18 migration: 기준 점수를 0~100 원시값에서 -100~200 표시 점수로 1회 변환 (50점은 그대로 50)
    if (!lsGet('cfg:v18', false)) {
      if (state.rule.mode === 'threshold' && state.rule.value >= 0 && state.rule.value <= 100) {
        state.rule.value = SD(state.rule.value);
        saveRule();
      }
      lsSet('cfg:v18', true);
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
      rating: p.rating || 0,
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
        rating: Number(rec.rating) || 0,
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
    if (r.mode === 'threshold') return SD(p.scores.total) >= r.value;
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
      it.count++; it.sum += (p.scores ? SD(p.scores.total) : -100);
      if (!it.cover && p.thumb) it.cover = p.thumb;
    });
    var keys = Array.from(map.keys()).sort(function (a, b) {
      if (a === '') return 1; if (b === '') return -1;
      return a.localeCompare(b, 'ko');
    });
    var items = [];
    (function () {
      var n = state.photos.length, sum = 0;
      state.photos.forEach(function (p) { sum += (p.scores ? SD(p.scores.total) : -100); });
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
      list.forEach(function (p) { sum += (p.scores ? SD(p.scores.total) : -100); if (!cover && p.thumb) cover = p.thumb; });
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

  function fmtScore(v) { return SD1(v).toFixed(1); }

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
      return '<div class="insp-part"><span class="ip-name">' + pr[0] + '</span><span class="ip-track"><i style="width:' + v.toFixed(0) + '%"></i></span><span class="ip-val mono">' + SD(pr[1]) + '</span></div>';
    }).join('') + '</div>';
    /* v17: 우측 인스펙터 — AI 비평 요약 (구조화 비평 카드와 같은 진단식) */
    if (window.PSCritique && window.PSCritique.build && p.scores) {
      try {
        var cctx = { id: p.id, name: p.name, w: p.w, h: p.h, raw: p.raw, scores: p.scores, recipe: p.recipe || [],
          expert: p.scores.expert || null, diag: p.diag, exif: p.exif || (p.raw && p.raw.exif), genre: g,
          aiVision: p.raw && p.raw.aiVision, aiSeg: p.raw && p.raw.aiSeg };
        var cm = window.PSCritique.build(cctx);
        h += '<section class="insp-sec"><h3 class="insp-h">AI 비평 · 진단</h3>' +
          '<p class="insp-cri-line">' + esc(cm.headline) + '</p>' +
          (cm.strengths && cm.strengths[0] ? '<p class="insp-cri-sub"><b>잘된 점</b> ' + esc(cm.strengths[0]) + '</p>' : '') +
          (cm.weaknesses && cm.weaknesses[0] ? '<p class="insp-cri-sub"><b>개선</b> ' + esc(cm.weaknesses[0]) + '</p>' : '') +
          '</section>';
      } catch (eCr2) {}
    }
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
    state.photos.forEach(function (p) { sum += SD(p.scores.total); });
    var avg = n ? Math.round(sum / n) : -100;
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

  /* v17: 카드 썸네일 지연 로드 — IntersectionObserver 로 화면 근처(600px)에 들어올 때만 img.src 를 붙인다.
   * 수천 장 라이브러리를 한 번에 렌더해도 디코딩·메모리 스파이크를 줄인다 (IO 미지원 시 즉시 로드 폴백). */
  var thumbIO = null;
  function observeThumb(img, src) {
    if (!src) return;
    if (typeof IntersectionObserver !== 'function') { img.src = src; return; }
    if (!thumbIO) {
      thumbIO = new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) {
          var en = entries[i];
          if (!en.isIntersecting) continue;
          var im = en.target;
          if (im && im.dataset && im.dataset.src) { im.src = im.dataset.src; delete im.dataset.src; }
          try { thumbIO.unobserve(im); } catch (e) {}
        }
      }, { rootMargin: '600px 0px' });
    }
    img.dataset.src = src;
    thumbIO.observe(img);
  }

  function buildCard(p) {
    var card = document.createElement('article');
    card.className = 'card';
    card.tabIndex = 0;
    card.dataset.id = p.id;
    card.setAttribute('role', 'button');

    var thumb = document.createElement('div');
    thumb.className = 'thumb';
    var img = document.createElement('img');
    observeThumb(img, p.thumb);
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
    p.els.num.textContent = String(SD(s.total));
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
    if (!flags) flags = '<span>초점 ' + SD(s.sharp) + ' · 색감 ' + SD(s.color) + '</span>';
    p.els.flags.innerHTML = flags;
    p.el.setAttribute('aria-label', p.name + ' · ' + SD(s.total) + '점 ' + s.grade + ' · ' + genreLabel(g) + (p.folder ? ' · 폴더 ' + p.folder : '') + (inBurst ? (p.burstBest ? ' · 연사 추천 1등' : ' · 연사 ' + p.burstSize + '장 중 ' + p.burstRankInGroup + '위') : '') + (sel ? ' · 셀렉됨' : '') + (p.override === 'exclude' ? ' · 제외됨' : ''));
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
    var MAX_W = Math.max(1, Math.min(6, (cores || 4) - 1));   // v16: 최대 6 워커(코어-1)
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

  /* v16: 인코딩 가속 — OffscreenCanvas 가 있으면 메인 DOM 캔버스 없이 비동기 WebP 인코딩(convertToBlob) */
  function v16Canvas(w, h) {
    if (typeof OffscreenCanvas === 'function') { try { return new OffscreenCanvas(w, h); } catch (e) {} }
    var c = document.createElement('canvas'); c.width = w; c.height = h; return c;
  }
  function v16CanvasBlob(cv, type, q) {
    if (cv && typeof cv.convertToBlob === 'function') {
      return cv.convertToBlob({ type: type || 'image/webp', quality: q }).catch(function () { return null; });
    }
    return new Promise(function (resolve) {
      try { cv.toBlob(function (b) { resolve(b || null); }, type || 'image/webp', q); } catch (e) { resolve(null); }
    });
  }
  /* 비트맵 → 지정 크기 캔버스 → WebP/JPEG blob (OffscreenCanvas 경로, 실패 시 DOM 캔버스 폴백) */
  async function encodeFromBitmap(bmp, w, h, fmt, q) {
    var cv;
    try { cv = v16Canvas(w, h); } catch (e) { cv = null; }
    if (!cv) return null;
    var cx = cv.getContext('2d');
    cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
    cx.drawImage(bmp, 0, 0, w, h);
    var blob = await v16CanvasBlob(cv, fmt || 'image/webp', q);
    try { cv.width = 0; cv.height = 0; } catch (e0) {}
    return blob;
  }

  /* v16: 분석 1장 — 단계별 계측 + AI 워커 병렬 + 미리보기 캐시 지연 생성
   *  ① 헤더 EXIF 판독  ② createImageBitmap 리사이즈 디코드  ③ 분석 캔버스(≤480)·썸네일(≤360)
   *  ④ AI: NanoDet+MobileNetV3(워커) · 픽셀 분석(Worker 풀) · YuNet 얼굴(메인) 동시 실행
   *  ⑤ 점수·코멘트 즉시 반환 → 그리드 스트리밍. 미리보기(≤1080×2340) 인코딩·IDB 저장은 background blobQueue. */
  async function processOne(item) {
    var file = item.file;
    var t0 = nowMs();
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
    var tDecode = nowMs();
    try {
      // 1) 분석 캔버스 ≤480px
      var asc = Math.min(1, ANALYSIS_LONG / Math.max(ow, oh));
      var aw = Math.max(1, Math.round(ow * asc)), ah = Math.max(1, Math.round(oh * asc));
      var ac = v16Canvas(aw, ah);
      var actx = ac.getContext('2d', { willReadFrequently: true });
      actx.imageSmoothingEnabled = true; actx.imageSmoothingQuality = 'high';
      actx.drawImage(dec.src, 0, 0, aw, ah);
      var imgData = actx.getImageData(0, 0, aw, ah);

      // 2) 카드 썸네일 ≤360px (OffscreenCanvas 비동기 인코딩)
      var tsc = Math.min(1, THUMB_LONG / Math.max(ow, oh));
      var tw = Math.max(1, Math.round(ow * tsc)), th = Math.max(1, Math.round(oh * tsc));
      var thumbBlob = await encodeFromBitmap(dec.src, tw, th, fmt, THUMB_Q);
      releaseSource(dec.src); dec.src = null;
      var tThumb = nowMs();

      // 3) v16 AI 3종 병렬: aiVision(워커) 은 버퍼를 복사해 먼저 출발, 픽셀 분석은 복사본으로 Worker 풀에, YuNet 은 메인에서
      var aiVisP = (window.PSAIVision && window.PSAIVision.analyze)
        ? window.PSAIVision.analyze(imgData.data, aw, ah)
        : Promise.resolve(null);
      var resP = analyzeImageData(imgData.data.buffer.slice(0), aw, ah, null);
      var aiFace = null;
      if (window.PSAIFace && window.PSAIFace.analyze) {
        try { aiFace = await window.PSAIFace.analyze(imgData.data, aw, ah); } catch (eAF) { aiFace = null; }
      }
      var tFace = nowMs();
      var aiVision = null;
      try { aiVision = await aiVisP; } catch (eAV) { aiVision = null; }
      var res = await resP;
      imgData = null;
      var raw = res.raw, focus = res.focus || null, hist = res.hist || null;
      if (!raw) throw new Error('analysis failed');
      if (aiFace) raw.aiFace = aiFace;
      if (aiVision && aiVision.ok) raw.aiVision = aiVision;
      else if (aiVision) raw.aiVision = { ok: false, fallback: true, reason: aiVision.reason || 'unavailable' };
      if (E.attachExif) E.attachExif(raw, exif); else raw.exif = (exif && exif.found) ? exif : null;

      var tScore = nowMs();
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
        _pendingPreview: null,
        _previewBlob: null,
        _previewSize: 0,
        _previewW: 0, _previewH: 0,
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
      photo.ms = Math.round((tScore - t0) * 10) / 10;
      photo.msAnalysis = res.ms;
      photo.msBreak = {
        decode: Math.round(tDecode - t0), thumb: Math.round(tThumb - tDecode),
        face: Math.round(tFace - tThumb), ai: (aiVision && aiVision.ms) ? (aiVision.ms.obj + aiVision.ms.cls) : 0,
        worker: Math.round(res.ms || 0), total: Math.round((tScore - t0))
      };
      photo.via = res.via;
      state.photos.push(photo);
      persistPhoto(photo, { silent: true, bulk: true });
      // 4) 미리보기 캐시(≤1080×2340 WebP)는 백그라운드에서 → 점수·코멘트가 먼저 그리드에 뜬다
      queueBlobCache(photo, file, ow, oh, fmt);
      return photo;
    } catch (err) {
      releaseSource(dec.src);
      throw err;
    }
  }

  /* v16: 백그라운드 미리보기 캐시 큐 — 분석 파이프라인을 막지 않고 WebP 미리보기를 만들어 IndexedDB에 저장 */
  function queueBlobCache(photo, file, ow, oh, fmt) {
    state.blobQueue.push({ photo: photo, file: file, ow: ow, oh: oh, fmt: fmt });
    if (!state.blobBusy) pumpBlobCache();
  }
  async function pumpBlobCache() {
    if (state.blobBusy) return;
    state.blobBusy = true;
    try {
      while (state.blobQueue.length) {
        var job = state.blobQueue.shift();
        try {
          var pd = await decodePreviewBitmap(job.file, job.ow, job.oh);
          if (pd && pd.bmp) {
            var previewBlob = await encodeFromBitmap(pd.bmp, pd.w, pd.h, job.fmt, PREVIEW_Q);
            try { if (typeof pd.bmp.close === 'function') pd.bmp.close(); } catch (e0) {}
            if (previewBlob && state.photos.indexOf(job.photo) !== -1) {
              job.photo._previewBlob = previewBlob;
              job.photo._pendingPreview = previewBlob;
              job.photo._previewSize = previewBlob.size;
              job.photo._previewW = pd.w; job.photo._previewH = pd.h;
              persistPhoto(job.photo, { silent: true, bulk: true });
              if (detail && detail.id === job.photo.id && detail.urlFor !== job.photo.id) {
                try { renderDetail(); } catch (e1) {}
              }
            }
          }
        } catch (eP) { /* 미리보기 실패는 치명적이지 않음 — 360px 썸네일로 계속 동작 */ }
        try { job.file = null; } catch (e2) {}
        await yieldTask();
      }
    } finally { state.blobBusy = false; }
  }

  function setBusyUI(busy) {
    /* v16: 분석 중에도 사진 추가·폴더·ZIP 버튼은 절대 비활성화하지 않는다 (큐 Append) */
    [dom.clearBtn].forEach(function (b) { if (b) b.disabled = !!busy; });
    [dom.addBtn, dom.folderBtn, dom.zipBtn, dom.addFolderBtn, dom.addZipBtn, dom.addPickBtn, dom.libAddBtn, dom.libFolderZipBtn].forEach(function (b) { if (b) b.disabled = false; });
    if (dom.addBtn) dom.addBtn.classList.toggle('is-analyzing-add', !!busy);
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

  /* ---- v16: 큐(Append) 분석 파이프라인 ---------------------------------- */
  /* 분석 중에도 addItems(사진 추가·폴더·ZIP)가 대기 큐 뒤에 이어 붙는다(초기화 없음).
   * 동일 파일 id(name|size|lastModified 해시)는 사진·대기 큐와 대조해 자동으로 건너뛴다.
   * 진행바는 "완료 / 전체 큐"(실시간 증가) · 예상 남은 시간 · 일시정지/재개/취소를 표시한다. */

  function queueKnownIds() {
    var set = new Set();
    state.photos.forEach(function (p) { set.add(p.id); });
    state.queue.forEach(function (q) { set.add(q.id); });
    if (state.processingIds) state.processingIds.forEach(function (id) { set.add(id); });
    return set;
  }

  function queueDoneCount() { return state.queueDone + state.queueFailed; }

  function queueTick() {
    if (!state.queueActive) return;
    var done = queueDoneCount(), total = state.queueTotal;
    setProgress(done, total);
    setProgressSpeed(done, total, nowMs() - state.queueRunStart);
    var now = nowMs();
    if (now - (state._lastNotif || 0) >= 180 || done >= total) {
      state._lastNotif = now;
      notifUpdate(done, total);
      setProgressTitle(done, total, state.paused ? 'pause' : 'run');
    }
  }
  function updateQueueProgress() {
    if (!state.queueActive) return;
    dom.progressWrap.hidden = false;
    queueTick();
  }

  /* 큐에 항목을 이어 붙인다(Append). 반환: { added, dup, over } */
  function enqueueItems(items, opts) {
    opts = opts || {};
    var seen = queueKnownIds();
    var added = [], dup = 0, over = 0;
    (items || []).forEach(function (it) {
      if (!it || !it.file) return;
      var id = it.id || fileId(it.file);
      if (seen.has(id)) { dup++; return; }
      seen.add(id);
      // 1회 실행 한도(MAX_BATCH): 이번 실행에 들어간 누적 수 기준
      var inRun = state.queueActive ? state.queueTotal : state.queue.length;
      if (inRun + added.length >= MAX_BATCH) { over++; return; }
      added.push({ file: it.file, id: id, folder: it.folder || '', fromZip: !!it.fromZip });
    });
    if (!added.length) {
      if (!opts.silentToast) toast(dup ? ('이미 분석한 사진이에요 (중복 ' + dup + '장 건너뜀)') : '가져올 사진이 없어요');
      if (dup) state.importReport.dupSkipped += dup;
      return { added: 0, dup: dup, over: over };
    }
    if (!state.queueActive && !opts.keepReport) resetImportReport();
    state.importReport.dupSkipped += dup;
    Array.prototype.push.apply(state.queue, added);
    if (state.queueActive) state.queueTotal += added.length;
    if (!opts.silentToast) {
      toast(added.length + '장 추가됨' + (dup ? ' (중복 ' + dup + '장 건너뜀)' : '') + (over ? ' · 1회 한도 초과 ' + over + '장' : ''));
    }
    if (!state.queueActive) startQueuePump();
    else updateQueueProgress();
    return { added: added.length, dup: dup, over: over };
  }

  /* v16: 온디바이스 AI 순차 예열 — YuNet(메인) → NanoDet·MobileNetV3(워커) 순서로 1회 로드 */
  async function prewarmAI() {
    if (state.aiPrewarmed) return;
    state.aiPrewarmed = true;
    try { if (window.PSAIFace && window.PSAIFace.ensureLoaded) await window.PSAIFace.ensureLoaded(); } catch (e1) {}
    try { if (window.PSAIVision && window.PSAIVision.preload) await window.PSAIVision.preload(); } catch (e2) {}
  }

  /* 큐 펌프 시작 (state.queue 에 이미 항목이 쌓인 상태) */
  function startQueuePump() {
    if (state.queueActive) return;
    state.queueActive = true;
    state.busy = true;
    state.paused = false;
    state.cancelRequested = false;
    state.queueDone = 0;
    state.queueFailed = 0;
    state.queueProcessing = 0;
    state.queueTotal = state.queue.length;
    state.processingIds = new Set();
    state.queueBenchItems = [];
    state.queueRunStart = nowMs();
    state._lastNotif = 0;
    var wc = 0; try { wc = PSWORK.workerCount(); } catch (eW) { wc = 0; }
    var lanes = wc > 0 ? Math.min(8, Math.max(2, wc + 2)) : 3;
    state.workerLanes = lanes;
    document.body.classList.add('is-analyzing');
    updateWorkspaceVisibility();
    dom.progressPause.hidden = false;
    dom.progressPause.disabled = false;
    dom.progressPause.textContent = '일시정지';
    dom.progressPause.classList.remove('is-on');
    dom.progressWrap.classList.remove('is-paused');
    dom.progressCancel.hidden = false;
    dom.progressCancel.disabled = false;
    dom.progressCurrent.textContent = '';
    showProgress('분석 중', 0, state.queueTotal);
    notifStart(0, state.queueTotal);
    setProgressTitle(0, state.queueTotal, 'run');
    prewarmAI().then(function () { return pumpQueue(); }).then(finalizeQueue, finalizeQueue);
  }

  async function pumpQueue() {
    var lanes = state.workerLanes || 3;
    async function lane() {
      while (true) {
        if (state.cancelRequested) return;
        if (state.paused) { dom.progressPause.textContent = '재개'; await waitIfPaused(); }
        if (state.cancelRequested) return;
        if (!state.queue.length) {
          // ZIP 압축 해제 공급자가 아직 남아 있으면 새 항목이 올 때까지 잠깐 기다린다
          if (state.zipPending > 0) { await new Promise(function (r) { setTimeout(r, 60); }); continue; }
          return;
        }
        var it = state.queue.shift();
        state.queueProcessing++;
        state.processingIds.add(it.id);
        dom.progressCurrent.textContent = (it.folder ? shortFolder(it.folder) + ' · ' : '') + ((it.file && it.file.name) || '');
        var photo = null;
        try {
          photo = await processOne(it);
        } catch (err) {
          state.queueFailed++;
          pushFailure((it.file && it.file.name) || '이름 없음', it.folder || '', classifyDecodeError(it.file && it.file.name, err));
          if (window.console) console.warn('photo analysis failed:', it.file && it.file.name, err);
        } finally {
          try { it.file = null; } catch (e0) {}   // 원본 파일 참조 즉시 해제
        }
        state.queueProcessing--;
        state.processingIds.delete(it.id);
        if (photo) {
          state.queueDone++;
          state.queueBenchItems.push(photo);
          liveAddPhoto(photo);                    // 완료된 사진부터 그리드로 실시간 스트리밍
        }
        queueTick();
        await yieldTask();
      }
    }
    var list = [];
    for (var li = 0; li < lanes; li++) list.push(lane());
    await Promise.all(list);
  }

  function computeBench() {
    var items = state.queueBenchItems || [];
    if (!items.length) { state.lastBench = null; return; }
    var n = items.length, sum = 0;
    var br = { decode: 0, thumb: 0, face: 0, ai: 0, worker: 0 };
    items.forEach(function (p) {
      sum += (p.ms || 0);
      var b = p.msBreak || {};
      Object.keys(br).forEach(function (k) { br[k] += (b[k] || 0); });
    });
    var elapsed = nowMs() - state.queueRunStart;
    var per = {}; Object.keys(br).forEach(function (k) { per[k] = Math.round(br[k] / n); });
    var viaWorker = items.filter(function (p) { return p.via === 'worker'; }).length;
    state.lastBench = {
      count: n, elapsedMs: Math.round(elapsed),
      avgMs: Math.round(sum / n * 10) / 10,
      perUnitAvgMs: Math.round(elapsed / n * 10) / 10,
      throughput: Math.round((n / Math.max(0.001, elapsed / 1000)) * 10) / 10,
      stepsAvgMs: per, viaWorker: viaWorker,
      workers: (function () { try { return PSWORK.workerCount(); } catch (e) { return 0; } })(), lanes: state.workerLanes,
      blobQueueLeft: state.blobQueue.length,
      ai: (window.PSAIVision && window.PSAIVision.status) ? window.PSAIVision.status() : null
    };
  }

  async function finalizeQueue() {
    // 레인 종료 직후 새 항목이 들어왔으면 계속
    if (state.queue.length && !state.cancelRequested) {
      if (!state.queueActive) { startQueuePump(); return; }
      pumpQueue().then(finalizeQueue, finalizeQueue);
      return;
    }
    var canceled = state.cancelRequested;
    var done = state.queueDone, failed = state.queueFailed, total = state.queueTotal;
    if (canceled) { state.queue = []; state.processingIds.clear(); }
    await flushPersistQueue();
    if (liveUiTimer) { clearTimeout(liveUiTimer); liveUiTimer = null; }
    recomputeAll();
    state.photos.forEach(function (p) { if (!p.el) buildCard(p); });
    applyView();
    finishBusy();
    state.lastRunCanceled = canceled;
    renderImportInfo();
    computeBench();
    var bench = state.lastBench || {};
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
      if (state.importReport.dupSkipped) bits.push('중복 ' + state.importReport.dupSkipped + '장 건너뜀');
      if (failed) bits.push(failed + '장 읽지 못함');
      if (state.importReport.zipSkipped.length) bits.push('ZIP 항목 ' + state.importReport.zipSkipped.length + '개 건너뜀');
      if (state.persistFail) bits.push('기기 저장 ' + state.persistFail + '장 실패');
      var okN = total - failed;
      var ts = thumbStatsNow();
      showProgress(failed ? ('분석 완료 · ' + okN + '장 성공') : '분석 완료', done, total);
      scheduleProgressHide(1600);
      toast(okN + '장 분석 완료 · ' + (bench.throughput || 0) + '장/초' +
        (bench.avgMs ? ' · 장당 ' + Math.round(bench.avgMs) + 'ms' : '') +
        (bench.ai && bench.ai.avgMs ? ' (AI ' + bench.ai.avgMs + 'ms)' : '') +
        (ts.n ? ' · 카드 썸네일 평균 ' + Math.max(1, Math.round(ts.avg / 1024)) + 'KB' : '') +
        (bits.length ? ' · ' + bits.join(' · ') : ''));
    }
    updateWorkspaceVisibility();
    if (state.tab === 'records') renderRecords();
    saveLightSummary();
    refreshInstaLocal();
    if (state.tab === 'insights') dispatchInsightsShow();
  }

  function finishBusy() {
    state.queueActive = false;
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

  function addItems(items, opts) {
    return enqueueItems(items, opts || {});
  }

  function handleFolderFiles(fileList) {
    var arr = Array.prototype.slice.call(fileList || []);
    var imgs = [], nonImg = 0;
    arr.forEach(function (f) {
      if (!f) return;
      if (!isImageName(f.name || '')) { nonImg++; return; }
      imgs.push({ file: f, folder: folderOfPath(f.webkitRelativePath || '') });
    });
    if (!imgs.length) { toast('이 폴더에는 사진이 없어요 (JPG · PNG · WebP · HEIC 등)'); return; }
    enqueueItems(imgs);
  }

  /* ZIP: 압축 해제 공급자 — 48장 청크로 풀어서 큐 뒤에 이어 붙인다(Append).
   * 분석 중에 ZIP을 골라도 현재 작업을 취소·초기화하지 않는다. */
  async function importZipFiles(fileList) {
    var arr = Array.prototype.slice.call(fileList || []).filter(function (f) {
      return f && (/\.zip$/i.test(f.name || '') || /zip/i.test(f.type || ''));
    });
    if (!arr.length) { toast('ZIP 파일이 없어요'); return; }
    if (!Z || !Z.listImages) { toast('ZIP 읽기 기능을 불러오지 못했어요'); return; }
    if (!state.queueActive) {
      resetImportReport();
      state.queueDone = 0; state.queueFailed = 0; state.queueBenchItems = []; state.queueRunStart = nowMs();
    }
    state.zipPending++;
    var addedTotal = 0, dupTotal = 0, skippedTotal = 0;
    try {
      // 1) 모든 ZIP 항목 나열
      var jobs = [];
      for (var zi = 0; zi < arr.length; zi++) {
        var zf = arr[zi];
        try {
          var listed = await Z.listImages(zf);
          listed.skipped.forEach(function (sk) { pushZipSkip(zf.name + ' → ' + sk.name, sk.reason); skippedTotal++; });
          listed.images.forEach(function (e) { jobs.push({ zipFile: zf, entry: e }); });
        } catch (err) { pushZipSkip(zf.name, (err && err.message) || 'ZIP을 읽지 못했어요'); skippedTotal++; }
        await yieldTask();
      }
      if (!jobs.length) {
        renderImportInfo();
        toast('ZIP 안에 사진이 없어요' + (skippedTotal ? ' · 건너뛴 항목 ' + skippedTotal + '개' : ''));
        return;
      }
      // 2) 48장씩 압축 해제 → 큐 Append (메모리 보호를 위해 큐가 길면 잠시 대기)
      var ZIP_CHUNK = 48, cursor = 0, canceled = false;
      while (cursor < jobs.length && !canceled) {
        if (state.cancelRequested) { canceled = true; break; }
        while (state.queue.length > 96 && !state.cancelRequested) {
          await new Promise(function (r) { setTimeout(r, 80); });
        }
        if (state.cancelRequested) { canceled = true; break; }
        var chunkEnd = Math.min(jobs.length, cursor + ZIP_CHUNK);
        var items = [];
        dom.progressCurrent.textContent = 'ZIP 압축 해제 중 · ' + jobs[cursor].zipFile.name + ' → ' + jobs[cursor].entry.name;
        for (var j = cursor; j < chunkEnd; j++) {
          if (state.cancelRequested) { canceled = true; break; }
          var job = jobs[j];
          try {
            var ex = await Z.extractImage(job.zipFile, job.entry);
            items.push({ file: ex.file, folder: ex.folder, fromZip: true });
          } catch (err2) {
            pushZipSkip(job.zipFile.name + ' → ' + job.entry.name, (err2 && err2.message) || '압축 해제 실패');
            skippedTotal++;
          }
          if ((j & 7) === 7) await yieldTask();
        }
        cursor = chunkEnd;
        if (items.length) {
          var r = enqueueItems(items, { silentToast: true, keepReport: true });
          addedTotal += r.added; dupTotal += r.dup;
          items = null;
        }
        if (state.queueActive) updateQueueProgress();
        await yieldTask();
      }
      if (addedTotal || dupTotal) {
        toast(addedTotal + '장 추가됨' + (dupTotal ? ' (중복 ' + dupTotal + '장 건너뜀)' : '') + (skippedTotal ? ' · ZIP 건너뜀 ' + skippedTotal : ''));
      }
    } finally {
      state.zipPending--;
      if (state.zipPending < 0) state.zipPending = 0;
      renderImportInfo();
      if (!state.queueActive && !state.busy) {
        state.cancelRequested = false; state.paused = false;
        document.body.classList.remove('is-analyzing');
        updateWorkspaceVisibility();
      }
    }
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
      peakingColor: 'R', zebra: false, cropPreview: false, faceOverlay: false, clipOverlay: false, sample: null, sampleFor: null, imgFull: false,
      zoom: 1, zx: 0, zy: 0, _zoomFor: id, _segFor: null };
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
    dom.dImg.style.transform = '';
    if (dom.lrToneCanvas) dom.lrToneCanvas.style.transform = '';
    if (dom.dViewer) dom.dViewer.classList.remove('is-zoom');
    if (dom.dFilmstrip) dom.dFilmstrip.innerHTML = '';
    if (dom.dCritiqueCard) dom.dCritiqueCard.innerHTML = '';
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
      return '<li class="comp-top-item ' + cls + '"><span class="ct-label">' + esc(it.label) + '</span><span class="ct-score mono">' + SD(it.score) + '</span><span class="ct-note">' + esc(it.note) + '</span></li>';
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
        '<div class="sub-top"><span class="sub-label"><span class="ci-num mono">' + (i + 1) + '</span>' + esc(it.label) + '</span><span class="sub-val ' + cls + '">' + SD(it.score) + '</span></div>' +
        '<div class="sub-bar"><div class="sub-fill' + cls + '" style="width:' + Math.max(2, it.score) + '%"></div></div>' +
        '<p class="sub-raw mono">' + esc(it.raw) + '</p>' +
        '<p class="sub-note">' + esc(it.note) + '</p>' +
        '</li>';
    });
    listBox.innerHTML = lh;
    if (dom.compSummary) dom.compSummary.textContent = '30지표 · 구조 ' + SD(c30.structure) + ' · 균형 ' + SD(c30.balance) + ' · 정리 ' + SD(c30.hygiene) + ' · 공간 ' + SD(c30.space);
    if (dom.compCount) dom.compCount.textContent = c30.items.length + '개';
  }

  /* ---------------- v17: AI 비평 카드 · 별점 · 필름스트립 · 핀치/더블탭 줌 ---------------- */

  function renderDetailCritique(photo, rec, raw, scores, recipe, expert, genre, diag) {
    if (!dom.dCritiqueCard || !window.PSCritique) return;
    var id = photo ? photo.id : (rec && rec.id);
    var exif = photo ? photo.exif : (rec.exif || (raw && raw.exif));
    var ctx = {
      id: id, name: (photo && photo.name) || (rec && rec.name) || '', w: photo ? photo.w : rec && rec.w, h: photo ? photo.h : rec && rec.h,
      raw: raw, scores: scores, recipe: recipe, expert: expert, diag: diag,
      exif: exif, genre: genre, genreName: genreLabel(genre),
      aiVision: raw && raw.aiVision, aiSeg: raw && raw.aiSeg,
      aiDepth: raw && raw.aiDepth, aiClip: raw && raw.aiClip, photo: photo
    };
    try { window.PSCritique.render(dom.dCritiqueCard, ctx); } catch (eC) { if (window.console) console.warn('critique render', eC); }
    renderDetailAiDeep(photo, rec, raw);
  }

  /* v18: 깊이(Depth Anything V2) 64×64 맵 + 레이어 · CLIP 시맨틱을 상세 화면 카드에 그린다 */
  function renderDetailAiDeep(photo, rec, raw) {
    var box = document.getElementById('dDeepCard');
    if (!box) return;
    var id = photo ? photo.id : (rec && rec.id);
    var depth = raw && raw.aiDepth && raw.aiDepth.ok ? raw.aiDepth : null;
    var clip = raw && raw.aiClip && raw.aiClip.ok ? raw.aiClip : null;
    var cached = (id && window.PSAIVision && window.PSAIVision.cachedDeep) ? window.PSAIVision.cachedDeep(id) : null;
    countAIDeep();
    if (!depth && !clip) {
      box.hidden = false;
      box.innerHTML = '<div class="ai-deep-head"><span class="ai-deep-title">깊이 · 시맨틱 AI</span><span class="ai-deep-sub mono">Depth Anything V2 · CLIP ViT-B/32</span></div>' +
        '<p class="ai-deep-wait">이 미러의 깊이·시맨틱을 계산하는 중… (온디바이스 · 첫 분석은 모델 로드로 몇 초 걸려요)</p>';
      return;
    }
    box.hidden = false;
    var h = '<div class="ai-deep-head"><span class="ai-deep-title">깊이 · 시맨틱 AI</span><span class="ai-deep-sub mono">' +
      (depth ? 'Depth Anything V2 Small' : '') + (depth && clip ? ' · ' : '') + (clip ? 'CLIP ViT-B/32' : '') + '</span></div>';
    if (depth) {
      h += '<div class="ai-depth-wrap">';
      h += '<div class="ai-depth-map"><canvas id="dDepthCanvas" width="64" height="64" aria-label="단안 깊이 맵 (밝을수록 가까움)"></canvas><span class="ai-depth-leg"><i>가까움</i><i>멂</i></span></div>';
      h += '<div class="ai-depth-stats">';
      h += '<div class="ai-layer-bar" aria-label="깊이 레이어 비율"><span class="ai-lay near" style="width:' + depth.nearPct + '%" title="근경 ' + depth.nearPct + '%"></span><span class="ai-lay mid" style="width:' + depth.midPct + '%" title="중경 ' + depth.midPct + '%"></span><span class="ai-lay far" style="width:' + depth.farPct + '%" title="원경·하늘 ' + depth.farPct + '%"></span></div>';
      h += '<ul class="ai-depth-list">' +
        '<li><b>근경</b> ' + depth.nearPct + '% · <b>중경</b> ' + depth.midPct + '% · <b>원경</b> ' + depth.farPct + '%</li>' +
        '<li><b>원근 기울기</b> ' + (depth.perspective >= 0 ? '+' : '') + depth.perspective + ' · <b>깊이 대비</b> ' + depth.contrast + '</li>' +
        '<li><b>중심 근접도</b> ' + (depth.centerDelta >= 0 ? '+' : '') + depth.centerDelta + ' · <b>레이어 경계</b> ' + depth.seam + '</li>' +
        (depth.hotspot ? '<li><b>가까운 영역 무게중심</b> (' + Math.round(depth.hotspot.x * 100) + '%, ' + Math.round(depth.hotspot.y * 100) + '%) · ' + depth.hotspot.areaPct + '%</li>' : '') +
        (depth.subjectLift != null ? '<li><b>피사체 깊이 분리</b> ' + (depth.subjectLift >= 0 ? '+' : '') + depth.subjectLift + ' (피사체가 배경보다 ' + (depth.subjectLift >= 0 ? '가까움' : '멂') + ')</li>' : '') +
        '<li class="mono">' + (depth.ms || 0) + 'ms' + (depth.loadMs ? ' · 로드 ' + depth.loadMs + 'ms' : '') + '</li></ul>';
      h += '</div></div>';
    }
    if (clip) {
      h += '<div class="ai-sem">';
      h += '<p class="ai-sem-impr"><b>인상</b> — ' + esc(clip.imp.light ? clip.imp.light.ko : '—') + ' 빛 · ' + esc(clip.imp.comp ? clip.imp.comp.ko : '—') + ' · ' + esc(clip.imp.color ? clip.imp.color.ko : '—') + ' 색감</p>';
      h += '<p class="ai-sem-mood"><b>분위기</b> — ' + (clip.moods || []).map(function (m) { return esc(m.ko) + ' ' + Math.round(m.p * 100) + '%'; }).join(' · ') + '</p>';
      h += '<p class="ai-sem-row"><span class="ai-sem-chip">전문가 인상 ' + Math.round(clip.pro * 100) + '%</span><span class="ai-sem-chip">스냅 느낌 ' + Math.round(clip.amateur * 100) + '%</span>' +
        '<span class="ai-sem-chip">빛 ' + Math.round(clip.lightGood * 100) + '%</span><span class="ai-sem-chip">구도 ' + Math.round(clip.compGood * 100) + '%</span>' +
        '<span class="ai-sem-chip">장르 ' + esc(clip.imp.genre ? clip.imp.genre.ko : '—') + ' ' + Math.round((clip.imp.genre ? clip.imp.genre.p : 0) * 100) + '%</span>' +
        '<span class="ai-sem-chip">독창성 ' + esc(clip.imp.original ? clip.imp.original.ko : '—') + '</span></div>';
      h += '<p class="ai-sem-note">CLIP zero-shot(사전 계산 텍스트 프롬프트 78개 · 그룹별 softmax)의 의미 해석 — 미학 점수의 정답이 아니라 참고 신호입니다.</p>';
      h += '</div>';
    }
    box.innerHTML = h;
    if (depth && cached && cached.map) {
      var cv = document.getElementById('dDepthCanvas');
      if (cv) {
        var cx = cv.getContext('2d');
        var img = cx.createImageData(64, 64);
        for (var i = 0; i < 64 * 64; i++) {
          var v = cached.map[i];
          // 가까울수록 밝고 따뜻하게(amber), 멀수록 어둡고 파랗게
          img.data[i * 4] = Math.min(255, 40 + v * 0.95);
          img.data[i * 4 + 1] = Math.min(255, 30 + v * 0.72);
          img.data[i * 4 + 2] = Math.min(255, 60 + (255 - v) * 0.55);
          img.data[i * 4 + 3] = 255;
        }
        cx.putImageData(img, 0, 0);
      }
    }
  }
  function countAIDeep() {
    /* 상세 카드의 깊이·시맨틱 준비 상태 표시(간단 카운트) */
  }

  /* v18: 깊이 + CLIP 시맨틱을 상세를 열 때 백그라운드 계산 (캐시 LRU 8 · heavy 워커 직렬) */
  function maybeDeep(id, raw) {
    if (!window.PSAIVision || !window.PSAIVision.deepFor || !id) return;
    if (detail) { if (detail._deepFor === id) return; detail._deepFor = id; }
    if (window.PSAIVision.cachedDeep && window.PSAIVision.cachedDeep(id)) { try { renderDetailAiDeep(detail && detail.id === id ? photoById(id) : null, null, raw); } catch (e0) {} return; }
    if (raw && raw.aiDepth && raw.aiDepth.ok && raw.aiClip && raw.aiClip.ok) return;   // 이미 저장된 요약 있음(맵은 캐시에 없음)
    setTimeout(function () {
      if (!detail || detail.id !== id) return;
      window.PSAIVision.deepFor(id).then(function (r) {
        if (!r || !r.ok) return;
        if (detail && detail.id === id) { try { renderDetail(); } catch (e1) {} }
      }).catch(function () {});
    }, 120);
  }

  /* 상세를 열 때 사진 1장만 세그멘테이션 요약을 백그라운드 계산 (마스크·비평에 활용, 캐시됨) */
  function maybeSegment(id, raw) {
    if (!window.PSAIVision || !window.PSAIVision.masksFor || !id) return;
    if (detail) { if (detail._segFor === id) return; detail._segFor = id; }
    if (window.PSAIVision.cachedMasks && window.PSAIVision.cachedMasks(id)) return;
    if (raw && raw.aiSeg && raw.aiSeg.ok) return;   // 요약은 있는데 마스크 캐시가 없으면 마스크 탭에서 계산
    setTimeout(function () {
      if (!detail || detail.id !== id) return;
      window.PSAIVision.masksFor(id).then(function (r) {
        if (!r || !r.ok) return;
        if (detail && detail.id === id) { try { renderDetail(); } catch (e1) {} }
      }).catch(function () {});
    }, 350);
  }

  function renderRatingUI(photo) {
    if (!dom.dHeroRating) return;
    var cur = photo ? (Number(photo.rating) || 0) : 0;
    var h = '';
    for (var i = 1; i <= 5; i++) {
      h += '<button type="button" class="' + (i <= cur ? 'is-on' : '') + '" data-star="' + i + '" aria-label="별점 ' + i + '" aria-pressed="' + (i <= cur ? 'true' : 'false') + '"><svg class="glyph" aria-hidden="true"><use href="#glyph-star"></use></svg></button>';
    }
    dom.dHeroRating.innerHTML = h;
    dom.dHeroRating.setAttribute('data-rating', String(cur));
    if (dom.dHeroRating) dom.dHeroRating.style.display = photo ? '' : 'none';
  }

  function setRating(n) {
    if (!detail) return;
    var d = getData(detail.id);
    if (!d || !d.photo) { toast('저장된 기록에서는 별점을 남길 수 없어요'); return; }
    var p = d.photo;
    var next = (Number(p.rating) || 0) === n ? 0 : n;
    p.rating = next;
    persistPhoto(p);
    renderRatingUI(p);
    refreshDetailCritique();
    toast(next ? ('별점 ' + next + '점을 남겼어요') : '별점을 지웠어요');
  }

  function refreshDetailCritique() {
    if (!detail || !dom.dCritiqueCard) return;
    var d = getData(detail.id); if (!d) return;
    var photo = d.photo, rec = d.rec;
    var raw = photo ? photo.raw : rec.raw;
    var genre = photo ? genreOfPhoto(photo) : genreOfRecord(rec);
    var scores = photo ? photo.scores : scoreFor(raw, genre);
    var recipe = (photo && photo.recipe) ? photo.recipe : (E.buildRecipe ? E.buildRecipe(raw, scores) : []);
    var diag = photo ? photo.diag : E.diagnose(raw, scores);
    var expert = (scores && scores.expert) || (E.expertComment ? E.expertComment(raw, scores) : null);
    renderDetailCritique(photo, rec, raw, scores, recipe, expert, genre, diag);
  }

  function renderFilmstrip() {
    if (!dom.dFilmstrip || !detail) return;
    var list = detail.list || [detail.id];
    if (list.length < 2) { dom.dFilmstrip.innerHTML = ''; return; }
    var h = '';
    for (var i = 0; i < list.length; i++) {
      var dd = getData(list[i]);
      var thumb = dd && dd.photo ? dd.photo.thumb : '';
      if (!thumb) continue;
      h += '<button type="button" data-fid="' + esc(list[i]) + '" class="' + (list[i] === detail.id ? 'is-on' : '') + '" aria-label="' + esc((dd.photo && dd.photo.name) || '사진') + '"><img src="' + esc(thumb) + '" alt="" loading="lazy" decoding="async"></button>';
    }
    dom.dFilmstrip.innerHTML = h;
  }

  /* ---- 100% 줌 (더블탭 · 핀치 · 드래그 팬) ----
   * 100% = 보관 미리보기 픽셀 1:1 (앱은 원본 대신 ≤1080px 미리보기를 보관하므로 기준은 미리보기다). */
  function detailOneToOne() {
    var w = dom.dImg && dom.dImg.naturalWidth ? dom.dImg.naturalWidth : 0;
    var fw = dom.dFrame && dom.dFrame.clientWidth ? dom.dFrame.clientWidth : 0;
    if (!w || !fw) return 2;
    return Math.max(1, w / fw);
  }
  function detailZoomApply() {
    if (!detail) return;
    var z = Number(detail.zoom) || 1;
    var on = z > 1.01;
    if (dom.dViewer) dom.dViewer.classList.toggle('is-zoom', on);
    var tr = on ? ('translate(' + Math.round(detail.zx * 10) / 10 + 'px,' + Math.round(detail.zy * 10) / 10 + 'px) scale(' + Math.round(z * 1000) / 1000 + ')') : '';
    if (dom.dImg) dom.dImg.style.transform = tr;
    if (dom.lrToneCanvas) dom.lrToneCanvas.style.transform = tr;
    if (dom.dZoomBtn) { dom.dZoomBtn.classList.toggle('is-on', on); dom.dZoomBtn.setAttribute('aria-pressed', on ? 'true' : 'false'); }
    var chip = document.getElementById('dZoomChip');
    if (chip) {
      chip.hidden = !on;
      var p = on ? Math.round(z / detailOneToOne() * 100) : 100;
      chip.textContent = (p >= 600 ? '600+' : String(p)) + '%';
    }
  }
  function detailZoomClamp() {
    if (!detail || !dom.dFrame) return;
    var z = detail.zoom || 1;
    var W = dom.dFrame.clientWidth || 1, H = dom.dFrame.clientHeight || 1;
    var maxX = (z - 1) * W, maxY = (z - 1) * H;
    detail.zx = Math.max(-maxX, Math.min(0, detail.zx));
    detail.zy = Math.max(-maxY, Math.min(0, detail.zy));
  }
  function detailZoomReset() {
    if (!detail) return;
    detail.zoom = 1; detail.zx = 0; detail.zy = 0;
    detailZoomApply();
  }
  function detailZoomAt(zoom, px, py) {
    if (!detail || !dom.dFrame) return;
    var W = dom.dFrame.clientWidth || 1, H = dom.dFrame.clientHeight || 1;
    var oldZ = detail.zoom || 1;
    var ratio = zoom / oldZ;
    // (px,py) 는 프레임 기준 좌표 — 그 지점이 그대로 보이도록 이동값을 보정
    detail.zx = px - (px - detail.zx) * ratio;
    detail.zy = py - (py - detail.zy) * ratio;
    detail.zoom = zoom;
    detailZoomClamp();
    detailZoomApply();
  }
  function detailZoomToggle(px, py) {
    if (!detail) return;
    if ((detail.zoom || 1) > 1.01) { detailZoomReset(); return; }
    var one = Math.min(6, Math.max(1.6, detailOneToOne()));
    detail.zoom = one; detail.zx = 0; detail.zy = 0;
    detail.zx = -(px || 0) * (one - 1); detail.zy = -(py || 0) * (one - 1);
    detailZoomClamp(); detailZoomApply();
  }

  /* ---------------- v16: 상세 첫 화면 히어로 코멘트 ---------------- */
  function renderDetailHero(photo, rec, raw, scores, recipe, expert, genre, diag) {
    if (!dom.dHeroScore) return;
    var id = photo ? photo.id : (rec && rec.id);
    var total = SD(scores.total);
    dom.dHeroScore.textContent = String(total);
    dom.dHeroScore.className = 'd-hero-score mono grade-' + scores.grade;
    dom.dHeroGrade.textContent = scores.grade + '등급';
    dom.dHeroGrade.className = 'd-hero-grade grade-' + scores.grade;
    dom.dHeroGenre.textContent = genreLabel(genre);
    var subtags = (raw && Array.isArray(raw.subtags)) ? raw.subtags : [];
    var aiV = (raw && raw.aiVision && raw.aiVision.ok) ? raw.aiVision : null;
    var sceneTag = (subtags && subtags[0]) ||
      (aiV && aiV.sceneTags && aiV.sceneTags[0] ? aiV.sceneTags[0].tag : '') ||
      (aiV && aiV.top5 && aiV.top5[0] ? String(aiV.top5[0].label).split(',')[0] : '') || '장면 태그 없음';
    dom.dHeroScene.textContent = sceneTag;

    var gi = (E.gradeInfo ? E.gradeInfo(scores.grade) : { title: '' });
    var st0 = (expert && expert.strengths && expert.strengths[0]) ? expert.strengths[0].split(' — ')[0] : '';
    var fix0 = (recipe && recipe[0]) ? recipe[0].title : '';
    dom.dHeroLine.textContent = scores.grade + '등급 ' + total + '점 · ' + (gi.title || '') + (st0 ? ' · 강점 ' + st0 : '') + (fix0 ? ' · 보완 ' + fix0 : '');

    var metaForSum = { id: id, name: (photo && photo.name) || (rec && rec.name) || '', raw: raw, scores: scores, burstGroup: photo ? photo.burstGroup : null };
    var sum = (window.PSCompareMetrics && window.PSCompareMetrics.summary)
      ? window.PSCompareMetrics.summary(metaForSum, state.photos.map(bridgePhoto)) : null;
    var parts = [];
    if (expert && expert.strengths && expert.strengths.length) parts.push(expert.strengths.slice(0, 2).join(' / ') + '.');
    var aiBits = [];
    if (aiV) {
      if (aiV.mainObjects && aiV.mainObjects.length) aiBits.push('객체 ' + aiV.mainObjects.slice(0, 3).map(function (o) { return (o.labelKo || o.label) + (o.count > 1 ? '×' + o.count : ''); }).join(', '));
      else aiBits.push('객체 검출 없음');
      if (aiV.persons) aiBits.push('인물 ' + aiV.persons + '명');
      if (aiV.occupancy != null) aiBits.push('화면 점유율 ' + aiV.occupancy + '%');
      if (aiV.sceneTags && aiV.sceneTags.length) aiBits.push('장면 ' + aiV.sceneTags.slice(0, 2).map(function (t) { return t.tag; }).join('·'));
    } else if (raw && raw.aiFace && raw.aiFace.ok) {
      aiBits.push('YuNet 얼굴 ' + raw.aiFace.count + '명');
    }
    if (aiBits.length) parts.push('온디바이스 AI — ' + aiBits.join(' · ') + '.');
    if (sum) {
      var e = sum.ext, r = sum.rel;
      parts.push('확장 지표 — 분리도 ' + e.separation + ' · 미시 대비 ' + e.micro + ' · DR 활용 ' + e.drUse + '% · 색조 조화 ' + e.harmony + ' · 노이즈 σ' + e.noiseSigma + '.');
      var relTxt = '장르(' + genreLabel(genre) + ') 평균 ' + r.genreAvg + '점 대비 ' + (r.vsGenre >= 0 ? '+' : '') + r.vsGenre + '점 · 백분위 ' + r.percentile + '% · 전체 ' + r.rank + '위/' + r.count + '장';
      if (r.rel && r.rel.delta != null) {
        relTxt += ' · ' + (r.rel.refKind === 'burst' ? '연사 베스트' : '유사 컷') + ' 대비 ' + (r.rel.delta >= 0 ? '+' : '') + r.rel.delta + '점';
        if (r.rel.strengthLabel && r.rel.strengthDelta != null) relTxt += ' (' + r.rel.strengthLabel + ' +' + r.rel.strengthDelta + ')';
        if (r.rel.weakLabel && r.rel.weakDelta != null) relTxt += ' · 약점 ' + r.rel.weakLabel + ' ' + r.rel.weakDelta;
      }
      parts.push(relTxt + '.');
    }
    dom.dHeroDetail.textContent = parts.join(' ') || '코멘트를 만들 지표가 부족해요.';

    var fixes = [];
    if (recipe && recipe.length) {
      recipe.slice(0, 3).forEach(function (r, i) {
        var act = String(r.action || '');
        if (act.length > 46) act = act.slice(0, 45) + '…';
        fixes.push({ t: r.title || '', a: act });
      });
    } else if (expert && expert.fixes && expert.fixes.length) {
      expert.fixes.slice(0, 3).forEach(function (fline) {
        var s0 = String(fline).replace(/^\d+\.\s*/, '');
        fixes.push({ t: '', a: s0.length > 64 ? s0.slice(0, 63) + '…' : s0 });
      });
    }
    dom.dHeroFixes.innerHTML = fixes.length
      ? fixes.map(function (f, i) {
          return '<li class="d-hero-fix"><span class="fh-num">' + (i + 1) + '</span><span class="fh-body"><b>' + esc(f.t) + '</b>' + (f.t ? ' — ' : '') + esc(f.a) + '</span></li>';
        }).join('')
      : '<li class="d-hero-fix"><span class="fh-body">보완할 항목이 없어요 — 아주 좋은 컷이에요</span></li>';

    var hasBurst = !!(photo && photo.burstGroup != null);
    dom.dHeroBurst.textContent = hasBurst ? '연사 비교' : '2장 비교';
  }

  /* ---------------- v16: 확장 지표 · 상대 비교 (상세 정보 영역) ---------------- */
  function renderDetailExt(photo, rec, raw, scores, genre) {
    if (!dom.dExtMetrics) return;
    var CM = window.PSCompareMetrics;
    var id = photo ? photo.id : (rec && rec.id);
    var meta = { id: id, name: (photo && photo.name) || (rec && rec.name) || '', raw: raw, scores: scores, burstGroup: photo ? photo.burstGroup : null };
    if (!CM) { dom.dExtMetrics.innerHTML = ''; return; }
    var s = CM.summary(meta, state.photos.map(bridgePhoto));
    var e = s.ext, r = s.rel;
    function barRow(label, score, valTxt) {
      if (score == null) return '<div class="ext-row"><span class="ext-l">' + esc(label) + '</span><span class="ext-n">—</span></div>';
      var cls = score >= 80 ? '' : (score >= 55 ? ' mid' : ' low');
      return '<div class="ext-row"><span class="ext-l">' + esc(label) + '</span>' +
        '<div class="ext-bar"><div class="ext-fill' + cls + '" style="width:' + Math.max(2, Math.min(100, score)) + '%"></div></div>' +
        '<span class="ext-n mono">' + esc(valTxt) + '</span></div>';
    }
    var h = '';
    h += barRow('피사체 분리도·보케', e.separation, e.separation + ' (sep ' + e.sepRatio + ')');
    h += barRow('미시 대비·텍스처 선예도', e.micro, e.micro + ' (mc ' + e.microRaw + ')');
    h += barRow('동적 범위 활용률', e.drUse, e.drUse + '%' + (e.drStops != null ? ' · ' + e.drStops + '스톱' : ''));
    h += barRow('색조 조화도', e.harmony, String(e.harmony));
    h += barRow('팔레트 엔트로피', e.paletteEntropy, e.paletteEntropy + '%');
    h += barRow('노이즈 억제', e.noiseScore, e.noiseScore + ' (σ' + e.noiseSigma + ')');
    h += barRow('화면 점유율', e.occupancy, e.occupancy == null ? '—' : e.occupancy + '%');
    h += barRow('얼굴·구도 균형', e.balance, e.balance == null ? '—' : String(e.balance));
    h += '<div class="ext-row ext-text"><span class="ext-l">주요 객체</span><span class="ext-v">' + esc(e.objectsText) + (e.persons != null ? ' · 인물 ' + e.persons + '명' : '') + (e.sceneText ? ' · 장면 ' + esc(e.sceneText) : '') + '</span></div>';
    dom.dExtMetrics.innerHTML = h;
    if (dom.dExtMeta) dom.dExtMeta.textContent = '온디바이스 AI ' + (raw && raw.aiVision && raw.aiVision.ok ? raw.aiVision.engine : '대기') + ' · 확장 비교 엔진 v16';
    var rel = '';
    rel += '<span class="ext-chip">전체 ' + r.rank + '위 / ' + r.count + '장</span>';
    rel += '<span class="ext-chip">장르(' + esc(genreLabel(genre)) + ') 평균 ' + r.genreAvg + '점 대비 <b>' + (r.vsGenre >= 0 ? '+' : '') + r.vsGenre + '점</b></span>';
    rel += '<span class="ext-chip">장르 백분위 <b>' + r.percentile + '%</b> (' + r.genreCount + '장)</span>';
    if (r.rel && r.rel.delta != null) {
      rel += '<span class="ext-chip">' + (r.rel.refKind === 'burst' ? '연사 베스트' : '유사 컷') + ' 대비 <b>' + (r.rel.delta >= 0 ? '+' : '') + r.rel.delta + '점</b>' +
        (r.rel.strengthLabel ? ' · 강점 ' + esc(r.rel.strengthLabel) + ' +' + r.rel.strengthDelta : '') +
        (r.rel.weakLabel ? ' · 약점 ' + esc(r.rel.weakLabel) + ' ' + r.rel.weakDelta : '') + '</span>';
    } else {
      rel += '<span class="ext-chip">연사·유사 컷 비교 대상 없음</span>';
    }
    if (dom.dExtRel) dom.dExtRel.innerHTML = rel;
  }

  /* ---------------- v16: 설정 — 저장소 관리 ---------------- */
  function fmtBytesShort(n) {
    n = Number(n) || 0;
    if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB';
    if (n < 1024 * 1024 * 1024) return (Math.round(n / 1024 / 1024 * 10) / 10) + ' MB';
    return (Math.round(n / 1024 / 1024 / 1024 * 100) / 100) + ' GB';
  }
  async function renderStorageCard(showToast) {
    if (!dom.storPhotos) return;
    dom.storPhotos.textContent = state.photos.length + '장 (분석 완료)';
    var thumbMem = 0; state.photos.forEach(function (p) { thumbMem += (p.thumbBlob && p.thumbBlob.size) || 0; });
    var viewMem = 0; state.photos.forEach(function (p) { viewMem += p._previewSize || 0; });
    var thumbN = 0, viewN = 0, thumbB = 0, viewB = 0;
    try {
      if (state.dbAvailable && IDB && IDB.getAllThumbs) {
        var ths = await IDB.getAllThumbs();
        thumbN = ths.length; ths.forEach(function (t) { thumbB += (t && t.blob && t.blob.size) || 0; });
      }
      if (state.dbAvailable && IDB && IDB.getAllViews) {
        var vws = await IDB.getAllViews();
        viewN = vws.length; vws.forEach(function (v) { viewB += (v && v.blob && v.blob.size) || 0; });
      }
    } catch (eS) {}
    dom.storThumbs.textContent = (thumbN || state.photos.length) + '개 · ' + fmtBytesShort(Math.max(thumbB, thumbMem));
    dom.storViews.textContent = viewN + '개 · ' + fmtBytesShort(Math.max(viewB, viewMem)) + (state.blobQueue.length ? ' (백그라운드 저장 ' + state.blobQueue.length + '장 대기)' : '');
    var estTxt = '—', used = 0, quota = 0;
    try {
      if (navigator.storage && navigator.storage.estimate) {
        var est = await navigator.storage.estimate();
        used = est.usage || 0; quota = est.quota || 0;
        estTxt = fmtBytesShort(used) + ' / ' + fmtBytesShort(quota);
      }
    } catch (eE) {}
    dom.storEstimate.textContent = estTxt;
    if (dom.storUsageTag) dom.storUsageTag.textContent = quota ? ('저장소 ' + fmtBytesShort(used) + ' · 미리보기 ' + fmtBytesShort(Math.max(viewB, viewMem))) : ('IndexedDB ' + (state.dbAvailable ? '사용 가능' : '사용 불가'));
    if (dom.storLog && showToast) dom.storLog.textContent = '저장소 사용량을 새로 쟀어요 — 사진 ' + state.photos.length + '장 · 미리보기 ' + viewN + '개';
  }
  async function cleanPreviewCache() {
    var n = 0;
    if (state.dbAvailable && IDB && IDB.clearViews) { try { await IDB.clearViews(); n = state.photos.length; } catch (e) {} }
    state.photos.forEach(function (p) { p._previewBlob = null; p._previewSize = 0; p._previewW = 0; p._previewH = 0; });
    if (dom.storLog) dom.storLog.textContent = '미리보기 캐시를 비웠어요 — 점수·메모·앨범은 그대로이고, 사진을 열면 360px 썸네일로 보여요';
    await renderStorageCard(false);
    toast('미리보기 캐시만 비웠어요 (점수·메모는 유지)');
  }
  var storClearArm = 0;
  async function confirmClearAllFromStorage() {
    if (storClearArm) { clearTimeout(storClearArm); storClearArm = 0; } else {
      storClearArm = setTimeout(function () { storClearArm = 0; if (dom.storCleanAll) dom.storCleanAll.textContent = '기록·썸네일 전체 비우기'; }, 4000);
      if (dom.storCleanAll) dom.storCleanAll.textContent = '한 번 더 누르면 전부 삭제';
      if (dom.storLog) dom.storLog.textContent = '한 번 더 누르면 IndexedDB의 사진 기록·썸네일·미리보기를 모두 지웁니다 (되돌릴 수 없음)';
      return;
    }
    if (dom.storCleanAll) dom.storCleanAll.textContent = '기록·썸네일 전체 비우기';
    if (state.busy) { toast('분석 중에는 비울 수 없어요'); return; }
    state.photos.forEach(function (p) { if (p.thumb) { try { URL.revokeObjectURL(p.thumb); } catch (e) {} } });
    state.photos = []; state.burstGroups = []; state.viewIds = []; state.folderFilter = 'all'; state.albumFilter = 'all';
    setSelectMode(false); folderSig = ''; dom.grid.innerHTML = '';
    if (detail) closeDetail(); if (burstView) closeBurstSheet();
    resetImportReport(); await clearStore(); updateRecCount(); updateWorkspaceVisibility(); applyView(); refreshInstaLocal();
    if (dom.storLog) dom.storLog.textContent = '기록·썸네일·미리보기를 모두 비웠어요';
    await renderStorageCard(false);
    toast('저장된 사진 기록을 모두 비웠어요');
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
    dom.dTotal.textContent = String(SD(scores.total));
    dom.dGrade.textContent = scores.grade;
    dom.dBigScore.className = 'big-score grade-' + scores.grade;

    var gi = E.gradeInfo(scores.grade);
    var giTxt = gi.range + ' ' + gi.title + ' — ' + gi.desc;
    if (scores.appliedCap != null) giTxt += ' · 상한 ' + SD(scores.appliedCap) + '점 적용';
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
        var dT = dSD(photo.scores.total - bestP.scores.total);
        var dS = dSD(photo.scores.sharp - bestP.scores.sharp);
        var dE = dSD(photo.scores.exposure - bestP.scores.exposure);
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
        '<span class="m-val">' + SD(v) + '</span>' +
        '<span class="m-detail">가중치 ' + wtxt + ' · 세부 ' + sub.length + '항목</span>' +
        '</div>';
      if (sub.length) {
        mh += '<ul class="subs">';
        sub.forEach(function (it) {
          var icls = subFillClass(it.score);
          mh += '<li class="sub">' +
            '<div class="sub-top"><span class="sub-label">' + esc(it.label) + '</span><span class="sub-val ' + icls + '">' + SD(it.score) + '</span></div>' +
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

    // v16: 첫 뷰포트 핵심 코멘트(점수·등급·장면 배지 + 1줄 총평 + AI 상세 코멘트 + 보완점 TOP 3 + 바로 실행)
    try { renderDetailHero(photo, rec, raw, scores, recipe, expert, genre, diag); } catch (eHero) { if (window.console) console.warn('hero render', eHero); }
    try { renderDetailExt(photo, rec, raw, scores, genre); } catch (eExt) { if (window.console) console.warn('ext render', eExt); }
    // v17: 구조화 AI 비평 카드 · 별점 · 필름스트립 · 세그멘테이션(온디맨드)
    try { renderDetailCritique(photo, rec, raw, scores, recipe, expert, genre, diag); } catch (eCr) { if (window.console) console.warn('critique', eCr); }
    try { renderRatingUI(photo); } catch (eRt) {}
    try { renderFilmstrip(); } catch (eFs) {}
    try { if (photo) maybeSegment(photo.id, raw); } catch (eSg) {}
    try { if (photo) maybeDeep(photo.id, raw); } catch (eDp) {}
    try { if (photo) renderDetailAiDeep(photo, rec, raw); } catch (eDp2) {}
    if (detail._zoomFor !== detail.id) { detail._zoomFor = detail.id; detail.zoom = 1; detail.zx = 0; detail.zy = 0; try { detailZoomApply(); } catch (eZ) {} }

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
      sum += r.scores ? SD(r.scores.total) : 0;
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
        '<div class="rec-score grade-' + sc.grade + '"><span class="sn">' + SD(sc.total) + '</span><span class="gr">' + sc.grade + '</span></div>' +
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
        SD(sc.total), sc.grade, gradeLine(sc.grade),
        SD(sc.sharp), SD(sc.exposure), SD(sc.composition), SD(sc.color), SD(sc.wb), sc.mood != null ? SD(sc.mood) : '',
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
        lines.push('[' + SD(p.scores.total) + '점 ' + p.scores.grade + '] ' + p.name + ' — ' + genreLabel(gid) + (p.genreManual ? ' (수동)' : '') + ' · 자동 ' + genreLabel(autoGenreOf(p.raw)) + ' ' + autoConfOf(p.raw) + '%');
        if (p.folder) lines.push('  폴더: ' + p.folder);
        if (p.raw && p.raw.subtags && p.raw.subtags.length) lines.push('  자동 서브태그: ' + p.raw.subtags.join(', '));
        if (p.burstGroup != null) lines.push('  연사 그룹: ' + (p.burstGroup + 1) + '번 · ' + p.burstSize + '장 중 ' + p.burstRankInGroup + '위' + (p.burstBest ? ' (추천 1등)' : ''));
        lines.push('  등급기준: ' + gradeLine(p.scores.grade));
        lines.push('  세부점수: 초점 ' + SD(p.scores.sharp) + ' · 노출 ' + SD(p.scores.exposure) + ' · 구도 ' + SD(p.scores.composition) + ' · 색감 ' + SD(p.scores.color) + ' · 색온도 ' + SD(p.scores.wb) + ' · 감성 ' + (p.scores.mood != null ? SD(p.scores.mood) : '—'));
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
          lines.push('  구도 30지표 — 강점: ' + (c30.strengths || []).map(function (it) { return it.label + ' ' + SD(it.score); }).join(', ') + ' / 개선: ' + ((c30.improvements && c30.improvements.length) ? c30.improvements.map(function (it) { return it.label + ' ' + SD(it.score); }).join(', ') : '없음'));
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
        var dT = best ? dSD(p.scores.total - best.scores.total) : 0;
        var dS = best ? dSD(p.scores.sharp - best.scores.sharp) : 0;
        var dE = best ? dSD(p.scores.exposure - best.scores.exposure) : 0;
        var delta = p.burstBest ? '그룹 베스트' :
          ('종합 ' + (dT > 0 ? '+' : '') + dT + ' · 초점 ' + (dS > 0 ? '+' : '') + dS + ' · 노출 ' + (dE > 0 ? '+' : '') + dE);
        h += '<div class="bcard' + (p.burstBest ? ' is-best' : '') + '" role="button" tabindex="0" data-id="' + esc(p.id) + '" data-group="' + x.i + '" aria-label="' + esc(p.name + ' · ' + SD(p.scores.total) + '점 ' + p.scores.grade + (p.burstBest ? ' · 추천 1등' : '')) + '">' +
          '<div class="bthumb"><img src="' + p.thumb + '" alt="" loading="lazy" decoding="async" draggable="false">' +
          '<span class="bscore">' + SD(p.scores.total) + ' ' + p.scores.grade + '</span>' +
          (p.burstBest ? '<span class="bbest">추천 1등</span>' : '') + '</div>' +
          '<div class="bbody"><p class="bname">' + esc(p.name) + '</p>' +
          '<p class="bdelta">' + delta + '</p>' +
          '<p class="bmeta">초점 ' + SD(p.scores.sharp) + ' · 노출 ' + SD(p.scores.exposure) + ' · 구도 ' + SD(p.scores.composition) + ' · 색감 ' + SD(p.scores.color) + '</p></div></div>';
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
        dom.ruleSlider.min = String(mode && mode.min != null ? mode.min : -100);
        dom.ruleSlider.max = String(mode && mode.max != null ? mode.max : 200);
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

  function dispatchInsightsShow() {
    try { window.dispatchEvent(new CustomEvent('ps-tool-shown', { detail: { tool: 'gearstats' } })); } catch (e1) {}
    try { window.dispatchEvent(new CustomEvent('ps-tool-shown', { detail: { tool: 'insights' } })); } catch (e2) {}
  }

  function switchTab(tab) {
    if (tab === 'editor') { return openEditorTab(); }
    state.tab = tab;
    var isAnalyze = tab === 'analyze', isStudio = tab === 'studio', isRecords = tab === 'records', isInsta = tab === 'insta';
    var isReport = tab === 'report', isSettings = tab === 'settings', isInsights = tab === 'insights';
    var isAnalysisGroup = isReport || isInsta || isRecords || isInsights;   // v16: 분석 그룹(성장 그래프·리포트·장비·인사이트)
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
        b.setAttribute('aria-selected', on ? 'true' : 'false');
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
    if (dom.viewInsights) dom.viewInsights.hidden = !isInsights;
    dom.viewRecords.hidden = !isRecords;
    if (isRecords) { renderRecords(); if (window.PSInstaAnalysis && window.PSInstaAnalysis.onShow) { try { window.PSInstaAnalysis.onShow(); } catch (e0) {} } }
    else if (isAnalyze) applyView();
    else if (isReport) { if (window.PSReport && window.PSReport.onShow) { try { window.PSReport.onShow(); } catch (eR) {} } }
    else if (isInsights) { dispatchInsightsShow(); }
    else if (isSettings) { if (window.PSFirebase && window.PSFirebase.onShow) { try { window.PSFirebase.onShow(); } catch (eS) {} } renderStorageCard(); }
    else if (isInsta) {
      if (INSTA && INSTA.onShow) { try { INSTA.onShow(); } catch (e) {} }
      if (window.PSInstaAnalysis && window.PSInstaAnalysis.onShow) { try { window.PSInstaAnalysis.onShow(); } catch (e1) {} }
      // v16: 연간 결산(잔디 히트맵)은 성장 그래프 세그먼트 하단에 있다
      try { window.dispatchEvent(new CustomEvent('ps-tool-shown', { detail: { tool: 'recap' } })); } catch (e2) {}
    }
    else if (isStudio && window.PhotoStudio && window.PhotoStudio.onShow) {
      try { window.PhotoStudio.onShow(); } catch (e) {}
    }
    try { window.scrollTo(0, 0); } catch (e3) {}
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
    if (dom.tabReport) dom.tabReport.addEventListener('click', function () { switchTab('insta'); });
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
    /* v16: 라이브러리 상단 핵심 액션 — 분석 중에도 항상 동작(Append Queue) */
    if (dom.libAddBtn) dom.libAddBtn.addEventListener('click', function () { dom.fileInput.click(); });
    if (dom.libFolderZipBtn) dom.libFolderZipBtn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (dom.libMenu) dom.libMenu.hidden = !dom.libMenu.hidden;
    });
    if (dom.libMenuFolder) dom.libMenuFolder.addEventListener('click', function () { dom.libMenu.hidden = true; dom.folderInput.click(); });
    if (dom.libMenuZip) dom.libMenuZip.addEventListener('click', function () { dom.libMenu.hidden = true; dom.zipInput.click(); });
    document.addEventListener('click', function (ev) {
      if (dom.libMenu && !dom.libMenu.hidden && !(ev.target.closest && ev.target.closest('#libActions'))) dom.libMenu.hidden = true;
    });
    if (dom.libDupBtn) dom.libDupBtn.addEventListener('click', function () {
      closeFilterSheet();
      var panel = document.getElementById('stPanelDup');
      if (!panel) return;
      panel.hidden = !panel.hidden;
      if (!panel.hidden) {
        try { window.dispatchEvent(new CustomEvent('ps-tool-shown', { detail: { tool: 'dup' } })); } catch (eD) {}
        try { panel.scrollIntoView({ block: 'start' }); } catch (eS) {}
      }
    });
    if (dom.libSearchBtn) dom.libSearchBtn.addEventListener('click', function () {
      closeFilterSheet();
      switchTab('insights');
      var card = document.getElementById('searchCard');
      if (card && card.scrollIntoView) { try { card.scrollIntoView({ block: 'start' }); } catch (eC) {} }
      setTimeout(function () { var q = document.getElementById('ibQ'); if (q) { try { q.focus(); } catch (eF) {} } }, 120);
    });

    /* v16: 상세 첫 화면 코멘트 카드의 바로 실행 버튼 */
    if (dom.dHeroEdit) dom.dHeroEdit.addEventListener('click', function () {
      var b = dom.dToolStrip ? dom.dToolStrip.querySelector('[data-dstrip="develop"]') : null;
      if (b) b.click();
      if (dom.lrTonePanel) { try { dom.lrTonePanel.scrollIntoView({ block: 'center' }); } catch (eE) {} }
    });
    if (dom.dHeroCritique) dom.dHeroCritique.addEventListener('click', function () {
      var c = document.getElementById('dCritiqueCard');
      if (c && c.scrollIntoView) { try { c.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (eC0) { try { c.scrollIntoView(); } catch (eC1) {} } }
    });
    if (dom.dHeroFrame) dom.dHeroFrame.addEventListener('click', function () {
      var b = dom.dToolStrip ? dom.dToolStrip.querySelector('[data-dstrip="frame"]') : null;
      if (b) b.click();
    });
    if (dom.dHeroBurst) dom.dHeroBurst.addEventListener('click', function () {
      if (!detail) return;
      if (detail.burstGroup != null) { openBurstSheet(detail.burstGroup); return; }
      var id = detail.id;
      closeDetail();
      if (state.tab !== 'studio') switchTab('studio');
      if (window.PSApp && window.PSApp.selectPhotos) window.PSApp.selectPhotos([id]);
      if (window.PhotoStudio && window.PhotoStudio.openTool) window.PhotoStudio.openTool('loupe');
      if (window.PSLoupe && window.PSLoupe.loadPhoto) { try { window.PSLoupe.loadPhoto('a', id); } catch (eL) {} }
      toast('연사 그룹이 없어 2장 비교 루페로 열었어요 — B 사진을 골라 주세요');
    });

    /* v16: 저장소 관리 카드 */
    if (dom.storRefresh) dom.storRefresh.addEventListener('click', function () { renderStorageCard(true); });
    if (dom.storCleanViews) dom.storCleanViews.addEventListener('click', function () { cleanPreviewCache(); });
    if (dom.storCleanAll) dom.storCleanAll.addEventListener('click', function () { confirmClearAllFromStorage(); });

    if (dom.addBtn) dom.addBtn.addEventListener('click', openAddSheet);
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
    // v17: 상세 뷰어 제스처 — 좌우 스와이프(확대 안 됨) · 핀치 줌 · 더블탭 100% · 확대 시 드래그 팬
    (function () {
      var sx = 0, sy = 0, tracking = false, moved = false;
      var pinch = null, lastTap = 0, lastTapX = 0, lastTapY = 0, mousePan = null;
      function framePt(clientX, clientY) {
        if (!dom.dFrame || !dom.dFrame.getBoundingClientRect) return { x: 0, y: 0 };
        var r = dom.dFrame.getBoundingClientRect();
        return { x: clientX - r.left, y: clientY - r.top };
      }
      function tdist(a, b) { return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); }
      dom.dViewer.addEventListener('touchstart', function (ev) {
        if (!detail) return;
        if (ev.touches && ev.touches.length === 2) {
          tracking = false;
          var mid = { clientX: (ev.touches[0].clientX + ev.touches[1].clientX) / 2, clientY: (ev.touches[0].clientY + ev.touches[1].clientY) / 2 };
          var pt = framePt(mid.clientX, mid.clientY);
          pinch = { d0: Math.max(1, tdist(ev.touches[0], ev.touches[1])), z0: detail.zoom || 1, zx0: detail.zx || 0, zy0: detail.zy || 0, px: pt.x, py: pt.y };
          return;
        }
        if (!ev.touches || ev.touches.length !== 1) { tracking = false; return; }
        tracking = true; moved = false;
        sx = ev.touches[0].clientX; sy = ev.touches[0].clientY;
      }, { passive: true });
      dom.dViewer.addEventListener('touchmove', function (ev) {
        if (!detail) return;
        if (ev.touches && ev.touches.length === 2 && pinch) {
          ev.preventDefault();
          var d = Math.max(1, tdist(ev.touches[0], ev.touches[1]));
          var z = Math.max(1, Math.min(6, pinch.z0 * d / pinch.d0));
          var ratio = z / pinch.z0;
          detail.zoom = z;
          detail.zx = pinch.px - (pinch.px - pinch.zx0) * ratio;
          detail.zy = pinch.py - (pinch.py - pinch.zy0) * ratio;
          detailZoomClamp(); detailZoomApply();
          moved = true;
          return;
        }
        if (tracking && ev.touches && ev.touches.length === 1) {
          var t = ev.touches[0];
          if ((detail.zoom || 1) > 1.01) {
            ev.preventDefault();
            detail.zx += t.clientX - sx; detail.zy += t.clientY - sy;
            sx = t.clientX; sy = t.clientY; moved = true;
            detailZoomClamp(); detailZoomApply();
          } else if (Math.abs(t.clientX - sx) > 12) { moved = true; }
        }
      }, { passive: false });
      dom.dViewer.addEventListener('touchend', function (ev) {
        if (!detail) return;
        if (pinch && ev.touches && ev.touches.length < 2) {
          pinch = null; tracking = false;
          if ((detail.zoom || 1) <= 1.01) detailZoomReset();
          return;
        }
        if (!tracking) return; tracking = false;
        var t = ev.changedTouches && ev.changedTouches[0];
        if (!t) return;
        var dx = t.clientX - sx, dy = t.clientY - sy;
        if ((detail.zoom || 1) > 1.01) return;   // 확대 중에는 스와이프 이동 안 함(팬만)
        if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.4) { detailGo(dx < 0 ? 1 : -1); return; }
        if (Math.abs(dx) < 12 && Math.abs(dy) < 12 && !moved) {
          var nowT = Date.now();
          if (nowT - lastTap < 340 && Math.abs(t.clientX - lastTapX) < 36 && Math.abs(t.clientY - lastTapY) < 36) {
            detail._lastTapTime = nowT; lastTap = 0;
            var pt = framePt(t.clientX, t.clientY);
            detailZoomToggle(pt.x, pt.y);
          } else { lastTap = nowT; lastTapX = t.clientX; lastTapY = t.clientY; }
        }
      }, { passive: true });
      dom.dViewer.addEventListener('touchcancel', function () { pinch = null; tracking = false; }, { passive: true });
      // 데스크톱: 더블클릭 100% 줌 + 확대 시 마우스 드래그 팬
      dom.dFrame.addEventListener('dblclick', function (ev) {
        if (!detail) return;
        if (Date.now() - (detail._lastTapTime || 0) < 700) return;
        var pt = framePt(ev.clientX, ev.clientY);
        detailZoomToggle(pt.x, pt.y);
      });
      dom.dFrame.addEventListener('pointerdown', function (ev) {
        if (!detail || ev.pointerType !== 'mouse' || (detail.zoom || 1) <= 1.01) return;
        mousePan = { x: ev.clientX, y: ev.clientY };
        dom.dFrame.classList.add('is-panning');
        try { dom.dFrame.setPointerCapture(ev.pointerId); } catch (e) {}
      });
      dom.dFrame.addEventListener('pointermove', function (ev) {
        if (!mousePan || !detail) return;
        detail.zx += ev.clientX - mousePan.x; detail.zy += ev.clientY - mousePan.y;
        mousePan.x = ev.clientX; mousePan.y = ev.clientY;
        detailZoomClamp(); detailZoomApply();
      });
      var endPan = function () { mousePan = null; if (dom.dFrame) dom.dFrame.classList.remove('is-panning'); };
      dom.dFrame.addEventListener('pointerup', endPan); dom.dFrame.addEventListener('pointercancel', endPan);
      if (dom.dZoomBtn) dom.dZoomBtn.addEventListener('click', function () {
        if (!detail) return;
        var r = dom.dFrame && dom.dFrame.getBoundingClientRect ? dom.dFrame.getBoundingClientRect() : { width: 0, height: 0 };
        detailZoomToggle(r.width / 2, r.height / 2);
      });
    })();
    if (dom.dFilmstrip) dom.dFilmstrip.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('button[data-fid]') : null;
      if (!b || !detail) return;
      var fid = b.getAttribute('data-fid');
      var idx = detail.list.indexOf(fid);
      if (idx === -1 || fid === detail.id) return;
      flushNote();
      detail.idx = idx; detail.id = fid; state.inspectId = fid;
      renderInspector(); dom.dBody.scrollTop = 0; renderDetail();
    });
    if (dom.dHeroRating) dom.dHeroRating.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('button[data-star]') : null;
      if (b) setRating(Number(b.getAttribute('data-star')) || 0);
    });
    window.addEventListener('ps-aiseg', function (ev) {
      if (detail && ev && ev.detail && ev.detail.photoId === detail.id) {
        try { refreshDetailCritique(); } catch (eR) {}
      }
    });
    window.addEventListener('ps-aideep', function (ev) {
      if (detail && ev && ev.detail && ev.detail.photoId === detail.id) {
        try { renderDetail(); } catch (eD1) {}
      }
    });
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
      var tag = (ev.target && ev.target.tagName) ? ev.target.tagName : '';
      var inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (ev.target && ev.target.isContentEditable);
      if (ev.key === 'Escape') { closeDetail(); }
      else if (ev.key === 'ArrowLeft' && !inField) { detailGo(-1); }
      else if (ev.key === 'ArrowRight' && !inField) { detailGo(1); }
      else if (!inField && !ev.metaKey && !ev.ctrlKey && !ev.altKey && ev.key >= '1' && ev.key <= '5') { setRating(Number(ev.key)); ev.preventDefault(); }
      else if (ev.key === '0' && !inField) { detailZoomReset(); }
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
      'dExpertBox', 'dExpertWhy', 'dExpertGood', 'dExpertFixes', 'dAlbumBox', 'dAlbums', 'dAlbumCount',
      'viewInsights', 'libAddBtn', 'libFolderZipBtn', 'libMenu', 'libMenuFolder', 'libMenuZip', 'libDupBtn', 'libSearchBtn',
      'dHeroScore', 'dHeroGrade', 'dHeroGenre', 'dHeroScene', 'dHeroLine', 'dHeroDetail', 'dHeroFixes', 'dHeroCritique', 'dHeroEdit', 'dHeroFrame', 'dHeroBurst',
      'dCritiqueCard', 'dHeroRating', 'dFilmstrip', 'dZoomBtn', 'dCompareLine',
      'dExtMeta', 'dExtMetrics', 'dExtRel', 'lrTonePanel',
      'storUsageTag', 'storPhotos', 'storThumbs', 'storViews', 'storEstimate', 'storRefresh', 'storCleanViews', 'storCleanAll', 'storLog'
    ].forEach(function (id) { dom[id] = $(id); });
  }

  function bridgePhoto(p) {
    return { id: p.id, name: p.name, folder: p.folder || '', w: p.w, h: p.h, scores: p.scores, exif: p.exif, raw: p.raw,
      burstGroup: p.burstGroup, burstBest: p.burstBest, burstSize: p.burstSize,
      override: p.override, selected: isSelected(p), rating: p.rating || 0, filmMeta: p.filmMeta || null,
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

  /* 비교 루페 등에서 쓰는 픽/제외 플래그 직접 설정 */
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

  /* 필름 스캔 메타(카메라·필름·ISO·현상소·촬영일)를 여러 사진에 한 번에 기록 — 하위 호환 API */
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
            /* v17: 화각·구도·색감 다양성 분석용 확장 통계 */
            comp30: (p.raw && p.raw.comp30 && p.raw.comp30.byKey) ? {
              structure: p.raw.comp30.structure, balance: p.raw.comp30.balance, hygiene: p.raw.comp30.hygiene, space: p.raw.comp30.space,
              k: (function (bk) {
                var out = {};
                ['thirds_h', 'thirds_v', 'thirds_nodes', 'phi_nodes', 'golden_spiral', 'center', 'sym_lr', 'sym_tb', 'leading_lines', 'negative_space', 'frame_in_frame', 'rhythm_pattern', 'edge_touch', 'headroom', 'subject_bg_sep', 'depth_layers', 'lead_room'].forEach(function (kk) { if (bk[kk] != null) out[kk] = Math.round(bk[kk]); });
                return out;
              })(p.raw.comp30.byKey)
            } : null,
            colorStats: (p.raw && p.raw.exposure) ? {
              mean: p.raw.exposure.mean, spread: p.raw.exposure.spread, clipHi: p.raw.exposure.clipHi, clipLo: p.raw.exposure.clipLo,
              noiseSigma: p.raw.exposure.noiseSigma,
              satMean: (p.raw.color && p.raw.color.satMean) || 0, oversat: (p.raw.color && p.raw.color.oversatPct) || 0,
              hueEntropy: (p.raw.color && p.raw.color.hueEntropy) || 0, hueTones: (p.raw.color && p.raw.color.hueTones) || 0,
              warmCast: (p.raw.wb && p.raw.wb.rbDev) || 0,
              timeBand: (hum && hum.colorMood && hum.colorMood.timeBand) || 'unknown',
              paletteEntropy: (window.PSCompareMetrics && window.PSCompareMetrics.summary) ? null : null
            } : null,
            ai: {
              persons: (p.raw && p.raw.aiVision && p.raw.aiVision.ok) ? p.raw.aiVision.persons : null,
              occupancy: (p.raw && p.raw.aiVision && p.raw.aiVision.ok) ? p.raw.aiVision.occupancy : null,
              sceneTags: (p.raw && p.raw.aiVision && p.raw.aiVision.ok && p.raw.aiVision.sceneTags) ? p.raw.aiVision.sceneTags.map(function (t) { return t.tag; }) : [],
              subjectPct: (p.raw && p.raw.aiSeg && p.raw.aiSeg.ok) ? p.raw.aiSeg.subjectPct : null,
              skyPct: (p.raw && p.raw.aiSeg && p.raw.aiSeg.ok) ? p.raw.aiSeg.skyPct : null,
              personPct: (p.raw && p.raw.aiSeg && p.raw.aiSeg.ok) ? p.raw.aiSeg.personPct : null
            },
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
      /* 모듈용 API — 루페·수평·컬러 매칭·장비 통계 등 */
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
      getLastZipExport: function () { return state.lastZipExport || null; },
      /* v16: 큐(Append) · 벤치마크 · 온디바이스 AI 상태 API */
      getQueueState: function () {
        return {
          active: state.queueActive, busy: state.busy, paused: state.paused,
          done: state.queueDone, failed: state.queueFailed, total: state.queueTotal,
          pending: state.queue.length, processing: state.queueProcessing, zipPending: state.zipPending,
          blobPending: state.blobQueue.length
        };
      },
      getLastBench: function () { return state.lastBench; },
      getAIVisionStatus: function () { return (window.PSAIVision && window.PSAIVision.status) ? window.PSAIVision.status() : null; },
      /* v17: 세그멘테이션 요약을 사진 raw 에 저장(마스크 픽셀은 메모리 캐시에만) */
      setAiSeg: function (photoId, summary) {
        var p = photoById(photoId);
        if (!p || !summary) return false;
        p.raw = p.raw || {};
        p.raw.aiSeg = summary;
        persistPhoto(p, { silent: true, bulk: true });
        return true;
      },
      /* v18: 깊이·CLIP 요약을 사진 raw 에 저장(64×64 깊이맵 픽셀은 메모리 캐시에만) */
      setAiDeep: function (photoId, summary) {
        var p = photoById(photoId);
        if (!p || !summary) return false;
        p.raw = p.raw || {};
        var changed = false;
        if (summary.depth && summary.depth.ok) { p.raw.aiDepth = summary.depth; changed = true; }
        if (summary.clip && summary.clip.ok) { p.raw.aiClip = summary.clip; changed = true; }
        if (!changed) return false;
        persistPhoto(p, { silent: true, bulk: true });
        return true;
      },
      getRating: function (id) { var p = photoById(id); return p ? (p.rating || 0) : 0; },
      renderStorageCard: renderStorageCard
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
