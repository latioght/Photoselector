/* PhotoCritique (v17) — 사진 1장 구조화 AI 전문가 비평 카드
 * - 엔진 v8 점수(6지표)·raw 세부 지표(노출/화이트밸런스/색감/구도 30지표/인간 시각)·온디바이스 AI
 *   (YuNet 얼굴 · NanoDet 객체 · MobileNetV3 장면 · SegFormer-B0 ADE20K/U2NetP 세그멘테이션) · EXIF를 묶어
 *   "핵심 1줄 진단 + 잘된 점 2~3 + 아쉬운 점 2~3 + 항목별 5진단 + 바로 적용 가능한 수치 보정 레시피"를 만든다.
 * - 수치 레시피는 PSProDevelop.diagnose( ) 가 계산한 실제 파라미터(노출 EV·하이라이트·대비·WB·채도·선명도·LUT·수평)를
 *   그대로 보여 주고, "Auto-Develop 적용" 버튼이 같은 값을 현상 패널에 넣어 재계산한다(가짜 수치 0).
 * - 순수 계산은 build(ctx), 화면 출력은 render(el, ctx). 외부 요청 없음. */
(function (root) {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function num(v, d) { v = Number(v); return isFinite(v) ? v : (d == null ? 0 : d); }
  function r0(v) { return Math.round(num(v)); }
  function r1(v) { return Math.round(num(v) * 10) / 10; }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function pct(v) { return Math.round(num(v) * 100) + '%'; }

  var GENRE_KO = { portrait: '인물', landscape: '풍경', night: '야경', astro: '천체', arch: '건축·실내', food: '음식', macro: '접사·정물', street: '거리·스냅' };

  function focalRange(f) {
    f = num(f, 0);
    if (!f) return null;
    if (f < 24) return { key: 'ufw', ko: '초광각', tip: '가까운 것으로 과감히 다가가 넓은 공간감을 담아보세요' };
    if (f < 35) return { key: 'w', ko: '광각', tip: '리딩라인과 전경을 함께 담으면 깊이가 살아요' };
    if (f < 70) return { key: 'std', ko: '표준', tip: '눈으로 보는 느낌과 가장 가까워 일상·인물에 두루 좋아요' };
    if (f < 135) return { key: 'st', ko: '준망원', tip: '배경을 압축하고 피사체를 떼어내기 좋아요' };
    if (f < 300) return { key: 't', ko: '망원', tip: '멀리 있는 피사체·압축 풍경에 강해요' };
    return { key: 'ut', ko: '초망원', tip: '얕은 화각으로 디테일을 크게 담아요' };
  }

  function gearComment(ctx) {
    var exif = ctx.exif || (ctx.raw && ctx.raw.exif) || null;
    if (!exif || !exif.found) return { text: 'EXIF 촬영 정보가 없는 사진이에요(스크린샷·편집본 등) — 화각·장비 코멘트는 EXIF가 있는 원본에서 정확해집니다.', focal: null };
    var f35 = num(exif.focalLength35, 0) || num(exif.focalLength, 0);
    var fr = focalRange(f35);
    var bits = [];
    var cam = [exif.make, exif.model].filter(Boolean).join(' ').trim();
    if (cam) bits.push(cam);
    if (exif.lens) bits.push(exif.lens);
    if (f35) bits.push(f35 + 'mm' + (exif.focalLength35 ? ' (35mm 환산)' : ''));
    if (exif.fNumber) bits.push('f/' + exif.fNumber);
    if (exif.exposureTime) bits.push(exif.exposureTime >= 1 ? exif.exposureTime + 's' : '1/' + Math.round(1 / exif.exposureTime) + 's');
    if (exif.iso) bits.push('ISO ' + exif.iso);
    var text = bits.length ? bits.join(' · ') : 'EXIF 있음';
    if (fr) text += ' — ' + fr.ko + ' 화각대예요. ' + fr.tip + '.';
    // 조리개·셔터 조언
    if (exif.fNumber && exif.fNumber <= 2.2) text += ' 조리개를 크게 열어 배경 분리에 유리한 세팅이에요.';
    else if (exif.fNumber && exif.fNumber >= 8) text += ' 조리개를 조여 화각 전체의 선명도를 노린 세팅이에요.';
    if (exif.exposureTime && exif.exposureTime > 0 && exif.exposureTime < 1 / 60 && !exif.iso) text += ' 느린 셔터라 삼각대·손떨림 보정을 확인해 보세요.';
    if (exif.iso && exif.iso >= 3200) text += ' 고감도 ISO라 암부 노이즈를 한 스톱 낮춰볼 여지가 있어요.';
    return { text: text, focal: f35 || null, range: fr ? fr.ko : null };
  }

  function build(ctx) {
    var sc = ctx.scores || {};
    var raw = ctx.raw || {};
    var ex = raw.exposure || {};
    var wb = raw.wb || {};
    var co = raw.color || {};
    var vis = raw.vision || {};
    var hum = vis.human || {};
    var ton = vis.tonal || {};
    var sal = vis.saliency || {};
    var vcol = vis.color || {};
    var c30 = raw.comp30 || {};
    var bk = c30.byKey || {};
    var st = raw.sharp || {};
    var genre = ctx.genre || sc.genre || 'street';
    var aiV = (ctx.aiVision && ctx.aiVision.ok) ? ctx.aiVision : ((raw.aiVision && raw.aiVision.ok) ? raw.aiVision : null);
    var aiF = raw.aiFace || null;
    var seg = ctx.aiSeg || raw.aiSeg || null;
    var total = r0(sc.total);
    var grade = sc.grade || (root.PhotoEngine && root.PhotoEngine.gradeOf ? root.PhotoEngine.gradeOf(total) : 'D');
    var gi = (root.PhotoEngine && root.PhotoEngine.gradeInfo) ? root.PhotoEngine.gradeInfo(grade) : { title: '' };

    /* ---------- 항목별 5진단 ---------- */
    var aspects = [];

    // 1) 구도·시선 유도
    var comp = r0(sc.composition);
    var compBits = [];
    if (c30.structure != null) compBits.push('구조 ' + c30.structure + ' · 균형 ' + c30.balance + ' · 정리 ' + c30.hygiene + ' · 여백 ' + c30.space);
    if (vis.tilt && vis.tilt.axis && vis.tilt.axis !== 'none' && num(vis.tilt.deg) >= 0.5) compBits.push('기울기 ' + r1(vis.tilt.deg) + '°');
    if (hum.gazeScore != null) compBits.push('시선 유도 ' + r0(hum.gazeScore) + '점');
    if (c30.improvements && c30.improvements.length) compBits.push('보완 지표: ' + c30.improvements.slice(0, 2).map(function (it) { return it.label + ' ' + r0(it.score); }).join(', '));
    var compNote = compBits.join(' · ') || '구도 30지표 데이터가 없어 점수만 표시합니다.';
    if (comp < 62) compNote += '. 주 피사체를 3분할 교점이나 황금비 지점에 두고 수평을 맞춰 보세요.';
    else if (comp >= 82) compNote += '. 구도 축이 뚜렷해 시선이 주제로 자연스럽게 모입니다.';
    aspects.push({ key: 'comp', label: '구도·시선 유도', score: comp, note: compNote });

    // 2) 노출·DR
    var expScore = r0(sc.exposure);
    var expBits = [];
    if (ex.mean) expBits.push('평균 밝기 ' + r0(ex.mean));
    expBits.push('하이라이트 날림 ' + r1(num(ex.clipHi) * 100) + '% · 섀도우 뭉개짐 ' + r1(num(ex.clipLo) * 100) + '%');
    if (ton.drStops != null) expBits.push('Dynamic Range ' + r1(ton.drStops) + '스톱');
    if (ex.spread != null) expBits.push('계조 폭 ' + r1(ex.spread));
    if (ex.noiseSigma != null) expBits.push('노이즈 σ' + r1(ex.noiseSigma));
    var expNote = expBits.join(' · ');
    if (expScore < 62) expNote += '. 하이라이트를 살리고(노출 −0.3~0.7EV) 섀도우를 들어 올려 보세요.';
    else if (expScore >= 82) expNote += '. 밝기와 계조가 안정적이라 톤 조정 여지가 넓어요.';
    aspects.push({ key: 'exposure', label: '노출·DR', score: expScore, note: expNote });

    // 3) 색감·화이트밸런스
    var colorScore = r0(sc.color), wbScore = r0(sc.wb);
    var cwbScore = Math.round((colorScore + wbScore) / 2);
    var colBits = [];
    colBits.push('색감 ' + colorScore + '점 · WB ' + wbScore + '점');
    if (co.oversatPct != null) colBits.push('과포화 ' + r1(num(co.oversatPct) * 100) + '%');
    if (wb.rbDev != null) colBits.push('색캐스트 R−B ' + (num(wb.rbDev) >= 0 ? '+' : '') + (num(wb.rbDev) * 100).toFixed(1));
    if (vcol.harmonyScore != null) colBits.push('색조 조화 ' + r0(vcol.harmonyScore));
    if (hum.colorMood && hum.colorMood.timeBand && hum.colorMood.timeBand !== 'unknown') {
      var tb = { day: '주간', golden: '골든아워', blue: '블루아워', night: '야간' }[hum.colorMood.timeBand] || hum.colorMood.timeBand;
      colBits.push('시간대 ' + tb);
    }
    var colNote = colBits.join(' · ');
    if (cwbScore < 62) colNote += '. 색온도·틴트를 캐스트 반대 방향으로 옮기고 채도를 −10~15로 정리해 보세요.';
    else if (cwbScore >= 82) colNote += '. 색온도와 채도가 장면과 잘 어울려요.';
    aspects.push({ key: 'color', label: '색감·화이트밸런스', score: cwbScore, note: colNote });

    // 4) 초점·피사체 분리
    var sharpScore = r0(sc.sharp);
    var sepBits = [];
    if (sal.sepRatio != null) sepBits.push('피사체 분리도 ' + r1(sal.sepRatio) + '배');
    if (st.bokeh != null) sepBits.push('보케 ' + r1(st.bokeh));
    if (aiV) {
      if (aiV.mainObjects && aiV.mainObjects.length) sepBits.push('객체 ' + aiV.mainObjects.slice(0, 3).map(function (o) { return (o.labelKo || o.label) + (o.count > 1 ? '×' + o.count : ''); }).join(', '));
      if (aiV.persons) sepBits.push('인물 ' + aiV.persons + '명');
      if (aiV.occupancy != null) sepBits.push('화면 점유율 ' + aiV.occupancy + '%');
    }
    if (aiF && aiF.ok) sepBits.push('YuNet 얼굴 ' + (aiF.count || 0) + '명');
    if (seg && seg.ok) sepBits.push('세그멘테이션 피사체 ' + seg.subjectPct + '% · 하늘 ' + seg.skyPct + '%');
    var sharpNote = sepBits.join(' · ') || '확장 지표 없음';
    if (sharpScore < 62) sharpNote += '. 1/초점거리 이상 셔터로 2컷 이상 찍고, 1:1 확대로 핀을 확인하세요.';
    else if (sharpScore >= 82) sharpNote += '. 주 피사체에 핀이 정확히 들어갔어요.';
    aspects.push({ key: 'sharp', label: '초점·피사체 분리', score: sharpScore, note: sharpNote });

    // 5) 화각·장비
    var gc = gearComment(ctx);
    aspects.push({ key: 'gear', label: '화각·장비', score: null, note: gc.text });

    /* ---------- 잘된 점 / 아쉬운 점 ---------- */
    var strengths = [];
    var expert = ctx.expert || sc.expert || null;
    if (expert && Array.isArray(expert.strengths)) expert.strengths.forEach(function (s) { if (strengths.length < 3 && s) strengths.push(String(s)); });
    function pushUnique(arr, line, max) {
      if (!line || arr.length >= max) return;
      var key = String(line).slice(0, 16);
      if (arr.some(function (x) { return String(x).slice(0, 16) === key; })) return;
      arr.push(line);
    }
    if (sc.sharp >= 80) pushUnique(strengths, '초점·선명도 ' + sharpScore + '점 — 주 피사체의 핀이 정확하고 디테일이 살아 있어요.', 3);
    if (sc.exposure >= 80) pushUnique(strengths, '노출·DR ' + expScore + '점 — 밝기와 계조가 안정적이에요 (하이라이트 날림 ' + r1(num(ex.clipHi) * 100) + '%, DR ' + r1(num(ton.drStops, 0)) + '스톱).', 3);
    if (cwbScore >= 80) pushUnique(strengths, '색감·WB ' + cwbScore + '점 — 색온도와 채도가 장면 분위기와 잘 맞아요.', 3);
    if (comp >= 80) pushUnique(strengths, '구도 ' + comp + '점 — ' + (c30.strengths && c30.strengths[0] ? c30.strengths[0].label + ' ' + r0(c30.strengths[0].score) + '점이 특히 좋아요.' : '구도 축이 안정적이에요.'), 3);
    if (aiV && aiV.balance != null && aiV.balance >= 75) pushUnique(strengths, '인물·주제 구도 균형 ' + aiV.balance + '점 — 무게중심이 3분할·중앙에 잘 놓였어요.', 3);
    if (seg && seg.ok && seg.skyPct >= 15) pushUnique(strengths, '하늘 영역 ' + seg.skyPct + '%가 화면에 포함되어 있어 하늘 마스크로 부분 보정하기 좋아요.', 3);
    if (!strengths.length) strengths.push('점수가 낮은 컷이지만 기록이 남아 있어 다음 촬영에서 충분히 개선할 수 있어요.');

    var weaknesses = [];
    var recipe = ctx.recipe || [];
    recipe.slice(0, 3).forEach(function (r) { if (r && r.title) pushUnique(weaknesses, r.title + ' — ' + (r.action || ''), 3); });
    if (expert && Array.isArray(expert.fixes)) expert.fixes.forEach(function (f) { pushUnique(weaknesses, String(f).replace(/^\d+\.\s*/, ''), 3); });
    if (comp < 62) pushUnique(weaknesses, '구도 ' + comp + '점 — 피사체를 3분할 교점/황금비에 두고 수평을 맞춰 보세요.', 3);
    if (expScore < 62) pushUnique(weaknesses, '노출 ' + expScore + '점 — 하이라이트 날림 ' + r1(num(ex.clipHi) * 100) + '% / 섀도우 ' + r1(num(ex.clipLo) * 100) + '%를 조정하세요.', 3);
    if (sharpScore < 62) pushUnique(weaknesses, '초점 ' + sharpScore + '점 — 셔터를 2배 빠르게 하고 초점 영역을 주 피사체에 고정하세요.', 3);
    if (cwbScore < 62) pushUnique(weaknesses, '색감·WB ' + cwbScore + '점 — 과포화 ' + r1(num(co.oversatPct) * 100) + '%를 낮추고 색온도를 보정하세요.', 3);
    if (!weaknesses.length) weaknesses.push('눈에 띄게 부족한 항목이 없어요 — 지금의 구도·빛을 한 단계 더 다듬어 보세요.');

    /* ---------- 수치 보정 레시피 (Auto-Develop 와 같은 진단값) ---------- */
    var steps = [];
    var autoSummary = '';
    if (root.PSProDevelop && root.PSProDevelop.diagnose) {
      try {
        var A = root.PSProDevelop.diagnose({ scores: sc, raw: raw });
        autoSummary = A.summary || '';
        (A.items || []).forEach(function (it) {
          if (it.on && it.value) steps.push({ label: it.label, value: String(it.value), reason: it.reason || '' });
        });
      } catch (eA) { autoSummary = ''; }
    }
    if (!steps.length) steps.push({ label: '자동 보정', value: '이미 균형이 잘 잡혀 추가 보정 불필요', reason: '' });

    /* ---------- 핵심 1줄 진단 ---------- */
    var topStrong = (expert && expert.strengths && expert.strengths[0]) ? String(expert.strengths[0]).split(' — ')[0] : (strengths[0] || '').split(' — ')[0];
    var topWeak = (recipe[0] && recipe[0].title) ? recipe[0].title : (weaknesses[0] || '').split(' — ')[0];
    var headline = grade + '등급 ' + total + '점' + (gi.title ? ' (' + gi.title + ')' : '') + ' — ';
    if (topStrong && topWeak) headline += topStrong + '은 살아 있고, ' + topWeak + '을 먼저 고치면 가장 크게 올라갑니다.';
    else if (topWeak) headline += topWeak + '을 먼저 고쳐 보세요.';
    else headline += topStrong ? topStrong + '이 강점이에요.' : '전체적으로 균형 잡힌 컷이에요.';

    // 세그멘테이션 요약 문장
    var segText = '';
    if (seg && seg.ok) {
      var topSeg = (seg.top || []).slice(0, 4).map(function (t) { return t.ko + ' ' + t.pct + '%'; }).join(' · ');
      segText = '세그멘테이션(SegFormer-B0 ADE20K + U2NetP): ' + topSeg + ' — 주 피사체 ' + seg.subjectPct + '%, 하늘 ' + seg.skyPct + '%' + (seg.ms ? ' · ' + seg.ms.total + 'ms' : '');
    } else {
      segText = '세그멘테이션 미계산 — 현상 → 마스크 탭의 “세그멘테이션 계산”을 누르면 피사체·배경·하늘 점유율과 자동 마스크를 쓸 수 있어요.';
    }

    return {
      id: ctx.id || '', total: total, grade: grade, genre: genre, genreKo: GENRE_KO[genre] || genre,
      headline: headline, strengths: strengths.slice(0, 3), weaknesses: weaknesses.slice(0, 3),
      aspects: aspects, steps: steps, autoSummary: autoSummary, segText: segText,
      focal: gc.focal, focalRange: gc.range || null
    };
  }

  function render(el, ctx) {
    if (!el) return null;
    var m = build(ctx);
    var h = '';
    h += '<div class="dc-head"><span class="dc-title">AI 전문가 비평</span>' +
      '<span class="dc-badge">' + esc(m.genreKo) + ' · ' + m.grade + ' ' + m.total + '점</span>' +
      '<span class="dc-badge muted">온디바이스 분석 v17</span></div>';
    h += '<p class="dc-headline">' + esc(m.headline) + '</p>';
    h += '<div class="dc-cols">';
    h += '<div class="dc-col good"><h4>잘된 점</h4><ul>' + m.strengths.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ul></div>';
    h += '<div class="dc-col bad"><h4>아쉬운 점 · 개선 포인트</h4><ul>' + m.weaknesses.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ul></div>';
    h += '</div>';
    h += '<div class="dc-aspects" aria-label="항목별 진단">';
    m.aspects.forEach(function (a) {
      var has = a.score != null;
      var v = has ? clamp(a.score, 0, 100) : 0;
      var cls = !has ? '' : (v >= 80 ? '' : (v >= 58 ? ' mid' : ' low'));
      h += '<div class="dc-aspect"><span class="dca-l">' + esc(a.label) + '</span>' +
        '<span class="dca-bar" aria-hidden="true">' + (has ? '<span class="dca-fill' + cls + '" style="display:block;width:' + Math.max(2, v) + '%"></span>' : '') + '</span>' +
        '<span class="dca-n mono">' + (has ? r0(v) : '—') + '</span>' +
        '<span class="dc-aspect-note">' + esc(a.note) + '</span></div>';
    });
    h += '</div>';
    h += '<div class="dc-recipe"><h4>바로 적용 가능한 수치 보정 레시피</h4><div class="dc-recipe-list">';
    m.steps.forEach(function (s) { h += '<span class="dc-step"><b>' + esc(s.label) + '</b> ' + esc(s.value) + '</span>'; });
    h += '</div><div class="dc-apply">' +
      '<button type="button" class="btn btn-sm btn-primary" id="dcApply">Auto-Develop 적용</button>' +
      '<span class="dc-apply-note">현상 패널에 같은 값을 넣고 보정 후 예상 점수를 다시 계산합니다 · 원본은 보존</span>' +
      '</div></div>';
    h += '<p class="dc-seg">' + esc(m.segText) + '</p>';
    el.innerHTML = h;

    var btn = el.querySelector('#dcApply');
    if (btn) btn.addEventListener('click', function () {
      var ok = false;
      if (root.PSProDevelop && root.PSProDevelop.applyRecipeFromCritique) ok = root.PSProDevelop.applyRecipeFromCritique();
      if (root.PSApp && root.PSApp.toast) root.PSApp.toast(ok ? 'AI 비평 레시피를 현상 패널에 적용했어요 — 슬라이더로 미세 조정하세요' : '먼저 사진을 열어 주세요');
      var panel = document.getElementById('lrTonePanel');
      if (panel && ok) { try { panel.scrollIntoView({ block: 'nearest' }); } catch (e) {} }
    });
    return m;
  }

  root.PSCritique = { build: build, render: render, focalRange: focalRange, gearComment: gearComment };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.PSCritique;
})(typeof window !== 'undefined' ? window : globalThis);
