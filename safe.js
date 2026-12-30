/* PhotoSafe v1 (v12) — 공통 보안 유틸
 * - escHtml: 동적 HTML에 값을 넣기 전에 반드시 거치는 XSS 방지 이스케이프
 * - sanitizeName: 파일·앨범 이름에서 경로 순회(..), 구분자(/ \), 제어문자를 제거
 * - safeJsonParse: localStorage 등 외부 문자열을 스키마 검증과 함께 안전하게 파싱
 * 브라우저(앱) 전용 모듈 — 외부 네트워크나 DOM 조작은 하지 않는다. */
(function (root) {
  'use strict';

  /* HTML 텍스트·속성 공용 이스케이프. 입력: 임의 값 / 출력: & < > " ' 를 엔티티로 바꾼 문자열 */
  function escHtml(value) {
    if (value == null) return '';
    return String(value).replace(/[&<>"']/g, function (ch) {
      if (ch === '&') return '&amp;';
      if (ch === '<') return '&lt;';
      if (ch === '>') return '&gt;';
      if (ch === '"') return '&quot;';
      return '&#39;';
    });
  }

  /* 파일명·앨범명 정제.
   * 입력: 원본 이름, (선택) 비었을 때 돌려줄 기본 이름
   * 처리: 제어문자 제거 → 경로 구분자/예약문자 '_' 치환 → '..' 제거 → 앞쪽 점 제거 → 120자 제한
   * 출력: 경로가 섞일 수 없는 안전한 이름 조각 (절대 경로·상위 폴더 이동 불가) */
  function sanitizeName(name, fallback) {
    var fb = fallback || 'photo-selector';
    var s = String(name == null ? '' : name);
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c < 0x20 || c === 0x7f) continue;                 // 제어문자 제거
      var ch = s.charAt(i);
      if (ch === '/' || ch === '\\' || ch === ':' || ch === '*' || ch === '?' ||
          ch === '"' || ch === '<' || ch === '>' || ch === '|') {
        out += '_';
      } else {
        out += ch;
      }
    }
    while (out.indexOf('..') !== -1) out = out.replace(/\.\./g, '.');   // 상위 경로 순회 차단
    out = out.trim().replace(/^\.+/, '');
    if (!out) return fb;
    if (out.length > 120) {
      var ext = '';
      var dot = out.lastIndexOf('.');
      if (dot > 0 && out.length - dot <= 10) ext = out.slice(dot);
      out = out.slice(0, Math.max(1, 120 - ext.length)) + ext;
    }
    return out || fb;
  }

  /* JSON 문자열 안전 파싱.
   * 입력: 문자열, 실패 시 기본값, (선택) 검증 함수(obj) → boolean
   * 출력: 검증을 통과한 객체 또는 기본값 (예외를 밖으로 던지지 않는다) */
  function safeJsonParse(text, fallback, validate) {
    if (typeof text !== 'string' || !text) return fallback;
    try {
      var obj = JSON.parse(text);
      if (obj == null) return fallback;
      if (typeof validate === 'function' && !validate(obj)) return fallback;
      return obj;
    } catch (e) {
      return fallback;
    }
  }

  /* 일반 객체 여부 (배열·null 제외) */
  function isPlainObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  /* 숫자 범위 보정. 입력: 값·최소·최대·기본값 / 출력: lo..hi로 자른 유한 숫자 */
  function clampNum(v, lo, hi, def) {
    var n = Number(v);
    if (!isFinite(n)) n = def;
    if (n < lo) n = lo;
    if (n > hi) n = hi;
    return n;
  }

  root.PSSafe = {
    escHtml: escHtml,
    sanitizeName: sanitizeName,
    safeJsonParse: safeJsonParse,
    isPlainObject: isPlainObject,
    clampNum: clampNum
  };
})(window);
