/* PhotoGolden (v13) — ⑧ 노출 시뮬레이터 & 황금/블루아워 계산기 (여수 기본 · 100% 오프라인)
 * - 태양 고도 기준 이벤트를 구해 타임라인으로 그린다 (NOAA 근사식 · astro-planner.js sunEventMinutes 재사용):
 *     천문박명 -18° · 항해박명 -12° · 시민박명(여명) -6° · 블루아워 -6°→-4° · 골든아워 -4°→+6° · 일출/일몰 -0.833°.
 * - 노출 시뮬레이터: 조리개 f/1.4~f/22 · 셔터 30s~1/8000s · ISO 50~25600 · 기준 장면 EV 슬라이더.
 *     EV = log2(N²/t) − log2(ISO/100) · 설정 EV 와 장면 EV 의 차이(스톱)로 밝기 미리보기·과노출/저노출 안내.
 * - 예상 심도: H = f²/(N·c) + f (c = 센서 대각선/1500) → 근한계·원한계 → 얕음/보통/깊음.
 * - 핸드헬드 흔들림: 초점거리 역수 법칙 t_min = 1/(f × 크롭) — 5D4(1.0×) vs 80D(1.6×) 반영. */
(function (root) {
  'use strict';

  var S = root.PSSafe;
  var esc = S.escHtml;
  var YEO = { lat: 34.7604, lon: 127.6622 };   // 여수 기준 좌표

  /* 셔터 스피드 목록(초) — 30s ~ 1/8000s, 1/3 스톱 근사 */
  var SHUTTERS = [30, 25, 20, 15, 13, 10, 8, 6, 5, 4, 3.2, 2.5, 2, 1.6, 1.3, 1, 0.8, 0.6, 0.5, 0.4, 0.3,
    1 / 4, 1 / 5, 1 / 6, 1 / 8, 1 / 10, 1 / 13, 1 / 15, 1 / 20, 1 / 25, 1 / 30, 1 / 40, 1 / 50, 1 / 60, 1 / 80,
    1 / 100, 1 / 125, 1 / 160, 1 / 200, 1 / 250, 1 / 320, 1 / 400, 1 / 500, 1 / 640, 1 / 800, 1 / 1000,
    1 / 1250, 1 / 1600, 1 / 2000, 1 / 2500, 1 / 3200, 1 / 4000, 1 / 5000, 1 / 6400, 1 / 8000];
  var APERTURES = [1.4, 1.8, 2, 2.8, 3.5, 4, 5.6, 6.3, 7.1, 8, 9, 10, 11, 13, 14, 16, 18, 20, 22];
  var ISOS = [50, 64, 80, 100, 125, 160, 200, 250, 320, 400, 500, 640, 800, 1000, 1250, 1600, 2000, 2500, 3200,
    4000, 5000, 6400, 8000, 10000, 12800, 16000, 20000, 25600];

  var state = { inited: false, plan: null, lastSim: null };

  function $(id) { return document.getElementById(id); }
  function toast(msg) { try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast(msg); } catch (e) {} }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function fmtHM(min) {
    if (min == null || !isFinite(min)) return '—';
    var t = Math.round(min);
    var day = t >= 1440 ? ' (+1일)' : '';
    t = ((t % 1440) + 1440) % 1440;
    return pad2(Math.floor(t / 60)) + ':' + pad2(t % 60) + day;
  }
  function fmtShutter(t) {
    if (!t) return '—';
    if (t >= 1) return (Math.round(t * 10) / 10) + 's';
    return '1/' + Math.round(1 / t) + 's';
  }
  function todayKST() {
    if (root.PSAstro && root.PSAstro.todayKST) return root.PSAstro.todayKST();
    var d = new Date(Date.now() + 540 * 60000);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }

  /* ---------- 태양 이벤트 계산 ---------- */

  /* 고도 h0(도) 를 지나는 시각(분, KST). astro-planner 의 sunEventMinutes 사용 */
  function sunEvent(dateStr, lat, lon, h0) {
    if (root.PSAstro && root.PSAstro.sunEventMinutes) return root.PSAstro.sunEventMinutes(dateStr, lat, lon, h0);
    return null;
  }

  /* 하루의 빛 구간 계획 (PhotoPills 정의: 블루아워 = 태양 고도 -6°~-4°, 골든아워 = -4°~+6°).
   * 반환: 각 이벤트 시각(분, KST) + 타임라인 세그먼트 배열(0~1440분 빈틈없이 덮는다). */
  function sunPlan(dateStr, lat, lon) {
    lat = (lat == null) ? YEO.lat : lat; lon = (lon == null) ? YEO.lon : lon;
    var m = {};
    [-18, -12, -6, -4, 6, -0.833].forEach(function (h) { m[h] = sunEvent(dateStr, lat, lon, h); });
    function rise(h) { return m[h] ? m[h].rise : null; }
    function set(h) { return m[h] ? m[h].set : null; }
    var st = (root.PSAstro && root.PSAstro.sunTimes) ? root.PSAstro.sunTimes(dateStr, lat, lon) : null;
    var p = {
      date: dateStr, lat: lat, lon: lon,
      astroDawn: rise(-18), nauticalDawn: rise(-12), civilDawn: rise(-6),
      goldAmStart: rise(-4), sunrise: rise(-0.833), goldAmEnd: rise(6),
      solarNoon: st ? st.solarNoon : null,
      goldPmStart: set(6), sunset: set(-0.833), goldPmEnd: set(-4),
      civilDusk: set(-6), nauticalDusk: set(-12), astroDusk: set(-18)
    };
    var segs = [];
    function add(id, label, a, b, cls) { if (a != null && b != null && b > a) segs.push({ id: id, label: label, start: a, end: b, cls: cls }); }
    add('night0', '한밤', 0, p.astroDawn || 0, 'night');
    add('astroAm', '천문박명', p.astroDawn, p.nauticalDawn, 'astro');
    add('nautAm', '항해박명', p.nauticalDawn, p.civilDawn, 'naut');
    add('blueAm', '블루아워', p.civilDawn, p.goldAmStart, 'blue');
    add('goldAm', '골든아워', p.goldAmStart, p.goldAmEnd, 'gold');
    add('day', '낮', p.goldAmEnd, p.goldPmStart, 'day');
    add('goldPm', '골든아워', p.goldPmStart, p.goldPmEnd, 'gold');
    add('bluePm', '블루아워', p.goldPmEnd, p.civilDusk, 'blue');
    add('nautPm', '항해박명', p.civilDusk, p.nauticalDusk, 'naut');
    add('astroPm', '천문박명', p.nauticalDusk, p.astroDusk, 'astro');
    add('night1', '한밤', p.astroDusk || 1440, 1440, 'night');
    segs.sort(function (a, b) { return a.start - b.start; });
    p.segments = segs;
    return p;
  }

  /* ---------- 노출 계산 ---------- */

  /* 설정 EV: EV = log2(N²/t) − log2(ISO/100) */
  function evSettings(N, t, iso) {
    return Math.log2((N * N) / t) - Math.log2(iso / 100);
  }
  /* 노출 시뮬레이션: 장면 EV 와 설정 EV100 차이(스톱) = 장면 EV − (log2(N²/t) − log2(ISO/100))
   * +면 설정이 장면보다 밝다(과노출), −면 어둡다(저노출). */
  function exposure(N, t, iso, sceneEv) {
    var ev = evSettings(N, t, iso);
    var diff = sceneEv - ev;
    var factor = Math.pow(2, diff);
    var stateTxt, cls;
    if (Math.abs(diff) <= 0.34) { stateTxt = '적정'; cls = 'ok'; }
    else if (diff > 0) { stateTxt = '+' + diff.toFixed(1) + ' EV 밝음'; cls = diff > 1.5 ? 'over' : 'warm'; }
    else { stateTxt = diff.toFixed(1) + ' EV 어두움'; cls = diff < -1.5 ? 'under' : 'warm'; }
    return { evSettings: ev, diff: diff, factor: factor, stateTxt: stateTxt, cls: cls };
  }

  /* 피사계 심도: c = 센서 대각선 / 1500 (5D4 0.0288mm · 80D 0.0179mm) */
  function cocOf(camera) {
    var dims = (root.PSGear && root.PSGear.sensorDims) ? root.PSGear.sensorDims(camera) : { w: 36, h: 24 };
    return Math.sqrt(dims.w * dims.w + dims.h * dims.h) / 1500;
  }
  function dof(focalMm, aperture, distanceM, camera) {
    var f = Number(focalMm) || 50, N = Number(aperture) || 8, s = (Number(distanceM) || 3) * 1000;
    var c = cocOf(camera);
    var H = (f * f) / (N * c) + f;                    // 하이퍼포컬(mm)
    var near = s * (H - f) / (H + s - 2 * f);
    var far = (s < H) ? s * (H - f) / (H - s) : Infinity;
    var totalMm = (far === Infinity) ? Infinity : (far - near);
    var label, cls;
    // 60cm 미만 = 얕음(인물 배경 분리) · 60cm~4m = 보통 · 4m 이상/무한대 = 깊음(풍경)
    if (totalMm === Infinity || totalMm >= 4000) { label = '깊음'; cls = 'deep'; }
    else if (totalMm >= 600) { label = '보통'; cls = 'mid'; }
    else { label = '얕음'; cls = 'shallow'; }
    return {
      coc: Math.round(c * 1000) / 1000, hyperfocalM: Math.round(H / 10) / 100,
      nearM: Math.round(near / 10) / 100, farM: far === Infinity ? Infinity : Math.round(far / 10) / 100,
      totalCm: totalMm === Infinity ? Infinity : Math.round(totalMm / 10),
      label: label, cls: cls
    };
  }

  /* 핸드헬드 흔들림 위험도: 초점거리 역수 법칙 (t_min = 1/(f × 크롭)) */
  function shake(focalMm, shutterSec, camera) {
    var crop = (camera && camera.crop) ? Number(camera.crop) : 1;
    var f = Number(focalMm) || 50;
    var eff = f * crop;                       // 35mm 환산 화각 기준
    var minT = 1 / eff;                       // 이 셔터보다 빠르면 안전
    var stops = Math.log2(minT / shutterSec); // +면 안전 여유, −면 느려서 위험
    var level, label, cls;
    if (stops >= 0) { label = '안전'; cls = 'safe'; level = 0; }
    else if (stops >= -1) { label = '주의'; cls = 'caution'; level = 1; }
    else if (stops >= -2) { label = '위험'; cls = 'danger'; level = 2; }
    else { label = '매우 위험 (삼각대 필요)'; cls = 'danger'; level = 3; }
    return { crop: crop, effFocal: Math.round(eff), minShutter: minT, minShutterTxt: fmtShutter(minT), stops: Math.round(stops * 10) / 10, label: label, cls: cls, level: level };
  }

  /* ---------- UI ---------- */

  function fillSelect(id, list, fmt, selectedVal) {
    var el = $(id);
    if (!el) return;
    el.innerHTML = list.map(function (v) { return '<option value="' + v + '">' + esc(fmt(v)) + '</option>'; }).join('');
    if (selectedVal != null) el.value = String(selectedVal);
  }
  function fillCameras() {
    var el = $('ghCamera');
    if (!el) return;
    var cams = (root.PSGear && root.PSGear.cameras) ? root.PSGear.cameras() : [];
    var cur = el.value;
    el.innerHTML = cams.map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.model) + ' (' + (c.crop || 1) + '×)</option>'; }).join('');
    var pref = (root.PSGear && root.PSGear.activeCamera) ? root.PSGear.activeCamera() : null;
    el.value = (cur && cams.some(function (c) { return c.id === cur; })) ? cur : (pref ? pref.id : (cams[0] ? cams[0].id : ''));
  }
  function currentCamera() {
    var el = $('ghCamera');
    if (el && root.PSGear && root.PSGear.byId) { var c = root.PSGear.byId(el.value); if (c) return c; }
    return (root.PSGear && root.PSGear.activeCamera) ? root.PSGear.activeCamera() : { crop: 1, sensor: 'fullframe', model: 'EOS 5D Mark IV' };
  }

  /* 밝기 미리보기: 장면(해 질 녘 바다 + 산 + 해)을 그린 뒤 노출 차이(스톱)만큼 밝기를 바꾼다 */
  function drawPreview(diff) {
    var cv = $('ghPreview');
    if (!cv) return;
    var w = 360, h = 130;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    var ctx = cv.getContext('2d');
    ctx.save();
    ctx.clearRect(0, 0, w, h);
    var factor = Math.max(0.12, Math.min(7, Math.pow(2, diff)));
    try { ctx.filter = 'brightness(' + factor.toFixed(3) + ')'; } catch (e) {}
    // 하늘 그라데이션
    var sky = ctx.createLinearGradient(0, 0, 0, h * 0.7);
    sky.addColorStop(0, '#20324E'); sky.addColorStop(0.55, '#5C6E8E'); sky.addColorStop(0.85, '#E39A56'); sky.addColorStop(1, '#F5C27A');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
    // 해 (고도 낮은 태양)
    ctx.fillStyle = '#FFE2A8'; ctx.beginPath(); ctx.arc(w * 0.72, h * 0.58, 13, 0, Math.PI * 2); ctx.fill();
    // 바다
    var sea = ctx.createLinearGradient(0, h * 0.62, 0, h);
    sea.addColorStop(0, '#31465E'); sea.addColorStop(1, '#141F2B');
    ctx.fillStyle = sea; ctx.fillRect(0, h * 0.62, w, h * 0.38);
    // 반짝임
    ctx.strokeStyle = 'rgba(255,220,160,.55)'; ctx.lineWidth = 1.4;
    for (var i = 0; i < 5; i++) { ctx.beginPath(); ctx.moveTo(w * 0.72 - 18 + i * 4, h * 0.66 + i * 6); ctx.lineTo(w * 0.72 + 18 - i * 4, h * 0.66 + i * 6); ctx.stroke(); }
    // 산 실루엣
    ctx.fillStyle = '#17222F';
    ctx.beginPath(); ctx.moveTo(0, h * 0.64); ctx.lineTo(w * 0.16, h * 0.48); ctx.lineTo(w * 0.32, h * 0.62); ctx.lineTo(w * 0.46, h * 0.52); ctx.lineTo(w * 0.62, h * 0.64); ctx.closePath(); ctx.fill();
    // 등대(피사체)
    ctx.fillRect(w * 0.18, h * 0.34, 5, h * 0.3);
    ctx.beginPath(); ctx.moveTo(w * 0.18 - 2, h * 0.34); ctx.lineTo(w * 0.18 + 2.5, h * 0.28); ctx.lineTo(w * 0.18 + 7, h * 0.34); ctx.closePath(); ctx.fill();
    ctx.restore();
    // 노출 과다/부족 오버레이(밝기 필터 미지원 대비)
    if (diff > 0.5) { ctx.fillStyle = 'rgba(255,255,255,' + Math.min(0.6, (1 - 1 / Math.pow(2, diff)) * 0.55).toFixed(3) + ')'; ctx.fillRect(0, 0, w, h); }
    if (diff < -0.5) { ctx.fillStyle = 'rgba(0,0,0,' + Math.min(0.78, (1 - Math.pow(2, diff)) * 0.62).toFixed(3) + ')'; ctx.fillRect(0, 0, w, h); }
  }

  function renderTimeline(plan) {
    var tl = $('ghTimeline');
    if (!tl) return;
    var h = '';
    plan.segments.forEach(function (s) {
      var l = (s.start / 1440 * 100).toFixed(2), w = ((s.end - s.start) / 1440 * 100).toFixed(2);
      if (Number(w) <= 0) return;
      h += '<div class="gh-seg gh-' + s.cls + '" style="left:' + l + '%;width:' + w + '%" title="' + esc(s.label + ' ' + fmtHM(s.start) + '–' + fmtHM(s.end)) + '"></div>';
    });
    // 시간 눈금 (0, 6, 12, 18, 24시)
    for (var hh = 0; hh <= 24; hh += 6) {
      h += '<span class="gh-tick" style="left:' + (hh / 24 * 100) + '%">' + pad2(hh % 24) + '</span>';
    }
    // 일출 · 일몰 마커
    if (plan.sunrise != null) h += '<i class="gh-mark gh-mark-rise" style="left:' + (plan.sunrise / 1440 * 100).toFixed(2) + '%" title="일출 ' + fmtHM(plan.sunrise) + '"></i>';
    if (plan.sunset != null) h += '<i class="gh-mark gh-mark-set" style="left:' + (plan.sunset / 1440 * 100).toFixed(2) + '%" title="일몰 ' + fmtHM(plan.sunset) + '"></i>';
    // 오늘 현재 시각 표시
    var today = todayKST();
    if (plan.date === today) {
      var now = new Date(Date.now() + 540 * 60000);
      var mins = now.getUTCHours() * 60 + now.getUTCMinutes();
      h += '<i class="gh-mark gh-mark-now" style="left:' + (mins / 1440 * 100).toFixed(2) + '%" title="지금 ' + fmtHM(mins) + '"></i>';
    }
    tl.innerHTML = h;
    var note = $('ghTlNote');
    if (note) note.textContent = '여수 ' + plan.lat.toFixed(4) + '°N ' + plan.lon.toFixed(4) + '°E · ' + (root.PSAstro ? root.PSAstro.fmtHM : fmtHM)(plan.solarNoon) + ' 남중';
    var times = $('ghTimes');
    if (times) {
      var rows = [
        ['천문박명 (-18°)', fmtHM(plan.astroDawn) + ' – ' + fmtHM(plan.astroDusk), false],
        ['항해박명 (-12°)', fmtHM(plan.nauticalDawn) + ' – ' + fmtHM(plan.nauticalDusk), false],
        ['여명·시민박명 (-6°)', fmtHM(plan.civilDawn) + ' – ' + fmtHM(plan.civilDusk), false],
        ['골든아워 (아침)', fmtHM(plan.goldAmStart) + ' – ' + fmtHM(plan.goldAmEnd), true],
        ['일출', fmtHM(plan.sunrise), true],
        ['남중', fmtHM(plan.solarNoon), false],
        ['일몰', fmtHM(plan.sunset), true],
        ['골든아워 (오후)', fmtHM(plan.goldPmStart) + ' – ' + fmtHM(plan.goldPmEnd), true],
        ['블루아워 (아침)', fmtHM(plan.civilDawn) + ' – ' + fmtHM(plan.goldAmStart), true],
        ['블루아워 (오후)', fmtHM(plan.goldPmEnd) + ' – ' + fmtHM(plan.civilDusk), true]
      ];
      times.innerHTML = rows.map(function (r) {
        return '<div class="gh-time' + (r[2] ? ' is-key' : '') + '"><em>' + esc(r[0]) + '</em><b class="mono">' + esc(r[1]) + '</b></div>';
      }).join('');
    }
  }

  function renderSim() {
    if (!state.inited) return;
    var N = Number(($('ghAperture') || {}).value) || 8;
    var t = Number(($('ghShutter') || {}).value) || 1 / 125;
    var iso = Number(($('ghIso') || {}).value) || 100;
    var evEl = $('ghEv');
    var sceneEv = evEl ? Number(evEl.value) : 12;
    var focal = Number(($('ghFocal') || {}).value) || 50;
    var dist = Number(($('ghDistance') || {}).value) || 3;
    var cam = currentCamera();
    var ex = exposure(N, t, iso, sceneEv);
    var d = dof(focal, N, dist, cam);
    var sh = shake(focal, t, cam);
    state.lastSim = { N: N, t: t, iso: iso, sceneEv: sceneEv, focal: focal, dist: dist, camera: cam, exposure: ex, dof: d, shake: sh };
    var evVal = $('ghEvVal'); if (evVal) evVal.textContent = 'EV ' + sceneEv.toFixed(1);
    var stEl = $('ghExposureState');
    if (stEl) { stEl.textContent = ex.stateTxt; stEl.className = 'mono gh-st-' + ex.cls; }
    drawPreview(ex.diff);
    var read = $('ghSimRead');
    if (read) {
      read.innerHTML =
        '<div class="gh-read-row"><span>설정 EV</span><b class="mono">' + ex.evSettings.toFixed(1) + '</b></div>' +
        '<div class="gh-read-row"><span>장면 EV</span><b class="mono">' + sceneEv.toFixed(1) + '</b></div>' +
        '<div class="gh-read-row gh-read-main gh-st-' + ex.cls + '"><span>노출 차이</span><b class="mono">' + (ex.diff > 0 ? '+' : '') + ex.diff.toFixed(1) + ' EV · ×' + ex.factor.toFixed(2) + '</b></div>' +
        '<div class="gh-read-row"><span>노출 조합</span><b class="mono">f/' + N + ' · ' + fmtShutter(t) + ' · ISO ' + iso + (cam && cam.crop ? ' · ' + cam.model + ' ' + cam.crop + '×' : '') + '</b></div>';
    }
    var dofEl = $('ghDof');
    if (dofEl) {
      dofEl.innerHTML =
        '<h4 class="gs-h">예상 심도 <span class="gh-badge gh-' + d.cls + '">' + d.label + '</span></h4>' +
        '<div class="gh-read-row"><span>초점 범위</span><b class="mono">' + d.nearM.toFixed(2) + 'm – ' + (d.farM === Infinity ? '∞' : d.farM.toFixed(2) + 'm') + '</b></div>' +
        '<div class="gh-read-row"><span>심도 깊이</span><b class="mono">' + (d.totalCm === Infinity ? '∞' : (d.totalCm >= 100 ? (d.totalCm / 100).toFixed(2) + 'm' : d.totalCm + 'cm')) + '</b></div>' +
        '<div class="gh-read-row"><span>하이퍼포컬</span><b class="mono">' + d.hyperfocalM.toFixed(2) + 'm · c=' + d.coc + 'mm</b></div>';
    }
    var shEl = $('ghShake');
    if (shEl) {
      shEl.innerHTML =
        '<h4 class="gs-h">핸드헬드 흔들림 <span class="gh-badge gh-sh-' + sh.cls + '">' + sh.label + '</span></h4>' +
        '<div class="gh-read-row"><span>35mm 환산</span><b class="mono">' + sh.effFocal + 'mm (' + focal + 'mm × ' + sh.crop + '×)</b></div>' +
        '<div class="gh-read-row"><span>안전 셔터</span><b class="mono">' + sh.minShutterTxt + ' 이하</b></div>' +
        '<div class="gh-read-row"><span>여유</span><b class="mono">' + (sh.stops >= 0 ? '+' + sh.stops.toFixed(1) + ' 스톱 여유' : sh.stops.toFixed(1) + ' 스톱 부족') + '</b></div>' +
        '<p class="lm-hint">초점거리 역수 법칙: 1 / (초점거리 × 크롭). 렌즈 IS 사용 시 3~4스톱 완화됩니다.</p>';
    }
    var exLine = $('ghExifLine');
    if (exLine) exLine.textContent = (cam ? cam.model : '') + ' · ' + focal + 'mm · f/' + N + ' · ' + fmtShutter(t) + ' · ISO ' + iso + ' → 설정 EV ' + ex.evSettings.toFixed(1) + ' · 심도 ' + d.label + ' · 흔들림 ' + sh.label;
  }

  function render() {
    if (!state.inited) return;
    var dateEl = $('ghDate');
    var dateStr = (dateEl && dateEl.value) || todayKST();
    var plan = sunPlan(dateStr, YEO.lat, YEO.lon);
    state.plan = plan;
    renderTimeline(plan);
    renderSim();
  }

  function bind() {
    if (state.inited) return;
    state.inited = true;
    fillSelect('ghAperture', APERTURES, function (v) { return 'f/' + v; }, 8);
    fillSelect('ghShutter', SHUTTERS, fmtShutter, 1 / 125);
    fillSelect('ghIso', ISOS, function (v) { return 'ISO ' + v; }, 100);
    fillCameras();
    var d = $('ghDate'); if (d) d.value = todayKST();
    ['ghDate', 'ghCamera', 'ghFocal', 'ghAperture', 'ghShutter', 'ghIso', 'ghDistance', 'ghEv'].forEach(function (id) {
      var el = $(id);
      if (el) { el.addEventListener('input', render); el.addEventListener('change', render); }
    });
    root.addEventListener('ps-tool-shown', function (ev) { if (ev && ev.detail && ev.detail.tool === 'golden') { fillCameras(); render(); } });
    root.addEventListener('ps-gear-changed', function () { fillCameras(); if (state.plan) renderSim(); });
    render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  root.PSGolden = {
    YEO: YEO,
    SHUTTERS: SHUTTERS, APERTURES: APERTURES, ISOS: ISOS,
    sunEvent: sunEvent,
    sunPlan: sunPlan,
    evSettings: evSettings,
    exposure: exposure,
    cocOf: cocOf,
    dof: dof,
    shake: shake,
    fmtHM: fmtHM,
    fmtShutter: fmtShutter,
    render: render,
    renderSim: renderSim,
    state: state
  };
})(window);
