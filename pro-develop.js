/* PhotoProDevelop (v15) — 비파괴 현상 엔진 + 톤 커브 + HSL + 원클릭 Auto-Develop
 * (17 · 18 · 28번)
 * - 비파괴 기본 슬라이더 12종: 노출(EV) · 대비 · 하이라이트 · 섀도우 · 화이트 · 블랙 ·
 *   색온도 · 틴트 · 채도 · 생동감 · 선명도 · 비네팅.
 * - 톤 커브: RGB(마스터) + R/G/B 4채널, 포인트를 캔버스에서 직접 드래그(추가·이동·삭제 가능).
 *   PCHIP(단조 3차) 보간으로 256단계 LUT 를 만들어 실제 픽셀에 적용한다.
 * - HSL 컬러 믹서: 빨강·주황·노랑·초록·아쿠아·파랑·보라·마젠타 8색 × 색상/채도/광도.
 * - Auto-Develop(28번): 사진의 점수(scores)·raw 지표(노출·클리핑·화이트밸런스·기울기 등)를 진단해
 *   부족한 항목만 노출·하이라이트/섀도우·대비·WB·채도·선명도·추천 LUT·수평값을 한 번에 산출·적용한다.
 *   항목별 ON/OFF 가능, 보정 전/후 예상 점수는 보정된 픽셀을 엔진 v8 로 다시 채점해 계산한다.
 * - 비파괴 저장: 슬라이더·커브·HSL·LUT·수평값을 JSON(localStorage + 파일)으로만 보관하고 원본은 건드리지 않는다.
 * - 외부 라이브러리 없음 · 이 기기 안에서만 계산. */
