/* PhotoCarouselSplit (v15) — ㊳ 인스타 캐러셀 자동 분할기 (파노라마 컷)
 * - 와이드·파노라마 사진 1장을 인스타 4:5(1080×1350) 또는 정사각 1:1(1080×1080) 비율의
 *   "이음새 없는 연속 슬라이드 2~6장"으로 칼분할한다.
 * - 분할 계획: 가로를 n등분하고(겹침·틈 0) 각 칸의 가운데를 세로 크롭해 목표 비율을 맞춘다.
 *   사진이 충분히 넓지 않으면 최소 장수를 자동으로 올려(최대 6장) 전체 가로를 덮는다.
 * - 미리보기 스트립 + JPEG ZIP 저장 + APK 갤러리 일괄 저장(Pictures/포토셀렉터/Carousel/).
 * - 외부 라이브러리 없음 · 이 기기 안에서만 계산. */
(function (root) {
  'use strict';

  var S = root.PSSafe || { escHtml: function (x) { return String(x).replace(/[<>&"]/g, ''); } };
  var esc = S.escHtml;

  var ASPECTS = {
    '4:5': { id: '4:5', label: '인스타 4:5', w: 1080, h: 1350, a: 0.8 },
    '1:1': { id: '1:1', label: '정사각 1:1', w: 1080, h: 1080, a: 1.0 }
  };

  var state = {
    inited: false, photoId: null, aspect: '4:5', slides: 2,
    base: null, baseFor: null, baseW: 0, baseH: 0,
    plan: [], canvases: [], outW: 0, outH: 0, last: null, renderToken: 0
  };

  function $(id) { return document.getElementById(id); }
  function toast(msg) { try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast(msg); } catch (e) {} }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  /* ================================================================== */
  /* 분할 계획 계산 (순수 함수)                                            */
  /* ================================================================== */

  /* 전체 가로를 덮는 최소 슬라이드 장수. 예: 3:2(1.5) 사진 → 4:5 는 2장, 1:1 은 2장 */
  function minSlides(W, H, aspectId) {
    var a = (ASPECTS[aspectId] || ASPECTS['4:5']).a;
    if (!(W > 0) || !(H > 0)) return 2;
    return clamp(Math.ceil(W / (H * a) - 1e-6), 2, 6);
  }

  /* 분할 계획 → [{x, y, w, h}] (원본 픽셀 좌표). x 는 0에서 시작해 마지막 칸 오른쪽 끝이 정확히 W.
   * n 이 최소 장수보다 작으면 최소 장수로 올린다. */
  function computePlan(W, H, aspectId, n) {
    var asp = ASPECTS[aspectId] || ASPECTS['4:5'];
    var a = asp.a;
    var need = minSlides(W, H, aspectId);
    n = clamp(Math.round(Number(n) || need), need, 6);
    var sw = W / n;
    var sh = sw / a;
    var y = 0;
    if (sh > H) { sh = H; sw = H * a; }
    else y = (H - sh) / 2;
    var out = [];
    for (var i = 0; i < n; i++) {
      // 칸 경계는 정확히 i*W/n ~ (i+1)*W/n (겹침·틈 없음). sw 는 그 칸 폭과 같다.
      out.push({ x: i * sw, y: y, w: sw, h: sh });
    }
    return out;
  }

  /* ================================================================== */
  /* 사진 · 분할 실행                                                      */
  /* ================================================================== */

  function loadBase(id, maxSide) {
    maxSide = maxSide || 2000;
    if (state.base && state.baseFor === id + '@' + maxSide) return Promise.resolve(state.base);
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
          var rec = { canvas: c, w: w, h: h, natW: img.naturalWidth, natH: img.naturalHeight };
          if (state.photoId === id) { state.base = rec; state.baseFor = id + '@' + maxSide; state.baseW = w; state.baseH = h; }
          resolve(rec);
        };
        img.onerror = function () { URL.revokeObjectURL(url); resolve(null); };
        img.src = url;
      });
    }).catch(function () { return null; });
  }

  function photos() { return (root.PSApp && root.PSApp.getAllPhotos) ? root.PSApp.getAllPhotos() : []; }
  function photoById(id) { var ps = photos(); for (var i = 0; i < ps.length; i++) if (ps[i].id === id) return ps[i]; return null; }

  function fillPhotoSelect() {
    var sel = $('cspPhoto');
    if (!sel) return;
    var ps = photos().slice().sort(function (a, b) { return (b.w / Math.max(1, b.h)) - (a.w / Math.max(1, a.h)); });
    if (!ps.length) { sel.innerHTML = '<option value="">사진 없음</option>'; state.photoId = null; return; }
    sel.innerHTML = ps.map(function (p) {
      var r = p.w && p.h ? (Math.round(p.w / p.h * 100) / 100) + ':1' : '';
      return '<option value="' + esc(p.id) + '">' + esc(p.name) + ' · ' + (p.w || 0) + '×' + (p.h || 0) + (r ? ' (' + r + ')' : '') + '</option>';
    }).join('');
    if (!state.photoId || !photoById(state.photoId)) state.photoId = ps[0].id;
    sel.value = state.photoId;
  }

  function updateControls() {
    var asp = ASPECTS[state.aspect] || ASPECTS['4:5'];
    var sl = $('cspCount');
    var need = state.baseW && state.baseH ? minSlides(state.baseW, state.baseH, state.aspect) : 2;
    if (sl) {
      sl.min = String(need);
      if (Number(sl.value) < need) sl.value = String(need);
      state.slides = clamp(Number(sl.value), need, 6);
      var v = $('cspCountVal'); if (v) v.textContent = state.slides + '장 (최소 ' + need + '장)';
    }
    var info = $('cspInfo');
    if (info && state.base) {
      var plan = computePlan(state.baseW, state.baseH, state.aspect, state.slides);
      info.textContent = state.base.natW + '×' + state.base.natH + ' 원본 → ' + plan.length + '장 × ' + asp.w + '×' + asp.h +
        ' · 칸 ' + Math.round(plan[0].w) + '×' + Math.round(plan[0].h) + 'px (겹침 0 · 세로 크롭 ' + Math.round(Math.max(0, 1 - plan[0].h / state.baseH) * 100) + '%)';
    }
  }

  /* 분할 실행 → slide 캔버스 배열 만들고 미리보기 스트립을 그린다 */
  function runSplit() {
    var id = state.photoId;
    if (!id) return Promise.resolve(null);
    return loadBase(id).then(function (base) {
      if (!base || state.photoId !== id) return null;
      state.baseW = base.w; state.baseH = base.h;
      var asp = ASPECTS[state.aspect] || ASPECTS['4:5'];
      var plan = computePlan(base.w, base.h, state.aspect, state.slides);
      state.slides = plan.length;
      var sl = $('cspCount'); if (sl) sl.value = String(plan.length);
      state.plan = plan; state.outW = asp.w; state.outH = asp.h;
      var ctxBase = base.canvas.getContext('2d', { willReadFrequently: true });
      state.canvases = plan.map(function (r, idx) {
        var c = document.createElement('canvas'); c.width = asp.w; c.height = asp.h;
        var ctx = c.getContext('2d');
        ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
        // 소수 픽셀 경계도 겹침 없이 이어지도록 원본에서 정확히 잘라낸다
        var sx = r.x, sy = r.y, sw = r.w, sh = r.h;
        ctx.drawImage(base.canvas, sx, sy, sw, sh, 0, 0, asp.w, asp.h);
        // 분할 검증용 메타(원본 좌표)
        c._src = { x: sx, y: sy, w: sw, h: sh, idx: idx };
        return c;
      });
      renderStrip();
      updateControls();
      state.last = { photoId: id, aspect: state.aspect, count: plan.length, outW: asp.w, outH: asp.h, plan: plan, seamless: Math.abs((plan[plan.length - 1].x + plan[plan.length - 1].w) - base.w) < 0.01 };
      return state.last;
    });
  }

  function renderStrip() {
    var box = $('cspSlides');
    if (!box) return;
    box.innerHTML = '';
    state.canvases.forEach(function (c, i) {
      var wrap = document.createElement('div');
      wrap.className = 'csp-slide';
      var pv = document.createElement('canvas');
      var pw = 150, ph = Math.round(pw * state.outH / state.outW);
      pv.width = pw; pv.height = ph;
      pv.getContext('2d').drawImage(c, 0, 0, pw, ph);
      pv.setAttribute('data-csp-slide', String(i));
      wrap.appendChild(pv);
      var lab = document.createElement('span');
      lab.className = 'mono csp-slide-lab';
      lab.textContent = (i + 1) + '/' + state.canvases.length;
      wrap.appendChild(lab);
      box.appendChild(wrap);
    });
  }

  function canvasToBlob(c, type, q) {
    return new Promise(function (res) { c.toBlob(function (b) { res(b); }, type, q); });
  }

  function saveZip() {
    if (!state.canvases.length) { toast('먼저 분할해 주세요'); return Promise.resolve(null); }
    var asp = ASPECTS[state.aspect] || ASPECTS['4:5'];
    var p = photoById(state.photoId);
    var stem = (p && p.name ? p.name.replace(/\.[^.]+$/, '') : 'carousel').replace(/[^\w가-힣\-]/g, '_').slice(0, 24);
    var entries = [], meta = [];
    var chain = Promise.resolve();
    state.canvases.forEach(function (c, i) {
      chain = chain.then(function () {
        return canvasToBlob(c, 'image/jpeg', 0.93).then(function (blob) {
          if (!blob) return;
          var nm = stem + '_' + (i + 1) + 'of' + state.canvases.length + '.jpg';
          entries.push({ name: nm, blob: blob }); meta.push({ name: nm, size: blob.size });
        });
      });
    });
    return chain.then(function () {
      if (root.ZipWriter && root.ZipWriter.create) {
        return root.ZipWriter.create(entries).then(function (z) {
          var zname = 'latioght_carousel_' + asp.w + 'x' + asp.h + '_' + entries.length + '.zip';
          if (root.PSApp && root.PSApp.downloadBlob) root.PSApp.downloadBlob(zname, z.blob);
          toast(entries.length + '장 캐러셀 ZIP 을 저장했어요');
          state.lastZip = { name: zname, size: z.blob.size, files: meta, count: entries.length };
          return state.lastZip;
        });
      }
      entries.forEach(function (e) { if (root.PSApp && root.PSApp.downloadBlob) root.PSApp.downloadBlob(e.name, e.blob); });
      state.lastZip = { name: 'carousel', files: meta, count: entries.length };
      return state.lastZip;
    });
  }

  /* APK: 갤러리 앨범 Pictures/포토셀렉터/Carousel/ 에 순서대로 저장 */
  function saveGallery() {
    if (!state.canvases.length) return Promise.resolve(null);
    var A = (typeof root.PSAndroid !== 'undefined' && root.PSAndroid) ? root.PSAndroid : null;
    var p = photoById(state.photoId);
    var stem = (p && p.name ? p.name.replace(/\.[^.]+$/, '') : 'carousel').replace(/[^\w가-힣\-]/g, '_').slice(0, 24);
    if (!A || typeof A.saveToGalleryAlbum !== 'function') {
      // 웹/테스트 환경: ZIP 저장으로 대체
      return saveZip();
    }
    var i = 0, okN = 0;
    return state.canvases.reduce(function (chain, c, idx) {
      return chain.then(function () {
        return canvasToBlob(c, 'image/jpeg', 0.93).then(function (blob) {
          return new Promise(function (res) {
            if (!blob) { res(); return; }
            var fr = new FileReader();
            fr.onload = function () {
              var nm = stem + '_' + (idx + 1) + 'of' + state.canvases.length + '.jpg';
              try { var r = A.saveToGalleryAlbum('Carousel', nm, String(fr.result || '')); if (Number(r) === 1 || r === true) okN++; } catch (e) {}
              res();
            };
            fr.onerror = function () { res(); };
            fr.readAsDataURL(blob);
          });
        });
      });
    }, Promise.resolve()).then(function () {
      toast(okN + '장을 갤러리 Carousel 앨범에 저장했어요');
      state.lastGallery = { ok: okN, count: state.canvases.length };
      return state.lastGallery;
    });
  }

  function onShow() {
    fillPhotoSelect();
    var id = state.photoId;
    if (!id) return;
    loadBase(id).then(function (base) {
      if (!base || state.photoId !== id) return;
      state.baseW = base.w; state.baseH = base.h;
      var need = minSlides(base.w, base.h, state.aspect);
      state.slides = need;
      var sl = $('cspCount'); if (sl) sl.value = String(need);
      updateControls();
      runSplit();
    });
  }

  function bind() {
    if (state.inited) return;
    state.inited = true;
    fillPhotoSelect();
    var ps = $('cspPhoto');
    if (ps) ps.addEventListener('change', function () {
      state.photoId = ps.value; state.base = null; state.baseFor = null;
      onShow();
    });
    var seg = $('cspAspect');
    if (seg) seg.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-csp-aspect]') : null;
      if (!b) return;
      state.aspect = b.getAttribute('data-csp-aspect');
      Array.prototype.forEach.call(seg.querySelectorAll('[data-csp-aspect]'), function (x) { x.classList.toggle('is-on', x === b); x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      if (state.baseW && state.baseH) {
        var need = minSlides(state.baseW, state.baseH, state.aspect);
        state.slides = need;
        var sl = $('cspCount'); if (sl) sl.value = String(need);
      }
      updateControls(); runSplit();
    });
    var cn = $('cspCount');
    if (cn) cn.addEventListener('input', function () { state.slides = Number(cn.value); updateControls(); runSplit(); });
    var run = $('cspRun'); if (run) run.addEventListener('click', function () { runSplit(); });
    var z = $('cspZip'); if (z) z.addEventListener('click', function () { saveZip(); });
    var g = $('cspGallery'); if (g) g.addEventListener('click', function () { saveGallery(); });
    root.addEventListener('ps-tool-shown', function (ev) { if (ev && ev.detail && ev.detail.tool === 'split') onShow(); });
    root.addEventListener('ps-restored', function () { if (state.inited) fillPhotoSelect(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  root.PSCarouselSplit = {
    ASPECTS: ASPECTS, state: state, minSlides: minSlides, computePlan: computePlan,
    runSplit: runSplit, saveZip: saveZip, saveGallery: saveGallery, onShow: onShow
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.PSCarouselSplit;
})(typeof window !== 'undefined' ? window : globalThis);
