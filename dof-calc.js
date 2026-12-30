/* PhotoDofCalc (v14) — ⑯·㉚ 피사계 심도(DoF) · 화각(FOV) · 과초점 거리 · 장노출 ND 계산기
 * - 보유 장비 두 대(EOS 5D Mark IV 1.0× 풀프레임 · EOS 80D 1.6× APS-C)를 나란히 놓고
 *   같은 초점거리·조리개·피사체 거리에서 전방/후방 심도(m) · 총 심도 · 과초점 거리 ·
 *   수평/수직/대각 화각(°) · 35mm 환산 초점거리를 계산해 SVG 단면도로 비교한다.
 * - 공식(회절 무시 · 무한 얇은 렌즈 근사):
 *     허용 착란원 c = 대각선 / 1500  (5D4 0.02885mm · 80D 0.01788mm)
 *     과초점 H = f² / (N·c) + f
 *     근한계 = s(H−f) / (H + s − 2f) ,  원한계 = s(H−f) / (H − s)  (s ≥ H 이면 ∞)
 * - ND 필터: 기본 셔터 × 2^(스톱) 으로 장노출 후 추천 셔터를 계산한다 (ND4=2스톱 … ND1000=10스톱).
 * - 외부 라이브러리 없음 · 이 기기 안에서만 계산. */
