/* PhotoPrintCheck (v14) — ⑭ 인쇄·전시·액자 비율/해상도(300dpi) 체크
 * - 규격 프리셋(4×6 · 5×7 · A4 · A3 · A2 · 전시 20×30" · 정사각 12×12" · 직접 cm/inch)과
 *   선택한 사진의 실제 픽셀(w×h), 그리고 내 카메라(EOS 5D Mark IV 6720×4480 · EOS 80D 6000×4000)를
 *   나란히 놓고 인화 시 유효 DPI 를 계산한다.
 * - DPI 기준(가득 채우기 = 종이를 덮도록 잘라 인화):
 *     DPI = min(pxW / 종이폭in, pxH / 종이높이in)  → 300 이상 우수 / 200~299 양호 / 150~199 주의 / 150 미만 부족
 *   종이에 사진 전체를 맞추는(여백 생김) 경우의 DPI 도 함께 보여 준다.
 * - 크롭 시각화: 종이 비율에 맞게 가운데 크롭할 때 잘려 나가는 영역(%)을 사진 위에 겹쳐 보여 준다.
 * - 외부 라이브러리 없음 · 이 기기 안에서만 계산. */
(function (root) {
  'use strict';

  var S = root.PSSafe || { escHtml: function (x) { return String(x).replace(/[<>&"]/g, ''); } };
  var esc = S.escHtml;

  /* 종이 규격 — 단위는 계산 시 인치로 바꾼다 */
  var PRESETS = [
    { id: '4x6', name: '4×6" (10×15cm)', w: 4, h: 6, unit: 'in' },
    { id: '5x7', name: '5×7" (13×18cm)', w: 5, h: 7, unit: 'in' },
    { id: 'a4', name: 'A4 (210×297mm)', w: 210, h: 297, unit: 'mm' },
    { id: 'a3', name: 'A3 (297×420mm)', w: 297, h: 420, unit: 'mm' },
    { id: 'a2', name: 'A2 (420×594mm)', w: 420, h: 594, unit: 'mm' },
    { id: 'exhibit2030', name: '전시 20×30" (508×762mm)', w: 20, h: 30, unit: 'in' },
    { id: 'square12', name: '정사각 12×12" (305×305mm)', w: 12, h: 12, unit: 'in' },
    { id: 'custom', name: '직접 입력 (cm/inch)', w: 10, h: 15, unit: 'cm' }
  ];
  var CAMERAS = [
    { id: '5d4', name: 'EOS 5D Mark IV', short: '5D4', pxW: 6720, pxH: 4480 },
    { id: '80d', name: 'EOS 80D', short: '80D', pxW: 6000, pxH: 4000 }
  ];
  var GRADE = {
    excellent: { label: '우수', cls: 'pc-excellent', min: 300 },
    good: { label: '양호', cls: 'pc-good', min: 200 },
    caution: { label: '주의', cls: 'pc-caution', min: 150 },
    poor: { label: '부족', cls: 'pc-poor', min: 0 }
  };

  var state = { inited: false, photoId: null, presetId: '4x6', landscape: false, last: null };

  function $(id) { return document.getElementById(id); }
  function toast(msg) { try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast(msg); } catch (e) {} }

  function toInches(v, unit) {
    v = Number(v) || 0;
    if (unit === 'mm') return v / 25.4;
    if (unit === 'cm') return v / 2.54;
    return v;
  }

  function presetById(id) {
    for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === id) return PRESETS[i];
    return PRESETS[0];
  }

  /* 프리셋 → 종이 크기(인치) {inW, inH, label} */
  function paperInches(preset, landscape, custom) {
    var w = preset.w, h = preset.h, unit = preset.unit;
    if (preset.id === 'custom' && custom) { w = custom.w; h = custom.h; unit = custom.unit; }
    var inW = toInches(w, unit), inH = toInches(h, unit);
    if (landscape) { var t = inW; inW = inH; inH = t; }
    return { inW: inW, inH: inH, label: preset.name + (landscape ? ' · 가로' : '') };
  }

  /* DPI 등급 */
  function gradeOf(dpi) {
    if (dpi >= 300) return GRADE.excellent;
    if (dpi >= 200) return GRADE.good;
    if (dpi >= 150) return GRADE.caution;
    return GRADE.poor;
  }

  /* 인화 평가: 사진 px(w×h) 과 종이(inW×inH) → DPI·크롭·필요 화소 */
  function evalPrint(pxW, pxH, inW, inH) {
    pxW = Number(pxW) || 0; pxH = Number(pxH) || 0;
    if (!(pxW > 0) || !(pxH > 0) || !(inW > 0) || !(inH > 0)) return null;
    var fillDpi = Math.min(pxW / inW, pxH / inH);     // 종이를 가득 채울 때(잘림 있음)
    var fitDpi = Math.max(pxW / inW, pxH / inH);      // 사진 전체를 넣을 때(여백 생김)
    var imgAspect = pxW / pxH, paperAspect = inW / inH;
    var cropAxis, cropPct;
    if (Math.abs(imgAspect - paperAspect) < 1e-6) { cropAxis = 'none'; cropPct = 0; }
    else if (imgAspect > paperAspect) {
      cropAxis = 'lr'; cropPct = (1 - paperAspect / imgAspect) * 100;   // 좌우가 잘림
    } else {
      cropAxis = 'tb'; cropPct = (1 - imgAspect / paperAspect) * 100;   // 위아래가 잘림
    }
    var needW = Math.ceil(inW * 300), needH = Math.ceil(inH * 300);
    var g = gradeOf(fillDpi);
    return {
      pxW: pxW, pxH: pxH, inW: inW, inH: inH,
      fillDpi: Math.round(fillDpi * 10) / 10, fitDpi: Math.round(fitDpi * 10) / 10,
      grade: g, cropAxis: cropAxis, cropPct: Math.round(cropPct * 10) / 10,
      maxPrintW: pxW / 300, maxPrintH: pxH / 300,
      needW: needW, needH: needH, needMP: (needW * needH) / 1e6,
      shortage: Math.max(0, Math.round(((needW * needH) - (pxW * pxH)) / (needW * needH) * 100))
    };
  }

  function fmtIn(v) { return (Math.round(v * 10) / 10).toFixed(1) + 'in (' + (Math.round(v * 2.54 * 10) / 10).toFixed(1) + 'cm)'; }
  function cropText(r) {
    if (!r || r.cropAxis === 'none') return '잘림 없음 (비율 일치)';
    return (r.cropAxis === 'lr' ? '좌우' : '위아래') + ' ' + r.cropPct.toFixed(1) + '% 잘림';
  }

  /* ---------- 사진 불러오기 · 크롭 시각화 ---------- */

  var imgCache = { id: null, canvas: null };

  function loadPhoto(id) {
    if (imgCache.id === id && imgCache.canvas) return Promise.resolve(imgCache);
    if (!root.PSApp || !root.PSApp.getPhotoBlob) return Promise.resolve(null);
    return root.PSApp.getPhotoBlob(id).then(function (res) {
      if (!res || !res.blob) return null;
      var url = URL.createObjectURL(res.blob);
      return new Promise(function (resolve) {
        var img = new Image();
        img.onload = function () {
          var s = Math.min(1, 720 / Math.max(img.naturalWidth, img.naturalHeight));
          var c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(img.naturalWidth * s)); c.height = Math.max(1, Math.round(img.naturalHeight * s));
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          URL.revokeObjectURL(url);
          imgCache = { id: id, canvas: c, naturalW: img.naturalWidth, naturalH: img.naturalHeight };
          resolve(imgCache);
        };
        img.onerror = function () { URL.revokeObjectURL(url); resolve(null); };
        img.src = url;
      });
    }).catch(function () { return null; });
  }

  /* 왼쪽: 종이 비율로 가득 채운 모습(잘림) · 오른쪽: 원본 전체에서 남는 영역(점선) */
  function drawVisual(canvas, rec, r) {
    if (!canvas) return;
    var W = 640, H = 300;
    canvas.width = W; canvas.height = H;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#0B0B0C'; ctx.fillRect(0, 0, W, H);
    if (!rec || !r) return;
    var src = rec.canvas, sw = src.width, sh = src.height;
    var paperAspect = r.inW / r.inH;

    // ---- 왼쪽: 종이 창 (가득 채우기) ----
    var lx = 16, ly = 34, lw = 280, lh = lw / paperAspect;
    if (lh > 230) { lh = 230; lw = lh * paperAspect; }
    ctx.fillStyle = '#9A9A9A'; ctx.font = '600 12px Inter, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('인화 창 (가득 채우기)', lx, 22);
    ctx.save();
    ctx.beginPath(); ctx.rect(lx, ly, lw, lh); ctx.clip();
    // cover: 종이를 덮도록 중앙 크롭
    var sCover = Math.max(lw / sw, lh / sh);
    var dw = sw * sCover, dh = sh * sCover;
    ctx.drawImage(src, lx + (lw - dw) / 2, ly + (lh - dh) / 2, dw, dh);
    ctx.restore();
    ctx.strokeStyle = '#378EF0'; ctx.lineWidth = 1.5; ctx.strokeRect(lx + 0.5, ly + 0.5, lw - 1, lh - 1);
    // 상단 라벨: 유효 DPI
    ctx.fillStyle = '#9CCBFF'; ctx.font = '700 12px Inter, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(r.fillDpi + ' dpi · ' + r.grade.label, lx, ly + lh + 18);
    ctx.fillStyle = '#8A8A8A'; ctx.font = '11px Inter, sans-serif';
    ctx.fillText(cropText(r), lx, ly + lh + 34);

    // ---- 오른쪽: 원본 전체 + 남는 영역(점선) ----
    var rx = 356, ry = 34, rw = 268, rh = rw / (sw / sh);
    if (rh > 230) { rh = 230; rw = rh * (sw / sh); }
    ctx.fillStyle = '#9A9A9A'; ctx.font = '600 12px Inter, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('원본 전체 (남는 영역)', rx, 22);
    ctx.drawImage(src, rx, ry, rw, rh);
    ctx.strokeStyle = '#555'; ctx.lineWidth = 1; ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);
    // 크롭 후 남는 영역
    var kx, ky, kw, kh;
    if (r.cropAxis === 'lr') {
      var keepW = rw * (1 - r.cropPct / 100);
      kx = rx + (rw - keepW) / 2; ky = ry; kw = keepW; kh = rh;
    } else if (r.cropAxis === 'tb') {
      var keepH = rh * (1 - r.cropPct / 100);
      kx = rx; ky = ry + (rh - keepH) / 2; kw = rw; kh = keepH;
    } else { kx = rx; ky = ry; kw = rw; kh = rh; }
    // 잘려 나가는 부분 어둡게
    ctx.fillStyle = 'rgba(6,8,12,.62)';
    if (r.cropAxis === 'lr') { ctx.fillRect(rx, ry, kx - rx, rh); ctx.fillRect(kx + kw, ry, rx + rw - (kx + kw), rh); }
    else if (r.cropAxis === 'tb') { ctx.fillRect(rx, ry, rw, ky - ry); ctx.fillRect(rx, ky + kh, rw, ry + rh - (ky + kh)); }
    ctx.strokeStyle = '#F5A623'; ctx.lineWidth = 1.6; ctx.setLineDash([5, 4]);
    ctx.strokeRect(kx + 0.5, ky + 0.5, kw - 1, kh - 1); ctx.setLineDash([]);
    ctx.fillStyle = '#F5A623'; ctx.font = '11px Inter, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('남는 영역 ' + (100 - r.cropPct).toFixed(1) + '% · 잘림 ' + r.cropPct.toFixed(1) + '%', rx, ry + rh + 18);
    ctx.fillStyle = '#8A8A8A';
    ctx.fillText('사진 전체를 넣으면 ' + r.fitDpi + ' dpi (여백 생김)', rx, ry + rh + 34);
  }

  /* ---------- 렌더 ---------- */

  function photos() { return (root.PSApp && root.PSApp.getAllPhotos) ? root.PSApp.getAllPhotos() : []; }
  function photoById(id) { var ps = photos(); for (var i = 0; i < ps.length; i++) if (ps[i].id === id) return ps[i]; return null; }

  function fillPhotoSelect() {
    var sel = $('pcPhoto');
    if (!sel) return;
    var ps = photos();
    if (!ps.length) { sel.innerHTML = '<option value="">사진 없음</option>'; state.photoId = null; return; }
    var prev = state.photoId;
    sel.innerHTML = ps.map(function (p) {
      var w = p.previewW || p.w || 0, h = p.previewH || p.h || 0;
      return '<option value="' + esc(p.id) + '">' + esc(p.name) + ' · ' + (p.w && p.h ? p.w + '×' + p.h : (w && h ? w + '×' + h : '?')) + '</option>';
    }).join('');
    if (!prev || !photoById(prev)) { state.photoId = ps[0].id; }
    sel.value = state.photoId;
  }

  /* 사진의 인화 기준 픽셀: 원본 px(w×h) 우선, 없으면 EXIF/보관 크기 */
  function pxOf(p) {
    if (!p) return null;
    if (p.w > 0 && p.h > 0) return { w: p.w, h: p.h };
    if (p.previewW > 0 && p.previewH > 0) return { w: p.previewW, h: p.previewH };
    return null;
  }

  function currentPaper() {
    var pr = presetById(state.presetId);
    var custom = { w: Number($('pcW') && $('pcW').value) || 10, h: Number($('pcH') && $('pcH').value) || 15, unit: ($('pcUnit') && $('pcUnit').value) || 'cm' };
    return paperInches(pr, state.landscape, custom);
  }

  function renderTable(selPx) {
    var box = $('pcTable');
    if (!box) return;
    var custom = { w: Number($('pcW') && $('pcW').value) || 10, h: Number($('pcH') && $('pcH').value) || 15, unit: ($('pcUnit') && $('pcUnit').value) || 'cm' };
    var cols = CAMERAS.concat(selPx ? [{ id: 'sel', short: '선택 사진', pxW: selPx.w, pxH: selPx.h }] : []);
    var h = '<table class="pc-tbl"><thead><tr><th>규격</th>';
    cols.forEach(function (c) { h += '<th>' + esc(c.short) + '<br><span class="mono">' + c.pxW + '×' + c.pxH + '</span></th>'; });
    h += '</tr></thead><tbody>';
    PRESETS.forEach(function (pr) {
      var paper = paperInches(pr, state.landscape, custom);
      h += '<tr class="' + (pr.id === state.presetId ? 'is-on' : '') + '" data-pc-row="' + esc(pr.id) + '"><td>' + esc(paper.label) + '</td>';
      cols.forEach(function (c) {
        var r = evalPrint(c.pxW, c.pxH, paper.inW, paper.inH);
        h += '<td class="mono"><b class="pc-dpi ' + r.grade.cls + '">' + Math.round(r.fillDpi) + '</b> dpi <span class="pc-grade ' + r.grade.cls + '">' + r.grade.label + '</span></td>';
      });
      h += '</tr>';
    });
    h += '</tbody></table>';
    box.innerHTML = h;
  }

  var renderToken = 0;
  function render() {
    if (!state.inited) return;
    var sel = $('pcPhoto');
    if (sel && sel.value) state.photoId = sel.value;
    var p = state.photoId ? photoById(state.photoId) : null;
    var px = pxOf(p);
    var paper = currentPaper();
    var r = px ? evalPrint(px.w, px.h, paper.inW, paper.inH) : null;
    var res = $('pcResult');
    if (res) {
      if (!r) { res.innerHTML = '<p class="gs-empty">인화할 사진을 골라 주세요.</p>'; }
      else {
        res.innerHTML =
          '<span class="gs-pill"><em>선택 사진</em><b class="mono">' + esc(p ? p.name : '') + '</b></span>' +
          '<span class="gs-pill"><em>실제 픽셀</em><b class="mono">' + px.w + '×' + px.h + ' (' + (Math.round(px.w * px.h / 1e4) / 100) + 'MP)</b></span>' +
          '<span class="gs-pill pc-dpi-pill"><em>유효 DPI (가득 채우기)</em><b class="mono pc-dpi ' + r.grade.cls + '">' + r.fillDpi + ' dpi · ' + r.grade.label + '</b></span>' +
          '<span class="gs-pill"><em>사진 전체 넣기 DPI</em><b class="mono">' + r.fitDpi + ' dpi</b></span>' +
          '<span class="gs-pill"><em>잘림</em><b class="mono">' + esc(cropText(r)) + '</b></span>' +
          '<span class="gs-pill"><em>300dpi 최대 인화</em><b class="mono">' + esc(fmtIn(r.maxPrintW) + ' × ' + fmtIn(r.maxPrintH)) + '</b></span>' +
          '<span class="gs-pill"><em>300dpi 필요 화소</em><b class="mono">' + r.needW + '×' + r.needH + ' · ' + r.needMP.toFixed(1) + 'MP' + (r.shortage > 0 ? ' (' + r.shortage + '% 부족)' : '') + '</b></span>';
      }
    }
    var cv = $('pcCanvas');
    var token = ++renderToken;
    if (state.photoId) {
      loadPhoto(state.photoId).then(function (rec) {
        if (token !== renderToken) return;
        drawVisual(cv, rec, r);
      });
    }
    renderTable(px);
    var info = $('pcInfo');
    if (info) {
      info.textContent = '규격 ' + paper.label + ' (' + (Math.round(paper.inW * 10) / 10) + '×' + (Math.round(paper.inH * 10) / 10) + 'in) · 기준 300dpi 우수 / 200~299 양호 / 150~199 주의 / 150 미만 부족 · 사진 픽셀은 가져온 파일의 실제 가로×세로입니다.';
    }
    state.last = { paper: paper, result: r, presetId: state.presetId, landscape: state.landscape, photoId: state.photoId };
    var cw = $('pcCustomWrap');
    if (cw) cw.hidden = state.presetId !== 'custom';
  }

  function fillPresets() {
    var sel = $('pcPreset');
    if (!sel) return;
    sel.innerHTML = PRESETS.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>'; }).join('');
    sel.value = state.presetId;
  }

  function bind() {
    if (state.inited) return;
    state.inited = true;
    fillPresets();
    fillPhotoSelect();
    var on = function () { render(); };
    ['pcPhoto', 'pcPreset', 'pcW', 'pcH', 'pcUnit', 'pcLandscape'].forEach(function (id) {
      var el = $(id);
      if (el) { el.addEventListener('input', on); el.addEventListener('change', on); }
    });
    var ps = $('pcPreset');
    if (ps) ps.addEventListener('change', function () { state.presetId = ps.value; render(); });
    var ls = $('pcLandscape');
    if (ls) ls.addEventListener('change', function () { state.landscape = !!ls.checked; render(); });
    var rf = $('pcRefresh');
    if (rf) rf.addEventListener('click', function () { fillPhotoSelect(); render(); toast('인쇄 해상도 체크를 갱신했어요'); });
    root.addEventListener('ps-tool-shown', function (ev) {
      if (ev && ev.detail && ev.detail.tool === 'print') { fillPhotoSelect(); render(); }
    });
    root.addEventListener('ps-restored', function () { fillPhotoSelect(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  root.PSPrintCheck = {
    PRESETS: PRESETS, CAMERAS: CAMERAS, GRADE: GRADE,
    toInches: toInches, presetById: presetById, paperInches: paperInches, gradeOf: gradeOf,
    evalPrint: evalPrint, cropText: cropText, pxOf: pxOf, render: render, state: state
  };
})(typeof window !== 'undefined' ? window : globalThis);
