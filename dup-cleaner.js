/* PhotoDupCleaner (v14) — ⑫·㉟ 유사·중복 사진 자동 클러스터링 & 용량 절약 정리
 * - 같은 날 연사뿐 아니라 다른 날 찍은 비슷한 구도·중복본까지 찾는다.
 * - 지문: dHash 64비트(9×8 그레이 차분) + 컬러 히스토그램 4×4×4(64칸) 코사인 유사도.
 *   분석 엔진이 사진마다 이미 계산해 둔 raw.dhash · raw.hist64 를 그대로 쓰고,
 *   오래된 기록처럼 없으면 카드 썸네일에서 직접 계산한다.
 * - 유사 판정(3단계):
 *     ① 같은 장면·연사: 해밍 ≤ 10 & 히스토그램 ≥ 0.86  ② 강한 중복: ≤ 6 & ≥ 0.55
 *     ③ 다른 날 비슷한 구도: 둘 다 밝은 사진(평균 ≥ 45)이고 해밍 ≤ 20 & 히스토그램 ≥ 0.95
 *   (어두운 사진은 히스토그램이 한 칸에 몰려 코사인이 1에 가까워지는 함정을 밝기 조건으로 막는다)
 * - 그룹핑은 점수순 정렬 후 유사 그래프를 union-find 로 묶되 한 그룹 MAX_GROUP(8)장 상한으로 체인 폭주를 막는다.
 * - 그룹마다 추천 베스트 1장(종합 점수 최고)을 고르고, 나머지를 삭제 후보로 체크해 절약 가능 용량(MB)을 계산한다.
 * - 후보는 앱 안에서 "제외" 표시(비파괴, PSApp.setOverride)만 하고 실제 파일 삭제는 기기 갤러리에서 한다.
 * - 외부 라이브러리 없음 · 이 기기 안에서만 계산. */