(function (root) {
  'use strict';
  /* v18: 예상 점수 칩·저장값도 -100~200 단일 체계(PSScoreScale) — 원시 0~100 재채점 값을 여기서 변환 */
  function SD(v) { var sc = root.PSScoreScale; return sc ? sc.toDisplay(v) : Math.round((Number(v) || 0) * 3 - 100); }

  var S = root.PSSafe || { escHtml: function (x) { return String(x).replace(/[<>&"]/g, ''); }, clampNum: function (v, lo, hi, d) { v = Number(v); return isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; } };
  var esc = S.escHtml;
  var LS_KEY = 'ps:develop:v15';

  /* 12개 기본 슬라이더 정의 — min/max/step/단위/라벨 */
  var SLIDERS = [
    { key: 'ev', label: '노출', min: -2, max: 2, step: 0.05, def: 0, unit: 'EV' },
    { key: 'contrast', label: '대비', min: -100, max: 100, step: 1, def: 0, unit: '' },
    { key: 'highlights', label: '하이라이트', min: -100, max: 100, step: 1, def: 0, unit: '' },
    { key: 'shadows', label: '섀도우', min: -100, max: 100, step: 1, def: 0, unit: '' },
    { key: 'whites', label: '화이트', min: -100, max: 100, step: 1, def: 0, unit: '' },
    { key: 'blacks', label: '블랙', min: -100, max: 100, step: 1, def: 0, unit: '' },
    { key: 'temp', label: '색온도', min: -100, max: 100, step: 1, def: 0, unit: '' },
    { key: 'tint', label: '틴트', min: -100, max: 100, step: 1, def: 0, unit: '' },
    { key: 'sat', label: '채도', min: -100, max: 100, step: 1, def: 0, unit: '' },
    { key: 'vibrance', label: '생동감', min: -100, max: 100, step: 1, def: 0, unit: '' },
    { key: 'sharp', label: '선명도', min: 0, max: 100, step: 1, def: 0, unit: '' },
    { key: 'vignette', label: '비네팅', min: -100, max: 100, step: 1, def: 0, unit: '' }
  ];
  var SLIDER_IDS = {
    ev: 'pdEv', contrast: 'pdContrast', highlights: 'pdHighlights', shadows: 'pdShadows', whites: 'pdWhites', blacks: 'pdBlacks',
    temp: 'pdTemp', tint: 'pdTint', sat: 'pdSat', vibrance: 'pdVibrance', sharp: 'pdSharp', vignette: 'pdVignette'
  };
  var CHANNELS = ['RGB', 'R', 'G', 'B'];
  var HSL_BANDS = [
    { id: 'red', label: '빨강', c: '#E5484D', center: 0 },
    { id: 'orange', label: '주황', c: '#F5A623', center: 30 },
    { id: 'yellow', label: '노랑', c: '#F5D90A', center: 60 },
    { id: 'green', label: '초록', c: '#46A758', center: 120 },
    { id: 'aqua', label: '아쿠아', c: '#12A594', center: 180 },
    { id: 'blue', label: '파랑', c: '#3E63DD', center: 240 },
    { id: 'purple', label: '보라', c: '#8E4EC6', center: 275 },
    { id: 'magenta', label: '마젠타', c: '#D6409F', center: 310 }
  ];

  function defaultParams() {
    var p = {};
    SLIDERS.forEach(function (s) { p[s.key] = s.def; });
    return p;
  }
  function defaultCurve() { return [{ x: 0, y: 0 }, { x: 255, y: 255 }]; }
  function defaultCurves() { return { RGB: defaultCurve(), R: defaultCurve(), G: defaultCurve(), B: defaultCurve() }; }
  function defaultHsl() {
    var o = {};
    HSL_BANDS.forEach(function (b) { o[b.id] = { h: 0, s: 0, l: 0 }; });
    return o;
  }

  /* v17: 부분 보정 마스크 정의
   * type — radial(방사형) · linearTop(위/하늘 그라데이션) · linearBottom(아래 그라데이션) · subject(피사체 AI) · background(배경 AI) · sky(하늘 AI)
   * params — 노출(EV −1.5~1.5) · 대비 · 채도 · 색온도 · 흐림(0~100) · 비네팅(−100~100), 모두 전역 현상 위에 마스크 가중치로 합성한다 */
  var MASK_TYPES = {
    radial: { label: '방사형 · 피사체 강조', short: '방사형', ai: false },
    linearTop: { label: '선형 · 하늘/위', short: '선형 위', ai: false },
    linearBottom: { label: '선형 · 아래', short: '선형 아래', ai: false },
    subject: { label: '피사체 (AI)', short: '피사체 AI', ai: true },
    background: { label: '배경 (AI)', short: '배경 AI', ai: true },
    sky: { label: '하늘 (AI)', short: '하늘 AI', ai: true }
  };
  var MASK_SLIDERS = [
    { key: 'ev', label: '노출', min: -1.5, max: 1.5, step: 0.05, def: 0, unit: 'EV' },
    { key: 'contrast', label: '대비', min: -100, max: 100, step: 1, def: 0, unit: '' },
    { key: 'sat', label: '채도', min: -100, max: 100, step: 1, def: 0, unit: '' },
    { key: 'temp', label: '색온도', min: -100, max: 100, step: 1, def: 0, unit: '' },
    { key: 'blur', label: '흐림', min: 0, max: 100, step: 1, def: 0, unit: '' },
    { key: 'vignette', label: '비네팅', min: -100, max: 100, step: 1, def: 0, unit: '' }
  ];
  function defaultMaskParams() { var p = {}; MASK_SLIDERS.forEach(function (s) { p[s.key] = s.def; }); return p; }
  function makeMask(type, idx) {
    var t = MASK_TYPES[type] ? type : 'radial';
    return { id: 'm' + Date.now().toString(36) + (idx || 0) + Math.floor(Math.random() * 1000), type: t, on: true, params: defaultMaskParams() };
  }
  function defaultState() {
    return { params: defaultParams(), curves: defaultCurves(), hsl: defaultHsl(), lutId: '', lutStrength: 60, levelDeg: 0, masks: [] };
  }

  var state = {
    inited: false, photoId: null, open: false, tab: 'light', ch: 'RGB',
    psi: defaultState(), auto: null, items: [], base: null, baseFor: null, baseCanvas: null,
    previewBusy: false, renderToken: 0, beforeScore: null, afterScore: null, lastRenderMs: 0, hslBand: 'red',
    lastSave: null, cachedJson: null, dragIdx: -1,
    compareOn: false, comparePos: 50
  };

  function $(id) { return document.getElementById(id); }
  function toast(msg) { try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast(msg); } catch (e) {} }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
  function now() { return (root.performance && root.performance.now) ? root.performance.now() : Date.now(); }
  function round2(v) { return Math.round(v * 100) / 100; }

  /* ================================================================== */
  /* 톤 커브 수학 — 단조 3차 Hermite(PCHIP) + 256단계 LUT                  */
  /* ================================================================== */

  /* 포인트 목록을 x 오름차순으로 정리하고 [0,255] 범위로 자른다 */
  function cleanPoints(points) {
    var pts = (Array.isArray(points) ? points : []).map(function (p) {
      return { x: clamp(Number(p.x) || 0, 0, 255), y: clamp(Number(p.y) || 0, 0, 255) };
    }).sort(function (a, b) { return a.x - b.x; });
    if (!pts.length) return defaultCurve();
    if (pts[0].x > 0) pts.unshift({ x: 0, y: pts[0].y });
    if (pts[pts.length - 1].x < 255) pts.push({ x: 255, y: pts[pts.length - 1].y });
    return pts;
  }

  /* 단조 3차 Hermite 보간으로 0..255 각 입력값의 출력값을 만든다 (역전 없는 매끈한 곡선) */
  function buildCurveLut(points) {
    var pts = cleanPoints(points);
    var n = pts.length, out = new Uint8Array(256);
    if (n === 2) {
      var dx = pts[1].x - pts[0].x || 1, dy = pts[1].y - pts[0].y;
      for (var i0 = 0; i0 < 256; i0++) out[i0] = clamp(Math.round(pts[0].y + (i0 - pts[0].x) / dx * dy), 0, 255);
      return out;
    }
    var h = [], d = [], m = new Array(n);
    var i;
    for (i = 0; i < n - 1; i++) {
      h[i] = Math.max(1e-6, pts[i + 1].x - pts[i].x);
      d[i] = (pts[i + 1].y - pts[i].y) / h[i];
    }
    m[0] = d[0]; m[n - 1] = d[n - 2];
    for (i = 1; i < n - 1; i++) {
      if (d[i - 1] * d[i] <= 0) m[i] = 0;
      else m[i] = (d[i - 1] + d[i]) / 2;
    }
    for (i = 0; i < n - 1; i++) {
      if (Math.abs(d[i]) < 1e-9) { m[i] = 0; m[i + 1] = 0; continue; }
      var a = m[i] / d[i], b = m[i + 1] / d[i];
      var s = a * a + b * b;
      if (s > 9) { var t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
    }
    var seg = 0;
    for (var x = 0; x < 256; x++) {
      while (seg < n - 2 && x > pts[seg + 1].x) seg++;
      var x0 = pts[seg].x, x1 = pts[seg + 1].x, hh = Math.max(1e-6, x1 - x0);
      var u = clamp((x - x0) / hh, 0, 1), u2 = u * u, u3 = u2 * u;
      var h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
      var y = h00 * pts[seg].y + h10 * hh * m[seg] + h01 * pts[seg + 1].y + h11 * hh * m[seg + 1];
      out[x] = clamp(Math.round(y), 0, 255);
    }
    return out;
  }

  function curveIsNeutral(points) {
    var pts = cleanPoints(points);
    if (pts.length !== 2) return false;
    return Math.abs(pts[0].y) < 0.5 && Math.abs(pts[1].y - 255) < 0.5 && pts[0].x === 0 && pts[1].x === 255;
  }
  function curvesNeutral(c) {
    for (var i = 0; i < CHANNELS.length; i++) if (!curveIsNeutral(c[CHANNELS[i]] || defaultCurve())) return false;
    return true;
  }

  /* ================================================================== */
  /* HSL 변환                                                            */
  /* ================================================================== */

  /* RGB(0..255) → [h 0..360, s 0..1, l 0..1] */
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, hh = 0, ss = 0;
    if (mx !== mn) {
      var dd = mx - mn;
      ss = l > 0.5 ? dd / (2 - mx - mn) : dd / (mx + mn);
      if (mx === r) hh = (g - b) / dd + (g < b ? 6 : 0);
      else if (mx === g) hh = (b - r) / dd + 2;
      else hh = (r - g) / dd + 4;
      hh *= 60;
    }
    return [hh, ss, l];
  }

  /* [h, s, l] → [r, g, b] 0..255 */
  function hslToRgb(hh, ss, l) {
    hh = ((hh % 360) + 360) % 360;
    function hue2(p, q, t) {
      if (t < 0) t += 1; if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    }
    if (ss <= 1e-6) { var v = Math.round(l * 255); return [v, v, v]; }
    var q = l < 0.5 ? l * (1 + ss) : l + ss - l * ss, p = 2 * l - q;
    return [Math.round(hue2(p, q, hh / 360 + 1 / 3) * 255), Math.round(hue2(p, q, hh / 360) * 255), Math.round(hue2(p, q, hh / 360 - 1 / 3) * 255)];
  }

  /* 8색 밴드별 가중치(부드러운 거리 감쇠) — 색상환에서 가까운 밴드가 더 큰 영향을 준다 */
  function hslBandWeights(hue) {
    var w = new Array(HSL_BANDS.length), sum = 0, i;
    for (i = 0; i < HSL_BANDS.length; i++) {
      var dd = Math.abs(hue - HSL_BANDS[i].center);
      if (dd > 180) dd = 360 - dd;
      w[i] = dd < 48 ? Math.pow(1 - dd / 48, 1.5) : 0;
      sum += w[i];
    }
    if (sum > 1e-6) for (i = 0; i < w.length; i++) w[i] /= sum;   // 겹치는 밴드 정규화
    return w;
  }

  /* ================================================================== */
  /* 픽셀 파이프라인 (순수 함수 · ImageData 를 제자리에서 처리)            */
  /* ================================================================== */

  /* 3×3 박스 블러 복사본 (언샤프 마스크용) */
  function boxBlurGray(d, w, h) {
    var out = new Float32Array(w * h), x, y, i;
    for (i = 0, y = 0; y < h; y++) {
      for (x = 0; x < w; x++, i++) {
        var p = i * 4;
        out[i] = 0.2126 * d[p] + 0.7152 * d[p + 1] + 0.0722 * d[p + 2];
      }
    }
    var tmp = new Float32Array(w * h);
    for (y = 0; y < h; y++) {
      var row = y * w;
      for (x = 0; x < w; x++) {
        var x0 = x > 0 ? x - 1 : 0, x1 = x < w - 1 ? x + 1 : w - 1;
        tmp[row + x] = (out[row + x0] + out[row + x] + out[row + x1]) / 3;
      }
    }
    for (y = 0; y < h; y++) {
      var y0 = y > 0 ? y - 1 : 0, y1 = y < h - 1 ? y + 1 : h - 1;
      for (x = 0; x < w; x++) {
        out[y * w + x] = (tmp[y0 * w + x] + tmp[y * w + x] + tmp[y1 * w + x]) / 3;
      }
    }
    return out;
  }

  /* 메인 현상 파이프라인.
   * 입력: img(ImageData), psi(파라미터·커브·HSL·LUT), opts({lut, lutOpts})
   * 순서: 노출 → 색온도/틴트 → 톤 커브(마스터+RGB별) → 하이라이트/섀도우/화이트/블랙/대비
   *       → HSL 믹서 → 채도/생동감 → 선명도(언샤프) → 비네팅 → LUT */
  function applyDevelop(img, psi, opts) {
    opts = opts || {};
    var w = img.width, h = img.height, d = img.data, n = w * h;
    var p = psi.params || defaultParams();
    var t0 = now();
    var evK = Math.pow(2, Number(p.ev) || 0);
    var warm = (Number(p.temp) || 0) / 100, tint = (Number(p.tint) || 0) / 100;
    var rK = evK * (1 + 0.16 * warm), gK = evK * (1 - 0.10 * tint), bK = evK * (1 - 0.16 * warm);
    var contrastK = 1 + (Number(p.contrast) || 0) / 100;
    var hl = (Number(p.highlights) || 0) / 100, sh = (Number(p.shadows) || 0) / 100;
    var wh = (Number(p.whites) || 0) / 100, bl = (Number(p.blacks) || 0) / 100;
    var satK = 1 + (Number(p.sat) || 0) / 100, vib = (Number(p.vibrance) || 0) / 100;
    var sharpAmt = (Number(p.sharp) || 0) / 100, vig = (Number(p.vignette) || 0) / 100;
    var curves = psi.curves || defaultCurves();
    var useCurve = !curvesNeutral(curves);
    var lutR = null, lutG = null, lutB = null;
    if (useCurve) {
      var mst = buildCurveLut(curves.RGB || defaultCurve());
      var chR = buildCurveLut(curves.R || defaultCurve()), chG = buildCurveLut(curves.G || defaultCurve()), chB = buildCurveLut(curves.B || defaultCurve());
      lutR = new Uint8Array(256); lutG = new Uint8Array(256); lutB = new Uint8Array(256);
      for (var k = 0; k < 256; k++) { lutR[k] = chR[mst[k]]; lutG[k] = chG[mst[k]]; lutB[k] = chB[mst[k]]; }
    }
    var hsl = psi.hsl || defaultHsl();
    var hslActive = false;
    for (var bi = 0; bi < HSL_BANDS.length; bi++) {
      var bh = hsl[HSL_BANDS[bi].id];
      if (bh && (Math.abs(bh.h) > 0.01 || Math.abs(bh.s) > 0.01 || Math.abs(bh.l) > 0.01)) { hslActive = true; break; }
    }
    var needLoop = evK !== 1 || warm !== 0 || tint !== 0 || contrastK !== 1 || hl !== 0 || sh !== 0 || wh !== 0 || bl !== 0
      || satK !== 1 || vib !== 0 || sharpAmt > 0 || vig !== 0 || useCurve || hslActive;
    var i, px, r, g, b, y, wy, x, cx, cy;
    if (needLoop) {
      for (i = 0, px = 0; i < n; i++, px += 4) {
        r = d[px] * rK; g = d[px + 1] * gK; b = d[px + 2] * bK;
        if (r > 255) r = 255; if (g > 255) g = 255; if (b > 255) b = 255;
        if (useCurve) {
          r = lutR[r | 0]; g = lutG[g | 0]; b = lutB[b | 0];
        }
        // 톤 영역별 조정은 휘도 가중치를 각 채널에 같은 방향으로 더한다
        if (hl !== 0 || sh !== 0 || wh !== 0 || bl !== 0 || contrastK !== 1) {
          y = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
          var delta = 0;
          if (hl !== 0 && y > 0.45) { var hw = (y - 0.45) / 0.55; delta += hl * 0.42 * hw * hw; }
          if (sh !== 0 && y < 0.55) { var sw = (0.55 - y) / 0.55; delta += sh * 0.42 * sw * sw; }
          if (wh !== 0 && y > 0.5) { var ww = (y - 0.5) / 0.5; delta += wh * 0.30 * ww * ww; }
          if (bl !== 0 && y < 0.5) { var bw = (0.5 - y) / 0.5; delta += bl * 0.26 * bw * bw; }
          // 톤 영역별 이동량(delta)을 각 채널에 같은 방향으로 더한 뒤 0.5 피벗 대비를 적용한다
          r = ((r / 255 + delta - 0.5) * contrastK + 0.5) * 255;
          g = ((g / 255 + delta - 0.5) * contrastK + 0.5) * 255;
          b = ((b / 255 + delta - 0.5) * contrastK + 0.5) * 255;
          if (r < 0) r = 0; else if (r > 255) r = 255;
          if (g < 0) g = 0; else if (g > 255) g = 255;
          if (b < 0) b = 0; else if (b > 255) b = 255;
        }
        if (hslActive) {
          var hsv = rgbToHsl(r, g, b), hh = hsv[0], ss = hsv[1], ll = hsv[2];
          if (ss > 0.04) {
            var ws = hslBandWeights(hh), dh = 0, ds = 0, dl = 0;
            for (var q = 0; q < HSL_BANDS.length; q++) {
              if (ws[q] <= 0) continue;
              var bb = hsl[HSL_BANDS[q].id];
              if (!bb) continue;
              dh += ws[q] * bb.h * 30 / 100;         // ±30° 범위
              ds += ws[q] * bb.s / 100;              // −100..+100%
              dl += ws[q] * bb.l / 100 * 0.35;       // ±35% 광도
            }
            hh += dh;
            ss = clamp01(ss * (1 + ds));
            ll = clamp01(ll + dl * (ll > 0.5 ? (1 - ll) * 2 : ll * 2));
            var rgb2 = hslToRgb(hh, ss, ll);
            r = rgb2[0]; g = rgb2[1]; b = rgb2[2];
          }
        }
        if (satK !== 1 || vib !== 0) {
          y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          var curSat = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
          var sK = satK * (1 + vib * (1 - curSat) * 0.9);
          r = y + (r - y) * sK; g = y + (g - y) * sK; b = y + (b - y) * sK;
          if (r < 0) r = 0; else if (r > 255) r = 255;
          if (g < 0) g = 0; else if (g > 255) g = 255;
          if (b < 0) b = 0; else if (b > 255) b = 255;
        }
        d[px] = r | 0; d[px + 1] = g | 0; d[px + 2] = b | 0;
      }
    }
    if (sharpAmt > 0) {
      var blur = boxBlurGray(d, w, h);
      var amt = sharpAmt * 1.35;
      for (i = 0, px = 0; i < n; i++, px += 4) {
        var yy = 0.2126 * d[px] + 0.7152 * d[px + 1] + 0.0722 * d[px + 2];
        var diff = (yy - blur[i]) * amt;
        d[px] = clamp(Math.round(d[px] + diff), 0, 255);
        d[px + 1] = clamp(Math.round(d[px + 1] + diff), 0, 255);
        d[px + 2] = clamp(Math.round(d[px + 2] + diff), 0, 255);
      }
    }
    if (vig !== 0) {
      cx = (w - 1) / 2; cy = (h - 1) / 2;
      var maxD = Math.sqrt(cx * cx + cy * cy);
      for (i = 0, px = 0, y = 0; y < h; y++) {
        for (x = 0; x < w; x++, i++, px += 4) {
          var dx = x - cx, dy = y - cy;
          var rr = Math.sqrt(dx * dx + dy * dy) / maxD;
          var f = 1 + vig * 0.75 * Math.pow(clamp01((rr - 0.35) / 0.65), 1.6);
          d[px] = clamp(Math.round(d[px] * f), 0, 255);
          d[px + 1] = clamp(Math.round(d[px + 1] * f), 0, 255);
          d[px + 2] = clamp(Math.round(d[px + 2] * f), 0, 255);
        }
      }
    }
    if (opts.lut && root.PSLutPack && root.PSLutPack.applyLutToImageData) {
      root.PSLutPack.applyLutToImageData(img, opts.lut, opts.lutOpts || { intensity: psi.lutStrength || 60 });
    }
    // v17: 부분 보정 마스크 — 전역 현상 위에 마스크 가중치로 합성
    if (Array.isArray(psi.masks) && psi.masks.length) {
      try { applyMasks(img, psi); } catch (eM) { if (root.console) console.warn('mask apply', eM); }
    }
    state.lastRenderMs = Math.round(now() - t0);
    return img;
  }

  /* ================================================================== */
  /* v17: 부분 보정 마스크 — 가중치 맵 계산 + 픽셀 합성                     */
  /* ================================================================== */

  function segMasksNow() {
    if (!state.photoId || !root.PSAIVision || !root.PSAIVision.cachedMasks) return null;
    try { return root.PSAIVision.cachedMasks(state.photoId); } catch (e) { return null; }
  }

  /* 128×128 마스크 채널을 캔버스(w×h) 해상도로 쌍선형 업샘플해 가중치(0~1) 배열을 만든다 */
  function upsampleMask(src, sw, sh, w, h) {
    var out = new Float32Array(w * h);
    var sxRatio = sw / w, syRatio = sh / h;
    for (var y = 0; y < h; y++) {
      var fy = Math.max(0, Math.min(sh - 1, (y + 0.5) * syRatio - 0.5));
      var y0 = Math.floor(fy), y1 = Math.min(sh - 1, y0 + 1), ty = fy - y0;
      for (var x = 0; x < w; x++) {
        var fx = Math.max(0, Math.min(sw - 1, (x + 0.5) * sxRatio - 0.5));
        var x0 = Math.floor(fx), x1 = Math.min(sw - 1, x0 + 1), tx = fx - x0;
        var a = src[y0 * sw + x0] * (1 - tx) + src[y0 * sw + x1] * tx;
        var b = src[y1 * sw + x0] * (1 - tx) + src[y1 * sw + x1] * tx;
        out[y * w + x] = (a * (1 - ty) + b * ty) / 255;
      }
    }
    return out;
  }

  /* 마스크 종류별 가중치 맵(0~1) — 없으면 null (예: 세그멘테이션 미계산) */
  function maskWeights(mask, w, h) {
    var out = new Float32Array(w * h), x, y, i;
    if (mask.type === 'radial') {
      // 중앙 타원(반경 0.42) 안 = 1, 밖으로 부드럽게 0 — 피사체 강조용
      var cx = w / 2, cy = h / 2, rx = w * 0.42, ry = h * 0.42;
      for (y = 0, i = 0; y < h; y++) {
        var dy = (y - cy) / ry;
        for (x = 0; x < w; x++, i++) {
          var dx = (x - cx) / rx, dist = Math.sqrt(dx * dx + dy * dy);
          var t = clamp01((dist - 0.45) / 0.55);
          out[i] = 1 - (t * t * (3 - 2 * t));
        }
      }
      return out;
    }
    if (mask.type === 'linearTop' || mask.type === 'linearBottom') {
      // 위(하늘) 또는 아래 그라데이션: 0%→1% 위치를 0.55h→0.15h(위) / 0.45h→0.92h(아래)로 선형·스무스 전환
      var from = mask.type === 'linearTop' ? 0.58 : 0.42;
      var to = mask.type === 'linearTop' ? 0.12 : 0.92;
      for (y = 0, i = 0; y < h; y++) {
        var yn = y / h;
        var tt = clamp01((yn - from) / (to - from));
        var wv = mask.type === 'linearBottom' ? tt : 1 - tt;
        wv = wv * wv * (3 - 2 * wv);
        for (x = 0; x < w; x++, i++) out[i] = wv;
      }
      return out;
    }
    var seg = segMasksNow();
    if (!seg) return null;
    if (mask.type === 'sky') {
      out = upsampleMask(seg.sky, seg.w, seg.h, w, h);
    } else {
      var subj = upsampleMask(seg.subject, seg.w, seg.h, w, h);
      // 사람이 검출된 사진(person 점유율 3%↑)은 ADE20K person 클래스와 살리언시를 합쳐 피사체를 보강
      var summary = seg.summary || {};
      if ((summary.personPct || 0) >= 3 && seg.label) {
        var sw = seg.w, sh = seg.h, lab = seg.label;
        for (var yy = 0; yy < h; yy++) {
          var sy = Math.min(sh - 1, Math.floor(yy * sh / h));
          for (var xx = 0; xx < w; xx++) {
            var sx = Math.min(sw - 1, Math.floor(xx * sw / w));
            if (lab[sy * sw + sx] === 12) { var idx = yy * w + xx; if (subj[idx] < 0.85) subj[idx] = 0.85 + 0.15 * subj[idx]; }
          }
        }
      }
      for (i = 0; i < w * h; i++) out[i] = mask.type === 'background' ? (1 - subj[i]) : subj[i];
    }
    // 가장자리 부드럽게 — 3×3 박스 블러 1회
    var tmp = new Float32Array(out.length);
    for (y = 0; y < h; y++) {
      for (x = 0; x < w; x++) {
        var sum = 0, cnt = 0;
        for (var ky = -1; ky <= 1; ky++) {
          var yy2 = y + ky; if (yy2 < 0 || yy2 >= h) continue;
          for (var kx = -1; kx <= 1; kx++) {
            var xx2 = x + kx; if (xx2 < 0 || xx2 >= w) continue;
            sum += out[yy2 * w + xx2]; cnt++;
          }
        }
        tmp[y * w + x] = sum / cnt;
      }
    }
    return tmp;
  }

  /* RGB 박스 블러(반지름 r) — 마스크 '흐림'용 사본 */
  function boxBlurRGB(d, w, h, r) {
    var tmp = new Float32Array(w * h * 3), out = new Float32Array(w * h * 3);
    var win = 2 * r + 1, x, y, k, c, i;
    for (y = 0; y < h; y++) {
      for (c = 0; c < 3; c++) {
        var sum = 0;
        for (k = -r; k <= r; k++) { var xx = Math.max(0, Math.min(w - 1, k)); sum += d[(y * w + xx) * 4 + c]; }
        for (x = 0; x < w; x++) {
          tmp[(y * w + x) * 3 + c] = sum / win;
          var xOut = Math.min(w - 1, x + r + 1), xIn = Math.max(0, x - r);
          sum += d[(y * w + xOut) * 4 + c] - d[(y * w + xIn) * 4 + c];
        }
      }
    }
    for (x = 0; x < w; x++) {
      for (c = 0; c < 3; c++) {
        var sum2 = 0;
        for (k = -r; k <= r; k++) { var yy = Math.max(0, Math.min(h - 1, k)); sum2 += tmp[(yy * w + x) * 3 + c]; }
        for (y = 0; y < h; y++) {
          out[(y * w + x) * 3 + c] = sum2 / win;
          var yOut = Math.min(h - 1, y + r + 1), yIn = Math.max(0, y - r);
          sum2 += tmp[(yOut * w + x) * 3 + c] - tmp[(yIn * w + x) * 3 + c];
        }
      }
    }
    return out;
  }

  /* 활동 마스크를 현재 픽셀 위에 순서대로 합성한다. 원본 캔버스는 그대로 둔다 */
  function applyMasks(img, psi) {
    var w = img.width, h = img.height, d = img.data, n = w * h;
    var cx = (w - 1) / 2, cy = (h - 1) / 2, maxD = Math.sqrt(cx * cx + cy * cy);
    for (var mi = 0; mi < psi.masks.length; mi++) {
      var mask = psi.masks[mi];
      if (!mask || !mask.on) continue;
      var mp = mask.params || {};
      var ev = Number(mp.ev) || 0, ct = Number(mp.contrast) || 0, sat = Number(mp.sat) || 0;
      var tp = Number(mp.temp) || 0, bl = Number(mp.blur) || 0, vg = Number(mp.vignette) || 0;
      if (Math.abs(ev) < 0.01 && Math.abs(ct) < 0.5 && Math.abs(sat) < 0.5 && Math.abs(tp) < 0.5 && bl < 0.5 && Math.abs(vg) < 0.5) continue;
      var weights = maskWeights(mask, w, h);
      if (!weights) continue;
      var kEv = Math.pow(2, ev), warm = tp / 100 * 0.16;
      var rK = kEv * (1 + warm), gK = kEv, bK = kEv * (1 - warm);
      var cK = 1 + ct / 100, sK = 1 + sat / 100, vig = vg / 100;
      var blurred = bl >= 0.5 ? boxBlurRGB(d, w, h, Math.max(1, Math.round(bl / 100 * 9))) : null;
      for (var y = 0, i = 0, px = 0; y < h; y++) {
        for (var x = 0; x < w; x++, i++, px += 4) {
          var wgt = weights[i];
          if (wgt <= 0.004) continue;
          var r0 = d[px], g0 = d[px + 1], b0 = d[px + 2];
          var r = blurred ? blurred[i * 3] : r0, g = blurred ? blurred[i * 3 + 1] : g0, b = blurred ? blurred[i * 3 + 2] : b0;
          r *= rK; g *= gK; b *= bK;
          if (Math.abs(ct) >= 0.5) {
            r = ((r / 255 - 0.5) * cK + 0.5) * 255;
            g = ((g / 255 - 0.5) * cK + 0.5) * 255;
            b = ((b / 255 - 0.5) * cK + 0.5) * 255;
          }
          if (Math.abs(sat) >= 0.5) {
            var yy = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            r = yy + (r - yy) * sK; g = yy + (g - yy) * sK; b = yy + (b - yy) * sK;
          }
          if (Math.abs(vg) >= 0.5) {
            var dx = x - cx, dy = y - cy;
            var rr = Math.sqrt(dx * dx + dy * dy) / maxD;
            var f = 1 + vig * 0.75 * Math.pow(clamp01((rr - 0.35) / 0.65), 1.6);
            r *= f; g *= f; b *= f;
          }
          r = r < 0 ? 0 : (r > 255 ? 255 : r);
          g = g < 0 ? 0 : (g > 255 ? 255 : g);
          b = b < 0 ? 0 : (b > 255 ? 255 : b);
          d[px] = Math.round(r0 + (r - r0) * wgt);
          d[px + 1] = Math.round(g0 + (g - g0) * wgt);
          d[px + 2] = Math.round(b0 + (b - b0) * wgt);
        }
      }
    }
  }

  /* ================================================================== */
  /* Auto-Develop 진단 (점수·raw 지표 → 보정값)                            */
  /* ================================================================== */

  var GENRE_MEAN = { portrait: 112, landscape: 118, night: 58, astro: 28, arch: 112, food: 122, macro: 112, street: 108 };
  var GENRE_SPREAD = { portrait: 0.60, landscape: 0.72, night: 0.55, astro: 0.55, arch: 0.66, food: 0.64, macro: 0.64, street: 0.64 };

  /* 기울기·장르·색온도에 맞는 추천 LUT 프리셋 id (PSLutPack 24종 중에서 고른다) */
  function recommendLut(photo, d) {
    var genre = d.genre;
    if (genre === 'portrait') return (d.mean > 150 ? 'cleanbright' : (d.warmCast > 0.03 ? 'softskin' : 'portra400'));
    if (genre === 'night') return (d.warmCast > 0.04 ? 'tokyonight' : 'cinestill800t');
    if (genre === 'astro') return 'bluehour';
    if (genre === 'food') return (d.warmCast < -0.03 ? 'gold200' : 'cafevintage');
    if (genre === 'arch') return (d.satLow ? 'nordiccool' : 'provia100f');
    if (genre === 'landscape') return (d.satLow ? 'mutedgreen' : (d.warmCast > 0.03 ? 'gold200' : 'velvia50'));
    // street / 그 외
    if (d.satLow) return 'mutedgreen';
    return (d.mean > 155 ? 'classicchrome' : 'tealorange');
  }

  /* 사진 레코드(PSApp.getPhoto) → 자동 후보정 설계도.
   * 반환: { items:[{key,label,on,value,reason}], params, curves, hsl, lutId, lutStrength, levelDeg, summary } */
  function diagnose(photo) {
    var sc = (photo && photo.scores) || {};
    var raw = (photo && photo.raw) || {};
    var ex = raw.exposure || {};
    var wb = raw.wb || {};
    var co = raw.color || {};
    var vis = raw.vision || {};
    var human = vis.human || {};
    var genre = sc.genre || (raw.sceneAuto && raw.sceneAuto.genre) || 'street';
    var mean = Number(ex.mean) || 0;
    var clipHi = Number(ex.clipHi) || 0, clipLo = Number(ex.clipLo) || 0;
    var spread = Number(ex.spread) || 0;
    var darkFrac = Number(ex.darkFrac) || 0;
    var rbDev = Number(wb.rbDev) || Number(co.castRb) || 0;
    var tintDev = Number(wb.tint) || Number(co.castTint) || 0;
    var oversat = Number(co.oversatPct) || 0;
    var tiltSigned = 0;
    if (vis.tilt && vis.tilt.axis !== 'none' && isFinite(vis.tilt.signed)) tiltSigned = Number(vis.tilt.signed) || 0;
    else if (raw.composition && isFinite(raw.composition.tiltSigned)) tiltSigned = Number(raw.composition.tiltSigned) || 0;
    var targetMean = GENRE_MEAN[genre] != null ? GENRE_MEAN[genre] : 110;
    var targetSpread = GENRE_SPREAD[genre] != null ? GENRE_SPREAD[genre] : 0.65;
    var lowKey = (genre === 'night' || genre === 'astro');
    var d = { genre: genre, mean: mean, warmCast: rbDev, satLow: (Number(sc.color) || 0) < 72 || oversat < 0 && false };

    var params = defaultParams();
    var items = [];

    /* 1) 노출 — 장르별 목표 평균 밝기와의 차이를 EV 로 환산 (노출 점수가 낮을수록 크게) */
    var evScore = Number(sc.exposure);
    if (!isFinite(evScore)) evScore = 70;
    var ev = 0;
    if (mean > 2 && evScore < 92) {
      ev = Math.log2(targetMean / Math.max(6, mean)) * (evScore < 60 ? 1.0 : 0.75);
      ev = clamp(ev, lowKey ? -0.8 : -1.5, lowKey ? 1.0 : 1.5);
      if (Math.abs(ev) < 0.12) ev = 0;
    }
    if (ev !== 0) { params.ev = round2(ev); items.push({ key: 'exposure', label: '노출', on: true, value: (ev > 0 ? '+' : '') + ev.toFixed(2) + ' EV', reason: '평균 밝기 ' + Math.round(mean) + ' (목표 ' + targetMean + ') · 노출 ' + SD(evScore) + '점' }); }

    /* 2) 하이라이트 회수 / 섀도우 살리기 / 화이트·블랙 포인트 */
    var hlV = 0, shV = 0, whV = 0, blV = 0;
    if (clipHi > 0.012) { hlV = clamp(-Math.round(clipHi * 100 * 5.5), -85, -10); }
    if (clipLo > 0.03 || (darkFrac > 0.32 && !lowKey)) { shV = clamp(Math.round((clipLo * 100 * 3 + darkFrac * 60)), 10, 75); }
    if (!lowKey && (Number(ex.p98) || 255) < 215 && evScore < 88) whV = clamp(Math.round((215 - (Number(ex.p98) || 255)) * 0.6), 0, 40);
    if ((Number(ex.p02) || 0) > 22 && clipLo < 0.02) blV = clamp(-Math.round(((Number(ex.p02) || 0) - 22) * 0.8), -45, 0);
    if (hlV || shV || whV || blV) {
      params.highlights = hlV; params.shadows = shV; params.whites = whV; params.blacks = blV;
      var toneBits = [];
      if (hlV) toneBits.push('하이라이트 ' + hlV);
      if (shV) toneBits.push('섀도우 +' + shV);
      if (whV) toneBits.push('화이트 +' + whV);
      if (blV) toneBits.push('블랙 ' + blV);
      items.push({ key: 'tone', label: '하이라이트·섀도우', on: true, value: toneBits.join(' · '), reason: '날아간 하이라이트 ' + (clipHi * 100).toFixed(1) + '% · 뭉개진 섀도우 ' + (clipLo * 100).toFixed(1) + '% · 어두운 픽셀 ' + Math.round(darkFrac * 100) + '%' });
    }

    /* 3) 대비 — 계조 폭(spread)이 장르 목표보다 좁으면 올리고, 과하면 낮춘다 */
    var cV = 0;
    if (spread > 0.05) {
      var cDelta = (targetSpread - spread) / targetSpread;
      cV = clamp(Math.round(cDelta * 70), -35, 40);
      if (Math.abs(cV) < 6) cV = 0;
    }
    if (cV !== 0) { params.contrast = cV; items.push({ key: 'contrast', label: '대비', on: true, value: (cV > 0 ? '+' : '') + cV, reason: '계조 폭 ' + spread.toFixed(2) + ' (목표 ' + targetSpread + ')' }); }

    /* 4) 화이트밸런스 — 색캐스트(rbDev·tint)의 반대 방향으로 색온도·틴트를 민다 */
    var wbScore = Number(sc.wb);
    if (!isFinite(wbScore)) wbScore = 80;
    var tV = 0, tnV = 0;
    if (wbScore < 92 && (Math.abs(rbDev) > 0.012 || Math.abs(tintDev) > 0.008)) {
      tV = clamp(Math.round(-rbDev * 420), -55, 55);
      tnV = clamp(Math.round(-tintDev * 420), -45, 45);
      if (Math.abs(tV) < 3) tV = 0;
      if (Math.abs(tnV) < 3) tnV = 0;
    }
    if (tV !== 0 || tnV !== 0) {
      params.temp = tV; params.tint = tnV;
      items.push({ key: 'wb', label: '색온도·틴트', on: true, value: (tV > 0 ? '+' : '') + tV + ' / ' + (tnV > 0 ? '+' : '') + tnV, reason: (rbDev > 0 ? '따뜻한 캐스트' : '차가운 캐스트') + ' ' + rbDev.toFixed(3) + ' · WB ' + SD(wbScore) + '점' });
    }

    /* 5) 채도·생동감 — 과포화면 낮추고, 색감 점수가 낮으면 올린다 */
    var sV = 0, vV = 0, cScore = Number(sc.color);
    if (!isFinite(cScore)) cScore = 75;
    if (oversat > 0.03) { sV = clamp(-Math.round(oversat * 350), -40, -8); }
    else if (cScore < 80) { sV = clamp(Math.round((80 - cScore) * 0.9), 0, 26); vV = clamp(Math.round((80 - cScore) * 0.8), 0, 24); }
    if (sV || vV) {
      params.sat = sV; params.vibrance = vV;
      items.push({ key: 'sat', label: '채도·생동감', on: true, value: (sV > 0 ? '+' : '') + sV + ' / ' + (vV > 0 ? '+' : '') + vV, reason: oversat > 0.03 ? '과포화 픽셀 ' + (oversat * 100).toFixed(1) + '%' : '색감 ' + SD(cScore) + '점' });
    }

    /* 6) 선명도 — 초점 점수가 낮을 때만 약하게 언샤프 (과보정 방지) */
    var shScore = Number(sc.sharp);
    if (!isFinite(shScore)) shScore = 70;
    var shVn = 0;
    if (shScore < 62) shVn = clamp(Math.round((62 - shScore) * 0.7), 8, 32);
    if (shVn > 0) { params.sharp = shVn; items.push({ key: 'sharp', label: '선명도', on: true, value: '+' + shVn, reason: '초점 ' + SD(shScore) + '점' }); }

    /* 7) 추천 LUT — 장르·밝기·색온도에 맞는 필름/시네마 프리셋 */
    var lutId = '', lutStrength = 0;
    if (root.PSLutPack && root.PSLutPack.PRESETS) {
      lutId = recommendLut(photo, d);
      lutStrength = cScore < 85 ? 55 : 40;
      items.push({ key: 'lut', label: '추천 LUT', on: true, value: lutId + ' ' + lutStrength + '%', reason: genre + ' 장르 · 색감 ' + Math.round(cScore) + '점 · ' + (rbDev > 0 ? '웜' : (rbDev < 0 ? '쿨' : '중립')) });
    }

    /* 8) 수평 교정값 — 기울기가 0.5° 이상 6° 이하일 때만 */
    var levelDeg = 0;
    if (Math.abs(tiltSigned) >= 0.5 && Math.abs(tiltSigned) <= 6) {
      levelDeg = round2(-tiltSigned);
      items.push({ key: 'level', label: '수평 교정', on: true, value: (levelDeg > 0 ? '+' : '') + levelDeg.toFixed(1) + '°', reason: '기울기 ' + tiltSigned.toFixed(1) + '° 감지' });
    }

    /* 대비가 추천됐으면 기본 S자 커브도 함께 (RGB 채널) */
    var curves = defaultCurves();
    if (cV >= 8) curves.RGB = [{ x: 0, y: 0 }, { x: 64, y: 54 }, { x: 192, y: 202 }, { x: 255, y: 255 }];
    else if (cV <= -8) curves.RGB = [{ x: 0, y: 0 }, { x: 64, y: 72 }, { x: 192, y: 184 }, { x: 255, y: 255 }];

    return {
      genre: genre, items: items, params: params, curves: curves, hsl: defaultHsl(),
      lutId: lutId, lutStrength: lutStrength, levelDeg: levelDeg,
      summary: items.length ? items.map(function (it) { return it.label + ' ' + it.value; }).join(' · ') : '이미 균형이 잘 잡혀 추가 보정이 필요 없어요'
    };
  }

  /* ================================================================== */
  /* 미리보기 렌더                                                        */
  /* ================================================================== */

  function hasAnyEdit(psi) {
    var p = psi.params || {};
    for (var i = 0; i < SLIDERS.length; i++) if (Math.abs(Number(p[SLIDERS[i].key]) || 0) > 1e-4) return true;
    if (Array.isArray(psi.masks) && psi.masks.some(function (m) { return m && m.on; })) return true;
    return !curvesNeutral(psi.curves || defaultCurves()) || !!psi.lutId || Math.abs(psi.levelDeg || 0) > 0.01 || hslAny(psi.hsl);
  }
  function hslAny(hsl) {
    if (!hsl) return false;
    for (var i = 0; i < HSL_BANDS.length; i++) {
      var b = hsl[HSL_BANDS[i].id];
      if (b && (Math.abs(b.h) > 0.01 || Math.abs(b.s) > 0.01 || Math.abs(b.l) > 0.01)) return true;
    }
    return false;
  }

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

  function ensureBase(id, maxSide) {
    maxSide = maxSide || 900;
    if (state.base && state.baseFor === id + '@' + maxSide) return Promise.resolve(state.base);
    return loadBase(id, maxSide).then(function (rec) {
      if (!rec) return null;
      if (state.photoId !== id) return null;
      state.base = rec; state.baseFor = id + '@' + maxSide;
      return rec;
    });
  }

  /* 현재 psi 를 적용한 캔버스를 만든다 (수평 회전 → 픽셀 현상 → LUT). 원본은 건드리지 않는다 */
  function renderPsiToCanvas(base, psi) {
    var src = base.canvas;
    if (psi.levelDeg && root.PSAutoLevel && root.PSAutoLevel.rotateCropCanvas) {
      src = root.PSAutoLevel.rotateCropCanvas(base.canvas, psi.levelDeg);
    }
    var c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
    var ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(src, 0, 0);
    var id = ctx.getImageData(0, 0, c.width, c.height);
    var lut = null, lutOpts = null;
    if (psi.lutId && root.PSLutPack && root.PSLutPack.lutForPreset) {
      lut = root.PSLutPack.lutForPreset(psi.lutId);
      var pr = null;
      if (root.PSLutPack.PRESETS) for (var i = 0; i < root.PSLutPack.PRESETS.length; i++) if (root.PSLutPack.PRESETS[i].id === psi.lutId) { pr = root.PSLutPack.PRESETS[i]; break; }
      lutOpts = { intensity: psi.lutStrength || 60, grain: 0, halation: pr ? pr.halation : 0, grainOn: false, halationOn: true };
    }
    applyDevelop(id, psi, lut ? { lut: lut, lutOpts: lutOpts } : null);
    ctx.putImageData(id, 0, 0);
    return c;
  }

  function render() {
    var cv = $('lrToneCanvas'), viewer = $('dViewer');
    if (!cv || !viewer) return;
    if (!state.base) return;
    if (!hasAnyEdit(state.psi)) {
      viewer.classList.remove('show-tone');
      cv.width = 0; cv.height = 0;
      var inf0 = $('pdInfo'); if (inf0) inf0.textContent = '조정 없음 · 원본 그대로';
      applyCompare();
      return;
    }
    var token = ++state.renderToken;
    state.previewBusy = true;
    // 복제 캔버스로 계산 (원본 state.base.canvas 보존)
    var out = renderPsiToCanvas(state.base, state.psi);
    if (token !== state.renderToken) return;
    if (cv.width !== out.width) cv.width = out.width;
    if (cv.height !== out.height) cv.height = out.height;
    cv.getContext('2d').drawImage(out, 0, 0);
    viewer.classList.add('show-tone');
    var info = $('pdInfo');
    if (info) info.textContent = describePsi(state.psi) + ' · ' + state.lastRenderMs + 'ms (' + out.width + '×' + out.height + ')';
    state.previewBusy = false;
    applyCompare();
  }

  /* v17: 비포/애프터 분할 — 원본 위에 보정본을 comparePos% 부터 덮어슴 */
  function applyCompare() {
    var viewer = $('dViewer'), line = $('dCompareLine'), cv = $('lrToneCanvas');
    var on = !!(state.compareOn && state.open && cv && cv.width > 0 && hasAnyEdit(state.psi));
    if (viewer) viewer.classList.toggle('is-compare', on);
    if (line) { line.hidden = !on; line.style.left = state.comparePos + '%'; }
    if (cv) {
      var clip = on ? ('inset(0 0 0 ' + state.comparePos + '%)') : '';
      cv.style.clipPath = clip; cv.style.webkitClipPath = clip;
    }
    var btn = $('pdCompareBtn');
    if (btn) { btn.setAttribute('aria-pressed', on ? 'true' : 'false'); btn.classList.toggle('is-on', on); }
  }
  function setCompare(on) {
    state.compareOn = !!on;
    if (state.compareOn && !hasAnyEdit(state.psi)) { toast('먼저 Auto-Develop 또는 슬라이더로 현상을 조정해 주세요'); state.compareOn = false; }
    applyCompare();
  }
  function setCompareFromX(clientX) {
    var frame = $('dFrame'); if (!frame) return;
    var r = frame.getBoundingClientRect(); if (!r.width) return;
    state.comparePos = Math.max(0, Math.min(100, ((clientX - r.left) / r.width) * 100));
    applyCompare();
  }

  function describePsi(psi) {
    var p = psi.params, bits = [];
    SLIDERS.forEach(function (s) {
      var v = Number(p[s.key]) || 0;
      if (Math.abs(v) > 1e-4) bits.push(s.label + ' ' + (v > 0 && s.key !== 'sharp' ? '+' : '') + (s.key === 'ev' ? v.toFixed(2) + 'EV' : Math.round(v)));
    });
    if (!curvesNeutral(psi.curves)) bits.push('톤 커브');
    if (hslAny(psi.hsl)) bits.push('HSL');
    if (psi.lutId) bits.push('LUT ' + psi.lutId + ' ' + psi.lutStrength + '%');
    if (psi.levelDeg) bits.push('수평 ' + psi.levelDeg.toFixed(1) + '°');
    if (Array.isArray(psi.masks) && psi.masks.length) {
      var onM = psi.masks.filter(function (m) { return m && m.on; });
      if (onM.length) bits.push('마스크 ' + onM.length + '개(' + onM.map(function (m) { return (MASK_TYPES[m.type] ? MASK_TYPES[m.type].short : m.type); }).join('·') + ')');
    }
    return bits.length ? bits.join(' · ') : '조정 없음';
  }

  /* ================================================================== */
  /* 예상 점수 재계산 (보정된 픽셀을 엔진 v8 로 다시 채점)                  */
  /* ================================================================== */

  /* 미리보기 픽셀의 밝기·클리핑·색캐스트·과포화 통계 (순수 함수) */
  function imageStats(img) {
    var d = img.data, n = img.width * img.height, i, p;
    var hist = new Uint32Array(256);
    var sumY = 0, sumY2 = 0, sumR = 0, sumG = 0, sumB = 0, satSum = 0, over = 0, cnt = 0;
    for (i = 0, p = 0; i < n; i++, p += 4) {
      if (d[p + 3] < 8) continue;
      var r = d[p], g = d[p + 1], b = d[p + 2];
      var y = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
      hist[y]++; sumY += y; sumY2 += y * y; sumR += r; sumG += g; sumB += b; cnt++;
      var mx = r > g ? (r > b ? r : b) : (g > b ? g : b), mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
      var sat = mx ? (mx - mn) / mx : 0;
      satSum += sat;
      if (sat > 0.9 && mx > 140) over++;
    }
    if (!cnt) return null;
    function pct(q) { var want = cnt * q, acc = 0; for (var k = 0; k < 256; k++) { acc += hist[k]; if (acc >= want) return k; } return 255; }
    var mean = sumY / cnt;
    var clipHi = 0, clipLo = 0, dark = 0, bright = 0;
    for (var yv = 250; yv < 256; yv++) clipHi += hist[yv];
    for (var yl = 0; yl <= 5; yl++) clipLo += hist[yl];
    for (var yd = 0; yd < 52; yd++) dark += hist[yd];
    for (var yb = 205; yb < 256; yb++) bright += hist[yb];
    return {
      mean: mean, std: Math.sqrt(Math.max(0, sumY2 / cnt - mean * mean)),
      clipHi: clipHi / cnt, clipLo: clipLo / cnt, darkFrac: dark / cnt, brightFrac: bright / cnt,
      p02: pct(0.02), p05: pct(0.05), p50: pct(0.50), p95: pct(0.95), p98: pct(0.98), p995: pct(0.995),
      rb: (sumR - sumB) / (sumR + sumB + 1e-6), tint: (sumG - (sumR + sumB) / 2) / (sumG + (sumR + sumB) / 2 + 1e-6),
      oversat: over / cnt, sat: satSum / cnt
    };
  }

  /* 예상 점수 재계산.
   * 미리보기의 "전/후" 픽셀 통계 차이(평균 밝기·클리핑·계조 폭·색캐스트·과포화·수평)를
   * 원본 raw 지표 사본에 그대로 옮긴 뒤 엔진 v8 로 다시 채점한다.
   * 이렇게 하면 미리보기 해상도/재인코딩 차이로 점수가 통째로 흔들리지 않고,
   * 현상으로 바뀐 노출·WB·색감·수평 만큼만 점수가 변한다. */
  function rescore(photo, psi) {
    return ensureBase(state.photoId, 900).then(function (base) {
      if (!base || !root.PhotoEngine || !root.PhotoEngine.scoreRaw || !photo || !photo.raw) return null;
      var bctx = base.canvas.getContext('2d', { willReadFrequently: true });
      var bStats = imageStats(bctx.getImageData(0, 0, base.w, base.h));
      var out = renderPsiToCanvas(base, psi);
      var octx = out.getContext('2d', { willReadFrequently: true });
      var aStats = imageStats(octx.getImageData(0, 0, out.width, out.height));
      out.width = 0; out.height = 0;
      if (!bStats || !aStats) return null;
      var raw2 = JSON.parse(JSON.stringify(photo.raw));
      if (!raw2.exposure) raw2.exposure = {};
      var ex = raw2.exposure, dMean = aStats.mean - bStats.mean;
      ex.mean = clamp((Number(ex.mean) || bStats.mean) + dMean, 0, 255);
      ex.std = clamp((Number(ex.std) || bStats.std) * (aStats.std / Math.max(1, bStats.std)), 1, 120);
      ['p02', 'p05', 'p50', 'p95', 'p98', 'p995'].forEach(function (k) { if (ex[k] != null) ex[k] = clamp(Number(ex[k]) + dMean * 1.05, 0, 255); });
      ex.spread = clamp(((Number(ex.p98) || bStats.p98) - (Number(ex.p02) || bStats.p02)) / 255, 0, 1);
      ex.clipHi = clamp((Number(ex.clipHi) || 0) + (aStats.clipHi - bStats.clipHi), 0, 1);
      ex.clipLo = clamp((Number(ex.clipLo) || 0) + (aStats.clipLo - bStats.clipLo), 0, 1);
      ex.darkFrac = clamp((Number(ex.darkFrac) || 0) + (aStats.darkFrac - bStats.darkFrac), 0, 1);
      ex.brightFrac = clamp((Number(ex.brightFrac) || 0) + (aStats.brightFrac - bStats.brightFrac), 0, 1);
      var drb = aStats.rb - bStats.rb, dtint = aStats.tint - bStats.tint;
      if (raw2.wb) {
        raw2.wb.rbDev = clamp((Number(raw2.wb.rbDev) || 0) + drb, -1, 1);
        raw2.wb.tint = clamp((Number(raw2.wb.tint) || 0) + dtint, -1, 1);
      }
      if (raw2.color) {
        raw2.color.castRb = clamp((Number(raw2.color.castRb) || 0) + drb, -1, 1);
        raw2.color.castTint = clamp((Number(raw2.color.castTint) || 0) + dtint, -1, 1);
        raw2.color.oversatPct = clamp((Number(raw2.color.oversatPct) || 0) + (aStats.oversat - bStats.oversat), 0, 1);
      }
      if (psi.levelDeg) {
        if (raw2.composition) { raw2.composition.tiltDeg = 0; raw2.composition.tiltSigned = 0; }
        if (raw2.vision && raw2.vision.tilt) { raw2.vision.tilt.signed = 0; raw2.vision.tilt.deg = 0; raw2.vision.tilt.axis = 'none'; }
      }
      var genre = (photo.scores && photo.scores.genre) || (photo.raw.sceneAuto && photo.raw.sceneAuto.genre) || 'street';
      var weights = (photo.scores && photo.scores.weights) || null;
      var sc2;
      try { sc2 = root.PhotoEngine.scoreRaw(raw2, weights ? { genre: genre, weights: weights } : { genre: genre }); } catch (e) { sc2 = null; }
      if (!sc2) return null;
      return {
        before: photo.scores ? SD(photo.scores.total) : -100, after: SD(sc2.total),
        gradeBefore: photo.scores ? photo.scores.grade : '', gradeAfter: sc2.grade, delta: SD(sc2.total) - (photo.scores ? SD(photo.scores.total) : -100),
        metrics: { sharp: SD(sc2.sharp), exposure: SD(sc2.exposure), color: SD(sc2.color), wb: SD(sc2.wb), composition: SD(sc2.composition) }
      };
    }).catch(function () { return null; });
  }

  function updateScoreChip() {
    var chip = $('pdScoreChip');
    if (!chip) return;
    if (state.afterScore == null) { chip.textContent = state.beforeScore != null ? '현재 ' + state.beforeScore + '점' : ''; return; }
    var d = state.afterScore - state.beforeScore;
    chip.textContent = '예상 ' + state.beforeScore + ' → ' + state.afterScore + '점 (' + (d >= 0 ? '+' : '') + d + ')';
    chip.classList.toggle('is-up', d > 0);
    chip.classList.toggle('is-down', d < 0);
  }

  /* ================================================================== */
  /* 패널 UI — 슬라이더 · 커브 · HSL · 자동 항목                           */
  /* ================================================================== */

  function syncSliders() {
    SLIDERS.forEach(function (s) {
      var el = $(SLIDER_IDS[s.key]), v = $(SLIDER_IDS[s.key] + 'Val');
      if (el) el.value = String(state.psi.params[s.key]);
      if (v) v.textContent = fmtSlider(s, state.psi.params[s.key]);
    });
  }
  function fmtSlider(s, raw) {
    var v = Number(raw) || 0;
    if (s.key === 'ev') return (v > 0 ? '+' : '') + v.toFixed(2) + ' EV';
    return (v > 0 && s.key !== 'sharp' ? '+' : '') + Math.round(v);
  }

  function renderItems() {
    var box = $('pdItems');
    if (!box) return;
    if (!state.items.length) { box.innerHTML = '<span class="pd-empty">Auto-Develop 를 누르면 부족한 항목만 자동으로 골라 적용합니다</span>'; return; }
    box.innerHTML = state.items.map(function (it) {
      return '<button type="button" class="chip pd-item' + (it.on ? ' is-on' : '') + '" data-pditem="' + esc(it.key) + '" aria-pressed="' + (it.on ? 'true' : 'false') + '" title="' + esc(it.reason) + '"><b>' + esc(it.label) + '</b> <span class="mono">' + esc(it.value) + '</span></button>';
    }).join('');
  }

  /* 자동 항목 ON/OFF 를 현재 psi 에 반영한다 (auto 설계도는 state.auto 에 보존) */
  function applyItemsToPsi() {
    var A = state.auto;
    if (!A) return;
    var on = {};
    state.items.forEach(function (it) { on[it.key] = it.on; });
    var psi = defaultState();
    // v17: 자동 설계를 다시 계산해도 사용자가 만든 부분 보정 마스크는 그대로 유지
    if (state.psi && Array.isArray(state.psi.masks)) psi.masks = state.psi.masks;
    if (on.exposure) psi.params.ev = A.params.ev;
    if (on.tone) { psi.params.highlights = A.params.highlights; psi.params.shadows = A.params.shadows; psi.params.whites = A.params.whites; psi.params.blacks = A.params.blacks; }
    if (on.contrast) { psi.params.contrast = A.params.contrast; if (!curveIsNeutral(A.curves.RGB)) psi.curves.RGB = A.curves.RGB.map(function (p) { return { x: p.x, y: p.y }; }); }
    if (on.wb) { psi.params.temp = A.params.temp; psi.params.tint = A.params.tint; }
    if (on.sat) { psi.params.sat = A.params.sat; psi.params.vibrance = A.params.vibrance; }
    if (on.sharp) psi.params.sharp = A.params.sharp;
    if (on.lut) { psi.lutId = A.lutId; psi.lutStrength = A.lutStrength; }
    if (on.level) psi.levelDeg = A.levelDeg;
    state.psi = psi;
  }

  /* ---------- 톤 커브 그리기 · 드래그 ---------- */

  function curveCanvasGeometry(cv) {
    var pad = 14, W = cv.width, H = cv.height;
    return { x0: pad, y0: pad, w: W - pad * 2, h: H - pad * 2 };
  }
  function drawCurve() {
    var cv = $('pdCurve');
    if (!cv) return;
    var ctx = cv.getContext('2d');
    var g = curveCanvasGeometry(cv);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = '#0B0B0C'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 1;
    for (var i = 1; i < 4; i++) {
      var gx = g.x0 + g.w * i / 4, gy = g.y0 + g.h * i / 4;
      ctx.beginPath(); ctx.moveTo(gx, g.y0); ctx.lineTo(gx, g.y0 + g.h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(g.x0, gy); ctx.lineTo(g.x0 + g.w, gy); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath(); ctx.moveTo(g.x0, g.y0 + g.h); ctx.lineTo(g.x0 + g.w, g.y0); ctx.stroke();
    // 다른 채널은 흐리게, 선택 채널은 밝게
    CHANNELS.forEach(function (ch) {
      var pts = cleanPoints(state.psi.curves[ch]);
      var lut = buildCurveLut(pts);
      ctx.strokeStyle = ch === state.ch ? (ch === 'R' ? '#FF6B6B' : ch === 'G' ? '#4CD964' : ch === 'B' ? '#5AC8FA' : '#FFFFFF') : 'rgba(255,255,255,0.16)';
      ctx.lineWidth = ch === state.ch ? 2 : 1.2;
      ctx.beginPath();
      for (var x = 0; x <= 255; x += 3) {
        var px = g.x0 + (x / 255) * g.w, py = g.y0 + g.h - (lut[x] / 255) * g.h;
        if (x === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
      if (ch === state.ch) {
        pts.forEach(function (pt, idx) {
          var cx = g.x0 + (pt.x / 255) * g.w, cy = g.y0 + g.h - (pt.y / 255) * g.h;
          ctx.fillStyle = idx === state.dragIdx ? '#1473E6' : '#FFFFFF';
          ctx.beginPath(); ctx.arc(cx, cy, idx === state.dragIdx ? 7 : 5, 0, Math.PI * 2); ctx.fill();
        });
      }
    });
    var info = $('pdCurveInfo');
    if (info) info.textContent = state.ch + ' 채널 · 포인트 ' + state.psi.curves[state.ch].length + '개 (드래그로 이동 · 빈 곳 클릭으로 추가 · 더블클릭/오른쪽 클릭으로 삭제)';
  }

  function curvePointAt(cv, ev) {
    var r = cv.getBoundingClientRect();
    var g = curveCanvasGeometry(cv);
    var x = (ev.clientX - r.left) * (cv.width / r.width), y = (ev.clientY - r.top) * (cv.height / r.height);
    return { x: clamp((x - g.x0) / g.w * 255, 0, 255), y: clamp((1 - (y - g.y0) / g.h) * 255, 0, 255), px: x, py: y };
  }

  function bindCurve() {
    var cv = $('pdCurve');
    if (!cv) return;
    cv.addEventListener('pointerdown', function (ev) {
      ev.preventDefault();
      var pts = state.psi.curves[state.ch] = cleanPoints(state.psi.curves[state.ch]);
      var m = curvePointAt(cv, ev), best = -1, bd = 1e9;
      for (var i = 0; i < pts.length; i++) {
        var g = curveCanvasGeometry(cv);
        var px = g.x0 + pts[i].x / 255 * g.w, py = g.y0 + g.h - pts[i].y / 255 * g.h;
        var dd = Math.hypot(px - m.px, py - m.py);
        if (dd < bd) { bd = dd; best = i; }
      }
      if (best >= 0 && bd <= 16) {
        state.dragIdx = best;
      } else {
        var np = { x: Math.round(m.x), y: Math.round(m.y) };
        pts.push(np); pts.sort(function (a, b) { return a.x - b.x; });
        state.dragIdx = pts.indexOf(np);
      }
      cv.setPointerCapture && cv.setPointerCapture(ev.pointerId);
      drawCurve();
      scheduleRender(true);
    });
    cv.addEventListener('pointermove', function (ev) {
      if (state.dragIdx < 0) return;
      var pts = state.psi.curves[state.ch];
      if (!pts || !pts[state.dragIdx]) return;
      var m = curvePointAt(cv, ev);
      var idx = state.dragIdx;
      var isEnd = idx === 0 || idx === pts.length - 1;
      pts[idx].y = Math.round(m.y);
      if (!isEnd) {
        var lo = pts[idx - 1].x + 4, hi = pts[idx + 1].x - 4;
        pts[idx].x = Math.round(clamp(m.x, lo, Math.max(lo, hi)));
      }
      drawCurve();
      scheduleRender(true);
    });
    var up = function () { if (state.dragIdx >= 0) { state.dragIdx = -1; drawCurve(); } };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('contextmenu', function (ev) { ev.preventDefault(); removeCurvePointAt(cv, ev); });
    cv.addEventListener('dblclick', function (ev) { removeCurvePointAt(cv, ev); });
  }
  function removeCurvePointAt(cv, ev) {
    var pts = state.psi.curves[state.ch];
    if (!pts || pts.length <= 2) return;
    var m = curvePointAt(cv, ev), best = -1, bd = 1e9, g = curveCanvasGeometry(cv);
    for (var i = 1; i < pts.length - 1; i++) {
      var px = g.x0 + pts[i].x / 255 * g.w, py = g.y0 + g.h - pts[i].y / 255 * g.h;
      var dd = Math.hypot(px - m.px, py - m.py);
      if (dd < bd) { bd = dd; best = i; }
    }
    if (best > 0 && bd <= 20) { pts.splice(best, 1); drawCurve(); scheduleRender(true); }
  }

  /* ---------- HSL 컨트롤 ---------- */

  function renderHsl() {
    var box = $('pdHslChips');
    if (box) {
      box.innerHTML = HSL_BANDS.map(function (b) {
        var v = state.psi.hsl[b.id] || { h: 0, s: 0, l: 0 };
        var changed = Math.abs(v.h) > 0.01 || Math.abs(v.s) > 0.01 || Math.abs(v.l) > 0.01;
        return '<button type="button" class="chip pd-hsl-chip' + (state.hslBand === b.id ? ' is-on' : '') + (changed ? ' is-changed' : '') + '" data-pdhsl="' + b.id + '" aria-pressed="' + (state.hslBand === b.id ? 'true' : 'false') + '"><i style="background:' + b.c + '"></i>' + b.label + '</button>';
      }).join('');
    }
    var band = state.hslBand || 'red';
    var cur = state.psi.hsl[band] || { h: 0, s: 0, l: 0 };
    var map = [['pdHslH', 'h'], ['pdHslS', 's'], ['pdHslL', 'l']];
    map.forEach(function (m) {
      var el = $(m[0]), val = $(m[0] + 'Val');
      if (el) el.value = String(cur[m[1]]);
      if (val) val.textContent = (cur[m[1]] > 0 ? '+' : '') + Math.round(cur[m[1]]);
    });
    var lbl = $('pdHslBandName');
    if (lbl) { var bb = HSL_BANDS.filter(function (x) { return x.id === band; })[0]; lbl.textContent = bb ? bb.label : band; }
  }

  /* ---------- 자동 후보정 실행 ---------- */

  function updateAutoInfo(r) {
    var info = $('pdAutoInfo');
    if (!info) return;
    if (!state.auto) { info.textContent = ''; return; }
    var onItems = state.items.filter(function (it) { return it.on; });
    if (!onItems.length) { info.textContent = 'Auto-Develop: 예상 점수를 올리는 항목이 없어 보정 없이 원본을 유지합니다'; return; }
    info.textContent = 'Auto-Develop: ' + onItems.map(function (it) { return it.label + ' ' + it.value; }).join(' · ');
  }

  function runAuto() {
    var id = state.photoId;
    if (!id || !root.PSApp) return;
    var photo = root.PSApp.getPhoto(id);
    if (!photo) { toast('사진을 찾지 못했어요'); return; }
    var A = diagnose(photo);
    state.auto = A;
    state.items = A.items.map(function (it) { return Object.assign({}, it); });
    state.beforeScore = photo.scores ? SD(photo.scores.total) : null;
    state.afterScore = null;
    applyItemsToPsi();
    syncSliders(); renderItems(); renderHsl(); drawCurve(); updateScoreChip();
    var info = $('pdAutoInfo');
    if (info) info.textContent = 'Auto-Develop: ' + A.summary;
    ensureBase(id, 900).then(function () {
      render();
      return rescore(photo, state.psi);
    }).then(function (r) {
      if (!r) return null;
      state.beforeScore = r.before;
      if (r.after >= r.before || state.items.length <= 1) {
        state.afterScore = r.after; updateScoreChip(); updateAutoInfo(r);
        return r;
      }
      // 예상 점수가 내려가면 항목을 하나씩 빼 보고 가장 좋은 조합을 고른다 (그리디)
      var active = [];
      state.items.forEach(function (it, i) { if (it.on) active.push(i); });
      var best = { idx: -1, r: r };
      var chain = Promise.resolve();
      active.forEach(function (idx) {
        chain = chain.then(function () {
          var backup = state.items.map(function (it) { return it.on; });
          state.items[idx].on = false; applyItemsToPsi();
          return rescore(photo, state.psi).then(function (rr) {
            if (rr && rr.after > best.r.after) best = { idx: idx, r: rr };
            state.items[idx].on = backup[idx];
          });
        });
      });
      return chain.then(function () {
        if (best.idx >= 0 && best.r.after >= r.before) state.items[best.idx].on = false;
        else state.items.forEach(function (it) { it.on = false; });
        applyItemsToPsi(); syncSliders(); renderItems(); renderHsl(); drawCurve(); render();
        return rescore(photo, state.psi).then(function (rr) {
          var fin = rr || { before: r.before, after: r.before };
          state.afterScore = fin.after; state.beforeScore = fin.before;
          updateScoreChip(); updateAutoInfo(fin);
          return fin;
        });
      });
    });
    try { root.dispatchEvent(new CustomEvent('ps-develop-auto', { detail: { photoId: id, auto: A } })); } catch (e) {}
  }

  function resetAll(silent) {
    state.psi = defaultState();
    state.auto = null; state.items = [];
    state.afterScore = null;
    syncSliders(); renderItems(); renderHsl(); drawCurve(); updateScoreChip(); renderMasks(); syncLutUI();
    var info = $('pdAutoInfo'); if (info) info.textContent = '';
    render();
    if (!silent) toast('현상 설정을 초기화했어요');
  }

  /* ---------- 비파괴 JSON 저장 / 불러오기 ---------- */

  function readStore() {
    try { return S.safeJsonParse(root.localStorage.getItem(LS_KEY) || '{}', {}, function (o) { return !!o && typeof o === 'object'; }) || {}; } catch (e) { return {}; }
  }
  function writeStore(map) { try { root.localStorage.setItem(LS_KEY, JSON.stringify(map)); } catch (e) {} }

  function saveJsonToStore() {
    var id = state.photoId;
    if (!id) return null;
    var map = readStore();
    var rec = { v: 15, photoId: id, savedAt: Date.now(), psi: JSON.parse(JSON.stringify(state.psi)), items: state.items, auto: state.auto, predicted: { before: state.beforeScore, after: state.afterScore } };
    map[id] = rec;
    writeStore(map);
    state.cachedJson = rec;
    var info = $('pdAutoInfo'); if (info) info.textContent = '비파괴 현상 JSON 저장됨 (원본 보존 · ' + describePsi(state.psi) + ')';
    return rec;
  }

  function loadJsonFor(id) {
    var map = readStore();
    var rec = map[id];
    if (!rec || !rec.psi) return null;
    state.psi = normalizePsi(rec.psi);
    state.items = Array.isArray(rec.items) ? rec.items : [];
    state.auto = rec.auto || null;
    state.beforeScore = rec.predicted ? rec.predicted.before : null;
    state.afterScore = rec.predicted ? rec.predicted.after : null;
    return rec;
  }

  /* 외부 JSON 을 상태로 받을 때 스키마 검증(임의 값·프로토타입 오염 차단) */
  function normalizePsi(src) {
    var out = defaultState();
    if (!src || typeof src !== 'object') return out;
    var p = src.params || {};
    SLIDERS.forEach(function (s) {
      out.params[s.key] = clamp(Number(p[s.key]) || 0, s.min, s.max);
    });
    if (src.curves && typeof src.curves === 'object') {
      CHANNELS.forEach(function (ch) {
        if (Array.isArray(src.curves[ch]) && src.curves[ch].length >= 2) {
          out.curves[ch] = cleanPoints(src.curves[ch].slice(0, 12)).map(function (q) { return { x: Math.round(q.x), y: Math.round(q.y) }; });
        }
      });
    }
    if (src.hsl && typeof src.hsl === 'object') {
      HSL_BANDS.forEach(function (b) {
        var v = src.hsl[b.id];
        if (v) out.hsl[b.id] = { h: clamp(Number(v.h) || 0, -100, 100), s: clamp(Number(v.s) || 0, -100, 100), l: clamp(Number(v.l) || 0, -100, 100) };
      });
    }
    if (typeof src.lutId === 'string' && root.PSLutPack && root.PSLutPack.PRESETS && root.PSLutPack.PRESETS.some(function (x) { return x.id === src.lutId; })) out.lutId = src.lutId;
    out.lutStrength = clamp(Number(src.lutStrength) || 0, 0, 100);
    out.levelDeg = clamp(Number(src.levelDeg) || 0, -15, 15);
    if (Array.isArray(src.masks)) {
      out.masks = src.masks.slice(0, 8).filter(function (m) { return m && MASK_TYPES[m.type]; }).map(function (m, i) {
        var nm = makeMask(m.type, i);
        nm.on = m.on !== false;
        MASK_SLIDERS.forEach(function (s) { nm.params[s.key] = clamp(Number(m.params && m.params[s.key]) || 0, s.min, s.max); });
        nm.id = (typeof m.id === 'string' && /^[a-zA-Z0-9_]{2,24}$/.test(m.id)) ? m.id : nm.id;
        return nm;
      });
    }
    return out;
  }

  function exportJsonFile() {
    var id = state.photoId;
    if (!id) return;
    var rec = saveJsonToStore() || { v: 15, photoId: id, psi: state.psi };
    var p = root.PSApp && root.PSApp.getPhoto ? root.PSApp.getPhoto(id) : null;
    var base = p && p.name ? p.name.replace(/\.[^.]+$/, '') : 'photo';
    var blob = new Blob([JSON.stringify(rec, null, 2)], { type: 'application/json' });
    if (root.PSApp && root.PSApp.downloadBlob) root.PSApp.downloadBlob('latioght_' + S.sanitizeName(base, 'photo').slice(0, 28) + '_develop.json', blob);
    state.lastSave = { name: 'develop.json', size: blob.size, mode: 'download' };
  }

  function importJsonFile(file) {
    if (!file) return;
    var fr = new FileReader();
    fr.onload = function () {
      var obj = S.safeJsonParse(String(fr.result || ''), null, function (o) { return o && typeof o === 'object' && o.psi; });
      if (!obj) { toast('현상 JSON 을 읽지 못했어요'); return; }
      state.psi = normalizePsi(obj.psi);
      state.items = Array.isArray(obj.items) ? obj.items : [];
      state.auto = obj.auto || null;
      syncSliders(); renderItems(); renderHsl(); drawCurve();
      render();
      toast('현상 JSON 을 불러왔어요');
    };
    fr.readAsText(file);
  }

  /* ---------- 조정본 PNG 저장 (원본 보존 · 최대 1600px) ---------- */

  function savePng() {
    var id = state.photoId;
    if (!id) return Promise.resolve(null);
    if (!hasAnyEdit(state.psi)) { toast('먼저 현상을 조정해 주세요'); return Promise.resolve(null); }
    var psi = JSON.parse(JSON.stringify(state.psi));
    return ensureBase(id, 1600).then(function (base) {
      if (!base) { toast('사진을 불러오지 못했어요'); return null; }
      var out = renderPsiToCanvas(base, psi);
      return new Promise(function (resolve) {
        out.toBlob(function (blob) {
          if (!blob) { toast('내보낼 이미지를 만들지 못했어요'); resolve(null); return; }
          var p = root.PSApp.getPhoto ? root.PSApp.getPhoto(id) : null;
          var baseName = (p && p.name ? p.name.replace(/\.[^.]+$/, '') : 'photo');
          var name = 'latioght_' + baseName.slice(0, 28) + '_develop.png';
          var A = (typeof root.PSAndroid !== 'undefined' && root.PSAndroid) ? root.PSAndroid : null;
          if (A && typeof A.saveToGalleryAlbum === 'function') {
            var fr = new FileReader();
            fr.onload = function () {
              var ret = A.saveToGalleryAlbum('Develop', name, String(fr.result || ''));
              var ok = (Number(ret) === 1 || ret === true);
              toast(ok ? '현상본을 갤러리에 저장했어요' : '갤러리 저장에 실패했어요');
              resolve({ ok: ok, name: name, size: blob.size, mode: 'mediastore', w: out.width, h: out.height });
            };
            fr.readAsDataURL(blob);
          } else {
            root.PSApp.downloadBlob(name, blob);
            state.lastSave = { name: name, size: blob.size, mode: 'download', w: out.width, h: out.height };
            toast('현상본 PNG 를 저장했어요');
            resolve(state.lastSave);
          }
        }, 'image/png');
      });
    }).catch(function (e) { toast('저장 실패: ' + (e && e.message ? e.message : e)); return null; });
  }

  /* ---------- 디바운스 렌더 ---------- */

  var renderTimer = null;
  function scheduleRender(immediate) {
    if (renderTimer) { clearTimeout(renderTimer); renderTimer = null; }
    if (immediate) { render(); return; }
    renderTimer = setTimeout(function () { renderTimer = null; render(); }, 90);
  }

  /* ---------- v17: LUT 선택 · 강도 UI ---------- */

  function renderLutSelect() {
    var sel = $('pdLutSelect');
    if (!sel) return;
    var presets = (root.PSLutPack && root.PSLutPack.PRESETS) ? root.PSLutPack.PRESETS : [];
    var h = '<option value="">없음 (LUT 안 함)</option>';
    for (var i = 0; i < presets.length; i++) h += '<option value="' + esc(presets[i].id) + '">' + esc(presets[i].name) + '</option>';
    sel.innerHTML = h;
    sel.value = state.psi.lutId || '';
  }
  function syncLutUI() {
    var sel = $('pdLutSelect'); if (sel) sel.value = state.psi.lutId || '';
    var st = $('pdLutStrength'); if (st) st.value = String(Math.round(state.psi.lutStrength == null ? 60 : state.psi.lutStrength));
    var sv = $('pdLutStrengthVal'); if (sv) sv.textContent = Math.round(state.psi.lutStrength == null ? 60 : state.psi.lutStrength) + '%';
  }

  /* ---------- v17: 부분 보정 마스크 UI ---------- */

  function segSummaryNow() {
    var seg = segMasksNow();
    return seg && seg.summary ? seg.summary : null;
  }

  function renderSegInfo() {
    var el = $('pdMaskSegInfo');
    if (!el) return;
    var seg = segMasksNow();
    var sum = seg && seg.summary ? seg.summary : null;
    if (sum) {
      var topTxt = (sum.top || []).slice(0, 4).map(function (t) { return t.ko + ' ' + t.pct + '%'; }).join(' · ');
      el.textContent = '세그멘테이션 완료 — ' + topTxt + ' · 주 피사체 ' + sum.subjectPct + '% · ' + (sum.ms ? sum.ms.total + 'ms' : '');
    } else {
      var hasAi = state.psi.masks.some(function (m) { return MASK_TYPES[m.type] && MASK_TYPES[m.type].ai; });
      el.textContent = hasAi ? '피사체·배경·하늘 마스크를 쓰려면 “세그멘테이션 계산”을 눌러 주세요 — 이 사진에서만 1회 계산해 메모리에 보관합니다.' : 'AI 세그멘테이션(SegFormer-B0 ADE20K · U2NetP)은 피사체·배경·하늘 마스크를 만듭니다 — 필요한 사진에서만 계산합니다.';
    }
  }

  function fmtMaskVal(s, v) {
    if (s.key === 'ev') { var x = Math.round((Number(v) || 0) * 100) / 100; return (x > 0 ? '+' : '') + x.toFixed(2); }
    var n = Math.round(Number(v) || 0); return (n > 0 && s.key !== 'blur' ? '+' : '') + n;
  }

  function renderMasks() {
    var box = $('pdMaskList');
    if (!box) return;
    renderSegInfo();
    var list = Array.isArray(state.psi.masks) ? state.psi.masks : [];
    if (!list.length) {
      box.innerHTML = '<p class="pd-mask-empty">아직 마스크가 없어요 — 위에서 추가하거나 AI 세그멘테이션을 먼저 계산하세요.</p>';
      return;
    }
    var hasSeg = !!segMasksNow();
    var h = '';
    list.forEach(function (m) {
      var mt = MASK_TYPES[m.type] || { label: m.type, short: m.type, ai: false };
      var needSeg = mt.ai && !hasSeg;
      h += '<div class="pd-mask-card' + (m.on ? '' : ' is-off') + '" data-mask-id="' + esc(m.id) + '">' +
        '<div class="pd-mask-card-head">' +
          '<span class="pd-mask-name">' + esc(mt.label) + '</span>' +
          '<span class="pd-mask-type">' + (mt.ai ? 'AI 마스크' : '그라데이션') + '</span>' +
          (needSeg ? '<span class="pd-mask-type" style="background:rgba(245,196,81,.16);color:#F5C451">세그멘테이션 필요</span>' : '') +
          '<button type="button" class="btn btn-sm m-on" data-mask-toggle="' + esc(m.id) + '" aria-pressed="' + (m.on ? 'true' : 'false') + '">' + (m.on ? 'ON' : 'OFF') + '</button>' +
          '<button type="button" class="btn btn-sm" data-mask-del="' + esc(m.id) + '">삭제</button>' +
        '</div>' +
        '<div class="pd-mask-grid">';
      MASK_SLIDERS.forEach(function (s) {
        var v = Number(m.params && m.params[s.key]) || 0;
        h += '<label class="sl-row"><span class="sl-name">' + s.label + '</span>' +
          '<input type="range" data-mask-slider="' + s.key + '" min="' + s.min + '" max="' + s.max + '" step="' + s.step + '" value="' + v + '" aria-label="' + esc(mt.short + ' ' + s.label) + '">' +
          '<span class="sl-val mono">' + fmtMaskVal(s, v) + (s.key === 'ev' ? ' EV' : '') + '</span></label>';
      });
      h += '</div></div>';
    });
    box.innerHTML = h;
  }

  function addMask(type) {
    if (!MASK_TYPES[type]) return;
    var list = state.psi.masks || (state.psi.masks = []);
    if (list.length >= 8) { toast('마스크는 최대 8개까지 추가할 수 있어요'); return; }
    // 같은 종류의 마스크가 이미 있으면 그 카드를 안내
    var dup = list.filter(function (m) { return m.type === type; })[0];
    if (dup) { dup.on = true; renderMasks(); scheduleRender(true); toast(MASK_TYPES[type].label + ' 마스크를 다시 켰어요'); return; }
    var m = makeMask(type, list.length);
    // 기본값: 방사형은 피사체를 밝게 + 주변 비네팅, 하늘은 대비·색온도, 배경은 흐림
    if (type === 'radial') { m.params.ev = 0.25; m.params.vignette = -25; }
    else if (type === 'linearTop') { m.params.ev = -0.2; m.params.contrast = 10; }
    else if (type === 'linearBottom') { m.params.vignette = -20; m.params.ev = -0.15; }
    else if (type === 'subject') { m.params.ev = 0.25; m.params.contrast = 6; }
    else if (type === 'background') { m.params.blur = 35; m.params.ev = -0.2; }
    else if (type === 'sky') { m.params.ev = -0.25; m.params.contrast = 18; m.params.sat = 12; m.params.temp = -10; }
    list.push(m);
    renderMasks();
    scheduleRender(true);
    if (MASK_TYPES[type].ai && !segMasksNow()) computeSeg();
    toast(MASK_TYPES[type].label + ' 마스크를 추가했어요');
  }

  var segBusy = false;
  function computeSeg() {
    var id = state.photoId;
    if (!id) return Promise.resolve(null);
    if (!root.PSAIVision || !root.PSAIVision.masksFor) { toast('세그멘테이션 모듈을 쓸 수 없어요'); return Promise.resolve(null); }
    if (segBusy) return Promise.resolve(null);
    segBusy = true;
    var el = $('pdMaskSegInfo');
    if (el) el.textContent = '세그멘테이션 계산 중… (SegFormer-B0 ADE20K + U2NetP, 첫 실행은 모델 로드로 수 초 걸릴 수 있어요)';
    return root.PSAIVision.masksFor(id).then(function (r) {
      segBusy = false;
      if (!r || !r.ok) {
        if (el) el.textContent = '세그멘테이션을 계산하지 못했어요 — ' + (r && r.reason ? r.reason : '알 수 없음');
        toast('세그멘테이션 실패 — 방사형·선형 마스크는 그대로 쓸 수 있어요');
        return r;
      }
      renderMasks();
      scheduleRender(true);
      toast('세그멘테이션 완료 — 피사체 ' + r.summary.subjectPct + '% · 하늘 ' + r.summary.skyPct + '%');
      return r;
    }).catch(function () { segBusy = false; if (el) el.textContent = '세그멘테이션 오류'; return null; });
  }

  /* ---------- v17: AI 비평에서 수치 레시피 일괄 적용 ---------- */

  function applyRecipeFromCritique() {
    var id = state.photoId;
    if (!id) return false;
    var photo = root.PSApp && root.PSApp.getPhoto ? root.PSApp.getPhoto(id) : null;
    if (!photo) return false;
    var panel = $('lrTonePanel');
    if (panel) panel.hidden = false;
    state.open = true;
    var A = diagnose(photo);
    state.auto = A;
    state.items = A.items.map(function (it) { return Object.assign({}, it); });
    if (A.items.length) {
      state.beforeScore = photo.scores ? SD(photo.scores.total) : null;
      applyItemsToPsi();
    } else {
      // 진단상 고칠 것이 없으면 현재 값 유지
      state.afterScore = state.beforeScore;
    }
    syncSliders(); renderItems(); renderHsl(); renderMasks(); drawCurve(); updateScoreChip(); syncLutUI();
    var info = $('pdAutoInfo');
    if (info) info.textContent = 'AI 비평 레시피 적용: ' + A.summary;
    var p2 = root.PSApp.getPhoto(id);
    ensureBase(id, 900).then(function () {
      render();
      return rescore(p2 || photo, state.psi);
    }).then(function (r) {
      if (r) { state.beforeScore = r.before; state.afterScore = r.after; updateScoreChip(); updateAutoInfo(r); }
    });
    try { root.dispatchEvent(new CustomEvent('ps-develop-auto', { detail: { photoId: id, auto: A, from: 'critique' } })); } catch (e) {}
    return true;
  }

  /* ---------- 패널 열기 ---------- */

  function setTab(tab) {
    state.tab = tab;
    var tabs = { light: 'pdTabLight', curve: 'pdTabCurve', hsl: 'pdTabHsl', mask: 'pdTabMask' };
    Object.keys(tabs).forEach(function (k) { var el = $(tabs[k]); if (el) el.hidden = k !== tab; });
    Array.prototype.forEach.call(document.querySelectorAll('.pd-tabs [data-pdtab]'), function (b) {
      var on = b.getAttribute('data-pdtab') === tab;
      b.classList.toggle('is-on', on); b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    if (tab === 'curve') drawCurve();
    if (tab === 'hsl') renderHsl();
    if (tab === 'mask') renderMasks();
  }

  function openPanel(mode) {
    var panel = $('lrTonePanel');
    if (!panel) return;
    panel.hidden = false;
    state.open = true;
    var id = state.photoId;
    if (!id) return;
    if (mode === 'auto') {
      runAuto();
    } else if (mode === 'restore') {
      var rec = loadJsonFor(id);
      syncSliders(); renderItems(); renderHsl(); drawCurve(); updateScoreChip();
      var info = $('pdAutoInfo'); if (info) info.textContent = rec ? '저장된 비파괴 현상 JSON 을 불러왔어요 (원본 그대로)' : '저장된 현상 없음 — 슬라이더나 Auto-Develop 를 사용하세요';
      ensureBase(id, 900).then(function () { render(); });
    } else {
      var photo = root.PSApp && root.PSApp.getPhoto ? root.PSApp.getPhoto(id) : null;
      state.beforeScore = photo && photo.scores ? SD(photo.scores.total) : null;
      updateScoreChip();
      syncSliders(); renderItems(); renderHsl(); drawCurve(); renderLutSelect(); syncLutUI(); renderMasks();
      ensureBase(id, 900).then(function () { render(); });
    }
    try { panel.scrollIntoView({ block: 'nearest' }); } catch (e) {}
  }

  function onDetailOpen(ev) {
    var id = ev && ev.detail ? ev.detail.id : null;
    state.photoId = id;
    state.base = null; state.baseFor = null; state.afterScore = null; state.beforeScore = null;
    state.psi = defaultState(); state.auto = null; state.items = [];
    state.hslBand = 'red'; state.ch = 'RGB'; state.tab = 'light';
    var panel = $('lrTonePanel'); if (panel) panel.hidden = true;
    state.open = false;
    syncSliders(); renderItems(); renderHsl(); setTab('light'); renderLutSelect(); syncLutUI(); renderMasks();
    if (id) {
      var p = root.PSApp && root.PSApp.getPhoto ? root.PSApp.getPhoto(id) : null;
      state.beforeScore = p && p.scores ? SD(p.scores.total) : null;
      updateScoreChip();
    }
  }
  function onDetailClose() {
    state.photoId = null; state.base = null; state.baseFor = null;
    var panel = $('lrTonePanel'); if (panel) panel.hidden = true;
    var cv = $('lrToneCanvas'); if (cv) { cv.width = 0; cv.height = 0; cv.style.clipPath = ''; cv.style.webkitClipPath = ''; }
    state.open = false;
    state.compareOn = false; applyCompare();
  }

  function bind() {
    if (state.inited) return;
    state.inited = true;
    SLIDERS.forEach(function (s) {
      var el = $(SLIDER_IDS[s.key]);
      if (!el) return;
      el.addEventListener('input', function () {
        state.psi.params[s.key] = Number(el.value);
        var v = $(SLIDER_IDS[s.key] + 'Val'); if (v) v.textContent = fmtSlider(s, el.value);
        state.auto = null;   // 수동 조정 후에는 항목별 자동 설계를 해제
        scheduleRender(false);
      });
    });
    var autoBtn = $('pdAutoBtn'); if (autoBtn) autoBtn.addEventListener('click', runAuto);
    var rst = $('pdReset'); if (rst) rst.addEventListener('click', function () { resetAll(false); });
    var sj = $('pdSaveJson'); if (sj) sj.addEventListener('click', function () { var r = saveJsonToStore(); toast(r ? '비파괴 현상 JSON 을 저장했어요' : '사진을 먼저 열어 주세요'); });
    var ef = $('pdExportJson'); if (ef) ef.addEventListener('click', exportJsonFile);
    var lj = $('pdLoadJson');
    if (lj) lj.addEventListener('click', function () { var f = $('pdFileInput'); if (f) f.click(); });
    var fi = $('pdFileInput');
    if (fi) fi.addEventListener('change', function () { importJsonFile(fi.files && fi.files[0]); fi.value = ''; });
    var sp = $('pdSavePng'); if (sp) sp.addEventListener('click', function () { savePng(); });

    var tabs = document.querySelector('.pd-tabs');
    if (tabs) tabs.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-pdtab]') : null;
      if (b) setTab(b.getAttribute('data-pdtab'));
    });
    var chBox = $('pdCurveChannels');
    if (chBox) chBox.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-pdch]') : null;
      if (!b) return;
      state.ch = b.getAttribute('data-pdch');
      Array.prototype.forEach.call(chBox.querySelectorAll('[data-pdch]'), function (x) { x.classList.toggle('is-on', x === b); x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      drawCurve();
    });
    var crs = $('pdCurveReset');
    if (crs) crs.addEventListener('click', function () { state.psi.curves[state.ch] = defaultCurve(); drawCurve(); scheduleRender(true); });
    bindCurve();

    var hslChips = $('pdHslChips');
    if (hslChips) hslChips.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-pdhsl]') : null;
      if (!b) return;
      state.hslBand = b.getAttribute('data-pdhsl');
      renderHsl();
    });
    [['pdHslH', 'h'], ['pdHslS', 's'], ['pdHslL', 'l']].forEach(function (m) {
      var el = $(m[0]);
      if (!el) return;
      el.addEventListener('input', function () {
        var band = state.hslBand || 'red';
        state.psi.hsl[band][m[1]] = Number(el.value);
        state.auto = null;
        renderHsl(); scheduleRender(false);
      });
    });
    var hrs = $('pdHslReset');
    if (hrs) hrs.addEventListener('click', function () { state.psi.hsl[state.hslBand || 'red'] = { h: 0, s: 0, l: 0 }; renderHsl(); scheduleRender(true); });

    var items = $('pdItems');
    if (items) items.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-pditem]') : null;
      if (!b) return;
      var key = b.getAttribute('data-pditem');
      state.items.forEach(function (it) { if (it.key === key) it.on = !it.on; });
      renderItems(); applyItemsToPsi(); syncSliders(); renderHsl(); drawCurve(); scheduleRender(true);
      var p = root.PSApp && root.PSApp.getPhoto ? root.PSApp.getPhoto(state.photoId) : null;
      if (p) rescore(p, state.psi).then(function (r) { if (r) { state.afterScore = r.after; state.beforeScore = r.before; updateScoreChip(); } });
    });

    root.addEventListener('ps-detail-open', onDetailOpen);
    root.addEventListener('ps-detail-close', onDetailClose);

    /* v17: LUT 선택·강도 */
    var lutSel = $('pdLutSelect');
    if (lutSel) lutSel.addEventListener('change', function () {
      state.psi.lutId = lutSel.value || '';
      state.auto = null;
      scheduleRender(true);
    });
    var lutSt = $('pdLutStrength');
    if (lutSt) lutSt.addEventListener('input', function () {
      state.psi.lutStrength = clamp(Number(lutSt.value) || 0, 0, 100);
      var sv = $('pdLutStrengthVal'); if (sv) sv.textContent = Math.round(state.psi.lutStrength) + '%';
      state.auto = null;
      scheduleRender(false);
    });

    /* v17: 마스크 추가·토글·삭제·슬라이더 */
    var maskAdd = $('pdMaskAdd');
    if (maskAdd) maskAdd.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-mask-add]') : null;
      if (b) addMask(b.getAttribute('data-mask-add'));
    });
    var segBtn = $('pdMaskSegBtn');
    if (segBtn) segBtn.addEventListener('click', function () { computeSeg(); });
    var maskList = $('pdMaskList');
    if (maskList) {
      maskList.addEventListener('click', function (ev) {
        var tg = ev.target.closest ? ev.target.closest('[data-mask-toggle]') : null;
        if (tg) {
          var mid = tg.getAttribute('data-mask-toggle');
          state.psi.masks.forEach(function (m) { if (m.id === mid) m.on = !m.on; });
          renderMasks(); scheduleRender(true); return;
        }
        var dl = ev.target.closest ? ev.target.closest('[data-mask-del]') : null;
        if (dl) {
          var did = dl.getAttribute('data-mask-del');
          state.psi.masks = state.psi.masks.filter(function (m) { return m.id !== did; });
          renderMasks(); scheduleRender(true);
        }
      });
      maskList.addEventListener('input', function (ev) {
        var sl = ev.target;
        if (!sl || !sl.getAttribute || !sl.getAttribute('data-mask-slider')) return;
        var card = sl.closest ? sl.closest('[data-mask-id]') : null;
        if (!card) return;
        var mid = card.getAttribute('data-mask-id');
        var key = sl.getAttribute('data-mask-slider');
        var def = MASK_SLIDERS.filter(function (s) { return s.key === key; })[0];
        var val = clamp(Number(sl.value) || 0, def ? def.min : -100, def ? def.max : 100);
        state.psi.masks.forEach(function (m) { if (m.id === mid) m.params[key] = val; });
        var lbl = sl.parentNode ? sl.parentNode.querySelector('.sl-val') : null;
        if (lbl && def) lbl.textContent = fmtMaskVal(def, val) + (key === 'ev' ? ' EV' : '');
        state.auto = null;
        scheduleRender(false);
      });
    }
    root.addEventListener('ps-aiseg', function (ev) {
      if (!ev || !ev.detail) return;
      if (ev.detail.photoId === state.photoId) { renderMasks(); scheduleRender(true); }
    });

    /* v17: 현상 비포/애프터 분할 토글 + 분할선 드래그 */
    var cmpBtn = $('pdCompareBtn');
    if (cmpBtn) cmpBtn.addEventListener('click', function () { setCompare(!state.compareOn); });
    var cmpLine = $('dCompareLine');
    if (cmpLine) {
      var cmpDrag = false;
      cmpLine.addEventListener('pointerdown', function (ev) {
        cmpDrag = true; try { cmpLine.setPointerCapture(ev.pointerId); } catch (e) {}
        setCompareFromX(ev.clientX); ev.preventDefault(); ev.stopPropagation();
      });
      cmpLine.addEventListener('pointermove', function (ev) { if (cmpDrag) setCompareFromX(ev.clientX); });
      var cmpUp = function () { cmpDrag = false; };
      cmpLine.addEventListener('pointerup', cmpUp); cmpLine.addEventListener('pointercancel', cmpUp);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  root.PSProDevelop = {
    SLIDERS: SLIDERS, SLIDER_IDS: SLIDER_IDS, CHANNELS: CHANNELS, HSL_BANDS: HSL_BANDS, LS_KEY: LS_KEY,
    state: state,
    defaultParams: defaultParams, defaultCurves: defaultCurves, defaultHsl: defaultHsl, defaultState: defaultState,
    cleanPoints: cleanPoints, buildCurveLut: buildCurveLut, curveIsNeutral: curveIsNeutral, curvesNeutral: curvesNeutral,
    rgbToHsl: rgbToHsl, hslToRgb: hslToRgb, hslBandWeights: hslBandWeights,
    applyDevelop: applyDevelop, renderPsiToCanvas: renderPsiToCanvas, hasAnyEdit: hasAnyEdit,
    diagnose: diagnose, recommendLut: recommendLut, rescore: rescore, imageStats: imageStats,
    normalizePsi: normalizePsi, saveJsonToStore: saveJsonToStore, loadJsonFor: loadJsonFor, readStore: readStore,
    openPanel: openPanel, runAuto: runAuto, resetAll: resetAll, render: render, savePng: savePng, setTab: setTab, applyItemsToPsi: applyItemsToPsi,
    describePsi: describePsi, drawCurve: drawCurve, renderItems: renderItems,
    /* v17: 마스크 · LUT 선택/강도 · AI 비평 레시피 일괄 적용 */
    MASK_TYPES: MASK_TYPES, MASK_SLIDERS: MASK_SLIDERS, makeMask: makeMask, defaultMaskParams: defaultMaskParams,
    maskWeights: maskWeights, applyMasks: applyMasks, maskWeightsFor: function (m, w, h) { return maskWeights(m, w, h); },
    addMask: addMask, renderMasks: renderMasks, computeSeg: computeSeg, renderSegInfo: renderSegInfo,
    applyRecipeFromCritique: applyRecipeFromCritique, renderLutSelect: renderLutSelect, syncLutUI: syncLutUI,
    setCompare: setCompare, applyCompare: applyCompare
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.PSProDevelop;
})(typeof window !== 'undefined' ? window : globalThis);
