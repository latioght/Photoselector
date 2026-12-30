/* PhotoAstro v1 (v12) — 천체사진 · 별궤적 출사 플래너 (100% 오프라인 순수 천문 계산)
 * - 태양: NOAA 근사식으로 일출/일몰 · 시민(-6°)/항해(-12°)/천문(-18°) 박명
 * - 달: 저정밀 궤도식(황경·황위·거리)으로 월령/조도(%) · 달 뜨는/지는 시각 · 남중 고도
 * - 점수: 암야 지속 시간 · 달 없는 암야 비율 · 월조 · 은하수/별궤적 계절로 0~100 산출
 * - 촬영값: 장비 프로필(PSGear)의 크롭·픽셀피치로 500룰 · NPF 최장 셔터 계산
 * 좌표 기본값은 여수(34.7604°N, 127.6622°E), 시간대는 KST(+540분) 고정. */
(function (root) {
  'use strict';

  var S = root.PSSafe;
  var esc = S.escHtml;
  var TZ_MIN = 540;                       // Asia/Seoul (KST)
  var SYNODIC = 29.530588853;             // 삭망월(일)
  var REF_NEW_MOON = Date.UTC(2000, 0, 6, 18, 14);   // 기준 삭 (UTC)

  var CITIES = [
    { id: 'yeosu', name: '여수 (기본)', lat: 34.7604, lon: 127.6622 },
    { id: 'seoul', name: '서울', lat: 37.5665, lon: 126.9780 },
    { id: 'busan', name: '부산', lat: 35.1796, lon: 129.0756 },
    { id: 'daegu', name: '대구', lat: 35.8714, lon: 128.6014 },
    { id: 'gwangju', name: '광주', lat: 35.1595, lon: 126.8526 },
    { id: 'jeju', name: '제주', lat: 33.4996, lon: 126.5312 },
    { id: 'gangneung', name: '강릉', lat: 37.7519, lon: 128.8761 },
    { id: 'custom', name: '직접 입력', lat: null, lon: null }
  ];
  var FOCAL_LIST = [14, 20, 24, 35, 50];

  var state = { inited: false, lastPlan: null };

  /* ---------- 날짜/각도 유틸 ---------- */

  function deg2rad(d) { return d * Math.PI / 180; }
  function rad2deg(r) { return r * 180 / Math.PI; }
  function norm360(x) { x = x % 360; return x < 0 ? x + 360 : x; }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  /* 'YYYY-MM-DD' → 그날 0시(KST)의 UTC 밀리초 */
  function dayStartUtc(dateStr) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
    if (!m) return Date.UTC(2026, 11, 30) - TZ_MIN * 60000;
    return Date.UTC(+m[1], +m[2] - 1, +m[3]) - TZ_MIN * 60000;
  }
  function addDays(dateStr, n) {
    var ms = dayStartUtc(dateStr) + n * 86400000 + TZ_MIN * 60000;
    var d = new Date(ms);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function dayOfYear(dateStr) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
    if (!m) return 364;
    var start = Date.UTC(+m[1], 0, 1), cur = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    return Math.floor((cur - start) / 86400000) + 1;
  }
  function todayKST() {
    var d = new Date(Date.now() + TZ_MIN * 60000);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  /* 분(0~1440+) → "HH:MM" (날짜가 넘어가면 +1d 표시) */
  function fmtHM(min) {
    if (min == null || !isFinite(min)) return '—';
    var total = Math.round(min);
    var day = total >= 1440 ? ' (+1일)' : '';
    total = ((total % 1440) + 1440) % 1440;
    return pad2(Math.floor(total / 60)) + ':' + pad2(total % 60) + day;
  }
  function fmtDur(min) {
    if (min == null || min <= 0) return '0분';
    var m = Math.round(min);
    return Math.floor(m / 60) + '시간 ' + (m % 60) + '분';
  }

  /* ---------- 태양 (NOAA 근사) ---------- */

  /* 해당 날짜의 태양 적위(rad)·균시차(분) — 낮 정오 기준 */
  function solarParams(dateStr) {
    var gamma = 2 * Math.PI / 365 * (dayOfYear(dateStr) - 1 + 0.5);
    var eqtime = 229.18 * (0.000075 + 0.001868 * Math.cos(gamma) - 0.032077 * Math.sin(gamma)
      - 0.014615 * Math.cos(2 * gamma) - 0.040849 * Math.sin(2 * gamma));
    var decl = 0.006918 - 0.399912 * Math.cos(gamma) + 0.070257 * Math.sin(gamma)
      - 0.006758 * Math.cos(2 * gamma) + 0.000907 * Math.sin(2 * gamma)
      - 0.002697 * Math.cos(3 * gamma) + 0.00148 * Math.sin(3 * gamma);
    return { eqtime: eqtime, decl: decl };
  }

  /* 태양 고도 h0(도)일 때의 현지 시각(분, KST). 뜨거나 지지 않는 날은 null */
  function sunEventMinutes(dateStr, lat, lon, h0Deg) {
    var p = solarParams(dateStr);
    var phi = deg2rad(lat), dec = p.decl, h0 = deg2rad(h0Deg);
    var cosH = (Math.sin(h0) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec));
    if (cosH < -1 || cosH > 1) return null;
    var H = rad2deg(Math.acos(cosH));
    var noonUtc = 720 - 4 * lon - p.eqtime;         // UTC 분
    var noonLocal = noonUtc + TZ_MIN;
    return { rise: noonLocal - H * 4, set: noonLocal + H * 4, noon: noonLocal };
  }

  /* 태양 이벤트 묶음: 일출/일몰, 시민·항해·천문 박명, 낮 길이 */
  function sunTimes(dateStr, lat, lon) {
    var riseSet = sunEventMinutes(dateStr, lat, lon, -0.833);
    var civil = sunEventMinutes(dateStr, lat, lon, -6);
    var nautical = sunEventMinutes(dateStr, lat, lon, -12);
    var astro = sunEventMinutes(dateStr, lat, lon, -18);
    var p = solarParams(dateStr);
    return {
      solarNoon: 720 - 4 * lon - p.eqtime + TZ_MIN,
      sunrise: riseSet ? riseSet.rise : null,
      sunset: riseSet ? riseSet.set : null,
      dayLength: riseSet ? (riseSet.set - riseSet.rise) : null,
      civilDawn: civil ? civil.rise : null, civilDusk: civil ? civil.set : null,
      nauticalDawn: nautical ? nautical.rise : null, nauticalDusk: nautical ? nautical.set : null,
      astroDawn: astro ? astro.rise : null, astroDusk: astro ? astro.set : null
    };
  }

  /* ---------- 달 (저정밀 궤도) ---------- */

  /* 달의 월령(일), 조도(%), 위상 이름 */
  function moonPhase(ms) {
    var diffDays = (ms - REF_NEW_MOON) / 86400000;
    var age = ((diffDays % SYNODIC) + SYNODIC) % SYNODIC;
    var illum = (1 - Math.cos(2 * Math.PI * age / SYNODIC)) / 2 * 100;
    var name;
    if (age < 1.85) name = '삭(신월)';
    else if (age < 5.54) name = '초승달';
    else if (age < 9.23) name = '상현달';
    else if (age < 13.00) name = '차오르는 달';
    else if (age < 16.61) name = '보름달';
    else if (age < 21.20) name = '기우는 달';
    else if (age < 23.20) name = '하현달';
    else if (age < 27.68) name = '그믐달';
    else name = '삭(신월)';
    return { ageDays: age, illumPct: illum, phaseName: name };
  }

  /* 달의 적경(도)·적위(도) — J2000 이후 일수 기반 저정밀식 (오차 수 도) */
  function moonEquatorial(ms) {
    var d = (ms - Date.UTC(2000, 0, 1, 12, 0, 0)) / 86400000;
    var Lp = norm360(218.316 + 13.176396 * d);
    var M = norm360(134.963 + 13.064993 * d);
    var F = norm360(93.272 + 13.229350 * d);
    var lambda = deg2rad(Lp + 6.289 * Math.sin(deg2rad(M)));
    var beta = deg2rad(5.128 * Math.sin(deg2rad(F)));
    var eps = deg2rad(23.439 - 0.0000004 * d);
    var sinDec = Math.sin(beta) * Math.cos(eps) + Math.cos(beta) * Math.sin(eps) * Math.sin(lambda);
    var dec = Math.asin(clamp(sinDec, -1, 1));
    var ra = Math.atan2(Math.sin(lambda) * Math.cos(eps) - Math.tan(beta) * Math.sin(eps), Math.cos(lambda));
    var gmst = norm360(280.46061837 + 360.98564736629 * d);
    return { ra: norm360(rad2deg(ra)), dec: rad2deg(dec), gmst: gmst, distKm: 385001 - 20905 * Math.cos(deg2rad(M)) };
  }

  /* 주어진 시각의 달 고도(도) */
  function moonAltitude(ms, lat, lon) {
    var eq = moonEquatorial(ms);
    var ha = deg2rad(norm360(eq.gmst + lon - eq.ra));
    var phi = deg2rad(lat), dec = deg2rad(eq.dec);
    var sinAlt = Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha);
    return rad2deg(Math.asin(clamp(sinAlt, -1, 1)));
  }

  /* 하루(KST) 동안의 달 뜨는/지는 시각(분)과 남중 최고 고도. 5분 간격 표본에서 교차점 보간 */
  function moonEvents(dateStr, lat, lon) {
    var start = dayStartUtc(dateStr);
    var step = 5, prevAlt = null, prevMin = 0, rise = null, set = null, maxAlt = -90, maxMin = null;
    var h0 = 0.125;                        // 달 중심 지평선(굴절 + 시차 보정)
    for (var m = 0; m <= 1440; m += step) {
      var alt = moonAltitude(start + m * 60000, lat, lon);
      if (alt > maxAlt) { maxAlt = alt; maxMin = m; }
      if (prevAlt != null) {
        if (prevAlt < h0 && alt >= h0 && rise == null) rise = prevMin + step * (h0 - prevAlt) / (alt - prevAlt);
        if (prevAlt >= h0 && alt < h0 && set == null) set = prevMin + step * (h0 - prevAlt) / (alt - prevAlt);
      }
      prevAlt = alt; prevMin = m;
    }
    return { rise: rise, set: set, maxAlt: maxAlt, maxMin: maxMin, alwaysUp: rise == null && set == null && maxAlt > h0 };
  }

  /* ---------- 출사 적기 플래너 ---------- */

  /* 입력: dateStr, {lat, lon, focal, aperture} → 종합 계획 객체 */
  function plan(dateStr, opts) {
    opts = opts || {};
    var lat = Number(opts.lat != null ? opts.lat : 34.7604);
    var lon = Number(opts.lon != null ? opts.lon : 127.6622);
    var focal = Number(opts.focal) || 24;
    var aperture = Number(opts.aperture) || 2.8;
    var sun = sunTimes(dateStr, lat, lon);
    var nextSun = sunTimes(addDays(dateStr, 1), lat, lon);

    // 암야: 오늘 저녁 천문 박명 끝 → 내일 아침 천문 박명 시작
    var darkStart = sun.astroDusk;
    var darkEnd = nextSun.astroDawn != null ? 1440 + nextSun.astroDawn : null;
    var hasDark = darkStart != null && darkEnd != null && darkEnd > darkStart;
    var darkMinutes = hasDark ? (darkEnd - darkStart) : 0;

    var noonMs = dayStartUtc(dateStr) + 12 * 3600000;
    var phase = moonPhase(noonMs);
    var moon = moonEvents(dateStr, lat, lon);

    // 암야 구간에서 달이 지평선 아래인 비율(10분 간격 표본)
    var samples = 0, moonFreeSamples = 0;
    if (hasDark) {
      for (var m = Math.ceil(darkStart / 10) * 10; m <= darkEnd; m += 10) {
        var ms = dayStartUtc(dateStr) + m * 60000;
        samples++;
        if (moonAltitude(ms, lat, lon) < 0) moonFreeSamples++;
      }
    }
    var moonFreeFrac = samples ? moonFreeSamples / samples : 0;
    var moonFreeMin = darkMinutes * moonFreeFrac;

    var doy = dayOfYear(dateStr);
    // 은하수 중심부 성수기(한국 기준 대략 3/15~10/15, 7월 초 최고): 사인 곡선 가중치
    var mwSeason = (doy >= 74 && doy <= 288) ? Math.sin(Math.PI * (doy - 74) / 214) : 0;
    // 별궤적 시즌: 겨울철 맑은 하늘이 유리하다고 보고 11~2월 가중
    var trailSeason = clamp(0.6 + 0.3 * Math.cos(2 * Math.PI * (doy - 20) / 365), 0, 1);

    var darkFactor = Math.min(darkMinutes, 660) / 660;
    var astroScore = Math.round(100 * (0.42 * moonFreeFrac + 0.26 * (1 - phase.illumPct / 100)
      + 0.18 * darkFactor + 0.14 * mwSeason));
    var trailScore = Math.round(100 * (0.40 * moonFreeFrac + 0.20 * (1 - phase.illumPct / 100)
      + 0.20 * darkFactor + 0.20 * trailSeason));

    var reasons = [];
    reasons.push('달 조도 ' + Math.round(phase.illumPct) + '% (' + phase.phaseName + ') — ' +
      (phase.illumPct < 25 ? '달빛이 약해 별이 잘 보여요' : phase.illumPct < 60 ? '달빛이 다소 있어요' : '달빛이 밝아 별·은하수 대비가 떨어져요'));
    if (hasDark) reasons.push('암야 ' + fmtDur(darkMinutes) + ' · 그중 달 없는 시간 ' + fmtDur(moonFreeMin));
    else reasons.push('이 날은 천문 박명이 끝나지 않아 완전한 암야가 없어요');
    if (moon.rise == null && moon.set == null) {
      reasons.push(moon.alwaysUp ? '달이 종일 지평선 위에 있어요' : '달이 하루 종일 지평선 아래예요');
    } else {
      reasons.push('달 뜨는 시각 ' + fmtHM(moon.rise) + ' · 달 지는 시각 ' + fmtHM(moon.set) + ' · 남중 최고 고도 ' + Math.round(moon.maxAlt) + '°');
    }
    reasons.push('은하수 성수기 지수 ' + Math.round(mwSeason * 100) + '% · 별궤적 계절 지수 ' + Math.round(trailSeason * 100) + '%');

    return {
      date: dateStr, lat: lat, lon: lon, focal: focal, aperture: aperture,
      sun: sun, nextSun: nextSun, darkStart: darkStart, darkEnd: darkEnd,
      darkMinutes: darkMinutes, hasDark: hasDark,
      moon: moon, phase: phase, moonFreeMin: moonFreeMin, moonFreeFrac: moonFreeFrac,
      mwSeason: mwSeason, trailSeason: trailSeason,
      astroScore: astroScore, trailScore: trailScore,
      astroGrade: gradeOf(astroScore), trailGrade: gradeOf(trailScore),
      reasons: reasons
    };
  }

  function gradeOf(score) {
    if (score >= 80) return '최적';
    if (score >= 60) return '좋음';
    if (score >= 40) return '보통';
    return '아쉬움';
  }

  /* 500룰 · NPF 표: 장비별 [ {cam, focal, rule500, npf} ] */
  function shutterTable(cams, focal, aperture) {
    var focals = FOCAL_LIST.slice();
    if (focal && focals.indexOf(focal) === -1) { focals.push(focal); focals.sort(function (a, b) { return a - b; }); }
    var rows = [];
    cams.forEach(function (cam) {
      focals.forEach(function (f) {
        rows.push({
          camId: cam.id, camName: cam.model, crop: cam.crop, focal: f,
          rule500: root.PSGear ? root.PSGear.rule500(cam, f) : 500 / (f * cam.crop),
          npf: root.PSGear ? root.PSGear.npf(cam, aperture, f) : 0,
          fov: root.PSGear ? root.PSGear.fovDeg(cam, f) : 0
        });
      });
    });
    return rows;
  }

  function fmtSec(v) {
    if (!v) return '—';
    return (v >= 10 ? v.toFixed(1) : v.toFixed(2)) + '초';
  }

  /* ---------- UI ---------- */

  function $(id) { return document.getElementById(id); }

  function readInputs() {
    var dateStr = ($('astroDate') && $('astroDate').value) || todayKST();
    var cityId = ($('astroCity') && $('astroCity').value) || 'yeosu';
    var city = null;
    for (var i = 0; i < CITIES.length; i++) if (CITIES[i].id === cityId) city = CITIES[i];
    var lat = city && city.lat != null ? city.lat : S.clampNum($('astroLat') ? $('astroLat').value : 34.7604, -90, 90, 34.7604);
    var lon = city && city.lon != null ? city.lon : S.clampNum($('astroLon') ? $('astroLon').value : 127.6622, -180, 180, 127.6622);
    if (city && city.lat != null) {
      if ($('astroLat')) $('astroLat').value = lat;
      if ($('astroLon')) $('astroLon').value = lon;
    }
    var focal = Math.round(S.clampNum($('astroFocal') ? $('astroFocal').value : 24, 5, 1200, 24));
    var aperture = S.clampNum($('astroAperture') ? $('astroAperture').value : 2.8, 0.7, 32, 2.8);
    return { dateStr: dateStr, cityId: cityId, lat: lat, lon: lon, focal: focal, aperture: aperture };
  }

  function render() {
    var box = $('stPanelAstro');
    if (!box) return;
    var inp = readInputs();
    var localOnly = $('astroCoordFields');
    if (localOnly) localOnly.hidden = inp.cityId !== 'custom';

    var p = plan(inp.dateStr, { lat: inp.lat, lon: inp.lon, focal: inp.focal, aperture: inp.aperture });
    state.lastPlan = p;

    var info = $('astroInfo');
    if (info) {
      info.textContent = inp.dateStr + ' · ' + inp.lat.toFixed(4) + '°N, ' + inp.lon.toFixed(4) + '°E · KST(UTC+9) · 초점 ' + inp.focal +
        'mm f/' + inp.aperture + ' · 모든 계산은 이 기기 안에서 오프라인으로 수행';
    }

    var moonBox = $('astroMoon');
    if (moonBox) {
      var ph = p.phase, mn = p.moon;
      moonBox.innerHTML =
        '<h3>달 · 월령</h3>' +
        '<div class="astro-kv"><span>월령</span><b class="mono">' + ph.ageDays.toFixed(1) + '일</b></div>' +
        '<div class="astro-kv"><span>조도</span><b class="mono">' + Math.round(ph.illumPct) + '%</b></div>' +
        '<div class="astro-kv"><span>위상</span><b>' + esc(ph.phaseName) + '</b></div>' +
        '<div class="astro-kv"><span>달 뜨는 시각</span><b class="mono">' + (mn.rise == null ? (mn.alwaysUp ? '종일 위' : '안 뜸') : fmtHM(mn.rise)) + '</b></div>' +
        '<div class="astro-kv"><span>달 지는 시각</span><b class="mono">' + (mn.set == null ? (mn.alwaysUp ? '안 짐' : '종일 아래') : fmtHM(mn.set)) + '</b></div>' +
        '<div class="astro-kv"><span>남중 최고 고도</span><b class="mono">' + Math.round(mn.maxAlt) + '° (' + fmtHM(mn.maxMin) + ')</b></div>' +
        '<div class="astro-bar"><i style="width:' + Math.round(ph.illumPct) + '%"></i></div>';
    }

    var sunBox = $('astroSun');
    if (sunBox) {
      var su = p.sun;
      sunBox.innerHTML =
        '<h3>태양 · 박명 · 암야</h3>' +
        '<div class="astro-kv"><span>일몰</span><b class="mono">' + fmtHM(su.sunset) + '</b></div>' +
        '<div class="astro-kv"><span>시민 박명 끝 (−6°)</span><b class="mono">' + fmtHM(su.civilDusk) + '</b></div>' +
        '<div class="astro-kv"><span>항해 박명 끝 (−12°)</span><b class="mono">' + fmtHM(su.nauticalDusk) + '</b></div>' +
        '<div class="astro-kv"><span>천문 박명 끝 (−18°)</span><b class="mono">' + fmtHM(su.astroDusk) + '</b></div>' +
        '<div class="astro-kv"><span>천문 박명 시작 (아침)</span><b class="mono">' + fmtHM(su.astroDawn) + '</b></div>' +
        '<div class="astro-kv"><span>일출</span><b class="mono">' + fmtHM(su.sunrise) + '</b></div>' +
        '<div class="astro-kv"><span>암야 지속</span><b class="mono">' + (p.hasDark ? fmtDur(p.darkMinutes) : '없음') + '</b></div>' +
        '<div class="astro-kv"><span>달 없는 암야</span><b class="mono">' + (p.hasDark ? fmtDur(p.moonFreeMin) : '—') + '</b></div>';
    }

    var scoreBox = $('astroScore');
    if (scoreBox) {
      scoreBox.innerHTML =
        '<h3>출사 적기 점수</h3>' +
        '<div class="astro-score-row"><span>은하수</span><div class="astro-bar astro-bar-lg"><i style="width:' + p.astroScore + '%"></i></div><b class="mono">' + p.astroScore + '점 · ' + p.astroGrade + '</b></div>' +
        '<div class="astro-score-row"><span>별궤적</span><div class="astro-bar astro-bar-lg"><i class="is-trail" style="width:' + p.trailScore + '%"></i></div><b class="mono">' + p.trailScore + '점 · ' + p.trailGrade + '</b></div>' +
        '<ul class="astro-reasons">' + p.reasons.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ul>';
    }

    var ruleBox = $('astroRules');
    if (ruleBox) {
      var cams = root.PSGear ? root.PSGear.cameras() : [];
      var rows = shutterTable(cams, inp.focal, inp.aperture);
      var html = '<h3>500룰 · NPF 추천 셔터 (f/' + inp.aperture + ', 별 사진)·<span class="astro-th-note">초점거리별 좌: 500룰 / 우: NPF</span></h3>';
      html += '<div class="astro-rule-wrap"><table class="astro-table mono"><thead><tr><th>장비</th>';
      var focals = [];
      rows.forEach(function (r) { if (focals.indexOf(r.focal) === -1) focals.push(r.focal); });
      focals.forEach(function (f) { html += '<th>' + f + 'mm</th>'; });
      html += '</tr></thead><tbody>';
      cams.forEach(function (cam) {
        html += '<tr><td class="astro-cam">' + esc(cam.model) + ' <em>' + cam.crop + '×</em></td>';
        focals.forEach(function (f) {
          var row = null;
          rows.forEach(function (r) { if (r.camId === cam.id && r.focal === f) row = r; });
          html += '<td>' + (row ? '<b>' + fmtSec(row.rule500) + '</b><span>' + fmtSec(row.npf) + '</span>' : '—') + '</td>';
        });
        html += '</tr>';
      });
      html += '</tbody></table></div>';
      html += '<p class="astro-note">500룰 = 500 ÷ (초점거리 × 크롭) · NPF = (35×조리개 + 30×픽셀피치µm) ÷ 초점거리 — 픽셀피치는 센서 면적 ÷ 화소수 에서 계산(5D4 ' +
        (root.PSGear ? root.PSGear.pixelPitch(root.PSGear.byId('cam-5d4')).toFixed(2) : '5.33') + 'µm, 80D ' +
        (root.PSGear ? root.PSGear.pixelPitch(root.PSGear.byId('cam-80d')).toFixed(2) : '3.71') + 'µm). AE-1 같은 필름 카메라는 화소수 정보가 없어 NPF 대신 500룰(필름 스캔 크롭 1.0×)만 표시합니다. 별궤적은 삼각대 고정 후 최댓값 스태킹으로 이어 찍으세요.</p>';
      ruleBox.innerHTML = html;
    }
  }

  function bind() {
    if (state.inited) return;
    state.inited = true;
    var dateEl = $('astroDate');
    if (dateEl) dateEl.value = todayKST();
    var cityEl = $('astroCity');
    if (cityEl) {
      cityEl.innerHTML = CITIES.map(function (c) { return '<option value="' + c.id + '">' + esc(c.name) + '</option>'; }).join('');
      cityEl.value = 'yeosu';
    }
    var apEl = $('astroAperture');
    if (apEl) {
      apEl.innerHTML = [2.8, 4, 5.6, 8].map(function (v) { return '<option value="' + v + '">f/' + v + '</option>'; }).join('');
      apEl.value = '2.8';
    }
    ['astroDate', 'astroCity', 'astroLat', 'astroLon', 'astroFocal', 'astroAperture'].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener('change', render);
    });
    var stackBtn = $('astroStackBtn');
    if (stackBtn) stackBtn.addEventListener('click', function () {
      if (root.PhotoStudio && root.PhotoStudio.openTool) {
        root.PhotoStudio.openTool('stack');
        try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast('장노출 스태킹으로 이동했어요 — 최댓값(별궤적) 모드를 골라 보세요'); } catch (e) {}
      }
    });
    root.addEventListener('ps-gear-changed', function () { if (state.lastPlan) render(); });
    root.addEventListener('ps-tool-shown', function (ev) {
      if (ev && ev.detail && ev.detail.tool === 'astro') render();
    });
    render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  root.PSAstro = {
    CITIES: CITIES,
    todayKST: todayKST,
    sunTimes: sunTimes,
    sunEventMinutes: sunEventMinutes,
    solarParams: solarParams,
    moonPhase: moonPhase,
    moonEquatorial: moonEquatorial,
    moonAltitude: moonAltitude,
    moonEvents: moonEvents,
    plan: plan,
    shutterTable: shutterTable,
    fmtHM: fmtHM,
    render: render,
    state: state
  };
})(window);
