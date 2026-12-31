/* PhotoInsightsBackup (v15) — ㉔ 습관·슬럼프 대시보드 · ㉕ 통합 검색/스마트 컬렉션 · ㉖ 백업 매니페스트
 * - ㉔ 월별 촬영 빈도 · 점수 이동평균(3개월) · 최근 4주 추세 · 장비 편중도를 계산하고
 *      슬럼프(점수 하락 / 빈도 급감 / 2주 이상 공백)를 규칙으로 감지해 요약한다.
 * - ㉕ 태그·키워드·장비·장소·점수·날짜를 한 번에 검색하고, 검색 조건을 스마트 컬렉션으로 저장/재실행한다.
 * - ㉖ 전체 사진의 파일명·날짜·점수·크기·SHA-256 체크섬 매니페스트를 CSV / JSON 으로 내보낸다.
 * - 외부 라이브러리 없음 · 이 기기 안에서만 계산. */
(function (root) {
  'use strict';

  var S = root.PSSafe || { escHtml: function (x) { return String(x).replace(/[<>&"]/g, ''); } };
  var esc = S.escHtml;
  var LS_SMART = 'ps:smart-collections:v15';

  var state = {
    inited: false, habits: null, results: [], query: { q: '', type: 'all', minScore: 0, from: '', to: '' },
    smart: [], manifest: null, manifestCsv: '', manifestJson: '', busy: false
  };

  function $(id) { return document.getElementById(id); }
  function toast(msg) { try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast(msg); } catch (e) {} }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  function photos() { return (root.PSApp && root.PSApp.getAllPhotos) ? root.PSApp.getAllPhotos() : []; }
  function photoById(id) { var ps = photos(); for (var i = 0; i < ps.length; i++) if (ps[i].id === id) return ps[i]; return null; }

  /* 사진의 촬영 시각(ms)과 날짜 문자열 */
  function takenMsOf(p) {
    if (p && p.takenMs) return Number(p.takenMs);
    var ex = p && ((p.exif && p.exif.found) ? p.exif : (p.raw && p.raw.exif && p.raw.exif.found ? p.raw.exif : null));
    if (ex && ex.dateTimeOriginal) {
      var m = /^(\d{4})[:\-](\d{2})[:\-](\d{2})[ T](\d{2}):(\d{2})/.exec(String(ex.dateTimeOriginal));
      if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])).getTime();
    }
    if (p && p.taken) {
      var m2 = /^(\d{4})-(\d{2})-(\d{2})/.exec(p.taken);
      if (m2) return new Date(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3])).getTime();
    }
    return 0;
  }
  function dayOf(ms) { var d = new Date(ms); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function monthOf(ms) { var d = new Date(ms); return d.getFullYear() + '-' + pad2(d.getMonth() + 1); }

  /* 장비 이름 축약 */
  function camOf(p) {
    var ex = (p && p.exif && p.exif.found) ? p.exif : (p && p.raw && p.raw.exif && p.raw.exif.found ? p.raw.exif : null);
    var model = ex && ex.model ? String(ex.model) : '';
    if (!model && p && p.filmMeta && p.filmMeta.camera) model = String(p.filmMeta.camera);
    var m = model.toLowerCase();
    if (/5d\s*mark\s*iv|5d4|eos\s*5d/.test(m)) return '5D4';
    if (/eos\s*80d|^80d$/.test(m)) return '80D';
    if (/ae-?1/.test(m)) return 'AE-1';
    return model.replace(/^(canon|nikon|sony|fujifilm)\s+/i, '').trim().slice(0, 14) || '미기록';
  }
  function lensOf(p) {
    var ex = (p && p.exif && p.exif.found) ? p.exif : (p && p.raw && p.raw.exif && p.raw.exif.found ? p.raw.exif : null);
    var l = ex && ex.lens ? String(ex.lens) : '';
    if (!l) return '';
    var m = /(\d+(?:-\d+)?)\s*mm/i.exec(l);
    return m ? m[1] + 'mm' : l.slice(0, 16);
  }
  function SDv(v) { var sc = root.PSScoreScale; return sc ? sc.toDisplay(v) : Math.round((Number(v) || 0) * 3 - 100); }
  /* v18: 습관·검색 점수도 -100~200 표시 체계 */
  function scoreOf(p) {
    var sc = (p && p.scores) || {};
    var v = sc.total != null ? SDv(sc.total) : (p.total != null ? SDv(p.total) : -100);
    return isFinite(v) ? v : -100;
  }

  /* ================================================================== */
  /* ㉔ 습관 · 슬럼프 계산 (순수 함수)                                      */
  /* ================================================================== */

  /* 입력: 사진 배열, 기준 시각 nowMs. 반환: 모델 {total, months:[{m,count,avg,ma}], weeks:[..4], monthAvg,...} */
  function computeHabits(all, nowMs) {
    nowMs = Number(nowMs) || Date.now();
    var DAY = 86400000;
    var dated = (all || []).map(function (p) { return { p: p, ms: takenMsOf(p), score: scoreOf(p), cam: camOf(p) }; }).filter(function (x) { return x.ms > 0; });
    var total = dated.length;
    // 월별 집계 (최근 12개월)
    var nowD = new Date(nowMs);
    var months = [];
    for (var i = 11; i >= 0; i--) {
      var d = new Date(nowD.getFullYear(), nowD.getMonth() - i, 1);
      months.push({ m: d.getFullYear() + '-' + pad2(d.getMonth() + 1), count: 0, sum: 0, avg: null, ma: null });
    }
    var mIdx = {};
    months.forEach(function (mo, k) { mIdx[mo.m] = k; });
    // 4주(7일) 구간: 최근 4주 + 직전 4주
    var weeksRecent = [], weeksPrev = [];
    for (var wi = 0; wi < 4; wi++) { weeksRecent.push({ start: nowMs - (wi + 1) * 7 * DAY, end: nowMs - wi * 7 * DAY, count: 0, sum: 0, avg: null }); }
    for (var wj = 4; wj < 8; wj++) { weeksPrev.push({ start: nowMs - (wj + 1) * 7 * DAY, end: nowMs - wj * 7 * DAY, count: 0, sum: 0, avg: null }); }
    var lastShotMs = 0;
    var cams = {};
    dated.forEach(function (x) {
      var mk = monthOf(x.ms);
      if (mIdx[mk] != null) { months[mIdx[mk]].count++; months[mIdx[mk]].sum += x.score; }
      for (var a = 0; a < 4; a++) if (x.ms > weeksRecent[a].start && x.ms <= weeksRecent[a].end) { weeksRecent[a].count++; weeksRecent[a].sum += x.score; }
      for (var b = 0; b < 4; b++) if (x.ms > weeksPrev[b].start && x.ms <= weeksPrev[b].end) { weeksPrev[b].count++; weeksPrev[b].sum += x.score; }
      if (x.ms > lastShotMs) lastShotMs = x.ms;
      cams[x.cam] = (cams[x.cam] || 0) + 1;
    });
    months.forEach(function (mo) { if (mo.count) mo.avg = Math.round(mo.sum / mo.count * 10) / 10; });
    // 3개월 이동평균 (평균이 있는 달만)
    months.forEach(function (mo, k) {
      var s = 0, n = 0;
      for (var j = Math.max(0, k - 2); j <= k; j++) if (months[j].avg != null) { s += months[j].avg; n++; }
      if (n) mo.ma = Math.round(s / n * 10) / 10;
    });
    weeksRecent.forEach(function (wk) { if (wk.count) wk.avg = Math.round(wk.sum / wk.count * 10) / 10; });
    weeksPrev.forEach(function (wk) { if (wk.count) wk.avg = Math.round(wk.sum / wk.count * 10) / 10; });
    var recentCount = weeksRecent.reduce(function (s, w) { return s + w.count; }, 0);
    var prevCount = weeksPrev.reduce(function (s, w) { return s + w.count; }, 0);
    var recentSum = weeksRecent.reduce(function (s, w) { return s + w.sum; }, 0);
    var prevSum = weeksPrev.reduce(function (s, w) { return s + w.sum; }, 0);
    var overallAvg = total ? Math.round(dated.reduce(function (s, x) { return s + x.score; }, 0) / total * 10) / 10 : 0;
    var recentAvg = recentCount ? Math.round(recentSum / recentCount * 10) / 10 : null;
    var prevAvg = prevCount ? Math.round(prevSum / prevCount * 10) / 10 : null;
    var scoreDelta = (recentAvg != null && prevAvg != null) ? Math.round((recentAvg - prevAvg) * 10) / 10 : null;
    var countDeltaPct = prevCount ? Math.round((recentCount - prevCount) / prevCount * 100) : null;
    var daysSinceLast = lastShotMs ? Math.floor((nowMs - lastShotMs) / DAY) : null;
    // 장비 편중도 (HHI 0..1 · 1에 가까울수록 한 장비에 몰림)
    var camArr = Object.keys(cams).map(function (k) { return { cam: k, count: cams[k], share: total ? Math.round(cams[k] / total * 1000) / 10 : 0 }; }).sort(function (a, b) { return b.count - a.count; });
    var hhi = 0;
    camArr.forEach(function (c) { var sh = c.count / Math.max(1, total); hhi += sh * sh; });
    // 슬럼프 감지 규칙
    var flags = [];
    if (recentAvg != null && overallAvg && recentAvg <= overallAvg - 8) flags.push({ key: 'score', label: '점수 슬럼프', detail: '최근 4주 평균 ' + recentAvg + '점 (전체 평균 ' + overallAvg + '점보다 ' + Math.round(overallAvg - recentAvg) + '점 낮음)' });
    if (countDeltaPct != null && countDeltaPct <= -50 && prevCount >= 2) flags.push({ key: 'freq', label: '촬영 빈도 급감', detail: '최근 4주 ' + recentCount + '장 (직전 4주 ' + prevCount + '장 · ' + countDeltaPct + '%)' });
    if (daysSinceLast != null && daysSinceLast >= 14) flags.push({ key: 'gap', label: '촬영 공백', detail: '마지막 촬영 후 ' + daysSinceLast + '일 경과' });
    if (total >= 4 && hhi >= 0.75) flags.push({ key: 'gear', label: '장비 편중', detail: camArr[0].cam + ' ' + camArr[0].share + '% 편중 (HHI ' + Math.round(hhi * 100) / 100 + ')' });
    var status = flags.some(function (f) { return f.key === 'score' || f.key === 'freq'; }) ? 'slump' : (flags.length ? 'watch' : 'good');
    var future = dated.filter(function (x) { return x.ms > nowMs + DAY; }).length;
    return {
      total: total, dated: total - future, overallAvg: overallAvg, months: months, weeksRecent: weeksRecent.slice().reverse(), weeksPrev: weeksPrev.slice().reverse(),
      recentCount: recentCount, prevCount: prevCount, recentAvg: recentAvg, prevAvg: prevAvg, scoreDelta: scoreDelta, countDeltaPct: countDeltaPct,
      daysSinceLast: daysSinceLast, lastShotDay: lastShotMs ? dayOf(lastShotMs) : '', cams: camArr, hhi: Math.round(hhi * 100) / 100,
      flags: flags, status: status
    };
  }

  function renderHabits() {
    var box = $('ibHabit');
    if (!box) return;
    var m = state.habits = computeHabits(photos(), Date.now());
    var badge = m.status === 'slump' ? '슬럼프 신호' : (m.status === 'watch' ? '주의 신호' : '좋은 흐름');
    var maxC = 1;
    m.months.forEach(function (mo) { if (mo.count > maxC) maxC = mo.count; });
    // 월별 막대 SVG (12개월)
    var W = 640, H = 130, bw = W / 12;
    var bars = m.months.map(function (mo, i) {
      var bh = Math.round((mo.count / maxC) * 86);
      var x = i * bw + 8, y = 100 - bh;
      return '<rect x="' + x + '" y="' + y + '" width="' + (bw - 16) + '" height="' + bh + '" rx="3" fill="' + (mo.count ? '#1473E6' : '#242428') + '"></rect>' +
        '<text x="' + (x + (bw - 16) / 2) + '" y="114" text-anchor="middle" font-size="9" fill="#8A8A8A">' + mo.m.slice(5) + '</text>' +
        (mo.count ? '<text x="' + (x + (bw - 16) / 2) + '" y="' + Math.max(12, y - 4) + '" text-anchor="middle" font-size="9" fill="#C8C8CE">' + mo.count + '</text>' : '');
    }).join('');
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="ib-bars" role="img" aria-label="월별 촬영 빈도">' + bars + '</svg>';
    var weeksHtml = m.weeksRecent.map(function (wk) {
      return '<span class="gs-pill"><em>' + dayOf(wk.start).slice(5) + '~' + dayOf(wk.end).slice(5) + '</em><b class="mono">' + wk.count + '장' + (wk.avg != null ? ' · ' + wk.avg + '점' : '') + '</b></span>';
    }).join('');
    var flagsHtml = m.flags.length ? m.flags.map(function (f) { return '<li class="ib-flag ib-flag-' + f.key + '"><b>' + esc(f.label) + '</b> ' + esc(f.detail) + '</li>'; }).join('') : '<li class="ib-flag ib-flag-good"><b>특이 신호 없음</b> 흐름이 안정적이에요.</li>';
    box.innerHTML =
      '<div class="ib-head"><span class="ib-badge ib-badge-' + m.status + '">' + badge + '</span>' +
      '<span class="mono ib-sub">촬영일 있는 사진 ' + m.dated + '장 · 전체 평균 ' + m.overallAvg + '점 · 최근 4주 ' + m.recentCount + '장' + (m.recentAvg != null ? ' · ' + m.recentAvg + '점' : '') + '</span></div>' +
      svg +
      '<div class="gs-summary">' +
      '<span class="gs-pill"><em>최근 4주 추세</em><b class="mono">' + m.recentCount + '장' + (m.countDeltaPct != null ? ' (' + (m.countDeltaPct > 0 ? '+' : '') + m.countDeltaPct + '%)' : '') + '</b></span>' +
      '<span class="gs-pill"><em>점수 변화</em><b class="mono">' + (m.scoreDelta != null ? (m.scoreDelta > 0 ? '+' : '') + m.scoreDelta + '점' : '비교 부족') + '</b></span>' +
      '<span class="gs-pill"><em>마지막 촬영</em><b class="mono">' + (m.daysSinceLast != null ? m.lastShotDay + ' (' + m.daysSinceLast + '일 전)' : '—') + '</b></span>' +
      '<span class="gs-pill"><em>장비 편중 HHI</em><b class="mono">' + m.hhi + ' · ' + (m.cams[0] ? esc(m.cams[0].cam) + ' ' + m.cams[0].share + '%' : '—') + '</b></span>' +
      '</div>' +
      '<div class="ib-weeks">' + weeksHtml + '</div>' +
      '<ul class="ib-flags">' + flagsHtml + '</ul>';
  }

  /* ================================================================== */
  /* ㉕ 통합 검색 · 스마트 컬렉션                                          */
  /* ================================================================== */

  /* 사진 1장의 검색 색인 문자열들을 만든다 */
  function indexOf(p) {
    var ex = (p && p.exif && p.exif.found) ? p.exif : (p && p.raw && p.raw.exif && p.raw.exif.found ? p.raw.exif : null);
    var tags = (p && p.noteTags) ? p.noteTags : ((p && p.raw && p.raw.note && p.raw.note.tags) ? p.raw.note.tags : []);
    var place = (ex && ex.gps && ex.gps.place) ? ex.gps.place : '';
    return {
      text: [p && p.name, p && p.note, (tags || []).join(' ')].join(' ').toLowerCase(),
      gear: [ex && ex.model, ex && ex.lens, p && p.filmMeta && p.filmMeta.camera, p && p.filmMeta && p.filmMeta.filmName, camOf(p) + ' ' + lensOf(p)].join(' ').toLowerCase(),
      place: String(place || '').toLowerCase(),
      date: [p && p.taken, takenMsOf(p) ? dayOf(takenMsOf(p)) : ''].join(' '),
      all: [p && p.name, p && p.note, (tags || []).join(' '), ex && ex.model, ex && ex.lens, place, p && p.taken, p && p.grade, p && p.scores && p.scores.genreName].join(' ').toLowerCase()
    };
  }

  /* filter: {q, type: all|tag|gear|place|score|date, minScore, from, to} → 매칭 사진 배열 */
  function searchPhotos(all, filter) {
    filter = filter || {};
    var q = String(filter.q || '').trim().toLowerCase();
    var type = filter.type || 'all';
    var minScore = Number(filter.minScore); if (!isFinite(minScore)) minScore = -100;
    var fromMs = filter.from ? new Date(filter.from + 'T00:00:00').getTime() : null;
    var toMs = filter.to ? new Date(filter.to + 'T23:59:59').getTime() : null;
    return (all || []).filter(function (p) {
      var idx = indexOf(p);
      if (type === 'score') {
        // 점수 타입은 '80' 같은 숫자 쿼리를 최소 점수로 해석한다 (텍스트 검색은 하지 않음)
        if (q !== '') { var n = Number(q); if (isFinite(n) && scoreOf(p) < n) return false; }
      } else {
        var hay = type === 'tag' ? idx.text : (type === 'gear' ? idx.gear : (type === 'place' ? idx.place : (type === 'date' ? idx.date : idx.all)));
        if (q && hay.indexOf(q) === -1) return false;
      }
      if (scoreOf(p) < minScore) return false;
      var ms = takenMsOf(p);
      if (fromMs != null && (!ms || ms < fromMs)) return false;
      if (toMs != null && (!ms || ms > toMs)) return false;
      return true;
    }).sort(function (a, b) { return scoreOf(b) - scoreOf(a); });
  }

  function readQuery() {
    var g = function (id, d) { var el = $(id); return el ? el.value : d; };
    state.query = { q: g('ibQ', ''), type: g('ibType', 'all'), minScore: (function(){ var v = Number(g('ibMinScore', -100)); return isFinite(v) ? v : -100; })(), from: g('ibFrom', ''), to: g('ibTo', '') };
    return state.query;
  }

  function runSearch() {
    var q = readQuery();
    var res = searchPhotos(photos(), q);
    state.results = res;
    var sum = $('ibSearchInfo');
    if (sum) sum.textContent = '검색 결과 ' + res.length + '장' + (q.q ? ' · "' + q.q + '"' : '') + ' · 유형 ' + q.type + ' · ' + q.minScore + '점 이상';
    var box = $('ibResults');
    if (box) {
      if (!res.length) box.innerHTML = '<p class="gs-empty">조건에 맞는 사진이 없어요.</p>';
      else box.innerHTML = res.slice(0, 30).map(function (p) {
        var thumb = (root.PSApp && root.PSApp.getThumbUrl) ? root.PSApp.getThumbUrl(p.id) : '';
        return '<button type="button" class="ib-res" data-ib-id="' + esc(p.id) + '">' +
          (thumb ? '<img src="' + String(thumb).replace(/"/g, '&quot;') + '" alt="">' : '<span class="ib-noimg"></span>') +
          '<b>' + esc(p.name) + '</b><span class="mono">' + scoreOf(p) + '점 ' + esc(p.grade || '') + ' · ' + esc(camOf(p)) + '</span></button>';
      }).join('');
    }
    return res;
  }

  function loadSmart() {
    try { state.smart = S.safeJsonParse(root.localStorage.getItem(LS_SMART) || '[]', [], function (o) { return Array.isArray(o); }) || []; } catch (e) { state.smart = []; }
    renderSmart();
  }
  function saveSmartStore() { try { root.localStorage.setItem(LS_SMART, JSON.stringify(state.smart)); } catch (e) {} }

  function addSmart(name) {
    var q = readQuery();
    var item = { id: 'sc_' + Date.now().toString(36), name: String(name || q.q || '스마트 컬렉션').slice(0, 30), q: q.q, type: q.type, minScore: q.minScore, from: q.from, to: q.to, createdAt: Date.now() };
    state.smart.push(item);
    saveSmartStore();
    renderSmart();
    toast('스마트 컬렉션 "' + item.name + '" 저장됨');
    return item;
  }

  function renderSmart() {
    var box = $('ibSmartList');
    if (!box) return;
    if (!state.smart.length) { box.innerHTML = '<p class="gs-empty">저장한 스마트 컬렉션이 없어요.</p>'; return; }
    box.innerHTML = state.smart.map(function (c) {
      var n = searchPhotos(photos(), c).length;
      return '<span class="ib-smart" data-ib-smart="' + esc(c.id) + '"><button type="button" class="chip ib-smart-run" data-ib-smart-run="' + esc(c.id) + '">' + esc(c.name) + ' <span class="mono">' + n + '장</span></button>' +
        '<button type="button" class="chip ib-smart-del" data-ib-smart-del="' + esc(c.id) + '" aria-label="삭제">×</button></span>';
    }).join('');
  }

  function applySmart(id) {
    var c = state.smart.filter(function (x) { return x.id === id; })[0];
    if (!c) return null;
    var set = function (eid, v) { var el = $(eid); if (el) el.value = v; };
    set('ibQ', c.q || ''); set('ibType', c.type || 'all'); set('ibMinScore', c.minScore != null ? c.minScore : -100); set('ibFrom', c.from || ''); set('ibTo', c.to || '');
    var val = $('ibMinScoreVal'); if (val) val.textContent = (c.minScore != null ? c.minScore : -100) + '점';
    return runSearch();
  }

  /* ================================================================== */
  /* ㉖ 백업 매니페스트 (CSV / JSON + SHA-256)                              */
  /* ================================================================== */

  function bytesToHex(buf) {
    var b = new Uint8Array(buf), out = '';
    for (var i = 0; i < b.length; i++) out += ('0' + b[i].toString(16)).slice(-2);
    return out;
  }
  async function sha256Hex(blob) {
    try {
      if (!root.crypto || !root.crypto.subtle) return '';
      var buf = await blob.arrayBuffer();
      var dig = await root.crypto.subtle.digest('SHA-256', buf);
      return bytesToHex(dig);
    } catch (e) { return ''; }
  }
  function csvCell(v) {
    var s = String(v == null ? '' : v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  /* 전체 사진 매니페스트 생성: [{name,date,score,grade,w,h,bytes,sha256,thumbBytes}] */
  async function buildManifest() {
    var all = photos();
    state.busy = true;
    var rows = [];
    for (var i = 0; i < all.length; i++) {
      var p = all[i];
      var blob = null;
      try { var r = await root.PSApp.getPhotoBlob(p.id); blob = r && r.blob ? r.blob : null; } catch (e) { blob = null; }
      var sha = blob ? await sha256Hex(blob) : '';
      var ms = takenMsOf(p);
      // v16: EXIF 열 추가 — 카메라·렌즈·초점거리·조리개·셔터·ISO·촬영시각·GPS
      var ex = (p.exif && p.exif.found) ? p.exif : ((p.raw && p.raw.exif && p.raw.exif.found) ? p.raw.exif : null);
      var exifStr = ex ? [ex.make, ex.model, ex.lens, (ex.focalLength ? ex.focalLength + 'mm' : ''), (ex.fNumber ? 'f/' + ex.fNumber : ''), (ex.exposureTime ? '1/' + Math.round(1 / ex.exposureTime) + 's' : ''), (ex.iso ? 'ISO' + ex.iso : ''), (ex.dateTimeOriginal || ex.dateTime || '')].filter(Boolean).join(' ') : '';
      var gps = (ex && ex.gps) ? (Number(ex.gps.lat).toFixed(5) + ',' + Number(ex.gps.lon).toFixed(5)) : '';
      rows.push({
        name: p.name || '', date: ms ? dayOf(ms) : (p.taken || ''), score: scoreOf(p), grade: p.grade || (p.scores && p.scores.grade) || '',
        w: p.w || 0, h: p.h || 0, bytes: blob ? blob.size : 0, sha256: sha, thumbBytes: p.thumbSize || 0,
        exif: exifStr, gps: gps
      });
    }
    state.busy = false;
    state.manifest = rows;
    var cols = ['name', 'date', 'score', 'grade', 'w', 'h', 'bytes', 'sha256', 'thumbBytes', 'exif', 'gps'];
    state.manifestCsv = cols.join(',') + '\n' + rows.map(function (r) { return cols.map(function (c) { return csvCell(r[c]); }).join(','); }).join('\n');
    state.manifestJson = JSON.stringify({ v: 16, app: 'Photoselector', generatedAt: new Date().toISOString(), count: rows.length, columns: cols, files: rows }, null, 2);
    var info = $('ibBackupInfo');
    if (info) info.textContent = '매니페스트 ' + rows.length + '장 · SHA-256 ' + rows.filter(function (r) { return r.sha256; }).length + '건 · 총 ' + (Math.round(rows.reduce(function (s, r) { return s + r.bytes; }, 0) / 1024 / 1024 * 100) / 100) + 'MB';
    var tb = $('ibManifestTable');
    if (tb) {
      tb.innerHTML = rows.slice(0, 20).map(function (r) {
        return '<tr><td>' + esc(r.name) + (r.exif ? '<br><small class="mono">' + esc(r.exif) + '</small>' : '') + '</td><td class="mono">' + esc(r.date) + '</td><td class="mono">' + r.score + ' ' + esc(r.grade) + '</td><td class="mono">' + Math.round(r.bytes / 1024) + 'KB</td><td class="mono">' + esc(r.sha256.slice(0, 12)) + '…</td></tr>';
      }).join('');
    }
    return { count: rows.length, csv: state.manifestCsv, json: state.manifestJson, rows: rows };
  }

  function saveManifest(kind) {
    if (!state.manifest) { toast('먼저 매니페스트를 만들어 주세요'); return null; }
    var blob, name;
    if (kind === 'json') { blob = new Blob([state.manifestJson], { type: 'application/json' }); name = 'latioght_backup_manifest.json'; }
    else { blob = new Blob(['\ufeff' + state.manifestCsv], { type: 'text/csv;charset=utf-8' }); name = 'latioght_backup_manifest.csv'; }
    if (root.PSApp && root.PSApp.downloadBlob) root.PSApp.downloadBlob(name, blob);
    toast(name + ' 저장 완료');
    return { name: name, size: blob.size, count: state.manifest.length };
  }

  function onShow() {
    renderHabits();
    loadSmart();
    runSearch();
  }

  function bind() {
    if (state.inited) return;
    state.inited = true;
    var hb = $('ibHabitRefresh'); if (hb) hb.addEventListener('click', function () { renderHabits(); toast('습관 대시보드를 갱신했어요'); });
    var q = $('ibQ');
    if (q) q.addEventListener('input', runSearch);
    var tp = $('ibType'); if (tp) tp.addEventListener('change', runSearch);
    var ms = $('ibMinScore');
    if (ms) ms.addEventListener('input', function () { var v = $('ibMinScoreVal'); if (v) v.textContent = ms.value + '점'; runSearch(); });
    var fr = $('ibFrom'); if (fr) fr.addEventListener('change', runSearch);
    var to = $('ibTo'); if (to) to.addEventListener('change', runSearch);
    var sv = $('ibSmartSave');
    if (sv) sv.addEventListener('click', function () { addSmart(($('ibSmartName') || {}).value || state.query.q); });
    var list = $('ibResults');
    if (list) list.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-ib-id]') : null;
      if (b && root.PSApp && root.PSApp.openDetail) root.PSApp.openDetail(b.getAttribute('data-ib-id'));
    });
    var smart = $('ibSmartList');
    if (smart) smart.addEventListener('click', function (ev) {
      var del = ev.target.closest ? ev.target.closest('[data-ib-smart-del]') : null;
      if (del) {
        var id0 = del.getAttribute('data-ib-smart-del');
        state.smart = state.smart.filter(function (x) { return x.id !== id0; });
        saveSmartStore(); renderSmart(); return;
      }
      var run = ev.target.closest ? ev.target.closest('[data-ib-smart-run]') : null;
      if (run) applySmart(run.getAttribute('data-ib-smart-run'));
    });
    var mb = $('ibManifestBtn'); if (mb) mb.addEventListener('click', function () { buildManifest(); });
    var mc = $('ibManifestCsv'); if (mc) mc.addEventListener('click', function () { saveManifest('csv'); });
    var mj = $('ibManifestJson'); if (mj) mj.addEventListener('click', function () { saveManifest('json'); });
    root.addEventListener('ps-tool-shown', function (ev) { if (ev && ev.detail && ev.detail.tool === 'insights') onShow(); });
    root.addEventListener('ps-restored', function () { if (state.inited) onShow(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  root.PSInsightsBackup = {
    state: state, LS_SMART: LS_SMART,
    takenMsOf: takenMsOf, dayOf: dayOf, camOf: camOf, scoreOf: scoreOf, computeHabits: computeHabits,
    indexOf: indexOf, searchPhotos: searchPhotos, addSmart: addSmart, applySmart: applySmart,
    buildManifest: buildManifest, saveManifest: saveManifest, sha256Hex: sha256Hex, onShow: onShow
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.PSInsightsBackup;
})(typeof window !== 'undefined' ? window : globalThis);
