/* PhotoVisionSlot (v15) — ㉙ 선택적 클라우드 Vision API 슬롯 (기본 비활성 · 하드코딩 키 0)
 * - 사용자가 설정에서 직접 개인 API 키를 넣고 "사용"을 켰을 때만 외부 Vision API 를 호출한다.
 * - 기본값은 꺼짐(disabled) — 끄면 네트워크 요청이 전혀 없고 앱은 100% 오프라인으로 동작한다.
 * - 키는 소스에 하드코딩하지 않으며, 이 기기의 localStorage('ps:vision:v15')에만 저장한다(경고 문구 표시).
 * - 제공자: Google Cloud Vision API(라벨 탐지) / OpenAI 호환 비전(사용자 지정 엔드포인트).
 * - 외부 호출은 "연결 테스트" 버튼을 눌렀을 때만 일어난다. */
(function (root) {
  'use strict';

  var S = root.PSSafe || { escHtml: function (x) { return String(x).replace(/[<>&"]/g, ''); } };
  var LS_KEY = 'ps:vision:v15';
  var PROVIDERS = {
    google: { id: 'google', label: 'Google Cloud Vision API', url: 'https://vision.googleapis.com/v1/images:annotate' },
    openai: { id: 'openai', label: 'OpenAI 호환 (gpt-4o-mini 등)', url: 'https://api.openai.com/v1/chat/completions' }
  };

  var state = { inited: false, enabled: false, provider: 'google', key: '', model: 'gpt-4o-mini', lastTest: null };

  function $(id) { return document.getElementById(id); }
  function toast(msg) { try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast(msg); } catch (e) {} }

  function load() {
    try {
      var o = S.safeJsonParse(root.localStorage.getItem(LS_KEY) || '{}', {}, function (x) { return x && typeof x === 'object'; }) || {};
      state.enabled = !!o.enabled;
      state.provider = PROVIDERS[o.provider] ? o.provider : 'google';
      state.key = typeof o.key === 'string' ? o.key : '';
      state.model = typeof o.model === 'string' ? o.model : 'gpt-4o-mini';
    } catch (e) { state.enabled = false; }
    return state;
  }
  function persist() {
    try { root.localStorage.setItem(LS_KEY, JSON.stringify({ enabled: state.enabled, provider: state.provider, key: state.key, model: state.model })); } catch (e) {}
  }

  /* 이 함수가 true 일 때만 앱의 어떤 코드도 외부 Vision API 를 부를 수 있다 */
  function isEnabled() { return !!(state.enabled && state.provider && state.key); }

  function syncUI() {
    var en = $('vsEnabled'), k = $('vsKey'), pr = $('vsProvider'), md = $('vsModel'), st = $('vsStatus');
    if (en) en.checked = !!state.enabled;
    if (k) k.value = state.key;
    if (pr) pr.value = state.provider;
    if (md) md.value = state.model;
    if (st) st.textContent = isEnabled() ? ('사용 중 · ' + (PROVIDERS[state.provider] ? PROVIDERS[state.provider].label : state.provider)) : '꺼짐 (오프라인)';
  }

  function readUI() {
    var en = $('vsEnabled'), k = $('vsKey'), pr = $('vsProvider'), md = $('vsModel');
    state.enabled = !!(en && en.checked);
    state.key = k ? String(k.value || '').trim() : '';
    state.provider = pr && PROVIDERS[pr.value] ? pr.value : 'google';
    state.model = md ? String(md.value || '').trim() : state.model;
  }

  function save() {
    readUI();
    persist();
    syncUI();
    var log = $('vsLog');
    if (log) log.textContent = state.enabled ? (state.key ? '저장됨 — 사용 켜짐. "연결 테스트"를 눌러야만 외부 요청이 나갑니다.' : '사용이 켜져 있지만 API 키가 비어 있어 외부 요청은 나가지 않습니다.') : '저장됨 — 꺼짐 상태(외부 요청 0건).';
    toast('클라우드 Vision API 설정을 저장했어요');
    return { enabled: state.enabled, provider: state.provider, hasKey: !!state.key };
  }

  function clear() {
    state.enabled = false; state.key = ''; state.provider = 'google'; state.model = 'gpt-4o-mini';
    persist(); syncUI();
    var log = $('vsLog'); if (log) log.textContent = '키와 설정을 삭제했습니다 — 꺼짐(오프라인).';
    toast('클라우드 Vision API 키를 삭제했어요');
    return true;
  }

  /* 연결 테스트 — 사용자가 명시적으로 버튼을 눌렀고, 사용이 켜져 있고 키가 있을 때만 1회 요청 */
  async function testConnection() {
    readUI();
    if (!isEnabled()) { toast('먼저 "사용"을 켜고 API 키를 입력하세요 (기본은 꺼짐)'); return { ok: false, reason: 'disabled' }; }
    var P = PROVIDERS[state.provider];
    var log = $('vsLog');
    try {
      var res;
      if (state.provider === 'google') {
        // 아주 작은 1×1 흰색 PNG 로 라벨 탐지 호출 (과금 최소)
        var tiny = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z1OQAAAAASUVORK5CYII=';
        res = await root.fetch(P.url + '?key=' + encodeURIComponent(state.key), {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ requests: [{ image: { content: tiny }, features: [{ type: 'LABEL_DETECTION', maxResults: 1 }] }] })
        });
      } else {
        res = await root.fetch(P.url, {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + state.key },
          body: JSON.stringify({ model: state.model || 'gpt-4o-mini', max_tokens: 8, messages: [{ role: 'user', content: 'ping' }] })
        });
      }
      var ok = !!(res && res.ok);
      state.lastTest = { ok: ok, status: res ? res.status : 0, at: Date.now(), provider: state.provider };
      if (log) log.textContent = ok ? '연결 테스트 성공 (' + res.status + ')' : '연결 테스트 실패 (HTTP ' + (res ? res.status : '?') + ') — 키·권한·요금제를 확인하세요';
      toast(ok ? '클라우드 Vision API 연결 성공' : '연결 실패 — 키를 확인하세요');
      return state.lastTest;
    } catch (e) {
      state.lastTest = { ok: false, status: 0, error: String(e && e.message || e), at: Date.now(), provider: state.provider };
      if (log) log.textContent = '연결 테스트 실패: ' + (e && e.message ? e.message : e);
      toast('연결 테스트 실패');
      return state.lastTest;
    }
  }

  function init() {
    if (state.inited) return;
    state.inited = true;
    load();
    var pr = $('vsProvider');
    if (pr) {
      pr.innerHTML = Object.keys(PROVIDERS).map(function (k) { return '<option value="' + k + '">' + PROVIDERS[k].label + '</option>'; }).join('');
    }
    syncUI();
    var sv = $('vsSave'); if (sv) sv.addEventListener('click', save);
    var cl = $('vsClear'); if (cl) cl.addEventListener('click', clear);
    var tb = $('vsTest'); if (tb) tb.addEventListener('click', function () { testConnection(); });
    var en = $('vsEnabled'); if (en) en.addEventListener('change', function () { readUI(); syncUI(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  root.PSVisionSlot = {
    LS_KEY: LS_KEY, PROVIDERS: PROVIDERS, state: state,
    load: load, isEnabled: isEnabled, save: save, clear: clear, testConnection: testConnection, syncUI: syncUI
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.PSVisionSlot;
})(typeof window !== 'undefined' ? window : globalThis);
