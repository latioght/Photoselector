/* PhotoGearLog (v13) — ⑩ 셔터 카운트·장비 로그 & 출사 전 체크리스트
 * - 카메라(EOS 5D Mark IV · EOS 80D · Canon AE-1 …)별 셔터 수 · 배터리 사이클 · 센서/렌즈 청소 주기 · 메모를 localStorage 에 기록.
 * - 출사 전 체크리스트: 장르별 프리셋(일반/스냅 · 천체·별궤적 · 인물/행사 · 필름(AE-1)) — 항목 추가·수정·삭제·체크·초기화.
 * - 청소 주기는 마지막 청소일 + 주기(일) 로 다음 청소까지 남은 일수(D-day)를 계산한다. */
(function (root) {
  'use strict';

  var S = root.PSSafe;
  var esc = S.escHtml;
  var LS_KEY = 'ps:gearlog:v1';

  var PRESETS = [
    { id: 'snap', name: '일반/스냅' },
    { id: 'astro', name: '천체·별궤적' },
    { id: 'portrait', name: '인물/행사' },
    { id: 'film', name: '필름(AE-1)' }
  ];
  var DEFAULT_ITEMS = {
    snap: ['바디 + 렌즈 2개 이상 챙기기', '배터리 2개 이상 완충', 'SD카드 2장 포맷·용량 확인', '렌즈 클리너·블로어',
      'ND/CPL 필터', '삼각대 (야간·장노출 대비)', '물·간식·여분 옷', '촬영 시간·동선 확인'],
    astro: ['삼각대 + 볼헤드 단단히 조이기', '릴리즈 케이블/인터벌 타이머', '배터리 더미 또는 예비 배터리 3개 이상', '이슬 방지 핫팩·히터',
      '월령·박명·암야 시간 확인', '500룰/NPF 셔터 계산 메모', '은하수 방향·고도 미리 확인', '장노출 노이즈 리덕션 OFF',
      '레드 랜턴·보온 옷·장갑', 'RAW 설정 · ISO 1600~3200 확인'],
    portrait: ['바디 2대 (5D4 + 80D)', '70-200mm · 50mm · 55-250mm', '예비 배터리 3개 이상', 'SD카드 2장',
      '스트로보·반사판·확산지', '모델 동선·배경 미리 답사', '인물·피부톤 모드 노출 +1EV 메모', '명함·연락처 전달 준비'],
    film: ['필름 2롤 이상 챙기기', '필름 ISO에 맞춘 노출계 세팅', '상반칙 보정 메모 (야간 촬영 시)', '필름 장전·DX 코드 확인',
      'LR44 배터리 확인', '필름 롤 기록지·메모', '현상소 영수증·스캔 옵션 확인', '렌즈 클리너·블로어']
  };
  var CLEAN_INTERVALS = [30, 60, 90, 180, 365];
  var DEFAULT_INTERVAL = 90;

  var state = { inited: false, preset: 'snap', editing: null, data: null };

  function $(id) { return document.getElementById(id); }
  function toast(msg) { try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast(msg); } catch (e) {} }
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  /* ---------- 저장 데이터 ---------- */

  function defaultChecklist(presetId) {
    return (DEFAULT_ITEMS[presetId] || []).map(function (text, i) { return { id: presetId + '-' + (i + 1), text: text, done: false }; });
  }
  function load() {
    var raw = {};
    try { raw = S.safeJsonParse(localStorage.getItem(LS_KEY), {}, function (o) { return S.isPlainObject(o); }); } catch (e) { raw = {}; }
    var d = { cameras: {}, checklist: {}, preset: 'snap' };
    if (S.isPlainObject(raw.cameras)) d.cameras = raw.cameras;
    if (S.isPlainObject(raw.checklist)) d.checklist = raw.checklist;
    if (raw.preset && DEFAULT_ITEMS[raw.preset]) d.preset = raw.preset;
    PRESETS.forEach(function (p) {
      var c = d.checklist[p.id];
      if (!S.isPlainObject(c) || !Array.isArray(c.items)) d.checklist[p.id] = { items: defaultChecklist(p.id) };
      else c.items = c.items.filter(function (it) { return it && typeof it.text === 'string'; }).map(function (it, i) {
        return { id: String(it.id || (p.id + '-' + (i + 1))), text: String(it.text), done: !!it.done };
      });
    });
    state.data = d;
    state.preset = d.preset;
    return d;
  }
  function save() {
    state.data.preset = state.preset;
    try { localStorage.setItem(LS_KEY, JSON.stringify(state.data)); } catch (e) {}
  }

  /* 카메라 로그 레코드 (없으면 기본값 생성) */
  function logOf(camId) {
    var c = state.data.cameras[camId];
    if (!c || !S.isPlainObject(c)) {
      c = { shutterCount: 0, batteryCycles: 0, lastClean: '', cleanIntervalDays: DEFAULT_INTERVAL, memo: '' };
      state.data.cameras[camId] = c;
    }
    return c;
  }

  /* 다음 청소까지 남은 일수 — 마지막 청소일 + 주기(일) */
  function cleanStatus(lastClean, intervalDays, nowMs) {
    if (!lastClean) return { has: false, days: null, text: '청소 기록 없음', overdue: false };
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(lastClean));
    if (!m) return { has: false, days: null, text: '청소 기록 없음', overdue: false };
    var last = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    var now = new Date(nowMs || Date.now());
    var today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    var interval = Number(intervalDays) || DEFAULT_INTERVAL;
    var due = last + interval * 86400000;
    var days = Math.round((due - today) / 86400000);
    if (days < 0) return { has: true, days: days, overdue: true, text: Math.abs(days) + '일 초과 — 지금 청소하세요' };
    if (days === 0) return { has: true, days: 0, overdue: false, text: '오늘 청소 예정 (D-day)' };
    return { has: true, days: days, overdue: false, text: 'D-' + days + '일 남음' };
  }

  /* 카메라별 "분석된 사진 수" 힌트 (장비 통계 모듈이 있으면) */
  function analyzedCount(cam) {
    try {
      if (!(root.PSGearStats && root.PSGearStats.collect && root.PSApp && root.PSApp.getAllPhotos)) return 0;
      var stats = root.PSGearStats.collect(root.PSApp.getAllPhotos());
      var short = root.PSGearStats.shortCamera(cam.model, cam.brand);
      var hit = stats.cameras.filter(function (c) { return c.name === short; })[0];
      return hit ? hit.count : 0;
    } catch (e) { return 0; }
  }

  /* ---------- 렌더 ---------- */

  function camerasList() {
    var cams = (root.PSGear && root.PSGear.cameras) ? root.PSGear.cameras() : [];
    if (cams.length) return cams;
    return [
      { id: 'cam-5d4', model: 'EOS 5D Mark IV', brand: 'Canon', crop: 1 },
      { id: 'cam-80d', model: 'EOS 80D', brand: 'Canon', crop: 1.6 },
      { id: 'cam-ae1', model: 'AE-1', brand: 'Canon', crop: 1 }
    ];
  }

  function renderCameras() {
    var box = $('glCameras');
    if (!box) return;
    var cams = camerasList();
    var h = '';
    cams.forEach(function (cam) {
      var c = logOf(cam.id);
      var st = cleanStatus(c.lastClean, c.cleanIntervalDays);
      var used = analyzedCount(cam);
      h += '<article class="gl-cam" data-gl-cam="' + esc(cam.id) + '">';
      h += '<div class="gl-cam-head"><b class="gl-cam-name">' + esc(cam.model) + '</b><span class="gl-cam-meta mono">' + (cam.nickname ? esc(cam.nickname) + ' · ' : '') + (cam.crop ? cam.crop + '×' : '') + (used ? ' · 분석 사진 ' + used + '장' : '') + '</span></div>';
      h += '<div class="gl-cam-grid">';
      h += '<label class="ex-field"><span>셔터 수</span><span class="gl-step"><button type="button" class="btn btn-sm gl-step-btn" data-gl-step="shutterCount" data-gl-delta="-100" aria-label="셔터 수 100 빼기">-100</button><input class="txt-input mono" type="number" min="0" max="9999999" step="1" data-gl-field="shutterCount" value="' + Number(c.shutterCount || 0) + '"><button type="button" class="btn btn-sm gl-step-btn" data-gl-step="shutterCount" data-gl-delta="100" aria-label="셔터 수 100 더하기">+100</button></span></label>';
      h += '<label class="ex-field"><span>배터리 사이클</span><span class="gl-step"><button type="button" class="btn btn-sm gl-step-btn" data-gl-step="batteryCycles" data-gl-delta="-1" aria-label="배터리 사이클 1 빼기">-1</button><input class="txt-input mono" type="number" min="0" max="99999" step="1" data-gl-field="batteryCycles" value="' + Number(c.batteryCycles || 0) + '"><button type="button" class="btn btn-sm gl-step-btn" data-gl-step="batteryCycles" data-gl-delta="1" aria-label="배터리 사이클 1 더하기">+1</button></span></label>';
      h += '<label class="ex-field"><span>마지막 센서·렌즈 청소</span><input class="txt-input mono" type="date" data-gl-field="lastClean" value="' + esc(c.lastClean || '') + '"></label>';
      h += '<label class="ex-field"><span>청소 주기</span><select class="select" data-gl-field="cleanIntervalDays">' + CLEAN_INTERVALS.map(function (d) { return '<option value="' + d + '"' + (Number(c.cleanIntervalDays) === d ? ' selected' : '') + '>' + d + '일마다</option>'; }).join('') + '</select></label>';
      h += '</div>';
      h += '<p class="gl-clean-status' + (st.overdue ? ' is-overdue' : '') + '" data-gl-clean="' + esc(cam.id) + '">청소: ' + esc(st.text) + '</p>';
      h += '<label class="ex-field"><span>메모</span><input class="txt-input" type="text" maxlength="160" data-gl-field="memo" placeholder="예: 2026.12 셔터 수 교체 확인 · 예비 배터리 2개" value="' + esc(c.memo || '') + '"></label>';
      h += '</article>';
    });
    box.innerHTML = h;
    var info = $('glInfo');
    if (info) info.textContent = '셔터 수·배터리 사이클·청소 기록은 이 기기(localStorage)에 저장됩니다. 셔터 수는 최근 RAW EXIF 나 서비스 점검표에서 확인해 넣으세요.';
  }

  function renderChecklist() {
    var presetsBox = $('glPresets');
    if (presetsBox) presetsBox.innerHTML = PRESETS.map(function (p) {
      var on = p.id === state.preset;
      return '<button type="button" class="chip' + (on ? ' is-on' : '') + '" data-gl-preset="' + p.id + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(p.name) + '</button>';
    }).join('');
    var listEl = $('glList');
    if (!listEl) return;
    var items = state.data.checklist[state.preset].items;
    var h = '';
    items.forEach(function (it) {
      var editing = state.editing === it.id;
      h += '<li class="gl-item' + (it.done ? ' is-done' : '') + '" data-gl-id="' + esc(it.id) + '">';
      if (editing) {
        h += '<input class="txt-input gl-edit-input" type="text" maxlength="80" data-gl-edit-input value="' + esc(it.text) + '">';
        h += '<button type="button" class="btn btn-sm btn-primary" data-gl-save>저장</button>';
        h += '<button type="button" class="btn btn-sm btn-quiet" data-gl-cancel>취소</button>';
      } else {
        h += '<label class="gl-check"><input type="checkbox" data-gl-check' + (it.done ? ' checked' : '') + '><span class="gl-text">' + esc(it.text) + '</span></label>';
        h += '<span class="gl-actions"><button type="button" class="btn btn-sm btn-quiet" data-gl-edit>수정</button><button type="button" class="btn btn-sm btn-quiet" data-gl-del>삭제</button></span>';
      }
      h += '</li>';
    });
    if (!items.length) h = '<li class="gl-empty">항목이 없어요 — 아래에서 점검 항목을 추가해 보세요.</li>';
    listEl.innerHTML = h;
    var done = items.filter(function (it) { return it.done; }).length;
    var pr = $('glProgress');
    if (pr) pr.textContent = done + ' / ' + items.length + ' 완료' + (items.length ? ' · ' + Math.round(done / items.length * 100) + '%' : '');
  }

  function render() {
    if (!state.inited) return;
    renderCameras();
    renderChecklist();
  }

  /* ---------- 조작 ---------- */

  function setPreset(id) {
    if (!DEFAULT_ITEMS[id]) return;
    state.preset = id; state.editing = null;
    save(); renderChecklist();
  }
  function currentItems() { return state.data.checklist[state.preset].items; }
  function addItem(text) {
    var t = String(text == null ? '' : text).trim();
    if (!t) return null;
    var items = currentItems();
    var it = { id: state.preset + '-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1000), text: t.slice(0, 80), done: false };
    items.push(it); save(); renderChecklist();
    return it;
  }
  function toggleItem(id, done) {
    var it = currentItems().filter(function (x) { return x.id === id; })[0];
    if (!it) return false;
    it.done = (done == null) ? !it.done : !!done;
    save(); renderChecklist();
    return true;
  }
  function editItem(id, text) {
    var it = currentItems().filter(function (x) { return x.id === id; })[0];
    if (!it) return false;
    var t = String(text == null ? '' : text).trim().slice(0, 80);
    if (!t) return false;
    it.text = t; state.editing = null; save(); renderChecklist();
    return true;
  }
  function removeItem(id) {
    var items = currentItems();
    var idx = items.findIndex(function (x) { return x.id === id; });
    if (idx < 0) return false;
    items.splice(idx, 1); save(); renderChecklist();
    return true;
  }
  function resetPreset() {
    state.data.checklist[state.preset] = { items: defaultChecklist(state.preset) };
    state.editing = null; save(); renderChecklist();
    return true;
  }
  /* 카메라 로그 필드 갱신 */
  function setCamField(camId, field, value) {
    var c = logOf(camId);
    if (['shutterCount', 'batteryCycles', 'cleanIntervalDays'].indexOf(field) !== -1) c[field] = Math.max(0, Number(value) || 0);
    else c[field] = String(value == null ? '' : value).slice(0, 160);
    save();
    return c;
  }

  function bind() {
    if (state.inited) return;
    state.inited = true;
    load();
    var camsBox = $('glCameras');
    if (camsBox) {
      camsBox.addEventListener('change', function (ev) {
        var t = ev.target;
        var f = t && t.getAttribute ? t.getAttribute('data-gl-field') : null;
        if (!f) return;
        var card = t.closest ? t.closest('[data-gl-cam]') : null;
        if (!card) return;
        var camId = card.getAttribute('data-gl-cam');
        setCamField(camId, f, t.value);
        if (f === 'lastClean' || f === 'cleanIntervalDays') {
          var c = logOf(camId);
          var st = cleanStatus(c.lastClean, c.cleanIntervalDays);
          var el = camsBox.querySelector('[data-gl-clean="' + camId + '"]');
          if (el) { el.textContent = '청소: ' + st.text; el.classList.toggle('is-overdue', st.overdue); }
        }
        toast('장비 로그를 저장했어요');
      });
      camsBox.addEventListener('click', function (ev) {
        var b = ev.target.closest ? ev.target.closest('[data-gl-step]') : null;
        if (!b) return;
        var card = b.closest('[data-gl-cam]');
        if (!card) return;
        var camId = card.getAttribute('data-gl-cam');
        var field = b.getAttribute('data-gl-step');
        var delta = Number(b.getAttribute('data-gl-delta')) || 0;
        var c = logOf(camId);
        var next = Math.max(0, (Number(c[field]) || 0) + delta);
        setCamField(camId, field, next);
        var inp = card.querySelector('[data-gl-field="' + field + '"]');
        if (inp) inp.value = String(next);
        toast('셔터 수' === (field === 'shutterCount' ? '셔터 수' : '') ? '셔터 수 ' + next + '회' : field + ' ' + next);
      });
    }
    var presetsBox = $('glPresets');
    if (presetsBox) presetsBox.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-gl-preset]') : null;
      if (b) setPreset(b.getAttribute('data-gl-preset'));
    });
    var listEl = $('glList');
    if (listEl) {
      listEl.addEventListener('change', function (ev) {
        var t = ev.target;
        if (t && t.hasAttribute && t.hasAttribute('data-gl-check')) {
          var li = t.closest('[data-gl-id]');
          if (li) toggleItem(li.getAttribute('data-gl-id'), t.checked);
        }
      });
      listEl.addEventListener('click', function (ev) {
        var t = ev.target;
        var li = t.closest ? t.closest('[data-gl-id]') : null;
        if (!li) return;
        var id = li.getAttribute('data-gl-id');
        if (t.closest('[data-gl-edit]')) { state.editing = id; renderChecklist(); var inp = listEl.querySelector('.gl-edit-input'); if (inp) { try { inp.focus(); inp.select(); } catch (e) {} } return; }
        if (t.closest('[data-gl-cancel]')) { state.editing = null; renderChecklist(); return; }
        if (t.closest('[data-gl-save]')) {
          var inp2 = li.querySelector('[data-gl-edit-input]');
          if (inp2 && editItem(id, inp2.value)) toast('항목을 수정했어요'); else toast('항목 내용을 입력하세요');
          return;
        }
        if (t.closest('[data-gl-del]')) { if (removeItem(id)) toast('항목을 삭제했어요'); }
      });
      listEl.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' && ev.target && ev.target.classList && ev.target.classList.contains('gl-edit-input')) {
          ev.preventDefault();
          var li = ev.target.closest('[data-gl-id]');
          if (li && editItem(li.getAttribute('data-gl-id'), ev.target.value)) toast('항목을 수정했어요');
        }
      });
    }
    var form = $('glAddForm');
    if (form) form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var inp = $('glNewItem');
      var txt = inp ? inp.value : '';
      if (!String(txt).trim()) { toast('추가할 점검 항목을 입력하세요'); return; }
      addItem(txt);
      if (inp) inp.value = '';
      toast('점검 항목을 추가했어요');
    });
    var rst = $('glResetCheck');
    if (rst) rst.addEventListener('click', function () {
      resetPreset();
      toast(PRESETS.filter(function (p) { return p.id === state.preset; })[0].name + ' 체크리스트를 기본 항목으로 초기화했어요');
    });
    root.addEventListener('ps-tool-shown', function (ev) { if (ev && ev.detail && ev.detail.tool === 'gearlog') render(); });
    root.addEventListener('ps-gear-changed', function () { if (state.inited) renderCameras(); });
    render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  root.PSGearLog = {
    PRESETS: PRESETS,
    DEFAULT_ITEMS: DEFAULT_ITEMS,
    CLEAN_INTERVALS: CLEAN_INTERVALS,
    load: load,
    save: save,
    render: render,
    logOf: logOf,
    cleanStatus: cleanStatus,
    setPreset: setPreset,
    addItem: addItem,
    toggleItem: toggleItem,
    editItem: editItem,
    removeItem: removeItem,
    resetPreset: resetPreset,
    setCamField: setCamField,
    state: state
  };
})(window);
