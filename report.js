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
  function toScaled(v0) { return r1(v0 * 3 - 100); }       // 0~100 → -100~200
  function to100(vs) { return r1((vs + 100) / 3); }        // -100~200 → 0~100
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
      var gain = Math.max(2, Math.round(it.maxGain * (0.30 + 0.70 * Math.min(1, eff / 0.40))));
      return { id: it.id, ko: it.ko, cnt: cnt, share: share, eff: eff, gain: gain, lo: Math.max(2, gain - 2), hi: gain + 2, action: it.action, why: it.why, mission: it.mission, maxGain: it.maxGain };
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
        return { key: k, label: labels[k], avg: r1(s / localN) };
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
        return { key: k, label: labels2[k], d: r1(m2 / a2.length - m1 / a1.length) };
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
    st.built = model;
    return model;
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
        '<div class="rp-kpi-score"><span class="rp-kpi-num">' + f1(m.avg.v0) + '</span><span class="rp-kpi-unit">/ 100점</span>' +
          '<span class="rp-kpi-scale mono">-100~200 환산 ' + fSigned(m.avg.s) + '점</span></div>' +
        '<div class="rp-kpi-sub">' + (m.counts.insta ? ('@latioght ' + m.counts.insta + '장') : '인스타 시드 없음') + ' · ' + localTxt + ' · 분석 ' + m.counts.total + '장</div>' +
      '</div>' +
      '<div class="rp-kpi-cell"><span class="rp-k">최근 추세</span><span class="rp-v ' + dirCls + '">' + dirSym + ' ' + tr.dir + '</span>' +
        '<span class="rp-s mono">' + (tr.recentKeys && tr.recentKeys.length ? (tr.recentKeys[0] + '~' + tr.recentKeys[tr.recentKeys.length - 1] + ' 평균 ' + fSigned(tr.recentAvg) + ' · 직전 대비 ' + fSigned(tr.delta)) : '기간 데이터 부족') + '</span></div>' +
      '<div class="rp-kpi-cell"><span class="rp-k">상위 10% 기준</span><span class="rp-v mono">' + fSigned(m.p90) + '점</span>' +
        '<span class="rp-s mono">0~100 환산 ' + f1(m.p90_0) + '점 · 최고 ' + fSigned(m.maxS) + '점</span></div>' +
      '<div class="rp-kpi-cell"><span class="rp-k">인스타 723장 평균</span><span class="rp-v mono">' + (m.instaAvg ? fSigned(m.instaAvg.s) : '—') + '</span>' +
        '<span class="rp-s mono">' + (m.instaAvg ? ('0~100 환산 ' + f1(m.instaAvg.v0) + '점 · 최고 ' + fSigned(m.instaAvg.max)) : '시드 없음') + '</span></div>';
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
        if (mt.avg >= 70 || sCount === 0) {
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
    html += '<div class="rp-table-wrap"><table class="rp-table"><thead><tr><th>장면</th><th class="num">장수</th><th class="num">평균 0~100</th><th class="num">-100~200</th><th>가장 많이 깎이는 항목</th></tr></thead><tbody>';
    m.genreRows.forEach(function (g) {
      html += '<tr><td><b>' + esc(g.name) + '</b></td><td class="num mono">' + g.n + '</td><td class="num mono">' + f1(g.avg0) + '</td><td class="num mono">' + fSigned(g.avgS) + '</td>' +
        '<td>' + esc(g.topIssue) + (g.topIssueN ? ' <span class="rp-note mono">' + g.topIssueN + '장 · ' + pctTxt(g.topIssuePct) + '</span>' : '') + '</td></tr>' +
        '<tr class="rp-setting-row"><td colspan="5"><span class="rp-k">추천 카메라 세팅</span> <span class="mono">' + esc(g.setting) + '</span></td></tr>';
    });
    if (!m.genreRows.length) html += '<tr><td colspan="5" class="rp-note">데이터가 없습니다.</td></tr>';
    html += '</tbody></table></div>';
    el.innerHTML = html;
  }

  function renderRoadmap(m) {
    var el = $('rpRoadmap'); if (!el) return;
    var html = '<div class="lr-card-head"><h3>점수 향상 로드맵</h3><span class="lr-tag">실데이터 기반 예상 상승폭</span></div>';
    html += '<p class="rp-headline">이 3가지만 고치면 <b>+' + m.totalGain + '점</b></p>';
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

  function renderFoot(m) {
    var el = $('rpFoot'); if (!el) return;
    var d = new Date(m.generatedAt);
    el.textContent = '기준: @latioght 인스타 ' + m.counts.insta + '장(' + (m.seedSource === 'cloud' ? '서버 DB' : '내장 시드') + ') + 내 사진 ' + m.counts.local + '장 · 생성 ' +
      d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) +
      ' · 점수는 0~100(내 사진 엔진 v8)과 -100~200(인스타 시계열)을 병기합니다.';
  }

  function renderAll() {
    var m = buildModel();
    renderKpi(m); renderStrengthWeak(m); renderGenre(m); renderRoadmap(m); renderMissions(m); renderGrowth(m); renderFoot(m);
    var tout = $('rpTextOut');
    if (tout) { try { tout.textContent = buildMarkdown(); } catch (eT) {} }
    var sub = $('rpSub');
    if (sub) sub.textContent = '@latioght 인스타 ' + m.counts.insta + '장 + 내 사진 ' + m.counts.local + '장 — 종합 진단 · 장면별 성적표 · 점수 향상 로드맵';
    return m;
  }

  /* ---------------- export ---------------- */
  function buildMarkdown() {
    var m = st.built || buildModel();
    var L = [];
    L.push('# Photoselector — 개선 리포트');
    L.push('');
    L.push('- 기준: @latioght 인스타 ' + m.counts.insta + '장 + 내 사진 ' + m.counts.local + '장 (총 ' + m.counts.total + '장)');
    L.push('- 종합 평균: ' + f1(m.avg.v0) + ' / 100점 (=-100~200 환산 ' + fSigned(m.avg.s) + '점)');
    L.push('- 최근 추세: ' + m.overallTrend.dir + (m.overallTrend.recentKeys && m.overallTrend.recentKeys.length ? (' (' + m.overallTrend.recentKeys[0] + '~' + m.overallTrend.recentKeys[m.overallTrend.recentKeys.length - 1] + ' 평균 ' + fSigned(m.overallTrend.recentAvg) + ', 직전 대비 ' + fSigned(m.overallTrend.delta) + ')') : ''));
    L.push('- 상위 10% 기준: ' + fSigned(m.p90) + '점 (0~100 환산 ' + f1(m.p90_0) + '점) · 최고 ' + fSigned(m.maxS) + '점');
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
    L.push('| 장면 | 장수 | 평균(0~100) | -100~200 | 가장 많이 깎이는 항목 | 추천 카메라 세팅 |');
    L.push('|---|---:|---:|---:|---|---|');
    m.genreRows.forEach(function (g) {
      L.push('| ' + g.name + ' | ' + g.n + ' | ' + f1(g.avg0) + ' | ' + fSigned(g.avgS) + ' | ' + g.topIssue + (g.topIssueN ? ' (' + g.topIssueN + '장 · ' + pctTxt(g.topIssuePct) + ')' : '') + ' | ' + g.setting + ' |');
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
    L.push('---');
    L.push('Photoselector v16 · 인간 시각 평가 엔진 v8 · ' + new Date(m.generatedAt).toLocaleString('ko-KR'));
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
      downloadText('포토셀렉터_개선리포트_v15.md', buildMarkdown()); toast('Markdown 리포트 파일을 내보냈어요');
    });
    if (d.rpDownTxt) d.rpDownTxt.addEventListener('click', function () {
      downloadText('포토셀렉터_개선리포트_v15.txt', buildTxt()); toast('TXT 리포트 파일을 내보냈어요');
    });
  }

  var api = {
    init: function (opts) {
      if (st.inited) return;
      st.inited = true;
      if (opts && opts.toast) st.toastFn = opts.toast;
      ['viewReport', 'rpSub', 'rpKpi', 'rpStrengthWeak', 'rpGenre', 'rpRoadmap', 'rpMissions', 'rpGrowth', 'rpFoot', 'rpCopyMd', 'rpDownMd', 'rpDownTxt', 'rpRawBox', 'rpTextOut'].forEach(function (id) { st.dom[id] = $(id); });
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
