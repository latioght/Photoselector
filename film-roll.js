/* PhotoFilmRoll v1 (v12) — 필름 스캔 롤 관리 (Canon AE-1 등 필름 카메라용)
 * 롤 하나 = 필름 한 통(필름명·ISO·현상소·촬영일·메모·카메라) + 스캔 사진 묶음.
 * 스캔본(EXIF 없음) 여러 장을 롤에 담아 ① 카메라/필름/날짜 메타를 사진에 일괄 기록(PSApp.applyFilmMeta)
 * ② EXIF 프레임 스튜디오로 사진들을 한 번에 불러와 같은 프레임으로 일괄 저장(PhotoStudio.openExifForList).
 * 저장: localStorage 'ps:filmroll:v1' (스키마 검증 후 로드) */
(function (root) {
  'use strict';

  var S = root.PSSafe;
  var esc = S.escHtml;
  var LS_ROLLS = 'ps:filmroll:v1';
  var TZ_MIN = 540;

  var FILM_PRESETS = [
    { id: 'gold200', name: 'Kodak Gold 200', iso: 200, p: 1.25 },
    { id: 'portra400', name: 'Kodak Portra 400', iso: 400, p: 1.30 },
    { id: 'portra800', name: 'Kodak Portra 800', iso: 800, p: 1.30 },
    { id: 'ektar100', name: 'Kodak Ektar 100', iso: 100, p: 1.30 },
    { id: 'cinestill800t', name: 'Cinestill 800T', iso: 800, p: 1.30 },
    { id: 'hp5', name: 'Ilford HP5 Plus 400', iso: 400, p: 1.31 },
    { id: 'trix400', name: 'Kodak Tri-X 400', iso: 400, p: 1.34 },
    { id: 'custom', name: '직접 입력', iso: 0, p: 1.30 }
  ];

  var state = { inited: false, rolls: [], editId: null };

  function $(id) { return document.getElementById(id); }
  function toast(msg) { try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast(msg); } catch (e) {} }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function todayKST() {
    var d = new Date(Date.now() + TZ_MIN * 60000);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  function dateDot(s) { return String(s || '').replace(/-/g, '.'); }
  function validRoll(r) {
    return S.isPlainObject(r) && typeof r.id === 'string' && typeof r.filmName === 'string' &&
      Array.isArray(r.entries);
  }

  function load() {
    var arr = S.safeJsonParse(root.localStorage.getItem(LS_ROLLS), [], function (v) {
      return Array.isArray(v) && v.every(validRoll);
    });
    state.rolls = arr || [];
  }
  function save() {
    try { root.localStorage.setItem(LS_ROLLS, JSON.stringify(state.rolls)); } catch (e) {}
  }
  function rollById(id) {
    for (var i = 0; i < state.rolls.length; i++) if (state.rolls[i].id === id) return state.rolls[i];
    return null;
  }
  function newId() { return 'roll-' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36); }

  function presetById(id) {
    for (var i = 0; i < FILM_PRESETS.length; i++) if (FILM_PRESETS[i].id === id) return FILM_PRESETS[i];
    return FILM_PRESETS[0];
  }

  function cameraLabelById(id) {
    var G = root.PSGear;
    var c = G ? G.byId(id) : null;
    return c ? (c.brand + ' ' + c.model) : 'Canon AE-1';
  }

  function cameraOptions(selectedId) {
    var G = root.PSGear;
    var cams = G ? G.cameras() : [];
    return cams.map(function (c) {
      return '<option value="' + esc(c.id) + '"' + (c.id === selectedId ? ' selected' : '') + '>' + esc(c.brand + ' ' + c.model) + (c.film ? ' · 필름' : '') + '</option>';
    }).join('');
  }

  function filmOptions(selectedId) {
    return FILM_PRESETS.map(function (f) {
      return '<option value="' + f.id + '"' + (f.id === selectedId ? ' selected' : '') + '>' + esc(f.name) + (f.iso ? ' · ISO ' + f.iso : '') + '</option>';
    }).join('');
  }

  function fillForm(roll) {
    var kind = $('frFilm');
    if (!kind) return;
    $('frTitle').value = roll ? roll.title : '';
    $('frFilm').value = roll ? (roll.filmId || 'gold200') : 'gold200';
    $('frFilmName').value = roll && roll.filmId === 'custom' ? roll.filmName : '';
    $('frIso').value = roll ? roll.iso : 200;
    $('frLab').value = roll ? (roll.lab || '') : '';
    $('frDate').value = roll ? (roll.date || todayKST()) : todayKST();
    $('frNote').value = roll ? (roll.note || '') : '';
    $('frCamera').innerHTML = cameraOptions(roll ? roll.cameraId : 'cam-ae1');
    if (roll && roll.cameraId) $('frCamera').value = roll.cameraId;
    state.editId = roll ? roll.id : null;
    syncForm();
  }

  function syncForm() {
    var f = $('frFilm');
    var isCustom = f && f.value === 'custom';
    var row = $('frFilmNameRow');
    if (row) row.hidden = !isCustom;
    var submit = $('frSubmit');
    if (submit) submit.textContent = state.editId ? '롤 저장' : '롤 만들기';
    var cancel = $('frCancelEdit');
    if (cancel) cancel.hidden = !state.editId;
    var note = $('frFormNote');
    if (note) {
      var sel = (root.PSApp && root.PSApp.getSelectedCount) ? root.PSApp.getSelectedCount() : 0;
      note.textContent = '지금 셀렉된 사진 ' + sel + '장 — 롤을 만든 뒤 카드의 "셀렉된 사진 담기"로 묶으세요';
    }
  }

  function onFilmChange() {
    var f = $('frFilm');
    if (!f) return;
    var pr = presetById(f.value);
    if (pr.id !== 'custom' && pr.iso) {
      $('frIso').value = pr.iso;
    }
    syncForm();
  }

  function submitForm() {
    var filmId = $('frFilm').value;
    var preset = presetById(filmId);
    var filmName = filmId === 'custom' ? String($('frFilmName').value || '').trim() : preset.name;
    if (!filmName) { toast('필름 이름을 입력해 주세요'); return; }
    var iso = Math.round(S.clampNum($('frIso').value, 1, 12800, preset.iso || 400));
    var data = {
      title: String($('frTitle').value || '').trim().slice(0, 60),
      filmId: filmId, filmName: filmName.slice(0, 60), iso: iso,
      lab: String($('frLab').value || '').trim().slice(0, 60),
      date: $('frDate').value || todayKST(),
      note: String($('frNote').value || '').trim().slice(0, 200),
      cameraId: $('frCamera').value || 'cam-ae1'
    };
    if (!data.title) data.title = filmName + ' · ' + dateDot(data.date);
    if (state.editId) {
      var r = rollById(state.editId);
      if (r) Object.assign(r, data);
      toast('롤을 수정했어요');
    } else {
      state.rolls.unshift(Object.assign({ id: newId(), entries: [], createdAt: Date.now() }, data));
      toast('필름 롤을 만들었어요 — 셀렉된 사진을 담아 보세요');
    }
    save();
    fillForm(null);
    render();
  }

  function rollMeta(roll) {
    return {
      rollId: roll.id, rollName: roll.title, cameraId: roll.cameraId, camera: cameraLabelById(roll.cameraId),
      filmId: roll.filmId, filmName: roll.filmName, iso: roll.iso, lab: roll.lab, date: roll.date, note: roll.note
    };
  }

  function exifFieldsFor(roll) {
    return {
      body: cameraLabelById(roll.cameraId).replace(/^Canon\s+/i, ''),
      lens: roll.filmName,
      iso: String(roll.iso),
      date: dateDot(roll.date),
      caption: roll.filmName + (roll.title ? ' · ' + roll.title : ''),
      brand: 'canon'
    };
  }

  function addSelected(roll) {
    var sel = (root.PSApp && root.PSApp.getSelectedPhotos) ? root.PSApp.getSelectedPhotos() : [];
    if (!sel.length) { toast('셀렉 탭에서 사진을 선택 모드로 고른 뒤 다시 눌러 주세요'); return 0; }
    var added = 0;
    sel.forEach(function (p) {
      if (!roll.entries.some(function (e) { return e.id === p.id; })) {
        roll.entries.push({ id: p.id, name: p.name || 'photo' });
        added++;
      }
    });
    save();
    render();
    toast(added ? (roll.title + '에 ' + added + '장을 담았어요') : '이미 모두 담겨 있는 사진이에요');
    return added;
  }

  function applyMeta(roll) {
    if (!roll.entries.length) { toast('먼저 롤에 사진을 담아 주세요'); return 0; }
    var ids = roll.entries.map(function (e) { return e.id; });
    var n = (root.PSApp && root.PSApp.applyFilmMeta) ? root.PSApp.applyFilmMeta(ids, rollMeta(roll)) : 0;
    toast(n + '장에 카메라·필름·날짜 메타를 기록했어요 (' + roll.filmName + ' · ISO ' + roll.iso + ')');
    return n;
  }

  function linkExif(roll) {
    if (!roll.entries.length) { toast('먼저 롤에 사진을 담아 주세요'); return; }
    if (!(root.PhotoStudio && root.PhotoStudio.openExifForList)) { toast('EXIF 프레임 기능을 불러오지 못했어요'); return; }
    var ids = roll.entries.map(function (e) { return e.id; });
    root.PhotoStudio.openExifForList(ids, exifFieldsFor(roll));
    toast(roll.entries.length + '장을 EXIF 프레임에 불러왔어요 — ' + roll.filmName + ' · ISO ' + roll.iso);
  }

  function removeEntry(roll, photoId) {
    roll.entries = roll.entries.filter(function (e) { return e.id !== photoId; });
    save();
    render();
  }

  function render() {
    var box = $('frList');
    if (!box) return;
    var fm = $('frFilm');
    if (fm && !fm.options.length) {
      fm.innerHTML = filmOptions('gold200');
      $('frCamera').innerHTML = cameraOptions('cam-ae1');
      $('frCamera').value = 'cam-ae1';
    }
    if (!state.rolls.length) {
      box.innerHTML = '<p class="frame-empty">아직 필름 롤이 없어요 — 위에서 필름(예: Gold 200)과 현상소·촬영일을 넣어 첫 롤을 만들어 보세요.</p>';
      var inf = $('frInfo');
      if (inf) inf.textContent = '롤 0개 · 담긴 스캔 0장';
      return;
    }
    box.innerHTML = state.rolls.map(function (r) {
      var chips = r.entries.length
        ? r.entries.map(function (e) {
          return '<span class="fr-chip">' + esc(e.name) + '<button type="button" data-fr-act="rm-photo" data-fr-pid="' + esc(e.id) + '" aria-label="빼기">×</button></span>';
        }).join('')
        : '<span class="fr-chip fr-chip-empty">담긴 사진 없음</span>';
      var metaBits = [r.filmName + ' · ISO ' + r.iso, dateDot(r.date), r.lab ? '현상소 ' + r.lab : '', cameraLabelById(r.cameraId)];
      return '<article class="fr-card" data-fr-id="' + esc(r.id) + '">' +
        '<div class="fr-card-head"><b class="fr-title">' + esc(r.title) + '</b><span class="fr-count mono">' + r.entries.length + '장</span></div>' +
        '<p class="fr-meta mono">' + esc(metaBits.filter(Boolean).join(' · ')) + '</p>' +
        (r.note ? '<p class="fr-note">' + esc(r.note) + '</p>' : '') +
        '<div class="fr-chips">' + chips + '</div>' +
        '<div class="fr-actions">' +
        '<button type="button" class="btn btn-sm btn-primary" data-fr-act="add">셀렉된 사진 담기</button>' +
        '<button type="button" class="btn btn-sm" data-fr-act="meta">메타 일괄 적용</button>' +
        '<button type="button" class="btn btn-sm" data-fr-act="exif">EXIF 프레임 연결</button>' +
        '<button type="button" class="btn btn-sm btn-quiet" data-fr-act="edit">편집</button>' +
        '<button type="button" class="btn btn-sm btn-quiet" data-fr-act="del">삭제</button>' +
        '</div>' +
        '<p class="fr-status mono" data-fr-status>' + (r.entries.length ? (r.entries.length + '장 준비됨 — 메타 일괄 적용 또는 EXIF 프레임 연결') : '셀렉된 사진을 담아 주세요') + '</p>' +
        '</article>';
    }).join('');
    var total = state.rolls.reduce(function (a, r) { return a + r.entries.length; }, 0);
    var inf = $('frInfo');
    if (inf) inf.textContent = '롤 ' + state.rolls.length + '개 · 담긴 스캔 ' + total + '장 · 저장 위치: 이 기기(localStorage)';
    syncForm();
  }

  function bind() {
    if (state.inited) return;
    state.inited = true;
    load();
    fillForm(null);

    var form = $('frForm');
    if (form) form.addEventListener('submit', function (ev) { ev.preventDefault(); submitForm(); });
    var film = $('frFilm');
    if (film) film.addEventListener('change', onFilmChange);
    var cancel = $('frCancelEdit');
    if (cancel) cancel.addEventListener('click', function () { fillForm(null); });

    var list = $('frList');
    if (list) list.addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('[data-fr-act]') : null;
      var card = ev.target.closest ? ev.target.closest('[data-fr-id]') : null;
      if (!btn || !card) return;
      var roll = rollById(card.getAttribute('data-fr-id'));
      if (!roll) return;
      var act = btn.getAttribute('data-fr-act');
      if (act === 'add') addSelected(roll);
      else if (act === 'meta') applyMeta(roll);
      else if (act === 'exif') linkExif(roll);
      else if (act === 'edit') { fillForm(roll); var t = $('frTitle'); if (t) { try { t.scrollIntoView({ block: 'center' }); } catch (e) {} t.focus(); } }
      else if (act === 'del') {
        state.rolls = state.rolls.filter(function (r) { return r.id !== roll.id; });
        if (state.editId === roll.id) fillForm(null);
        save(); render();
        toast('롤을 삭제했어요');
      } else if (act === 'rm-photo') removeEntry(roll, btn.getAttribute('data-fr-pid'));
    });

    root.addEventListener('ps-tool-shown', function (ev) {
      if (ev && ev.detail && ev.detail.tool === 'film') render();
    });
    root.addEventListener('ps-gear-changed', function () { render(); });
    render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  root.PSFilmRoll = {
    FILM_PRESETS: FILM_PRESETS,
    addSelected: addSelected,
    applyMeta: applyMeta,
    linkExif: linkExif,
    rollMeta: rollMeta,
    exifFieldsFor: exifFieldsFor,
    render: render,
    state: state
  };
})(window);