(function (root) {
  'use strict';

  var S = root.PSSafe || { escHtml: function (x) { return String(x).replace(/[<>&"]/g, ''); } };
  var esc = S.escHtml;
  var POP4 = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];

  var state = { inited: false, groups: [], checked: {}, busy: false, last: null };

  function $(id) { return document.getElementById(id); }
  function toast(msg) { try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast(msg); } catch (e) {} }

  /* 16진수 dHash 두 개의 해밍 거리 (0~64) */
  function hammingHex(a, b) {
    if (!a || !b || a.length !== b.length) return 64;
    var d = 0;
    for (var i = 0; i < a.length; i++) {
      var x = parseInt(a.charAt(i), 16) ^ parseInt(b.charAt(i), 16);
      if (x) d += POP4[x & 15];
    }
    return d;
  }

  /* 64칸 컬러 히스토그램 코사인 유사도 (0~1) */
  function histCosine(a, b) {
    if (!a || !b || a.length !== 64 || b.length !== 64) return 0;
    var dot = 0, na = 0, nb = 0;
    for (var i = 0; i < 64; i++) {
      var av = a[i] || 0, bv = b[i] || 0;
      dot += av * bv; na += av * av; nb += bv * bv;
    }
    if (!na || !nb) return 0;
    return dot / Math.sqrt(na * nb);
  }

  /* 두 사진의 지문 비교. a·b: {dhash, hist64, w, h, mean} → { dist, cos, similar } */
  function similarity(a, b) {
    if (!a || !b || !a.dhash || !b.dhash) return { dist: 64, cos: 0, similar: false };
    var dist = hammingHex(a.dhash, b.dhash);
    var cos = histCosine(a.hist64, b.hist64);
    var ma = (typeof a.mean === 'number') ? a.mean : 128;
    var mb = (typeof b.mean === 'number') ? b.mean : 128;
    var strong = (dist <= 10 && cos >= 0.86) || (dist <= 6 && cos >= 0.55);
    var brightSimilar = (ma >= 45 && mb >= 45 && dist <= 20 && cos >= 0.95);
    var similar = strong || brightSimilar;
    // 같은 장면·중복(강한 규칙)은 가로세로 비가 다르면 다른 컷으로 본다 — 비슷한 구도 규칙은 크롭이 달라도 허용
    if (similar && !brightSimilar && a.w && a.h && b.w && b.h) {
      var ra = a.w / a.h, rb = b.w / b.h;
      // 가로세로 비가 크게 다르면 같은 장면의 다른 프레임이 아니라 다른 컷으로 본다
      if (Math.abs(ra - rb) > 0.2 * Math.max(ra, rb)) similar = false;
    }
    return { dist: dist, cos: Math.round(cos * 1000) / 1000, similar: similar };
  }

  /* 썸네일 캔버스에서 dHash(9×8 그레이)와 4×4×4 히스토그램, 평균 밝기를 계산한다 (지문이 없는 기록용) */
  function computeSig(canvas) {
    var w = 9, h = 8;
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(canvas, 0, 0, w, h);
    var d = ctx.getImageData(0, 0, w, h).data;
    var gray = [];
    for (var i = 0; i < w * h; i++) gray.push(0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]);
    var hex = '';
    for (var y = 0; y < 8; y++) {
      var nib = 0;
      for (var x = 0; x < 8; x++) {
        nib = (nib << 1) | (gray[y * w + x] > gray[y * w + x + 1] ? 1 : 0);
      }
      hex += ('0' + nib.toString(16)).slice(-1);
    }
    // 4×4×4 컬러 히스토그램
    var cw = 32, ch = 32;
    var c2 = document.createElement('canvas'); c2.width = cw; c2.height = ch;
    var ctx2 = c2.getContext('2d', { willReadFrequently: true });
    ctx2.drawImage(canvas, 0, 0, cw, ch);
    var d2 = ctx2.getImageData(0, 0, cw, ch).data;
    var hist = new Array(64);
    for (var k = 0; k < 64; k++) hist[k] = 0;
    var sumY = 0;
    for (var p = 0; p < cw * ch * 4; p += 4) {
      var ri = d2[p] >> 6, gi = d2[p + 1] >> 6, bi = d2[p + 2] >> 6;
      hist[(ri << 4) | (gi << 2) | bi]++;
      sumY += 0.2126 * d2[p] + 0.7152 * d2[p + 1] + 0.0722 * d2[p + 2];
    }
    var mxh = 0;
    for (var q = 0; q < 64; q++) if (hist[q] > mxh) mxh = hist[q];
    for (var q2 = 0; q2 < 64; q2++) hist[q2] = mxh ? Math.round(hist[q2] / mxh * 255) : 0;
    return { dhash: hex, hist64: hist, mean: sumY / (cw * ch) };
  }

  /* 사진 레코드에서 지문을 꺼낸다 (raw → 없으면 null) */
  function sigOf(p) {
    var raw = p && p.raw;
    if (raw && raw.dhash && raw.hist64 && raw.hist64.length === 64) return { dhash: raw.dhash, hist64: raw.hist64 };
    return null;
  }

  /* 촬영일(YYYY-MM-DD). EXIF 촬영일 → takenMs → 파일명 앞 10자 순 */
  function dayOf(p) {
    if (!p) return '';
    var ex = p.exif && p.exif.found ? p.exif : (p.raw && p.raw.exif && p.raw.exif.found ? p.raw.exif : null);
    var dt = ex && (ex.dateTimeOriginal || ex.dateTime);
    if (dt) {
      var m = /^(\d{4})[:\-.](\d{2})[:\-.](\d{2})/.exec(String(dt));
      if (m) return m[1] + '-' + m[2] + '-' + m[3];
    }
    if (p.taken) return p.taken;
    if (p.takenMs) { var d = new Date(p.takenMs); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
    var nm = /^(\d{4}-\d{2}-\d{2})/.exec(String(p.name || ''));
    return nm ? nm[1] : '';
  }

  /* 사진의 용량(byte): 원본 파일 크기 우선, 없으면 보관 중인 미리보기 + 썸네일 크기 */
  function bytesOf(p) {
    if (p.size > 0) return p.size;
    return (p.previewSize || 0) + (p.thumbSize || 0);
  }

  function fmtMB(b) { return (Math.round((b / 1048576) * 100) / 100).toFixed(2) + 'MB'; }

  /* 유사 그룹 묶기 — 순서와 무관하게 같은 결과가 나오도록 점수순 정렬 후 유사 그래프를 합친다.
   * 연결 요소(union-find)를 쓰되 한 그룹이 MAX_GROUP 장을 넘지 않게 막아 체인으로 뭉치는 것을 제한한다. */
  var MAX_GROUP = 8;
  function cluster(photos) {
    photos = Array.isArray(photos) ? photos : [];
    var items = [];
    photos.forEach(function (p) {
      var sig = sigOf(p);
      if (!sig) return;
      var raw = p.raw || {};
      items.push({
        id: p.id, name: p.name, w: p.w, h: p.h,
        total: Math.round((function(v){ var sc=root.PSScoreScale; return sc ? sc.toDisplay(v) : (v*3-100); })(p.scores ? p.scores.total : (p.total != null ? p.total : 50))),
        dhash: sig.dhash, hist64: sig.hist64,
        mean: (raw.exposure && typeof raw.exposure.mean === 'number') ? raw.exposure.mean : (typeof raw._dupMean === 'number' ? raw._dupMean : 128),
        day: dayOf(p), bytes: bytesOf(p), photo: p
      });
    });
    // 점수 높은 순(동점이면 id 순)으로 고정해 입력 순서가 달라져도 클러스터가 같게 나온다
    items.sort(function (a, b) { return (b.total - a.total) || (String(a.id) < String(b.id) ? -1 : (String(a.id) > String(b.id) ? 1 : 0)); });
    var parent = [], size = [];
    for (var k = 0; k < items.length; k++) { parent.push(k); size.push(1); }
    function find(x) { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; }
    function union(a, b) {
      var ra = find(a), rb = find(b);
      if (ra === rb) return;
      if (size[ra] + size[rb] > MAX_GROUP) return;
      if (size[ra] < size[rb]) { var t = ra; ra = rb; rb = t; }
      parent[rb] = ra; size[ra] += size[rb];
    }
    var pairs = 0;
    for (var i = 0; i < items.length; i++) {
      for (var j = i + 1; j < items.length; j++) {
        if (similarity(items[i], items[j]).similar) { pairs++; union(i, j); }
      }
    }
    var bucket = {};
    for (var m = 0; m < items.length; m++) { var r = find(m); (bucket[r] = bucket[r] || []).push(items[m]); }
    var groups = [];
    Object.keys(bucket).forEach(function (key) {
      var arr = bucket[key];
      if (arr.length < 2) return;
      // 베스트: 종합 점수 최고 (동점이면 파일이 큰 쪽 = 해상도 높은 원본)
      arr.sort(function (a, b) { return (b.total - a.total) || (b.bytes - a.bytes); });
      var best = arr[0];
      var days = {};
      arr.forEach(function (x) { if (x.day) days[x.day] = 1; });
      var dayList = Object.keys(days).sort();
      var others = arr.slice(1);
      var saveBytes = 0;
      others.forEach(function (x) { saveBytes += x.bytes; });
      groups.push({
        bestId: best.id, members: arr, others: others,
        size: arr.length, dayCount: dayList.length, crossDay: dayList.length > 1,
        dayLabel: dayList.length === 1 ? dayList[0] : (dayList.length > 1 ? dayList[0] + ' ~ ' + dayList[dayList.length - 1] : '날짜 없음'),
        saveBytes: saveBytes, bestScore: best.total
      });
    });
    groups.sort(function (a, b) { return b.saveBytes - a.saveBytes || b.size - a.size; });
    return { groups: groups, items: items, pairs: pairs };
  }

  /* 아직 지문이 없는 사진은 썸네일에서 지문을 만들어 photos 사본에 채운다 */
  function fillMissingSignatures(photos) {
    var missing = photos.filter(function (p) { return !sigOf(p) && p.id; });
    if (!missing.length) return Promise.resolve(photos);
    var chain = Promise.resolve();
    missing.forEach(function (p) {
      chain = chain.then(function () {
        var url = root.PSApp && root.PSApp.getThumbUrl ? root.PSApp.getThumbUrl(p.id) : '';
        if (!url) return null;
        return new Promise(function (resolve) {
          var img = new Image();
          img.onload = function () {
            try {
              var c = document.createElement('canvas'); c.width = img.naturalWidth || 64; c.height = img.naturalHeight || 64;
              c.getContext('2d').drawImage(img, 0, 0);
              var sig = computeSig(c);
              if (p.raw && typeof p.raw === 'object') {
                p.raw.dhash = sig.dhash; p.raw.hist64 = sig.hist64;
                if (!(p.raw.exposure && typeof p.raw.exposure.mean === 'number')) p.raw._dupMean = sig.mean;
              }
              c.width = 0; c.height = 0;
            } catch (e) {}
            resolve();
          };
          img.onerror = function () { resolve(); };
          img.src = url;
        });
      });
    });
    return chain.then(function () { return photos; });
  }

  /* ---------- 계산 · 렌더 ---------- */

  function selectedSavings() {
    var total = 0, n = 0;
    state.groups.forEach(function (g) {
      g.others.forEach(function (m) {
        if (state.checked[m.id]) { total += m.bytes; n++; }
      });
    });
    return { bytes: total, count: n };
  }

  function recompute() {
    var photos = (root.PSApp && root.PSApp.getAllPhotos) ? root.PSApp.getAllPhotos() : [];
    state.busy = true;
    return fillMissingSignatures(photos).then(function (ps) {
      var res = cluster(ps);
      state.groups = res.groups;
      // 새로 찾은 그룹: 베스트가 아닌 사진은 모두 삭제 후보로 기본 체크
      state.checked = {};
      res.groups.forEach(function (g) { g.others.forEach(function (m) { state.checked[m.id] = true; }); });
      state.busy = false;
      state.last = { photos: ps.length, groups: res.groups.length, pairs: res.pairs, at: Date.now() };
      render();
      return state.last;
    });
  }

  function render() {
    var sum = $('dupSummary');
    var allSave = 0, candTotal = 0;
    state.groups.forEach(function (g) { allSave += g.saveBytes; candTotal += g.others.length; });
    var sel = selectedSavings();
    if (sum) {
      sum.innerHTML =
        '<span class="gs-pill"><em>사진</em><b class="mono">' + (state.last ? state.last.photos : 0) + '장</b></span>' +
        '<span class="gs-pill"><em>유사 그룹</em><b class="mono">' + state.groups.length + '개</b></span>' +
        '<span class="gs-pill"><em>삭제 후보</em><b class="mono">' + candTotal + '장</b></span>' +
        '<span class="gs-pill dup-save-pill"><em>체크한 후보 제외 시 절약</em><b class="mono">' + fmtMB(sel.bytes) + ' (' + sel.count + '장)</b></span>' +
        '<span class="gs-pill"><em>전체 후보 절약 가능</em><b class="mono">' + fmtMB(allSave) + '</b></span>';
    }
    var box = $('dupList');
    if (!box) return;
    if (!state.groups.length) {
      box.innerHTML = '<p class="gs-empty">비슷하거나 중복된 사진 그룹을 찾지 못했어요. 사진이 많을수록 dHash + 컬러 히스토그램 비교가 더 많은 중복을 찾아냅니다.</p>';
      return;
    }
    var h = '';
    state.groups.forEach(function (g, gi) {
      h += '<section class="dup-group" data-gi="' + gi + '" aria-label="유사 그룹 ' + (gi + 1) + '">';
      h += '<div class="dup-g-head"><b class="dup-g-title">그룹 ' + (gi + 1) + ' · ' + g.size + '장</b>' +
        (g.crossDay ? '<span class="dup-badge dup-cross">다른 날 중복</span>' : '<span class="dup-badge">같은 날</span>') +
        '<span class="mono dup-g-day">' + esc(g.dayLabel) + '</span>' +
        '<span class="mono dup-g-save">절약 ' + esc(fmtMB(g.saveBytes)) + '</span></div>';
      h += '<div class="dup-cards">';
      g.members.forEach(function (m) {
        var isBest = m.id === g.bestId;
        var thumb = (root.PSApp && root.PSApp.getThumbUrl) ? root.PSApp.getThumbUrl(m.id) : '';
        h += '<div class="dup-card' + (isBest ? ' is-best' : '') + '" data-id="' + esc(m.id) + '">';
        h += '<div class="dup-thumb">' + (thumb ? '<img src="' + esc(thumb) + '" alt="" loading="lazy">' : '') +
          (isBest ? '<span class="dup-best-tag">베스트</span>' : '') + '</div>';
        h += '<div class="dup-meta"><span class="dup-name mono" title="' + esc(m.name) + '">' + esc(String(m.name).slice(0, 22)) + '</span>' +
          '<span class="dup-score mono">' + m.total + '점 · ' + esc(fmtMB(m.bytes)) + '</span></div>';
        if (!isBest) {
          h += '<label class="dup-chk"><input type="checkbox" data-dup-chk="' + esc(m.id) + '"' + (state.checked[m.id] ? ' checked' : '') + '><span>삭제 후보</span></label>';
        } else {
          h += '<span class="dup-keep">보존 추천 1장</span>';
        }
        h += '</div>';
      });
      h += '</div>';
      h += '<div class="dup-g-actions">' +
        '<button type="button" class="btn btn-sm" data-dup-act="bestonly" data-gi="' + gi + '">베스트만 남기기 체크</button>' +
        '<button type="button" class="btn btn-sm btn-quiet" data-dup-act="none" data-gi="' + gi + '">그룹 체크 해제</button>' +
        '</div>';
      h += '</section>';
    });
    box.innerHTML = h;
  }

  /* 체크한 후보를 앱에서 "제외" 표시(비파괴)하고 기록 */
  function excludeChecked() {
    var ids = [];
    state.groups.forEach(function (g) { g.others.forEach(function (m) { if (state.checked[m.id]) ids.push(m.id); }); });
    if (!ids.length) { toast('제외 표시할 삭제 후보가 없어요'); return 0; }
    var n = 0;
    ids.forEach(function (id) { if (root.PSApp && root.PSApp.setOverride && root.PSApp.setOverride(id, 'exclude')) n++; });
    toast(n + '장을 제외 표시했어요 — 실제 파일 삭제는 기기 갤러리에서 해 주세요');
    var info = $('dupInfo');
    if (info) info.textContent = '제외 표시 ' + n + '장 완료 · 앱 안에서는 비파괴 표시만 하고 파일은 지우지 않습니다.';
    return n;
  }

  function bind() {
    if (state.inited) return;
    state.inited = true;
    var refresh = $('dupRefresh');
    if (refresh) refresh.addEventListener('click', function () { recompute().then(function (r) { if (r) toast('유사 사진을 다시 찾았어요 — ' + r.groups + '개 그룹'); }); });
    var list = $('dupList');
    if (list) {
      list.addEventListener('change', function (ev) {
        var cb = ev.target.closest ? ev.target.closest('[data-dup-chk]') : null;
        if (!cb) return;
        state.checked[cb.getAttribute('data-dup-chk')] = !!cb.checked;
        render();
      });
      list.addEventListener('click', function (ev) {
        var b = ev.target.closest ? ev.target.closest('[data-dup-act]') : null;
        if (!b) return;
        var gi = Number(b.getAttribute('data-gi'));
        var g = state.groups[gi];
        if (!g) return;
        if (b.getAttribute('data-dup-act') === 'bestonly') g.others.forEach(function (m) { state.checked[m.id] = true; });
        else g.others.forEach(function (m) { state.checked[m.id] = false; });
        render();
      });
    }
    var ex = $('dupExclude');
    if (ex) ex.addEventListener('click', excludeChecked);
    root.addEventListener('ps-tool-shown', function (ev) {
      if (ev && ev.detail && ev.detail.tool === 'dup') recompute();
    });
    root.addEventListener('ps-restored', function () { if (state.groups.length) recompute(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  root.PSDupCleaner = {
    hammingHex: hammingHex, histCosine: histCosine, similarity: similarity, computeSig: computeSig,
    cluster: cluster, recompute: recompute, dayOf: dayOf, bytesOf: bytesOf, fmtMB: fmtMB,
    excludeChecked: excludeChecked, state: state
  };
})(typeof window !== 'undefined' ? window : globalThis);
