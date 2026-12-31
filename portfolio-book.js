/* PhotoPortfolioBook (v15) — ㊴ 기간·요일·시간 지정 포트폴리오 PDF/웹북 자동 제작
 * - 시작 날짜 · (요일 표시) · 시작 시간 ~ 끝 날짜 · (요일 표시) · 끝 시간을 직접 지정하면
 *   그 기간 안의 사진 중 고득점(S/A급 · 최소 점수 슬라이더 조정 가능) 컷만 자동으로 골라
 *   표지(제목·작가명 © latioght·작가 노트) + 사진 페이지(EXIF 표기 옵션)로 웹북을 만든다.
 * - 출력: ① 브라우저 인쇄/PDF 저장(window.print + @page A4 스타일) ② 단독 HTML 웹북 파일 저장.
 * - 사진 촬영 시각은 EXIF DateTimeOriginal 우선, 없으면 파일/기록 시각(takenMs) 순.
 * - 외부 라이브러리 없음 · 이 기기 안에서만 계산. */
(function (root) {
  'use strict';

  var S = root.PSSafe || { escHtml: function (x) { return String(x).replace(/[<>&"]/g, ''); }, sanitizeName: function (n, f) { return String(n || f || 'book').replace(/[^\w.\-가-힣]/g, '_').slice(0, 60); } };
  var esc = S.escHtml;
  var WEEKDAYS = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
  var SHORT = ['일', '월', '화', '수', '목', '금', '토'];

  var state = {
    inited: false,
    opts: { startDate: '', startTime: '00:00', endDate: '', endTime: '23:59', minScore: 125, saOnly: true, title: '여수, 빛과 순간', author: '© latioght', note: '', showExif: true },
    selected: [], preview: null, bookHtml: '', busy: false, last: null
  };

  function $(id) { return document.getElementById(id); }
  function toast(msg) { try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast(msg); } catch (e) {} }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  /* ================================================================== */
  /* 날짜 · 요일 유틸                                                     */
  /* ================================================================== */

  /* 'YYYY-MM-DD' → Date(로컬 자정) 또는 null */
  function parseDay(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''));
    if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return isNaN(d.getTime()) ? null : d;
  }
  function weekdayFull(s) { var d = parseDay(s); return d ? WEEKDAYS[d.getDay()] : ''; }
  function weekdayShort(s) { var d = parseDay(s); return d ? SHORT[d.getDay()] : ''; }
  function formatDay(s) { var d = parseDay(s); return d ? d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' (' + SHORT[d.getDay()] + ')' : ''; }

  /* 'YYYY-MM-DD' + 'HH:MM' → 로컬 Date (없으면 null) */
  function parseDateTime(day, time) {
    var d = parseDay(day);
    if (!d) return null;
    var tm = /^(\d{1,2}):(\d{2})/.exec(String(time || '00:00'));
    var hh = tm ? Number(tm[1]) : 0, mm = tm ? Number(tm[2]) : 0;
    d.setHours(hh, mm, 0, 0);
    return d;
  }

  /* 사진의 촬영 일시를 뽑는다: EXIF DateTimeOriginal > takenMs > taken 날짜 > 이름 앞 날짜 */
  function photoDateTime(p) {
    var ex = (p && p.exif && p.exif.found) ? p.exif : ((p && p.raw && p.raw.exif && p.raw.exif.found) ? p.raw.exif : null);
    var dt = ex && (ex.dateTimeOriginal || ex.dateTime);
    if (dt) {
      var m = /^(\d{4})[:\-](\d{2})[:\-](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(dt));
      if (m) {
        var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] || 0));
        if (!isNaN(d.getTime())) return { ms: d.getTime(), date: m[1] + '-' + m[2] + '-' + m[3], time: m[4] + ':' + m[5] };
      }
    }
    if (p && p.takenMs) {
      var d2 = new Date(p.takenMs);
      if (!isNaN(d2.getTime())) return { ms: d2.getTime(), date: d2.getFullYear() + '-' + pad2(d2.getMonth() + 1) + '-' + pad2(d2.getDate()), time: pad2(d2.getHours()) + ':' + pad2(d2.getMinutes()) };
    }
    if (p && p.taken) {
      var d3 = parseDay(p.taken);
      if (d3) return { ms: d3.getTime(), date: p.taken.slice(0, 10), time: '00:00' };
    }
    if (p && p.name) {
      var m2 = /^(\d{4}-\d{2}-\d{2})/.exec(p.name);
      if (m2) { var d4 = parseDay(m2[1]); if (d4) return { ms: d4.getTime(), date: m2[1], time: '00:00' }; }
    }
    return null;
  }

  /* ================================================================== */
  /* 기간 · 점수 필터 (순수 함수)                                          */
  /* ================================================================== */

  /* opts: {startDate, startTime, endDate, endTime, minScore, saOnly}
   * 반환: [{photo, dt, score, grade}] (촬영 시각 오름차순 — 포트폴리오 흐름 순서) */
  function filterPhotos(all, opts) {
    var start = parseDateTime(opts.startDate, opts.startTime || '00:00');
    var end = parseDateTime(opts.endDate, opts.endTime || '23:59');
    if (end) end.setSeconds(59, 999);
    var minScore = Number(opts.minScore);
    if (!isFinite(minScore)) minScore = 0;
    var out = [];
    (all || []).forEach(function (p) {
      var dt = photoDateTime(p);
      if (!dt) return;
      if (start && dt.ms < start.getTime()) return;
      if (end && dt.ms > end.getTime()) return;
      var sc = p.scores || {};
      var totalRaw = sc.total != null ? Number(sc.total) : Number(p.total != null ? p.total : 50);
      var total = (root.PSScoreScale ? root.PSScoreScale.toDisplay(totalRaw) : Math.round(totalRaw * 3 - 100));
      var grade = sc.grade || p.grade || '';
      if (total < minScore) return;
      if (opts.saOnly && !(grade === 'S' || grade === 'A')) return;
      out.push({ photo: p, dt: dt, score: total, grade: grade });
    });
    out.sort(function (a, b) { return a.dt.ms - b.dt.ms; });
    return out;
  }

  /* ================================================================== */
  /* 웹북 HTML 생성                                                       */
  /* ================================================================== */

  function exifLine(p) {
    var ex = (p && p.exif && p.exif.found) ? p.exif : ((p && p.raw && p.raw.exif && p.raw.exif.found) ? p.raw.exif : null);
    if (!ex) return '';
    var bits = [];
    if (ex.model) bits.push(String(ex.model).replace(/^(Canon|NIKON|SONY|FUJIFILM)\s+/i, ''));
    if (ex.lens) bits.push(ex.lens.slice(0, 34));
    if (ex.focalLength) bits.push(Math.round(ex.focalLength) + 'mm');
    if (ex.fNumber) bits.push('f/' + ex.fNumber);
    if (ex.exposureTime) bits.push(ex.exposureTime >= 1 ? (Math.round(ex.exposureTime * 10) / 10) + 's' : '1/' + Math.round(1 / ex.exposureTime) + 's');
    if (ex.iso) bits.push('ISO ' + ex.iso);
    return bits.join(' · ');
  }

  function escAttr(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  /* selected: [{photo, dt, score, grade, dataUrl}] → 단독 HTML 웹북 문자열 */
  function buildBookHtml(opts, selected) {
    var title = opts.title || 'Portfolio';
    var author = opts.author || '© latioght';
    var note = opts.note || '';
    var period = (formatDay(opts.startDate) + ' ' + (opts.startTime || '00:00')) + ' ~ ' + (formatDay(opts.endDate) + ' ' + (opts.endTime || '23:59'));
    var pages = selected.map(function (it, i) {
      var p = it.photo;
      var ex = opts.showExif ? exifLine(p) : '';
      var cap = (it.dt.date + ' ' + it.dt.time + ' (' + weekdayShort(it.dt.date) + ')') + ' · ' + it.score + '점 ' + it.grade;
      return '<section class="page photo-page">' +
        '<figure><img src="' + escAttr(it.dataUrl || '') + '" alt="' + escAttr(p.name || ('photo ' + (i + 1))) + '"></figure>' +
        '<div class="cap"><span class="idx mono">' + pad2(i + 1) + ' / ' + pad2(selected.length) + '</span><span class="meta">' + esc(cap) + '</span>' + (ex ? '<span class="exif mono">' + esc(ex) + '</span>' : '') + '</div>' +
        '</section>';
    }).join('\n');
    var css = '@page{size:A4 portrait;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0;background:#0B0B0C;color:#F2F2F2;font-family:Inter,"Noto Sans KR",sans-serif}' +
      '.book{display:block}.page{width:210mm;min-height:297mm;margin:0 auto;page-break-after:always;position:relative;background:#0B0B0C;overflow:hidden}' +
      '.cover{display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;padding:28mm 20mm;background:linear-gradient(180deg,#0B0B0C,#101316)}' +
      '.cover .kicker{font-size:11px;letter-spacing:.34em;color:#31A8FF;text-transform:uppercase;margin-bottom:14mm}' +
      '.cover h1{font-size:40px;line-height:1.15;margin:0 0 8mm;font-weight:800;letter-spacing:-.02em}' +
      '.cover .period{font-size:12px;color:#A6A6AD;letter-spacing:.04em;margin-bottom:12mm}' +
      '.cover .note{font-size:13px;line-height:1.7;color:#C8C8CE;max-width:130mm;white-space:pre-wrap;margin-bottom:14mm}' +
      '.cover .author{font-size:14px;font-weight:700;letter-spacing:.08em;color:#FFFFFF}' +
      '.cover .count{margin-top:4mm;font-size:11px;color:#767676}' +
      '.photo-page{padding:14mm 12mm 10mm;display:flex;flex-direction:column}' +
      '.photo-page figure{margin:0;flex:1;display:flex;align-items:center;justify-content:center;background:#000;border-radius:2px;overflow:hidden}' +
      '.photo-page img{max-width:100%;max-height:245mm;object-fit:contain;display:block}' +
      '.photo-page .cap{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline;padding-top:5mm;font-size:10.5px;color:#A6A6AD}' +
      '.photo-page .idx{color:#31A8FF;font-weight:700}.photo-page .meta{color:#E8E8EC;font-weight:600}.photo-page .exif{flex:1 1 100%;color:#767676;font-size:9.5px}' +
      '@media print{html,body{background:#0B0B0C;-webkit-print-color-adjust:exact;print-color-adjust:exact}.page{margin:0}}';
    return '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>' + esc(title) + ' — Portfolio</title><style>' + css + '</style></head><body><main class="book">' +
      '<section class="page cover"><div class="kicker">PHOTO PORTFOLIO</div><h1>' + esc(title) + '</h1>' +
      '<div class="period mono">' + esc(period) + '</div>' +
      (note ? '<div class="note">' + esc(note) + '</div>' : '') +
      '<div class="author">' + esc(author) + '</div>' +
      '<div class="count mono">' + selected.length + ' cuts · ' + esc(opts.minScore != null ? ('기준 ' + opts.minScore + '점 이상' + (opts.saOnly ? ' · S/A급' : '')) : '') + '</div></section>' +
      pages + '</main></body></html>';
  }

  /* ================================================================== */
  /* 사진 데이터URL · 미리보기                                            */
  /* ================================================================== */

  function photos() { return (root.PSApp && root.PSApp.getAllPhotos) ? root.PSApp.getAllPhotos() : []; }

  function loadDataUrl(id, maxSide) {
    return new Promise(function (resolve) {
      if (!root.PSApp || !root.PSApp.getPhotoBlob) { resolve(''); return; }
      root.PSApp.getPhotoBlob(id).then(function (res) {
        if (!res || !res.blob) { resolve(''); return; }
        var url = URL.createObjectURL(res.blob);
        var img = new Image();
        img.onload = function () {
          var s = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
          var w = Math.max(1, Math.round(img.naturalWidth * s)), h = Math.max(1, Math.round(img.naturalHeight * s));
          var c = document.createElement('canvas'); c.width = w; c.height = h;
          var ctx = c.getContext('2d');
          ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, w, h);
          URL.revokeObjectURL(url);
          try { resolve(c.toDataURL('image/jpeg', 0.86)); } catch (e) { resolve(''); }
        };
        img.onerror = function () { URL.revokeObjectURL(url); resolve(''); };
        img.src = url;
      }).catch(function () { resolve(''); });
    });
  }

  function readOptsFromUI() {
    var o = state.opts;
    var g = function (id, def) { var el = $(id); return el ? el.value : def; };
    o.startDate = g('pbStartDate', o.startDate);
    o.startTime = g('pbStartTime', o.startTime) || '00:00';
    o.endDate = g('pbEndDate', o.endDate);
    o.endTime = g('pbEndTime', o.endTime) || '23:59';
    o.title = g('pbTitle', o.title);
    o.author = g('pbAuthor', o.author);
    o.note = g('pbNote', o.note);
    var ms = $('pbMinScore'); o.minScore = ms ? Number(ms.value) : o.minScore;
    var sa = $('pbSaOnly'); o.saOnly = sa ? !!sa.checked : o.saOnly;
    var ex = $('pbShowExif'); o.showExif = ex ? !!ex.checked : o.showExif;
    return o;
  }

  function updateWeekdays() {
    var sd = $('pbStartDate'), ed = $('pbEndDate');
    var sday = $('pbStartDay'), eday = $('pbEndDay');
    if (sd && sday) sday.textContent = weekdayFull(sd.value) || '—';
    if (ed && eday) eday.textContent = weekdayFull(ed.value) || '—';
  }

  function updateScoreLabel() {
    var ms = $('pbMinScore'), v = $('pbMinScoreVal');
    if (ms && v) v.textContent = ms.value + '점 이상';
  }

  /* 기간·점수 조건으로 사진을 골라 목록과 요약을 갱신한다 */
  function runSelect() {
    var o = readOptsFromUI();
    var all = photos();
    var sel = filterPhotos(all, o);
    state.selected = sel;
    var sum = $('pbSummary');
    if (sum) {
      sum.textContent = '기간 ' + (formatDay(o.startDate) + ' ' + o.startTime) + ' ~ ' + (formatDay(o.endDate) + ' ' + o.endTime) +
        ' · ' + o.minScore + '점 이상' + (o.saOnly ? ' · S/A급만' : '') + ' → ' + sel.length + '장 자동 셀렉 (전체 ' + all.length + '장)';
    }
    var list = $('pbList');
    if (list) {
      if (!sel.length) list.innerHTML = '<p class="gs-empty">조건에 맞는 사진이 없어요. 기간을 넓히거나 최소 점수를 낮춰 보세요.</p>';
      else list.innerHTML = sel.map(function (it, i) {
        var thumb = (root.PSApp && root.PSApp.getThumbUrl) ? root.PSApp.getThumbUrl(it.photo.id) : '';
        return '<div class="pb-item" data-pb-id="' + esc(it.photo.id) + '"><span class="mono pb-no">' + pad2(i + 1) + '</span>' +
          (thumb ? '<img src="' + escAttr(thumb) + '" alt="">' : '<span class="pb-noimg"></span>') +
          '<span class="pb-item-meta"><b>' + esc(it.photo.name) + '</b><span class="mono">' + esc(it.dt.date + ' ' + it.dt.time + ' (' + weekdayShort(it.dt.date) + ')') + ' · ' + it.score + '점 ' + esc(it.grade) + '</span></span></div>';
      }).join('');
    }
    return sel;
  }

  /* 미리보기 DOM(인쇄용)과 단독 HTML 을 만든다 */
  function buildPreview() {
    var o = readOptsFromUI();
    var sel = runSelect();
    if (!sel.length) { toast('조건에 맞는 사진이 없어요'); return Promise.resolve(null); }
    state.busy = true;
    var box = $('pbBookPreview');
    if (box) box.innerHTML = '<p class="gs-empty">' + sel.length + '장의 사진을 웹북으로 묶는 중…</p>';
    var items = [], chain = Promise.resolve();
    sel.forEach(function (it) {
      chain = chain.then(function () {
        return loadDataUrl(it.photo.id, 900).then(function (url) {
          items.push({ photo: it.photo, dt: it.dt, score: it.score, grade: it.grade, dataUrl: url });
        });
      });
    });
    return chain.then(function () {
      state.busy = false;
      var html = buildBookHtml(o, items);
      state.bookHtml = html;
      state.preview = { opts: JSON.parse(JSON.stringify(o)), items: items, count: items.length, htmlBytes: html.length };
      // 미리보기 DOM: 단독 HTML 의 <main> 부분을 그대로 넣는다 (스크립트 없음 · 값은 전부 esc 처리됨)
      if (box) {
        var m = /<main class="book">([\s\S]*)<\/main>/.exec(html);
        box.innerHTML = m ? m[1] : '';
      }
      var info = $('pbInfo');
      if (info) info.textContent = '웹북 ' + items.length + '페이지 · 표지 1 + 사진 ' + items.length + ' · ' + Math.round(html.length / 1024) + 'KB HTML · 인쇄/PDF 저장은 A4 세로 @page 스타일을 사용합니다.';
      return state.preview;
    });
  }

  /* 인쇄/PDF 저장: body 에 pb-printing 클래스를 달아 @media print 에서 웹북만 보이게 한 뒤 인쇄 대화상자 */
  function printBook() {
    if (!state.preview) { toast('먼저 포트폴리오 미리보기를 만들어 주세요'); return false; }
    document.body.classList.add('pb-printing');
    var done = function () { document.body.classList.remove('pb-printing'); root.removeEventListener('afterprint', done); };
    root.addEventListener('afterprint', done);
    try { root.print(); } catch (e) { document.body.classList.remove('pb-printing'); }
    setTimeout(done, 4000);
    return true;
  }

  function saveHtml() {
    if (!state.bookHtml) { toast('먼저 포트폴리오 미리보기를 만들어 주세요'); return null; }
    var blob = new Blob([state.bookHtml], { type: 'text/html;charset=utf-8' });
    var name = 'latioght_portfolio_' + S.sanitizeName(state.opts.startDate + '_' + state.opts.endDate, 'book').replace(/[^\w\-]/g, '') + '.html';
    if (root.PSApp && root.PSApp.downloadBlob) root.PSApp.downloadBlob(name, blob);
    state.last = { name: name, size: blob.size, count: state.preview ? state.preview.count : 0 };
    toast('단독 HTML 웹북을 저장했어요');
    return state.last;
  }

  /* 처음 열 때 기본 기간: 포함된 사진들의 최초~최신 날짜(없으면 최근 365일) */
  function initDefaults() {
    var all = photos();
    var minMs = Infinity, maxMs = -Infinity;
    all.forEach(function (p) { var dt = photoDateTime(p); if (dt) { if (dt.ms < minMs) minMs = dt.ms; if (dt.ms > maxMs) maxMs = dt.ms; } });
    var sd = $('pbStartDate'), ed = $('pbEndDate');
    if (sd && !sd.value) {
      var d = isFinite(minMs) ? new Date(minMs) : new Date(Date.now() - 365 * 864e5);
      sd.value = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    }
    if (ed && !ed.value) {
      var d2 = isFinite(maxMs) ? new Date(maxMs) : new Date();
      ed.value = d2.getFullYear() + '-' + pad2(d2.getMonth() + 1) + '-' + pad2(d2.getDate());
    }
    state.opts.startDate = sd ? sd.value : '';
    state.opts.endDate = ed ? ed.value : '';
    updateWeekdays(); updateScoreLabel();
  }

  function onShow() {
    initDefaults();
    runSelect();
  }

  function bind() {
    if (state.inited) return;
    state.inited = true;
    initDefaults();
    var onChange = function () { updateWeekdays(); updateScoreLabel(); runSelect(); };
    ['pbStartDate', 'pbEndDate', 'pbStartTime', 'pbEndTime'].forEach(function (id) { var el = $(id); if (el) el.addEventListener('change', onChange); });
    var ms = $('pbMinScore');
    if (ms) ms.addEventListener('input', function () { updateScoreLabel(); runSelect(); });
    var sa = $('pbSaOnly'); if (sa) sa.addEventListener('change', runSelect);
    var selBtn = $('pbSelectBtn'); if (selBtn) selBtn.addEventListener('click', function () { runSelect(); toast(state.selected.length + '장을 골랐어요'); });
    var pv = $('pbPreviewBtn'); if (pv) pv.addEventListener('click', function () { buildPreview(); });
    var pr = $('pbPrintBtn'); if (pr) pr.addEventListener('click', function () { printBook(); });
    var sh = $('pbSaveHtmlBtn'); if (sh) sh.addEventListener('click', function () { saveHtml(); });
    var list = $('pbList');
    if (list) list.addEventListener('click', function (ev) {
      var it = ev.target.closest ? ev.target.closest('[data-pb-id]') : null;
      if (it && root.PSApp && root.PSApp.openDetail) root.PSApp.openDetail(it.getAttribute('data-pb-id'));
    });
    root.addEventListener('ps-tool-shown', function (ev) { if (ev && ev.detail && ev.detail.tool === 'portfolio') onShow(); });
    root.addEventListener('ps-restored', function () { if (state.inited) initDefaults(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  root.PSPortfolioBook = {
    state: state, WEEKDAYS: WEEKDAYS, parseDay: parseDay, parseDateTime: parseDateTime,
    weekdayFull: weekdayFull, weekdayShort: weekdayShort, formatDay: formatDay, photoDateTime: photoDateTime,
    filterPhotos: filterPhotos, exifLine: exifLine, buildBookHtml: buildBookHtml,
    runSelect: runSelect, buildPreview: buildPreview, printBook: printBook, saveHtml: saveHtml, onShow: onShow
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.PSPortfolioBook;
})(typeof window !== 'undefined' ? window : globalThis);
