/* PhotoScoreScale (v18) — 앱 전체 단일 점수 체계: -100 ~ 200점 (25점 간격 12단계)
 *
 * 배경: v1~v17 은 화면 곳곳에서 0~100 원시 점수와 -100~200 환산 점수가 섞여 표시됐다.
 * v18 부터는 내부 엔진의 0~100 원시 지표(scores.sharp 등)는 그대로 두고,
 * "사용자에게 보이고 저장·내보내기 되는 모든 점수" 는 이 모듈 한 곳을 통해서만 -100~200 으로 변환한다.
 *   · 변환식: 표시 점수 = round(원시 0~100 × 3 − 100)  → 0 = −100, 50 = 50, 100 = 200
 *   · 12단계 밴드(25점 간격) 이름·색은 @latioght 인스타 723장 기록(ps:insta:seed:v6 meta.bands)과 100% 동일.
 *   · 등급(grade) 컷: S ≥ 170(원시 90) · A ≥ 125(75) · B ≥ 50(50) · C ≥ −10(30) · D < −10
 *       → 엔진의 기존 0~100 등급 컷(90/75/50/30)과 정확히 같은 사진이 같은 등급을 받는다.
 *   · 정렬은 원시 점수와 순서가 100% 같으므로(단조 증가 변환) 기존 정렬 로직은 그대로 안전하다.
 */
(function (root) {
  'use strict';

  var MIN = -100, MAX = 200, STEP = 25;

  /* 12단계 밴드 — 인스타 시드 meta.bands 와 동일 (lo 이상 ~ hi 미만, 마지막 밴드는 hi 포함 200) */
  var BANDS = [
    { n: '촬영 실패', lo: -100, hi: -75, c: '#7a7a7a' },
    { n: '결함 명확', lo: -75, hi: -50, c: '#a0a0a0' },
    { n: '입문 스냅', lo: -50, hi: -25, c: '#8f9bb3' },
    { n: '아마추어 초급', lo: -25, hi: 0, c: '#6f8fd6' },
    { n: '아마추어 중위', lo: 0, hi: 25, c: '#4a90d9' },
    { n: '아마추어 상위', lo: 25, hi: 50, c: '#4db6ac' },
    { n: '잘 찍는다', lo: 50, hi: 75, c: '#8bc34a' },
    { n: '하이 아마추어 입문', lo: 75, hi: 100, c: '#e8d44d' },
    { n: '하이 아마추어 중위', lo: 100, hi: 125, c: '#f2b134' },
    { n: '하이 아마추어 상위', lo: 125, hi: 150, c: '#ee8c3b' },
    { n: '하이 아마추어 최상위', lo: 150, hi: 175, c: '#e06666' },
    { n: '전문가·프로 작가급', lo: 175, hi: 200, c: '#d62728' }
  ];

  var GRADE_CUTS = { S: 170, A: 125, B: 50, C: -10 };
  var GRADE_INFO = {
    S: { id: 'S', range: '170–200', title: '전문가·작가·공모전 대상급', desc: '기술·감성·구도가 모두 최상급 — 프로 작가·공모전 수상 후보' },
    A: { id: 'A', range: '125–169', title: '하이 아마추어 (140 기준)', desc: '포트폴리오·상업 납품 가능 — 프로가 다듬으면 바로 쓸 수준' },
    B: { id: 'B', range: '50–124', title: '잘 찍는다 (50 기준)', desc: 'SNS·일상 베스트, 감각 있음 — 조금만 다듬으면 훌륭해요' },
    C: { id: 'C', range: '−10–49', title: '보통 스냅', desc: '구도·노출·보정 개선 필요' },
    D: { id: 'D', range: '−100–−11', title: '결함 명확', desc: '초점 미스·심한 흔들림·복구 어려움 — 제외 권장' }
  };
  var GRADE_ORDER = ['S', 'A', 'B', 'C', 'D'];

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function num(v, d) { v = Number(v); return isFinite(v) ? v : (d == null ? 0 : d); }
  function r1(v) { return Math.round(num(v) * 10) / 10; }

  /* 원시 0~100 → 표시 -100~200 (정수) */
  function toDisplay(v0) {
    if (v0 == null || !isFinite(Number(v0))) return MIN;
    return Math.round(clamp(Number(v0), 0, 100) * 3 - 100);
  }
  /* 원시 0~100 → 표시 -100~200 (소수 1자리, 평균·추세용) */
  function toDisplay1(v0) {
    if (v0 == null || !isFinite(Number(v0))) return MIN;
    return r1(clamp(Number(v0), 0, 100) * 3 - 100);
  }
  /* 표시 -100~200 → 원시 0~100 */
  function fromDisplay(vs) { return clamp((num(vs, -100) + 100) / 3, 0, 100); }
  /* 이미 -100~200 인 값(인스타 시드 등)을 그대로 정규화 */
  function clampDisplay(vs) { return clamp(num(vs, MIN), MIN, MAX); }

  function bandIndex(vs) {
    vs = clampDisplay(vs);
    if (vs >= 200) return 11;
    var idx = Math.floor((vs + 100) / STEP);
    return clamp(idx, 0, 11);
  }
  function band(vs) { return BANDS[bandIndex(vs)]; }

  function gradeOf(vs) {
    vs = clampDisplay(vs);
    return vs >= GRADE_CUTS.S ? 'S' : vs >= GRADE_CUTS.A ? 'A' : vs >= GRADE_CUTS.B ? 'B' : vs >= GRADE_CUTS.C ? 'C' : 'D';
  }
  function gradeInfo(g) { return GRADE_INFO[g] || GRADE_INFO.D; }

  /* 원시 점수에서 바로 등급/밴드를 얻는 단축 함수 */
  function gradeOfRaw(v0) { return gradeOf(toDisplay(v0)); }
  function bandOfRaw(v0) { return band(toDisplay(v0)); }

  function fmt(v0) { return String(toDisplay(v0)); }
  function signed(vs) { var x = r1(vs); return (x > 0 ? '+' : '') + (Math.round(x * 10) / 10); }
  function fmtSignedRaw(v0) { return signed(toDisplay1(v0)); }
  function fmt1(v0) { return toDisplay1(v0).toFixed(1); }

  /* 12단계 밴드 목록 사본(외부에서 변형하지 못하게 복사본 반환) */
  function bands() { return BANDS.map(function (b) { return { n: b.n, lo: b.lo, hi: b.hi, c: b.c }; }); }

  root.PSScoreScale = {
    MIN: MIN, MAX: MAX, STEP: STEP,
    toDisplay: toDisplay, toDisplay1: toDisplay1, fromDisplay: fromDisplay, clampDisplay: clampDisplay,
    bandIndex: bandIndex, band: band, bands: bands,
    gradeOf: gradeOf, gradeOfRaw: gradeOfRaw, gradeInfo: gradeInfo, bandOfRaw: bandOfRaw,
    GRADE_CUTS: GRADE_CUTS, GRADE_INFO: GRADE_INFO, GRADE_ORDER: GRADE_ORDER,
    fmt: fmt, fmt1: fmt1, signed: signed, fmtSignedRaw: fmtSignedRaw,
    /* 표시 문자열: "-13점" / "120점" */
    labelRaw: function (v0) { return toDisplay(v0) + '점'; },
    label: function (vs) { return Math.round(num(vs, MIN)) + '점'; }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.PSScoreScale;
})(typeof window !== 'undefined' ? window : globalThis);
