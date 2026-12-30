/* PhotoLrEditor (v14) — Adobe Lightroom Mobile 스타일 상세 편집기
 * - 상세 사진 보기 화면(#backdrop .lr-editor)의 하단 가로 스크롤 도구 스트립
 *   (자동 / 라이트 / LUT / 프레임 / 비교 / 정보)을 처리한다.
 * - 자동 · 라이트: 실제 픽셀 조정(레벨 자동 스트레치 · 노출 EV · 대비 · 따뜻함 · 채도)을
 *   #lrToneCanvas 미리보기에 적용하고 조정본 PNG 로 저장한다(CSS filter 아님).
 * - LUT · 프레임 · 비교: 해당 스튜디오 도구로 현재 사진을 넘겨 연다.
 * - 정보: 점수·EXIF·히스토그램 등 자세한 정보 영역(#dInfoWrap)을 펼친다.
 * - 외부 라이브러리 없음 · 이 기기 안에서만 계산. */
(function (root) {
  'use strict';

  var DEFAULTS = { auto: 0, ev: 0, contrast: 0, warm: 0, sat: 100 };
  var state = { photoId: null, tone: Object.assign({}, DEFAULTS), base: null, baseFor: null, stats: null, busy: false, lastSave: null };

  function $(id) { return document.getElementById(id); }
  function toast(msg) { try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast(msg); } catch (e) {} }
  function psAndroid() { try { return (typeof root.PSAndroid !== 'undefined' && root.PSAndroid) ? root.PSAndroid : null; } catch (e) { return null; } }
  function clamp255(x) { return x < 0 ? 0 : (x > 255 ? 255 : x); }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  /* ---------- 픽셀 조정 (순수 함수) ---------- */

  /* 자동 보정 파라미터: 밝기 분포의 2%·98% 지점을 흑백점으로 잡고 중간값을 0.5 에 맞춘다 */
  function autoParams(img) {
    var d = img.data, n = img.width * img.height;
    var hist = new Uint32Array(256);
    var i, p, y;
    for (i = 0, p = 0; i < n; i++, p += 4) {
      y = Math.round(0.2126 * d[p] + 0.7152 * d[p + 1] + 0.0722 * d[p + 2]);
      hist[y]++;
    }
    var lo = 0, hi = 255, cum = 0, targetLo = n * 0.02, targetHi = n * 0.98;
    for (y = 0; y < 256; y++) { cum += hist[y]; if (cum >= targetLo) { lo = y; break; } }
    cum = 0;
    for (y = 0; y < 256; y++) { cum += hist[y]; if (cum >= targetHi) { hi = y; break; } }
    if (hi <= lo + 6) { hi = Math.min(255, lo + 6); }
    // 스트레치 후 평균 밝기
    var sum = 0;
    for (y = 0; y < 256; y++) {
      if (!hist[y]) continue;
      var t = clamp((y - lo) / (hi - lo), 0, 1);
      sum += t * hist[y];
    }
    var mean = sum / n;
    var gamma = 1;
    if (mean > 0.02 && mean < 0.98) gamma = clamp(Math.log(0.52) / Math.log(mean), 0.72, 1.4);
    return { lo: lo, hi: hi, gamma: gamma, mean: mean };
  }

  /* ImageData 를 제자리에서 조정한다. opts: {tone, autoP} */
  function applyToneToImageData(img, tone, autoP) {
    var w = img.width, h = img.height, d = img.data, n = w * h;
    var a = clamp((tone.auto || 0) / 100, 0, 1);
    var lo = autoP ? autoP.lo * a : 0;
    var hi = autoP ? 255 - (255 - autoP.hi) * a : 255;
    var gamma = autoP ? 1 + (autoP.gamma - 1) * a : 1;
    var span = hi - lo || 1;
    var evK = Math.pow(2, Number(tone.ev) || 0);
    var cK = 1 + (Number(tone.contrast) || 0) / 100;
    var warm = (Number(tone.warm) || 0) * 0.0015;
    var satK = clamp((Number(tone.sat) == null ? 100 : Number(tone.sat)) / 100, 0, 2.5);
    var rK = evK * (1 + warm), bK = evK * (1 - warm);
    var i, p, r, g, b, y;
    for (i = 0, p = 0; i < n; i++, p += 4) {
      r = d[p]; g = d[p + 1]; b = d[p + 2];
      // 1) 자동 레벨 + 감마 (0~1 정규화 공간)
      if (a > 0) {
        r = Math.pow(clamp((r - lo) / span, 0, 1), gamma) * 255;
        g = Math.pow(clamp((g - lo) / span, 0, 1), gamma) * 255;
        b = Math.pow(clamp((b - lo) / span, 0, 1), gamma) * 255;
      }
      // 2) 노출 EV + 화이트밸런스(따뜻함)
      r *= rK; g *= evK; b *= bK;
      // 3) 대비 (128 중심)
      if (cK !== 1) { r = (r - 128) * cK + 128; g = (g - 128) * cK + 128; b = (b - 128) * cK + 128; }
      // 4) 채도
      if (satK !== 1) {
        y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = y + (r - y) * satK; g = y + (g - y) * satK; b = y + (b - y) * satK;
      }
      d[p] = clamp255(Math.round(r)); d[p + 1] = clamp255(Math.round(g)); d[p + 2] = clamp255(Math.round(b));
    }
    return img;
  }

  function isNeutral(t) {
    return !(t.auto > 0 || Math.abs(t.ev) > 0.001 || t.contrast !== 0 || t.warm !== 0 || t.sat !== 100);
  }

  /* ---------- 사진 불러오기 · 미리보기 ---------- */

  function loadBase(id, maxSide) {
    if (!root.PSApp || !root.PSApp.getPhotoBlob) return Promise.resolve(null);
    return root.PSApp.getPhotoBlob(id).then(function (res) {
      if (!res || !res.blob) return null;
      var url = URL.createObjectURL(res.blob);
      return new Promise(function (resolve) {
        var img = new Image();
        img.onload = function () {
          var s = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
          var w = Math.max(1, Math.round(img.naturalWidth * s)), h = Math.max(1, Math.round(img.naturalHeight * s));
          var c = document.createElement('canvas'); c.width = w; c.height = h;
          var ctx = c.getContext('2d', { willReadFrequently: true });
          ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, w, h);
          URL.revokeObjectURL(url);
          resolve({ canvas: c, w: w, h: h });
        };
        img.onerror = function () { URL.revokeObjectURL(url); resolve(null); };
        img.src = url;
      });
    }).catch(function () { return null; });
  }

  function readBase() {
    if (!state.base) return null;
    var c = state.base.canvas;
    var ctx = c.getContext('2d', { willReadFrequently: true });
    return ctx.getImageData(0, 0, c.width, c.height);
  }

  function updateLabels() {
    var t = state.tone;
    var a = $('lrAutoVal'), e = $('lrEvVal'), c = $('lrContrastVal'), w = $('lrWarmVal'), s = $('lrSatVal');
    if (a) a.textContent = t.auto + '%';
    if (e) e.textContent = (t.ev > 0 ? '+' : '') + Number(t.ev).toFixed(1) + ' EV';
    if (c) c.textContent = (t.contrast > 0 ? '+' : '') + t.contrast;
    if (w) w.textContent = (t.warm > 0 ? '+' : '') + t.warm;
    if (s) s.textContent = String(t.sat);
  }

  function syncSliders() {
    var t = state.tone;
    var set = function (id, v) { var el = $(id); if (el) el.value = String(v); };
    set('lrAuto', t.auto); set('lrEv', t.ev); set('lrContrast', t.contrast); set('lrWarm', t.warm); set('lrSat', t.sat);
    updateLabels();
  }

  /* 미리보기 캔버스(#lrToneCanvas)에 조정 결과를 그린다 */
  function renderTone() {
    var cv = $('lrToneCanvas'), viewer = $('dViewer');
    if (!cv || !viewer) return;
    if (!state.base) return;
    if (isNeutral(state.tone)) {
      viewer.classList.remove('show-tone');
      cv.width = 0; cv.height = 0;
      var info0 = $('lrToneInfo'); if (info0) info0.textContent = '조정 없음 · 원본 그대로';
      return;
    }
    var id = readBase();
    if (!id) return;
    applyToneToImageData(id, state.tone, state.stats);
    if (cv.width !== state.base.w) cv.width = state.base.w;
    if (cv.height !== state.base.h) cv.height = state.base.h;
    cv.getContext('2d').putImageData(id, 0, 0);
    viewer.classList.add('show-tone');
    var info = $('lrToneInfo');
    if (info) info.textContent = '자동 ' + state.tone.auto + '% · 노출 ' + (state.tone.ev > 0 ? '+' : '') + Number(state.tone.ev).toFixed(1) + 'EV · 대비 ' + state.tone.contrast + ' · 따뜻함 ' + state.tone.warm + ' · 채도 ' + state.tone.sat;
  }

  function ensureBase(id) {
    if (state.base && state.baseFor === id) return Promise.resolve(state.base);
    state.baseFor = id;
    return loadBase(id, 900).then(function (rec) {
      if (!rec) return null;
      if (state.photoId !== id) return null;
      state.base = rec;
      var idata = readBase();
      state.stats = autoParams(idata);
      return rec;
    });
  }

  function onDetailOpen(id) {
    state.photoId = id;
    state.tone = Object.assign({}, DEFAULTS);
    state.base = null; state.stats = null; state.baseFor = null;
    var viewer = $('dViewer');
    if (viewer) viewer.classList.remove('show-tone');
    var panel = $('lrTonePanel');
    if (panel) panel.hidden = true;
    var sheet = document.querySelector('.detail-sheet');
    if (sheet) sheet.classList.remove('lr-info-open');
    var strip = $('dToolStrip');
    if (strip) Array.prototype.forEach.call(strip.querySelectorAll('.lr-strip-btn'), function (b) { b.classList.remove('is-on'); });
    syncSliders();
    if (id) ensureBase(id);
  }

  function onDetailClose() {
    state.photoId = null;
    state.base = null; state.stats = null; state.baseFor = null;
    var viewer = $('dViewer');
    if (viewer) viewer.classList.remove('show-tone');
    var panel = $('lrTonePanel');
    if (panel) panel.hidden = true;
    var cv = $('lrToneCanvas');
    if (cv) { cv.width = 0; cv.height = 0; }
  }

  /* ---------- 도구 스트립 동작 ---------- */

  function openTonePanel(auto) {
    var panel = $('lrTonePanel');
    if (!panel) return;
    panel.hidden = false;
    if (auto) { state.tone = { auto: 100, ev: 0, contrast: 0, warm: 0, sat: 100 }; syncSliders(); }
    ensureBase(state.photoId).then(function () { renderTone(); });
    try { panel.scrollIntoView({ block: 'center' }); } catch (e) {}
  }

  function stripAction(action) {
    var id = state.photoId;
    if (!id) return;
    // v15: 자동/현상은 pro-develop 의 풀 현상 엔진(12슬라이더·커브·HSL·Auto-Develop)으로 위임한다
    if (action === 'auto' && root.PSProDevelop) { root.PSProDevelop.openPanel('auto'); setStripOn('auto'); return; }
    if (action === 'develop' && root.PSProDevelop) { root.PSProDevelop.openPanel('light'); setStripOn('develop'); return; }
    if (action === 'auto') { openTonePanel(true); setStripOn('auto'); return; }
    if (action === 'light') { openTonePanel(false); setStripOn('light'); return; }
    if (action === 'info') {
      var sheet = document.querySelector('.detail-sheet');
      if (!sheet) return;
      var open = !sheet.classList.contains('lr-info-open');
      sheet.classList.toggle('lr-info-open', open);
      setStripOn(open ? 'info' : null);
      if (open) { try { $('dInfoWrap').scrollIntoView({ block: 'start' }); } catch (e) {} }
      return;
    }
    // 나머지는 해당 스튜디오 도구로 현재 사진을 넘긴다
    if (!root.PSApp) return;
    if (action === 'lut') {
      if (root.PSLutPack) { root.PSLutPack.state.photoId = id; root.PSLutPack.state.thumbsFor = null; }
      closeDetail();
      root.PSApp.openStudioTool('lut');
      return;
    }
    if (action === 'frame') {
      closeDetail();
      root.PSApp.openStudioTool('exif');
      if (root.PhotoStudio && root.PhotoStudio.openExifFor) { try { root.PhotoStudio.openExifFor(id); } catch (e) {} }
      return;
    }
    if (action === 'level') {
      if (root.PSAutoLevel && root.PSAutoLevel.state) {
        root.PSAutoLevel.state.photoId = id;
        root.PSAutoLevel.state.base = null; root.PSAutoLevel.state.baseFor = null;
        root.PSAutoLevel.state.est = null; root.PSAutoLevel.state.deg = 0;
      }
      closeDetail();
      root.PSApp.openStudioTool('level');
      return;
    }
    if (action === 'match') {
      if (root.PSColorMatch && root.PSColorMatch.state) {
        root.PSColorMatch.state.targetId = id;
        root.PSColorMatch.state.tgtCanvas = null; root.PSColorMatch.state.tgtFor = null;
        if (!root.PSColorMatch.state.refId || root.PSColorMatch.state.refId === id) {
          var others = (root.PSApp.getAllPhotos ? root.PSApp.getAllPhotos() : []).filter(function (p) { return p.id !== id; });
          if (others.length) root.PSColorMatch.state.refId = others[0].id;
        }
      }
      closeDetail();
      root.PSApp.openStudioTool('match');
      return;
    }
    if (action === 'compare') {
      closeDetail();
      if (root.PSApp.selectPhotos) root.PSApp.selectPhotos([id]);
      root.PSApp.openStudioTool('loupe');
      if (root.PSLoupe && root.PSLoupe.loadPhoto) { try { root.PSLoupe.loadPhoto('a', id); } catch (e0) {} }
      return;
    }
  }

  function closeDetail() {
    var b = $('dClose');
    if (b) b.click();
  }

  function setStripOn(action) {
    var strip = $('dToolStrip');
    if (!strip) return;
    Array.prototype.forEach.call(strip.querySelectorAll('.lr-strip-btn'), function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-dstrip') === action);
    });
  }

  /* 조정본을 앱이 보관한 최대 해상도(최대 1080px 폭 프리뷰)로 내보낸다 */
  function saveAdjusted() {
    var id = state.photoId;
    if (!id) return Promise.resolve(null);
    if (isNeutral(state.tone)) { toast('먼저 자동이나 라이트로 조정해 주세요'); return Promise.resolve(null); }
    var info = $('lrToneInfo');
    if (info) info.textContent = '조정본을 만드는 중…';
    return ensureBase(id).then(function () {
      return loadBase(id, 2048);
    }).then(function (rec) {
      if (!rec) { toast('사진을 불러오지 못했어요'); return null; }
      var c = document.createElement('canvas'); c.width = rec.w; c.height = rec.h;
      var ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(rec.canvas, 0, 0);
      var idata = ctx.getImageData(0, 0, rec.w, rec.h);
      var ap = autoParams(idata);
      applyToneToImageData(idata, state.tone, ap);
      ctx.putImageData(idata, 0, 0);
      return new Promise(function (resolve) {
        c.toBlob(function (blob) {
          if (!blob) { toast('내보낼 이미지를 만들지 못했어요'); resolve(null); return; }
          var p = root.PSApp.getPhoto ? root.PSApp.getPhoto(id) : null;
          var base = (p && p.name ? p.name.replace(/\.[^.]+$/, '') : 'photo');
          var name = 'latioght_' + base.slice(0, 28) + '_edit.png';
          var A = psAndroid();
          if (A && typeof A.saveToGalleryAlbum === 'function') {
            var fr = new FileReader();
            fr.onload = function () {
              var ret = A.saveToGalleryAlbum('Edit', name, String(fr.result || ''));
              var ok = (Number(ret) === 1 || ret === true);
              toast(ok ? '조정본을 갤러리에 저장했어요' : '갤러리 저장에 실패했어요');
              if (info) info.textContent = ok ? ('Pictures/포토셀렉터/Edit/ 에 저장: ' + name) : '저장 실패';
              resolve({ ok: ok, name: name, size: blob.size, mode: 'mediastore', w: rec.w, h: rec.h });
            };
            fr.onerror = function () { resolve(null); };
            fr.readAsDataURL(blob);
          } else {
            root.PSApp.downloadBlob(name, blob);
            state.lastSave = { name: name, size: blob.size, mode: 'download', w: rec.w, h: rec.h };
            if (info) info.textContent = name + ' (' + rec.w + '×' + rec.h + ' · ' + Math.round(blob.size / 1024) + 'KB) 저장 완료';
            toast('조정본 PNG 를 저장했어요');
            resolve(state.lastSave);
          }
          c.width = 0; c.height = 0;
        }, 'image/png');
      });
    }).catch(function (e) { toast('저장 실패: ' + (e && e.message ? e.message : e)); return null; });
  }

  function resetTone() {
    state.tone = Object.assign({}, DEFAULTS);
    syncSliders();
    renderTone();
  }

  /* ---------- 이벤트 연결 ---------- */

  function bind() {
    var strip = $('dToolStrip');
    if (strip) strip.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-dstrip]') : null;
      if (!b) return;
      stripAction(b.getAttribute('data-dstrip'));
    });
    var exp = $('dExportBtn');
    if (exp) exp.addEventListener('click', function () {
      var id = state.photoId;
      if (!id || !root.PSApp) return;
      if (root.PSApp.selectPhotos) root.PSApp.selectPhotos([id]);
      closeDetail();
      root.PSApp.openStudioTool('export');
    });
    var sliders = [['lrAuto', 'auto'], ['lrEv', 'ev'], ['lrContrast', 'contrast'], ['lrWarm', 'warm'], ['lrSat', 'sat']];
    sliders.forEach(function (pair) {
      var el = $(pair[0]);
      if (!el) return;
      el.addEventListener('input', function () {
        state.tone[pair[1]] = Number(el.value);
        updateLabels();
        ensureBase(state.photoId).then(function () { renderTone(); });
      });
    });
    var rs = $('lrToneReset');
    if (rs) rs.addEventListener('click', resetTone);
    var sv = $('lrToneSave');
    if (sv) sv.addEventListener('click', function () { saveAdjusted(); });

    root.addEventListener('ps-detail-open', function (ev) { onDetailOpen(ev && ev.detail ? ev.detail.id : null); });
    root.addEventListener('ps-detail-close', function () { onDetailClose(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  root.PSLrEditor = {
    DEFAULTS: DEFAULTS, state: state,
    autoParams: autoParams, applyToneToImageData: applyToneToImageData, isNeutral: isNeutral,
    renderTone: renderTone, saveAdjusted: saveAdjusted, resetTone: resetTone, stripAction: stripAction
  };
})(typeof window !== 'undefined' ? window : globalThis);
