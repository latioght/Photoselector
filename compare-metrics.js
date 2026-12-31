/* PhotoCompareMetrics (v16) — 확장 비교 지표 엔진 (온디바이스 · 순수 계산)
 * - 사진 1장의 raw(engine v8 + vision + aiFace + aiVision)에서 비교용 확장 지표를 뽑는다.
 *   · 피사체 분리도·보케(sepRatio · bokehQ · bokeh) / 미시 대비·텍스처 선예도(microContrast · edgeMean · subjectSharp)
 *   · 동적 범위 활용률(spread · clip 비율 · drStops) / 색조 조화도(harmonyScore) / 팔레트 엔트로피(hueEntropy)
 *   · 노이즈 억제(noiseSigma) / 화면 점유율·인물 수·주요 객체(NanoDet+MobileNetV3 aiVision) / 얼굴·구도 균형
 * - 상대 지표: 전체 순위 · 장르 평균 대비 백분위(%) · 연사/유사 컷 대비 Δ점 · 강점 차이(6지표 중 최대 ±Δ)
 * - compare(a, b, all): 두 사진을 항목별 {aNorm, bNorm(0~100 막대), aText, bText, win('a'|'b'|'tie'|'na'), delta} 로 돌려준다.
 *   루페(loupe.js)와 상세 화면(app.js)이 이 결과를 그대로 그린다. */
