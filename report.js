/* PhotoReport v1 — 포토 셀렉터 v15 개선 리포트 엔진
 * @latioght 인스타 723장(ps:insta:seed:v6) + 내 사진(로컬 EXIF·엔진 v8 분석)을 합쳐
 *  1) 종합 실력 진단 (0~100 / -100~200 병기, 최근 추세, 상위 10% 기준)
 *  2) 강점 지표 TOP 2 · 약점 지표 TOP 3 (실데이터 빈도·평균)
 *  3) 장면별 성적표 (장르 평균 · 가장 많이 깎이는 항목 · 추천 카메라 세팅)
 *  4) 점수 향상 로드맵 ("이 3가지만 고치면 +XX점" — 실제 데이터 기반 예상 상승폭)
 *  5) 다음 출사 실전 미션 카드 (체크리스트 — localStorage ps:rm:<id>)
 *  6) 월간/주간 성장 코멘트 (구간별 상승·하락 지표 자동 요약)
 *  7) Markdown / TXT 내보내기
 */
(function (root) {
  'use strict';
  var LS = 'ps:';
  var st = { inited: false, built: null, dom: {} };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function r1(v) { return Math.round((Number(v) || 0) * 10) / 10; }
  function f1(v) { return r1(v).toFixed(1); }
  function fSigned(v) { var x = r1(v); return (x > 0 ? '+' : '') + x.toFixed(1); }
  function pctTxt(v) { return (Math.round(v * 1000) / 10).toFixed(1) + '%'; }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function isoDayOfMs(ms) {
    var d = new Date(ms || Date.now());
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  /* v18: 보고서도 -100~200 단일 체계만 표시한다. toScaled 는 원시 0~100 지표 → 표시 점수 변환의 유일한 입구. */
  function SS() { return (typeof root !== 'undefined' && root.PSScoreScale) ? root.PSScoreScale : null; }
  function toScaled(v0) { var sc = SS(); return sc ? sc.toDisplay1(v0) : r1(clampN(v0, 0, 100) * 3 - 100); }
  function to100(vs) { return r1((vs + 100) / 3); }        // -100~200 → 0~100 (내부 계산 전용)
  function clampN(v, lo, hi) { v = Number(v) || 0; return v < lo ? lo : (v > hi ? hi : v); }
  function SD0(v0) { var sc = SS(); return sc ? sc.toDisplay(v0) : Math.round(clampN(v0, 0, 100) * 3 - 100); }
  function lsGet(key, fb) { try { var raw = localStorage.getItem(LS + key); return raw == null ? fb : JSON.parse(raw); } catch (e) { return fb; } }
  function lsSet(key, v) { try { localStorage.setItem(LS + key, JSON.stringify(v)); return true; } catch (e) { return false; } }

  /* ---------------- issue dictionary ---------------- */
  var ISSUES = [
    { id: 'focus', ko: '초점 확인', maxGain: 8,
      action: '1:1 확대로 눈·주 피사체 초점을 확인하고 2컷 이상 찍기 · 셔터 1/초점거리 이상',
      why: '초점이 흔들린 컷은 다른 지표가 좋아도 점수가 크게 깎입니다',
      mission: '1:1 확대(루페)로 초점을 확인한 뒤 같은 구도 2컷 이상 찍기' },
    { id: 'tilt', ko: '수평선 정렬', maxGain: 10,
      action: '촬영 시 수평계·가이드 ON · 후보정에서 0.5° 이내로 회전 보정',
      why: '수평·수직이 기울면 구도 점수가 먼저 깎입니다',
      mission: '수평계(가이드)를 켜고 3분할 그리드에 수평선을 맞춰 5컷 찍기' },
    { id: 'highlight', ko: '하이라이트 보호', maxGain: 8,
      action: '노출 −0.7EV · 하이라이트 경고(지브라) 확인 · RAW/브래킷 촬영',
      why: '하늘·불꽃·달·꽃잎의 밝은 면이 날아가면 롤오프가 무너집니다',
      mission: '하이라이트 경고를 켜고 −0.7EV 브래킷 3컷(정상·−0.7·−1.3) 찍기' },
    { id: 'shadow', ko: '암부 노출(+0.5EV)', maxGain: 7,
      action: '노출 +0.3~0.7EV 또는 그림자 +25~40 · 역광이면 피사체 기준 측광',
      why: '어두운 영역이 뭉개지면 계조·디테일 점수가 떨어집니다',
      mission: '역광·어두운 실내에서 노출 +0.5EV와 그림자 +30으로 암부 살려 찍기' },
    { id: 'separation', ko: '피사체 분리·배경 정리', maxGain: 7,
      action: '조리개를 한 스톱 열거나 피사체에 더 가까이 · 배경의 선·간판 단순화',
      why: '배경이 피사체와 비슷하게 선명하면 시선이 흩어집니다',
      mission: '조리개를 한 스톱 열고 배경이 단순한 각도를 찾아서 3컷 찍기' },
    { id: 'subject', ko: '주제·피사체 강조', maxGain: 6,
      action: '주 피사체를 밝고 선명하게 · 도로·난간·빛줄기 같은 유도선을 함께 담기',
      why: '시선이 먼저 닿는 주 피사체가 있어야 사진이 읽힙니다',
      mission: '주 피사체를 3분할 교점에 두고 유도선(도로·난간·빛줄기)과 함께 찍기' },
    { id: 'space', ko: '피사체 여백 확보', maxGain: 6,
      action: '반 발짝 뒤로 물러나거나 크롭으로 숨 쉴 여백 확보 · 머리·발끝 잘림 방지',
      why: '피사체가 가장자리에 걸리면 답답하고 시선이 밖으로 나갑니다',
      mission: '피사체 가장자리 여백을 의식하며 반 발짝 뒤로 물러나 5컷 찍기' },
    { id: 'color', ko: '색감·과채도 다듬기', maxGain: 6,
      action: '채도 −10~15 · 생동감(vibrance)으로 조절 · 팔레트를 2~3색으로 정리',
      why: '과채도·혼합 배색은 인위적인 느낌을 주고 색 점수를 깎습니다',
      mission: '한 장소에서 주색 1개(60%)·보조 1개(30%) 배색을 의식해 3컷 찍기' },
    { id: 'contrast', ko: '명암 대비 보강', maxGain: 6,
      action: '대비 +10~15 · 하이라이트 −10 / 그림자 +10 · 자연스러운 롤오프 유지',
      why: '계조가 밋밋하거나 반대로 과하게 밀면 지각 대비가 떨어집니다',
      mission: '빛과 그림자가 함께 있는 시간대(골든아워)에 명암 대비 강한 컷 3장 찍기' },
    { id: 'noise', ko: '노이즈 정리', maxGain: 4,
      action: 'ISO를 한 스톱 낮추고 노출 확보 · 노이즈 리덕션 휘도 20·색상 10',
      why: '고감도 노이즈는 디테일과 색을 뭉개요',
      mission: '야간에 ISO를 1스톱 낮추고 삼각대·긴 셔터로 노이즈 없는 3컷 찍기' },
    { id: 'wb', ko: '시간대 색온도 맞추기', maxGain: 5,
      action: '골든아워는 +200~400K 따뜻하게 · 블루아워는 −200~400K 차갑게 · 한낮은 중립',
      why: '시간대 빛과 화이트밸런스가 어긋나면 색 감성이 살지 않습니다',
      mission: '같은 풍경을 골든아워와 블루아워에 각각 찍어 색온도 차이 비교하기' },
    { id: 'comp', ko: '구도 의식(삼분할·황금비)', maxGain: 5,
      action: '주 피사체를 3분할 교점·황금비 지점에 배치하고 수평선은 1/3에',
      why: '구도 축이 없으면 시선이 머물 곳이 흐려집니다',
      mission: '3분할 그리드를 켜고 교점 4곳에 피사체를 바꿔 가며 4컷 찍기' }
  ];
  var ISSUE_BY_ID = {};
  ISSUES.forEach(function (it) { ISSUE_BY_ID[it.id] = it; });

  var GENRE_ORDER = ['portrait', 'landscape', 'night', 'astro', 'arch', 'food', 'macro', 'street'];
  var GENRE_NAMES = { portrait: '인물', landscape: '풍경', night: '야경', astro: '천체', arch: '건축·실내', food: '음식', macro: '접사·정물', street: '거리·스냅' };
  var GENRE_KEYS = [
    ['astro', ['별', '은하', '천체', '달 ', '달근접', '궤적', 'star', '은하수']],
    ['night', ['야경', '밤', '불꽃', '조명', '네온', '광안리', '동궁', '월지', '야간']],
    ['portrait', ['고양이', '인물', '사람', '친구', '가족', '셀카', '모델', '고양']],
    ['arch', ['경복궁', '건물', '궁', '성당', '교회', '다리', '터널', '계단', '창문', '한옥']],
    ['food', ['음식', '커피', '빵', '디저트', '라면', '케이크', '카페']],
    ['macro', ['꽃', '잎', '매크로', '비묻', '벌', '나비', '이슬']],
    ['landscape', ['바다', '해변', '해수욕장', '산', '하늘', '노을', '구름', '풍경', '호수', '강', '들판', '바위', '설악', '환선굴', '해양', '공원']]
  ];
  var GENRE_SETTINGS = {
    portrait: '셔터 1/250s 이상 · 조리개 f/1.8~2.8 · ISO 100~400 · 노출보정 +0.3EV(얼굴 밝게)',
    landscape: '셔터 1/125s · 조리개 f/8~f/11 · ISO 100 · 노출보정 −0.3~−0.7EV(하이라이트 보호)',
    night: '셔터 1/30~4s(삼각대) · 조리개 f/4~f/8 · ISO 400~1600 · 노출보정 −0.7EV',
    astro: '셔터 10~25s(500/환산초점거리 룰) · 조리개 f/2.8 · ISO 1600~3200 · 노출보정 0EV',
    arch: '셔터 1/60s · 조리개 f/8 · ISO 100~800 · 노출보정 −0.3EV · 수평계 ON',
    food: '셔터 1/125s · 조리개 f/2.8~4 · ISO 200~400 · 노출보정 +0.3EV(창가 자연광)',
    macro: '셔터 1/125s 이상 · 조리개 f/4~5.6 · ISO 100~400 · 노출보정 +0.3EV · MF 확대 확인',
    street: '셔터 1/250s · 조리개 f/5.6~8 · ISO 100~800 · 노출보정 0EV(스냅은 순간 우선)'
  };

  function inferGenre(text) {
    var t = ' ' + String(text || '') + ' ';
    for (var i = 0; i < GENRE_KEYS.length; i++) {
      var keys = GENRE_KEYS[i][1];
      for (var j = 0; j < keys.length; j++) if (t.indexOf(keys[j]) >= 0) return GENRE_KEYS[i][0];
    }
    return 'street';
  }

  function parseTp(tp) {
    var out = {};
    String(tp || '').split('·').forEach(function (tok) {
      tok = tok.trim();
      if (!tok) return;
      if (tok.indexOf('완성도') >= 0) return;
      if (tok.indexOf('초점') >= 0) out.focus = 1;
      else if (tok.indexOf('피사체 분리') >= 0 || tok.indexOf('배경 정리') >= 0) out.separation = 1;
      else if (tok.indexOf('명암 대비') >= 0) out.contrast = 1;
      else if (tok.indexOf('수평') >= 0) out.tilt = 1;
      else if (tok.indexOf('색감') >= 0) out.color = 1;
      else if (tok.indexOf('주제') >= 0 || tok.indexOf('피사체 강조') >= 0) out.subject = 1;
      else if (tok.indexOf('하이라이트') >= 0) out.highlight = 1;
      else if (tok.indexOf('어두운 영역') >= 0) out.shadow = 1;
      else if (tok.indexOf('노이즈') >= 0) out.noise = 1;
      else if (tok.indexOf('구도') >= 0) out.comp = 1;
    });
    return out;
  }

  var KEY2ISSUE = {
    humangaze: 'subject', humanspace: 'space', chroma: 'color', time: 'wb', percep: 'contrast',
    hi: 'highlight', lo: 'shadow', noise: 'noise', sep: 'separation',
    focus: 'focus', edge: 'focus', micro: 'focus', shake: 'focus',
    tilt: 'tilt', hough: 'tilt', over: 'color', sat: 'color', rule: 'color', harmony: 'color', skin: 'color',
    mean: 'shadow', backlight: 'shadow', k: 'wb', tint: 'wb', zone: 'wb', cast: 'wb',
    salience: 'comp', structure: 'comp', balance: 'comp', hygiene: 'comp'
  };

  function localIssues(r) {
    var out = {};
    if (r.tiltDeg >= 1.0) out.tilt = 1;
    (r.low || []).forEach(function (it) {
      var id = KEY2ISSUE[it.k];
      if (id) out[id] = 1;
    });
    if (r.human) {
      var h = r.human;
      if (h.edgeClip >= 0.14 || h.space < 45) out.space = 1;
      if (h.hdr >= 0.45) out.color = 1;
      if (h.wbHarmony < 55 && h.timeBand && h.timeBand !== 'unknown') out.wb = 1;
      if (h.gaze < 50) out.subject = 1;
      if (h.percep < 52) out.contrast = 1;
    }
    return out;
  }

  /* ---------------- data collect ---------------- */
  function collect() {
    var seed = null;
    try { seed = (root.PSInstaAnalysis && root.PSInstaAnalysis.seed) ? root.PSInstaAnalysis.seed() : null; } catch (e1) { seed = null; }
    if (!seed && root.PSInstaSeed) seed = root.PSInstaSeed;
    var local = [];
    try { local = (root.PSApp && root.PSApp.getReportRecords) ? root.PSApp.getReportRecords() : []; } catch (e2) { local = []; }
    return { seed: seed, local: local || [] };
  }

  /* ---------------- build report model ---------------- */
  function buildModel() {
    var C = collect();
    var seed = C.seed, local = C.local;
    var seedPhotos = (seed && seed.photos) ? seed.photos : [];
    var photos = [];   // normalized: { src:'insta'|'local', sc(-100~200), sc0(0~100), d, genre, issues, ... }
    var issueCount = {}, issueByGenre = {}, genreStats = {};
    GENRE_ORDER.forEach(function (g) { issueByGenre[g] = {}; genreStats[g] = { n: 0, sum0: 0, sumS: 0, issues: {} }; });

    seedPhotos.forEach(function (p) {
      var issues = parseTp(p.tp);
      var text = (p.cap || '') + ' ' + (p.tp || '');
      var genre = inferGenre(text);
      var sc0 = to100(p.sc);
      photos.push({ src: 'insta', sc: p.sc, sc0: sc0, d: p.d || '', genre: genre, issues: issues, w: p.w, h: p.h });
      genreStats[genre].n++; genreStats[genre].sum0 += sc0; genreStats[genre].sumS += p.sc;
      Object.keys(issues).forEach(function (k) {
        issueCount[k] = (issueCount[k] || 0) + 1;
        issueByGenre[genre][k] = (issueByGenre[genre][k] || 0) + 1;
        genreStats[genre].issues[k] = (genreStats[genre].issues[k] || 0) + 1;
      });
    });
    local.forEach(function (r) {
      var issues = localIssues(r);
      var sc = toScaled(r.total);
      var genre = GENRE_NAMES[r.genre] ? r.genre : 'street';
      photos.push({ src: 'local', sc: sc, sc0: r1(r.total), d: r.taken || '', genre: genre, issues: issues, rec: r });
      genreStats[genre].n++; genreStats[genre].sum0 += r1(r.total); genreStats[genre].sumS += sc;
      Object.keys(issues).forEach(function (k) {
        issueCount[k] = (issueCount[k] || 0) + 1;
        issueByGenre[genre][k] = (issueByGenre[genre][k] || 0) + 1;
        genreStats[genre].issues[k] = (genreStats[genre].issues[k] || 0) + 1;
      });
    });

    var totalN = photos.length;
    var instaN = seedPhotos.length, localN = local.length;
    var sumS = 0, sum0 = 0;
    photos.forEach(function (p) { sumS += p.sc; sum0 += p.sc0; });
    var avgS = totalN ? sumS / totalN : 0, avg0 = totalN ? sum0 / totalN : 0;

    /* percentile 90 (상위 10% 기준) */
    var sorted = photos.map(function (p) { return p.sc; }).sort(function (a, b) { return a - b; });
    var p90 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.90))] : 0;
    var maxSc = sorted.length ? sorted[sorted.length - 1] : 0;
    var minSc = sorted.length ? sorted[0] : 0;

    /* seed hint boost — improvements/strengths 텍스트의 첫 절을 이슈로 매핑 */
    var hintShare = {};
    if (seed && Array.isArray(seed.improvements)) {
      var boost = [0.10, 0.07, 0.05, 0.03, 0.02];
      seed.improvements.forEach(function (imp, idx) {
        var t = String(imp || '');
        var id = null;
        if (t.indexOf('수평') >= 0 || t.indexOf('구도') >= 0) id = 'tilt';
        else if (t.indexOf('하이라이트') >= 0 || t.indexOf('노출') >= 0) id = 'highlight';
        else if (t.indexOf('배경') >= 0) id = 'separation';
        else if (t.indexOf('초점') >= 0) id = 'focus';
        else if (t.indexOf('반복') >= 0 || t.indexOf('셀렉') >= 0) id = 'subject';
        if (id) hintShare[id] = (hintShare[id] || 0) + (boost[idx] || 0.02);
      });
    }

    /* roadmap */
    var roadmap = ISSUES.map(function (it) {
      var cnt = issueCount[it.id] || 0;
      var share = totalN ? cnt / totalN : 0;
      var eff = Math.min(1, share + (hintShare[it.id] || 0));
      var gain0 = Math.max(2, Math.round(it.maxGain * (0.30 + 0.70 * Math.min(1, eff / 0.40))));
      var gain = gain0 * 3;   // v18: -100~200 표시 점수 기준 상승폭
      return { id: it.id, ko: it.ko, cnt: cnt, share: share, eff: eff, gain: gain, lo: Math.max(6, gain - 6), hi: gain + 6, action: it.action, why: it.why, mission: it.mission, maxGain: it.maxGain * 3 };
    }).filter(function (r) { return r.cnt > 0 || r.eff > 0.02; })
      .sort(function (a, b) { return (b.gain - a.gain) || (b.cnt - a.cnt); });
    var top3 = roadmap.slice(0, 3);
    var totalGain = top3.reduce(function (a, r) { return a + r.gain; }, 0);

    /* genre scorecard */
    var genreRows = GENRE_ORDER.map(function (g) {
      var stt = genreStats[g];
      if (!stt.n) return null;
      var topIssue = null, topN = 0;
      Object.keys(stt.issues).forEach(function (k) { if (stt.issues[k] > topN) { topN = stt.issues[k]; topIssue = k; } });
      var it = topIssue && ISSUE_BY_ID[topIssue] ? ISSUE_BY_ID[topIssue] : null;
      var setting = GENRE_SETTINGS[g] || '';
      var tweak = '';
      if (topIssue === 'highlight') tweak = ' · 하이라이트 −0.7EV';
      else if (topIssue === 'shadow') tweak = ' · 노출 +0.3~0.7EV';
      else if (topIssue === 'focus') tweak = ' · 셔터 2배 빠르게';
      else if (topIssue === 'separation') tweak = ' · 조리개 −1스톱';
      else if (topIssue === 'tilt') tweak = ' · 수평계 ON';
      else if (topIssue === 'noise') tweak = ' · ISO −1스톱';
      return {
        id: g, name: GENRE_NAMES[g], n: stt.n, avg0: r1(stt.sum0 / stt.n), avgS: r1(stt.sumS / stt.n),
        max: Math.round(100 * stt.sum0 / stt.n / 100 * 10) / 10,
        topIssue: it ? it.ko : '—', topIssueId: topIssue, topIssueN: topN, topIssuePct: topN / stt.n,
        setting: setting + tweak
      };
    }).filter(Boolean).sort(function (a, b) { return b.avg0 - a.avg0; });

    /* metric averages (local photos) */
    var metricAvg = null;
    if (localN >= 1) {
      var keys = ['sharp', 'exposure', 'composition', 'color', 'wb', 'mood'];
      var labels = { sharp: '초점·선명도', exposure: '노출·다이내믹', composition: '구도·밸런스', color: '색감·조화', wb: '색온도·WB', mood: '감성·무드' };
      metricAvg = keys.map(function (k) {
        var s = 0; local.forEach(function (r) { s += r[k] || 0; });
        return { key: k, label: labels[k], avg: toScaled(s / localN) };
      }).sort(function (a, b) { return b.avg - a.avg; });
    }

    /* strengths & weaknesses */
    var issueList = ISSUES.map(function (it) {
      var cnt = issueCount[it.id] || 0;
      return { id: it.id, ko: it.ko, cnt: cnt, share: totalN ? cnt / totalN : 0, maxGain: it.maxGain };
    }).filter(function (x) { return x.cnt > 0; }).sort(function (a, b) { return b.cnt - a.cnt; });
    var seedStrengths = (seed && Array.isArray(seed.strengths)) ? seed.strengths.map(function (s) { return String(s).split(' — ')[0]; }) : [];
    var seedImps = (seed && Array.isArray(seed.improvements)) ? seed.improvements.map(function (s) { return String(s).split(' — ')[0]; }) : [];

    /* period series (month / week) — 인스타 + 로컬 병합 */
    function monthKey(d) { return String(d || '').slice(0, 7); }
    function weekKey(d) {
      var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || ''));
      if (!m) return '';
      var dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
      var day = dt.getUTCDay() || 7;
      dt.setUTCDate(dt.getUTCDate() + 4 - day);
      var y0 = dt.getUTCFullYear();
      var yStart = new Date(Date.UTC(y0, 0, 1));
      var wk = Math.ceil((((dt - yStart) / 86400000) + 1) / 7);
      return y0 + '-W' + pad2(wk);
    }
    function seriesBy(keyFn) {
      var map = {};
      photos.forEach(function (p) {
        var k = keyFn(p.d);
        if (!k) return;
        if (!map[k]) map[k] = { k: k, n: 0, sum: 0 };
        map[k].n++; map[k].sum += p.sc;
      });
      return Object.keys(map).sort().map(function (k) { return { k: k, n: map[k].n, avg: map[k].sum / map[k].n }; });
    }
    function periodCompare(list) {
      var withN = list.filter(function (x) { return x.n > 0; });
      if (withN.length < 2) return null;
      var recent = withN.slice(-2), prev = withN.slice(-4, -2);
      if (!prev.length) prev = withN.slice(0, 1);
      function wavg(arr) { var s = 0, n = 0; arr.forEach(function (x) { s += x.avg * x.n; n += x.n; }); return n ? s / n : 0; }
      var ra = wavg(recent), pa = wavg(prev);
      var delta = ra - pa;
      return {
        recentAvg: r1(ra), prevAvg: r1(pa), delta: r1(delta),
        recentKeys: recent.map(function (x) { return x.k; }), prevKeys: prev.map(function (x) { return x.k; }),
        recentN: recent.reduce(function (a, x) { return a + x.n; }, 0), prevN: prev.reduce(function (a, x) { return a + x.n; }, 0),
        dir: delta >= 4 ? '상승' : (delta <= -4 ? '하락' : '정체')
      };
    }
    var monthSeries = seriesBy(monthKey), weekSeries = seriesBy(weekKey);
    var monthCmp = periodCompare(monthSeries), weekCmp = periodCompare(weekSeries);
    var overallTrend = monthCmp || weekCmp || { dir: '정체', delta: 0, recentAvg: r1(avgS), prevAvg: r1(avgS), recentKeys: [], prevKeys: [], recentN: 0, prevN: 0 };

    /* 최근 120장 vs 이전 120장 이슈 증감 (인스타) */
    var issueShift = null;
    var dated = seedPhotos.filter(function (p) { return p.d; }).slice().sort(function (a, b) { return String(a.d) < String(b.d) ? -1 : 1; });
    if (dated.length >= 80) {
      var N = Math.min(120, Math.floor(dated.length / 2));
      var recentSet = dated.slice(-N), prevSet = dated.slice(-2 * N, -N);
      var rIssues = {}, pIssues = {};
      recentSet.forEach(function (p) { Object.keys(parseTp(p.tp)).forEach(function (k) { rIssues[k] = (rIssues[k] || 0) + 1; }); });
      prevSet.forEach(function (p) { Object.keys(parseTp(p.tp)).forEach(function (k) { pIssues[k] = (pIssues[k] || 0) + 1; }); });
      var downs = [], ups = [];
      ISSUES.forEach(function (it) {
        var a = (pIssues[it.id] || 0) / N, b = (rIssues[it.id] || 0) / N;
        var d = (b - a) * 100;
        if (d <= -3) downs.push({ ko: it.ko, d: r1(d) });
        else if (d >= 3) ups.push({ ko: it.ko, d: r1(d) });
      });
      downs.sort(function (a, b) { return a.d - b.d; });
      ups.sort(function (a, b) { return b.d - a.d; });
      var yrFrom = recentSet[0].d.slice(0, 7), yrTo = recentSet[recentSet.length - 1].d.slice(0, 7);
      issueShift = { N: N, downs: downs.slice(0, 3), ups: ups.slice(0, 3), from: yrFrom, to: yrTo, recentMean: r1(recentSet.reduce(function (a, p) { return a + p.sc; }, 0) / N), prevMean: r1(prevSet.reduce(function (a, p) { return a + p.sc; }, 0) / N) };
    }

    /* metric trend from local photos (first half vs second half by taken time) */
    var metricShift = null;
    if (localN >= 4) {
      var sortedLocal = local.slice().sort(function (a, b) { return (a.takenMs || 0) - (b.takenMs || 0); });
      var half = Math.floor(localN / 2);
      var a1 = sortedLocal.slice(0, half), a2 = sortedLocal.slice(half);
      var keys2 = ['sharp', 'exposure', 'composition', 'color', 'wb', 'mood'];
      var labels2 = { sharp: '초점', exposure: '노출', composition: '구도', color: '색감', wb: '색온도', mood: '감성' };
      metricShift = keys2.map(function (k) {
        var m1 = 0, m2 = 0;
        a1.forEach(function (r) { m1 += r[k] || 0; }); a2.forEach(function (r) { m2 += r[k] || 0; });
        return { key: k, label: labels2[k], d: r1((m2 / a2.length - m1 / a1.length) * 3) };
      }).sort(function (a, b) { return b.d - a.d; });
    }

    /* yearly summary from seed */
    var yearly = (seed && Array.isArray(seed.yearly)) ? seed.yearly.map(function (y) { return { y: y.y, n: y.n, mean: y.mean }; }) : [];

    var model = {
      generatedAt: Date.now(),
      counts: { insta: instaN, local: localN, total: totalN },
      avg: { s: r1(avgS), v0: r1(avg0) },
      instaAvg: instaN && seed && seed.overall ? { s: r1(seed.overall.mean), v0: to100(seed.overall.mean), max: seed.overall.mx } : null,
      localAvg: localN ? { s: r1(local.reduce(function (a, p) { return a + toScaled(p.total); }, 0) / localN), v0: r1(local.reduce(function (a, p) { return a + p.total; }, 0) / localN) } : null,
      p90: r1(p90), p90_0: to100(p90), maxS: r1(maxSc), minS: r1(minSc),
      overallTrend: overallTrend, monthCmp: monthCmp, weekCmp: weekCmp,
      monthSeries: monthSeries, weekSeries: weekSeries,
      issueList: issueList, issueCount: issueCount,
      roadmap: roadmap, top3: top3, totalGain: totalGain,
      genreRows: genreRows, metricAvg: metricAvg,
      seedStrengths: seedStrengths, seedImps: seedImps,
      issueShift: issueShift, metricShift: metricShift, yearly: yearly,
      seedSource: (root.PSInstaAnalysis && root.PSInstaAnalysis.source) ? root.PSInstaAnalysis.source() : 'seed',
      photos: photos
    };
    try { model.v17 = buildV17(local, seed, model); } catch (e17) { model.v17 = null; }
    st.built = model;
    return model;
  }

  /* ================================================================== */
  /* v17: 종합 성장 보고서 확장 — 잠재력·상위 % 추정 · 화각·구도·색감 다양성 · 학습 로드맵 */
  /* ================================================================== */

  function entropyNorm(counts) {
    var tot = 0, i; for (i = 0; i < counts.length; i++) tot += counts[i];
    if (tot <= 0) return 0;
    var H = 0; for (i = 0; i < counts.length; i++) if (counts[i] > 0) { var p = counts[i] / tot; H -= p * Math.log(p); }
    return counts.length > 1 ? H / Math.log(counts.length) : 0;
  }
  function pct1(v) { return (Math.round(v * 1000) / 10).toFixed(1) + '%'; }

  /* v17: EXIF 촬영 시각 → 시간대 구간(낮/골든아워/블루아워/야간)
   * 엔진이 분석 시점에 EXIF 없이 장면으로 추정하지 못한 사진을 보완한다(있으면 실제 촬영 시각을 우선). */
  function timeBandFromDateTime(s) {
    var m = /^(\d{4})[:\-](\d{2})[:\-](\d{2})[ T](\d{2})/.exec(String(s || ''));
    if (!m) return '';
    var h = Number(m[4]) + Number(m[5] || 0) / 60;
    if (h < 5 || h >= 21) return 'night';
    if (h < 7) return 'blue';
    if (h < 16.5) return 'day';
    if (h < 19) return 'golden';
    return 'blue';
  }

  var FOCAL_BUCKETS = [
    { ko: '초광각 <24mm', lo: 0, hi: 24, gear: '광각 단렌즈(14–20mm) 또는 스마트폰 초광각' },
    { ko: '광각 24–34mm', lo: 24, hi: 35, gear: '24–35mm(5D4 풀프레임 기준) · 없으면 50mm로 두세 걸음 앞으로' },
    { ko: '표준 35–69mm', lo: 35, hi: 70, gear: 'EF 50mm f/1.8 STM · 80D에서는 환산 80mm' },
    { ko: '준망원 70–134mm', lo: 70, hi: 135, gear: 'EF 70-200mm f/2.8L(형아백통) 70–100mm 구간' },
    { ko: '망원 135–299mm', lo: 135, hi: 300, gear: '형아백통 135–200mm · 80D + EF-S 55–250mm' },
    { ko: '초망원 300mm+', lo: 300, hi: 99999, gear: '80D + EF-S 55–250mm 망원 끝(환산 400mm)' }
  ];

  /* 추정 상위 % 구간 — 공식 통계가 아니라 가정 분포 기반 휴리스틱임을 화면에 함께 명시한다 */
  var PCT_BANDS = [
    { min: 170, hi: '상위 1~2%', tier: '프로 최상위' },
    { min: 150, hi: '상위 2~5%', tier: '프로' },
    { min: 130, hi: '상위 5~10%', tier: '프로 진입' },
    { min: 110, hi: '상위 10~18%', tier: '하이 아마추어 상위' },
    { min: 90, hi: '상위 18~30%', tier: '하이 아마추어' },
    { min: 70, hi: '상위 30~45%', tier: '아마추어 상위' },
    { min: 50, hi: '상위 45~60%', tier: '아마추어 중위' },
    { min: 30, hi: '상위 60~75%', tier: '동호인 초급' },
    { min: 10, hi: '상위 75~88%', tier: '동호인 입문' },
    { min: -10, hi: '상위 88~95%', tier: '스마트폰 평균' },
    { min: -999, hi: '하위 5~12%', tier: '입문' }
  ];
  function pctBand(scoreS) {
    for (var i = 0; i < PCT_BANDS.length; i++) if (scoreS >= PCT_BANDS[i].min) return PCT_BANDS[i];
    return PCT_BANDS[PCT_BANDS.length - 1];
  }

  /* 맞춤 학습 자료 — 존재하는 책·사진집·작가·이론·실습만 (가짜 URL 없음) */
  var LEARNING = {
    comp: {
      title: '구도·시선 유도',
      books: ['마이클 프리먼 《포토그래퍼의 눈》 — 프레임·3분할·리딩라인·프레임 인 프레임 장', '앙리 카르티에 브레송 《결정적 순간》 — 순간과 기하학적 구도'],
      shooters: ['팬 호(Fan Ho) — 빛과 그림자의 기하학적 구도', '스티븐 쇼어 《Uncommon Places》 — 대형 카메라의 정면 구도'],
      theory: '삼분할·황금비 교점 · 리딩라인 · 여백(네거티브 스페이스) · 프레임 인 프레임',
      drill: '3분할 그리드를 켜고 같은 장소에서 교점 4곳을 바꿔 가며 4컷 + 수평을 0.5° 이내로' },
    exposure: {
      title: '노출·하이라이트 보호',
      books: ['브라이언 피터슨 《Understanding Exposure》 — 노출 삼각형과 측광', '안셀 아담스 《The Negative》 — 존 시스템(Zone System)의 계조 설계'],
      shooters: ['안셀 아담스 — 풍경의 계조·하이라이트 롤오프', '히로시 스기모토 《Seascapes》 — 장노출의 빛 관리'],
      theory: '하이라이트 우선 노출(ETTR) · 지브라 경고 · JPEG RAW 계조 차이 · 브래킷 촬영',
      drill: '지브라(하이라이트 경고)를 켜고 −0.7EV 브래킷 3컷(정상·−0.7·−1.3)으로 같은 장면을 찍어 비교' },
    color: {
      title: '색감·화이트밸런스',
      books: ['요하네스 이텐 《색채의 예술》 — 색의 대비와 조화 이론', '사울 레이터 《Early Color》 — 색과 반사·그림자'],
      shooters: ['사울 레이터 — 스트리트의 색·반사·레이어', '윌리엄 에글스턴 《Guide》 — 일상의 색채'],
      theory: '색온도(K)와 화이트밸런스 · 보색/유사색 조화 · 60-30-10 배색 · 과포화 억제',
      drill: '같은 장면을 골든아워·블루아워·한낮에 각각 찍어 색온도 차이를 비교하고 WB를 맞춰 보기' },
    focus: {
      title: '초점·피사체 분리',
      books: ['안셀 아담스 《The Camera》 — 피사계 심도와 초점면', '마이클 프리먼 《포토그래퍼의 눈》 — 피사체와 배경의 분리'],
      shooters: ['에드워드 웨스턴 — 정물의 초점과 형태', '히로시 스기모토 — 장노출·심도의 평면성'],
      theory: '조리개·피사계 심도(DoF) · 초점거리와 배경 압축 · 보케의 형태 · 초점 1:1 확인',
      drill: '같은 피사체를 f/1.8·f/4·f/8로 3컷씩 찍고 1:1 확대로 핀과 배경 분리를 비교' },
    focal: {
      title: '화각 확장',
      books: ['알렉스 웹 《The Suffering of Light》 — 광각 스트리트의 밀도', '마이클 프리먼 《포토그래퍼의 눈》 — 초점거리별 보는 법'],
      shooters: ['알렉스 웹 — 35mm 광각 스트리트', '토드 하이도 《House Hunting》 — 망원·야간의 분위기'],
      theory: '초점거리와 화각(35mm 환산) · 원근 과장과 압축 · 1주일 원 렌즈 챌린지',
      drill: '한 장소에서 24·50·135mm(또는 18·50·200mm)로 같은 피사체를 3번 찍어 화각 차이를 비교' },
    select: {
      title: '셀렉·기록 루틴',
      books: ['《Magnum Contact Sheets》 — 명작의 밀착 인화와 셀렉 과정'],
      shooters: ['마틴 파 《The Last Resort》 — 시리즈로 묶는 편집'],
      theory: '한 장소 베스트 1~2컷 · 시리즈 편집 · EXIF·메모 기록',
      drill: '한 출사에서 30컷을 찍고 1:1 루페로 골라 베스트 2컷만 남기기 / 별점 1~5로 등급 매기기' }
  };
  var ISSUE_TO_LEARN = { focus: 'focus', tilt: 'comp', highlight: 'exposure', shadow: 'exposure', separation: 'focus', subject: 'comp', space: 'comp', color: 'color', contrast: 'exposure', noise: 'exposure', wb: 'color', comp: 'comp' };

  function buildV17(local, seed, m) {
    var L = local.length;
    /* ---- 화각 ---- */
    var fbCounts = [0, 0, 0, 0, 0, 0];
    var camMap = {}, lensMap = {};
    var exifN = 0, focalN = 0;
    local.forEach(function (r) {
      var ex = r.exif; if (!ex) return;
      exifN++;
      var foc = Number(ex.foc) || 0;
      if (foc > 0) {
        focalN++;
        for (var i = 0; i < FOCAL_BUCKETS.length; i++) if (foc >= FOCAL_BUCKETS[i].lo && foc < FOCAL_BUCKETS[i].hi) { fbCounts[i]++; break; }
      }
      var cam = String(ex.model || ex.make || '미상').replace(/^Canon\s+/i, '').trim() || '미상';
      var cm = camMap[cam] || (camMap[cam] = { n: 0, sum: 0 }); cm.n++; cm.sum += toScaled(r.total || 0);
      var lens = String(ex.lens || '미상').trim() || '미상';
      var lm = lensMap[lens] || (lensMap[lens] = { n: 0, sum: 0 }); lm.n++; lm.sum += toScaled(r.total || 0);
    });
    var focalPct = fbCounts.map(function (c) { return focalN ? c / focalN : 0; });
    var domIdx = -1, domN = 0;
    for (var fi = 0; fi < fbCounts.length; fi++) if (fbCounts[fi] > domN) { domN = fbCounts[fi]; domIdx = fi; }
    var focalRec = '', focalAdvice = [], focalShare = focalN ? domN / focalN : 0;
    if (focalN) {
      if (focalShare >= 0.6 && domIdx >= 0) focalAdvice.push('◆ ' + FOCAL_BUCKETS[domIdx].ko + ' 화각에 ' + pct1(focalShare) + ' 집중 — 다른 화각으로 시선을 넓혀 보세요.');
      // 가장 적은(또는 0인) 화각 버킷 추천 — 표준·광각·망원 순으로 균형 고려
      var order = [1, 2, 3, 4, 0, 5], pick = -1;
      for (var oi = 0; oi < order.length; oi++) {
        var o = order[oi];
        if (fbCounts[o] === 0) { pick = o; break; }
      }
      if (pick === -1) { var mnI = 0; for (var mi = 0; mi < 6; mi++) if (focalPct[mi] < focalPct[mnI]) mnI = mi; pick = mnI; }
      focalRec = FOCAL_BUCKETS[pick].ko + ' — ' + FOCAL_BUCKETS[pick].gear + '. 남은 화각 비율 ' + pct1(focalPct[pick]) + '.';
      if (fbCounts[1] === 0 && fbCounts[0] === 0) focalAdvice.push('◆ 35mm 이하 광각·초광각 기록이 0컷 — 넓은 공간감을 한 번 시도해 보세요.');
      if (fbCounts[4] === 0 && fbCounts[5] === 0) focalAdvice.push('◆ 135mm 이상 망원 기록이 0컷 — 형아백통(70–200mm)으로 압축되는 장면을 담아 보세요.');
    } else {
      focalAdvice.push('◆ EXIF에 초점거리가 있는 내 사진이 아직 없어 화각 분포를 계산하지 못했어요 — 원본(EXIF 유지) 사진을 추가하면 정확해집니다.');
      focalRec = '기본 추천: 50mm 표준(EF 50mm f/1.8 STM)으로 시작해 35mm 이하 광각과 135mm 이상 망원을 번갈아 촬영';
    }
    var cams = Object.keys(camMap).map(function (k) { return { name: k, n: camMap[k].n, avg: r1(camMap[k].sum / camMap[k].n) }; }).sort(function (a, b) { return b.n - a.n; });
    var lenses = Object.keys(lensMap).map(function (k) { return { name: k, n: lensMap[k].n, avg: r1(lensMap[k].sum / lensMap[k].n) }; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 8);
    var focalDiv = entropyNorm(fbCounts);

    /* ---- 구도 ---- */
    var COMP_DIMS = [
      { id: 'thirds', ko: '삼분할·황금비 교점', keys: ['thirds_nodes', 'phi_nodes'] },
      { id: 'sym', ko: '대칭·균형', keys: ['sym_lr', 'sym_tb'] },
      { id: 'lead', ko: '리딩라인·소실점', keys: ['leading_lines'] },
      { id: 'neg', ko: '여백 활용', keys: ['negative_space'] },
      { id: 'frame', ko: '프레임 인 프레임', keys: ['frame_in_frame'] },
      { id: 'center', ko: '중앙 집중', keys: ['center'] }
    ];
    var compN = 0, compSums = {}, compUse = {}, styleCount = {}, compRows = [];
    COMP_DIMS.forEach(function (d) { compSums[d.id] = 0; compUse[d.id] = 0; styleCount[d.id] = 0; });
    var c30s = { structure: 0, balance: 0, hygiene: 0, space: 0 };
    var occClose = 0, occWide = 0, occMid = 0, occN = 0;
    local.forEach(function (r) {
      var c30 = r.comp30;
      if (c30 && c30.k) {
        compN++;
        ['structure', 'balance', 'hygiene', 'space'].forEach(function (kk) { if (c30[kk] != null) c30s[kk] += c30[kk]; });
        var row = {};
        COMP_DIMS.forEach(function (d) {
          var vs = d.keys.map(function (k) { return c30.k[k]; }).filter(function (v) { return v != null; });
          var v = vs.length ? vs.reduce(function (a, b) { return a + b; }, 0) / vs.length : null;
          if (v == null) return;
          row[d.id] = v;
          compSums[d.id] += v;
          if (v >= 68) compUse[d.id]++;
        });
        compRows.push(row);
      }
      if (r.ai && r.ai.occupancy != null) {
        occN++;
        if (r.ai.occupancy >= 35) occClose++; else if (r.ai.occupancy <= 12) occWide++; else occMid++;
      }
    });
    var compDims = COMP_DIMS.map(function (d) {
      return { id: d.id, ko: d.ko, avg: compN ? r1(compSums[d.id] / compN) : null, use: compN ? compUse[d.id] / compN : 0, dom: 0, sat: compN ? (compSums[d.id] / compN) >= 95 : false };
    });
    /* v17: 지배 구도는 '포화(평균 95점↑)' 차원을 빼고 판정한다 — 한 지표가 항상 100점이면 다양성 지수가 0으로 왜곡되기 때문. */
    var usable = compDims.filter(function (d) { return d.avg != null && !d.sat; });
    if (!usable.length) usable = compDims.filter(function (d) { return d.avg != null; });
    compRows.forEach(function (row) {
      var bestId = null, bestV = -1;
      usable.forEach(function (d) { if (row[d.id] != null && row[d.id] > bestV) { bestV = row[d.id]; bestId = d.id; } });
      if (bestId) styleCount[bestId]++;
    });
    compDims.forEach(function (d) { d.dom = compN ? styleCount[d.id] / compN : 0; });
    var compDiv = (compN && usable.length) ? entropyNorm(usable.map(function (d) { return styleCount[d.id]; })) : 0;
    var compAdvice = [];
    if (compN) {
      var usedDims = compDims.filter(function (d) { return d.avg != null; }).slice().sort(function (a, b) { return a.use - b.use; });
      if (usedDims.length) {
        var u0 = usedDims[0];
        compAdvice.push('◆ 가장 적게 쓰는 구도: ' + u0.ko + (u0.use <= 0.001 ? ' — 68점 이상인 사진이 아직 한 장도 없어요.' : ' (사진 ' + pct1(u0.use) + '에서만 68점 이상)') + ' 다음 출사에서 의식적으로 1번씩 시도해 보세요.');
      }
      var domStyle = usable.slice().sort(function (a, b) { return b.dom - a.dom; })[0];
      if (domStyle && domStyle.dom >= 0.55) compAdvice.push('◆ 주로 쓰는 구도는 ' + domStyle.ko + ' (' + pct1(domStyle.dom) + ') — 구도 다양성 지수 ' + Math.round(compDiv * 100) + '/100.');
      else compAdvice.push('◆ 구도 다양성 지수 ' + Math.round(compDiv * 100) + ' — 여러 구도를 골고루 쓰고 있어요.');
      var satNames = compDims.filter(function (d) { return d.sat; }).map(function (d) { return d.ko; });
      if (satNames.length) compAdvice.push('◆ ' + satNames.join('·') + ' 지표는 대부분 95점 이상으로 포화 상태 — 다양성 지수 계산에서 제외했습니다(이 구도를 이미 충분히 쓰고 있다는 뜻).');
      if (occN) compAdvice.push('◆ 화면 점유율: 클로즈업(35%↑) ' + pct1(occClose / occN) + ' · 미디엄 ' + pct1(occMid / occN) + ' · 와이드(12%↓) ' + pct1(occWide / occN) + (occClose === 0 ? ' — 클로즈업이 없어 피사체 디테일을 살린 컷을 추가해 보세요.' : (occWide === 0 ? ' — 넓은 와이드 컷이 없어 공간감 연습을 추천해요.' : '')));
    } else compAdvice.push('◆ 구도 30지표가 있는 내 사진이 아직 없어 구도 다양성을 계산하지 못했어요 — 사진을 추가하면 분석됩니다.');

    /* ---- 색감·톤 ---- */
    var colorN = 0, satS = 0, overS = 0, hueS = 0, spreadS = 0, noiseS = 0, warmN = 0, coolN = 0, neutN = 0;
    var clipHiS = 0, clipLoS = 0, lowsKey = 0, highsKey = 0;
    var timeCounts = { day: 0, golden: 0, blue: 0, night: 0, unknown: 0 };
    local.forEach(function (r) {
      var cs = r.colorStats; if (!cs) return;
      colorN++;
      satS += cs.satMean || 0; overS += cs.oversat || 0; hueS += cs.hueEntropy || 0; spreadS += cs.spread || 0;
      noiseS += cs.noiseSigma || 0; clipHiS += cs.clipHi || 0; clipLoS += cs.clipLo || 0;
      var wc = cs.warmCast || 0;
      if (wc > 0.03) warmN++; else if (wc < -0.03) coolN++; else neutN++;
      var tb = cs.timeBand;
      if ((!tb || tb === 'unknown') && r.exif) tb = timeBandFromDateTime(r.exif.dateTime) || 'unknown';
      if (tb && timeCounts[tb] != null) timeCounts[tb]++; else timeCounts.unknown++;
      if ((cs.mean || 0) < 55) lowsKey++; else if ((cs.mean || 0) > 175) highsKey++;
    });
    var timeTot = colorN || 1;
    var timeRows = [
      { ko: '주간', n: timeCounts.day }, { ko: '골든아워', n: timeCounts.golden }, { ko: '블루아워', n: timeCounts.blue }, { ko: '야간', n: timeCounts.night }, { ko: '미상', n: timeCounts.unknown }
    ];
    var colors = {
      n: colorN,
      satMean: colorN ? r1(satS / colorN * 100) : null, oversat: colorN ? r1(overS / colorN * 100) : null,
      hueEntropy: colorN ? Math.round(hueS / colorN * 100) : null, spread: colorN ? r1(spreadS / colorN) : null,
      noise: colorN ? r1(noiseS / colorN) : null, clipHi: colorN ? r1(clipHiS / colorN * 100) : null, clipLo: colorN ? r1(clipLoS / colorN * 100) : null,
      warm: warmN, cool: coolN, neut: neutN, lowKey: lowsKey, highKey: highsKey,
      timeRows: timeRows, timeDiv: colorN ? entropyNorm([timeCounts.day, timeCounts.golden, timeCounts.blue, timeCounts.night]) : 0
    };
    var colorAdvice = [];
    if (colorN) {
      var gwShare = (timeCounts.golden + timeCounts.blue) / timeTot;
      if (gwShare < 0.15) colorAdvice.push('◆ 골든아워·블루아워 촬영이 ' + pct1(gwShare) + ' — 하루 중 빛이 바뀌는 시간대에 1회씩 나가 보세요.');
      if (timeCounts.night / timeTot >= 0.5) colorAdvice.push('◆ 야간 촬영이 ' + pct1(timeCounts.night / timeTot) + ' — 낮·골든아워 톤도 함께 쌓으면 색감 스펙트럼이 넓어져요.');
      if (warmN / colorN >= 0.7) colorAdvice.push('◆ 따뜻한 색캐스트 사진이 ' + pct1(warmN / colorN) + ' — 차가운/중립 톤도 의식적으로 담아 보세요.');
      else if (coolN / colorN >= 0.7) colorAdvice.push('◆ 차가운 색캐스트 사진이 ' + pct1(coolN / colorN) + ' — 따뜻한 시간대 톤도 시도해 보세요.');
      if (colors.oversat >= 4) colorAdvice.push('◆ 과포화 픽셀 평균 ' + colors.oversat + '% — 채도를 −10~15 낮추면 색이 더 자연스러워져요.');
      if (colors.hueEntropy != null && colors.hueEntropy < 45) colorAdvice.push('◆ 색조 다양성(엔트로피 지수) ' + colors.hueEntropy + ' — 색이 몇 가지에 몰려 있어요. 60-30-10 배색을 의식해 보세요.');
      if (!colorAdvice.length) colorAdvice.push('◆ 색온도·시간대 분포가 고르게 퍼져 있어요 — 지금의 색감 균형을 유지해 보세요.');
    } else colorAdvice.push('◆ 색감·노출 통계가 있는 내 사진이 아직 없어 분석할 자료가 없어요.');

    /* ---- 잠재력 · 추정 상위 % ---- */
    var avgS = m.avg.s;
    var band = pctBand(avgS);
    // 성장 기울기: 연도별 평균(시드) 선형 회귀 + 첫→마지막 변화량
    var yrs = (m.yearly || []).filter(function (y) { return y && y.n >= 10; });
    var slopeYr = 0, deltaAll = 0, spanYrs = 0;
    if (yrs.length >= 2) {
      var xs = yrs.map(function (_, i) { return i; }), ys = yrs.map(function (y) { return y.mean; });
      var mx = 0, my = 0, i; for (i = 0; i < xs.length; i++) { mx += xs[i]; my += ys[i]; }
      mx /= xs.length; my /= ys.length;
      var num = 0, den = 0;
      for (i = 0; i < xs.length; i++) { num += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) * (xs[i] - mx); }
      slopeYr = den ? num / den : 0;
      deltaAll = ys[ys.length - 1] - ys[0];
      spanYrs = yrs.length - 1;
    }
    // 고득점 비율 (전체 병합: 인스타 시드 + 내 사진)
    var hi90 = 0, hi120 = 0, nAll = m.photos.length || 1;
    /* v18: -100~200 표시 점수 기준 (100 하이 아마추어 입문 · 140 하이 아마추어 기준) */
    m.photos.forEach(function (p) { if (p.sc >= 100) hi90++; if (p.sc >= 140) hi120++; });
    var recentM = m.overallTrend ? m.overallTrend.recentAvg : avgS;
    // 장르 확장성
    var genresUsed = (m.genreRows || []).map(function (g) { return { name: g.name, n: g.n, avg0: g.avg0 }; });
    var genreDiv = entropyNorm(genresUsed.map(function (g) { return g.n; }));
    var gearUsed = Object.keys(camMap).length;
    var potential = {
      band: band, avgS: avgS, recent: recentM,
      slopeYr: r1(slopeYr), deltaAll: r1(deltaAll), spanYrs: spanYrs,
      hi90: hi90 / nAll, hi120: hi120 / nAll,
      genreDiv: genreDiv, genresUsed: genresUsed.length, gearUsed: gearUsed,
      maxS: m.maxS, p90: m.p90
    };
    // 잠재력 진단
    var potNotes = [];
    if (yrs.length >= 2) potNotes.push('성장 속도: 연평균 ' + (slopeYr >= 0 ? '+' : '') + f1(slopeYr) + '점 기울기 (' + yrs[0].y + '년 ' + fSigned(yrs[0].mean) + ' → ' + yrs[yrs.length - 1].y + '년 ' + fSigned(yrs[yrs.length - 1].mean) + ', ' + spanYrs + '년간 ' + fSigned(deltaAll) + '점).');
    else potNotes.push('성장 속도: 연도별 표본이 적어 기울기를 계산하지 못했어요.');
    potNotes.push('장르 확장성: ' + genresUsed.length + '개 장르에 기록, 장르 분포 균형 ' + Math.round(genreDiv * 100) + ' 지수' + (genresUsed.length ? ' — 가장 많은 장르는 ' + genresUsed.slice().sort(function (a, b) { return b.n - a.n; })[0].name + '.' : '.'));
    potNotes.push('장비 활용도: ' + (gearUsed ? gearUsed + '대의 카메라로 촬영' + (cams[0] ? ' (' + cams[0].name + ' ' + cams[0].n + '장, 평균 ' + f1(cams[0].avg) + '점)' : '') : 'EXIF 장비 정보 없음') + ' — 화각·장비를 바꿔 가며 찍을수록 성장 여지가 커요.');
    var potentialLevel = avgS >= 170 ? '완성 단계 (프로 진입권)' : (avgS >= 125 ? '심화 단계 (장르·시리즈 확장기)' : (avgS >= 50 ? '성장기 (구도·빛 체계화)' : '입문 단계 (노출·구도 기본기)'));

    /* ---- 학습 카드 선택 ---- */
    var learnKeys = [];
    (m.top3 || []).forEach(function (r) { var k = ISSUE_TO_LEARN[r.id]; if (k && learnKeys.indexOf(k) === -1) learnKeys.push(k); });
    ['focal', 'select'].forEach(function (k) { if (learnKeys.indexOf(k) === -1) learnKeys.push(k); });
    if (learnKeys.length < 4 && learnKeys.indexOf('comp') === -1) learnKeys.push('comp');
    if (learnKeys.length < 4) learnKeys.push('exposure');
    learnKeys = learnKeys.slice(0, 4);

    /* ---- 성장 로드맵 단계 ---- */
    var stages = [
      { ko: '1단계 · 입문', range: '-100~49', text: '노출 삼각형(조리개·셔터·ISO)과 수평 잡기. 50mm 하나로 매일 3컷, EXIF를 보며 왜 밝고 어두운지 기록.' },
      { ko: '2단계 · 성장기', range: '50~124', text: '삼분할·리딩라인·여백을 의식한 구도와 하이라이트 보호. 골든아워·블루아워 색온도 비교, 1:1 루페로 셀렉.' },
      { ko: '3단계 · 심화', range: '125~169', text: '장르 확장(인물·풍경·야경·거리)과 초점거리별 화각 실험, 시리즈 편집·포트폴리오 제작, 부분 보정 마스크로 빛 다듬기.' },
      { ko: '4단계 · 완성', range: '170~200', text: '개인 프로젝트·전시/출판 수준의 일관된 톤과 편집. 촬영 전 시뮬레이션과 현상 레시피를 내 스타일로 정착.' }
    ];
    var curStage = avgS >= 170 ? 3 : (avgS >= 125 ? 2 : (avgS >= 50 ? 1 : 0));

    return { focal: { buckets: FOCAL_BUCKETS.map(function (b, i) { return { ko: b.ko, n: fbCounts[i], pct: focalPct[i] }; }), total: focalN, exifN: exifN, div: focalDiv, domIdx: domIdx, domShare: focalShare, rec: focalRec, advice: focalAdvice, cams: cams, lenses: lenses },
      comp: { n: compN, dims: compDims, div: compDiv, c30avg: compN ? { structure: Math.round(c30s.structure / compN), balance: Math.round(c30s.balance / compN), hygiene: Math.round(c30s.hygiene / compN), space: Math.round(c30s.space / compN) } : null, occ: occN ? { close: occClose / occN, mid: occMid / occN, wide: occWide / occN, n: occN } : null, advice: compAdvice },
      colors: colors, colorAdvice: colorAdvice,
      potential: potential, potNotes: potNotes, potentialLevel: potentialLevel,
      learnKeys: learnKeys, stages: stages, curStage: curStage,
      caveat: '전 세계 사진 실력의 공식 통계나 DB는 존재하지 않습니다. 위 “추정 상위 %”는 스마트폰 일반 사용자(중심 −30) · 동호인(40) · 하이 아마추어(110) · 프로(160+) 분포를 가정하고, @latioght 723장·내 사진 표본의 점수 분포로 보정한 참고용 추정치입니다. 실제 기술 수준·장비·장르를 보장하지 않습니다.',
      localNote: '화각·구도·색감 통계는 EXIF·엔진 분석이 있는 내 사진 ' + L + '장 기준입니다(인스타 723장 시드는 점수·날짜만 있어 제외).'
    };
  }

  /* ---------------- render ---------------- */
  function missionId(id) { return 'rm:' + id; }
  function getMissionDone(id) { return lsGet(missionId(id), 0) === 1; }
  function setMissionDone(id, on) { return lsSet(missionId(id), on ? 1 : 0); }

  function renderKpi(m) {
    var el = $('rpKpi'); if (!el) return;
    var tr = m.overallTrend;
    var dirCls = tr.dir === '상승' ? 'up' : (tr.dir === '하락' ? 'down' : 'flat');
    var dirSym = tr.dir === '상승' ? '▲' : (tr.dir === '하락' ? '▼' : '■');
    var localTxt = m.counts.local ? ('내 사진 ' + m.counts.local + '장') : '내 사진 없음';
    el.innerHTML =
      '<div class="rp-kpi-main">' +
        '<div class="rp-kpi-score"><span class="rp-kpi-num">' + fSigned(m.avg.s) + '</span><span class="rp-kpi-unit">점</span>' +
          '<span class="rp-kpi-scale mono">-100~200 · 12단계 · 200점 만점</span></div>' +
        '<div class="rp-kpi-sub">' + (m.counts.insta ? ('@latioght ' + m.counts.insta + '장') : '인스타 시드 없음') + ' · ' + localTxt + ' · 분석 ' + m.counts.total + '장</div>' +
      '</div>' +
      '<div class="rp-kpi-cell"><span class="rp-k">최근 추세</span><span class="rp-v ' + dirCls + '">' + dirSym + ' ' + tr.dir + '</span>' +
        '<span class="rp-s mono">' + (tr.recentKeys && tr.recentKeys.length ? (tr.recentKeys[0] + '~' + tr.recentKeys[tr.recentKeys.length - 1] + ' 평균 ' + fSigned(tr.recentAvg) + ' · 직전 대비 ' + fSigned(tr.delta)) : '기간 데이터 부족') + '</span></div>' +
      '<div class="rp-kpi-cell"><span class="rp-k">상위 10% 기준</span><span class="rp-v mono">' + fSigned(m.p90) + '점</span>' +
        '<span class="rp-s mono">최고 ' + fSigned(m.maxS) + '점 · 최저 ' + fSigned(m.minS) + '점</span></div>' +
      '<div class="rp-kpi-cell"><span class="rp-k">인스타 723장 평균</span><span class="rp-v mono">' + (m.instaAvg ? fSigned(m.instaAvg.s) : '—') + '</span>' +
        '<span class="rp-s mono">' + (m.instaAvg ? ('최고 ' + fSigned(m.instaAvg.max) + '점') : '시드 없음') + '</span></div>';
  }

  function renderStrengthWeak(m) {
    var el = $('rpStrengthWeak'); if (!el) return;
    var html = '<div class="lr-card-head"><h3>강점 · 약점 진단</h3><span class="lr-tag">' + m.counts.total + '장 기준</span></div>';
    html += '<div class="rp-sw-cols">';
    /* strengths */
    html += '<div class="rp-sw-col"><h4 class="rp-h4 rp-good">강점 지표 TOP 2</h4><ol class="rp-list">';
    var sCount = 0;
    if (m.metricAvg) {
      for (var i = 0; i < m.metricAvg.length && sCount < 2; i++) {
        var mt = m.metricAvg[i];
        if (mt.avg >= 110 || sCount === 0) {
          html += '<li><b>' + esc(mt.label) + '</b> <span class="mono">' + f1(mt.avg) + '점</span> <span class="rp-note">내 사진 ' + m.counts.local + '장 평균</span></li>';
          sCount++;
        }
      }
    }
    for (var j = 0; j < m.seedStrengths.length && sCount < 2; j++) {
      html += '<li><b>' + esc(m.seedStrengths[j]) + '</b> <span class="rp-note">인스타 723장 분석</span></li>';
      sCount++;
    }
    if (!sCount) html += '<li class="rp-note">사진을 분석하면 지표별 강점이 표시됩니다.</li>';
    html += '</ol>';
    html += '<h4 class="rp-h4 rp-bad">약점 지표 TOP 3</h4><ol class="rp-list">';
    var weak = m.issueList.slice(0, 3);
    weak.forEach(function (w, idx) {
      html += '<li><b>' + esc(w.ko) + '</b> <span class="mono">' + w.cnt + '장 · ' + pctTxt(w.share) + '</span> <span class="rp-note">' + (idx === 0 ? '가장 자주 깎이는 항목' : '반복 보완 항목') + '</span></li>';
    });
    if (!weak.length) html += '<li class="rp-note">뚜렷한 약점 항목이 없습니다.</li>';
    html += '</ol></div>';
    /* right: seed hint */
    html += '<div class="rp-sw-col"><h4 class="rp-h4">인스타 723장 분석 메모</h4><ul class="rp-memo">';
    m.seedImps.slice(0, 3).forEach(function (t) { html += '<li>' + esc(t) + '</li>'; });
    if (!m.seedImps.length) html += '<li class="rp-note">시드 없음</li>';
    html += '</ul></div></div>';
    el.innerHTML = html;
  }

  function renderGenre(m) {
    var el = $('rpGenre'); if (!el) return;
    var html = '<div class="lr-card-head"><h3>장면별 성적표</h3><span class="lr-tag">인스타 장면 추정 + 내 사진 엔진 분류</span></div>';
    html += '<div class="rp-table-wrap"><table class="rp-table"><thead><tr><th>장면</th><th class="num">장수</th><th class="num">평균 점수</th><th>가장 많이 깎이는 항목</th></tr></thead><tbody>';
    m.genreRows.forEach(function (g) {
      html += '<tr><td><b>' + esc(g.name) + '</b></td><td class="num mono">' + g.n + '</td><td class="num mono">' + fSigned(g.avgS) + '</td>' +
        '<td>' + esc(g.topIssue) + (g.topIssueN ? ' <span class="rp-note mono">' + g.topIssueN + '장 · ' + pctTxt(g.topIssuePct) + '</span>' : '') + '</td></tr>' +
        '<tr class="rp-setting-row"><td colspan="4"><span class="rp-k">추천 카메라 세팅</span> <span class="mono">' + esc(g.setting) + '</span></td></tr>';
    });
    if (!m.genreRows.length) html += '<tr><td colspan="4" class="rp-note">데이터가 없습니다.</td></tr>';
    html += '</tbody></table></div>';
    el.innerHTML = html;
  }

  function renderRoadmap(m) {
    var el = $('rpRoadmap'); if (!el) return;
    var html = '<div class="lr-card-head"><h3>앞으로 고치면 실력이 느는 우선순위 TOP 과제</h3><span class="lr-tag">실데이터 기반 예상 상승폭</span></div>';
    html += '<p class="rp-headline">이 3가지만 고치면 <b>+' + m.totalGain + '점</b> (추정)</p>';
    html += '<ol class="rp-road">';
    m.top3.forEach(function (r, idx) {
      html += '<li class="rp-road-item">' +
        '<div class="rp-road-rank mono">' + (idx + 1) + '</div>' +
        '<div class="rp-road-body">' +
          '<div class="rp-road-title"><b>' + esc(r.ko) + '</b> <span class="rp-gain mono">+' + r.lo + '~' + r.hi + '점 예상</span> <span class="rp-note mono">' + r.cnt + '장 · ' + pctTxt(r.share) + '</span></div>' +
          '<p class="rp-road-action">' + esc(r.action) + '</p>' +
          '<p class="rp-road-why">' + esc(r.why) + '</p>' +
        '</div></li>';
    });
    if (!m.top3.length) html += '<li class="rp-note">분석 데이터가 부족합니다.</li>';
    html += '</ol>';
    if (m.roadmap.length > 3) {
      html += '<details class="lr-details"><summary>다음 순위 개선 과제 (' + (m.roadmap.length - 3) + '개)</summary><ul class="rp-road-rest">';
      m.roadmap.slice(3, 8).forEach(function (r) {
        html += '<li><b>' + esc(r.ko) + '</b> <span class="mono">+' + r.lo + '~' + r.hi + '점 예상</span> <span class="rp-note">' + r.cnt + '장 · ' + pctTxt(r.share) + ' — ' + esc(r.action) + '</span></li>';
      });
      html += '</ul></details>';
    }
    el.innerHTML = html;
  }

  function renderMissions(m) {
    var el = $('rpMissions'); if (!el) return;
    var items = [];
    m.top3.forEach(function (r) {
      var it = ISSUE_BY_ID[r.id];
      if (it) items.push({ id: it.id, title: it.mission, why: r.ko + ' — ' + r.cnt + '장 · ' + pctTxt(r.share), gain: r.lo + '~' + r.hi + '점' });
    });
    items.push({ id: 'select_routine', title: '한 게시물·한 장소에서 베스트 1~2컷만 남기는 셀렉 루틴', why: '반복 컷을 걸러내면 평균 점수가 올라갑니다', gain: '셀렉' });
    var done = 0;
    items.forEach(function (x) { if (getMissionDone(x.id)) done++; });
    var html = '<div class="lr-card-head"><h3>다음 출사 실전 미션</h3><span class="lr-tag" id="rpMissionProg">완료 ' + done + ' / ' + items.length + '</span></div>';
    html += '<p class="lr-help">체크하면 저장되고 앱을 다시 열어도 유지됩니다.</p><ul class="rp-missions">';
    items.forEach(function (x) {
      var on = getMissionDone(x.id);
      html += '<li class="rp-mission' + (on ? ' is-done' : '') + '" data-mid="' + esc(x.id) + '">' +
        '<label class="rp-mission-label"><input type="checkbox" class="rp-mission-check" data-mid="' + esc(x.id) + '"' + (on ? ' checked' : '') + '>' +
        '<span class="rp-mission-box" aria-hidden="true"><svg class="glyph"><use href="#glyph-check"></use></svg></span>' +
        '<span class="rp-mission-body"><b>' + esc(x.title) + '</b><span class="rp-note">' + esc(x.why) + ' · <span class="mono">' + esc(x.gain) + '</span></span></span></label></li>';
    });
    html += '</ul>';
    el.innerHTML = html;
    var checks = el.querySelectorAll('.rp-mission-check');
    Array.prototype.forEach.call(checks, function (chk) {
      chk.addEventListener('change', function () {
        setMissionDone(chk.dataset.mid, chk.checked);
        var li = chk.closest ? chk.closest('.rp-mission') : null;
        if (li) li.classList.toggle('is-done', chk.checked);
        var d = 0; Array.prototype.forEach.call(el.querySelectorAll('.rp-mission-check'), function (c) { if (c.checked) d++; });
        var pr = $('rpMissionProg'); if (pr) pr.textContent = '완료 ' + d + ' / ' + items.length;
      });
    });
  }

  function renderGrowth(m) {
    var el = $('rpGrowth'); if (!el) return;
    var html = '<div class="lr-card-head"><h3>월간 · 주간 성장 코멘트</h3><span class="lr-tag">구간별 자동 요약</span></div><div class="rp-growth">';
    html += '<div class="rp-growth-block"><h4 class="rp-h4">월간</h4>';
    if (m.monthCmp) {
      html += '<p class="rp-growth-line"><b>' + esc(m.monthCmp.recentKeys.join(' · ')) + '</b> 평균 <span class="mono">' + fSigned(m.monthCmp.recentAvg) + '</span>점 (직전 ' + esc(m.monthCmp.prevKeys.join(' · ')) + ' 대비 <span class="mono">' + fSigned(m.monthCmp.delta) + '</span>) — <b>' + m.monthCmp.dir + '</b>세</p>';
    } else html += '<p class="rp-note">월간 데이터가 부족합니다.</p>';
    if (m.monthSeries.length) {
      var tailM = m.monthSeries.slice(-6).map(function (x) { return x.k.slice(2).replace('-', '.') + ' ' + fSigned(x.avg); }).join(' → ');
      html += '<p class="rp-note mono">최근 6개월: ' + esc(tailM) + '</p>';
    }
    html += '</div>';
    html += '<div class="rp-growth-block"><h4 class="rp-h4">주간</h4>';
    if (m.weekCmp) {
      html += '<p class="rp-growth-line"><b>' + esc(m.weekCmp.recentKeys.join(' · ')) + '</b> 평균 <span class="mono">' + fSigned(m.weekCmp.recentAvg) + '</span>점 (직전 ' + esc(m.weekCmp.prevKeys.join(' · ')) + ' 대비 <span class="mono">' + fSigned(m.weekCmp.delta) + '</span>) — <b>' + m.weekCmp.dir + '</b>세</p>';
    } else html += '<p class="rp-note">주간 데이터가 부족합니다.</p>';
    html += '</div>';
    html += '<div class="rp-growth-block"><h4 class="rp-h4">무엇이 올랐고 무엇이 떨어졌나</h4>';
    if (m.issueShift) {
      var up = m.issueShift.ups.map(function (x) { return x.ko + ' +' + Math.abs(x.d).toFixed(1) + '%p'; });
      var down = m.issueShift.downs.map(function (x) { return x.ko + ' ' + x.d.toFixed(1) + '%p'; });
      html += '<p class="rp-growth-line">최근 ' + m.issueShift.N + '장(' + esc(m.issueShift.from) + '~' + esc(m.issueShift.to) + ', 평균 ' + fSigned(m.issueShift.recentMean) + ') vs 이전 ' + m.issueShift.N + '장(평균 ' + fSigned(m.issueShift.prevMean) + '): ' +
        (down.length ? '<span class="rp-good">개선 ' + esc(down.join(', ')) + '</span> ' : '') + (up.length ? '<span class="rp-bad">악화 ' + esc(up.join(', ')) + '</span>' : '') + '</p>';
    }
    if (m.metricShift) {
      var topUp = m.metricShift.slice(0, 2).filter(function (x) { return x.d > 0.05; });
      var topDn = m.metricShift.slice(-2).filter(function (x) { return x.d < -0.05; }).reverse();
      function fmtShift(arr) { return arr.map(function (x) { return x.label + ' ' + fSigned(x.d); }).join(' · '); }
      html += '<p class="rp-growth-line">내 사진 지표 변화(앞 절반 → 뒤 절반): ' + (topUp.length ? '<span class="rp-good">상승 ' + esc(fmtShift(topUp)) + '</span>' : '') + (topUp.length && topDn.length ? ' / ' : '') + (topDn.length ? '<span class="rp-bad">하락 ' + esc(fmtShift(topDn)) + '</span>' : '') + (topUp.length || topDn.length ? '' : '뚜렷한 변화 없음') + '</p>';
    } else if (m.yearly.length) {
      var ys = m.yearly.map(function (y) { return y.y + ' ' + fSigned(y.mean); }).join(' → ');
      html += '<p class="rp-growth-line">연도별 평균: ' + esc(ys) + '</p>';
    }
    html += '</div></div>';
    el.innerHTML = html;
  }

  /* ---------------- v17: 잠재력 · 화각 · 구도 · 색감 · 학습 렌더 ---------------- */

  function barRow(label, pctVal, valTxt, cls) {
    var w = Math.max(2, Math.min(100, Math.round(pctVal * 100)));
    return '<div class="rp-bar-row"><span class="rp-bar-l">' + esc(label) + '</span>' +
      '<span class="rp-bar-track"><span class="rp-bar-fill' + (cls ? ' ' + cls : '') + '" style="display:block;width:' + w + '%"></span></span>' +
      '<span class="rp-bar-v mono">' + esc(valTxt) + '</span></div>';
  }

  function renderPotential(m) {
    var el = $('rpPotential'); if (!el || !m.v17) return;
    var v = m.v17, P = v.potential;
    var h = '<div class="lr-card-head"><h3>현재 사진 실력 & 잠재력 · 추정 상위 %</h3><span class="lr-tag">' + esc(v.potentialLevel) + '</span></div>';
    h += '<div class="rp-pct-box"><div class="rp-pct-num">' + esc(P.band.hi) + '<small>' + esc(P.band.tier) + '</small></div>' +
      '<div class="rp-pct-desc">종합 평균 <b>' + fSigned(m.avg.s) + '점</b>(-100~200 · 200점 만점) 기준 추정 구간입니다. 최고점 ' + fSigned(P.maxS) + '점 · 상위 10% 기준 ' + fSigned(P.p90) + '점. 최근 구간 평균은 ' + fSigned(P.recent) + '점이에요.</div></div>';
    h += '<p class="rp-caveat"><b>솔직한 추정 근거 · 표본 한계</b> — ' + esc(v.caveat) + ' 표본: ' + esc(m.counts.insta + '장 인스타 시드 + ' + m.counts.local + '장 내 사진 (' + (m.seedSource === 'cloud' ? '서버 DB' : '내장 시드') + ')') + '.</p>';
    h += '<div class="rp-pot-grid">';
    h += '<div class="rp-pot-cell"><span class="rp-pot-k">평균 점수</span><span class="rp-pot-v mono">' + fSigned(m.avg.s) + '</span><span class="rp-pot-s">-100~200 환산</span></div>';
    h += '<div class="rp-pot-cell"><span class="rp-pot-k">최근 추세</span><span class="rp-pot-v mono">' + esc(m.overallTrend.dir) + ' ' + fSigned(m.overallTrend.delta) + '</span><span class="rp-pot-s">최근 구간 평균 ' + fSigned(P.recent) + '</span></div>';
    h += '<div class="rp-pot-cell"><span class="rp-pot-k">고득점 비율</span><span class="rp-pot-v mono">' + pctTxt(P.hi90) + '</span><span class="rp-pot-s">100점 이상 · 140점 이상 ' + pctTxt(P.hi120) + '</span></div>';
    h += '<div class="rp-pot-cell"><span class="rp-pot-k">성장 기울기</span><span class="rp-pot-v mono">' + (P.slopeYr >= 0 ? '+' : '') + f1(P.slopeYr) + '점/년</span><span class="rp-pot-s">' + (P.spanYrs ? P.spanYrs + '년간 ' + fSigned(P.deltaAll) + '점' : '연도 표본 부족') + '</span></div>';
    h += '</div>';
    h += '<h4 class="rp-h4" style="margin-top:10px">잠재력 진단</h4><ul class="rp-lead-list">';
    h += '<li><b>현재 단계</b> — ' + esc(v.potentialLevel) + '</li>';
    v.potNotes.forEach(function (t) { h += '<li>' + esc(t) + '</li>'; });
    h += '</ul>';
    el.innerHTML = h;
  }

  function renderFocal(m) {
    var el = $('rpFocal'); if (!el || !m.v17) return;
    var F = m.v17.focal;
    var h = '<div class="lr-card-head"><h3>화각의 다양성 분석</h3><span class="lr-tag">초점거리 ' + F.total + '컷 · 다양성 지수 ' + Math.round(F.div * 100) + '</span></div>';
    h += '<div class="rp-bars">';
    F.buckets.forEach(function (b) {
      h += barRow(b.ko, b.pct, b.n + '장 · ' + pct1(b.pct), b.n === 0 ? 'low' : (F.domIdx === F.buckets.indexOf(b) && F.domShare >= 0.5 ? 'warm' : ''));
    });
    h += '</div>';
    h += '<p class="rp-bars-note"><b>다음 촬영 추천 화각</b> — ' + esc(F.rec) + '</p>';
    if (F.advice.length) h += '<ul class="rp-lead-list">' + F.advice.map(function (a) { return '<li>' + esc(a) + '</li>'; }).join('') + '</ul>';
    if (F.cams.length || F.lenses.length) {
      h += '<details class="lr-details"><summary>장비별 사용량 (' + F.cams.length + '대 · 렌즈 ' + F.lenses.length + '종)</summary>';
      if (F.cams.length) h += '<p class="rp-card-note">카메라</p><div class="rp-bars">' + F.cams.map(function (c) { return barRow(c.name.slice(0, 22), c.n / Math.max(1, m.counts.local), c.n + '장 · 평균 ' + f1(c.avg), 'mid'); }).join('') + '</div>';
      if (F.lenses.length) h += '<p class="rp-card-note">렌즈</p><div class="rp-bars">' + F.lenses.map(function (c) { return barRow(c.name.slice(0, 22), c.n / Math.max(1, m.counts.local), c.n + '장 · 평균 ' + f1(c.avg), 'mid'); }).join('') + '</div>';
      h += '</details>';
    } else h += '<p class="rp-card-note">EXIF 카메라·렌즈 정보가 있는 사진이 아직 없습니다.</p>';
    h += '<p class="rp-card-note">' + esc(m.v17.localNote) + '</p>';
    el.innerHTML = h;
  }

  function renderComp(m) {
    var el = $('rpComp'); if (!el || !m.v17) return;
    var C = m.v17.comp;
    var h = '<div class="lr-card-head"><h3>구도의 다양성 분석</h3><span class="lr-tag">구도 30지표 · ' + C.n + '장 · 다양성 지수 ' + Math.round(C.div * 100) + '</span></div>';
    if (C.c30avg) {
      h += '<p class="rp-bars-note">구조 <b>' + SD0(C.c30avg.structure) + '</b> · 균형 <b>' + SD0(C.c30avg.balance) + '</b> · 정리 <b>' + SD0(C.c30avg.hygiene) + '</b> · 여백 <b>' + SD0(C.c30avg.space) + '</b> (평균 · -100~200)</p>';
    }
    h += '<div class="rp-bars">';
    C.dims.forEach(function (d) {
      if (d.avg == null) return;
      h += barRow(d.ko, d.avg / 100, '평균 ' + SD0(d.avg) + ' · 활용 ' + pct1(d.use), d.avg >= 70 ? 'good' : (d.avg >= 50 ? 'mid' : 'low'));
    });
    h += '</div>';
    if (C.occ) {
      h += '<div class="rp-bars" style="margin-top:8px">' + barRow('클로즈업 35%↑', C.occ.close, pct1(C.occ.close), 'warm') + barRow('미디엄', C.occ.mid, pct1(C.occ.mid), 'mid') + barRow('와이드 12%↓', C.occ.wide, pct1(C.occ.wide), 'mid') + '</div>';
    }
    h += '<ul class="rp-lead-list">' + C.advice.map(function (a) { return '<li>' + esc(a) + '</li>'; }).join('') + '</ul>';
    h += '<p class="rp-card-note">' + esc(m.v17.localNote) + '</p>';
    el.innerHTML = h;
  }

  function renderColor(m) {
    var el = $('rpColor'); if (!el || !m.v17) return;
    var cs = m.v17.colors;
    var h = '<div class="lr-card-head"><h3>색감 · 톤 다양성 분석</h3><span class="lr-tag">' + (cs.n ? cs.n + '장 · 시간대 다양성 지수 ' + Math.round(cs.timeDiv * 100) : '데이터 없음') + '</span></div>';
    if (cs.n) {
      h += '<div class="rp-pot-grid">';
      h += '<div class="rp-pot-cell"><span class="rp-pot-k">평균 채도</span><span class="rp-pot-v mono">' + cs.satMean + '%</span><span class="rp-pot-s">과포화 ' + cs.oversat + '%</span></div>';
      h += '<div class="rp-pot-cell"><span class="rp-pot-k">색조 엔트로피</span><span class="rp-pot-v mono">' + cs.hueEntropy + '</span><span class="rp-pot-s">색조 엔트로피(내부 지수)</span></div>';
      h += '<div class="rp-pot-cell"><span class="rp-pot-k">계조 폭 · 노이즈</span><span class="rp-pot-v mono">' + cs.spread + '</span><span class="rp-pot-s">노이즈 σ' + cs.noise + '</span></div>';
      h += '<div class="rp-pot-cell"><span class="rp-pot-k">하이라이트 · 섀도우</span><span class="rp-pot-v mono">' + cs.clipHi + '% · ' + cs.clipLo + '%</span><span class="rp-pot-s">날림 · 뭉개짐 평균</span></div>';
      h += '</div>';
      h += '<div class="rp-bars" style="margin-top:8px">' + cs.timeRows.map(function (t) { return barRow(t.ko, cs.n ? t.n / cs.n : 0, t.n + '장 · ' + pct1(cs.n ? t.n / cs.n : 0), 'mid'); }).join('') + '</div>';
      h += '<div class="rp-bars" style="margin-top:6px">' + barRow('따뜻한 톤', cs.warm / cs.n, pct1(cs.warm / cs.n), 'warm') + barRow('차가운 톤', cs.cool / cs.n, pct1(cs.cool / cs.n)) + barRow('중립', cs.neut / cs.n, pct1(cs.neut / cs.n), 'good') + barRow('로우키 · 하이키', Math.max(cs.lowKey, cs.highKey) / cs.n, cs.lowKey + ' · ' + cs.highKey + '장', 'low') + '</div>';
      h += '<ul class="rp-lead-list">' + m.v17.colorAdvice.map(function (a) { return '<li>' + esc(a) + '</li>'; }).join('') + '</ul>';
    } else {
      h += '<p class="rp-card-note">' + esc(m.v17.colorAdvice[0]) + '</p>';
    }
    h += '<p class="rp-card-note">' + esc(m.v17.localNote) + '</p>';
    el.innerHTML = h;
  }

  function renderLearning(m) {
    var el = $('rpLearning'); if (!el || !m.v17) return;
    var v = m.v17;
    var h = '<div class="lr-card-head"><h3>맞춤 학습 자료 & 성장 로드맵</h3><span class="lr-tag">약점·화각에 맞춘 실제 자료</span></div>';
    h += '<div class="rp-learn-grid">';
    v.learnKeys.forEach(function (k) {
      var L = LEARNING[k]; if (!L) return;
      h += '<div class="rp-learn-card"><h4>' + esc(L.title) + '</h4><ul>' +
        L.books.map(function (b) { return '<li><b>책</b> — ' + esc(b) + '</li>'; }).join('') +
        L.shooters.map(function (b) { return '<li><b>사진가·사진집</b> — ' + esc(b) + '</li>'; }).join('') +
        '<li><b>이론</b> — ' + esc(L.theory) + '</li>' +
        '<li><b>실습 미션</b> — ' + esc(L.drill) + '</li></ul></div>';
    });
    h += '</div>';
    h += '<h4 class="rp-h4" style="margin-top:10px">점수대별 성장 로드맵 — 지금은 ' + esc(v.stages[v.curStage].ko.replace(' · ', ' ')) + '</h4><div class="rp-road-stage">';
    v.stages.forEach(function (st, i) {
      h += '<div class="rp-stage' + (i === v.curStage ? ' is-current' : '') + '"><b>' + esc(st.ko) + '<br><span class="mono" style="font-weight:400;font-size:10px">' + esc(st.range) + '점</span></b><span>' + esc(st.text) + (i === v.curStage ? ' ← <b>현재 단계</b>' : '') + '</span></div>';
    });
    h += '</div>';
    h += '<p class="rp-card-note">책·사진집·사진가는 모두 실재하는 자료이며 별도 URL은 넣지 않았습니다. 서점·도서관에서 제목으로 검색해 확인하세요.</p>';
    el.innerHTML = h;
  }

  function renderFoot(m) {
    var el = $('rpFoot'); if (!el) return;
    var d = new Date(m.generatedAt);
    el.textContent = '기준: @latioght 인스타 ' + m.counts.insta + '장(' + (m.seedSource === 'cloud' ? '서버 DB' : '내장 시드') + ') + 내 사진 ' + m.counts.local + '장 · 생성 ' +
      d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) +
      ' · 점수는 -100~200 단일 체계(25점 간격 12단계 · 200점 만점)입니다.';
  }

  function renderAll() {
    var m = buildModel();
    renderKpi(m); renderStrengthWeak(m); renderGenre(m); renderRoadmap(m); renderMissions(m); renderGrowth(m); renderFoot(m);
    try { renderPotential(m); renderFocal(m); renderComp(m); renderColor(m); renderLearning(m); } catch (e17) { if (root.console) console.warn('report v17 render', e17); }
    var tout = $('rpTextOut');
    if (tout) { try { tout.textContent = buildMarkdown(); } catch (eT) {} }
    var sub = $('rpSub');
    if (sub) sub.textContent = '@latioght 인스타 ' + m.counts.insta + '장 + 내 사진 ' + m.counts.local + '장 — 잠재력·추정 상위 % · 화각·구도·색감 다양성 · 우선순위 TOP 과제 · 맞춤 학습 로드맵';
    return m;
  }

  /* ---------------- export ---------------- */
  function buildMarkdown() {
    var m = st.built || buildModel();
    var L = [];
    L.push('# Photoselector — 개선 리포트');
    L.push('');
    L.push('- 기준: @latioght 인스타 ' + m.counts.insta + '장 + 내 사진 ' + m.counts.local + '장 (총 ' + m.counts.total + '장)');
    L.push('- 종합 평균: ' + fSigned(m.avg.s) + '점 (-100~200 · 25점 간격 12단계 · 200점 만점)');
    L.push('- 최근 추세: ' + m.overallTrend.dir + (m.overallTrend.recentKeys && m.overallTrend.recentKeys.length ? (' (' + m.overallTrend.recentKeys[0] + '~' + m.overallTrend.recentKeys[m.overallTrend.recentKeys.length - 1] + ' 평균 ' + fSigned(m.overallTrend.recentAvg) + ', 직전 대비 ' + fSigned(m.overallTrend.delta) + ')') : ''));
    L.push('- 상위 10% 기준: ' + fSigned(m.p90) + '점 · 최고 ' + fSigned(m.maxS) + '점 · 최저 ' + fSigned(m.minS) + '점');
    L.push('');
    L.push('## 1. 강점 · 약점 진단');
    L.push('### 강점 TOP 2');
    var sN = 0;
    if (m.metricAvg) m.metricAvg.slice(0, 2).forEach(function (x) { L.push('- ' + x.label + ' ' + f1(x.avg) + '점 (내 사진 ' + m.counts.local + '장 평균)'); sN++; });
    m.seedStrengths.slice(0, Math.max(0, 2 - Math.min(2, m.metricAvg ? 2 : 0))).forEach(function (x) { L.push('- ' + x + ' (인스타 723장 분석)'); });
    L.push('### 약점 TOP 3');
    m.issueList.slice(0, 3).forEach(function (w) { L.push('- ' + w.ko + ' — ' + w.cnt + '장 · ' + pctTxt(w.share)); });
    L.push('');
    L.push('## 2. 장면별 성적표');
    L.push('| 장면 | 장수 | 평균 점수 | 가장 많이 깎이는 항목 | 추천 카메라 세팅 |');
    L.push('|---|---:|---:|---|---|');
    m.genreRows.forEach(function (g) {
      L.push('| ' + g.name + ' | ' + g.n + ' | ' + fSigned(g.avgS) + ' | ' + g.topIssue + (g.topIssueN ? ' (' + g.topIssueN + '장 · ' + pctTxt(g.topIssuePct) + ')' : '') + ' | ' + g.setting + ' |');
    });
    L.push('');
    L.push('## 3. 점수 향상 로드맵 — 이 3가지만 고치면 +' + m.totalGain + '점');
    m.top3.forEach(function (r, i) {
      L.push((i + 1) + '. **' + r.ko + '** (+' + r.lo + '~' + r.hi + '점 예상 · ' + r.cnt + '장 · ' + pctTxt(r.share) + ')');
      L.push('   - 실행: ' + r.action);
      L.push('   - 이유: ' + r.why);
    });
    if (m.roadmap.length > 3) {
      L.push('');
      L.push('### 다음 순위 개선 과제');
      m.roadmap.slice(3, 8).forEach(function (r) { L.push('- ' + r.ko + ' (+' + r.lo + '~' + r.hi + '점 예상 · ' + r.cnt + '장) — ' + r.action); });
    }
    L.push('');
    L.push('## 4. 다음 출사 실전 미션');
    m.top3.forEach(function (r) { var it = ISSUE_BY_ID[r.id]; if (it) L.push('- [ ] ' + it.mission + ' (' + r.ko + ')'); });
    L.push('- [ ] 한 게시물·한 장소에서 베스트 1~2컷만 남기는 셀렉 루틴');
    L.push('');
    L.push('## 5. 월간 · 주간 성장 코멘트');
    if (m.monthCmp) L.push('- 월간: ' + m.monthCmp.recentKeys.join(' · ') + ' 평균 ' + fSigned(m.monthCmp.recentAvg) + ' (직전 ' + m.monthCmp.prevKeys.join(' · ') + ' 대비 ' + fSigned(m.monthCmp.delta) + ') — ' + m.monthCmp.dir + '세');
    if (m.weekCmp) L.push('- 주간: ' + m.weekCmp.recentKeys.join(' · ') + ' 평균 ' + fSigned(m.weekCmp.recentAvg) + ' (직전 ' + m.weekCmp.prevKeys.join(' · ') + ' 대비 ' + fSigned(m.weekCmp.delta) + ') — ' + m.weekCmp.dir + '세');
    if (m.issueShift) {
      L.push('- 최근 ' + m.issueShift.N + '장(' + m.issueShift.from + '~' + m.issueShift.to + ') vs 이전 ' + m.issueShift.N + '장: ' +
        (m.issueShift.downs.length ? '개선 ' + m.issueShift.downs.map(function (x) { return x.ko + ' ' + x.d + '%p'; }).join(', ') + ' ' : '') +
        (m.issueShift.ups.length ? '/ 악화 ' + m.issueShift.ups.map(function (x) { return x.ko + ' +' + Math.abs(x.d) + '%p'; }).join(', ') : ''));
    }
    if (m.metricShift) {
      var up = m.metricShift.filter(function (x) { return x.d > 0.05; }).slice(0, 2);
      var dn = m.metricShift.filter(function (x) { return x.d < -0.05; }).slice(-2).reverse();
      L.push('- 내 사진 지표 변화: ' + (up.length ? '상승 ' + up.map(function (x) { return x.label + ' ' + fSigned(x.d); }).join(', ') : '') + (dn.length ? ' / 하락 ' + dn.map(function (x) { return x.label + ' ' + fSigned(x.d); }).join(', ') : ''));
    }
    L.push('');
    if (m.v17) {
      var v = m.v17, P = v.potential;
      L.push('## 6. 현재 실력 · 잠재력 · 추정 상위 %');
      L.push('- 추정 상위 %: **' + P.band.hi + '** (' + P.band.tier + ') — 평균 ' + fSigned(m.avg.s) + '점, 최고 ' + fSigned(P.maxS) + '점, 상위 10% 기준 ' + fSigned(P.p90) + '점');
      L.push('- 고득점 비율: 100점 이상 ' + pctTxt(P.hi90) + ' · 140점 이상 ' + pctTxt(P.hi120));
      L.push('- 성장 기울기: ' + (P.slopeYr >= 0 ? '+' : '') + f1(P.slopeYr) + '점/년' + (P.spanYrs ? ' (' + P.spanYrs + '년간 ' + fSigned(P.deltaAll) + '점)' : ''));
      L.push('- 현재 단계: ' + v.potentialLevel);
      v.potNotes.forEach(function (t) { L.push('- ' + t); });
      L.push('- ※ 추정 근거/한계: ' + v.caveat);
      L.push('');
      L.push('## 7. 화각의 다양성');
      v.focal.buckets.forEach(function (b) { L.push('- ' + b.ko + ': ' + b.n + '장 (' + pct1(b.pct) + ')'); });
      L.push('- 다음 촬영 추천 화각: ' + v.focal.rec);
      v.focal.advice.forEach(function (a) { L.push('- ' + a.replace(/^◆\s*/, '')); });
      if (v.focal.cams.length) L.push('- 카메라: ' + v.focal.cams.map(function (c) { return c.name + ' ' + c.n + '장(평균 ' + f1(c.avg) + ')'; }).join(' · '));
      if (v.focal.lenses.length) L.push('- 렌즈: ' + v.focal.lenses.map(function (c) { return c.name + ' ' + c.n + '장(평균 ' + f1(c.avg) + ')'; }).join(' · '));
      L.push('');
      L.push('## 8. 구도의 다양성');
      if (v.comp.c30avg) L.push('- 구도 30지표 평균: 구조 ' + SD0(v.comp.c30avg.structure) + ' · 균형 ' + SD0(v.comp.c30avg.balance) + ' · 정리 ' + SD0(v.comp.c30avg.hygiene) + ' · 여백 ' + SD0(v.comp.c30avg.space));
      v.comp.dims.forEach(function (d) { if (d.avg != null) L.push('- ' + d.ko + ': 평균 ' + SD0(d.avg) + ' · 68점 이상 활용 ' + pct1(d.use)); });
      v.comp.advice.forEach(function (a) { L.push('- ' + a.replace(/^◆\s*/, '')); });
      L.push('');
      L.push('## 9. 색감 · 톤 다양성');
      if (v.colors.n) {
        L.push('- 평균 채도 ' + v.colors.satMean + '% · 과포화 ' + v.colors.oversat + '% · 색조 엔트로피 ' + v.colors.hueEntropy + ' · 계조 폭 ' + v.colors.spread + ' · 노이즈 σ' + v.colors.noise);
        L.push('- 시간대: ' + v.colors.timeRows.map(function (t) { return t.ko + ' ' + t.n + '장'; }).join(' · '));
        L.push('- 톤: 따뜻함 ' + v.colors.warm + ' · 차가움 ' + v.colors.cool + ' · 중립 ' + v.colors.neut + ' · 로우키 ' + v.colors.lowKey + ' · 하이키 ' + v.colors.highKey);
      }
      v.colorAdvice.forEach(function (a) { L.push('- ' + a.replace(/^◆\s*/, '')); });
      L.push('- ' + v.localNote);
      L.push('');
      L.push('## 10. 맞춤 학습 자료 & 성장 로드맵');
      v.learnKeys.forEach(function (k) {
        var LL = LEARNING[k]; if (!LL) return;
        L.push('### ' + LL.title);
        LL.books.forEach(function (b) { L.push('- 책: ' + b); });
        LL.shooters.forEach(function (b) { L.push('- 사진가·사진집: ' + b); });
        L.push('- 이론: ' + LL.theory);
        L.push('- 실습: ' + LL.drill);
      });
      L.push('### 점수대별 로드맵 (현재: ' + v.stages[v.curStage].ko + ')');
      v.stages.forEach(function (st, i) { L.push('- ' + st.ko + ' (' + st.range + '점)' + (i === v.curStage ? ' ← 현재' : '') + ': ' + st.text); });
      L.push('');
    }
    L.push('---');
    L.push('Photoselector v17 · 인간 시각 평가 엔진 v8 · ' + new Date(m.generatedAt).toLocaleString('ko-KR'));
    return L.join('\n') + '\n';
  }

  function buildTxt() {
    return buildMarkdown().replace(/^#+\s*/gm, '').replace(/\*\*/g, '').replace(/\|/g, ' ').replace(/- \[ \]/g, '[ ]');
  }

  function copyText(txt) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(txt).then(function () { return true; }).catch(function () { return fallbackCopy(txt); });
    }
    return Promise.resolve(fallbackCopy(txt));
  }
  function fallbackCopy(txt) {
    try {
      var ta = document.createElement('textarea');
      ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); var ok = document.execCommand('copy');
      document.body.removeChild(ta); return ok;
    } catch (e) { return false; }
  }
  function showTextFallback(md) {
    var box = $('rpRawBox'), out = $('rpTextOut');
    if (!box || !out) { toast('복사가 막힌 화면입니다 — MD 다운로드를 사용하세요'); return; }
    out.textContent = md;
    box.open = true;
    try { box.scrollIntoView({ block: 'start' }); } catch (e) {}
    try {
      var r = document.createRange(); r.selectNodeContents(out);
      var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
    } catch (e2) {}
    toast('복사가 막힌 화면이라 리포트 텍스트를 펼쳤어요 — 길게 눌러 복사하세요');
  }
  function downloadText(filename, text) {
    try {
      var blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = filename; a.style.display = 'none';
      document.body.appendChild(a); a.click();
      setTimeout(function () { try { URL.revokeObjectURL(url); document.body.removeChild(a); } catch (e) {} }, 800);
      return true;
    } catch (e) { return false; }
  }
  function toast(msg) {
    if (root.PSApp && root.PSApp.toast) { try { root.PSApp.toast(msg); return; } catch (e) {} }
    if (st.toastFn) { try { st.toastFn(msg); } catch (e2) {} }
  }

  function bind() {
    var d = st.dom;
    if (d.rpCopyMd) d.rpCopyMd.addEventListener('click', function () {
      var md = buildMarkdown();
      copyText(md).then(function (ok) {
        if (ok) { toast('Markdown 리포트를 복사했어요'); return; }
        // 미니앱/WebView 등 클립보드가 막힌 화면: selectable 텍스트를 펼쳐 길게 눌러 복사하게 함
        showTextFallback(md);
      });
    });
    if (d.rpDownMd) d.rpDownMd.addEventListener('click', function () {
      downloadText('포토셀렉터_종합성장보고서_v17.md', buildMarkdown()); toast('Markdown 리포트 파일을 내보냈어요');
    });
    if (d.rpDownTxt) d.rpDownTxt.addEventListener('click', function () {
      downloadText('포토셀렉터_종합성장보고서_v17.txt', buildTxt()); toast('TXT 리포트 파일을 내보냈어요');
    });
    if (d.rpPrint) d.rpPrint.addEventListener('click', function () {
      document.body.classList.add('rp-printing');
      var clean = function () { document.body.classList.remove('rp-printing'); window.removeEventListener('afterprint', clean); };
      window.addEventListener('afterprint', clean);
      toast('인쇄 창에서 “PDF로 저장”을 고르면 보고서를 PDF로 보관할 수 있어요');
      setTimeout(function () { try { window.print(); } catch (eP) { clean(); } }, 60);
    });
  }

  var api = {
    init: function (opts) {
      if (st.inited) return;
      st.inited = true;
      if (opts && opts.toast) st.toastFn = opts.toast;
      ['viewReport', 'rpSub', 'rpKpi', 'rpPotential', 'rpStrengthWeak', 'rpGenre', 'rpFocal', 'rpComp', 'rpColor', 'rpRoadmap', 'rpMissions', 'rpLearning', 'rpGrowth', 'rpFoot', 'rpCopyMd', 'rpDownMd', 'rpDownTxt', 'rpPrint', 'rpRawBox', 'rpTextOut'].forEach(function (id) { st.dom[id] = $(id); });
      bind();
      try { buildModel(); renderKpi(st.built); } catch (e0) {}
    },
    onShow: function () { try { renderAll(); } catch (e) { if (root.console) console.warn('report render failed', e); } },
    refresh: function () { if (st.inited) { try { renderAll(); } catch (e1) {} } },
    buildModel: buildModel,
    buildMarkdown: buildMarkdown,
    buildTxt: buildTxt,
    setMissionDone: setMissionDone,
    getMissionDone: getMissionDone,
    _state: st
  };
  root.PSReport = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
