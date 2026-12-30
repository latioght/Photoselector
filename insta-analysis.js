/* PhotoInstaAnalysis v9 — @latioght 인스타 723장 내장 분석 + 실력 성장 그래프 + 사진 기록.
 *
 * 데이터 출처: PSInstaSeed(insta-seed.js) ← downloads/latioght-full/scores_summary.json
 *   - 게시물 194개 / 사진 슬라이드 723장 (2023-06-30 ~ 2026-11-13)
 *   - 채점 스케일 -100 ~ 200점 (3배 확장, 25점 간격 12단계)
 * 서버 DB(미니앱 state = localStorage 'ps:insta:seed:v6')에서 자동 로드 → 없으면 내장 시드로 즉시 표시.
 * 주의: 서버 DB의 인스타 시드(ps:insta:seed:v6) 원본은 절대 덮어쓰지 않는다.
 *
 * v9 추가
 *   - 로컬 사진 자동 병합: 새로 분석한 사진(0~100점)을 ×3−100 으로 일관 변환해 그래프·기록에 합침.
 *     촬영일시는 EXIF DateTimeOriginal → 없으면 파일 수정일 → 가져온 시각 순(어느 출처인지 명시).
 *   - 소스 필터 토글: 전체 (인스타+로컬) / 인스타 (@latioght) / 내 사진 (EXIF)
 *   - 그래프 단위: 주간(week, YYYY-Www · MM/DD~MM/DD) / 월간 / 연간 + 툴팁 + 구간별 데이터 표
 */
