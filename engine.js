/* PhotoEngine v8 — pure-pixel local vision for the Photo Selector mini-app.
 * v8 (v10 app): human visual perception model + maximum-speed pipeline.
 *   - Human perception (analyzeVision → vision.human): gaze weighting & leading-line
 *     alignment toward the subject, negative space & edge-clipping penalty, OKLab/L*
 *     perceptual contrast with shadow/highlight detail, artificial HDR & over-saturation
 *     penalty, time-of-day white-balance harmony (golden/blue hour · day · night) and
 *     skin memory colour accuracy.
 *   - Speed: reusable typed-array arena + small optimisable passes (passMain / passGrad /
 *     passFlatNoise / passPoints) shared by analyzePixels → analyzeVision → analyzeComp30
 *     → focusMap (v9's single giant analyzePixels exceeded V8's TurboFan size limit).
 * v7 (v9 app) on-device expert pass (analyzeVision): 24×24 saliency map + subject /
 * background separation & bokeh quality, highlight/shadow rolloff & dynamic-range
 * stops, 60-30-10 colour harmony + complementary/analogous type + skin chroma
 * vector (Cb/Cr) + colour cast, Hough-lite edge-angle histogram tilt, EXIF-aware
 * scoring (high-ISO noise tolerance · handheld shutter threshold · aperture depth
 * expectation) and an expert comment (strength lines + TOP-3 numeric fixes).
 * v6 (v8 app) precision tuning: robust median-Laplacian noise estimate, centre
 * motion-blur anisotropy, Otsu bimodality for silhouette / high-contrast
 * protection, saliency-based subject contrast, face-confidence from skin
 * cluster features (eye-band dark-feature contrast), top/bottom point-source
 * split for astro vs night-city separation, and a focus-weighted burst pick.
 * Keeps v5: 30-item composition analysis (analyzeComp30), silhouette / high-key
 * / low-key / high-contrast style protection (analyzeStyle), 6th "감성·무드"
 * metric, honest grading (S 90+ / A 75+ / B 50+ / C 30+ / D), detail crop
 * suggestion, and keeps v1–v5 raw records compatible.
 * No DOM, no network, no cloud model: takes an RGBA buffer and returns raw
 * metrics, a local scene-classifier + auto sub-tags, 64-bit dHash + colour
 * histogram (for burst grouping), 5-colour palette, backlight balance, detailed
 * sub-metric scores, strict pro-calibrated grades, and an actionable TOP-3
 * correction recipe. Also loads in Node. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (root) root.PhotoEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var VERSION = 8;
  var METRICS = ['sharp', 'exposure', 'composition', 'color', 'wb', 'mood'];
  var LABELS = {
    sharp: '초점·선명도',
    exposure: '노출·다이내믹',
    composition: '구도·밸런스',
    color: '색감·조화',
    wb: '색온도·WB',
    mood: '감성·무드'
  };
  var SHORT_LABELS = { sharp: '초점', exposure: '노출', composition: '구도', color: '색감', wb: '색온도', mood: '감성' };

  /* Scene genres. Each carries its own scoring weights and tonal tolerance. */
  var GENRE_ORDER = ['portrait', 'landscape', 'night', 'astro', 'arch', 'food', 'macro', 'street'];
  var GENRES = {
    portrait: {
      name: '인물', weights: { sharp: 22, exposure: 16, composition: 19, color: 14, wb: 14, mood: 15 },
      tone: { meanLo: 74, meanHi: 158, decayLo: 1.25, decayHi: 1.9, spreadTarget: 0.62, rangeLo: 0.22, clipHiGrace: 0.002, clipLoGrace: 0.008, midZoneLo: 0.50, zoneEntLo: 0.35, zoneEntHi: 0.88, lowKey: 0 }, sep: 'bokeh'
    },
    landscape: {
      name: '풍경', weights: { sharp: 20, exposure: 18, composition: 18, color: 16, wb: 13, mood: 15 },
      tone: { meanLo: 88, meanHi: 154, decayLo: 1.1, decayHi: 1.85, spreadTarget: 0.74, rangeLo: 0.22, clipHiGrace: 0.002, clipLoGrace: 0.008, midZoneLo: 0.56, zoneEntLo: 0.35, zoneEntHi: 0.88, lowKey: 0 }, sep: 'deep'
    },
    night: {
      name: '야경', weights: { sharp: 20, exposure: 21, composition: 14, color: 16, wb: 13, mood: 16 },
      tone: { meanLo: 20, meanHi: 86, decayLo: 1.0, decayHi: 1.5, spreadTarget: 0.56, rangeLo: 0.12, clipHiGrace: 0.01, clipLoGrace: 0.22, midZoneLo: 0.32, zoneEntLo: 0.25, zoneEntHi: 0.72, lowKey: 0.8 }, sep: 'deep'
    },
    astro: {
      name: '천체', weights: { sharp: 25, exposure: 14, composition: 12, color: 16, wb: 15, mood: 18 },
      tone: { meanLo: 4, meanHi: 56, decayLo: 1.3, decayHi: 1.25, spreadTarget: 0.60, rangeLo: 0.08, p995: true, clipHiGrace: 0.004, clipLoGrace: 0.55, midZoneLo: 0.05, zoneMidHi: 0.25, zoneEntLo: 0.08, zoneEntHi: 0.42, lowKey: 1 }, sep: 'deep'
    },
    arch: {
      name: '건축·실내', weights: { sharp: 22, exposure: 15, composition: 24, color: 12, wb: 13, mood: 14 },
      tone: { meanLo: 74, meanHi: 162, decayLo: 1.2, decayHi: 1.9, spreadTarget: 0.68, rangeLo: 0.2, clipHiGrace: 0.004, clipLoGrace: 0.012, midZoneLo: 0.48, zoneEntLo: 0.3, zoneEntHi: 0.85, lowKey: 0 }, sep: 'deep'
    },
    food: {
      name: '음식', weights: { sharp: 17, exposure: 16, composition: 15, color: 24, wb: 13, mood: 15 },
      tone: { meanLo: 72, meanHi: 172, decayLo: 1.2, decayHi: 1.9, spreadTarget: 0.66, rangeLo: 0.22, clipHiGrace: 0.003, clipLoGrace: 0.01, midZoneLo: 0.5, zoneEntLo: 0.35, zoneEntHi: 0.88, lowKey: 0 }, sep: 'bokeh'
    },
    macro: {
      name: '접사·정물', weights: { sharp: 25, exposure: 15, composition: 17, color: 16, wb: 12, mood: 15 },
      tone: { meanLo: 70, meanHi: 162, decayLo: 1.2, decayHi: 1.9, spreadTarget: 0.66, rangeLo: 0.2, clipHiGrace: 0.003, clipLoGrace: 0.01, midZoneLo: 0.48, zoneEntLo: 0.32, zoneEntHi: 0.86, lowKey: 0 }, sep: 'bokeh'
    },
    street: {
      name: '거리·스냅', weights: { sharp: 19, exposure: 17, composition: 19, color: 15, wb: 12, mood: 18 },
      tone: { meanLo: 78, meanHi: 158, decayLo: 1.2, decayHi: 1.9, spreadTarget: 0.66, rangeLo: 0.22, clipHiGrace: 0.003, clipLoGrace: 0.012, midZoneLo: 0.5, zoneEntLo: 0.3, zoneEntHi: 0.86, lowKey: 0 }, sep: 'neutral'
    }
  };

  /* Global presets (manual). 'auto' means per-photo genre weights. */
  var PRESETS = {
    auto: { name: '장르 자동', weights: null },
    balanced: { name: '균형', weights: { sharp: 20, exposure: 17, composition: 18, color: 15, wb: 13, mood: 17 } },
    portrait: { name: '인물', weights: { sharp: 21, exposure: 16, composition: 18, color: 15, wb: 14, mood: 16 } },
    landscape: { name: '풍경', weights: { sharp: 19, exposure: 18, composition: 18, color: 16, wb: 13, mood: 16 } },
    astro: { name: '천체·야경', weights: { sharp: 24, exposure: 14, composition: 12, color: 16, wb: 15, mood: 19 } }
  };

  /* v5 honest grading: 전문가 100 · 하이 아마추어 80 · 잘 찍는다 50 */
  var GRADE_CUTS = { S: 90, A: 75, B: 50, C: 30 };
  var GRADE_INFO = {
    S: { id: 'S', range: '170–200', title: '전문가·작가·공모전 대상급', desc: '기술·감성·구도가 모두 최상급 — 프로 작가·공모전 수상 후보' },
    A: { id: 'A', range: '125–169', title: '하이 아마추어 (140 기준)', desc: '포트폴리오·상업 납품 가능 — 프로가 다듬으면 바로 쓸 수준' },
    B: { id: 'B', range: '50–124', title: '잘 찍는다 (50 기준)', desc: 'SNS·일상 베스트, 감각 있음 — 조금만 다듬으면 훌륭해요' },
    C: { id: 'C', range: '−10–49', title: '보통 스냅', desc: '구도·노출·보정 개선 필요' },
    D: { id: 'D', range: '−100–−11', title: '결함 명확', desc: '초점 미스·심한 흔들림·복구 어려움 — 제외 권장' }
  };
  var GRADE_ORDER = ['S', 'A', 'B', 'C', 'D'];

  /* v5 de-inflated curve: weighted metric average -> honest final score.
   * Ordinary snapshots land ~40–58, high amateur ~75–85, pro only 91+ pre. */
  var FINAL_CURVE = [
    [0, 0], [15, 3], [25, 10], [35, 20], [45, 30], [52, 38], [58, 45], [62, 49],
    [66, 53], [70, 58], [74, 63], [78, 69], [82, 75], [85, 80], [88, 84.5],
    [91, 89], [93, 92], [95, 94.5], [97, 96.8], [100, 100]
  ];

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  /* v18: 화면·코멘트에 보이는 점수는 -100~200 단일 체계(PSScoreScale.toDisplay)로만 표기한다.
   * 원시 0~100 지표는 내부 계산용으로 그대로 두고, 문자열에 넣을 때만 SD( ) 를 거친다. */
  function SD(v) {
    var sc = (typeof globalThis !== 'undefined' && globalThis.PSScoreScale) ? globalThis.PSScoreScale : null;
    if (sc && sc.toDisplay) return sc.toDisplay(v);
    return Math.round(clamp(Number(v) || 0, 0, 100) * 3 - 100);
  }
  function ramp(v, lo, hi) { if (hi === lo) return v >= hi ? 1 : 0; return clamp((v - lo) / (hi - lo), 0, 1); }
  function logMap(v, lo, hi) {
    var lv = Math.log10(Math.max(0, v) + 1);
    return clamp((lv - lo) / (hi - lo), 0, 1) * 100;
  }
  function bell(v, center, half) { return clamp(1 - Math.abs(v - center) / half, 0, 1); }
  function gradeOf(total) {
    return total >= GRADE_CUTS.S ? 'S' : total >= GRADE_CUTS.A ? 'A' : total >= GRADE_CUTS.B ? 'B' : total >= GRADE_CUTS.C ? 'C' : 'D';
  }
  function gradeInfo(g) {
    var sc = (typeof globalThis !== 'undefined' && globalThis.PSScoreScale) ? globalThis.PSScoreScale : null;
    if (sc && sc.gradeInfo) return sc.gradeInfo(g);
    return GRADE_INFO[g] || GRADE_INFO.D;
  }
  function fmtInt(n) {
    var s = String(Math.round(n));
    return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function f1(n) { return (Math.round(n * 10) / 10).toFixed(1); }
  function f2(n) { return (Math.round(n * 100) / 100).toFixed(2); }
  function pct(f, d) { return (f * 100).toFixed(d === undefined ? 1 : d) + '%'; }
  function fmtK(k) { return fmtInt(Math.round(k / 100) * 100) + 'K'; }
  function exShutterText(ex) {
    if (!ex || !ex.exposureTime) return '';
    var t = ex.exposureTime;
    if (t >= 0.5) { var v = Math.round(t * 10) / 10; return (Math.abs(v - Math.round(v)) < 0.05 ? String(Math.round(v)) : v.toFixed(1)) + 's'; }
    return '1/' + Math.round(1 / t) + 's';
  }

  function curveLookup(x) {
    x = clamp(x, 0, 100);
    for (var i = 1; i < FINAL_CURVE.length; i++) {
      var a = FINAL_CURVE[i - 1], b = FINAL_CURVE[i];
      if (x <= b[0]) {
        var t = (x - a[0]) / ((b[0] - a[0]) || 1);
        return a[1] + (b[1] - a[1]) * t;
      }
    }
    return 100;
  }

  function hueOf(r, g, b, mx, mn) {
    var d = mx - mn;
    if (d === 0) return 0;
    var hdeg;
    if (mx === r) hdeg = ((g - b) / d) % 6;
    else if (mx === g) hdeg = (b - r) / d + 2;
    else hdeg = (r - g) / d + 4;
    hdeg *= 60;
    return hdeg < 0 ? hdeg + 360 : hdeg;
  }

  /* ------------------------------------------------------------------ */
  /* v3 fingerprints: dHash (64-bit), colour histogram, K-means palette, */
  /* mirror symmetry                                                     */
  /* ------------------------------------------------------------------ */

  function computeDHash(gray, w, h) {
    var bw = 9, bh = 8;
    var cells = new Float64Array(bw * bh);
    for (var ry = 0; ry < bh; ry++) {
      var y0 = Math.floor(ry * h / bh), y1 = Math.max(y0 + 1, Math.floor((ry + 1) * h / bh));
      for (var rx = 0; rx < bw; rx++) {
        var x0 = Math.floor(rx * w / bw), x1 = Math.max(x0 + 1, Math.floor((rx + 1) * w / bw));
        var sx = Math.max(1, Math.floor((x1 - x0) / 14));
        var sy = Math.max(1, Math.floor((y1 - y0) / 14));
        var s = 0, c = 0;
        for (var yy = y0; yy < y1; yy += sy) {
          var row = yy * w;
          for (var xx = x0; xx < x1; xx += sx) { s += gray[row + xx]; c++; }
        }
        cells[ry * bw + rx] = c ? s / c : 0;
      }
    }
    var hex = '';
    for (var r = 0; r < bh; r++) {
      var nib = 0, bits = 0;
      for (var c2 = 0; c2 < 8; c2++) {
        nib = (nib << 1) | (cells[r * bw + c2] > cells[r * bw + c2 + 1] ? 1 : 0);
        bits++;
        if (bits === 4) { hex += nib.toString(16); nib = 0; bits = 0; }
      }
    }
    return hex;
  }

  function computeHist64(data, n) {
    var bins = new Float64Array(64);
    for (var i = 0, p = 0; i < n; i++, p += 4) {
      bins[((data[p] >> 6) << 4) | ((data[p + 1] >> 6) << 2) | (data[p + 2] >> 6)]++;
    }
    var mx = 0;
    for (var k = 0; k < 64; k++) if (bins[k] > mx) mx = bins[k];
    var out = new Array(64);
    for (var j = 0; j < 64; j++) out[j] = mx ? Math.round(bins[j] / mx * 255) : 0;
    return out;
  }

  /* Simplified 5-cluster K-means over ~2,000 sampled pixels (deterministic).
   * Empty clusters are re-seeded to the farthest sample so we normally return 5. */
  function computePalette(data, n, k) {
    k = k || 5;
    var step = Math.max(1, Math.floor(n / 2200));
    var sr = [], sg = [], sb = [];
    for (var i = 0; i < n; i += step) {
      var p = i * 4;
      sr.push(data[p]); sg.push(data[p + 1]); sb.push(data[p + 2]);
    }
    var m = sr.length;
    if (!m) return [];
    var cR = [], cG = [], cB = [];
    var mr = 0, mg = 0, mb = 0;
    for (var j = 0; j < m; j++) { mr += sr[j]; mg += sg[j]; mb += sb[j]; }
    mr /= m; mg /= m; mb /= m;
    cR.push(mr); cG.push(mg); cB.push(mb);
    for (var c = 1; c < k; c++) {
      var bestD = -1, bi = 0;
      for (var j2 = 0; j2 < m; j2 += 1) {
        var md = 1e18;
        for (var c2 = 0; c2 < cR.length; c2++) {
          var dr = sr[j2] - cR[c2], dg = sg[j2] - cG[c2], db = sb[j2] - cB[c2];
          var d = dr * dr + dg * dg + db * db;
          if (d < md) md = d;
        }
        if (md > bestD) { bestD = md; bi = j2; }
      }
      cR.push(sr[bi]); cG.push(sg[bi]); cB.push(sb[bi]);
    }
    var cnt = new Int32Array(k);
    var assign = new Uint8Array(m);
    function iterate(nIter) {
      for (var it = 0; it < nIter; it++) {
        var sumR = new Float64Array(k), sumG = new Float64Array(k), sumB = new Float64Array(k);
        cnt.fill(0);
        for (var j3 = 0; j3 < m; j3++) {
          var bd = 1e18, bk = 0;
          for (var c3 = 0; c3 < k; c3++) {
            var dr2 = sr[j3] - cR[c3], dg2 = sg[j3] - cG[c3], db2 = sb[j3] - cB[c3];
            var dd = dr2 * dr2 + dg2 * dg2 + db2 * db2;
            if (dd < bd) { bd = dd; bk = c3; }
          }
          assign[j3] = bk;
          cnt[bk]++;
          sumR[bk] += sr[j3]; sumG[bk] += sg[j3]; sumB[bk] += sb[j3];
        }
        for (var c4 = 0; c4 < k; c4++) {
          if (cnt[c4] > 0) { cR[c4] = sumR[c4] / cnt[c4]; cG[c4] = sumG[c4] / cnt[c4]; cB[c4] = sumB[c4] / cnt[c4]; }
        }
      }
    }
    iterate(6);
    for (var pass = 0; pass < 3; pass++) {
      var empty = -1;
      for (var e = 0; e < k; e++) if (!cnt[e]) { empty = e; break; }
      if (empty < 0) break;
      // move the empty centre onto the sample farthest from its own cluster centre
      var farD = -1, farI = 0;
      for (var j4 = 0; j4 < m; j4++) {
        var cc = assign[j4];
        var dr3 = sr[j4] - cR[cc], dg3 = sg[j4] - cG[cc], db3 = sb[j4] - cB[cc];
        var d3 = dr3 * dr3 + dg3 * dg3 + db3 * db3;
        if (d3 > farD) { farD = d3; farI = j4; }
      }
      if (farD <= 0) break;
      cR[empty] = sr[farI]; cG[empty] = sg[farI]; cB[empty] = sb[farI];
      iterate(4);
    }
    var out = [];
    for (var c5 = 0; c5 < k; c5++) {
      if (!cnt[c5]) continue;
      out.push({ r: Math.round(cR[c5]), g: Math.round(cG[c5]), b: Math.round(cB[c5]), share: Math.round(cnt[c5] / m * 100) });
    }
    out.sort(function (a, b) { return b.share - a.share; });
    return out;
  }

  function rgbHex(c) {
    if (!c) return '#000000';
    function h2(v) { var s = Math.max(0, Math.min(255, Math.round(v))).toString(16); return s.length < 2 ? '0' + s : s; }
    return '#' + h2(c.r) + h2(c.g) + h2(c.b);
  }

  /* Left-right mirror symmetry of a 16×12 luminance grid, 0..1. */
  function computeSymmetry(gray, w, h) {
    var GX = 16, GY = 12;
    var cell = new Float64Array(GX * GY);
    for (var gy = 0; gy < GY; gy++) {
      var y0 = Math.floor(gy * h / GY), y1 = Math.max(y0 + 1, Math.floor((gy + 1) * h / GY));
      var sy = Math.max(1, Math.floor((y1 - y0) / 14));
      for (var gx = 0; gx < GX; gx++) {
        var x0 = Math.floor(gx * w / GX), x1 = Math.max(x0 + 1, Math.floor((gx + 1) * w / GX));
        var sx = Math.max(1, Math.floor((x1 - x0) / 14));
        var s = 0, c = 0;
        for (var yy = y0; yy < y1; yy += sy) {
          var row = yy * w;
          for (var xx = x0; xx < x1; xx += sx) { s += gray[row + xx]; c++; }
        }
        cell[gy * GX + gx] = c ? s / c : 0;
      }
    }
    var diff = 0, cnt = 0;
    for (var gy2 = 0; gy2 < GY; gy2++) {
      for (var gx2 = 0; gx2 < GX / 2; gx2++) {
        diff += Math.abs(cell[gy2 * GX + gx2] - cell[gy2 * GX + (GX - 1 - gx2)]);
        cnt++;
      }
    }
    if (!cnt) return 0;
    return clamp(1 - (diff / cnt) / 80, 0, 1);
  }

  /* ------------------------------------------------------------------ */
  /* v4 focus peaking heatmap                                            */
  /* Cell-wise |Laplacian| energy on a grid that matches the image aspect */
  /* (0 = flat / out of focus, 255 = sharpest edge zone).                 */
  /* ------------------------------------------------------------------ */

  function focusMap(data, width, height, opts) {
    var w = width | 0, h = height | 0;
    var n = w * h;
    if (n <= 0 || !data || data.length < n * 4) return null;
    var targetCells = (opts && opts.cells) || 42;
    var gw, gh;
    if (w >= h) { gw = Math.max(8, targetCells); gh = Math.max(6, Math.round(gw * h / w)); }
    else { gh = Math.max(8, targetCells); gw = Math.max(6, Math.round(gh * w / h)); }
    gw = Math.min(gw, w); gh = Math.min(gh, h);
    var gray;
    if (_arena && _pass.data === data && _pass.w === w && _pass.h === h) gray = _arena.gray;
    else {
      gray = new Float32Array(n);
      for (var i = 0, p = 0; i < n; i++, p += 4) gray[i] = 0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2];
    }
    var sum = new Float64Array(gw * gh), cnt = new Int32Array(gw * gh);
    var bx = new Int32Array(gw + 1), by = new Int32Array(gh + 1);
    for (var x = 0; x <= gw; x++) bx[x] = Math.floor(x * w / gw);
    for (var y = 0; y <= gh; y++) by[y] = Math.floor(y * h / gh);
    var cellOfX = new Int32Array(w), cellOfY = new Int32Array(h);
    for (x = 0; x < w; x++) { var cx = 0; while (cx < gw - 1 && x >= bx[cx + 1]) cx++; cellOfX[x] = cx; }
    for (y = 0; y < h; y++) { var cy = 0; while (cy < gh - 1 && y >= by[cy + 1]) cy++; cellOfY[y] = cy; }
    var flatSq = 0, flatN = 0;
    for (y = 1; y < h - 1; y++) {
      var row = y * w, cro = cellOfY[y] * gw;
      for (x = 1; x < w - 1; x++) {
        var ii = row + x;
        var lp = Math.abs(4 * gray[ii] - gray[ii - 1] - gray[ii + 1] - gray[ii - w] - gray[ii + w]);
        var ci2 = cro + cellOfX[x];
        sum[ci2] += lp; cnt[ci2]++;
        if (lp < 6) { flatSq += lp * lp; flatN++; }
      }
    }
    var cells = new Float32Array(gw * gh);
    var noise = flatN > 20 ? Math.sqrt(flatSq / flatN) * 2.2 : 1.2;
    for (var c = 0; c < gw * gh; c++) {
      var v = cnt[c] ? sum[c] / cnt[c] : 0;
      cells[c] = Math.max(0, v - noise);
    }
    var arr = Array.prototype.slice.call(cells).sort(function (a, b) { return a - b; });
    var p95 = arr[Math.min(arr.length - 1, Math.floor(arr.length * 0.95))] || 0;
    var maxRaw = arr[arr.length - 1] || 0;
    var ref = Math.max(p95, maxRaw * 0.6, 0.5);
    var values = new Uint8Array(gw * gh);
    var sharpCells = 0, peak = 0, peakX = 0, peakY = 0;
    for (c = 0; c < gw * gh; c++) {
      var t = Math.min(1, cells[c] / ref);
      t = Math.pow(t, 0.85);
      values[c] = Math.round(t * 255);
      if (t >= 0.18) sharpCells++;
      if (cells[c] > peak) { peak = cells[c]; peakX = c % gw; peakY = Math.floor(c / gw); }
    }
    return {
      gw: gw, gh: gh, values: values,
      sharpShare: Math.round(sharpCells / (gw * gh) * 100) / 100,
      peakX: Math.round((peakX + 0.5) / gw * 100) / 100,
      peakY: Math.round((peakY + 0.5) / gh * 100) / 100,
      peak: Math.round(peak * 10) / 10
    };
  }

  /* v4: attach parsed EXIF (PhotoExif.parse) to a raw record and add up to a
   * few EXIF-derived sub-tags without exceeding the 4-tag budget. */
  function attachExif(raw, exif) {
    if (!raw || typeof raw !== 'object') return raw;
    var ex = (exif && exif.found) ? exif : null;
    raw.exif = ex;
    if (!ex) return raw;
    if (!Array.isArray(raw.subtags)) raw.subtags = [];
    function shTxt(t) {
      if (t >= 0.5) return (Math.round(t * 10) / 10) + 's';
      return '1/' + Math.round(1 / t) + 's';
    }
    var extra = [];
    var env = Array.isArray(ex.envTags) ? ex.envTags : [];
    for (var i2 = 0; i2 < env.length && extra.length < 2; i2++) {
      var et = env[i2];
      if (et.indexOf('측광') !== -1 || et === '수동 WB' || et === '수동 노출' || et === '조리개 우선' || et === '셔터 우선' || et === '일반 촬영') continue;
      extra.push(et.split('(')[0]);
    }
    if (ex.iso >= 1600 && extra.indexOf('고ISO ' + ex.iso) === -1) extra.push('고ISO ' + ex.iso);
    if (ex.exposureTime && ex.exposureTime < 0.25 && !(raw.sceneAuto && raw.sceneAuto.genre === 'astro')) extra.push('장노출 ' + shTxt(ex.exposureTime));
    if (ex.fNumber >= 16) extra.push('조리개 f/' + ex.fNumber);
    var MAX = 5;
    for (var i = 0; i < extra.length && raw.subtags.length < MAX; i++) {
      if (raw.subtags.indexOf(extra[i]) === -1) raw.subtags.push(extra[i]);
    }
    return raw;
  }

  /* ------------------------------------------------------------------ */
  /* v5: 30-item composition analysis (all from real pixels)             */
  /* ------------------------------------------------------------------ */

  var COMP30_DEFS = [
    ['thirds_h', '3분할선 수평 정렬'],
    ['thirds_v', '3분할선 수직 정렬'],
    ['thirds_nodes', '3분할 교점 에너지'],
    ['phi_h', '황금비율 수평 (0.382/0.618)'],
    ['phi_v', '황금비율 수직 (0.382/0.618)'],
    ['phi_nodes', '황금비율 교점'],
    ['golden_spiral', '황금나선 집중도'],
    ['center', '중앙 구도 완성도'],
    ['sym_lr', '좌우 대칭도'],
    ['sym_tb', '상하 대칭도'],
    ['diag_main', '주 대각선(↘) 흐름'],
    ['diag_anti', '부 대각선(↗) 흐름'],
    ['triangle', '삼각형·피라미드 안정감'],
    ['x_cross', 'X자 교차 구도'],
    ['frame_in_frame', '프레임 인 프레임'],
    ['leading_lines', '리딩 라인(소실점 수렴)'],
    ['negative_space', '네거티브 스페이스(여백 비율)'],
    ['negative_balance', '여백 위치 균형'],
    ['horizon_tilt', '수평 기울기(°)'],
    ['vertical_persp', '수직 원근 기울기(°)'],
    ['weight_lr', '좌우 시각 무게 균형'],
    ['weight_tb', '상하 시각 무게 균형'],
    ['depth_layers', '전경-중경-배경 깊이 레이어'],
    ['headroom', '상단 헤드룸 적정성'],
    ['floor_space', '하단 바닥 여백'],
    ['corner_distraction', '4모서리 산만도(코너 에지)'],
    ['edge_touch', '가장자리 잘림 경고(Edge Touch)'],
    ['subject_bg_sep', '피사체-배경 분리도(대비·보케)'],
    ['rhythm_pattern', '시각적 리듬/반복 패턴'],
    ['lead_room', '시선·움직임 방향 공간(리드 룸)']
  ];
  var STRUCTURE_KEYS = ['thirds_h', 'thirds_v', 'thirds_nodes', 'phi_h', 'phi_v', 'phi_nodes', 'golden_spiral', 'center', 'diag_main', 'diag_anti', 'triangle', 'x_cross', 'frame_in_frame', 'leading_lines'];

  function analyzeComp30(data, width, height, raw) {
    var w = width | 0, h = height | 0, n = w * h;
    if (n <= 0 || !data || data.length < n * 4) return null;
    var minD = Math.min(w, h);
    var gray, mag, gxA, gyA, G, meanY;
    if (_arena && _pass.data === data && _pass.w === w && _pass.h === h) {
      /* v8: reuse luminance + Sobel gradients computed by analyzePixels */
      var A0 = _arena;
      gray = A0.gray; mag = A0.mag; gxA = A0.gx; gyA = A0.gy;
      G = _pass.edgeMean || 1; meanY = _pass.mean;
    } else {
      var A1 = getArena(n, w, h);
      gray = A1.gray; mag = A1.mag; gxA = A1.gx; gyA = A1.gy;
      var sumY = 0;
      for (var i = 0, p = 0; i < n; i++, p += 4) {
        var yv = 0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2];
        gray[i] = yv; sumY += yv;
      }
      meanY = sumY / n;
      G = sobelOnly(gray, w, h, A1);
    }
    if (G < 0.6) G = 0.6;

    function clampI(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
    function regMean(x0, x1, y0, y1) {
      x0 = clampI(Math.floor(x0), 1, w - 2); x1 = clampI(Math.ceil(x1), 1, w - 2);
      y0 = clampI(Math.floor(y0), 1, h - 2); y1 = clampI(Math.ceil(y1), 1, h - 2);
      if (x1 < x0) { var tx = x0; x0 = x1; x1 = tx; }
      if (y1 < y0) { var ty = y0; y0 = y1; y1 = ty; }
      var cnt = 0, s = 0, s2 = 0;
      var stepX = Math.max(1, Math.floor((x1 - x0) / 40));
      var stepY = Math.max(1, Math.floor((y1 - y0) / 40));
      for (var y = y0; y <= y1; y += stepY) {
        var rw = y * w;
        for (var x = x0; x <= x1; x += stepX) { var v = mag[rw + x]; s += v; s2 += v * v; cnt++; }
      }
      return { mean: cnt ? s / cnt : 0, varM: cnt ? s2 / cnt : 0, cnt: cnt };
    }
    function regLum(x0, x1, y0, y1) {
      x0 = clampI(Math.floor(x0), 0, w - 1); x1 = clampI(Math.ceil(x1), 0, w - 1);
      y0 = clampI(Math.floor(y0), 0, h - 1); y1 = clampI(Math.ceil(y1), 0, h - 1);
      var cnt = 0, s = 0;
      var stepX = Math.max(1, Math.floor((x1 - x0) / 40));
      var stepY = Math.max(1, Math.floor((y1 - y0) / 40));
      for (var y = y0; y <= y1; y += stepY) {
        var rw = y * w;
        for (var x = x0; x <= x1; x += stepX) { s += gray[rw + x]; cnt++; }
      }
      return cnt ? s / cnt : 0;
    }
    function ratioScore(r) { return clamp((r - 0.82) / (1.75 - 0.82), 0, 1) * 100; }
    function rnd1(v) { return Math.round(v * 10) / 10; }
    function rnd2(v) { return Math.round(v * 100) / 100; }

    var bw = Math.max(2, Math.round(0.022 * minD));
    var nr = Math.max(4, Math.round(0.072 * minD));
    var items = [];
    function push(key, score, value, rawTxt, note) {
      items.push({ key: key, label: COMP30_DEFS[items.length][1], score: Math.round(clamp(score, 0, 100)), value: value, raw: rawTxt, note: note });
    }

    // 1-2. thirds lines
    var th1 = (regMean(0, w, h / 3 - bw, h / 3 + bw).mean + regMean(0, w, 2 * h / 3 - bw, 2 * h / 3 + bw).mean) / 2;
    var rTh = th1 / G;
    push('thirds_h', ratioScore(rTh), rnd2(rTh), '3분할 수평선 에너지비 ' + rnd2(rTh) + ' (기준 1.0)', rTh >= 1.45 ? '수평 3분할선에 주제/시선이 정렬됐어요' : (rTh >= 1.15 ? '수평 3분할선 근처에 요소가 있어요' : '수평 3분할선과 무관한 배치 — 수평선·경계를 1/3에 두면 안정'));
    var tv1 = (regMean(w / 3 - bw, w / 3 + bw, 0, h).mean + regMean(2 * w / 3 - bw, 2 * w / 3 + bw, 0, h).mean) / 2;
    var rTv = tv1 / G;
    push('thirds_v', ratioScore(rTv), rnd2(rTv), '3분할 수직선 에너지비 ' + rnd2(rTv), rTv >= 1.45 ? '수직 3분할선에 피사체가 잘 놓였어요' : (rTv >= 1.15 ? '수직 3분할선 근처에 요소가 있어요' : '수직 3분할선과 무관 — 피사체를 1/3 세로선에 배치하면 좋아요'));
    var nodesT = [[w / 3, h / 3], [2 * w / 3, h / 3], [w / 3, 2 * h / 3], [2 * w / 3, 2 * h / 3]];
    var nTsum = 0; for (var a1 = 0; a1 < 4; a1++) nTsum += regMean(nodesT[a1][0] - nr, nodesT[a1][0] + nr, nodesT[a1][1] - nr, nodesT[a1][1] + nr).mean;
    var rTn = (nTsum / 4) / G;
    push('thirds_nodes', ratioScore(rTn), rnd2(rTn), '4개 교점 창 평균 에너지비 ' + rnd2(rTn), rTn >= 1.5 ? '피사체가 3분할 교점에 안착했어요' : (rTn >= 1.15 ? '교점 부근에 주제가 있어요 — 크롭으로 교점에 딱 맞추면 좋아요' : '3분할 교점이 비어 있어요 → 크롭으로 주 피사체를 교점에 배치'));

    // 4-5. golden ratio lines
    var ph1 = (regMean(0, w, 0.382 * h - bw, 0.382 * h + bw).mean + regMean(0, w, 0.618 * h - bw, 0.618 * h + bw).mean) / 2;
    var rPh = ph1 / G;
    push('phi_h', ratioScore(rPh), rnd2(rPh), '황금비 수평선 에너지비 ' + rnd2(rPh), rPh >= 1.45 ? '황금비 수평선에 걸쳐 요소가 정렬됐어요' : (rPh >= 1.15 ? '황금비 수평선 근처에 요소가 있어요' : '황금비 수평선(38.2/61.8%)에서 벗어나 있어요'));
    var pv1 = (regMean(0.382 * w - bw, 0.382 * w + bw, 0, h).mean + regMean(0.618 * w - bw, 0.618 * w + bw, 0, h).mean) / 2;
    var rPv = pv1 / G;
    push('phi_v', ratioScore(rPv), rnd2(rPv), '황금비 수직선 에너지비 ' + rnd2(rPv), rPv >= 1.45 ? '황금비 수직선에 피사체가 놓였어요' : (rPv >= 1.15 ? '황금비 수직선 근처에 요소가 있어요' : '황금비 수직선(38.2/61.8%)과 무관한 배치예요'));
    var nodesP = [[0.382 * w, 0.382 * h], [0.618 * w, 0.382 * h], [0.382 * w, 0.618 * h], [0.618 * w, 0.618 * h]];
    var nPsum = 0; for (var a2 = 0; a2 < 4; a2++) nPsum += regMean(nodesP[a2][0] - nr, nodesP[a2][0] + nr, nodesP[a2][1] - nr, nodesP[a2][1] + nr).mean;
    var rPn = (nPsum / 4) / G;
    push('phi_nodes', ratioScore(rPn), rnd2(rPn), '4개 황금비 교점 창 평균 에너지비 ' + rnd2(rPn), rPn >= 1.5 ? '피사체가 황금비 교점(38.2/61.8%)에 안착했어요' : (rPn >= 1.15 ? '황금비 교점 부근에 주제가 있어요 — 크롭으로 딱 맞추면 좋아요' : '황금비 교점이 비어 있어요 → 크롭으로 주 피사체를 황금비 교점에 배치'));

    // 7. golden spiral concentration (8 variants: 4 focus corners × 2 handedness)
    var spiralBest = 0, spiralBestVar = 0;
    (function () {
      var fxs = [0.382, 0.618], fys = [0.382, 0.618];
      for (var fi = 0; fi < 4; fi++) {
        for (var sgn = -1; sgn <= 1; sgn += 2) {
          var fx = fxs[fi & 1] * w, fy = fys[(fi >> 1) & 1] * h;
          var sum = 0, cnt2 = 0;
          for (var t = 0; t <= 1.0001; t += 0.01) {
            var theta = t * 3.5 * Math.PI;
            var r = 0.012 * minD * Math.exp(0.3063 * theta);
            var ang = sgn * theta + (fi * Math.PI / 2);
            var px = Math.round(fx + r * Math.cos(ang)), py = Math.round(fy + r * Math.sin(ang));
            if (px < 1 || px >= w - 1 || py < 1 || py >= h - 1) continue;
            sum += mag[py * w + px]; cnt2++;
          }
          var rr = cnt2 > 10 ? (sum / cnt2) / G : 0;
          if (rr > spiralBest) { spiralBest = rr; spiralBestVar = fi * 2 + (sgn > 0 ? 1 : 0); }
        }
      }
    })();
    push('golden_spiral', ratioScore(spiralBest * 0.80), rnd2(spiralBest), '최적 황금나선 경로 에너지비 ' + rnd2(spiralBest) + ' (보정 0.80 적용)', spiralBest >= 1.7 ? '황금나선을 따라 시선이 흐르는 구도예요' : (spiralBest >= 1.25 ? '황금나선 방향과 부분적으로 맞아요' : '황금나선 집중도는 낮아요 — 소용돌이형 피사체라면 의식해 보세요'));

    // 8. centre composition
    var cReg = regMean(w * 0.35, w * 0.65, h * 0.35, h * 0.65);
    var rC = cReg.mean / G;
    push('center', ratioScore(rC), rnd2(rC), '중앙 30% 창 에너지비 ' + rnd2(rC), rC >= 1.45 ? '중앙 집중 구도가 또렷해요' : (rC >= 1.15 ? '중앙에 어느 정도 주제가 있어요' : '중앙에 뚜렷한 주제가 없어요 → 중앙 또는 교점에 주제 배치'));

    // 9-10. symmetry
    var stepS = Math.max(2, Math.round(minD / 90));
    var dYL = 0, dYL2 = 0, dML = 0, dML2 = 0, dYT = 0, dMT = 0, cL = 0, cT = 0;
    for (var ys = 0; ys < h; ys += stepS) {
      for (var xs = 0; xs < w; xs += stepS) {
        var id1 = ys * w + xs, id2 = ys * w + (w - 1 - xs), id3 = (h - 1 - ys) * w + xs;
        dYL += Math.abs(gray[id1] - gray[id2]); dML += Math.abs(mag[id1] - mag[id2]); cL++;
        dYT += Math.abs(gray[id1] - gray[id3]); dMT += Math.abs(mag[id1] - mag[id3]); cT++;
      }
    }
    var symL = 0.62 * clamp(1 - (dYL / cL) / 62, 0, 1) + 0.38 * clamp(1 - (dML / cL) / (1.8 * G), 0, 1);
    var symT = 0.62 * clamp(1 - (dYT / cT) / 62, 0, 1) + 0.38 * clamp(1 - (dMT / cT) / (1.8 * G), 0, 1);
    push('sym_lr', symL * 100, rnd2(symL), '좌우 대칭 계수 ' + rnd2(symL), symL >= 0.78 ? '좌우 대칭이 잘 맞아떨어져요' : (symL >= 0.55 ? '좌우 대칭이 적당히 유지돼요' : '좌우 비대칭 구도 — 의도라면 좋지만 아니라면 반대쪽 균형 보완'));
    push('sym_tb', symT * 100, rnd2(symT), '상하 대칭 계수 ' + rnd2(symT), symT >= 0.78 ? '상하 대칭이 안정적이에요' : (symT >= 0.55 ? '상하 대칭이 적당해요' : '상하 비대칭 구도 — 반사·수면 구도가 아니라면 자연스러워요'));

    // 11-12. diagonals (sampled windows)
    function diagRatio(main) {
      var s = 0, c = 0, dr = Math.max(2, Math.round(0.032 * minD));
      for (var t2 = 0.04; t2 <= 0.961; t2 += 0.03) {
        var x = main ? t2 * w : (1 - t2) * w;
        var y = t2 * h;
        s += regMean(x - dr, x + dr, y - dr, y + dr).mean; c++;
      }
      return c ? (s / c) / G : 0;
    }
    var rD1 = diagRatio(true), rD2 = diagRatio(false);
    push('diag_main', ratioScore(rD1), rnd2(rD1), '주 대각선(↘) 에너지비 ' + rnd2(rD1), rD1 >= 1.45 ? '주 대각선을 따라 시선이 흘러요' : (rD1 >= 1.15 ? '주 대각선 방향으로 요소가 놓였어요' : '주 대각선 흐름은 뚜렷하지 않아요'));
    push('diag_anti', ratioScore(rD2), rnd2(rD2), '부 대각선(↗) 에너지비 ' + rnd2(rD2), rD2 >= 1.45 ? '부 대각선을 따라 시선이 흘러요' : (rD2 >= 1.15 ? '부 대각선 방향으로 요소가 놓였어요' : '부 대각선 흐름은 뚜렷하지 않아요'));

    // 13. triangle / pyramid stability
    var rAp = regMean(w * 0.5 - nr, w * 0.5 + nr, h * 0.16 - nr, h * 0.16 + nr).mean / G;
    var rBs1 = regMean(w * 0.24 - nr, w * 0.24 + nr, h * 0.80 - nr, h * 0.80 + nr).mean / G;
    var rBs2 = regMean(w * 0.76 - nr, w * 0.76 + nr, h * 0.80 - nr, h * 0.80 + nr).mean / G;
    var rTri = (rAp + rBs1 + rBs2) / 3;
    // centroid computed later; approximate with weight of lower-centre region vs total
    var lowC = regMean(w * 0.30, w * 0.70, h * 0.55, h * 0.95).mean;
    var topC = regMean(w * 0.30, w * 0.70, h * 0.05, h * 0.45).mean;
    var triShape = lowC / (lowC + topC + 1e-6);
    var triScore = 0.6 * ratioScore(rTri) + 0.4 * clamp((triShape - 0.42) / (0.72 - 0.42), 0, 1) * 100;
    push('triangle', triScore, rnd2(rTri), '꼭짓점 3곳 에너지비 ' + rnd2(rTri) + ' · 하단 무게비 ' + rnd2(triShape), triScore >= 65 ? '삼각형·피라미드형 안정 구도예요' : (triScore >= 40 ? '삼각 구도 요소가 일부 보여요' : '삼각형 구도는 약해요 — 꼭짓점(상단 중앙·하단 양쪽)에 요소를 배치하면 안정'));

    // 14. X cross
    var rX = (rD1 + rD2) / 2;
    var xScore = 0.6 * ratioScore(rX) + 0.4 * ratioScore(rC);
    push('x_cross', xScore, rnd2(rX), '대각선 평균 에너지비 ' + rnd2(rX) + ' · 중앙 ' + rnd2(rC), xScore >= 65 ? 'X자 교차 구도가 뚜렷해요' : (xScore >= 40 ? 'X자 교차 요소가 일부 있어요' : 'X자 교차 구도는 약해요'));

    // 15. frame in frame
    var ringL = (regLum(0, w, 0, 0.09 * h) + regLum(0, w, 0.91 * h, h) + regLum(0, 0.09 * w, 0, h) + regLum(0.91 * w, w, 0, h)) / 4;
    var innerL = regLum(0.18 * w, 0.82 * w, 0.18 * h, 0.82 * h);
    var insetE = (regMean(0.09 * w, 0.91 * w, 0.09 * h - bw, 0.09 * h + bw).mean + regMean(0.09 * w, 0.91 * w, 0.91 * h - bw, 0.91 * h + bw).mean + regMean(0.09 * w - bw, 0.09 * w + bw, 0.09 * h, 0.91 * h).mean + regMean(0.91 * w - bw, 0.91 * w + bw, 0.09 * h, 0.91 * h).mean) / 4;
    var rFi = insetE / G;
    var lumSep = Math.abs(ringL - innerL);
    var fiScore = 0.55 * ratioScore(rFi) + 0.45 * ramp(lumSep, 10, 55) * 100;
    push('frame_in_frame', fiScore, rnd2(rFi), '내부 프레임 에너지비 ' + rnd2(rFi) + ' · 테두리-안쪽 밝기차 ' + Math.round(lumSep), fiScore >= 65 ? '테두리가 프레임 역할을 하는 프레임 인 프레임 구도예요' : (fiScore >= 40 ? '프레임 인 프레임 요소가 조금 있어요' : '프레임 인 프레임 구도는 약해요 — 창·문·아치 안에 피사체를 담아 보세요'));

    // 16. leading lines -> vanishing point convergence (cos² coherence)
    var vps = [[0.5, 0.5], [0.33, 0.5], [0.67, 0.5], [0.5, 0.33], [0.5, 0.67], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]];
    var vpBest = 0, vpBestIdx = 0;
    (function () {
      var stepV = Math.max(2, Math.round(minD / 110));
      var sums = new Float64Array(vps.length), wts = new Float64Array(vps.length);
      var thr = 1.4 * G;
      for (var y2 = 2; y2 < h - 2; y2 += stepV) {
        var rw2 = y2 * w;
        for (var x2 = 2; x2 < w - 2; x2 += stepV) {
          var i2 = rw2 + x2, m2 = mag[i2];
          if (m2 < thr) continue;
          var lx = -gyA[i2] / m2, ly = gxA[i2] / m2;
          var wt = Math.min(m2, 4 * G);
          for (var v = 0; v < vps.length; v++) {
            var vx = vps[v][0] * w - x2, vy = vps[v][1] * h - y2;
            var len = Math.sqrt(vx * vx + vy * vy) || 1;
            var c2 = (lx * vx + ly * vy) / len; c2 = c2 * c2;
            sums[v] += wt * c2; wts[v] += wt;
          }
        }
      }
      for (var v2 = 0; v2 < vps.length; v2++) {
        var coh = wts[v2] > 0 ? sums[v2] / wts[v2] : 0;
        if (coh > vpBest) { vpBest = coh; vpBestIdx = v2; }
      }
    })();
    var leadScore = clamp((vpBest - 0.55) / (0.90 - 0.55), 0, 1) * 100;
    push('leading_lines', leadScore, rnd2(vpBest), '소실점 수렴 일치도 ' + rnd2(vpBest) + ' (기준 0.55=무작위, 0.90=강한 수렴)', leadScore >= 65 ? '리딩 라인이 소실점(' + Math.round(vps[vpBestIdx][0] * 100) + '%, ' + Math.round(vps[vpBestIdx][1] * 100) + '%)으로 시선을 이끌어요' : (leadScore >= 40 ? '리딩 라인 방향이 어느 정도 모여요' : '리딩 라인 수렴이 약해요 — 도로·난간·줄을 활용해 소실점으로 시선을 이끌어 보세요'));

    // cell grid for saliency / negative space / bbox
    var GW = 24, GH = Math.max(8, Math.min(32, Math.round(GW * h / w)));
    var cellEdge = new Float64Array(GW * GH), cellLum = new Float64Array(GW * GH), cellWt = new Float64Array(GW * GH), cellStd = new Float64Array(GW * GH);
    for (var gy2 = 0; gy2 < GH; gy2++) {
      var y0c = Math.floor(gy2 * h / GH), y1c = Math.max(y0c + 1, Math.floor((gy2 + 1) * h / GH));
      for (var gx2 = 0; gx2 < GW; gx2++) {
        var x0c = Math.floor(gx2 * w / GW), x1c = Math.max(x0c + 1, Math.floor((gx2 + 1) * w / GW));
        var se = 0, sl = 0, sl2 = 0, sc2 = 0;
        var syStep = Math.max(1, Math.floor((y1c - y0c) / 8)), sxStep = Math.max(1, Math.floor((x1c - x0c) / 8));
        for (var yc = y0c; yc < y1c; yc += syStep) {
          var rwc = yc * w;
          for (var xc = x0c; xc < x1c; xc += sxStep) { var k2 = rwc + xc; se += mag[k2]; sl += gray[k2]; sl2 += gray[k2] * gray[k2]; sc2++; }
        }
        var ci2 = gy2 * GW + gx2;
        cellEdge[ci2] = sc2 ? se / sc2 : 0;
        cellLum[ci2] = sc2 ? sl / sc2 : 0;
        var mu2 = sc2 ? sl / sc2 : 0;
        cellStd[ci2] = sc2 ? Math.sqrt(Math.max(0, sl2 / sc2 - mu2 * mu2)) : 0;
        cellWt[ci2] = cellEdge[ci2] + Math.abs(cellLum[ci2] - meanY) * 0.45;
      }
    }
    var meanCellStd = 0; for (var cs0 = 0; cs0 < GW * GH; cs0++) meanCellStd += cellStd[cs0]; meanCellStd /= (GW * GH);
    var meanCellEdge = 0; for (var cc = 0; cc < GW * GH; cc++) meanCellEdge += cellEdge[cc]; meanCellEdge /= (GW * GH);
    // saliency (subject) cells: edge >= 1.45 × mean and above the 72nd percentile of cells
    var sortedEdges = Array.prototype.slice.call(cellEdge).sort(function (a, b) { return a - b; });
    var p72 = sortedEdges[Math.floor(sortedEdges.length * 0.72)] || 0;
    var salThr = Math.max(1.45 * meanCellEdge, p72);
    var salCells = [];
    var swSum = 0, swx = 0, swy = 0;
    for (var gy3 = 0; gy3 < GH; gy3++) for (var gx3 = 0; gx3 < GW; gx3++) {
      var cii = gy3 * GW + gx3;
      if (cellEdge[cii] >= salThr && cellEdge[cii] > 0) {
        salCells.push(cii);
        var ww = cellEdge[cii];
        swSum += ww; swx += ww * ((gx3 + 0.5) / GW); swy += ww * ((gy3 + 0.5) / GH);
      }
    }
    var cx = swSum > 0 ? swx / swSum : 0.5, cy = swSum > 0 ? swy / swSum : 0.5;
    var bx0 = 1, by0 = 1, bx1 = 0, by1 = 0;
    if (salCells.length) {
      for (var si = 0; si < salCells.length; si++) {
        var sx3 = (salCells[si] % GW) / GW, sy3 = Math.floor(salCells[si] / GW) / GH;
        if (sx3 < bx0) bx0 = sx3; if (sy3 < by0) by0 = sy3;
        if (sx3 + 1 / GW > bx1) bx1 = sx3 + 1 / GW; if (sy3 + 1 / GH > by1) by1 = sy3 + 1 / GH;
      }
    } else { bx0 = 0.3; by0 = 0.3; bx1 = 0.7; by1 = 0.7; }

    // 17. negative space ratio (cells below both edge & tonal-roughness thresholds)
    var flat = new Uint8Array(GW * GH), flatN = 0;
    var flatEdgeThr = Math.max(0.62 * meanCellEdge, 0.55 * meanCellStd);
    for (var fc = 0; fc < GW * GH; fc++) {
      if (cellEdge[fc] < flatEdgeThr && cellStd[fc] < 0.62 * meanCellStd) { flat[fc] = 1; flatN++; }
    }
    var neg = flatN / (GW * GH);
    var negScore = ramp(neg, 0.10, 0.30) * (1 - ramp(neg, 0.70, 0.90)) * 100;
    push('negative_space', negScore, rnd2(neg), '여백 비율 ' + pct(neg, 0), negScore >= 70 ? '여백과 주제의 비율이 좋아요' : (neg < 0.10 ? '여백이 거의 없어 빽빽해요 → 과감히 크롭하거나 단순화' : (neg <= 0.70 ? '여백 비율이 조금 아쉬워요' : '여백이 너무 많아 주제가 약해 보여요 → 크롭 권장')));

    // 18. negative space placement balance (contiguity + left/right balance)
    var seen = new Uint8Array(GW * GH), biggest = 0, flatL = 0;
    for (var fi3 = 0; fi3 < GW * GH; fi3++) {
      if (flat[fi3]) { if ((fi3 % GW) < GW / 2) flatL++; }
      if (!flat[fi3] || seen[fi3]) continue;
      var stk = [fi3], sz = 0; seen[fi3] = 1;
      while (stk.length) {
        var cu = stk.pop(); sz++;
        var cgx = cu % GW, cgy = Math.floor(cu / GW);
        var nb = [cu - 1, cu + 1, cu - GW, cu + GW];
        for (var nbi = 0; nbi < 4; nbi++) {
          var q = nb[nbi]; if (q < 0 || q >= GW * GH) continue;
          if (nbi < 2 && Math.floor(q / GW) !== cgy) continue;
          if (flat[q] && !seen[q]) { seen[q] = 1; stk.push(q); }
        }
      }
      if (sz > biggest) biggest = sz;
    }
    var flatCont = flatN ? biggest / flatN : 0;
    var flatLR = flatN ? flatL / flatN : 0.5;
    var negBal = 100 * (0.6 * flatCont + 0.4 * (1 - Math.abs(flatLR - 0.5) * 1.6));
    push('negative_balance', negBal, rnd2(flatCont), '여백 뭉침도 ' + pct(flatCont, 0) + ' · 좌:우 여백 ' + Math.round(flatLR * 100) + ':' + Math.round((1 - flatLR) * 100), negBal >= 65 ? '여백이 한쪽에 자연스럽게 모여 시선이 주제로 모여요' : '여백이 조각조각 흩어져 있어요 → 크롭으로 정리하면 깔끔해져요');

    // 19. horizon tilt
    var cp0 = raw.composition || {};
    var hasLine0 = !!cp0.hasLine;
    var tilt0 = cp0.tiltDeg || 0;
    var tiltScore = hasLine0 ? clamp(100 - tilt0 * 14, 0, 100) : 76;
    push('horizon_tilt', tiltScore, rnd1(tilt0), hasLine0 ? ('기울기 ' + rnd1(tilt0) + '° (' + (cp0.tiltSigned > 0 ? '시계 방향' : cp0.tiltSigned < 0 ? '반시계' : '0') + ')') : '기준선 미검출 (중립 76)', hasLine0 && tilt0 >= 1.2 ? (tilt0 >= 3 ? '수평선이 ' + rnd1(tilt0) + '° 기울어졌어요 → ' + (cp0.tiltSigned > 0 ? '반시계' : '시계') + ' ' + rnd1(tilt0) + '° 회전 보정' : '미세 기울기 ' + rnd1(tilt0) + '° → 회전 보정 권장') : (hasLine0 ? '수평·수직이 반듯해요' : '뚜렷한 수평/수직 기준선이 없어 판단을 건너뜀'));

    // 20. vertical perspective (keystone) from vertical edges
    var vpPersp = null;
    (function () {
      var nn = 0, sx5 = 0, sy5 = 0, sxy5 = 0, sxx5 = 0, sw5 = 0;
      var thrV = Math.max(48, 3.0 * G);
      var stepP = Math.max(2, Math.round(minD / 110));
      for (var y3 = 2; y3 < h - 2; y3 += stepP) {
        var rw3 = y3 * w;
        for (var x3 = 2; x3 < w - 2; x3 += stepP) {
          var id3 = rw3 + x3, gx3v = gxA[id3], gy3v = gyA[id3];
          if (Math.abs(gx3v) < thrV || Math.abs(gy3v) > Math.abs(gx3v) * 0.6) continue;
          var wt3 = gx3v * gx3v; nn++; sw5 += wt3;
          sx5 += wt3 * x3; sy5 += wt3 * y3; sxy5 += wt3 * x3 * y3; sxx5 += wt3 * y3 * y3;
        }
      }
      if (nn >= 70 && sw5 > 0) {
        var den = sw5 * sxx5 - sy5 * sy5;
        if (Math.abs(den) > 1e-6) {
          var bSlope = (sw5 * sxy5 - sx5 * sy5) / den;
          var deg0 = Math.atan(bSlope) * 180 / Math.PI;
          if (Math.abs(deg0) <= 10) vpPersp = deg0;
        }
      }
    })();
    var perspDeg = vpPersp == null ? 0 : Math.abs(vpPersp);
    var perspScore = vpPersp == null ? 78 : clamp(100 - perspDeg * 14, 0, 100);
    var perspTxt = '수직 엣지 부족 (중립 78)';
    if (vpPersp != null) {
      var pdir = vpPersp > 0 ? ' (위로 갈수록 왼쪽)' : (vpPersp < 0 ? ' (위로 갈수록 오른쪽)' : '');
      perspTxt = '수직 원근 기울기 ' + rnd1(perspDeg) + '°' + pdir;
    }
    var perspNote = vpPersp == null ? '수직 기준선이 적어 원근 기울기 판단을 건너뜀' : (perspDeg >= 1.5 ? '수직선이 ' + rnd1(perspDeg) + '° 기울어 보여요 → 원근 보정/수직 바로잡기 권장' : '수직 원근이 반듯해요');
    push('vertical_persp', perspScore, rnd1(perspDeg), perspTxt, perspNote);

    // 21-22. visual weight balance
    var wL = 0, wR = 0, wT = 0, wB = 0;
    for (var gy4 = 0; gy4 < GH; gy4++) for (var gx4 = 0; gx4 < GW; gx4++) {
      var wv = cellWt[gy4 * GW + gx4];
      if (gx4 < GW / 2) wL += wv; else wR += wv;
      if (gy4 < GH / 2) wT += wv; else wB += wv;
    }
    var lrD = Math.abs(wL - wR) / (wL + wR + 1e-6), tbD = Math.abs(wT - wB) / (wT + wB + 1e-6);
    var lrScore = clamp(100 - Math.max(0, lrD - 0.12) * 220, 0, 100);
    var tbScore2 = clamp(100 - Math.max(0, tbD - 0.28) * 140, 0, 100);
    var leftShare0 = wL / (wL + wR + 1e-6);
    push('weight_lr', lrScore, rnd2(lrD), '좌:우 무게 ' + Math.round(leftShare0 * 100) + ':' + Math.round((1 - leftShare0) * 100) + ' (차이 ' + rnd2(lrD) + ')', lrScore >= 75 ? '좌우 시각 무게가 안정적이에요' : (lrScore >= 50 ? '좌우가 약간 쏠려 있어요 — 반대쪽 여백·요소로 균형 보완' : '좌우 쏠림이 커요 → 크롭이나 구도 재배치 권장'));
    push('weight_tb', tbScore2, rnd2(tbD), '상하 무게 차이 ' + pct(tbD, 0), tbScore2 >= 75 ? '상하 무게가 안정적이에요' : (tbScore2 >= 50 ? '위·아래 무게가 조금 치우쳤어요' : '상하 무게가 크게 치우쳤어요 — 특히 하단 과다 무게 주의'));

    // 23. depth layers (fore/mid/back)
    var eT = regMean(0, w, h * 0.04, h * 0.34).mean, eM = regMean(0, w, h * 0.34, h * 0.66).mean, eB = regMean(0, w, h * 0.66, h * 0.96).mean;
    var eMax = Math.max(eT, eM, eB), eMin = Math.min(eT, eM, eB);
    var layerContrast = (eMax - eMin) / (eMax + 1e-6);
    var vT = regMean(0, w, h * 0.04, h * 0.34).varM, vB = regMean(0, w, h * 0.66, h * 0.96).varM;
    var fgSharp = vB > vT * 1.12;
    var depthScore = clamp(15 + layerContrast * 120 + (fgSharp ? 10 : 0), 0, 100);
    push('depth_layers', depthScore, rnd2(layerContrast), '밴드 에너지 상/중/하 ' + rnd1(eT / G) + ' / ' + rnd1(eM / G) + ' / ' + rnd1(eB / G) + (fgSharp ? ' · 전경이 배경보다 선명' : ''), depthScore >= 65 ? '전경-중경-배경 깊이 레이어가 살아 있어요' : (depthScore >= 40 ? '깊이 레이어가 어느 정도 있어요' : '평면적인 느낌 — 전경 요소(가까운 풀·돌·사람)를 넣으면 깊이가 생겨요'));

    // 24-25. headroom / floor space from subject bbox
    var topGap = by0, botGap = 1 - by1;
    var headScore;
    if (topGap < 0.05) headScore = 42 + (topGap / 0.05) * 58;
    else if (topGap <= 0.22) headScore = 100;
    else headScore = clamp(100 - (topGap - 0.22) * 230, 20, 100);
    push('headroom', headScore, rnd2(topGap), '피사체 상단까지 여백 ' + pct(topGap, 0) + ' (권장 5~22%)', headScore >= 80 ? '헤드룸이 적절해요' : (topGap < 0.05 ? '피사체가 상단에 너무 붙었어요 → 상단 여백 확보' : '상단 여백이 과해요 → 크롭으로 주제를 키우세요'));
    var floorScore;
    if (botGap < 0.015) floorScore = 42;
    else if (botGap < 0.05) floorScore = 42 + ((botGap - 0.015) / 0.035) * 58;
    else if (botGap <= 0.20) floorScore = 100;
    else floorScore = clamp(100 - (botGap - 0.20) * 180, 25, 100);
    push('floor_space', floorScore, rnd2(botGap), '피사체 하단부터 프레임까지 ' + pct(botGap, 0) + ' (권장 5~20%)', floorScore >= 80 ? '하단 여백이 적절해요' : (botGap < 0.05 ? '피사체 하단이 잘렸거나 너무 붙었어요 → 발끝 여유를 주세요' : '하단 빈 공간이 많아요 → 크롭으로 정리'));

    // 26. corner distraction
    var cs = Math.max(4, Math.round(0.13 * minD));
    var corners = [[0, 0], [w - cs, 0], [0, h - cs], [w - cs, h - cs]];
    var cornerSum = 0;
    for (var ci3 = 0; ci3 < 4; ci3++) cornerSum += regMean(corners[ci3][0], corners[ci3][0] + cs, corners[ci3][1], corners[ci3][1] + cs).mean;
    var rCorner = (cornerSum / 4) / G;
    var cornerScore = clamp(100 - Math.max(0, rCorner - 0.95) * 110, 0, 100);
    push('corner_distraction', cornerScore, rnd2(rCorner), '4모서리 에너지비 ' + rnd2(rCorner), cornerScore >= 75 ? '네 모서리가 깔끔해요' : (cornerScore >= 50 ? '모서리에 약간 산만한 요소가 있어요 → 크롭 정리' : '모서리에 방해 요소가 많아요 → 과감히 크롭하세요'));

    // 27. edge touch (salient subject cut by the frame)
    var salTotal = salCells.length, salBorder = 0;
    for (var sj = 0; sj < salCells.length; sj++) {
      var cx4 = salCells[sj] % GW, cy4 = Math.floor(salCells[sj] / GW);
      if (cx4 === 0 || cx4 === GW - 1 || cy4 === 0 || cy4 === GH - 1) salBorder++;
    }
    var touchShare = salTotal ? salBorder / salTotal : 0;
    var touchScore = salTotal ? clamp(100 - touchShare * 260, 0, 100) : 70;
    push('edge_touch', touchScore, rnd2(touchShare), '가장자리에 닿은 주제 셀 ' + pct(touchShare, 0) + ' (' + salBorder + '/' + salTotal + ')', touchScore >= 75 ? '주요 피사체가 가장자리에서 여유 있어요' : (touchShare >= 0.35 ? '주요 피사체가 프레임 가장자리에 잘렸어요 → 한 발 뒤로 / 크롭 재조정' : '가장자리에 피사체 일부가 닿아 있어요'));

    // 28. subject-background separation
    var sc0 = raw.scene || {}, sh0 = raw.sharp || {};
    var sepB = ramp(sh0.bokeh || 0, 1.2, 4.2);
    var sepC = ramp(Math.abs((sc0.centerLum != null ? sc0.centerLum : meanY) - (sc0.outerLum != null ? sc0.outerLum : meanY)) + (sc0.centerContrast || 0) * 0.5, 12, 60);
    var sepS = ramp(sc0.centerOuterSat != null ? sc0.centerOuterSat : 1, 0.95, 1.5);
    var sepScore = 100 * clamp(0.45 * sepB + 0.35 * sepC + 0.2 * sepS, 0, 1);
    push('subject_bg_sep', sepScore, rnd2(sh0.bokeh || 0), '보케비 ' + rnd1(sh0.bokeh || 0) + ' · 중앙-외곽 밝기차 ' + Math.round(Math.abs((sc0.centerLum != null ? sc0.centerLum : meanY) - (sc0.outerLum != null ? sc0.outerLum : meanY))) + ' · 채도비 ' + rnd2(sc0.centerOuterSat || 1), sepScore >= 65 ? '피사체와 배경이 잘 분리돼 시선이 주제로 모여요' : (sepScore >= 40 ? '피사체 분리가 보통이에요 — 조리개 개방·배경 정리로 더 살릴 수 있어요' : '피사체와 배경이 비슷해 주제가 묻혀요 → 조리개 개방·배경 단순화'));

    // 29. rhythm / repetition (autocorrelation of column & row edge profiles)
    var profX = new Float64Array(w), profY = new Float64Array(h);
    for (var y4 = 1; y4 < h - 1; y4++) { var rw4 = y4 * w; for (var x4 = 1; x4 < w - 1; x4++) { var mv = mag[rw4 + x4]; profX[x4] += mv; profY[y4] += mv; } }
    function maxAuto(prof, len) {
      var mean = 0; for (var k3 = 0; k3 < len; k3++) mean += prof[k3]; mean /= len;
      var den = 0; for (var k4 = 0; k4 < len; k4++) { var d4 = prof[k4] - mean; den += d4 * d4; }
      if (den <= 0) return 0;
      var lagLo = Math.max(3, Math.round(len * 0.05)), lagHi = Math.round(len * 0.32), best = 0;
      for (var lag = lagLo; lag <= lagHi; lag++) {
        var num = 0;
        for (var k5 = lag; k5 < len; k5++) num += (prof[k5] - mean) * (prof[k5 - lag] - mean);
        var c = num / den;
        if (c > best) best = c;
      }
      return best;
    }
    var rhythm = Math.max(maxAuto(profX, w), maxAuto(profY, h));
    var rhythmScore = clamp((rhythm - 0.12) / 0.53, 0, 1) * 100;
    push('rhythm_pattern', rhythmScore, rnd2(rhythm), '반복 자기상관 ' + rnd2(rhythm), rhythmScore >= 65 ? '창문·울타리·물결 같은 반복 리듬이 살아 있어요' : (rhythmScore >= 35 ? '약한 반복 패턴이 있어요' : '반복 리듬은 뚜렷하지 않아요 — 패턴이 보이면 정면으로 담아보세요'));

    // 30. lead room (space in front of an off-centre subject)
    var leadScore, leadVal;
    if (Math.abs(cx - 0.5) < 0.035) { leadScore = 72; leadVal = 0.5; }
    else {
      leadVal = cx < 0.5 ? 1 - cx : cx;
      leadScore = clamp(100 - Math.abs(leadVal - 0.64) * 240, 20, 100);
      if (cx < 0.08 || cx > 0.92) leadScore = Math.min(leadScore, 55);
    }
    push('lead_room', leadScore, rnd2(leadVal), '주제 중심 x ' + pct(cx, 0) + ' · 앞쪽 여유 ' + pct(leadVal, 0), leadScore >= 75 ? (Math.abs(cx - 0.5) < 0.035 ? '중앙 구도 — 좌우 여유가 대칭이에요' : '리드 룸이 적절해 시선이 머물 공간이 있어요') : (Math.abs(cx - 0.5) < 0.035 ? '중앙 구도예요' : '주제가 가장자리에 붙어 시선 갈 공간이 좁아요 → 반대쪽 여유를 주세요'));

    // group aggregates
    var byKey = {};
    for (var ii2 = 0; ii2 < items.length; ii2++) byKey[items[ii2].key] = items[ii2].score;
    var stSorted = STRUCTURE_KEYS.map(function (k) { return byKey[k]; }).sort(function (a, b) { return b - a; });
    var structure = 0.65 * stSorted[0] + 0.35 * stSorted[1];
    var balance = (byKey.sym_lr + byKey.sym_tb + byKey.weight_lr + byKey.weight_tb) / 4;
    var hygiene = (byKey.horizon_tilt + byKey.vertical_persp + byKey.corner_distraction + byKey.edge_touch + byKey.headroom + byKey.floor_space) / 6;
    var space = (byKey.depth_layers + byKey.negative_space + byKey.negative_balance + byKey.subject_bg_sep + byKey.rhythm_pattern + byKey.lead_room) / 6;

    // crop suggestion: move the subject centroid to the nearest golden/thirds node
    var targets = [
      { x: 0.382, y: 0.382, n: '좌상단 황금비 교점' }, { x: 0.618, y: 0.382, n: '우상단 황금비 교점' },
      { x: 0.382, y: 0.618, n: '좌하단 황금비 교점' }, { x: 0.618, y: 0.618, n: '우하단 황금비 교점' },
      { x: 1 / 3, y: 1 / 3, n: '좌상단 삼분할 교점' }, { x: 2 / 3, y: 1 / 3, n: '우상단 삼분할 교점' },
      { x: 1 / 3, y: 2 / 3, n: '좌하단 삼분할 교점' }, { x: 2 / 3, y: 2 / 3, n: '우하단 삼분할 교점' },
      { x: 0.5, y: 0.5, n: '중앙' }
    ];
    var bestT = targets[0], bestDist = 1e9;
    for (var ti = 0; ti < targets.length; ti++) {
      var dd2 = Math.abs(targets[ti].x - cx) + Math.abs(targets[ti].y - cy);
      if (dd2 < bestDist) { bestDist = dd2; bestT = targets[ti]; }
    }
    var crop = { L: 0, R: 0, T: 0, B: 0, none: false, targetName: bestT.n, targetX: bestT.x, targetY: bestT.y, box: { x0: 0, y0: 0, x1: 1, y1: 1 }, rotation: 0, rotDir: '', text: '' };
    if (bestDist >= 0.03) {
      var MAXC = 0.32;
      if (cx < bestT.x) crop.R = Math.min(MAXC, 1 - cx / bestT.x);
      else crop.L = Math.min(MAXC, (cx - bestT.x) / (1 - bestT.x));
      if (cy < bestT.y) crop.B = Math.min(MAXC, 1 - cy / bestT.y);
      else crop.T = Math.min(MAXC, (cy - bestT.y) / (1 - bestT.y));
    } else crop.none = true;
    var hasTilt = cp0.hasLine && tilt0 >= 0.8;
    if (hasTilt) { crop.rotation = cp0.tiltSigned > 0 ? -tilt0 : tilt0; crop.rotDir = cp0.tiltSigned > 0 ? '시계 반대' : '시계'; }
    crop.Lp = Math.round(crop.L * 100); crop.Rp = Math.round(crop.R * 100); crop.Tp = Math.round(crop.T * 100); crop.Bp = Math.round(crop.B * 100);
    crop.box = { x0: crop.Lp / 100, y0: crop.Tp / 100, x1: 1 - crop.Rp / 100, y1: 1 - crop.Bp / 100 };
    var parts = [];
    if (crop.Lp > 0) parts.push('좌측 ' + crop.Lp + '%');
    if (crop.Rp > 0) parts.push('우측 ' + crop.Rp + '%');
    if (crop.Tp > 0) parts.push('상단 ' + crop.Tp + '%');
    if (crop.Bp > 0) parts.push('하단 ' + crop.Bp + '%');
    var sentence = '';
    if (!crop.none && parts.length) sentence += parts.join(' · ') + ' 크롭';
    if (hasTilt) sentence += (sentence ? ' + ' : '') + crop.rotDir + ' ' + rnd1(tilt0) + '° 회전';
    if (crop.none && !hasTilt) sentence = '현재 피사체가 ' + bestT.n + '에 이미 안착해 있어요 — 크롭 보정이 필요 없어요';
    else if (crop.none && hasTilt) sentence += (sentence ? '하면 ' : '') + '피사체는 ' + bestT.n + '에 안착';
    else sentence += '하면 피사체가 ' + bestT.n + '에 안착해요' + (hasTilt ? ' (회전으로 수평 보정)' : '');
    crop.text = sentence;

    // top 3 strengths / improvements (by score)
    var byScore = items.slice().sort(function (a, b) { return b.score - a.score; });
    var strengths = byScore.slice(0, 3);
    var improvements = byScore.slice().reverse().filter(function (it) { return it.score < 72; }).slice(0, 3);

    return {
      version: 5,
      items: items, byKey: byKey,
      structure: Math.round(structure), balance: Math.round(balance), hygiene: Math.round(hygiene), space: Math.round(space),
      subject: { cx: rnd2(cx), cy: rnd2(cy), x0: rnd2(bx0), y0: rnd2(by0), x1: rnd2(bx1), y1: rnd2(by1) },
      crop: crop, strengths: strengths, improvements: improvements,
      grid: { GW: GW, GH: GH, meanEdge: meanCellEdge }
    };
  }

  /* v5 style profile: silhouette / high-key / low-key / high-contrast / minimal / mono */
  function analyzeStyle(raw) {
    var ex = raw.exposure || {}, sc = raw.scene || {}, co = raw.color || {}, sh = raw.sharp || {};
    var c30 = raw.comp30 || null, byKey = (c30 && c30.byKey) || {};
    var meanY = ex.mean || sc.meanY || 0, stdY = ex.std || sc.stdY || 0, spread = ex.spread || 0;
    var darkFrac = sc.darkFrac != null ? sc.darkFrac : 0, brightFrac = sc.brightFrac != null ? sc.brightFrac : 0;
    var clipHi = ex.clipHi || 0, clipLo = ex.clipLo || 0;
    var bgLum = sc.outerLum != null ? sc.outerLum : meanY;
    var cLum = sc.centerLum != null ? sc.centerLum : meanY;
    var backlight = sc.backlight || 0;
    var focusOK = 0.55 + 0.45 * ramp(sh.edgeStrength != null ? sh.edgeStrength : 2, 1.5, 8);
    if (sh.shake > 0.55) focusOK *= 0.8;
    var otsuEta = (typeof ex.otsuEta === 'number') ? ex.otsuEta : 0;
    var dCluster = (typeof ex.darkClusterFrac === 'number') ? ex.darkClusterFrac : darkFrac;
    var bottomLum = (typeof sc.bottomLum === 'number') ? sc.bottomLum : 999;
    // silhouette: dark subject outline against a bright background (window/sunset style)
    var silA = ramp(backlight, 28, 95) * ramp(bgLum, 105, 185) * (1 - ramp(cLum, 60, 125)) * (0.55 + 0.45 * ramp(darkFrac, 0.04, 0.25)) * focusOK;
    // lower-frame / top-bright silhouette (sunset horizon silhouette): the dark foreground
    // must actually be near-black — a daytime city with a darker street stays below.
    var silB = 0;
    if (sc.topLum != null && sc.bottomLum != null) {
      silB = ramp(sc.topLum - sc.bottomLum, 32, 95) * ramp(sc.topLum, 100, 175) * (1 - ramp(sc.bottomLum, 55, 100)) * ramp(62 - sc.bottomLum, 0, 30) * (0.5 + 0.5 * ramp(darkFrac, 0.05, 0.28)) * (0.55 + 0.45 * ramp(dCluster, 0.1, 0.35)) * focusOK;
    }
    // dark foreground mass against bright sky/background with crisp separation
    var p95v = ex.p95 != null ? ex.p95 : 255;
    var silC = ramp(darkFrac, 0.06, 0.28) * ramp(stdY, 42, 78) * ramp(spread, 0.70, 0.94) * ramp(p95v, 120, 215) * focusOK;
    // v6: Otsu bimodality — a dark near-black foreground mass that separates cleanly from
    // a brighter backdrop (outer ellipse brighter than centre, or sky brighter than a
    // near-black bottom) is a deliberate silhouette even when the backlight alone is modest.
    var brightBehind = Math.max(
      ramp(backlight, 26, 70),
      ramp((sc.topLum || 0) - bottomLum, 55, 120) * ramp(95 - bottomLum, 0, 45)
    );
    // near-black foreground mass (darkFrac) + clean Otsu split + a real bright cluster (p95)
    var silD = ramp(otsuEta, 0.60, 0.74) * ramp(darkFrac, 0.10, 0.28) * ramp(1 - dCluster, 0.18, 0.36) * ramp(p95v, 140, 200) * focusOK * 0.92;
    var silhouette = clamp(Math.max(silA, silB, silC, silD, silD * ramp(brightBehind, 0.2, 0.7)), 0, 1);
    var highKey = clamp(ramp(meanY, 150, 205) * (1 - ramp(darkFrac, 0.03, 0.14)) * (1 - ramp(clipHi, 0.03, 0.14)) * (1 - ramp(stdY, 68, 95)), 0, 1);
    var lowKey = clamp(ramp(105 - meanY, 0, 55) * ramp(darkFrac, 0.32, 0.66) * (1 - ramp(brightFrac, 0.12, 0.32)) * (1 - ramp(clipLo, 0.35, 0.6)), 0, 1);
    var highContrast = clamp(Math.max(
      0.55 * ramp(stdY, 56, 86) + 0.45 * ramp(spread, 0.76, 0.96),
      0.70 * ramp(otsuEta, 0.66, 0.88) * ramp(stdY, 46, 78)
    ), 0, 1);
    if (co.oversatPct > 0.05) highContrast *= 0.8;
    var negSpace = byKey.negative_space != null ? ramp(byKey.negative_space, 55, 85) : 0;
    var minimal = clamp(negSpace * (1 - ramp(sh.edgeMean || 0, 9, 16)) * (0.5 + 0.5 * (1 - ramp(co.satMean || 0, 0.12, 0.4))), 0, 1);
    var monochrome = clamp(1 - ramp(co.satMean || 0, 0.028, 0.085), 0, 1);
    var dramatic = clamp(Math.max(highContrast * 0.9, silhouette, lowKey * 0.8, highKey * 0.55), 0, 1);
    var tags = [];
    if (silhouette >= 0.45) tags.push('실루엣');
    if (highContrast >= 0.55) tags.push('드라마틱 대비');
    if (highKey >= 0.5) tags.push('하이키');
    if (lowKey >= 0.5) tags.push('로우키');
    if (minimal >= 0.5) tags.push('미니멀');
    if (monochrome >= 0.6) tags.push('모노크롬');
    return {
      silhouette: Math.round(silhouette * 100) / 100, highKey: Math.round(highKey * 100) / 100,
      lowKey: Math.round(lowKey * 100) / 100, highContrast: Math.round(highContrast * 100) / 100,
      minimal: Math.round(minimal * 100) / 100, monochrome: Math.round(monochrome * 100) / 100,
      dramatic: Math.round(dramatic * 100) / 100, tags: tags
    };
  }

  /* Put style tags at the front of raw.subtags (max 5). */
  function applyStyleSubtags(raw) {
    if (!raw || !raw.style) return raw;
    var tags = raw.style.tags || [];
    if (!tags.length) return raw;
    var rest = Array.isArray(raw.subtags) ? raw.subtags.slice() : [];
    for (var i = tags.length - 1; i >= 0; i--) {
      var idx = rest.indexOf(tags[i]);
      if (idx !== -1) rest.splice(idx, 1);
      rest.unshift(tags[i]);
    }
    raw.subtags = rest.slice(0, 5);
    return raw;
  }

  /* ------------------------------------------------------------------ */
  /* v7 on-device expert vision pass: saliency · bokeh · rolloff · DR    */
  /* · 60-30-10 colour harmony · skin vector · Hough-lite tilt           */
  /* ------------------------------------------------------------------ */

  var _vBuf = { n: 0, gray: null, mag: null };
  function visionBuffers(n) {
    if (_vBuf.n !== n) {
      _vBuf.n = n;
      _vBuf.gray = new Float32Array(n);
      _vBuf.mag = new Float32Array(n);
    }
    return _vBuf;
  }

  var FAMILY_NAMES = ['빨강', '주황', '노랑', '초록', '청록', '파랑', '보라', '마젠타', '중성(무채색)'];
  var FAMILY_CENTERS = [0, 27, 54, 110, 178, 225, 272, 318, 0];

  /* ------------------------------------------------------------------ */
  /* v8 human visual perception helpers                                  */
  /* ------------------------------------------------------------------ */

  var LIN_LUT = null;
  function linLut() {
    if (!LIN_LUT) {
      LIN_LUT = new Float32Array(256);
      for (var i = 0; i < 256; i++) {
        var c = i / 255;
        LIN_LUT[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
      }
    }
    return LIN_LUT;
  }

  /* Colour families (60-30-10), skin chroma vector (Cb/Cr), neutral cast —
   * one stride-2 sweep, shared by the v7 colour metrics. */
  function passFamilies(data, w, h, A) {
    var fam = A.fam;
    for (var f0 = 0; f0 < 9; f0++) fam[f0] = 0;
    var skinC = 0, skinCbS = 0, skinCrS = 0, sampleN = 0;
    var nR = 0, nG = 0, nB = 0, nC = 0;
    for (var yy = 0; yy < h; yy += 2) {
      var crow = yy * w;
      for (var xx = 0; xx < w; xx += 2) {
        var p = (crow + xx) * 4;
        var r = data[p], g = data[p + 1], b = data[p + 2];
        var mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
        var mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
        var v = mx / 255;
        var s = mx > 0 ? (mx - mn) / mx : 0;
        sampleN++;
        if (s < 0.12 || v < 0.10) fam[8] += 1;
        else {
          var hue = hueOf(r, g, b, mx, mn);
          var fi;
          if (hue < 15 || hue >= 345) fi = 0;
          else if (hue < 40) fi = 1;
          else if (hue < 68) fi = 2;
          else if (hue < 160) fi = 3;
          else if (hue < 195) fi = 4;
          else if (hue < 255) fi = 5;
          else if (hue < 290) fi = 6;
          else fi = 7;
          fam[fi] += s * v + 0.12;
        }
        var yc = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (yc > 52 && s >= 0.12 && s <= 0.62 && v >= 0.2 && r > g && r > b) {
          var cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
          var cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
          if (cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173) { skinC++; skinCbS += cb; skinCrS += cr; }
        }
        if (s <= 0.16 && v >= 0.22 && v <= 0.97) { nR += r; nG += g; nB += b; nC++; }
      }
    }
    return { skinC: skinC, skinCbS: skinCbS, skinCrS: skinCrS, sampleN: sampleN, nR: nR, nG: nG, nB: nB, nC: nC };
  }

  var TILT_HB = 49; /* -12° .. +12° in 0.5° bins */
  function tiltPeak(arr, tot, magN) {
    var best = -1, bi = 0;
    for (var k = 1; k < TILT_HB - 1; k++) {
      var v3 = arr[k - 1] + arr[k] + arr[k + 1];
      if (v3 > best) { best = v3; bi = k; }
    }
    if (best <= 0 || tot <= 0) return { deg: 0, share: 0, conf: 0, energy: 0 };
    var wsum = 0, wv = 0;
    for (var j = Math.max(0, bi - 2); j <= Math.min(TILT_HB - 1, bi + 2); j++) { wsum += arr[j]; wv += arr[j] * (-12 + j * 0.5); }
    var deg = wsum > 0 ? wv / wsum : 0;
    var inPeak = 0;
    for (var j2 = Math.max(0, bi - 3); j2 <= Math.min(TILT_HB - 1, bi + 3); j2++) inPeak += arr[j2];
    var share = tot > 0 ? inPeak / tot : 0;
    var energy = tot / Math.max(1, magN);
    var conf = clamp(share * 1.55, 0, 1) * clamp(energy / 6, 0.1, 1);
    return { deg: Math.round(deg * 10) / 10, share: Math.round(share * 1000) / 1000, conf: Math.round(conf * 100) / 100, energy: Math.round(energy * 10) / 10 };
  }

  /* 24×24 saliency grid + Hough-lite near-axis edge-angle histogram,
   * reading the cached Sobel gradients (no second Sobel pass). */
  function visionGridPass(gray, mag, gxA, gyA, w, h, mean, cellX, cellY, sal) {
    var SG = 24;
    sal.fill(0);
    var RAD2DEG = 180 / Math.PI;
    var hAng = new Float64Array(TILT_HB), vAng = new Float64Array(TILT_HB);
    var hTot = 0, vTot = 0, magN = 0;
    for (var yy = 1; yy < h - 1; yy++) {
      var row = yy * w, srow = cellY[yy] * SG;
      for (var xx = 1; xx < w - 1; xx++) {
        var idx = row + xx;
        var c = gray[idx];
        var gx = gxA[idx], gy = gyA[idx];
        var m = mag[idx];
        magN++;
        sal[srow + cellX[xx]] += m + 0.30 * Math.abs(c - mean);
        if (m > 16) {
          var agx = gx < 0 ? -gx : gx, agy = gy < 0 ? -gy : gy;
          if (agy >= agx * 1.25 && agx <= agy * 0.2126) {
            var th = gy < 0 ? gx / (-gy) : -gx / gy;
            var th2 = th * th;
            var dh = (th - th * th2 / 3 + th * th2 * th2 / 5) * RAD2DEG;
            var bi = Math.round((dh + 12) * 2); if (bi < 0) bi = 0; if (bi >= TILT_HB) bi = TILT_HB - 1;
            hAng[bi] += m; hTot += m;
          } else if (agx >= agy * 1.25 && agy <= agx * 0.2126) {
            var tv = gy / gx;
            var tv2 = tv * tv;
            var dv = (tv - tv * tv2 / 3 + tv * tv2 * tv2 / 5) * RAD2DEG;
            var bj = Math.round((dv + 12) * 2); if (bj < 0) bj = 0; if (bj >= TILT_HB) bj = TILT_HB - 1;
            vAng[bj] += m; vTot += m;
          }
        }
      }
    }
    var hp = tiltPeak(hAng, hTot, magN), vp = tiltPeak(vAng, vTot, magN);
    var tiltAxis = 'none', tiltSigned2 = 0, tiltConf = 0, tiltShare = 0;
    if (hp.conf >= 0.12 && hp.conf >= vp.conf) { tiltAxis = 'h'; tiltSigned2 = hp.deg; tiltConf = hp.conf; tiltShare = hp.share; }
    else if (vp.conf >= 0.12) { tiltAxis = 'v'; tiltSigned2 = vp.deg; tiltConf = vp.conf; tiltShare = vp.share; }
    if (Math.abs(tiltSigned2) < 0.25) tiltSigned2 = 0;
    return { hp: hp, vp: vp, tiltAxis: tiltAxis, tiltSigned2: tiltSigned2, tiltConf: tiltConf, tiltShare: tiltShare };
  }

  /* Subject vs background luminance/detail + leading-line alignment toward the subject. */
  function visionSubjectStats(gray, mag, gxA, gyA, w, h, mask, bgMask, cellX, cellY, sCx, sCy) {
    var SG = 24;
    var diag = Math.sqrt(w * w + h * h);
    var Sx = sCx * w, Sy = sCy * h;
    var leadRad = 0.24 * diag;
    var subjMagS = 0, subjMagN = 0, bgMagS = 0, bgMagN = 0, bgMagSq = 0;
    var subjLumS = 0, subjLumN = 0, bgLumS = 0, bgLumN = 0;
    var leadW = 0, leadTot = 0;
    for (var yy = 1; yy < h - 1; yy += 2) {
      var rw = yy * w, sry = cellY[yy] * SG;
      var dyS = Sy - yy;
      for (var xx = 1; xx < w - 1; xx += 2) {
        var ci = sry + cellX[xx];
        var idx = rw + xx;
        var mq = mag[idx];
        if (mask[ci]) { subjMagS += mq; subjMagN++; subjLumS += gray[idx]; subjLumN++; }
        else if (bgMask[ci]) { bgMagS += mq; bgMagN++; bgMagSq += mq * mq; bgLumS += gray[idx]; bgLumN++; }
        if (mq > 22) {
          var gx = gxA[idx], gy = gyA[idx];
          var dist = Math.abs((Sx - xx) * gx + dyS * gy) / mq;
          leadTot += mq;
          if (dist < leadRad) { var cl = 1 - dist / leadRad; leadW += mq * cl * cl; }
        }
      }
    }
    var subjMag = subjMagN ? subjMagS / subjMagN : 0;
    var bgMag = bgMagN ? bgMagS / bgMagN : 0;
    var bgClutter = bgMagN ? Math.sqrt(Math.max(0, bgMagSq / bgMagN - bgMag * bgMag)) : 0;
    return {
      subjMag: subjMag, bgMag: bgMag, bgClutter: bgClutter,
      subjLum: subjLumN ? subjLumS / subjLumN : 0, bgLum: bgLumN ? bgLumS / bgLumN : 0,
      leadShare: leadTot > 0 ? leadW / leadTot : 0
    };
  }

  /* Negative space / edge-clipping + gaze weighting (human perception v8). */
  var SPACE_IDEAL = {
    portrait: [0.42, 0.68], landscape: [0.46, 0.78], night: [0.55, 0.82], astro: [0.45, 0.80],
    arch: [0.42, 0.72], food: [0.45, 0.75], macro: [0.42, 0.75], street: [0.42, 0.75]
  };
  function computeSpaceGaze(mask, bgMask, sal, SG, sCx, sCy, genre, subjLum, bgLum, sepRatio, bgClutter, anchorFit, leadShare, style) {
    var salMean = 0;
    for (var k = 0; k < SG * SG; k++) salMean += sal[k];
    salMean /= (SG * SG);
    var subjCells = 0, borderSubj = 0, headCut = 0, sideCut = 0, botCut = 0, quietCells = 0;
    for (var gy = 0; gy < SG; gy++) {
      for (var gx = 0; gx < SG; gx++) {
        var cid = gy * SG + gx;
        if (mask[cid]) {
          subjCells++;
          if (gx === 0 || gx === SG - 1 || gy === 0 || gy === SG - 1) {
            borderSubj++;
            if (gy === 0) headCut = 1;
            if (gx === 0 || gx === SG - 1) sideCut = 1;
            if (gy === SG - 1) botCut = 1;
          }
        } else if (sal[cid] < salMean * 0.62) quietCells++;
      }
    }
    var edgeClip = subjCells ? borderSubj / subjCells : 0;
    var negSpace = quietCells / (SG * SG);
    var ideal = (style && (style.minimal || 0) >= 0.5) ? [0.66, 0.86] : (SPACE_IDEAL[genre] || SPACE_IDEAL.street);
    var spaceFit = 100;
    if (negSpace < ideal[0]) spaceFit = 100 - (ideal[0] - negSpace) * 130;
    else if (negSpace > ideal[1]) spaceFit = 100 - (negSpace - ideal[1]) * 110;
    spaceFit = clamp(spaceFit, 35, 100);
    var edgePen = Math.max(0, edgeClip - 0.05) * 220;
    if (sideCut) edgePen += 4;
    if (headCut && genre !== 'astro' && genre !== 'landscape') edgePen += 8; else if (headCut) edgePen += 2;
    if (botCut && genre !== 'landscape' && genre !== 'night') edgePen += 4;
    if (sCx < 0.04 || sCx > 0.96 || sCy < 0.04 || sCy > 0.96) edgePen += 6;
    var spaceScore = clamp(spaceFit - edgePen, 0, 100);

    var lumDiff = Math.abs(subjLum - bgLum);
    var contrastN = ramp(lumDiff, 8, 55);
    var sepN = ramp(sepRatio, 1.15, 3.0);
    var leadN = ramp(leadShare, 0.05, 0.38);
    var clutterN = 1 - ramp(bgClutter, 4, 14);
    var gazeScore = clamp(100 * (0.30 * contrastN + 0.25 * sepN + 0.20 * leadN + 0.15 * anchorFit + 0.10 * clutterN), 0, 100);
    return {
      negSpace: Math.round(negSpace * 1000) / 1000, edgeClip: Math.round(edgeClip * 1000) / 1000,
      subjCells: subjCells, borderSubj: borderSubj, headCut: headCut, sideCut: sideCut, botCut: botCut,
      spaceFit: Math.round(spaceFit), spaceScore: Math.round(spaceScore),
      subjectContrast: Math.round(lumDiff * 10) / 10, sepRatio: Math.round(sepRatio * 100) / 100,
      bgClutter: Math.round(bgClutter * 10) / 10, leadingShare: Math.round(leadShare * 1000) / 1000,
      anchorFit: Math.round(anchorFit * 100) / 100, gazeScore: Math.round(gazeScore)
    };
  }

  /* v8: OKLab perceptual contrast · shadow/highlight detail · artificial HDR &
   * over-saturation · time-of-day white-balance harmony · skin memory colour. */
  function analyzeHuman(data, w, h, raw) {
    var lin = linLut();
    var histL = new Uint32Array(101);
    var cnt = 0, sumL = 0, sumC = 0, sumC2 = 0, highC = 0, veryHighC = 0;
    var skinN = 0, skinDc = 0, skinDh = 0;
    var dESum = 0, dEN = 0;
    var prevL = -1, prevA = 0, prevB = 0;
    var step = 3;
    for (var y = 0; y < h; y += step) {
      var row = y * w * 4;
      prevL = -1;
      for (var x = 0; x < w; x += step) {
        var p = row + x * 4;
        var r = lin[data[p]], g = lin[data[p + 1]], b = lin[data[p + 2]];
        var ll = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
        var mm = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
        var ss = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;
        var l_ = Math.cbrt(ll), m_ = Math.cbrt(mm), s_ = Math.cbrt(ss);
        var L = 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_;
        var aa = 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_;
        var bb = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_;
        var C = Math.sqrt(aa * aa + bb * bb);
        var Li = L * 100;
        var idx = Li < 0 ? 0 : (Li > 100 ? 100 : Li | 0);
        histL[idx]++; cnt++; sumL += Li; sumC += C; sumC2 += C * C;
        if (C > 0.13) highC++;
        if (C > 0.18) veryHighC++;
        if (prevL >= 0) {
          var dL = (Li - prevL) * 0.01, da = aa - prevA, db = bb - prevB;
          dESum += Math.sqrt(dL * dL + da * da + db * db); dEN++;
        }
        if (C > 0.020 && C < 0.18 && aa > -0.03 && bb > 0.005 && Li > 25 && Li < 90) {
          var hue = Math.atan2(bb, aa) * 57.29577951308232;
          if (hue >= 15 && hue <= 130) { skinN++; skinDc += Math.abs(C - 0.085); skinDh += Math.abs(hue - 52); }
        }
        prevL = Li; prevA = aa; prevB = bb;
      }
    }
    function pHist(q) {
      var target = cnt * q, acc = 0;
      for (var k = 0; k < 101; k++) { acc += histL[k]; if (acc >= target) return k; }
      return 100;
    }
    var p05 = pHist(0.05), p95 = pHist(0.95);
    var spreadL = p95 - p05;
    var meanL = cnt ? sumL / cnt : 0;
    var meanC = cnt ? sumC / cnt : 0;
    var overSatFrac = cnt ? highC / cnt : 0;
    var veryHighFrac = cnt ? veryHighC / cnt : 0;
    var okContrast = dEN ? dESum / dEN : 0;
    var shN = 0, hiN = 0;
    for (var k0 = 0; k0 < 5; k0++) shN += histL[k0];
    for (var k1 = 98; k1 <= 100; k1++) hiN += histL[k1];
    var shadowCrush = cnt ? shN / cnt : 0;
    var hiClipPr = cnt ? hiN / cnt : 0;

    var genre = (raw.sceneAuto && raw.sceneAuto.genre) || 'street';
    var st = raw.style || {};
    var lowKey = genre === 'night' || genre === 'astro' || (st.lowKey || 0) >= 0.45 || (st.silhouette || 0) >= 0.45;
    var highKey = (st.highKey || 0) >= 0.45 || (st.silhouette || 0) >= 0.45 || (st.highContrast || 0) >= 0.6;
    var shadowCrushN = lowKey ? clamp(Math.max(0, shadowCrush - 0.30) / 0.5, 0, 1) : clamp(shadowCrush / 0.20, 0, 1);
    var hiClipN = highKey ? clamp(Math.max(0, hiClipPr - 0.20) / 0.5, 0, 1) : clamp(hiClipPr / 0.12, 0, 1);
    var spreadN = lowKey ? ramp(spreadL, 16, 60) : (highKey ? ramp(spreadL, 22, 68) : ramp(spreadL, 28, 76));
    var satRich = (raw.color && raw.color.satRich) || 0;
    var micro = (raw.sharp && raw.sharp.microContrast) || 0;
    var exMean = (raw.exposure && raw.exposure.mean) || 0;
    var meanC0 = cnt ? sumC / cnt : 0;
    var hdrRaw = clamp(0.46 * Math.min(1, Math.max(0, overSatFrac - 0.04) * 5) + 0.18 * ramp(meanC0, 0.085, 0.14) + 0.16 * ramp(satRich, 0.60, 0.90) + 0.14 * ramp(micro, 2.6, 5.5) * ramp(exMean, 70, 125) + 0.06 * Math.min(1, veryHighFrac * 10), 0, 1);
    var hdrArtif = hdrRaw;
    var percepScore = clamp(100 * (0.34 * spreadN + 0.16 * (1 - shadowCrushN) + 0.14 * (1 - hiClipN) + 0.36 * (1 - hdrArtif)), 0, 100);

    /* --- time-of-day band + white-balance harmony --- */
    var timeBand = 'unknown', timeSrc = 'none', hour = -1;
    var exif = (raw.exif && raw.exif.found) ? raw.exif : null;
    if (exif && exif.dateTimeOriginal) {
      var mdt = /(\d{4})[:\-](\d{2})[:\-](\d{2})[ T](\d{2}):/.exec(exif.dateTimeOriginal);
      if (mdt) { hour = parseInt(mdt[4], 10); timeSrc = 'exif'; }
    }
    if (hour >= 0) {
      if (hour >= 21 || hour < 5) timeBand = 'night';
      else if (hour >= 5 && hour < 7) timeBand = 'blue';
      else if (hour >= 7 && hour < 9) timeBand = 'golden';
      else if (hour >= 9 && hour < 16) timeBand = 'day';
      else if (hour >= 16 && hour < 19) timeBand = 'golden';
      else timeBand = 'blue';
    } else {
      var scn = raw.scene || {};
      if (genre === 'night' || genre === 'astro') { timeBand = 'night'; timeSrc = 'scene'; }
      else if ((scn.warmMidRatio || 0) > 0.26 && exMean >= 55 && exMean <= 175) { timeBand = 'golden'; timeSrc = 'scene'; }
    }
    var rbDev = (raw.wb && raw.wb.rbDev) || 0;
    var wbHarmony = 80, expWarm = 0;
    if (timeBand === 'golden') { expWarm = 0.07; wbHarmony = clamp(100 * (1 - clamp((Math.abs(rbDev - 0.07) - 0.03) / 0.13, 0, 1)), 0, 100); }
    else if (timeBand === 'blue') { expWarm = -0.055; wbHarmony = clamp(100 * (1 - clamp((Math.abs(rbDev + 0.055) - 0.03) / 0.12, 0, 1)), 0, 100); }
    else if (timeBand === 'day') { expWarm = 0; wbHarmony = clamp(100 * (1 - clamp((Math.abs(rbDev) - 0.025) / 0.09, 0, 1)), 0, 100); }
    else if (timeBand === 'night') { expWarm = 0.02; wbHarmony = clamp(100 * (1 - clamp((Math.abs(rbDev - 0.02) - 0.04) / 0.14, 0, 1)), 0, 100); }
    if (timeSrc === 'scene' && timeBand !== 'unknown') wbHarmony = clamp(65 + 0.35 * wbHarmony, 0, 100);

    var skinMemory = 0, skinHueOK = 52, skinChromaOK = 0.085;
    if (skinN >= 40) {
      skinHueOK = 52; skinChromaOK = 0.085;
      var dH = skinDh / skinN, dC = skinDc / skinN;
      skinMemory = clamp(100 - dH * 1.4 - dC * 500, 0, 100);
    }
    var moodScore = skinN >= 40 ? clamp(0.55 * wbHarmony + 0.45 * skinMemory, 0, 100) : wbHarmony;
    return {
      v: 1,
      percep: {
        meanL: Math.round(meanL * 10) / 10, spreadL: spreadL, p05: p05, p95: p95,
        okContrast: Math.round(okContrast * 1000) / 1000, meanChroma: Math.round(meanC * 1000) / 1000,
        overSat: Math.round(overSatFrac * 1000) / 1000, veryHighChroma: Math.round(veryHighFrac * 1000) / 1000,
        shadowCrush: Math.round(shadowCrush * 1000) / 1000, hiClip: Math.round(hiClipPr * 1000) / 1000,
        hdrArtif: Math.round(hdrArtif * 100) / 100, hdrRaw: Math.round(hdrRaw * 100) / 100,
        overSatEff: Math.round(overSatFrac * 1000) / 1000, prot: 0, percepScore: Math.round(percepScore)
      },
      colorMood: {
        timeBand: timeBand, timeSrc: timeSrc, hour: hour, expectWarm: expWarm,
        wbHarmony: Math.round(wbHarmony), skinMemory: Math.round(skinMemory), skinSamples: skinN,
        skinHueOK: skinHueOK, skinChromaOK: skinChromaOK, moodScore: Math.round(moodScore)
      }
    };
  }

  function analyzeVision(data, width, height, raw) {
    var w = width | 0, h = height | 0, n = w * h;
    if (n <= 0 || !data || data.length < n * 4) return null;
    var A = getArena(n, w, h);
    var reuse = (_pass.data === data && _pass.w === w && _pass.h === h);
    var gray = A.gray, mag = A.mag, gxA = A.gx, gyA = A.gy, hist = A.hist;
    var mean;
    if (reuse) {
      mean = _pass.mean;
    } else {
      var sumY = 0;
      hist.fill(0);
      for (var i0 = 0, p0 = 0; i0 < n; i0++, p0 += 4) {
        var yv0 = 0.2126 * data[p0] + 0.7152 * data[p0 + 1] + 0.0722 * data[p0 + 2];
        gray[i0] = yv0; sumY += yv0;
        var yi0 = yv0 < 0 ? 0 : (yv0 > 255 ? 255 : yv0 | 0);
        hist[yi0]++;
      }
      mean = sumY / n;
      _sobelEdgeMean = sobelOnly(gray, w, h, A);
    }
    function pctAt(q) { return histPct(hist, n, q); }
    var p01 = pctAt(0.01), p05 = pctAt(0.05), p99 = pctAt(0.99), p995 = pctAt(0.995);

    /* ---- highlight / shadow rolloff & clipping area ---- */
    var hiClipN = 0, loClipN = 0;
    for (var hb = 253; hb < 256; hb++) hiClipN += hist[hb];
    for (var lb = 0; lb <= 2; lb++) loClipN += hist[lb];
    var clipHiArea = hiClipN / n, clipLoArea = loClipN / n;
    var hiSoftN = 0, loSoftN = 0;
    for (var h2 = 232; h2 <= 252; h2++) hiSoftN += hist[h2];
    for (var l2 = 3; l2 <= 22; l2++) loSoftN += hist[l2];
    var hiShoulder = (hiSoftN + hiClipN) > n * 0.002 ? hiSoftN / (hiSoftN + hiClipN * 1.2 + 1) : 0.82;
    var loShoulder = (loSoftN + loClipN) > n * 0.002 ? loSoftN / (loSoftN + loClipN * 0.9 + 1) : 0.82;
    var nearWhite = 0; for (var w2 = 250; w2 <= 254; w2++) nearWhite += hist[w2];
    var harshHi = hist[255] / (hist[255] + nearWhite * 0.7 + 1);
    var nearBlack = 0; for (var b2 = 1; b2 <= 5; b2++) nearBlack += hist[b2];
    var harshLo = hist[0] / (hist[0] + nearBlack * 0.7 + 1);
    var rollHi = clamp(hiShoulder * (1 - 0.40 * harshHi), 0, 1);
    var rollLo = clamp(loShoulder * (1 - 0.40 * harshLo), 0, 1);
    var drStops = Math.log2((p995 + 8) / (p01 + 8));

    /* ---- 24×24 saliency grid + Hough-lite angle histogram (cached gradients) ---- */
    var SG = 24;
    var sal = A.sal24;
    var cellX = new Int32Array(w), cellY = new Int32Array(h);
    for (var cx0 = 0; cx0 < w; cx0++) cellX[cx0] = Math.min(SG - 1, Math.floor(cx0 / w * SG));
    for (var cy0 = 0; cy0 < h; cy0++) cellY[cy0] = Math.min(SG - 1, Math.floor(cy0 / h * SG));
    var GPR = visionGridPass(gray, mag, gxA, gyA, w, h, mean, cellX, cellY, sal);
    var hp = GPR.hp, vp = GPR.vp;
    var tiltAxis = GPR.tiltAxis, tiltSigned2 = GPR.tiltSigned2, tiltConf = GPR.tiltConf, tiltShare = GPR.tiltShare;
    var edgeMean = reuse ? _pass.edgeMean : (_sobelEdgeMean || 0);

    /* ---- saliency → subject mask, background separation & bokeh quality ---- */
    var salMean = 0, salPeak = 0, peakIdx = 0, salTot = 0;
    for (var sk = 0; sk < SG * SG; sk++) { salMean += sal[sk]; salTot += sal[sk]; if (sal[sk] > salPeak) { salPeak = sal[sk]; peakIdx = sk; } }
    salMean /= (SG * SG);
    var salSq = 0;
    for (var sk2 = 0; sk2 < SG * SG; sk2++) { var dQ = sal[sk2] - salMean; salSq += dQ * dQ; }
    var salStd = Math.sqrt(salSq / (SG * SG));
    var salSorted = Array.prototype.slice.call(sal).sort(function (a, b) { return b - a; });
    var topN = Math.max(1, Math.round(SG * SG * 0.10));
    var topSum = 0; for (var tk = 0; tk < topN; tk++) topSum += salSorted[tk];
    var salConc = salTot > 1e-6 ? topSum / salTot : 0.10;
    var salStrength = salMean > 1e-6 ? salPeak / salMean : 1;
    var mask = new Uint8Array(SG * SG);
    var thrS = salMean + 0.55 * salStd;
    var subjCells = 0, sCxW = 0, sCyW = 0, sW = 0;
    for (var mk = 0; mk < SG * SG; mk++) {
      if (sal[mk] >= thrS && sal[mk] > salMean * 1.05) {
        mask[mk] = 1; subjCells++; sW += sal[mk];
        sCxW += ((mk % SG) + 0.5) * sal[mk]; sCyW += (Math.floor(mk / SG) + 0.5) * sal[mk];
      }
    }
    var sCx = sW > 0 ? (sCxW / sW) / SG : ((peakIdx % SG) + 0.5) / SG;
    var sCy = sW > 0 ? (sCyW / sW) / SG : (Math.floor(peakIdx / SG) + 0.5) / SG;
    var bgMask = new Uint8Array(SG * SG);
    for (var by0 = 0; by0 < SG; by0++) {
      for (var bx0 = 0; bx0 < SG; bx0++) {
        var cid = by0 * SG + bx0;
        if (mask[cid]) continue;
        var touch = false;
        for (var ny0 = -1; ny0 <= 1 && !touch; ny0++) for (var nx0 = -1; nx0 <= 1; nx0++) {
          var qy = by0 + ny0, qx = bx0 + nx0;
          if (qy < 0 || qy >= SG || qx < 0 || qx >= SG) continue;
          if (mask[qy * SG + qx]) { touch = true; break; }
        }
        if (!touch) bgMask[cid] = 1;
      }
    }
    var SB = visionSubjectStats(gray, mag, gxA, gyA, w, h, mask, bgMask, cellX, cellY, sCx, sCy);
    var subjMag = SB.subjMag, bgMag = SB.bgMag, bgClutter = SB.bgClutter;
    var sepRatio = (subjMag + 0.5) / (bgMag + 0.5);
    var subjectSharpN = ramp(subjMag, 9, 44);
    var bgSmoothN = 1 - ramp(bgMag, 5, 26);
    var bokehQ = clamp(0.32 * subjectSharpN + 0.38 * bgSmoothN + 0.30 * ramp(sepRatio, 1.15, 3.2), 0, 1);
    var anchors = [[1 / 3, 1 / 3], [2 / 3, 1 / 3], [1 / 3, 2 / 3], [2 / 3, 2 / 3], [0.5, 0.5]];
    var bestDist = 9, anchorWhere = 'center';
    var diag = Math.sqrt(w * w + h * h);
    for (var ai = 0; ai < anchors.length; ai++) {
      var adx = (sCx - anchors[ai][0]) * w, ady = (sCy - anchors[ai][1]) * h;
      var dist = Math.sqrt(adx * adx + ady * ady) / diag;
      if (dist < bestDist) { bestDist = dist; anchorWhere = ai < 4 ? 'thirds' : 'center'; }
    }
    var anchorFit = clamp(1 - bestDist / 0.24, 0, 1);
    var subjShare = subjCells / (SG * SG);
    var salScore = clamp(100 * (0.42 * ramp(salConc, 0.10, 0.36) + 0.28 * anchorFit + 0.18 * ramp(salStrength, 1.5, 4.5) + 0.12 * ramp(subjShare, 0.04, 0.30)), 0, 100);

    /* ---- colour families (60-30-10), skin chroma vector, cast ---- */
    var FAM = passFamilies(data, w, h, A);
    var fam = A.fam;
    var skinC = FAM.skinC, skinCbS = FAM.skinCbS, skinCrS = FAM.skinCrS, sampleN = FAM.sampleN;
    var nR = FAM.nR, nG = FAM.nG, nB = FAM.nB, nC = FAM.nC;
    var famTot = 0; for (var fk = 0; fk < 9; fk++) famTot += fam[fk];
    var shares = [];
    for (var fk2 = 0; fk2 < 9; fk2++) shares.push({ i: fk2, s: famTot > 0 ? fam[fk2] / famTot : 0 });
    shares.sort(function (a, b) { return b.s - a.s; });
    var s1 = shares[0].s, s2 = shares[1].s, s3 = Math.max(0, 1 - s1 - s2);
    var rule6030 = clamp(100 - (Math.abs(s1 - 0.60) * 110 + Math.abs(s2 - 0.30) * 85 + Math.abs(s3 - 0.10) * 55), 0, 100);
    var chrom = shares.filter(function (x) { return x.i !== 8; });
    var harmonyType = '단색·모노', typeScore = 78;
    if (chrom.length >= 2 && chrom[0].s >= 0.10 && chrom[1].s >= 0.06) {
      var hA = FAMILY_CENTERS[chrom[0].i], hB = FAMILY_CENTERS[chrom[1].i];
      var hd = Math.abs(hA - hB); if (hd > 180) hd = 360 - hd;
      if (hd <= 35) { harmonyType = '유사색 조화'; typeScore = 92; }
      else if (hd >= 145 && hd <= 215) { harmonyType = '보색 대비'; typeScore = 95; }
      else if ((hd >= 95 && hd < 145) || (hd > 215 && hd <= 265)) { harmonyType = '삼각 조화'; typeScore = 88; }
      else { harmonyType = '혼합 배색'; typeScore = 72; }
    } else if (shares[0].i === 8 && s1 >= 0.6) { harmonyType = '모노크롬'; typeScore = 86; }
    var harmony2 = clamp(0.60 * rule6030 + 0.40 * typeScore, 0, 100);
    var harmonyTypeScore = typeScore;
    var skinVecScore = 0, skinCb = 0, skinCr = 0, skinRatio2 = skinC / Math.max(1, sampleN);
    if (skinC > 30) {
      skinCb = Math.round(skinCbS / skinC * 10) / 10; skinCr = Math.round(skinCrS / skinC * 10) / 10;
      var sdx = (skinCb - 108) / 15, sdy = (skinCr - 150) / 13;
      skinVecScore = clamp(100 - Math.sqrt(sdx * sdx + sdy * sdy) * 40, 0, 100);
    }
    var castRb2 = 0, castTint2 = 0, castMag = 0, castType = '중립', castScore = 84;
    if (nC > Math.max(40, sampleN * 0.012)) {
      var rM2 = nR / nC, gM2 = nG / nC, bM2 = nB / nC;
      castRb2 = (rM2 - bM2) / (rM2 + bM2 + 1e-6);
      castTint2 = (gM2 - (rM2 + bM2) / 2) / (gM2 + (rM2 + bM2) / 2 + 1e-6);
      castMag = Math.sqrt(castRb2 * castRb2 + castTint2 * castTint2);
      if (Math.abs(castRb2) <= 0.05 && Math.abs(castTint2) <= 0.03) castType = '중립';
      else if (Math.abs(castRb2) * 1.2 >= Math.abs(castTint2)) castType = castRb2 > 0 ? '따뜻함(웜)' : '차가움(쿨)';
      else castType = castTint2 > 0 ? '녹색 틴트' : '마젠타 틴트';
      castScore = clamp(100 - (Math.max(0, Math.abs(castRb2) - 0.055) * 480 + Math.max(0, Math.abs(castTint2) - 0.030) * 560), 0, 100);
    }

    /* ---- v8 human perception: negative space / edge-clip / gaze + OKLab ---- */
    var genre0 = (raw && raw.sceneAuto && raw.sceneAuto.genre) || 'street';
    var sg = computeSpaceGaze(mask, bgMask, sal, SG, sCx, sCy, genre0, SB.subjLum, SB.bgLum, sepRatio, bgClutter, anchorFit, SB.leadShare, raw && raw.style);
    var hum = analyzeHuman(data, w, h, raw || {});
    var human = {
      v: 1,
      space: sg, gaze: sg, percep: hum.percep, colorMood: hum.colorMood,
      spaceScore: sg.spaceScore, gazeScore: sg.gazeScore,
      percepScore: hum.percep.percepScore, wbHarmony: hum.colorMood.wbHarmony,
      skinMemory: hum.colorMood.skinMemory, moodScore: hum.colorMood.moodScore
    };

    return {
      v: 8,
      tonal: {
        clipHiArea: Math.round(clipHiArea * 1e4) / 1e4, clipLoArea: Math.round(clipLoArea * 1e4) / 1e4,
        hiShoulder: Math.round(hiShoulder * 1000) / 1000, loShoulder: Math.round(loShoulder * 1000) / 1000,
        rollHi: Math.round(rollHi * 1000) / 1000, rollLo: Math.round(rollLo * 1000) / 1000,
        harshHi: Math.round(harshHi * 1000) / 1000, harshLo: Math.round(harshLo * 1000) / 1000,
        drStops: Math.round(drStops * 100) / 100, p01: p01, p99: p99, p995: p995
      },
      saliency: {
        cx: Math.round(sCx * 100) / 100, cy: Math.round(sCy * 100) / 100,
        conc: Math.round(salConc * 1000) / 1000, strength: Math.round(salStrength * 100) / 100,
        subjectShare: Math.round(subjShare * 1000) / 1000, anchorFit: Math.round(anchorFit * 100) / 100,
        anchorWhere: anchorWhere, subjectSharp: Math.round(subjMag * 10) / 10, bgMag: Math.round(bgMag * 10) / 10,
        bgClutter: Math.round(bgClutter * 10) / 10, sepRatio: Math.round(sepRatio * 100) / 100,
        bokehQ: Math.round(bokehQ * 100) / 100, salScore: Math.round(salScore),
        subjLum: Math.round(SB.subjLum * 10) / 10, bgLum: Math.round(SB.bgLum * 10) / 10
      },
      color: {
        rule6030: Math.round(rule6030), harmonyType: harmonyType, harmonyScore: Math.round(harmony2), harmonyTypeScore: typeScore,
        topShares: [Math.round(s1 * 100), Math.round(s2 * 100), Math.round(s3 * 100)],
        topNames: [FAMILY_NAMES[shares[0].i], FAMILY_NAMES[shares[1].i], FAMILY_NAMES[shares[2].i]],
        skinCb: skinCb, skinCr: skinCr, skinVecScore: Math.round(skinVecScore), skinRatio2: Math.round(skinRatio2 * 1000) / 1000,
        castRb: Math.round(castRb2 * 1000) / 1000, castTint: Math.round(castTint2 * 1000) / 1000,
        castMag: Math.round(castMag * 1000) / 1000, castType: castType, castScore: Math.round(castScore)
      },
      tilt: {
        axis: tiltAxis, deg: Math.abs(tiltSigned2), signed: tiltSigned2, conf: tiltConf, share: tiltShare,
        hDeg: hp.deg, hShare: hp.share, hConf: hp.conf, vDeg: vp.deg, vShare: vp.share, vConf: vp.conf
      },
      human: human,
      edgeMean: Math.round(edgeMean * 10) / 10
    };
  }

  /* ------------------------------------------------------------------ */
  /* Pixel analysis                                                      */
  /* ------------------------------------------------------------------ */

  /* v6 speed: the v6 additions live in small helper functions so analyzePixels stays under
   * V8's bytecode-size limit for TurboFan/Maglev optimization (it bailed out when inlined). */
  function computeOtsu(hist, n, sumY2, mean) {
    var totalVar = Math.max(1e-6, sumY2 / n - mean * mean);
    var sumAll = 0;
    for (var ok0 = 0; ok0 < 256; ok0++) sumAll += ok0 * hist[ok0];
    var wB = 0, sumB = 0, bestBetween = -1, otsuT = 128;
    for (var ok = 0; ok < 255; ok++) {
      wB += hist[ok];
      if (!wB) continue;
      var wF = n - wB;
      if (!wF) break;
      sumB += ok * hist[ok];
      var mB = sumB / wB, mF = (sumAll - sumB) / wF;
      var between = (wB / n) * (wF / n) * (mB - mF) * (mB - mF);
      if (between > bestBetween) { bestBetween = between; otsuT = ok; }
    }
    var dAcc = 0;
    for (var dk = 0; dk <= otsuT; dk++) dAcc += hist[dk];
    return { t: otsuT, eta: clamp(bestBetween / totalVar, 0, 1), darkClusterFrac: dAcc / n };
  }

  function finalizeNoise(lap, w, h, n, flatDiffSq, flatDiffN) {
    // robust noise estimate: p10(|Laplacian|) over interior pixels, stride 2 (0.562·σ for Gaussian noise)
    var lapHistAll = new Uint32Array(256), lapAllN = 0;
    for (var ly = 1; ly < h - 1; ly += 2) {
      var lrow = ly * w;
      for (var lx = 1; lx < w - 1; lx += 2) {
        var lav = (Math.abs(lap[lrow + lx]) + 0.5) | 0;
        if (lav > 255) lav = 255;
        lapHistAll[lav]++; lapAllN++;
      }
    }
    var noiseSigmaLap = 0;
    if (lapAllN > 100) {
      var wantL = lapAllN * 0.10, accL = 0, lapQ = 0;
      for (var lh = 0; lh < 256; lh++) { accL += lapHistAll[lh]; if (accL >= wantL) { lapQ = lh; break; } }
      noiseSigmaLap = lapQ / 0.562;
    }
    var diffValid = flatDiffN > Math.max(60, n * 0.015);
    var noiseSigmaDiff = diffValid ? Math.sqrt(flatDiffSq / (2 * flatDiffN)) : -1;
    var noiseSigma = noiseSigmaLap > 0.05 ? noiseSigmaLap : (diffValid ? noiseSigmaDiff : 1.5);
    if (diffValid && noiseSigmaLap > 0.05) noiseSigma = Math.min(noiseSigmaDiff, noiseSigmaLap * 1.25);
    noiseSigma = clamp(noiseSigma, 0.2, 40);
    return { sigma: noiseSigma, lapSigma: noiseSigmaLap, diffSigma: noiseSigmaDiff };
  }

  function orientPeakShare(hist90, tot) {
    if (tot <= 1e-6) return 0;
    var best = 0;
    for (var cob = 0; cob < 90; cob++) {
      var cov = hist90[cob] + hist90[(cob + 89) % 90] + hist90[(cob + 1) % 90];
      if (cov > best) best = cov;
    }
    return best / tot;
  }

  function buildSaliency(mag, gray, mean, w, h, n) {
    var SG = 16;
    var salGrid = new Float32Array(SG * SG), salTot = 0;
    var salCellX = new Int32Array(w), salCellY = new Int32Array(h);
    for (var sx = 0; sx < w; sx++) salCellX[sx] = Math.min(SG - 1, Math.floor(sx / w * SG));
    for (var sy = 0; sy < h; sy++) salCellY[sy] = Math.min(SG - 1, Math.floor(sy / h * SG));
    for (var sly = 0; sly < h; sly += 2) {
      var sRowOff = salCellY[sly] * SG;
      var sBase = sly * w;
      for (var slx = 0; slx < w; slx += 2) {
        var si2 = sBase + slx;
        var sv = mag[si2] + 0.30 * Math.abs(gray[si2] - mean);
        salGrid[sRowOff + salCellX[slx]] += sv; salTot += sv;
      }
    }
    var salPeak = -1, salPeakI = 0, salVals = [];
    for (var sci = 0; sci < SG * SG; sci++) {
      salVals.push(salGrid[sci]);
      if (salGrid[sci] > salPeak) { salPeak = salGrid[sci]; salPeakI = sci; }
    }
    salVals.sort(function (a, b) { return b - a; });
    var salTop9 = 0;
    for (var s9 = 0; s9 < 9 && s9 < salVals.length; s9++) salTop9 += salVals[s9];
    var salMeanCell = salTot / (SG * SG) / n;
    return {
      x: ((salPeakI % SG) + 0.5) / SG,
      y: (Math.floor(salPeakI / SG) + 0.5) / SG,
      strength: salMeanCell > 1e-6 ? (salPeak / n) / salMeanCell : 1,
      conc: salTot > 1e-6 ? salTop9 / salTot : 0.33
    };
  }

  function computeFaceScore(gray, bbox, skinCnt, skinLum, w, h, n, skinRatio, skinAspect, skinClusterShare, skinHue, skinSat) {
    var skinFit0 = 0.55 * bell(skinHue, 23, 18) + 0.45 * bell(skinSat, 0.34, 0.18);
    var faceFeature = 0, faceScore = 0;
    if (bbox && skinCnt > 30 && skinLum != null) {
      var fbx0 = Math.max(0, Math.floor(bbox.x0 * w)), fbx1 = Math.min(w - 1, Math.ceil(bbox.x1 * w));
      var fby0 = Math.max(0, Math.floor(bbox.y0 * h)), fby1 = Math.min(h - 1, Math.ceil(bbox.y1 * h));
      if ((fbx1 - fbx0 + 1) * (fby1 - fby0 + 1) < n * 0.50) {
        var upDark = 0, upN = 0, loDark = 0, loN = 0;
        var ySplit = fby0 + Math.floor((fby1 - fby0 + 1) * 0.55);
        for (var fby = fby0; fby <= fby1; fby += 2) {
          var fRow = fby * w;
          for (var fbx = fbx0; fbx <= fbx1; fbx += 2) {
            var fgy = gray[fRow + fbx];
            if (fby < ySplit) { upN++; if (fgy < skinLum * 0.62) upDark++; }
            else { loN++; if (fgy < skinLum * 0.62) loDark++; }
          }
        }
        var upDF = upN ? upDark / upN : 0, loDF = loN ? loDark / loN : 0;
        faceFeature = clamp((upDF - loDF * 0.75) * 3.0 + 0.12, 0, 1);
      }
      var faceShape0 = ramp(skinAspect, 0.40, 0.56) * (1 - ramp(skinAspect, 1.02, 1.28));
      // skin covering a large share of the frame is a wall/sand/wood surface, not a face
      var areaGuard = 1 - 0.9 * ramp(skinRatio, 0.36, 0.58);
      faceScore = clamp((
        0.34 * ramp(skinRatio, 0.02, 0.09) +
        0.18 * faceShape0 +
        0.18 * ramp(skinClusterShare, 0.45, 0.9) +
        0.18 * faceFeature +
        0.12 * skinFit0) * areaGuard, 0, 1);
    }
    return { score: faceScore, feature: faceFeature, fit: skinFit0 };
  }


  /* ------------------------------------------------------------------ */
  /* v8 performance: arena buffers + small hot-loop passes               */
  /* v9 kept one giant analyzePixels() above V8/TurboFan's bytecode size */
  /* limit, so the per-pixel sweeps ran unoptimised (~82 ms / 480×360).  */
  /* v8 splits every pixel sweep into a small optimisable pass and reuses */
  /* one typed-array arena across analyzePixels → analyzeVision → comp30. */
  /* ------------------------------------------------------------------ */

  var _arena = null;
  var _pass = { data: null, w: 0, h: 0, mean: 0, edgeMean: 0 };
  var _sobelEdgeMean = 0;

  function makeArena(n, w, h) {
    return {
      n: n, w: w, h: h,
      gray: new Float32Array(n), lap: new Float32Array(n), mag: new Float32Array(n),
      gx: new Float32Array(n), gy: new Float32Array(n),
      hist: new Uint32Array(256), hueHist: new Float32Array(12),
      orientHist: new Float64Array(90), centerOrient: new Float64Array(90),
      zoneFrac: new Float32Array(11), skinGrid: new Float32Array(196),
      zR: new Float64Array(3), zG: new Float64Array(3), zB: new Float64Array(3), zN: new Float64Array(3),
      nzR: new Float64Array(3), nzG: new Float64Array(3), nzB: new Float64Array(3), nzN: new Float64Array(3),
      integ: new Float64Array((w + 1) * (h + 1)), shBuf: new Float64Array(Math.max(w, h) + 4),
      fam: new Float64Array(9), sal24: new Float32Array(576), seenCell: new Uint8Array(1)
    };
  }
  function getArena(n, w, h) {
    var a = _arena;
    if (!a || a.n !== n) { _arena = a = makeArena(n, w, h); }
    else if (a.w !== w || a.h !== h) {
      a.w = w; a.h = h;
      a.integ = new Float64Array((w + 1) * (h + 1));
      a.shBuf = new Float64Array(Math.max(w, h) + 4);
    }
    return a;
  }

  function histPct(hist, n, q) {
    var target = n * q, acc = 0;
    for (var k = 0; k < 256; k++) { acc += hist[k]; if (acc >= target) return k; }
    return 255;
  }

  /* ---- pass 1: one sweep over pixels — luminance, WB zones, hue histogram, skin grid ---- */
  function passMain(data, w, h, A) {
    var gray = A.gray, hist = A.hist, hueHist = A.hueHist, skinGrid = A.skinGrid;
    var zR = A.zR, zG = A.zG, zB = A.zB, zN = A.zN, nzR = A.nzR, nzG = A.nzG, nzB = A.nzB, nzN = A.nzN;
    hist.fill(0); hueHist.fill(0); skinGrid.fill(0);
    for (var z0 = 0; z0 < 3; z0++) { zR[z0] = 0; zG[z0] = 0; zB[z0] = 0; zN[z0] = 0; nzR[z0] = 0; nzG[z0] = 0; nzB[z0] = 0; nzN[z0] = 0; }
    var sumY = 0, sumY2 = 0;
    var satSum = 0, satCount = 0, richCount = 0, oversatCount = 0, hueW = 0;
    var wbR = 0, wbG = 0, wbB = 0, wbCnt = 0;
    var nR = 0, nG = 0, nB = 0, nCnt = 0;
    var greenCnt = 0, blueCnt = 0, warmCnt = 0, warmMidCnt = 0, neonCnt = 0, darkCnt = 0, brightCnt = 0;
    var skyCnt = 0, topCnt = 0;
    var topLumS = 0, topLumN = 0, botLumS = 0, botLumN = 0;
    var rgSum = 0, rg2 = 0, ybSum = 0, yb2 = 0;
    var dRG = 0, dRG2 = 0, dN = 0;
    var skinCnt = 0, skinX = 0, skinY = 0, skinHueSum = 0, skinSatSum = 0, skinVSum = 0, skinLumSum = 0;
    var outerBright = 0;
    var G = 14;
    var cxW = w / 2, cyH = h / 2;
    var minDim0 = Math.min(w, h);
    var invRx = 1 / (0.24 * minDim0), invRy = 1 / (0.24 * minDim0);
    var centerCnt = 0, centerSat = 0, centerY = 0, centerWarmSat = 0;
    var outerCnt = 0, outerSat = 0, outerY = 0;
    var topRowLim = h * 0.40, botRowLim = h * 0.60, skyRowLim = h * 0.45;
    var gxScale = G / w, gyScale = G / h;

    for (var yy0 = 0, i = 0, p = 0; yy0 < h; yy0++) {
      var dy0 = (yy0 - cyH) * invRy;
      var rowTop = yy0 < topRowLim, rowBot = yy0 >= botRowLim, rowSky = yy0 < skyRowLim;
      var gyCell = (yy0 * gyScale) | 0; if (gyCell > G - 1) gyCell = G - 1;
      var gyRow = gyCell * G;
      for (var xx0 = 0; xx0 < w; xx0++, i++, p += 4) {
        var r = data[p], g = data[p + 1], b = data[p + 2];
        var y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        gray[i] = y;
        sumY += y; sumY2 += y * y;
        var yi = y < 0 ? 0 : (y > 255 ? 255 : y);
        hist[yi | 0]++;

        var mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
        var mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
        var v = mx * 0.00392156862745098;
        var s = mx > 0 ? (mx - mn) / mx : 0;

        if (v >= 0.08) { wbR += r; wbG += g; wbB += b; wbCnt++; }
        var zi = y < 64 ? 0 : (y < 180 ? 1 : 2);
        zR[zi] += r; zG[zi] += g; zB[zi] += b; zN[zi]++;
        if (s <= 0.16 && v >= 0.22 && v <= 0.97) {
          nR += r; nG += g; nB += b; nCnt++;
          nzR[zi] += r; nzG[zi] += g; nzB[zi] += b; nzN[zi]++;
        }

        var hue = -1;
        if (v >= 0.20) {
          satSum += s; satCount++;
          if (s >= 0.18 && v >= 0.18 && v <= 0.96) richCount++;
          if (s >= 0.35 && v >= 0.55) neonCnt++;
          if (s > 0.10) {
            hue = hueOf(r, g, b, mx, mn);
            var bin = (hue * 0.03333333333333333) | 0; if (bin > 11) bin = 11;
            var wgt = s * v;
            hueHist[bin] += wgt;
            hueW += wgt;
            if (hue >= 70 && hue <= 170) greenCnt++;
            else if (hue >= 180 && hue <= 260) blueCnt++;
            else if (hue <= 65 || hue >= 340) {
              warmCnt++;
              if (y >= 60 && y <= 205 && s >= 0.15 && s <= 0.65) warmMidCnt++;
            }
          }
        }
        if (s >= 0.92 && v >= 0.85) oversatCount++;
        if (y > 225) brightCnt++;
        if (y < 28) darkCnt++;
        if (y < 50) { var rgd = r - g; dRG += rgd; dRG2 += rgd * rgd; dN++; }
        var rgv = r - g, ybv = 0.5 * (r + g) - b;
        rgSum += rgv; rg2 += rgv * rgv; ybSum += ybv; yb2 += ybv * ybv;

        if (rowTop) { topLumS += y; topLumN++; }
        if (rowBot) { botLumS += y; botLumN++; }
        if (rowSky) {
          topCnt++;
          if ((b > r + 10 && b >= g - 8 && v > 0.32 && s < 0.6) || (y > 175 && s < 0.16)) skyCnt++;
        }

        var ndx = (xx0 - cxW) * invRx, ndy = dy0;
        var rr2 = ndx * ndx + ndy * ndy;
        if (rr2 <= 1) {
          centerCnt++; centerSat += s; centerY += y;
          if (s > 0.32 && v > 0.2 && hue >= 0 && (hue <= 70 || hue >= 350)) centerWarmSat++;
        } else if (rr2 > 2.1) {
          outerCnt++; outerSat += s; outerY += y;
          if (y > 185) outerBright++;
        }

        if (y > 52 && s >= 0.12 && s <= 0.62 && v >= 0.2 && r > g && r > b) {
          var cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
          var cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
          if (cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173) {
            if (hue >= 5 && hue <= 40 && v >= 0.25 && v <= 0.95 && s >= 0.15 && s <= 0.60) {
              skinCnt++; skinX += xx0; skinY += yy0;
              skinHueSum += hue; skinSatSum += s; skinVSum += v; skinLumSum += y;
              var gxCell = (xx0 * gxScale) | 0; if (gxCell > G - 1) gxCell = G - 1;
              skinGrid[gyRow + gxCell]++;
            }
          }
        }
      }
    }
    return { sumY: sumY, sumY2: sumY2, satSum: satSum, satCount: satCount, richCount: richCount, oversatCount: oversatCount,
      hueW: hueW, wbR: wbR, wbG: wbG, wbB: wbB, wbCnt: wbCnt, nR: nR, nG: nG, nB: nB, nCnt: nCnt,
      greenCnt: greenCnt, blueCnt: blueCnt, warmCnt: warmCnt, warmMidCnt: warmMidCnt, neonCnt: neonCnt,
      darkCnt: darkCnt, brightCnt: brightCnt, skyCnt: skyCnt, topCnt: topCnt, topLumS: topLumS, topLumN: topLumN,
      botLumS: botLumS, botLumN: botLumN, rgSum: rgSum, rg2: rg2, ybSum: ybSum, yb2: yb2, dRG: dRG, dRG2: dRG2, dN: dN,
      skinCnt: skinCnt, skinX: skinX, skinY: skinY, skinHueSum: skinHueSum, skinSatSum: skinSatSum, skinVSum: skinVSum, skinLumSum: skinLumSum,
      outerBright: outerBright, centerCnt: centerCnt, centerSat: centerSat, centerY: centerY, centerWarmSat: centerWarmSat,
      outerCnt: outerCnt, outerSat: outerSat, outerY: outerY };
  }

  /* ---- pass 2: Laplacian + Sobel + orientation histogram + visual weight ---- */
  function passGrad(gray, w, h, mean, cxW, cyH, minDim0, A) {
    var lap = A.lap, mag = A.mag, gxArr = A.gx, gyArr = A.gy;
    var orientHist = A.orientHist, centerOrient = A.centerOrient;
    orientHist.fill(0); centerOrient.fill(0);
    var lapSum = 0, lapSq = 0, lapCnt = 0;
    var sumMag = 0, magCnt = 0, sumG2 = 0;
    var gxE = 0, gyE = 0, jxy = 0;
    var RAD2DEG = 180 / Math.PI;
    var cRad = 0.15 * minDim0, oRad = 0.34 * minDim0;
    var cRad2 = cRad * cRad, oRad2 = oRad * oRad;
    var centerGxE = 0, centerGyE = 0, centerOrientTot = 0;
    var centerLapS = 0, centerLapS2 = 0, centerLapN = 0, centerAbsLap = 0;
    var outerLapS = 0, outerLapS2 = 0, outerLapN = 0, outerAbsLap = 0;
    var innerMagS = 0, innerMagN = 0, outerMagS = 0, outerMagN = 0;
    var borderMagS = 0, borderMagN = 0, intMagS = 0, intMagN = 0;
    var leftW = 0, rightW = 0, topW = 0, botW = 0;
    var bXL = w * 0.055, bXR = w * 0.945, bYT = h * 0.055, bYB = h * 0.945;
    var iXL = w * 0.12, iXR = w * 0.88, iYT = h * 0.12, iYB = h * 0.88;
    var halfW = w * 0.5, halfH = h * 0.5;

    for (var yy = 1; yy < h - 1; yy++) {
      var row = yy * w;
      var dy = yy - cyH, dy2 = dy * dy;
      var borderY = yy < bYT || yy > bYB;
      var intY = yy > iYT && yy < iYB;
      var topHalf = yy < halfH;
      var evenY = (yy & 1) === 0;
      for (var xx = 1; xx < w - 1; xx++) {
        var ii = row + xx;
        var c = gray[ii], l = gray[ii - 1], rr = gray[ii + 1], u = gray[ii - w], d = gray[ii + w];
        var lp = 4 * c - l - rr - u - d;
        lap[ii] = lp;
        lapSum += lp; lapSq += lp * lp; lapCnt++;

        var tl = gray[ii - w - 1], tr = gray[ii - w + 1], bl = gray[ii + w - 1], br = gray[ii + w + 1];
        var gx = (tr + 2 * rr + br) - (tl + 2 * l + bl);
        var gy = (bl + 2 * d + br) - (tl + 2 * u + tr);
        var e2 = gx * gx + gy * gy;
        var m = Math.sqrt(e2);
        mag[ii] = m;
        sumMag += m; magCnt++;
        sumG2 += e2;
        gxE += gx * gx; gyE += gy * gy; jxy += gx * gy;
        gxArr[ii] = gx; gyArr[ii] = gy;
        var ev = evenY && (xx & 1) === 0 && e2 > 16;
        if (ev) {
          var ang = Math.atan2(gy, gx) * RAD2DEG + 90;
          ang = ang % 90; if (ang < 0) ang += 90;
          orientHist[ang | 0] += e2 * 4;
        }
        var dx = xx - cxW;
        var dr2 = dx * dx + dy2;
        if (dr2 <= cRad2) {
          centerLapS += lp; centerLapS2 += lp * lp; centerLapN++;
          centerAbsLap += lp < 0 ? -lp : lp;
          innerMagS += m; innerMagN++;
          centerGxE += gx * gx; centerGyE += gy * gy;
          if (ev) {
            var angC = Math.atan2(gy, gx) * RAD2DEG + 90;
            angC = angC % 90; if (angC < 0) angC += 90;
            centerOrient[angC | 0] += e2 * 4; centerOrientTot += e2 * 4;
          }
        } else if (dr2 >= oRad2) {
          outerLapS += lp; outerLapS2 += lp * lp; outerLapN++;
          outerAbsLap += lp < 0 ? -lp : lp;
          outerMagS += m; outerMagN++;
        }
        if (borderY || xx < bXL || xx > bXR) { borderMagS += m; borderMagN++; }
        else if (intY && xx > iXL && xx < iXR) { intMagS += m; intMagN++; }
        var wt = m + Math.abs(c - mean) * 0.75;
        if (xx < halfW) leftW += wt; else rightW += wt;
        if (topHalf) topW += wt; else botW += wt;
      }
    }
    return { lapSum: lapSum, lapSq: lapSq, lapCnt: lapCnt, sumMag: sumMag, magCnt: magCnt, sumG2: sumG2,
      gxE: gxE, gyE: gyE, jxy: jxy, centerGxE: centerGxE, centerGyE: centerGyE, centerLapS: centerLapS,
      centerLapS2: centerLapS2, centerLapN: centerLapN, centerAbsLap: centerAbsLap, outerLapS: outerLapS,
      outerLapS2: outerLapS2, outerLapN: outerLapN, outerAbsLap: outerAbsLap, innerMagS: innerMagS, innerMagN: innerMagN,
      outerMagS: outerMagS, outerMagN: outerMagN, borderMagS: borderMagS, borderMagN: borderMagN, intMagS: intMagS,
      intMagN: intMagN, leftW: leftW, rightW: rightW, topW: topW, botW: botW, centerOrientTot: centerOrientTot };
  }

  /* ---- pass 3: flat-region noise cross-check (luminance + chroma) ---- */
  function passFlatNoise(data, gray, mag, w, h) {
    var flatDiffSq = 0, flatDiffN = 0, flatChromaSq = 0;
    for (var ny = 1; ny < h - 1; ny += 2) {
      var nrow = ny * w;
      for (var nx = 1; nx < w - 1; nx += 2) {
        var ni = nrow + nx;
        if (mag[ni] < 18) {
          var dd = gray[ni] - gray[ni + 1];
          flatDiffSq += dd * dd; flatDiffN++;
          var p4 = ni * 4;
          var rg1 = data[p4] - data[p4 + 1];
          var rg2b = data[p4 + 4] - data[p4 + 5];
          var dc = rg1 - rg2b;
          flatChromaSq += dc * dc;
        }
      }
    }
    return { flatDiffSq: flatDiffSq, flatDiffN: flatDiffN, flatChromaSq: flatChromaSq };
  }

  /* ---- pass 4: integral image + point-source (star / lamp) detector ---- */
  function passPoints(gray, w, h, minDim0, A) {
    var integ = A.integ;
    var stride = w + 1;
    for (var iy = 0; iy < h; iy++) {
      var rowSum = 0;
      var ry = iy * w, iz = (iy + 1) * stride, pz = iy * stride;
      for (var ix = 0; ix < w; ix++) {
        rowSum += gray[ry + ix];
        integ[iz + ix + 1] = integ[pz + ix + 1] + rowSum;
      }
    }
    var rad = Math.max(2, Math.round(minDim0 * 0.012));
    var cellSize = Math.max(4, Math.round(minDim0 / 56));
    var gw = Math.ceil(w / cellSize), gh = Math.ceil(h / cellSize);
    var seenCell = A.seenCell;
    if (seenCell.length < gw * gh) { seenCell = A.seenCell = new Uint8Array(gw * gh); }
    else seenCell.fill(0, 0, gw * gh);
    var pointCount = 0, pointPeaks = 0, pointTop = 0, pointBot = 0;
    var boxN = (2 * rad + 1) * (2 * rad + 1);
    var topLim = h * 0.65;
    for (var py = rad + 1; py < h - rad - 1; py++) {
      var prow = py * w;
      for (var px = rad + 1; px < w - rad - 1; px++) {
        var pi2 = prow + px;
        var gv = gray[pi2];
        if (gv < 135) continue;
        if (gv < gray[pi2 - 1] || gv < gray[pi2 + 1] || gv < gray[pi2 - w] || gv < gray[pi2 + w]) continue;
        var x0i = px - rad, x1i = px + rad + 1, y0i = py - rad, y1i = py + rad + 1;
        var sumBox = integ[y1i * stride + x1i] - integ[y0i * stride + x1i] - integ[y1i * stride + x0i] + integ[y0i * stride + x0i];
        var lmean = sumBox / boxN;
        if (gv > lmean * 2.0 + 20) {
          pointPeaks++;
          var cxi = (px / cellSize) | 0, cyi = (py / cellSize) | 0;
          var ci = cyi * gw + cxi;
          if (!seenCell[ci]) {
            seenCell[ci] = 1; pointCount++;
            if (py < topLim) pointTop++; else pointBot++;
          }
        }
      }
    }
    return { pointCount: pointCount, pointPeaks: pointPeaks, pointTop: pointTop, pointBot: pointBot };
  }

  function regionLapVar(lap, w, h, cx0, cy0, rad) {
    var x0 = Math.max(1, Math.floor(cx0 - rad)), x1 = Math.min(w - 2, Math.ceil(cx0 + rad));
    var y0 = Math.max(1, Math.floor(cy0 - rad)), y1 = Math.min(h - 2, Math.ceil(cy0 + rad));
    if (x1 < x0 || y1 < y0) return 0;
    var cnt = 0, s = 0, s2 = 0;
    for (var ry = y0; ry <= y1; ry++) {
      var rw = ry * w;
      for (var rx = x0; rx <= x1; rx++) { var vv = lap[rw + rx]; s += vv; s2 += vv * vv; cnt++; }
    }
    if (!cnt) return 0;
    var mu = s / cnt;
    return Math.max(0, s2 / cnt - mu * mu);
  }

  function boxMeanMag(mag, w, h, cx0, cy0, rad) {
    var x0 = Math.max(1, Math.floor(cx0 - rad)), x1 = Math.min(w - 2, Math.ceil(cx0 + rad));
    var y0 = Math.max(1, Math.floor(cy0 - rad)), y1 = Math.min(h - 2, Math.ceil(cy0 + rad));
    var cnt = 0, s = 0;
    for (var ry = y0; ry <= y1; ry++) {
      var rw = ry * w;
      for (var rx = x0; rx <= x1; rx++) { s += mag[rw + rx]; cnt++; }
    }
    return cnt ? s / cnt : 0;
  }

  /* axis alignment by shear (Radon-like) over dominant-direction edge pixels. */
  function shearAxis(gxArr, gyArr, w, h, shBuf) {
    var cx = (w - 1) / 2, cy = (h - 1) / 2;
    var pts = [], total = 0;
    for (var y = 1; y < h - 1; y++) {
      var row = y * w;
      for (var x = 1; x < w - 1; x++) {
        var g = gyArr[row + x];
        var ag = g < 0 ? -g : g;
        if (ag < 22) continue;
        var o = gxArr[row + x];
        var ao = o < 0 ? -o : o;
        if (ag < ao * 0.8) continue;
        pts.push(x, y, g * g);
        total += g * g;
      }
    }
    var N = h;
    var base = total / Math.max(1, N);
    if (pts.length < 90 || base <= 0) return { deg: 0, strength: 0, span: 0, contig: 0, idx: 0 };
    function evalDeg(deg) {
      var slope = Math.tan(deg * Math.PI / 180);
      shBuf.fill(0, 0, N);
      for (var i = 0; i < pts.length; i += 3) {
        var px = pts[i], py = pts[i + 1], wt = pts[i + 2];
        var idx = Math.round(py + slope * (cx - px));
        if (idx >= 0 && idx < N) shBuf[idx] += wt;
      }
      var bestI = 0, bestV = -1;
      for (var i2 = 0; i2 < N; i2++) if (shBuf[i2] > bestV) { bestV = shBuf[i2]; bestI = i2; }
      return { strength: bestV / base, idx: bestI, deg: deg };
    }
    function measure(deg, idx) {
      var slope = Math.tan(deg * Math.PI / 180);
      var hit = 0, tot2 = 0, hits = [];
      for (var xs = 2; xs < w - 2; xs++) {
        tot2++;
        var yc = (idx + slope * (xs - cx) + 0.5) | 0;
        var ok = false;
        for (var dyy = -1; dyy <= 1 && !ok; dyy++) {
          var yq = yc + dyy;
          if (yq >= 1 && yq < h - 1) {
            var gq = gyArr[yq * w + xs];
            var aq = gq < 0 ? -gq : gq;
            var hx = gxArr[yq * w + xs];
            var ahx = hx < 0 ? -hx : hx;
            if (aq > 40 && aq >= ahx * 0.8) ok = true;
          }
        }
        var h1 = ok ? 1 : 0;
        hits.push(h1); hit += h1;
      }
      var bestRun = 0, run = 0;
      for (var hi = 0; hi < hits.length; hi++) {
        var bridged = hits[hi] || (hi > 0 && hits[hi - 1]) || (hi + 1 < hits.length && hits[hi + 1]);
        if (bridged) { run++; if (run > bestRun) bestRun = run; } else run = 0;
      }
      return { span: tot2 ? hit / tot2 : 0, contig: tot2 ? bestRun / tot2 : 0 };
    }
    var cands = [];
    for (var d = -8; d <= 8.001; d += 1.0) cands.push(evalDeg(d));
    cands.sort(function (a, b) { return b.strength - a.strength; });
    var picked = [];
    for (var ci = 0; ci < cands.length && picked.length < 2; ci++) {
      var cdeg = cands[ci].deg, far = true;
      for (var pj = 0; pj < picked.length; pj++) if (Math.abs(picked[pj].deg - cdeg) < 0.9) { far = false; break; }
      if (far) picked.push(cands[ci]);
    }
    var best = { deg: 0, strength: 0, span: 0, contig: 0, idx: 0, score: -1 };
    for (var pk = 0; pk < picked.length; pk++) {
      var base0 = picked[pk], rb = base0;
      for (var dd = -0.4; dd <= 0.401; dd += 0.2) {
        var r1 = evalDeg(base0.deg + dd);
        if (r1.strength > rb.strength) rb = r1;
      }
      var ms = measure(rb.deg, rb.idx);
      var sc = rb.strength * (0.2 + ms.contig) * (0.2 + ms.span);
      if (sc > best.score) best = { deg: rb.deg, strength: rb.strength, span: ms.span, contig: ms.contig, idx: rb.idx, score: sc };
    }
    return best;
  }

  /* Sobel magnitude / gradients only — used when analyzeVision or analyzeComp30 runs
   * without a preceding analyzePixels on the same buffer (e.g. standalone engine tests). */
  function sobelOnly(gray, w, h, A) {
    var mag = A.mag, gxA = A.gx, gyA = A.gy;
    var sumMag = 0, magCnt = 0;
    for (var yy = 1; yy < h - 1; yy++) {
      var row = yy * w;
      for (var xx = 1; xx < w - 1; xx++) {
        var ii = row + xx;
        var tl = gray[ii - w - 1], tc = gray[ii - w], tr = gray[ii - w + 1];
        var ml = gray[ii - 1], mr = gray[ii + 1];
        var bl = gray[ii + w - 1], bc = gray[ii + w], br = gray[ii + w + 1];
        var gx = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
        var gy = (bl + 2 * bc + br) - (tl + 2 * tc + tr);
        var m = Math.sqrt(gx * gx + gy * gy);
        mag[ii] = m; gxA[ii] = gx; gyA[ii] = gy;
        sumMag += m; magCnt++;
      }
    }
    return magCnt ? sumMag / magCnt : 0;
  }

  function analyzePixels(data, width, height) {
    var w = width | 0, h = height | 0;
    var n = w * h;
    if (n <= 0 || !data || data.length < n * 4) return null;

    var A = getArena(n, w, h);
    var M = passMain(data, w, h, A);
    var gray = A.gray, hist = A.hist, hueHist = A.hueHist, skinGrid = A.skinGrid;
    var G = 14;
    var sumY = M.sumY, sumY2 = M.sumY2;
    var satSum = M.satSum, satCount = M.satCount, richCount = M.richCount, oversatCount = M.oversatCount, hueW = M.hueW;
    var wbR = M.wbR, wbG = M.wbG, wbB = M.wbB, wbCnt = M.wbCnt;
    var nR = M.nR, nG = M.nG, nB = M.nB, nCnt = M.nCnt;
    var greenCnt = M.greenCnt, blueCnt = M.blueCnt, warmCnt = M.warmCnt, warmMidCnt = M.warmMidCnt, neonCnt = M.neonCnt, darkCnt = M.darkCnt, brightCnt = M.brightCnt;
    var skyCnt = M.skyCnt, topCnt = M.topCnt;
    var topLumS = M.topLumS, topLumN = M.topLumN, botLumS = M.botLumS, botLumN = M.botLumN;
    var rgSum = M.rgSum, rg2 = M.rg2, ybSum = M.ybSum, yb2 = M.yb2;
    var dRG = M.dRG, dRG2 = M.dRG2, dN = M.dN;
    var skinCnt = M.skinCnt, skinX = M.skinX, skinY = M.skinY, skinHueSum = M.skinHueSum, skinSatSum = M.skinSatSum, skinVSum = M.skinVSum, skinLumSum = M.skinLumSum;
    var outerBright = M.outerBright;
    var centerCnt = M.centerCnt, centerSat = M.centerSat, centerY = M.centerY, centerWarmSat = M.centerWarmSat;
    var outerCnt = M.outerCnt, outerSat = M.outerSat, outerY = M.outerY;

    var mean = sumY / n;
    var std = Math.sqrt(Math.max(0, sumY2 / n - mean * mean));
    var p02 = histPct(hist, n, 0.02), p05 = histPct(hist, n, 0.05), p50 = histPct(hist, n, 0.50), p95 = histPct(hist, n, 0.95), p98 = histPct(hist, n, 0.98), p995 = histPct(hist, n, 0.995);

    var clipHi = 0, clipLo = 0;
    for (var hb = 250; hb < 256; hb++) clipHi += hist[hb];
    for (var lb = 0; lb <= 4; lb++) clipLo += hist[lb];
    clipHi /= n; clipLo /= n;

    var otsuRes = computeOtsu(hist, n, sumY2, mean);
    var otsuT = otsuRes.t, otsuEta = otsuRes.eta, darkClusterFrac = otsuRes.darkClusterFrac;

    var zoneFrac = A.zoneFrac;
    zoneFrac.fill(0);
    for (var zb = 0; zb < 256; zb++) {
      if (!hist[zb]) continue;
      var zid = Math.min(10, Math.floor(zb / 25.6));
      zoneFrac[zid] += hist[zb] / n;
    }
    var zoneEntropy = 0;
    for (var zk = 0; zk < 11; zk++) { if (zoneFrac[zk] > 0) zoneEntropy -= zoneFrac[zk] * Math.log(zoneFrac[zk]); }
    zoneEntropy /= Math.log(11);

    var satMean = satCount ? satSum / satCount : 0;
    var satRich = satCount ? richCount / satCount : 0;
    var oversatPct = oversatCount / n;
    var hueEntropy = 0, hueTones = 0;
    if (hueW > 0) {
      var H = 0;
      for (var k2 = 0; k2 < 12; k2++) {
        var pi = hueHist[k2] / hueW;
        if (pi > 0) H -= pi * Math.log(pi);
        if (pi > 0.08) hueTones++;
      }
      hueEntropy = H / Math.log(12);
    }
    var rgMean = rgSum / n, ybMean = ybSum / n;
    var rgStd = Math.sqrt(Math.max(0, rg2 / n - rgMean * rgMean));
    var ybStd = Math.sqrt(Math.max(0, yb2 / n - ybMean * ybMean));
    var colorfulness = Math.sqrt(rgStd * rgStd + ybStd * ybStd) + 0.3 * Math.sqrt(rgMean * rgMean + ybMean * ybMean);

    var useNeutral = nCnt > Math.max(60, n * 0.012);
    var rM, gM, bM, wbSrc;
    if (useNeutral) { rM = nR / nCnt; gM = nG / nCnt; bM = nB / nCnt; wbSrc = 'neutral'; }
    else { rM = wbR / (wbCnt || 1); gM = wbG / (wbCnt || 1); bM = wbB / (wbCnt || 1); wbSrc = 'grayworld'; }
    var rbDev = (rM - bM) / (rM + bM + 1e-6);
    var tint = (gM - (rM + bM) / 2) / (gM + (rM + bM) / 2 + 1e-6);
    var wbConf = clamp((mean - 22) / 70, 0.32, 1) * (useNeutral ? 1 : 0.75);
    var estK = clamp(Math.round(6500 * Math.exp(-rbDev * 1.35) / 50) * 50, 1800, 14000);
    var tone = rbDev > 0.05 ? 'warm' : (rbDev < -0.05 ? 'cool' : 'neutral');

    var zoneRb = [], zoneLbl = [];
    for (var zj = 0; zj < 3; zj++) {
      if (A.nzN[zj] > Math.max(30, n * 0.008)) {
        var zr = A.nzR[zj] / A.nzN[zj], zbb = A.nzB[zj] / A.nzN[zj];
        zoneRb.push((zr - zbb) / (zr + zbb + 1e-6));
        zoneLbl.push(zj);
      }
    }
    var zoneRbSpread = 0, zoneRbMean = 0;
    if (zoneRb.length) {
      var mnZ = Math.min.apply(null, zoneRb), mxZ = Math.max.apply(null, zoneRb);
      zoneRbSpread = mxZ - mnZ;
      for (var zq = 0; zq < zoneRb.length; zq++) zoneRbMean += zoneRb[zq];
      zoneRbMean /= zoneRb.length;
    }

    var skinRatio = skinCnt / n;
    var skinCx = skinCnt ? (skinX / skinCnt) / w : 0.5;
    var skinCy = skinCnt ? (skinY / skinCnt) / h : 0.5;
    var skinHue = skinCnt ? skinHueSum / skinCnt : 0;
    var skinSat = skinCnt ? skinSatSum / skinCnt : 0;
    var cellArea = (w / G) * (h / G);
    var cellMin = Math.max(3, cellArea * 0.012);
    var active = new Uint8Array(G * G), activeN = 0;
    for (var ca = 0; ca < G * G; ca++) { if (skinGrid[ca] >= cellMin) { active[ca] = 1; activeN++; } }
    var largestCluster = 0, bbox = null;
    if (activeN) {
      var seen = new Uint8Array(G * G);
      for (var c0 = 0; c0 < G * G; c0++) {
        if (!active[c0] || seen[c0]) continue;
        var stack = [c0], size = 0, x0 = G, x1 = -1, y0 = G, y1 = -1;
        seen[c0] = 1;
        while (stack.length) {
          var cur = stack.pop(); size++;
          var cgx = cur % G, cgy = Math.floor(cur / G);
          if (cgx < x0) x0 = cgx; if (cgx > x1) x1 = cgx;
          if (cgy < y0) y0 = cgy; if (cgy > y1) y1 = cgy;
          var nb = [cur - 1, cur + 1, cur - G, cur + G];
          for (var nbi = 0; nbi < 4; nbi++) {
            var q = nb[nbi];
            if (q < 0 || q >= G * G) continue;
            if (nbi < 2 && Math.floor(q / G) !== cgy) continue;
            if (active[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
          }
        }
        if (size > largestCluster) {
          largestCluster = size;
          bbox = { x0: x0 / G, x1: (x1 + 1) / G, y0: y0 / G, y1: (y1 + 1) / G };
        }
      }
    }
    var skinClusterShare = activeN ? largestCluster / activeN : 0;
    var skinBBoxW = bbox ? bbox.x1 - bbox.x0 : 0;
    var skinBBoxH = bbox ? bbox.y1 - bbox.y0 : 0;
    var skinBBoxFill = bbox && skinBBoxW * skinBBoxH > 0 ? (largestCluster * cellArea) / (skinBBoxW * w * skinBBoxH * h + 1) : 0;
    var skinAspect = skinBBoxH > 0 ? skinBBoxW / skinBBoxH : 0;

    /* ---- pass 2: gradients ---- */
    var minDim0 = Math.min(w, h);
    var cxW = w / 2, cyH = h / 2;
    var GR = passGrad(gray, w, h, mean, cxW, cyH, minDim0, A);
    var lap = A.lap, mag = A.mag, gxArr = A.gx, gyArr = A.gy;
    var orientHist = A.orientHist, centerOrient = A.centerOrient;
    var lapSum = GR.lapSum, lapSq = GR.lapSq, lapCnt = GR.lapCnt, sumMag = GR.sumMag, magCnt = GR.magCnt, sumG2 = GR.sumG2;
    var gxE = GR.gxE, gyE = GR.gyE, jxy = GR.jxy, centerGxE = GR.centerGxE, centerGyE = GR.centerGyE;
    var centerLapS = GR.centerLapS, centerLapS2 = GR.centerLapS2, centerLapN = GR.centerLapN, centerAbsLap = GR.centerAbsLap;
    var outerLapS = GR.outerLapS, outerLapS2 = GR.outerLapS2, outerLapN = GR.outerLapN, outerAbsLap = GR.outerAbsLap;
    var innerMagS = GR.innerMagS, innerMagN = GR.innerMagN, outerMagS = GR.outerMagS, outerMagN = GR.outerMagN;
    var borderMagS = GR.borderMagS, borderMagN = GR.borderMagN, intMagS = GR.intMagS, intMagN = GR.intMagN;
    var leftW = GR.leftW, rightW = GR.rightW, topW = GR.topW, botW = GR.botW;
    var centerOrientTot = GR.centerOrientTot;

    var lapGlobal = lapCnt ? Math.max(0, lapSq / lapCnt - (lapSum / lapCnt) * (lapSum / lapCnt)) : 0;
    var edgeMean = magCnt ? sumMag / magCnt : 0;
    var tenengrad = magCnt ? sumG2 / magCnt : 0;
    var microContrast = centerLapN ? (centerAbsLap / centerLapN) / 4 : 0;
    var centerVarRaw = centerLapN > 10 ? Math.max(0, centerLapS2 / centerLapN - (centerLapS / centerLapN) * (centerLapS / centerLapN)) : 0;
    var outerVarRaw = outerLapN > 10 ? Math.max(0, outerLapS2 / outerLapN - (outerLapS / outerLapN) * (outerLapS / outerLapN)) : 0;

    var thirdR = Math.max(7, 0.085 * minDim0);
    var thirdVars = [
      regionLapVar(lap, w, h, w / 3, h / 3, thirdR),
      regionLapVar(lap, w, h, 2 * w / 3, h / 3, thirdR),
      regionLapVar(lap, w, h, w / 3, 2 * h / 3, thirdR),
      regionLapVar(lap, w, h, 2 * w / 3, 2 * h / 3, thirdR)
    ].sort(function (a, b) { return b - a; });
    var thirdVarRaw = (thirdVars[0] + thirdVars[1]) / 2;

    /* ---- pass 3: flat-region noise cross-check ---- */
    var FN = passFlatNoise(data, gray, mag, w, h);
    var flatDiffSq = FN.flatDiffSq, flatDiffN = FN.flatDiffN, flatChromaSq = FN.flatChromaSq;
    var nzRes = finalizeNoise(lap, w, h, n, flatDiffSq, flatDiffN);
    var noiseSigma = nzRes.sigma, noiseSigmaLap = nzRes.lapSigma, noiseSigmaDiff = nzRes.diffSigma;
    var noiseVarLap = 20 * noiseSigma * noiseSigma;
    var chromaNoiseFlat = flatDiffN > 20 ? Math.sqrt(flatChromaSq / (2 * flatDiffN)) : 0;
    var chromaNoise = Math.min(chromaNoiseFlat, Math.sqrt(Math.max(0, dRG2 / (dN || 1) - (dRG / (dN || 1)) * (dRG / (dN || 1)))));
    var darkNoiseEst = Math.max(noiseSigma, chromaNoiseFlat / 1.414);
    var edgeStrength = Math.sqrt(Math.max(0, tenengrad - 24 * noiseSigma * noiseSigma));

    var centerVar = Math.max(0, centerVarRaw - noiseVarLap);
    var outerVar = Math.max(0, outerVarRaw - noiseVarLap);
    var thirdVar = Math.max(0, thirdVarRaw - noiseVarLap);
    var lapGlobalAdj = Math.max(0, lapGlobal - noiseVarLap);
    var lapFocus = Math.max(centerVar, thirdVar);
    var centerAniso = Math.abs(Math.log2((centerGyE + 1) / (centerGxE + 1)));
    var centerOrientShare = orientPeakShare(centerOrient, centerOrientTot);
    var lapBlend = 0.35 * lapGlobalAdj + 0.65 * lapFocus;
    var bokeh = Math.min(8, (centerVar + 2) / (outerVar + 2));
    var axisBalance = Math.min(gxE, gyE) / (Math.max(gxE, gyE) + 1e-6);

    /* ---- pass 4: axis alignment (shear) + orientation histogram ---- */
    var axisH = shearAxis(gxArr, gyArr, w, h, A.shBuf);
    var axisV = { strength: 0, span: 0, contig: 0, deg: 0, idx: 0 };
    var horizonStrength = axisH.strength;
    var horizonSpan = axisH.span * axisH.contig;
    var hasHorizon = horizonStrength >= 2.2 && axisH.contig >= 0.45 && axisH.span >= 0.42;
    var tiltSigned = 0, hasLine = false, tiltAxis = 'none';
    if (axisH.strength >= 2.2 && axisH.contig >= 0.45 && axisH.span >= 0.42) {
      hasLine = true; tiltSigned = axisH.deg; tiltAxis = 'h';
    }
    if (Math.abs(tiltSigned) < 0.8) tiltSigned = 0;
    tiltSigned = Math.round(tiltSigned * 10) / 10;
    var tiltDeg = Math.abs(tiltSigned);

    var totalE2 = gxE + gyE + 1e-6;
    var orthoE = 0;
    for (var ob = 0; ob < 90; ob++) if (ob <= 8 || ob >= 82) orthoE += orientHist[ob];
    var orthoShare = orthoE / totalE2;
    var bestP = 0, bestVal = -1;
    for (var ob2 = 0; ob2 < 90; ob2++) {
      var v3 = orientHist[ob2] + 0.6 * (orientHist[(ob2 + 89) % 90] + orientHist[(ob2 + 1) % 90]);
      if (v3 > bestVal) { bestVal = v3; bestP = ob2; }
    }
    var peakShare = (orientHist[bestP] + orientHist[(bestP + 89) % 90] + orientHist[(bestP + 1) % 90]) / totalE2;

    var lrDiff = Math.abs(leftW - rightW) / (leftW + rightW + 1e-6);
    var tbDiff = Math.abs(topW - botW) / (topW + botW + 1e-6);
    var leftShare = leftW / (leftW + rightW + 1e-6);

    var compR = Math.max(8, 0.10 * minDim0);
    var thirdsMags = [
      boxMeanMag(mag, w, h, w / 3, h / 3, compR), boxMeanMag(mag, w, h, 2 * w / 3, h / 3, compR),
      boxMeanMag(mag, w, h, w / 3, 2 * h / 3, compR), boxMeanMag(mag, w, h, 2 * w / 3, 2 * h / 3, compR)
    ].sort(function (a, b) { return b - a; });
    var thirdRatio = ((thirdsMags[0] + thirdsMags[1]) / 2) / (edgeMean + 1e-6);
    var centerMag = boxMeanMag(mag, w, h, w / 2, h / 2, Math.max(9, 0.16 * minDim0));
    var centerRatio = centerMag / (edgeMean + 1e-6);
    var anchorRatio = Math.max(thirdRatio, centerRatio);
    var anchorWhere = thirdRatio >= centerRatio ? 'thirds' : 'center';

    /* ---- pass 5: point-like bright sources (stars / small lamps) ---- */
    var PP = passPoints(gray, w, h, minDim0, A);
    var pointCount = PP.pointCount, pointPeaks = PP.pointPeaks, pointTop = PP.pointTop, pointBot = PP.pointBot;

    /* ---- saliency (16×16) ---- */
    var salRes = buildSaliency(mag, gray, mean, w, h, n);
    var saliencyX = salRes.x, saliencyY = salRes.y, saliencyStrength = salRes.strength, saliencyConc = salRes.conc;

    var centerMean = centerCnt ? centerY / centerCnt : mean;
    var outerMean = outerCnt ? outerY / outerCnt : mean;
    var centerSatMean = centerCnt ? centerSat / centerCnt : 0;
    var outerSatMean = outerCnt ? outerSat / outerCnt : 0;
    var centerOuterSat = (centerSatMean + 0.02) / (outerSatMean + 0.02);
    var centerWarmSatFrac = centerCnt ? centerWarmSat / centerCnt : 0;
    var centerContrast = Math.abs(centerMean - outerMean);
    var outerEdgeMean = outerMagN ? outerMagS / outerMagN : 0;
    var innerEdgeMean = innerMagN ? innerMagS / innerMagN : 0;
    var bgEdgeRatio = outerEdgeMean / (edgeMean + 1e-6);
    var marginRatio = (borderMagN && intMagN) ? (borderMagS / borderMagN) / (intMagS / intMagN + 1e-6) : 1;
    var shake = Math.abs(gxE - gyE) / (gxE + gyE + 1e-6);

    var dhash = computeDHash(gray, w, h);
    var hist64 = computeHist64(data, n);
    var palette = computePalette(data, n, 5);
    var symmetry = computeSymmetry(gray, w, h);
    var skinLum = skinCnt ? skinLumSum / skinCnt : null;
    var faceRes = computeFaceScore(gray, bbox, skinCnt, skinLum, w, h, n, skinRatio, skinAspect, skinClusterShare, skinHue, skinSat);
    var faceFeature = faceRes.feature, faceScore = faceRes.score, skinFit0 = faceRes.fit;
    var backlight = outerMean - centerMean;
    var outerBrightFrac = outerCnt ? outerBright / outerCnt : 0;

    var raw = {
      v: VERSION,
      w: w, h: h,
      sharp: {
        lapGlobal: lapGlobalAdj, lapFocus: lapFocus, lapBlend: lapBlend,
        centerVar: centerVar, thirdVar: thirdVar, outerVar: outerVar,
        edgeMean: edgeMean, tenengrad: tenengrad, edgeStrength: edgeStrength, microContrast: Math.max(0, microContrast - 0.65 * noiseSigma),
        bokeh: bokeh, shake: shake, gxE: gxE, gyE: gyE,
        centerGxE: centerGxE, centerGyE: centerGyE, centerAniso: centerAniso, centerOrientShare: centerOrientShare,
        noiseSigma: noiseSigma, noiseVarLap: noiseVarLap, noiseSigmaLap: noiseSigmaLap, noiseSigmaDiff: noiseSigmaDiff
      },
      exposure: {
        mean: mean, std: std, clipHi: clipHi, clipLo: clipLo,
        p02: p02, p05: p05, p50: p50, p95: p95, p98: p98, p995: p995,
        spread: (p98 - p02) / 255,
        darkFrac: darkCnt / n, brightFrac: brightCnt / n,
        zoneEntropy: zoneEntropy, zoneFrac: Array.prototype.slice.call(zoneFrac),
        otsuT: otsuT, otsuEta: otsuEta, darkClusterFrac: darkClusterFrac,
        noiseSigma: noiseSigma, darkNoise: darkNoiseEst, chromaNoise: chromaNoise
      },
      composition: {
        thirdRatio: thirdRatio, centerRatio: centerRatio, anchorRatio: anchorRatio,
        anchorWhere: anchorWhere, lrDiff: lrDiff, tbDiff: tbDiff, leftShare: leftShare,
        tiltDeg: Math.abs(tiltSigned), tiltSigned: tiltSigned, tiltAxis: tiltAxis, peakShare: peakShare, peakBin: bestP, hasLine: hasLine,
        marginRatio: marginRatio, horizonStrength: horizonStrength, horizonSpan: horizonSpan, hasHorizon: hasHorizon,
        hStrength: axisH.strength, hCoherence: axisH.contig, hDeg: axisH.deg, hIdx: axisH.idx, vStrength: axisV.strength, vSpan: axisV.span, vCoherence: axisV.contig, vDeg: axisV.deg, vIdx: axisV.idx
      },
      color: {
        satMean: satMean, satRich: satRich, oversatPct: oversatPct,
        hueEntropy: hueEntropy, hueTones: hueTones, colorfulness: colorfulness,
        skinRatio: skinRatio, skinHue: skinHue, skinSat: skinSat,
        castRb: rbDev, castTint: tint
      },
      wb: {
        rM: rM, gM: gM, bM: bM, rbDev: rbDev, tint: tint, wbConf: wbConf,
        estK: estK, tone: tone, wbSrc: wbSrc, zoneRbSpread: zoneRbSpread, zoneRbMean: zoneRbMean, zoneCount: zoneRb.length
      },
      scene: {
        meanY: mean, stdY: std, darkFrac: darkCnt / n, brightFrac: brightCnt / n, clipHi: clipHi,
        satMean: satMean, neonFrac: neonCnt / n, colorfulness: colorfulness,
        pointCount: pointCount, pointPeaks: pointPeaks, pointTop: pointTop, pointBot: pointBot,
        saliencyX: saliencyX, saliencyY: saliencyY, saliencyStrength: saliencyStrength, saliencyConc: saliencyConc,
        faceScore: faceScore, faceFeature: faceFeature,
        otsuEta: otsuEta, otsuT: otsuT, darkClusterFrac: darkClusterFrac,
        centerAniso: centerAniso, centerEdgeRatio: innerEdgeMean / (edgeMean + 1e-6),
        skyRatio: topCnt ? skyCnt / topCnt : 0,
        horizonStrength: horizonStrength, horizonSpan: horizonSpan, hasHorizon: hasHorizon,
        greenRatio: greenCnt / n, blueRatio: blueCnt / n, warmRatio: warmCnt / n, warmMidRatio: warmMidCnt / n,
        hueEntropy: hueEntropy,
        skinRatio: skinRatio, skinCx: skinCx, skinCy: skinCy,
        skinBBoxW: skinBBoxW, skinBBoxH: skinBBoxH, skinAspect: skinAspect,
        skinClusterShare: skinClusterShare, skinBBoxFill: skinBBoxFill,
        skinHue: skinHue, skinSat: skinSat,
        bokeh: bokeh, centerOuterSat: centerOuterSat, centerWarmSat: centerWarmSatFrac,
        centerContrast: centerContrast, centerSharpShare: centerVar / (centerVar + outerVar + 1),
        orthoShare: orthoShare, straightShare: peakShare, edgeMean: edgeMean, axisBalance: axisBalance,
        bgEdgeRatio: bgEdgeRatio, marginRatio: marginRatio,
        tiltDeg: tiltDeg, hasLine: hasLine,
        gxE: gxE, gyE: gyE,
        centerLum: centerMean, outerLum: outerMean, backlight: backlight,
        topLum: topLumN ? topLumS / topLumN : mean, bottomLum: botLumN ? botLumS / botLumN : mean,
        outerBrightFrac: outerBrightFrac, skinLum: skinLum, symmetry: symmetry
      },
      dhash: dhash,
      hist64: hist64,
      palette: palette
    };

    raw.sceneAuto = classifyScene(raw.scene, raw);
    raw.subtags = detectSubtags(raw);
    _pass.data = data; _pass.w = w; _pass.h = h; _pass.mean = mean; _pass.edgeMean = edgeMean;
    return raw;
  }

  /* ------------------------------------------------------------------ */
  /* Local scene classifier (pure heuristics, no network)                */
  /* ------------------------------------------------------------------ */

  function classifyScene(sc, raw) {
    var meanY = sc.meanY, darkFrac = sc.darkFrac, satMean = sc.satMean;
    var pointCount = sc.pointCount, clipHi = sc.clipHi;
    var neon = sc.neonFrac * (0.2 + 0.8 * ramp(120 - meanY, 0, 70));
    var skin = sc.skinRatio, sky = sc.skyRatio, horizon = sc.horizonStrength;
    var bokeh = sc.bokeh, centerWarm = sc.centerWarmSat, ortho = sc.orthoShare;
    var edge = sc.edgeMean, bg = sc.bgEdgeRatio, axis = sc.axisBalance || 0;
    var aspect = sc.skinAspect || 0;
    var skinFit = 0.55 * bell(sc.skinHue, 23, 18) + 0.45 * bell(sc.skinSat, 0.34, 0.18);
    var faceShape = ramp(aspect, 0.40, 0.56) * (1 - ramp(aspect, 1.02, 1.28)); // W/H ~0.56..1.0
    var skinPlaus = ramp(skin, 0.015, 0.06) * (1 - 0.9 * ramp(skin, 0.38, 0.62));
    var faceScore = (typeof sc.faceScore === 'number') ? sc.faceScore : 0;
    var ptTop = (typeof sc.pointTop === 'number') ? sc.pointTop : pointCount;
    var ptBot = (typeof sc.pointBot === 'number') ? sc.pointBot : 0;
    var salConc = (typeof sc.saliencyConc === 'number') ? sc.saliencyConc : 0.33;
    var salStr = (typeof sc.saliencyStrength === 'number') ? sc.saliencyStrength : 1;

    var sc_astro = 0;
    sc_astro += 54 * ramp(62 - meanY, 0, 46);
    sc_astro += 14 * ramp(darkFrac, 0.30, 0.72);
    // v6: stars live in the frame's sky (top 65%) — bottom point lights mean city night, not astro
    sc_astro += 34 * ramp(ptTop, 7, 90);
    sc_astro += 10 * ramp(pointCount, 10, 130) * ramp(ptTop / (pointCount + 1), 0.45, 0.85);
    sc_astro += 16 * ramp(1 - satMean * 4.2, 0, 1);
    sc_astro += 10 * (sc.hasHorizon ? 0 : 1);
    sc_astro += 12 * (1 - ramp(clipHi, 0.004, 0.05));
    sc_astro += 8 * (1 - ramp(neon, 0.0002, 0.004));
    sc_astro -= 42 * (1 - ramp(ptTop, 1, 9)); // stars required
    sc_astro -= 18 * ramp(ptBot / (pointCount + 1), 0.40, 0.78);
    sc_astro -= 46 * ramp(skin, 0.02, 0.09);
    sc_astro -= 34 * ramp(satMean, 0.16, 0.42);
    sc_astro -= 30 * ramp(centerWarm, 0.04, 0.2);
    sc_astro -= 16 * ramp(edge, 6, 20);

    var sc_night = 0;
    sc_night += 40 * ramp(108 - meanY, 0, 68);
    sc_night += 16 * ramp(darkFrac, 0.22, 0.62);
    sc_night += 34 * ramp(neon, 0.02, 0.14);
    sc_night += 22 * ramp(clipHi, 0.003, 0.045);
    sc_night += 14 * ramp(sc.stdY, 42, 82);
    sc_night += 12 * ramp(sc.brightFrac, 0.004, 0.045);
    sc_night += 14 * ramp(sc.hueEntropy, 0.5, 0.82) * ramp(neon, 0.02, 0.1);
    // v6: city lights gather near the bottom / horizon
    sc_night += 12 * ramp(ptBot, 4, 40) * ramp(neon, 0.008, 0.06) + 8 * ramp(ptBot, 6, 50) * ramp(sc.brightFrac, 0.01, 0.05);
    sc_night -= 30 * ramp(skin, 0.05, 0.16);
    sc_night -= 22 * ramp(centerWarm, 0.35, 0.6) * (1 - ramp(neon, 0.03, 0.1));
    sc_night -= 18 * ramp(ortho * (1 - ramp(neon, 0.02, 0.08)), 0.6, 0.85);
    sc_night -= 22 * ramp(meanY, 115, 160);

    var sc_portrait = 0;
    sc_portrait += 58 * skinPlaus * (0.55 + 0.45 * skinFit) * (0.35 + 0.65 * faceShape);
    sc_portrait += 16 * faceScore; // v6: eye-band / hair contrast face confidence
    sc_portrait += 14 * bell(sc.skinCx, 0.5, 0.26) * bell(sc.skinCy, 0.40, 0.22);
    sc_portrait += 14 * ramp(sc.skinClusterShare, 0.50, 0.92) * faceShape;
    sc_portrait += 8 * ramp(bokeh, 1.4, 3.6);
    sc_portrait += 8 * ramp(sc.warmMidRatio, 0.08, 0.35);
    sc_portrait += 6 * ramp(sc.centerSharpShare, 0.45, 0.85);
    sc_portrait += 4 * ramp(sc.skinBBoxFill, 0.3, 0.62);
    sc_portrait -= 26 * ramp(sky, 0.30, 0.60);
    sc_portrait -= 26 * ramp(centerWarm, 0.38, 0.64) * (1 - ramp(skin, 0.075, 0.12));
    sc_portrait -= 26 * ramp(sc.brightFrac, 0.025, 0.075) * (1 - ramp(skin, 0.075, 0.12));
    sc_portrait -= 18 * ramp(meanY, 165, 215);
    sc_portrait -= 16 * ramp(neon, 0.03, 0.12);
    sc_portrait -= 14 * ramp(0.28 - faceScore, 0, 0.28) * (1 - ramp(skin, 0.3, 0.5));

    var sc_landscape = 0;
    sc_landscape += 44 * ramp(sky, 0.08, 0.34);
    sc_landscape += 28 * ramp(horizon, 1.25, 3.0) * (0.4 + 0.6 * ramp(sc.horizonSpan, 0.3, 0.75));
    sc_landscape += 14 * ramp(sc.hueEntropy, 0.32, 0.72);
    sc_landscape += 13 * ramp(sc.greenRatio + sc.blueRatio, 0.12, 0.5);
    sc_landscape += 10 * (1 - ramp(bokeh, 1.9, 3.6));
    sc_landscape += 8 * ramp(edge, 4, 14);
    sc_landscape += 5 * ramp(sc.warmMidRatio + sc.greenRatio, 0.15, 0.45);
    sc_landscape -= 26 * ramp(skin, 0.10, 0.26) * (1 - 0.35 * faceShape);
    sc_landscape -= 22 * ramp(centerWarm, 0.3, 0.55);
    sc_landscape -= 14 * ramp(neon, 0.04, 0.14);
    sc_landscape -= 20 * ramp(ortho, 0.68, 0.9) * ramp(axis, 0.35, 0.7);

    var sc_arch = 0;
    sc_arch += 44 * ramp(ortho, 0.40, 0.76);
    sc_arch += 16 * ramp(sc.straightShare, 0.10, 0.30);
    sc_arch += 12 * ramp(edge, 5, 16);
    sc_arch += 14 * ramp(axis, 0.25, 0.65);
    sc_arch += 10 * (1 - ramp(satMean, 0.24, 0.52));
    sc_arch += 8 * (1 - ramp(bokeh, 2.0, 4.2));
    sc_arch += 6 * ramp(sc.horizonSpan, 0.3, 0.7);
    sc_arch -= 30 * ramp(skin, 0.08, 0.2);
    sc_arch -= 30 * ramp(centerWarm, 0.2, 0.45);
    sc_arch -= 22 * ramp(sc.greenRatio, 0.15, 0.42);
    sc_arch -= 16 * ramp(sc.hueEntropy, 0.42, 0.64);
    sc_arch -= 14 * ramp(sc.darkFrac, 0.3, 0.6);

    var sc_food = 0;
    sc_food += 50 * ramp(centerWarm, 0.06, 0.34);
    sc_food += 18 * ramp(sc.centerOuterSat, 1.06, 1.65);
    sc_food += 16 * ramp(bokeh, 1.7, 4.2);
    sc_food += 14 * ramp(sc.centerContrast, 14, 58);
    sc_food += 8 * ramp(meanY, 70, 140);
    sc_food += 14 * ramp(sc.brightFrac, 0.02, 0.09);
    sc_food += 8 * ramp(salConc, 0.34, 0.66) * ramp(salStr, 1.5, 3.2);
    sc_food -= 36 * ramp(skin, 0.07, 0.14);
    sc_food -= 18 * ramp(skin, 0.04, 0.10) * skinFit;
    sc_food -= 26 * ramp(sky, 0.14, 0.4);
    sc_food -= 22 * ramp(ortho, 0.52, 0.8) * ramp(axis, 0.4, 0.7);
    sc_food -= 14 * ramp(sc.greenRatio, 0.35, 0.65);
    sc_food -= 18 * ramp(sc.greenRatio, 0.2, 0.5) * ramp(bokeh, 2.5, 5);

    var sc_macro = 0;
    sc_macro += 42 * ramp(bokeh, 2.2, 6.0);
    sc_macro += 22 * (1 - ramp(bg, 0.55, 1.05));
    sc_macro += 20 * ramp(sc.centerContrast, 16, 62);
    sc_macro += 12 * ramp(sc.centerSharpShare, 0.5, 0.9);
    sc_macro += 8 * ramp(meanY, 80, 160);
    sc_macro += 14 * ramp(sc.greenRatio, 0.25, 0.6) * ramp(bokeh, 2, 5);
    sc_macro += 6 * ramp(sc.straightShare, 0.08, 0.22);
    sc_macro += 9 * ramp(salConc, 0.36, 0.70) * ramp(salStr, 1.6, 3.4);
    sc_macro -= 40 * ramp(centerWarm, 0.12, 0.36);
    sc_macro -= 34 * ramp(skin, 0.085, 0.16);
    sc_macro -= 26 * ramp(sky, 0.14, 0.4);
    sc_macro -= 22 * ramp(ortho, 0.52, 0.8);

    var sc_street = 22;
    sc_street += 14 * ramp(skin, 0.01, 0.06) * (1 - 0.6 * ramp(skin, 0.22, 0.42));
    sc_street += 10 * ramp(edge, 6, 17);
    sc_street += 10 * ramp(ortho, 0.28, 0.55);
    sc_street += 8 * ramp(sc.hueEntropy, 0.35, 0.7);
    sc_street += 4 * ramp(neon, 0.01, 0.06);
    sc_street += 8 * ramp(sc.marginRatio, 0.85, 1.35);
    sc_street += 5 * ramp(sc.centerWarmSat, 0.02, 0.12);
    sc_street += 10 * ramp(ortho, 0.45, 0.75) * ramp(sky, 0.25, 0.65) * ramp(skin, 0.01, 0.05);
    sc_street += 14 * ramp(sky, 0.3, 0.6) * ramp(ortho, 0.5, 0.8);
    sc_street -= 18 * ramp(bokeh, 3.0, 6.0);
    sc_street -= 12 * ramp(skin, 0.25, 0.45);

    var scores = {
      portrait: sc_portrait, landscape: sc_landscape, night: sc_night, astro: sc_astro,
      arch: sc_arch, food: sc_food, macro: sc_macro, street: sc_street
    };

    var T = 9.5;
    var maxS = -1e9, id;
    for (var i = 0; i < GENRE_ORDER.length; i++) {
      var k = GENRE_ORDER[i];
      if (scores[k] > maxS) { maxS = scores[k]; id = k; }
    }
    var sumE = 0, exps = {};
    for (var j = 0; j < GENRE_ORDER.length; j++) {
      var kk = GENRE_ORDER[j];
      var ev = Math.exp((scores[kk] - maxS) / T);
      exps[kk] = ev; sumE += ev;
    }
    var probs = {};
    for (var m = 0; m < GENRE_ORDER.length; m++) probs[GENRE_ORDER[m]] = exps[GENRE_ORDER[m]] / sumE;

    var top = id;
    var conf = probs[top];
    if (top !== 'street' && conf < 0.36) {
      // mixed / low-confidence scenes fall back to street-snap
      var others = 0;
      for (var o = 0; o < GENRE_ORDER.length; o++) {
        var ok = GENRE_ORDER[o];
        if (ok !== 'street' && probs[ok] > others) others = probs[ok];
      }
      top = 'street';
      conf = Math.max(probs.street, 1 - others);
    }
    return { genre: top, conf: Math.round(clamp(conf, 0, 0.99) * 100), probs: probs, scores: scores };
  }

  /* ------------------------------------------------------------------ */
  /* v3 auto sub-tags (max 4 per photo)                                  */
  /* ------------------------------------------------------------------ */

  function detectSubtags(raw) {
    if (!raw || !raw.scene) return [];
    var sc = raw.scene, ex = raw.exposure || {}, sh = raw.sharp || {}, co = raw.color || {}, wb = raw.wb || {};
    var sa = raw.sceneAuto || {}, cp = raw.composition || {};
    var meanY = sc.meanY || 0, darkFrac = sc.darkFrac || 0, stdY = sc.stdY || 0;
    var spread = ex.spread != null ? ex.spread : 0;
    var cands = [];
    function add(label, strength) { if (strength > 0.24) cands.push({ label: label, s: strength }); }

    // 1. 역광 — 상대적으로 밝은 배경 vs 어두운 중앙 피사체
    var bl = sc.backlight || 0, oLum = sc.outerLum != null ? sc.outerLum : meanY, cLum = sc.centerLum != null ? sc.centerLum : meanY;
    if (bl > 24 && oLum > 80) add('역광', clamp((bl - 24) / 36, 0, 1) + 0.4);
    else if (sc.skinLum != null && sc.skinLum < 72 && bl > 14) add('역광', 0.6);

    // 2. 황금시간대 — 따뜻한 중간톤 + 따뜻한 색조 + 중간 밝기
    var golden = ramp(sc.warmMidRatio || 0, 0.13, 0.28) * ((sc.warmRatio || 0) >= 0.35 || wb.tone === 'warm' ? 1 : 0.45) *
      ramp(meanY, 55, 90) * (1 - ramp(meanY, 198, 232)) * (1 - ramp(darkFrac, 0.35, 0.65));
    if (sa.genre !== 'night' && sa.genre !== 'astro') add('황금시간대', golden);

    // 3. 블루아워 — 차가운 파랑 + 중저 휘도
    var bluehour = ramp(sc.blueRatio || 0, 0.28, 0.60) * ramp(110 - meanY, 0, 55) * (wb.rbDev < -0.04 ? 1 : 0) *
      (1 - ramp(sc.neonFrac || 0, 0.08, 0.20)) * (1 - ramp(ex.clipHi || 0, 0.03, 0.15));
    add('블루아워', bluehour);

    // 4. 고대비
    add('고대비', Math.max(ramp(stdY, 58, 78), ramp(spread, 0.72, 0.9)));

    // 5. 저조도
    add('저조도', Math.max(ramp(52 - meanY, 0, 32), (sa.genre === 'night' || sa.genre === 'astro') ? 0.55 : 0));

    // 6. 은하수/별점광원 (어두운 하늘 + 점광원; 푸른 도시 야경은 제외)
    var pts = sc.pointCount || 0;
    add('은하수/별점광원', ramp(pts, 10, 90) * ramp(70 - meanY, 0, 40) * (1 - ramp(sc.blueRatio || 0, 0.2, 0.45)) * 1.15 + (sa.genre === 'astro' ? 0.35 : 0));

    // 7. 얕은 심도(보케)
    add('얕은 심도(보케)', ramp(sc.bokeh || 0, 2.8, 5.5) * (0.55 + 0.45 * ramp(sc.centerSharpShare || 0, 0.55, 0.9)));

    // 8. 대칭 구도
    add('대칭 구도', ramp(sc.symmetry || 0, 0.91, 0.975) * (1 - ramp(cp.lrDiff || 0, 0.06, 0.22)));

    // 9. 수평 기울기
    if (sc.hasLine) add('수평 기울기', ramp(sc.tiltDeg || 0, 1.0, 5.0));

    // 10. 하늘 넓음
    add('하늘 넓음', ramp(sc.skyRatio || 0, 0.30, 0.55));

    // 11. 녹지/자연
    add('녹지/자연', ramp(sc.greenRatio || 0, 0.14, 0.36));

    // 12. 네온/야간 조명
    add('네온/야간 조명', ramp(sc.neonFrac || 0, 0.12, 0.30) * ramp(115 - meanY, 0, 55) * (1 - ramp(sc.greenRatio || 0, 0.3, 0.6)));

    // 13. 피부톤 검출 (얼굴 크기의 피부 클러스터)
    var skinOK = (sc.skinRatio || 0) <= 0.32 && (sc.skinAspect || 0) >= 0.35 && (sc.skinAspect || 0) <= 1.35 &&
      (sc.skinClusterShare || 0) >= 0.45 && sc.skinLum != null && sc.skinLum >= 55 && sc.skinLum <= 215 &&
      (sc.faceScore == null || sc.faceScore >= 0.30);
    if (skinOK) add('피부톤 검출', ramp(sc.skinRatio || 0, 0.03, 0.10) * (0.78 + 0.32 * (sc.faceScore != null ? sc.faceScore : 0.6)));

    // 14. 흔들림 주의 — 초점이 낮고 방향성 흔들림 정황 (v6: 중앙 모션블러 이방성 함께 판정)
    var fScore = logMap(sh.lapBlend || 0, 0.95, 3.15);
    var aniso = Math.abs(Math.log2(((sh.gyE || 0) + 1) / ((sh.gxE || 0) + 1)));
    var anisoC = (typeof sh.centerAniso === 'number') ? sh.centerAniso : 0;
    add('흔들림 주의', Math.max(ramp(55 - fScore, 0, 35), ramp(Math.max(aniso, anisoC * 0.9), 1.25, 2.5) * ramp(72 - fScore, 0, 42)));

    cands.sort(function (a, b) { return b.s - a.s; });
    var out = [], seen = {};
    for (var i = 0; i < cands.length && out.length < 4; i++) {
      if (seen[cands[i].label]) continue;
      seen[cands[i].label] = true;
      out.push(cands[i].label);
    }
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* v3 burst / similar-shot grouping                                    */
  /* ------------------------------------------------------------------ */

  var POP4 = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];

  function hammingHex(a, b) {
    if (!a || !b || a.length !== b.length) return 64;
    var d = 0;
    for (var i = 0; i < a.length; i++) {
      var x = parseInt(a.charAt(i), 16) ^ parseInt(b.charAt(i), 16);
      if (x) d += POP4[x & 15];
    }
    return d;
  }

  function histCosine(a, b) {
    if (!a || !b || a.length !== 64 || b.length !== 64) return 0;
    var dot = 0, na = 0, nb = 0;
    for (var i = 0; i < 64; i++) {
      var av = a[i] || 0, bv = b[i] || 0;
      dot += av * bv; na += av * av; nb += bv * bv;
    }
    if (!na || !nb) return 0;
    return dot / Math.sqrt(na * nb);
  }

  /* Compare two raw records (needs v3 dhash + hist64). */
  function shotSimilarity(a, b) {
    if (!a || !b) return { dist: 64, cos: 0, similar: false };
    var da = a.dhash, db = b.dhash;
    if (!da || !db) return { dist: 64, cos: 0, similar: false };
    var dist = hammingHex(da, db);
    var cos = histCosine(a.hist64, b.hist64);
    var similar = (dist <= 10 && cos >= 0.86) || (dist <= 6 && cos >= 0.72) || (dist <= 3 && cos >= 0.55);
    // v6: same-scene guard — a burst shares exposure & framing, so a large exposure
    // jump or a different aspect ratio means another shot, not another frame.
    if (similar) {
      var ma = a.exposure && a.exposure.mean, mb = b.exposure && b.exposure.mean;
      if (typeof ma === 'number' && typeof mb === 'number' && Math.abs(ma - mb) > 36) similar = false;
      if (a.w && a.h && b.w && b.h) {
        var ra = a.w / a.h, rb = b.w / b.h;
        if (Math.abs(ra - rb) > 0.16 * Math.max(ra, rb)) similar = false;
      }
    }
    return { dist: dist, cos: Math.round(cos * 1000) / 1000, similar: similar };
  }

  /* Weighted burst ranking (v6): inside one burst the differences are focus precision,
   * motion blur, highlight/shadow clipping and noise — weight those sub-items directly. */
  function burstSubScore(scores, group, key, fallback) {
    if (!scores) return fallback;
    var g = scores.subs && scores.subs[group];
    if (!g || !g.items) return fallback;
    for (var i = 0; i < g.items.length; i++) if (g.items[i].key === key) return g.items[i].score;
    return fallback;
  }
  function burstScore(scores) {
    if (!scores) return 0;
    var total = scores.total || 0, sharp = scores.sharp || 0, exp = scores.exposure || 0;
    var focus = burstSubScore(scores, 'sharp', 'focus', sharp);
    var micro = burstSubScore(scores, 'sharp', 'micro', sharp);
    var shake = burstSubScore(scores, 'sharp', 'shake', 80);
    var hi = burstSubScore(scores, 'exposure', 'hi', exp);
    var lo = burstSubScore(scores, 'exposure', 'lo', exp);
    var meanI = burstSubScore(scores, 'exposure', 'mean', exp);
    return 0.52 * total + 0.12 * sharp + 0.06 * exp + 0.12 * focus + 0.06 * micro + 0.05 * shake + 0.03 * hi + 0.02 * lo + 0.02 * meanI;
  }

  /* Group similar/burst photos. items: [{id, raw, scores}].
   * Greedy clustering against each cluster representative (no chaining).
   * Returns groups with size ≥ 2, sorted by first appearance: [{ ids, bestId, size }]. */
  function groupBursts(items) {
    var clusters = [];
    (items || []).forEach(function (it, idx) {
      var raw = it.raw;
      if (!raw || !raw.dhash) return;
      var joined = false;
      for (var c = 0; c < clusters.length; c++) {
        if (shotSimilarity(clusters[c].repRaw, raw).similar) {
          clusters[c].items.push(it);
          joined = true;
          break;
        }
      }
      if (!joined) clusters.push({ repRaw: raw, items: [it] });
    });
    var groups = [];
    clusters.forEach(function (cl) {
      if (cl.items.length < 2) return;
      var best = cl.items[0], bestSc = -1;
      for (var i = 0; i < cl.items.length; i++) {
        var sc = burstScore(cl.items[i].scores);
        if (sc > bestSc + 1e-9) { bestSc = sc; best = cl.items[i]; }
      }
      groups.push({ ids: cl.items.map(function (x) { return x.id; }), bestId: best.id, size: cl.items.length });
    });
    return groups;
  }

  /* ------------------------------------------------------------------ */
  /* Sub-metric scoring (strict, pro-calibrated)                         */
  /* ------------------------------------------------------------------ */

  function subItem(key, label, score, rawText, note) {
    return { key: key, label: label, score: Math.round(clamp(score, 0, 100)), raw: rawText, note: note };
  }
  function bandNote(score, hi, mid, low) { return score >= 82 ? hi : (score >= 60 ? mid : low); }

  function subSharp(raw, genreId) {
    var sh = raw.sharp, g = GENRES[genreId], ex = raw.exposure;
    var v7 = raw.vision || null;
    var exifS = (raw.exif && raw.exif.found) ? raw.exif : null;
    var exT = exifS ? (exifS.exposureTime || 0) : 0;
    var exA = exifS ? (exifS.fNumber || 0) : 0;
    var exIso = exifS ? (exifS.iso || 0) : 0;
    var exFoc = exifS ? (exifS.focalLength35 || exifS.focalLength || 0) : 0;
    var items = [];

    // 1) Laplacian variance (noise-adjusted) — core focus sharpness
    var focusScore = logMap(sh.lapBlend, 0.95, 3.15);
    items.push(subItem('focus', '라플라시안 초점', focusScore,
      '분산 ' + fmtInt(sh.lapBlend) + ' (중앙 ' + fmtInt(sh.centerVar) + ' · 3분할 ' + fmtInt(sh.thirdVar) + ')',
      bandNote(focusScore,
        '핵심 영역이 매우 또렷해요',
        focusScore >= 60 ? '무난히 선명 · 미세 디테일은 아쉬움' : '약간 소프트 — 흔들림/초점 재확인',
        '흔들림·초점 문제 의심 → 셔터속도 1/초점거리 이상, 초점 영역 재확인')));

    // 2) Tenengrad (Sobel) edge energy, noise-corrected
    var edgeScore = logMap(sh.edgeStrength != null ? sh.edgeStrength : sh.edgeMean, 0.8, 2.1);
    items.push(subItem('edge', '소벨 에지 강도', edgeScore,
      '에지 ' + f1(sh.edgeStrength != null ? sh.edgeStrength : sh.edgeMean) + ' · 텐그라드 ' + fmtInt(sh.tenengrad),
      bandNote(edgeScore,
        '윤곽선이 강하고 쨍해요',
        edgeScore >= 60 ? '윤곽은 괜찮지만 아주 선명하진 않아요' : '윤곽이 부드러워요 — 조리개를 한 단계 조이기',
        '윤곽 정보가 거의 없어요 — 초점 미스/흔들림 확인')));

    // 3) micro contrast (mean |Laplacian| / 4 in the centre)
    var microScore = clamp((sh.microContrast - 0.8) / (5.5 - 0.8) * 100, 0, 100);
    items.push(subItem('micro', '마이크로콘트라스트', microScore,
      '미세 대비 ' + f1(sh.microContrast) + ' 레벨',
      bandNote(microScore,
        '질감이 살아 있어요',
        microScore >= 60 ? '질감이 다소 부족해요 — 선예도(샤프닝) 소량 추가 여지' : '질감이 약해요 — 흔들림·저해상도·노이즈 확인',
        '질감이 사라졌어요 — 흔들림·저해상도·노이즈 확인')));

    // 4) subject separation / bokeh (genre-aware)
    var sepRaw, sepScore, sepNote;
    var b = sh.bokeh;
    if (g.sep === 'bokeh') {
      sepScore = ramp(b, 1.25, 5.2) * 100;
      sepRaw = '중앙/외곽 선명도비 ' + f1(b) + ' (외곽 분산 ' + fmtInt(sh.outerVar) + ')';
      sepNote = bandNote(sepScore,
        '피사체와 배경 분리가 좋아요 (배경 보케)',
        sepScore >= 55 ? '배경 분리가 보통 — 조리개를 더 열어 보세요' : '배경이 피사체와 비슷하게 선명해요 → 조리개 개방·피사체에 더 가까이',
        '배경 분리 거의 없음 → 얕은 심도로 재촬영 권장');
    } else if (g.sep === 'deep') {
      sepScore = b <= 2.3 ? 100 - ramp(b, 0.25, 0.6) * 25 : 100 - ramp(b, 2.3, 5.0) * 85;
      sepRaw = '중앙/외곽 선명도비 ' + f1(b) + ' (외곽 분산 ' + fmtInt(sh.outerVar) + ')';
      sepNote = bandNote(sepScore,
        '프레임 전체 심도(선명도)가 균일해요',
        sepScore >= 60 ? '심도가 다소 얕아 주변부가 흐려요' : '가장자리가 많이 흐려요 → 조리개를 조여(f/8~f/11) 전체 선명도 확보',
        '중앙만 선명하고 배경이 뭉개짐 → 풍경/건축은 조리개를 조이세요');
    } else {
      sepScore = clamp(88 - Math.abs(b - 1.6) * 16, 45, 95);
      sepRaw = '중앙/외곽 선명도비 ' + f1(b);
      sepNote = '스냅은 심도보다 순간 포착이 중요 — 피사체에 초점이 맞았는지 확인';
    }
    // v7: saliency-based background separation / bokeh quality (subject mask vs background)
    if (v7 && v7.saliency) {
      var vs = v7.saliency;
      var q; // 0..100 — per-genre expectation of what the background should do
      var useQ = true;
      if (g.sep === 'bokeh') q = vs.bokehQ * 100;
      else if (g.sep === 'deep') { useQ = false; q = 0; }
      else q = clamp(0.6 * vs.bokehQ * 100 + 0.4 * ramp(vs.subjectSharp, 9, 44) * 100, 0, 100);
      if (useQ) sepScore = clamp(0.72 * sepScore + 0.28 * q, 0, 100);
      sepRaw += ' · 피사체 주의집중 ' + Math.round(vs.salScore) + ' · 배경 선명도 ' + f1(vs.bgMag) + ' vs 피사체 ' + f1(vs.subjectSharp) + ' · 보케품질 ' + Math.round(vs.bokehQ * 100);
      if (g.sep === 'bokeh' && vs.bokehQ >= 0.68) sepNote = '주피사체가 살아 있고 배경이 부드럽게 분리돼요 (보케 품질 ' + Math.round(vs.bokehQ * 100) + ')'; 
      else if (g.sep === 'bokeh' && vs.bokehQ < 0.45) sepNote = '배경에 선이 많아 피사체 분리가 약해요 → 조리개 개방·배경 단순한 곳으로';
    }
    // v7 EXIF aperture depth expectation
    if (exA > 0) {
      if (g.sep === 'bokeh') {
        if (exA <= 2.8 && b < 1.7) sepScore = clamp(sepScore + 5, 0, 100);
        else if (exA >= 8 && b < 1.6) sepScore = clamp(sepScore - 8, 0, 100);
        else if (exA <= 2.8 && b >= 1.7) sepScore = clamp(sepScore + 3, 0, 100);
      } else if (g.sep === 'deep') {
        if (exA >= 5.6 && exA <= 13) sepScore = clamp(sepScore + 4, 0, 100);
        else if (exA <= 2.8 && b > 2.2) sepScore = clamp(sepScore - 6, 0, 100);
      }
    }
    items.push(subItem('sep', '피사체 분리(보케·심도)', sepScore, sepRaw, sepNote));

    // 5) directional shake / motion-blur estimate: only meaningful when the frame is soft
    // (sharp frames naturally have directional edges: horizon, buildings).
    // v6: compare the centre-region anisotropy with the global one — a smeared subject
    // in the middle shows up even when the rest of the frame has crisp lines.
    var anisoG = Math.abs(Math.log2((sh.gyE + 1) / (sh.gxE + 1)));
    var cGx = (typeof sh.centerGxE === 'number') ? sh.centerGxE : sh.gxE;
    var cGy = (typeof sh.centerGyE === 'number') ? sh.centerGyE : sh.gyE;
    var anisoC = (typeof sh.centerAniso === 'number') ? sh.centerAniso : Math.abs(Math.log2((cGy + 1) / (cGx + 1)));
    var aniso = Math.max(anisoG * 0.85, anisoC);
    var ratioXY = (cGy + 1) / (cGx + 1);
    var blurFactor = clamp(1 - focusScore / 74, 0, 1);
    var softC = clamp(1 - focusScore / 92, 0, 1);
    var motionConf = clamp((anisoC - 1.15) / 0.75, 0, 1) * softC;
    var shakePen = clamp((aniso - 0.8) / 1.4, 0, 1) * blurFactor * 70 + motionConf * 70;
    var shakeScore = clamp(100 - shakePen, 30, 100);
    var shakeNote;
    if (softC <= 0.08) shakeNote = '선명한 프레임 — 방향성 에너지 차이는 장면 특성(수평선·건물 등)';
    else if (anisoC >= 1.35 && softC >= 0.20 && anisoC >= anisoG * 0.55) shakeNote = '중앙 방향성 모션블러 의심(에너지 편향 ' + Math.round(sh.shake * 100) + '%) → 셔터속도 1/250 이상·손떨림 보정·연사 재촬영';
    else shakeNote = bandNote(shakeScore,
      '방향성 흔들림 거의 없음',
      shakeScore >= 60 ? '방향 선호가 다소 강해요 — 흔들림인지 장면 특성인지 확인' : '한 방향으로 퍼진 듯해요 → 손떨림 보정·셔터속도 확인',
      '강한 방향성 흔들림 의심 → 삼각대/더 빠른 셔터로 재촬영');
    // v7: EXIF shutter — handheld rule 1/(35mm 환산 초점거리), tripod long-exposure tolerance
    if (exT > 0) {
      var handLimit = 1 / Math.max(20, exFoc || 50);
      if (exT >= 0.5) {
        if (softC < 0.35) { shakeScore = Math.max(shakeScore, 82); shakeNote = 'EXIF 장노출 ' + exShutterText(exifS) + ' — 삼각대 촬영 전제로 손떨림 판정 완화'; }
        else shakeNote = 'EXIF 장노출 ' + exShutterText(exifS) + ' — 삼각대 미사용 시 흔들림 위험, 선명도 확인 필요';
      } else if (exT > handLimit) {
        var overRatio = exT / handLimit;
        var handPen = clamp((overRatio - 1) / 3, 0, 1) * (softC > 0.15 ? 16 : 5);
        shakeScore = clamp(shakeScore - handPen, 25, 100);
        shakeNote = 'EXIF 셔터 ' + exShutterText(exifS) + ' < 1/' + Math.round(1 / handLimit) + 's(핸드헬드 임계' + (exFoc ? ' · ' + Math.round(exFoc) + 'mm' : '') + ')' + (softC > 0.15 ? ' — 흔들림 위험, 셔터 2스탑 빠르게·삼각대' : ' — IBIS로 버텼지만 한계 근접');
      }
    }
    items.push(subItem('shake', '방향성 흔들림 추정', shakeScore,
      '중앙 Y/X 에너지비 ' + f1(Math.max(ratioXY, 1 / ratioXY)) + ' · 전체 편향 ' + Math.round(sh.shake * 100) + '%' + (typeof sh.centerOrientShare === 'number' ? ' · 방향 집중 ' + pct(sh.centerOrientShare, 0) : ''),
      shakeNote));

    var silS = (raw.style && raw.style.silhouette) || 0;
    if (silS >= 0.45) {
      // silhouette: judge the outline/contour instead of flat dark interior detail
      var contour = clamp(60 + (edgeScore - 45) * 0.55, 55, 94);
      focusScore = Math.max(focusScore, contour);
      microScore = Math.max(microScore, 58);
      sepScore = Math.max(sepScore, 80);
      items[0].score = Math.round(focusScore);
      items[2].score = Math.round(microScore);
      items[3].score = Math.round(sepScore);
      items[0].note = '실루엣 윤곽 기준 — 어두운 윤곽선의 에지가 또렷해요';
    }
    var score = 0.40 * focusScore + 0.22 * edgeScore + 0.16 * microScore + 0.12 * sepScore + 0.10 * shakeScore;
    // veiling glare from clipped highlights steals detail
    var glareGrace = Math.max(silS, (raw.style && raw.style.highContrast) || 0);
    if (ex.clipHi > 0.06 && glareGrace < 0.45) score -= Math.min(26, (ex.clipHi - 0.06) * 180);
    // v7: high-ISO noise tolerance — a deliberate ISO 3200+ night exposure is allowed more grain
    var isoTol = 0;
    if (exIso >= 1600) isoTol = Math.min(2.2, Math.log2(exIso / 800) * 0.6) * ((ex.darkFrac > 0.15 || g.tone.lowKey) ? 1 : 0.35);
    if (sh.noiseSigma > 4 + isoTol) score -= Math.min(14, (sh.noiseSigma - 4 - isoTol) * 2.6);
    // v6: a soft frame whose centre is strongly directional is motion blur — a real defect
    // on top of plain softness (isotropic defocus keeps anisoC low).
    if (softC > 0.20 && anisoC > 1.35 && glareGrace < 0.45) score -= Math.min(10, (anisoC - 1.35) * 6 * softC);
    score = clamp(score, 0, 100);
    return { score: score, items: items, isoTol: Math.round(isoTol * 100) / 100 };
  }

  function subExposure(raw, genreId) {
    var ex = raw.exposure, g = GENRES[genreId], tone = g.tone;
    var st = raw.style || {};
    var sil = st.silhouette || 0, hc = st.highContrast || 0, hk = st.highKey || 0, lk = st.lowKey || 0;
    var protectHi = Math.max(sil, hc, hk * 0.85);
    var protectLo = Math.max(sil, hc, lk * 0.85);
    var v7 = raw.vision || null;
    var exifE = (raw.exif && raw.exif.found) ? raw.exif : null;
    var exIso = exifE ? (exifE.iso || 0) : 0;
    var exT = exifE ? (exifE.exposureTime || 0) : 0;
    var items = [];

    // 1) mean luminance: highest near the centre of the genre-appropriate range
    var meanScore;
    var ideal = (tone.meanLo + tone.meanHi) / 2, half = (tone.meanHi - tone.meanLo) / 2;
    var dMean = Math.abs(ex.mean - ideal);
    if (dMean <= half * 0.4) meanScore = 100;
    else if (dMean <= half) meanScore = 100 - ((dMean - half * 0.4) / (half * 0.6)) * 18;
    else meanScore = 82 - (dMean - half) * (ex.mean < ideal ? tone.decayLo : tone.decayHi) * 1.25;
    if (lk >= 0.45) {
      var lkMean = clamp(100 - Math.max(0, Math.abs(ex.mean - 34) - 14) * 1.15, 0, 100);
      meanScore = Math.max(meanScore, lkMean);
    }
    if (hk >= 0.45) {
      var hkMean = clamp(100 - Math.max(0, Math.abs(ex.mean - 208) - 18) * 1.2, 0, 100);
      meanScore = Math.max(meanScore, hkMean);
    }
    meanScore = clamp(meanScore, 0, 100);
    items.push(subItem('mean', '평균 휘도 적정성', meanScore,
      '평균 ' + Math.round(ex.mean) + ' · 권장 ' + tone.meanLo + '–' + tone.meanHi + (lk >= 0.45 ? ' · 로우키 의도 톤' : '') + (hk >= 0.45 ? ' · 하이키 의도 톤' : ''),
      bandNote(meanScore,
        '밝기 균형이 좋아요',
        meanScore >= 60 ? (ex.mean < tone.meanLo ? '다소 어두워요 → 노출 +0.3~0.7EV 고려' : '다소 밝아요 → 노출 -0.3~0.7EV 고려') : (ex.mean < tone.meanLo ? '많이 어두워요 → 노출 +0.7~1.0EV 또는 ISO 상향' : '많이 밝아요 → 노출 -0.7~1.0EV'),
        ex.mean < tone.meanLo ? '심한 저노출 → 노출 +1.0EV 이상' : '심한 과노출 → 노출 -1.0EV 이상')));

    // 2) zone distribution
    var zones = ex.zoneFrac;
    var midZone = 0;
    var zStart = tone.lowKey ? 1 : 2;
    for (var z = zStart; z <= 7; z++) midZone += zones[z];
    var zoneMidHi = tone.zoneMidHi != null ? tone.zoneMidHi : tone.midZoneLo + 0.18;
    var zoneScore = clamp(100 * (0.62 * ramp(midZone, 0.30, zoneMidHi) + 0.38 * ramp(ex.zoneEntropy, tone.zoneEntLo || 0.35, tone.zoneEntHi || 0.88)), 0, 100);
    if (tone.zoneMidHi != null) zoneScore = clamp(100 * (0.58 * ramp(midZone, 0.03, zoneMidHi) + 0.42 * ramp(ex.zoneEntropy, tone.zoneEntLo || 0.35, tone.zoneEntHi || 0.88)), 0, 100);
    // intentional high-key / high-contrast tonal separation is rewarded, not penalised
    if (hk >= 0.5) zoneScore = Math.max(zoneScore, 86);
    if (hc >= 0.55) zoneScore = Math.max(zoneScore, 80);
    items.push(subItem('zone', '존 시스템 분포', zoneScore,
      '중간톤 영역 ' + pct(midZone, 0) + ' · 계조 균형 ' + pct(ex.zoneEntropy, 0) + (hk >= 0.5 ? ' · 하이키 의도 톤' : '') + (hc >= 0.55 ? ' · 고대비 톤 분리' : ''),
      bandNote(zoneScore,
        '계조가 고르게 퍼져 있어요 (존 3~8)',
        zoneScore >= 60 ? '계조가 한쪽에 몰려 있어요 → 대비/그림자 조정' : '계조가 평평하거나 뭉쳤어요 → 대비 +10~15, 그림자·하이라이트 복구',
        '존 분포가 무너졌어요 — 노출 재설정 권장')));

    // 3) dynamic range (astro uses p99.5 because stars occupy <2% of pixels)
    var pTop = tone.p995 ? ex.p995 : ex.p98;
    var rangeBasis = (pTop - ex.p02) / 255;
    var rangeLo = tone.rangeLo || 0.22, rangeTgt = tone.spreadTarget;
    var rangeScore = clamp(100 * (rangeBasis - rangeLo) / (rangeTgt - rangeLo), 0, 100);
    // deliberate low-key / high-key / silhouette simply have a narrower or one-sided range
    if (sil >= 0.45 || hk >= 0.5 || lk >= 0.5) rangeScore = Math.max(rangeScore, 78);
    var drTxt = '';
    if (v7 && v7.tonal) {
      var drLo = tone.lowKey ? 0.8 : 1.0, drHi = tone.lowKey ? 2.8 : 3.4;
      if (tone.p995) { drLo = 0.8; drHi = 3.2; }
      var drScore = 100 * ramp(v7.tonal.drStops, drLo, drHi);
      rangeScore = clamp(0.85 * rangeScore + 0.15 * drScore, 0, 100);
      if (sil >= 0.45 || hk >= 0.5 || lk >= 0.5) rangeScore = Math.max(rangeScore, 78);
      drTxt = ' · DR ' + f1(v7.tonal.drStops) + '스톱(p1–p99.5)';
    }
    items.push(subItem('range', '유효 다이내믹 레인지', rangeScore,
      'p02–p' + (tone.p995 ? '99.5' : '98') + ' ' + Math.round(ex.p02) + '–' + Math.round(pTop) + ' (' + pct(rangeBasis, 0) + ') · 표준편차 ' + Math.round(ex.std) + drTxt,
      bandNote(rangeScore,
        '어두운 면부터 밝은 면까지 폭이 넓어요',
        rangeScore >= 60 ? '레인지가 조금 좁아요 → 대비 +10~15·화이트/블랙 조정' : '계조 폭이 좁아 밋밋해요 → 대비 +15, RAW 현상 권장',
        '레인지가 매우 좁아요 — 안개/과노출/저노출 확인')));

    // 4) highlight clipping — protected for silhouette / high-key / high-contrast
    var hiGrace = tone.clipHiGrace + protectHi * 0.30;
    var hiScore;
    if (protectHi >= 0.45) hiScore = clamp(100 - Math.max(0, ex.clipHi - hiGrace) / 0.34 * 100, 55, 100);
    else hiScore = clamp(100 - Math.max(0, ex.clipHi - hiGrace) / 0.052 * 100, 0, 100);
    var hiProtTxt = protectHi >= 0.45 ? ' · 의도된 톤(실루엣/하이키/고대비)으로 클리핑 감점 면제' : '';
    items.push(subItem('hi', '하이라이트 클리핑', hiScore,
      '≥250 픽셀 ' + pct(ex.clipHi, 2) + hiProtTxt,
      bandNote(hiScore,
        '하이라이트가 살아 있어요',
        hiScore >= 60 ? '하이라이트가 일부 날아갔어요 → 노출 -0.3~-0.7EV' : '하이라이트 ' + pct(ex.clipHi) + ' 날아감 → 노출 -0.7~-1.0EV, 하이라이트 복구',
        '하이라이트 대량 손실(' + pct(ex.clipHi) + ') → 노출 -1.3EV 이상·재촬영')));

    // 5) shadow clipping — protected for silhouette / low-key / high-contrast
    var loGrace = tone.clipLoGrace + protectLo * 0.34;
    var loScore;
    if (protectLo >= 0.45) loScore = clamp(100 - Math.max(0, ex.clipLo - loGrace) / (tone.lowKey ? 0.42 : 0.36) * 100, 55, 100);
    else loScore = clamp(100 - Math.max(0, ex.clipLo - loGrace) / (tone.lowKey ? 0.42 : 0.13) * 100, 0, 100);
    var loProtTxt = protectLo >= 0.45 ? ' · 의도된 톤(실루엣/로우키/고대비)으로 클리핑 감점 면제' : '';
    items.push(subItem('lo', '섀도우 클리핑', loScore,
      '≤4 픽셀 ' + pct(ex.clipLo, 2) + loProtTxt,
      bandNote(loScore,
        '어두운 부분도 정보가 남아 있어요',
        loScore >= 60 ? '어두운 부분 일부가 뭉개졌어요 → 그림자 +20~30' : '섀도우 ' + pct(ex.clipLo) + ' 뭉개짐 → 노출 +0.5EV 또는 그림자 +40',
        '암부 대량 손실(' + pct(ex.clipLo) + ') → 노출 +1EV·HDR/재촬영')));

    // 5b) v7 highlight / shadow rolloff — clipping area + gradation smoothness
    var rollScore = 82, rollRaw = '롤오프 데이터 없음 (v7 분석 필요)';
    if (v7 && v7.tonal) {
      var vt = v7.tonal;
      var rHiN = protectHi >= 0.45 ? Math.max(vt.rollHi, 0.55) : vt.rollHi;
      var rLoN = protectLo >= 0.45 ? Math.max(vt.rollLo, 0.55) : vt.rollLo;
      rollScore = clamp(100 * (0.55 * rHiN + 0.45 * rLoN), 0, 100);
      rollRaw = '하이라이트 롤오프 ' + pct(rHiN, 0) + ' (≥253 클립 ' + pct(vt.clipHiArea, 2) + ' · 날카로움 ' + pct(vt.harshHi, 0) + ') · 섀도우 롤오프 ' + pct(rLoN, 0) + ' (≤2 클립 ' + pct(vt.clipLoArea, 2) + ')';
      if (vt.clipHiArea >= 0.03 && protectHi < 0.45) rollScore = clamp(rollScore - Math.min(22, (vt.clipHiArea - 0.02) * 500), 0, 100);
    }
    items.push(subItem('roll', '하이라이트·섀도우 롤오프', rollScore, rollRaw,
      bandNote(rollScore,
        '클립 없이 계조가 부드럽게 이어져요',
        rollScore >= 60 ? '하이라이트/섀도우 경계가 조금 급해요 → 하이라이트 -15~25, 그림자 +10~20' : '계조가 날카롭게 끊겨요 → 하이라이트 -30 · 그림자 +25 · HDR/RAW 현상',
        '롤오프가 무너졌어요 — 노출 재설정·RAW 현상 권장')));

    /* 5c) v8 human perception: OKLab perceptual contrast, shadow/highlight detail, artificial HDR */
    var percepScoreE = 78, percepRaw = '인간 시각 지각 대비 데이터 없음 (v8 분석 필요)', percepNote = '지각 대비 판정 건너뜀';
    var humE = (v7 && v7.human) ? v7.human : null;
    if (humE && humE.percep) {
      var pr = humE.percep;
      percepScoreE = pr.percepScore;
      percepRaw = 'L* 평균 ' + f1(pr.meanL) + ' · 지각 폭 ' + pr.spreadL + ' (p05–p95 ' + pr.p05 + '–' + pr.p95 + ') · 암부 뭉침 ' + pct(pr.shadowCrush, 1) + ' · 명부 클립 ' + pct(pr.hiClip, 1) + ' · 인위적 HDR ' + Math.round(pr.hdrArtif * 100) + '%';
      percepNote = bandNote(percepScoreE,
        '인간 눈에 자연스러운 명암 폭 — 암부·명부 디테일이 살아 있어요',
        percepScoreE >= 55 ? '지각 대비가 조금 좁거나 인위적 톤 기색이 있어요 → 하이라이트/그림자 균형과 채도를 자연 범위로' : '지각 대비가 부족하거나 과하게 밀어 올렸어요 → 그림자·하이라이트 복구, 채도 완화',
        '인위적인 HDR·과채도 느낌 — 자연스러운 롤오프로 되돌리세요');
    }
    items.push(subItem('percep', '지각 명암·대비 (OKLab, 인간 시각)', percepScoreE, percepRaw, percepNote));

    // 6) dark noise estimate (v7: EXIF high-ISO tolerance)
    var noiseEst = ex.darkNoise;
    var isoTolE = 0;
    if (exIso >= 1600) isoTolE = Math.min(2.2, Math.log2(exIso / 800) * 0.6) * ((ex.darkFrac > 0.15 || tone.lowKey) ? 1 : 0.35);
    var noiseScore = clamp(100 - Math.max(0, noiseEst - 1.6 - isoTolE) * 8.5, 0, 100);
    var noiseTolTxt = isoTolE > 0.05 ? ' · EXIF ISO ' + exIso + ' 허용치 +' + f1(isoTolE) + 'σ' : '';
    items.push(subItem('noise', '암부 노이즈 추정', noiseScore,
      'σ≈' + f1(ex.noiseSigma) + ' · 색노이즈 ' + f1(ex.chromaNoise) + noiseTolTxt,
      bandNote(noiseScore,
        '노이즈가 적어 깨끗해요',
        noiseScore >= 60 ? '노이즈가 약간 보여요 → 노이즈 리덕션 -10~20' : '암부 노이즈 높음(추정 σ ' + f1(noiseEst) + ') → 노이즈 리덕션·셔터스피드 조정·ISO 낮추기',
        '노이즈가 심해요(σ ' + f1(noiseEst) + ') → ISO 낮추고 노출 확보 후 현상')));

    // 7) backlight / subject-vs-background exposure balance (v5: silhouette protected)
    var scn = raw.scene || {};
    var bl = scn.backlight || 0;
    var cLum = scn.centerLum != null ? scn.centerLum : ex.mean;
    var oLum = scn.outerLum != null ? scn.outerLum : ex.mean;
    var blScore = 100, blNote;
    if (sil >= 0.45) {
      blScore = 94;
      blNote = '실루엣 의도 역광 — 어두운 윤곽과 밝은 배경의 대비를 프로 구도로 보호했어요 (중앙 ' + Math.round(cLum) + ' vs 배경 ' + Math.round(oLum) + ')';
    } else if (tone.lowKey && oLum < 95) {
      blNote = '저조도 장면 — 중앙이 어두워도 자연스러워요 (중앙 ' + Math.round(cLum) + ' vs 배경 ' + Math.round(oLum) + ')';
    } else if (bl > 20 && oLum > 80) {
      blScore = clamp(100 - (bl - 20) * 2.3 - Math.max(0, 80 - cLum) * 0.6, 0, 100);
      blNote = bandNote(blScore,
        '역광 기색이지만 피사체 노출이 잘 잡혀 있어요',
        blScore >= 60 ? '역광 기색 — 중앙 피사체가 배경보다 어두워요 → 노출 +0.3~0.7EV·그림자 보정' : '역광으로 피사체 언더익스포저 (중앙 ' + Math.round(cLum) + ' vs 배경 ' + Math.round(oLum) + ') → 노출 +0.7~1.0EV, 그림자 +35, 하이라이트 복구',
        '강한 역광으로 피사체가 뭉갰어요 → 노출 브래킷·HDR 재촬영');
    } else if (bl < -45 && cLum > 190) {
      blScore = clamp(100 - (-bl - 45) * 1.6, 0, 100);
      blNote = '중앙이 배경보다 많이 밝아요 — 스포트라이트·플래시 과다 여부 확인';
    } else {
      blNote = '피사체와 배경 노출 밸런스가 좋아요 (중앙 ' + Math.round(cLum) + ' vs 배경 ' + Math.round(oLum) + ')';
    }
    var blRaw = '중앙 ' + Math.round(cLum) + ' vs 배경 ' + Math.round(oLum) + ' · 차이 ' + (bl > 0 ? '+' : '') + Math.round(bl) +
      (scn.skinLum != null ? ' · 피부 ' + Math.round(scn.skinLum) : '');
    items.push(subItem('backlight', '역광·피사체 노출 밸런스', blScore, blRaw, blNote));

    var wts = tone.lowKey
      ? { mean: 0.13, zone: 0.08, range: 0.12, hi: 0.11, lo: 0.09, noise: 0.14, backlight: 0.07, roll: 0.12, percep: 0.14 }
      : { mean: 0.17, zone: 0.10, range: 0.15, hi: 0.13, lo: 0.07, noise: 0.07, backlight: 0.06, roll: 0.11, percep: 0.14 };
    var baseEx = wts.mean * meanScore + wts.zone * zoneScore + wts.range * rangeScore +
      wts.hi * hiScore + wts.lo * loScore + wts.noise * noiseScore + wts.backlight * blScore + wts.roll * rollScore;
    var score = (humE && humE.percep) ? (baseEx + wts.percep * percepScoreE) : (baseEx / 0.86);
    return { score: clamp(score, 0, 100), items: items };
  }

  function subComposition(raw, genreId) {
    var cp = raw.composition;
    var items = [];
    var c30 = raw.comp30;
    if (c30 && c30.byKey) {
      var k = c30.byKey;
      var stS = c30.structure, bal = c30.balance, hyg = c30.hygiene, spc = c30.space;
      // asymmetric-but-weight-balanced frames count as balanced (symmetry is only a bonus)
      var weightBal = (k.weight_lr + k.weight_tb) / 2;
      bal = Math.max(bal, weightBal * 0.92);
      // 1) structure: best grid alignment (thirds / golden / diagonal / spiral / frame / leading lines)
      items.push(subItem('structure', '구조 정렬 (3분할·황금비·대각·리딩라인)', stS,
        '구조 최고 ' + c30.strengths[0].label + ' ' + c30.strengths[0].score + ' · 차선 ' + c30.strengths[1].label + ' ' + c30.strengths[1].score + ' · 30지표 중 최고',
        bandNote(stS,
          '피사체가 ' + c30.strengths[0].label.toLowerCase() + ' 구도에 well 놓였어요',
          stS >= 55 ? '구도 축이 어느 정도 보여요 → 크롭으로 교점에 더 가깝게' : '뚜렷한 구도 축이 없어요 → 주제를 3분할·황금비 교점에 배치',
          '구도 중심이 흩어졌어요 — 크롭으로 주제를 교점에 몰아 보세요')));
      items.push(subItem('balance', '시각 무게·대칭 균형', bal,
        '좌우 무게 ' + k.weight_lr + ' · 상하 ' + k.weight_tb + ' · 좌우 대칭 ' + k.sym_lr + ' · 상하 대칭 ' + k.sym_tb,
        bandNote(bal,
          '좌우·상하 무게와 대칭이 안정적이에요',
          bal >= 55 ? '약간 쭐렸어요 → 반대쪽 여백·요소로 균형 보완' : '무게 쭐림이 커요 → 크롭·구도 재배치 권장',
          '무게가 크게 치우쳤어요')));
      items.push(subItem('hygiene', '프레임 정리 (기울기·모서리·잘림·여백)', hyg,
        '수평 ' + k.horizon_tilt + ' · 수직원근 ' + k.vertical_persp + ' · 모서리 ' + k.corner_distraction + ' · 잘림 ' + k.edge_touch + ' · 헤드룸 ' + k.headroom + ' · 바닥 ' + k.floor_space,
        bandNote(hyg,
          '수평·모서리·여백이 깔끔하게 정리됐어요',
          hyg >= 55 ? '기울기·모서리·여백 중 아쉬운 항목이 있어요 → 구도 30지표 개선 TOP 3 확인' : '프레임 정리가 부족해요 — 수평 보정·가장자리 크롭부터',
          '기울기·잘림·모서리 방해가 커요')));
      items.push(subItem('space', '공간·깊이·리듬 (여백·레이어·시선)', spc,
        '여백 ' + k.negative_space + ' · 깊이 ' + k.depth_layers + ' · 리듬 ' + k.rhythm_pattern + ' · 리드룸 ' + k.lead_room + ' · 분리 ' + k.subject_bg_sep,
        bandNote(spc,
          '여백·깊이·리드룸이 살아 있는 구도예요',
          spc >= 55 ? '공간 활용에 다듬을 부분이 있어요 — 구도 30지표 참고' : '화면이 빽빽하거나 평면적이에요 → 여백·전경 요소로 공간 만들기',
          '공간·깊이감이 부족해요')));
      // v7: Hough-lite edge-angle histogram tilt + saliency anchor
      var v7c = raw.vision || null;
      var houghScore = 78, houghRaw = 'Hough-lite 데이터 없음 (v7 분석 필요)', houghNote = '기울기 정밀 판정 건너뜀';
      if (v7c && v7c.tilt) {
        var vt = v7c.tilt;
        houghScore = vt.axis === 'none' ? 84 : clamp(100 - vt.deg * 11, 8, 100);
        houghRaw = vt.axis === 'none' ? '뚜렷한 수평·수직 에지 없음 (신뢰 ' + pct(vt.conf, 0) + ')' : '수평 ' + f1(vt.hDeg) + '°(신뢰 ' + pct(vt.hConf, 0) + ') · 수직 ' + f1(vt.vDeg) + '°(신뢰 ' + pct(vt.vConf, 0) + ') · 채택 ' + (vt.axis === 'h' ? '수평' : '수직') + ' ' + f1(vt.deg) + '°';
        houghNote = vt.axis === 'none' ? '기준선이 불명확해 중립 처리' : (vt.deg >= 2.5 ? (vt.signed > 0 ? '시계' : '반시계') + ' 방향 ' + f1(vt.deg) + '° 기울어짐 → ' + (vt.signed > 0 ? '반시계' : '시계') + ' ' + f1(vt.deg) + '° 회전 보정' : (vt.deg >= 0.8 ? '미세 기울기 ' + f1(vt.deg) + '° → 회전 보정 권장' : '수평·수직이 반듯해요 (Hough-lite 정밀)'));
      }
      items.push(subItem('hough', '수평·수직 정밀 기울기 (Hough-lite)', houghScore, houghRaw, houghNote));
      var salScoreC = 80, salRaw = 'Saliency 데이터 없음 (v7 분석 필요)', salNote = '주피사체 집중도 판정 건너뜀';
      if (v7c && v7c.saliency) {
        var vs = v7c.saliency;
        salScoreC = vs.salScore;
        salRaw = '주피사체 (' + Math.round(vs.cx * 100) + '%, ' + Math.round(vs.cy * 100) + '%) · 집중도 ' + Math.round(vs.conc * 100) + '% · 주의집중 강도 ' + f1(vs.strength) + ' · 교점 적합 ' + Math.round(vs.anchorFit * 100) + '%';
        salNote = bandNote(salScoreC, '주피사체에 시선이 자연스럽게 모여요 (Saliency 맵)', salScoreC >= 55 ? '주피사체가 조금 흩어져 보여요 → 크롭으로 교점에 집중' : '시선이 머물 주제가 약해요 → 주피사체를 키우고 배경 정리', '주피사체가 불분명해요 — 피사체 강조 재촬영');
      }
      items.push(subItem('salience', '주피사체 Saliency 집중도', salScoreC, salRaw, salNote));
      /* v8 human visual perception: gaze weighting + negative space / edge clipping */
      var humC = (v7c && v7c.human) ? v7c.human : null;
      var score;
      if (humC && humC.space) {
        var sp = humC.space, gz = humC.gaze || sp;
        var gazeScoreC = gz.gazeScore != null ? gz.gazeScore : 78;
        var spaceScoreC = sp.spaceScore != null ? sp.spaceScore : 78;
        items.push(subItem('humangaze', '시선 유도·주체 가중 (인간 시각)', gazeScoreC,
          '주피사체–배경 밝기차 ' + f1(sp.subjectContrast || 0) + ' · 분리비 ' + f2(sp.sepRatio || 0) + ' · 유도선 정렬 ' + pct(sp.leadingShare || 0, 0) + ' · 배경 정리 ' + f1(sp.bgClutter || 0),
          bandNote(gazeScoreC,
            '주피사체에 시선이 먼저 닿아요 (밝기차·유도선·분리)',
            gazeScoreC >= 55 ? '주피사체가 배경에 조금 묻혀요 → 밝기·선명도 차를 키우고 배경을 정리하세요' : '시선이 갈 곳이 약해요 → 주피사체를 키우고 유도선(도로·빛줄기)을 활용해 보세요',
            '주피사체와 배경이 분리되지 않아요 — 강조·재촬영')));
        items.push(subItem('humanspace', '여백·프레임 잘림 (인간 시각)', spaceScoreC,
          '여백 비율 ' + pct(sp.negSpace || 0, 0) + ' · 가장자리 접촉 ' + pct(sp.edgeClip || 0, 0) + (sp.headCut ? ' · 상단 잘림' : '') + (sp.sideCut ? ' · 좌우 접촉' : '') + ' · 여백 적합 ' + Math.round(sp.spaceFit || 0),
          bandNote(spaceScoreC,
            '여백과 프레임 정리가 자연스러워요',
            spaceScoreC >= 55 ? '피사체가 가장자리에 걸리거나 여백이 치우쳤어요 → 반 발짝 뒤로 / 크롭으로 숨 쉴 공간 확보' : '피사체가 프레임에 걸려 답답해요 → 반 발짝 뒤로 물러나 여백을 확보하세요',
            '여백이 없고 피사체가 잘렸어요 — 프레이밍 재조정')));
        score = 0.30 * stS + 0.13 * bal + 0.15 * hyg + 0.10 * spc + 0.08 * houghScore + 0.08 * salScoreC + 0.08 * gazeScoreC + 0.08 * spaceScoreC;
      } else {
        score = 0.36 * stS + 0.15 * bal + 0.17 * hyg + 0.12 * spc + 0.10 * houghScore + 0.10 * salScoreC;
      }
      return { score: clamp(score, 0, 100), items: items };
    }
    // legacy v4 raw without comp30 (saved records): fall back to the v4 formula
    var thirdsScore = clamp((cp.thirdRatio - 0.85) / (2.0 - 0.85), 0, 1) * 100;
    items.push(subItem('thirds', '삼분할 교점 집중도', thirdsScore,
      '3분할/전체 에지비 ' + f2(cp.thirdRatio) + ' · ' + (cp.anchorWhere === 'thirds' ? '교점 배치' : '중앙 우세'),
      bandNote(thirdsScore, '피사체가 삼분할 교점에 잘 놓였어요', thirdsScore >= 55 ? '교점 집중이 보통 — 크롭으로 1/3 지점에 배치하면 좋아요' : '주요 피사체가 삼분할 교점에서 벗어나 있어요 → 크롭해 교점(1/3 지점)에 배치', '구도 축이 없어요 → 피사체를 1/3 교점에 두고 재촬영')));
    var centerScoreRaw = clamp((cp.centerRatio - 0.85) / (2.3 - 0.85), 0, 1) * 100;
    var centerScore = cp.anchorWhere === 'thirds' && thirdsScore > centerScoreRaw ? thirdsScore * 0.82 : centerScoreRaw;
    items.push(subItem('center', '중앙·황금비 집중', centerScore, '중앙/전체 에지비 ' + f2(cp.centerRatio), cp.anchorWhere === 'thirds' && thirdsScore >= 55 ? '삼분할 교점 배치 — 중앙 집중은 낮지만 의도된 구도' : bandNote(centerScore, '중앙 집중 구도가 또렷해요', centerScore >= 55 ? '중앙 집중이 보통이에요' : '중앙에 뚜렷한 주제가 없어요 → 피사체를 중앙 또는 황금비 지점에 배치', '시선이 머물 주제가 불분명해요 — 프레이밍 재조정')));
    var lrScore = 100 - Math.max(0, cp.lrDiff - 0.12) * 160;
    var tbScore = 100 - Math.max(0, cp.tbDiff - 0.30) * 95;
    var balanceScore = clamp(0.6 * lrScore + 0.4 * tbScore, 0, 100);
    items.push(subItem('balance', '좌우·상하 무게 균형', balanceScore, '좌:우 ' + Math.round(cp.leftShare * 100) + ':' + Math.round((1 - cp.leftShare) * 100) + ' · 상하 차이 ' + pct(cp.tbDiff, 0), bandNote(balanceScore, '시각적 무게가 안정적이에요', balanceScore >= 60 ? '약간 쭐려 있어요 → 반대쪽 여백·요소로 균형 보완' : '좌우/상하 쭐림이 커요 → 반대쪽 여백을 살리거나 크롭으로 균형', '무게가 크게 치우쳤어요 — 구도 재배치 권장')));
    var tiltScore = cp.hasLine ? clamp(100 - cp.tiltDeg * 8.5, 8, 100) : 76;
    var dirTxt = cp.tiltSigned > 0 ? '오른쪽(시계 방향)' : (cp.tiltSigned < 0 ? '왼쪽(반시계)' : '없음');
    items.push(subItem('tilt', '수평·수직 기울기', tiltScore, (cp.hasLine ? '기울기 ' + f1(cp.tiltDeg) + '° · ' + dirTxt : '뚜렷한 기준선 미검출 (중립 76)') + ' · 선명한 축선 ' + pct(cp.peakShare, 0), cp.hasLine && cp.tiltDeg >= 1.2 ? (cp.tiltDeg >= 3 ? '수평/수직선이 ' + dirTxt + '으로 약 ' + f1(cp.tiltDeg) + '° 기울어졌어요 → ' + (cp.tiltSigned > 0 ? '반시계' : '시계') + ' ' + f1(cp.tiltDeg) + '° 회전 보정' : '미세한 기울기 ' + f1(cp.tiltDeg) + '° → 회전 보정 권장') : '수평·수직이 반듯해요'));
    var marginScore = clamp(100 - Math.max(0, cp.marginRatio - 1.02) * 130, 0, 100);
    items.push(subItem('margin', '여백 정리(가장자리)', marginScore, '가장자리/내부 에지비 ' + f2(cp.marginRatio), bandNote(marginScore, '가장자리가 깔끔해 시선이 피사체로 모여요', marginScore >= 60 ? '가장자리에 약간 산만한 요소가 있어요 → 가장자리 크롭 정리' : '가장자리가 산만해요(에지비 ' + f2(cp.marginRatio) + ') → 크롭 권장', '가장자리에 방해 요소가 많아요 → 과감히 크롭')));
    var anchorScore = Math.max(thirdsScore, centerScore * 0.94);
    var score2 = 0.32 * anchorScore + 0.26 * balanceScore + 0.24 * tiltScore + 0.18 * marginScore;
    return { score: clamp(score2, 0, 100), items: items };
  }

  /* v5 감성·무드: measurable proxies for mood, drama, light and subject story. */
  function subMood(raw, genreId) {
    var ex = raw.exposure, sc = raw.scene || {}, co = raw.color || {}, wb = raw.wb || {}, sh = raw.sharp || {};
    var st = raw.style || {};
    var c30 = raw.comp30, k = (c30 && c30.byKey) || null;
    var items = [];
    var spread = ex.spread || 0, stdY = ex.std || 0;
    // 1) dramatic tonal separation
    var dramaRaw = clamp(0.55 * ramp(spread, 0.35, 0.92) + 0.45 * ramp(stdY, 32, 80), 0, 1);
    if (st.highContrast > 0.4) dramaRaw = Math.max(dramaRaw, st.highContrast);
    if (st.silhouette > 0.4) dramaRaw = Math.max(dramaRaw, 0.55 + st.silhouette * 0.4);
    var drama = clamp(dramaRaw * 100, 0, 100);
    items.push(subItem('drama', '톤 분리·드라마틱 대비', drama,
      '계조 폭 ' + pct(spread, 0) + ' · 표준편차 ' + Math.round(stdY) +
        (st.highContrast >= 0.4 ? ' · 고대비 톤 분리 보호' : '') + (st.silhouette >= 0.4 ? ' · 실루엣 보호' : ''),
      bandNote(drama, '대비가 살아 있어 드라마틱한 톤이에요', drama >= 55 ? '대비가 보통이에요 → 블랙·화이트 포인트와 대비 +10~15로 톤 분리를 살려 보세요' : '밋밋하고 평평한 톤이에요 → 대비 +15~20, 하이라이트/그림자 분리', '톤이 거의 뭉개져 있어요 — 계조 복구·노출 재설정')));
    // 2) light & atmosphere (silhouette / backlight / golden hour / blue hour / neon / high-low key)
    var light = 30;
    if (st.silhouette > 0.3) light = Math.max(light, 55 + st.silhouette * 45);
    if ((sc.backlight || 0) > 18 && (sc.outerLum || 0) > 85 && st.silhouette <= 0.3) light = Math.max(light, clamp(40 + (sc.backlight || 0) / 2, 0, 85));
    var golden = ramp(sc.warmMidRatio || 0, 0.10, 0.30) * (wb.tone === 'warm' ? 1 : 0.6);
    light = Math.max(light, 30 + golden * 55);
    var blue = ramp(sc.blueRatio || 0, 0.22, 0.55) * ramp(120 - (ex.mean || 0), 0, 60) * (wb.rbDev < -0.03 ? 1 : 0);
    light = Math.max(light, 25 + blue * 65);
    var neon = ramp(sc.neonFrac || 0, 0.05, 0.22) * ramp(120 - (ex.mean || 0), 0, 55);
    light = Math.max(light, 20 + neon * 75);
    if (st.highKey > 0.4) light = Math.max(light, 50 + st.highKey * 40);
    if (st.lowKey > 0.4) light = Math.max(light, 45 + st.lowKey * 40);
    light = clamp(light, 0, 100);
    var lightNote = '빛·분위기 요소가 약해요 — 역광·황금시간·반사광을 활용해 보세요';
    if (light >= 55) lightNote = '빛의 방향이 주제를 살려 줘요';
    if (neon >= 0.5) lightNote = '네온·야간 조명의 분위기가 있네요';
    if (blue >= 0.5) lightNote = '블루아워의 차분한 빛이 좋아요';
    if (golden >= 0.5) lightNote = '따뜻한 골든아워 빛이 살아 있어요';
    if (st.lowKey >= 0.45) lightNote = '로우키의 어둡고 집중된 무드예요';
    if (st.highKey >= 0.45) lightNote = '하이키의 밝고 깨끗한 무드예요';
    if (st.silhouette >= 0.4) lightNote = '실루엣 역광의 빛·대비가 강한 무드예요';
    items.push(subItem('light', '빛·분위기 (역광·골든아워·실루엣)', light,
      '역광 ' + Math.round(sc.backlight || 0) + ' · 따뜻한 중간톤 ' + pct(sc.warmMidRatio || 0, 0) + ' · 네온 ' + pct(sc.neonFrac || 0, 1) + (st.silhouette >= 0.4 ? ' · 실루엣' : '') + (st.highKey >= 0.45 ? ' · 하이키' : '') + (st.lowKey >= 0.45 ? ' · 로우키' : ''),
      lightNote));
    // 3) palette mood
    var palette = clamp(100 - Math.abs((co.satMean || 0) - 0.30) * 140 - Math.max(0, (co.oversatPct || 0) - 0.01) * 1800, 20, 94);
    if ((co.hueTones || 0) >= 3) palette = Math.min(96, palette + 4);
    if (st.monochrome >= 0.6) palette = Math.max(palette, 82);
    items.push(subItem('palette', '색의 감성·팔레트', palette,
      '평균 채도 ' + pct(co.satMean || 0) + ' · 색조 ' + (co.hueTones || 1) + '가지 · 과포화 ' + pct(co.oversatPct || 0, 2) + (st.monochrome >= 0.6 ? ' · 모노크롬' : ''),
      bandNote(palette, '색의 감정이 차분하고 조화로워요', palette >= 55 ? '채도/색조를 조금 다듬으면 감성이 더 또렷해져요' : '색이 밋밋하거나 과해요 → 팔레트를 2~3색으로 정리해 보세요', '색감이 무너져 있어요 — 채도·WB 재조정')));
    // 4) subject story / focus of attention (v7: saliency map + bokeh quality)
    var storyForm = 48;
    if (k) storyForm = 0.5 * k.center + 0.5 * Math.max(k.lead_room, k.thirds_nodes, k.phi_nodes);
    var sep = ramp(sh.bokeh || 0, 1.2, 4.5) * 100;
    var story, storyRaw;
    var v7m = raw.vision || null;
    if (v7m && v7m.saliency) {
      var sm = v7m.saliency;
      story = clamp(0.42 * storyForm + 0.22 * sep + 0.20 * sm.salScore + 0.16 * sm.bokehQ * 100, 0, 100);
      storyRaw = (k ? '중앙/교점 집중 ' + Math.round(storyForm) + ' · ' : '') + '배경 분리(보케비) ' + f1(sh.bokeh || 0) + ' · Saliency 집중 ' + Math.round(sm.salScore) + ' · 보케품질 ' + Math.round(sm.bokehQ * 100);
    } else {
      story = clamp(0.58 * storyForm + 0.42 * sep, 0, 100);
      storyRaw = (k ? '중앙/교점 집중 ' + Math.round(storyForm) + ' · ' : '') + '배경 분리(보케비) ' + f1(sh.bokeh || 0);
    }
    items.push(subItem('story', '주제 집중·스토리텔링', story,
      storyRaw,
      bandNote(story, '주제가 또렷해 시선이 한곳에 모여요', story >= 55 ? '주제가 조금 흐려요 — 피사체를 키우거나 배경을 정리해 보세요' : '주제가 잘 안 보여요 → 피사체에 더 가깝게, 배경 단순화', '무엇을 찍었는지 모호해요 — 주제를 정하고 확실히 담아 보세요')));
    var base = 0.28 * drama + 0.26 * light + 0.22 * palette + 0.24 * story;
    // pro style bonuses (실루엣 / 드라마틱 대비 / 하이·로우키 / 미니멀 / 모노크롬)
    var bonus = 0;
    if (st.silhouette >= 0.4) bonus += Math.min(16, st.silhouette * 16);
    if (st.highContrast >= 0.5) bonus += Math.min(9, st.highContrast * 9);
    if (st.highKey >= 0.45) bonus += Math.min(6, st.highKey * 7);
    if (st.lowKey >= 0.45) bonus += Math.min(6, st.lowKey * 7);
    if (st.minimal >= 0.5) bonus += Math.min(5, st.minimal * 6);
    if (st.monochrome >= 0.6) bonus += 4;
    var score = clamp(base + Math.min(22, bonus), 0, 100);
    return { score: score, items: items, styleBonus: Math.round(Math.min(22, bonus) * 10) / 10 };
  }

  function subColor(raw, genreId) {
    var co = raw.color, g = GENRES[genreId];
    var lk = g.tone.lowKey || 0;
    var v7 = raw.vision || null;
    var vc = (v7 && v7.color) ? v7.color : null;
    var items = [];

    // 1) saturation balance
    var satScore;
    if (co.satMean < 0.04) satScore = 68;
    else if (co.satMean < 0.17) satScore = 48 + 52 * ramp(co.satMean, 0.04, 0.17);
    else if (co.satMean <= 0.44) satScore = 100;
    else satScore = clamp(100 - (co.satMean - 0.44) * 150, 30, 100);
    items.push(subItem('sat', '채도 밸런스', satScore,
      '평균 채도 ' + pct(co.satMean) + ' · 풍부 ' + pct(co.satRich, 0),
      bandNote(satScore,
        '채도가 자연스럽고 알맞아요',
        satScore >= 60 ? (co.satMean < 0.17 ? '채도가 다소 낮아요 → 생동감(vibrance) +10' : '채도가 다소 높아요 → 채도 -10') : (co.satMean < 0.17 ? '채도가 낮아 밋밋해요 → 생동감 +15~20' : '채도가 과해요 → 채도 -15~20'),
        co.satMean < 0.17 ? '색이 거의 없어요 — 흑백 의도가 아니라면 채도 보정' : '과채도 — 채도를 크게 낮추세요')));

    // 2) oversaturation clipping
    var overScore = clamp(100 - Math.max(0, co.oversatPct - 0.002) * 5200, 0, 100);
    items.push(subItem('over', '과포화 클리핑', overScore,
      '과포화 픽셀 ' + pct(co.oversatPct, 2),
      bandNote(overScore,
        '색이 날아간 픽셀이 없어요',
        overScore >= 60 ? '과포화 픽셀이 조금 있어요 → 채도 -8~12' : '과포화 픽셀 ' + pct(co.oversatPct) + ' → 채도 -10~15, HSL 채도 제한',
        '색이 대량으로 날아갔어요 → 채도 대폭 낮춰 재현')));

    // 3) hue harmony / diversity (v7: 60-30-10 + complementary / analogous type)
    var harmonyScore = 36 + 54 * ramp(co.hueEntropy, 0.12, 0.66);
    if (co.hueTones >= 3) harmonyScore += 5;
    harmonyScore = clamp(harmonyScore, 0, 95);
    var harmonyRaw = '색조 ' + (co.hueTones || 1) + '가지 · 엔트로피 ' + pct(co.hueEntropy, 0) + ' · 컬러풀 ' + f1(co.colorfulness);
    if (vc) {
      harmonyScore = clamp(0.50 * harmonyScore + 0.50 * (vc.harmonyTypeScore != null ? vc.harmonyTypeScore : vc.harmonyScore), 0, 100);
      harmonyRaw += ' · 배색 유형 ' + vc.harmonyType + ' (' + vc.harmonyScore + ') · 주색/보조/강조 ' + vc.topShares[0] + '/' + vc.topShares[1] + '/' + vc.topShares[2] + '%';
    }
    items.push(subItem('harmony', '색조 조화·다양성', harmonyScore, harmonyRaw,
      bandNote(harmonyScore,
        '색조가 다양하면서 조화로워요' + (vc ? ' (' + vc.harmonyType + ')' : ''),
        harmonyScore >= 60 ? '색조가 한쪽에 몰려 있어요 — 단색 무드라면 OK, 아니라면 보색/유사색 활용' : '색조가 단조로워요 → 보색/유사색 대비를 의식해 보정',
        '색 정보가 거의 한 가지 톤이에요')));

    // 3b) v7: 60-30-10 colour rule
    var ruleScore = 76, ruleRaw = '배색 분포 데이터 없음 (v7 분석 필요)';
    if (vc) {
      ruleScore = vc.rule6030;
      ruleRaw = '주색 ' + vc.topNames[0] + ' ' + vc.topShares[0] + '% · 보조 ' + vc.topNames[1] + ' ' + vc.topShares[1] + '% · 강조 ' + vc.topNames[2] + ' ' + vc.topShares[2] + '% (60-30-10 목표)';
    }
    items.push(subItem('rule', '60-30-10 배색 균형', ruleScore, ruleRaw,
      bandNote(ruleScore,
        '주색 60 · 보조 30 · 강조 10 배색에 잘 들어요',
        ruleScore >= 60 ? '색 비율이 살짝 치우쳤어요 → 주색을 넓히거나 포인트색을 줄이기' : '색이 고르게 섞여 중심색이 없어요 → 주색 하나를 정하고 포인트색은 10%로',
        '배색 비율이 무너져 색이 산만해요 — 팔레트를 2~3색으로 정리')));

    // 4) skin-tone naturalness (when a face-like skin region is present)
    var hasSkin = co.skinRatio >= 0.02 && co.skinRatio <= 0.35 && raw.scene && raw.scene.skinAspect >= 0.30 && raw.scene.skinAspect <= 1.35 && raw.scene.skinClusterShare >= 0.25 && !(raw.style && raw.style.silhouette >= 0.45);
    var skinScore = 80, skinRaw = '피부톤 미검출 (해당 없음)', skinNote = '인물이 아니면 그대로 통과';
    if (hasSkin) {
      var hueFit = bell(co.skinHue, 23, 18) * 100;
      var satFit = bell(co.skinSat, 0.33, 0.22) * 100;
      skinScore = clamp(0.55 * hueFit + 0.45 * satFit, 0, 100);
      skinRaw = '평균 피부 색조 ' + Math.round(co.skinHue) + '° · 채도 ' + pct(co.skinSat) + ' · 면적 ' + pct(co.skinRatio);
      if (vc && vc.skinVecScore > 0) {
        skinScore = clamp(0.58 * skinScore + 0.42 * vc.skinVecScore, 0, 100);
        skinRaw += ' · 피부 크로마 벡터 Cb ' + vc.skinCb + ' / Cr ' + vc.skinCr + ' (이상 108/150) → 벡터 일치 ' + vc.skinVecScore + '%';
      }
      if (v7 && v7.human && v7.human.colorMood && v7.human.colorMood.skinMemory > 0) {
        skinScore = clamp(0.72 * skinScore + 0.28 * v7.human.colorMood.skinMemory, 0, 100);
        skinRaw += ' · 기억색(OKLab 52°) 일치 ' + v7.human.colorMood.skinMemory + '%';
      }
      skinNote = bandNote(skinScore,
        '피부톤이 자연스러워요',
        skinScore >= 60 ? '피부톤이 약간 치우쳤어요 → 오렌지/마젠타 방향 미세 조정' : '피부톤이 부자연스러워요 → 색조와 채도를 자연 범위로 보정',
        '피부톤이 크게 틀어졌어요 → WB·HSL(오렌지) 재조정');
    }
    items.push(subItem('skin', '피부톤 자연도', skinScore, skinRaw, skinNote));

    // 5) colour cast balance (v7: cast vector + type)
    var gf = raw.wb && raw.wb.wbSrc === 'grayworld' ? 0.5 : 1;
    var castScore = clamp(100 - (Math.max(0, Math.abs(co.castRb) - 0.06 * (1 + lk * 1.5)) * 480 * (1 - lk * 0.6) + Math.max(0, Math.abs(co.castTint) - 0.035 * (1 + lk * 1.5)) * 560 * (1 - lk * 0.6)) * gf, 0, 100);
    var castRaw = 'R/B 편차 ' + f2(co.castRb) + ' · G 틴트 ' + f2(co.castTint);
    if (vc) {
      castScore = clamp(0.55 * castScore + 0.45 * vc.castScore, 0, 100);
      castRaw += ' · 캐스트 ' + vc.castType + ' (크기 ' + f2(vc.castMag) + ') · 중성영역 R/B ' + f2(vc.castRb) + ' · 틴트 ' + f2(vc.castTint);
    }
    items.push(subItem('cast', '컬러 캐스트 균형', castScore, castRaw,
      bandNote(castScore,
        '색 균형이 중립에 가까워요' + (vc ? ' (캐스트: ' + vc.castType + ')' : ''),
        castScore >= 60 ? '색이 한쪽으로 약간 치우쳤어요 → 색온도/틴트 미세 조정' : '컬러 캐스트가 뚜렷해요 → 화이트밸런스 보정',
        '강한 색 치우침 — WB 재설정 필요')));

    /* v8 human perception: OKLab perceptual chroma / over-saturation & artificial HDR tone */
    var humCol = (v7 && v7.human) ? v7.human : null;
    var chromaScore = 80, chromaRaw = '지각 채도 데이터 없음 (v8 분석 필요)', chromaNote = '지각 채도 판정 건너뜀';
    if (humCol && humCol.percep) {
      var pc = humCol.percep;
      var ovEff = pc.overSatEff != null ? pc.overSatEff : pc.overSat;
      chromaScore = clamp(100 - Math.max(0, ovEff - 0.04) * 420 - Math.max(0, pc.meanChroma - 0.13) * 420 - Math.max(0, pc.hdrArtif - 0.35) * 55, 0, 100);
      chromaRaw = 'OKLab 평균 채도 ' + f2(pc.meanChroma) + ' · 과채도 픽셀 ' + pct(ovEff, 1) + ' · 인위적 HDR 지수 ' + Math.round(pc.hdrArtif * 100) + '%' + (pc.prot ? ' · 의도된 톤(실루엣/고대비/하이·로우키)으로 보호' : '');
      chromaNote = bandNote(chromaScore,
        '지각 채도가 자연스러워요 (OKLab 기준)',
        chromaScore >= 55 ? '채도가 약간 과해요 → 생동감 -5~10, 과채도 영역 HSL 채도 제한' : '인위적으로 과채도·HDR 느낌이에요 → 채도 -15~25, 그림자·하이라이트 과압축 해제',
        '색이 인위적으로 과해요 — 채도를 크게 낮추고 자연 롤오프로');
    }
    items.push(subItem('chroma', '지각 채도·인위성 (OKLab, 인간 시각)', chromaScore, chromaRaw, chromaNote));

    var hasChroma = !!(humCol && humCol.percep);
    var base4 = hasChroma
      ? (0.19 * satScore + 0.15 * overScore + 0.14 * harmonyScore + 0.11 * castScore + 0.10 * ruleScore + 0.16 * chromaScore)
      : (0.22 * satScore + 0.18 * overScore + 0.16 * harmonyScore + 0.13 * castScore + 0.11 * ruleScore);
    var score;
    if (hasChroma) score = hasSkin ? (base4 + 0.15 * skinScore) : (base4 / 0.85);
    else score = hasSkin ? (base4 + 0.20 * skinScore) : (base4 / 0.80);
    return { score: clamp(score, 0, 100), items: items };
  }

  function subWb(raw, genreId) {
    var wb = raw.wb;
    var lk = (GENRES[genreId] ? GENRES[genreId].tone.lowKey : 0) || 0;
    var items = [];
    var conf = wb.wbConf * (wb.wbSrc === 'grayworld' ? 0.5 : 1);

    var kScore = clamp(100 - Math.max(0, Math.abs(wb.rbDev) - 0.05 * (1 + lk * 1.5)) * 520 * (1 - lk * 0.6) * conf, 0, 100);
    items.push(subItem('k', '색온도(Gray-world)', kScore,
      '약 ' + fmtK(wb.estK) + ' · R/B 편차 ' + f2(wb.rbDev) + ' (' + (wb.tone === 'warm' ? '따뜻함' : wb.tone === 'cool' ? '차가움' : '중립') + ')',
      bandNote(kScore,
        '색온도가 중립에 가까워요',
        kScore >= 60 ? (wb.rbDev > 0 ? '따뜻한 쪽으로 약간 치우침 → 색온도를 조금 낮추기(쿨하게)' : '차가운 쪽으로 약간 치우침 → 색온도를 조금 높이기(따뜻하게)') :
          (wb.rbDev > 0 ? '따뜻한 쪽(약 ' + fmtK(wb.estK) + ' 느낌)으로 치우침 → 색온도 낮추기(쿨하게)' : '차가운 쪽(약 ' + fmtK(wb.estK) + ' 느낌)으로 치우침 → 색온도 높이기(따뜻하게)'),
        '색온도가 크게 어긋나요 — RAW면 WB 재설정, JPEG면 색온도 보정')));

    var tScore = clamp(100 - Math.max(0, Math.abs(wb.tint) - 0.025 * (1 + lk * 1.5)) * 640 * (1 - lk * 0.6) * conf, 0, 100);
    items.push(subItem('tint', '그린/마젠타 틴트', tScore,
      '틴트 ' + (wb.tint >= 0 ? '+' : '') + f2(wb.tint),
      bandNote(tScore,
        '틴트가 균형 잡혀 있어요',
        tScore >= 60 ? (wb.tint > 0 ? '녹색 틴트 → 마젠타 방향으로 보정' : '마젠타 틴트 → 녹색 방향으로 보정') :
          (wb.tint > 0 ? '녹색 틴트(+' + pct(Math.abs(wb.tint), 0) + ') → 마젠타 방향으로 보정' : '마젠타 틴트(' + pct(Math.abs(wb.tint), 0) + ') → 녹색 방향으로 보정'),
        '틴트가 심하게 틀어졌어요 → 틴트 슬라이더 재설정')));

    var zoneScore, zoneRaw, zoneNote;
    if (wb.zoneCount >= 2) {
      zoneScore = clamp(100 - Math.max(0, wb.zoneRbSpread - 0.03 * (1 + lk * 1.5)) * 420 * (1 - lk * 0.5), 0, 100);
      zoneRaw = '영역별 R/B 차이 ' + f2(wb.zoneRbSpread) + ' (' + wb.zoneCount + '개 영역)';
      zoneNote = bandNote(zoneScore,
        '암부·중간·명부 색온도가 일관돼요',
        zoneScore >= 60 ? '영역별 색온도 차이가 약간 있어요 → 혼합 광원 확인' : '영역별 색온도 차이가 커요 (혼합 광원) → 화이트밸런스 브래킷·영역 선택 보정',
        '혼합 광원으로 색이 갈려요 → 주요 광원 기준으로 WB 통일');
    } else {
      zoneScore = 84; zoneRaw = '영역별 비교 불가 (단일 톤)'; zoneNote = '한 가지 톤이라 영역 일관성 판단을 건너뜀';
    }
    items.push(subItem('zone', '영역 간 색온도 일관성', zoneScore, zoneRaw, zoneNote));

    /* v8 human perception: time-of-day (golden / blue hour · day · night) WB harmony */
    var humW = (raw.vision && raw.vision.human) ? raw.vision.human : null;
    var timeScore = 80, timeRaw = '촬영 시각·시간대 정보 없음 (중립 80)', timeNote = '시간대 추정 불가 — 색온도 조화 판정을 건너뜀';
    var timeLbl = { golden: '골든아워', blue: '블루아워', day: '한낮', night: '야간', unknown: '미상' };
    if (humW && humW.colorMood) {
      var cm = humW.colorMood;
      timeScore = cm.wbHarmony;
      if (cm.timeBand === 'unknown') {
        timeRaw = '시간대 미상 — 촬영 시각 정보가 없어 중립 처리';
        timeNote = 'EXIF 촬영 시각이 없어 시간대별 색온도 조화는 중립으로 둬요';
      } else {
        timeRaw = '시간대 ' + timeLbl[cm.timeBand] + (cm.timeSrc === 'exif' ? ' (EXIF ' + cm.hour + '시)' : ' (장면 추정)') + ' · R/B 편차 ' + f2(wb.rbDev) + ' (권장 ' + (cm.expectWarm >= 0 ? '+' : '') + f2(cm.expectWarm) + ')';
        timeNote = bandNote(timeScore,
          '시간대 빛의 색온도와 잘 맞아요 (' + timeLbl[cm.timeBand] + ')',
          timeScore >= 55 ? '시간대 감성과 색온도가 조금 어긋나요 → ' + (cm.expectWarm > 0 ? '따뜻하게(+200~400K)' : cm.expectWarm < 0 ? '차갑게(-200~400K)' : '중립으로 미세 조정') : '시간대 빛과 색온도가 크게 어긋나요 → ' + timeLbl[cm.timeBand] + ' 감성에 맞게 WB 재조정',
          '색온도가 시간대 조명과 반대 방향이에요 — WB 재설정');
      }
    }
    items.push(subItem('time', '시간대 색온도 조화 (인간 시각)', timeScore, timeRaw, timeNote));

    var score;
    if (humW && humW.colorMood) score = 0.40 * kScore + 0.22 * tScore + 0.18 * zoneScore + 0.20 * timeScore;
    else score = 0.50 * kScore + 0.28 * tScore + 0.22 * zoneScore;
    return { score: clamp(score, 0, 100), items: items };
  }

  function computeSubs(raw, genreId) {
    var genre = GENRES[genreId] ? genreId : 'street';
    var sharp = subSharp(raw, genre);
    var exposure = subExposure(raw, genre);
    var composition = subComposition(raw, genre);
    var color = subColor(raw, genre);
    var wb = subWb(raw, genre);
    var mood = subMood(raw, genre);
    return { sharp: sharp, exposure: exposure, composition: composition, color: color, wb: wb, mood: mood };
  }

  function normalizeWeights(weights) {
    var out = {}, sum = 0;
    for (var i = 0; i < METRICS.length; i++) {
      var m = METRICS[i];
      var v = weights && typeof weights[m] === 'number' && isFinite(weights[m]) ? Math.max(0, weights[m]) : 0;
      out[m] = v; sum += v;
    }
    if (sum <= 0) {
      out = { sharp: 20, exposure: 17, composition: 18, color: 15, wb: 13, mood: 17 };
      sum = 100;
    }
    for (var j = 0; j < METRICS.length; j++) out[METRICS[j]] = out[METRICS[j]] / sum;
    return out;
  }

  /* Additive raw upgrade: v1/v2 records keep every stored value and gain safe
   * defaults for each v3 field that is missing (dhash / hist64 / palette /
   * subtags / backlight balance fields). */
  function normalizeRaw(raw) {
    if (!raw || typeof raw !== 'object') return null;
    if (raw.v === VERSION && raw.scene && raw.sceneAuto && raw.comp30 && ('vision' in raw)) { finalizeHuman(raw); return raw; }
    var r = JSON.parse(JSON.stringify(raw));
    function num(v, d) { return typeof v === 'number' && isFinite(v) ? v : d; }
    var wasV1 = !raw.scene;
    var sh0 = raw.sharp || {}, ex0 = raw.exposure || {}, cp0 = raw.composition || {}, co0 = raw.color || {}, wb0 = raw.wb || {};

    var lapB = num(sh0.lapBlend, num(sh0.lapFocus, (num(sh0.centerVar, 0) + num(sh0.thirdVar, 0)) / 2 || num(sh0.lapGlobal, 0)));
    var centerVar = num(sh0.centerVar, 0);
    var outerVar = num(sh0.outerVar, Math.max(1, centerVar / 1.5));
    var edgeMean = num(sh0.edgeMean, 0);
    var tenengrad = num(sh0.tenengrad, Math.max(0, Math.pow(edgeMean || 2, 1.7)));
    r.sharp = {
      lapGlobal: num(sh0.lapGlobal, lapB), lapFocus: num(sh0.lapFocus, lapB), lapBlend: lapB,
      centerVar: centerVar, thirdVar: num(sh0.thirdVar, lapB), outerVar: outerVar,
      edgeMean: edgeMean, tenengrad: tenengrad,
      edgeStrength: num(sh0.edgeStrength, Math.max(0, Math.sqrt(Math.max(0, tenengrad - 40)))),
      microContrast: num(sh0.microContrast, Math.sqrt(Math.max(0, lapB)) / 4),
      bokeh: num(sh0.bokeh, (centerVar + 2) / (outerVar + 2)),
      shake: num(sh0.shake, 0.1), gxE: num(sh0.gxE, 1), gyE: num(sh0.gyE, 1),
      centerGxE: num(sh0.centerGxE, num(sh0.gxE, 1)), centerGyE: num(sh0.centerGyE, num(sh0.gyE, 1)),
      centerAniso: num(sh0.centerAniso, Math.abs(Math.log2((num(sh0.centerGyE, num(sh0.gyE, 1)) + 1) / (num(sh0.centerGxE, num(sh0.gxE, 1)) + 1)))),
      centerOrientShare: num(sh0.centerOrientShare, 0),
      noiseSigma: num(sh0.noiseSigma, 1.6), noiseVarLap: num(sh0.noiseVarLap, 0),
      noiseSigmaLap: num(sh0.noiseSigmaLap, num(sh0.noiseSigma, 1.6)), noiseSigmaDiff: num(sh0.noiseSigmaDiff, num(sh0.noiseSigma, 1.6))
    };

    var meanY = num(ex0.mean, 0);
    var p02 = num(ex0.p02, num(ex0.p05, 10));
    var p98 = num(ex0.p98, num(ex0.p95, 245));
    var zoneFrac = Array.isArray(ex0.zoneFrac) && ex0.zoneFrac.length === 11 ? ex0.zoneFrac.slice()
      : [0.05, 0.1, 0.15, 0.2, 0.2, 0.15, 0.08, 0.04, 0.02, 0.01, 0];
    r.exposure = {
      mean: meanY, std: num(ex0.std, 30), clipHi: num(ex0.clipHi, 0), clipLo: num(ex0.clipLo, 0),
      p02: p02, p05: num(ex0.p05, Math.round(p02)), p50: num(ex0.p50, Math.round(meanY)),
      p95: num(ex0.p95, Math.round(p98)), p98: p98, p995: num(ex0.p995, p98),
      spread: num(ex0.spread, (p98 - p02) / 255),
      darkFrac: num(ex0.darkFrac, meanY < 60 ? 0.4 : 0.05),
      brightFrac: num(ex0.brightFrac, meanY > 170 ? 0.25 : 0.03),
      zoneEntropy: num(ex0.zoneEntropy, 0.7), zoneFrac: zoneFrac,
      otsuT: num(ex0.otsuT, 128), otsuEta: num(ex0.otsuEta, 0), darkClusterFrac: num(ex0.darkClusterFrac, num(ex0.darkFrac, meanY < 60 ? 0.4 : 0.05)),
      noiseSigma: num(ex0.noiseSigma, 1.6), darkNoise: num(ex0.darkNoise, 1.6), chromaNoise: num(ex0.chromaNoise, 1.2)
    };

    r.composition = {
      thirdRatio: num(cp0.thirdRatio, 1), centerRatio: num(cp0.centerRatio, 1),
      anchorRatio: num(cp0.anchorRatio, num(cp0.thirdRatio, 1)),
      anchorWhere: cp0.anchorWhere || 'center',
      lrDiff: num(cp0.lrDiff, 0.1), tbDiff: num(cp0.tbDiff, 0.1), leftShare: num(cp0.leftShare, 0.5),
      tiltDeg: num(cp0.tiltDeg, 0),
      tiltSigned: num(cp0.tiltSigned, num(cp0.tiltDeg, 0)),
      peakShare: num(cp0.peakShare, 0), peakBin: num(cp0.peakBin, 0), hasLine: !!cp0.hasLine,
      marginRatio: num(cp0.marginRatio, 1), horizonStrength: num(cp0.horizonStrength, 1),
      horizonSpan: num(cp0.horizonSpan, 0), hasHorizon: !!cp0.hasHorizon,
      hStrength: num(cp0.hStrength, num(cp0.horizonStrength, 1)), hCoherence: num(cp0.hCoherence, 0), hDeg: num(cp0.hDeg, 0), hIdx: num(cp0.hIdx, 0),
      vStrength: num(cp0.vStrength, 0), vSpan: num(cp0.vSpan, 0), vCoherence: num(cp0.vCoherence, 0), vDeg: num(cp0.vDeg, 0), vIdx: num(cp0.vIdx, 0)
    };

    var rbDev = num(wb0.rbDev, num(co0.castRb, 0));
    var tint = num(wb0.tint, num(co0.castTint, 0));
    r.color = {
      satMean: num(co0.satMean, 0), satRich: num(co0.satRich, 0), oversatPct: num(co0.oversatPct, 0),
      hueEntropy: num(co0.hueEntropy, 0.3), hueTones: num(co0.hueTones, 2), colorfulness: num(co0.colorfulness, 20),
      skinRatio: num(co0.skinRatio, num(ex0.skinRatio, 0)), skinHue: num(co0.skinHue, 23), skinSat: num(co0.skinSat, 0.3),
      castRb: rbDev, castTint: tint
    };
    r.wb = {
      rM: num(wb0.rM, 128), gM: num(wb0.gM, 128), bM: num(wb0.bM, 128),
      rbDev: rbDev, tint: tint, wbConf: num(wb0.wbConf, 0.8),
      estK: num(wb0.estK, 6500), tone: wb0.tone || 'neutral', wbSrc: wb0.wbSrc || 'neutral',
      zoneRbSpread: num(wb0.zoneRbSpread, 0), zoneRbMean: num(wb0.zoneRbMean, rbDev), zoneCount: num(wb0.zoneCount, 1)
    };

    if (wasV1) {
      r.scene = {
        meanY: meanY, stdY: r.exposure.std, darkFrac: r.exposure.darkFrac, brightFrac: r.exposure.brightFrac, clipHi: r.exposure.clipHi,
        satMean: r.color.satMean, neonFrac: 0, colorfulness: r.color.colorfulness, pointCount: 0, pointPeaks: 0,
        skyRatio: 0, horizonStrength: r.composition.horizonStrength, horizonSpan: 0, hasHorizon: r.composition.hasHorizon,
        greenRatio: 0, blueRatio: 0, warmRatio: 0, warmMidRatio: 0, hueEntropy: r.color.hueEntropy,
        skinRatio: r.color.skinRatio, skinCx: 0.5, skinCy: 0.5, skinBBoxW: 0, skinBBoxH: 0, skinAspect: 0, skinClusterShare: 0, skinBBoxFill: 0,
        skinHue: r.color.skinHue, skinSat: r.color.skinSat, bokeh: r.sharp.bokeh, centerOuterSat: 1, centerWarmSat: 0, centerContrast: 20,
        centerSharpShare: 0.5, orthoShare: 0.2, straightShare: 0.1, edgeMean: r.sharp.edgeMean, bgEdgeRatio: 1, marginRatio: r.composition.marginRatio,
        axisBalance: 0.2, tiltDeg: r.composition.tiltDeg, hasLine: r.composition.hasLine, gxE: r.sharp.gxE, gyE: r.sharp.gyE,
        centerLum: meanY, outerLum: meanY, backlight: 0, outerBrightFrac: 0, skinLum: null, symmetry: 0
      };
      r.sceneAuto = { genre: 'street', conf: 0, probs: {}, scores: {}, legacy: true };
      r._legacy = true;
    } else {
      var s0 = raw.scene || {};
      r.scene = Object.assign({}, s0);
      r.scene.centerLum = num(s0.centerLum, meanY);
      r.scene.outerLum = num(s0.outerLum, meanY);
      r.scene.backlight = num(s0.backlight, 0);
      r.scene.outerBrightFrac = num(s0.outerBrightFrac, 0);
      r.scene.skinLum = (typeof s0.skinLum === 'number') ? s0.skinLum : null;
      r.scene.symmetry = num(s0.symmetry, 0);
      if (!r.sceneAuto || !r.sceneAuto.genre || !GENRES[r.sceneAuto.genre]) {
        r.sceneAuto = { genre: 'street', conf: 0, probs: {}, scores: {} };
      }
    }
    // v6 additive scene defaults (v5 records upgrade transparently)
    var s6 = r.scene;
    function num6(v, d) { return typeof v === 'number' && isFinite(v) ? v : d; }
    if (s6) {
      s6.pointTop = num6(s6.pointTop, num6(s6.pointCount, 0));
      s6.pointBot = num6(s6.pointBot, 0);
      s6.saliencyX = num6(s6.saliencyX, 0.5); s6.saliencyY = num6(s6.saliencyY, 0.5);
      s6.saliencyStrength = num6(s6.saliencyStrength, 1); s6.saliencyConc = num6(s6.saliencyConc, 0.33);
      s6.otsuEta = num6(s6.otsuEta, num6(r.exposure.otsuEta, 0)); s6.otsuT = num6(s6.otsuT, num6(r.exposure.otsuT, 128));
      s6.darkClusterFrac = num6(s6.darkClusterFrac, num6(r.exposure.darkClusterFrac, num6(s6.darkFrac, 0)));
      s6.centerAniso = num6(s6.centerAniso, num6(r.sharp.centerAniso, 0));
      s6.centerEdgeRatio = num6(s6.centerEdgeRatio, 1);
      if (typeof s6.faceScore !== 'number') {
        // derive a conservative face confidence from the v5 skin features
        var fSh = ramp(s6.skinAspect || 0, 0.40, 0.56) * (1 - ramp(s6.skinAspect || 0, 1.02, 1.28));
        s6.faceScore = clamp(0.34 * ramp(s6.skinRatio || 0, 0.02, 0.09) + 0.18 * fSh + 0.18 * ramp(s6.skinClusterShare || 0, 0.45, 0.9) + 0.12 * (0.55 * bell(s6.skinHue || 23, 23, 18) + 0.45 * bell(s6.skinSat || 0.34, 0.34, 0.18)), 0, 1);
        if (!s6.skinRatio) s6.faceScore = 0;
      }
      s6.faceFeature = num6(s6.faceFeature, 0);
    }

    r.v = VERSION;
    r.vision = (raw.vision && (raw.vision.v === 7 || raw.vision.v === 8)) ? raw.vision : null;
    r.dhash = typeof raw.dhash === 'string' ? raw.dhash : '';
    r.hist64 = Array.isArray(raw.hist64) && raw.hist64.length === 64 ? raw.hist64.slice() : [];
    r.palette = Array.isArray(raw.palette) ? raw.palette.slice() : [];
    r.subtags = Array.isArray(raw.subtags) ? raw.subtags.slice() : [];
    r.exif = (raw.exif && raw.exif.found) ? raw.exif : null;
    r.comp30 = raw.comp30 && raw.comp30.byKey ? raw.comp30 : null;
    r.style = raw.style && typeof raw.style === 'object' ? raw.style : { silhouette: 0, highKey: 0, lowKey: 0, highContrast: 0, minimal: 0, monochrome: 0, dramatic: 0, tags: [] };
    if (r.scene && r.scene.topLum == null) { r.scene.topLum = r.scene.meanY; r.scene.bottomLum = r.scene.meanY; }
    finalizeHuman(r);
    return r;
  }

  /* v8: style-aware protection for the human-perception block — called after analyzeStyle
   * (silhouette / high-contrast / high-key / low-key frames are judged on their own terms). */
  function finalizeHuman(raw) {
    if (!raw || !raw.vision || !raw.vision.human) return;
    var h = raw.vision.human, pr = h.percep;
    if (!pr) return;
    var st = raw.style || {};
    var genre = (raw.sceneAuto && raw.sceneAuto.genre) || 'street';
    var lowKey = genre === 'night' || genre === 'astro' || (st.lowKey || 0) >= 0.45 || (st.silhouette || 0) >= 0.45;
    var highKey = (st.highKey || 0) >= 0.45 || (st.silhouette || 0) >= 0.45 || (st.highContrast || 0) >= 0.6;
    var prot = 1;
    if ((st.silhouette || 0) >= 0.45 || (st.highContrast || 0) >= 0.6 || (st.highKey || 0) >= 0.45 || (st.lowKey || 0) >= 0.45) prot = 0.30;
    else if ((st.monochrome || 0) >= 0.6) prot = 0.7;
    var hdrRaw = (pr.hdrRaw != null) ? pr.hdrRaw : pr.hdrArtif;
    var hdrArtif = clamp(hdrRaw * prot, 0, 1);
    var overSatEff = (pr.overSat || 0) * (prot < 1 ? 0.25 : 1);
    var shadowCrushN = lowKey ? clamp(Math.max(0, (pr.shadowCrush || 0) - 0.30) / 0.5, 0, 1) : clamp((pr.shadowCrush || 0) / 0.20, 0, 1);
    var hiClipN = highKey ? clamp(Math.max(0, (pr.hiClip || 0) - 0.20) / 0.5, 0, 1) : clamp((pr.hiClip || 0) / 0.12, 0, 1);
    var spreadN = lowKey ? ramp(pr.spreadL || 0, 16, 60) : (highKey ? ramp(pr.spreadL || 0, 22, 68) : ramp(pr.spreadL || 0, 28, 76));
    pr.hdrArtif = Math.round(hdrArtif * 100) / 100;
    pr.overSatEff = Math.round(overSatEff * 1000) / 1000;
    pr.prot = prot < 1 ? 1 : 0;
    pr.percepScore = Math.round(clamp(100 * (0.34 * spreadN + 0.16 * (1 - shadowCrushN) + 0.14 * (1 - hiClipN) + 0.36 * (1 - hdrArtif)), 0, 100));
    h.percepScore = pr.percepScore;
  }

  /* ------------------------------------------------------------------ */
  /* Full scoring                                                        */
  /* ------------------------------------------------------------------ */

  function scoreRaw(rawIn, optsOrWeights) {
    var raw = normalizeRaw(rawIn);
    if (!raw) return null;
    var opts = {};
    if (optsOrWeights && typeof optsOrWeights === 'object' && (optsOrWeights.genre || optsOrWeights.weights !== undefined || optsOrWeights.preset)) {
      opts = optsOrWeights;
    } else if (optsOrWeights && typeof optsOrWeights === 'object') {
      opts = { weights: optsOrWeights };
    } else {
      opts = {};
    }
    var autoGenre = raw.sceneAuto ? raw.sceneAuto.genre : 'street';
    var genre = GENRES[opts.genre] ? opts.genre : autoGenre;
    var g = GENRES[genre];
    var weights = normalizeWeights(opts.weights || g.weights);
    var subs = computeSubs(raw, genre);
    var ms = {
      sharp: subs.sharp.score, exposure: subs.exposure.score, composition: subs.composition.score,
      color: subs.color.score, wb: subs.wb.score, mood: subs.mood.score
    };
    var W = 0;
    for (var i = 0; i < METRICS.length; i++) W += ms[METRICS[i]] * weights[METRICS[i]];

    // weakest-link strictness (gentle in v5 so well-rounded frames are not dragged down)
    var sorted = METRICS.map(function (m) { return ms[m]; }).sort(function (a, b) { return a - b; });
    var weak = 0;
    if (sorted[0] < 78) weak += (78 - sorted[0]) * 0.10;
    if (sorted[1] < 70) weak += (70 - sorted[1]) * 0.05;
    if (sorted[5] - sorted[0] > 38) weak += (sorted[5] - sorted[0] - 38) * 0.03;

    // bonuses: only for genuinely exceptional, balanced frames + pro style protection
    var st = raw.style || {};
    var bonus = 0;
    if (sorted[0] >= 84) bonus += Math.min(1.6, (sorted[0] - 84) * 0.35);
    if (ms.composition >= 90) bonus += 0.8;
    if (ms.mood >= 88) bonus += 0.8;
    if (ms.sharp >= 90 && raw.exposure.clipHi < 0.004) bonus += 0.6;
    if ((st.silhouette || 0) >= 0.5) bonus += Math.min(3, st.silhouette * 3);
    if ((st.highContrast || 0) >= 0.6) bonus += Math.min(1.5, st.highContrast * 2);
    bonus = Math.min(4.5, bonus);

    var pre = clamp(W - weak + bonus, 0, 100);
    var curved = curveLookup(pre);

    // hard caps for fatal technical flaws — waived for intentional silhouette / high-key / low-key / high-contrast tone
    var caps = [];
    var ex = raw.exposure, cp = raw.composition, sh = raw.sharp;
    var protHi = Math.max(st.silhouette || 0, st.highContrast || 0, (st.highKey || 0) * 0.85);
    var protLo = Math.max(st.silhouette || 0, st.highContrast || 0, (st.lowKey || 0) * 0.85);
    if (ms.sharp < 26) caps.push({ cap: 29, reason: '심각한 초점 나감·흔들림 (초점 ' + SD(ms.sharp) + '점)' });
    else if (ms.sharp < 38) caps.push({ cap: 42, reason: '초점·흔들림 결함 (초점 ' + SD(ms.sharp) + '점)' });
    else if (ms.sharp < 48 && (st.silhouette || 0) < 0.5) caps.push({ cap: 58, reason: '선명도 부족 (초점 ' + SD(ms.sharp) + '점)' });
    /* v7: high-ISO noise tolerance — a deliberate ISO 3200+ low-light exposure may keep more grain */
    var exifCap = (raw.exif && raw.exif.found) ? raw.exif : null;
    var isoTolCap = 0;
    if (exifCap && exifCap.iso >= 1600) isoTolCap = Math.min(1.6, Math.log2(exifCap.iso / 800) * 0.5) * ((ex.darkFrac > 0.15 || g.tone.lowKey) ? 1 : 0.35);
    if (ex.darkNoise >= 5.2 + isoTolCap) caps.push({ cap: 29, reason: '노이즈 과다 (σ ' + f1(ex.darkNoise) + (isoTolCap > 0 ? ' · ISO ' + exifCap.iso + ' 허용치 +' + f1(isoTolCap) + ' 반영' : '') + ')' });
    else if (ex.darkNoise >= 4.2 + isoTolCap) caps.push({ cap: 44, reason: '노이즈 과다 (σ ' + f1(ex.darkNoise) + (isoTolCap > 0 ? ' · ISO ' + exifCap.iso + ' 허용치 +' + f1(isoTolCap) + ' 반영' : '') + ')' });
    if (protHi < 0.45) {
      if (ex.clipHi >= 0.20) caps.push({ cap: 48, reason: '하이라이트 ' + pct(ex.clipHi) + ' 날아감' });
      else if (ex.clipHi >= 0.10) caps.push({ cap: 58, reason: '하이라이트 ' + pct(ex.clipHi) + ' 날아감' });
    }
    if (protLo < 0.45 && g.tone.lowKey < 0.5) {
      if (ex.clipLo >= 0.30) caps.push({ cap: 48, reason: '섀도우 ' + pct(ex.clipLo) + ' 뭉개짐' });
    }
    if (ex.mean < 34 && g.tone.lowKey < 0.5 && (st.silhouette || 0) < 0.5 && (st.lowKey || 0) < 0.45) caps.push({ cap: 40, reason: '심한 저노출 (평균 휘도 ' + Math.round(ex.mean) + ')' });
    var scnCap = raw.scene || {};
    if ((scnCap.backlight || 0) > 55 && (scnCap.outerLum || 0) > 100 && (scnCap.centerLum || 0) < 70 && g.tone.lowKey < 0.5 && (st.silhouette || 0) < 0.5) {
      caps.push({ cap: 45, reason: '강한 역광으로 피사체 언더익스포저 (중앙 ' + Math.round(scnCap.centerLum) + ' vs 배경 ' + Math.round(scnCap.outerLum) + ')' });
    }
    var vTiltDeg = (raw.vision && raw.vision.tilt && raw.vision.tilt.axis !== 'none') ? raw.vision.tilt.deg : 0;
    var tiltCapDeg = Math.max(cp.tiltDeg, vTiltDeg);
    if (tiltCapDeg >= 6 && genre !== 'street') caps.push({ cap: 68, reason: '수평·수직선 ' + f1(tiltCapDeg) + '° 기울어짐' });
    if (raw.color && raw.color.oversatPct >= 0.06) caps.push({ cap: 60, reason: '과포화 픽셀 ' + pct(raw.color.oversatPct) + ' — 색이 날아감' });
    var appliedCap = null;
    if (caps.length) {
      var minCap = Infinity;
      caps.forEach(function (c) { if (c.cap < minCap) minCap = c.cap; });
      if (curved > minCap) { curved = minCap; appliedCap = minCap; }
    }

    var total = Math.round(clamp(curved, 0, 100));
    var out = {
      total: total,
      grade: gradeOf(total),
      weights: weights,
      genre: genre,
      genreName: g.name,
      preCurve: Math.round(pre * 10) / 10,
      weighted: Math.round(W * 10) / 10,
      penalty: Math.round(weak * 10) / 10,
      bonus: Math.round(bonus * 10) / 10,
      caps: caps,
      appliedCap: appliedCap,
      subs: subs
    };
    for (var j = 0; j < METRICS.length; j++) out[METRICS[j]] = Math.round(ms[METRICS[j]]);
    /* v7: expert comment — why this score, 1–2 strength lines, TOP-3 numeric fixes */
    try { out.expert = expertComment(raw, out); } catch (eExp) { out.expert = null; }
    return out;
  }

  function gradeOfTotal(total) { return gradeOf(total); }

  function needsWork(scores) {
    if (!scores) return true;
    var min = Math.min(scores.sharp, scores.exposure, scores.composition, scores.color, scores.wb, scores.mood != null ? scores.mood : 100);
    return scores.total < 50 || min < 40 || scores.grade === 'C' || scores.grade === 'D';
  }

  /* ------------------------------------------------------------------ */
  /* v7 expert comment — strengths + TOP-3 numeric fixes                */
  /* ------------------------------------------------------------------ */

  function expertComment(rawIn, scores) {
    var raw = normalizeRaw(rawIn);
    if (!raw || !scores) return { why: '', strengths: [], fixes: [] };
    var names = { sharp: '초점·선명도', exposure: '노출·다이내믹', composition: '구도·밸런스', color: '색감·조화', wb: '색온도·WB', mood: '감성·무드' };
    var order = METRICS.slice().sort(function (a, b) { return (scores[b] || 0) - (scores[a] || 0); });
    var strengths = [];
    for (var i = 0; i < order.length && strengths.length < 2; i++) {
      var m = order[i], v = scores[m] || 0;
      if (v < 72 && strengths.length >= 1) continue;
      var sub = (scores.subs && scores.subs[m] && scores.subs[m].items) ? scores.subs[m].items.slice() : [];
      var bestSub = sub.sort(function (a, b) { return b.score - a.score; })[0];
      var line = names[m] + ' ' + SD(v) + '점';
      if (bestSub) line += ' — ' + bestSub.label + ' ' + SD(bestSub.score) + '점 (' + bestSub.raw + ')';
      else line += ' — ' + metricDetail(raw, m);
      if (m === 'sharp' && raw.exif && raw.exif.found) {
        var exb = [];
        if (raw.exif.fNumber) exb.push('f/' + raw.exif.fNumber);
        if (raw.exif.exposureTime) exb.push(exShutterText(raw.exif));
        if (raw.exif.iso) exb.push('ISO ' + raw.exif.iso);
        if (exb.length) line += ' · EXIF ' + exb.join(' ');
      }
      strengths.push(line);
    }
    var rec = buildRecipe(raw, scores) || [];
    var fixes = [];
    for (var k = 0; k < rec.length && k < 3; k++) fixes.push((k + 1) + '. ' + rec[k].title + ': ' + rec[k].action + ' — ' + rec[k].why);
    var why = '종합 ' + SD(scores.total) + '점(' + scores.grade + ') = 지표 가중 ' + SD(scores.weighted) + '점 − 약점 감점 ' + Math.round(scores.penalty * 3) + ' + 보너스 ' + Math.round(scores.bonus * 3) + (scores.appliedCap != null ? ' → 상한 ' + SD(scores.appliedCap) + '점 적용' : '');
    return { why: why, strengths: strengths, fixes: fixes };
  }

  /* ------------------------------------------------------------------ */
  /* Diagnosis (concrete numbers -> advice)                              */
  /* ------------------------------------------------------------------ */

  function diagnose(rawIn, scores) {
    var raw = normalizeRaw(rawIn);
    var warnings = [], strengths = [], infos = [];
    if (!raw || !scores) return { warnings: warnings, strengths: strengths, infos: infos };
    if (raw.sharp.lapBlend != null) { /* keep lint quiet for legacy raw */ }
    var sh = raw.sharp, ex = raw.exposure, cp = raw.composition, co = raw.color, wb = raw.wb;
    var lowKey = raw.sceneAuto && (raw.sceneAuto.genre === 'night' || raw.sceneAuto.genre === 'astro');
    var sty0 = raw.style || {};
    var protHiD = Math.max(sty0.silhouette || 0, sty0.highContrast || 0, (sty0.highKey || 0) * 0.85);
    var protLoD = Math.max(sty0.silhouette || 0, sty0.highContrast || 0, (sty0.lowKey || 0) * 0.85);
    var subs = scores.subs;
    function subScore(group, key) {
      if (!subs || !subs[group]) return 100;
      var it = subs[group].items;
      for (var i = 0; i < it.length; i++) if (it[i].key === key) return it[i].score;
      return 100;
    }

    // ---- sharpness ----
    if (scores.sharp < 55) {
      if (ex.clipHi > 0.08 || ex.mean > 200) {
        warnings.push({ m: 'sharp', text: '하이라이트 날림/안개로 디테일이 사라졌어요 (선명도 ' + SD(scores.sharp) + '점 · 분산 ' + fmtInt(sh.lapBlend) + ') → 노출을 낮춘 뒤 초점 재확인' });
      } else if (sh.noiseSigma > 4.5) {
        warnings.push({ m: 'sharp', text: '노이즈가 섞여 디테일이 흐려요 (노이즈 σ ' + f1(sh.noiseSigma) + ' · 선명도 ' + SD(scores.sharp) + '점) → ISO를 낮추고 노이즈 리덕션을 조정하세요' });
      } else if (sh.shake > 0.55) {
        warnings.push({ m: 'sharp', text: '한 방향 흔들림이 의심돼요 (에지 편향 ' + Math.round(sh.shake * 100) + '% · 선명도 ' + SD(scores.sharp) + '점) → 셔터속도를 1/초점거리 이상, 손떨림 보정 확인' });
      } else {
        warnings.push({ m: 'sharp', text: '흔들림·초점 문제: 선명도 ' + SD(scores.sharp) + '점 (라플라시안 분산 ' + fmtInt(sh.lapBlend) + ') → 셔터속도를 1/초점거리 이상으로, 초점 영역(중앙 ' + fmtInt(sh.centerVar) + ') 다시 확인' });
      }
    } else if (scores.sharp < 72) {
      warnings.push({ m: 'sharp', text: '선명도가 조금 아쉬워요 (' + SD(scores.sharp) + '점 · 분산 ' + fmtInt(sh.lapBlend) + ') → 흔들림 보정 켜기, 조리개를 한 단계 조이기' });
    }
    if (scores.genre === 'portrait' && subScore('sharp', 'sep') < 55) {
      warnings.push({ m: 'sharp', text: '인물 주변 배경 분리가 약해요 (중앙/외곽 선명도비 ' + f1(sh.bokeh) + ') → 조리개를 열거나 피사체에 더 가까이' });
    }
    if ((scores.genre === 'landscape' || scores.genre === 'arch') && subScore('sharp', 'sep') < 55) {
      warnings.push({ m: 'sharp', text: '가장자리 흐림이 보여요 (중앙/외곽 선명도비 ' + f1(sh.bokeh) + ') → 조리개를 f/8~f/11로 조여 전체 선명도 확보' });
    }

    // ---- exposure ----
    var scn = raw.scene || {};
    var bl = scn.backlight || 0;
    var backlitWarn = bl > 26 && (scn.outerLum || 0) > 85 && !lowKey;
    if (ex.clipHi >= 0.015 && protHiD < 0.45) {
      var ev = ex.clipHi >= 0.14 ? '-1.3~-1.0EV' : (ex.clipHi >= 0.05 ? '-1.0~-0.7EV' : '-0.3~-0.5EV');
      warnings.push({ m: 'exposure', text: '하이라이트 ' + pct(ex.clipHi) + ' 날아감 → 노출 ' + ev + ' 권장' });
    }
    if (ex.clipLo >= (lowKey ? 0.45 : 0.06) && protLoD < 0.45) {
      warnings.push({ m: 'exposure', text: '섀도우 ' + pct(ex.clipLo) + ' 뭉개짐 → 노출 +0.5EV 또는 그림자 +' + (ex.clipLo >= 0.15 ? '40' : '25') });
    }
    var genreTone = GENRES[scores.genre] ? GENRES[scores.genre].tone : GENRES.street.tone;
    if (backlitWarn) {
      // the bright background pushes the frame mean up — do not advise lowering exposure
      warnings.push({ m: 'exposure', text: '역광 의심 — 중앙 피사체 휘도 ' + Math.round(scn.centerLum) + ' vs 배경 ' + Math.round(scn.outerLum) +
        (typeof scn.skinLum === 'number' && scn.skinLum < 80 ? ' · 얼굴/피부 ' + Math.round(scn.skinLum) + '로 언더익스포저' : '') +
        ' → 노출 +0.7EV·그림자 +35, 하이라이트 복구' });
    } else if (ex.mean > genreTone.meanHi + 12) {
      warnings.push({ m: 'exposure', text: '전체적으로 밝아요 (평균 휘도 ' + Math.round(ex.mean) + ') → 노출 -0.5~-1.0EV' });
    } else if (ex.mean < genreTone.meanLo - 14 && (sty0.lowKey || 0) < 0.45 && (sty0.silhouette || 0) < 0.45) {
      warnings.push({ m: 'exposure', text: '어두운 장면이에요 (평균 휘도 ' + Math.round(ex.mean) + ') → 노출 +0.7EV 고려 (의도한 야경이면 그대로)' });
    }
    if (ex.spread < genreTone.spreadTarget - 0.18 && ex.mean >= 50) {
      warnings.push({ m: 'exposure', text: '계조가 밋밋해요 (p02–p98 폭 ' + pct(ex.spread, 0) + ' · 표준편차 ' + Math.round(ex.std) + ') → 대비 +10~15' });
    }
    if (ex.darkNoise >= 4.5) {
      warnings.push({ m: 'exposure', text: '암부 노이즈 높음(추정 σ ' + f1(ex.darkNoise) + ') → 노이즈 리덕션/셔터스피드 조정, ISO 낮추기' });
    }

    // ---- composition ----
    var v7d = raw.vision || null;
    if (v7d && v7d.tilt && v7d.tilt.axis !== 'none' && v7d.tilt.deg >= 1.2 && (!cp.hasLine || Math.abs(v7d.tilt.deg - cp.tiltDeg) >= 0.6)) {
      warnings.push({ m: 'composition', text: 'Hough-lite 정밀 기울기 ' + f1(v7d.tilt.deg) + '° (' + (v7d.tilt.axis === 'h' ? '수평' : '수직') + '선 · 신뢰 ' + pct(v7d.tilt.conf, 0) + ') → ' + (v7d.tilt.signed > 0 ? '반시계' : '시계') + ' ' + f1(v7d.tilt.deg) + '° 회전 보정' });
    }
    if (v7d && v7d.tonal && protHiD < 0.45 && v7d.tonal.clipHiArea >= 0.025 && v7d.tonal.rollHi < 0.6) {
      warnings.push({ m: 'exposure', text: '하이라이트 롤오프 급함 (≥253 클립 ' + pct(v7d.tonal.clipHiArea, 2) + ' · 롤오프 ' + pct(v7d.tonal.rollHi, 0) + ') → 하이라이트 -20~30·노출 -0.5EV' });
    }
    if (v7d && v7d.tonal && protLoD < 0.45 && v7d.tonal.clipLoArea >= 0.06 && v7d.tonal.rollLo < 0.6) {
      warnings.push({ m: 'exposure', text: '섀도우 롤오프 급함 (≤2 클립 ' + pct(v7d.tonal.clipLoArea, 2) + ' · 롤오프 ' + pct(v7d.tonal.rollLo, 0) + ') → 그림자 +25~40' });
    }
    if (cp.hasLine && cp.tiltDeg >= 1.5) {
      var dirTxt = cp.tiltSigned > 0 ? '오른쪽(시계 방향)' : '왼쪽(반시계)';
      warnings.push({ m: 'composition', text: '수평·수직선이 ' + dirTxt + '으로 약 ' + f1(cp.tiltDeg) + '° 기울어졌어요 → ' + (cp.tiltSigned > 0 ? '반시계' : '시계') + ' ' + f1(cp.tiltDeg) + '° 회전 보정' });
    }
    if (cp.anchorRatio < 0.95) {
      warnings.push({ m: 'composition', text: '주요 피사체가 삼분할 교점에서 벗어나 있어요 (집중도 ' + f1(cp.anchorRatio) + ') → 크롭해 교점(1/3 지점)에 배치' });
    }
    if (cp.lrDiff > 0.30) {
      warnings.push({ m: 'composition', text: '좌우 무게가 ' + Math.round(cp.leftShare * 100) + ' : ' + Math.round((1 - cp.leftShare) * 100) + '로 쏠려 있어요 → 반대쪽 여백·요소 보완' });
    }
    if (cp.marginRatio > 1.25) {
      warnings.push({ m: 'composition', text: '가장자리가 산만해요 (가장자리/내부 에지비 ' + f2(cp.marginRatio) + ') → 크롭 권장' });
    }
    // v5: composition 30 detail improvements + crop suggestion
    if (raw.comp30 && raw.comp30.improvements && raw.comp30.improvements.length) {
      var imps = raw.comp30.improvements;
      warnings.push({ m: 'composition', text: '구도 30지표 개선: ' + imps.map(function (it) { return it.label + ' ' + SD(it.score) + '점'; }).join(' · ') + ' → ' + imps[0].note });
      if (raw.comp30.crop && raw.comp30.crop.text) {
        infos.push({ m: 'composition', text: '크롭 제안: ' + raw.comp30.crop.text });
      }
      var strg = raw.comp30.strengths || [];
      if (strg.length) strengths.push({ m: 'composition', text: '구도 강점: ' + strg.map(function (it) { return it.label + ' ' + SD(it.score) + '점'; }).join(' · ') });
    }
    // v5: intentional style protection note
    var sty = raw.style || {};
    if ((sty.silhouette || 0) >= 0.45) infos.push({ m: 'exposure', text: '실루엣 구도로 판단 — 어두운 윤곽+밝은 배경의 클리핑을 의도된 톤으로 보호했어요 (' + Math.round(sty.silhouette * 100) + '%)' });
    else if ((sty.highContrast || 0) >= 0.55) infos.push({ m: 'exposure', text: '드라마틱 고대비 톤으로 판단 — 양극단 클리핑을 의도된 표현으로 보호했어요' });
    else if ((sty.highKey || 0) >= 0.5) infos.push({ m: 'exposure', text: '하이키 톤으로 판단 — 밝은 배경의 하이라이트 클리핑을 보호했어요' });
    else if ((sty.lowKey || 0) >= 0.5) infos.push({ m: 'exposure', text: '로우키 톤으로 판단 — 어두운 그림자 클리핑을 보호했어요' });

    // ---- color ----
    if (co.oversatPct >= 0.012) {
      warnings.push({ m: 'color', text: '과포화 픽셀이 ' + pct(co.oversatPct) + ' → 채도 -10~15' });
    }
    if (co.satMean < 0.05) {
      infos.push({ m: 'color', text: '거의 모노 톤 (평균 채도 ' + pct(co.satMean) + ') — 의도한 흑백·저채도라면 그대로 좋아요' });
    } else {
      if (co.satMean < 0.12) warnings.push({ m: 'color', text: '채도가 낮고 밋밋해요 (평균 채도 ' + pct(co.satMean) + ') → 생동감(vibrance) +10' });
      if (co.satMean > 0.55) warnings.push({ m: 'color', text: '전체 채도가 높아요 (평균 ' + pct(co.satMean) + ') → 채도 -10' });
      if (co.hueEntropy < 0.12 && ex.mean >= 60) infos.push({ m: 'color', text: '색조가 한 가지 톤에 집중돼 있어요 (색상 다양성 ' + pct(co.hueEntropy) + ', ' + (co.hueTones || 1) + '가지 색조) — 단색 무드라면 그대로 좋아요' });
    }
    if (co.skinRatio >= 0.02 && co.skinRatio <= 0.35 && subScore('color', 'skin') < 58 && (sty0.silhouette || 0) < 0.45) {
      warnings.push({ m: 'color', text: '피부톤이 부자연스러워요 (색조 ' + Math.round(co.skinHue) + '° · 채도 ' + pct(co.skinSat) + ') → HSL 오렌지·WB 재조정' });
    }

    // ---- white balance ----
    if (scores.wb < 78 && Math.abs(wb.rbDev) >= 0.07) {
      if (wb.rbDev > 0) {
        warnings.push({ m: 'wb', text: '따뜻한 쪽(약 ' + fmtK(wb.estK) + ' 느낌)으로 치우침 → 색온도 낮추기(쿨하게)' + (lowKey ? ' · 어두운 밤 장면이면 자연스러울 수 있어요' : '') });
      } else {
        warnings.push({ m: 'wb', text: '차가운 쪽(약 ' + fmtK(wb.estK) + ' 느낌)으로 치우침 → 색온도 높이기(따뜻하게)' + (lowKey ? ' · 어두운 밤 장면이면 자연스러울 수 있어요' : '') });
      }
    }
    if (scores.wb < 80 && Math.abs(wb.tint) >= 0.05) {
      warnings.push({ m: 'wb', text: (wb.tint > 0 ? '녹색 틴트 (+' : '마젠타 틴트 (') + pct(Math.abs(wb.tint), 0) + ')' + (wb.tint > 0 ? ' → 마젠타 방향으로 틴트 보정' : ' → 녹색 방향으로 틴트 보정') });
    }
    if (wb.zoneCount >= 2 && wb.zoneRbSpread > 0.09 && scores.wb < 78) {
      warnings.push({ m: 'wb', text: '영역별 색온도 차이가 ' + f2(wb.zoneRbSpread) + ' (혼합 광원) → 주요 광원 기준으로 WB 통일·영역 보정' });
    }

    // ---- v4: EXIF shooting data (ISO / shutter / aperture / orientation) ----
    var exif = raw.exif;
    if (exif && exif.found) {
      var expT = exif.exposureTime || 0;
      var foc = exif.focalLength || 0;
      var isNightGenre = scores.genre === 'astro' || scores.genre === 'night';
      var shakeSub = subScore('sharp', 'shake');
      // high ISO + shadow noise
      if (exif.iso >= 3200) {
        warnings.push({ m: 'exposure', text: 'EXIF ISO ' + exif.iso + ' — 고감도로 노이즈 위험' +
          (ex.darkNoise >= 2.6 ? ' (암부 노이즈 σ ' + f1(ex.darkNoise) + ')' : '') +
          ' → ISO 1600 이하로 낮추고 조리개 개방·셔터 확보, 노이즈 리덕션 +30' });
      } else if (exif.iso >= 1600 && (ex.darkNoise >= 2.2 || ex.darkFrac > 0.35)) {
        warnings.push({ m: 'exposure', text: 'EXIF ISO ' + exif.iso + ' + 어두운 영역 많음 → 노이즈 리덕션 +20~30, 가능하면 ISO 800~1600으로 재촬영' });
      } else if (exif.iso >= 1600) {
        infos.push({ m: 'exposure', text: 'EXIF ISO ' + exif.iso + ' — 고감도 촬영 (밝은 장면이면 ISO를 더 낮춰도 좋아요)' });
      }
      // slow shutter / handheld rule (1/focal-length)
      var safeDenom = foc > 0 ? Math.round(foc) : 30;
      var handheldRisk = sh.shake > 0.35 || scores.sharp < 72 || shakeSub < 60;
      if (expT > 1 / 30 && scores.genre !== 'astro') {
        var slowTxt = expT >= 0.5 ? (Math.round(expT * 10) / 10 + 's') : ('1/' + Math.round(1 / expT) + 's');
        if (handheldRisk) {
          warnings.push({ m: 'sharp', text: 'EXIF 셔터 ' + slowTxt + (foc ? ' · ' + Math.round(foc) + 'mm' : '') + ' — 느린 셔터 + 방향성 흔들림 징후 → 1/' + Math.max(Math.round(safeDenom * 2), 60) + 's 이상(또는 삼각대), ISO/조리개로 빛 확보' });
        } else if (!isNightGenre) {
          warnings.push({ m: 'sharp', text: 'EXIF 셔터 ' + slowTxt + ' — 1/30s보다 느려 핸드헬드 흔들림 위험 → 1/' + Math.max(safeDenom, 30) + 's 이상 권장' });
        } else {
          infos.push({ m: 'sharp', text: 'EXIF 셔터 ' + slowTxt + ' — 야경이라 의도한 느린 셔터일 수 있어요 (삼각대·손떨림 보정 확인)' });
        }
      } else if (expT > 0 && foc > 0 && expT > 1 / Math.max(20, foc) && scores.genre !== 'astro' && (handheldRisk || !isNightGenre)) {
        warnings.push({ m: 'sharp', text: 'EXIF 셔터 ' + (expT >= 1 ? (Math.round(expT * 10) / 10 + 's') : '1/' + Math.round(1 / expT) + 's') + ' < 1/' + Math.round(foc) + 's(초점거리) → 손떨림 보정 ON·셔터 한 단계 빠르게' });
      }
      // diffraction at very small apertures
      if (exif.fNumber >= 16 && scores.sharp < 78) {
        warnings.push({ m: 'sharp', text: 'EXIF 조리개 f/' + exif.fNumber + ' — 조은 조리개 회절로 선명도 저하 가능 → f/8~f/11 권장' });
      }
      // orientation tag
      if (exif.orientation && exif.orientation !== 1) {
        infos.push({ m: 'all', text: 'EXIF 회전 태그 ' + exif.orientation + ' (' + (exif.orientationText || '회전') + (exif.rotationDeg ? ' · ' + exif.rotationDeg + '°' : '') + ') — 뷰어가 자동 회전하지 않으면 ' + (exif.rotationDeg ? exif.rotationDeg + '° ' : '') + '회전 보정하세요' });
      }
      // v5: body / lens / EV summary
      var exifBits = [];
      if (exif.make || exif.model) exifBits.push('바디 ' + ((exif.make || '') + ' ' + (exif.model || '')).trim());
      if (exif.lens) exifBits.push('렌즈 ' + exif.lens);
      if (exif.focalLength35) exifBits.push('35mm 환산 ' + exif.focalLength35 + 'mm');
      if (exif.hasExposureBias && Math.abs(exif.exposureBias) >= 0.3) exifBits.push('노출보정 ' + (exif.exposureBias > 0 ? '+' : '') + exif.exposureBias.toFixed(1) + 'EV');
      if (exif.meteringText) exifBits.push('측광 ' + exif.meteringText);
      if (exifBits.length) infos.push({ m: 'exif', text: 'EXIF 촬영 정보: ' + exifBits.join(' · ') });
    }

    // ---- v8 human visual perception ----
    var humD = (v7d && v7d.human) ? v7d.human : null;
    if (humD && humD.space) {
      var spD = humD.space;
      if (spD.edgeClip >= 0.08 || spD.spaceScore < 55) {
        warnings.push({ m: 'composition', text: '여백·프레임: 피사체가 가장자리에 ' + pct(spD.edgeClip, 0) + ' 접촉' + (spD.headCut ? ' · 상단 잘림' : '') + ' · 여백 비율 ' + pct(spD.negSpace, 0) + ' → 반 발짝 뒤로 물러나거나 크롭으로 여백 확보' });
      }
      if (spD.gazeScore < 56) {
        warnings.push({ m: 'composition', text: '시선 유도: 주피사체–배경 밝기차 ' + f1(spD.subjectContrast) + ' · 유도선 정렬 ' + pct(spD.leadingShare, 0) + ' → 주피사체를 밝고 선명하게, 배경 단순화·유도선 활용' });
      }
      if (humD.percep && humD.percep.hdrArtif >= 0.5) {
        warnings.push({ m: 'color', text: '인위적 HDR·과채도 느낌 (지수 ' + Math.round(humD.percep.hdrArtif * 100) + '% · 과채도 픽셀 ' + pct(humD.percep.overSatEff != null ? humD.percep.overSatEff : humD.percep.overSat, 1) + ') → 채도 -10~20, 그림자·하이라이트 과압축 해제' });
      } else if (humD.percep && humD.percep.percepScore < 52) {
        warnings.push({ m: 'exposure', text: '지각 명암 폭이 좁거나 뭉쳤어요 (L* 폭 ' + humD.percep.spreadL + ' · 암부 뭉침 ' + pct(humD.percep.shadowCrush, 1) + ' · 명부 클립 ' + pct(humD.percep.hiClip, 1) + ') → 하이라이트/그림자 복구로 계조 확보' });
      }
      if (humD.colorMood && humD.colorMood.timeBand !== 'unknown' && humD.colorMood.wbHarmony < 55) {
        warnings.push({ m: 'wb', text: '시간대 색온도(' + ({ golden: '골든아워', blue: '블루아워', day: '한낮', night: '야간' }[humD.colorMood.timeBand]) + ')와 WB가 어긋나요 (조화 ' + humD.colorMood.wbHarmony + ') → ' + (humD.colorMood.expectWarm > 0 ? '따뜻하게 +200~400K' : humD.colorMood.expectWarm < 0 ? '차갑게 -200~400K' : '중립으로') + ' 조정' });
      }
      if (humD.colorMood && humD.colorMood.skinMemory > 0 && humD.colorMood.skinMemory < 55 && scores.genre === 'portrait') {
        warnings.push({ m: 'color', text: '피부톤 기억색 이탈 (OKLab 일치 ' + humD.colorMood.skinMemory + '%) → 오렌지 색조를 52°·채도 0.085 부근으로 미세 조정' });
      }
      infos.push({ m: 'all', text: '인간 시각 평가: 시선 유도 ' + humD.gazeScore + ' · 여백 ' + humD.spaceScore + ' · 지각 대비 ' + humD.percepScore + ' · 시간대 색온도 ' + humD.wbHarmony });
    }

    // ---- applied caps ----
    if (scores.caps && scores.caps.length) {
      scores.caps.forEach(function (c) {
        if (scores.appliedCap !== null && c.cap === scores.appliedCap) {
          warnings.push({ m: 'all', text: '등급 상한 적용: ' + c.reason + ' → 종합 ' + SD(c.cap) + '점 초과 불가' });
        }
      });
    }

    // ---- strengths (strict: only for genuinely high scores) ----
    if (v7d && v7d.saliency && v7d.saliency.bokehQ >= 0.68 && (scores.genre === 'portrait' || scores.genre === 'food' || scores.genre === 'macro')) {
      strengths.push({ m: 'sharp', text: '배경 분리·보케 품질 우수 (보케 품질 ' + Math.round(v7d.saliency.bokehQ * 100) + ' · Saliency 집중도 ' + Math.round(v7d.saliency.salScore) + ')' });
    }
    if (v7d && v7d.color && v7d.color.harmonyType !== '혼합 배색' && v7d.color.rule6030 >= 76) {
      strengths.push({ m: 'color', text: '배색 균형 우수 — ' + v7d.color.harmonyType + ' (주색/보조/강조 ' + v7d.color.topShares[0] + '/' + v7d.color.topShares[1] + '/' + v7d.color.topShares[2] + '% · 60-30-10 점수 ' + v7d.color.rule6030 + ')' });
    }
    if (scores.sharp >= 82) strengths.push({ m: 'sharp', text: '초점이 또렷해요 (라플라시안 분산 ' + fmtInt(sh.lapBlend) + ' · 미세 대비 ' + f1(sh.microContrast) + ')' });
    if (scores.exposure >= 84) strengths.push({ m: 'exposure', text: '노출이 균형 잡혀 있어요 (평균 휘도 ' + Math.round(ex.mean) + ' · 하이라이트 날림 ' + pct(ex.clipHi) + ' · 레인지 ' + pct(ex.spread, 0) + ')' });
    if (scores.composition >= 82) strengths.push({ m: 'composition', text: '구도가 안정적이에요 (' + (cp.anchorWhere === 'thirds' ? '삼분할 교점' : '중앙') + ' 배치 · 기울기 ' + f1(cp.tiltDeg) + '°)' });
    if (scores.color >= 82) strengths.push({ m: 'color', text: '색감이 풍부하고 조화로워요 (평균 채도 ' + pct(co.satMean) + ' · 색조 ' + (co.hueTones || 1) + '가지)' });
    if (scores.wb >= 84) strengths.push({ m: 'wb', text: '색온도가 중립에 가까워요 (약 ' + fmtK(wb.estK) + ' · 틴트 ' + f2(wb.tint) + ')' });
    if (humD && humD.gaze && humD.gaze.gazeScore >= 80) strengths.push({ m: 'composition', text: '시선 유도 우수 — 주피사체–배경 밝기차 ' + f1(humD.space.subjectContrast) + ' · 유도선 정렬 ' + pct(humD.space.leadingShare, 0) });
    if (humD && humD.space && humD.space.spaceScore >= 82) strengths.push({ m: 'composition', text: '여백·프레임 정리 우수 (여백 ' + pct(humD.space.negSpace, 0) + ' · 가장자리 접촉 ' + pct(humD.space.edgeClip, 0) + ')' });
    if (humD && humD.colorMood && humD.colorMood.skinMemory >= 80 && scores.genre === 'portrait') strengths.push({ m: 'color', text: '피부톤 기억색 우수 (OKLab 52° 일치 ' + humD.colorMood.skinMemory + '%)' });
    if (!warnings.length) {
      infos.push({ m: 'all', text: '자동 진단에서 큰 보완점을 찾지 못했어요 — 표정·디테일은 직접 확인해 보세요' });
    }

    return { warnings: warnings, strengths: strengths, infos: infos };
  }

  /* ------------------------------------------------------------------ */
  /* v3 actionable correction recipe: TOP 3 problems with concrete values */
  /* ------------------------------------------------------------------ */

  function findSubItem(scores, group, key) {
    if (!scores || !scores.subs || !scores.subs[group] || !scores.subs[group].items) return null;
    var its = scores.subs[group].items;
    for (var i = 0; i < its.length; i++) if (its[i].key === key) return its[i].score;
    return null;
  }

  function buildRecipe(rawIn, scores) {
    var raw = normalizeRaw(rawIn);
    if (!raw || !scores) return [];
    var sc = raw.scene || {}, sh = raw.sharp, ex = raw.exposure, cp = raw.composition, co = raw.color, wb = raw.wb;
    var g = GENRES[scores.genre] ? GENRES[scores.genre] : GENRES.street;
    var lowKey = (g.tone.lowKey || 0) >= 0.5;
    var styR = raw.style || {};
    var protHiR = Math.max(styR.silhouette || 0, styR.highContrast || 0, (styR.highKey || 0) * 0.85);
    var protLoR = Math.max(styR.silhouette || 0, styR.highContrast || 0, (styR.lowKey || 0) * 0.85);
    var cands = [];
    function add(title, action, why, severity) { cands.push({ title: title, action: action, why: why, severity: severity }); }
    function r5(v) { return Math.round(v / 5) * 5; }

    // 1) backlight / subject underexposure
    var bl = sc.backlight || 0;
    var oLum = sc.outerLum != null ? sc.outerLum : ex.mean;
    var cLum = sc.centerLum != null ? sc.centerLum : ex.mean;
    var backlitNow = bl > 22 && oLum > 80 && !(lowKey && oLum < 110);
    if (backlitNow) {
      var evB = clamp(Math.round((bl - 8) / 45 * 10) / 10, 0.3, 1.3);
      var shB = clamp(r5(bl * 0.9), 20, 60);
      var hlB = clamp(r5(bl * 0.55), 10, 40);
      add('역광 보정', '노출 +' + evB.toFixed(1) + 'EV · 그림자 +' + shB + ' · 하이라이트 -' + hlB,
        '중앙 피사체 ' + Math.round(cLum) + ' vs 배경 ' + Math.round(oLum) + ' — 피사체가 어두워요', 55 + bl);
    }

    // 2) sharpness / shake
    if (scores.sharp < 72) {
      var shD = scores.sharp;
      var shakeSc = findSubItem(scores, 'sharp', 'shake');
      var sharpAdd = clamp(r5((80 - shD) * 0.7), 10, 40);
      if (shakeSc != null && shakeSc < 60) {
        add('흔들림·초점', '셔터속도 1/초점거리 이상 · 흔들림 보정 ON · 샤프닝 +' + sharpAdd,
          '초점 ' + SD(shD) + '점 — 방향성 흔들림 징후', (80 - shD) * 1.6 + 10);
      } else {
        add('선명도', '샤프닝 +' + sharpAdd + ' (반경 1.0 · 마스킹 40)' + (shD < 45 ? ' · 초점 재확인' : ''),
          '초점 점수 ' + SD(shD) + '점', (80 - shD) * 1.4);
      }
    }

    // 3) highlight clipping (waived for intentional silhouette / high-key / high-contrast tone)
    if (ex.clipHi >= 0.012 && protHiR < 0.45) {
      var hlD = clamp(r5(ex.clipHi * 420), 20, 70);
      var evH = ex.clipHi >= 0.14 ? '-1.0' : (ex.clipHi >= 0.05 ? '-0.7' : '-0.3');
      add('하이라이트', '하이라이트 -' + hlD + ' · 노출 ' + evH + 'EV',
        '하이라이트 ' + pct(ex.clipHi) + ' 날아감', 30 + ex.clipHi * 420);
    }

    // 4) shadow clipping (waived for intentional silhouette / low-key / high-contrast tone)
    if (ex.clipLo >= (lowKey ? 0.45 : 0.06) && protLoR < 0.45) {
      add('섀도우', '그림자 +' + clamp(r5(ex.clipLo * 200), 20, 65) + (lowKey ? '' : ' · 블랙 -3'),
        '암부 ' + pct(ex.clipLo) + ' 뭉개짐', (lowKey ? 20 : 30) + ex.clipLo * 180);
    }

    // 5) noise
    if (ex.darkNoise >= 3.0) {
      var nrL = clamp(r5((ex.darkNoise - 1.8) * 14), 15, 45);
      add('노이즈', '노이즈 리덕션 권장 (휘도 ' + nrL + ' · 색상 ' + Math.max(10, nrL - 10) + ')',
        '암부 노이즈 추정 σ ' + f1(ex.darkNoise), 20 + (ex.darkNoise - 2.5) * 18);
    }

    // 6) overall exposure vs genre range (skipped when backlit: the bright
    // background pushes the mean up, so the backlight recipe is the right one)
    var meanDelta = ex.mean < g.tone.meanLo ? ex.mean - g.tone.meanLo : (ex.mean > g.tone.meanHi ? ex.mean - g.tone.meanHi : 0);
    if (!backlitNow && Math.abs(meanDelta) > 10) {
      var evM = clamp(Math.round(Math.abs(meanDelta) / 40 * 10) / 10, 0.3, 1.3);
      add(meanDelta < 0 ? '노출 부족' : '노출 과다', '노출 ' + (meanDelta < 0 ? '+' : '-') + evM.toFixed(1) + 'EV' + (meanDelta < 0 ? '' : ' · 하이라이트 -10'),
        '평균 휘도 ' + Math.round(ex.mean) + ' (권장 ' + g.tone.meanLo + '–' + g.tone.meanHi + ')', Math.abs(meanDelta) * 1.5);
    }

    // 7) flat contrast
    if (ex.spread < g.tone.spreadTarget - 0.18 && ex.mean >= 50) {
      add('대비', '대비 +' + clamp(r5((g.tone.spreadTarget - ex.spread) * 90), 10, 25) + ' · 화이트 +5',
        '계조 폭 ' + pct(ex.spread, 0) + ' — 밋밋해요', (g.tone.spreadTarget - ex.spread) * 160);
    }

    // 8) tilt
    var v7r = raw.vision || null;
    if (cp.hasLine && cp.tiltDeg >= 1.0) {
      var deg = Math.round(cp.tiltDeg * 10) / 10;
      var rotSign = cp.tiltSigned > 0 ? '-' : '+';
      add('수평·수직', '회전 ' + rotSign + deg.toFixed(1) + '° · 자동 크롭',
        (cp.tiltSigned > 0 ? '오른쪽(시계)' : '왼쪽(반시계)') + '으로 ' + deg.toFixed(1) + '° 기울어짐', cp.tiltDeg * 16 + 10);
    }
    if (v7r && v7r.tilt && v7r.tilt.axis !== 'none' && v7r.tilt.deg >= 1.0) {
      var alreadyTilt = cp.hasLine && Math.abs(cp.tiltDeg - v7r.tilt.deg) < 0.6;
      if (!alreadyTilt) {
        var vtd = Math.round(v7r.tilt.deg * 10) / 10;
        add('수평·수직(Hough-lite)', '회전 ' + (v7r.tilt.signed > 0 ? '-' : '+') + vtd.toFixed(1) + '° · 자동 크롭',
          (v7r.tilt.axis === 'h' ? '수평' : '수직') + ' 에지가 ' + vtd.toFixed(1) + '° 기울어짐 (에지 각도 히스토그램 신뢰 ' + pct(v7r.tilt.conf, 0) + ')', vtd * 14 + 16);
      }
    }
    /* v7: rolloff repair with concrete numbers */
    if (v7r && v7r.tonal && protHiR < 0.45 && v7r.tonal.rollHi < 0.62) {
      add('하이라이트 롤오프', '하이라이트 -' + clamp(r5((0.70 - v7r.tonal.rollHi) * 80), 15, 45) + ' · 노출 -0.3EV',
        '롤오프 ' + pct(v7r.tonal.rollHi, 0) + ' · ≥253 클립 ' + pct(v7r.tonal.clipHiArea, 2), 42 + (0.70 - v7r.tonal.rollHi) * 70);
    }
    if (v7r && v7r.tonal && protLoR < 0.45 && v7r.tonal.rollLo < 0.58) {
      add('섀도우 롤오프', '그림자 +' + clamp(r5((0.70 - v7r.tonal.rollLo) * 90), 15, 45) + ' · 블랙 -3',
        '롤오프 ' + pct(v7r.tonal.rollLo, 0) + ' · ≤2 클립 ' + pct(v7r.tonal.clipLoArea, 2), 36 + (0.70 - v7r.tonal.rollLo) * 60);
    }
    /* v7: 60-30-10 colour balance */
    if (v7r && v7r.color && v7r.color.rule6030 < 55) {
      add('배색 60-30-10', '주색 비중을 60%로 넓히고 포인트색을 10% 이하로 정리 · 채도 -' + clamp(r5((60 - v7r.color.rule6030) * 0.4), 5, 20),
        '주색/보조/강조 ' + v7r.color.topShares[0] + '/' + v7r.color.topShares[1] + '/' + v7r.color.topShares[2] + '% — ' + v7r.color.harmonyType, 28 + (60 - v7r.color.rule6030) * 0.55);
    }
    /* v8: human visual perception fixes */
    var humR = (v7r && v7r.human) ? v7r.human : null;
    if (humR && humR.space) {
      var spR = humR.space;
      if (spR.edgeClip >= 0.075 || spR.spaceScore < 58) {
        add('프레임 여백 확보', '반 발짝 뒤로 물러나거나 크롭으로 여백 확보 · ' + (spR.headCut ? '상단 머리 공간 +' + clamp(r5((0.5 - spR.negSpace) * 20), 5, 15) + '%' : '가장자리 접촉 ' + pct(spR.edgeClip, 0) + ' 해소'),
          '피사체가 프레임 가장자리에 ' + pct(spR.edgeClip, 0) + ' 접촉 · 여백 비율 ' + pct(spR.negSpace, 0), 36 + (100 - spR.spaceScore) * 0.4);
      }
      if (spR.gazeScore < 58) {
        add('시선 유도·주체 강조', '주피사체 밝기 +' + clamp(r5((50 - spR.subjectContrast) * 0.5), 5, 25) + ' · 배경 단순화 · 도로·난간·빛줄기 같은 유도선을 프레임에 함께',
          '주피사체–배경 밝기차 ' + f1(spR.subjectContrast) + ' · 유도선 정렬 ' + pct(spR.leadingShare, 0) + ' · 시선 유도 ' + SD(spR.gazeScore) + '점', 40 + (60 - spR.gazeScore) * 0.45);
      }
      if (humR.percep && humR.percep.hdrArtif >= 0.45) {
        add('인위적 HDR·과채도 완화', '채도 -' + clamp(r5((humR.percep.hdrArtif - 0.3) * 40), 5, 20) + ' · 그림자 +10~15 완화 · 하이라이트 -10 (자연 롤오프)',
          '인위적 HDR 지수 ' + Math.round(humR.percep.hdrArtif * 100) + '% · 과채도 픽셀 ' + pct(humR.percep.overSat, 1), 40 + humR.percep.hdrArtif * 25);
      }
      if (humR.colorMood && humR.colorMood.timeBand !== 'unknown' && humR.colorMood.wbHarmony < 55) {
        var _dk = clamp(r5(Math.abs(wb.rbDev - humR.colorMood.expectWarm) * 4000), 150, 800);
        add('시간대 색온도', (humR.colorMood.expectWarm > 0 ? '색온도 +' + _dk + 'K (따뜻하게)' : humR.colorMood.expectWarm < 0 ? '색온도 -' + _dk + 'K (차갑게)' : '색온도 중립 ±' + _dk + 'K'),
          '시간대 ' + ({ golden: '골든아워', blue: '블루아워', day: '한낮', night: '야간' }[humR.colorMood.timeBand]) + ' · R/B 편차 ' + f2(wb.rbDev) + ' (권장 ' + (humR.colorMood.expectWarm >= 0 ? '+' : '') + f2(humR.colorMood.expectWarm) + ')', 26 + (55 - humR.colorMood.wbHarmony) * 0.5);
      }
      if (humR.colorMood && humR.colorMood.skinMemory > 0 && humR.colorMood.skinMemory < 55 && scores.genre === 'portrait') {
        add('피부톤 기억색', '오렌지 색조 52°·채도 0.085 부근으로 미세 조정 · 틴트 0 유지',
          '피부톤 기억색 일치 ' + humR.colorMood.skinMemory + '%', 30 + (55 - humR.colorMood.skinMemory) * 0.5);
      }
    }

    // 9) white balance (astro night skies are naturally cool — skip temperature advice)
    var kThr = 0.05 * (1 + (g.tone.lowKey || 0) * 1.5);
    if (scores.genre !== 'astro' && Math.abs(wb.rbDev) > kThr * 1.6) {
      var dK = clamp(Math.round(Math.abs(wb.rbDev) * 6000 / 50) * 50, 150, 1500) * (wb.rbDev > 0 ? -1 : 1);
      add('화이트밸런스', '색온도 ' + (dK > 0 ? '+' : '') + dK + 'K',
        '추정 ' + fmtK(wb.estK) + ' · ' + (wb.rbDev > 0 ? '따뜻한 쪽' : '차가운 쪽') + '으로 치우침', Math.abs(wb.rbDev) * 700);
    }
    if (scores.genre !== 'astro' && Math.abs(wb.tint) > 0.04) {
      var dT = clamp(r5(Math.abs(wb.tint) * 260), 5, 30);
      add('틴트', '틴트 ' + dT + ' (' + (wb.tint > 0 ? '마젠타' : '녹색') + ' 방향)',
        '틴트 ' + (wb.tint > 0 ? '+' : '') + f2(wb.tint), Math.abs(wb.tint) * 520);
    }

    // 10) saturation
    if (co.oversatPct >= 0.012) {
      add('과포화', '채도 -' + clamp(r5(co.oversatPct * 900), 10, 25) + ' · HSL 채도 제한',
        '과포화 픽셀 ' + pct(co.oversatPct), 25 + co.oversatPct * 1500);
    } else if (co.satMean > 0.55) {
      add('채도', '채도 -' + clamp(r5((co.satMean - 0.44) * 70), 8, 20), '평균 채도 ' + pct(co.satMean), (co.satMean - 0.55) * 120 + 12);
    } else if (co.satMean > 0.035 && co.satMean < 0.12) {
      add('생동감', '생동감(Vibrance) +' + clamp(r5((0.17 - co.satMean) * 90), 10, 25),
        '평균 채도 ' + pct(co.satMean) + ' — 색이 밋밋해요', (0.12 - co.satMean) * 160);
    }

    // 11) composition crop (v5: detailed crop + rotation suggestion from comp30)
    if (raw.comp30 && raw.comp30.crop && !raw.comp30.crop.none) {
      var c30c = raw.comp30.crop;
      add('디테일 크롭', c30c.text, '구도 30지표 구조 정렬 ' + SD(raw.comp30.structure) + '점 · 피사체 중심 (' + Math.round(raw.comp30.subject.cx * 100) + '%, ' + Math.round(raw.comp30.subject.cy * 100) + '%)', 40 + (100 - raw.comp30.structure) * 0.45);
    } else if (cp.anchorRatio < 0.95) {
      var cropHow = cp.centerRatio >= cp.thirdRatio ? '중앙 집중' : '1/3 교점 배치';
      add('구도 크롭', '크롭: ' + cropHow,
        '주요 피사체 집중도 ' + f1(cp.anchorRatio) + ' — 주제가 흩어져 있어요', (0.95 - cp.anchorRatio) * 130);
    }
    if (cp.marginRatio > 1.22) {
      add('가장자리', '크롭: 가장자리 ' + clamp(Math.round((cp.marginRatio - 1) * 10), 2, 8) + '% 정리',
        '가장자리 에지비 ' + f2(cp.marginRatio) + ' — 산만해요', (cp.marginRatio - 1.2) * 120);
    }

    // 12) subject separation
    var sepSc = findSubItem(scores, 'sharp', 'sep');
    if (sepSc != null && sepSc < 58) {
      if (scores.genre === 'portrait' || scores.genre === 'food' || scores.genre === 'macro') {
        add('배경 분리', '조리개 f/2.0 이하 개방 · 피사체에 더 가까이', '피사체/배경 선명도비 ' + f1(sh.bokeh), (58 - sepSc) * 1.2);
      } else if (scores.genre === 'landscape' || scores.genre === 'arch') {
        add('전체 선명도', '조리개 f/8~f/11로 조이기 · 초점 거리 2배', '가장자리 흐림 (선명도비 ' + f1(sh.bokeh) + ')', (58 - sepSc) * 1.1);
      }
    }

    // 13) skin tone
    var skinSc = findSubItem(scores, 'color', 'skin');
    if (skinSc != null && skinSc < 58 && co.skinRatio >= 0.02) {
      add('피부톤', 'HSL 오렌지 색조 정리 · WB 재확인', '피부 색조 ' + Math.round(co.skinHue) + '° · 채도 ' + pct(co.skinSat), (58 - skinSc) * 1.3);
    }

    // v4 EXIF-driven candidates (ISO noise / handheld shutter / diffraction)
    var exif = raw.exif;
    if (exif && exif.found) {
      var expT = exif.exposureTime || 0, foc = exif.focalLength || 0, iso = exif.iso || 0;
      var shakeSc2 = findSubItem(scores, 'sharp', 'shake');
      if (expT > 1 / 30 && scores.genre !== 'astro' && (sh.shake > 0.35 || scores.sharp < 72 || (shakeSc2 != null && shakeSc2 < 60))) {
        var needDen = Math.max(foc > 0 ? Math.round(foc * 2) : 60, 60);
        var curTxt = expT >= 0.5 ? (Math.round(expT * 10) / 10 + 's') : ('1/' + Math.round(1 / expT) + 's');
        add('핸드헬드 셔터', '셔터 ' + curTxt + ' → 1/' + needDen + 's 이상 (ISO 2배 또는 조리개 1~2스톱 개방)' + (foc ? ' · ' + Math.round(foc) + 'mm' : ''),
          'EXIF 셔터 ' + curTxt + ' < 1/30s · 선명도 ' + SD(scores.sharp) + '점 — 손떨림 위험', 62 + (shakeSc2 != null ? (100 - shakeSc2) * 0.2 : 0));
      }
      if (iso >= 1600) {
        var lowIso = iso >= 3200 ? 800 : 1600;
        add('ISO 노이즈', 'ISO ' + iso + ' → ' + lowIso + ' 이하로 낮추고 노출 확보 · 노이즈 리덕션 +' + (iso >= 3200 ? 30 : 20),
          'EXIF ISO ' + iso + (ex.darkNoise >= 2.4 ? ' · 암부 노이즈 σ ' + f1(ex.darkNoise) : ''), 46 + Math.min(30, (iso - 1600) / 80));
      }
      if (exif.fNumber >= 16 && scores.sharp < 78) {
        add('조리개 회절', 'f/' + exif.fNumber + ' → f/8~f/11로 열기 · 초점거리 2배에서 재점검', 'EXIF 조리개 f/' + exif.fNumber + ' · 선명도 ' + SD(scores.sharp) + '점', 47);
      }
    }

    cands.sort(function (a, b) { return b.severity - a.severity; });
    var out = cands.slice(0, 3).map(function (c) {
      return { title: c.title, action: c.action, why: c.why, severity: Math.round(c.severity), polish: false };
    });
    // fill up to 3 with gentle "final polish" tips on the weaker dimensions
    if (out.length < 3) {
      var hasTitle = {};
      out.forEach(function (o) { hasTitle[o.title] = true; });
      var polish = [];
      if (scores.sharp < 93 && !hasTitle['선명도'] && !hasTitle['흔들림·초점']) {
        var spN = clamp(r5((93 - scores.sharp) * 0.5), 5, 15);
        polish.push({ title: '마무리 선명도', action: '샤프닝 +' + spN + ' (반경 0.8 · 마스킹 30)', why: '초점 ' + SD(scores.sharp) + '점 — 이미 양호, 마무리 여지', severity: 10 - scores.sharp / 20 });
      }
      if (scores.composition < 93 && !hasTitle['구도 크롭'] && !hasTitle['가장자리'] && !hasTitle['수평·수직']) {
        polish.push({ title: '구도 마무리', action: '크롭 미세 조정: ' + (cp.anchorWhere === 'thirds' ? '1/3 교점' : '중앙') + ' 유지 · 수평 확인', why: '구도 ' + SD(scores.composition) + '점', severity: 9.5 - scores.composition / 20 });
      }
      if (scores.color < 93 && !hasTitle['과포화'] && !hasTitle['채도'] && !hasTitle['생동감'] && !hasTitle['피부톤']) {
        polish.push({ title: '색감 마무리', action: '생동감 +5 · 채도 미세 조정', why: '색감 ' + SD(scores.color) + '점', severity: 9 - scores.color / 20 });
      }
      if (scores.wb < 93 && !hasTitle['화이트밸런스'] && !hasTitle['틴트']) {
        polish.push({ title: '색온도 마무리', action: '색온도 ±100K 미세 확인 · 틴트 0 유지', why: '색온도 ' + SD(scores.wb) + '점', severity: 8.5 - scores.wb / 20 });
      }
      if (scores.exposure < 93 && !hasTitle['노출 부족'] && !hasTitle['노출 과다'] && !hasTitle['역광 보정'] && !hasTitle['하이라이트'] && !hasTitle['섀도우'] && !hasTitle['대비']) {
        polish.push({ title: '노출 마무리', action: '하이라이트 -5 · 그림자 +5 (미세 균형)', why: '노출 ' + SD(scores.exposure) + '점', severity: 8 - scores.exposure / 20 });
      }
      polish.sort(function (a, b) { return b.severity - a.severity; });
      for (var pi = 0; pi < polish.length && out.length < 3; pi++) {
        out.push({ title: polish[pi].title, action: polish[pi].action, why: polish[pi].why, severity: Math.max(1, Math.round(polish[pi].severity)), polish: true });
      }
      var extras = [
        { title: '1:1 점검', action: '표정·눈 초점·배경 정리 1:1로 점검', why: '자동 지표는 전반적으로 양호' },
        { title: '원본 보관', action: '보정 전후 비교 · RAW/원본 유지', why: '되돌리기 여유' }
      ];
      for (var ei = 0; ei < extras.length && out.length < 3; ei++) {
        out.push({ title: extras[ei].title, action: extras[ei].action, why: extras[ei].why, severity: 0, polish: true });
      }
    }
    if (!out.length) {
      out.push({ title: '완성도 양호', action: '큰 자동 보정 불필요 · 세부 조정만', why: '기술 지표 전반이 균형 잡혀 있어요', severity: 0, polish: true });
    }
    return out;
  }

  // Short raw line for each main metric (used in cards/exports, legacy API kept).
  function metricDetail(rawIn, key) {
    var raw = normalizeRaw(rawIn);
    if (!raw) return '';
    if (key === 'sharp') return '라플라시안 분산 ' + fmtInt(raw.sharp.lapBlend) + ' · 에지 ' + f1(raw.sharp.edgeMean) + ' · 보케 ' + f1(raw.sharp.bokeh);
    if (key === 'exposure') return '평균 ' + Math.round(raw.exposure.mean) + ' · 표준편차 ' + Math.round(raw.exposure.std) + ' · 폭 ' + pct(raw.exposure.spread, 0) + ' · 날림 ' + pct(raw.exposure.clipHi);
    if (key === 'composition') return (raw.composition.anchorWhere === 'thirds' ? '삼분할' : '중앙') + ' 집중 ' + f1(raw.composition.anchorRatio) + ' · 기울기 ' + f1(raw.composition.tiltDeg) + '° (' + (raw.composition.tiltSigned > 0 ? '시계' : raw.composition.tiltSigned < 0 ? '반시계' : '0') + ') · 무게 ' + Math.round(raw.composition.leftShare * 100) + ':' + Math.round((1 - raw.composition.leftShare) * 100);
    if (key === 'color') return '채도 ' + pct(raw.color.satMean) + ' · 색조 ' + (raw.color.hueTones || 1) + '가지 · 과포화 ' + pct(raw.color.oversatPct);
    if (key === 'wb') return '약 ' + fmtK(raw.wb.estK) + ' · R/B ' + f2(raw.wb.rbDev) + ' · 틴트 ' + f2(raw.wb.tint);
    if (key === 'mood') {
      var st0 = raw.style || {};
      var tags = (st0.tags || []).length ? ' · ' + st0.tags.join('·') : '';
      return '대비 ' + pct(raw.exposure.spread, 0) + ' · 휘도 SD ' + Math.round(raw.exposure.std) + tags;
    }
    return '';
  }

  return {
    VERSION: VERSION,
    METRICS: METRICS,
    LABELS: LABELS,
    SHORT_LABELS: SHORT_LABELS,
    GENRES: GENRES,
    GENRE_ORDER: GENRE_ORDER,
    PRESETS: PRESETS,
    GRADE_CUTS: GRADE_CUTS,
    GRADE_INFO: GRADE_INFO,
    GRADE_ORDER: GRADE_ORDER,
    FINAL_CURVE: FINAL_CURVE,
    analyzePixels: analyzePixels,
    analyzeVision: analyzeVision,
    expertComment: expertComment,
    analyzeComp30: analyzeComp30,
    analyzeStyle: analyzeStyle,
    applyStyleSubtags: applyStyleSubtags,
    COMP30_DEFS: COMP30_DEFS,
    subMood: subMood,
    focusMap: focusMap,
    attachExif: attachExif,
    classifyScene: classifyScene,
    detectSubtags: detectSubtags,
    hammingHex: hammingHex,
    histCosine: histCosine,
    shotSimilarity: shotSimilarity,
    burstScore: burstScore,
    groupBursts: groupBursts,
    rgbHex: rgbHex,
    buildRecipe: buildRecipe,
    scoreRaw: scoreRaw,
    computeSubs: computeSubs,
    normalizeWeights: normalizeWeights,
    normalizeRaw: normalizeRaw,
    needsWork: needsWork,
    diagnose: diagnose,
    finalizeHuman: finalizeHuman,
    metricDetail: metricDetail,
    gradeOf: gradeOf,
    gradeInfo: gradeInfo,
    curveLookup: curveLookup,
    fmtInt: fmtInt,
    fmtK: fmtK
  };
});