(function (root) {
  'use strict';

  var COMP_KEYS = ['sharp', 'exposure', 'composition', 'color', 'wb', 'mood'];
  var COMP_LABEL = { sharp: '초점', exposure: '노출', composition: '구도', color: '색감', wb: '화이트밸런스', mood: '분위기' };

  function num(v, d) { v = Number(v); return isFinite(v) ? v : (d == null ? 0 : d); }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function ramp(v, lo, hi) { return clamp((num(v) - lo) / (hi - lo) * 100, 0, 100); }
  function r0(v) { return Math.round(v); }
  function r1(v) { return Math.round(v * 10) / 10; }
  /* v18: 화면에 보이는 점수는 모두 -100~200 단일 체계 — 0~100 지표는 여기서 한 번만 변환한다. */
  function SS() { return (typeof root !== 'undefined' && root.PSScoreScale) ? root.PSScoreScale : null; }
  function SD0(v) { var sc = SS(); return sc ? sc.toDisplay(v) : Math.round(clamp(Number(v) || 0, 0, 100) * 3 - 100); }
  function SD1(v) { var sc = SS(); return sc ? sc.toDisplay1(v) : r1(clamp(Number(v) || 0, 0, 100) * 3 - 100); }

  /* 해밍 거리: hex 문자열(16자리 = 64bit) 또는 정수 */
  function hammingHex(a, b) {
    if (!a || !b) return 64;
    a = String(a); b = String(b);
    var n = Math.min(a.length, b.length), d = 0;
    for (var i = 0; i < n; i++) {
      var x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
      if (!isFinite(x)) continue;
      while (x) { d += x & 1; x >>= 1; }
    }
    return d + Math.abs(a.length - b.length) * 4;
  }

  function genreOf(meta) {
    if (!meta) return 'street';
    var sc = meta.scores || {};
    return sc.genre || (meta.raw && meta.raw.sceneAuto && meta.raw.sceneAuto.genre) || (meta.genre) || 'street';
  }

  /* 확장 지표 원시값 + 0~100 정규화 점수 */
  function extended(meta) {
    var raw = (meta && meta.raw) || {};
    var v = raw.vision || null;
    var sh = raw.sharp || {}, ex = raw.exposure || {}, co = raw.color || {};
    var ai = raw.aiVision || null;
    var face = raw.aiFace || null;
    var sal = (v && v.saliency) ? v.saliency : null;
    var tonal = (v && v.tonal) ? v.tonal : null;
    var vc = (v && v.color) ? v.color : null;

    // 1) 피사체 분리도·보케
    var sepRatio = sal && sal.sepRatio != null ? num(sal.sepRatio) : num(sh.bokeh);
    var separation = r0(clamp(
      (sal && sal.sepRatio != null ? ramp(sal.sepRatio, 1.0, 4.0) * 0.55 : 0) +
      ramp(sh.bokeh, 1.0, 5.0) * 0.30 +
      (sal && sal.bokehQ != null ? clamp(num(sal.bokehQ) * 100, 0, 100) * 0.15 : 0), 0, 100));

    // 2) 미시 대비·텍스처 선예도
    var micro = r0(clamp(
      ramp(sh.microContrast, 0.4, 5.5) * 0.45 +
      ramp(sh.edgeMean, 2, 15) * 0.25 +
      (sal && sal.subjectSharp != null ? ramp(sal.subjectSharp, 4, 30) : ramp(sh.lapBlend, 60, 520)) * 0.30, 0, 100));
    var microRaw = r1(num(sh.microContrast));

    // 3) 동적 범위 활용률: 실제로 쓴 계조 폭(p98-p02)에서 날림/뭉갬을 벌점, drStops(스톱) 보조
    var spread = ex.spread != null ? num(ex.spread) : clamp((num(ex.p98) - num(ex.p02)) / 255, 0, 1);
    var clipPen = clamp(num(ex.clipHi) * 2.2 + num(ex.clipLo) * 1.2, 0, 0.55);
    var drUse = r0(clamp(spread * 100 * (1 - clipPen) * 0.75 + (tonal && tonal.drStops != null ? clamp(num(tonal.drStops) / 10 * 100, 0, 100) * 0.25 : spread * 100 * 0.25), 0, 100));
    var drStops = tonal && tonal.drStops != null ? r1(num(tonal.drStops)) : null;

    // 4) 색조 조화도 / 5) 팔레트 엔트로피
    var hueEntropy = num(co.hueEntropy);
    var paletteEntropy = r0(clamp(hueEntropy / 3.3219 * 100, 0, 100));
    var harmony = vc && vc.harmonyScore != null ? r0(clamp(num(vc.harmonyScore), 0, 100)) : r0(paletteEntropy);

    // 6) 노이즈 추정치 σ(작을수록 좋음) → 억제 점수
    var noiseSigma = sh.noiseSigma != null ? num(sh.noiseSigma) : num(ex.noiseSigma);
    var noiseScore = r0(clamp(100 - noiseSigma * 10, 0, 100));

    // 7) 다중 객체·인물 인식 (NanoDet+MobileNetV3)
    var aiOk = !!(ai && ai.ok);
    var persons = aiOk ? num(ai.persons) : (face && face.ok ? num(face.count) : null);
    var occupancy = aiOk && ai.occupancy != null ? r0(clamp(num(ai.occupancy), 0, 100)) : null;
    var mainObjects = aiOk && Array.isArray(ai.mainObjects) ? ai.mainObjects : [];
    var objectsText = mainObjects.length
      ? mainObjects.slice(0, 3).map(function (o) { return (o.labelKo || o.label) + (o.count > 1 ? '×' + o.count : ''); }).join(', ')
      : (aiOk ? '검출 없음' : '—');
    var sceneTags = aiOk && Array.isArray(ai.sceneTags) ? ai.sceneTags : [];
    var sceneText = sceneTags.length ? sceneTags.slice(0, 2).map(function (t) { return t.tag; }).join(' · ') : '';

    // 8) 얼굴·구도 균형: 인물 무게중심(aiVision.balance) 또는 saliency anchorFit
    var balance = (aiOk && ai.balance != null) ? r0(clamp(num(ai.balance), 0, 100)) :
      (sal && sal.anchorFit != null ? r0(clamp(num(sal.anchorFit) * 100, 0, 100)) : null);

    var total0 = meta && meta.scores ? num(meta.scores.total) : 0;
    var total = SD1(total0);
    return {
      total: r1(total), total0: r1(total0), grade: meta && meta.scores ? meta.scores.grade : '', genre: genreOf(meta),
      separation: SD0(separation), sepRatio: r1(sepRatio),
      micro: SD0(micro), microRaw: microRaw,
      drUse: drUse, drStops: drStops,
      harmony: SD0(harmony), paletteEntropy: paletteEntropy,
      noiseScore: SD0(noiseScore), noiseSigma: r1(noiseSigma),
      persons: persons, occupancy: occupancy, objectsText: objectsText, mainObjects: mainObjects,
      sceneText: sceneText, balance: balance == null ? null : SD0(balance)
    };
  }

  /* 전체 사진 집합 기준 상대 지표: 전체 순위 · 장르 백분위 · 연사/유사 컷 Δ · 강점 차이 */
  function relatives(meta, all) {
    var list = Array.isArray(all) ? all : [];
    var ext = extended(meta);
    var g = ext.genre, total = ext.total;
    var lower = 0, sameGenre = 0, gSum = 0, gN = 0, allLower = 0;
    list.forEach(function (m) {
      var t = m && m.scores ? SD1(num(m.scores.total)) : -100;
      if (t < total) allLower++;
      if (genreOf(m) === g) {
        sameGenre++;
        if (t < total) lower++;
        gSum += t; gN++;
      }
    });
    var genreAvg = gN ? r1(gSum / gN) : total;
    var percentile = sameGenre > 1 ? Math.round(lower / (sameGenre - 1) * 100) : 50;
    var rank = (list.length - allLower) || 1;

    // 유사/연사 컷: 같은 연사 그룹(있다면) 안 최고 컷, 없으면 dHash 최근접
    var ref = null, refKind = 'none';
    if (meta && meta.burstGroup != null) {
      var members = list.filter(function (m) { return m && m.burstGroup === meta.burstGroup && m.id !== meta.id; });
      if (members.length) {
        members.sort(function (a, b) { return num(b.scores && b.scores.total) - num(a.scores && a.scores.total); });
        ref = members[0]; refKind = 'burst';
      }
    }
    if (!ref && meta && meta.raw && meta.raw.dhash) {
      var best = null, bestD = 999;
      list.forEach(function (m) {
        if (!m || m.id === meta.id || !m.raw || !m.raw.dhash) return;
        var d = hammingHex(meta.raw.dhash, m.raw.dhash);
        if (d < bestD) { bestD = d; best = m; }
      });
      if (best && bestD <= 16) { ref = best; refKind = 'similar'; ref.raw = best.raw; ref._d = bestD; }
    }
    var rel = { refKind: refKind, refId: ref ? ref.id : null, refName: ref ? (ref.name || '') : '', delta: null,
      strengthLabel: '', strengthDelta: null, weakLabel: '', weakDelta: null, similarDistance: ref && ref._d != null ? ref._d : null };
    if (ref && meta.scores && ref.scores) {
      rel.delta = r1(SD1(num(meta.scores.total)) - SD1(num(ref.scores.total)));
      var bestPos = null, bestNeg = null;
      COMP_KEYS.forEach(function (k) {
        var d = num(meta.scores[k]) - num(ref.scores[k]);
        if (!bestPos || d > bestPos.d) bestPos = { k: k, d: d };
        if (!bestNeg || d < bestNeg.d) bestNeg = { k: k, d: d };
      });
      if (bestPos && bestPos.d > 0) { rel.strengthLabel = COMP_LABEL[bestPos.k]; rel.strengthDelta = r1(bestPos.d * 3); }
      if (bestNeg && bestNeg.d < 0) { rel.weakLabel = COMP_LABEL[bestNeg.k]; rel.weakDelta = r1(Math.round(bestNeg.d * 3 * 10) / 10); }
    }
    return {
      rank: rank, count: list.length, percentile: percentile, genreCount: sameGenre,
      genreAvg: genreAvg, vsGenre: r1(total - genreAvg), rel: rel
    };
  }

  function row(key, label, aVal, bVal, aNorm, bNorm, higher, unit, aText, bText) {
    var win = 'na', delta = null;
    if (aVal != null && bVal != null && higher !== null) {
      delta = r1(num(aVal) - num(bVal));
      if (Math.abs(delta) < 0.05) win = 'tie';
      else win = (higher ? (delta > 0) : (delta < 0)) ? 'a' : 'b';
    } else if (aText != null || bText != null) {
      win = 'na';
    }
    return {
      key: key, label: label, unit: unit || '', higher: higher,
      aVal: aVal, bVal: bVal, aText: aText != null ? aText : (aVal != null ? String(aVal) : '—'), bText: bText != null ? bText : (bVal != null ? String(bVal) : '—'),
      aNorm: aNorm == null ? 0 : clamp(Math.round(aNorm), 0, 100), bNorm: bNorm == null ? 0 : clamp(Math.round(bNorm), 0, 100),
      win: win, delta: delta
    };
  }

  /* 두 사진 비교표: 항목별 막대(0~100) + 승패 배지 */
  function compare(aMeta, bMeta, all) {
    var a = extended(aMeta), b = extended(bMeta);
    var ra = relatives(aMeta, all), rb = relatives(bMeta, all);
    var rows = [];
    rows.push(row('total', '종합 점수', a.total, b.total, ramp(a.total, -100, 200), ramp(b.total, -100, 200), true, '점'));
    rows.push(row('separation', '피사체 분리도·보케', a.separation, b.separation, ramp(a.separation, -100, 200), ramp(b.separation, -100, 200), true, '점'));
    rows.push(row('micro', '미시 대비·텍스처 선예도', a.micro, b.micro, ramp(a.micro, -100, 200), ramp(b.micro, -100, 200), true, '점'));
    rows.push(row('drUse', '동적 범위 활용률', a.drUse, b.drUse, a.drUse, b.drUse, true, '%'));
    rows.push(row('harmony', '색조 조화도', a.harmony, b.harmony, ramp(a.harmony, -100, 200), ramp(b.harmony, -100, 200), true, '점'));
    rows.push(row('paletteEntropy', '팔레트 엔트로피', a.paletteEntropy, b.paletteEntropy, a.paletteEntropy, b.paletteEntropy, true, '%'));
    rows.push(row('noise', '노이즈 억제 (σ ' + a.noiseSigma + ' / ' + b.noiseSigma + ')', a.noiseScore, b.noiseScore, ramp(a.noiseScore, -100, 200), ramp(b.noiseScore, -100, 200), true, '점'));
    rows.push(row('occupancy', '화면 점유율', a.occupancy, b.occupancy, a.occupancy, b.occupancy, null, '%'));
    rows.push(row('persons', '인물 수', a.persons, b.persons, a.persons != null ? Math.min(100, a.persons * 25) : 0, b.persons != null ? Math.min(100, b.persons * 25) : 0, null, '명'));
    rows.push(row('balance', '얼굴·구도 균형', a.balance, b.balance, a.balance == null ? null : ramp(a.balance, -100, 200), b.balance == null ? null : ramp(b.balance, -100, 200), true, '점'));
    rows.push(row('objects', '주요 객체', null, null, null, null, null, '', a.objectsText, b.objectsText));
    rows.push(row('scene', '장면 태그', null, null, null, null, null, '', a.sceneText || '—', b.sceneText || '—'));
    rows.push(row('percentile', '장르 백분위', ra.percentile, rb.percentile, ra.percentile, rb.percentile, true, '%'));
    rows.push(row('rank', '전체 순위 (' + ra.count + '장)', ra.rank, rb.rank, ra.count ? (1 - (ra.rank - 1) / ra.count) * 100 : 0, rb.count ? (1 - (rb.rank - 1) / rb.count) * 100 : 0, false, '위'));
    rows.push(row('vsgenre', '장르 평균 대비 Δ', ra.vsGenre, rb.vsGenre, ramp(ra.vsGenre, -60, 60), ramp(rb.vsGenre, -60, 60), true, '점'));
    var raDelta = ra.rel.delta, rbDelta = rb.rel.delta;
    rows.push(row('relcut', ra.rel.refKind === 'burst' || rb.rel.refKind === 'burst' ? '연사 베스트 대비 Δ' : '유사 컷 대비 Δ',
      raDelta, rbDelta, raDelta != null ? ramp(raDelta, -60, 60) : null, rbDelta != null ? ramp(rbDelta, -60, 60) : null, true, '점'));
    return { a: a, b: b, relA: ra, relB: rb, rows: rows };
  }

  /* 상세 화면용 한 장 요약 (확장 지표 + 상대 지표) */
  function summary(meta, all) {
    var e = extended(meta);
    var r = relatives(meta, all);
    return { ext: e, rel: r };
  }

  root.PSCompareMetrics = {
    extended: extended, relatives: relatives, compare: compare, summary: summary,
    hammingHex: hammingHex, COMP_KEYS: COMP_KEYS, COMP_LABEL: COMP_LABEL
  };
})(window);
