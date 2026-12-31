/* PhotoGearStats (v13) — ⑥ 렌즈·초점거리·장비 사용 통계 (Gear Analytics)
 * - 분석된 사진의 EXIF(+ 필름 메타 filmMeta)에서 카메라 · 렌즈 · 초점거리 · 조리개 · 셔터 · ISO 를 모아 분포를 낸다.
 * - 카메라/렌즈 이름은 짧게 정규화한다: "Canon EOS 5D Mark IV" → "5D4", "EF70-200mm f/2.8L IS II USM" → "70-200mm f/2.8L".
 * - 장비별 평균 점수(0~100)를 함께 계산하고 Lightroom 톤(#1D1D1D · Adobe Blue #378EF0) SVG 가로 막대 차트로 그린다.
 * - 외부 라이브러리 없음 · 이 기기 안에서만 계산. */
(function (root) {
  'use strict';

  var S = root.PSSafe;
  var esc = S.escHtml;

  var FOCAL_BUCKETS = [
    { label: '≤ 24mm', lo: 0, hi: 24 },
    { label: '25–35mm', lo: 24.001, hi: 35 },
    { label: '36–50mm', lo: 35.001, hi: 50 },
    { label: '51–70mm', lo: 50.001, hi: 70 },
    { label: '71–100mm', lo: 70.001, hi: 100 },
    { label: '101–200mm', lo: 100.001, hi: 200 },
    { label: '201mm+', lo: 200.001, hi: 100000 }
  ];
  var APERTURE_BUCKETS = [
    { label: '≤ f/2.0', lo: 0, hi: 2.0001 },
    { label: 'f/2.0–2.8', lo: 2.0001, hi: 2.8 },
    { label: 'f/2.8–4', lo: 2.8001, hi: 4 },
    { label: 'f/4–5.6', lo: 4.0001, hi: 5.6 },
    { label: 'f/5.6–8', lo: 5.6001, hi: 8 },
    { label: 'f/8–11', lo: 8.0001, hi: 11 },
    { label: 'f/11+', lo: 11.0001, hi: 999 }
  ];
  var SHUTTER_BUCKETS = [
    { label: '1s 이상 (장노출)', lo: 1, hi: 1e9 },
    { label: '1/2–1s', lo: 0.5, hi: 0.9999 },
    { label: '1/4–1/30s', lo: 1 / 30, hi: 0.4999 },
    { label: '1/60–1/125s', lo: 1 / 125, hi: 1 / 30 - 0.00001 },
    { label: '1/250–1/500s', lo: 1 / 500, hi: 1 / 125 - 0.00001 },
    { label: '1/1000s 이상', lo: 0, hi: 1 / 500 - 0.00001 }
  ];
  var ISO_BUCKETS = [
    { label: '≤ ISO 100', lo: 0, hi: 100 },
    { label: 'ISO 101–200', lo: 101, hi: 200 },
    { label: 'ISO 201–400', lo: 201, hi: 400 },
    { label: 'ISO 401–800', lo: 401, hi: 800 },
    { label: 'ISO 801–1600', lo: 801, hi: 1600 },
    { label: 'ISO 1601–3200', lo: 1601, hi: 3200 },
    { label: 'ISO 3201+', lo: 3201, hi: 1e9 }
  ];

  var state = { inited: false, data: null };

  function $(id) { return document.getElementById(id); }
  /* v18: 장비별 평균 점수도 -100~200 표시 체계(PSScoreScale)로 변환해 표시 */
  function SD(v) { var sc = root.PSScoreScale; return sc ? sc.toDisplay(v) : Math.round((Number(v) || 0) * 3 - 100); }
  function toast(msg) { try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast(msg); } catch (e) {} }

  /* 사진에서 EXIF 객체를 꺼낸다 (없으면 null) */
  function exifOf(p) {
    if (!p) return null;
    if (p.exif && p.exif.found) return p.exif;
    if (p.raw && p.raw.exif && p.raw.exif.found) return p.raw.exif;
    return null;
  }

  /* 카메라 모델명 → 짧은 별칭 (5D4 · 80D · AE-1) */
  function shortCamera(model, make) {
    var m = String(model || '').toLowerCase();
    if (/5d\s*mark\s*iv|5d4|eos\s*5d/.test(m)) return '5D4';
    if (/eos\s*80d|^80d$/.test(m)) return '80D';
    if (/ae-?1/.test(m)) return 'AE-1';
    var s = String(model || '').replace(/^(canon|nikon|sony|fujifilm)\s+/i, '').trim();
    return s.slice(0, 18) || String(make || '').trim() || '기타';
  }

  /* 렌즈 문자열 → 짧은 이름 (70-200mm f/2.8L · 50mm f/1.8 · 55-250mm f/4-5.6) */
  function shortLens(lens) {
    var s = String(lens || '').trim();
    if (!s) return '';
    // "EF70-200mm f/2.8L IS II USM" → 70-200mm f/2.8L · "EF-S55-250mm f/4-5.6 IS STM" → 55-250mm f/4-5.6 · "EF50mm f/1.8 STM" → 50mm f/1.8
    var m = /(\d+(?:-\d+)?)\s*mm\s*f\s*\/?\s*([\d.]+(?:-[\d.]+)?)\s*(l\b|is\b)?/i.exec(s);
    if (m) return m[1] + 'mm f/' + m[2] + (m[3] && /^l$/i.test(m[3]) ? 'L' : '');
    return s.replace(/^(EF-S|EF|RF|FE|AF-S|AF|Nikkor|NIKKOR)\s*/i, '').slice(0, 26);
  }

  function cameraOf(p) {
    var fm = p.filmMeta;
    if (fm && fm.camera) return shortCamera(fm.camera, '');
    var ex = exifOf(p);
    if (ex && (ex.model || ex.make)) return shortCamera(ex.model, ex.make);
    return '';
  }
  function lensOf(p) {
    var ex = exifOf(p);
    if (ex && ex.lens) return shortLens(ex.lens);
    var fm = p.filmMeta;
    if (fm && fm.filmName) return '필름 · ' + String(fm.filmName).replace(/^Kodak\s+/i, '');
    return '';
  }
  /* 실제 초점거리(없으면 35mm 환산) */
  function focalOf(p) {
    var ex = exifOf(p);
    if (!ex) return 0;
    var f = Number(ex.focalLength) || 0;
    if (!f) f = Number(ex.focalLength35) || 0;
    return f > 0 ? f : 0;
  }

  function bucketCount(buckets, value, valueFn) {
    var out = buckets.map(function (b) { return { label: b.label, count: 0 }; });
    if (!value) return out;
    for (var i = 0; i < buckets.length; i++) {
      if (value >= buckets[i].lo && value <= buckets[i].hi) { out[i].count++; break; }
    }
    return out;
  }

  function topList(map, scoreMap, limit) {
    var arr = [];
    map.forEach(function (count, name) {
      var sc = scoreMap ? scoreMap.get(name) : null;
      arr.push({ name: name, count: count, avg: sc ? Math.round(sc.sum / sc.count * 10) / 10 : null });
    });
    arr.sort(function (a, b) { return b.count - a.count || (b.avg || 0) - (a.avg || 0); });
    if (limit) arr = arr.slice(0, limit);
    return arr;
  }

  /* 사진 목록에서 통계를 모은다. photos = PSApp.getAllPhotos() 결과 */
  function collect(photos) {
    photos = Array.isArray(photos) ? photos : [];
    var cam = new Map(), lens = new Map(), camScore = new Map();
    var focalVals = [], apVals = [], shVals = [], isoVals = [];
    var withExif = 0, withGear = 0;
    photos.forEach(function (p) {
      var ex = exifOf(p);
      var fm = p.filmMeta && typeof p.filmMeta === 'object' ? p.filmMeta : null;
      if (ex) withExif++;
      var c = cameraOf(p), l = lensOf(p);
      var total = SD((p.scores && p.scores.total != null) ? p.scores.total : (p.total != null ? p.total : 50));
      if (c) {
        withGear++;
        cam.set(c, (cam.get(c) || 0) + 1);
        var cs = camScore.get(c) || { sum: 0, count: 0 };
        cs.sum += total; cs.count++; camScore.set(c, cs);
      }
      if (l) lens.set(l, (lens.get(l) || 0) + 1);
      var f = focalOf(p); if (f) focalVals.push(f);
      if (ex) {
        if (ex.fNumber > 0) apVals.push(Number(ex.fNumber));
        if (ex.exposureTime > 0) shVals.push(Number(ex.exposureTime));
        if (ex.iso > 0) isoVals.push(Number(ex.iso));
      } else if (fm && fm.iso) isoVals.push(Number(fm.iso));
    });
    function fillBuckets(buckets, vals) {
      var out = buckets.map(function (b) { return { label: b.label, count: 0 }; });
      vals.forEach(function (v) {
        for (var i = 0; i < buckets.length; i++) {
          if (v >= buckets[i].lo && v <= buckets[i].hi) { out[i].count++; break; }
        }
      });
      return out;
    }
    var cameras = topList(cam, camScore);
    var lenses = topList(lens, null, 8);
    var focusArr = focalVals.slice().sort(function (a, b) { return a - b; });
    var medFocal = focusArr.length ? focusArr[Math.floor(focusArr.length / 2)] : 0;
    return {
      totalPhotos: photos.length, withExif: withExif, withGear: withGear,
      cameras: cameras, lenses: lenses,
      scoresByCamera: cameras.filter(function (c) { return c.avg != null; }).map(function (c) { return { label: c.name, value: c.avg, count: c.count }; }),
      focal: fillBuckets(FOCAL_BUCKETS, focalVals),
      aperture: fillBuckets(APERTURE_BUCKETS, apVals),
      shutter: fillBuckets(SHUTTER_BUCKETS, shVals),
      iso: fillBuckets(ISO_BUCKETS, isoVals),
      medianFocal: medFocal,
      focalCount: focalVals.length,
      exifShots: apVals.length
    };
  }

  /* ---------- SVG 막대 차트 (Lightroom 톤) ---------- */

  function barSvg(items, opts) {
    opts = opts || {};
    var W = 320, rowH = opts.rowH || 26, padT = 6, padB = 4;
    var n = Math.max(1, items.length);
    var H = padT + padB + n * rowH;
    // 항목은 {label, value} 또는 {label, count} 둘 다 받는다 (구간 분포는 count 사용)
    function valOf(it) { var v = (it.value != null) ? it.value : it.count; return Number(v) || 0; }
    var max = 0, minV = opts.minVal || 0;
    items.forEach(function (it) { var v = valOf(it); if (v > max) max = v; });
    if (opts.maxScale) max = Math.max(max, opts.maxScale);
    if (!max) max = 1;
    var labelW = opts.labelW || 104;
    var bx = labelW + 6, bw = W - bx - (opts.reserveW || 46);
    var h = '<svg class="gs-svg" viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="' + esc(opts.aria || '통계 차트') + '">';
    items.forEach(function (it, i) {
      var v = valOf(it);
      var y = padT + i * rowH;
      var w = Math.max(2, Math.round(Math.min(1, Math.max(0, (v - minV) / (max - minV))) * bw * 10) / 10);
      var col = '#378EF0';
      if (opts.scoreColors) col = v >= 170 ? '#378EF0' : (v >= 125 ? '#31A8FF' : (v >= 50 ? '#8A8A8A' : '#6E6E6E'));   // -100~200 기준 (170 S · 125 A · 50 B)
      else if (it.highlight) col = '#31A8FF';
      h += '<text x="0" y="' + (y + rowH / 2 + 4) + '" font-size="10.5" fill="#C8C8C8" font-family="Inter, sans-serif">' + esc(String(it.label).slice(0, 18)) + '</text>';
      h += '<rect x="' + bx + '" y="' + (y + 5) + '" width="' + bw + '" height="' + (rowH - 12) + '" rx="2" fill="#232323"/>';
      if (v > 0) h += '<rect class="gs-bar" x="' + bx + '" y="' + (y + 5) + '" width="' + w + '" height="' + (rowH - 12) + '" rx="2" fill="' + col + '"/>';
      var item = { label: it.label, value: v, count: v, avg: it.avg };
      var valTxt = opts.fmt ? opts.fmt(item) : String(v);
      h += '<text x="' + (W - 2) + '" y="' + (y + rowH / 2 + 4) + '" text-anchor="end" font-size="10" fill="#9A9A9A" font-family="Inter, monospace">' + esc(valTxt) + '</text>';
    });
    h += '</svg>';
    return h;
  }

  function toItems(list) {
    return list.map(function (x) { return { label: x.name, value: x.count, avg: x.avg }; });
  }

  function render() {
    if (!state.inited) return;
    var photos = (root.PSApp && root.PSApp.getAllPhotos) ? root.PSApp.getAllPhotos() : [];
    var d = collect(photos);
    state.data = d;
    var sumEl = $('gsSummary');
    if (sumEl) {
      var topCam = d.cameras[0], topLens = d.lenses[0];
      sumEl.innerHTML =
        '<span class="gs-pill"><em>분석 사진</em><b class="mono">' + d.totalPhotos + '장</b></span>' +
        '<span class="gs-pill"><em>EXIF 있는 사진</em><b class="mono">' + d.withExif + '장</b></span>' +
        '<span class="gs-pill"><em>장비 식별</em><b class="mono">' + d.withGear + '장</b></span>' +
        '<span class="gs-pill"><em>최다 카메라</em><b>' + esc(topCam ? topCam.name + ' (' + topCam.count + ')' : '—') + '</b></span>' +
        '<span class="gs-pill"><em>최다 렌즈</em><b>' + esc(topLens ? topLens.name + ' (' + topLens.count + ')' : '—') + '</b></span>' +
        '<span class="gs-pill"><em>중앙 초점거리</em><b class="mono">' + (d.medianFocal ? Math.round(d.medianFocal) + 'mm' : '—') + '</b></span>';
    }
    var camBox = $('gsCameras');
    if (camBox) camBox.innerHTML = d.cameras.length ? barSvg(toItems(d.cameras), { aria: '카메라별 사용량', labelW: 78, reserveW: 86, fmt: function (it) { return it.value + '장' + (it.avg != null ? ' · ' + it.avg + '점' : ''); } }) : '<p class="gs-empty">아직 카메라 정보가 있는 사진이 없어요.</p>';
    var lensBox = $('gsLenses');
    if (lensBox) lensBox.innerHTML = d.lenses.length ? barSvg(toItems(d.lenses), { aria: '렌즈별 사용량', labelW: 122, fmt: function (it) { return it.value + '장'; } }) : '<p class="gs-empty">아직 렌즈 정보가 있는 사진이 없어요.</p>';
    var scBox = $('gsScores');
    if (scBox) scBox.innerHTML = d.scoresByCamera.length ? barSvg(d.scoresByCamera, { aria: '장비별 평균 점수', labelW: 78, maxScale: 200, minVal: -100, scoreColors: true, fmt: function (it) { return it.value.toFixed(1) + '점'; } }) : '<p class="gs-empty">장비별 점수가 없어요.</p>';
    var fBox = $('gsFocal');
    if (fBox) fBox.innerHTML = d.focalCount ? barSvg(d.focal, { aria: '초점거리 구간 분포', labelW: 84, rowH: 22, fmt: function (it) { return it.value + '장'; } }) : '<p class="gs-empty">초점거리 정보가 없어요.</p>';
    var aBox = $('gsAperture');
    if (aBox) aBox.innerHTML = d.exifShots ? barSvg(d.aperture, { aria: '조리개 분포', labelW: 78, rowH: 22, fmt: function (it) { return it.value + '장'; } }) : '<p class="gs-empty">조리개 정보가 없어요.</p>';
    var shBox = $('gsShutter');
    if (shBox) shBox.innerHTML = d.exifShots ? barSvg(d.shutter, { aria: '셔터 분포', labelW: 108, rowH: 22, fmt: function (it) { return it.value + '장'; } }) : '<p class="gs-empty">셔터 정보가 없어요.</p>';
    var iBox = $('gsIso');
    if (iBox) iBox.innerHTML = d.iso.some(function (x) { return x.count > 0; }) ? barSvg(d.iso, { aria: 'ISO 분포', labelW: 94, rowH: 22, fmt: function (it) { return it.value + '장'; } }) : '<p class="gs-empty">ISO 정보가 없어요.</p>';
    var info = $('gsInfo');
    if (info) info.textContent = '집계 기준: EXIF 카메라/렌즈/조리개/셔터/ISO · 필름 스캔본은 필름 메타의 카메라·필름명 · 총 ' + d.totalPhotos + '장 중 장비 식별 ' + d.withGear + '장';
  }

  function bind() {
    if (state.inited) return;
    state.inited = true;
    var btn = $('gsRefresh');
    if (btn) btn.addEventListener('click', function () { render(); toast('장비 사용 통계를 새로고침했어요'); });
    root.addEventListener('ps-tool-shown', function (ev) {
      if (ev && ev.detail && ev.detail.tool === 'gearstats') render();
    });
    root.addEventListener('ps-restored', function () { if (state.data) render(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  root.PSGearStats = {
    collect: collect,
    render: render,
    shortCamera: shortCamera,
    shortLens: shortLens,
    focalOf: focalOf,
    barSvg: barSvg,
    BUCKETS: { focal: FOCAL_BUCKETS, aperture: APERTURE_BUCKETS, shutter: SHUTTER_BUCKETS, iso: ISO_BUCKETS },
    state: state
  };
})(window);