(function (root) {
  'use strict';

  var SEED_KEY = 'insta:seed:v6';      // localStorage prefix 'ps:' 붙음 (app.js LS)
  var LS_PREFIX = 'ps:';
  var PAGE_REC = 60;                    // 기록 탭 페이지 크기
  var PAGE_INSTA = 40;                  // 인스타 탭 사진 목록 페이지 크기
  var FONT_STACK = '"Inter", "Noto Sans KR", "Pretendard", system-ui, sans-serif';
  function fnt(px, weight) { return (weight ? weight + ' ' : '') + px + 'px ' + FONT_STACK; }

  var st = {
    seed: null, source: 'seed', inited: false,
    gran: 'month', distYear: 'all',
    src: 'all',                         // 'all' | 'insta' | 'local'
    local: [],                          // PSApp.getLocalRecords() → 병합 레코드
    rec: { year: 'all', sort: 'date_desc', limit: PAGE_REC },
    il: { year: 'all', sort: 'date_desc', limit: PAGE_INSTA },
    dom: {},
    drawn: { growth: false, hist: false, spark: false },
    geo: null, lastSeries: null, hoverIdx: -1
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function fmt1(v) { return (Math.round(v * 10) / 10).toFixed(1); }
  function fmtSigned(v) { var s = fmt1(v); return v > 0 ? '+' + s : s; }
  function isoDayOfMs(ms) {
    var d = new Date(ms || Date.now());
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function cloudContext() {
    try {
      var p = location.protocol, h = location.host;
      if (p === 'file:' || p === 'content:' || p === 'blob:') return false;
      if (h === 'photoselector.local') return false;
      if (root.AndroidDownload) return false;
      return true;
    } catch (e) { return false; }
  }
  function notifySaved(ok) {
    if (root.PSSync && root.PSSync.saved) { try { root.PSSync.saved(ok); } catch (e) { } }
  }

  /* ---------------------------------------------------------------- */
  /* seed load / persist (원본 시드 절대 덮어쓰지 않음)                   */
  /* ---------------------------------------------------------------- */

  function validSeed(o) {
    return !!(o && o.v === 6 && o.meta && o.meta.bands && o.photos && o.photos.length === 723);
  }

  function loadSeed() {
    var raw = null;
    try { raw = localStorage.getItem(LS_PREFIX + SEED_KEY); } catch (e) { raw = null; }
    if (raw) {
      try {
        var o = JSON.parse(raw);
        if (validSeed(o)) { st.source = 'cloud'; return o; }
      } catch (e2) { }
    }
    st.source = 'seed';
    return root.PSInstaSeed || null;
  }

  /* 서버 DB(미니앱 state)에 시드가 없을 때만 한 번 기록 — 있으면 절대 덮어쓰지 않는다 */
  function persistSeedIfAbsent() {
    if (!st.seed || st.source !== 'seed' || !cloudContext()) return;
    setTimeout(function () {
      try {
        if (localStorage.getItem(LS_PREFIX + SEED_KEY) != null) return;
        if (root.PSSync && root.PSSync.saving) root.PSSync.saving();
        localStorage.setItem(LS_PREFIX + SEED_KEY, JSON.stringify(st.seed));
        st.source = 'cloud';
        notifySaved(true);
      } catch (e) { notifySaved(false); }
    }, 1600);
  }

  /* ---------------------------------------------------------------- */
  /* helpers on seed                                                   */
  /* ---------------------------------------------------------------- */

  var PRO_BAND_COLORS = ['#5F6672', '#6B7280', '#7A8391', '#7286A3', '#6489B5', '#598FC7', '#4E97DB', '#4EA1FF', '#5CB0FF', '#72BCFF', '#8BC9FF', '#B4DCFF'];
  function themeBands() {
    var bs = bands(); if (!bs) return;
    for (var i = 0; i < bs.length; i++) bs[i].c = PRO_BAND_COLORS[Math.min(i, PRO_BAND_COLORS.length - 1)];
  }
  function bands() { return st.seed.meta.bands; }
  function bandIdxOf(score) {
    var bs = bands();
    for (var i = 0; i < bs.length; i++) if (score >= bs[i].lo && score < bs[i].hi) return i;
    return score >= bs[bs.length - 1].hi ? bs.length - 1 : 0;
  }
  function bandName(score) { return bands()[bandIdxOf(score)].n; }
  function bandColor(score) { return bands()[bandIdxOf(score)].c; }
  function bandRange(b) { return (b.lo > 0 ? b.lo : b.lo) + ' ~ ' + b.hi; }
  function anchorColor(idx) { return bands()[idx] ? bands()[idx].c : '#9BA3B4'; }

  // 최근 N개 (사진이 있는) 달 평균
  function recentMonthsAvg(n) {
    var ms = st.seed.months.filter(function (m) { return m.n > 0 && m.mean != null; });
    var tail = ms.slice(-n);
    var sum = 0, cnt = 0;
    tail.forEach(function (m) { sum += m.mean * m.n; cnt += m.n; });
    return { avg: cnt ? sum / cnt : null, n: cnt, from: tail.length ? tail[0].m : '', to: tail.length ? tail[tail.length - 1].m : '', months: tail.length };
  }

  /* ---------------------------------------------------------------- */
  /* v9: 기간 버킷(주간 ISO 주 · 월간 · 연간) · 로컬 병합                 */
  /* ---------------------------------------------------------------- */

  function dateParts(s) {
    var p = String(s || '').split('-');
    if (p.length < 3) return null;
    var y = Number(p[0]), m = Number(p[1]), d = Number(p[2]);
    if (!y || !m || !d) return null;
    return { y: y, m: m, d: d };
  }

  /* ISO 8601 주: 월요일 시작, 목요일이 속한 해의 주 번호 */
  function isoWeekOf(dt) {
    var d = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
    var day = (d.getDay() + 6) % 7;            // 월=0
    d.setDate(d.getDate() - day + 3);          // 그 주의 목요일
    var isoYear = d.getFullYear();
    var jan4 = new Date(isoYear, 0, 4);
    var jday = (jan4.getDay() + 6) % 7;
    var firstThu = new Date(isoYear, 0, 4 - jday + 3);
    var week = 1 + Math.round((d.getTime() - firstThu.getTime()) / (7 * 86400000));
    return { y: isoYear, w: week };
  }
  function weekKeyOf(dateStr) {
    var dp = dateParts(dateStr); if (!dp) return null;
    var dt = new Date(dp.y, dp.m - 1, dp.d);
    var iw = isoWeekOf(dt);
    var day = (dt.getDay() + 6) % 7;
    var mon = new Date(dp.y, dp.m - 1, dp.d - day);
    var sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
    var mmdd = function (x) { return pad2(x.getMonth() + 1) + '/' + pad2(x.getDate()); };
    return {
      key: iw.y + '-W' + pad2(iw.w), label: mmdd(mon) + '~' + mmdd(sun),
      sortKey: iw.y * 100 + iw.w, ord: Math.floor(Date.UTC(mon.getFullYear(), mon.getMonth(), mon.getDate()) / (7 * 86400000)),
      range: mmdd(mon) + '~' + mmdd(sun), isoYear: iw.y, week: iw.w
    };
  }
  function periodOf(dateStr, gran) {
    if (!dateStr) return null;
    if (gran === 'year') {
      var y = dateStr.slice(0, 4);
      return { key: y, label: y, sortKey: Number(y) * 100, ord: Number(y), range: y + '년' };
    }
    if (gran === 'week') return weekKeyOf(dateStr);
    var k = dateStr.slice(0, 7);
    var yy = Number(k.slice(0, 4)), mm = Number(k.slice(5, 7));
    return { key: k, label: k, sortKey: yy * 100 + mm, ord: yy * 12 + (mm - 1), range: yy + '.' + pad2(mm) };
  }

  /* 소스별 사진 목록: [{kind:'insta'|'local', d, sc}] */
  function sourcePhotos(src) {
    var out = [];
    if (src !== 'local' && st.seed && st.seed.photos) {
      st.seed.photos.forEach(function (p) { out.push({ kind: 'insta', d: p.d, sc: p.sc }); });
    }
    if (src !== 'insta') {
      st.local.forEach(function (l) { out.push({ kind: 'local', d: l.d, sc: l.sc }); });
    }
    return out;
  }

  function buildSeries(gran, src) {
    var arr = sourcePhotos(src);
    var map = {}, keys = [];
    arr.forEach(function (it) {
      var pk = periodOf(it.d, gran);
      if (!pk) return;
      var b = map[pk.key];
      if (!b) {
        b = map[pk.key] = { key: pk.key, label: pk.label, ord: pk.ord, sortKey: pk.sortKey, range: pk.range, n: 0, sum: 0, mx: -1e9, mn: 1e9, insta: 0, local: 0 };
        keys.push(pk.key);
      }
      b.n++; b.sum += it.sc;
      if (it.sc > b.mx) b.mx = it.sc;
      if (it.sc < b.mn) b.mn = it.sc;
      if (it.kind === 'local') b.local++; else b.insta++;
    });
    keys.sort(function (a, b) { return (map[a].sortKey - map[b].sortKey) || a.localeCompare(b); });
    var list = keys.map(function (k) {
      var b = map[k];
      return {
        key: b.key, label: b.label, range: b.range, ord: b.ord, sortKey: b.sortKey,
        n: b.n, mean: Math.round((b.sum / b.n) * 10) / 10,
        mx: Math.round(b.mx * 10) / 10, mn: Math.round(b.mn * 10) / 10,
        insta: b.insta, local: b.local
      };
    });
    var sum = 0; list.forEach(function (x) { sum += x.mean * x.n; });
    return {
      gran: gran, src: src, list: list, total: arr.length,
      meanAll: arr.length ? Math.round(sum / arr.length * 10) / 10 : null
    };
  }

  function srcLabel(src) {
    if (src === 'insta') return '인스타 (@latioght)';
    if (src === 'local') return '내 사진 (EXIF)';
    return '전체 (인스타+로컬)';
  }
  function granLabel(g) { return g === 'week' ? '주간' : (g === 'year' ? '연간' : '월간'); }
  function srcCounts(src) {
    var insta = (src !== 'local' && st.seed) ? st.seed.photos.length : 0;
    var local = (src !== 'insta') ? st.local.length : 0;
    return { insta: insta, local: local, total: insta + local };
  }

  /* ---------------------------------------------------------------- */
  /* home summary card (셀렉 화면 상단)                                  */
  /* ---------------------------------------------------------------- */

  function renderHome() {
    var s = st.seed; if (!s) return;
    var y2026 = s.yearly[s.yearly.length - 1];
    var yFirst = s.yearly[0];
    var d = y2026.mean - yFirst.mean;
    if (st.dom.hiCount) st.dom.hiCount.textContent = s.photos.length + '장 · 게시물 ' + s.total.posts + '개';
    if (st.dom.hiScore) st.dom.hiScore.textContent = fmt1(y2026.mean);
    if (st.dom.hiBand) {
      st.dom.hiBand.textContent = bandName(y2026.mean);
      st.dom.hiBand.style.color = bandColor(y2026.mean);
      st.dom.hiBand.style.borderColor = bandColor(y2026.mean);
    }
    if (st.dom.hiSub) st.dom.hiSub.textContent = y2026.y + ' 평균 · ' + bandRange(bands()[bandIdxOf(y2026.mean)]) + '점 구간';
    if (st.dom.hiLine) st.dom.hiLine.textContent = yFirst.y + ' ' + fmtSigned(yFirst.mean) + ' → ' + y2026.y + ' ' + fmtSigned(y2026.mean) + ' (' + fmtSigned(d) + ') · 최고 ' + fmt1(s.overall.mx) + '점 · 전체 723장 평균 ' + fmt1(s.overall.mean);
    drawSpark();
  }

  function drawSpark() {
    var cv = st.dom.hiSpark; if (!cv || !st.seed) return;
    var rect = cv.getBoundingClientRect();
    var cssW = Math.max(120, Math.round(rect.width || 150));
    var cssH = 46;
    var dpr = Math.min(2, root.devicePixelRatio || 1);
    cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr);
    cv.style.height = cssH + 'px';
    var ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    var ms = st.seed.months, N = ms.length;
    var padX = 4, padY = 5;
    function yOf(v) { return padY + (200 - v) / 300 * (cssH - padY * 2); }
    function xOf(i) { return padX + (N === 1 ? 0 : i / (N - 1)) * (cssW - padX * 2); }
    // 50점 기준선
    ctx.strokeStyle = 'rgba(78,161,255,0.35)'; ctx.setLineDash([3, 3]); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, yOf(50)); ctx.lineTo(cssW, yOf(50)); ctx.stroke(); ctx.setLineDash([]);
    // 구간선
    var seg = [];
    function flush() {
      if (seg.length < 2) { seg = []; return; }
      ctx.beginPath();
      seg.forEach(function (p, i) { if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
      ctx.strokeStyle = '#4EA1FF'; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke();
      var g = ctx.createLinearGradient(0, 0, 0, cssH);
      g.addColorStop(0, 'rgba(78,161,255,0.28)'); g.addColorStop(1, 'rgba(78,161,255,0)');
      ctx.lineTo(seg[seg.length - 1].x, cssH); ctx.lineTo(seg[0].x, cssH); ctx.closePath();
      ctx.fillStyle = g; ctx.fill();
      seg = [];
    }
    var last = null;
    ms.forEach(function (m, i) {
      if (m.mean == null) { flush(); return; }
      var p = { x: xOf(i), y: yOf(m.mean), m: m };
      seg.push(p); last = p;
    });
    flush();
    if (last) {
      ctx.beginPath(); ctx.arc(last.x, last.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = bandColor(last.m.mean); ctx.fill();
      ctx.strokeStyle = '#0F1012'; ctx.lineWidth = 1.5; ctx.stroke();
    }
    cv.dataset.drawn = '1';
  }

  /* ---------------------------------------------------------------- */
  /* Insta tab: hero                                                   */
  /* ---------------------------------------------------------------- */

  function renderHero() {
    var s = st.seed; if (!s) return;
    var lastY = s.yearly[s.yearly.length - 1];
    var firstY = s.yearly[0];
    var rec = recentMonthsAvg(4);
    var box = st.dom.iaHero; if (!box) return;
    var h = '';
    h += '<div class="ia-hero-top">';
    h += '<div class="ia-hero-now">';
    h += '<span class="is-lab">' + lastY.y + '년 평균 · 현재 실력</span>';
    h += '<div class="ia-big mono"><span id="iaNowScore">' + fmt1(lastY.mean) + '</span><span class="ia-unit">점</span></div>';
    h += '<span class="ia-band-chip" style="color:' + bandColor(lastY.mean) + ';border-color:' + bandColor(lastY.mean) + '">' + esc(bandName(lastY.mean)) + '</span>';
    h += '<span class="ia-now-sub mono">' + Math.round(bands()[bandIdxOf(lastY.mean)].lo) + '~' + bands()[bandIdxOf(lastY.mean)].hi + ' 구간' +
      (rec.avg != null ? ' · 최근 ' + rec.months + '개월 ' + fmt1(rec.avg) + '점 (' + rec.n + '장)' : '') + '</span>';
    h += '</div>';
    h += '<div class="ia-hero-side">';
    h += '<div class="ia-kv"><span class="is-k">전체 723장 평균</span><span class="ia-kv-v mono">' + fmt1(s.overall.mean) + '</span><span class="ia-kv-band" style="color:' + bandColor(s.overall.mean) + '">' + esc(bandName(s.overall.mean)) + '</span></div>';
    h += '<div class="ia-kv"><span class="is-k">최고 점수</span><span class="ia-kv-v mono">' + fmt1(s.overall.mx) + '</span><span class="ia-kv-band" style="color:' + bandColor(s.overall.mx) + '">' + esc(bandName(s.overall.mx)) + '</span></div>';
    h += '<div class="ia-kv"><span class="is-k">성장 폭 (' + firstY.y + ' → ' + lastY.y + ')</span><span class="ia-kv-v mono up">' + fmtSigned(lastY.mean - firstY.mean) + '</span><span class="ia-kv-band">' + fmtSigned(firstY.mean) + ' → ' + fmtSigned(lastY.mean) + '</span></div>';
    h += '</div>';
    h += '</div>';
    h += '<div class="is-counts">' +
      '<span class="is-cnt"><b>' + s.total.posts + '</b> 게시물</span>' +
      '<span class="is-cnt"><b>' + s.photos.length + '</b> 사진 슬라이드</span>' +
      '<span class="is-cnt">동영상 ' + s.total.video_slides + '개 제외</span>' +
      '<span class="is-cnt">2023.06 ~ 2026.11</span>' +
      (st.source === 'cloud' ? '<span class="is-cnt is-cnt-sync"><svg class="ic" aria-hidden="true"><use href="#glyph-cloud"></use></svg> 서버 DB 로드</span>' : '<span class="is-cnt is-cnt-sync">내장 시드</span>') +
      '</div>';
    h += '<div class="ia-anchors mono">' +
      '<span class="ia-anchor" style="color:' + anchorColor(11) + '">200 전문가·프로</span>' +
      '<span class="ia-anchor" style="color:' + anchorColor(9) + '">140 하이 아마추어</span>' +
      '<span class="ia-anchor" style="color:' + anchorColor(6) + '">50 잘 찍는다</span>' +
      '<span class="ia-anchor" style="color:' + anchorColor(0) + '">-100 촬영 실패</span>' +
      '</div>';
    box.innerHTML = h;
  }

  /* ---------------------------------------------------------------- */
  /* growth chart (주간 · 월간 라인 / 연간 막대) + 툴팁                   */
  /* ---------------------------------------------------------------- */

  function drawGrowth() {
    var cv = st.dom.iaChart; if (!cv || !st.seed) return;
    var series = buildSeries(st.gran, st.src);
    st.lastSeries = series;
    var rect = cv.getBoundingClientRect();
    var cssW = Math.max(280, Math.round(rect.width || 344));
    if (rect.width === 0) cssW = 344;
    var cssH = 268;
    var dpr = Math.min(2, root.devicePixelRatio || 1);
    cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr);
    cv.style.height = cssH + 'px';
    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    var padL = 34, padR = 8, padT = 12, padB = 34;
    var pw = cssW - padL - padR, ph = cssH - padT - padB;
    var YMIN = -100, YMAX = 200;
    function yOf(v) { v = Math.max(YMIN, Math.min(YMAX, v)); return padT + (YMAX - v) / (YMAX - YMIN) * ph; }

    // 12단계 밴드 배경
    bands().forEach(function (b, i) {
      var y1 = yOf(b.hi), y2 = yOf(b.lo);
      ctx.fillStyle = b.c;
      ctx.globalAlpha = i % 2 === 0 ? 0.085 : 0.045;
      ctx.fillRect(padL, y1, pw, y2 - y1);
    });
    ctx.globalAlpha = 1;

    // 25점 격자
    ctx.font = fnt(9, 400);
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    for (var v = -100; v <= 200; v += 25) {
      var y = Math.round(yOf(v)) + 0.5;
      ctx.strokeStyle = 'rgba(160,170,190,' + (v % 50 === 0 ? 0.20 : 0.08) + ')';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + pw, y); ctx.stroke();
      if (v % 50 === 0) { ctx.fillStyle = 'rgba(180,188,204,0.78)'; ctx.fillText(String(v), padL - 4, y); }
    }

    // 기준선: 200 · 140 · 50
    [
      { v: 200, t: '200 전문가', c: anchorColor(11) },
      { v: 140, t: '140 하이 아마추어', c: anchorColor(9) },
      { v: 50, t: '50 잘 찍는다', c: anchorColor(6) }
    ].forEach(function (g) {
      var gy = Math.round(yOf(g.v)) + 0.5;
      ctx.setLineDash(g.v === 200 ? [] : [5, 4]);
      ctx.strokeStyle = g.c; ctx.lineWidth = 1.3; ctx.globalAlpha = 0.9;
      ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(padL + pw, gy); ctx.stroke();
      ctx.setLineDash([]); ctx.globalAlpha = 1;
      ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
      ctx.font = fnt(9, 400);
      var tw = ctx.measureText(g.t).width;
      ctx.fillStyle = 'rgba(7,8,11,0.72)';
      ctx.fillRect(padL + 2, gy - 12, tw + 5, 11);
      ctx.fillStyle = g.c;
      ctx.fillText(g.t, padL + 4, gy - 2);
    });

    st.geo = { pts: [], padL: padL, padT: padT, pw: pw, ph: ph, cssW: cssW, cssH: cssH, gran: st.gran, src: st.src };
    if (st.gran === 'year') {
      drawYearBars(ctx, series, padL, padT, pw, ph, yOf);
    } else {
      drawPeriodLine(ctx, series, padL, padT, pw, ph, yOf, cssH, padB);
    }
    cv.dataset.drawn = '1';
    cv.dataset.gran = st.gran;
    cv.dataset.src = st.src;
    cv.dataset.points = String(series.list.length);
    cv.dataset.totalPhotos = String(series.total);
    if (st.gran === 'week') cv.dataset.weeks = String(series.list.length);
    renderChartSummary(series);
    updatePeriodTooltipState();
  }

  function drawPeriodLine(ctx, series, padL, padT, pw, ph, yOf, cssH, padB) {
    var list = series.list, N = list.length;
    if (!N) {
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(180,188,204,0.8)'; ctx.font = fnt(11, 600);
      ctx.fillText(srcLabel(series.src) + ' 데이터가 여기에 쌓여요', padL + pw / 2, padT + ph / 2);
      return;
    }
    var isWeek = series.gran === 'week';
    var stepX = N <= 1 ? 0 : pw / (N - 1);
    function xOf(i) { return padL + (N <= 1 ? pw / 2 : (i * stepX)); }
    // 막대: 구간 사진 장수
    var maxN = 1; list.forEach(function (m) { if (m.n > maxN) maxN = m.n; });
    var bw = Math.max(2, Math.min(14, (N > 1 ? stepX : pw / 14) * 0.62));
    list.forEach(function (m, i) {
      var h = (m.n / maxN) * ph * 0.30;
      ctx.fillStyle = (m.local && !m.insta) ? 'rgba(62,207,142,0.30)' : 'rgba(78,161,255,0.20)';
      ctx.fillRect(xOf(i) - bw / 2, padT + ph - h, bw, h);
    });
    // 선: 빈 구간(ord 간격 > 1)은 끊김
    var seg = [];
    function flush() {
      if (seg.length >= 2) {
        ctx.beginPath();
        seg.forEach(function (p, i) { if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
        ctx.strokeStyle = '#4EA1FF'; ctx.lineWidth = 2.2; ctx.lineJoin = 'round'; ctx.stroke();
        ctx.lineTo(seg[seg.length - 1].x, padT + ph); ctx.lineTo(seg[0].x, padT + ph); ctx.closePath();
        ctx.fillStyle = 'rgba(78,161,255,0.10)'; ctx.fill();
      }
      seg = [];
    }
    var pts = [];
    var prevOrd = null;
    list.forEach(function (m, i) {
      if (prevOrd != null && (m.ord - prevOrd) > 1) flush();
      prevOrd = m.ord;
      var p = { x: xOf(i), y: yOf(m.mean), m: m, i: i };
      seg.push(p); pts.push(p);
    });
    flush();
    st.geo.pts = pts;
    // 점 + 라벨
    var maxPt = pts.reduce(function (a, b) { return (a && a.m.mean >= b.m.mean) ? a : b; }, null);
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    var labelEvery = Math.max(1, Math.ceil(pts.length / (isWeek ? 5 : 7)));
    pts.forEach(function (p, k) {
      var isLast = k === pts.length - 1;
      var isFirst = k === 0;
      var isHover = (st.hoverIdx === p.i);
      var r = isHover ? 5.2 : 3.4;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      var col = p.m.local && !p.m.insta ? '#3ECF8E' : bandColor(p.m.mean);
      ctx.fillStyle = col; ctx.fill();
      ctx.strokeStyle = isHover ? '#FFFFFF' : 'rgba(10,12,16,0.95)'; ctx.lineWidth = isHover ? 1.8 : 1.4; ctx.stroke();
      var showLab = isLast || isFirst || p === maxPt || k % labelEvery === 0 || isHover;
      if (showLab) {
        ctx.font = fnt(isLast || p === maxPt ? 9.5 : 9, isLast || p === maxPt ? 700 : 400);
        var lab = (p.m.mean > 0 && series.gran === 'year' ? '+' : '') + fmtSigned(p.m.mean) + (isLast ? '점' : '');
        var tw = ctx.measureText(lab).width;
        var lx = Math.max(padL + tw / 2 + 1, Math.min(padL + pw - tw / 2 - 1, p.x));
        ctx.fillStyle = 'rgba(7,8,11,0.78)';
        ctx.fillRect(lx - tw / 2 - 2, p.y - 17, tw + 4, 11);
        ctx.fillStyle = p === maxPt ? '#9ED8FF' : 'rgba(235,240,248,0.95)';
        ctx.fillText(lab, lx, p.y - 7);
      }
    });
    // x 라벨
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(180,188,204,0.8)';
    ctx.font = fnt(8.5, 400);
    var step = Math.max(1, Math.ceil(N / (isWeek ? 5 : 7)));
    list.forEach(function (m, i) {
      if (i % step !== 0 && i !== N - 1) return;
      var lab = isWeek ? (m.key.slice(2, 4) + '.' + m.label.slice(0, 2)) : m.label.slice(2).replace('-', '.');
      var lx = Math.max(padL + (isWeek ? 14 : 12), Math.min(padL + pw - (isWeek ? 14 : 12), xOf(i)));
      ctx.fillText(lab, lx, padT + ph + 8);
    });
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(78,161,255,0.75)';
    ctx.font = fnt(8.5, 400);
    ctx.fillText((isWeek ? '막대 = 그 주 사진 장수 · ' : '막대 = 그 달 사진 장수 · ') + '최대 ' + maxN + '장 · ' + granLabel(series.gran) + ' ' + N + '구간', padL + 2, padT + ph + 21);
  }

  function drawYearBars(ctx, series, padL, padT, pw, ph, yOf) {
    var ys = series.list, n = ys.length;
    if (!n) return;
    var slot = pw / n, bw = Math.min(46, slot * 0.52);
    var zeroY = yOf(0);
    ys.forEach(function (y, i) {
      var cx = padL + slot * (i + 0.5);
      var yv = yOf(y.mean);
      var top = Math.min(yv, zeroY), h = Math.max(2, Math.abs(yv - zeroY));
      var col = y.local && !y.insta ? '#3ECF8E' : bandColor(y.mean);
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.9;
      roundRect(ctx, cx - bw / 2, top, bw, h, 4);
      ctx.fill();
      ctx.globalAlpha = 1;
      var p = { x: cx, y: yv, m: y, i: i };
      st.geo.pts.push(p);
      // 값 라벨
      ctx.font = fnt(11, 700);
      ctx.textAlign = 'center'; ctx.textBaseline = y.mean >= 0 ? 'bottom' : 'top';
      ctx.fillStyle = '#f2f4f8';
      ctx.fillText(fmtSigned(y.mean), cx, y.mean >= 0 ? top - 4 : top + h + 4);
      // 밴드명
      ctx.font = fnt(8.5, 400);
      ctx.textBaseline = y.mean >= 0 ? 'top' : 'bottom';
      ctx.fillStyle = col;
      ctx.fillText(bandName(y.mean), cx, y.mean >= 0 ? top + 3 : top + h - 3);
      // x 라벨
      ctx.textBaseline = 'top'; ctx.fillStyle = 'rgba(235,240,248,0.92)';
      ctx.font = fnt(10.5, 700);
      ctx.fillText(y.label, cx, padT + ph + 7);
      ctx.fillStyle = 'rgba(180,188,204,0.75)';
      ctx.font = fnt(8.5, 400);
      ctx.fillText(y.n + '장', cx, padT + ph + 20);
    });
    // 0선
    ctx.strokeStyle = 'rgba(160,170,190,0.35)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(padL, Math.round(zeroY) + 0.5); ctx.lineTo(padL + pw, Math.round(zeroY) + 0.5); ctx.stroke();
  }

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /* ---- v9: 그래프 요약 · 구간별 데이터 표 · 툴팁 ---- */

  function localFallbackNote() {
    if (st.src === 'insta' || !st.local.length) return '';
    var noExif = st.local.filter(function (l) { return l.takenSrc !== 'exif'; }).length;
    if (!noExif) return '';
    var mtime = st.local.filter(function (l) { return l.takenSrc === 'mtime'; }).length;
    var imp = noExif - mtime;
    var bits = [];
    if (mtime) bits.push('파일 수정일 ' + mtime + '장');
    if (imp) bits.push('가져온 시각 ' + imp + '장');
    return ' · EXIF 촬영일시 없는 내 사진 ' + noExif + '장은 ' + bits.join(' / ') + '으로 표시';
  }

  function renderChartSummary(series) {
    if (!st.dom.iaChartSummary) return;
    var c = srcCounts(series.src);
    var list = series.list;
    var last = list.length ? list[list.length - 1] : null;
    var parts = [];
    parts.push('소스 ' + srcLabel(series.src) + (series.src === 'all' ? ' (인스타 ' + c.insta + '장 + 내 사진 ' + c.local + '장 = ' + c.total + '장)' : ' ' + c.total + '장'));
    parts.push(granLabel(series.gran) + ' ' + list.length + '개 구간' + (series.meanAll != null ? ' · 전체 평균 ' + fmtSigned(series.meanAll) + '점' : ''));
    if (last) parts.push('최근 ' + (series.gran === 'week' ? last.key + ' (' + last.label + ')' : last.label) + ' 평균 ' + fmtSigned(last.mean) + '점 · ' + last.n + '장');
    st.dom.iaChartSummary.textContent = parts.join(' · ') + localFallbackNote();
  }

  function renderPeriodTable() {
    var box = st.dom.iaPeriodTable; if (!box || !st.seed) return;
    var series = st.lastSeries && st.lastSeries.gran === st.gran && st.lastSeries.src === st.src ? st.lastSeries : buildSeries(st.gran, st.src);
    var list = series.list;
    var h = '<thead><tr><th>구간</th><th>평균</th><th>장수</th><th>최고</th><th>최저</th><th>인스타</th><th>내 사진</th></tr></thead><tbody>';
    for (var i = list.length - 1; i >= 0; i--) {
      var m = list[i];
      var col = m.local && !m.insta ? '#3ECF8E' : bandColor(m.mean);
      h += '<tr' + (st.hoverIdx === i ? ' class="is-selected"' : '') + ' data-period="' + esc(m.key) + '">' +
        '<td class="mono">' + esc(m.key) + (st.gran === 'week' ? ' <span style="color:var(--faint)">(' + esc(m.label) + ')</span>' : (st.gran === 'month' ? ' <span style="color:var(--faint)">' + pad2(Number(String(m.key).slice(5, 7))) + '월</span>' : '년')) + '</td>' +
        '<td class="mean mono" style="color:' + col + '">' + fmtSigned(m.mean) + '</td>' +
        '<td class="mono">' + m.n + '</td>' +
        '<td class="mono">' + fmtSigned(m.mx) + '</td>' +
        '<td class="mono">' + fmtSigned(m.mn) + '</td>' +
        '<td class="mono">' + m.insta + '</td>' +
        '<td class="mono">' + m.local + '</td>' +
        '</tr>';
    }
    if (!list.length) h += '<tr><td colspan="7">데이터가 없어요</td></tr>';
    box.innerHTML = h + '</tbody>';
    if (st.dom.iaPeriodSummary) st.dom.iaPeriodSummary.textContent = granLabel(series.gran) + ' ' + list.length + '구간 · ' + series.total + '장' + (series.meanAll != null ? ' · 평균 ' + fmtSigned(series.meanAll) + '점' : '');
  }

  function showTipForIndex(idx) {
    var tip = st.dom.iaTip, cv = st.dom.iaChart;
    if (!tip || !cv || !st.geo) return;
    if (idx < 0 || idx >= st.geo.pts.length) { tip.hidden = true; return; }
    var p = st.geo.pts[idx];
    var m = p.m;
    var title = st.geo.gran === 'week' ? (m.key + ' (' + m.label + ')') : (st.geo.gran === 'year' ? m.key + '년' : m.key);
    var detail = '평균 ' + fmtSigned(m.mean) + '점 · ' + m.n + '장' + (m.insta && m.local ? ' (인스타 ' + m.insta + ' + 내 사진 ' + m.local + ')' : '');
    tip.innerHTML = '<b>' + esc(title) + '</b><br>' + esc(detail) + ' · 최고 ' + fmtSigned(m.mx) + ' / 최저 ' + fmtSigned(m.mn);
    tip.hidden = false;
    var wrapW = st.geo.cssW || (cv.parentElement ? cv.parentElement.clientWidth : 344);
    var tw = tip.offsetWidth || 180;
    var left = Math.max(tw / 2 + 2, Math.min(wrapW - tw / 2 - 2, p.x));
    tip.style.left = left + 'px';
    tip.style.top = Math.max(50, p.y - 4) + 'px';
  }

  function updatePeriodTooltipState() {
    var tip = st.dom.iaTip; if (tip) tip.hidden = true;
  }

  function onChartPointer(ev) {
    if (!st.geo || !st.geo.pts.length || !st.dom.iaChart) return;
    var cv = st.dom.iaChart, rect = cv.getBoundingClientRect();
    var x = (ev.clientX != null ? ev.clientX : (ev.touches && ev.touches[0] ? ev.touches[0].clientX : 0)) - rect.left;
    var y = (ev.clientY != null ? ev.clientY : (ev.touches && ev.touches[0] ? ev.touches[0].clientY : 0)) - rect.top;
    if (x < st.geo.padL - 12 || x > st.geo.padL + st.geo.pw + 12 || y < 0 || y > cv.clientHeight) { hideChartTip(); return; }
    var best = -1, bestD = 1e9;
    for (var i = 0; i < st.geo.pts.length; i++) {
      var d = Math.abs(st.geo.pts[i].x - x);
      if (d < bestD) { bestD = d; best = i; }
    }
    if (best < 0 || bestD > 26) { hideChartTip(); return; }
    if (st.hoverIdx !== best) {
      st.hoverIdx = best;
      drawGrowth();
      renderPeriodTable();
    }
    showTipForIndex(best);
  }
  function hideChartTip() {
    if (st.hoverIdx !== -1) { st.hoverIdx = -1; drawGrowth(); renderPeriodTable(); }
    if (st.dom.iaTip) st.dom.iaTip.hidden = true;
  }

  /* ---------------------------------------------------------------- */
  /* yearly bars (HTML)                                                */
  /* ---------------------------------------------------------------- */

  function renderYearBars() {
    var box = st.dom.iaYearBars; if (!box || !st.seed) return;
    var maxAbs = 200;
    var h = '';
    st.seed.yearly.forEach(function (y) {
      var col = bandColor(y.mean);
      var pct = Math.max(4, Math.abs(y.mean) / maxAbs * 100);
      h += '<div class="ia-ybar">' +
        '<div class="ia-ybar-head"><span class="ia-ybar-year mono">' + y.y + '</span>' +
        '<span class="ia-ybar-score mono" style="color:' + col + '">' + fmtSigned(y.mean) + '</span>' +
        '<span class="ia-ybar-band" style="color:' + col + '">' + esc(bandName(y.mean)) + '</span>' +
        '<span class="ia-ybar-meta mono">' + y.po + '개 · ' + y.n + '장 · 잘 찍는다 이상 ' + y.ok + '%</span></div>' +
        '<div class="ia-ybar-track"><div class="ia-ybar-fill" style="width:' + pct.toFixed(1) + '%;background:' + col + '"></div></div>' +
        '<div class="ia-ybar-foot mono">최고 ' + fmt1(y.mx) + ' · 최저 ' + fmt1(y.mn) + ' · 중앙 ' + fmt1(y.med) + ' · 게시물 가중 ' + fmtSigned(y.pw) + '</div>' +
        '</div>';
    });
    box.innerHTML = h;
  }

  /* ---------------------------------------------------------------- */
  /* 12-band histogram                                                 */
  /* ---------------------------------------------------------------- */

  function distData() {
    var s = st.seed;
    if (st.distYear === 'all') return { arr: s.dist, total: s.photos.length, label: '전체 723장' };
    var y = s.yearly.filter(function (v) { return v.y === st.distYear; })[0];
    if (!y) return { arr: s.dist, total: s.photos.length, label: '전체 723장' };
    return { arr: y.dist, total: y.n, label: y.y + '년 ' + y.n + '장' };
  }

  function drawHist() {
    var cv = st.dom.iaHist; if (!cv || !st.seed) return;
    var rect = cv.getBoundingClientRect();
    var cssW = Math.max(280, Math.round(rect.width || 344));
    if (rect.width === 0) cssW = 344;
    var cssH = 208;
    var dpr = Math.min(2, root.devicePixelRatio || 1);
    cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr);
    cv.style.height = cssH + 'px';
    var ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    var d = distData(), arr = d.arr, bs = bands();
    var maxV = 1; arr.forEach(function (v) { if (v > maxV) maxV = v; });
    var padL = 20, padR = 20, padT = 16, padB = 58;
    var pw = cssW - padL - padR, ph = cssH - padT - padB;
    var slot = pw / bs.length, bw = Math.min(22, slot * 0.68);
    ctx.strokeStyle = 'rgba(160,170,190,0.18)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(padL, padT + ph + 0.5); ctx.lineTo(padL + pw, padT + ph + 0.5); ctx.stroke();
    bs.forEach(function (b, i) {
      var v = arr[i] || 0;
      var cx = padL + slot * (i + 0.5);
      var h = Math.max(v ? 2 : 0, (v / maxV) * ph);
      if (h > 0) {
        ctx.fillStyle = b.c; ctx.globalAlpha = 0.92;
        roundRect(ctx, cx - bw / 2, padT + ph - h, bw, h, 3); ctx.fill();
        ctx.globalAlpha = 1;
      }
      if (v > 0) {
        ctx.font = fnt(9.5, 700);
        ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        ctx.fillStyle = 'rgba(242,244,248,0.95)';
        ctx.fillText(String(v), cx, padT + ph - h - 2);
      }
      ctx.save();
      ctx.translate(cx, padT + ph + 5);
      ctx.rotate(-Math.PI / 4.2);
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.font = fnt(8.5, 400);
      ctx.fillStyle = b.c;
      ctx.fillText(b.n.replace('하이 아마추어 ', '하이·'), 0, 0);
      ctx.restore();
    });
    ctx.font = fnt(8.5, 400); ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(155,163,180,0.85)';
    ctx.fillText(d.label + ' · 25점 간격 12단계 분포', 8, 2);
    cv.dataset.drawn = '1';
    cv.dataset.total = String(d.total);
  }

  function renderDistYears() {
    var box = st.dom.iaDistYears; if (!box || !st.seed) return;
    var items = [{ k: 'all', t: '전체' }].concat(st.seed.yearly.map(function (y) { return { k: y.y, t: y.y }; }));
    box.innerHTML = items.map(function (it) {
      return '<button type="button" class="chip' + (st.distYear === it.k ? ' is-on' : '') + '" data-dy="' + it.k + '" aria-pressed="' + (st.distYear === it.k ? 'true' : 'false') + '">' + it.t + '</button>';
    }).join('');
  }

  /* ---------------------------------------------------------------- */
  /* top works                                                         */
  /* ---------------------------------------------------------------- */

  function renderTopWorks() {
    var box = st.dom.iaTopWorks; if (!box || !st.seed) return;
    var list = st.seed.topWorks.slice(0, 12);
    var h = '';
    list.forEach(function (w) {
      var col = bandColor(w.sc);
      h += '<article class="ia-top-card">' +
        '<div class="ia-top-rank mono">' + w.r + '</div>' +
        '<div class="ia-top-body">' +
        '<p class="ia-top-line"><span class="ia-top-score mono" style="color:' + col + '">' + fmt1(w.sc) + '</span>' +
        '<span class="ia-top-band" style="color:' + col + '">' + esc(bandName(w.sc)) + '</span>' +
        '<span class="ia-top-date mono">' + w.d + '</span></p>' +
        '<p class="ia-top-note">' + esc(w.note) + '</p>' +
        '<p class="ia-top-meta mono">#' + w.i + ' · ' + esc(w.c) + ' s' + w.s + ' · 25점 간격 ' + bandRange(bands()[bandIdxOf(w.sc)]) + '점</p>' +
        '</div>' +
        '<a class="ia-ext-link" href="https://www.instagram.com/p/' + esc(w.c) + '/" rel="noopener noreferrer" aria-label="인스타 게시물 열기 · ' + esc(w.c) + ' s' + w.s + '"><svg class="ic" aria-hidden="true"><use href="#glyph-arrow-up-right"></use></svg></a>' +
        '</article>';
    });
    box.innerHTML = h;
  }

  /* ---------------------------------------------------------------- */
  /* story / strengths / month notes                                   */
  /* ---------------------------------------------------------------- */

  function renderStory() {
    var box = st.dom.iaStory; if (!box || !st.seed) return;
    var h = '';
    st.seed.story.forEach(function (it, i) {
      h += '<div class="ia-story-item">' +
        '<div class="ia-story-no mono">' + (i + 1) + '</div>' +
        '<div class="ia-story-body"><p class="ia-story-t">' + esc(it.t) + '</p>' +
        (it.meta ? '<p class="ia-story-meta mono">' + esc(it.meta) + '</p>' : '') +
        '<p class="ia-story-x">' + esc(it.x) + '</p></div></div>';
    });
    if (st.seed.gear && st.seed.gear.length) {
      h += '<div class="ia-gear"><p class="ia-sub-h">장비 타임라인</p><ul class="ia-gear-list">';
      st.seed.gear.forEach(function (g) {
        h += '<li><span class="mono">' + esc(g.when) + '</span> ' + esc(g.what) + '</li>';
      });
      h += '</ul></div>';
    }
    box.innerHTML = h;
  }

  function renderSWI() {
    var box = st.dom.iaSwi; if (!box || !st.seed) return;
    function col(title, cls, arr) {
      return '<div class="ia-swi-col ' + cls + '"><p class="ia-sub-h">' + title + '</p><ol>' +
        arr.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ol></div>';
    }
    box.innerHTML = col('강점', 'good', st.seed.strengths) + col('보완점', 'warn', st.seed.improvements) + col('다음 단계 제안 (140점 기준)', 'next', st.seed.nextSteps);
  }

  function renderMonthNotes() {
    var box = st.dom.iaMonthNotes; if (!box || !st.seed) return;
    var h = '';
    st.seed.months.forEach(function (m) {
      var note = st.seed.monthNotes[m.m];
      if (!note && m.mean == null) return;
      var col = m.mean != null ? bandColor(m.mean) : '#737B8D';
      h += '<div class="ia-mn">' +
        '<div class="ia-mn-head"><span class="ia-mn-m mono">' + m.m + '</span>' +
        (m.mean != null ? '<span class="ia-mn-score mono" style="color:' + col + '">' + fmtSigned(m.mean) + '</span>' : '<span class="ia-mn-score mono">—</span>') +
        (m.mean != null ? '<span class="ia-mn-band" style="color:' + col + '">' + esc(bandName(m.mean)) + '</span>' : '') +
        '<span class="ia-mn-n mono">' + m.po + '개 · ' + m.n + '장</span></div>';
      if (note) {
        if (note.s) h += '<p class="ia-mn-s"><b>강점</b> ' + esc(note.s) + '</p>';
        if (note.b) h += '<p class="ia-mn-b"><b>보완</b> ' + esc(note.b) + '</p>';
        if (note.t) h += '<p class="ia-mn-t mono">대표작 ' + esc(note.t) + '</p>';
      }
      h += '</div>';
    });
    box.innerHTML = h || '<p class="rec-empty">월별 메모가 없어요.</p>';
  }

  /* ---------------------------------------------------------------- */
  /* photo lists (인스타 723장 + v9 내 사진 병합)                         */
  /* ---------------------------------------------------------------- */

  function mergedListFor(src) {
    var out = [];
    if (src !== 'local' && st.seed && st.seed.photos) {
      st.seed.photos.forEach(function (p) { out.push(p); });
    }
    if (src !== 'insta') {
      st.local.forEach(function (l) { out.push(l); });
    }
    return out;
  }

  function filterSort(photos, year, sort) {
    var arr = photos.filter(function (p) { return year === 'all' || p.d.indexOf(year) === 0; });
    arr.sort(function (a, b) {
      if (sort === 'date_asc') return a.d.localeCompare(b.d) || ((a.tm || a.i || 0) - (b.tm || b.i || 0));
      if (sort === 'sc_desc') return (b.sc - a.sc) || a.d.localeCompare(b.d);
      if (sort === 'sc_asc') return (a.sc - b.sc) || a.d.localeCompare(b.d);
      return b.d.localeCompare(a.d) || ((b.tm || b.i || 0) - (a.tm || a.i || 0));
    });
    return arr;
  }

  function srcBadgeOf(l) {
    if (l.takenSrc === 'exif') return '<span class="ia-src-badge">내 사진 · EXIF</span>';
    if (l.takenSrc === 'mtime') return '<span class="ia-src-badge is-mtime">내 사진 · 파일 수정일</span>';
    return '<span class="ia-src-badge is-imported">내 사진 · 가져온 시각</span>';
  }

  function rowHtmlLocal(p, idx) {
    var bs = bands(), b = bs[p.b] || bs[0];
    var ratio = p.w && p.h ? (p.w >= p.h ? (p.w / p.h).toFixed(2) + ':1 가로' : (p.h / p.w).toFixed(2) + ':1 세로') : '';
    var envTxt = (p.env && p.env.length) ? p.env.join(' · ') : (p.envSummary || '');
    var mapA = p.gps && p.gps.mapsUrl
      ? '<a class="ia-ext-link" href="' + esc(p.gps.mapsUrl) + '" rel="noopener noreferrer" aria-label="촬영 위치 지도 열기 · ' + esc(p.name) + '"><svg class="ic" aria-hidden="true"><use href="#glyph-arrow-up-right"></use></svg></a>'
      : '<span class="ia-ext-link is-empty" aria-hidden="true"></span>';
    return '<div class="ia-row is-local" data-local-id="' + esc(p.id) + '">' +
      '<div class="ia-row-score mono" style="color:' + b.c + '"><span class="ia-row-num">' + fmtSigned(p.sc) + '</span><span class="ia-row-band" style="color:' + b.c + '">' + esc(b.n) + '</span></div>' +
      '<div class="ia-row-main">' +
      '<p class="ia-row-top"><span class="ia-row-date mono">' + esc(p.d) + '</span>' + srcBadgeOf(p) +
      '<span class="ia-row-code mono">' + esc(p.name) + '</span></p>' +
      (p.dateTimeText ? '<p class="ia-row-cap">촬영 ' + esc(p.dateTimeText) + (p.takenSrc !== 'exif' ? ' (EXIF 없음 → 대체 시각)' : '') + '</p>' : '') +
      '<p class="ia-row-meta mono">' + (p.w && p.h ? (p.w + '×' + p.h + (ratio ? ' · ' + ratio : '') + ' · ') : '') + '원점수 ' + Math.round(p.scRaw) + '점 ×3−100 → ' + fmtSigned(p.sc) + '점</p>' +
      (envTxt ? '<p class="ia-row-tip"><b>촬영 환경</b> ' + esc(envTxt) + '</p>' : '') +
      (p.gps ? '<p class="ia-row-meta mono">GPS ' + esc(p.gps.latText + ', ' + p.gps.lonText) + '</p>' : '') +
      '</div>' + mapA + '</div>';
  }

  function rowHtml(p, idx) {
    if (p.local) return rowHtmlLocal(p, idx);
    var bs = bands(), b = bs[p.b] || bs[0];
    var ratio = p.w && p.h ? (p.w >= p.h ? (p.w / p.h).toFixed(2) + ':1 가로' : (p.h / p.w).toFixed(2) + ':1 세로') : '';
    return '<div class="ia-row" data-i="' + p.i + '">' +
      '<div class="ia-row-score mono" style="color:' + b.c + '"><span class="ia-row-num">' + fmt1(p.sc) + '</span><span class="ia-row-band" style="color:' + b.c + '">' + esc(b.n) + '</span></div>' +
      '<div class="ia-row-main">' +
      '<p class="ia-row-top"><span class="ia-row-no mono">#' + p.i + '</span><span class="ia-row-date mono">' + p.d + '</span>' +
      '<span class="ia-row-code mono">' + esc(p.c) + ' s' + p.s + '</span></p>' +
      (p.cap ? '<p class="ia-row-cap">' + esc(p.cap) + '</p>' : '') +
      '<p class="ia-row-meta mono">' + p.w + '×' + p.h + (ratio ? ' · ' + ratio : '') + '</p>' +
      (p.tp ? '<p class="ia-row-tip"><b>보완</b> ' + esc(p.tp) + '</p>' : '') +
      '</div>' +
      '<a class="ia-ext-link" href="https://www.instagram.com/p/' + esc(p.c) + '/" rel="noopener noreferrer" aria-label="인스타 게시물 열기 · ' + esc(p.c) + ' s' + p.s + '"><svg class="ic" aria-hidden="true"><use href="#glyph-arrow-up-right"></use></svg></a>' +
      '</div>';
  }

  function renderList(which) {
    var key = which === 'rec' ? 'rec' : 'il';
    var s = st[key];
    var rootEl = which === 'rec' ? st.dom.iaRecList : st.dom.iaList;
    if (!rootEl || !st.seed) return;
    var arr = filterSort(mergedListFor(st.src), s.year, s.sort);
    var shown = arr.slice(0, s.limit);
    rootEl.innerHTML = shown.map(rowHtml).join('');
    var totalN = mergedListFor(st.src).filter(function (p) { return s.year === 'all' || p.d.indexOf(s.year) === 0; }).length;
    if (which === 'rec') {
      if (st.dom.iaRecCount) st.dom.iaRecCount.textContent = srcLabel(st.src) + ' · ' + (s.year === 'all' ? '전체 ' : s.year + '년 ') + totalN + '장 중 ' + shown.length + '장 표시';
      if (st.dom.iaRecMore) {
        st.dom.iaRecMore.hidden = shown.length >= totalN;
        st.dom.iaRecMore.textContent = '더 보기 (+' + PAGE_REC + '장 · 남은 ' + Math.max(0, totalN - shown.length) + '장)';
      }
      renderYearChips('rec');
    } else {
      if (st.dom.iaListTitle) st.dom.iaListTitle.textContent = st.src === 'insta' ? '@latioght 사진 목록' : (st.src === 'local' ? '내 사진 (EXIF) 목록' : '전체 사진 목록 (인스타 + 내 사진)');
      if (st.dom.iaListCount) st.dom.iaListCount.textContent = shown.length + ' / ' + totalN + '장';
      if (st.dom.iaMore) {
        st.dom.iaMore.hidden = shown.length >= totalN;
        st.dom.iaMore.textContent = '사진 더 보기 (+' + PAGE_INSTA + '장 · 남은 ' + Math.max(0, totalN - shown.length) + '장)';
      }
      renderYearChips('il');
    }
  }

  function renderYearChips(which) {
    var rootEl = which === 'rec' ? st.dom.iaRecYears : st.dom.iaYearChips;
    if (!rootEl || !st.seed) return;
    var s = st[which === 'rec' ? 'rec' : 'il'];
    var all = mergedListFor(st.src);
    var counts = {};
    all.forEach(function (p) { var y = String(p.d).slice(0, 4); counts[y] = (counts[y] || 0) + 1; });
    var years = Object.keys(counts).sort();
    var items = [{ k: 'all', t: '전체', n: all.length }].concat(years.map(function (y) { return { k: y, t: y, n: counts[y] }; }));
    rootEl.innerHTML = items.map(function (it) {
      return '<button type="button" class="chip' + (s.year === it.k ? ' is-on' : '') + '" data-year="' + it.k + '" data-which="' + which + '" aria-pressed="' + (s.year === it.k ? 'true' : 'false') + '">' + it.t + ' <span class="cnt">' + it.n + '</span></button>';
    }).join('');
  }

  /* ---------------------------------------------------------------- */
  /* source / gran toggles                                             */
  /* ---------------------------------------------------------------- */

  function renderSourceToggle() {
    [st.dom.iaSource, st.dom.iaRecSource].forEach(function (box) {
      if (!box) return;
      Array.prototype.forEach.call(box.querySelectorAll('[data-src]'), function (b) {
        var on = b.dataset.src === st.src;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    });
  }
  function renderGranToggle() {
    if (!st.dom.iaGran) return;
    Array.prototype.forEach.call(st.dom.iaGran.querySelectorAll('[data-gran]'), function (b) {
      var on = b.dataset.gran === st.gran;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }
  function setSrc(src) {
    st.src = (src === 'insta' || src === 'local') ? src : 'all';
    st.hoverIdx = -1;
    renderSourceToggle();
    drawGrowth();
    renderPeriodTable();
    renderList('il');
    renderList('rec');
    updateTabCount();
  }
  function updateTabCount() {
    var c = srcCounts(st.src);
    var tc = $('instaTabCount');
    if (tc) tc.textContent = String((st.src === 'insta' ? st.seed.photos.length : c.total));
    var rp = $('recPill');
    if (rp) rp.textContent = (st.seed.photos.length + st.local.length) + '장';
  }

  /* ---------------------------------------------------------------- */
  /* init / events                                                     */
  /* ---------------------------------------------------------------- */

  function ids() {
    return ['homeInstaCard', 'hiCount', 'hiScore', 'hiBand', 'hiSub', 'hiLine', 'hiSpark', 'hiGo',
      'iaHero', 'iaGran', 'iaSource', 'iaChart', 'iaChartSummary', 'iaTip', 'iaPeriodBox', 'iaPeriodSummary', 'iaPeriodTable',
      'iaYearBars', 'iaDistYears', 'iaHist', 'iaTopWorks', 'iaStory', 'iaSwi', 'iaMonthNotes',
      'iaYearChips', 'iaList', 'iaListTitle', 'iaListCount', 'iaMore', 'iaSort',
      'iaRecSource', 'iaRecYears', 'iaRecList', 'iaRecCount', 'iaRecMore', 'iaRecSort'];
  }

  function bind() {
    var d = st.dom;
    if (d.hiGo) d.hiGo.addEventListener('click', function () {
      if (root.PSApp && root.PSApp.switchTab) root.PSApp.switchTab('insta');
    });
    if (d.iaGran) d.iaGran.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-gran]') : null;
      if (!b) return;
      var g = b.dataset.gran;
      st.gran = (g === 'year' || g === 'week') ? g : 'month';
      st.hoverIdx = -1;
      renderGranToggle();
      drawGrowth();
      renderPeriodTable();
    });
    function srcClick(ev) {
      var b = ev.target.closest ? ev.target.closest('[data-src]') : null;
      if (!b) return;
      setSrc(b.dataset.src);
    }
    if (d.iaSource) d.iaSource.addEventListener('click', srcClick);
    if (d.iaRecSource) d.iaRecSource.addEventListener('click', srcClick);
    if (d.iaChart) {
      d.iaChart.addEventListener('pointermove', onChartPointer);
      d.iaChart.addEventListener('pointerdown', onChartPointer);
      d.iaChart.addEventListener('pointerleave', hideChartTip);
      d.iaChart.addEventListener('click', onChartPointer);
    }
    if (d.iaDistYears) d.iaDistYears.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-dy]') : null;
      if (!b) return;
      st.distYear = b.dataset.dy || 'all';
      renderDistYears(); drawHist();
    });
    function yearClick(ev) {
      var b = ev.target.closest ? ev.target.closest('[data-year]') : null;
      if (!b) return;
      var which = b.dataset.which === 'rec' ? 'rec' : 'il';
      st[which].year = b.dataset.year || 'all';
      st[which].limit = which === 'rec' ? PAGE_REC : PAGE_INSTA;
      renderList(which);
    }
    if (d.iaRecYears) d.iaRecYears.addEventListener('click', yearClick);
    if (d.iaYearChips) d.iaYearChips.addEventListener('click', yearClick);
    if (d.iaRecSort) d.iaRecSort.addEventListener('change', function () { st.rec.sort = d.iaRecSort.value; st.rec.limit = PAGE_REC; renderList('rec'); });
    if (d.iaSort) d.iaSort.addEventListener('change', function () { st.il.sort = d.iaSort.value; st.il.limit = PAGE_INSTA; renderList('il'); });
    if (d.iaRecMore) d.iaRecMore.addEventListener('click', function () { st.rec.limit += PAGE_REC; renderList('rec'); });
    if (d.iaMore) d.iaMore.addEventListener('click', function () { st.il.limit += PAGE_INSTA; renderList('il'); });
    root.addEventListener('resize', function () {
      if (st.dom.viewInsta && !st.dom.viewInsta.hidden) { drawGrowth(); drawHist(); }
    });
  }

  function refreshLocal() {
    var arr = [];
    try { arr = (root.PSApp && root.PSApp.getLocalRecords) ? root.PSApp.getLocalRecords() : []; } catch (e) { arr = []; }
    st.local = (arr || []).map(function (l) {
      var sc = Math.round(((Number(l.total) || 0) * 3 - 100) * 10) / 10;
      return {
        local: true, id: l.id, d: l.taken || isoDayOfMs(l.takenMs), tm: l.takenMs || 0,
        sc: sc, scRaw: Number(l.total) || 0, grade: l.grade || '',
        name: l.name || '', env: l.env || [], envSummary: l.envSummary || '', gps: l.gps || null,
        takenSrc: l.takenSrc || 'imported', dateTimeText: l.dateTimeText || '',
        w: l.w || 0, h: l.h || 0, b: bandIdxOf(sc), albums: l.albums || []
      };
    });
    if (!st.inited) return;
    st.lastSeries = null;
    drawGrowth();
    renderPeriodTable();
    renderList('il');
    renderList('rec');
    updateTabCount();
  }

  var api = {
    init: function (opts) {
      if (st.inited) return;
      st.inited = true;
      var all = ids();
      all.forEach(function (id) { st.dom[id] = $(id); });
      st.dom.viewInsta = $('viewInsta'); st.dom.viewRecords = $('viewRecords');
      st.seed = loadSeed();
      if (!st.seed) { if (root.console) console.warn('PSInstaSeed missing'); return; }
      themeBands();
      bind();
      renderHome();
      renderHero();
      renderYearBars();
      renderDistYears();
      renderTopWorks();
      renderStory();
      renderSWI();
      renderMonthNotes();
      renderSourceToggle();
      renderGranToggle();
      refreshLocal();
      renderList('il');
      renderList('rec');
      updateTabCount();
      // 인스타 캔버스는 탭이 보일 때 그렇게 그린다 (숨김 상태 width=0 대비)
      drawGrowth();
      drawHist();
      renderPeriodTable();
      persistSeedIfAbsent();
    },
    onShow: function () {
      if (!st.seed) return;
      drawGrowth();
      drawHist();
      renderPeriodTable();
      if (!st.drawn.spark) drawSpark();
    },
    refreshLocal: refreshLocal,
    renderRecords: function () { if (st.seed) renderList('rec'); },
    photoCount: function () { return st.seed ? st.seed.photos.length : 0; },
    localCount: function () { return st.local.length; },
    totalCount: function () { return (st.seed ? st.seed.photos.length : 0) + st.local.length; },
    seed: function () { return st.seed; },
    source: function () { return st.source; },
    series: function (gran, src) { return buildSeries(gran || st.gran, src || st.src); },
    setGran: function (g) { st.gran = (g === 'year' || g === 'week') ? g : 'month'; st.hoverIdx = -1; renderGranToggle(); drawGrowth(); renderPeriodTable(); },
    setSrc: setSrc,
    _state: st,
    _draw: function () { drawGrowth(); drawHist(); drawSpark(); }
  };
  root.PSInstaAnalysis = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
