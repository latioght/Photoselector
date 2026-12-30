/* PhotoContactSheet (v14) — ㉝ 필름 35mm 밀착 인화지 (Contact Sheet)
 * - AE-1 필름 롤이나 고른 사진 최대 36컷을 검은 배경 · 35mm 스프로킷 천공 · 프레임 번호(01A~36A) ·
 *   헤더(예: Canon AE-1 · Kodak ColorPlus 200 · 2026-08-04)가 들어간 고해상도 포스터 1장으로 만든다.
 * - 6열 × 최대 6행(36컷) · 프레임 비율 3:2 · 행마다 위아래 천공 띠.
 * - APK 는 Pictures/포토셀렉터/Contact/ 갤러리, 웹은 PNG 파일 다운로드.
 * - 외부 라이브러리 없음 · 이 기기 안에서만 그린다. */
(function (root) {
  'use strict';

  var S = root.PSSafe || { escHtml: function (x) { return String(x).replace(/[<>&"]/g, ''); } };
  var esc = S.escHtml;

  var MAX_FRAMES = 36;
  var COLS = 6;
  var POSTER_W = 2400;

  var state = { inited: false, scope: 'film', busy: false, last: null, canvas: null };

  function $(id) { return document.getElementById(id); }
  function toast(msg) { try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast(msg); } catch (e) {} }
  function psAndroid() { try { return (typeof root.PSAndroid !== 'undefined' && root.PSAndroid) ? root.PSAndroid : null; } catch (e) { return null; } }

  /* 프레임 번호: 0 → "01A", 35 → "36A" */
  function frameLabel(i) { var n = (i | 0) + 1; return (n < 10 ? '0' + n : '' + n) + 'A'; }

  function photos() { return (root.PSApp && root.PSApp.getAllPhotos) ? root.PSApp.getAllPhotos() : []; }

  /* 범위별 대상 사진 고르기 (최대 36컷) */
  function pickPhotos(all, scope) {
    all = Array.isArray(all) ? all : [];
    var out = [];
    if (scope === 'selected') {
      out = all.filter(function (p) { return p.selected; });
      if (!out.length) out = all.slice();
    } else if (scope === 'film') {
      out = all.filter(function (p) { return p.filmMeta && (p.filmMeta.filmName || p.filmMeta.camera); });
      if (!out.length) out = all.slice();
    } else {
      out = all.slice();
    }
    // 촬영일 오름차순(필름 롤 순서처럼) — 날짜가 같으면 이름 순
    out.sort(function (a, b) {
      var da = (a.filmMeta && a.filmMeta.date) || a.taken || (a.name || '').slice(0, 10);
      var db = (b.filmMeta && b.filmMeta.date) || b.taken || (b.name || '').slice(0, 10);
      return da < db ? -1 : (da > db ? 1 : String(a.name).localeCompare(String(b.name)));
    });
    return out.slice(0, MAX_FRAMES);
  }

  /* 헤더 기본값을 사진 메타에서 채운다 */
  function fillHeaderDefaults(list) {
    var cam = $('csCamera'), film = $('csFilm'), date = $('csDate');
    if (!list || !list.length) return;
    var fm = null;
    for (var i = 0; i < list.length; i++) if (list[i].filmMeta && (list[i].filmMeta.filmName || list[i].filmMeta.camera)) { fm = list[i].filmMeta; break; }
    var ex = list[0].exif && list[0].exif.found ? list[0].exif : null;
    if (cam && !cam.value) cam.value = (fm && fm.camera) || (ex && ex.model) || 'Canon AE-1';
    if (film && !film.value) film.value = (fm && fm.filmName) || 'Kodak ColorPlus 200';
    if (date && !date.value) date.value = (fm && fm.date) || list[0].taken || (list[0].name || '').slice(0, 10) || '';
  }

  /* blob → Image 원소 */
  function loadImageFor(id) {
    if (!root.PSApp || !root.PSApp.getPhotoBlob) return Promise.resolve(null);
    return root.PSApp.getPhotoBlob(id).then(function (res) {
      if (!res || !res.blob) return null;
      var url = URL.createObjectURL(res.blob);
      return new Promise(function (resolve) {
        var img = new Image();
        img.onload = function () { resolve({ img: img, url: url }); };
        img.onerror = function () { URL.revokeObjectURL(url); resolve(null); };
        img.src = url;
      });
    }).catch(function () { return null; });
  }

  /* 밀착 인화지 캔버스 생성. opts: { photos, images(Image[]), header:{camera,film,date,title}, maxFrames } */
  function buildSheet(opts) {
    var list = (opts.photos || []).slice(0, opts.maxFrames || MAX_FRAMES);
    var imgs = opts.images || [];
    var hd = opts.header || {};
    var W = POSTER_W;
    var margin = 64, colGap = 26, rowGap = 16;
    var frameW = Math.floor((W - margin * 2 - (COLS - 1) * colGap) / COLS);
    var frameH = Math.round(frameW / 1.5);
    var sprocket = 38;                       // 천공 띠 높이
    var stripH = frameH + sprocket * 2;
    var headerH = 236, footerH = 112;
    var rows = Math.max(1, Math.ceil(Math.max(list.length, 1) / COLS));
    var H = margin + headerH + rows * stripH + (rows - 1) * rowGap + footerH + margin;

    var cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    var ctx = cv.getContext('2d');
    // 검은 인화지 배경
    ctx.fillStyle = '#080808'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#0D0D0D'; ctx.fillRect(margin - 18, margin - 18, W - (margin - 18) * 2, H - (margin - 18) * 2);

    // 헤더: 카메라 · 필름 (큰 글자) / 날짜 · 제목 (작은 글자)
    var camTxt = String(hd.camera || 'Canon AE-1');
    var filmTxt = String(hd.film || '');
    var dateTxt = String(hd.date || '');
    var titleTxt = String(hd.title || 'CONTACT SHEET · 35mm');
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#F2F2F2'; ctx.font = '800 64px Inter, "Noto Sans KR", sans-serif'; ctx.textAlign = 'left';
    ctx.fillText((camTxt + (filmTxt ? ' · ' + filmTxt : '')).slice(0, 46), margin, margin + 78);
    ctx.fillStyle = '#9A9A9A'; ctx.font = '600 30px Inter, "Noto Sans KR", sans-serif';
    ctx.fillText(titleTxt.slice(0, 40), margin, margin + 128);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#E8E8E8'; ctx.font = '700 34px Inter, sans-serif';
    ctx.fillText(dateTxt.slice(0, 22), W - margin, margin + 78);
    ctx.fillStyle = '#8A8A8A'; ctx.font = '600 26px Inter, sans-serif';
    ctx.fillText(list.length + ' / ' + MAX_FRAMES + ' frames · © latioght', W - margin, margin + 128);
    ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(margin, margin + 168); ctx.lineTo(W - margin, margin + 168); ctx.stroke();

    // 행마다 필름 스트립
    for (var r = 0; r < rows; r++) {
      var sy = margin + headerH + r * (stripH + rowGap);
      // 스트립 바탕
      ctx.fillStyle = '#111111'; ctx.fillRect(margin - 18, sy, W - (margin - 18) * 2, stripH);
      // 천공 (위·아래 띠)
      var holeW = 30, holeH = 20, holeGap = 26;
      var step = holeW + holeGap;
      var holeCount = Math.floor((W - margin * 2) / step);
      var startX = margin + ((W - margin * 2) - holeCount * step + holeGap) / 2;
      for (var hi = 0; hi < holeCount; hi++) {
        var hx = startX + hi * step;
        roundRect(ctx, hx, sy + 9, holeW, holeH, 5); ctx.fillStyle = '#DADADA'; ctx.fill();
        roundRect(ctx, hx, sy + stripH - 9 - holeH, holeW, holeH, 5); ctx.fillStyle = '#DADADA'; ctx.fill();
      }
      // 프레임 6칸
      for (var c = 0; c < COLS; c++) {
        var idx = r * COLS + c;
        var fx = margin + c * (frameW + colGap);
        var fy = sy + sprocket;
        // 프레임 바탕(미노광 칸은 더 어둡게)
        ctx.fillStyle = idx < list.length ? '#000000' : '#0A0A0A';
        ctx.fillRect(fx, fy, frameW, frameH);
        if (idx < list.length) {
          var img = imgs[idx];
          if (img && img.naturalWidth) {
            // cover 크롭으로 프레임을 가득 채운다
            var sc = Math.max(frameW / img.naturalWidth, frameH / img.naturalHeight);
            var dw = img.naturalWidth * sc, dh = img.naturalHeight * sc;
            ctx.save();
            ctx.beginPath(); ctx.rect(fx, fy, frameW, frameH); ctx.clip();
            ctx.drawImage(img, fx + (frameW - dw) / 2, fy + (frameH - dh) / 2, dw, dh);
            ctx.restore();
          }
        }
        // 프레임 테두리
        ctx.strokeStyle = idx < list.length ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.06)';
        ctx.lineWidth = 1.5; ctx.strokeRect(fx + 0.5, fy + 0.5, frameW - 1, frameH - 1);
        // 프레임 번호 (01A ~ 36A) — 스트립 아래쪽 띠에 새긴다
        ctx.fillStyle = idx < list.length ? '#F2F2F2' : '#4A4A4A';
        ctx.font = '700 26px Inter, monospace'; ctx.textAlign = 'left';
        var lbl = frameLabel(idx);
        ctx.fillText(lbl, fx + 2, fy + frameH + 31);
        // 이름(짧게) 오른쪽 정렬 — 번호와 겹치지 않게 남은 폭에 맞춰 줄인다
        if (idx < list.length) {
          var lblW = ctx.measureText(lbl).width;
          var avail = Math.max(0, frameW - lblW - 16);
          ctx.fillStyle = 'rgba(255,255,255,0.42)'; ctx.font = '500 18px Inter, sans-serif'; ctx.textAlign = 'right';
          var nm = String(list[idx].name || '');
          while (nm.length > 4 && ctx.measureText(nm).width > avail) nm = nm.slice(0, -2);
          if (nm.length > 4 && nm !== list[idx].name) nm += '…';
          ctx.fillText(nm, fx + frameW - 2, fy + frameH + 30);
        }
      }
    }

    // 푸터
    var fy2 = H - margin - 36;
    ctx.fillStyle = '#767676'; ctx.font = '600 24px Inter, "Noto Sans KR", sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('Photoselector · 35mm 밀착 인화지', margin, fy2);
    ctx.textAlign = 'right';
    ctx.fillText('© latioght', W - margin, fy2);
    return cv;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function headerFromUi() {
    return {
      camera: $('csCamera') ? String($('csCamera').value || '').trim() : '',
      film: $('csFilm') ? String($('csFilm').value || '').trim() : '',
      date: $('csDate') ? String($('csDate').value || '').trim() : '',
      title: $('csTitle') ? String($('csTitle').value || '').trim() : 'CONTACT SHEET · 35mm'
    };
  }

  /* 화면 미리보기용: 선택 범위 사진 → 이미지 로드 → 캔버스 생성 */
  function generate() {
    if (state.busy) return Promise.resolve(null);
    var scope = ($('csScope') && $('csScope').value) || state.scope || 'film';
    state.scope = scope;
    var list = pickPhotos(photos(), scope);
    fillHeaderDefaults(list);
    if (!list.length) { toast('만들 사진이 없어요 — 먼저 사진을 추가해 주세요'); return Promise.resolve(null); }
    state.busy = true;
    var info = $('csInfo'); if (info) info.textContent = '밀착 인화지를 만드는 중… (' + list.length + '컷)';
    var chain = Promise.resolve();
    var loaded = [];
    list.forEach(function (p, i) {
      chain = chain.then(function () {
        return loadImageFor(p.id).then(function (res) {
          loaded[i] = res ? res.img : null;
        });
      });
    });
    return chain.then(function () {
      var cv = buildSheet({ photos: list, images: loaded, header: headerFromUi(), maxFrames: MAX_FRAMES });
      // 미리보기 캔버스에 그대로 복사
      var prev = $('csCanvas');
      if (prev) {
        prev.width = cv.width; prev.height = cv.height;
        prev.getContext('2d').drawImage(cv, 0, 0);
      }
      // 내보내기용 원본은 따로 보관
      state.canvas = cv;
      state.last = { frames: list.length, w: cv.width, h: cv.height, header: headerFromUi(), ids: list.map(function (p) { return p.id; }) };
      state.busy = false;
      if (info) info.textContent = list.length + '컷 · ' + cv.width + '×' + cv.height + 'px 포스터 준비 완료 — "PNG 저장"을 누르면 내보냅니다.';
      return state.last;
    }).catch(function (e) {
      state.busy = false;
      toast('밀착 인화지 생성 실패: ' + (e && e.message ? e.message : e));
      return null;
    });
  }

  function canvasToBlob(cv) { return new Promise(function (resolve) { cv.toBlob(function (b) { resolve(b); }, 'image/png'); }); }
  function blobToDataUrl(blob) {
    return new Promise(function (resolve) { var r = new FileReader(); r.onload = function () { resolve(String(r.result || '')); }; r.onerror = function () { resolve(''); }; r.readAsDataURL(blob); });
  }

  function savePng() {
    if (!state.canvas) { toast('먼저 밀착 인화지를 생성해 주세요'); return Promise.resolve(null); }
    var hd = headerFromUi();
    var name = '포토셀렉터_밀착인화지_' + (hd.camera || 'film').replace(/[^A-Za-z0-9]+/g, '').slice(0, 14) + '_' + (hd.date || '').replace(/[^0-9]/g, '').slice(0, 8) + '.png';
    return canvasToBlob(state.canvas).then(function (blob) {
      if (!blob) { toast('PNG 를 만들지 못했어요'); return null; }
      var A = psAndroid();
      if (A && typeof A.saveToGalleryAlbum === 'function') {
        return blobToDataUrl(blob).then(function (url) {
          var ret = A.saveToGalleryAlbum('Contact', name, url);
          var ok = (Number(ret) === 1 || ret === true);
          var info = $('csInfo'); if (info) info.textContent = ok ? ('Pictures/포토셀렉터/Contact/ 에 저장: ' + name) : '갤러리 저장에 실패했어요';
          toast(ok ? '밀착 인화지를 갤러리에 저장했어요' : '갤러리 저장에 실패했어요');
          return { ok: ok, name: name, size: blob.size, mode: 'mediastore' };
        });
      }
      root.PSApp.downloadBlob(name, blob);
      var info2 = $('csInfo'); if (info2) info2.textContent = name + ' (' + Math.round(blob.size / 1024) + 'KB) 저장 완료';
      state.lastExport = { name: name, size: blob.size, mode: 'download', w: state.canvas.width, h: state.canvas.height };
      toast('밀착 인화지 PNG 를 저장했어요');
      return state.lastExport;
    });
  }

  function renderCount() {
    var scope = ($('csScope') && $('csScope').value) || state.scope || 'film';
    var list = pickPhotos(photos(), scope);
    var c = $('csCount');
    if (c) c.textContent = list.length + '컷 선택 (최대 ' + MAX_FRAMES + '컷)';
    return list;
  }

  function bind() {
    if (state.inited) return;
    state.inited = true;
    var build = $('csBuild');
    if (build) build.addEventListener('click', function () { generate(); });
    var save = $('csSave');
    if (save) save.addEventListener('click', function () { savePng(); });
    var scope = $('csScope');
    if (scope) scope.addEventListener('change', function () {
      state.scope = scope.value;
      var list = renderCount();
      fillHeaderDefaults(list);
      if (state.canvas) generate();
    });
    ['csCamera', 'csFilm', 'csDate', 'csTitle'].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener('change', function () { if (state.canvas) generate(); });
    });
    root.addEventListener('ps-tool-shown', function (ev) {
      if (ev && ev.detail && ev.detail.tool === 'contact') {
        var list = renderCount();
        fillHeaderDefaults(list);
        if (!state.canvas) generate();
      }
    });
    root.addEventListener('ps-restored', function () { renderCount(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  root.PSContactSheet = {
    MAX_FRAMES: MAX_FRAMES, COLS: COLS, frameLabel: frameLabel, pickPhotos: pickPhotos,
    buildSheet: buildSheet, generate: generate, savePng: savePng, state: state
  };
})(typeof window !== 'undefined' ? window : globalThis);
