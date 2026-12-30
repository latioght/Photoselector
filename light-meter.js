/* PhotoLightMeter v1 (v12) — 스마트폰 카메라 노출계 (APK/HTTPS 전용, 실패 시 수동 EV 폴백)
 * 핵심 공식: EV100 = log2(N² / t) − log2(ISO / 100)
 *   · M  : 조리개·셔터 직접 입력 + 실시간 EV 편차 바
 *   · Av : 조리개 우선 → 셔터 자동 계산
 *   · Tv : 셔터 우선 → 조리개 자동 계산
 *   · P  : 프로그램 라인(표준 조리개·셔터 조합에서 목표 EV에 가장 가까운 한 쌍)
 * 특수상황: 야간·별궤적(필름 상반칙 보정 t^p) · 역광·설경(+1.7EV) · 인물·피부톤(+1.0EV) · 필름 Push/Pull(±stop)
 * 측광 방식: 평가 / 중앙중점 / 스팟(화면 터치 위치) — 영상 프레임 밝기(선형 광도)로 장면 EV 추정
 * 카메라를 열 수 없거나 권한이 거부되면 Sunny 16 / 수동 EV 시뮬레이터로 자동 폴백한다. */
(function (root) {
  'use strict';

  var S = root.PSSafe;
  var esc = S.escHtml;

  var APERTURES = [1.4, 2, 2.8, 4, 5.6, 8, 11, 16, 22];
  var SHUTTERS = [1 / 8000, 1 / 4000, 1 / 2000, 1 / 1000, 1 / 500, 1 / 250, 1 / 125, 1 / 60, 1 / 30, 1 / 15, 1 / 8,
    1 / 4, 1 / 2, 1, 2, 4, 8, 15, 30];
  var ISOS = [100, 200, 400, 800, 1600, 3200, 6400, 12800, 25600];

  /* 필름 상반칙 불칙(Reciprocity failure) 근사: t_corr = t^p (t>1초). p 값은 데이터시트 근사치 */
  var FILMS = [
    { id: 'none', name: '디지털 · 보정 없음', p: 1.0 },
    { id: 'gold200', name: 'Kodak Gold 200', p: 1.25 },
    { id: 'portra400', name: 'Kodak Portra 400', p: 1.30 },
    { id: 'portra800', name: 'Kodak Portra 800', p: 1.30 },
    { id: 'ektar100', name: 'Kodak Ektar 100', p: 1.30 },
    { id: 'cinestill800t', name: 'Cinestill 800T', p: 1.30 },
    { id: 'hp5', name: 'Ilford HP5 Plus 400', p: 1.31 },
    { id: 'trix400', name: 'Kodak Tri-X 400', p: 1.34 },
    { id: 'provia100f', name: 'Fujifilm Provia 100F', p: 1.50 },
    { id: 'velvia50', name: 'Fujifilm Velvia 50', p: 1.60 },
    { id: 'custom', name: '직접 입력 (p 값)', p: 1.30 }
  ];

  var MODES = [
    { id: 'M', name: 'M 수동' }, { id: 'Av', name: 'Av 조리개 우선' },
    { id: 'Tv', name: 'Tv 셔터 우선' }, { id: 'P', name: 'P 프로그램' }
  ];
  var SPECIALS = [
    { id: 'none', name: '없음', ev: 0 },
    { id: 'night', name: '야간·별궤적', ev: 0 },
    { id: 'backlight', name: '역광·설경', ev: 1.7 },
    { id: 'portrait', name: '인물·피부톤', ev: 1.0 },
    { id: 'pushpull', name: '필름 Push/Pull', ev: 0 }
  ];
  var METERS = [
    { id: 'evaluative', name: '평가' }, { id: 'center', name: '중앙중점' }, { id: 'spot', name: '스팟(터치)' }
  ];
  var SUNNY_SCENES = [
    { id: 'snow', name: '설경·백사장', ev: 16 },
    { id: 'sunny', name: '맑은 날 직사광 (Sunny 16)', ev: 15 },
    { id: 'hazy', name: '약간 흐린 햇빛', ev: 14 },
    { id: 'cloudy', name: '구름 많음', ev: 13 },
    { id: 'overcast', name: '흐림', ev: 12 },
    { id: 'sunset', name: '일몰·노을', ev: 10 },
    { id: 'street', name: '야간 거리', ev: 7 },
    { id: 'night', name: '야간 별·풍경', ev: 5 }
  ];

  /* ---------- 순수 노출 계산 ---------- */

  /* EV100 = log2(N² / t) − log2(ISO/100). 입력: 조리개 F값, 셔터(초), ISO */
  function ev100Of(aperture, shutterSec, iso) {
    return Math.log2(aperture * aperture / shutterSec) - Math.log2(iso / 100);
  }

  /* 셔터 자동: t = N² / 2^(EV100 + log2(ISO/100)) */
  function shutterFor(ev100, aperture, iso) {
    return (aperture * aperture) / Math.pow(2, ev100 + Math.log2(iso / 100));
  }

  /* 조리개 자동: N = sqrt(2^(EV100 + log2(ISO/100)) × t) */
  function apertureFor(ev100, shutterSec, iso) {
    return Math.sqrt(Math.pow(2, ev100 + Math.log2(iso / 100)) * shutterSec);
  }

  function nearestFrom(list, value) {
    var best = list[0], bestD = Infinity;
    for (var i = 0; i < list.length; i++) {
      var d = Math.abs(Math.log(list[i] / value));
      if (d < bestD) { bestD = d; best = list[i]; }
    }
    return best;
  }
  function nearestAperture(n) { return nearestFrom(APERTURES, n); }
  function nearestShutter(t) { return nearestFrom(SHUTTERS, t); }

  /* 셔터 표시: 1/125s · 0.5s · 2s · 30s */
  function formatShutter(t) {
    if (!isFinite(t) || t <= 0) return '—';
    if (t >= 1) return (Math.abs(t - Math.round(t)) < 0.05 ? String(Math.round(t)) : t.toFixed(1)) + 's';
    var den = Math.round(1 / t);
    return '1/' + (den >= 1000 ? Math.round(den / 100) * 100 : den) + 's';
  }
  function formatAperture(n) { return 'f/' + (Math.abs(n - Math.round(n)) < 0.05 ? String(Math.round(n)) : n.toFixed(1)); }
  function fmtEv(v) { return (v >= 0 ? '+' : '') + (Math.round(v * 10) / 10).toFixed(1) + ' EV'; }

  /* 필름 상반칙 보정: 노출 시간 t(초) → 보정 시간 t^p. 1초 이하 또는 p<=1 이면 그대로 */
  function reciprocityTime(t, p) {
    if (!(t > 1) || !(p > 1)) return t;
    return Math.pow(t, p);
  }
  function reciprocityStops(t, p) {
    var c = reciprocityTime(t, p);
    return Math.log2(c / t);
  }

  /* 프로그램 라인: 목표 EV(설정 EV = log2(N²/t))에 가장 가까운 표준 (조리개, 셔터) 표에서 탐색
   * 동률이면 f/4~f/8 · 1/15~1/1000 구간을 선호한다. */
  function programPair(evTarget, minAperture) {
    var best = null;
    for (var i = 0; i < APERTURES.length; i++) {
      var n = APERTURES[i];
      if (n < (minAperture || 1.4) - 0.001) continue;
      for (var j = 0; j < SHUTTERS.length; j++) {
        var t = SHUTTERS[j];
        var e = Math.log2(n * n / t);
        var err = Math.abs(e - evTarget);
        var pref = Math.abs(Math.log2(n) - 2.2) * 0.004;      // f/4.6 부근 선호
        if (t < 1 / 1000) pref += 0.004;
        if (t > 1 / 15) pref += 0.004;
        var cost = err + pref;
        if (!best || cost < best.cost) best = { aperture: n, shutter: t, ev: e, cost: cost };
      }
    }
    if (!best) best = { aperture: 8, shutter: 1 / 125, ev: 13, cost: 0 };
    return { aperture: best.aperture, shutter: best.shutter, evSettings: best.ev, diffEv: best.ev - evTarget };
  }

  /* 특수상황/필름 보정을 반영한 추천값.
   * opts: {mode, meteredEv100, aperture, shutter, iso, filmP, special, pushStops, offset, minAperture}
   * 반환: {evTarget, aperture, shutter, shutterBase, diffEv, evSettings, recipStops, note} */
  function recommend(opts) {
    opts = opts || {};
    var mode = opts.mode || 'M';
    var special = opts.special || 'none';
    var specialDef = SPECIALS.filter(function (s) { return s.id === special; })[0] || SPECIALS[0];
    var iso = Number(opts.iso) || 400;
    var minA = Number(opts.minAperture) || 1.4;
    var filmP = Number(opts.filmP) || 1;
    var push = special === 'pushpull' ? Number(opts.pushStops || 0) : 0;
    var offset = Number(opts.offset) || 0;
    var sceneEv = (Number(opts.meteredEv100) || 0) + offset + specialDef.ev;
    var isoEff = iso * Math.pow(2, push);
    var evTarget = sceneEv + Math.log2(isoEff / 100);       // = log2(N²/t) 목표
    var r = { mode: mode, evTarget: evTarget, sceneEv: sceneEv, offset: offset, specialEv: specialDef.ev,
      isoEff: isoEff, pushStops: push, aperture: Number(opts.aperture) || 2.8, shutter: Number(opts.shutter) || 1 / 125,
      shutterBase: null, diffEv: 0, evSettings: 0, recipStops: 0, note: '' };

    if (mode === 'Av') {
      var tAuto = shutterFor(sceneEv, r.aperture, isoEff);
      r.shutterAuto = tAuto;                 // 계산 원값 (표준 셔터로 반올림하기 전)
      r.shutter = nearestShutter(tAuto);
      r.shutterBase = r.shutter;             // 상반칙 보정의 기준값 = 표준 셔터
    } else if (mode === 'Tv') {
      var nAuto = apertureFor(sceneEv, r.shutter, isoEff);
      r.aperture = nearestAperture(nAuto);
      // 렌즈 최대 개방보다 밝은 조리개는 고를 수 없으므로 가장 밝은 유효 조리개로 제한한다
      if (r.aperture < minA - 0.001) {
        var allowed = APERTURES.filter(function (v) { return v >= minA - 0.001; });
        r.aperture = allowed.length ? allowed[0] : minA;
        r.capped = true;
      }
    } else if (mode === 'P') {
      var pr = programPair(evTarget, minA);
      r.aperture = pr.aperture; r.shutter = pr.shutter;
    }

    // 필름 상반칙 보정: 셔터가 1초를 넘으면 t^p 로 늘린다 (야간·별궤적 모드에서만 적용)
    if (special === 'night' && filmP > 1) {
      var base = r.shutterBase != null ? r.shutterBase : r.shutter;
      if (mode === 'P' && r.shutterBase == null) r.shutterBase = r.shutter;
      r.recipStops = reciprocityStops(base, filmP);
      if (mode === 'Av' || mode === 'P') r.shutter = reciprocityTime(r.shutter, filmP);
    }
    // 노출 정확도(diffEv)는 의도적인 상반칙 연장을 뺀 기준 셔터로 계산한다
    var evalShutter = r.shutterBase != null ? r.shutterBase : r.shutter;
    r.evSettings = Math.log2(r.aperture * r.aperture / evalShutter);
    r.diffEv = evTarget - r.evSettings;                     // +면 설정이 밝다(어둡게 필요) · −면 어둡다(밝게 필요)
    return r;
  }

  /* ---------- 영상 프레임 → 장면 EV 추정 ---------- */

  var SRGB_TO_LIN = null;
  function srgbToLinear(v) {
    if (!SRGB_TO_LIN) {
      SRGB_TO_LIN = new Float32Array(256);
      for (var i = 0; i < 256; i++) {
        var c = i / 255;
        SRGB_TO_LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
      }
    }
    return SRGB_TO_LIN[Math.max(0, Math.min(255, v | 0))];
  }

  /* RGBA 픽셀에서 측광 방식별 가중 선형 밝기(Y) 평균 → EV100 추정
   * 카메라 자동노출이 18% 그레이(Y=0.18)를 기준으로 맞춘다고 보고, 그 밝기를 EV100 15(맑은 날)에 대응시켜
   * ev100 = 15 + log2(Y / 0.18) 로 추정한다. (오프셋 ±2EV 로 현장 보정) */
  function measureFrame(rgba, w, h, opts) {
    opts = opts || {};
    var mode = opts.meter || 'evaluative';
    var su = opts.spotU != null ? opts.spotU : 0.5;
    var sv = opts.spotV != null ? opts.spotV : 0.5;
    var sum = 0, wsum = 0;
    var lum = new Float32Array(w * h);
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var p = (y * w + x) * 4;
        var Y = 0.2126 * srgbToLinear(rgba[p]) + 0.7152 * srgbToLinear(rgba[p + 1]) + 0.0722 * srgbToLinear(rgba[p + 2]);
        lum[y * w + x] = Y;
      }
    }
    var u, v, dx, dy, r2, wgt;
    for (y = 0; y < h; y++) {
      for (x = 0; x < w; x++) {
        u = (x + 0.5) / w; v = (y + 0.5) / h;
        dx = u - su; dy = v - sv;
        if (mode === 'spot') {
          r2 = dx * dx + dy * dy;
          wgt = r2 <= 0.06 * 0.06 ? 1 : 0;
        } else if (mode === 'center') {
          r2 = (u - 0.5) * (u - 0.5) * 1.0 + (v - 0.5) * (v - 0.5) * 1.4;
          wgt = Math.exp(-r2 / (2 * 0.30 * 0.30));
        } else {
          r2 = (u - 0.5) * (u - 0.5) + (v - 0.5) * (v - 0.5);
          wgt = 0.55 + 1.6 * Math.exp(-r2 / (2 * 0.36 * 0.36)) + (lum[y * w + x] > 0.5 ? 0.7 : 0);
        }
        sum += lum[y * w + x] * wgt; wsum += wgt;
      }
    }
    if (mode === 'spot' && wsum === 0) {                    // 너무 작은 표본이면 중앙 3×3 평균
      var cx = Math.floor(su * w), cy = Math.floor(sv * h);
      for (var oy = -1; oy <= 1; oy++) for (var ox = -1; ox <= 1; ox++) {
        var px = Math.max(0, Math.min(w - 1, cx + ox)), py = Math.max(0, Math.min(h - 1, cy + oy));
        sum += lum[py * w + px]; wsum++;
      }
    }
    var yRel = wsum ? sum / wsum : 0;
    var ev100 = 15 + Math.log2(Math.max(yRel, 1e-4) / 0.18);
    return { yRel: yRel, ev100: Math.max(1, Math.min(20, ev100)) };
  }

  /* ---------- 상태·UI ---------- */

  var state = {
    inited: false, camActive: false, stream: null, timer: null, source: 'manual',
    measuredEv100: null,          // 카메라 측정 원시 EV100
    mode: 'M', special: 'none', metering: 'evaluative', spotU: 0.5, spotV: 0.5,
    cameraId: 'cam-5d4', lensId: 'lens-70200', aperture: 2.8, shutter: 1 / 125, iso: 400,
    focal: 70, filmId: 'none', filmP: 1.3, offset: 0, pushStops: 0,
    manualEv: 12, sceneId: 'sunny'
  };

  function $(id) { return document.getElementById(id); }
  function toast(msg) { try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast(msg); } catch (e) {} }

  function currentCamera() {
    var G = root.PSGear;
    return G ? (G.byId(state.cameraId) || G.activeCamera()) : null;
  }
  function currentLens() {
    var G = root.PSGear;
    return G ? (G.byId(state.lensId) || G.activeLens()) : null;
  }
  function currentFilm() {
    var list = FILMS.filter(function (f) { return f.id === state.filmId; });
    return list[0] || FILMS[0];
  }
  function effectiveFilmP() {
    var f = currentFilm();
    if (f.id === 'custom') return S.clampNum(state.filmP, 1.0, 2.5, 1.3);
    return f.p;
  }

  /* 현재 유효 장면 EV100 (수동이면 manualEv, 카메라면 측정값) */
  function sceneEvRaw() {
    if (state.camActive && state.measuredEv100 != null) return state.measuredEv100;
    return state.manualEv;
  }

  function rebuildSelectors() {
    var G = root.PSGear;
    var camEl = $('lmCamera'), lensEl = $('lmLens'), apEl = $('lmAperture'), shEl = $('lmShutter'), isoEl = $('lmIso'), filmEl = $('lmFilm');
    if (G) {
      if (camEl) {
        camEl.innerHTML = G.cameras().map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.brand + ' ' + c.model + (c.film ? ' · 필름' : '')) + '</option>'; }).join('');
        camEl.value = state.cameraId;
      }
      if (lensEl) {
        lensEl.innerHTML = G.lenses().map(function (l) { return '<option value="' + esc(l.id) + '">' + esc(l.model + (l.nickname ? ' (' + l.nickname + ')' : '')) + '</option>'; }).join('');
        lensEl.value = state.lensId;
      }
    }
    var lens = currentLens();
    var stops = (G && lens) ? G.apertureStops(lens) : APERTURES.slice();
    if (apEl) {
      apEl.innerHTML = stops.map(function (v) { return '<option value="' + v + '">f/' + v + '</option>'; }).join('');
      if (stops.indexOf(state.aperture) === -1) state.aperture = stops[0];
      apEl.value = String(state.aperture);
    }
    if (shEl) {
      if (!shEl.options.length) {
        shEl.innerHTML = SHUTTERS.slice().reverse().map(function (v) { return '<option value="' + v + '">' + formatShutter(v) + '</option>'; }).join('');
      }
      shEl.value = String(state.shutter);
    }
    if (isoEl && !isoEl.options.length) {
      isoEl.innerHTML = ISOS.map(function (v) { return '<option value="' + v + '">ISO ' + v + '</option>'; }).join('');
      isoEl.value = String(state.iso);
    }
    if (filmEl) {
      filmEl.innerHTML = FILMS.map(function (f) { return '<option value="' + f.id + '">' + esc(f.name + (f.id !== 'none' && f.id !== 'custom' ? ' · p=' + f.p.toFixed(2) : '')) + '</option>'; }).join('');
      filmEl.value = state.filmId;
    }
    var focEl = $('lmFocal');
    if (focEl) {
      if (lens && lens.minFocal !== lens.maxFocal) {
        focEl.min = lens.minFocal; focEl.max = lens.maxFocal; focEl.disabled = false;
        state.focal = Math.max(lens.minFocal, Math.min(lens.maxFocal, state.focal || lens.minFocal));
      } else {
        focEl.min = 4; focEl.max = 1200;
        focEl.disabled = !(currentCamera() && currentCamera().film);
      }
      focEl.value = state.focal;
    }
    var sceneEl = $('lmScene');
    if (sceneEl && !sceneEl.options.length) {
      sceneEl.innerHTML = SUNNY_SCENES.map(function (s) { return '<option value="' + s.id + '">' + esc(s.name) + ' · EV ' + s.ev + '</option>'; }).join('');
      sceneEl.value = state.sceneId;
    }
    var pushEl = $('lmPush');
    if (pushEl && !pushEl.options.length) {
      pushEl.innerHTML = [-2, -1, 1, 2].map(function (v) { return '<option value="' + v + '">' + (v > 0 ? 'Push +' : 'Pull ') + v + ' stop</option>'; }).join('');
    }
  }

  function setChipGroup(boxId, attr, value) {
    var box = $(boxId);
    if (!box) return;
    Array.prototype.forEach.call(box.querySelectorAll('[' + attr + ']'), function (b) {
      var on = b.getAttribute(attr) === value;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function syncControls() {
    setChipGroup('lmMode', 'data-lm-mode', state.mode);
    setChipGroup('lmSpecial', 'data-lm-special', state.special);
    setChipGroup('lmMeter', 'data-lm-meter', state.metering);
    var apEl = $('lmAperture'), shEl = $('lmShutter');
    if (apEl) apEl.disabled = (state.mode === 'Tv' || state.mode === 'P');
    if (shEl) shEl.disabled = (state.mode === 'Av' || state.mode === 'P');
    var pushRow = $('lmPushRow');
    if (pushRow) pushRow.hidden = state.special !== 'pushpull';
    var pRow = $('lmPRow');
    if (pRow) pRow.hidden = state.filmId !== 'custom';
    var manEv = $('lmManualEv'), manVal = $('lmManualEvVal');
    if (manEv) manEv.value = state.manualEv;
    if (manVal) manVal.textContent = 'EV ' + Number(state.manualEv).toFixed(1);
    var offEl = $('lmOffset'), offVal = $('lmOffsetVal');
    if (offEl) offEl.value = state.offset;
    if (offVal) offVal.textContent = fmtEv(state.offset);
    var pEl = $('lmP');
    if (pEl) pEl.value = effectiveFilmP();
  }

  /* EV 편차 바 그리기 (-4..+4 EV) */
  function drawBar(diffEv) {
    var cv = $('lmBar');
    if (!cv) return;
    var dpr = root.devicePixelRatio || 1;
    var W = cv.clientWidth || 320, H = 44;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#111111'; ctx.fillRect(0, 0, W, H);
    var mid = W / 2, pad = 14;
    var d = Math.max(-4, Math.min(4, diffEv));
    var x = mid + d / 4 * (W / 2 - pad);
    ctx.strokeStyle = '#323232'; ctx.lineWidth = 1;
    for (var ev = -4; ev <= 4; ev++) {
      var tx = mid + ev / 4 * (W / 2 - pad);
      ctx.beginPath(); ctx.moveTo(tx, 8); ctx.lineTo(tx, H - 16); ctx.stroke();
    }
    ctx.strokeStyle = '#5A5A5A'; ctx.beginPath(); ctx.moveTo(mid, 4); ctx.lineTo(mid, H - 12); ctx.stroke();
    var col = Math.abs(d) <= 0.35 ? '#2D9D78' : (Math.abs(d) <= 1 ? '#378EF0' : '#E34850');
    ctx.fillStyle = col;
    var x0 = Math.min(mid, x), w = Math.max(2, Math.abs(x - mid));
    ctx.fillRect(x0, H - 26, w, 14);
    ctx.beginPath(); ctx.arc(x, H - 19, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#A0A0A0';
    ctx.font = '10px Inter, sans-serif'; ctx.textBaseline = 'top';
    ctx.fillText('-4', pad - 6, H - 11); ctx.fillText('0', mid - 3, H - 11); ctx.fillText('+4', W - pad - 8, H - 11);
  }

  function renderReadout() {
    var raw = sceneEvRaw();
    var filmP = effectiveFilmP();
    var rec = recommend({
      mode: state.mode, meteredEv100: raw, aperture: state.aperture, shutter: state.shutter,
      iso: state.iso, filmP: filmP, special: state.special, pushStops: state.pushStops,
      offset: state.offset, minAperture: currentLens() ? currentLens().minF : 1.4
    });
    var cam = currentCamera(), lens = currentLens();

    var big = $('lmEvBig');
    if (big) big.textContent = (raw >= 0 ? '' : '') + (Math.round(raw * 10) / 10).toFixed(1);

    var readout = $('lmReadout');
    if (readout) {
      var lines = [];
      var srcTxt = (state.camActive && state.measuredEv100 != null) ? '실시간 카메라 측광' : '수동 EV / Sunny 16';
      lines.push('<div class="lm-line"><span>장면 EV100</span><b class="mono">' + (Math.round(raw * 10) / 10).toFixed(1) + '</b></div>');
      lines.push('<div class="lm-line"><span>보정 후 목표 EV(ISO ' + state.iso + ' 기준)</span><b class="mono">' + rec.evTarget.toFixed(1) + '</b></div>');
      if (state.special === 'backlight') lines.push('<div class="lm-line"><span>역광·설경 보정</span><b class="mono">+1.7 EV</b></div>');
      if (state.special === 'portrait') lines.push('<div class="lm-line"><span>인물·피부톤 보정</span><b class="mono">+1.0 EV (스팟 기준)</b></div>');
      if (state.special === 'pushpull') lines.push('<div class="lm-line"><span>필름 Push/Pull</span><b class="mono">' + (rec.pushStops > 0 ? '+' : '') + rec.pushStops + ' stop (유효 ISO ' + Math.round(rec.isoEff) + ')</b></div>');
      if (Math.abs(state.offset) > 0.001) lines.push('<div class="lm-line"><span>캘리브레이션 오프셋</span><b class="mono">' + fmtEv(state.offset) + '</b></div>');

      if (state.mode === 'M') {
        // 설정 EV 는 목표 EV 와 같은 공간(log2(N²/t))으로 맞춰 비교한다
        var setEv = Math.log2(state.aperture * state.aperture / state.shutter);
        lines.push('<div class="lm-line lm-rec"><span>현재 설정</span><b class="mono">' + formatAperture(state.aperture) + ' · ' + formatShutter(state.shutter) + ' · ISO ' + state.iso + ' → EV ' + setEv.toFixed(1) + '</b></div>');
        lines.push('<div class="lm-line lm-rec"><span>권장 조치</span><b>' + (Math.abs(rec.diffEv) <= 0.35 ? '적정 노출이에요'
          : (rec.diffEv > 0 ? '어둡게 — ' + fmtEv(rec.diffEv) + '만큼 줄이기 (셔터를 더 빠르게 또는 조리개 조이기)'
                            : '밝게 — ' + fmtEv(-rec.diffEv) + '만큼 늘리기 (셔터를 더 느리게 또는 조리개 열기)')) + '</b></div>');
      } else if (state.mode === 'Av') {
        lines.push('<div class="lm-line lm-rec"><span>추천 셔터 (f/' + state.aperture + ' · ISO ' + state.iso + ')</span><b class="mono">' + formatShutter(rec.shutter) + (rec.shutterAuto != null && Math.abs(rec.shutterAuto - rec.shutter) > 1e-6 ? ' (자동 계산 ' + formatShutter(rec.shutterAuto) + ')' : '') + '</b></div>');
      } else if (state.mode === 'Tv') {
        lines.push('<div class="lm-line lm-rec"><span>추천 조리개 (' + formatShutter(state.shutter) + ' · ISO ' + state.iso + ')</span><b class="mono">' + formatAperture(rec.aperture) + (rec.capped ? ' (최대 개방 한계)' : '') + '</b></div>');
        if (Math.abs(rec.diffEv) > 0.35) {
          var tFix = shutterFor(rec.sceneEv, rec.aperture, rec.isoEff);
          lines.push('<div class="lm-line lm-rec"><span>보정 제안</span><b>' + (rec.diffEv < 0 ? '셔터를 ' + formatShutter(nearestShutter(tFix)) + ' 로 느리게 (+' + Math.abs(rec.diffEv).toFixed(1) + ' EV)'
            : '셔터를 ' + formatShutter(nearestShutter(tFix)) + ' 로 빠르게 (' + fmtEv(-rec.diffEv) + ')') + '</b></div>');
        }
      } else {
        lines.push('<div class="lm-line lm-rec"><span>추천 프로그램 (ISO ' + state.iso + ')</span><b class="mono">' + formatAperture(rec.aperture) + ' · ' + formatShutter(rec.shutter) + '</b></div>');
      }
      if (cam) lines.push('<div class="lm-line"><span>장비</span><b>' + esc(cam.brand + ' ' + cam.model) + (lens ? ' · ' + esc(lens.model) : '') + ' · ' + state.focal + 'mm</b></div>');
      lines.push('<div class="lm-line lm-src"><span>측정 출처</span><b>' + srcTxt + (state.special !== 'none' ? ' · ' + esc((SPECIALS.filter(function (s) { return s.id === state.special; })[0] || {}).name) : '') + '</b></div>');
      readout.innerHTML = lines.join('');
    }

    var recip = $('lmRecip');
    if (recip) {
      if (state.special !== 'night') {
        recip.textContent = '필름 상반칙 보정은 ‘야간·별궤적’ 모드에서 셔터 1초 초과 시 적용됩니다.';
      } else {
        var baseT = rec.shutterBase != null ? rec.shutterBase : state.shutter;
        var corr = reciprocityTime(baseT, filmP);
        var stops = reciprocityStops(baseT, filmP);
        recip.textContent = filmP > 1
          ? '상반칙 보정: ' + formatShutter(baseT) + ' → ' + formatShutter(corr) + ' (' + fmtEv(stops) + ', ' + currentFilm().name + ' p=' + filmP.toFixed(2) + ')'
          : '디지털/보정 없음 — 셔터 ' + formatShutter(baseT) + ' 그대로';
      }
    }
    drawBar(rec.diffEv);
    return rec;
  }

  /* 스팟 표시 오버레이 */
  function drawSpot() {
    var cv = $('lmSpot');
    if (!cv) return;
    var dpr = root.devicePixelRatio || 1;
    var W = cv.clientWidth || 300, H = cv.clientHeight || 200;
    if (!W || !H) return;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!state.camActive) return;
    if (state.metering === 'spot') {
      var x = state.spotU * W, y = state.spotV * H;
      ctx.strokeStyle = '#378EF0'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x, y, Math.max(10, Math.min(W, H) * 0.06), 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - 6, y); ctx.lineTo(x + 6, y); ctx.moveTo(x, y - 6); ctx.lineTo(x, y + 6); ctx.stroke();
    } else if (state.metering === 'center') {
      ctx.strokeStyle = 'rgba(55,142,240,.7)'; ctx.lineWidth = 1;
      ctx.strokeRect(W * 0.33, H * 0.33, W * 0.34, H * 0.34);
    }
  }

  function setStatus(text) {
    var el = $('lmStatus');
    if (el) el.textContent = text;
  }

  function fallbackToManual(reason) {
    state.camActive = false;
    stopTimer();
    var view = $('lmView');
    if (view) view.classList.add('is-off');
    var st = $('lmStop'), sa = $('lmStart');
    if (st) st.disabled = true;
    if (sa) sa.disabled = false;
    setStatus(reason);
    state.source = 'manual';
    syncControls();
    renderReadout();
    drawSpot();
  }

  function stopTimer() {
    if (state.timer) { clearInterval(state.timer); state.timer = null; }
  }

  function stopCamera(silent) {
    stopTimer();
    if (state.stream) {
      try { state.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
      state.stream = null;
    }
    state.camActive = false;
    var v = $('lmVideo'); if (v) { try { v.pause(); v.srcObject = null; } catch (e) {} }
    var view = $('lmView'); if (view) view.classList.add('is-off');
    var st = $('lmStop'), sa = $('lmStart');
    if (st) st.disabled = true;
    if (sa) sa.disabled = false;
    if (!silent) setStatus('카메라 측정을 멈췄어요 — 마지막 측정값을 유지하거나 수동 EV로 바꿀 수 있어요');
    renderReadout();
    drawSpot();
  }

  function measureLoop() {
    var v = $('lmVideo');
    if (!state.camActive || !v || !v.videoWidth) return;
    var cw = 96, ch = 72;
    if (!state._mc) { state._mc = document.createElement('canvas'); state._mc.width = cw; state._mc.height = ch; }
    var mc = state._mc, ctx = mc.getContext('2d', { willReadFrequently: true });
    try { ctx.drawImage(v, 0, 0, cw, ch); } catch (e) { return; }
    var img = ctx.getImageData(0, 0, cw, ch);
    var m = measureFrame(img.data, cw, ch, { meter: state.metering, spotU: state.spotU, spotV: state.spotV });
    state.measuredEv100 = Math.round(m.ev100 * 10) / 10;
    state.source = 'camera';
    renderReadout();
  }

  /* Android WebView: PSAndroid.requestCameraPermission() → window.__psOnCameraPermission(granted) */
  function requestAndroidCamera() {
    return new Promise(function (resolve) {
      var done = false;
      function finish(g) { if (done) return; done = true; root.__psOnCameraPermission = null; resolve(!!g); }
      root.__psOnCameraPermission = finish;
      try { root.PSAndroid.requestCameraPermission(); } catch (e) { finish(false); }
      setTimeout(function () { finish(false); }, 45000);
    });
  }

  async function startCamera() {
    if (state.camActive) return;
    var sa = $('lmStart'), st = $('lmStop');
    if (sa) sa.disabled = true;
    try {
      var A = root.PSAndroid;
      if (A && typeof A.hasCameraPermission === 'function' && !A.hasCameraPermission()) {
        setStatus('카메라 권한을 요청하는 중…');
        var granted = await requestAndroidCamera();
        if (!granted) { fallbackToManual('카메라 권한이 거부되어 수동 EV / Sunny 16 모드로 전환했어요'); return; }
      }
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        fallbackToManual('이 환경에서는 카메라를 열 수 없어 수동 EV / Sunny 16 모드로 전환했어요');
        return;
      }
      setStatus('후면 카메라를 여는 중…');
      var stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 }, height: { ideal: 480 } }, audio: false
      });
      state.stream = stream;
      var v = $('lmVideo');
      if (!v) { stopCamera(true); return; }
      v.srcObject = stream;
      try { await v.play(); } catch (ePlay) {}
      state.camActive = true;
      var view = $('lmView'); if (view) view.classList.remove('is-off');
      if (st) st.disabled = false;
      if (sa) sa.disabled = false;
      setStatus('실시간 후면 카메라 측광 중 — 스팟 측정은 화면을 터치해 위치를 옮기세요');
      syncControls();
      drawSpot();
      stopTimer();
      state.timer = setInterval(measureLoop, 200);
      setTimeout(measureLoop, 120);
    } catch (err) {
      var name = (err && (err.name || err.message)) || '오류';
      fallbackToManual('카메라를 열 수 없어 수동 EV / Sunny 16 모드로 전환했어요 (' + name + ')');
    }
  }

  /* 측정값 → EXIF 프레임 필드 */
  function fieldsForExif() {
    var rec = renderReadout();
    var cam = currentCamera(), lens = currentLens();
    var body = cam ? cam.model : '';
    var lensName = lens ? lens.model : '';
    var shutter = rec.shutter;
    if (state.special === 'night' && (state.mode === 'Tv' || state.mode === 'M')) shutter = reciprocityTime(shutter, effectiveFilmP());
    var fields = {
      body: body,
      lens: lensName,
      focal: state.focal + 'mm',
      aperture: formatAperture(state.mode === 'Tv' || state.mode === 'P' ? rec.aperture : state.aperture),
      shutter: formatShutter(shutter),
      iso: 'ISO ' + state.iso,
      caption: state.special === 'night' && currentFilm().id !== 'none' ? currentFilm().name : undefined
    };
    if (cam && cam.brand) fields.brand = cam.brand.toLowerCase();
    return fields;
  }

  function bind() {
    if (state.inited) return;
    state.inited = true;

    // 홈 허브의 버튼으로 들어왔을 때 장비 활성값을 물려받는다
    if (root.PSGear) {
      var G = root.PSGear;
      if (G.activeCamera()) state.cameraId = G.activeCamera().id;
      if (G.activeLens()) {
        state.lensId = G.activeLens().id;
        state.aperture = G.activeLens().minF;
        state.focal = G.activeLens().minFocal;
      }
    }
    rebuildSelectors();

    var on = function (id, ev, fn) { var el = $(id); if (el) el.addEventListener(ev, fn); };

    var modeBox = $('lmMode');
    if (modeBox) modeBox.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-lm-mode]') : null;
      if (!b) return;
      state.mode = b.getAttribute('data-lm-mode'); syncControls(); renderReadout();
    });
    var spBox = $('lmSpecial');
    if (spBox) spBox.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-lm-special]') : null;
      if (!b) return;
      state.special = b.getAttribute('data-lm-special'); syncControls(); renderReadout();
    });
    var mBox = $('lmMeter');
    if (mBox) mBox.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-lm-meter]') : null;
      if (!b) return;
      state.metering = b.getAttribute('data-lm-meter'); syncControls(); drawSpot(); renderReadout();
    });

    on('lmCamera', 'change', function () {
      state.cameraId = this.value;
      var cam = currentCamera();
      if (cam && cam.film && state.filmId === 'none') state.filmId = 'portra400';
      if (cam && !cam.film && state.filmId !== 'none' && root.PSAndroid) state.filmId = 'none';
      rebuildSelectors(); syncControls(); renderReadout();
    });
    on('lmLens', 'change', function () {
      state.lensId = this.value;
      var lens = currentLens();
      if (lens) { state.aperture = lens.minF; state.focal = lens.minFocal; }
      rebuildSelectors(); syncControls(); renderReadout();
    });
    on('lmFocal', 'change', function () {
      state.focal = Math.round(S.clampNum(this.value, Number(this.min) || 4, Number(this.max) || 1200, state.focal));
      this.value = state.focal; renderReadout();
    });
    on('lmAperture', 'change', function () { state.aperture = Number(this.value); renderReadout(); });
    on('lmShutter', 'change', function () { state.shutter = Number(this.value); renderReadout(); });
    on('lmIso', 'change', function () { state.iso = Number(this.value); renderReadout(); });
    on('lmFilm', 'change', function () { state.filmId = this.value; syncControls(); renderReadout(); });
    on('lmP', 'change', function () { state.filmP = S.clampNum(this.value, 1.0, 2.5, 1.3); renderReadout(); });
    on('lmPush', 'change', function () { state.pushStops = Number(this.value) || 0; renderReadout(); });
    on('lmOffset', 'input', function () { state.offset = Number(this.value) || 0; syncControls(); renderReadout(); });
    on('lmManualEv', 'input', function () {
      state.manualEv = Number(this.value) || 0; state.sceneId = 'custom'; state.source = 'manual';
      if (state.camActive) stopCamera(true);
      syncControls(); renderReadout();
    });
    on('lmScene', 'change', function () {
      var sc = SUNNY_SCENES.filter(function (s) { return s.id === this.value; }.bind(this))[0];
      if (!sc) return;
      state.sceneId = sc.id; state.manualEv = sc.ev; state.source = 'manual';
      if (state.camActive) stopCamera(true);
      syncControls(); renderReadout();
    });
    on('lmStart', 'click', function () { startCamera(); });
    on('lmStop', 'click', function () { stopCamera(false); });
    on('lmToExif', 'click', function () {
      var fields = fieldsForExif();
      if (root.PhotoStudio && root.PhotoStudio.applyMeterFields) {
        root.PhotoStudio.applyMeterFields(fields);
        root.PhotoStudio.openTool('exif');
        toast('노출계 측정값을 EXIF 프레임에 전달했어요 — ' + fields.body + ' · ' + fields.aperture + ' · ' + fields.shutter + ' · ' + fields.iso);
      } else {
        toast('EXIF 프레임 기능을 불러오지 못했어요');
      }
    });

    // 스팟 위치 터치/클릭
    var spot = $('lmSpot');
    if (spot) spot.addEventListener('pointerdown', function (ev) {
      if (!state.camActive) return;
      var rect = spot.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      state.spotU = S.clampNum((ev.clientX - rect.left) / rect.width, 0, 1, 0.5);
      state.spotV = S.clampNum((ev.clientY - rect.top) / rect.height, 0, 1, 0.5);
      if (state.metering !== 'spot') { state.metering = 'spot'; syncControls(); }
      drawSpot();
      measureLoop();
    });

    root.addEventListener('ps-gear-changed', function () {
      rebuildSelectors(); syncControls(); renderReadout();
    });
    root.addEventListener('ps-tool-shown', function (ev) {
      if (ev && ev.detail && ev.detail.tool === 'meter') {
        rebuildSelectors(); syncControls(); renderReadout();
        setTimeout(drawSpot, 30);
      }
      if (ev && ev.detail && ev.detail.tool !== 'meter' && state.camActive) stopCamera(true);
    });
    root.addEventListener('resize', function () { if (state.camActive) { drawSpot(); renderReadout(); } });

    syncControls();
    setStatus('카메라 측정을 누르면 후면 카메라로 장면 밝기를 재고, 권한 거부·카메라 없음이면 수동 EV / Sunny 16 모드로 자동 전환돼요');
    renderReadout();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  root.PSLightMeter = {
    APERTURES: APERTURES, SHUTTERS: SHUTTERS, ISOS: ISOS, FILMS: FILMS, SPECIALS: SPECIALS, SUNNY_SCENES: SUNNY_SCENES,
    ev100Of: ev100Of,
    shutterFor: shutterFor,
    apertureFor: apertureFor,
    nearestAperture: nearestAperture,
    nearestShutter: nearestShutter,
    formatShutter: formatShutter,
    formatAperture: formatAperture,
    reciprocityTime: reciprocityTime,
    reciprocityStops: reciprocityStops,
    programPair: programPair,
    recommend: recommend,
    measureFrame: measureFrame,
    fieldsForExif: fieldsForExif,
    render: renderReadout,
    startCamera: startCamera,
    stopCamera: stopCamera,
    state: state
  };
})(window);