(function (root) {
  'use strict';

  var S = root.PSSafe || { escHtml: function (x) { return String(x).replace(/[<>&"]/g, ''); } };
  var esc = S.escHtml;

  /* 장비 프로필 — 센서 실측 크기(mm)와 대각선 기반 착란원을 쓴다 */
  var CAMERAS = [
    { id: '5d4', name: 'EOS 5D Mark IV', short: '5D4', crop: 1.0, sensorW: 36, sensorH: 24, mp: 30.4, pxW: 6720, pxH: 4480 },
    { id: '80d', name: 'EOS 80D', short: '80D', crop: 1.6, sensorW: 22.3, sensorH: 14.9, mp: 24.2, pxW: 6000, pxH: 4000 },
    { id: 'ae1', name: 'Canon AE-1 (35mm 필름)', short: 'AE-1', crop: 1.0, sensorW: 36, sensorH: 24, mp: 0, pxW: 0, pxH: 0 }
  ];

  /* 보유 렌즈 — 고르면 초점거리·조리개 기본값을 채운다 */
  var LENSES = [
    { id: '70200', name: 'EF 70-200mm f/2.8L IS (형아백통)', focal: 70, aperture: 2.8, apMin: 2.8, apMax: 32, cropOnly: false },
    { id: '50', name: 'EF 50mm f/1.8 STM', focal: 50, aperture: 1.8, apMin: 1.8, apMax: 22, cropOnly: false },
    { id: '55250', name: 'EF-S 55-250mm f/4-5.6 (80D 전용)', focal: 55, aperture: 4, apMin: 4, apMax: 22, cropOnly: true },
    { id: 'custom', name: '직접 입력', focal: 50, aperture: 2.8, apMin: 1.2, apMax: 32, cropOnly: false }
  ];

  var APERTURES = [1.2, 1.4, 1.8, 2, 2.8, 3.5, 4, 4.5, 5, 5.6, 6.3, 7.1, 8, 9, 10, 11, 13, 14, 16, 20, 22];
  var ND_LIST = [
    { stops: 2, name: 'ND4 (2스톱)' }, { stops: 3, name: 'ND8 (3스톱)' }, { stops: 4, name: 'ND16 (4스톱)' },
    { stops: 5, name: 'ND32 (5스톱)' }, { stops: 6, name: 'ND64 (6스톱)' }, { stops: 7, name: 'ND128 (7스톱)' },
    { stops: 8, name: 'ND256 (8스톱)' }, { stops: 9, name: 'ND512 (9스톱)' }, { stops: 10, name: 'ND1000 (10스톱)' }
  ];
  var BASE_SHUTTERS = [
    1 / 4000, 1 / 2000, 1 / 1000, 1 / 500, 1 / 250, 1 / 125, 1 / 60, 1 / 30, 1 / 15, 1 / 8, 1 / 4, 1 / 2,
    1, 2, 4, 8, 15, 30
  ];

  var state = { inited: false, last: null };

  function $(id) { return document.getElementById(id); }

  /* 센서 대각선(mm)과 허용 착란원 c(mm, 대각선/1500) */
  function diagonalOf(cam) { return Math.sqrt(cam.sensorW * cam.sensorW + cam.sensorH * cam.sensorH); }
  function circleOfConfusion(cam) { return diagonalOf(cam) / 1500; }

  /* 피사계 심도 계산. focal(mm) · aperture(f값) · distM(피사체 거리 m) → m 단위 결과 */
  function calcDof(cam, focal, aperture, distM) {
    var f = Number(focal), N = Number(aperture), s = Number(distM) * 1000;
    var c = circleOfConfusion(cam);
    if (!(f > 0) || !(N > 0) || !(s > 0)) return null;
    var H = (f * f) / (N * c) + f;                 // mm
    var near = (s * (H - f)) / (H + s - 2 * f);
    var far = s >= H ? Infinity : (s * (H - f)) / (H - s);
    var front = s - near;
    var back = far === Infinity ? Infinity : far - s;
    var total = far === Infinity ? Infinity : far - near;
    var mag = f / Math.max(1e-9, s - f);
    return {
      H_m: H / 1000, near_m: near / 1000, far_m: far === Infinity ? Infinity : far / 1000,
      front_m: front / 1000, back_m: back === Infinity ? Infinity : back / 1000,
      total_m: total === Infinity ? Infinity : total / 1000,
      dist_m: s / 1000, coc_mm: c, magnification: mag
    };
  }

  /* 수평·수직·대각 화각(°) */
  function calcFov(cam, focal) {
    var f = Number(focal);
    if (!(f > 0)) return null;
    var deg = function (side) { return (2 * Math.atan(side / (2 * f)) * 180) / Math.PI; };
    return { h: deg(cam.sensorW), v: deg(cam.sensorH), d: deg(diagonalOf(cam)) };
  }

  /* 35mm 환산 초점거리 */
  function equivFocal(cam, focal) { return Number(focal) * cam.crop; }

  /* 심도 등급: 총 심도가 피사체 거리의 6% 미만이면 얕음, 20% 초과면 깊음 */
  function dofClass(d) {
    if (!d) return { id: 'mid', label: '보통' };
    if (d.far_m === Infinity || d.total_m > d.dist_m * 0.5) return { id: 'deep', label: '깊음' };
    var r = d.total_m / d.dist_m;
    if (r < 0.12) return { id: 'shallow', label: '얕음' };
    if (r < 0.6) return { id: 'mid', label: '보통' };
    return { id: 'deep', label: '깊음' };
  }

  /* ND 장착 후 셔터: 기본 셔터(초) × 2^스톱 */
  function ndShutter(baseSec, stops) {
    var b = Number(baseSec), k = Number(stops);
    if (!(b > 0) || !(k >= 0)) return 0;
    return b * Math.pow(2, k);
  }

  /* 셔터 표기: 1/125s · 2.5s · 1.0분 · 2.0분 */
  function formatShutter(sec) {
    var t = Number(sec);
    if (!(t > 0)) return '—';
    if (t >= 60) return (Math.round(t / 6) / 10).toFixed(1) + '분 (' + Math.round(t) + 's)';
    if (t >= 1) return (Math.round(t * 10) / 10).toFixed(t < 10 ? 1 : 0) + 's';
    var den = 1 / t;
    if (den >= 10) return '1/' + Math.round(den) + 's';
    return '1/' + (Math.round(den * 10) / 10) + 's';
  }

  /* 거리 표기: 0.42m · 87.6m · ∞ */
  function formatMeters(m) {
    if (m === Infinity) return '∞';
    if (m == null || isNaN(m)) return '—';
    if (m < 1) return (Math.round(m * 100) / 100).toFixed(2) + 'm';
    if (m < 10) return (Math.round(m * 100) / 100).toFixed(2) + 'm';
    if (m < 1000) return (Math.round(m * 10) / 10).toFixed(1) + 'm';
    return Math.round(m) + 'm';
  }

  /* ---------- SVG 단면도: 두 카메라의 심도 밴드를 한 장에 그린다 ---------- */

  var ROW_H = 148;
  function rowSvg(cam, d, fov, rowIdx) {
    var W = 640, x0 = 96, x1 = 618;
    var yTop = 14 + rowIdx * ROW_H;
    var maxM = Math.max(d.dist_m * 2.4, Math.min(d.near_m * 1.8, 60), 0.6);
    if (isFinite(d.far_m)) maxM = Math.max(maxM, Math.min(d.far_m * 1.15, maxM * 3));
    maxM = Math.min(maxM, 100000);
    function X(m) { return x0 + Math.min(1, Math.max(0, m / maxM)) * (x1 - x0); }
    var cy = yTop + 56;
    var h = '<g class="dof-row" data-cam="' + esc(cam.id) + '">';
    h += '<text x="4" y="' + (yTop + 12) + '" font-size="11.5" font-weight="800" fill="#F0F0F0" font-family="Inter, sans-serif">' + esc(cam.short) + ' · ' + esc(cam.crop.toFixed(1)) + '×</text>';
    // 광축
    h += '<line x1="' + x0 + '" y1="' + cy + '" x2="' + x1 + '" y2="' + cy + '" stroke="#3A3A3A" stroke-width="1.5"/>';
    // 카메라 본체 + 렌즈
    h += '<rect x="10" y="' + (cy - 13) + '" width="34" height="26" rx="3" fill="#252525" stroke="#8A8A8A" stroke-width="1.2"/>';
    h += '<rect x="44" y="' + (cy - 8) + '" width="26" height="16" rx="2" fill="#1D1D1D" stroke="#8A8A8A" stroke-width="1.2"/>';
    h += '<text x="27" y="' + (cy + 4) + '" text-anchor="middle" font-size="9" fill="#9A9A9A" font-family="Inter, sans-serif">CAM</text>';
    // 피사체 거리 점
    var xf = X(d.dist_m);
    h += '<line x1="' + xf + '" y1="' + (cy - 26) + '" x2="' + xf + '" y2="' + (cy + 26) + '" stroke="#FFFFFF" stroke-width="2"/>';
    h += '<circle cx="' + xf + '" cy="' + cy + '" r="3.5" fill="#FFFFFF"/>';
    // 심도 밴드 (근한계 ~ 원한계)
    var xn = X(d.near_m);
    var xr = d.far_m === Infinity ? x1 : X(d.far_m);
    var bw = Math.max(3, xr - xn);
    h += '<rect class="dof-band" x="' + xn + '" y="' + (cy - 16) + '" width="' + bw + '" height="32" rx="2" fill="rgba(55,142,240,.28)" stroke="#378EF0" stroke-width="1.2"/>';
    // 전방 · 후방 구간: 초점면에 점선을 세워 경계를 분명히 한다
    h += '<line x1="' + xf + '" y1="' + (cy - 16) + '" x2="' + xf + '" y2="' + (cy + 16) + '" stroke="#F5A623" stroke-width="1.5" stroke-dasharray="3 2"/>';
    // 눈금 (0 · s · maxM)
    h += '<text x="' + x0 + '" y="' + (cy + 40) + '" font-size="9" fill="#767676" font-family="Inter, sans-serif">0m</text>';
    h += '<text x="' + xf + '" y="' + (cy + 40) + '" text-anchor="middle" font-size="9.5" fill="#F0F0F0" font-family="Inter, sans-serif">' + esc(formatMeters(d.dist_m)) + '</text>';
    h += '<text x="' + x1 + '" y="' + (cy + 40) + '" text-anchor="end" font-size="9" fill="#767676" font-family="Inter, sans-serif">' + esc(formatMeters(maxM)) + '</text>';    // 과초점 표시: 화면 안이면 눈금, 밖이면 오른쪽 화살표 문구
    if (d.H_m <= maxM) {
      var xh = X(d.H_m);
      h += '<line x1="' + xh + '" y1="' + (cy - 22) + '" x2="' + xh + '" y2="' + (cy + 22) + '" stroke="#8CC5FF" stroke-width="1.2"/>';
      h += '<text x="' + xh + '" y="' + (yTop + 10) + '" text-anchor="middle" font-size="9" fill="#8CC5FF" font-family="Inter, sans-serif">H ' + esc(formatMeters(d.H_m)) + '</text>';
    } else {
      h += '<text x="' + x1 + '" y="' + (yTop + 26) + '" text-anchor="end" font-size="9" fill="#8CC5FF" font-family="Inter, sans-serif">과초점 H ' + esc(formatMeters(d.H_m)) + ' →</text>';
    }
    // 화각 부채꼴 (렌즈 앞쪽)
    var half = (fov.h / 2) * Math.PI / 180;
    var len = 70;
    var ex = 70 + Math.cos(half) * len, ey1 = cy - Math.sin(half) * len, ey2 = cy + Math.sin(half) * len;
    h += '<line x1="70" y1="' + cy + '" x2="' + ex.toFixed(1) + '" y2="' + ey1.toFixed(1) + '" stroke="#F5A623" stroke-width="1" opacity=".8"/>';
    h += '<line x1="70" y1="' + cy + '" x2="' + ex.toFixed(1) + '" y2="' + ey2.toFixed(1) + '" stroke="#F5A623" stroke-width="1" opacity=".8"/>';
    // 요약 문구
    h += '<text x="' + x0 + '" y="' + (yTop + 128) + '" font-size="9.5" fill="#C8C8C8" font-family="Inter, sans-serif">전방 ' + esc(formatMeters(d.front_m)) + ' · 후방 ' + esc(formatMeters(d.back_m)) + ' · 총 ' + esc(formatMeters(d.total_m)) + ' · 화각 ' + esc(fov.h.toFixed(1)) + '°×' + esc(fov.v.toFixed(1)) + '°</text>';
    h += '</g>';
    return h;
  }

  function buildSvg(results) {
    var rows = '';
    results.forEach(function (r, i) { rows += rowSvg(r.cam, r.dof, r.fov, i); });
    var H = 14 + results.length * ROW_H + 2;
    return '<svg class="dof-svg" viewBox="0 0 640 ' + H + '" role="img" aria-label="5D4와 80D 피사계 심도 단면도">' + rows + '</svg>';
  }

  /* ---------- UI ---------- */

  function currentInputs() {
    return {
      focal: Number($('dofFocal') && $('dofFocal').value) || 50,
      aperture: Number($('dofAperture') && $('dofAperture').value) || 2.8,
      dist: Number($('dofDist') && $('dofDist').value) || 3,
      ndBase: Number($('ndBase') && $('ndBase').value) || (1 / 125),
      ndStops: Number($('ndFilter') && $('ndFilter').value) || 10
    };
  }

  function cardHtml(cam, focal, aperture, dist) {
    var d = calcDof(cam, focal, aperture, dist);
    var fov = calcFov(cam, focal);
    var cls = dofClass(d);
    var eq = equivFocal(cam, focal);
    var h = '<section class="dof-card" aria-label="' + esc(cam.name) + ' 심도">';
    h += '<div class="dof-card-head"><b>' + esc(cam.short) + '</b><span class="mono">' + esc(cam.name) + ' · ' + esc(cam.crop.toFixed(1)) + '× · ' + esc(cam.sensorW + '×' + cam.sensorH + 'mm') + '</span><span class="dof-badge dof-' + cls.id + '">' + esc(cls.label) + '</span></div>';
    h += '<div class="dof-grid">';
    h += '<span class="dof-k">전방 심도</span><b class="dof-v mono">' + esc(formatMeters(d.front_m)) + '</b>';
    h += '<span class="dof-k">후방 심도</span><b class="dof-v mono">' + esc(formatMeters(d.back_m)) + '</b>';
    h += '<span class="dof-k">총 심도</span><b class="dof-v mono dof-key">' + esc(formatMeters(d.total_m)) + '</b>';
    h += '<span class="dof-k">과초점 거리</span><b class="dof-v mono">' + esc(formatMeters(d.H_m)) + '</b>';
    h += '<span class="dof-k">화각 (수/수직/대각)</span><b class="dof-v mono">' + esc(fov.h.toFixed(1) + '° / ' + fov.v.toFixed(1) + '° / ' + fov.d.toFixed(1) + '°') + '</b>';
    h += '<span class="dof-k">35mm 환산 초점거리</span><b class="dof-v mono">' + esc(Math.round(eq) + 'mm') + '</b>';
    h += '<span class="dof-k">근한계 ~ 원한계</span><b class="dof-v mono">' + esc(formatMeters(d.near_m) + ' ~ ' + formatMeters(d.far_m)) + '</b>';
    h += '<span class="dof-k">허용 착란원 c</span><b class="dof-v mono">' + esc((Math.round(d.coc_mm * 10000) / 10000) + 'mm') + '</b>';
    h += '</div></section>';
    return h;
  }

  function renderNd(inp) {
    var out = $('ndResult');
    if (!out) return;
    var sec = ndShutter(inp.ndBase, inp.ndStops);
    var baseTxt = formatShutter(inp.ndBase);
    var after = formatShutter(sec);
    var bulb = sec > 30 ? ' · 30초 초과 → BULB 모드 + 릴리즈 권장' : '';
    var warnPara = (inp.ndStops && sec >= 1) ? ' · 삼각대·2초 타이머 권장' : '';
    out.innerHTML =
      '<div class="nd-flow">' +
      '<span class="nd-step"><em>기본 셔터</em><b class="mono">' + esc(baseTxt) + '</b></span>' +
      '<span class="nd-arrow" aria-hidden="true">→</span>' +
      '<span class="nd-step nd-hi"><em>ND ' + esc(inp.ndStops) + '스톱 장착 후</em><b class="mono">' + esc(after) + '</b></span>' +
      '</div>' +
      '<p class="nd-note mono">×' + esc(Math.pow(2, inp.ndStops)) + ' 노광량 (' + esc(inp.ndStops) + '스톱) · ' + esc(baseTxt) + ' → ' + esc(after) + esc(bulb) + esc(warnPara) + '</p>';
  }

  function render() {
    if (!state.inited) return;
    var inp = currentInputs();
    var cams = [CAMERAS[0], CAMERAS[1]];   // 5D4 vs 80D 나란히
    var results = cams.map(function (c) {
      return { cam: c, dof: calcDof(c, inp.focal, inp.aperture, inp.dist), fov: calcFov(c, inp.focal) };
    });
    if (results.some(function (r) { return !r.dof || !r.fov; })) return;
    state.last = { inp: inp, results: results };

    var box = $('dofCompare');
    if (box) box.innerHTML = results.map(function (r) { return cardHtml(r.cam, inp.focal, inp.aperture, inp.dist); }).join('');
    var svg = $('dofSvg');
    if (svg) svg.innerHTML = buildSvg(results);
    var info = $('dofInfo');
    if (info) {
      var lens = ($('dofLens') && $('dofLens').selectedOptions && $('dofLens').selectedOptions[0]) ? $('dofLens').selectedOptions[0].textContent : '';
      info.textContent = inp.focal + 'mm · f/' + inp.aperture + ' · ' + inp.dist + 'm · ' + lens + ' — 80D 는 5D4 대비 같은 초점거리에서 화각이 1/1.6 로 좁아지고(35mm 환산 ×1.6) 착란원이 작아 심도가 더 깊습니다.';
    }
    renderNd(inp);
  }

  function fillSelects() {
    var lensSel = $('dofLens');
    if (lensSel) {
      lensSel.innerHTML = LENSES.map(function (l) { return '<option value="' + esc(l.id) + '">' + esc(l.name) + '</option>'; }).join('');
      lensSel.value = '70200';
    }
    var apSel = $('dofAperture');
    if (apSel) {
      apSel.innerHTML = APERTURES.map(function (a) { return '<option value="' + a + '">f/' + a + '</option>'; }).join('');
      apSel.value = '2.8';
    }
    var baseSel = $('ndBase');
    if (baseSel) {
      baseSel.innerHTML = BASE_SHUTTERS.map(function (s) { return '<option value="' + s + '">' + esc(formatShutter(s)) + '</option>'; }).join('');
      baseSel.value = String(1 / 125);
    }
    var ndSel = $('ndFilter');
    if (ndSel) {
      ndSel.innerHTML = ND_LIST.map(function (n) { return '<option value="' + n.stops + '">' + esc(n.name) + '</option>'; }).join('');
      ndSel.value = '10';
    }
    var f = $('dofFocal'), d = $('dofDist');
    if (f) f.value = '70';
    if (d) d.value = '3';
  }

  function applyLens() {
    var sel = $('dofLens');
    if (!sel) return;
    var lens = null;
    for (var i = 0; i < LENSES.length; i++) if (LENSES[i].id === sel.value) lens = LENSES[i];
    if (!lens || lens.id === 'custom') return;
    if ($('dofFocal')) $('dofFocal').value = lens.focal;
    if ($('dofAperture')) $('dofAperture').value = String(lens.aperture);
  }

  function bind() {
    if (state.inited) return;
    state.inited = true;
    fillSelects();
    var on = function () { render(); };
    ['dofFocal', 'dofAperture', 'dofDist', 'ndBase', 'ndFilter'].forEach(function (id) {
      var el = $(id);
      if (el) { el.addEventListener('input', on); el.addEventListener('change', on); }
    });
    var lens = $('dofLens');
    if (lens) lens.addEventListener('change', function () { applyLens(); render(); });
    var btn = $('dofRefresh');
    if (btn) btn.addEventListener('click', function () { render(); if (root.PSApp && root.PSApp.toast) root.PSApp.toast('심도·화각·ND 계산을 갱신했어요'); });
    root.addEventListener('ps-tool-shown', function (ev) {
      if (ev && ev.detail && ev.detail.tool === 'dof') render();
    });
    render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  root.PSDofCalc = {
    CAMERAS: CAMERAS, LENSES: LENSES, APERTURES: APERTURES, ND_LIST: ND_LIST, BASE_SHUTTERS: BASE_SHUTTERS,
    diagonalOf: diagonalOf, circleOfConfusion: circleOfConfusion,
    calcDof: calcDof, calcFov: calcFov, equivFocal: equivFocal, dofClass: dofClass,
    ndShutter: ndShutter, formatShutter: formatShutter, formatMeters: formatMeters,
    buildSvg: buildSvg, render: render, state: state
  };
})(typeof window !== 'undefined' ? window : globalThis);
