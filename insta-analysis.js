/* PhotoInstaAnalysis v6 — @latioght 인스타 723장 내장 분석 + 실력 성장 그래프 + 사진 기록.
 *
 * 데이터 출처: PSInstaSeed(insta-seed.js) ← downloads/latioght-full/scores_summary.json
 *   - 게시물 194개 / 사진 슬라이드 723장 (2023-06-30 ~ 2026-11-13)
 *   - 채점 스케일 -100 ~ 200점 (3배 확장, 25점 간격 12단계)
 * 앱 시작 시 서버 DB(미니앱 state = localStorage 'ps:insta:seed:v6')에서 자동 로드 →
 * 없으면 내장 시드로 즉시 표시 → 없을 때만 서버 DB에 시드를 기록한다.
 */
(function (root) {
  'use strict';

  var SEED_KEY = 'insta:seed:v6';      // localStorage prefix 'ps:' 붙음 (app.js LS)
  var LS_PREFIX = 'ps:';
  var PAGE_REC = 60;                    // 기록 탭 페이지 크기
  var PAGE_INSTA = 40;                  // 인사타 탭 사진 목록 페이지 크기

  var st = {
    seed: null, source: 'seed', inited: false,
    gran: 'month', distYear: 'all',
    rec: { year: 'all', sort: 'date_desc', limit: PAGE_REC },
    il: { year: 'all', sort: 'date_desc', limit: PAGE_INSTA },
    dom: {},
    drawn: { growth: false, hist: false, spark: false }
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
  /* seed load / persist                                               */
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
  /* growth chart (월별 42개월 곡선 / 연별 막대)                           */
  /* ---------------------------------------------------------------- */

  function drawGrowth() {
    var cv = st.dom.iaChart; if (!cv || !st.seed) return;
    var s = st.seed;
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
    ctx.font = '9px Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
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
      ctx.font = '9px Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
      var tw = ctx.measureText(g.t).width;
      ctx.fillStyle = 'rgba(7,8,11,0.72)';
      ctx.fillRect(padL + 2, gy - 12, tw + 5, 11);
      ctx.fillStyle = g.c;
      ctx.fillText(g.t, padL + 4, gy - 2);
    });

    if (st.gran === 'year') {
      drawYearBars(ctx, s, padL, padT, pw, ph, yOf, YMAX, YMIN);
    } else {
      drawMonthLine(ctx, s, padL, padT, pw, ph, yOf, cssH, padB);
    }
    cv.dataset.drawn = '1';
    cv.dataset.gran = st.gran;
    cv.dataset.points = st.gran === 'year' ? String(s.yearly.length) : String(s.months.filter(function (m) { return m.mean != null; }).length);
  }

  function drawMonthLine(ctx, s, padL, padT, pw, ph, yOf, cssH, padB) {
    var ms = s.months, N = ms.length;
    function xOf(i) { return padL + (N <= 1 ? pw / 2 : (i / (N - 1)) * pw); }
    // 막대: 그 달 사진 장수
    var maxN = 1; ms.forEach(function (m) { if (m.n > maxN) maxN = m.n; });
    var bw = Math.max(2, (pw / N) * 0.62);
    ms.forEach(function (m, i) {
      if (!m.n) return;
      var h = (m.n / maxN) * ph * 0.30;
      ctx.fillStyle = 'rgba(78,161,255,0.20)';
      ctx.fillRect(xOf(i) - bw / 2, padT + ph - h, bw, h);
    });
    // 선: 빈 달은 끊김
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
    ms.forEach(function (m, i) {
      if (m.mean == null) { flush(); return; }
      var p = { x: xOf(i), y: yOf(m.mean), m: m, i: i };
      seg.push(p); pts.push(p);
    });
    flush();
    // 점 + 라벨
    var maxPt = pts.reduce(function (a, b) { return (a && a.m.mean >= b.m.mean) ? a : b; }, null);
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    pts.forEach(function (p, k) {
      ctx.beginPath(); ctx.arc(p.x, p.y, 3.4, 0, Math.PI * 2);
      ctx.fillStyle = bandColor(p.m.mean); ctx.fill();
      ctx.strokeStyle = 'rgba(10,12,16,0.95)'; ctx.lineWidth = 1.4; ctx.stroke();
      var isLast = k === pts.length - 1;
      var isFirst = k === 0;
      if (isLast || isFirst || p === maxPt || k % 6 === 0) {
        ctx.font = (isLast || p === maxPt ? '700 9.5px' : '9px') + ' Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
        var lab = Math.round(p.m.mean) + (isLast ? '점' : '');
        var tw = ctx.measureText(lab).width;
        var lx = Math.max(padL + tw / 2 + 1, Math.min(padL + pw - tw / 2 - 1, p.x));
        ctx.fillStyle = 'rgba(7,8,11,0.78)';
        ctx.fillRect(lx - tw / 2 - 2, p.y - 17, tw + 4, 11);
        ctx.fillStyle = p === maxPt ? '#9ED8FF' : 'rgba(235,240,248,0.95)';
        ctx.fillText(lab, lx, p.y - 7);
      }
    });
    // x 라벨 (연.월)
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(180,188,204,0.8)';
    ctx.font = '8.5px Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
    var step = Math.max(1, Math.ceil(N / 7));
    ms.forEach(function (m, i) {
      if (i % step !== 0 && i !== N - 1) return;
      var lab = m.m.slice(2).replace('-', '.');
      var lx = Math.max(padL + 12, Math.min(padL + pw - 12, xOf(i)));
      ctx.fillText(lab, lx, padT + ph + 8);
    });
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(78,161,255,0.75)';
    ctx.font = '8.5px Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
    ctx.fillText('막대 = 그 달 사진 장수(최대 ' + maxN + '장)', padL + 2, padT + ph + 21);
  }

  function drawYearBars(ctx, s, padL, padT, pw, ph, yOf, YMAX, YMIN) {
    var ys = s.yearly, n = ys.length;
    var slot = pw / n, bw = Math.min(46, slot * 0.52);
    var zeroY = yOf(0);
    ys.forEach(function (y, i) {
      var cx = padL + slot * (i + 0.5);
      var yv = yOf(y.mean);
      var top = Math.min(yv, zeroY), h = Math.max(2, Math.abs(yv - zeroY));
      var col = bandColor(y.mean);
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.9;
      roundRect(ctx, cx - bw / 2, top, bw, h, 4);
      ctx.fill();
      ctx.globalAlpha = 1;
      // 값 라벨
      ctx.font = '700 11px Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = y.mean >= 0 ? 'bottom' : 'top';
      ctx.fillStyle = '#f2f4f8';
      ctx.fillText(fmtSigned(y.mean), cx, y.mean >= 0 ? top - 4 : top + h + 4);
      // 밴드명
      ctx.font = '8.5px Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
      ctx.textBaseline = y.mean >= 0 ? 'top' : 'bottom';
      ctx.fillStyle = col;
      ctx.fillText(bandName(y.mean), cx, y.mean >= 0 ? top + 3 : top + h - 3);
      // x 라벨
      ctx.textBaseline = 'top'; ctx.fillStyle = 'rgba(235,240,248,0.92)';
      ctx.font = '700 10.5px Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
      ctx.fillText(y.y, cx, padT + ph + 7);
      ctx.fillStyle = 'rgba(180,188,204,0.75)';
      ctx.font = '8.5px Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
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
      // 값
      if (v > 0) {
        ctx.font = '700 9.5px Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        ctx.fillStyle = 'rgba(242,244,248,0.95)';
        ctx.fillText(String(v), cx, padT + ph - h - 2);
      }
      // 라벨 (45도 회전)
      ctx.save();
      ctx.translate(cx, padT + ph + 5);
      ctx.rotate(-Math.PI / 4.2);
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.font = '8.5px Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
      ctx.fillStyle = b.c;
      ctx.fillText(b.n.replace('하이 아마추어 ', '하이·'), 0, 0);
      ctx.restore();
    });
    // 축 설명
    ctx.font = '8.5px Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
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
  /* photo lists (@latioght 723장)                                      */
  /* ---------------------------------------------------------------- */

  function filterSort(photos, year, sort) {
    var arr = photos.filter(function (p) { return year === 'all' || p.d.indexOf(year) === 0; });
    arr.sort(function (a, b) {
      if (sort === 'date_asc') return a.d.localeCompare(b.d) || a.i - b.i;
      if (sort === 'sc_desc') return (b.sc - a.sc) || (a.i - b.i);
      if (sort === 'sc_asc') return (a.sc - b.sc) || (a.i - b.i);
      return b.d.localeCompare(a.d) || (b.i - a.i);
    });
    return arr;
  }

  function rowHtml(p, idx) {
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
    var arr = filterSort(st.seed.photos, s.year, s.sort);
    var shown = arr.slice(0, s.limit);
    rootEl.innerHTML = shown.map(rowHtml).join('');
    if (which === 'rec') {
      if (st.dom.iaRecCount) st.dom.iaRecCount.textContent = (s.year === 'all' ? '전체 ' : s.year + '년 ') + arr.length + '장 중 ' + shown.length + '장 표시';
      if (st.dom.iaRecMore) {
        st.dom.iaRecMore.hidden = shown.length >= arr.length;
        st.dom.iaRecMore.textContent = '더 보기 (+' + PAGE_REC + '장 · 남은 ' + Math.max(0, arr.length - shown.length) + '장)';
      }
      renderYearChips('rec');
    } else {
      if (st.dom.iaListCount) st.dom.iaListCount.textContent = shown.length + ' / ' + arr.length + '장';
      if (st.dom.iaMore) {
        st.dom.iaMore.hidden = shown.length >= arr.length;
        st.dom.iaMore.textContent = '사진 더 보기 (+' + PAGE_INSTA + '장 · 남은 ' + Math.max(0, arr.length - shown.length) + '장)';
      }
      renderYearChips('il');
    }
  }

  function renderYearChips(which) {
    var rootEl = which === 'rec' ? st.dom.iaRecYears : st.dom.iaYearChips;
    if (!rootEl || !st.seed) return;
    var s = st[which === 'rec' ? 'rec' : 'il'];
    var total = st.seed.photos.length;
    var items = [{ k: 'all', t: '전체', n: total }].concat(st.seed.yearly.map(function (y) { return { k: y.y, t: y.y, n: y.n }; }));
    rootEl.innerHTML = items.map(function (it) {
      return '<button type="button" class="chip' + (s.year === it.k ? ' is-on' : '') + '" data-year="' + it.k + '" data-which="' + which + '" aria-pressed="' + (s.year === it.k ? 'true' : 'false') + '">' + it.t + ' <span class="cnt">' + it.n + '</span></button>';
    }).join('');
  }

  /* ---------------------------------------------------------------- */
  /* init / events                                                     */
  /* ---------------------------------------------------------------- */

  function ids() {
    return ['homeInstaCard', 'hiCount', 'hiScore', 'hiBand', 'hiSub', 'hiLine', 'hiSpark', 'hiGo',
      'iaHero', 'iaGran', 'iaChart', 'iaYearBars', 'iaDistYears', 'iaHist', 'iaTopWorks', 'iaStory', 'iaSwi', 'iaMonthNotes',
      'iaYearChips', 'iaList', 'iaListCount', 'iaMore', 'iaSort',
      'iaRecYears', 'iaRecList', 'iaRecCount', 'iaRecMore', 'iaRecSort'];
  }

  function bind() {
    var d = st.dom;
    if (d.hiGo) d.hiGo.addEventListener('click', function () {
      if (root.PSApp && root.PSApp.switchTab) root.PSApp.switchTab('insta');
    });
    if (d.iaGran) d.iaGran.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-gran]') : null;
      if (!b) return;
      st.gran = b.dataset.gran === 'year' ? 'year' : 'month';
      Array.prototype.forEach.call(d.iaGran.children, function (c) {
        var on = c === b; c.classList.toggle('is-on', on); c.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      drawGrowth();
    });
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
      renderList('il');
      renderList('rec');
      var tc = $('instaTabCount'); if (tc) tc.textContent = String(st.seed.photos.length);
      var rp = $('recPill'); if (rp) rp.textContent = st.seed.photos.length + '장';
      // 인사타 캔버스는 탭이 보일 때 그렇게 그린다 (숨김 상태 width=0 대비)
      drawGrowth();
      drawHist();
      persistSeedIfAbsent();
    },
    onShow: function () {
      if (!st.seed) return;
      drawGrowth();
      drawHist();
      if (!st.drawn.spark) drawSpark();
    },
    renderRecords: function () { if (st.seed) renderList('rec'); },
    photoCount: function () { return st.seed ? st.seed.photos.length : 0; },
    seed: function () { return st.seed; },
    source: function () { return st.source; },
    _state: st,
    _draw: function () { drawGrowth(); drawHist(); drawSpark(); }
  };
  root.PSInstaAnalysis = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
