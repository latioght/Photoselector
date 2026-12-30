/* PhotoAutoLevel (v15) — ㉒·㉞ 수평 자동 교정 & 최대 내접 크롭
 * - Hough-lite 방식: 엣지(소벨) 방향 히스토그램에서 수평/수직선의 기울기를 추정하고
 *   ±N° 자동 수평 회전값을 계산한다.
 * - 회전 후 잘림이 생기지 않는 "최대 내접 크롭 사각형"을 계산해 미리보기 위에 표시한다.
 * - 수동 미세 슬라이더(±15°)로 보정 각도를 다듬고, 회전·크롭한 PNG 를 저장한다.
 * - rotateCropCanvas(canvas, deg) 는 pro-develop 의 수평 교정에서도 재사용한다.
 * - 외부 라이브러리 없음 · 이 기기 안에서만 계산. */
(function (root) {
  'use strict';

  var S = root.PSSafe || { escHtml: function (x) { return String(x).replace(/[<>&"]/g, ''); } };
  var LS = null;

  var state = { inited: false, photoId: null, base: null, baseFor: null, deg: 0, autoDeg: 0, conf: 0, share: 0, est: null, busy: false, last: null, renderToken: 0 };

  function $(id) { return document.getElementById(id); }
  function toast(msg) { try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast(msg); } catch (e) {} }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function now() { return (root.performance && root.performance.now) ? root.performance.now() : Date.now(); }

  /* ================================================================== */
  /* 기울기 추정 — 소벨 엣지 방향 가중 히스토그램                           */
  /* ================================================================== */

  /* 캔버스 → 축소된 휘도 배열 {g, w, h} (최대 변 maxSide, 기본 240px) */
  function grayOf(canvas, maxSide) {
    maxSide = maxSide || 240;
    var sc = Math.min(1, maxSide / Math.max(canvas.width, canvas.height));
    var w = Math.max(8, Math.round(canvas.width * sc)), h = Math.max(8, Math.round(canvas.height * sc));
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, 0, 0, w, h);
    var d = ctx.getImageData(0, 0, w, h).data;
    var g = new Float32Array(w * h);
    for (var i = 0, p = 0; i < w * h; i++, p += 4) g[i] = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
    c.width = 0; c.height = 0;
    return { g: g, w: w, h: h };
  }

  /* 휘도 배열에서 선 기울기(도)를 추정한다.
   * 반환: { tilt: 감지된 선의 기울기(도, ∈[-15,15]), deg: 보정 회전 각도(-tilt), conf: 0..1, share: 0..1, hDeg, vDeg }
   * - 엣지 방향(접선)이 수평(0°) 또는 수직(±90°) 근처인 엣지만 모아, 그 편차를 가중 히스토그램으로 쌓는다.
   * - 신뢰도(conf)는 피크 주변 가중치 / 전체 엣지 가중치 — 선이 뚜렷하지 않으면 낮게 나온다. */
  function estimateTilt(gray, opts) {
    opts = opts || {};
    var g = gray.g, w = gray.w, h = gray.h;
    var BIN = 0.25, HALF = 15, NB = Math.round(HALF * 2 / BIN) + 1;   // -15..+15°, 0.25° 간격
    var histH = new Float32Array(NB), histV = new Float32Array(NB);
    var total = 0, x, y;
    var magThresh = opts.magThresh || 18;
    for (y = 1; y < h - 1; y++) {
      var row = y * w;
      for (x = 1; x < w - 1; x++) {
        var i = row + x;
        var gx = (g[i - w + 1] + 2 * g[i + 1] + g[i + w + 1]) - (g[i - w - 1] + 2 * g[i - 1] + g[i + w - 1]);
        var gy = (g[i + w - 1] + 2 * g[i + w] + g[i + w + 1]) - (g[i - w - 1] + 2 * g[i - w] + g[i - w + 1]);
        var mag = Math.sqrt(gx * gx + gy * gy);
        if (mag < magThresh) continue;
        // 엣지 접선 방향(도) = 기울기 벡터 + 90°. [-90, 90) 로 정규화
        var dir = Math.atan2(gy, gx) * 180 / Math.PI + 90;
        while (dir >= 90) dir -= 180;
        while (dir < -90) dir += 180;
        var wt = mag * Math.min(mag, 120) * 0.01;   // 강한 엣지에 가중(상한으로 과대 가중 방지)
        total += wt;
        if (Math.abs(dir) <= HALF) {
          var bh = Math.round((dir + HALF) / BIN);
          if (bh >= 0 && bh < NB) histH[bh] += wt;
        } else if (Math.abs(dir) >= 90 - HALF) {
          var dv = dir > 0 ? dir - 90 : dir + 90;
          var bv = Math.round((dv + HALF) / BIN);
          if (bv >= 0 && bv < NB) histV[bv] += wt;
        }
      }
    }
    function peakOf(hist) {
      var best = -1, bestV = 0, k, j;
      for (k = 0; k < NB; k++) {
        var s = 0, ws = 0;
        for (j = -4; j <= 4; j++) {   // ±1° 삼각 스무딩
          var kk = k + j;
          if (kk < 0 || kk >= NB) continue;
          var ww = 1 - Math.abs(j) / 5;
          s += hist[kk] * ww; ws += ww;
        }
        var v = s / ws;
        if (v > bestV) { bestV = v; best = k; }
      }
      var sum = 0;
      for (var q = Math.max(0, best - 4); q <= Math.min(NB - 1, best + 4); q++) sum += hist[q];
      return { deg: best < 0 ? 0 : (best * BIN - HALF), peak: bestV, mass: sum };
    }
    var pH = peakOf(histH), pV = peakOf(histV);
    var useV = pV.mass > pH.mass * 1.15 && Math.abs(pV.deg) > 0.05;   // 수직선이 더 뚜렷할 때만 수직 기준
    var pk = useV ? pV : pH;
    var tilt = pk.mass > 0 ? pk.deg : 0;
    if (Math.abs(tilt) < 0.25) tilt = 0;
    var share = total > 1e-6 ? pk.mass / total : 0;
    var conf = clamp(share * 2.2, 0, 1);
    return {
      tilt: Math.round(tilt * 100) / 100, deg: Math.round(-tilt * 100) / 100,
      conf: Math.round(conf * 100) / 100, share: Math.round(share * 1000) / 1000,
      hDeg: pH.deg, vDeg: pV.deg, axis: useV ? 'v' : 'h'
    };
  }

  /* ================================================================== */
  /* 최대 내접 크롭 사각형 · 회전 크롭 캔버스                              */
  /* ================================================================== */

  /* W×H 이미지를 deg(도) 만큼 회전했을 때, 잘림 없이 들어가는 최대 내접 사각형(원본과 같은 비율).
   * 조건: w'·cosθ + h'·sinθ ≤ W, w'·sinθ + h'·cosθ ≤ H (h' = w'·H/W) 을 만족하는 최대 w'. */
  function computeCropRect(W, H, deg) {
    var th = Math.abs(Number(deg) || 0) * Math.PI / 180;
    var c = Math.cos(th), s = Math.sin(th);
    if (s < 1e-6) return { x: 0, y: 0, w: W, h: H, scale: 1, deg: 0 };
    var r = W / H;
    var w1 = W / (c + s / r), w2 = H / (s + c / r);
    var wOut = Math.max(1, Math.floor(Math.min(w1, w2)));
    var hOut = Math.max(1, Math.round(wOut / r));
    if (wOut > W) wOut = W;
    if (hOut > H) hOut = H;
    return { x: Math.round((W - wOut) / 2), y: Math.round((H - hOut) / 2), w: wOut, h: hOut, scale: wOut / W, deg: Number(deg) || 0 };
  }

  /* 캔버스를 deg 도 만큼 회전(양수 = 시계 방향)한 뒤 최대 내접 크롭 사각형으로 잘라 새 캔버스로 돌려준다.
   * 회전각 0 이면 원본을 복사해 돌려준다. */
  function rotateCropCanvas(src, deg) {
    deg = Number(deg) || 0;
    var W = src.width, H = src.height;
    if (Math.abs(deg) < 0.01) {
      var c0 = document.createElement('canvas'); c0.width = W; c0.height = H;
      c0.getContext('2d').drawImage(src, 0, 0);
      return c0;
    }
    var rect = computeCropRect(W, H, deg);
    var th = deg * Math.PI / 180;
    // 회전 후 전체가 들어가는 임시 캔버스 (대각선 크기)
    var diag = Math.ceil(Math.sqrt(W * W + H * H)) + 4;
    var full = document.createElement('canvas'); full.width = diag; full.height = diag;
    var fctx = full.getContext('2d');
    fctx.imageSmoothingEnabled = true; fctx.imageSmoothingQuality = 'high';
    fctx.translate(diag / 2, diag / 2);
    fctx.rotate(th);
    fctx.drawImage(src, -W / 2, -H / 2);
    // 원본 중심이 임시 캔버스 중심(diag/2, diag/2)에 오므로, 크롭 사각형의 중심도 같은 곳
    var sx = diag / 2 + (rect.x + rect.w / 2 - W / 2);
    var sy = diag / 2 + (rect.y + rect.h / 2 - H / 2);
    var out = document.createElement('canvas'); out.width = rect.w; out.height = rect.h;
    var octx = out.getContext('2d');
    octx.drawImage(full, sx - rect.w / 2, sy - rect.h / 2, rect.w, rect.h, 0, 0, rect.w, rect.h);
    full.width = 0; full.height = 0;
    return out;
  }

  /* ================================================================== */
  /* 패널 UI                                                             */
  /* ================================================================== */

  function loadBase(id, maxSide) {
    maxSide = maxSide || 900;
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
          ctx.drawImage(img, 0, 0, w, h);
          URL.revokeObjectURL(url);
          var rec = { canvas: c, w: w, h: h, natW: img.naturalWidth, natH: img.naturalHeight };
          if (state.photoId === id) { state.base = rec; state.baseFor = id + '@' + maxSide; }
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
    var sel = $('alPhoto');
    if (!sel) return;
    var ps = photos();
    if (!ps.length) { sel.innerHTML = '<option value="">사진 없음</option>'; state.photoId = null; return; }
    sel.innerHTML = ps.map(function (p) {
      return '<option value="' + S.escHtml(p.id) + '">' + S.escHtml(p.name) + ' · ' + (p.w || 0) + '×' + (p.h || 0) + '</option>';
    }).join('');
    if (!state.photoId || !photoById(state.photoId)) state.photoId = ps[0].id;
    sel.value = state.photoId;
  }

  /* 미리보기: 회전된 이미지 + 잘림 없이 남는 최대 내접 크롭 사각형(파란 점선) + 바깥 어둡게 */
  function drawPreview() {
    var cv = $('alCanvas');
    if (!cv || !state.base) return;
    var base = state.base;
    var deg = state.deg;
    var th = deg * Math.PI / 180;
    var W = base.w, H = base.h;
    var rect = computeCropRect(W, H, deg);
    var VIEW = 620;
    // 회전 후 전체가 보이도록 축척 계산
    var rad = Math.sqrt(W * W + H * H);
    var scale = VIEW / rad;
    var cw = Math.round(W * scale), ch = Math.round(H * scale), cd = Math.ceil(rad * scale);
    cv.width = VIEW; cv.height = VIEW;
    var ctx = cv.getContext('2d');
    ctx.fillStyle = '#0B0B0C'; ctx.fillRect(0, 0, VIEW, VIEW);
    ctx.save();
    ctx.translate(VIEW / 2, VIEW / 2);
    ctx.rotate(th);
    ctx.drawImage(base.canvas, -cw / 2, -ch / 2, cw, ch);
    ctx.restore();
    // 크롭 사각형 (원본 중심과 같은 중심)
    var rw = rect.w * scale, rh = rect.h * scale;
    var rx = VIEW / 2 - rw / 2, ry = VIEW / 2 - rh / 2;
    ctx.fillStyle = 'rgba(6,8,12,0.62)';
    ctx.beginPath(); ctx.rect(0, 0, VIEW, VIEW); ctx.rect(rx, ry, rw, rh);
    ctx.fill('evenodd');
    ctx.strokeStyle = '#378EF0'; ctx.lineWidth = 2; ctx.setLineDash([7, 5]);
    ctx.strokeRect(rx + 1, ry + 1, rw - 2, rh - 2); ctx.setLineDash([]);
    ctx.fillStyle = '#9CCBFF'; ctx.font = '700 12px Inter, sans-serif';
    ctx.fillText('크롭 ' + rect.w + '×' + rect.h + ' (' + Math.round(rect.scale * 100) + '%)', rx + 6, Math.max(14, ry - 6));
  }

  function updateInfo() {
    var info = $('alInfo');
    if (!info) return;
    if (!state.base) { info.textContent = ''; return; }
    var rect = computeCropRect(state.base.w, state.base.h, state.deg);
    var e = state.est;
    info.textContent = '보정 각도 ' + (state.deg > 0 ? '+' : '') + state.deg.toFixed(1) + '° · 최대 내접 크롭 ' + rect.w + '×' + rect.h +
      ' (' + Math.round(rect.scale * 100) + '% 유지)' + (e ? ' · 추정 기울기 ' + e.tilt.toFixed(2) + '° (' + e.axis + ' · 신뢰 ' + Math.round(e.conf * 100) + '%)' : '');
    var dv = $('alDegVal'); if (dv) dv.textContent = (state.deg > 0 ? '+' : '') + state.deg.toFixed(1) + '°';
    var sl = $('alDeg'); if (sl && Number(sl.value) !== state.deg) sl.value = String(state.deg);
  }

  function suggestForPhoto(photo) {
    // 이미 계산된 raw 기울기가 있으면 참고값으로 함께 보여 준다 (Hough 추정이 우선)
    var raw = (photo && photo.raw) || {};
    var visTilt = (raw.vision && raw.vision.tilt && raw.vision.tilt.axis !== 'none') ? raw.vision.tilt : null;
    return visTilt ? { axis: visTilt.axis, deg: -Number(visTilt.signed || 0), conf: Number(visTilt.conf || 0) } : null;
  }

  function runEstimate() {
    if (!state.base) return null;
    var t0 = now();
    var gray = grayOf(state.base.canvas, 240);
    var e = estimateTilt(gray);
    e.ms = Math.round(now() - t0);
    state.est = e;
    state.autoDeg = e.deg;
    return e;
  }

  function autoLevel() {
    var id = state.photoId;
    if (!id) return Promise.resolve(null);
    return loadBase(id).then(function () {
      var e = runEstimate();
      if (!e) return null;
      state.deg = clamp(e.deg, -15, 15);
      drawPreview(); updateInfo();
      var p = photoById(id);
      var rawTilt = suggestForPhoto(p);
      var info = $('alInfo');
      if (info) info.textContent = '자동 수평: ' + (state.deg > 0 ? '+' : '') + state.deg.toFixed(2) + '° 회전' + (e.conf < 0.15 ? ' (뚜렷한 수평선이 약해 신뢰도 낮음)' : '') + ' · ' + e.ms + 'ms' + (rawTilt ? ' · 엔진 기울기 참고 ' + rawTilt.deg.toFixed(1) + '°' : '');
      return { deg: state.deg, est: e };
    });
  }

  function savePng() {
    var id = state.photoId;
    if (!id || !state.base) return Promise.resolve(null);
    return loadBase(id, 2048).then(function (rec) {
      if (!rec) { toast('사진을 불러오지 못했어요'); return null; }
      var out = rotateCropCanvas(rec.canvas, state.deg);
      return new Promise(function (resolve) {
        out.toBlob(function (blob) {
          if (!blob) { toast('내보낼 이미지를 만들지 못했어요'); resolve(null); return; }
          var p = photoById(id);
          var baseName = (p && p.name ? p.name.replace(/\.[^.]+$/, '') : 'photo');
          var name = 'latioght_' + baseName.slice(0, 28) + '_level.png';
          var A = (typeof root.PSAndroid !== 'undefined' && root.PSAndroid) ? root.PSAndroid : null;
          if (A && typeof A.saveToGalleryAlbum === 'function') {
            var fr = new FileReader();
            fr.onload = function () {
              var ret = A.saveToGalleryAlbum('Level', name, String(fr.result || ''));
              var ok = (Number(ret) === 1 || ret === true);
              toast(ok ? '수평 보정본을 갤러리에 저장했어요' : '갤러리 저장에 실패했어요');
              resolve({ ok: ok, name: name, size: blob.size, mode: 'mediastore', w: out.width, h: out.height, deg: state.deg });
            };
            fr.readAsDataURL(blob);
          } else {
            root.PSApp.downloadBlob(name, blob);
            state.last = { name: name, size: blob.size, mode: 'download', w: out.width, h: out.height, deg: state.deg };
            toast('수평 보정본 PNG 를 저장했어요');
            resolve(state.last);
          }
        }, 'image/png');
      });
    });
  }

  function onShow() {
    fillPhotoSelect();
    var id = state.photoId;
    if (!id) return;
    loadBase(id).then(function () {
      if (state.photoId !== id) return;
      if (!state.est) { runEstimate(); state.deg = 0; }
      drawPreview(); updateInfo();
    });
  }

  function bind() {
    if (state.inited) return;
    state.inited = true;
    var sel = $('alPhoto');
    if (sel) sel.addEventListener('change', function () {
      state.photoId = sel.value; state.base = null; state.baseFor = null; state.est = null; state.deg = 0;
      onShow();
    });
    var ab = $('alAuto'); if (ab) ab.addEventListener('click', function () { autoLevel(); });
    var sl = $('alDeg');
    if (sl) sl.addEventListener('input', function () {
      state.deg = Number(sl.value); drawPreview(); updateInfo();
    });
    var z = $('alZero'); if (z) z.addEventListener('click', function () { state.deg = 0; sl && (sl.value = '0'); drawPreview(); updateInfo(); });
    var sv = $('alSave'); if (sv) sv.addEventListener('click', function () { savePng(); });
    root.addEventListener('ps-tool-shown', function (ev) { if (ev && ev.detail && ev.detail.tool === 'level') onShow(); });
    root.addEventListener('ps-restored', function () { if (state.inited) fillPhotoSelect(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  root.PSAutoLevel = {
    state: state, grayOf: grayOf, estimateTilt: estimateTilt, computeCropRect: computeCropRect,
    rotateCropCanvas: rotateCropCanvas, loadBase: loadBase, drawPreview: drawPreview,
    autoLevel: autoLevel, runEstimate: runEstimate, savePng: savePng, onShow: onShow
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.PSAutoLevel;
})(typeof window !== 'undefined' ? window : globalThis);
