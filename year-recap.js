/* PhotoYearRecap (v14) — ⑮ 촬영일 달력 히트맵(잔디) & 연간 사진 결산 카드
 * - 인스타 @latioght 723장 기록(내장 시드)과 앱에 추가한 내 사진의 촬영일을 합쳐
 *   GitHub 잔디형 연간 촬영 히트맵(연도 전환)을 그린다.
 * - 연간 결산: 총 촬영일 · 최다 촬영 월 · 평균 점수 · 최고점 컷 · 성장폭 · 주로 쓴 장비.
 *   점수는 인스타 스케일(-100~200)로 통일한다 — 내 사진 점수(0~100)는 ×3−100 으로 변환.
 * - "PNG 카드 저장" 은 1080×1350 결산 카드를 캔버스에 직접 그려 내보낸다(APK 는 갤러리, 웹은 다운로드).
 * - 외부 라이브러리 없음 · 이 기기 안에서만 계산. */
(function (root) {
  'use strict';

  var S = root.PSSafe || { escHtml: function (x) { return String(x).replace(/[<>&"]/g, ''); } };
  var esc = S.escHtml;

  var WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
  var MONTHS = ['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월'];
  var LEVEL_COLORS = ['#1D1D1D', '#0E4429', '#006D32', '#26A641', '#39D353'];

  var state = { inited: false, year: null, model: null };

  function $(id) { return document.getElementById(id); }
  function toast(msg) { try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast(msg); } catch (e) {} }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  function daysInMonth(y, m) { return new Date(y, m + 1, 0).getDate(); }

  /* 날짜 문자열 YYYY-MM-DD → Date (로컬 자정). 형식이 어긋나면 null */
  function parseDay(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''));
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  function shortCamera(model) {
    var m = String(model || '').toLowerCase();
    if (/5d\s*mark\s*iv|5d4|eos\s*5d/.test(m)) return '5D4';
    if (/eos\s*80d|^80d$/.test(m)) return '80D';
    if (/ae-?1/.test(m)) return 'AE-1';
    var s = String(model || '').replace(/^(canon|nikon|sony|fujifilm)\s+/i, '').trim();
    return s.slice(0, 14) || '';
  }
  function shortLens(lens) {
    var s = String(lens || '').trim();
    if (!s) return '';
    var m = /(\d+(?:-\d+)?)\s*mm\s*f\s*\/?\s*([\d.]+(?:-[\d.]+)?)/i.exec(s);
    if (m) return m[1] + 'mm f/' + m[2];
    return s.slice(0, 18);
  }

  /* 인스타 시드 + 로컬 사진 → 공통 레코드 [{d, sc, src, name, note, code}] */
  function collectRecords() {
    var out = [];
    var seed = null;
    try { seed = (root.PSInstaAnalysis && root.PSInstaAnalysis.seed) ? root.PSInstaAnalysis.seed() : (root.PSInstaSeed || null); } catch (e) { seed = root.PSInstaSeed || null; }
    if (seed && Array.isArray(seed.photos)) {
      seed.photos.forEach(function (p) {
        if (!p || !p.d) return;
        out.push({ d: String(p.d).slice(0, 10), sc: Number(p.sc), src: 'insta', name: (p.c || '') + (p.s != null ? ' s' + p.s : ''), note: p.cap || '', code: p.c || '' });
      });
    }
    var local = (root.PSApp && root.PSApp.getAllPhotos) ? root.PSApp.getAllPhotos() : [];
    local.forEach(function (p) {
      var d = p.taken || '';
      if (!d && p.takenMs) { var dt = new Date(p.takenMs); d = dt.getFullYear() + '-' + pad2(dt.getMonth() + 1) + '-' + pad2(dt.getDate()); }
      if (!d && p.name) { var m = /^(\d{4}-\d{2}-\d{2})/.exec(p.name); if (m) d = m[1]; }
      if (!d) return;
      var total = (p.scores && p.scores.total != null) ? Number(p.scores.total) : Number(p.total || 0);
      var sc = Math.round((total * 3 - 100) * 10) / 10;   // 0~100 → 인스타 스케일 -100~200
      var ex = p.exif && p.exif.found ? p.exif : (p.raw && p.raw.exif && p.raw.exif.found ? p.raw.exif : null);
      out.push({
        d: d.slice(0, 10), sc: sc, src: 'local', name: p.name, note: '',
        cam: ex ? shortCamera(ex.model) : (p.filmMeta && p.filmMeta.camera ? shortCamera(p.filmMeta.camera) : ''),
        lens: ex ? shortLens(ex.lens) : '', film: (p.filmMeta && p.filmMeta.filmName) || ''
      });
    });
    return { records: out, seed: seed };
  }

  /* 선택 연도의 히트맵·결산 계산 */
  function buildForYear(year, records, seed) {
    var byDay = {}, n = 0, sum = 0, cnt = 0, best = null, localCam = {}, localLens = {}, localN = 0, instaN = 0;
    records.forEach(function (r) {
      if (r.d.slice(0, 4) !== year) return;
      byDay[r.d] = (byDay[r.d] || 0) + 1;
      n++;
      if (!isNaN(r.sc)) { sum += r.sc; cnt++; if (!best || r.sc > best.sc) best = { sc: r.sc, d: r.d, name: r.name, note: r.note, src: r.src }; }
      if (r.src === 'local') {
        localN++;
        if (r.cam) localCam[r.cam] = (localCam[r.cam] || 0) + 1;
        if (r.lens) localLens[r.lens] = (localLens[r.lens] || 0) + 1;
      } else instaN++;
    });
    // 월별 장수
    var monthCounts = new Array(12).fill(0);
    Object.keys(byDay).forEach(function (d) { monthCounts[Number(d.slice(5, 7)) - 1] += byDay[d]; });
    var maxMonth = 0;
    for (var m = 1; m < 12; m++) if (monthCounts[m] > monthCounts[maxMonth]) maxMonth = m;
    // 연도별 평균 → 성장폭 (이 해 평균 − 전 해 평균)
    var yearStats = {};
    records.forEach(function (r) {
      if (isNaN(r.sc)) return;
      var y = r.d.slice(0, 4);
      var s = yearStats[y] || (yearStats[y] = { sum: 0, n: 0 });
      s.sum += r.sc; s.n++;
    });
    var mean = cnt ? Math.round((sum / cnt) * 10) / 10 : null;
    var prevY = String(Number(year) - 1);
    var prev = yearStats[prevY] && yearStats[prevY].n ? yearStats[prevY] : null;
    var growth = (mean != null && prev) ? Math.round((mean - prev.sum / prev.n) * 10) / 10 : null;
    // 주로 쓴 장비: 로컬 EXIF 카메라 우선, 없으면 인스타 시드의 장비 이력
    var camTop = Object.keys(localCam).sort(function (a, b) { return localCam[b] - localCam[a]; })[0] || '';
    var lensTop = Object.keys(localLens).sort(function (a, b) { return localLens[b] - localLens[a]; })[0] || '';
    var gearMilestone = '';
    if (seed && Array.isArray(seed.gear)) {
      var hits = seed.gear.filter(function (g) { return String(g.when || '').indexOf(year) === 0; });
      if (hits.length) gearMilestone = hits[hits.length - 1].what;
      else if (seed.gear.length) {
        var cur = seed.gear[seed.gear.length - 1];
        if (String(cur.when || '').indexOf('현재') === 0) gearMilestone = cur.what;
      }
    }
    var gearText = [];
    if (camTop) gearText.push(camTop + (localCam[camTop] ? ' ' + localCam[camTop] + '장' : ''));
    Object.keys(localCam).forEach(function (c) { if (c !== camTop) gearText.push(c + ' ' + localCam[c] + '장'); });
    if (lensTop) gearText.push(lensTop);
    var profile = (seed && Array.isArray(seed.gear)) ? (function () {
      for (var i = seed.gear.length - 1; i >= 0; i--) if (String(seed.gear[i].when || '').indexOf('현재') === 0) return seed.gear[i].what;
      return '';
    })() : '';
    var gearLine = gearText.join(' · ') || profile || '기록 없음';
    var gearNote = gearMilestone ? ('장비 이력: ' + gearMilestone) : (profile ? ('현재 프로필: ' + profile) : '');

    return {
      year: String(year), total: n, instaN: instaN, localN: localN,
      shootDays: Object.keys(byDay).length, byDay: byDay,
      monthCounts: monthCounts, maxMonth: { m: maxMonth, label: MONTHS[maxMonth], n: monthCounts[maxMonth] },
      mean: mean, best: best, growth: growth,
      gearLine: gearLine, gearNote: gearNote, gearMilestone: gearMilestone
    };
  }

  function heatLevel(count) {
    if (!count) return 0;
    if (count === 1) return 1;
    if (count === 2) return 2;
    if (count <= 4) return 3;
    return 4;
  }

  /* GitHub 잔디형 SVG 격자 (일요일 시작 · 53주) */
  function heatmapSvg(year, byDay) {
    var y = Number(year);
    var jan1 = new Date(y, 0, 1), dec31 = new Date(y, 11, 31);
    var startCol = 0;
    // 1월 1일의 요일을 첫 주의 행으로 맞춘다 (일요일 = 0)
    var firstDow = jan1.getDay();
    var cell = 11, gap = 3, left = 26, top = 18;
    var weeks = Math.ceil((firstDow + 365 + (new Date(y, 1, 29).getMonth() === 1 ? 1 : 0)) / 7); // 53
    var W = left + weeks * (cell + gap) + 4, H = top + 7 * (cell + gap) + 16;
    var h = '<svg class="rc-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(year) + '년 촬영일 히트맵">';
    // 월 라벨 · 요일 라벨
    var monthShown = {};
    for (var d = new Date(y, 0, 1); d <= dec31; d.setDate(d.getDate() + 1)) {
      var idx = Math.floor((d.getDay() + Math.round((d - jan1) / 86400000)) / 7);
      var mo = d.getMonth();
      if (!monthShown[mo]) {
        monthShown[mo] = true;
        var mx = left + idx * (cell + gap);
        h += '<text x="' + mx + '" y="' + (top - 6) + '" font-size="9" fill="#8A8A8A" font-family="Inter, sans-serif">' + MONTHS[mo] + '</text>';
      }
    }
    ['일', '', '화', '', '목', '', '토'].forEach(function (wd, r) {
      if (wd) h += '<text x="2" y="' + (top + r * (cell + gap) + cell - 1) + '" font-size="8.5" fill="#8A8A8A" font-family="Inter, sans-serif">' + wd + '</text>';
    });
    for (var d2 = new Date(y, 0, 1); d2 <= dec31; d2.setDate(d2.getDate() + 1)) {
      var dayIdx = Math.round((d2 - jan1) / 86400000) + firstDow;
      var col = Math.floor(dayIdx / 7), row = dayIdx % 7;
      var iso = y + '-' + pad2(d2.getMonth() + 1) + '-' + pad2(d2.getDate());
      var c = byDay[iso] || 0;
      var lv = heatLevel(c);
      var x = left + col * (cell + gap), yy = top + row * (cell + gap);
      h += '<rect class="rc-cell" data-date="' + iso + '" data-count="' + c + '" x="' + x + '" y="' + yy + '" width="' + cell + '" height="' + cell + '" rx="2" fill="' + LEVEL_COLORS[lv] + '"><title>' + iso + ' (' + WEEKDAYS[d2.getDay()] + ') · ' + c + '장</title></rect>';
    }
    h += '</svg>';
    return { svg: h, W: W, H: H, weeks: weeks, cell: cell, gap: gap, left: left, top: top };
  }

  /* 연도 목록: 인스타 시드 yearly + 로컬 사진 연도 */
  function yearList(records, seed) {
    var set = {};
    if (seed && Array.isArray(seed.yearly)) seed.yearly.forEach(function (v) { if (v && v.y) set[String(v.y)] = 1; });
    records.forEach(function (r) { set[r.d.slice(0, 4)] = 1; });
    return Object.keys(set).filter(function (k) { return /^\d{4}$/.test(k); }).sort();
  }

  /* ---------- 화면 렌더 ---------- */

  function computeAll() {
    var cr = collectRecords();
    var years = yearList(cr.records, cr.seed);
    if (!years.length) years = [String(new Date().getFullYear())];
    if (!state.year || years.indexOf(state.year) === -1) state.year = years[years.length - 1];
    var model = buildForYear(state.year, cr.records, cr.seed);
    state.model = model;
    state.years = years;
    state.records = cr.records;
    return model;
  }

  function renderYears() {
    var box = $('rcYears');
    if (!box) return;
    box.innerHTML = state.years.map(function (y) {
      var on = y === state.year;
      return '<button type="button" class="rc-year' + (on ? ' is-on' : '') + '" data-rc-year="' + esc(y) + '" aria-pressed="' + on + '">' + esc(y) + '년</button>';
    }).join('');
  }

  function renderStats(m) {
    var box = $('rcStats');
    if (!box) return;
    var best = m.best;
    var bestTxt = best ? (best.sc.toFixed(1) + '점 · ' + best.d + ' · ' + String(best.name || '').slice(0, 18)) : '—';
    var growthTxt = m.growth == null ? '비교할 전년 없음' : ((m.growth > 0 ? '+' : '') + m.growth.toFixed(1) + '점');
    var growthCls = m.growth == null ? '' : (m.growth >= 0 ? 'rc-up' : 'rc-down');
    var cards = [
      { k: '총 촬영일', v: m.shootDays + '일', sub: m.total + '장 (인스타 ' + m.instaN + ' · 내 사진 ' + m.localN + ')' },
      { k: '최다 촬영 월', v: m.maxMonth.label, sub: m.maxMonth.n + '장' },
      { k: '평균 점수', v: m.mean == null ? '—' : m.mean.toFixed(1) + '점', sub: '인스타 스케일 -100~200' },
      { k: '최고점 컷', v: best ? best.sc.toFixed(1) + '점' : '—', sub: best ? best.d + ' · ' + String(best.name || '').slice(0, 20) : '' },
      { k: '성장폭', v: growthTxt, sub: m.growth == null ? '' : (Number(m.year) - 1) + '년 대비', cls: growthCls },
      { k: '주로 쓴 장비', v: m.gearLine, sub: m.gearNote || '' }
    ];
    box.innerHTML = cards.map(function (c) {
      return '<div class="rc-stat' + (c.cls ? ' ' + c.cls : '') + '"><em>' + esc(c.k) + '</em><b class="' + (c.k === '주로 쓴 장비' ? 'rc-gear' : 'mono') + '">' + esc(c.v) + '</b><span class="mono">' + esc(c.sub) + '</span></div>';
    }).join('');
  }

  function render() {
    if (!state.inited) return;
    var m = computeAll();
    renderYears();
    renderStats(m);
    var hm = heatmapSvg(m.year, m.byDay);
    var box = $('rcHeat');
    if (box) box.innerHTML = hm.svg;
    var info = $('rcInfo');
    if (info) {
      info.textContent = m.year + '년 · 촬영일 ' + m.shootDays + '일 · ' + m.total + '장 · 최다 촬영 월 ' + m.maxMonth.label + ' (' + m.maxMonth.n + '장) · 평균 ' + (m.mean == null ? '—' : m.mean.toFixed(1)) + '점 · 최고 ' + (m.best ? m.best.sc.toFixed(1) + '점 (' + m.best.d + ')' : '—') + (m.growth == null ? '' : ' · 성장폭 ' + (m.growth > 0 ? '+' : '') + m.growth.toFixed(1) + '점');
    }
    state.heat = hm;
  }

  /* ---------- 결산 카드 PNG (1080×1350) ---------- */

  function buildCardCanvas(year) {
    var m = (state.model && state.model.year === String(year)) ? state.model : buildForYear(String(year), state.records || collectRecords().records, (collectRecords().seed));
    var W = 1080, H = 1350;
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var ctx = cv.getContext('2d');
    // 배경
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#141414'); g.addColorStop(1, '#0B0D10');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#2A2A2A'; ctx.lineWidth = 2; ctx.strokeRect(24, 24, W - 48, H - 48);
    // 제목
    ctx.fillStyle = '#FFFFFF'; ctx.font = '800 64px Inter, "Noto Sans KR", sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(m.year + '년 사진 결산', 64, 128);
    ctx.fillStyle = '#378EF0'; ctx.font = '600 24px Inter, sans-serif';
    ctx.fillText('@latioght · Photoselector v14', 64, 172);
    ctx.fillStyle = '#9A9A9A'; ctx.font = '500 22px Inter, "Noto Sans KR", sans-serif';
    ctx.fillText('총 ' + m.total + '장 · 촬영일 ' + m.shootDays + '일 · 평균 ' + (m.mean == null ? '—' : m.mean.toFixed(1)) + '점', 64, 210);

    // 히트맵 (53주 × 7일)
    var mx = 64, my = 262, cw = 14, cg = 4;
    var jan1 = new Date(Number(m.year), 0, 1), dec31 = new Date(Number(m.year), 11, 31);
    var firstDow = jan1.getDay();
    for (var d = new Date(jan1); d <= dec31; d.setDate(d.getDate() + 1)) {
      var dayIdx = Math.round((d - jan1) / 86400000) + firstDow;
      var col = Math.floor(dayIdx / 7), row = dayIdx % 7;
      var iso = Number(m.year) + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
      var lv = heatLevel(m.byDay[iso] || 0);
      ctx.fillStyle = LEVEL_COLORS[lv];
      ctx.fillRect(mx + col * (cw + cg), my + row * (cw + cg), cw, cw);
    }
    ctx.fillStyle = '#8A8A8A'; ctx.font = '500 20px Inter, sans-serif';
    ctx.fillText('일', 40, my + 15); ctx.fillText('수', 40, my + 3 * (cw + cg) + 15); ctx.fillText('토', 40, my + 6 * (cw + cg) + 15);
    ctx.fillText('1월', mx, my - 10); ctx.fillText('4월', mx + 13 * (cw + cg), my - 10); ctx.fillText('7월', mx + 26 * (cw + cg), my - 10); ctx.fillText('10월', mx + 39 * (cw + cg), my - 10);

    // 통계 카드 6개 (2열 × 3행)
    var stats = [
      ['총 촬영일', m.shootDays + '일', m.total + '장 (인스타 ' + m.instaN + ' · 내 사진 ' + m.localN + ')'],
      ['최다 촬영 월', m.maxMonth.label, m.maxMonth.n + '장'],
      ['평균 점수', m.mean == null ? '—' : m.mean.toFixed(1) + '점', '인스타 스케일 -100~200'],
      ['최고점 컷', m.best ? m.best.sc.toFixed(1) + '점' : '—', m.best ? (m.best.d + ' · ' + String(m.best.name || '')) : ''],
      ['성장폭', m.growth == null ? '—' : ((m.growth > 0 ? '+' : '') + m.growth.toFixed(1) + '점'), m.growth == null ? '비교할 전년 없음' : (Number(m.year) - 1) + '년 대비'],
      ['주로 쓴 장비', m.gearLine, m.gearNote || '']
    ];
    var sx = 64, sy = 540, sw = 466, sh = 188, sgap = 20;
    stats.forEach(function (st, i) {
      var cx = sx + (i % 2) * (sw + sgap), cy = sy + Math.floor(i / 2) * (sh + sgap);
      ctx.fillStyle = '#1D1D1D'; ctx.fillRect(cx, cy, sw, sh);
      ctx.strokeStyle = '#323232'; ctx.lineWidth = 1.5; ctx.strokeRect(cx + 0.5, cy + 0.5, sw - 1, sh - 1);
      ctx.fillStyle = '#9A9A9A'; ctx.font = '600 22px Inter, "Noto Sans KR", sans-serif'; ctx.textAlign = 'left';
      ctx.fillText(st[0], cx + 22, cy + 42);
      ctx.fillStyle = (i === 4 && m.growth != null) ? (m.growth >= 0 ? '#39D353' : '#FF7B72') : '#FFFFFF';
      ctx.font = (i === 5 ? '700 26px Inter, "Noto Sans KR", sans-serif' : '800 44px Inter, "Noto Sans KR", sans-serif');
      var vTxt = String(st[1]);
      if (i === 5 && vTxt.length > 20) vTxt = vTxt.slice(0, 19) + '…';
      ctx.fillText(vTxt, cx + 22, cy + 108);
      ctx.fillStyle = '#8A8A8A'; ctx.font = '500 19px Inter, "Noto Sans KR", sans-serif';
      var sub = String(st[2] || '');
      if (sub.length > 32) sub = sub.slice(0, 31) + '…';
      ctx.fillText(sub, cx + 22, cy + 152);
    });
    ctx.fillStyle = '#767676'; ctx.font = '500 20px Inter, "Noto Sans KR", sans-serif'; ctx.textAlign = 'right';
    ctx.fillText('© latioght · 기기 안에서 계산한 연간 요약', W - 64, H - 48);
    return cv;
  }

  function canvasToBlob(canvas, type) { return new Promise(function (resolve) { canvas.toBlob(function (b) { resolve(b); }, type, 0.92); }); }
  function blobToDataUrl(blob) {
    return new Promise(function (resolve) {
      var r = new FileReader(); r.onload = function () { resolve(String(r.result || '')); }; r.onerror = function () { resolve(''); }; r.readAsDataURL(blob);
    });
  }
  function psAndroid() { try { return (typeof root.PSAndroid !== 'undefined' && root.PSAndroid) ? root.PSAndroid : null; } catch (e) { return null; } }

  function exportCard() {
    var m = state.model || computeAll();
    var cv = buildCardCanvas(m.year);
    var name = '포토셀렉터_' + m.year + '_사진결산카드.png';
    return canvasToBlob(cv, 'image/png').then(function (blob) {
      if (!blob) { toast('결산 카드를 만들지 못했어요'); return null; }
      var A = psAndroid();
      if (A && typeof A.saveToGalleryAlbum === 'function') {
        return blobToDataUrl(blob).then(function (url) {
          var ret = A.saveToGalleryAlbum('Recap', name, url);
          var ok = (Number(ret) === 1 || ret === true);
          toast(ok ? '결산 카드를 갤러리에 저장했어요' : '갤러리 저장에 실패했어요');
          var info = $('rcInfo2'); if (info) info.textContent = ok ? ('Pictures/포토셀렉터/Recap/ 에 저장: ' + name) : '저장 실패';
          return { ok: ok, name: name, size: blob.size, mode: 'mediastore' };
        });
      }
      root.PSApp.downloadBlob(name, blob);
      var i2 = $('rcInfo2'); if (i2) i2.textContent = name + ' (' + Math.round(blob.size / 1024) + 'KB) 저장 완료';
      state.lastExport = { name: name, size: blob.size, mode: 'download', w: cv.width, h: cv.height };
      toast('연간 사진 결산 카드 PNG 를 저장했어요');
      return state.lastExport;
    });
  }

  function bind() {
    if (state.inited) return;
    state.inited = true;
    var years = $('rcYears');
    if (years) years.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-rc-year]') : null;
      if (!b) return;
      state.year = b.getAttribute('data-rc-year');
      render();
    });
    var save = $('rcSavePng');
    if (save) save.addEventListener('click', function () { exportCard(); });
    var rf = $('rcRefresh');
    if (rf) rf.addEventListener('click', function () { render(); toast('연간 결산을 새로 계산했어요'); });
    root.addEventListener('ps-tool-shown', function (ev) {
      if (ev && ev.detail && ev.detail.tool === 'recap') render();
    });
    root.addEventListener('ps-restored', function () { if (state.inited) render(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  root.PSYearRecap = {
    LEVEL_COLORS: LEVEL_COLORS,
    collectRecords: collectRecords, buildForYear: buildForYear, heatmapSvg: heatmapSvg,
    heatLevel: heatLevel, buildCardCanvas: buildCardCanvas, exportCard: exportCard,
    render: render, state: state
  };
})(typeof window !== 'undefined' ? window : globalThis);
