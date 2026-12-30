/* PhotoEventSort (v14) — ⑬ 방송부·행사 사진 일괄 분류
 * - 이미 분석된 사진의 결과(온디바이스 YuNet 얼굴 검출 raw.aiFace · 장면 분류 · 흔들림/초점 지표)를 모아
 *   독사진 / 2인 / 단체사진(3+) / 무대·야간 / 풍경·공간 / 흔들림·제외 후보 6개 탭으로 자동 분류한다.
 * - 분류 순서:
 *     1) 흔들림·제외 후보 — 초점 점수 < 45, 또는 흔들림 지표 ≥ 0.55 이면서 초점 점수 < 62
 *     2) 얼굴 3명 이상 → 단체사진(3+), 2명 → 2인, 1명 → 독사진
 *     3) 야경·천체 장르, 평균 밝기 < 70, 또는 고ISO + 어두운 장면 → 무대·야간
 *     4) 그 밖 → 풍경·공간
 * - 탭 단위로 전체 선택(PSApp.selectPhotos) · 앨범에 담기(PSApp.togglePhotoAlbum) · 내보내기 도구로 보내기 연결.
 * - 외부 라이브러리 없음 · 이 기기 안에서만 계산. */
(function (root) {
  'use strict';

  var S = root.PSSafe || { escHtml: function (x) { return String(x).replace(/[<>&"]/g, ''); } };
  var esc = S.escHtml;

  var CATS = [
    { id: 'solo', label: '독사진', hint: '얼굴 1명' },
    { id: 'duo', label: '2인', hint: '얼굴 2명' },
    { id: 'group', label: '단체사진(3+)', hint: '얼굴 3명 이상' },
    { id: 'stage', label: '무대·야간', hint: '야경·저조도·고ISO' },
    { id: 'space', label: '풍경·공간', hint: '사람 없는 풍경·건축·거리' },
    { id: 'shake', label: '흔들림·제외 후보', hint: '초점 약함·흔들림' }
  ];

  var state = { inited: false, tab: 'all', data: null, checked: {}, albumId: '' };

  function $(id) { return document.getElementById(id); }
  function toast(msg) { try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast(msg); } catch (e) {} }

  /* 카테고리 메타 */
  function catOf(id) {
    for (var i = 0; i < CATS.length; i++) if (CATS[i].id === id) return CATS[i];
    return CATS[CATS.length - 1];
  }

  /* 사진 하나를 분류한다. 반환 { cat, reason } */
  function classify(p) {
    if (!p) return { cat: 'space', reason: '정보 없음' };
    var raw = p.raw || {};
    var sc = p.scores || {};
    var ex = null;
    if (p.exif && p.exif.found) ex = p.exif;
    else if (raw.exif && raw.exif.found) ex = raw.exif;
    var genre = sc.genre || (raw.sceneAuto && raw.sceneAuto.genre) || 'street';
    var sharp = (sc.sharp != null) ? Number(sc.sharp) : 100;
    var shake = (raw.sharp && typeof raw.sharp.shake === 'number') ? raw.sharp.shake : 0;
    var mean = (raw.exposure && typeof raw.exposure.mean === 'number') ? raw.exposure.mean : 128;
    var ai = raw.aiFace;

    // 1) 흔들림·제외 후보
    if (sharp < 45) return { cat: 'shake', reason: '초점 점수 ' + Math.round(sharp) + '점 (45 미만)' };
    if (shake >= 0.55 && sharp < 62) return { cat: 'shake', reason: '흔들림 지표 ' + shake.toFixed(2) + ' · 초점 ' + Math.round(sharp) + '점' };

    // 2) 얼굴 수 기반 인물 분류 (YuNet)
    if (ai && ai.ok && typeof ai.count === 'number') {
      if (ai.count >= 3) return { cat: 'group', reason: '얼굴 ' + ai.count + '명 검출 (YuNet)' };
      if (ai.count === 2) return { cat: 'duo', reason: '얼굴 2명 검출 (YuNet)' };
      if (ai.count === 1) return { cat: 'solo', reason: '얼굴 1명 검출 (YuNet)' };
    }

    // 3) 무대·야간
    var nightGenre = (genre === 'night' || genre === 'astro');
    var lowLight = (mean < 70) || (ex && Number(ex.iso) >= 1600 && mean < 110);
    if (nightGenre) return { cat: 'stage', reason: '장면 분류 ' + (genre === 'astro' ? '천체·야경' : '야경') + ' · 평균 밝기 ' + Math.round(mean) };
    if (lowLight) return { cat: 'stage', reason: '저조도 (평균 밝기 ' + Math.round(mean) + (ex && ex.iso ? ' · ISO ' + ex.iso : '') + ')' };

    // 4) 풍경·공간
    return { cat: 'space', reason: '얼굴 없음 · 장면 ' + genre + ' · 평균 밝기 ' + Math.round(mean) };
  }

  /* 전체 사진 분류 결과. counts: 카테고리별 장수, items: [{id, cat, reason}] */
  function collect(photos) {
    photos = Array.isArray(photos) ? photos : [];
    var counts = { all: photos.length };
    CATS.forEach(function (c) { counts[c.id] = 0; });
    var items = photos.map(function (p) {
      var c = classify(p);
      counts[c.cat] = (counts[c.cat] || 0) + 1;
      return { id: p.id, name: p.name, total: Math.round(p.scores ? p.scores.total : (p.total || 0)), cat: c.cat, reason: c.reason, photo: p };
    });
    return { counts: counts, items: items };
  }

  function photos() { return (root.PSApp && root.PSApp.getAllPhotos) ? root.PSApp.getAllPhotos() : []; }
  function albums() { return (root.PSApp && root.PSApp.getAlbums) ? root.PSApp.getAlbums() : []; }

  function tabItems() {
    if (!state.data) return [];
    if (state.tab === 'all') return state.data.items;
    return state.data.items.filter(function (it) { return it.cat === state.tab; });
  }
  function checkedIds() {
    return tabItems().filter(function (it) { return state.checked[it.id]; }).map(function (it) { return it.id; });
  }

  function renderTabs() {
    var box = $('evTabs');
    if (!box || !state.data) return;
    var c = state.data.counts;
    var h = '<button type="button" class="ev-tab' + (state.tab === 'all' ? ' is-on' : '') + '" data-ev-tab="all" aria-pressed="' + (state.tab === 'all') + '">전체 <span class="mono">' + c.all + '</span></button>';
    h += CATS.map(function (cat) {
      return '<button type="button" class="ev-tab' + (state.tab === cat.id ? ' is-on' : '') + '" data-ev-tab="' + cat.id + '" aria-pressed="' + (state.tab === cat.id) + '">' + esc(cat.label) + ' <span class="mono">' + (c[cat.id] || 0) + '</span></button>';
    }).join('');
    box.innerHTML = h;
  }

  function renderAlbumSelect() {
    var sel = $('evAlbumSel');
    if (!sel) return;
    var as = albums();
    sel.innerHTML = as.length
      ? as.map(function (a) { return '<option value="' + esc(a.id) + '">' + esc(a.name) + ' (' + a.count + '장)</option>'; }).join('')
      : '<option value="">앨범 없음 — 새 앨범 이름을 입력</option>';
    if (state.albumId && as.some(function (a) { return a.id === state.albumId; })) sel.value = state.albumId;
    else if (as.length) { state.albumId = as[0].id; sel.value = state.albumId; }
  }

  function renderList() {
    var box = $('evList');
    if (!box) return;
    var items = tabItems();
    if (!items.length) {
      box.innerHTML = '<p class="gs-empty">이 탭에 해당하는 사진이 없어요.</p>';
      return;
    }
    var h = '';
    items.forEach(function (it) {
      var cat = catOf(it.cat);
      var thumb = (root.PSApp && root.PSApp.getThumbUrl) ? root.PSApp.getThumbUrl(it.id) : '';
      h += '<label class="ev-card">';
      h += '<input type="checkbox" data-ev-chk="' + esc(it.id) + '"' + (state.checked[it.id] ? ' checked' : '') + ' aria-label="' + esc(it.name) + ' 선택">';
      h += '<span class="ev-thumb">' + (thumb ? '<img src="' + esc(thumb) + '" alt="" loading="lazy">' : '') + '</span>';
      h += '<span class="ev-meta"><b class="ev-name mono">' + esc(String(it.name).slice(0, 30)) + '</b>' +
        '<span class="ev-sub mono"><span class="ev-cat ev-cat-' + esc(it.cat) + '">' + esc(cat.label) + '</span> · ' + it.total + '점 · ' + esc(it.reason) + '</span></span>';
      h += '</label>';
    });
    box.innerHTML = h;
  }

  function renderSummary() {
    var sum = $('evSummary');
    if (!sum || !state.data) return;
    var c = state.data.counts;
    var n = checkedIds().length;
    sum.innerHTML = CATS.map(function (cat) {
      return '<span class="gs-pill"><em>' + esc(cat.label) + '</em><b class="mono">' + (c[cat.id] || 0) + '장</b></span>';
    }).join('') + '<span class="gs-pill"><em>현재 탭 체크</em><b class="mono">' + n + '장</b></span>';
  }

  function render() {
    if (!state.inited) return;
    renderTabs();
    renderAlbumSelect();
    renderList();
    renderSummary();
  }

  function refresh() {
    var d = collect(photos());
    state.data = d;
    state.checked = {};
    d.items.forEach(function (it) { state.checked[it.id] = true; });
    render();
    return d;
  }

  /* 체크한 사진을 앨범에 담는다. 앨범이 없으면 새 앨범을 만든다. */
  function addCheckedToAlbum() {
    var ids = checkedIds();
    if (!ids.length) { toast('먼저 사진을 체크해 주세요'); return { ok: false, added: 0 }; }
    if (!root.PSApp || !root.PSApp.togglePhotoAlbum) return { ok: false, added: 0 };
    var albumId = (($('evAlbumSel') && $('evAlbumSel').value) || state.albumId || '');
    var newName = ($('evNewAlbum') && $('evNewAlbum').value ? String($('evNewAlbum').value).trim() : '');
    if (newName && root.PSApp.createAlbum) {
      var r = root.PSApp.createAlbum(newName);
      if (r && r.ok) { albumId = r.album.id; state.albumId = albumId; if ($('evNewAlbum')) $('evNewAlbum').value = ''; }
      else if (r && r.error) { toast(r.error); return { ok: false, added: 0 }; }
    }
    if (!albumId) { toast('앨범을 고르거나 새 앨범 이름을 입력해 주세요'); return { ok: false, added: 0 }; }
    var added = 0;
    ids.forEach(function (id) {
      var cur = root.PSApp.getPhotoAlbums ? root.PSApp.getPhotoAlbums(id) : [];
      if (cur.indexOf(albumId) === -1) {
        var on = root.PSApp.togglePhotoAlbum(id, albumId);
        if (on) added++;
      }
    });
    renderAlbumSelect();
    var an = albums().filter(function (a) { return a.id === albumId; })[0];
    toast(added + '장을 앨범 "' + (an ? an.name : '') + '"에 담았어요');
    var info = $('evInfo');
    if (info) info.textContent = '앨범 담기 완료 · ' + added + '장 추가 (' + (an ? an.name : '') + ')';
    return { ok: true, added: added, albumId: albumId };
  }

  /* 체크한 사진을 메인 선택으로 넘기고 워터마크·리사이즈 내보내기 도구를 연다 */
  function sendToExport() {
    var ids = checkedIds();
    if (!ids.length) { toast('먼저 사진을 체크해 주세요'); return 0; }
    if (root.PSApp && root.PSApp.selectPhotos) root.PSApp.selectPhotos(ids);
    if (root.PSApp && root.PSApp.openStudioTool) root.PSApp.openStudioTool('export');
    var info = $('evInfo');
    if (info) info.textContent = ids.length + '장을 선택 상태로 넘기고 내보내기 도구를 열었어요.';
    return ids.length;
  }

  /* 현재 탭 전체를 메인 화면 선택 상태로 */
  function selectTab() {
    var ids = tabItems().map(function (it) { return it.id; });
    if (!ids.length) return 0;
    if (root.PSApp && root.PSApp.selectPhotos) root.PSApp.selectPhotos(ids);
    toast(ids.length + '장을 선택 상태로 표시했어요');
    return ids.length;
  }

  function bind() {
    if (state.inited) return;
    state.inited = true;
    var tabs = $('evTabs');
    if (tabs) tabs.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-ev-tab]') : null;
      if (!b) return;
      state.tab = b.getAttribute('data-ev-tab');
      state.checked = {};
      tabItems().forEach(function (it) { state.checked[it.id] = true; });
      render();
    });
    var list = $('evList');
    if (list) list.addEventListener('change', function (ev) {
      var cb = ev.target.closest ? ev.target.closest('[data-ev-chk]') : null;
      if (!cb) return;
      state.checked[cb.getAttribute('data-ev-chk')] = !!cb.checked;
      renderSummary();
    });
    var sel = $('evAlbumSel');
    if (sel) sel.addEventListener('change', function () { state.albumId = sel.value; });
    var add = $('evAddAlbum');
    if (add) add.addEventListener('click', addCheckedToAlbum);
    var exp = $('evExport');
    if (exp) exp.addEventListener('click', sendToExport);
    var selAll = $('evSelectAll');
    if (selAll) selAll.addEventListener('click', selectTab);
    var rf = $('evRefresh');
    if (rf) rf.addEventListener('click', function () { refresh(); toast('사진 분류를 다시 계산했어요'); });
    root.addEventListener('ps-tool-shown', function (ev) {
      if (ev && ev.detail && ev.detail.tool === 'event') refresh();
    });
    root.addEventListener('ps-restored', function () { if (state.data) refresh(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  root.PSEventSort = {
    CATS: CATS, classify: classify, collect: collect, refresh: refresh, catOf: catOf,
    addCheckedToAlbum: addCheckedToAlbum, sendToExport: sendToExport, selectTab: selectTab, state: state
  };
})(typeof window !== 'undefined' ? window : globalThis);
