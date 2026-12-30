/* PhotoStudioPack (v15) — ⑲ 캐러셀 시퀀서 · ⑳ 콜라주 · ㉑ 5색 팔레트/무드보드
 * - ⑲ 인스타 캐러셀 흐름 순서 자동 정렬(색온도 / 밝기 / 점수 기준) + 드래그·위아래 버튼으로 순서 변경 + 순서 저장.
 * - ⑳ 2×2 / 3×3 / 매거진 콜라주 레이아웃을 1080px 캔버스에 직접 그려 PNG 로 저장.
 * - ㉑ 대표 5색 팔레트 추출(K-means · HEX 복사 · 비율 바)과 무드보드 카드 PNG(1080×1350) 저장.
 * - 외부 라이브러리 없음 · 이 기기 안에서만 계산. */
(function (root) {
  'use strict';

  var S = root.PSSafe || { escHtml: function (x) { return String(x).replace(/[<>&"]/g, ''); }, sanitizeName: function (n, f) { return String(n || f || 'photo').replace(/[^\w.\-가-힣]/g, '_').slice(0, 60); } };
  var esc = S.escHtml;
  var LS_SEQ = 'ps:studio-pack:seq:v15';

  var state = {
    inited: false, scope: 'selected', sortMode: 'score', order: [], layout: '2x2',
    baseFor: null, canvases: {}, palette: {}, collageCanvas: null, moodCanvas: null,
    lastCollage: null, lastMood: null, dragIdx: -1, busy: false
  };

  function $(id) { return document.getElementById(id); }
  function toast(msg) { try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast(msg); } catch (e) {} }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  function photos() { return (root.PSApp && root.PSApp.getAllPhotos) ? root.PSApp.getAllPhotos() : []; }
  function photoById(id) { var ps = photos(); for (var i = 0; i < ps.length; i++) if (ps[i].id === id) return ps[i]; return null; }

  /* ---------- 정렬 지표 ---------- */

  /* 색온도 지표: raw.wb.rbDev (양수 = 따뜻함) */
  function tempOf(p) {
    var wb = (p && p.raw && p.raw.wb) || {};
    var v = Number(wb.rbDev);
    if (isFinite(v)) return v;
    var co = (p && p.raw && p.raw.color) || {};
    v = Number(co.castRb);
    return isFinite(v) ? v : 0;
  }
  function brightOf(p) {
    var ex = (p && p.raw && p.raw.exposure) || {};
    var v = Number(ex.mean);
    return isFinite(v) ? v : 0;
  }
  function scoreOf(p) {
    var sc = (p && p.scores) || {};
    var v = sc.total != null ? Number(sc.total) : Number(p.total || 0);
    return isFinite(v) ? v : 0;
  }

  /* 캐러셀 흐름 정렬 (순수 함수): tone = 차가움→따뜻함, bright = 어두움→밝음, score = 높은 점수 우선 */
  function sortPhotos(list, mode) {
    var arr = (list || []).slice();
    if (mode === 'tone') arr.sort(function (a, b) { return tempOf(a) - tempOf(b) || scoreOf(b) - scoreOf(a); });
    else if (mode === 'bright') arr.sort(function (a, b) { return brightOf(a) - brightOf(b) || scoreOf(b) - scoreOf(a); });
    else arr.sort(function (a, b) { return scoreOf(b) - scoreOf(a); });
    return arr;
  }

  function candidateIds() {
    if (state.scope === 'selected' && root.PSApp && root.PSApp.getSelectedIds) {
      var ids = root.PSApp.getSelectedIds();
      if (ids && ids.length) return ids;
    }
    return photos().map(function (p) { return p.id; });
  }

  function buildOrder(sortMode) {
    var ids = candidateIds();
    var list = ids.map(photoById).filter(Boolean);
    var mode = sortMode || state.sortMode || 'score';
    state.sortMode = mode;
    list = sortPhotos(list, mode);   // 자동 정렬 기준(기본: 점수 높은 순)을 항상 적용한다
    state.order = list.slice(0, 12).map(function (p) { return p.id; });
    renderSeq();
    return state.order;
  }

  function renderSeq() {
    var box = $('spSeqList');
    if (!box) return;
    if (!state.order.length) { box.innerHTML = '<p class="gs-empty">사진을 먼저 불러오세요.</p>'; return; }
    box.innerHTML = state.order.map(function (id, i) {
      var p = photoById(id);
      if (!p) return '';
      var thumb = (root.PSApp && root.PSApp.getThumbUrl) ? root.PSApp.getThumbUrl(id) : '';
      var temp = Math.round(tempOf(p) * 100) / 100, br = Math.round(brightOf(p));
      return '<div class="sp-seq-item" draggable="true" data-sp-idx="' + i + '" data-sp-id="' + esc(id) + '">' +
        '<span class="mono sp-no">' + (i + 1) + '</span>' +
        (thumb ? '<img src="' + String(thumb).replace(/"/g, '&quot;') + '" alt="">' : '<span class="sp-noimg"></span>') +
        '<span class="sp-seq-meta"><b>' + esc(p.name) + '</b><span class="mono">점수 ' + scoreOf(p) + ' · 밝기 ' + br + ' · 색온도 ' + (temp > 0 ? '+' : '') + temp + ' · ' + esc(p.grade || '') + '</span></span>' +
        '<span class="sp-seq-btns"><button type="button" class="chip" data-sp-mv="-1" aria-label="위로">↑</button><button type="button" class="chip" data-sp-mv="1" aria-label="아래로">↓</button></span>' +
        '</div>';
    }).join('');
  }

  function moveSeq(from, to) {
    if (from < 0 || to < 0 || from >= state.order.length || to >= state.order.length || from === to) return;
    var id = state.order.splice(from, 1)[0];
    state.order.splice(to, 0, id);
    renderSeq();
  }

  function saveSeq() {
    try { root.localStorage.setItem(LS_SEQ, JSON.stringify({ order: state.order, sortMode: state.sortMode, savedAt: Date.now() })); } catch (e) {}
    toast(state.order.length + '장 캐러셀 순서를 저장했어요');
    state.lastSeq = { order: state.order.slice(), sortMode: state.sortMode };
    return state.lastSeq;
  }

  /* ---------- 사진 캔버스 캐시 ---------- */

  function loadCanvas(id, maxSide) {
    maxSide = maxSide || 1000;
    if (state.canvases[id] && state.canvases[id].maxSide >= maxSide) return Promise.resolve(state.canvases[id].canvas);
    return new Promise(function (resolve) {
      if (!root.PSApp || !root.PSApp.getPhotoBlob) { resolve(null); return; }
      root.PSApp.getPhotoBlob(id).then(function (res) {
        if (!res || !res.blob) { resolve(null); return; }
        var url = URL.createObjectURL(res.blob);
        var img = new Image();
        img.onload = function () {
          var s = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
          var w = Math.max(1, Math.round(img.naturalWidth * s)), h = Math.max(1, Math.round(img.naturalHeight * s));
          var c = document.createElement('canvas'); c.width = w; c.height = h;
          var ctx = c.getContext('2d', { willReadFrequently: true });
          ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, w, h);
          URL.revokeObjectURL(url);
          state.canvases[id] = { canvas: c, maxSide: maxSide };
          resolve(c);
        };
        img.onerror = function () { URL.revokeObjectURL(url); resolve(null); };
        img.src = url;
      }).catch(function () { resolve(null); });
    });
  }

  /* cover-fit draw: 원본 비율을 유지하며 대상 사각형을 가득 채운다 (가운데 크롭) */
  function drawCover(ctx, src, dx, dy, dw, dh) {
    var sw = src.width, sh = src.height;
    var k = Math.max(dw / sw, dh / sh);
    var cw = dw / k, ch = dh / k;
    var sx = (sw - cw) / 2, sy = (sh - ch) / 2;
    ctx.drawImage(src, sx, sy, cw, ch, dx, dy, dw, dh);
  }

  /* ---------- ⑳ 콜라주 ---------- */

  var COLLAGE = {
    '2x2': { w: 1080, h: 1080, slots: [[0, 0, 540, 540], [540, 0, 540, 540], [0, 540, 540, 540], [540, 540, 540, 540]], need: 4, label: '2×2 (4컷)' },
    '3x3': { w: 1080, h: 1080, slots: [[0, 0, 360, 360], [360, 0, 360, 360], [720, 0, 360, 360], [0, 360, 360, 360], [360, 360, 360, 360], [720, 360, 360, 360], [0, 720, 360, 360], [360, 720, 360, 360], [720, 720, 360, 360]], need: 9, label: '3×3 (9컷)' },
    // 매거진: 왼쪽 큰 히어로 1컷(680×1350) + 오른쪽 2×2 4컷
    'magazine': { w: 1080, h: 1350, slots: [[0, 0, 680, 1350], [680, 0, 400, 675], [680, 675, 400, 675], [0, 0, 0, 0]], need: 3, label: '매거진 (히어로+2컷)' }
  };

  function planLayout(layout) {
    var L = COLLAGE[layout] || COLLAGE['2x2'];
    if (layout === 'magazine') {
      // 매거진: 큰 히어로(top, 1080×760) + 아래 3컷 (360×590) — 4컷 배치
      return { w: 1080, h: 1350, slots: [[0, 0, 1080, 760], [0, 760, 360, 590], [360, 760, 360, 590], [720, 760, 360, 590]] };
    }
    // 레이아웃 칸 수를 그대로 사용한다(사진이 적으면 순환 반복해서 채운다)
    return { w: L.w, h: L.h, slots: L.slots.slice() };
  }

  /* 콜라주 캔버스 생성 (순수 캔버스 함수 · srcCanvases 는 순서대로) */
  function buildCollage(layout, srcCanvases, opts) {
    opts = opts || {};
    var gap = opts.gap != null ? opts.gap : 10;
    var plan = planLayout(layout, srcCanvases.length);
    var cv = document.createElement('canvas'); cv.width = plan.w; cv.height = plan.h;
    var ctx = cv.getContext('2d');
    ctx.fillStyle = opts.bg || '#0B0B0C'; ctx.fillRect(0, 0, plan.w, plan.h);
    plan.slots.forEach(function (sl, i) {
      var src = srcCanvases[i % srcCanvases.length];
      if (!src) return;
      var x = sl[0] + gap / 2, y = sl[1] + gap / 2, w = sl[2] - gap, h = sl[3] - gap;
      ctx.save();
      ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
      drawCover(ctx, src, x, y, w, h);
      ctx.restore();
    });
    cv._plan = plan;
    return cv;
  }

  function runCollage() {
    var ids = state.order.length ? state.order : candidateIds();
    if (!ids.length) { toast('사진을 먼저 불러오세요'); return Promise.resolve(null); }
    var layout = state.layout;
    var plan = planLayout(layout, ids.length);
    var need = plan.slots.length;
    var chosen = [];
    for (var i = 0; i < need; i++) chosen.push(ids[i % ids.length]);
    var chain = Promise.resolve(), srcs = [];
    chosen.forEach(function (id) {
      chain = chain.then(function () { return loadCanvas(id, 900).then(function (c) { if (c) srcs.push(c); }); });
    });
    return chain.then(function () {
      if (!srcs.length) { toast('사진을 불러오지 못했어요'); return null; }
      var cv = buildCollage(layout, srcs);
      state.collageCanvas = cv;
      var show = $('spCollageCanvas');
      if (show) {
        var pw = 640, ph = Math.round(pw * cv.height / cv.width);
        show.width = pw; show.height = ph;
        show.getContext('2d').drawImage(cv, 0, 0, pw, ph);
      }
      state.lastCollage = { layout: layout, w: cv.width, h: cv.height, slots: cv._plan.slots.length, ids: chosen.slice(0, srcs.length) };
      var info = $('spInfo');
      if (info) info.textContent = '콜라주 ' + (COLLAGE[layout] ? COLLAGE[layout].label : layout) + ' · ' + cv.width + '×' + cv.height + ' · ' + cv._plan.slots.length + '컷';
      return state.lastCollage;
    });
  }

  /* ================================================================== */
  /* ㉑ 5색 팔레트 (K-means · 결정적 초기 중심)                            */
  /* ================================================================== */

  function rgbToHex(r, g, b) {
    return '#' + [r, g, b].map(function (v) { return ('0' + clamp(Math.round(v), 0, 255).toString(16)).slice(-2); }).join('').toUpperCase();
  }
  function hexToRgb(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
    if (!m) return { r: 128, g: 128, b: 128 };
    var n = parseInt(m[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  /* ImageData → 대표 k색 [{r,g,b,hex,ratio}] (ratio 내림차순, 합 = 1) */
  function extractPalette(imgData, k, iters) {
    k = k || 5; iters = iters || 10;
    var d = imgData.data, n = imgData.width * imgData.height;
    var stride = Math.max(1, Math.floor(n / 12000));
    var samples = [];
    for (var i = 0; i < n; i += stride) {
      var p = i * 4;
      if (d[p + 3] < 8) continue;
      samples.push([d[p], d[p + 1], d[p + 2]]);
    }
    if (!samples.length) return [];
    // 초기 중심: 밝기 순 정렬 후 균등 분위수 (랜덤 없이 결정적)
    samples.sort(function (a, b) { return (a[0] * 0.299 + a[1] * 0.587 + a[2] * 0.114) - (b[0] * 0.299 + b[1] * 0.587 + b[2] * 0.114); });
    var centers = [];
    for (var c = 0; c < k; c++) {
      var s = samples[Math.min(samples.length - 1, Math.floor((c + 0.5) / k * samples.length))];
      centers.push([s[0], s[1], s[2]]);
    }
    var assign = new Int32Array(samples.length);
    for (var it = 0; it < iters; it++) {
      var sumR = new Float64Array(k), sumG = new Float64Array(k), sumB = new Float64Array(k), cnt = new Int32Array(k);
      for (var si = 0; si < samples.length; si++) {
        var smp = samples[si], best = 0, bd = Infinity;
        for (var ci = 0; ci < k; ci++) {
          var dr = smp[0] - centers[ci][0], dg = smp[1] - centers[ci][1], db = smp[2] - centers[ci][2];
          var dd = dr * dr + dg * dg + db * db;
          if (dd < bd) { bd = dd; best = ci; }
        }
        assign[si] = best; cnt[best]++; sumR[best] += smp[0]; sumG[best] += smp[1]; sumB[best] += smp[2];
      }
      for (var cj = 0; cj < k; cj++) {
        if (cnt[cj] > 0) centers[cj] = [sumR[cj] / cnt[cj], sumG[cj] / cnt[cj], sumB[cj] / cnt[cj]];
      }
    }
    var cntF = new Int32Array(k);
    for (var sj = 0; sj < samples.length; sj++) cntF[assign[sj]]++;
    var out = centers.map(function (ce, idx) {
      var r = Math.round(ce[0]), g = Math.round(ce[1]), b = Math.round(ce[2]);
      return { r: r, g: g, b: b, hex: rgbToHex(r, g, b), ratio: cntF[idx] / samples.length };
    }).filter(function (x) { return x.ratio > 0.005; });
    out.sort(function (a, b) { return b.ratio - a.ratio; });
    return out.slice(0, k);
  }

  function canvasImageData(cv) {
    var c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height;
    var ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(cv, 0, 0);
    return ctx.getImageData(0, 0, cv.width, cv.height);
  }

  function paletteFor(id) {
    if (state.palette[id]) return Promise.resolve(state.palette[id]);
    return loadCanvas(id, 300).then(function (cv) {
      if (!cv) return [];
      // 300px 이하로 줄여 K-means 샘플 수를 제한
      var small = document.createElement('canvas');
      var sc = Math.min(1, 220 / Math.max(cv.width, cv.height));
      small.width = Math.max(4, Math.round(cv.width * sc)); small.height = Math.max(4, Math.round(cv.height * sc));
      small.getContext('2d').drawImage(cv, 0, 0, small.width, small.height);
      var pal = extractPalette(canvasImageData(small), 5, 10);
      state.palette[id] = pal;
      return pal;
    });
  }

  function renderPalette(pal) {
    var box = $('spPalette');
    if (!box) return;
    if (!pal || !pal.length) { box.innerHTML = '<p class="gs-empty">팔레트를 추출할 사진이 없어요.</p>'; return; }
    box.innerHTML = pal.map(function (c) {
      return '<button type="button" class="sp-swatch" data-sp-hex="' + c.hex + '" title="HEX 복사">' +
        '<i style="background:' + c.hex + '"></i>' +
        '<b class="mono">' + c.hex + '</b>' +
        '<span class="mono">' + Math.round(c.ratio * 100) + '%</span>' +
        '<span class="sp-ratio-bar"><i style="width:' + Math.round(c.ratio * 100) + '%;background:' + c.hex + '"></i></span>' +
        '</button>';
    }).join('');
  }

  async function runPalette() {
    var ids = state.order.length ? state.order : candidateIds();
    if (!ids.length) { toast('사진을 먼저 불러오세요'); return null; }
    var id = ids[0];
    var pal = await paletteFor(id);
    state.paletteFor = id;
    renderPalette(pal);
    state.lastPalette = { photoId: id, colors: pal };
    return state.lastPalette;
  }

  /* 무드보드 카드 1080×1350: 상단 대표 사진 + 5색 비율 바 + HEX + 제목/작가 서명 */
  function buildMoodboard(photoCanvas, pal, title) {
    var W = 1080, H = 1350;
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var ctx = cv.getContext('2d');
    ctx.fillStyle = '#0B0B0C'; ctx.fillRect(0, 0, W, H);
    // 헤더
    ctx.fillStyle = '#31A8FF'; ctx.font = '700 22px Inter, sans-serif'; ctx.fillText('MOODBOARD · PALETTE', 64, 86);
    ctx.fillStyle = '#FFFFFF'; ctx.font = '800 46px Inter, "Noto Sans KR", sans-serif'; ctx.fillText(String(title || '빛과 색의 기록').slice(0, 22), 64, 148);
    // 사진 영역 (64, 190) ~ (1016, 800) cover-fit
    ctx.save(); ctx.beginPath(); ctx.rect(64, 190, 952, 610); ctx.clip();
    if (photoCanvas) drawCover(ctx, photoCanvas, 64, 190, 952, 610);
    ctx.restore();
    // 5색 비율 바
    var bx = 64, by = 840, bw = 952, bh = 64;
    if (pal && pal.length) {
      var total = pal.reduce(function (s, c) { return s + c.ratio; }, 0) || 1;
      var cx = bx;
      pal.forEach(function (c) {
        var w = Math.max(4, Math.round(bw * c.ratio / total));
        ctx.fillStyle = c.hex; ctx.fillRect(cx, by, w, bh);
        cx += w;
      });
      // HEX + 비율
      pal.forEach(function (c, i) {
        var x = 64 + i * (952 / 5);
        ctx.fillStyle = c.hex; ctx.fillRect(x, 936, 36, 36);
        ctx.fillStyle = '#FFFFFF'; ctx.font = '700 22px Inter, monospace'; ctx.fillText(c.hex, x + 46, 962);
        ctx.fillStyle = '#9A9A9A'; ctx.font = '500 18px Inter, sans-serif'; ctx.fillText(Math.round(c.ratio / total * 100) + '%', x + 46, 992);
      });
    }
    // 푸터
    ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(64, 1210, 952, 1);
    ctx.fillStyle = '#C8C8CE'; ctx.font = '600 22px Inter, "Noto Sans KR", sans-serif';
    ctx.fillText('대표 5색 팔레트 · K-means 추출', 64, 1262);
    ctx.fillStyle = '#767676'; ctx.font = '500 20px Inter, sans-serif'; ctx.textAlign = 'right';
    ctx.fillText('© latioght', 1016, 1262); ctx.textAlign = 'left';
    return cv;
  }

  async function runMoodboard() {
    var ids = state.order.length ? state.order : candidateIds();
    if (!ids.length) { toast('사진을 먼저 불러오세요'); return null; }
    var id = ids[0];
    var pal = await paletteFor(id);
    renderPalette(pal);
    var src = await loadCanvas(id, 900);
    var cv = buildMoodboard(src, pal, (root.PSApp && root.PSApp.getPhoto ? (photoById(id) || {}).name : '') || 'Moodboard');
    state.moodCanvas = cv;
    var show = $('spMoodCanvas');
    if (show) {
      var pw = 400, ph = Math.round(pw * cv.height / cv.width);
      show.width = pw; show.height = ph;
      show.getContext('2d').drawImage(cv, 0, 0, pw, ph);
    }
    state.lastMood = { photoId: id, colors: pal, w: cv.width, h: cv.height };
    var info = $('spInfo');
    if (info) info.textContent = '무드보드 ' + cv.width + '×' + cv.height + ' · ' + pal.length + '색 (' + pal.map(function (c) { return c.hex; }).join(' ') + ')';
    return state.lastMood;
  }

  /* ---------- 저장 ---------- */

  function saveCanvas(cv, kind) {
    if (!cv) { toast('먼저 만들어 주세요'); return Promise.resolve(null); }
    return new Promise(function (resolve) {
      cv.toBlob(function (blob) {
        if (!blob) { resolve(null); return; }
        var name = kind === 'mood' ? '포토셀렉터_무드보드.png' : '포토셀렉터_콜라주_' + state.layout + '.png';
        var A = (typeof root.PSAndroid !== 'undefined' && root.PSAndroid) ? root.PSAndroid : null;
        if (A && typeof A.saveToGalleryAlbum === 'function') {
          var fr = new FileReader();
          fr.onload = function () {
            var ret = A.saveToGalleryAlbum('Pack', name, String(fr.result || ''));
            var ok = (Number(ret) === 1 || ret === true);
            toast(ok ? '갤러리에 저장했어요' : '갤러리 저장에 실패했어요');
            resolve({ ok: ok, name: name, size: blob.size, mode: 'mediastore', w: cv.width, h: cv.height });
          };
          fr.readAsDataURL(blob);
        } else {
          root.PSApp.downloadBlob(name, blob);
          if (kind === 'mood') state.lastMoodSave = { name: name, size: blob.size, mode: 'download', w: cv.width, h: cv.height };
          else state.lastCollageSave = { name: name, size: blob.size, mode: 'download', w: cv.width, h: cv.height };
          toast((kind === 'mood' ? '무드보드' : '콜라주') + ' PNG 를 저장했어요');
          resolve(kind === 'mood' ? state.lastMoodSave : state.lastCollageSave);
        }
      }, 'image/png');
    });
  }

  function onShow() {
    buildOrder();
  }

  function bind() {
    if (state.inited) return;
    state.inited = true;
    var scope = $('spScope');
    if (scope) scope.addEventListener('change', function () { state.scope = scope.value; buildOrder(); });
    var sortBox = $('spSortMode');
    if (sortBox) sortBox.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-sp-sort]') : null;
      if (!b) return;
      Array.prototype.forEach.call(sortBox.querySelectorAll('[data-sp-sort]'), function (x) { x.classList.toggle('is-on', x === b); x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      buildOrder(b.getAttribute('data-sp-sort'));
    });
    var list = $('spSeqList');
    if (list) {
      list.addEventListener('click', function (ev) {
        var mv = ev.target.closest ? ev.target.closest('[data-sp-mv]') : null;
        if (!mv) return;
        var item = mv.closest('.sp-seq-item');
        if (!item) return;
        var idx = Number(item.getAttribute('data-sp-idx'));
        moveSeq(idx, idx + Number(mv.getAttribute('data-sp-mv')));
      });
      list.addEventListener('dragstart', function (ev) {
        var item = ev.target.closest ? ev.target.closest('.sp-seq-item') : null;
        if (!item) return;
        state.dragIdx = Number(item.getAttribute('data-sp-idx'));
        try { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', String(state.dragIdx)); } catch (e) {}
      });
      list.addEventListener('dragover', function (ev) { ev.preventDefault(); });
      list.addEventListener('drop', function (ev) {
        ev.preventDefault();
        var item = ev.target.closest ? ev.target.closest('.sp-seq-item') : null;
        if (!item || state.dragIdx < 0) return;
        moveSeq(state.dragIdx, Number(item.getAttribute('data-sp-idx')));
        state.dragIdx = -1;
      });
    }
    var saveS = $('spSeqSave'); if (saveS) saveS.addEventListener('click', saveSeq);
    var layBox = $('spCollageLayout');
    if (layBox) layBox.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-sp-layout]') : null;
      if (!b) return;
      state.layout = b.getAttribute('data-sp-layout');
      Array.prototype.forEach.call(layBox.querySelectorAll('[data-sp-layout]'), function (x) { x.classList.toggle('is-on', x === b); x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
    });
    var cBtn = $('spCollageBtn'); if (cBtn) cBtn.addEventListener('click', function () { runCollage(); });
    var cSv = $('spCollageSave'); if (cSv) cSv.addEventListener('click', function () { saveCanvas(state.collageCanvas, 'collage'); });
    var mBtn = $('spMoodBtn'); if (mBtn) mBtn.addEventListener('click', function () { runMoodboard(); });
    var mSv = $('spMoodSave'); if (mSv) mSv.addEventListener('click', function () { saveCanvas(state.moodCanvas, 'mood'); });
    var palBox = $('spPalette');
    if (palBox) palBox.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-sp-hex]') : null;
      if (!b) return;
      var hex = b.getAttribute('data-sp-hex');
      var okToast = function () { toast(hex + ' 복사됨'); };
      try {
        if (root.navigator && root.navigator.clipboard && root.navigator.clipboard.writeText) root.navigator.clipboard.writeText(hex).then(okToast, function () { toast(hex); });
        else toast(hex);
      } catch (e) { toast(hex); }
    });
    root.addEventListener('ps-tool-shown', function (ev) { if (ev && ev.detail && ev.detail.tool === 'pack') onShow(); });
    root.addEventListener('ps-restored', function () { if (state.inited) buildOrder(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  root.PSStudioPack = {
    COLLAGE: COLLAGE, state: state, tempOf: tempOf, brightOf: brightOf, scoreOf: scoreOf,
    sortPhotos: sortPhotos, planLayout: planLayout, buildCollage: buildCollage,
    rgbToHex: rgbToHex, hexToRgb: hexToRgb, extractPalette: extractPalette, buildMoodboard: buildMoodboard,
    buildOrder: buildOrder, runCollage: runCollage, runPalette: runPalette, runMoodboard: runMoodboard,
    saveSeq: saveSeq, saveCanvas: saveCanvas, loadCanvas: loadCanvas, paletteFor: paletteFor
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.PSStudioPack;
})(typeof window !== 'undefined' ? window : globalThis);
