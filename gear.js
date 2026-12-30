/* PhotoGear v1 (v12) — 정식 장비 프로필 보관함
 * 기본 내장: Canon EOS 5D Mark IV · Canon EOS 80D · Canon AE-1(필름) · Canon EF 70-200mm f/2.8L IS II USM(형아백통)
 * 장비 추가/편집/삭제/활성 선택을 지원하고, 변경되면 'ps-gear-changed' 이벤트를 쏴
 * 노출계 · 천체 플래너(500/NPF) · EXIF 프레임이 같은 프로필을 쓰도록 한다.
 * 저장: localStorage 'ps:gear:v1' (PSSafe.safeJsonParse 로 스키마 검증) */
(function (root) {
  'use strict';

  var LS_GEAR = 'ps:gear:v1';
  var LS_ACTIVE = 'ps:gear:active:v1';
  var S = root.PSSafe;
  var esc = S.escHtml;

  /* 기본 내장 장비 — 로드맵의 시찬님 실제 장비 */
  function defaultGear() {
    return [
      { id: 'cam-5d4', kind: 'camera', brand: 'Canon', model: 'EOS 5D Mark IV', nickname: '',
        sensor: 'fullframe', crop: 1.0, mp: 30.4, width: 6720, height: 4480, film: false },
      { id: 'cam-80d', kind: 'camera', brand: 'Canon', model: 'EOS 80D', nickname: '',
        sensor: 'apsc', crop: 1.6, mp: 24.2, width: 6000, height: 4000, film: false },
      { id: 'cam-ae1', kind: 'camera', brand: 'Canon', model: 'AE-1', nickname: '',
        sensor: '35mm-film', crop: 1.0, mp: 0, width: 0, height: 0, film: true },
      { id: 'lens-70200', kind: 'lens', brand: 'Canon', model: 'EF 70-200mm f/2.8L IS II USM', nickname: '형아백통',
        minF: 2.8, maxF: 2.8, minFocal: 70, maxFocal: 200 },
      { id: 'lens-50stm', kind: 'lens', brand: 'Canon', model: 'EF 50mm f/1.8 STM', nickname: '',
        minF: 1.8, maxF: 1.8, minFocal: 50, maxFocal: 50 },
      { id: 'lens-55250', kind: 'lens', brand: 'Canon', model: 'EF-S 55-250mm f/4-5.6 IS STM', nickname: '',
        minF: 4, maxF: 5.6, minFocal: 55, maxFocal: 250 }
    ];
  }

  var state = { list: [], active: { cameraId: 'cam-5d4', lensId: 'lens-70200' }, editId: null, inited: false };

  function isValidGearItem(g) {
    return S.isPlainObject(g) && typeof g.id === 'string' && (g.kind === 'camera' || g.kind === 'lens') &&
      typeof g.model === 'string' && g.model.length > 0;
  }

  function load() {
    var saved = S.safeJsonParse(root.localStorage.getItem(LS_GEAR), null,
      function (arr) { return Array.isArray(arr) && arr.length > 0 && arr.every(isValidGearItem); });
    state.list = saved ? saved : defaultGear();
    // v12.1: 기존 저장본에 새 기본 프리셋 렌즈(EF 50mm f/1.8 STM · EF-S 55-250mm)가 없으면 뒤에 덧붙인다
    defaultGear().forEach(function (d) {
      if (!state.list.some(function (g) { return g.id === d.id; })) state.list.push(d);
    });
    var act = S.safeJsonParse(root.localStorage.getItem(LS_ACTIVE), null, S.isPlainObject) || {};
    state.active.cameraId = act.cameraId || 'cam-5d4';
    state.active.lensId = act.lensId || 'lens-70200';
    if (!byIdRaw(state.active.cameraId) || byIdRaw(state.active.cameraId).kind !== 'camera') state.active.cameraId = 'cam-5d4';
    if (!byIdRaw(state.active.lensId) || byIdRaw(state.active.lensId).kind !== 'lens') state.active.lensId = 'lens-70200';
  }

  function save() {
    try { root.localStorage.setItem(LS_GEAR, JSON.stringify(state.list)); } catch (e) {}
    try { root.localStorage.setItem(LS_ACTIVE, JSON.stringify(state.active)); } catch (e) {}
  }

  function byIdRaw(id) {
    for (var i = 0; i < state.list.length; i++) if (state.list[i].id === id) return state.list[i];
    return null;
  }

  function cameras() { return state.list.filter(function (g) { return g.kind === 'camera'; }); }
  function lenses() { return state.list.filter(function (g) { return g.kind === 'lens'; }); }

  function activeCamera() { return byIdRaw(state.active.cameraId) || cameras()[0] || null; }
  function activeLens() { return byIdRaw(state.active.lensId) || lenses()[0] || null; }

  /* 센서 실크기(mm). 크롭 1.6 은 Canon APS-C(22.3×14.9), 그 외 크롭은 36/크롭 비율로 계산 */
  function sensorDims(cam) {
    if (!cam) return { w: 36, h: 24 };
    if (cam.sensor === 'fullframe' || cam.sensor === '35mm-film' || Number(cam.crop) === 1) return { w: 36, h: 24 };
    if (cam.sensor === 'apsc' || Math.abs(Number(cam.crop) - 1.6) < 0.05) return { w: 22.3, h: 14.9 };
    var c = Number(cam.crop) || 1;
    return { w: 36 / c, h: 24 / c };
  }

  /* 픽셀 피치(µm): 센서 면적 / 화소수 의 제곱근. NPF 룰에 사용 (예: 5D4 ≈ 5.33µm, 80D ≈ 3.71µm) */
  function pixelPitch(cam) {
    if (!cam || !cam.mp) return 0;
    var d = sensorDims(cam);
    return Math.sqrt(d.w * d.h / (Number(cam.mp) * 1e6)) * 1000;
  }

  /* 500룰 최장 셔터(초): 500 / (초점거리 × 크롭) */
  function rule500(cam, focal) {
    var c = (cam && Number(cam.crop)) || 1;
    var f = Number(focal) || 24;
    return 500 / (f * c);
  }

  /* NPF 룰 최장 셔터(초): (35×조리개 + 30×픽셀피치µm) / 초점거리 */
  function npf(cam, aperture, focal) {
    var p = pixelPitch(cam);
    var f = Number(focal) || 24;
    if (!p) return 0;
    return (35 * (Number(aperture) || 2.8) + 30 * p) / f;
  }

  /* 화각(도): 센서 가로 기준 2·atan(센서폭 / 2f) */
  function fovDeg(cam, focal) {
    var d = sensorDims(cam);
    return 2 * Math.atan(d.w / (2 * (Number(focal) || 24))) * 180 / Math.PI;
  }

  /* 렌즈에서 고를 수 있는 조리개 값 목록 */
  function apertureStops(lens) {
    var all = [1.4, 2, 2.8, 4, 5.6, 8, 11, 16, 22];
    var minF = (lens && Number(lens.minF)) || 1.4;
    return all.filter(function (v) { return v >= minF - 0.001; });
  }

  function newId(prefix) { return prefix + '-' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36); }

  function add(item) {
    if (!item || !item.model) return null;
    var g = normalize(item);
    g.id = newId(g.kind === 'lens' ? 'lens' : 'cam');
    state.list.push(g);
    save(); notify();
    return g;
  }

  function update(id, patch) {
    var g = byIdRaw(id);
    if (!g || !patch) return null;
    var merged = normalize(Object.assign({}, g, patch, { id: id, kind: g.kind }));
    for (var i = 0; i < state.list.length; i++) if (state.list[i].id === id) state.list[i] = merged;
    save(); notify();
    return merged;
  }

  function remove(id) {
    var before = state.list.length;
    state.list = state.list.filter(function (g) { return g.id !== id; });
    if (state.list.length === before) return false;
    if (!state.list.length) state.list = defaultGear();     // 최소 기본 세트는 남긴다
    if (state.active.cameraId === id) state.active.cameraId = (cameras()[0] || {}).id || '';
    if (state.active.lensId === id) state.active.lensId = (lenses()[0] || {}).id || '';
    save(); notify();
    return true;
  }

  function normalize(raw) {
    var kind = raw.kind === 'lens' ? 'lens' : 'camera';
    var brand = String(raw.brand || (kind === 'lens' ? 'Canon' : 'Canon')).trim().slice(0, 40);
    var model = String(raw.model || '').trim().slice(0, 80);
    var nickname = String(raw.nickname || '').trim().slice(0, 40);
    if (kind === 'lens') {
      var minF = S.clampNum(raw.minF, 0.7, 64, 2.8);
      var maxF = S.clampNum(raw.maxF, minF, 64, minF);
      return {
        id: raw.id || '', kind: 'lens', brand: brand, model: model, nickname: nickname,
        minF: minF, maxF: maxF,
        minFocal: Math.round(S.clampNum(raw.minFocal, 1, 2000, 70)),
        maxFocal: Math.round(S.clampNum(raw.maxFocal, 1, 2000, 200))
      };
    }
    var sensor = raw.sensor === 'apsc' || raw.sensor === '35mm-film' ? raw.sensor : 'fullframe';
    var film = sensor === '35mm-film';
    var crop = film || sensor === 'fullframe' ? 1.0 : S.clampNum(raw.crop, 1.0, 8.0, 1.6);
    return {
      id: raw.id || '', kind: 'camera', brand: brand, model: model, nickname: nickname,
      sensor: sensor, crop: crop,
      mp: film ? 0 : S.clampNum(raw.mp, 0, 400, sensor === 'apsc' ? 24.2 : 30.4),
      width: film ? 0 : Math.round(S.clampNum(raw.width, 0, 20000, 6000)),
      height: film ? 0 : Math.round(S.clampNum(raw.height, 0, 20000, 4000)),
      film: film
    };
  }

  function setActiveCamera(id) {
    var g = byIdRaw(id);
    if (!g || g.kind !== 'camera') return false;
    state.active.cameraId = id; save(); notify(); return true;
  }
  function setActiveLens(id) {
    var g = byIdRaw(id);
    if (!g || g.kind !== 'lens') return false;
    state.active.lensId = id; save(); notify(); return true;
  }

  function resetDefaults() {
    state.list = defaultGear();
    state.active = { cameraId: 'cam-5d4', lensId: 'lens-70200' };
    save(); notify();
  }

  function notify() {
    try { root.dispatchEvent(new CustomEvent('ps-gear-changed')); } catch (e) {}
    render();
  }

  /* ---------- UI ---------- */

  function sensorName(sensor) {
    if (sensor === 'apsc') return 'APS-C';
    if (sensor === '35mm-film') return '35mm 필름';
    return '풀프레임 35mm';
  }

  function specLine(g) {
    if (g.kind === 'lens') {
      var f = g.minF === g.maxF ? ('f/' + g.minF + ' 고정') : ('f/' + g.minF + '–' + g.maxF);
      var fl = g.minFocal === g.maxFocal ? (g.minFocal + 'mm') : (g.minFocal + '–' + g.maxFocal + 'mm');
      return (g.nickname ? g.nickname + ' · ' : '') + f + ' · ' + fl;
    }
    var bits = [sensorName(g.sensor), '크롭 ' + g.crop + '×'];
    if (g.film) bits.push('필름 카메라');
    else bits.push(g.mp + 'MP', g.width + '×' + g.height);
    var pp = pixelPitch(g);
    if (pp) bits.push('픽셀피치 ' + pp.toFixed(2) + 'µm');
    return bits.join(' · ');
  }

  function renderActiveChips() {
    var box = document.getElementById('gearActiveChips');
    if (!box) return;
    var cam = activeCamera(), lens = activeLens();
    var chips = [];
    if (cam) chips.push('<span class="gear-chip is-cam"><b>카메라</b> ' + esc(cam.brand + ' ' + cam.model) + ' <em>' + cam.crop + '×</em></span>');
    if (lens) chips.push('<span class="gear-chip is-lens"><b>렌즈</b> ' + esc(lens.model) + ' <em>f/' + lens.minF + '</em></span>');
    box.innerHTML = chips.join('');
    // 홈 허브의 장비 요약 줄도 함께 갱신
    var hub = document.getElementById('v12GearChips');
    if (hub) {
      var all = cameras().map(function (c) {
        var on = cam && c.id === cam.id;
        return '<span class="v12-gchip' + (on ? ' is-on' : '') + '">' + esc(c.model) + ' <em>' + c.crop + '×' + (c.film ? ' · 필름' : ' · ' + c.mp + 'MP') + '</em></span>';
      });
      lenses().forEach(function (l) {
        var lf = l.minFocal === l.maxFocal ? (l.minFocal + 'mm') : (l.minFocal + '–' + l.maxFocal + 'mm');
        all.push('<span class="v12-gchip is-lens">' + esc(l.nickname || l.model) + ' <em>f/' + l.minF + ' · ' + lf + '</em></span>');
      });
      hub.innerHTML = all.join('');
    }
  }

  function renderList() {
    var box = document.getElementById('gearList');
    if (!box) return;
    var cam = activeCamera(), lens = activeLens();
    var html = state.list.map(function (g) {
      var isActive = (g.kind === 'camera' && cam && g.id === cam.id) || (g.kind === 'lens' && lens && g.id === lens.id);
      return '<article class="gear-card' + (isActive ? ' is-active' : '') + '" data-gear-id="' + esc(g.id) + '">' +
        '<div class="gear-card-head"><span class="gear-kind">' + (g.kind === 'lens' ? '렌즈' : '카메라') + '</span>' +
        '<b class="gear-name">' + esc(g.brand + ' ' + g.model) + '</b>' +
        (isActive ? '<span class="gear-on-tag">사용 중</span>' : '') + '</div>' +
        '<p class="gear-spec mono">' + esc(specLine(g)) + '</p>' +
        '<div class="gear-actions">' +
        (isActive ? '' : '<button type="button" class="btn btn-sm btn-primary" data-ga="use">사용</button>') +
        '<button type="button" class="btn btn-sm" data-ga="edit">편집</button>' +
        '<button type="button" class="btn btn-sm btn-quiet" data-ga="del">삭제</button>' +
        '</div></article>';
    }).join('');
    box.innerHTML = html;
  }

  function fillForm(g) {
    var kind = document.getElementById('gearKind');
    if (!kind) return;
    kind.value = g ? g.kind : 'camera';
    document.getElementById('gearBrand').value = g ? g.brand : 'Canon';
    document.getElementById('gearModel').value = g ? g.model : '';
    document.getElementById('gearNick').value = g ? (g.nickname || '') : '';
    document.getElementById('gearSensor').value = g && g.sensor ? g.sensor : 'fullframe';
    document.getElementById('gearCrop').value = g ? g.crop : 1.0;
    document.getElementById('gearMp').value = g && g.mp ? g.mp : 30.4;
    document.getElementById('gearWidth').value = g && g.width ? g.width : 6720;
    document.getElementById('gearHeight').value = g && g.height ? g.height : 4480;
    document.getElementById('gearMinF').value = g && g.minF ? g.minF : 2.8;
    document.getElementById('gearMaxF').value = g && g.maxF ? g.maxF : 2.8;
    document.getElementById('gearMinFocal').value = g && g.minFocal ? g.minFocal : 70;
    document.getElementById('gearMaxFocal').value = g && g.maxFocal ? g.maxFocal : 200;
    state.editId = g ? g.id : null;
    syncFormKind();
  }

  function syncFormKind() {
    var kind = (document.getElementById('gearKind') || {}).value || 'camera';
    var camBox = document.getElementById('gearCamFields');
    var lensBox = document.getElementById('gearLensFields');
    if (camBox) camBox.hidden = kind !== 'camera';
    if (lensBox) lensBox.hidden = kind !== 'lens';
    var submit = document.getElementById('gearSubmit');
    if (submit) submit.textContent = state.editId ? '장비 저장' : '장비 추가';
    var cancel = document.getElementById('gearCancelEdit');
    if (cancel) cancel.hidden = !state.editId;
  }

  function submitForm() {
    var kind = document.getElementById('gearKind').value;
    var raw = {
      kind: kind,
      brand: document.getElementById('gearBrand').value,
      model: document.getElementById('gearModel').value,
      nickname: document.getElementById('gearNick').value
    };
    if (!raw.model.trim()) { toast('모델명을 입력해 주세요'); return; }
    if (kind === 'camera') {
      raw.sensor = document.getElementById('gearSensor').value;
      raw.crop = document.getElementById('gearCrop').value;
      raw.mp = document.getElementById('gearMp').value;
      raw.width = document.getElementById('gearWidth').value;
      raw.height = document.getElementById('gearHeight').value;
    } else {
      raw.minF = document.getElementById('gearMinF').value;
      raw.maxF = document.getElementById('gearMaxF').value;
      raw.minFocal = document.getElementById('gearMinFocal').value;
      raw.maxFocal = document.getElementById('gearMaxFocal').value;
    }
    if (state.editId) {
      update(state.editId, raw);
      toast('장비 프로필을 수정했어요');
    } else {
      add(raw);
      toast('장비 프로필을 추가했어요');
    }
    fillForm(null);
  }

  function toast(msg) {
    try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast(msg); } catch (e) {}
  }

  function bindUI() {
    var form = document.getElementById('gearForm');
    if (!form) return;
    form.addEventListener('submit', function (ev) { ev.preventDefault(); submitForm(); });
    var kind = document.getElementById('gearKind');
    if (kind) kind.addEventListener('change', syncFormKind);
    var cancel = document.getElementById('gearCancelEdit');
    if (cancel) cancel.addEventListener('click', function () { fillForm(null); });
    var reset = document.getElementById('gearReset');
    if (reset) reset.addEventListener('click', function () { resetDefaults(); fillForm(null); toast('기본 장비 4종으로 되돌렸어요'); });
    var list = document.getElementById('gearList');
    if (list) list.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-ga]') : null;
      var card = ev.target.closest ? ev.target.closest('[data-gear-id]') : null;
      if (!b || !card) return;
      var id = card.getAttribute('data-gear-id');
      var act = b.getAttribute('data-ga');
      var g = byIdRaw(id);
      if (!g) return;
      if (act === 'use') { if (g.kind === 'lens') setActiveLens(id); else setActiveCamera(id); toast(g.model + ' 사용으로 설정했어요'); }
      else if (act === 'edit') { fillForm(g); var m = document.getElementById('gearModel'); if (m) m.focus(); }
      else if (act === 'del') { remove(id); toast(g.model + ' 프로필을 삭제했어요'); fillForm(null); }
    });
  }

  function render() { renderActiveChips(); renderList(); }

  function init() {
    if (state.inited) return;
    state.inited = true;
    load();
    bindUI();
    render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  /* 다른 모듈이 읽는 공개 API */
  root.PSGear = {
    load: load,
    list: function () { return state.list.slice(); },
    cameras: cameras,
    lenses: lenses,
    byId: byIdRaw,
    activeCamera: activeCamera,
    activeLens: activeLens,
    setActiveCamera: setActiveCamera,
    setActiveLens: setActiveLens,
    add: add,
    update: update,
    remove: remove,
    resetDefaults: resetDefaults,
    sensorDims: sensorDims,
    pixelPitch: pixelPitch,
    rule500: rule500,
    npf: npf,
    fovDeg: fovDeg,
    apertureStops: apertureStops,
    render: render,
    state: state
  };
})(window);
