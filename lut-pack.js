/* PhotoLutPack (v14) — ⑪ 컬러 그레이딩 / 내장 필름·시네마 LUT 프리셋 15종 + .cube 불러오기 + 비포/애프터 슬라이더
 * - 실제 3D LUT 엔진: 15종 프리셋을 컬러 파이프라인(화이트밸런스 게인 → 채도 → 레벨/감마 → S커브 →
 *   스플릿 토닝)으로 25³ 격자에 구워(bake) 두고, 캔버스 픽셀마다 트라이리니어 보간으로 적용한다.
 *   CSS filter 같은 가짜 처리는 쓰지 않는다. (그레인 · 할레이션은 LUT 뒤 픽셀 후처리)
 * - .cube 3D LUT 파일(Adobe/Resolve 표준 텍스트)을 읽어 같은 트라이리니어 엔진으로 적용한다.
 *   LUT_3D_SIZE · DOMAIN_MIN/MAX · TITLE 지원(1D LUT 은 안내 후 제외).
 * - 강도 슬라이더 0~100%: 원본 ↔ LUT 결과를 픽셀 단위로 섞는다.
 * - 비포/애프터: 원본 캔버스 위에 LUT 결과 캔버스를 덮고 clip-path 로 나눠 좌우로 쓸어 비교한다.
 * - JPEG / PNG 내보내기(APK 는 Pictures/포토셀렉터/LUT/ 갤러리, 웹은 파일 다운로드).
 * - 외부 라이브러리 없음 · 모든 처리는 이 기기 안에서 이뤄진다. */
