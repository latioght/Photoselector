/* PhotoLoupe v1 (v12) — 2분할 비교 루페
 * 사진 2장을 좌/우(또는 상/하) 2분할 화면에 나란히 놓고 100% · 200% · 400% 동기화 줌 & 팬으로
 * 초점·흔들림·노출·색감을 픽셀 단위로 비교한다. 좌측 픽 / 우측 픽 / 제외 버튼은
 * 사진의 픽·제외 플래그(PSApp.setOverride)를 바로 바꾼다.
 * 두 사진은 정규화 중심(u,v)을 공유하므로 같은 장면의 두 컷을 같은 위치에서 맞춰 볼 수 있다. */
(function (root) {
  'use strict';

  var S = root.PSSafe;
  var esc = S.escHtml;

  var state = {
    inited: false, a: null, b: null, layout: 'h', zoom: 1, u: 0.5, v: 0.5, drag: null
  };

  function $(id) { return document.getElementById(id); }
  function toast(msg) { try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast(msg); } catch (e) {} }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  /* 정규화 중심(u,v)·줌에서 원본 픽셀 소스 사각형 계산 (뷰 영역 rw×rh CSS px, 100% = 원본 1px당 1 CSS px) */
  function viewRect(imgW, imgH, rw, rh, zoom, u, v) {
    var sw = Math.min(imgW, rw / zoom);
    var sh = Math.min(imgH, rh / zoom);
    var cx = clamp(u * imgW, sw / 2, imgW - sw / 2);
    var cy = clamp(v * imgH, sh / 2, imgH - sh / 2);
    return { sx: cx - sw / 2, sy: cy - sh / 2, sw: sw, sh: sh };
  }

  async function decodeBlob(blob) {
    if (typeof createImageBitmap === 'function') {
      try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch (e) {}
    }
    var url = URL.createObjectURL(blob);
    try {
      var img = new Image();
      await new Promise(function (res, rej) { img.onload = res; img.onerror = function () { rej(new Error('decode')); }; img.src = url; });
      return img;
    } finally { URL.revokeObjectURL(url); }
  }

  async function loadPhoto(side, id) {
    if (!id || !root.PSApp || !root.PSApp.getPhoto || !root.PSApp.getPhotoBlob) return false;
    var meta = root.PSApp.getPhoto(id);
    if (!meta) { toast('사진을 찾지 못했어요'); return false; }
    try {
      var got = await root.PSApp.getPhotoBlob(id);
      if (!got || !got.blob) { toast('이 사진의 이미지를 불러오지 못했어요'); return false; }
      var bmp = await decodeBlob(got.blob);
      var w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight;
      if (!w || !h) { toast('이미지 크기를 읽지 못했어요'); return false; }
      if (side === 'a') state.a = { id: id, name: meta.name || 'photo', bmp: bmp, w: w, h: h };
      else state.b = { id: id, name: meta.name || 'photo', bmp: bmp, w: w, h: h };
      draw();
      updateInfo();
      return true;
    } catch (e) {
      toast('사진을 읽지 못했어요');
      return false;
    }
  }

  async function loadSelected() {
    var sel = (root.PSApp && root.PSApp.getSelectedPhotos) ? root.PSApp.getSelectedPhotos() : [];
    if (sel.length < 2) { toast('셀렉 탭에서 비교할 사진 2장을 먼저 선택해 주세요'); return; }
    await loadPhoto('a', sel[0].id);
    await loadPhoto('b', sel[1].id);
    syncSelects();
  }

  function syncSelects() {
    var sa = $('lpSelA'), sb = $('lpSelB');
    var photos = (root.PSApp && root.PSApp.getAllPhotos) ? root.PSApp.getAllPhotos() : [];
    var opts = '<option value="">— 사진 선택 —</option>' + photos.map(function (p) {
      return '<option value="' + esc(p.id) + '">' + esc(p.name || 'photo') + '</option>';
    }).join('');
    [sa, sb].forEach(function (el) { if (el) el.innerHTML = opts; });
    if (sa && state.a) sa.value = state.a.id;
    if (sb && state.b) sb.value = state.b.id;
  }

  function canvasSize() {
    var cv = $('lpCanvas');
    if (!cv) return null;
    var W = cv.clientWidth || 320;
    var H = state.layout === 'v' ? Math.max(300, Math.min(640, W * 1.05)) : Math.max(220, Math.min(520, W * 0.68));
    cv.style.height = H + 'px';
    return { cv: cv, W: W, H: H };
  }

  function draw() {
    var sz = canvasSize();
    if (!sz) return;
    var cv = sz.cv, W = sz.W, H = sz.H;
    var dpr = root.devicePixelRatio || 1;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#08090C'; ctx.fillRect(0, 0, W, H);

    var gap = 2;
    var regions = state.layout === 'h'
      ? [{ x: 0, y: 0, w: W / 2 - gap / 2, h: H }, { x: W / 2 + gap / 2, y: 0, w: W / 2 - gap / 2, h: H }]
      : [{ x: 0, y: 0, w: W, h: H / 2 - gap / 2 }, { x: 0, y: H / 2 + gap / 2, w: W, h: H / 2 - gap / 2 }];
    var sides = [state.a, state.b], labels = ['A', 'B'];
    for (var i = 0; i < 2; i++) {
      var r = regions[i], img = sides[i];
      ctx.save();
      ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
      ctx.fillStyle = '#0C0D10'; ctx.fillRect(r.x, r.y, r.w, r.h);
      if (img) {
        var vr = viewRect(img.w, img.h, r.w, r.h, state.zoom, state.u, state.v);
        try {
          ctx.imageSmoothingEnabled = state.zoom < 1.5;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img.bmp, vr.sx, vr.sy, vr.sw, vr.sh, r.x, r.y, r.w, r.h);
        } catch (e) {}
      } else {
        ctx.fillStyle = '#6E6E6E';
        ctx.font = '600 13px Inter, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(labels[i] + ' 사진을 선택하세요', r.x + r.w / 2, r.y + r.h / 2);
      }
      // 상단 라벨 배지
      ctx.fillStyle = 'rgba(10,10,10,.72)';
      ctx.fillRect(r.x + 6, r.y + 6, Math.min(r.w - 12, 190), 20);
      ctx.fillStyle = '#E8E8E8'; ctx.font = '600 10.5px Inter, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      var label = labels[i] + ' · ' + (img ? img.name : '—') + ' · ' + Math.round(state.zoom * 100) + '%';
      ctx.fillText(label.length > 30 ? label.slice(0, 29) + '…' : label, r.x + 11, r.y + 16);
      ctx.restore();
    }
    ctx.strokeStyle = '#323232'; ctx.lineWidth = 1;
    if (state.layout === 'h') { ctx.beginPath(); ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, H); ctx.stroke(); }
    else { ctx.beginPath(); ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2); ctx.stroke(); }
  }

  function updateInfo() {
    var el = $('lpInfo');
    if (el) {
      var a = state.a, b = state.b;
      el.textContent = 'A: ' + (a ? a.name + ' (' + a.w + '×' + a.h + ')' : '—') + ' · B: ' + (b ? b.name + ' (' + b.w + '×' + b.h + ')' : '—') +
        ' · ' + Math.round(state.zoom * 100) + '% · 중심 ' + Math.round(state.u * 100) + '%, ' + Math.round(state.v * 100) + '% · ' +
        (state.layout === 'h' ? '좌/우 분할' : '상/하 분할') + ' · 드래그로 이동';
    }
    var ba = $('lpPickA'), bb = $('lpPickB');
    if (ba) ba.disabled = !state.a;
    if (bb) bb.disabled = !state.b;
    renderMetrics();
  }

  /* v16: 확장 비교 지표 — 항목별 막대(0~100) + 승패 배지(A/B) 나란히 표시 */
  function renderMetrics() {
    var head = $('lpMetricsHead'), body = $('lpMetricsBody');
    if (!body) return;
    var CM = root.PSCompareMetrics;
    var app = root.PSApp;
    if (!CM || !app || !app.getPhoto) { body.innerHTML = '<p class="tool-info mono">확장 비교 엔진을 불러오지 못했어요.</p>'; return; }
    var ma = state.a ? app.getPhoto(state.a.id) : null;
    var mb = state.b ? app.getPhoto(state.b.id) : null;
    if (!ma || !mb) {
      if (head) head.innerHTML = '<span class="cmp-hint">A · B 두 사진을 모두 고르면 확장 지표를 항목별 막대와 승패 배지로 비교합니다.</span>';
      body.innerHTML = '';
      return;
    }
    var all = app.getAllPhotos ? app.getAllPhotos() : [];
    var res;
    try { res = CM.compare(ma, mb, all); } catch (e) { body.innerHTML = '<p class="tool-info mono">지표를 계산하지 못했어요.</p>'; return; }
    if (head) {
      var ra = res.relA, rb = res.relB;
      head.innerHTML = '<span class="cmp-side-tag a">A · ' + esc(state.a.name || '') + ' <b>' + res.a.total + '점</b> ' + esc(res.a.grade || '') + '</span>' +
        '<span class="cmp-side-tag b">B · ' + esc(state.b.name || '') + ' <b>' + res.b.total + '점</b> ' + esc(res.b.grade || '') + '</span>' +
        '<span class="cmp-hint">전체 순위 A ' + ra.rank + '위 / B ' + rb.rank + '위 · 장르 백분위 A ' + ra.percentile + '% / B ' + rb.percentile + '%' +
        (ra.rel.delta != null ? ' · 연사·유사컷 Δ A ' + (ra.rel.delta >= 0 ? '+' : '') + ra.rel.delta : '') +
        (rb.rel.delta != null ? ' / B ' + (rb.rel.delta >= 0 ? '+' : '') + rb.rel.delta : '') + '</span>';
    }
    var h = '';
    res.rows.forEach(function (r) {
      if (r.key === 'objects' || r.key === 'scene') {
        h += '<div class="cmp-row cmp-text-row" data-cmp-key="' + esc(r.key) + '">' +
          '<div class="cmp-head"><span class="cmp-l">' + esc(r.label) + '</span></div>' +
          '<div class="cmp-text-line a"><span class="cmp-tag">A</span><span class="cmp-text">' + esc(r.aText) + '</span></div>' +
          '<div class="cmp-text-line b"><span class="cmp-tag">B</span><span class="cmp-text">' + esc(r.bText) + '</span></div>' +
          '</div>';
        return;
      }
      var badge = r.win === 'a' ? '<span class="cmp-win win-a">A 승</span>' : (r.win === 'b' ? '<span class="cmp-win win-b">B 승</span>' : (r.win === 'tie' ? '<span class="cmp-win tie">무승부</span>' : '<span class="cmp-win na">–</span>'));
      var dTxt = '';
      if (r.delta != null && r.higher !== null) {
        var dv = r.delta;
        dTxt = '<span class="cmp-d">Δ ' + (dv > 0 ? '+' : '') + dv + (r.unit === '점' || r.unit === '' ? '' : r.unit) + '</span>';
      }
      h += '<div class="cmp-row" data-cmp-key="' + esc(r.key) + '">' +
        '<div class="cmp-head"><span class="cmp-l">' + esc(r.label) + '</span>' + dTxt + badge + '</div>' +
        '<div class="cmp-line a' + (r.win === 'a' ? ' is-win' : '') + '"><span class="cmp-tag">A</span><span class="cmp-v">' + esc(r.aText) + '</span><span class="cmp-bar"><i style="width:' + r.aNorm + '%"></i></span></div>' +
        '<div class="cmp-line b' + (r.win === 'b' ? ' is-win' : '') + '"><span class="cmp-tag">B</span><span class="cmp-v">' + esc(r.bText) + '</span><span class="cmp-bar"><i style="width:' + r.bNorm + '%"></i></span></div>' +
        '</div>';
    });
    body.innerHTML = h;
  }

  function setZoom(z) {
    state.zoom = z;
    Array.prototype.forEach.call(($('lpZoom') || { children: [] }).children, function (b) {
      var on = Number(b.getAttribute('data-lp-zoom')) === z;
      b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    draw(); updateInfo();
  }
  function setLayout(l) {
    state.layout = l;
    Array.prototype.forEach.call(($('lpLayout') || { children: [] }).children, function (b) {
      var on = b.getAttribute('data-lp-layout') === l;
      b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    draw(); updateInfo();
  }

  function mark(side, mode) {
    var img = side === 'both' ? null : state[side];
    if (side === 'both') {
      var ids = [state.a, state.b].filter(Boolean);
      if (!ids.length) { toast('사진을 먼저 불러오세요'); return; }
      var n = 0;
      ids.forEach(function (im) { if (root.PSApp.setOverride(im.id, 'exclude') !== false) n++; });
      toast(n + '장을 제외로 표시했어요');
      return;
    }
    if (!img) { toast((side === 'a' ? '좌측' : '우측') + ' 사진을 먼저 불러오세요'); return; }
    var ok = root.PSApp.setOverride(img.id, mode);
    toast((side === 'a' ? '좌측' : '우측') + ' 사진을 ' + (mode === 'pick' ? '픽' : '제외') + '으로 표시했어요' + (ok ? '' : ' (사진을 찾지 못했어요)'));
  }

  function bind() {
    if (state.inited) return;
    state.inited = true;

    var selA = $('lpSelA'), selB = $('lpSelB');
    if (selA) selA.addEventListener('change', function () { if (this.value) loadPhoto('a', this.value); });
    if (selB) selB.addEventListener('change', function () { if (this.value) loadPhoto('b', this.value); });
    var ps = $('lpPickSel'); if (ps) ps.addEventListener('click', loadSelected);
    var clr = $('lpClear'); if (clr) clr.addEventListener('click', function () { state.a = null; state.b = null; state.u = 0.5; state.v = 0.5; draw(); updateInfo(); });

    var zBox = $('lpZoom');
    if (zBox) zBox.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-lp-zoom]') : null;
      if (b) setZoom(Number(b.getAttribute('data-lp-zoom')) || 1);
    });
    var lBox = $('lpLayout');
    if (lBox) lBox.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-lp-layout]') : null;
      if (b) setLayout(b.getAttribute('data-lp-layout') || 'h');
    });
    var pa = $('lpPickA'); if (pa) pa.addEventListener('click', function () { mark('a', 'pick'); });
    var pb = $('lpPickB'); if (pb) pb.addEventListener('click', function () { mark('b', 'pick'); });
    var px = $('lpExclude'); if (px) px.addEventListener('click', function () { mark('both', 'exclude'); });

    var cv = $('lpCanvas');
    if (cv) {
      cv.addEventListener('pointerdown', function (ev) {
        if (!state.a && !state.b) return;
        state.drag = { x: ev.clientX, y: ev.clientY, u: state.u, v: state.v };
        try { cv.setPointerCapture(ev.pointerId); } catch (e) {}
      });
      cv.addEventListener('pointermove', function (ev) {
        if (!state.drag) return;
        var ref = state.a || state.b;
        var sz = canvasSize();
        if (!ref || !sz) return;
        // 표시 픽셀 dx → 원본 픽셀 dx/zoom → 정규화 이동량 (A 사진 기준)
        var du = (ev.clientX - state.drag.x) / (state.zoom * ref.w);
        var dv = (ev.clientY - state.drag.y) / (state.zoom * ref.h);
        state.u = clamp(state.drag.u - du, 0, 1);
        state.v = clamp(state.drag.v - dv, 0, 1);
        draw(); updateInfo();
      });
      function endDrag() { state.drag = null; }
      cv.addEventListener('pointerup', endDrag);
      cv.addEventListener('pointercancel', endDrag);
      cv.addEventListener('dblclick', function () {
        var order = [1, 2, 4];
        setZoom(order[(order.indexOf(state.zoom) + 1) % order.length]);
      });
      cv.addEventListener('wheel', function (ev) {
        ev.preventDefault();
        var z = ev.deltaY < 0 ? Math.min(4, state.zoom * 2) : Math.max(1, state.zoom / 2);
        setZoom(z >= 3 ? 4 : (z >= 1.5 ? 2 : 1));
      }, { passive: false });
    }

    root.addEventListener('ps-tool-shown', function (ev) {
      if (ev && ev.detail && ev.detail.tool === 'loupe') {
        syncSelects();
        draw(); updateInfo();
      }
    });
    root.addEventListener('resize', function () {
      var panel = $('stPanelLoupe');
      if (panel && !panel.hidden) { draw(); updateInfo(); }
    });
    syncSelects(); draw(); updateInfo();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  root.PSLoupe = {
    viewRect: viewRect,
    loadPhoto: loadPhoto,
    loadSelected: loadSelected,
    setZoom: setZoom,
    setLayout: setLayout,
    draw: draw,
    renderMetrics: renderMetrics,
    state: state
  };
})(window);
