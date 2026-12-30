/* PhotoExportBatch (v13) — ⑨ 워터마크·서명 배치 + 리사이즈 일괄 내보내기
 * - 기본 서명 "© latioght" (직접 수정) · 위치 9곳 · 투명도 · 크기 · 여백 · 글자색 · 글꼴 · 그림자.
 * - 리사이즈 프리셋: 인스타 4:5 (1080×1350) · 인스타 정사각 (1080×1080) · 인스타 가로 (1080px) · 블로그 (1600px) · 원본.
 * - 여러 장 일괄 처리: APK 는 MediaStore(PSAndroid.saveToGalleryAlbum('Export', ...)) → Pictures/포토셀렉터/Export/,
 *   웹은 ZipWriter 로 .zip 다운로드. 모든 처리는 이 기기 안에서만 이뤄진다. */
(function (root) {
  'use strict';

  var S = root.PSSafe;
  var esc = S.escHtml;

  var PRESETS = [
    { id: 'insta45', name: '인스타 4:5 (1080×1350)', tag: 'insta45', w: 1080, h: 1350, cover: true },
    { id: 'insta11', name: '인스타 정사각 (1080×1080)', tag: 'insta11', w: 1080, h: 1080, cover: true },
    { id: 'insta1080', name: '인스타 가로 (1080px)', tag: 'insta1080', width: 1080, cover: false },
    { id: 'blog1600', name: '블로그 (1600px)', tag: 'blog1600', width: 1600, cover: false },
    { id: 'orig', name: '원본', tag: 'orig', cover: false }
  ];
  var PLACES = [
    { id: 'tl', name: '왼쪽 위' }, { id: 'tc', name: '가운데 위' }, { id: 'tr', name: '오른쪽 위' },
    { id: 'ml', name: '왼쪽 가운데' }, { id: 'mc', name: '정중앙' }, { id: 'mr', name: '오른쪽 가운데' },
    { id: 'bl', name: '왼쪽 아래' }, { id: 'bc', name: '가운데 아래' }, { id: 'br', name: '오른쪽 아래' }
  ];
  var LS_KEY = 'ps:export:v1';
  var DEFAULTS = { signature: '© latioght', preset: 'insta45', place: 'br', font: 'sans', color: '#FFFFFF', quality: 0.9, opacity: 0.85, size: 0.055, margin: 0.035, shadow: true, scope: 'selected' };

  var state = { inited: false, scope: 'selected', busy: false, lastExport: null, previewFor: null };

  function $(id) { return document.getElementById(id); }
  function toast(msg) { try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast(msg); } catch (e) {} }
  function yieldTask() { return new Promise(function (res) { setTimeout(res, 0); }); }
  function psAndroid() { try { return (typeof root.PSAndroid !== 'undefined' && root.PSAndroid) ? root.PSAndroid : null; } catch (e) { return null; } }

  function loadSettings() {
    var s = {};
    try { s = S.safeJsonParse(localStorage.getItem(LS_KEY), {}, function (o) { return S.isPlainObject(o); }); } catch (e) { s = {}; }
    var out = {};
    Object.keys(DEFAULTS).forEach(function (k) { out[k] = (s[k] !== undefined && s[k] !== null) ? s[k] : DEFAULTS[k]; });
    return out;
  }
  function saveSettings(s) { try { localStorage.setItem(LS_KEY, JSON.stringify(s)); } catch (e) {} }

  /* 현재 UI 입력값 → 설정 객체 */
  function settings() {
    var sw = $('exShadow');
    var s = {
      signature: ($('exSignature') && $('exSignature').value != null) ? String($('exSignature').value) : DEFAULTS.signature,
      preset: ($('exPreset') && $('exPreset').value) || DEFAULTS.preset,
      place: ($('exPlace') && $('exPlace').value) || DEFAULTS.place,
      font: ($('exFont2') && $('exFont2').value) || DEFAULTS.font,
      color: ($('exColor') && $('exColor').value) || DEFAULTS.color,
      quality: Number($('exQuality') && $('exQuality').value) || DEFAULTS.quality,
      opacity: Number($('exOpacity') && $('exOpacity').value) || DEFAULTS.opacity,
      size: Number($('exSize') && $('exSize').value) || DEFAULTS.size,
      margin: Number(($('exMargin') && $('exMargin').value) != null ? $('exMargin').value : DEFAULTS.margin),
      shadow: sw ? !!sw.checked : DEFAULTS.shadow,
      scope: state.scope
    };
    return s;
  }
  function applySettingsToUI() {
    var s = loadSettings();
    state.scope = (s.scope === 'all') ? 'all' : 'selected';
    var set = function (id, v) { var el = $(id); if (el) el.value = v; };
    set('exSignature', s.signature); set('exPreset', s.preset); set('exPlace', s.place); set('exFont2', s.font);
    set('exColor', s.color); set('exQuality', String(s.quality)); set('exOpacity', s.opacity); set('exSize', s.size); set('exMargin', s.margin);
    var sw = $('exShadow'); if (sw) sw.checked = !!s.shadow;
    syncScopeUI();
    syncRangeLabels();
  }
  function syncScopeUI() {
    var box = $('exScope');
    if (box) Array.prototype.forEach.call(box.querySelectorAll('[data-ex-scope]'), function (b) {
      var on = b.getAttribute('data-ex-scope') === state.scope;
      b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    updateCount();
  }
  function syncRangeLabels() {
    var o = $('exOpacityVal'), z = $('exSizeVal'), m = $('exMarginVal');
    if (o && $('exOpacity')) o.textContent = Math.round(Number($('exOpacity').value) * 100) + '%';
    if (z && $('exSize')) z.textContent = (Number($('exSize').value) * 100).toFixed(1) + '%';
    if (m && $('exMargin')) m.textContent = (Number($('exMargin').value) * 100).toFixed(1) + '%';
  }

  function presetOf(id) {
    for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === id) return PRESETS[i];
    return PRESETS[0];
  }

  /* 출력 크기: 고정 프리셋은 cover 중앙 크롭, px 프리셋은 폭 기준 비율 유지(원본보다 키우지 않음) */
  function dimsFor(ow, oh, presetId) {
    var p = presetOf(presetId);
    if (p.cover) return { w: p.w, h: p.h, cover: true };
    if (p.width) {
      var sc = Math.min(1, p.width / ow);
      return { w: Math.max(1, Math.round(ow * sc)), h: Math.max(1, Math.round(oh * sc)), cover: false };
    }
    return { w: ow, h: oh, cover: false };
  }

  /* 워터마크 배치 좌표 (9곳). 반환 {x, y, align, baseline, marginPx, fontPx} */
  function placement(place, w, h, marginPct, sizePct) {
    var m = Math.round(Math.min(w, h) * (Number(marginPct) || 0));
    var fontPx = Math.max(8, Math.round(Math.min(w, h) * (Number(sizePct) || 0.055)));
    var v = String(place || 'br').charAt(0), hz = String(place || 'br').charAt(1);
    var x = hz === 'l' ? m : (hz === 'r' ? w - m : w / 2);
    var y = v === 't' ? m : (v === 'b' ? h - m : h / 2);
    var align = hz === 'l' ? 'left' : (hz === 'r' ? 'right' : 'center');
    var baseline = v === 't' ? 'top' : (v === 'b' ? 'bottom' : 'middle');
    return { x: x, y: y, align: align, baseline: baseline, marginPx: m, fontPx: fontPx };
  }

  /* 캔버스에 서명을 그린다 (그림자 → 반투명 글자) */
  function applyWatermark(ctx, w, h, s) {
    var txt = String(s.signature == null ? '' : s.signature);
    if (!txt) return null;
    var pl = placement(s.place, w, h, s.margin, s.size);
    ctx.save();
    var fam = s.font === 'serif' ? 'Georgia, "Noto Serif KR", serif' : '"Inter", "Noto Sans KR", sans-serif';
    ctx.font = '600 ' + pl.fontPx + 'px ' + fam;
    ctx.textAlign = pl.align;
    ctx.textBaseline = pl.baseline;
    ctx.globalAlpha = Math.max(0, Math.min(1, Number(s.opacity) || 0));
    if (s.shadow) {
      ctx.shadowColor = 'rgba(0,0,0,.62)';
      ctx.shadowBlur = Math.max(2, pl.fontPx * 0.28);
      ctx.shadowOffsetY = Math.max(1, pl.fontPx * 0.08);
      ctx.shadowOffsetX = 0;
    }
    ctx.fillStyle = s.color || '#FFFFFF';
    ctx.fillText(txt, pl.x, pl.y);
    // 그림자 없이 한 번 더 그려 글자를 또렷하게
    ctx.shadowColor = 'transparent';
    ctx.fillText(txt, pl.x, pl.y);
    ctx.restore();
    return pl;
  }

  /* 사진(bitmap/canvas) + 설정 → 워터마크·리사이즈 캔버스 */
  function renderCanvas(src, sw0, sh0, s) {
    var dim = dimsFor(sw0, sh0, s.preset);
    var c = document.createElement('canvas');
    c.width = dim.w; c.height = dim.h;
    var ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    if (dim.cover) {
      // 중앙 크롭 cover
      var sc = Math.max(dim.w / sw0, dim.h / sh0);
      var cw = dim.w / sc, ch = dim.h / sc;
      var sx = (sw0 - cw) / 2, sy = (sh0 - ch) / 2;
      ctx.drawImage(src, sx, sy, cw, ch, 0, 0, dim.w, dim.h);
    } else {
      ctx.drawImage(src, 0, 0, sw0, sh0, 0, 0, dim.w, dim.h);
    }
    var pl = applyWatermark(ctx, dim.w, dim.h, s);
    return { canvas: c, w: dim.w, h: dim.h, placement: pl };
  }

  function canvasBlob(canvas, quality) {
    return new Promise(function (resolve) {
      try {
        canvas.toBlob(function (b) { resolve(b); }, 'image/jpeg', quality);
      } catch (e) { resolve(null); }
    });
  }

  async function decodeBlob(blob) {
    if (typeof createImageBitmap === 'function') {
      try { var bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' }); return { src: bmp, w: bmp.width, h: bmp.height, close: function () { try { bmp.close(); } catch (e) {} } }; } catch (e) {}
      try { var bmp2 = await createImageBitmap(blob); return { src: bmp2, w: bmp2.width, h: bmp2.height, close: function () { try { bmp2.close(); } catch (e) {} } }; } catch (e2) {}
    }
    var url = URL.createObjectURL(blob);
    try {
      var img = new Image();
      await new Promise(function (res, rej) { img.onload = res; img.onerror = function () { rej(new Error('decode')); }; img.src = url; });
      return { src: img, w: img.naturalWidth, h: img.naturalHeight, close: function () { URL.revokeObjectURL(url); } };
    } catch (e3) { URL.revokeObjectURL(url); throw e3; }
  }

  /* 대상 사진 목록 (셀렉된 사진 / 전체) */
  function scopePhotos() {
    if (!root.PSApp || !root.PSApp.getAllPhotos) return [];
    return state.scope === 'all' ? root.PSApp.getAllPhotos() : root.PSApp.getSelectedPhotos();
  }
  function updateCount() {
    var el = $('exCount');
    if (el) el.textContent = scopePhotos().length + '장 대상';
  }

  /* 파일 이름: 원본 이름 + _프리셋태그.jpg (PSSafe.sanitizeName 으로 경로 문자 제거) */
  function outputName(name, presetId, idx) {
    var p = presetOf(presetId);
    var base = String(name || ('photo_' + (idx + 1))).replace(/\.[^.]+$/, '');
    return S.sanitizeName(base + '_' + p.tag + '.jpg', 'photo_' + p.tag + '.jpg');
  }

  /* 단일 사진 → 결과 캔버스·blob (테스트·미리보기 공용) */
  async function renderPhoto(photo, s) {
    var got = await root.PSApp.getPhotoBlob(photo.id);
    if (!got || !got.blob) throw new Error('사진 데이터 없음');
    var dec = await decodeBlob(got.blob);
    try {
      var r = renderCanvas(dec.src, dec.w, dec.h, s);
      var blob = await canvasBlob(r.canvas, s.quality);
      return { canvas: r.canvas, blob: blob, w: r.w, h: r.h, placement: r.placement, name: outputName(photo.name, s.preset) };
    } finally { dec.close(); }
  }

  /* 미리보기: 첫 대상 사진으로 실제 출력과 같은 비율의 미리보기를 그린다 */
  async function renderPreview() {
    if (!state.inited) return;
    updateCount();
    var photos = scopePhotos();
    var cv = $('exPreview');
    var info = $('exInfo');
    if (!photos.length) {
      if (cv) { cv.width = 0; cv.height = 0; }
      if (info) info.textContent = state.scope === 'selected' ? '셀렉된 사진이 없어요 — 아래 "대상"을 전체 사진으로 바꾸거나 사진을 셀렉하세요.' : '사진이 없어요.';
      return;
    }
    var s = settings();
    var photo = photos[0];
    var token = photo.id + '|' + JSON.stringify([s.preset, s.place, s.signature, s.color, s.opacity, s.size, s.margin, s.font, s.shadow]);
    if (state.previewFor === token) return;
    state.previewFor = token;
    try {
      var r = await renderPhoto(photo, s);
      if (!cv) return;
      var pvW = 560, pvH = Math.max(1, Math.round(pvW * r.h / r.w));
      cv.width = pvW; cv.height = pvH;
      var ctx = cv.getContext('2d');
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(r.canvas, 0, 0, pvW, pvH);
      try { r.canvas.width = 0; r.canvas.height = 0; } catch (e0) {}
      if (info) info.textContent = '미리보기: ' + photo.name + ' → ' + r.w + '×' + r.h + ' JPEG q' + s.quality + ' · 서명 "' + s.signature + '" · ' + (r.placement ? '글자 ' + r.placement.fontPx + 'px · 여백 ' + r.placement.marginPx + 'px' : '서명 없음');
    } catch (e) {
      if (info) info.textContent = '미리보기를 만들지 못했어요: ' + ((e && e.message) || e);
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

  /* 일괄 내보내기 — APK: MediaStore Pictures/포토셀렉터/Export/ · 웹: ZIP 다운로드 */
  async function run() {
    if (state.busy) { toast('내보내는 중이에요…'); return state.lastExport; }
    var photos = scopePhotos();
    var info = $('exInfo');
    if (!photos.length) { toast('내보낼 사진이 없어요'); return null; }
    var s = settings();
    saveSettings(s);
    state.busy = true;
    var btn = $('exRun'); if (btn) btn.disabled = true;
    var A = psAndroid();
    var useGallery = !!(A && typeof A.saveToGalleryAlbum === 'function');
    var done = 0, failed = 0, bytes = 0, names = [];
    var entries = [];
    try {
      for (var i = 0; i < photos.length; i++) {
        var p = photos[i];
        if (info) info.textContent = '내보내는 중… ' + (i + 1) + ' / ' + photos.length + ' — ' + p.name;
        try {
          var r = await renderPhoto(p, s);
          if (!r.blob) { failed++; continue; }
          bytes += r.blob.size; names.push(r.name);
          if (useGallery) {
            var dataUrl = await blobToDataUrl(r.blob);
            var ret = A.saveToGalleryAlbum('Export', r.name, dataUrl);
            if (Number(ret) === 1 || ret === true) done++; else failed++;
          } else {
            entries.push({ name: r.name, blob: r.blob });
            done++;
          }
          try { r.canvas.width = 0; r.canvas.height = 0; } catch (e1) {}
        } catch (eP) { failed++; }
        if ((i & 1) === 1) await yieldTask();
      }
      var mode, outName;
      if (useGallery) {
        mode = 'mediastore';
        outName = 'Pictures/포토셀렉터/Export/';
        if (info) info.textContent = done + '장을 ' + outName + ' 에 저장했어요' + (failed ? ' · ' + failed + '장 실패' : '');
        toast(done + '장을 갤러리 ' + outName + ' 에 저장했어요' + (failed ? ' · ' + failed + '장 실패' : ''));
      } else {
        mode = 'zip';
        if (!entries.length) { toast('내보낼 사진이 없어요'); return null; }
        var zipName = '포토셀렉터_Export_' + presetOf(s.preset).tag + '.zip';
        var zip = await root.ZipWriter.create(entries);
        root.PSApp.downloadBlob(zipName, zip.blob);
        outName = zipName;
        if (info) info.textContent = entries.length + '장을 ' + zipName + ' (' + Math.round(zip.blob.size / 1024) + 'KB) 으로 내보냈어요' + (failed ? ' · ' + failed + '장 실패' : '');
        toast(entries.length + '장을 ZIP으로 내보냈어요 — 압축을 풀면 워터마크·리사이즈된 JPEG 가 나옵니다');
      }
      state.lastExport = { count: done, failed: failed, bytes: bytes, mode: mode, output: outName, names: names, preset: s.preset, signature: s.signature, at: Date.now() };
      return state.lastExport;
    } catch (e) {
      toast('내보내기 실패: ' + ((e && e.message) || e));
      return null;
    } finally {
      state.busy = false;
      if (btn) btn.disabled = false;
    }
  }

  function bind() {
    if (state.inited) return;
    state.inited = true;
    fillSelects();
    applySettingsToUI();
    var onChange = function () { saveSettings(settings()); syncRangeLabels(); updateCount(); state.previewFor = null; renderPreview(); };
    ['exSignature', 'exPreset', 'exPlace', 'exFont2', 'exColor', 'exQuality', 'exOpacity', 'exSize', 'exMargin', 'exShadow'].forEach(function (id) {
      var el = $(id);
      if (el) { el.addEventListener('input', onChange); el.addEventListener('change', onChange); }
    });
    var scope = $('exScope');
    if (scope) scope.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-ex-scope]') : null;
      if (!b) return;
      state.scope = b.getAttribute('data-ex-scope') === 'all' ? 'all' : 'selected';
      syncScopeUI(); saveSettings(settings()); state.previewFor = null; renderPreview();
    });
    var runBtn = $('exRun'); if (runBtn) runBtn.addEventListener('click', function () { run(); });
    var ref = $('exRefresh'); if (ref) ref.addEventListener('click', function () { state.previewFor = null; updateCount(); renderPreview(); toast('미리보기를 갱신했어요'); });
    root.addEventListener('ps-tool-shown', function (ev) { if (ev && ev.detail && ev.detail.tool === 'export') { state.previewFor = null; updateCount(); renderPreview(); } });
    root.addEventListener('ps-restored', function () { if (state.previewFor) { state.previewFor = null; } });
  }

  function fillSelects() {
    var pre = $('exPreset');
    if (pre) pre.innerHTML = PRESETS.map(function (p) { return '<option value="' + p.id + '">' + esc(p.name) + '</option>'; }).join('');
    var pl = $('exPlace');
    if (pl) pl.innerHTML = PLACES.map(function (p) { return '<option value="' + p.id + '">' + esc(p.name) + '</option>'; }).join('');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  root.PSExportBatch = {
    PRESETS: PRESETS,
    PLACES: PLACES,
    DEFAULTS: DEFAULTS,
    presetOf: presetOf,
    dimsFor: dimsFor,
    placement: placement,
    applyWatermark: applyWatermark,
    renderCanvas: renderCanvas,
    outputName: outputName,
    settings: settings,
    scopePhotos: scopePhotos,
    renderPhoto: renderPhoto,
    renderPreview: renderPreview,
    run: run,
    state: state
  };
})(window);
