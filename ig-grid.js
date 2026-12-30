/* PhotoIGGrid v1 (v12) — 인스타그램 피드 3×3 프로필 미리보기
 * @latioght 최근 게시물 기록(내장 723장 시드)과 새로 셀렉한 내 사진을 3×3 격자에 올려
 * 드래그 · 버튼으로 순서를 바꾸고, 실측 썸네일 색감(따뜻함·밝기·채도 편차)으로 전체 톤 조화를 확인한다.
 * 시드 기록 타일은 오프라인이라 실제 이미지가 없어 코드 해시 기반 그라데이션 카드로 표시하며
 * 색감 실측 계산에서는 제외한다(숫자를 지어내지 않음). */
(function (root) {
  'use strict';

  var S = root.PSSafe;
  var esc = S.escHtml;
  var LS_GRID = 'ps:iggrid:v1';
  var SLOTS = 9;

  var state = { inited: false, slots: new Array(SLOTS).fill(null), sel: null, tones: {}, dragSrc: null };

  function $(id) { return document.getElementById(id); }
  function toast(msg) { try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast(msg); } catch (e) {} }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  function hashCode(s) {
    var h = 2166136261 >>> 0;
    s = String(s || '');
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function gradientFor(code) {
    var h = hashCode(code);
    var a = h % 360, b = (a + 40 + (h >> 8) % 80) % 360;
    return 'linear-gradient(135deg, hsl(' + a + ' 42% 34%), hsl(' + b + ' 48% 18%))';
  }

  /* 최근 @latioght 기록: 내장 시드에서 날짜 내림차순 상위 12개 */
  function recentInsta() {
    var seed = root.PSInstaSeed;
    if (!seed || !Array.isArray(seed.photos)) return [];
    return seed.photos.slice().sort(function (a, b) {
      if (a.d === b.d) return (b.i || 0) - (a.i || 0);
      return String(b.d).localeCompare(String(a.d));
    }).slice(0, 12);
  }

  function myPhotos() {
    return (root.PSApp && root.PSApp.getAllPhotos) ? root.PSApp.getAllPhotos() : [];
  }

  function save() {
    try {
      root.localStorage.setItem(LS_GRID, JSON.stringify(state.slots.map(function (s) {
        if (!s) return null;
        return s.type === 'photo' ? { type: 'photo', id: s.id, name: s.name } : { type: 'insta', i: s.i, code: s.code, date: s.date, score: s.score };
      })));
    } catch (e) {}
  }
  function load() {
    var arr = S.safeJsonParse(root.localStorage.getItem(LS_GRID), null, function (v) {
      return Array.isArray(v) && v.length === SLOTS;
    });
    if (!arr) return;
    state.slots = arr.map(function (s) { return S.isPlainObject(s) && (s.type === 'photo' || s.type === 'insta') ? s : null; });
  }

  function tileFromPhoto(p) {
    return { type: 'photo', id: p.id, name: p.name || 'photo', thumb: (root.PSApp && root.PSApp.getThumbUrl) ? root.PSApp.getThumbUrl(p.id) : '' };
  }
  function tileFromInsta(rec) {
    return { type: 'insta', i: rec.i, code: rec.c, date: rec.d, score: rec.sc, caption: rec.cap || '' };
  }

  function placeTile(tile) {
    var idx = state.sel != null ? state.sel : state.slots.indexOf(null);
    if (idx < 0) idx = state.sel != null ? state.sel : SLOTS - 1;
    state.slots[idx] = tile;
    state.sel = idx;
    if (tile.type === 'photo') measureTile(tile);
    save(); render();
  }

  function swapSlots(i, j) {
    if (i === j || i < 0 || j < 0 || i >= SLOTS || j >= SLOTS) return;
    var t = state.slots[i]; state.slots[i] = state.slots[j]; state.slots[j] = t;
    state.sel = j;
    save(); render();
  }

  function shiftSel(dir) {
    if (state.sel == null) { toast('순서를 바꿀 칸을 먼저 선택하세요'); return; }
    var j = state.sel + dir;
    if (j < 0 || j >= SLOTS) return;
    swapSlots(state.sel, j);
  }

  /* ---------- 색감 실측 ---------- */

  function measureTile(tile) {
    if (!tile || tile.type !== 'photo' || state.tones[tile.id] || !tile.thumb) return;
    var img = new Image();
    img.onload = function () {
      try {
        var c = document.createElement('canvas'); c.width = 24; c.height = 24;
        var ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, 24, 24);
        var d = ctx.getImageData(0, 0, 24, 24).data;
        var n = 24 * 24, r = 0, g = 0, b = 0, luma = 0, sat = 0;
        for (var i = 0; i < n; i++) {
          var R = d[i * 4], G = d[i * 4 + 1], B = d[i * 4 + 2];
          r += R; g += G; b += B;
          var mx = Math.max(R, G, B), mn = Math.min(R, G, B);
          luma += 0.2126 * R + 0.7152 * G + 0.0722 * B;
          sat += mx ? (mx - mn) / mx : 0;
        }
        r /= n; g /= n; b /= n; luma = luma / n / 255; sat /= n;
        state.tones[tile.id] = { r: r, g: g, b: b, luma: luma, sat: sat, warmth: (r - b) / 255 };
        render();
      } catch (e) {}
    };
    img.onerror = function () {};
    img.src = tile.thumb;
  }

  /* 격자에 올라간 실측 타일들의 톤 조화 점수 (표본이 없으면 null) */
  function toneSummary() {
    var list = [];
    state.slots.forEach(function (t) {
      if (t && t.type === 'photo' && state.tones[t.id]) list.push({ tile: t, tone: state.tones[t.id] });
    });
    if (!list.length) return { n: 0 };
    var n = list.length;
    var mean = function (key) { return list.reduce(function (a, x) { return a + x.tone[key]; }, 0) / n; };
    var std = function (key, m) { return Math.sqrt(list.reduce(function (a, x) { var d = x.tone[key] - m; return a + d * d; }, 0) / n); };
    var avgWarm = mean('warmth'), avgLuma = mean('luma'), avgSat = mean('sat');
    var sdWarm = std('warmth', avgWarm), sdLuma = std('luma', avgLuma), sdSat = std('sat', avgSat);
    var harmony = Math.round(clamp(100 - (sdLuma * 130 + sdWarm * 170 + sdSat * 90), 0, 100));
    var out = {
      n: n, avgWarmth: avgWarm, avgLuma: avgLuma, avgSat: avgSat,
      stdWarmth: sdWarm, stdLuma: sdLuma, stdSat: sdSat, harmony: harmony,
      toneName: avgWarm > 0.05 ? '따뜻한 톤(웜)' : (avgWarm < -0.05 ? '차가운 톤(쿨)' : '중립 톤'),
      brightName: avgLuma > 0.55 ? '밝은 편' : (avgLuma < 0.3 ? '어두운 편' : '중간 밝기'),
      balanceName: harmony >= 78 ? '톤 조화 양호' : (harmony >= 55 ? '톤 편차 보통' : '톤 편차 큼 — 순서 조정 권장')
    };
    // 가장 튀는 컷(밝기 편차 최대)
    var worst = null, worstD = -1;
    list.forEach(function (x) {
      var d = Math.abs(x.tone.luma - avgLuma) * 1.6 + Math.abs(x.tone.warmth - avgWarm) * 2.0;
      if (d > worstD) { worstD = d; worst = x; }
    });
    out.outlier = worst ? worst.tile.name : '';
    return out;
  }

  /* ---------- 렌더 ---------- */

  function tileHtml(t, i) {
    var on = state.sel === i;
    var inner = '';
    if (t && t.type === 'photo') {
      var tone = state.tones[t.id];
      inner = (t.thumb ? '<img src="' + esc(t.thumb) + '" alt="' + esc(t.name) + '" loading="lazy">' : '<span class="ig-ph">' + esc(t.name.slice(0, 1)) + '</span>') +
        '<span class="ig-cap">' + esc(t.name) + '</span>' +
        (tone ? '<span class="ig-dot" style="background:rgb(' + Math.round(tone.r) + ',' + Math.round(tone.g) + ',' + Math.round(tone.b) + ')"></span>' : '');
    } else if (t && t.type === 'insta') {
      inner = '<span class="ig-insta-bg" style="background:' + gradientFor(t.code) + '"></span>' +
        '<span class="ig-insta-meta"><b>@latioght</b><i>' + esc(t.date || '') + ' · ' + Math.round(t.score || 0) + '점</i></span>';
    } else {
      inner = '<span class="ig-num">' + (i + 1) + '</span>';
    }
    return '<button type="button" class="ig-slot' + (on ? ' is-on' : '') + (t ? ' is-full' : '') + '" data-ig-slot="' + i + '" draggable="' + (t ? 'true' : 'false') + '" aria-label="칸 ' + (i + 1) + '">' + inner + '</button>';
  }

  function render() {
    var grid = $('igGrid');
    if (grid) grid.innerHTML = state.slots.map(tileHtml).join('');

    var sum = toneSummary();
    var toneBox = $('igTone');
    if (toneBox) {
      if (!sum.n) {
        toneBox.innerHTML = '<p class="ig-tone-empty">내 사진을 격자에 올리면 썸네일을 실측해 따뜻함·밝기·채도 편차로 <b>전체 톤 조화 점수</b>를 계산해요. (@latioght 기록 타일은 이미지가 없어 색감 실측에서 제외)</p>';
      } else {
        toneBox.innerHTML =
          '<div class="ig-tone-row"><span>톤 조화</span><div class="ig-tone-bar"><i style="width:' + sum.harmony + '%"></i></div><b class="mono">' + sum.harmony + '점</b></div>' +
          '<div class="ig-tone-tags"><span class="ig-tag">' + esc(sum.toneName) + '</span><span class="ig-tag">' + esc(sum.brightName) + '</span><span class="ig-tag">' + esc(sum.balanceName) + '</span></div>' +
          '<p class="ig-tone-line mono">실측 ' + sum.n + '장 · 평균 따뜻함 ' + (sum.avgWarmth >= 0 ? '+' : '') + sum.avgWarmth.toFixed(2) + ' · 밝기 ' + Math.round(sum.avgLuma * 100) + '% · 채도 ' + Math.round(sum.avgSat * 100) + '% · 편차(밝기 ' + sum.stdLuma.toFixed(2) + ' / 색온도 ' + sum.stdWarmth.toFixed(2) + ')</p>' +
          (sum.outlier ? '<p class="ig-tone-line">가장 튀는 컷: <b>' + esc(sum.outlier) + '</b> — 가운데·끝으로 옮기거나 빼 보세요</p>' : '');
      }
    }

    // 소스 서랍
    var pBox = $('igPhotos');
    if (pBox) {
      var photos = myPhotos();
      pBox.innerHTML = photos.length
        ? photos.map(function (p) {
          var t = (root.PSApp && root.PSApp.getThumbUrl) ? root.PSApp.getThumbUrl(p.id) : '';
          return '<button type="button" class="ig-src" data-ig-add="photo:' + esc(p.id) + '" draggable="true">' +
            (t ? '<img src="' + esc(t) + '" alt="">' : '<span class="ig-src-ph">' + esc((p.name || '?').slice(0, 1)) + '</span>') +
            '<span>' + esc(p.name) + '</span></button>';
        }).join('')
        : '<span class="ig-src-empty">셀렉 탭에서 사진을 불러오면 여기에 나타나요</span>';
    }
    var iBox = $('igInsta');
    if (iBox) {
      iBox.innerHTML = recentInsta().map(function (r) {
        return '<button type="button" class="ig-src ig-src-insta" data-ig-add="insta:' + r.i + '" draggable="true">' +
          '<span class="ig-src-sw" style="background:' + gradientFor(r.c) + '"></span>' +
          '<span>@latioght · ' + esc(r.d) + ' · ' + Math.round(r.sc) + '점</span></button>';
      }).join('');
    }
    var info = $('igInfo');
    if (info) {
      var filled = state.slots.filter(Boolean).length;
      info.textContent = '칸 ' + filled + ' / 9 채움' + (state.sel != null ? ' · 선택한 칸: ' + (state.sel + 1) + '번' : '') + ' · 타일을 탭하면 칸 선택 → ←/→ 버튼 또는 드래그로 순서 변경';
    }
    var dis = state.sel == null;
    ['igShiftLeft', 'igShiftRight', 'igClearSlot'].forEach(function (id) { var b = $(id); if (b) b.disabled = dis; });
  }

  function addFromToken(tok) {
    if (tok.indexOf('photo:') === 0) {
      var id = tok.slice(6);
      var p = myPhotos().filter(function (x) { return x.id === id; })[0];
      if (p) placeTile(tileFromPhoto(p));
    } else if (tok.indexOf('insta:') === 0) {
      var idx = Number(tok.slice(6));
      var rec = recentInsta().filter(function (r) { return r.i === idx; })[0];
      if (rec) placeTile(tileFromInsta(rec));
    }
  }

  function fillSelectedPhotos() {
    var sel = (root.PSApp && root.PSApp.getSelectedPhotos) ? root.PSApp.getSelectedPhotos() : [];
    if (!sel.length) { toast('셀렉 탭에서 사진을 먼저 선택해 주세요'); return; }
    var added = 0;
    sel.slice(0, SLOTS).forEach(function (p, i) {
      state.slots[i] = tileFromPhoto(p);
      measureTile(state.slots[i]);
      added++;
    });
    state.sel = null;                       // 채운 뒤에는 선택 해제 → 다음 타일은 첫 빈 칸에 들어간다
    save(); render();
    toast(added + '장을 3×3 격자에 채웠어요');
  }

  function bind() {
    if (state.inited) return;
    state.inited = true;
    load();
    // 저장해 둔 내 사진 타일이 아직 사진 목록에 있으면 썸네일·색감을 복원
    state.slots.forEach(function (t) {
      if (t && t.type === 'photo') {
        var p = myPhotos().filter(function (x) { return x.id === t.id; })[0];
        if (p) { t.thumb = (root.PSApp && root.PSApp.getThumbUrl) ? root.PSApp.getThumbUrl(p.id) : ''; measureTile(t); }
      }
    });

    var grid = $('igGrid');
    if (grid) {
      grid.addEventListener('click', function (ev) {
        var b = ev.target.closest ? ev.target.closest('[data-ig-slot]') : null;
        if (!b) return;
        state.sel = Number(b.getAttribute('data-ig-slot'));
        render();
      });
      grid.addEventListener('dragstart', function (ev) {
        var b = ev.target.closest ? ev.target.closest('[data-ig-slot]') : null;
        if (!b) return;
        var i = Number(b.getAttribute('data-ig-slot'));
        if (!state.slots[i]) { ev.preventDefault(); return; }
        state.dragSrc = { kind: 'slot', i: i };
        try { ev.dataTransfer.setData('text/plain', 'slot:' + i); ev.dataTransfer.effectAllowed = 'move'; } catch (e) {}
      });
      grid.addEventListener('dragover', function (ev) { ev.preventDefault(); });
      grid.addEventListener('drop', function (ev) {
        ev.preventDefault();
        var b = ev.target.closest ? ev.target.closest('[data-ig-slot]') : null;
        if (!b) return;
        var j = Number(b.getAttribute('data-ig-slot'));
        var src = state.dragSrc;
        if (!src) {
          var raw = '';
          try { raw = ev.dataTransfer.getData('text/plain'); } catch (e) {}
          if (raw.indexOf('add:') === 0) { state.sel = j; addFromToken(raw.slice(4)); }
          return;
        }
        if (src.kind === 'slot') swapSlots(src.i, j);
        else if (src.kind === 'add') { state.sel = j; addFromToken(src.token); }
        state.dragSrc = null;
      });
    }

    // 서랍: 클릭 담기 + 드래그 시작
    ['igPhotos', 'igInsta'].forEach(function (id) {
      var box = $(id);
      if (!box) return;
      box.addEventListener('click', function (ev) {
        var b = ev.target.closest ? ev.target.closest('[data-ig-add]') : null;
        if (b) addFromToken(b.getAttribute('data-ig-add'));
      });
      box.addEventListener('dragstart', function (ev) {
        var b = ev.target.closest ? ev.target.closest('[data-ig-add]') : null;
        if (!b) return;
        state.dragSrc = { kind: 'add', token: b.getAttribute('data-ig-add') };
        try { ev.dataTransfer.setData('text/plain', 'add:' + b.getAttribute('data-ig-add')); ev.dataTransfer.effectAllowed = 'copy'; } catch (e) {}
      });
      box.addEventListener('dragend', function () { state.dragSrc = null; });
    });

    var bl = $('igShiftLeft'); if (bl) bl.addEventListener('click', function () { shiftSel(-1); });
    var br = $('igShiftRight'); if (br) br.addEventListener('click', function () { shiftSel(1); });
    var bc = $('igClearSlot'); if (bc) bc.addEventListener('click', function () {
      if (state.sel == null) return;
      state.slots[state.sel] = null; save(); render();
    });
    var ba = $('igClearAll'); if (ba) ba.addEventListener('click', function () {
      state.slots = new Array(SLOTS).fill(null); state.sel = null; save(); render();
    });
    var bf = $('igFillSel'); if (bf) bf.addEventListener('click', fillSelectedPhotos);

    root.addEventListener('ps-tool-shown', function (ev) {
      if (ev && ev.detail && ev.detail.tool === 'ig') {
        // 새 사진이 생겼을 수 있으니 저장 타일 썸네일을 다시 붙인다
        state.slots.forEach(function (t) {
          if (t && t.type === 'photo' && !t.thumb) {
            var p = myPhotos().filter(function (x) { return x.id === t.id; })[0];
            if (p) { t.thumb = (root.PSApp && root.PSApp.getThumbUrl) ? root.PSApp.getThumbUrl(p.id) : ''; measureTile(t); }
          }
        });
        render();
      }
    });
    root.addEventListener('ps-restored', function () {
      var panel = $('stPanelIg');
      if (panel && !panel.hidden) render();
    });
    render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  root.PSIGGrid = {
    SLOTS: SLOTS,
    toneSummary: toneSummary,
    measureTile: measureTile,
    placeTile: placeTile,
    swapSlots: swapSlots,
    shiftSel: shiftSel,
    fillSelectedPhotos: fillSelectedPhotos,
    recentInsta: recentInsta,
    render: render,
    state: state
  };
})(window);
