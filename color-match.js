/* PhotoColorMatch (v15) — ㉛ 사진별 컬러 매칭 (Match Look)
 * - 기준 사진 1장의 LAB 평균·표준편차를 추출하고, 대상 사진(단일/다중)의 색감·톤·대비를
 *   Reinhard 컬러 트랜스퍼(LAB 각 채널: (x−μt)·σr/σt + μr)로 원클릭 매칭한다.
 * - 강도 슬라이더 0~100%: 0% = 원본 그대로, 100% = 기준 사진의 색 통계에 완전히 맞춤.
 * - 대상 사진은 여러 장(선택한 사진 전체)에 한 번에 적용해 ZIP 으로 내보낼 수 있다.
 * - 외부 라이브러리 없음 · 이 기기 안에서만 계산. */
(function (root) {
  'use strict';

  var S = root.PSSafe || { escHtml: function (x) { return String(x).replace(/[<>&"]/g, ''); }, sanitizeName: function (n, f) { return String(n || f || 'photo').replace(/[^\w.\-가-힣]/g, '_').slice(0, 60); } };
  var esc = S.escHtml;

  var state = {
    inited: false, refId: null, targetId: null, strength: 80,
    refCanvas: null, refFor: null, refStats: null,
    tgtCanvas: null, tgtFor: null, tgtStats: null,
    last: null, busy: false, batch: null
  };

  function $(id) { return document.getElementById(id); }
  function toast(msg) { try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast(msg); } catch (e) {} }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }

  /* ================================================================== */
  /* 색 공간 변환 (sRGB ↔ CIELAB D65)                                      */
  /* ================================================================== */

  function srgbToLinear(v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
  function linearToSrgb(v) { v = clamp01(v); return Math.round(clamp01(v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255); }

  function fLab(t) { return t > 0.008856 ? Math.cbrt(t) : (7.787 * t + 16 / 116); }
  function invF(t) { var t3 = t * t * t; return t3 > 0.008856 ? t3 : (t - 16 / 116) / 7.787; }

  /* RGB(0..255) → [L*, a*, b*] (D65 흰점 기준) */
  function rgbToLab(r, g, b) {
    var R = srgbToLinear(r), G = srgbToLinear(g), B = srgbToLinear(b);
    var X = (0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047;
    var Y = (0.2126729 * R + 0.7151522 * G + 0.0721750 * B) / 1.00000;
    var Z = (0.0193339 * R + 0.1191920 * G + 0.9503041 * B) / 1.08883;
    var fx = fLab(X), fy = fLab(Y), fz = fLab(Z);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }

  /* [L*, a*, b*] → [r, g, b] 0..255 */
  function labToRgb(L, a, b) {
    var fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
    var X = invF(fx) * 0.95047, Y = invF(fy) * 1.00000, Z = invF(fz) * 1.08883;
    var R = 3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z;
    var G = -0.9692660 * X + 1.8760108 * Y + 0.0415560 * Z;
    var B = 0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z;
    return [linearToSrgb(R), linearToSrgb(G), linearToSrgb(B)];
  }

  /* ================================================================== */
  /* 통계 · 매칭 (순수 함수)                                               */
  /* ================================================================== */

  /* ImageData 에서 LAB 평균·표준편차를 계산한다 (stride 샘플링으로 빠르게) */
  function computeStats(imgData, stride) {
    var d = imgData.data, w = imgData.width, h = imgData.height;
    var step = stride || Math.max(1, Math.floor(Math.sqrt((w * h) / 40000)));
    var n = 0, sL = 0, sA = 0, sB = 0, sL2 = 0, sA2 = 0, sB2 = 0;
    for (var y = 0; y < h; y += step) {
      for (var x = 0; x < w; x += step) {
        var p = (y * w + x) * 4;
        if (d[p + 3] < 8) continue;
        var lab = rgbToLab(d[p], d[p + 1], d[p + 2]);
        sL += lab[0]; sA += lab[1]; sB += lab[2];
        sL2 += lab[0] * lab[0]; sA2 += lab[1] * lab[1]; sB2 += lab[2] * lab[2];
        n++;
      }
    }
    if (!n) return { n: 0, L: { mean: 50, std: 10 }, a: { mean: 0, std: 5 }, b: { mean: 0, std: 5 } };
    var mL = sL / n, mA = sA / n, mB = sB / n;
    return {
      n: n,
      L: { mean: mL, std: Math.sqrt(Math.max(0, sL2 / n - mL * mL)) },
      a: { mean: mA, std: Math.sqrt(Math.max(0, sA2 / n - mA * mA)) },
      b: { mean: mB, std: Math.sqrt(Math.max(0, sB2 / n - mB * mB)) }
    };
  }

  /* Reinhard 트랜스퍼: 대상 픽셀에 기준 통계를 strength(0..1) 만큼 섞어 적용 */
  function matchPixels(imgData, refStats, strength) {
    var s = clamp01(strength == null ? 1 : strength);
    var d = imgData.data, n = imgData.width * imgData.height;
    var tgt = computeStats(imgData);
    if (!tgt.n || !refStats) return imgData;
    var tgt2 = { L: tgt.L, a: tgt.a, b: tgt.b };
    var scaleL = (tgt2.L.std > 0.5 ? refStats.L.std / tgt2.L.std : 1), scaleA = (tgt2.a.std > 0.5 ? refStats.a.std / tgt2.a.std : 1), scaleB = (tgt2.b.std > 0.5 ? refStats.b.std / tgt2.b.std : 1);
    // 극단적 스케일(색이 완전히 무너지는 것) 방지
    scaleL = clamp(scaleL, 0.4, 2.5); scaleA = clamp(scaleA, 0.4, 2.5); scaleB = clamp(scaleB, 0.4, 2.5);
    var muL = tgt2.L.mean + (refStats.L.mean - tgt2.L.mean) * s;
    var muA = tgt2.a.mean + (refStats.a.mean - tgt2.a.mean) * s;
    var muB = tgt2.b.mean + (refStats.b.mean - tgt2.b.mean) * s;
    var scL = 1 + (scaleL - 1) * s, scA = 1 + (scaleA - 1) * s, scB = 1 + (scaleB - 1) * s;
    var i, p;
    for (i = 0, p = 0; i < n; i++, p += 4) {
      if (d[p + 3] < 8) continue;
      var lab = rgbToLab(d[p], d[p + 1], d[p + 2]);
      var L = (lab[0] - tgt2.L.mean) * scL + muL;
      var a = (lab[1] - tgt2.a.mean) * scA + muA;
      var b = (lab[2] - tgt2.b.mean) * scB + muB;
      var rgb = labToRgb(clamp(L, 0, 100), clamp(a, -128, 127), clamp(b, -128, 127));
      d[p] = rgb[0]; d[p + 1] = rgb[1]; d[p + 2] = rgb[2];
    }
    return imgData;
  }

  /* 두 통계의 거리 (LAB 평균 3 + 표준편차 3 가중 유클리드) — 매칭 전후 비교용 */
  function statDistance(a, b) {
    if (!a || !b) return null;
    var wStd = 0.6;
    var dL = a.L.mean - b.L.mean, dA = a.a.mean - b.a.mean, dB = a.b.mean - b.b.mean;
    var sL = (a.L.std - b.L.std) * wStd, sA = (a.a.std - b.a.std) * wStd, sB = (a.b.std - b.b.std) * wStd;
    return Math.round(Math.sqrt(dL * dL + dA * dA + dB * dB + sL * sL + sA * sA + sB * sB) * 100) / 100;
  }

  /* ================================================================== */
  /* 사진 로딩 · 미리보기                                                  */
  /* ================================================================== */

  function loadCanvas(id, maxSide) {
    maxSide = maxSide || 640;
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

  function photos() { return (root.PSApp && root.PSApp.getAllPhotos) ? root.PSApp.getAllPhotos() : []; }
  function photoById(id) { var ps = photos(); for (var i = 0; i < ps.length; i++) if (ps[i].id === id) return ps[i]; return null; }

  function fillSelects() {
    var ps = photos();
    [['cmRef', 'refId'], ['cmTarget', 'targetId']].forEach(function (pair) {
      var sel = $(pair[0]);
      if (!sel) return;
      if (!ps.length) { sel.innerHTML = '<option value="">사진 없음</option>'; state[pair[1]] = null; return; }
      sel.innerHTML = ps.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>'; }).join('');
      if (!state[pair[1]] || !photoById(state[pair[1]])) {
        state[pair[1]] = (pair[1] === 'targetId' && ps[1]) ? ps[1].id : ps[0].id;
      }
      sel.value = state[pair[1]];
    });
  }

  function drawCanvas(el, canvas) {
    if (!el || !canvas) return;
    el.width = canvas.width; el.height = canvas.height;
    el.getContext('2d').drawImage(canvas, 0, 0);
  }

  /* 현재 refId / targetId / strength 로 미리보기와 통계를 계산한다 */
  function render() {
    if (!state.inited) return Promise.resolve(null);
    var refId = state.refId, tgtId = state.targetId;
    var box = $('cmInfo');
    if (!refId || !tgtId) { if (box) box.textContent = '기준 사진과 대상 사진을 골라 주세요.'; return Promise.resolve(null); }
    return Promise.all([
      (state.refFor === refId && state.refCanvas) ? Promise.resolve({ canvas: state.refCanvas }) : loadCanvas(refId, 560),
      (state.tgtFor === tgtId && state.tgtCanvas) ? Promise.resolve({ canvas: state.tgtCanvas }) : loadCanvas(tgtId, 560)
    ]).then(function (arr) {
      var ref = arr[0], tgt = arr[1];
      if (!ref || !tgt) { if (box) box.textContent = '사진을 불러오지 못했어요.'; return null; }
      if (state.refId !== refId || state.targetId !== tgtId) return null;
      state.refCanvas = ref.canvas; state.refFor = refId;
      state.tgtCanvas = tgt.canvas; state.tgtFor = tgtId;
      var rctx = ref.canvas.getContext('2d', { willReadFrequently: true });
      var tctx = tgt.canvas.getContext('2d', { willReadFrequently: true });
      var rStats = computeStats(rctx.getImageData(0, 0, ref.canvas.width, ref.canvas.height));
      var tImg = tctx.getImageData(0, 0, tgt.canvas.width, tgt.canvas.height);
      var tStats = computeStats(tImg);
      var out = new ImageData(new Uint8ClampedArray(tImg.data), tImg.width, tImg.height);
      matchPixels(out, rStats, state.strength / 100);
      var afterStats = computeStats(out);
      var afterCanvas = document.createElement('canvas'); afterCanvas.width = tgt.canvas.width; afterCanvas.height = tgt.canvas.height;
      afterCanvas.getContext('2d').putImageData(out, 0, 0);
      drawCanvas($('cmRefCanvas'), ref.canvas);
      drawCanvas($('cmBeforeCanvas'), tgt.canvas);
      drawCanvas($('cmAfterCanvas'), afterCanvas);
      state.refStats = rStats; state.tgtStats = tStats;
      var before = statDistance(tStats, rStats), after = statDistance(afterStats, rStats);
      state.last = {
        refId: refId, targetId: tgtId, strength: state.strength,
        refStats: rStats, tgtStats: tStats, afterStats: afterStats,
        distanceBefore: before, distanceAfter: after, improvement: before > 0 ? Math.round((1 - after / before) * 1000) / 10 : 0,
        afterCanvas: afterCanvas, outW: tgt.canvas.width, outH: tgt.canvas.height
      };
      if (box) {
        box.textContent = '기준 LAB ' + rStats.L.mean.toFixed(1) + '/' + rStats.a.mean.toFixed(1) + '/' + rStats.b.mean.toFixed(1) +
          ' · 대상 ' + tStats.L.mean.toFixed(1) + '/' + tStats.a.mean.toFixed(1) + '/' + tStats.b.mean.toFixed(1) +
          ' → 거리 ' + before.toFixed(2) + ' → ' + after.toFixed(2) + ' (' + (state.last.improvement >= 0 ? '−' : '+') + Math.abs(state.last.improvement) + '% 개선) · 강도 ' + state.strength + '%';
      }
      return state.last;
    });
  }

  /* 선택한 사진 전체에 같은 기준 사진·강도로 적용해 JPEG ZIP 으로 내보낸다 */
  function applyToSelected() {
    var refId = state.refId;
    if (!refId) return Promise.resolve(null);
    var ids = (root.PSApp && root.PSApp.getSelectedIds) ? root.PSApp.getSelectedIds() : [];
    if (!ids.length && state.targetId) ids = [state.targetId];
    if (!ids.length) { toast('대상 사진을 먼저 선택해 주세요'); return Promise.resolve(null); }
    var pRef = photoById(refId);
    return loadCanvas(refId, 560).then(function (ref) {
      var rStats = computeStats(ref.canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, ref.canvas.width, ref.canvas.height));
      var entries = [], metas = [];
      var chain = Promise.resolve();
      ids.forEach(function (id) {
        chain = chain.then(function () {
          return loadCanvas(id, 1080).then(function (t) {
            if (!t) return;
            var ctx = t.canvas.getContext('2d', { willReadFrequently: true });
            var img = ctx.getImageData(0, 0, t.canvas.width, t.canvas.height);
            matchPixels(img, rStats, state.strength / 100);
            ctx.putImageData(img, 0, 0);
            return new Promise(function (res) {
              t.canvas.toBlob(function (blob) {
                if (!blob) { res(); return; }
                var p = photoById(id);
                var base = S.sanitizeName((p && p.name ? p.name.replace(/\.[^.]+$/, '') : 'photo'), 'photo').slice(0, 30);
                var name = 'match_' + base + '.jpg';
                entries.push({ name: name, blob: blob });
                metas.push({ id: id, name: name, size: blob.size, w: t.canvas.width, h: t.canvas.height });
                res();
              }, 'image/jpeg', 0.92);
            });
          });
        });
      });
      return chain.then(function () {
        state.batch = { refId: refId, refName: pRef ? pRef.name : '', strength: state.strength, count: entries.length, files: metas, at: Date.now() };
        if (!entries.length) { toast('내보낼 사진이 없어요'); return state.batch; }
        if (root.ZipWriter && root.ZipWriter.create) {
          return root.ZipWriter.create(entries).then(function (z) {
            if (root.PSApp && root.PSApp.downloadBlob) root.PSApp.downloadBlob('latioght_color_match_' + entries.length + '.zip', z.blob);
            toast(entries.length + '장 컬러 매칭 ZIP 을 저장했어요');
            state.batch.zipSize = z.blob.size;
            return state.batch;
          });
        }
        entries.forEach(function (e) { if (root.PSApp && root.PSApp.downloadBlob) root.PSApp.downloadBlob(e.name, e.blob); });
        return state.batch;
      });
    });
  }

  async function savePng() {
    var l = state.last;
    if (!l || !l.afterCanvas) { toast('먼저 매칭 미리보기를 만들어 주세요'); return null; }
    var id = state.targetId;
    // 미리보기 해상도(최대 560px)보다 큰 1080px 로 다시 계산해 저장한다
    var ref = await loadCanvas(state.refId, 560);
    var tgt = await loadCanvas(id, 1600);
    if (!ref || !tgt) { toast('사진을 불러오지 못했어요'); return null; }
    var rStats = computeStats(ref.canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, ref.canvas.width, ref.canvas.height));
    var ctx = tgt.canvas.getContext('2d', { willReadFrequently: true });
    var img = ctx.getImageData(0, 0, tgt.canvas.width, tgt.canvas.height);
    matchPixels(img, rStats, state.strength / 100);
    ctx.putImageData(img, 0, 0);
    return new Promise(function (resolve) {
      tgt.canvas.toBlob(function (blob) {
        if (!blob) { resolve(null); return; }
        var p = photoById(id);
        var base = S.sanitizeName((p && p.name ? p.name.replace(/\.[^.]+$/, '') : 'photo'), 'photo').slice(0, 28);
        var name = 'latioght_' + base + '_match.png';
        var A = (typeof root.PSAndroid !== 'undefined' && root.PSAndroid) ? root.PSAndroid : null;
        if (A && typeof A.saveToGalleryAlbum === 'function') {
          var fr = new FileReader();
          fr.onload = function () {
            var ret = A.saveToGalleryAlbum('Match', name, String(fr.result || ''));
            var ok = (Number(ret) === 1 || ret === true);
            toast(ok ? '매칭본을 갤러리에 저장했어요' : '갤러리 저장에 실패했어요');
            resolve({ ok: ok, name: name, size: blob.size, mode: 'mediastore', w: tgt.canvas.width, h: tgt.canvas.height });
          };
          fr.readAsDataURL(blob);
        } else {
          root.PSApp.downloadBlob(name, blob);
          state.lastSave = { name: name, size: blob.size, mode: 'download', w: tgt.canvas.width, h: tgt.canvas.height };
          toast('매칭본 PNG 를 저장했어요');
          resolve(state.lastSave);
        }
      }, 'image/png');
    });
  }

  function bind() {
    if (state.inited) return;
    state.inited = true;
    fillSelects();
    var rs = $('cmRef'), ts = $('cmTarget'), sl = $('cmStrength');
    if (rs) rs.addEventListener('change', function () { state.refId = rs.value; state.refCanvas = null; state.refFor = null; render(); });
    if (ts) ts.addEventListener('change', function () { state.targetId = ts.value; state.tgtCanvas = null; state.tgtFor = null; render(); });
    if (sl) sl.addEventListener('input', function () {
      state.strength = Number(sl.value);
      var v = $('cmStrengthVal'); if (v) v.textContent = state.strength + '%';
      render();
    });
    var run = $('cmRun'); if (run) run.addEventListener('click', function () { render(); });
    var batch = $('cmBatch'); if (batch) batch.addEventListener('click', function () { applyToSelected(); });
    var sv = $('cmSave'); if (sv) sv.addEventListener('click', function () { savePng(); });
    root.addEventListener('ps-tool-shown', function (ev) {
      if (ev && ev.detail && ev.detail.tool === 'match') { fillSelects(); render(); }
    });
    root.addEventListener('ps-restored', function () { if (state.inited) fillSelects(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  root.PSColorMatch = {
    state: state, rgbToLab: rgbToLab, labToRgb: labToRgb,
    computeStats: computeStats, matchPixels: matchPixels, statDistance: statDistance,
    render: render, applyToSelected: applyToSelected, savePng: savePng, loadCanvas: loadCanvas
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.PSColorMatch;
})(typeof window !== 'undefined' ? window : globalThis);