(function (root) {
  'use strict';

  var S = root.PSSafe || { escHtml: function (x) { return String(x).replace(/[<>&"]/g, ''); } };
  var esc = S.escHtml;

  var LUT_SIZE = 25;          // 내장 프리셋 격자 크기 (25³ = 15,625개 격자점)
  var PREVIEW_SIDE = 720;     // 미리보기 긴 변(px)
  var CUBE_MAX_SIZE = 65;     // .cube 최대 허용 격자 크기 (안전 상한)

  /* ---------- 색 파이프라인 구성 요소 (0~1 범위) ---------- */

  function clamp01(x) { return x < 0 ? 0 : (x > 1 ? 1 : x); }
  function mix(a, b, t) { return a + (b - a) * t; }
  function sat(r, g, b, s) {
    var y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return [y + (r - y) * s, y + (g - y) * s, y + (b - y) * s];
  }
  /* S자 대비 커브: 직선 x 와 smoothstep 을 p 만큼 섞는다 */
  function sCurve(x, p) { var s = x * x * (3 - 2 * x); return x + (s - x) * p; }
  /* 레벨: 검정점 black · 흰점 white 사이를 0~1 로 다시 매핑하고 감마를 적용 */
  function levels(x, black, white, gamma) {
    var t = (x - black) / ((white - black) || 1e-6);
    if (t < 0) t = 0; else if (t > 1) t = 1;
    return gamma === 1 ? t : Math.pow(t, gamma);
  }
  /* 스플릿 토닝: 그림자(sh)와 하이라이트(hi)에 서로 다른 색 승수를 곱한다 */
  function splitTone(r, g, b, sh, hi, amt) {
    var y = clamp01(0.2126 * r + 0.7152 * g + 0.0722 * b);
    var wh = y * y, ws = (1 - y) * (1 - y), a = amt == null ? 1 : amt;
    return [
      r * (1 + (sh[0] - 1) * ws * a + (hi[0] - 1) * wh * a),
      g * (1 + (sh[1] - 1) * ws * a + (hi[1] - 1) * wh * a),
      b * (1 + (sh[2] - 1) * ws * a + (hi[2] - 1) * wh * a)
    ];
  }

  /* 옵션 → 픽셀 색변환 함수. o 필드: wb[3] · exp(스톱) · sat · black · white · gamma · scurve · sh · hi · tintAmt · bw · bwMix · tone[3] */
  function makeFn(o) {
    return function (r, g, b) {
      r = clamp01(r); g = clamp01(g); b = clamp01(b);
      if (o.exp) { var k = Math.pow(2, o.exp); r *= k; g *= k; b *= k; }
      if (o.wb) { r *= o.wb[0]; g *= o.wb[1]; b *= o.wb[2]; }
      if (o.bw) {
        var y = o.bwMix ? (0.30 * r + 0.55 * g + 0.15 * b) : (0.2126 * r + 0.7152 * g + 0.0722 * b);
        y = levels(y, o.black || 0, o.white == null ? 1 : o.white, o.gamma || 1);
        if (o.scurve) y = sCurve(y, o.scurve);
        var tn = o.tone || [1, 1, 1];
        return [clamp01(y * tn[0]), clamp01(y * tn[1]), clamp01(y * tn[2])];
      }
      if (o.sat != null) { var s = sat(r, g, b, o.sat); r = s[0]; g = s[1]; b = s[2]; }
      var blk = o.black || 0, wht = o.white == null ? 1 : o.white, gm = o.gamma || 1, sc = o.scurve || 0;
      r = levels(r, blk, wht, gm); g = levels(g, blk, wht, gm); b = levels(b, blk, wht, gm);
      if (sc) { r = sCurve(r, sc); g = sCurve(g, sc); b = sCurve(b, sc); }
      if (o.sh || o.hi) { var t = splitTone(r, g, b, o.sh || [1, 1, 1], o.hi || [1, 1, 1], o.tintAmt); r = t[0]; g = t[1]; b = t[2]; }
      return [clamp01(r), clamp01(g), clamp01(b)];
    };
  }

  /* ---------- 내장 필름 · 시네마 · 인물 · 흑백 LUT 24종 ---------- */
  /* cat: 필터 칩 분류 — film(필름) · portrait(인물) · cinema(시네마) · cool(야경·쿨) · bw(흑백) */

  var CATS = [
    { id: 'all', label: '전체' },
    { id: 'film', label: '필름' },
    { id: 'portrait', label: '인물' },
    { id: 'cinema', label: '시네마' },
    { id: 'cool', label: '야경·쿨' },
    { id: 'bw', label: '흑백' },
    { id: 'cube', label: '내 .cube' }
  ];

  var PRESETS = [
    { id: 'gold200', name: 'Kodak Gold 200', tag: 'gold200', cat: 'film', grain: 0.34, halation: 0.30,
      fn: makeFn({ wb: [1.06, 1.01, 0.90], sat: 1.18, black: 0.012, scurve: 0.34, sh: [0.97, 1.01, 0.97], hi: [1.05, 1.01, 0.86], gamma: 1.02 }) },
    { id: 'portra400', name: 'Portra 400', tag: 'portra400', cat: 'portrait', grain: 0.24, halation: 0.16,
      fn: makeFn({ wb: [1.03, 1.00, 0.955], sat: 1.04, black: 0.03, white: 0.985, scurve: 0.2, sh: [0.98, 1.01, 1.02], hi: [1.04, 1.01, 0.93], gamma: 1.0 }) },
    { id: 'portra800', name: 'Portra 800', tag: 'portra800', cat: 'film', grain: 0.46, halation: 0.48,
      fn: makeFn({ wb: [1.05, 0.985, 0.93], sat: 1.08, black: 0.04, white: 0.97, scurve: 0.3, sh: [1.02, 0.97, 1.05], hi: [1.05, 1.0, 0.9], gamma: 1.02 }) },
    { id: 'cinestill800t', name: 'CineStill 800T', tag: 'cinestill800t', cat: 'cinema', grain: 0.5, halation: 1.0,
      fn: makeFn({ wb: [0.93, 1.0, 1.13], sat: 1.12, black: 0.028, white: 0.98, scurve: 0.28, sh: [0.9, 1.01, 1.14], hi: [1.06, 0.99, 1.04], gamma: 1.02 }) },
    { id: 'ektar100', name: 'Ektar 100', tag: 'ektar100', cat: 'film', grain: 0.12, halation: 0.1,
      fn: makeFn({ wb: [1.02, 1.0, 0.98], sat: 1.34, black: 0.01, scurve: 0.48, sh: [0.97, 0.99, 1.04], hi: [1.03, 1.0, 0.95], gamma: 1.04 }) },
    { id: 'superia400', name: 'Fujifilm Superia 400', tag: 'superia400', cat: 'film', grain: 0.4, halation: 0.38,
      fn: makeFn({ wb: [0.985, 1.025, 0.995], sat: 1.16, black: 0.018, scurve: 0.34, sh: [0.92, 1.03, 0.99], hi: [1.03, 0.98, 1.04], gamma: 1.02 }) },
    { id: 'velvia50', name: 'Velvia 50', tag: 'velvia50', cat: 'film', grain: 0.1, halation: 0.1,
      fn: makeFn({ wb: [1.03, 1.02, 0.97], sat: 1.46, black: 0.012, scurve: 0.58, sh: [0.97, 1.0, 1.03], hi: [1.04, 1.01, 0.95], gamma: 1.06 }) },
    { id: 'provia100f', name: 'Provia 100F', tag: 'provia100f', cat: 'film', grain: 0.1, halation: 0.1,
      fn: makeFn({ wb: [0.99, 1.0, 1.03], sat: 1.1, black: 0.008, scurve: 0.36, sh: [0.97, 0.995, 1.03], hi: [1.01, 1.0, 0.99], gamma: 1.02 }) },
    { id: 'classicchrome', name: 'Classic Chrome', tag: 'classicchrome', cat: 'film', grain: 0.22, halation: 0.2,
      fn: makeFn({ wb: [1.0, 1.0, 1.0], sat: 0.72, black: 0.055, white: 0.955, scurve: 0.36, sh: [0.93, 0.99, 1.07], hi: [1.06, 1.01, 0.93], gamma: 1.0 }) },
    { id: 'hp5', name: 'Ilford HP5', tag: 'hp5', cat: 'bw', grain: 0.65, halation: 0.18,
      fn: makeFn({ bw: true, bwMix: true, black: 0.03, white: 0.985, scurve: 0.4, gamma: 1.0, tone: [1.0, 0.995, 0.975] }) },
    { id: 'trix400', name: 'Tri-X 400', tag: 'trix400', cat: 'bw', grain: 0.55, halation: 0.18,
      fn: makeFn({ bw: true, bwMix: false, black: 0.005, white: 0.97, scurve: 0.68, gamma: 1.12, tone: [0.995, 0.995, 1.0] }) },
    { id: 'tealorange', name: 'Teal & Orange', tag: 'tealorange', cat: 'cinema', grain: 0.2, halation: 0.3,
      fn: makeFn({ wb: [1.03, 1.0, 0.99], sat: 1.1, black: 0.02, scurve: 0.3, sh: [0.86, 1.03, 1.12], hi: [1.12, 1.01, 0.84], gamma: 1.0 }) },
    { id: 'moodyforest', name: 'Moody Forest', tag: 'moodyforest', cat: 'cinema', grain: 0.26, halation: 0.16,
      fn: makeFn({ wb: [0.95, 1.0, 0.98], sat: 0.72, black: 0.045, white: 0.98, scurve: 0.3, sh: [0.92, 1.04, 0.98], hi: [1.02, 1.02, 0.94], gamma: 0.95, exp: -0.08 }) },
    { id: 'bluehour', name: 'Blue Hour', tag: 'bluehour', cat: 'cool', grain: 0.3, halation: 0.4,
      fn: makeFn({ wb: [0.89, 0.97, 1.13], sat: 1.06, black: 0.02, white: 0.985, scurve: 0.3, sh: [0.86, 0.96, 1.16], hi: [1.02, 0.96, 1.1], gamma: 1.0, exp: -0.1 }) },
    { id: 'softmatte', name: 'Soft Matte', tag: 'softmatte', cat: 'cinema', grain: 0.3, halation: 0.2,
      fn: makeFn({ wb: [1.01, 1.0, 0.985], sat: 0.86, black: 0.085, white: 0.925, scurve: 0.08, sh: [0.98, 0.99, 1.04], hi: [1.03, 1.0, 0.95], gamma: 1.0 }) },
    /* ---- 무료/오픈 스타일 LUT 9종 추가 (총 24종) ---- */
    { id: 'softskin', name: 'Soft Skin (인물 피부톤)', tag: 'softskin', cat: 'portrait', grain: 0.15, halation: 0.15,
      fn: makeFn({ wb: [1.03, 1.0, 0.98], sat: 0.95, black: 0.035, white: 0.99, scurve: 0.15, sh: [1.0, 0.99, 1.01], hi: [1.04, 1.0, 0.94], gamma: 1.0 }) },
    { id: 'cleanbright', name: 'Clean Bright (클린 화이트)', tag: 'cleanbright', cat: 'portrait', grain: 0.08, halation: 0.1,
      fn: makeFn({ wb: [1.0, 1.0, 1.02], sat: 0.98, black: 0.01, white: 1.0, scurve: 0.15, sh: [0.99, 1.0, 1.02], hi: [1.0, 1.01, 1.02], gamma: 1.0, exp: 0.18 }) },
    { id: 'goldenhourwarm', name: 'Golden Hour Warm', tag: 'goldenhourwarm', cat: 'portrait', grain: 0.22, halation: 0.45,
      fn: makeFn({ wb: [1.08, 1.01, 0.86], sat: 1.18, black: 0.015, scurve: 0.32, sh: [0.98, 1.0, 0.96], hi: [1.08, 1.02, 0.82], gamma: 1.02 }) },
    { id: 'nordiccool', name: 'Nordic Cool', tag: 'nordiccool', cat: 'cool', grain: 0.15, halation: 0.15,
      fn: makeFn({ wb: [0.94, 1.0, 1.07], sat: 0.9, black: 0.03, white: 0.97, scurve: 0.25, sh: [0.94, 1.0, 1.07], hi: [1.0, 1.01, 1.03], gamma: 1.0 }) },
    { id: 'tokyonight', name: 'Tokyo Night', tag: 'tokyonight', cat: 'cool', grain: 0.4, halation: 0.7,
      fn: makeFn({ wb: [0.9, 0.97, 1.14], sat: 1.15, black: 0.02, white: 0.985, scurve: 0.3, sh: [0.86, 0.95, 1.16], hi: [1.1, 0.98, 1.08], gamma: 1.0, exp: -0.05 }) },
    { id: 'cafevintage', name: 'Cafe Vintage', tag: 'cafevintage', cat: 'portrait', grain: 0.4, halation: 0.25,
      fn: makeFn({ wb: [1.05, 1.0, 0.92], sat: 0.8, black: 0.07, white: 0.94, scurve: 0.2, sh: [1.02, 0.99, 0.94], hi: [1.04, 1.0, 0.9], gamma: 1.0 }) },
    { id: 'silvergelatin', name: 'Silver Gelatin B&W', tag: 'silvergelatin', cat: 'bw', grain: 0.35, halation: 0.15,
      fn: makeFn({ bw: true, bwMix: false, black: 0.02, white: 0.99, scurve: 0.45, gamma: 1.05, tone: [0.99, 1.0, 1.02] }) },
    { id: 'highkeybw', name: 'High Key B&W', tag: 'highkeybw', cat: 'bw', grain: 0.2, halation: 0.2,
      fn: makeFn({ bw: true, bwMix: true, black: 0.0, white: 0.9, scurve: 0.1, gamma: 0.92, tone: [1.0, 1.0, 1.0], exp: 0.15 }) },
    { id: 'mutedgreen', name: 'Muted Green', tag: 'mutedgreen', cat: 'cool', grain: 0.25, halation: 0.15,
      fn: makeFn({ wb: [0.97, 1.02, 0.96], sat: 0.78, black: 0.04, white: 0.98, scurve: 0.22, sh: [0.95, 1.02, 0.97], hi: [1.0, 1.02, 0.95], gamma: 1.0 }) }
  ];

  /* ---------- 3D LUT 격자 · 트라이리니어 보간 ---------- */

  /* 색변환 함수를 N³ 격자(.cube 와 같은 순서: R 이 가장 빠름)에 굽는다 */
  function bakeLut(fn, N) {
    N = N || LUT_SIZE;
    var data = new Float32Array(N * N * N * 3);
    var p = 0;
    for (var bi = 0; bi < N; bi++) {
      var b = bi / (N - 1);
      for (var gi = 0; gi < N; gi++) {
        var g = gi / (N - 1);
        for (var ri = 0; ri < N; ri++) {
          var c = fn(ri / (N - 1), g, b);
          data[p++] = c[0]; data[p++] = c[1]; data[p++] = c[2];
        }
      }
    }
    return { size: N, data: data, domainMin: [0, 0, 0], domainMax: [1, 1, 1], title: '' };
  }

  /* 격자점 인덱스: r + N·(g + N·b) */
  function latticeIndex(lut, ri, gi, bi) { return (ri + lut.size * (gi + lut.size * bi)) * 3; }

  /* 트라이리니어 보간으로 LUT 색을 읽는다. 입력 0~1 → 출력 0~1 */
  function sampleLut(lut, r, g, b) {
    var N = lut.size, d = lut.data, dmin = lut.domainMin || [0, 0, 0], dmax = lut.domainMax || [1, 1, 1];
    var nr = (r - dmin[0]) / ((dmax[0] - dmin[0]) || 1), ng = (g - dmin[1]) / ((dmax[1] - dmin[1]) || 1), nb = (b - dmin[2]) / ((dmax[2] - dmin[2]) || 1);
    nr = clamp01(nr); ng = clamp01(ng); nb = clamp01(nb);
    var fr = nr * (N - 1), fg = ng * (N - 1), fb = nb * (N - 1);
    var r0 = Math.floor(fr), g0 = Math.floor(fg), b0 = Math.floor(fb);
    var r1 = r0 < N - 1 ? r0 + 1 : r0, g1 = g0 < N - 1 ? g0 + 1 : g0, b1 = b0 < N - 1 ? b0 + 1 : b0;
    var tr = fr - r0, tg = fg - g0, tb = fb - b0;
    var i000 = latticeIndex(lut, r0, g0, b0), i100 = latticeIndex(lut, r1, g0, b0);
    var i010 = latticeIndex(lut, r0, g1, b0), i110 = latticeIndex(lut, r1, g1, b0);
    var i001 = latticeIndex(lut, r0, g0, b1), i101 = latticeIndex(lut, r1, g0, b1);
    var i011 = latticeIndex(lut, r0, g1, b1), i111 = latticeIndex(lut, r1, g1, b1);
    var out = [0, 0, 0];
    for (var ch = 0; ch < 3; ch++) {
      var c00 = d[i000 + ch] + (d[i100 + ch] - d[i000 + ch]) * tr;
      var c10 = d[i010 + ch] + (d[i110 + ch] - d[i010 + ch]) * tr;
      var c01 = d[i001 + ch] + (d[i101 + ch] - d[i001 + ch]) * tr;
      var c11 = d[i011 + ch] + (d[i111 + ch] - d[i011 + ch]) * tr;
      var c0 = c00 + (c10 - c00) * tg;
      var c1 = c01 + (c11 - c01) * tg;
      out[ch] = c0 + (c1 - c0) * tb;
    }
    return out;
  }

  /* ---------- .cube 텍스트 파서 ---------- */

  /* 표준 .cube 텍스트 → { title, size, data, domainMin, domainMax } (실패 시 Error) */
  function parseCube(text) {
    if (typeof text !== 'string' || !text.length) throw new Error('빈 .cube 파일');
    var lines = text.split(/\r?\n/);
    var size = 0, oneD = 0, title = '', dmin = [0, 0, 0], dmax = [1, 1, 1];
    var vals = [];
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i].trim();
      if (!ln || ln.charAt(0) === '#') continue;
      var up = ln.toUpperCase();
      if (up.indexOf('TITLE') === 0) {
        var m = /TITLE\s+"?([^"]*)"?/i.exec(ln);
        title = m ? m[1].trim() : '';
        continue;
      }
      if (up.indexOf('LUT_3D_SIZE') === 0) { size = parseInt(ln.split(/\s+/)[1], 10) || 0; continue; }
      if (up.indexOf('LUT_1D_SIZE') === 0) { oneD = parseInt(ln.split(/\s+/)[1], 10) || 0; continue; }
      if (up.indexOf('DOMAIN_MIN') === 0) { var mn = ln.split(/\s+/); dmin = [Number(mn[1]), Number(mn[2]), Number(mn[3])]; continue; }
      if (up.indexOf('DOMAIN_MAX') === 0) { var mx = ln.split(/\s+/); dmax = [Number(mx[1]), Number(mx[2]), Number(mx[3])]; continue; }
      if (up.indexOf('LUT_3D_INPUT_RANGE') === 0) continue;
      var f = ln.split(/\s+/);
      if (f.length >= 3) {
        var a = Number(f[0]), b = Number(f[1]), c = Number(f[2]);
        if (isFinite(a) && isFinite(b) && isFinite(c)) vals.push(a, b, c);
      }
    }
    if (!size && oneD) throw new Error('1D LUT(' + oneD + ')은 지원하지 않아요 — 3D .cube 를 넣어 주세요');
    if (!size) throw new Error('LUT_3D_SIZE 가 없어요');
    if (size < 2 || size > CUBE_MAX_SIZE) throw new Error('LUT_3D_SIZE ' + size + ' 범위 밖 (2~' + CUBE_MAX_SIZE + ')');
    var need = size * size * size * 3;
    if (vals.length < need) throw new Error('격자 데이터가 부족해요 (' + (vals.length / 3) + ' / ' + (size * size * size) + ')');
    var data = new Float32Array(need);
    for (var j = 0; j < need; j++) data[j] = vals[j];
    if (!(dmin[0] < dmax[0] && dmin[1] < dmax[1] && dmin[2] < dmax[2])) { dmin = [0, 0, 0]; dmax = [1, 1, 1]; }
    return { title: title || ('사용자 .cube ' + size + '³'), size: size, data: data, domainMin: dmin, domainMax: dmax };
  }

  /* ---------- 픽셀 적용 (LUT + 강도 + 그레인 + 할레이션) ---------- */

  /* 결정적 해시 노이즈 (같은 좌표·시드 → 같은 값) */
  function hashNoise(x, y, seed) {
    var n = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
    n = (n ^ (n >>> 13)) * 1274126177 | 0;
    n = n ^ (n >>> 16);
    return ((n >>> 0) / 4294967295) * 2 - 1;
  }

  /* 하이라이트 마스크를 상자 블러(가로 → 세로)로 번지게 해 할레이션 광暈을 만든다 */
  function blurMask(mask, w, h, radius) {
    var tmp = new Float32Array(w * h), out = new Float32Array(w * h);
    var i, x, y, sum, cnt, lo, hi;
    for (y = 0; y < h; y++) {
      sum = 0; cnt = 0;
      for (x = 0; x < w + radius; x++) {
        if (x < w) { sum += mask[y * w + x]; cnt++; }
        if (x - radius * 2 - 1 >= 0 && x - radius * 2 - 1 < w) { sum -= mask[y * w + (x - radius * 2 - 1)]; cnt--; }
        var tx = x - radius;
        if (tx >= 0 && tx < w) tmp[y * w + tx] = cnt ? sum / cnt : 0;
      }
    }
    for (x = 0; x < w; x++) {
      sum = 0; cnt = 0;
      for (y = 0; y < h + radius; y++) {
        if (y < h) { sum += tmp[y * w + x]; cnt++; }
        if (y - radius * 2 - 1 >= 0 && y - radius * 2 - 1 < h) { sum -= tmp[(y - radius * 2 - 1) * w + x]; cnt--; }
        var ty = y - radius;
        if (ty >= 0 && ty < h) out[ty * w + x] = cnt ? sum / cnt : 0;
      }
    }
    return out;
  }

  /* ImageData 픽셀에 LUT 를 적용한다.
   * opts: { intensity 0~100, grain 0~1, halation 0~1, grainOn, halationOn, seed } — 제자리(in-place) 수정 후 같은 객체 반환 */
  function applyLutToImageData(img, lut, opts) {
    opts = opts || {};
    var w = img.width, h = img.height, d = img.data, n = w * h;
    var t = clamp01((opts.intensity == null ? 100 : opts.intensity) / 100);
    var i, p, r, g, b, c;
    for (i = 0, p = 0; i < n; i++, p += 4) {
      r = d[p] / 255; g = d[p + 1] / 255; b = d[p + 2] / 255;
      c = sampleLut(lut, r, g, b);
      d[p] = Math.round(clamp01(r + (c[0] - r) * t) * 255);
      d[p + 1] = Math.round(clamp01(g + (c[1] - g) * t) * 255);
      d[p + 2] = Math.round(clamp01(b + (c[2] - b) * t) * 255);
    }
    // 할레이션: 밝은 하이라이트가 붉은 주황으로 번지는 필름 현상 효과
    var hal = (opts.halationOn === false) ? 0 : (Number(opts.halation) || 0) * t;
    if (hal > 0.01) {
      var mask = new Float32Array(n);
      for (i = 0, p = 0; i < n; i++, p += 4) {
        var y = (0.2126 * d[p] + 0.7152 * d[p + 1] + 0.0722 * d[p + 2]) / 255;
        mask[i] = y > 0.78 ? (y - 0.78) / 0.22 : 0;
      }
      var rad = Math.max(1, Math.round(Math.min(w, h) * 0.012));
      var glow = blurMask(mask, w, h, rad);
      for (i = 0, p = 0; i < n; i++, p += 4) {
        var gv = glow[i] * hal;
        if (gv > 0.004) {
          d[p] = Math.min(255, d[p] + gv * 170);
          d[p + 1] = Math.min(255, d[p + 1] + gv * 62);
          d[p + 2] = Math.min(255, d[p + 2] + gv * 18);
        }
      }
    }
    // 그레인: 밝은 곳은 덜 보이게(휘도 가중) 결정적 노이즈를 더한다
    var gr = (opts.grainOn === false) ? 0 : (Number(opts.grain) || 0) * t;
    if (gr > 0.01) {
      var seed = (opts.seed == null ? 7 : opts.seed) | 0;
      for (var yy = 0; yy < h; yy++) {
        for (var xx = 0; xx < w; xx++) {
          var pp = (yy * w + xx) * 4;
          var lum = (0.2126 * d[pp] + 0.7152 * d[pp + 1] + 0.0722 * d[pp + 2]) / 255;
          var amp = gr * 30 * (1 - lum * 0.55);
          var nz = hashNoise(xx, yy, seed) * amp;
          d[pp] = Math.max(0, Math.min(255, d[pp] + nz));
          d[pp + 1] = Math.max(0, Math.min(255, d[pp + 1] + nz));
          d[pp + 2] = Math.max(0, Math.min(255, d[pp + 2] + nz));
        }
      }
    }
    return img;
  }

  /* 원본 캔버스 → LUT 적용 캔버스 반환 (원본은 그대로 둔다) */
  function processCanvas(srcCanvas, lut, opts) {
    var out = document.createElement('canvas');
    out.width = srcCanvas.width; out.height = srcCanvas.height;
    var octx = out.getContext('2d', { willReadFrequently: true });
    octx.drawImage(srcCanvas, 0, 0);
    var id = octx.getImageData(0, 0, out.width, out.height);
    applyLutToImageData(id, lut, opts);
    octx.putImageData(id, 0, 0);
    return out;
  }

  /* ---------- 상태 · LUT 캐시 ---------- */

  var state = { inited: false, photoId: null, presetId: 'gold200', cat: 'all', cube: null, cubeName: '', strength: 80, grainOn: true, halationOn: true, pos: 50, busy: false, lastMs: 0, lastStats: null, thumbsFor: null, cmpMode: 'split', customs: [], activeCustom: null };
  var baked = {};
  var cache = { before: null, after: null, srcW: 0, srcH: 0, token: 0 };
  var photoCache = {};
  var thumbBase = null;          // 썸네일 미리보기용 작은 원본 캔버스 (96×64 이내)

  function $(id) { return document.getElementById(id); }
  function toast(msg) { try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast(msg); } catch (e) {} }
  function psAndroid() { try { return (typeof root.PSAndroid !== 'undefined' && root.PSAndroid) ? root.PSAndroid : null; } catch (e) { return null; } }

  function presetOf(id) {
    for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === id) return PRESETS[i];
    return PRESETS[0];
  }
  /* 프리셋 LUT 격자 (지연 베이크 후 캐시) */
  function lutForPreset(id) {
    if (baked[id]) return baked[id];
    var pr = presetOf(id);
    var lut = bakeLut(pr.fn, LUT_SIZE);
    lut.title = pr.name;
    baked[id] = lut;
    return lut;
  }
  /* 현재 선택(LUT 15종 또는 불러온 .cube) */
  function currentLut() {
    if (state.presetId === 'custom' && state.cube) return state.cube;
    return lutForPreset(state.presetId);
  }
  function currentOpts() {
    var pr = state.presetId === 'custom' ? { grain: 0.25, halation: 0.25 } : presetOf(state.presetId);
    return { intensity: state.strength, grain: pr.grain || 0, halation: pr.halation || 0, grainOn: state.grainOn, halationOn: state.halationOn, seed: 7 };
  }

  /* ---------- 사진 불러오기 ---------- */

  function photos() { return (root.PSApp && root.PSApp.getAllPhotos) ? root.PSApp.getAllPhotos() : []; }
  function photoById(id) { var ps = photos(); for (var i = 0; i < ps.length; i++) if (ps[i].id === id) return ps[i]; return null; }

  function fillPhotoSelect() {
    var sel = $('lutPhoto');
    if (!sel) return;
    var ps = photos().slice().sort(function (a, b) { return (b.total || 0) - (a.total || 0); });
    if (!ps.length) { sel.innerHTML = '<option value="">사진 없음 — 먼저 사진을 추가하세요</option>'; return; }
    sel.innerHTML = ps.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + ' · ' + (root.PSScoreScale ? root.PSScoreScale.toDisplay(p.total || 0) : Math.round((p.total || 0) * 3 - 100)) + '점</option>'; }).join('');
    if (state.photoId && photoById(state.photoId)) sel.value = state.photoId;
    else { state.photoId = ps[0].id; sel.value = ps[0].id; }
  }

  /* 사진 blob → 캔버스 (긴 변 maxSide 이하) */
  function loadPhotoCanvas(id, maxSide) {
    var key = id + '@' + maxSide;
    if (photoCache[key]) return Promise.resolve(photoCache[key]);
    return root.PSApp.getPhotoBlob(id).then(function (res) {
      if (!res || !res.blob) throw new Error('사진 파일을 찾지 못했어요');
      var url = URL.createObjectURL(res.blob);
      return new Promise(function (resolve, reject) {
        var img = new Image();
        img.onload = function () {
          var nw = img.naturalWidth, nh = img.naturalHeight;
          var s = Math.min(1, maxSide / Math.max(nw, nh));
          var w = Math.max(1, Math.round(nw * s)), h = Math.max(1, Math.round(nh * s));
          var c = document.createElement('canvas');
          c.width = w; c.height = h;
          var ctx = c.getContext('2d', { willReadFrequently: true });
          ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, w, h);
          URL.revokeObjectURL(url);
          photoCache[key] = { canvas: c, naturalW: nw, naturalH: nh };
          resolve(photoCache[key]);
        };
        img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('사진을 열지 못했어요')); };
        img.src = url;
      });
    });
  }

  /* ---------- 미리보기 · 비포/애프터 그리기 ---------- */

  function copyCanvas(src) {
    var c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
    c.getContext('2d').drawImage(src, 0, 0);
    return c;
  }

  function updateComparePos() {
    var after = $('lutAfter'), handle = $('lutHandle'), box = $('lutCompare');
    if (!after || !box) return;
    var pos = state.pos;
    var side = state.cmpMode === 'side';
    box.classList.toggle('is-side', side);
    after.style.clipPath = side ? 'none' : ('inset(0 0 0 ' + pos + '%)');
    after.style.webkitClipPath = side ? 'none' : ('inset(0 0 0 ' + pos + '%)');
    if (handle) handle.style.left = pos + '%';
    var pl = $('lutPosLbl'); if (pl) pl.textContent = Math.round(pos) + '%';
    box.setAttribute('data-pos', String(Math.round(pos)));
    box.setAttribute('aria-valuenow', String(Math.round(pos)));
    var bs = $('lutCmpSplit'), bd = $('lutCmpSide');
    if (bs) { bs.classList.toggle('is-on', !side); bs.setAttribute('aria-pressed', !side ? 'true' : 'false'); }
    if (bd) { bd.classList.toggle('is-on', side); bd.setAttribute('aria-pressed', side ? 'true' : 'false'); }
  }
  function setCompareMode(mode) {
    state.cmpMode = (mode === 'side') ? 'side' : 'split';
    updateComparePos();
  }

  /* ---------- v17: 사용자 커스텀 LUT 프리셋 (IndexedDB 영속화) ---------- */

  var IDBP = (typeof root.PhotoStore !== 'undefined') ? root.PhotoStore : null;
  function loadCustoms() {
    if (!IDBP || !IDBP.getAllLutPresets) { renderCustomList(); return Promise.resolve([]); }
    return IDBP.getAllLutPresets().then(function (list) {
      state.customs = (list || []).sort(function (a, b) { return (b.savedAt || 0) - (a.savedAt || 0); });
      renderCustomList();
      return state.customs;
    }).catch(function () { state.customs = []; renderCustomList(); return []; });
  }
  function renderCustomList() {
    var box = $('lutCustomList');
    if (!box) return;
    var list = state.customs || [];
    if (!list.length) { box.innerHTML = '<span class="rp-note" style="font-size:10.5px;color:var(--muted)">저장된 내 프리셋이 없어요.</span>'; return; }
    box.innerHTML = list.map(function (rec) {
      var on = state.activeCustom === rec.id;
      return '<span class="lut-custom-chip' + (on ? ' is-on' : '') + '" data-lut-custom="' + esc(rec.id) + '">' +
        '<button type="button" class="lcc-load" data-lut-custom-load="' + esc(rec.id) + '">' + esc(rec.name) + ' · ' + (rec.strength != null ? rec.strength : 80) + '%</button>' +
        '<button type="button" class="lcc-del" data-lut-custom-del="' + esc(rec.id) + '" aria-label="' + esc(rec.name) + ' 삭제">✕</button></span>';
    }).join('');
  }
  function saveCustomPreset() {
    var nameEl = $('lutCustomName');
    var name = (nameEl && nameEl.value ? nameEl.value : '').trim().slice(0, 24) || ('내 프리셋 ' + ((state.customs || []).length + 1));
    var rec = {
      id: 'u' + Date.now().toString(36) + Math.floor(Math.random() * 999),
      name: name,
      presetId: state.presetId,
      strength: state.strength, grainOn: !!state.grainOn, halationOn: !!state.halationOn,
      cubeName: state.cubeName || '',
      cube: null, savedAt: Date.now()
    };
    if (state.presetId === 'custom' && state.cube) {
      if (state.cube.size <= 33) {
        rec.cube = { title: state.cube.title || '', size: state.cube.size, domainMin: state.cube.domainMin || [0, 0, 0], domainMax: state.cube.domainMax || [1, 1, 1], data: Array.prototype.slice.call(state.cube.data) };
      } else {
        toast('.cube 격자가 커서(33³ 초과) 픽셀 데이터는 저장하지 않고 이름과 강도만 저장해요');
      }
    }
    var done = function (ok) {
      var info = $('lutCustomInfo');
      if (info) info.textContent = ok ? ('내 프리셋 “' + name + '” 저장됨 — 기기(IndexedDB)에 보관되어 다시 열어도 남아 있어요') : '프리셋 저장에 실패했어요 (IndexedDB 사용 불가)';
      toast(ok ? '내 LUT 프리셋을 저장했어요' : '프리셋을 저장하지 못했어요');
      if (nameEl) nameEl.value = '';
    };
    if (IDBP && IDBP.putLutPreset) {
      return IDBP.putLutPreset(rec).then(function (ok) { state.activeCustom = rec.id; return loadCustoms().then(function () { done(!!ok); return ok; }); });
    }
    state.customs.unshift(rec); renderCustomList(); done(true);
    return Promise.resolve(true);
  }
  function applyCustom(id) {
    var rec = (state.customs || []).filter(function (x) { return x.id === id; })[0];
    if (!rec) return false;
    if (rec.presetId === 'custom') {
      if (rec.cube && rec.cube.data) {
        state.cube = { title: rec.cube.title || rec.name, size: rec.cube.size, data: new Float32Array(rec.cube.data), domainMin: rec.cube.domainMin || [0, 0, 0], domainMax: rec.cube.domainMax || [1, 1, 1] };
        state.cubeName = rec.cubeName || rec.name;
        state.presetId = 'custom';
      } else {
        state.presetId = 'gold200';   // .cube 데이터 없이 저장된 경우 안전한 기본 프리셋으로
      }
    } else {
      state.presetId = rec.presetId || 'gold200';
    }
    state.strength = Math.max(0, Math.min(100, Number(rec.strength) || 80));
    state.grainOn = rec.grainOn !== false;
    state.halationOn = rec.halationOn !== false;
    state.activeCustom = rec.id;
    var st = $('lutStrength'); if (st) st.value = String(state.strength);
    var sv = $('lutStrengthVal'); if (sv) sv.textContent = state.strength + '%';
    var gr = $('lutGrain'); if (gr) gr.checked = state.grainOn;
    var ha = $('lutHalation'); if (ha) ha.checked = state.halationOn;
    renderPresets(); renderCustomList(); schedule();
    var info = $('lutCustomInfo'); if (info) info.textContent = '내 프리셋 “' + rec.name + '” 불러옴 — ' + (rec.presetId === 'custom' ? '.cube ' : presetOf(state.presetId).name) + ' · 강도 ' + state.strength + '%';
    toast('내 프리셋 “' + rec.name + '”을 적용했어요');
    return true;
  }
  function deleteCustom(id) {
    var rec = (state.customs || []).filter(function (x) { return x.id === id; })[0];
    if (!rec) return Promise.resolve(false);
    var fin = function (ok) {
      state.customs = (state.customs || []).filter(function (x) { return x.id !== id; });
      if (state.activeCustom === id) state.activeCustom = null;
      renderCustomList();
      var info = $('lutCustomInfo'); if (info) info.textContent = '내 프리셋 “' + rec.name + '” 삭제됨';
      toast('내 프리셋을 삭제했어요');
      return ok;
    };
    if (IDBP && IDBP.deleteLutPreset) return IDBP.deleteLutPreset(id).then(fin).catch(function () { return fin(false); });
    return Promise.resolve(fin(true));
  }

  function renderCompare(beforeCanvas, afterCanvas) {
    var b = $('lutBefore'), a = $('lutAfter');
    if (!b || !a) return;
    b.width = beforeCanvas.width; b.height = beforeCanvas.height;
    b.getContext('2d').drawImage(beforeCanvas, 0, 0);
    a.width = afterCanvas.width; a.height = afterCanvas.height;
    a.getContext('2d').drawImage(afterCanvas, 0, 0);
    cache.before = beforeCanvas; cache.after = afterCanvas;
    cache.srcW = beforeCanvas.width; cache.srcH = beforeCanvas.height;
    updateComparePos();
    var dims = $('lutDims');
    if (dims) dims.textContent = beforeCanvas.width + '×' + beforeCanvas.height + ' 미리보기 · 원본 ' + (cache.natW || beforeCanvas.width) + '×' + (cache.natH || beforeCanvas.height);
  }

  function renderPresets() {
    var catsBox = $('lutCats');
    if (catsBox) {
      catsBox.innerHTML = CATS.map(function (c) {
        var on = state.cat === c.id;
        var dis = (c.id === 'cube' && !state.cube);
        return '<button type="button" class="lut-cat' + (on ? ' is-on' : '') + (dis ? ' is-empty' : '') + '" data-lut-cat="' + esc(c.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(c.label) + '</button>';
      }).join('');
    }
    var box = $('lutPresets');
    if (!box) return;
    var visible = PRESETS.filter(function (p) {
      if (state.cat === 'all') return true;
      if (state.cat === 'cube') return false;
      return p.cat === state.cat;
    });
    var h = visible.map(function (p) {
      var on = state.presetId === p.id;
      return '<button type="button" class="lut-chip' + (on ? ' is-on' : '') + '" data-lut-preset="' + esc(p.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
        '<canvas class="lut-thumb" data-lut-thumb="' + esc(p.id) + '" width="96" height="64" aria-hidden="true"></canvas>' +
        '<span class="lut-chip-name">' + esc(p.name) + '</span></button>';
    }).join('');
    if (state.cube && (state.cat === 'all' || state.cat === 'cube')) {
      var onC = state.presetId === 'custom';
      h += '<button type="button" class="lut-chip lut-chip-cube' + (onC ? ' is-on' : '') + '" data-lut-preset="custom" aria-pressed="' + (onC ? 'true' : 'false') + '">' +
        '<canvas class="lut-thumb" data-lut-thumb="custom" width="96" height="64" aria-hidden="true"></canvas>' +
        '<span class="lut-chip-name">' + esc(state.cube.title || state.cubeName) + ' (.cube ' + state.cube.size + '³)</span></button>';
    }
    if (!h) h = '<p class="gs-empty">아직 불러온 .cube 파일이 없어요 — 아래 “.cube 불러오기”로 3D LUT 파일을 넣어 보세요.</p>';
    box.innerHTML = h;
    paintThumbs();
  }

  /* 선택 사진의 작은 원본(96×64 이내)을 만들어 둔다 — 프리셋 실시간 썸네일용 */
  function ensureThumbBase() {
    var rec = state.photoId && photoCache[state.photoId + '@' + PREVIEW_SIDE];
    if (!rec) return null;
    if (thumbBase && state.thumbsFor === state.photoId) return thumbBase;
    var src = rec.canvas, sw = src.width, sh = src.height;
    var tw = 96, th = Math.max(1, Math.round(tw * sh / sw));
    if (th > 64) { th = 64; tw = Math.max(1, Math.round(th * sw / sh)); }
    // cover 크롭으로 96×64 정확히
    var c = document.createElement('canvas'); c.width = 96; c.height = 64;
    var ctx = c.getContext('2d', { willReadFrequently: true });
    var sc = Math.max(96 / sw, 64 / sh);
    var dw = sw * sc, dh = sh * sc;
    ctx.drawImage(src, (96 - dw) / 2, (64 - dh) / 2, dw, dh);
    thumbBase = c;
    state.thumbsFor = state.photoId;
    return thumbBase;
  }

  /* 모든 프리셋 칩의 미니 캔버스에 현재 사진 + LUT 결과를 실시간으로 그린다 */
  function paintThumbs() {
    var base = null;
    try { base = ensureThumbBase(); } catch (e) { base = null; }
    if (!base) return 0;
    var baseData = base.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, 96, 64);
    var canvases = document.querySelectorAll('canvas[data-lut-thumb]');
    var done = 0;
    for (var i = 0; i < canvases.length; i++) {
      var cv = canvases[i], id = cv.getAttribute('data-lut-thumb');
      var lut;
      if (id === 'custom') { if (!state.cube) continue; lut = state.cube; }
      else lut = lutForPreset(id);
      var idata = new ImageData(new Uint8ClampedArray(baseData.data), 96, 64);
      try { applyLutToImageData(idata, lut, { intensity: 100, grainOn: false, halationOn: false }); } catch (eT) { continue; }
      if (cv.width !== 96) cv.width = 96;
      if (cv.height !== 64) cv.height = 64;
      cv.getContext('2d').putImageData(idata, 0, 0);
      done++;
    }
    return done;
  }

  /* 미리보기 처리 (지연 호출) */
  function processPreview() {
    var id = state.photoId;
    if (!id) return Promise.resolve(null);
    var token = ++cache.token;
    state.busy = true;
    var t0 = performance.now();
    return loadPhotoCanvas(id, PREVIEW_SIDE).then(function (rec) {
      if (token !== cache.token) return null;
      cache.natW = rec.naturalW; cache.natH = rec.naturalH;
      if (state.thumbsFor !== id) { thumbBase = null; paintThumbs(); }
      var before = copyCanvas(rec.canvas);
      var lut = currentLut();
      var after = processCanvas(rec.canvas, lut, currentOpts());
      if (token !== cache.token) return null;
      renderCompare(before, after);
      state.lastMs = Math.round(performance.now() - t0);
      state.busy = false;
      state.lastStats = { preset: state.presetId, ms: state.lastMs, w: before.width, h: before.height, strength: state.strength };
      var info = $('lutInfo');
      if (info) info.textContent = '적용: ' + (state.presetId === 'custom' ? (state.cube.title || state.cubeName) : presetOf(state.presetId).name) + ' · 강도 ' + state.strength + '% · 그레인 ' + (state.grainOn ? 'ON' : 'OFF') + ' · 할레이션 ' + (state.halationOn ? 'ON' : 'OFF') + ' · ' + before.width + '×' + before.height + ' · ' + state.lastMs + 'ms';
      return state.lastStats;
    }).catch(function (e) {
      state.busy = false;
      toast('LUT 미리보기 실패: ' + (e && e.message ? e.message : e));
      return null;
    });
  }

  var timer = null;
  function schedule() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () { timer = null; processPreview(); }, 30);
  }

  /* ---------- 내보내기 ---------- */

  function canvasToBlob(canvas, type, quality) {
    return new Promise(function (resolve) { canvas.toBlob(function (b) { resolve(b); }, type, quality); });
  }
  function blobToDataUrl(blob) {
    return new Promise(function (resolve) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result || '')); };
      r.onerror = function () { resolve(''); };
      r.readAsDataURL(blob);
    });
  }

  /* 현재 사진을 미리보기 해상도(앱이 보관한 최대 1080px 폭 프리뷰)로 LUT 적용해 내보낸다 */
  function exportImage(fmt) {
    var id = state.photoId;
    if (!id) { toast('먼저 사진을 골라 주세요'); return Promise.resolve(null); }
    var mime = fmt === 'jpg' ? 'image/jpeg' : 'image/png';
    var q = fmt === 'jpg' ? 0.93 : undefined;
    return loadPhotoCanvas(id, 2048).then(function (rec) {
      var out = processCanvas(rec.canvas, currentLut(), currentOpts());
      var p = photoById(id);
      var base = (p && p.name ? p.name.replace(/\.[^.]+$/, '') : 'photo');
      var tag = state.presetId === 'custom' ? 'cube' : state.presetId;
      var name = 'latioght_' + base.slice(0, 28) + '_' + tag + '.' + (fmt === 'jpg' ? 'jpg' : 'png');
      return canvasToBlob(out, mime, q).then(function (blob) {
        if (!blob) { toast('내보낼 이미지를 만들지 못했어요'); return null; }
        var A = psAndroid();
        if (A && typeof A.saveToGalleryAlbum === 'function') {
          return blobToDataUrl(blob).then(function (dataUrl) {
            var ret = A.saveToGalleryAlbum('LUT', name, dataUrl);
            var ok = (Number(ret) === 1 || ret === true);
            var info = $('lutInfo');
            if (info) info.textContent = ok ? ('Pictures/포토셀렉터/LUT/ 에 저장했어요 — ' + name + ' (' + Math.round(blob.size / 1024) + 'KB)') : '갤러리 저장에 실패했어요';
            toast(ok ? 'LUT 사진을 갤러리에 저장했어요' : '갤러리 저장에 실패했어요');
            return { ok: ok, name: name, size: blob.size, mode: 'mediastore' };
          });
        }
        root.PSApp.downloadBlob(name, blob);
        var info2 = $('lutInfo');
        if (info2) info2.textContent = name + ' (' + (fmt === 'jpg' ? 'JPEG' : 'PNG') + ' · ' + out.width + '×' + out.height + ' · ' + Math.round(blob.size / 1024) + 'KB) 내보내기 완료';
        state.lastExport = { name: name, size: blob.size, mode: 'download', fmt: fmt, w: out.width, h: out.height };
        toast('LUT ' + (fmt === 'jpg' ? 'JPEG' : 'PNG') + ' 를 내보냈어요');
        return state.lastExport;
      });
    }).catch(function (e) { toast('내보내기 실패: ' + (e && e.message ? e.message : e)); return null; });
  }

  /* ---------- .cube 불러오기 ---------- */

  function loadCubeText(text, fileName) {
    var cube = parseCube(text);
    state.cube = cube;
    state.cubeName = fileName || '';
    state.presetId = 'custom';
    renderPresets();
    var ci = $('lutCubeInfo');
    if (ci) ci.textContent = '불러온 .cube: ' + (cube.title || '') + ' · ' + cube.size + '³ (' + (cube.size * cube.size * cube.size) + '점) · DOMAIN ' + cube.domainMin.join(',') + ' ~ ' + cube.domainMax.join(',');
    schedule();
    return cube;
  }

  /* ---------- 이벤트 ---------- */

  function bind() {
    if (state.inited) return;
    state.inited = true;
    fillPhotoSelect();
    renderPresets();
    loadCustoms();
    updateComparePos();

    var sel = $('lutPhoto');
    if (sel) sel.addEventListener('change', function () { state.photoId = sel.value; schedule(); });
    var refresh = $('lutRefresh');
    if (refresh) refresh.addEventListener('click', function () { fillPhotoSelect(); schedule(); toast('LUT 미리보기를 갱신했어요'); });

    var cats = $('lutCats');
    if (cats) cats.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-lut-cat]') : null;
      if (!b) return;
      var cid = b.getAttribute('data-lut-cat');
      if (cid === 'cube' && !state.cube) { toast('아직 불러온 .cube 파일이 없어요 — “.cube 불러오기”를 눌러 주세요'); return; }
      state.cat = cid;
      renderPresets();
    });
    var presets = $('lutPresets');
    if (presets) presets.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-lut-preset]') : null;
      if (!b) return;
      state.presetId = b.getAttribute('data-lut-preset');
      renderPresets();
      schedule();
    });

    var st = $('lutStrength');
    if (st) st.addEventListener('input', function () {
      state.strength = Math.max(0, Math.min(100, Number(st.value) || 0));
      var sv = $('lutStrengthVal'); if (sv) sv.textContent = state.strength + '%';
      schedule();
    });
    var gr = $('lutGrain');
    if (gr) gr.addEventListener('change', function () { state.grainOn = !!gr.checked; schedule(); });
    var ha = $('lutHalation');
    if (ha) ha.addEventListener('change', function () { state.halationOn = !!ha.checked; schedule(); });

    var file = $('lutCubeFile');
    var btn = $('lutCubeBtn');
    if (btn && file) btn.addEventListener('click', function () { file.click(); });
    if (file) file.addEventListener('change', function () {
      var f = file.files && file.files[0];
      if (!f) return;
      if (f.size > 32 * 1024 * 1024) { toast('.cube 파일이 너무 커요 (최대 32MB)'); file.value = ''; return; }
      var fr = new FileReader();
      fr.onload = function () {
        try {
          var c = loadCubeText(String(fr.result || ''), f.name);
          toast('.cube LUT 적용: ' + (c.title || f.name) + ' · ' + c.size + '³');
        } catch (e) {
          var ci = $('lutCubeInfo'); if (ci) ci.textContent = '.cube 오류: ' + (e && e.message ? e.message : e);
          toast('.cube 파일을 읽지 못했어요: ' + (e && e.message ? e.message : e));
        }
      };
      fr.onerror = function () { toast('.cube 파일을 열지 못했어요'); };
      fr.readAsText(f);
      file.value = '';
    });

    var jb = $('lutSaveJpg');
    if (jb) jb.addEventListener('click', function () { exportImage('jpg'); });
    var pb = $('lutSavePng');
    if (pb) pb.addEventListener('click', function () { exportImage('png'); });

    // 비포/애프터 슬라이더 드래그 (v17: rAF 스로틀 · 포인터 캡처 · 분할/나란히 토글)
    var box = $('lutCompare');
    var handle = $('lutHandle');
    if (box) {
      var dragging = false, rafId = 0, pendingX = 0;
      var applyX = function () { rafId = 0; var r = box.getBoundingClientRect(); if (!r.width) return; state.pos = Math.max(0, Math.min(100, ((pendingX - r.left) / r.width) * 100)); updateComparePos(); };
      var setFromX = function (clientX) { pendingX = clientX; if (!rafId) rafId = requestAnimationFrame(applyX); };
      var down = function (ev) {
        if (state.cmpMode === 'side') return;
        dragging = true; try { box.setPointerCapture(ev.pointerId); } catch (e) {}
        setFromX(ev.clientX); ev.preventDefault();
      };
      box.addEventListener('pointerdown', down);
      if (handle) handle.addEventListener('pointerdown', down);
      box.addEventListener('pointermove', function (ev) { if (dragging) setFromX(ev.clientX); });
      var up = function (ev) { dragging = false; if (rafId) { cancelAnimationFrame(rafId); rafId = 0; if (ev && ev.clientX != null) applyX(); } };
      box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
      box.addEventListener('keydown', function (ev) {
        if (state.cmpMode === 'side') return;
        if (ev.key === 'ArrowLeft') { state.pos = Math.max(0, state.pos - 2); updateComparePos(); ev.preventDefault(); }
        else if (ev.key === 'ArrowRight') { state.pos = Math.min(100, state.pos + 2); updateComparePos(); ev.preventDefault(); }
      });
    }
    var bSplit = $('lutCmpSplit'), bSide = $('lutCmpSide');
    if (bSplit) bSplit.addEventListener('click', function () { setCompareMode('split'); });
    if (bSide) bSide.addEventListener('click', function () { setCompareMode('side'); });

    /* v17: 사용자 커스텀 프리셋 목록 (불러오기 · 삭제) */
    var cl = $('lutCustomList');
    if (cl) cl.addEventListener('click', function (ev) {
      var del = ev.target.closest ? ev.target.closest('[data-lut-custom-del]') : null;
      if (del) { deleteCustom(del.getAttribute('data-lut-custom-del')); return; }
      var ld = ev.target.closest ? ev.target.closest('[data-lut-custom-load]') : null;
      if (ld) { applyCustom(ld.getAttribute('data-lut-custom-load')); return; }
      var ch = ev.target.closest ? ev.target.closest('[data-lut-custom]') : null;
      if (ch) applyCustom(ch.getAttribute('data-lut-custom'));
    });
    var cs = $('lutCustomSave');
    if (cs) cs.addEventListener('click', function () { saveCustomPreset(); });
    var cn = $('lutCustomName');
    if (cn) cn.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); saveCustomPreset(); } });

    root.addEventListener('ps-tool-shown', function (ev) {
      if (ev && ev.detail && ev.detail.tool === 'lut') {
        fillPhotoSelect();
        renderPresets();
        schedule();
      }
    });
    root.addEventListener('ps-restored', function () { fillPhotoSelect(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  root.PSLutPack = {
    PRESETS: PRESETS, CATS: CATS, LUT_SIZE: LUT_SIZE, state: state,
    makeFn: makeFn, bakeLut: bakeLut, sampleLut: sampleLut, parseCube: parseCube,
    applyLutToImageData: applyLutToImageData, processCanvas: processCanvas, loadCubeText: loadCubeText,
    lutForPreset: lutForPreset, currentLut: currentLut, processPreview: processPreview, paintThumbs: paintThumbs,
    exportImage: exportImage, setComparePos: function (p) { state.pos = Math.max(0, Math.min(100, p)); updateComparePos(); },
    setCompareMode: setCompareMode, loadCustoms: loadCustoms, saveCustomPreset: saveCustomPreset, applyCustom: applyCustom, deleteCustom: deleteCustom
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.PSLutPack;
})(typeof window !== 'undefined' ? window : globalThis);
