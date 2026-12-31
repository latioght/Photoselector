/* PhotoStudio v4 — 멀티포토 합성 도구 (외부 라이브러리 0 · 전부 이 기기 안에서 계산)
 * v15: 도구 목록에 match · level · split · pack · portfolio · cr2 · insights 7종 추가(각 모듈이 ps-tool-shown 이벤트로 렌더).
 * v14: lut · contact · dof · print · recap · dup · event 7종 추가.
 * v13: 스튜디오 도구를 카테고리 3그룹(촬영 도구 · 편집·내보내기 · 분석·관리)으로 묶고, 신규 5종(장비 통계 · 여수 지도 ·
 *      골든아워 · 워터마크 내보내기 · 장비 로그) 패널을 연결한다. 커스터마이즈 초기화 버튼(exCustomReset)도 여기서 처리.
 * v12: 패널 목록을 TOOLS 로 일반화하고 새 모듈(필름 롤 · 천체 플래너 · 비교 루페 · 인스타 3×3 · XMP · 노출계 · 장비)을
 *      같은 스튜디오 탭에 연결한다. 노출계 → EXIF 프레임 값 전달(applyMeterFields)과
 *      필름 롤 → EXIF 프레임 일괄 연결(openExifForList)을 제공.
 * ① 장노출 스태킹: 평균(노이즈 저감) · 중앙값(움직이는 피사체 제거) · 최댓값(별궤적/빛 궤적)
 * ② 파노라마 합성(v11): 상·하·좌·우 전방향 2D(dx, dy) 다중 스케일 NCC 정렬 · 스패닝 트리 조립 ·
 *    2D 페더링(선형/코사인) · 노출 보정 · 빈 테두리 자동 크롭 · 타일 드래그/±px 미세 이동
 * ④ EXIF 프레임(v11): 인라인 벡터 브랜드 마크 14종 · 프리미엄 템플릿 6종 · 비율 5종 ·
 *    표시 정보 토글 · 여러 장 일괄 렌더링·저장(EXIF Frame 앨범/ZIP)
 * ③ 2.5D 3D 릴리프: 사진 → 높이맵 → Canvas 3D 뷰어(드래그 회전) + 유효한 OBJ 메쉬 내보내기
 *    (진짜 포토그래메트리 3D 스캔이 아님을 UI에 명시)
 * 순수 픽셀 함수는 window.PhotoStudio 로 노출해 테스트에서 직접 호출할 수 있다. */
(function () {
  'use strict';

  var VERSION = 15;
  var X = window.PhotoExif;
  var ZW = window.ZipWriter;

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function stamp() {
    var d = new Date();
    return '' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '_' + pad2(d.getHours()) + pad2(d.getMinutes());
  }
  function fmt1(v) { return (Math.round(v * 10) / 10).toFixed(1); }
  function fmt2(v) { return (Math.round(v * 100) / 100).toFixed(2); }
  function $(id) { return document.getElementById(id); }

  /* ================================================================== */
  /* ① 장노출 스태킹 — 순수 픽셀 함수                                    */
  /* ================================================================== */

  /* frames: [{w,h,data:Uint8ClampedArray}]  →  {w,h,data} */
  function stackFrames(frames, mode) {
    if (!frames || !frames.length) return null;
    var w = frames[0].w | 0, h = frames[0].h | 0, n = w * h;
    if (!w || !h) return null;
    var N = frames.length;
    var out = new Uint8ClampedArray(n * 4);
    var i, p;
    if (mode === 'lighten') {
      for (p = 0; p < n * 4; p += 4) {
        var mr = 0, mg = 0, mb = 0;
        for (i = 0; i < N; i++) {
          var dl = frames[i].data;
          if (dl[p] > mr) mr = dl[p];
          if (dl[p + 1] > mg) mg = dl[p + 1];
          if (dl[p + 2] > mb) mb = dl[p + 2];
        }
        out[p] = mr; out[p + 1] = mg; out[p + 2] = mb; out[p + 3] = 255;
      }
      return { w: w, h: h, data: out };
    }
    if (mode === 'median') {
      var half = N >> 1;
      var bufR = new Uint8Array(N), bufG = new Uint8Array(N), bufB = new Uint8Array(N);
      for (p = 0; p < n * 4; p += 4) {
        for (i = 0; i < N; i++) {
          var dm = frames[i].data;
          bufR[i] = dm[p]; bufG[i] = dm[p + 1]; bufB[i] = dm[p + 2];
        }
        bufR.sort(); bufG.sort(); bufB.sort();
        out[p] = bufR[half]; out[p + 1] = bufG[half]; out[p + 2] = bufB[half]; out[p + 3] = 255;
      }
      return { w: w, h: h, data: out };
    }
    // average
    for (p = 0; p < n * 4; p += 4) {
      var sr = 0, sg = 0, sb = 0;
      for (i = 0; i < N; i++) {
        var da = frames[i].data;
        sr += da[p]; sg += da[p + 1]; sb += da[p + 2];
      }
      out[p] = Math.round(sr / N); out[p + 1] = Math.round(sg / N); out[p + 2] = Math.round(sb / N); out[p + 3] = 255;
    }
    return { w: w, h: h, data: out };
  }

  /* 노출 보정 EV: RGB × 2^ev (클램프) */
  function applyEV(img, ev) {
    if (!img || !ev) return img;
    var m = Math.pow(2, ev);
    var d = img.data, len = d.length;
    for (var p = 0; p < len; p += 4) {
      var r = d[p] * m, g = d[p + 1] * m, b = d[p + 2] * m;
      d[p] = r > 255 ? 255 : (r < 0 ? 0 : r);
      d[p + 1] = g > 255 ? 255 : (g < 0 ? 0 : g);
      d[p + 2] = b > 255 ? 255 : (b < 0 ? 0 : b);
    }
    return img;
  }

  /* 평평한 영역의 이웃 차이로 노이즈 σ 추정 (노이즈 저감 검증용) */
  function noiseSigma(img) {
    var d = img.data, w = img.w, h = img.h;
    var sum = 0, cnt = 0;
    for (var y = 0; y < h; y += 2) {
      for (var x = 0; x < w - 1; x += 2) {
        var p = (y * w + x) * 4, q = p + 4;
        var d0 = Math.abs(d[p] - d[q]);
        if (d0 < 70) {
          var g1 = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
          var g2 = 0.299 * d[q] + 0.587 * d[q + 1] + 0.114 * d[q + 2];
          var dg = g1 - g2;
          sum += dg * dg; cnt++;
        }
      }
    }
    return cnt > 20 ? Math.sqrt(sum / (2 * cnt)) : 0;
  }

  function meanLuma(img) {
    var d = img.data, n = img.w * img.h, s = 0;
    for (var i = 0, p = 0; i < n; i++, p += 4) s += 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
    return n ? s / n : 0;
  }
  function brightCount(img, thr) {
    var d = img.data, n = img.w * img.h, c = 0;
    for (var i = 0, p = 0; i < n; i++, p += 4) {
      var y = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
      if (y >= thr) c++;
    }
    return c;
  }

  /* ================================================================== */
  /* ② 파노라마 — NCC 자동 정렬 + 페더링 합성                            */
  /* ================================================================== */

  function grayscale(img) {
    var w = img.w, h = img.h, d = img.data, g = new Float32Array(w * h);
    for (var i = 0, p = 0; i < w * h; i++, p += 4) g[i] = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
    return { w: w, h: h, g: g };
  }

  /* 두 그레이스케일 이미지(같은 높이)에서 겹침 비율(10~45%)과 세로 이동 dy를 탐색.
   * A의 오른쪽 ov 열 ↔ B의 왼쪽 ov 열을 B가 아래로 dy만큼 이동한 것으로 보고 NCC 최대화. */
  function findPairOffset(A, B, opts) {
    opts = opts || {};
    var minOv = opts.minOv != null ? opts.minOv : 0.10;
    var maxOv = opts.maxOv != null ? opts.maxOv : 0.45;
    var stepOv = opts.stepOv || 0.01;
    var wA = A.w, hA = A.h, wB = B.w, hB = B.h;
    var hMin = Math.min(hA, hB);
    var maxDy = opts.maxDy != null ? opts.maxDy : Math.max(2, Math.round(hMin * 0.08));
    var best = { overlapFrac: 0.3, dy: 0, ncc: -2, evals: 0 };
    var ag = A.g, bg = B.g;
    for (var f = minOv; f <= maxOv + 1e-9; f += stepOv) {
      var ov = Math.min(wA, wB, Math.max(4, Math.round(wA * f)));
      var sx = Math.max(1, Math.floor(ov / 64));
      var sy = Math.max(1, Math.floor(hMin / 48));
      for (var dy = -maxDy; dy <= maxDy; dy++) {
        var y0 = Math.max(0, dy), y1 = Math.min(hA, hB + dy);
        if (y1 - y0 < Math.max(6, hMin * 0.4)) continue;
        var n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
        for (var y = y0; y < y1; y += sy) {
          var rowA = y * wA + (wA - ov);
          var rowB = (y - dy) * wB;
          for (var x = 0; x < ov; x += sx) {
            var va = ag[rowA + x], vb = bg[rowB + x];
            sa += va; sb += vb; saa += va * va; sbb += vb * vb; sab += va * vb; n++;
          }
        }
        best.evals++;
        if (n < 12) continue;
        var cov = n * sab - sa * sb;
        var varA = n * saa - sa * sa, varB = n * sbb - sb * sb;
        var den = Math.sqrt(Math.max(1e-9, varA) * Math.max(1e-9, varB));
        var ncc = cov / den;
        if (ncc > best.ncc) best = { overlapFrac: Math.round(f * 1000) / 1000, dy: dy, ncc: Math.round(ncc * 10000) / 10000, evals: best.evals };
      }
    }
    return best;
  }

  /* 캔버스 프레임 배열([{canvas,w,h}])을 이어 붙여 새 캔버스를 돌려준다.
   * opts.matches: [{overlapFrac, dy}] (픽셀 단위 dy, 없으면 opts.overlap 사용)
   * opts.overlap: 수동 겹침 비율 덮어쓰기 (null이면 match 값)
   * opts.dy: 모든 이음매에 더할 세로 오프셋(px)
   * opts.crop: 상하 빈 검은 테두리 자동 크롭 */
  function stitchPanorama(frames, opts) {
    opts = opts || {};
    var n = frames.length;
    if (n < 2) return null;
    var matches = opts.matches || [];
    var pairs = [];
    var xPos = [0], yPos = [0];
    for (var i = 0; i < n - 1; i++) {
      var m = matches[i] || {};
      var ovFrac = (opts.overlap != null) ? opts.overlap : (m.overlapFrac != null ? m.overlapFrac : 0.3);
      var dy = (m.dyPx != null ? m.dyPx : 0) + (opts.dy || 0);
      var ovPx = Math.round(frames[i].w * ovFrac);
      ovPx = clamp(ovPx, 1, Math.min(frames[i].w, frames[i + 1].w) - 1);
      pairs.push({ overlapFrac: ovFrac, overlapPx: ovPx, dy: Math.round(dy) });
      xPos.push(xPos[i] + frames[i].w - ovPx);
      yPos.push(yPos[i] + Math.round(dy));
    }
    var minY = 0, maxY = 0, minX = 0, maxX = 0;
    for (i = 0; i < n; i++) {
      if (yPos[i] < minY) minY = yPos[i];
      if (yPos[i] + frames[i].h > maxY) maxY = yPos[i] + frames[i].h;
      if (xPos[i] < minX) minX = xPos[i];
      if (xPos[i] + frames[i].w > maxX) maxX = xPos[i] + frames[i].w;
    }
    var fullH = maxY - minY;
    var W = maxX - minX;
    var top = 0, bottom = fullH;
    if (opts.crop) {
      var interTop = -Infinity, interBottom = Infinity;
      for (i = 0; i < n; i++) {
        interTop = Math.max(interTop, yPos[i]);
        interBottom = Math.min(interBottom, yPos[i] + frames[i].h);
      }
      if (interBottom - interTop > Math.max(16, fullH * 0.4)) {
        top = interTop - minY;
        bottom = interBottom - minY;
      }
    }
    var outH = bottom - top;
    var out = document.createElement('canvas');
    out.width = W;
    out.height = outH;
    var ctx = out.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, outH);

    function drawFeathered(idx, shiftX, shiftY) {
      var fr = frames[idx];
      var offX = xPos[idx] - minX + shiftX;
      var offY = yPos[idx] - minY - top + shiftY;
      if (idx === 0) {
        ctx.drawImage(fr.canvas, offX, offY);
        return;
      }
      var tmp = document.createElement('canvas');
      tmp.width = fr.w; tmp.height = fr.h;
      var tctx = tmp.getContext('2d');
      tctx.drawImage(fr.canvas, 0, 0);
      var ov = pairs[idx - 1].overlapPx;
      if (ov > 0 && ov < fr.w) {
        tctx.globalCompositeOperation = 'destination-in';
        // destination-in은 캔버스 전체를 source 알파로 곱한다 — 한 번의 그라디언트로
        // [0, ov]에서 0→1, 그 뒤 [ov, w]는 1로 유지한다.
        var grad = tctx.createLinearGradient(0, 0, fr.w, 0);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(ov / fr.w, 'rgba(0,0,0,1)');
        grad.addColorStop(1, 'rgba(0,0,0,1)');
        tctx.fillStyle = grad;
        tctx.fillRect(0, 0, fr.w, fr.h);
        tctx.globalCompositeOperation = 'source-over';
      }
      ctx.drawImage(tmp, offX, offY);
    }
    for (i = 0; i < n; i++) drawFeathered(i, 0, 0);
    // outside the cropped band just clear (in case crop cut mid-overlap)
    return {
      canvas: out, width: W, height: outH, fullHeight: fullH, croppedTop: top,
      placements: frames.map(function (f, k) { return { x: xPos[k] - minX, y: yPos[k] - minY - top, w: f.w, h: f.h }; }),
      pairs: pairs
    };
  }

  /* ================================================================== */
  /* v11 ②-b 전방향 2D(상·하·좌·우) 파노라마 엔진                          */
  /*   · 4방향 겹침 다중 스케일 NCC 매칭 → (dx, dy) + 신뢰도               */
  /*   · Prim 최대 신뢰도 스패닝 트리로 글로벌 좌표계 조립(중앙 anchor)     */
  /*   · 2D 페더링(선형/코사인) · 노출·밝기 자동 보정 · 빈 테두리 자동 크롭  */
  /* ================================================================== */

  var PANO_LEVELS = [180, 480, 1200];
  var PANO_MIN_NCC = 0.42;

  function grayLevel(fr, maxSide) {
    var src = fr.canvas || fr;
    var sw = fr.w || src.width, sh = fr.h || src.height;
    var s = Math.min(1, maxSide / Math.max(sw, sh));
    var w = Math.max(12, Math.round(sw * s)), h = Math.max(12, Math.round(sh * s));
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, w, h);
    var id = ctx.getImageData(0, 0, w, h);
    c.width = 0; c.height = 0;
    return grayscale({ w: w, h: h, data: id.data });
  }

  /* 프레임 하나의 그레이 피라미드: [180, 480, 1200] + (충분히 크면) 원본 해상도 */
  function buildPanoPyramid(fr) {
    var pyr = PANO_LEVELS.map(function (side) { return grayLevel(fr, side); });
    var maxSide = Math.max(fr.w, fr.h);
    var last = pyr[pyr.length - 1];
    if (maxSide > Math.max(last.w, last.h) * 1.22) {
      pyr.push(grayLevel(fr, maxSide));
    }
    return pyr;
  }

  /* 레벨 좌표계에서 B 원점이 A 원점 기준 (dx, dy)일 때 겹침 영역의 정규화 상호상관(NCC) */
  function nccAt(a, b, dx, dy, cap) {
    var x0 = dx > 0 ? dx : 0, x1 = (dx + b.w < a.w) ? (dx + b.w) : a.w;
    var y0 = dy > 0 ? dy : 0, y1 = (dy + b.h < a.h) ? (dy + b.h) : a.h;
    var ow = x1 - x0, oh = y1 - y0;
    if (ow < 4 || oh < 4) return null;
    var area = ow * oh;
    var stride = Math.max(1, Math.floor(Math.sqrt(area / (cap || 800))));
    var n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
    var ag = a.g, bg = b.g, aw = a.w, bw = b.w;
    for (var y = y0; y < y1; y += stride) {
      var rowA = y * aw, rowB = (y - dy) * bw - dx;
      for (var x = x0; x < x1; x += stride) {
        var va = ag[rowA + x], vb = bg[rowB + x];
        sa += va; sb += vb; saa += va * va; sbb += vb * vb; sab += va * vb; n++;
      }
    }
    if (n < 16) return null;
    var varA = (saa / n) - (sa / n) * (sa / n), varB = (sbb / n) - (sb / n) * (sb / n);
    if (varA < 4 || varB < 4) return null;   // 평평한 영역은 신뢰 불가
    var cov = sab / n - (sa / n) * (sb / n);
    var ncc = cov / Math.sqrt(varA * varB);
    if (ncc > 1) ncc = 1; if (ncc < -1) ncc = -1;
    return { ncc: ncc, n: n, ow: ow, oh: oh };
  }

  /* 거친 탐색: dir 은 B가 A의 어느 쪽에 있는지 ('R','L','D','U') */
  function searchDirCoarse(a, b, dir, fMin, fMax) {
    fMin = fMin != null ? fMin : 0.10; fMax = fMax != null ? fMax : 0.47;
    var horiz = (dir === 'R' || dir === 'L');
    var base = horiz ? (dir === 'R' ? a.w : b.w) : (dir === 'D' ? a.h : b.h);
    var span = Math.round((horiz ? Math.min(a.h, b.h) : Math.min(a.w, b.w)) * 0.46);
    var pstep = Math.max(2, Math.round(span * 2 / 11));
    var ostep = Math.max(3, Math.round(base * 0.035));
    var ovMin = Math.max(6, Math.round(base * fMin)), ovMax = Math.max(ovMin, Math.round(base * fMax));
    var best = null;
    for (var ov = ovMin; ov <= ovMax; ov += ostep) {
      if (horiz) {
        var dx = dir === 'R' ? a.w - ov : -(b.w - ov);
        for (var dy = -span; dy <= span; dy += pstep) {
          var r = nccAt(a, b, dx, dy, 520);
          if (r && (!best || r.ncc > best.ncc)) best = { dx: dx, dy: dy, ncc: r.ncc, dir: dir };
        }
      } else {
        var dy2 = dir === 'D' ? a.h - ov : -(b.h - ov);
        for (var dx2 = -span; dx2 <= span; dx2 += pstep) {
          var r2 = nccAt(a, b, dx2, dy2, 520);
          if (r2 && (!best || r2.ncc > best.ncc)) best = { dx: dx2, dy: dy2, ncc: r2.ncc, dir: dir };
        }
      }
    }
    return best;
  }

  /* 같은 레벨에서 최적점 주변을 촘촘히 재탐색 */
  function searchDirAround(a, b, dir, center, dOv, dPerp) {
    var horiz = (dir === 'R' || dir === 'L');
    var base = horiz ? (dir === 'R' ? a.w : b.w) : (dir === 'D' ? a.h : b.h);
    var ovC = horiz ? (dir === 'R' ? a.w - center.dx : b.w + center.dx) : (dir === 'D' ? a.h - center.dy : b.h + center.dy);
    var ovStep = Math.max(2, Math.round(base * 0.02));
    var perpC = horiz ? center.dy : center.dx;
    var pstep = Math.max(1, Math.round(dPerp / 3));
    var best = null;
    for (var ov = ovC - dOv; ov <= ovC + dOv; ov += ovStep) {
      if (ov < 6) continue;
      if (horiz) {
        var dx = dir === 'R' ? a.w - ov : -(b.w - ov);
        for (var dy = perpC - dPerp; dy <= perpC + dPerp; dy += pstep) {
          var r = nccAt(a, b, dx, dy, 1500);
          if (r && (!best || r.ncc > best.ncc)) best = { dx: dx, dy: dy, ncc: r.ncc, dir: dir };
        }
      } else {
        var dy2 = dir === 'D' ? a.h - ov : -(b.h - ov);
        for (var dx2 = perpC - dPerp; dx2 <= perpC + dPerp; dx2 += pstep) {
          var r2 = nccAt(a, b, dx2, dy2, 1500);
          if (r2 && (!best || r2.ncc > best.ncc)) best = { dx: dx2, dy: dy2, ncc: r2.ncc, dir: dir };
        }
      }
    }
    return best;
  }

  function refineLocal(a, b, dx0, dy0, win) {
    var best = null;
    for (var oy = -win; oy <= win; oy++) {
      for (var ox = -win; ox <= win; ox++) {
        var r = nccAt(a, b, dx0 + ox, dy0 + oy, 2800);
        if (r && (!best || r.ncc > best.ncc)) best = { dx: dx0 + ox, dy: dy0 + oy, ncc: r.ncc };
      }
    }
    return best;
  }

  /* 두 프레임 피라미드의 최적 2D 오프셋. 반환 좌표는 가장 정밀한 레벨 좌표계. */
  function matchPair2D(pyrA, pyrB, dir) {
    var dirs = (dir && dir !== 'any') ? [dir] : ['R', 'L', 'D', 'U'];
    var last = pyrA.length - 1;
    var best = null;
    for (var d = 0; d < dirs.length; d++) {
      var dd = dirs[d];
      var A0 = pyrA[0], B0 = pyrB[0];
      var c = searchDirCoarse(A0, B0, dd);
      if (!c) continue;
      var base = (dd === 'R' || dd === 'L') ? (dd === 'R' ? A0.w : B0.w) : (dd === 'D' ? A0.h : B0.h);
      var span = Math.round((dd === 'R' || dd === 'L' ? Math.min(A0.h, B0.h) : Math.min(A0.w, B0.w)) * 0.46);
      var pstep = Math.max(2, Math.round(span * 2 / 11));
      var c2 = searchDirAround(A0, B0, dd, c, Math.max(3, Math.round(base * 0.045)), pstep + 2);
      var cur = c2 || c;
      for (var lv = 1; lv <= last; lv++) {
        var A = pyrA[lv - 1], B = pyrB[lv - 1], A2 = pyrA[lv], B2 = pyrB[lv];
        var nx = Math.round(cur.dx * (A2.w / A.w)), ny = Math.round(cur.dy * (A2.h / A.h));
        var rf = refineLocal(A2, B2, nx, ny, lv === last ? 3 : 5);
        if (!rf) break;
        cur = { dx: rf.dx, dy: rf.dy, ncc: rf.ncc };
      }
      if (!best || cur.ncc > best.ncc) best = { dx: cur.dx, dy: cur.dy, ncc: cur.ncc, dir: dd };
    }
    if (!best) return { ok: false, dx: 0, dy: 0, ncc: 0, dir: dirs[0] };
    return { ok: best.ncc >= PANO_MIN_NCC, dx: best.dx, dy: best.dy, ncc: Math.round(best.ncc * 10000) / 10000, dir: best.dir };
  }

  function overlapFraction(frA, frB, dx, dy) {
    var ox0 = Math.max(0, dx), ox1 = Math.min(frA.w, dx + frB.w);
    var oy0 = Math.max(0, dy), oy1 = Math.min(frA.h, dy + frB.h);
    if (ox1 <= ox0 || oy1 <= oy0) return 0;
    var area = (ox1 - ox0) * (oy1 - oy0);
    return area / Math.min(frA.w * frA.h, frB.w * frB.h);
  }

  function panoLayoutName(layout) {
    return ({ auto: '자동 2D', h: '가로(좌↔우)', v: '세로(상↕하)', grid2x2: '2×2 격자', grid3x2: '3×2 격자', free: '자유 배치' })[layout] || '자동 2D';
  }

  function finishPanoramaAlign(placements, tree, anchor, unplaced, layout, t0, edges) {
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    placements.forEach(function (p) {
      if (p.x < minX) minX = p.x; if (p.y < minY) minY = p.y;
      if (p.x + p.w > maxX) maxX = p.x + p.w; if (p.y + p.h > maxY) maxY = p.y + p.h;
    });
    var now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    return {
      layout: layout, anchor: anchor, placements: placements, tree: tree || [], unplaced: unplaced || [],
      edges: edges || [],
      bounds: { minX: minX, minY: minY, maxX: maxX, maxY: maxY, w: maxX - minX, h: maxY - minY },
      ms: Math.round(now - t0)
    };
  }

  /* v11 핵심: 전방향 2D 정렬
   * opts { layout: 'auto'|'h'|'v'|'grid2x2'|'grid3x2'|'free', anchor, freePos }
   * 반환 placements[x,y] 는 원본 픽셀 좌표(anchor 원점 기준). */
  function alignPanorama2D(frames, opts) {
    opts = opts || {};
    var layout = opts.layout || 'auto';
    var n = frames.length;
    var t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    if (n < 2) return null;
    var i, j;

    if (layout === 'free') {
      var freePos = opts.freePos;
      var pl = [], fx = 0, fy = 0, cols = Math.ceil(Math.sqrt(n));
      for (i = 0; i < n; i++) {
        var p = freePos && freePos[i] ? freePos[i] : { x: (i % cols) * Math.round(frames[i].w * 0.72), y: Math.floor(i / cols) * Math.round(frames[i].h * 0.72) };
        pl.push({ i: i, x: Math.round(p.x), y: Math.round(p.y), w: frames[i].w, h: frames[i].h });
      }
      return finishPanoramaAlign(pl, [], 0, [], layout, t0, []);
    }

    var pyramids = frames.map(function (fr) { return buildPanoPyramid(fr); });
    var cands = [];
    if (layout === 'h') {
      for (i = 0; i < n - 1; i++) cands.push({ a: i, b: i + 1, dir: 'R' });
    } else if (layout === 'v') {
      for (i = 0; i < n - 1; i++) cands.push({ a: i, b: i + 1, dir: 'D' });
    } else if (layout === 'grid2x2' && n >= 4) {
      cands.push({ a: 0, b: 1, dir: 'R' }, { a: 2, b: 3, dir: 'R' }, { a: 0, b: 2, dir: 'D' }, { a: 1, b: 3, dir: 'D' });
      for (i = 4; i < n; i++) { for (j = 0; j < i; j++) cands.push({ a: j, b: i, dir: 'any' }); }
    } else if (layout === 'grid3x2' && n >= 6) {
      cands.push({ a: 0, b: 1, dir: 'R' }, { a: 1, b: 2, dir: 'R' }, { a: 3, b: 4, dir: 'R' }, { a: 4, b: 5, dir: 'R' },
                 { a: 0, b: 3, dir: 'D' }, { a: 1, b: 4, dir: 'D' }, { a: 2, b: 5, dir: 'D' });
      for (i = 6; i < n; i++) { for (j = 0; j < i; j++) cands.push({ a: j, b: i, dir: 'any' }); }
    } else {
      for (i = 0; i < n; i++) for (j = i + 1; j < n; j++) cands.push({ a: i, b: j, dir: 'any' });
    }

    var edges = [];
    for (i = 0; i < cands.length; i++) {
      var cd = cands[i];
      var pyrA = pyramids[cd.a], pyrB = pyramids[cd.b];
      var m = matchPair2D(pyrA, pyrB, cd.dir);
      var lvA = pyrA[pyrA.length - 1];
      var frA = frames[cd.a], frB = frames[cd.b];
      var dx = Math.round(m.dx * (frA.w / lvA.w)), dy = Math.round(m.dy * (frA.h / lvA.h));
      edges.push({
        a: cd.a, b: cd.b, dx: dx, dy: dy, ncc: m.ncc, dir: m.dir, ok: m.ok,
        ov: Math.round(overlapFraction(frA, frB, dx, dy) * 1000) / 1000, used: false
      });
    }
    var good = edges.filter(function (e) { return e.ok; });

    // anchor: auto → 신뢰도 가중 연결도 최대(동률이면 가운데 인덱스 가까운 쪽)
    var anchor = opts.anchor != null ? opts.anchor : 0;
    if (layout === 'auto') {
      var deg = new Array(n);
      for (i = 0; i < n; i++) deg[i] = 0;
      good.forEach(function (e) { deg[e.a] += e.ncc; deg[e.b] += e.ncc; });
      var bestD = -1, mid = Math.floor((n - 1) / 2);
      anchor = mid;
      for (i = 0; i < n; i++) {
        if (deg[i] > bestD + 1e-9 || (Math.abs(deg[i] - bestD) <= 1e-9 && Math.abs(i - mid) < Math.abs(anchor - mid))) { bestD = deg[i]; anchor = i; }
      }
    }

    // Prim 최대 신뢰도 스패닝 트리 (placed 집합에서 가장 신뢰도 높은 간선으로 확장)
    var pos = new Array(n), placed = new Array(n);
    for (i = 0; i < n; i++) placed[i] = false;
    pos[anchor] = { x: 0, y: 0 }; placed[anchor] = true;
    var placedCount = 1, tree = [];
    while (placedCount < n) {
      var pick = null, from = -1;
      for (i = 0; i < good.length; i++) {
        var e = good[i];
        if (e.used) continue;
        var f = -1;
        if (placed[e.a] && !placed[e.b]) f = e.a; else if (placed[e.b] && !placed[e.a]) f = e.b;
        if (f < 0) continue;
        if (!pick || e.ncc > pick.ncc) { pick = e; from = f; }
      }
      if (!pick) break;
      pick.used = true;
      var to = from === pick.a ? pick.b : pick.a;
      if (from === pick.a) pos[to] = { x: pos[from].x + pick.dx, y: pos[from].y + pick.dy };
      else pos[to] = { x: pos[from].x - pick.dx, y: pos[from].y - pick.dy };
      placed[to] = true; placedCount++;
      tree.push({
        a: from, b: to, ncc: pick.ncc, dir: pick.dir,
        dx: from === pick.a ? pick.dx : -pick.dx, dy: from === pick.a ? pick.dy : -pick.dy, ov: pick.ov
      });
    }

    // 미연결 타일은 조립된 영역 오른쪽에 나란히(겹침 없음)
    var unplaced = [];
    var maxX = 0, minY = 0;
    for (i = 0; i < n; i++) {
      if (!placed[i]) continue;
      if (pos[i].x + frames[i].w > maxX) maxX = pos[i].x + frames[i].w;
      if (pos[i].y < minY) minY = pos[i].y;
    }
    maxX += Math.round(frames[0].w * 0.02);
    for (i = 0; i < n; i++) {
      if (placed[i]) continue;
      pos[i] = { x: maxX, y: minY };
      maxX += frames[i].w + Math.round(frames[0].w * 0.02);
      unplaced.push(i);
    }

    var placements = [];
    for (i = 0; i < n; i++) placements.push({ i: i, x: pos[i].x, y: pos[i].y, w: frames[i].w, h: frames[i].h });
    return finishPanoramaAlign(placements, tree, anchor, unplaced, layout, t0, edges);
  }

  /* 겹침 영역 2D 페더링 가중치 (wx × wy) */
  function computeTileWeights(tiles, blend) {
    var n = tiles.length, i, j, x;
    for (i = 0; i < n; i++) {
      var t = tiles[i];
      t.wx = new Float32Array(t.w); t.wy = new Float32Array(t.h);
      t.wx.fill(1); t.wy.fill(1);
    }
    function ramp(v) {
      if (v <= 0) return 0; if (v >= 1) return 1;
      return blend === 'linear' ? v : (0.5 - 0.5 * Math.cos(Math.PI * v));
    }
    for (i = 0; i < n; i++) {
      for (j = i + 1; j < n; j++) {
        var A = tiles[i], B = tiles[j];
        var ox0 = Math.max(A.x, B.x), ox1 = Math.min(A.x + A.w, B.x + B.w);
        var oy0 = Math.max(A.y, B.y), oy1 = Math.min(A.y + A.h, B.y + B.h);
        if (ox1 - ox0 < 1 || oy1 - oy0 < 1) continue;
        var L = A.x <= B.x ? A : B, R2 = A.x <= B.x ? B : A;
        var oxr = ox1 - ox0, oyr = oy1 - oy0;
        // 가로 램프는 두 타일의 x 경계가 실제로 어긋나 '부분' 겹침일 때만 (같은 x 로 정렬된 위·아래 이웃은 세로 램프만)
        if (oxr >= 1 && oxr < Math.min(A.w, B.w) - 1) {
          var ovx = Math.min(oxr, L.w, R2.w);
          var lx0 = Math.max(0, L.w - ovx);
          for (x = lx0; x < L.w; x++) L.wx[x] *= ramp(Math.min(1, (L.w - x - 0.5) / ovx));
          var rx1 = Math.min(R2.w, ovx);
          for (x = 0; x < rx1; x++) R2.wx[x] *= ramp(Math.min(1, (x + 0.5) / ovx));
        }
        // 세로 램프도 y 경계가 어긋난 부분 겹침일 때만 (좌·우 이웃은 가로 램프만)
        if (oyr >= 1 && oyr < Math.min(A.h, B.h) - 1) {
          var T = A.y <= B.y ? A : B, Bo = A.y <= B.y ? B : A;
          var ovy = Math.min(oyr, T.h, Bo.h);
          var ty0 = Math.max(0, T.h - ovy);
          for (var y = ty0; y < T.h; y++) T.wy[y] *= ramp(Math.min(1, (T.h - y - 0.5) / ovy));
          var by1 = Math.min(Bo.h, ovy);
          for (var y2 = 0; y2 < by1; y2++) Bo.wy[y2] *= ramp(Math.min(1, (y2 + 0.5) / ovy));
        }
      }
    }
  }

  function tileMeanRGB(t, x0, y0, x1, y1) {
    var w = x1 - x0, h = y1 - y0;
    if (w < 1 || h < 1) return null;
    var stride = Math.max(1, Math.floor(Math.sqrt(w * h / 1500)));
    var sr = 0, sg = 0, sb = 0, c = 0;
    var d = t.data, tw = t.w;
    for (var y = y0; y < y1; y += stride) {
      for (var x = x0; x < x1; x += stride) {
        var p = (y * tw + x) * 4;
        sr += d[p]; sg += d[p + 1]; sb += d[p + 2]; c++;
      }
    }
    return c ? [sr / c, sg / c, sb / c] : null;
  }

  /* 겹침 평균 밝기 비(채널별)를 최대 겹침 스패닝 트리로 전파 → 타일별 노출 게인 */
  function estimateExposureGains(tiles, anchorK) {
    var n = tiles.length, i, j;
    var gains = [];
    for (i = 0; i < n; i++) gains.push([1, 1, 1]);
    var pairs = [];
    for (i = 0; i < n; i++) {
      for (j = i + 1; j < n; j++) {
        var A = tiles[i], B = tiles[j];
        var ox0 = Math.max(A.x, B.x), ox1 = Math.min(A.x + A.w, B.x + B.w);
        var oy0 = Math.max(A.y, B.y), oy1 = Math.min(A.y + A.h, B.y + B.h);
        var area = (ox1 - ox0) * (oy1 - oy0);
        if (ox1 - ox0 < 8 || oy1 - oy0 < 8 || area < 600) continue;
        pairs.push({ i: i, j: j, area: area, ox0: ox0, oy0: oy0, ox1: ox1, oy1: oy1 });
      }
    }
    pairs.sort(function (a, b) { return b.area - a.area; });
    var linked = new Array(n);
    for (i = 0; i < n; i++) linked[i] = false;
    linked[anchorK] = true;
    var done = 1;
    while (done < n) {
      var pick = null, from = -1, to = -1;
      for (i = 0; i < pairs.length; i++) {
        var pr = pairs[i];
        if (linked[pr.i] && !linked[pr.j]) { pick = pr; from = pr.i; to = pr.j; break; }
        if (linked[pr.j] && !linked[pr.i]) { pick = pr; from = pr.j; to = pr.i; break; }
      }
      if (!pick) break;
      var A2 = tiles[from], B2 = tiles[to];
      var mA = tileMeanRGB(A2, pick.ox0 - A2.x, pick.oy0 - A2.y, pick.ox1 - A2.x, pick.oy1 - A2.y);
      var mB = tileMeanRGB(B2, pick.ox0 - B2.x, pick.oy0 - B2.y, pick.ox1 - B2.x, pick.oy1 - B2.y);
      if (mA && mB) {
        for (var c = 0; c < 3; c++) {
          var ratio = mB[c] > 4 ? (mA[c] / mB[c]) : 1;
          if (ratio < 0.72) ratio = 0.72; if (ratio > 1.38) ratio = 1.38;
          var g = gains[from][c] * ratio;
          if (g < 0.6) g = 0.6; if (g > 1.65) g = 1.65;
          gains[to][c] = g;
        }
      }
      linked[to] = true; done++;
    }
    return gains;
  }

  /* 커버리지 마스크에서 최대 직사각형(빈 검은 테두리 자동 크롭) */
  function findCoveredRect(cov, W, H) {
    var gw = Math.min(W, 220), gh = Math.min(H, 220);
    var cw = W / gw, ch = H / gh;
    var grid = new Uint8Array(gw * gh);
    for (var gy = 0; gy < gh; gy++) {
      for (var gx = 0; gx < gw; gx++) {
        var ok = 1;
        for (var sy = 0; sy < 3 && ok; sy++) {
          for (var sx = 0; sx < 3 && ok; sx++) {
            var px = Math.floor((gx + (sx + 0.5) / 3) * cw); if (px >= W) px = W - 1;
            var py = Math.floor((gy + (sy + 0.5) / 3) * ch); if (py >= H) py = H - 1;
            if (!cov[py * W + px]) ok = 0;
          }
        }
        grid[gy * gw + gx] = ok;
      }
    }
    var heights = new Int32Array(gw);
    var best = { x: 0, y: 0, w: 0, h: 0, area: 0 };
    for (var row = 0; row < gh; row++) {
      for (var col = 0; col < gw; col++) heights[col] = grid[row * gw + col] ? heights[col] + 1 : 0;
      var stack = [];
      for (var c = 0; c <= gw; c++) {
        var cur = c < gw ? heights[c] : 0;
        while (stack.length && heights[stack[stack.length - 1]] >= cur) {
          var hh = heights[stack.pop()];
          var start = stack.length ? stack[stack.length - 1] + 1 : 0;
          var ww = c - start;
          var area = hh * ww;
          if (area > best.area) best = { x: start, y: row - hh + 1, w: ww, h: hh, area: area };
        }
        stack.push(c);
      }
    }
    if (!best.area) return { x: 0, y: 0, w: W, h: H };
    var rx = Math.round(best.x * cw) + 1, ry = Math.round(best.y * ch) + 1;
    var rx2 = Math.round((best.x + best.w) * cw) - 1, ry2 = Math.round((best.y + best.h) * ch) - 1;
    rx = Math.max(0, rx); ry = Math.max(0, ry); rx2 = Math.min(W, rx2); ry2 = Math.min(H, ry2);
    if (rx2 - rx < 8 || ry2 - ry < 8) return { x: 0, y: 0, w: W, h: H };
    return { x: rx, y: ry, w: rx2 - rx, h: ry2 - ry };
  }

  /* 2D 합성: 겹침 페더링 + 노출 게인 + 크롭. 반환 placements 는 결과 캔버스 좌표. */
  function compositePanorama2D(frames, aligned, opts) {
    opts = opts || {};
    var t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    var n = aligned.placements.length;
    if (!n) return null;
    var adj = opts.adjustments || {};
    var cropOn = opts.crop !== false;
    var expOn = opts.expComp !== false;
    var blend = opts.blend || 'cosine';
    var full = [], i, k;
    for (k = 0; k < n; k++) {
      var p = aligned.placements[k];
      var fr = frames[p.i];
      var a = adj[p.i] || null;
      full.push({ k: k, i: p.i, x: Math.round(p.x + (a ? a.x : 0)), y: Math.round(p.y + (a ? a.y : 0)), w: fr.w, h: fr.h });
    }
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (k = 0; k < n; k++) {
      var q = full[k];
      if (q.x < minX) minX = q.x; if (q.y < minY) minY = q.y;
      if (q.x + q.w > maxX) maxX = q.x + q.w; if (q.y + q.h > maxY) maxY = q.y + q.h;
    }
    var W0 = maxX - minX, H0 = maxY - minY;
    var scale = Math.min(1, 5200 / Math.max(W0, H0));
    var W = Math.max(1, Math.round(W0 * scale)), H = Math.max(1, Math.round(H0 * scale));

    var tiles = [], anchorK = 0;
    for (k = 0; k < n; k++) {
      var fp = full[k];
      var fr2 = frames[fp.i];
      var tw = Math.max(1, Math.round(fr2.w * scale)), th = Math.max(1, Math.round(fr2.h * scale));
      var tc = document.createElement('canvas'); tc.width = tw; tc.height = th;
      var tctx = tc.getContext('2d', { willReadFrequently: true });
      tctx.imageSmoothingEnabled = true; tctx.imageSmoothingQuality = 'high';
      tctx.drawImage(fr2.canvas, 0, 0, tw, th);
      var img = tctx.getImageData(0, 0, tw, th);
      tc.width = 0; tc.height = 0;
      tiles.push({
        i: fp.i, k: k,
        x: Math.round((fp.x - minX) * scale), y: Math.round((fp.y - minY) * scale),
        w: tw, h: th, data: img.data, wx: null, wy: null, gR: 1, gG: 1, gB: 1
      });
      if (fp.i === aligned.anchor) anchorK = k;
    }
    computeTileWeights(tiles, blend);
    var gains = null;
    if (expOn) {
      gains = estimateExposureGains(tiles, anchorK);
      for (k = 0; k < n; k++) { tiles[k].gR = gains[k][0]; tiles[k].gG = gains[k][1]; tiles[k].gB = gains[k][2]; }
    }

    var outFull = new Uint8ClampedArray(W * H * 4);
    var cov = new Uint8Array(W * H);
    var accR = new Float32Array(W), accG = new Float32Array(W), accB = new Float32Array(W), accW = new Float32Array(W);
    for (var row = 0; row < H; row++) {
      accR.fill(0); accG.fill(0); accB.fill(0); accW.fill(0);
      for (k = 0; k < n; k++) {
        var t = tiles[k];
        var ly = row - t.y;
        if (ly < 0 || ly >= t.h) continue;
        var wyv = t.wy[ly];
        if (wyv <= 0.0001) continue;
        var xs = Math.max(0, t.x), xe = Math.min(W, t.x + t.w);
        if (xe <= xs) continue;
        var d = t.data, wx = t.wx, gr = t.gR, gg = t.gG, gb = t.gB, tw2 = t.w;
        var off = (ly * tw2) * 4;
        var xbase = t.x;
        for (var x = xs; x < xe; x++) {
          var wgt = wx[x - xbase] * wyv;
          if (wgt <= 0.0001) continue;
          var pp = off + (x - xbase) * 4;
          accR[x] += d[pp] * gr * wgt;
          accG[x] += d[pp + 1] * gg * wgt;
          accB[x] += d[pp + 2] * gb * wgt;
          accW[x] += wgt;
        }
      }
      var o = row * W * 4, co = row * W;
      for (var x2 = 0; x2 < W; x2++) {
        var wv = accW[x2];
        if (wv > 0.0005) {
          var idx = o + x2 * 4;
          var r = accR[x2] / wv, g = accG[x2] / wv, b = accB[x2] / wv;
          outFull[idx] = r > 255 ? 255 : r; outFull[idx + 1] = g > 255 ? 255 : g; outFull[idx + 2] = b > 255 ? 255 : b; outFull[idx + 3] = 255;
          cov[co + x2] = wv > 0.06 ? 1 : 0;
        }
      }
    }

    var rect = { x: 0, y: 0, w: W, h: H };
    if (cropOn) {
      var cr = findCoveredRect(cov, W, H);
      if (cr.w * cr.h < W * H * 0.985) rect = cr;
    }
    var outC = document.createElement('canvas');
    outC.width = rect.w; outC.height = rect.h;
    var octx = outC.getContext('2d');
    var oid = octx.createImageData(rect.w, rect.h);
    for (var yy = 0; yy < rect.h; yy++) {
      var srcStart = ((rect.y + yy) * W + rect.x) * 4;
      oid.data.set(outFull.subarray(srcStart, srcStart + rect.w * 4), yy * rect.w * 4);
    }
    octx.putImageData(oid, 0, 0);

    var placementsOut = tiles.map(function (t) {
      return { i: t.i, k: t.k, x: t.x - rect.x, y: t.y - rect.y, w: t.w, h: t.h };
    });
    var placementsFull = full.map(function (f) {
      return { i: f.i, x: f.x - (minX + rect.x / scale), y: f.y - (minY + rect.y / scale), w: f.w, h: f.h };
    });
    var now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    return {
      canvas: outC, width: rect.w, height: rect.h,
      fullWidth: W0, fullHeight: H0, scale: scale,
      crop: { x: Math.round(rect.x / scale), y: Math.round(rect.y / scale), w: Math.round(rect.w / scale), h: Math.round(rect.h / scale) },
      placements: placementsOut, placementsFull: placementsFull,
      gains: gains, blend: blend, expComp: expOn, cropOn: cropOn,
      bounds: { minX: minX, minY: minY, maxX: maxX, maxY: maxY },
      ms: Math.round(now - t0)
    };
  }

  /* ================================================================== */
  /* ③ 2.5D 3D 릴리프 — 높이맵 · OBJ · Canvas 뷰어                       */
  /* ================================================================== */

  function buildRelief(img, opts) {
    opts = opts || {};
    var w = img.w, h = img.h, d = img.data;
    var gw = opts.cols || 56;
    var gh = Math.max(14, Math.round(gw * h / w));
    if (gh > 72) { gh = 72; gw = Math.max(20, Math.round(gh * w / h)); }
    var gray = new Float32Array(w * h);
    for (var i = 0, p = 0; i < w * h; i++, p += 4) gray[i] = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
    var lum = new Float32Array(gw * gh), edge = new Float32Array(gw * gh), col = new Uint8ClampedArray(gw * gh * 3);
    for (var gy = 0; gy < gh; gy++) {
      var y0 = Math.floor(gy * h / gh), y1 = Math.max(y0 + 1, Math.floor((gy + 1) * h / gh));
      var sgy = Math.max(1, Math.floor((y1 - y0) / 6));
      for (var gx = 0; gx < gw; gx++) {
        var x0 = Math.floor(gx * w / gw), x1 = Math.max(x0 + 1, Math.floor((gx + 1) * w / gw));
        var sgx = Math.max(1, Math.floor((x1 - x0) / 6));
        var sr = 0, sg = 0, sb = 0, sl = 0, se = 0, cnt = 0;
        for (var y = y0; y < y1; y += sgy) {
          for (var x = x0; x < x1; x += sgx) {
            var idx = y * w + x, pp = idx * 4;
            sr += d[pp]; sg += d[pp + 1]; sb += d[pp + 2]; sl += gray[idx];
            if (x > 0 && x < w - 1 && y > 0 && y < h - 1) {
              se += Math.abs(4 * gray[idx] - gray[idx - 1] - gray[idx + 1] - gray[idx - w] - gray[idx + w]);
            }
            cnt++;
          }
        }
        var ci = gy * gw + gx;
        lum[ci] = cnt ? sl / cnt : 0;
        edge[ci] = cnt ? se / cnt : 0;
        col[ci * 3] = cnt ? sr / cnt : 0;
        col[ci * 3 + 1] = cnt ? sg / cnt : 0;
        col[ci * 3 + 2] = cnt ? sb / cnt : 0;
      }
    }
    var lmax = 1, lmin = 255;
    for (i = 0; i < gw * gh; i++) { if (lum[i] > lmax) lmax = lum[i]; if (lum[i] < lmin) lmin = lum[i]; }
    if (lmax - lmin < 1) lmax = lmin + 1;
    var eSorted = Array.prototype.slice.call(edge).sort(function (a, b) { return a - b; });
    var eRef = eSorted[Math.floor(eSorted.length * 0.95)] || 1;
    var heights = new Float32Array(gw * gh);
    for (i = 0; i < gw * gh; i++) {
      var hn = (lum[i] - lmin) / (lmax - lmin);
      var en = Math.min(1, edge[i] / eRef);
      heights[i] = clamp(0.66 * hn + 0.34 * en, 0, 1);
    }
    // 가벼운 3×3 스무딩
    var sm = new Float32Array(gw * gh);
    for (gy = 0; gy < gh; gy++) {
      for (gx = 0; gx < gw; gx++) {
        var s = 0, c = 0;
        for (var oy = -1; oy <= 1; oy++) {
          for (var ox = -1; ox <= 1; ox++) {
            var yy = gy + oy, xx = gx + ox;
            if (yy < 0 || yy >= gh || xx < 0 || xx >= gw) continue;
            s += heights[yy * gw + xx]; c++;
          }
        }
        sm[gy * gw + gx] = s / c;
      }
    }
    return { gw: gw, gh: gh, heights: sm, colors: col, aspect: w / h, srcW: w, srcH: h };
  }

  function buildObj(relief, opts) {
    opts = opts || {};
    var depth = opts.depth != null ? opts.depth : 0.28;
    var gw = relief.gw, gh = relief.gh, hs = relief.heights;
    var aspect = relief.aspect || 1;
    var lines = [];
    lines.push('# Photo Selector v4 — 2.5D relief mesh (photo-based heightmap, NOT photogrammetry)');
    lines.push('# grid ' + gw + ' x ' + gh + ' · depth ' + depth + ' · vertices ' + (gw * gh) + ' · faces ' + ((gw - 1) * (gh - 1)));
    lines.push('o photo_relief');
    var i, j;
    for (j = 0; j < gh; j++) {
      for (i = 0; i < gw; i++) {
        var x = ((i / (gw - 1)) - 0.5) * 2 * aspect;
        var y = (0.5 - (j / (gh - 1))) * 2;
        var z = (hs[j * gw + i] - 0.5) * 2 * depth;
        lines.push('v ' + x.toFixed(4) + ' ' + y.toFixed(4) + ' ' + z.toFixed(4));
      }
    }
    for (j = 0; j < gh; j++) {
      for (i = 0; i < gw; i++) {
        lines.push('vt ' + (i / (gw - 1)).toFixed(4) + ' ' + (1 - j / (gh - 1)).toFixed(4));
      }
    }
    lines.push('vn 0.0000 0.0000 1.0000');
    for (j = 0; j < gh - 1; j++) {
      for (i = 0; i < gw - 1; i++) {
        var a = j * gw + i + 1, b = a + 1, c = a + gw, d2 = c + 1;
        lines.push('f ' + a + '/' + a + '/1 ' + b + '/' + b + '/1 ' + d2 + '/' + d2 + '/1 ' + c + '/' + c + '/1');
      }
    }
    return lines.join('\n') + '\n';
  }

  /* Canvas 3D 투영 뷰어 (페인터 알고리즘). view: {rx, ry, zoom, tex, wire} */
  function renderRelief(canvas, relief, view) {
    if (!canvas || !relief) return;
    var gw = relief.gw, gh = relief.gh, hs = relief.heights, col = relief.colors;
    var ctx = canvas.getContext('2d');
    var cw = canvas.width, ch = canvas.height;
    ctx.clearRect(0, 0, cw, ch);
    ctx.fillStyle = '#0A0B0E';
    ctx.fillRect(0, 0, cw, ch);

    var rx = view.rx, ry = view.ry, zoom = view.zoom || 1;
    var cx = cw / 2, cy = ch / 2;
    var aspect = relief.aspect || 1;
    var baseScale = Math.min(cw / (2 * aspect + 0.6), ch / 2.6) * zoom;
    var depth = view.depth != null ? view.depth : 0.28;
    var cosX = Math.cos(rx), sinX = Math.sin(rx), cosY = Math.cos(ry), sinY = Math.sin(ry);
    var n = gw * gh;
    var px = new Float32Array(n), py = new Float32Array(n), pz = new Float32Array(n);
    var i, j;
    for (j = 0; j < gh; j++) {
      for (i = 0; i < gw; i++) {
        var k = j * gw + i;
        var x = ((i / (gw - 1)) - 0.5) * 2 * aspect;
        var y = (0.5 - (j / (gh - 1))) * 2;
        var z = (hs[k] - 0.5) * 2 * depth;
        var x1 = x * cosY + z * sinY;
        var z1 = -x * sinY + z * cosY;
        var y2 = y * cosX - z1 * sinX;
        var z2 = y * sinX + z1 * cosX;
        var persp = 3.2 / (3.2 + z2);
        px[k] = cx + x1 * baseScale * persp;
        py[k] = cy + y2 * baseScale * persp;
        pz[k] = z2;
      }
    }
    var cells = (gw - 1) * (gh - 1);
    var order = new Int32Array(cells);
    var zsum = new Float32Array(cells);
    var cc = 0;
    for (j = 0; j < gh - 1; j++) {
      for (i = 0; i < gw - 1; i++) {
        var a = j * gw + i;
        order[cc] = cc;
        zsum[cc] = pz[a] + pz[a + 1] + pz[a + gw] + pz[a + gw + 1];
        cc++;
      }
    }
    var idxArr = Array.prototype.slice.call(order);
    idxArr.sort(function (o1, o2) { return zsum[o2] - zsum[o1]; }); // 먼 셀 먼저
    var tex = view.tex !== false, wire = !!view.wire;
    ctx.lineJoin = 'round';
    for (var oi = 0; oi < idxArr.length; oi++) {
      var ci = idxArr[oi];
      var cj = Math.floor(ci / (gw - 1)), ck = ci % (gw - 1);
      var va = cj * gw + ck, vb = va + 1, vc = va + gw, vd = vc + 1;
      // 높이 기울기로 간단한 음영
      var hC = hs[va];
      var hR = ck + 1 < gw ? hs[va + 1] : hC;
      var hD = cj + 1 < gh ? hs[va + gw] : hC;
      var shade = clamp(0.86 + (hC - hR) * 2.2 + (hC - hD) * 2.2, 0.45, 1.45);
      if (tex) {
        var r = clamp(col[va * 3] * shade, 0, 255) | 0;
        var g = clamp(col[va * 3 + 1] * shade, 0, 255) | 0;
        var b = clamp(col[va * 3 + 2] * shade, 0, 255) | 0;
        ctx.fillStyle = 'rgb(' + r + ',' + g + ',' + b + ')';
        ctx.beginPath();
        ctx.moveTo(px[va], py[va]);
        ctx.lineTo(px[vb], py[vb]);
        ctx.lineTo(px[vd], py[vd]);
        ctx.lineTo(px[vc], py[vc]);
        ctx.closePath();
        ctx.fill();
        if (wire) { ctx.strokeStyle = 'rgba(52,211,153,0.55)'; ctx.lineWidth = 1; ctx.stroke(); }
      } else if (wire) {
        ctx.strokeStyle = 'rgba(52,211,153,0.8)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(px[va], py[va]);
        ctx.lineTo(px[vb], py[vb]);
        ctx.lineTo(px[vd], py[vd]);
        ctx.lineTo(px[vc], py[vc]);
        ctx.closePath();
        ctx.stroke();
      }
    }
    if (!tex && !wire) {
      ctx.fillStyle = 'rgba(155,163,180,0.85)';
      ctx.font = '13px "Inter", "Noto Sans KR", "Pretendard", system-ui, sans-serif';
      ctx.fillText('텍스처·와이어프레임을 하나 이상 켜 주세요', 16, 24);
    }
  }

  /* 3D 스캔용 세트 점검 — 사진 배열에서 초점·노출·연사 중복을 요약 */
  function analyzeScanSet(items) {
    var list = items || [];
    var res = { total: list.length, sharpOk: 0, soft: [], exposure: [], dup: 0, recommended: 0, notes: [] };
    var means = [];
    list.forEach(function (p) {
      var sc = p.scores || {};
      var sharp = typeof sc.sharp === 'number' ? sc.sharp : 0;
      if (sharp >= 60 && sc.grade !== 'D') res.sharpOk++;
      else res.soft.push({ name: p.name, sharp: sharp });
      if (p.raw && p.raw.exposure && typeof p.raw.exposure.mean === 'number') means.push(p.raw.exposure.mean);
      else means.push(null);
      if (p.burstGroup != null && !p.burstBest) res.dup++;
    });
    var validMeans = means.filter(function (m) { return m != null; }).sort(function (a, b) { return a - b; });
    var med = validMeans.length ? validMeans[Math.floor(validMeans.length / 2)] : null;
    list.forEach(function (p, i) {
      var m = means[i];
      var clipHi = p.raw && p.raw.exposure ? p.raw.exposure.clipHi : 0;
      if ((med != null && m != null && Math.abs(m - med) > 38) || clipHi > 0.08) {
        res.exposure.push({ name: p.name, mean: m });
      }
    });
    res.recommended = Math.max(0, res.sharpOk - res.dup);
    if (!list.length) res.notes.push('위쪽 “셀렉된 사진 불러오기”나 “사진 추가”로 여러 장을 넣으면 세트를 점검해 드려요.');
    else {
      res.notes.push('진짜 다각도 3D 스캔(포토그래메트리)은 서버급 GPU가 필요해 웹앱에선 불가 — KIRI Engine·Polycam 같은 전용 앱에 사진 세트를 넘기는 용도로 점검했어요.');
      res.notes.push('외부 3D 앱은 보통 한 바퀴 360° + 위/아래 각도의 30~80장을 권장해요. 초점 좋은 컷 ' + res.sharpOk + '장 중 중복을 뺀 ' + res.recommended + '장을 넘기기 좋아요.');
      if (res.soft.length) res.notes.push('초점 흐린 컷 ' + res.soft.length + '장은 빼고 넣으세요.');
      if (res.exposure.length) res.notes.push('노출이 크게 튀는 컷 ' + res.exposure.length + '장은 빼거나 맞춰 주세요.');
      if (res.dup) res.notes.push('연사 중복 ' + res.dup + '장은 같은 각도라 지워도 좋아요.');
    }
    return res;
  }

  /* ================================================================== */
  /* UI                                                                  */
  /* ================================================================== */

  var st = {
    tool: 'stack',
    stack: { frames: [], mode: 'average', ev: 0, res: 1280, result: null },
    pano: { frames: [], layout: 'auto', blend: 'cosine', expComp: true, crop: true, align: null, adj: {}, sel: -1, freePos: null, drag: null, result: null },
    relief: { frames: [], useAvg: false, depth: 0.28, tex: true, wire: false, relief: null, rx: -0.55, ry: 0.55, zoom: 1 },
    exif: { items: [], idx: 0, template: 'x_strap', ratio: 'orig', brandSel: 'auto', toggles: { brand: true, camera: true, lens: true, settings: true, date: true, gps: false, caption: true }, margin: 7, radius: 1.6, fontScale: 1, divider: true, format: 'png', etab: 'frame', photoId: null, result: null, thumbsDirty: false, busy: false, v12: null },
    album: { grade: 'S', busy: false, last: null },
    pending: null,
    drag: null,
    inited: false
  };

  var dom = {};

  /* v12: 스튜디오 도구 패널 목록 — 기존 5종 + v12 신규 7종 + v13 신규 5종 + v14 신규 7종 */
  /* v16: 도구 탭 카드 8종 중 viewStudio 패널 도구 + 편집 스트립에서 여는 도구(lut·loupe·match·level)
   * 만 TOOLS 로 관리한다. (dup·gearstats·insights·recap 은 각각 라이브러리/분석 화면 소속) */
  var TOOLS = ['stack', 'pano', 'exif', 'loupe', 'export', 'lut', 'match', 'level', 'split', 'pack', 'portfolio', 'cr2'];

  function toast(msg) {
    if (window.PSApp && typeof window.PSApp.toast === 'function') window.PSApp.toast(msg);
    else if (window.console) console.log('[studio] ' + msg);
  }
  function nextTick() { return new Promise(function (res) { setTimeout(res, 0); }); }

  /* ---- image loading ---- */

  async function fileToFrame(file, maxSide, nameOverride) {
    var bmp = null;
    try {
      if (typeof createImageBitmap === 'function') {
        try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
        catch (e1) { bmp = await createImageBitmap(file); }
      }
    } catch (e2) { bmp = null; }
    var ow = 0, oh = 0;
    if (bmp) { ow = bmp.width; oh = bmp.height; }
    else {
      var url = URL.createObjectURL(file);
      try {
        var img = new Image();
        await new Promise(function (res, rej) { img.onload = res; img.onerror = function () { rej(new Error('decode')); }; img.src = url; });
        ow = img.naturalWidth; oh = img.naturalHeight;
        var c0 = document.createElement('canvas');
        c0.width = ow; c0.height = oh;
        c0.getContext('2d').drawImage(img, 0, 0);
        bmp = c0;
      } finally { URL.revokeObjectURL(url); }
    }
    if (!ow || !oh) throw new Error('empty image');
    var s = Math.min(1, maxSide / Math.max(ow, oh));
    var w = Math.max(1, Math.round(ow * s)), h = Math.max(1, Math.round(oh * s));
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    var ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, w, h);
    if (bmp && typeof bmp.close === 'function') { try { bmp.close(); } catch (e3) {} }
    var thumb = '';
    try { var tc = document.createElement('canvas'); tc.width = 96; tc.height = Math.max(1, Math.round(96 * h / w)); tc.getContext('2d').drawImage(c, 0, 0, tc.width, tc.height); thumb = tc.toDataURL('image/jpeg', 0.6); } catch (e4) {}
    return {
      id: 'sf' + Math.random().toString(36).slice(2),
      name: nameOverride || file.name || 'photo',
      w: w, h: h, canvas: c, thumb: thumb
    };
  }

  function listOf(tool) { return st[tool].frames; }

  function renderFrameList(tool) {
    var box = dom[tool + 'List'];
    if (!box) return;
    var frames = listOf(tool);
    if (!frames.length) {
      box.innerHTML = '<p class="frame-empty">사진이 없어요 — “셀렉된 사진 불러오기” 또는 “사진 추가”를 누르세요.</p>';
      return;
    }
    var h = '';
    frames.forEach(function (f, i) {
      h += '<div class="frame-item" data-idx="' + i + '">' +
        '<span class="fi-num mono">' + (i + 1) + '</span>' +
        '<img class="fi-thumb" src="' + f.thumb + '" alt="">' +
        '<span class="fi-name mono">' + String(f.name).replace(/[<>&"]/g, '') + '</span>' +
        '<span class="fi-moves">' +
        '<button type="button" class="fi-btn" data-mv="-1" aria-label="왼쪽으로" ' + (i === 0 ? 'disabled' : '') + '><svg class="glyph" aria-hidden="true"><use href="#glyph-chevron-left"></use></svg></button>' +
        '<button type="button" class="fi-btn" data-mv="1" aria-label="오른쪽으로" ' + (i === frames.length - 1 ? 'disabled' : '') + '><svg class="glyph" aria-hidden="true"><use href="#glyph-chevron-right"></use></svg></button>' +
        '<button type="button" class="fi-btn fi-rm" data-rm="1" aria-label="빼기"><svg class="glyph" aria-hidden="true"><use href="#glyph-x"></use></svg></button>' +
        '</span></div>';
    });
    box.innerHTML = h;
  }

  function moveFrame(tool, idx, dir) {
    var frames = listOf(tool);
    var j = idx + dir;
    if (j < 0 || j >= frames.length) return;
    var t = frames[idx]; frames[idx] = frames[j]; frames[j] = t;
    if (tool === 'pano') panoInvalidate();
    renderFrameList(tool);
    refreshInfo(tool);
  }
  function removeFrame(tool, idx) {
    var frames = listOf(tool);
    frames.splice(idx, 1);
    if (tool === 'pano') panoInvalidate();
    renderFrameList(tool);
    refreshInfo(tool);
  }
  function clearFrames(tool) {
    st[tool].frames = [];
    if (tool === 'pano') panoInvalidate();
    if (tool === 'stack') { st.stack.result = null; dom.stackSave.disabled = true; dom.stackCanvas.width = 0; dom.stackCanvas.height = 0; }
    if (tool === 'pano') { st.pano.result = null; dom.panoSave.disabled = true; dom.panoCanvas.width = 0; dom.panoCanvas.height = 0; }
    if (tool === 'relief' && dom.reliefCanvas) { st.relief.relief = null; if (dom.reliefObj) dom.reliefObj.disabled = true; var c = dom.reliefCanvas; c.getContext('2d').clearRect(0, 0, c.width, c.height); }
    renderFrameList(tool);
    refreshInfo(tool);
  }

  async function addFiles(tool, fileList, maxSide) {
    if (tool === 'exif') { handleExifFiles(fileList); return; }
    var arr = Array.prototype.slice.call(fileList || []).filter(function (f) {
      return f && (f.type ? f.type.indexOf('image/') === 0 : /\.(jpe?g|png|webp|bmp|gif|avif)$/i.test(f.name || ''));
    });
    if (!arr.length) { toast('이미지 파일이 없어요'); return; }
    toast(arr.length + '장 불러오는 중…');
    var added = 0;
    for (var i = 0; i < arr.length; i++) {
      try {
        var fr = await fileToFrame(arr[i], maxSide || 1920);
        listOf(tool).push(fr);
        added++;
      } catch (e) { /* skip unreadable */ }
      if ((i & 1) === 0) await nextTick();
    }
    if (tool === 'pano') panoInvalidate();
    renderFrameList(tool);
    refreshInfo(tool);
    toast(added ? added + '장 불러왔어요' : '사진을 읽지 못했어요');
  }

  function loadSelected(tool, maxSide) {
    if (tool === 'exif') { loadExifSelected(); return; }
    if (tool === 'album') { renderAlbumGrades(); return; }
    var sel = (window.PSApp && window.PSApp.getSelectedPhotos) ? window.PSApp.getSelectedPhotos() : [];
    if (!sel.length) {
      var all = (window.PSApp && window.PSApp.getAllPhotos) ? window.PSApp.getAllPhotos() : [];
      if (!all.length) { toast('셀렉 화면에 사진이 없어요 — 먼저 사진을 분석해 주세요'); return; }
      toast('셀렉된 사진이 없어 전체 ' + Math.min(all.length, 12) + '장을 불러올게요');
      sel = all.slice(0, 12);
    }
    (async function () {
      toast(sel.length + '장 불러오는 중…');
      var cnt = 0;
      for (var i = 0; i < sel.length; i++) {
        var p = sel[i];
        if (!p) continue;
        try {
          var got = (window.PSApp && window.PSApp.getPhotoBlob) ? await window.PSApp.getPhotoBlob(p.id) : null;
          if (!got || !got.blob) continue;
          var fr = await fileToFrame(got.blob, maxSide || 1920, p.name);
          listOf(tool).push(fr); cnt++;
        } catch (e) {}
        if ((i & 1) === 0) await nextTick();
      }
      if (tool === 'pano') panoInvalidate();
      renderFrameList(tool);
      refreshInfo(tool);
      toast(cnt + '장 불러왔어요');
    })();
  }

  /* ---- image data helpers ---- */

  function frameImageData(fr, tw, th) {
    var w = tw || fr.w, h = th || fr.h;
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    var ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(fr.canvas, 0, 0, w, h);
    var id = ctx.getImageData(0, 0, w, h);
    c.width = 0; c.height = 0;
    return { w: w, h: h, data: id.data };
  }

  function putToCanvas(canvas, img) {
    canvas.width = img.w; canvas.height = img.h;
    var ctx = canvas.getContext('2d');
    var id = ctx.createImageData(img.w, img.h);
    id.data.set(img.data);
    ctx.putImageData(id, 0, 0);
  }

  function downloadCanvas(canvas, filename) {
    if (!canvas || !canvas.width) return;
    try {
      canvas.toBlob(function (blob) {
        if (!blob) { toast('PNG로 만들지 못했어요'); return; }
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url; a.download = filename; a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} a.remove(); }, 5000);
        toast(filename + ' 저장을 시작했어요');
      }, 'image/png');
    } catch (e) { toast('저장을 시작하지 못했어요'); }
  }

  function downloadTextBlob(text, filename, mime) {
    var blob = new Blob([text], { type: (mime || 'text/plain') + ';charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename; a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} a.remove(); }, 5000);
  }

  /* ---- ① stack run ---- */

  async function runStack() {
    var frames = st.stack.frames;
    if (frames.length < 2) { toast('장노출 스태킹은 2장 이상 필요해요'); return; }
    var mode = st.stack.mode;
    var maxSide = Number(st.stack.res) || 1280;
    if (mode === 'median' && maxSide > 1280) maxSide = 1280; // 메모리 절약
    var w0 = frames[0].w, h0 = frames[0].h;
    var s = Math.min(1, maxSide / Math.max(w0, h0));
    var tw = Math.max(1, Math.round(w0 * s)), th = Math.max(1, Math.round(h0 * s));
    // median은 픽셀 수 상한(약 0.9MP)으로 제한해 메모리 보호
    if (mode === 'median') {
      var capPx = 900000;
      if (tw * th > capPx) {
        var k = Math.sqrt(capPx / (tw * th));
        tw = Math.max(1, Math.round(tw * k)); th = Math.max(1, Math.round(th * k));
      }
    }
    dom.stackRun.disabled = true;
    dom.stackInfo.textContent = '합성 중… ' + frames.length + '장 · ' + tw + '×' + th;
    await nextTick();
    var t0 = (performance && performance.now) ? performance.now() : Date.now();
    try {
      var list = [];
      for (var i = 0; i < frames.length; i++) list.push(frameImageData(frames[i], tw, th));
      var res = stackFrames(list, mode);
      applyEV(res, st.stack.ev);
      putToCanvas(dom.stackCanvas, res);
      st.stack.result = res;
      dom.stackSave.disabled = false;
      var dt = ((performance && performance.now) ? performance.now() : Date.now()) - t0;
      var info = '';
      var n0 = noiseSigma(list[0]), nR = noiseSigma(res);
      if (mode === 'average') {
        info = '평균 · ' + frames.length + '장 → ' + tw + '×' + th + ' · ' + Math.round(dt) + 'ms · 노이즈 σ ' + fmt2(n0) + ' → ' + fmt2(nR) + ' (' + (n0 > 0 ? Math.round((1 - nR / n0) * 100) : 0) + '% 감소, 이론 ' + Math.round((1 - 1 / Math.sqrt(frames.length)) * 100) + '%)';
      } else if (mode === 'median') {
        info = '중앙값 · ' + frames.length + '장 → ' + tw + '×' + th + ' · ' + Math.round(dt) + 'ms · 노이즈 σ ' + fmt2(n0) + ' → ' + fmt2(nR) + ' · 움직이는 피사체 제거(상·하위 아웃라이어)';
      } else {
        info = '최댓값(Lighten) · ' + frames.length + '장 → ' + tw + '×' + th + ' · ' + Math.round(dt) + 'ms · 밝은 픽셀(≥200) ' + brightCount(list[0], 200) + ' → ' + brightCount(res, 200) + ' · 평균 휘도 ' + fmt1(meanLuma(list[0])) + ' → ' + fmt1(meanLuma(res));
      }
      if (st.stack.ev) info += ' · EV ' + (st.stack.ev > 0 ? '+' : '') + fmt1(st.stack.ev);
      dom.stackInfo.textContent = info;
      toast('합성 완료 — ' + tw + '×' + th);
    } catch (e) {
      dom.stackInfo.textContent = '합성 실패: ' + ((e && e.message) || e);
      toast('합성에 실패했어요');
    }
    dom.stackRun.disabled = false;
  }

  /* ---- ② pano v11 (UI) ---- */

  function panoInvalidate() {
    panoResetAlign();
    st.pano.result = null;
    if (dom.panoSave) dom.panoSave.disabled = true;
    var c = dom.panoCanvas;
    if (c) { c.width = 0; c.height = 0; }
    if (dom.panoOverlay) { dom.panoOverlay.width = 0; dom.panoOverlay.height = 0; }
    updatePanoNudge();
  }

  function panoResetAlign() {
    st.pano.align = null;
    st.pano.adj = {};
    st.pano.sel = -1;
    st.pano.freePos = null;
    st.pano.drag = null;
  }

  function panoFreePos(frames) {
    var out = [], cols = Math.ceil(Math.sqrt(frames.length));
    for (var i = 0; i < frames.length; i++) {
      out.push({ x: (i % cols) * Math.round(frames[i].w * 0.72), y: Math.floor(i / cols) * Math.round(frames[i].h * 0.72) });
    }
    return out;
  }

  function panoAlignSummary(al) {
    var txt = al.tree.map(function (e) {
      return (e.a + 1) + '→' + (e.b + 1) + ' dx' + (e.dx >= 0 ? '+' : '') + e.dx + ' dy' + (e.dy >= 0 ? '+' : '') + e.dy + ' (NCC ' + fmt2(e.ncc) + ')';
    }).join(' · ');
    return txt;
  }

  async function runPanoAlign(silent) {
    var frames = st.pano.frames;
    if (frames.length < 2) { if (!silent) toast('파노라마는 2장 이상 필요해요'); return null; }
    if (st.pano.layout === 'free') st.pano.freePos = panoFreePos(frames);
    dom.panoInfo.textContent = '2D 정렬 중… (' + frames.length + '장 · ' + panoLayoutName(st.pano.layout) + ')';
    await nextTick();
    try {
      var al = alignPanorama2D(frames, { layout: st.pano.layout, freePos: st.pano.freePos });
      if (!al) { toast('정렬할 수 없어요'); return null; }
      st.pano.align = al;
      st.pano.adj = {};
      st.pano.sel = -1;
      var nccs = al.tree.filter(function (e) { return e.ncc != null; });
      var avg = nccs.length ? nccs.reduce(function (a, e) { return a + e.ncc; }, 0) / nccs.length : 0;
      var txt = panoAlignSummary(al);
      dom.panoInfo.textContent = '2D 자동 정렬 · ' + panoLayoutName(st.pano.layout) + ' · 기준 ' + (al.anchor + 1) + '번 · ' +
        (txt || '겹침을 찾지 못했어요 — 배치 모드를 바꿔 보세요') +
        (al.unplaced.length ? ' · 미연결 ' + al.unplaced.length + '장' : '') + ' · ' + al.ms + 'ms';
      if (!silent) toast(al.tree.length ? ('2D 자동 정렬 완료 — 평균 NCC ' + fmt2(avg)) : '겹치는 사진을 찾지 못했어요 — 배치 모드를 바꿔 보세요');
      return al;
    } catch (e) {
      dom.panoInfo.textContent = '정렬 실패: ' + ((e && e.message) || e);
      if (!silent) toast('정렬에 실패했어요');
      return null;
    }
  }

  async function runPano() {
    var frames = st.pano.frames;
    if (frames.length < 2) { toast('파노라마는 2장 이상 필요해요'); return; }
    if (st.pano.layout === 'free') {
      if (!st.pano.freePos || st.pano.freePos.length !== frames.length) st.pano.freePos = panoFreePos(frames);
      st.pano.align = alignPanorama2D(frames, { layout: 'free', freePos: st.pano.freePos });
    } else if (!st.pano.align) {
      var al0 = await runPanoAlign(true);
      if (!al0) return;
    }
    dom.panoInfo.textContent = '2D 합성 중… (' + frames.length + '장)';
    await nextTick();
    try {
      var res = compositePanorama2D(frames, st.pano.align, {
        crop: st.pano.crop, expComp: st.pano.expComp, blend: st.pano.blend, adjustments: st.pano.adj
      });
      if (!res) { toast('합성할 수 없어요'); return; }
      var cv = dom.panoCanvas;
      cv.width = res.width; cv.height = res.height;
      cv.getContext('2d').drawImage(res.canvas, 0, 0);
      st.pano.result = res;
      dom.panoSave.disabled = false;
      drawPanoOverlay();
      updatePanoNudge();
      var al = st.pano.align;
      var edgesTxt = al.tree.map(function (e) {
        return (e.a + 1) + '→' + (e.b + 1) + ' dx' + (e.dx >= 0 ? '+' : '') + e.dx + ' dy' + (e.dy >= 0 ? '+' : '') + e.dy;
      }).join(' · ');
      dom.panoInfo.textContent = '2D 파노라마 ' + res.width + '×' + res.height + ' · ' + panoLayoutName(st.pano.layout) +
        ' · 타일 ' + frames.length + '장' + (edgesTxt ? ' · ' + edgesTxt : '') +
        ' · 페더링 ' + (res.blend === 'linear' ? '선형' : '코사인') +
        (res.expComp ? ' · 노출 보정 ON' : '') +
        (st.pano.crop ? (Math.round(res.fullWidth - res.crop.w) + Math.round(res.fullHeight - res.crop.h) > 0
          ? ' · 빈 테두리 크롭 ' + Math.round(res.fullWidth - res.crop.w) + '×' + Math.round(res.fullHeight - res.crop.h) + 'px' : '') : ' · 크롭 없음') +
        ' · ' + res.ms + 'ms';
      toast('2D 파노라마 합성 완료 — ' + res.width + '×' + res.height);
    } catch (e) {
      dom.panoInfo.textContent = '합성 실패: ' + ((e && e.message) || e);
      toast('합성에 실패했어요');
    }
  }

  function panoOverlayPoint(ev) {
    var c = dom.panoOverlay;
    var r = c.getBoundingClientRect();
    return { x: (ev.clientX - r.left) * (c.width / Math.max(1, r.width)), y: (ev.clientY - r.top) * (c.height / Math.max(1, r.height)) };
  }

  function panoTileAt(pt) {
    var res = st.pano.result;
    if (!res) return -1;
    for (var k = res.placements.length - 1; k >= 0; k--) {
      var p = res.placements[k];
      if (pt.x >= p.x && pt.x < p.x + p.w && pt.y >= p.y && pt.y < p.y + p.h) return k;
    }
    return -1;
  }

  function drawPanoOverlay() {
    var c = dom.panoOverlay, res = st.pano.result;
    if (!c) return;
    if (!res) { c.width = 0; c.height = 0; return; }
    if (c.width !== res.width || c.height !== res.height) { c.width = res.width; c.height = res.height; }
    var ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);
    var lw = Math.max(2, Math.round(Math.min(res.width, res.height) / 170));
    var drag = st.pano.drag;
    for (var k = 0; k < res.placements.length; k++) {
      var p = res.placements[k];
      var on = k === st.pano.sel;
      var ox = 0, oy = 0;
      if (on && drag && drag.moved) { ox = (drag.ox || 0) * res.scale; oy = (drag.oy || 0) * res.scale; }
      ctx.save();
      ctx.lineWidth = on ? lw * 2 : lw;
      ctx.strokeStyle = on ? '#378EF0' : 'rgba(255,255,255,0.52)';
      ctx.setLineDash(on ? [] : [lw * 5, lw * 4]);
      var inset = on ? lw : lw / 2 + 1;
      ctx.strokeRect(p.x + ox + inset, p.y + oy + inset, Math.max(1, p.w - inset * 2), Math.max(1, p.h - inset * 2));
      ctx.setLineDash([]);
      var fs = Math.max(13, Math.round(lw * 4.6));
      ctx.font = '600 ' + fs + 'px "Inter", "Noto Sans KR", "Pretendard", system-ui, sans-serif';
      var adj = st.pano.adj[p.i];
      var label = (k + 1) + '번' + (on && adj ? ' (' + (adj.x >= 0 ? '+' : '') + adj.x + ', ' + (adj.y >= 0 ? '+' : '') + adj.y + ')' : '');
      var tw = ctx.measureText(label).width;
      var bx = p.x + ox + inset + lw * 2, by = p.y + oy + inset + lw * 2;
      ctx.fillStyle = on ? 'rgba(20,115,230,0.94)' : 'rgba(16,16,18,0.72)';
      ctx.fillRect(bx, by, tw + fs * 0.7, fs * 1.5);
      ctx.fillStyle = '#FFFFFF';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, bx + fs * 0.35, by + fs * 0.78);
      ctx.restore();
    }
  }

  function updatePanoNudge() {
    var wrap = dom.panoNudge;
    if (!wrap) return;
    var res = st.pano.result;
    if (!res) { wrap.hidden = true; return; }
    wrap.hidden = false;
    var sel = st.pano.sel;
    if (sel >= 0 && sel < res.placements.length) {
      var pl = res.placements[sel];
      var fr = st.pano.frames[pl.i];
      dom.panoSelName.textContent = '타일 ' + (sel + 1) + ' · ' + String(fr ? fr.name : '').replace(/\.[^.]+$/, '').slice(0, 16);
      var a = st.pano.adj[pl.i] || { x: 0, y: 0 };
      dom.panoAdjVal.textContent = 'dx ' + (a.x >= 0 ? '+' : '') + a.x + 'px · dy ' + (a.y >= 0 ? '+' : '') + a.y + 'px';
    } else {
      dom.panoSelName.textContent = '타일 클릭 또는 드래그로 선택';
      dom.panoAdjVal.textContent = '';
    }
  }

  function nudgePanoTile(dx, dy) {
    var res = st.pano.result;
    if (!res) return;
    if (st.pano.sel < 0) { toast('미리보기에서 옮길 타일을 먼저 클릭하세요'); return; }
    var idx = res.placements[st.pano.sel].i;
    var a = st.pano.adj[idx] || (st.pano.adj[idx] = { x: 0, y: 0 });
    a.x += dx; a.y += dy;
    runPano();
  }

  function bindPanoOverlay() {
    var c = dom.panoOverlay;
    if (!c) return;
    c.addEventListener('pointerdown', function (ev) {
      var res = st.pano.result;
      if (!res) return;
      var pt = panoOverlayPoint(ev);
      var k = panoTileAt(pt);
      if (k < 0) return;
      st.pano.sel = k;
      var idx = res.placements[k].i;
      var cur = st.pano.adj[idx] || { x: 0, y: 0 };
      st.pano.drag = { k: k, idx: idx, startX: ev.clientX, startY: ev.clientY, ax: cur.x, ay: cur.y, moved: false, ox: 0, oy: 0 };
      try { c.setPointerCapture(ev.pointerId); } catch (e) {}
      drawPanoOverlay();
      updatePanoNudge();
      ev.preventDefault();
    });
    c.addEventListener('pointermove', function (ev) {
      var d = st.pano.drag;
      if (!d) return;
      var res = st.pano.result;
      if (!res) return;
      var r = c.getBoundingClientRect();
      var dxCss = ev.clientX - d.startX, dyCss = ev.clientY - d.startY;
      if (!d.moved && Math.abs(dxCss) + Math.abs(dyCss) < 4) return;
      d.moved = true;
      var cpxPerCss = res.width / Math.max(1, r.width);
      d.ox = Math.round(dxCss * cpxPerCss / res.scale);
      d.oy = Math.round(dyCss * cpxPerCss / res.scale);
      drawPanoOverlay();
      dom.panoAdjVal.textContent = 'dx ' + (d.ax + d.ox >= 0 ? '+' : '') + (d.ax + d.ox) + 'px · dy ' + (d.ay + d.oy >= 0 ? '+' : '') + (d.ay + d.oy) + 'px';
    });
    function endPanoDrag(ev) {
      var d = st.pano.drag;
      if (!d) return;
      st.pano.drag = null;
      if (d.moved && (Math.abs(d.ox) + Math.abs(d.oy)) >= 1) {
        var a = st.pano.adj[d.idx] || (st.pano.adj[d.idx] = { x: 0, y: 0 });
        a.x = d.ax + d.ox; a.y = d.ay + d.oy;
        runPano();
      } else {
        drawPanoOverlay();
        updatePanoNudge();
      }
    }
    c.addEventListener('pointerup', endPanoDrag);
    c.addEventListener('pointercancel', endPanoDrag);
  }

  /* ---- ③ relief ---- */

  function reliefSourceImage() {
    var frames = st.relief.frames;
    if (!frames.length) return null;
    if (frames.length >= 2 && st.relief.useAvg) {
      var w0 = frames[0].w, h0 = frames[0].h;
      var s = Math.min(1, 1280 / Math.max(w0, h0));
      var tw = Math.max(1, Math.round(w0 * s)), th = Math.max(1, Math.round(h0 * s));
      var list = frames.map(function (f) { return frameImageData(f, tw, th); });
      return stackFrames(list, 'average');
    }
    var fr = frames[0];
    var s2 = Math.min(1, 1280 / Math.max(fr.w, fr.h));
    return frameImageData(fr, Math.max(1, Math.round(fr.w * s2)), Math.max(1, Math.round(fr.h * s2)));
  }

  function sizeReliefCanvas() {
    var c = dom.reliefCanvas;
    if (!c) return;
    var rect = c.getBoundingClientRect();
    var cssW = Math.max(240, Math.round(rect.width || 360));
    var cssH = Math.max(220, Math.round(cssW * 0.68));
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    if (c.width !== Math.round(cssW * dpr) || c.height !== Math.round(cssH * dpr)) {
      c.width = Math.round(cssW * dpr);
      c.height = Math.round(cssH * dpr);
    }
    c.style.height = cssH + 'px';
  }

  function drawRelief() {
    if (!st.relief.relief) return;
    sizeReliefCanvas();
    renderRelief(dom.reliefCanvas, st.relief.relief, {
      rx: st.relief.rx, ry: st.relief.ry, zoom: st.relief.zoom,
      depth: st.relief.depth, tex: st.relief.tex, wire: st.relief.wire
    });
  }

  function runRelief() {
    var frames = st.relief.frames;
    if (!frames.length) { toast('릴리프로 만들 사진을 넣어 주세요'); return; }
    try {
      var img = reliefSourceImage();
      var relief = buildRelief(img, { cols: 56 });
      st.relief.relief = relief;
      st.relief.rx = -0.55; st.relief.ry = 0.55; st.relief.zoom = 1;
      drawRelief();
      dom.reliefObj.disabled = false;
      dom.reliefInfo.textContent = '2.5D 릴리프 메쉬 ' + relief.gw + '×' + relief.gh + ' (' + (relief.gw * relief.gh) + ' 정점 · ' + ((relief.gw - 1) * (relief.gh - 1)) + ' 사각면)' +
        (frames.length >= 2 && st.relief.useAvg ? ' · ' + frames.length + '장 평균 높이맵' : ' · 원본 ' + relief.srcW + '×' + relief.srcH);
      toast('릴리프 완성 — 드래그로 돌려 보세요');
    } catch (e) {
      dom.reliefInfo.textContent = '릴리프 실패: ' + ((e && e.message) || e);
      toast('릴리프를 만들지 못했어요');
    }
  }

  function exportObj() {
    if (!st.relief.relief) { toast('먼저 릴리프를 만들어 주세요'); return; }
    var txt = buildObj(st.relief.relief, { depth: st.relief.depth });
    downloadTextBlob(txt, '포토셀렉터_2.5D릴리프_' + stamp() + '.obj', 'text/plain');
    dom.reliefInfo.textContent = 'OBJ 내보내기 — ' + txt.length + '바이트 · v ' + (txt.match(/^v /gm) || []).length + '개 · vt ' + (txt.match(/^vt /gm) || []).length + '개 · f ' + (txt.match(/^f /gm) || []).length + '개';
    toast('OBJ 파일을 내보냈어요');
  }

  function renderSetCheck() {
    var box = dom.reliefSetList;
    if (!box) return;
    var all = (window.PSApp && window.PSApp.getAllPhotos) ? window.PSApp.getAllPhotos() : [];
    var src = all.length ? all : (window.PSApp && window.PSApp.getSelectedPhotos ? window.PSApp.getSelectedPhotos() : []);
    var r = analyzeScanSet(src);
    var h = '<p class="set-line"><b>총 ' + r.total + '장</b> · 초점 좋음 ' + r.sharpOk + '장 · 초점 흐림 ' + r.soft.length + '장 · 노출 튀는 컷 ' + r.exposure.length + '장 · 연사 중복 ' + r.dup + '장 · <b>3D 앱에 넘길 추천 ' + r.recommended + '장</b></p>';
    h += '<ul class="set-notes">' + r.notes.map(function (n) { return '<li>' + n + '</li>'; }).join('') + '</ul>';
    if (r.soft.length) {
      h += '<details class="set-details"><summary>초점 흐린 컷 ' + r.soft.length + '장 보기</summary><ul>' + r.soft.slice(0, 40).map(function (x) {
        return '<li>' + String(x.name).replace(/[<>&]/g, '') + ' — 초점 ' + (window.PSScoreScale ? window.PSScoreScale.toDisplay(x.sharp) : Math.round(x.sharp * 3 - 100)) + '점</li>';
      }).join('') + '</ul></details>';
    }
    if (r.exposure.length) {
      h += '<details class="set-details"><summary>노출 튀는 컷 ' + r.exposure.length + '장 보기</summary><ul>' + r.exposure.slice(0, 40).map(function (x) {
        return '<li>' + String(x.name).replace(/[<>&]/g, '') + (x.mean != null ? ' — 평균 휘도 ' + Math.round(x.mean) : '') + '</li>';
      }).join('') + '</ul></details>';
    }
    box.innerHTML = h;
  }

  /* ---- info text refresh ---- */

  function refreshInfo(tool) {
    var frames = listOf(tool);
    if (tool === 'stack') {
      dom.stackResNote.textContent = frames.length ? frames.length + '장' : '';
      if (!st.stack.result) dom.stackInfo.textContent = frames.length ? frames.length + '장 준비됨 — 합성 모드를 고르고 “합성하기”' : '';
    } else if (tool === 'pano') {
      if (!frames.length) dom.panoInfo.textContent = '';
      else if (!st.pano.align) dom.panoInfo.textContent = frames.length + '장 준비됨 — 배치 모드를 고르고 “자동 정렬” 또는 “합성하기”를 누르세요 (' + panoLayoutName(st.pano.layout) + ')';
    } else if (tool === 'relief' && dom.reliefInfo) {
      if (!st.relief.relief) dom.reliefInfo.textContent = frames.length ? frames.length + '장 준비됨 — “릴리프 만들기”' : '';
      renderSetCheck();
    }
  }

  /* ================================================================== */
  /* v11 ④ EXIF 프레임 — Exif Frame 스타일 프리미엄 프레임 스튜디오          */
  /*   · 인라인 벡터 브랜드 마크 14종(외부 이미지 0)                        */
  /*   · 프리미엄 템플릿 6종 · 비율 5종 · 표시 요소 개별 토글               */
  /*   · 여러 장 선택 → 같은 템플릿·설정으로 일괄 렌더링·저장               */
  /* ================================================================== */

  var FRAME_TEMPLATES = [
    { id: 'classic', name: '클래식 화이트', sub: '순백 하단 바' },
    { id: 'gallery', name: '갤러리 매트', sub: '전시 여백 캡션' },
    { id: 'dark', name: '다크 필름', sub: '차콜 #0E0E10' },
    { id: 'blur', name: '블러 카드', sub: '블러 배경 + 카드' },
    { id: 'film', name: '필름 보더', sub: '검정 필름 테두리' },
    { id: 'minimal', name: '미니멀 센터', sub: '중앙 로고 1줄' }
  ];
  // v12.1: Exif Frame 실제 앱 테마 16종(exif-frame.js)을 앞에 합친다 — 기본 테마는 Strap
  if (window.PSExifFrame && window.PSExifFrame.TEMPLATES) {
    FRAME_TEMPLATES = window.PSExifFrame.TEMPLATES.map(function (t) { return { id: t.id, name: t.name, sub: t.sub }; }).concat(FRAME_TEMPLATES);
  }
  var FRAME_RATIOS = [
    { id: 'orig', name: '원본' },
    { id: '4:5', name: '4:5 인스타', v: 4 / 5 },
    { id: '1:1', name: '1:1', v: 1 },
    { id: '16:9', name: '16:9', v: 16 / 9 },
    { id: '3:4', name: '3:4', v: 3 / 4 }
  ];
  var FRAME_FORMATS = {
    png: { mime: 'image/png', ext: 'png', q: undefined },
    webp: { mime: 'image/webp', ext: 'webp', q: 0.92 },
    jpeg: { mime: 'image/jpeg', ext: 'jpg', q: 0.93 }
  };
  var FRAME_TOGGLES = [
    { id: 'brand', name: '브랜드 로고' }, { id: 'camera', name: '카메라명' }, { id: 'lens', name: '렌즈' },
    { id: 'settings', name: '촬영 세팅' }, { id: 'date', name: '촬영 일시' }, { id: 'gps', name: 'GPS' }, { id: 'caption', name: '캡션' }
  ];
  var FRAME_BRANDS = [
    { id: 'auto', name: '자동 (EXIF 인식)' }, { id: 'canon', name: 'Canon' }, { id: 'sony', name: 'SONY' }, { id: 'nikon', name: 'Nikon' },
    { id: 'fujifilm', name: 'FUJIFILM' }, { id: 'leica', name: 'Leica (레드 닷)' }, { id: 'lumix', name: 'LUMIX / Panasonic' },
    { id: 'olympus', name: 'OLYMPUS / OM SYSTEM' }, { id: 'ricoh', name: 'RICOH' }, { id: 'pentax', name: 'PENTAX' },
    { id: 'hasselblad', name: 'HASSELBLAD' }, { id: 'apple', name: 'Apple' }, { id: 'samsung', name: 'SAMSUNG' },
    { id: 'xiaomi', name: 'Xiaomi' }, { id: 'generic', name: '일반 / 미확인' }
  ];
  var EXIF_MAX_ITEMS = 40;

  function frameFont(weight, size) {
    return Math.round(weight) + ' ' + (Math.round(size * 100) / 100) + 'px "Inter", "Noto Sans KR", "Pretendard", system-ui, sans-serif';
  }

  /* ---------- 브랜드 벡터 워드마크용 스트로크 글리프 (0..1 박스) ---------- */
  var STROKE_GLYPHS = {
    A: [[[0, 1], [0.5, 0], [1, 1]], [[0.2, 0.68], [0.8, 0.68]]],
    B: [[[0, 0], [0, 1]], [[0, 0], [0.72, 0], [0.96, 0.12], [0.96, 0.38], [0.72, 0.5], [0, 0.5]], [[0, 0.5], [0.78, 0.5], [1, 0.63], [1, 0.87], [0.78, 1], [0, 1]]],
    C: [[[1, 0.15], [0.78, 0], [0.24, 0], [0, 0.18], [0, 0.82], [0.24, 1], [0.78, 1], [1, 0.85]]],
    D: [[[0, 0], [0, 1]], [[0, 0], [0.58, 0], [1, 0.2], [1, 0.8], [0.58, 1], [0, 1]]],
    E: [[[1, 0], [0, 0], [0, 1], [1, 1]], [[0, 0.5], [0.72, 0.5]]],
    F: [[[1, 0], [0, 0], [0, 1]], [[0, 0.5], [0.72, 0.5]]],
    G: [[[1, 0.15], [0.78, 0], [0.24, 0], [0, 0.18], [0, 0.82], [0.24, 1], [0.78, 1], [1, 0.84], [1, 0.54], [0.56, 0.54]]],
    H: [[[0, 0], [0, 1]], [[1, 0], [1, 1]], [[0, 0.5], [1, 0.5]]],
    I: [[[0.5, 0], [0.5, 1]]],
    J: [[[0.86, 0], [0.86, 0.8], [0.64, 1], [0.22, 1], [0, 0.82]]],
    K: [[[0, 0], [0, 1]], [[1, 0], [0, 0.56]], [[0.3, 0.4], [1, 1]]],
    L: [[[0, 0], [0, 1], [1, 1]]],
    M: [[[0, 1], [0, 0], [0.5, 0.62], [1, 0], [1, 1]]],
    N: [[[0, 1], [0, 0], [1, 1], [1, 0]]],
    O: [[[0.24, 0], [0.76, 0], [1, 0.18], [1, 0.82], [0.76, 1], [0.24, 1], [0, 0.82], [0, 0.18], [0.24, 0]]],
    P: [[[0, 1], [0, 0], [0.8, 0], [1, 0.14], [1, 0.4], [0.8, 0.54], [0, 0.54]]],
    Q: [[[0.24, 0], [0.76, 0], [1, 0.18], [1, 0.82], [0.76, 1], [0.24, 1], [0, 0.82], [0, 0.18], [0.24, 0]], [[0.66, 0.68], [1, 1]]],
    R: [[[0, 1], [0, 0], [0.8, 0], [1, 0.14], [1, 0.4], [0.8, 0.54], [0, 0.54]], [[0.5, 0.54], [1, 1]]],
    S: [[[1, 0.14], [0.78, 0], [0.22, 0], [0, 0.15], [0, 0.34], [0.22, 0.47], [0.78, 0.53], [1, 0.66], [1, 0.85], [0.78, 1], [0.22, 1], [0, 0.86]]],
    T: [[[0, 0], [1, 0]], [[0.5, 0], [0.5, 1]]],
    U: [[[0, 0], [0, 0.82], [0.24, 1], [0.76, 1], [1, 0.82], [1, 0]]],
    V: [[[0, 0], [0.5, 1], [1, 0]]],
    W: [[[0, 0], [0.22, 1], [0.5, 0.35], [0.78, 1], [1, 0]]],
    X: [[[0, 0], [1, 1]], [[1, 0], [0, 1]]],
    Y: [[[0, 0], [0.5, 0.5], [1, 0]], [[0.5, 0.5], [0.5, 1]]],
    Z: [[[0, 0], [1, 0], [0, 1], [1, 1]]],
    '0': [[[0.24, 0], [0.76, 0], [1, 0.18], [1, 0.82], [0.76, 1], [0.24, 1], [0, 0.82], [0, 0.18], [0.24, 0]]],
    '1': [[[0.24, 0.2], [0.5, 0], [0.5, 1]], [[0.2, 1], [0.8, 1]]],
    '2': [[[0, 0.2], [0.24, 0], [0.76, 0], [1, 0.18], [1, 0.38], [0, 1], [1, 1]]],
    '3': [[[0, 0.14], [0.24, 0], [0.76, 0], [1, 0.16], [1, 0.36], [0.76, 0.5], [0.3, 0.5]], [[0.76, 0.5], [1, 0.64], [1, 0.84], [0.76, 1], [0.24, 1], [0, 0.86]]],
    '4': [[[0.78, 1], [0.78, 0], [0, 0.68], [1, 0.68]]],
    '5': [[[1, 0], [0.1, 0], [0.04, 0.46], [0.24, 0.4], [0.76, 0.4], [1, 0.56], [1, 0.82], [0.76, 1], [0.22, 1], [0, 0.86]]],
    '6': [[[0.96, 0.14], [0.74, 0], [0.24, 0], [0, 0.2], [0, 0.8], [0.24, 1], [0.76, 1], [1, 0.82], [1, 0.62], [0.76, 0.48], [0.06, 0.48]]],
    '7': [[[0, 0], [1, 0], [0.4, 1]]],
    '8': [[[0.24, 0.5], [0.04, 0.36], [0.04, 0.16], [0.24, 0], [0.76, 0], [0.96, 0.16], [0.96, 0.36], [0.76, 0.5], [0.24, 0.5], [0, 0.64], [0, 0.84], [0.24, 1], [0.76, 1], [1, 0.84], [1, 0.64], [0.76, 0.5]]],
    '9': [[[0.94, 0.52], [0.24, 0.52], [0, 0.38], [0, 0.18], [0.24, 0], [0.76, 0], [1, 0.2], [1, 0.8], [0.76, 1], [0.26, 1], [0.04, 0.86]]]
  };

  /* 스트로크 워드마크. (x, y)는 세로 중앙 기준, align 으로 정렬. 그린 너비 반환 */
  function drawStrokeWord(ctx, text, x, y, h, opt) {
    opt = opt || {};
    var wt = (opt.weight || 0.14) * h;
    var gw = (opt.gw || 0.56) * h;
    var adv = (opt.adv || 0.70) * h;
    var tr = (opt.tracking != null ? opt.tracking : 0.10) * h;
    var slant = opt.italic ? 0.16 * h : 0;
    var n = text.length;
    var width = (n - 1) * (adv + tr) + gw;
    var startX = x;
    if (opt.align === 'right') startX = x - width;
    else if (opt.align === 'center') startX = x - width / 2;
    var top = y - h / 2;
    ctx.save();
    ctx.strokeStyle = opt.color || '#111111';
    ctx.lineWidth = wt;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    var cx = startX;
    for (var i = 0; i < n; i++) {
      var g = STROKE_GLYPHS[text.charAt(i)];
      if (g) {
        for (var s = 0; s < g.length; s++) {
          var seg = g[s];
          ctx.beginPath();
          for (var pt = 0; pt < seg.length; pt++) {
            var t = seg[pt][1];
            var gx = cx + seg[pt][0] * gw + (1 - t) * slant;
            var gy = top + t * h;
            if (pt === 0) ctx.moveTo(gx, gy); else ctx.lineTo(gx, gy);
          }
          ctx.stroke();
        }
      }
      cx += adv + tr;
    }
    ctx.restore();
    return width;
  }

  function frameRoundRect(ctx, x, y, w, h, r) {
    r = Math.min(Math.max(0, r || 0), w / 2, h / 2);
    ctx.beginPath();
    if (r < 0.5) { ctx.rect(x, y, w, h); return; }
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function brandInk(mode, darkHex, lightHex) {
    return mode === 'light' ? (lightHex || '#F2F2F4') : (darkHex || '#111111');
  }

  function drawAppleMark(ctx, x, y, h, mode, align) {
    var w = h * 0.84;
    var left = align === 'right' ? x - w : (align === 'center' ? x - w / 2 : x);
    var top = y - h / 2;
    ctx.save();
    ctx.fillStyle = brandInk(mode, '#161617', '#F4F4F6');
    ctx.translate(left, top);
    ctx.scale(w, h);
    // 잎
    ctx.beginPath();
    ctx.moveTo(0.50, 0.21);
    ctx.bezierCurveTo(0.50, 0.08, 0.61, 0.01, 0.76, 0.02);
    ctx.bezierCurveTo(0.76, 0.14, 0.65, 0.22, 0.50, 0.21);
    ctx.closePath(); ctx.fill();
    // 몸통 (한 입 베어 문 오른쪽 곡선 포함)
    ctx.beginPath();
    ctx.moveTo(0.50, 0.27);
    ctx.bezierCurveTo(0.43, 0.20, 0.32, 0.16, 0.22, 0.22);
    ctx.bezierCurveTo(0.06, 0.31, 0.01, 0.53, 0.08, 0.72);
    ctx.bezierCurveTo(0.14, 0.88, 0.28, 1.00, 0.38, 0.96);
    ctx.bezierCurveTo(0.44, 0.95, 0.47, 0.92, 0.50, 0.92);
    ctx.bezierCurveTo(0.53, 0.92, 0.56, 0.95, 0.62, 0.96);
    ctx.bezierCurveTo(0.72, 1.00, 0.85, 0.90, 0.91, 0.75);
    ctx.bezierCurveTo(0.90, 0.71, 0.84, 0.69, 0.83, 0.63);
    ctx.bezierCurveTo(0.81, 0.55, 0.84, 0.47, 0.92, 0.44);
    ctx.bezierCurveTo(0.93, 0.35, 0.84, 0.22, 0.72, 0.21);
    ctx.bezierCurveTo(0.63, 0.21, 0.56, 0.30, 0.50, 0.27);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    return w;
  }

  function drawXiaomiMark(ctx, x, y, h, mode, align) {
    var s = h * 1.0;
    var left = align === 'right' ? x - s : (align === 'center' ? x - s / 2 : x);
    var top = y - s / 2;
    ctx.save();
    ctx.fillStyle = '#FF6900';
    frameRoundRect(ctx, left, top, s, s, s * 0.24);
    ctx.fill();
    ctx.restore();
    drawStrokeWord(ctx, 'MI', left + s / 2, y + s * 0.01, s * 0.42, { color: '#FFFFFF', weight: 0.22, tracking: 0.08, adv: 0.70, gw: 0.54, align: 'center' });
    return s;
  }

  function drawLeicaMark(ctx, x, y, h, mode, align) {
    var d = h * 1.02, r = d / 2;
    var cx = align === 'right' ? x - r : (align === 'center' ? x : x + r);
    ctx.save();
    ctx.fillStyle = '#E20613';
    ctx.beginPath(); ctx.arc(cx, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    drawStrokeWord(ctx, 'LEICA', cx, y + h * 0.01, h * 0.27, { color: '#FFFFFF', weight: 0.16, tracking: 0.07, adv: 0.57, gw: 0.46, align: 'center', italic: true });
    return d;
  }

  var BRANDS = {
    canon: { label: 'Canon', draw: function (ctx, x, y, h, mode, align) {
      return drawStrokeWord(ctx, 'CANON', x, y, h, { color: '#CC0000', weight: 0.18, tracking: 0.04, adv: 0.72, gw: 0.58, align: align, italic: true });
    } },
    sony: { label: 'SONY', draw: function (ctx, x, y, h, mode, align) {
      return drawStrokeWord(ctx, 'SONY', x, y, h, { color: brandInk(mode, '#0B0B0C', '#F4F4F6'), weight: 0.20, tracking: 0.13, adv: 0.66, gw: 0.54, align: align });
    } },
    nikon: { label: 'Nikon', draw: function (ctx, x, y, h, mode, align) {
      return drawStrokeWord(ctx, 'NIKON', x, y, h, { color: brandInk(mode, '#111111', '#F4F4F6'), weight: 0.18, tracking: 0.06, adv: 0.70, gw: 0.56, align: align, italic: true });
    } },
    fujifilm: { label: 'FUJIFILM', draw: function (ctx, x, y, h, mode, align) {
      return drawStrokeWord(ctx, 'FUJIFILM', x, y, h, { color: brandInk(mode, '#111111', '#F4F4F6'), weight: 0.15, tracking: 0.08, adv: 0.63, gw: 0.52, align: align });
    } },
    leica: { label: 'Leica', draw: drawLeicaMark },
    lumix: { label: 'LUMIX', draw: function (ctx, x, y, h, mode, align) {
      return drawStrokeWord(ctx, 'LUMIX', x, y, h, { color: brandInk(mode, '#0A3557', '#F4F4F6'), weight: 0.19, tracking: 0.10, adv: 0.68, gw: 0.55, align: align });
    } },
    olympus: { label: 'OLYMPUS', draw: function (ctx, x, y, h, mode, align, info) {
      var s = String((info && info.make || '') + ' ' + (info && info.model || '')).toUpperCase();
      var om = /OM[ -]?SYSTEM|OM-[0-9]/.test(s);
      return drawStrokeWord(ctx, om ? 'OM SYSTEM' : 'OLYMPUS', x, y, h, { color: brandInk(mode, '#0A0A0A', '#F4F4F6'), weight: 0.16, tracking: 0.09, adv: 0.62, gw: 0.52, align: align });
    } },
    ricoh: { label: 'RICOH', draw: function (ctx, x, y, h, mode, align) {
      return drawStrokeWord(ctx, 'RICOH', x, y, h, { color: brandInk(mode, '#111111', '#F4F4F6'), weight: 0.18, tracking: 0.10, adv: 0.68, gw: 0.56, align: align });
    } },
    pentax: { label: 'PENTAX', draw: function (ctx, x, y, h, mode, align) {
      return drawStrokeWord(ctx, 'PENTAX', x, y, h, { color: brandInk(mode, '#111111', '#F4F4F6'), weight: 0.17, tracking: 0.08, adv: 0.65, gw: 0.54, align: align });
    } },
    hasselblad: { label: 'HASSELBLAD', draw: function (ctx, x, y, h, mode, align) {
      return drawStrokeWord(ctx, 'HASSELBLAD', x, y, h, { color: brandInk(mode, '#111111', '#F4F4F6'), weight: 0.13, tracking: 0.12, adv: 0.58, gw: 0.48, align: align });
    } },
    apple: { label: 'Apple', draw: drawAppleMark },
    samsung: { label: 'SAMSUNG', draw: function (ctx, x, y, h, mode, align) {
      return drawStrokeWord(ctx, 'SAMSUNG', x, y, h, { color: brandInk(mode, '#1428A0', '#F4F4F6'), weight: 0.18, tracking: 0.05, adv: 0.68, gw: 0.56, align: align });
    } },
    xiaomi: { label: 'Xiaomi', draw: drawXiaomiMark },
    generic: { label: 'CAMERA', draw: function (ctx, x, y, h, mode, align) {
      return drawStrokeWord(ctx, 'CAMERA', x, y, h, { color: brandInk(mode, '#5A5A60', '#C9C9CE'), weight: 0.12, tracking: 0.18, adv: 0.65, gw: 0.52, align: align });
    } }
  };

  function drawBrandMark(ctx, brand, x, y, h, mode, align, info) {
    var B = BRANDS[brand] || BRANDS.generic;
    ctx.save();
    try { B.draw(ctx, x, y, h, mode, align, info || {}); } catch (e) {}
    ctx.restore();
  }

  function detectBrand(make, model) {
    var s = String((make || '') + ' ' + (model || '')).toLowerCase().trim();
    if (!s) return 'generic';
    if (/canon/.test(s)) return 'canon';
    if (/sony|ilce|ilca|sl[ta]-|dsc-|nex-|alpha|α/.test(s)) return 'sony';
    if (/nikon|coolpix|\bzs-|\bd[0-9]{3,4}[a-z]?\b/.test(s)) return 'nikon';
    if (/fuji/.test(s)) return 'fujifilm';
    if (/leica/.test(s)) return 'leica';
    if (/panasonic|lumix|\bdc-/.test(s)) return 'lumix';
    if (/olympus|om digital|om system|\bom-[0-9]|\be-m[0-9]|\be-pl|\be-p[0-9]|\bpen-/.test(s)) return 'olympus';
    if (/ricoh|\bgr ?(ii|iii|iv|x)\b/.test(s)) return 'ricoh';
    if (/pentax/.test(s)) return 'pentax';
    if (/hasselblad|\bx2d\b|\bx1d\b/.test(s)) return 'hasselblad';
    if (/apple|iphone|ipad/.test(s)) return 'apple';
    if (/samsung|\bsm-|\bgt-|galaxy/.test(s)) return 'samsung';
    if (/xiaomi|redmi|poco/.test(s)) return 'xiaomi';
    return 'generic';
  }

  var SONY_MODELS = {
    'ILCE-7M4': 'α7 IV', 'ILCE-7M3': 'α7 III', 'ILCE-7M2': 'α7 II', 'ILCE-7': 'α7',
    'ILCE-7RM5': 'α7R V', 'ILCE-7RM4': 'α7R IV', 'ILCE-7RM3': 'α7R III', 'ILCE-7RM2': 'α7R II', 'ILCE-7R': 'α7R',
    'ILCE-7SM3': 'α7S III', 'ILCE-7SM2': 'α7S II', 'ILCE-7S': 'α7S',
    'ILCE-7CM2': 'α7C II', 'ILCE-7C': 'α7C', 'ILCE-7CR': 'α7CR',
    'ILCE-1': 'α1', 'ILCE-1M2': 'α1 II', 'ILCE-9M3': 'α9 III', 'ILCE-9M2': 'α9 II', 'ILCE-9': 'α9',
    'ILCE-6700': 'α6700', 'ILCE-6600': 'α6600', 'ILCE-6500': 'α6500', 'ILCE-6400': 'α6400',
    'ILCE-6300': 'α6300', 'ILCE-6100': 'α6100', 'ILCE-6000': 'α6000', 'ILCE-5100': 'α5100'
  };
  var SAMSUNG_MODELS = {
    'SM-S928N': 'Galaxy S24 Ultra', 'SM-S928B': 'Galaxy S24 Ultra', 'SM-S918N': 'Galaxy S23 Ultra', 'SM-S911N': 'Galaxy S23',
    'SM-S921N': 'Galaxy S24', 'SM-S926N': 'Galaxy S24+', 'SM-F966N': 'Galaxy Z Fold6', 'SM-F956N': 'Galaxy Z Fold6',
    'SM-F741N': 'Galaxy Z Flip6', 'SM-S938N': 'Galaxy S25 Ultra', 'SM-S936N': 'Galaxy S25+', 'SM-S931N': 'Galaxy S25'
  };

  function cleanCameraName(make, model, brand) {
    var mk = String(make || '').trim(), md = String(model || '').trim();
    if (!mk && !md) return '';
    if (brand === 'sony') {
      var sm = md.replace(/^sony\s+/i, '').trim();
      return SONY_MODELS[sm.toUpperCase()] || sm || mk;
    }
    if (brand === 'samsung') return SAMSUNG_MODELS[md.toUpperCase()] || md || mk;
    if (brand === 'apple') return md || mk;
    if (brand === 'canon') return md.replace(/^canon\s*/i, '').trim() || md || mk;
    if (brand === 'nikon') return md.replace(/^nikon\s*/i, '').trim() || md || mk;
    if (brand === 'fujifilm') return md.replace(/^fujifilm\s*/i, '').trim() || md || mk;
    if (brand === 'leica') return md.replace(/^leica(\s+camera\s+ag)?\s*/i, '').trim() || md || mk;
    if (brand === 'olympus') return md.replace(/^(olympus|om digital solutions)\s*/i, '').trim() || md || mk;
    if (brand === 'lumix') return md.replace(/^(panasonic|lumix)\s*/i, '').trim() || md || mk;
    if (brand === 'ricoh') return md.replace(/^ricoh\s*/i, '').trim() || md || mk;
    if (brand === 'pentax') return md.replace(/^pentax\s*/i, '').trim() || md || mk;
    if (brand === 'hasselblad') return md.replace(/^hasselblad\s*/i, '').trim() || md || mk;
    if (!mk) return md;
    if (!md) return mk;
    var first = mk.split(' ')[0].toLowerCase();
    if (md.toLowerCase().indexOf(first) === 0) return md;
    return mk + ' ' + md;
  }

  /* EXIF → 프레임 입력 필드 기본값 */
  function fieldsFromExif(exif) {
    var XE = window.PhotoExif || X || {};
    var f = { body: '', lens: '', focal: '', aperture: '', shutter: '', iso: '', date: '', gps: '' };
    var brand = 'generic';
    if (exif && exif.found) {
      brand = detectBrand(exif.make, exif.model);
      f.body = cleanCameraName(exif.make, exif.model, brand) || (XE.bodyText ? XE.bodyText(exif) : '');
      f.lens = (XE.lensText ? XE.lensText(exif) : '') || '';
      f.focal = XE.focalText ? XE.focalText(exif) : '';
      f.aperture = XE.apertureText ? XE.apertureText(exif) : '';
      f.shutter = XE.shutterText ? XE.shutterText(exif) : '';
      f.iso = exif.iso ? ('ISO ' + exif.iso) : '';
      f.date = exif.dateTimeText || exif.dateOnly || '';
      f.gps = exif.gps ? (exif.gps.latText + ' ' + exif.gps.lonText) : '';
    }
    return { fields: f, brand: brand };
  }

  /* ---------- 텍스트 측정·드로잉 (tabular 숫자 고정폭 지원) ---------- */
  function frameTextLayout(ctx, text, opt) {
    ctx.save();
    ctx.font = frameFont(opt.weight || 500, opt.size || 12);
    var sp = opt.spacing || 0;
    var chars = String(text).split('');
    var tabW = ctx.measureText('0').width;
    var widths = [], total = 0;
    for (var i = 0; i < chars.length; i++) {
      var ch = chars[i];
      var w = ctx.measureText(ch).width;
      if (opt.tabular && ch >= '0' && ch <= '9' && w < tabW) w = tabW;
      widths.push(w);
      total += w + (i < chars.length - 1 ? sp : 0);
    }
    ctx.restore();
    var scale = 1;
    if (opt.maxWidth && total > opt.maxWidth) scale = opt.maxWidth / total;
    return { widths: widths, total: total, scale: scale, tabW: tabW };
  }

  function drawFrameText(ctx, text, x, y, opt) {
    if (!text) return 0;
    opt = opt || {};
    var L = frameTextLayout(ctx, text, opt);
    var startX = x;
    if (opt.align === 'right') startX = x - L.total * L.scale;
    else if (opt.align === 'center') startX = x - L.total * L.scale / 2;
    ctx.save();
    ctx.font = frameFont(opt.weight || 500, opt.size || 12);
    ctx.fillStyle = opt.color || '#111111';
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.translate(startX, 0);
    if (L.scale !== 1) ctx.scale(L.scale, 1);
    var chars = String(text).split('');
    var cx = 0;
    var sp = opt.spacing || 0;
    for (var i = 0; i < chars.length; i++) {
      var ch = chars[i];
      var cw = L.widths[i];
      var dx = cx;
      if (opt.tabular && ch >= '0' && ch <= '9') {
        var real = ctx.measureText(ch).width;
        if (cw > real) dx += (cw - real) / 2;
      }
      ctx.fillText(ch, dx, y);
      cx += cw + sp;
    }
    ctx.restore();
    return L.total * L.scale;
  }

  function drawPhotoRect(ctx, src, x, y, w, h, r) {
    ctx.save();
    if (r && r > 0.5) { frameRoundRect(ctx, x, y, w, h, r); ctx.clip(); }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, x, y, w, h);
    ctx.restore();
  }

  function drawBlurCardBg(ctx, src, W, H, PW) {
    var sw = src.width, sh = src.height;
    var sc = Math.max(W / sw, H / sh);
    var dw = sw * sc, dh = sh * sc, dx = (W - dw) / 2, dy = (H - dh) / 2;
    ctx.save();
    var blurR = Math.max(6, PW * 0.05);
    if (typeof ctx.filter === 'string') {
      var ex = blurR * 2.2;
      ctx.filter = 'blur(' + Math.round(blurR) + 'px) brightness(0.78) saturate(1.08)';
      ctx.drawImage(src, dx - ex, dy - ex, dw + ex * 2, dh + ex * 2);
      ctx.filter = 'none';
    } else {
      var small = document.createElement('canvas');
      small.width = 30; small.height = Math.max(1, Math.round(30 * H / W));
      var sctx = small.getContext('2d');
      sctx.imageSmoothingEnabled = true;
      sctx.drawImage(src, 0, 0, small.width, small.height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(small, 0, 0, W, H);
    }
    ctx.restore();
    // 어둡게 + 비네트
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.36)'; ctx.fillRect(0, 0, W, H);
    var vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.max(W, H) * 0.72);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.38)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  function frameLines(model, T) {
    var t = T || {};
    return {
      logo: t.brand ? model.brand : '',
      cam: t.camera ? model.camera : '',
      lens: t.lens ? model.lens : '',
      set: t.settings ? model.settings : '',
      date: t.date ? model.date : '',
      gps: t.gps ? model.gps : '',
      cap: t.caption ? model.caption : ''
    };
  }

  function stackTotal(arr) {
    var s = 0;
    for (var i = 0; i < arr.length; i++) s += arr[i].gap + arr[i].h;
    return s;
  }

  function solveRatio(natW, natH, ratioV) {
    if (!ratioV) return { W: natW, H: natH, addW: 0, addH: 0 };
    var cur = natW / natH;
    if (cur > ratioV) {
      var H2 = Math.round(natW / ratioV);
      return { W: natW, H: H2, addW: 0, addH: H2 - natH };
    }
    var W2 = Math.round(natH * ratioV);
    return { W: W2, H: natH, addW: W2 - natW, addH: 0 };
  }

  /* ---------- 템플릿 1·3: 클래식 화이트 / 다크 필름 (2단 캡션 바) ---------- */
  var MONO_THEMES = {
    classic: { bg: '#FFFFFF', fg: '#121212', sub: '#6E6E73', cap: '#3C3C40', muted: '#7C7C82', line: 'rgba(0,0,0,0.16)', logoMode: 'dark', hairline: false, botF: 0.72 },
    dark: { bg: '#0E0E10', fg: '#F1F1F3', sub: '#9A9AA3', cap: '#CFCFD6', muted: '#8A8A93', line: 'rgba(255,255,255,0.16)', logoMode: 'light', hairline: true, botF: 0.78 }
  };

  function planMono(P, th) {
    var PW = P.PW, PH = P.PH, fz = P.fz, M = P.M, R = P.R, L = P.L, cfg = P.cfg;
    var pad = fz * 0.64;
    var left = [], right = [];
    if (L.cam) left.push({ t: 'text', text: L.cam, size: fz, weight: 700, color: th.fg, h: fz * 1.02, gap: 0 });
    if (L.lens) left.push({ t: 'text', text: L.lens, size: fz * 0.72, weight: 400, color: th.sub, h: fz * 0.78, gap: fz * 0.3 });
    if (L.cap) left.push({ t: 'text', text: L.cap, size: fz * 0.7, weight: 500, color: th.cap, h: fz * 0.76, gap: fz * 0.26 });
    if (L.logo) right.push({ t: 'logo', brand: L.logo, h: fz * 1.5, gap: 0 });
    if (L.set) right.push({ t: 'text', text: L.set, size: fz * 0.78, weight: 600, color: th.fg, tabular: true, h: fz * 0.88, gap: L.logo ? fz * 0.42 : 0 });
    if (L.date) right.push({ t: 'text', text: L.date, size: fz * 0.66, weight: 400, color: th.muted, tabular: true, h: fz * 0.74, gap: fz * 0.28 });
    if (L.gps) right.push({ t: 'text', text: L.gps, size: fz * 0.64, weight: 400, color: th.muted, tabular: true, h: fz * 0.72, gap: fz * 0.22 });
    var lh = stackTotal(left), rh = stackTotal(right);
    var contentH = Math.max(lh, rh);
    var hasAny = contentH > 0;
    var hair = th.hairline ? fz * 0.5 : 0;
    var barH = hasAny ? hair + pad * 2 + contentH : hair + pad;
    var W0 = M + PW + M, H0 = M + PH + barH + M * th.botF;
    return {
      W0: W0, H0: H0,
      draw: function (ctx, W, H, addW, addH) {
        var mx = M + addW / 2;
        ctx.fillStyle = th.bg; ctx.fillRect(0, 0, W, H);
        drawPhotoRect(ctx, P.src, mx, M, PW, PH, R);
        var top = M + PH;
        if (th.hairline) {
          ctx.save();
          ctx.strokeStyle = th.line; ctx.lineWidth = Math.max(1, fz * 0.028);
          ctx.beginPath(); ctx.moveTo(mx, top + hair * 0.5); ctx.lineTo(mx + PW, top + hair * 0.5); ctx.stroke();
          ctx.restore();
        }
        if (!hasAny) return;
        var blockTop = top + hair + pad;
        var xLeft = mx, xRight = mx + PW;
        var cur = blockTop, i;
        for (i = 0; i < left.length; i++) {
          var it = left[i]; cur += it.gap;
          drawFrameText(ctx, it.text, xLeft, cur + it.h * 0.8, { size: it.size, weight: it.weight, color: it.color, align: 'left', maxWidth: PW * 0.43 });
          cur += it.h;
        }
        cur = blockTop;
        for (i = 0; i < right.length; i++) {
          var r2 = right[i]; cur += r2.gap;
          if (r2.t === 'logo') drawBrandMark(ctx, r2.brand, xRight, cur + r2.h / 2, r2.h * 0.94, th.logoMode, 'right', P.model);
          else drawFrameText(ctx, r2.text, xRight, cur + r2.h * 0.82, { size: r2.size, weight: r2.weight, color: r2.color, align: 'right', tabular: r2.tabular, maxWidth: PW * 0.46 });
          cur += r2.h;
        }
        if (cfg.divider !== false && left.length && right.length) {
          var dx = mx + PW * 0.5;
          ctx.save();
          ctx.strokeStyle = th.line; ctx.lineWidth = Math.max(1, fz * 0.032);
          ctx.beginPath(); ctx.moveTo(dx, blockTop + pad * 0.05); ctx.lineTo(dx, blockTop + contentH - pad * 0.05); ctx.stroke();
          ctx.restore();
        }
      }
    };
  }

  /* ---------- 템플릿 2: 갤러리 매트 (사방 균등 여백 + 넉넉한 하단 캡션) ---------- */
  function planGallery(P) {
    var PW = P.PW, PH = P.PH, fz = P.fz, M = P.M, R = P.R, L = P.L;
    var mt = M * 1.18;
    var lines = [];
    if (L.logo) lines.push({ t: 'logo', brand: L.logo, h: fz * 1.35, gap: 0 });
    if (L.cam) lines.push({ t: 'text', text: L.cam, size: fz * 0.9, weight: 700, color: '#1B1B1B', h: fz * 0.98, gap: L.logo ? fz * 0.58 : 0 });
    if (L.lens) lines.push({ t: 'text', text: L.lens, size: fz * 0.7, weight: 400, color: '#6F6C66', h: fz * 0.78, gap: fz * 0.32 });
    if (L.set) lines.push({ t: 'text', text: L.set, size: fz * 0.76, weight: 500, color: '#33332F', tabular: true, spacing: fz * 0.03, h: fz * 0.9, gap: fz * 0.74 });
    var dg = [L.date, L.gps].filter(Boolean).join('   ·   ');
    if (dg) lines.push({ t: 'text', text: dg, size: fz * 0.66, weight: 400, color: '#8A867E', tabular: true, h: fz * 0.76, gap: fz * 0.42 });
    if (L.cap) lines.push({ t: 'text', text: L.cap, size: fz * 0.72, weight: 500, color: '#3E3E3A', h: fz * 0.8, gap: fz * 0.5 });
    var gapTop = fz * 1.18;
    var capH = lines.length ? gapTop + stackTotal(lines) : 0;
    var bottomPad = M * 1.05;
    var W0 = mt + PW + mt, H0 = mt + PH + capH + bottomPad;
    return {
      W0: W0, H0: H0,
      draw: function (ctx, W, H, addW, addH) {
        var mx = mt + addW / 2;
        ctx.fillStyle = '#F5F4F0'; ctx.fillRect(0, 0, W, H);
        drawPhotoRect(ctx, P.src, mx, mt, PW, PH, R);
        if (!lines.length) return;
        var cx = W / 2;
        var cur = mt + PH + gapTop + addH * 0.35;
        for (var i = 0; i < lines.length; i++) {
          var it = lines[i]; cur += it.gap;
          if (it.t === 'logo') drawBrandMark(ctx, it.brand, cx, cur + it.h / 2, it.h * 0.92, 'dark', 'center', P.model);
          else drawFrameText(ctx, it.text, cx, cur + it.h * 0.8, { size: it.size, weight: it.weight, color: it.color, align: 'center', tabular: it.tabular, spacing: it.spacing || 0, maxWidth: PW * 0.92 });
          cur += it.h;
        }
      }
    };
  }

  /* ---------- 템플릿 4: 블러 카드 ---------- */
  function planBlur(P) {
    var PW = P.PW, PH = P.PH, fz = P.fz, M = P.M, R = P.R, L = P.L;
    var pd = Math.max(M, PW * 0.055);
    var lines = [];
    if (L.logo) lines.push({ t: 'logo', brand: L.logo, h: fz * 1.3, gap: 0 });
    var cl = [L.cam, L.lens].filter(Boolean).join('  ·  ');
    if (cl) lines.push({ t: 'text', text: cl, size: fz * 0.82, weight: 600, color: '#FFFFFF', h: fz * 0.94, gap: L.logo ? fz * 0.5 : 0 });
    if (L.set) lines.push({ t: 'text', text: L.set, size: fz * 0.74, weight: 500, color: 'rgba(255,255,255,0.92)', tabular: true, h: fz * 0.86, gap: fz * 0.34 });
    var dg = [L.date, L.gps].filter(Boolean).join('   ·   ');
    if (dg) lines.push({ t: 'text', text: dg, size: fz * 0.64, weight: 400, color: 'rgba(255,255,255,0.64)', tabular: true, h: fz * 0.76, gap: fz * 0.3 });
    if (L.cap) lines.push({ t: 'text', text: L.cap, size: fz * 0.7, weight: 500, color: 'rgba(255,255,255,0.8)', h: fz * 0.78, gap: fz * 0.34 });
    var gap = fz * 0.95;
    var capH = lines.length ? gap + stackTotal(lines) : 0;
    var W0 = PW + pd * 2, H0 = pd + PH + capH + pd;
    return {
      W0: W0, H0: H0,
      draw: function (ctx, W, H, addW, addH) {
        drawBlurCardBg(ctx, P.src, W, H, PW);
        var x = (W - PW) / 2, y = pd + addH * 0.42;
        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,0.5)';
        ctx.shadowBlur = Math.max(2, PW * 0.035);
        ctx.shadowOffsetY = Math.max(1, PW * 0.012);
        ctx.fillStyle = '#000000';
        frameRoundRect(ctx, x, y, PW, PH, R);
        ctx.fill();
        ctx.restore();
        drawPhotoRect(ctx, P.src, x, y, PW, PH, R);
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = Math.max(1, PW * 0.0012);
        frameRoundRect(ctx, x, y, PW, PH, R); ctx.stroke();
        ctx.restore();
        if (!lines.length) return;
        var cx = W / 2;
        var cur = y + PH + gap;
        for (var i = 0; i < lines.length; i++) {
          var it = lines[i]; cur += it.gap;
          if (it.t === 'logo') drawBrandMark(ctx, it.brand, cx, cur + it.h / 2, it.h * 0.92, 'light', 'center', P.model);
          else drawFrameText(ctx, it.text, cx, cur + it.h * 0.8, { size: it.size, weight: it.weight, color: it.color, align: 'center', tabular: it.tabular, maxWidth: PW * 0.94 });
          cur += it.h;
        }
      }
    };
  }

  /* ---------- 템플릿 5: 필름 보더 ---------- */
  function planFilm(P) {
    var PW = P.PW, PH = P.PH, fz = P.fz, M = P.M, L = P.L;
    var B = Math.min(Math.max(M * 0.5, PW * 0.018), PW * 0.085);
    var stampH = fz * 2.0;
    var W0 = PW + B * 2, H0 = B + PH + stampH + B;
    return {
      W0: W0, H0: H0,
      draw: function (ctx, W, H, addW, addH) {
        ctx.fillStyle = '#0A0A0B'; ctx.fillRect(0, 0, W, H);
        var x = B + addW / 2, y = B;
        drawPhotoRect(ctx, P.src, x, y, PW, PH, 0);
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,0.10)'; ctx.lineWidth = Math.max(1, PW * 0.0012);
        ctx.strokeRect(x + 0.5, y + 0.5, PW - 1, PH - 1);
        ctx.restore();
        var sy = y + PH + stampH * 0.47;
        var fs = fz * 0.58;
        var leftTxt = '';
        if (L.date) leftTxt = '24A   ' + L.date;
        if (L.cap) leftTxt = leftTxt ? (leftTxt + '   ·   ' + L.cap) : L.cap;
        if (leftTxt) drawFrameText(ctx, leftTxt, x, sy + fs * 0.36, { size: fs, weight: 500, color: '#E3D8BC', spacing: fs * 0.1, tabular: true, align: 'left', maxWidth: PW * 0.34 });
        var rightTxt = [L.cam, L.set].filter(Boolean).join('   ·   ');
        if (rightTxt) drawFrameText(ctx, rightTxt, x + PW, sy + fs * 0.36, { size: fs, weight: 500, color: '#B9AE92', spacing: fs * 0.08, tabular: true, align: 'right', maxWidth: PW * 0.4 });
        if (L.logo) drawBrandMark(ctx, L.logo, x + PW / 2, sy, fs * 1.55, 'light', 'center', P.model);
        if (L.gps) drawFrameText(ctx, L.gps, x + PW / 2, y + PH + stampH * 0.86, { size: fs * 0.82, weight: 400, color: '#8E8770', tabular: true, align: 'center', maxWidth: PW * 0.5 });
      }
    };
  }

  /* ---------- 템플릿 6: 미니멀 센터 ---------- */
  function planMinimal(P) {
    var PW = P.PW, PH = P.PH, fz = P.fz, M = P.M, R = P.R, L = P.L;
    var lines = [];
    if (L.logo) lines.push({ t: 'logo', brand: L.logo, h: fz * 1.35, gap: 0 });
    var main = L.set || [L.cam, L.lens].filter(Boolean).join(' · ');
    if (main) lines.push({ t: 'text', text: main, size: fz * 0.78, weight: 500, color: '#1A1A1C', tabular: true, spacing: fz * 0.04, h: fz * 0.88, gap: L.logo ? fz * 0.62 : 0 });
    var subTxt = '';
    if (L.set) subTxt = [L.cam, L.lens].filter(Boolean).join(' · ');
    if (L.date) subTxt = [subTxt, L.date].filter(Boolean).join('   ·   ');
    if (subTxt) lines.push({ t: 'text', text: subTxt, size: fz * 0.62, weight: 400, color: '#8A8A8E', tabular: true, h: fz * 0.72, gap: fz * 0.34 });
    if (L.gps) lines.push({ t: 'text', text: L.gps, size: fz * 0.6, weight: 400, color: '#9A9A9E', tabular: true, h: fz * 0.7, gap: fz * 0.24 });
    if (L.cap) lines.push({ t: 'text', text: L.cap, size: fz * 0.66, weight: 500, color: '#4A4A4E', h: fz * 0.74, gap: fz * 0.3 });
    var gapTop = fz * 0.98;
    var capH = lines.length ? gapTop + stackTotal(lines) : 0;
    var W0 = M + PW + M, H0 = M + PH + capH + M;
    return {
      W0: W0, H0: H0,
      draw: function (ctx, W, H, addW, addH) {
        var mx = M + addW / 2;
        ctx.fillStyle = '#FCFCFC'; ctx.fillRect(0, 0, W, H);
        var py = M + addH * 0.5;
        drawPhotoRect(ctx, P.src, mx, py, PW, PH, R);
        if (!lines.length) return;
        var cx = W / 2;
        var cur = py + PH + gapTop + addH * 0.18;
        for (var i = 0; i < lines.length; i++) {
          var it = lines[i]; cur += it.gap;
          if (it.t === 'logo') drawBrandMark(ctx, it.brand, cx, cur + it.h / 2, it.h * 0.92, 'dark', 'center', P.model);
          else drawFrameText(ctx, it.text, cx, cur + it.h * 0.8, { size: it.size, weight: it.weight, color: it.color, align: 'center', tabular: it.tabular, spacing: it.spacing || 0, maxWidth: PW * 0.92 });
          cur += it.h;
        }
      }
    };
  }

  var FRAME_PLANS = {
    classic: function (P) { return planMono(P, MONO_THEMES.classic); },
    dark: function (P) { return planMono(P, MONO_THEMES.dark); },
    gallery: planGallery,
    blur: planBlur,
    film: planFilm,
    minimal: planMinimal
  };

  function ratioValue(ratioId) {
    for (var i = 0; i < FRAME_RATIOS.length; i++) if (FRAME_RATIOS[i].id === ratioId) return FRAME_RATIOS[i].v || 0;
    return 0;
  }
  function templateName(id) {
    for (var i = 0; i < FRAME_TEMPLATES.length; i++) if (FRAME_TEMPLATES[i].id === id) return FRAME_TEMPLATES[i].name;
    return '클래식 화이트';
  }

  /* 프레임 1장 렌더: src(캔버스) + model(문자열) + cfg + PW(사진 렌더 폭) → 캔버스 */
  function renderFrameCanvas(src, model, cfg, PW) {
    PW = Math.max(32, Math.round(PW));
    if (window.PSExifFrame && window.PSExifFrame.has(cfg.template)) {
      return window.PSExifFrame.renderFrame(src, model, cfg, PW);
    }
    var PH = Math.max(8, Math.round(PW * src.height / src.width));
    var fz = Math.max(5, PW * 0.0255 * (cfg.fontScale != null ? cfg.fontScale : 1));
    var M = PW * ((cfg.margin != null ? cfg.margin : 7) / 100);
    var R = PW * ((cfg.radius != null ? cfg.radius : 1.6) / 100);
    var L = frameLines(model, cfg.toggles);
    var tpl = FRAME_PLANS[cfg.template] || FRAME_PLANS.classic;
    var P = { src: src, PW: PW, PH: PH, fz: fz, M: M, R: R, L: L, model: model, cfg: cfg };
    var plan = tpl(P);
    var fin = solveRatio(plan.W0, plan.H0, ratioValue(cfg.ratio));
    var canvas = document.createElement('canvas');
    canvas.width = Math.max(1, fin.W); canvas.height = Math.max(1, fin.H);
    var ctx = canvas.getContext('2d');
    plan.draw(ctx, fin.W, fin.H, fin.addW, fin.addH);
    return canvas;
  }

  /* ---------- EXIF 프레임 UI 상태·헬퍼 ---------- */

  function exifCurrent() {
    var ex = st.exif;
    return (ex.items && ex.items.length) ? (ex.items[ex.idx] || ex.items[0]) : null;
  }

  function exifCfg() {
    var ex = st.exif;
    return {
      template: ex.template, ratio: ex.ratio, toggles: ex.toggles, brandSel: ex.brandSel,
      margin: ex.margin, radius: ex.radius, fontScale: ex.fontScale, divider: ex.divider, format: ex.format,
      v12: ex.v12 ? Object.assign({}, ex.v12) : null
    };
  }

  /* v12.1: 커스터마이즈 탭 입력값을 st.exif.v12 와 동기화 (한글 라벨만 노출, 내부 키는 data-exc) */
  var EX_CUSTOM_FIELDS = ['bgColor', 'padInside', 'padTop', 'padBottom', 'padLeft', 'padRight', 'textColor', 'textAlpha', 'textAlign', 'fontStyle', 'fontWeight', 'fontSize', 'fontFamily', 'topLabel', 'divider', 't1', 't2'];
  function syncCustomUI() {
    var ex = st.exif;
    var XF = window.PSExifFrame;
    var isX = !!(XF && XF.has(ex.template));
    var v = ex.v12 || (isX && XF ? XF.defaultsFor(ex.template) : null);
    var note = $('exCustomNote');
    if (note) note.textContent = isX ? ('Exif Frame 테마: ' + XF.templateName(ex.template) + ' — 아래 값을 바꾸면 이 테마에 바로 반영됩니다.') : '커스터마이즈 옵션은 Exif Frame 22종 테마(Strap·Polaroid·Magazine 등)에 적용됩니다. 위 템플릿에서 Exif Frame 테마를 고르세요.';
    if (!v) return;
    var set = function (id, val) { var el = $(id); if (el && val !== undefined && val !== null) el.value = val; };
    set('exBgColor', v.bgColor || '#FFFFFF'); set('exTextColor', v.textColor || '#111111');
    var pi = $('exPadInside'); if (pi) pi.checked = v.padInside !== false;
    set('exPadTop', v.padTop); set('exPadBottom', v.padBottom); set('exPadLeft', v.padLeft); set('exPadRight', v.padRight);
    var ta = $('exTextAlpha'); if (ta) { ta.value = v.textAlpha != null ? v.textAlpha : 1; var tv = $('exTextAlphaVal'); if (tv) tv.textContent = Math.round(Number(v.textAlpha != null ? v.textAlpha : 1) * 100) + '%'; }
    set('exTextAlign', v.textAlign || 'left'); set('exFontStyle', v.fontStyle || 'normal'); set('exFontWeight', String(v.fontWeight || 600)); set('exFontFamily', v.fontFamily || 'sans');
    var fsz = $('exFontSize'); if (fsz) { fsz.value = v.fontSize || 1; var fv = $('exFontSizeVal'); if (fv) fv.textContent = Math.round((Number(v.fontSize) || 1) * 100) + '%'; }
    set('exTopLabel', v.topLabel || ''); set('exDividerText', v.divider || '·'); set('exTpl1', v.t1 || ''); set('exTpl2', v.t2 || '');
  }

  function resetCustomFor(template) {
    var XF = window.PSExifFrame;
    st.exif.v12 = (XF && XF.has(template)) ? XF.defaultsFor(template) : null;
    syncCustomUI();
  }

  /* 템플릿 카드 22종(Exif Frame 16 + v11 6)을 동적으로 생성 */
  function buildExifTemplateBar() {
    var bar = $('stExifTemplates');
    if (!bar) return;
    var escH = (window.PSSafe && window.PSSafe.escHtml) ? window.PSSafe.escHtml : function (x) { return String(x); };
    bar.innerHTML = FRAME_TEMPLATES.map(function (t) {
      var on = t.id === st.exif.template;
      return '<button type="button" class="exif-tpl' + (on ? ' is-on' : '') + '" data-tpl="' + escH(t.id) + '" role="option" aria-selected="' + (on ? 'true' : 'false') + '">' +
        '<span class="et-thumb"><canvas aria-hidden="true"></canvas></span>' +
        '<span class="et-name">' + escH(t.name) + '</span>' +
        '<span class="et-sub">' + escH(t.sub || '') + '</span></button>';
    }).join('');
  }

  function buildFrameModel(item, cfg) {
    var f = item.fields || {};
    var brand = (cfg.brandSel && cfg.brandSel !== 'auto') ? cfg.brandSel : (item.brand || 'generic');
    var iso = String(f.iso || '').trim();
    if (iso && !/^iso/i.test(iso)) iso = 'ISO ' + iso;
    var settings = [f.focal, f.aperture, f.shutter, iso].map(function (x) { return String(x || '').trim(); }).filter(Boolean).join(' · ');
    return {
      brand: brand,
      camera: String(f.body || '').trim(),
      lens: String(f.lens || '').trim(),
      settings: settings,
      date: String(f.date || '').trim(),
      gps: String(f.gps || '').trim(),
      caption: String(f.caption || '').trim(),
      make: item.make || '', model: item.model || ''
    };
  }

  async function decodeExifSource(blob) {
    var bitmap = null;
    try { if (typeof createImageBitmap === 'function') bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch (e) { bitmap = null; }
    if (!bitmap) {
      var url = URL.createObjectURL(blob);
      try {
        var img = new Image();
        await new Promise(function (res, rej) { img.onload = res; img.onerror = function () { rej(new Error('decode')); }; img.src = url; });
        bitmap = img;
      } finally { URL.revokeObjectURL(url); }
    }
    var ow = bitmap.width || bitmap.naturalWidth, oh = bitmap.height || bitmap.naturalHeight;
    if (!ow || !oh) throw new Error('empty image');
    var maxSide = 1800;
    var s = Math.min(1, maxSide / Math.max(ow, oh));
    var w = Math.max(1, Math.round(ow * s)), h = Math.max(1, Math.round(oh * s));
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var ctx = c.getContext('2d'); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, w, h);
    if (bitmap && typeof bitmap.close === 'function') { try { bitmap.close(); } catch (e2) {} }
    var tc = document.createElement('canvas');
    tc.width = Math.max(1, Math.round(96 * w / h)); tc.height = 96;
    tc.getContext('2d').drawImage(c, 0, 0, tc.width, tc.height);
    var thumb = '';
    try { thumb = tc.toDataURL('image/jpeg', 0.62); } catch (e3) {}
    return { canvas: c, ow: ow, oh: oh, thumb: thumb };
  }

  /* v12: 노출계 · 필름 롤에서 넘어온 EXIF 필드 덮어쓰기. 사진을 불러오기 전이면 pendingMeterFields 에 대기 */
  var pendingMeterFields = null;

  function applyFieldOverride(item, fields) {
    if (!item || !item.fields || !fields) return;
    if (fields.body) item.fields.body = fields.body;
    if (fields.lens) item.fields.lens = fields.lens;
    if (fields.focal) item.fields.focal = fields.focal;
    if (fields.aperture) item.fields.aperture = fields.aperture;
    if (fields.shutter) item.fields.shutter = fields.shutter;
    if (fields.iso) item.fields.iso = String(fields.iso).replace(/^iso\s*/i, '');
    if (fields.date) item.fields.date = fields.date;
    if (fields.gps) item.fields.gps = fields.gps;
    if (fields.caption != null && fields.caption !== '') item.fields.caption = fields.caption;
    if (fields.brand) { item.brand = fields.brand; st.exif.brandSel = 'auto'; }
  }

  /* v12: 노출계 측정값을 현재 EXIF 항목(없으면 대기)에 넣는다 */
  function applyMeterFields(fields) {
    if (!fields) return false;
    var it = exifCurrent();
    if (!it) {
      pendingMeterFields = Object.assign({}, fields);
      toast('EXIF 프레임에 사진을 불러오면 측정값이 자동 입력되도록 대기시켰어요');
      return true;
    }
    applyFieldOverride(it, fields);
    finishExifLoad(0, false);
    return true;
  }

  async function addExifItem(blob, name, exif, photoId, keepIdx) {
    var ex = st.exif;
    var src = await decodeExifSource(blob);
    var fx = fieldsFromExif(exif);
    var prevCap = ex.items.length ? (ex.items[ex.items.length - 1].fields.caption || '') : '@latioght';
    var item = {
      id: photoId || null, name: name || 'photo', src: src.canvas, w: src.ow, h: src.oh,
      exif: exif || null,
      make: (exif && exif.make) || '', model: (exif && exif.model) || '',
      brand: fx.brand,
      fields: {
        body: fx.fields.body, lens: fx.fields.lens, focal: fx.fields.focal, aperture: fx.fields.aperture,
        shutter: fx.fields.shutter, iso: fx.fields.iso, date: fx.fields.date, gps: fx.fields.gps, caption: prevCap
      },
      thumb: src.thumb
    };
    if (pendingMeterFields) applyFieldOverride(item, pendingMeterFields);
    ex.items.push(item);
    if (!keepIdx) ex.idx = ex.items.length - 1;
    return item;
  }

  function syncExifInputs() {
    var it = exifCurrent();
    var map = { stExifBody: 'body', stExifLens: 'lens', stExifFocal: 'focal', stExifAperture: 'aperture', stExifShutter: 'shutter', stExifIso: 'iso', stExifDate: 'date', stExifGps: 'gps', stExifCustom: 'caption' };
    Object.keys(map).forEach(function (id) {
      var el = $(id);
      if (el) el.value = it ? (it.fields[map[id]] || '') : '';
    });
    var bs = $('stExifBrand');
    if (bs) bs.value = st.exif.brandSel;
  }

  function updateExifSourceLine() {
    var el = $('stExifSource');
    if (!el) return;
    var items = st.exif.items, it = exifCurrent();
    if (!it) { el.textContent = '사진을 불러오면 EXIF가 자동으로 채워져요 — 여러 장을 한 번에 불러와 같은 프레임으로 일괄 저장할 수 있어요'; return; }
    var ex = it.exif;
    el.textContent = (it.name || 'photo') + (ex && ex.found ? ' · EXIF 자동 입력됨 (수정 가능)' : ' · EXIF 없음 — 카메라·렌즈·세팅을 직접 입력하세요') +
      (items.length > 1 ? ' · ' + items.length + '장 불러옴 — 미리보기에서 다른 사진을 골라 확인하고 일괄 저장하세요' : '');
  }

  function renderExifPhotos() {
    var box = $('stExifPhotos');
    if (!box) return;
    var items = st.exif.items;
    if (items.length < 2) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    var h = '';
    items.forEach(function (it, i) {
      var on = i === st.exif.idx;
      h += '<div class="exif-photo' + (on ? ' is-on' : '') + '">' +
        '<button type="button" class="ep-pick" data-ep="' + i + '" aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="' + (i + 1) + '번 사진 미리보기 — ' + String(it.name).replace(/[<>&"]/g, '').slice(0, 24) + '">' +
        '<img src="' + it.thumb + '" alt="">' +
        '<span class="ep-num mono">' + (i + 1) + '</span></button>' +
        '<button type="button" class="ep-x" data-epx="' + i + '" aria-label="' + (i + 1) + '번 사진 빼기"><svg class="glyph" aria-hidden="true"><use href="#glyph-x"></use></svg></button>' +
        '</div>';
    });
    box.innerHTML = h;
  }

  function renderTemplateThumbs() {
    var bar = $('stExifTemplates');
    if (!bar) return;
    var cards = bar.querySelectorAll('[data-tpl]');
    var it = exifCurrent();
    var note = $('stExifTplNote');
    if (note) note.textContent = it && it.name ? String(it.name).replace(/\.[^.]+$/, '').slice(0, 26) : '';
    if (!it) {
      Array.prototype.forEach.call(cards, function (c) { var cv = c.querySelector('canvas'); if (cv) { cv.width = 0; cv.height = 0; } });
      return;
    }
    var cfg = exifCfg();
    var model = buildFrameModel(it, cfg);
    var PW = 220;
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      var tpl = card.getAttribute('data-tpl');
      var cv = card.querySelector('canvas');
      if (!cv) continue;
      try {
        var tc = { template: tpl, ratio: cfg.ratio, toggles: cfg.toggles, brandSel: cfg.brandSel, margin: cfg.margin, radius: cfg.radius, fontScale: cfg.fontScale, divider: cfg.divider, format: cfg.format,
          v12: (window.PSExifFrame && window.PSExifFrame.has(tpl)) ? (st.exif.v12 && st.exif.template === tpl ? st.exif.v12 : window.PSExifFrame.defaultsFor(tpl)) : null };
        var c2 = renderFrameCanvas(it.src, model, tc, PW);
        cv.width = c2.width; cv.height = c2.height;
        cv.getContext('2d').drawImage(c2, 0, 0);
      } catch (e) { cv.width = 0; cv.height = 0; }
    }
  }

  function exifSyncControls() {
    var ex = st.exif;
    function setChip(sel, attr, vals) {
      var box = $(sel);
      if (!box) return;
      Array.prototype.forEach.call(box.querySelectorAll('[' + attr + ']'), function (b) {
        var on = !!vals[b.getAttribute(attr)];
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
    var tb = {};
    FRAME_TOGGLES.forEach(function (t) { tb[t.id] = ex.toggles[t.id]; });
    setChip('stExifToggles', 'data-tg', tb);
    var rb = {}; rb[ex.ratio] = true;
    var rbox = $('stExifRatios');
    if (rbox) Array.prototype.forEach.call(rbox.querySelectorAll('[data-ratio]'), function (b) {
      var on = b.getAttribute('data-ratio') === ex.ratio;
      b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var tbox = $('stExifTemplates');
    if (tbox) Array.prototype.forEach.call(tbox.querySelectorAll('[data-tpl]'), function (b) {
      var on = b.getAttribute('data-tpl') === ex.template;
      b.classList.toggle('is-on', on); b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    var tabs = $('stExifTabs');
    if (tabs) Array.prototype.forEach.call(tabs.querySelectorAll('[data-etab]'), function (b) {
      var on = b.getAttribute('data-etab') === ex.etab;
      b.classList.toggle('is-on', on); b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    Array.prototype.forEach.call(document.querySelectorAll('.exif-tabpanel'), function (p) {
      p.hidden = p.getAttribute('data-epanel') !== ex.etab;
    });
    var dv = $('stExifDivider'); if (dv) dv.checked = ex.divider !== false;
    var mg = $('stExifMargin'); if (mg) { mg.value = ex.margin; var mv = $('stExifMarginVal'); if (mv) mv.textContent = ex.margin + '%'; }
    var rd = $('stExifRadius'); if (rd) { rd.value = ex.radius; var rv = $('stExifRadiusVal'); if (rv) rv.textContent = ex.radius + '%'; }
    var fz = $('stExifFontScale'); if (fz) { fz.value = ex.fontScale; var fzv = $('stExifFontScaleVal'); if (fzv) fzv.textContent = Math.round(ex.fontScale * 100) + '%'; }
    var fm = $('stExifFormat'); if (fm) fm.value = ex.format;
    var bs = $('stExifBrand'); if (bs) bs.value = ex.brandSel;
    syncCustomUI();
  }

  function drawExifFrame() {
    var cv = $('stExifCanvas');
    if (!cv) return null;
    var it = exifCurrent();
    if (!it) {
      if (cv.width) { cv.width = 0; cv.height = 0; }
      st.exif.result = null;
      var sb0 = $('stExifSave');
      if (sb0) { sb0.disabled = true; sb0.textContent = '저장'; }
      var inf0 = $('stExifInfo');
      if (inf0) inf0.textContent = '';
      return null;
    }
    var cfg = exifCfg();
    var model = buildFrameModel(it, cfg);
    var PW = Math.min(1800, it.w);
    var canvas;
    try { canvas = renderFrameCanvas(it.src, model, cfg, PW); }
    catch (e) {
      var infE = $('stExifInfo');
      if (infE) infE.textContent = '프레임 렌더 실패: ' + ((e && e.message) || e);
      return null;
    }
    cv.width = canvas.width; cv.height = canvas.height;
    cv.getContext('2d').drawImage(canvas, 0, 0);
    st.exif.result = { canvas: canvas, item: it, cfg: cfg, model: model };
    var info = $('stExifInfo');
    if (info) info.textContent = templateName(cfg.template) + ' · ' + canvas.width + '×' + canvas.height + ' · ' +
      (it.name || 'photo') + (st.exif.items.length > 1 ? ' (' + (st.exif.idx + 1) + ' / ' + st.exif.items.length + ')' : '') +
      ' · ' + (FRAME_FORMATS[cfg.format] || FRAME_FORMATS.png).ext.toUpperCase();
    var saveBtn = $('stExifSave');
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = st.exif.items.length > 1 ? ('일괄 적용 · 저장 (' + st.exif.items.length + '장)') : '저장';
    }
    if (st.exif.thumbsDirty) { st.exif.thumbsDirty = false; renderTemplateThumbs(); }
    return canvas;
  }

  var exifRedrawTimer = null;
  function scheduleExifRedraw(withThumbs) {
    if (withThumbs) st.exif.thumbsDirty = true;
    if (exifRedrawTimer) clearTimeout(exifRedrawTimer);
    exifRedrawTimer = setTimeout(function () {
      exifRedrawTimer = null;
      if (!exifCurrent()) { drawExifFrame(); return; }
      drawExifFrame();
    }, 80);
  }

  function finishExifLoad(added, keepFirst) {
    var ex = st.exif;
    if (keepFirst && ex.items.length >= added) ex.idx = ex.items.length - added;
    if (ex.idx >= ex.items.length) ex.idx = ex.items.length - 1;
    if (ex.idx < 0) ex.idx = 0;
    ex.photoId = exifCurrent() ? exifCurrent().id : null;
    syncExifInputs();
    updateExifSourceLine();
    renderExifPhotos();
    exifSyncControls();
    ex.thumbsDirty = true;
    drawExifFrame();
    renderTemplateThumbs();
  }

  function clearExifItems() {
    var ex = st.exif;
    ex.items = [];
    ex.idx = 0;
    ex.photoId = null;
    ex.result = null;
    ex.thumbsDirty = false;
    var cv = $('stExifCanvas'); if (cv) { cv.width = 0; cv.height = 0; }
    syncExifInputs();
    updateExifSourceLine();
    renderExifPhotos();
    drawExifFrame();
    renderTemplateThumbs();
  }

  async function handleExifFiles(fileList) {
    var arr = Array.prototype.slice.call(fileList || []).filter(function (f) {
      return f && (f.type ? f.type.indexOf('image/') === 0 : /\.(jpe?g|png|webp|bmp|gif|avif)$/i.test(f.name || ''));
    });
    if (!arr.length) { toast('이미지 파일이 없어요'); return; }
    var ex = st.exif;
    var added = 0;
    toast(arr.length + '장 불러오는 중…');
    for (var i = 0; i < arr.length && ex.items.length < EXIF_MAX_ITEMS; i++) {
      var f = arr[i];
      var exif = null;
      try {
        if (f.slice && window.PhotoExif && window.PhotoExif.parse) {
          var head = await f.slice(0, Math.min(f.size || 262144, 262144)).arrayBuffer();
          exif = window.PhotoExif.parse(head);
        }
      } catch (e) { exif = null; }
      try { await addExifItem(f, f.name || 'photo', exif, null, true); added++; } catch (e2) {}
      if ((i & 1) === 0) await nextTick();
    }
    if (added) { ex.idx = ex.items.length - added; finishExifLoad(added, true); toast(added + '장 불러왔어요 — 템플릿 카드를 탭해 바로 입혀 보세요'); }
    else toast('사진을 읽지 못했어요');
  }

  async function loadExifSelected() {
    var sel = (window.PSApp && window.PSApp.getSelectedPhotos) ? window.PSApp.getSelectedPhotos() : [];
    if (!sel.length) sel = (window.PSApp && window.PSApp.getAllPhotos) ? window.PSApp.getAllPhotos().slice(0, 12) : [];
    if (!sel.length) { toast('셀렉 화면에 사진이 없어요 — 먼저 사진을 분석해 주세요'); return; }
    var ex = st.exif;
    var added = 0;
    toast(sel.length + '장 불러오는 중…');
    for (var i = 0; i < sel.length && ex.items.length < EXIF_MAX_ITEMS; i++) {
      var p = sel[i];
      if (!p) continue;
      try {
        var got = (window.PSApp && window.PSApp.getPhotoBlob) ? await window.PSApp.getPhotoBlob(p.id) : null;
        if (!got || !got.blob) continue;
        await addExifItem(got.blob, p.name, p.exif || null, p.id, true);
        added++;
      } catch (e) {}
      if ((i & 1) === 0) await nextTick();
    }
    if (added) { ex.idx = ex.items.length - added; finishExifLoad(added, false); toast(added + '장 불러왔어요' + (added > 1 ? ' — 같은 템플릿·설정으로 일괄 저장할 수 있어요' : '')); }
    else toast('불러올 사진 이미지가 없어요');
  }

  async function openExifFor(id) {
    setTool('exif');
    if (!window.PSApp || !window.PSApp.getPhoto) { toast('사진 정보를 불러오지 못했어요'); return; }
    var meta = window.PSApp.getPhoto(id);
    if (!meta) { toast('사진을 찾지 못했어요'); return; }
    var ex = st.exif;
    for (var i = 0; i < ex.items.length; i++) {
      if (ex.items[i].id === id) {
        ex.idx = i;
        finishExifLoad(0, false);
        toast('EXIF 프레임에 ' + meta.name + ' 불러왔어요');
        return;
      }
    }
    var got = await window.PSApp.getPhotoBlob(id);
    if (!got || !got.blob) { toast('이 사진의 이미지를 불러오지 못했어요'); return; }
    try {
      await addExifItem(got.blob, meta.name, meta.exif || null, id, false);
      finishExifLoad(1, false);
      toast('EXIF 프레임에 ' + meta.name + ' 불러왔어요');
    } catch (e) { toast('사진을 읽지 못했어요'); }
  }

  /* v12: 필름 롤 → 여러 사진을 EXIF 프레임에 한 번에 불러오고 필름/카메라/ISO/날짜 필드를 덮어쓴다 */
  async function openExifForList(ids, fieldsOverride) {
    setTool('exif');
    if (!window.PSApp || !ids || !ids.length) { toast('불러올 사진이 없어요'); return 0; }
    var ex = st.exif;
    var added = 0;
    toast(ids.length + '장 불러오는 중…');
    for (var i = 0; i < ids.length && ex.items.length < EXIF_MAX_ITEMS; i++) {
      var id = ids[i];
      var meta = window.PSApp.getPhoto ? window.PSApp.getPhoto(id) : null;
      if (!meta) continue;
      var item = null;
      for (var k = 0; k < ex.items.length; k++) if (ex.items[k].id === id) { item = ex.items[k]; break; }
      if (!item) {
        try {
          var got = await window.PSApp.getPhotoBlob(id);
          if (!got || !got.blob) continue;
          item = await addExifItem(got.blob, meta.name, meta.exif || null, id, true);
          added++;
        } catch (e) { continue; }
      }
      if (fieldsOverride) applyFieldOverride(item, fieldsOverride);
      if ((i & 1) === 0) await nextTick();
    }
    if (added) { ex.idx = ex.items.length - added; }
    finishExifLoad(added, false);
    return added;
  }

  function canvasToFrameBlob(c, fmt) {
    return new Promise(function (res, rej) {
      try {
        c.toBlob(function (blob) { if (blob) res(blob); else rej(new Error('encode')); }, fmt.mime, fmt.q);
      } catch (e) { rej(e); }
    });
  }

  function downloadFrameBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename; a.style.display = 'none';
    document.body.appendChild(a); a.click();
    setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} a.remove(); }, 6000);
  }

  function psAndroidBridge() {
    try { return (typeof window.PSAndroid !== 'undefined' && window.PSAndroid && typeof window.PSAndroid.saveToGalleryAlbum === 'function') ? window.PSAndroid : null; } catch (e) { return null; }
  }

  async function saveExifFrame() {
    var ex = st.exif;
    var items = ex.items;
    if (!items.length) { toast('먼저 사진을 불러와 주세요'); return; }
    if (ex.busy) return;
    var cfg = exifCfg();
    var fmt = FRAME_FORMATS[cfg.format] || FRAME_FORMATS.png;
    var saveBtn = $('stExifSave');
    ex.busy = true;
    if (saveBtn) saveBtn.disabled = true;
    try {
      var render = function (item) { return renderFrameCanvas(item.src, buildFrameModel(item, cfg), cfg, Math.min(1800, item.w)); };
      var A = psAndroidBridge();
      if (items.length === 1) {
        var c1 = render(items[0]);
        var base1 = 'EXIF프레임_' + cfg.template + '_' + String(items[0].name || 'photo').replace(/\.[^.]+$/, '') + '_' + stamp();
        if (A) {
          var du1 = fmt.mime === 'image/jpeg' ? c1.toDataURL(fmt.mime, fmt.q) : c1.toDataURL(fmt.mime);
          var r1 = A.saveToGalleryAlbum('EXIF Frame', base1 + '.' + fmt.ext, du1);
          toast((Number(r1) === 1 || r1 === true) ? ('EXIF Frame 앨범에 저장했어요 — ' + base1 + '.' + fmt.ext) : '갤러리 앨범에 저장하지 못했어요');
        } else {
          var b1 = await canvasToFrameBlob(c1, fmt);
          downloadFrameBlob(b1, base1 + '.' + fmt.ext);
          toast(base1 + '.' + fmt.ext + ' 저장을 시작했어요');
        }
        return;
      }
      if (A) {
        toast(items.length + '장 일괄 렌더링 중…');
        var saved = 0, failed = 0;
        for (var i = 0; i < items.length; i++) {
          var ci = render(items[i]);
          var bni = 'EXIF프레임_' + cfg.template + '_' + String(items[i].name || ('photo_' + (i + 1))).replace(/\.[^.]+$/, '') + '.' + fmt.ext;
          var dui = fmt.mime === 'image/jpeg' ? ci.toDataURL(fmt.mime, fmt.q) : ci.toDataURL(fmt.mime);
          var ri = A.saveToGalleryAlbum('EXIF Frame', bni, dui);
          if (Number(ri) === 1 || ri === true) saved++; else failed++;
          if ((i & 1) === 1) await nextTick();
        }
        toast('EXIF Frame 앨범에 ' + saved + '장을 저장했어요' + (failed ? ' · ' + failed + '장 실패' : ''));
        return;
      }
      if (ZW && ZW.create) {
        toast(items.length + '장 일괄 렌더링 중…');
        var entries = [];
        for (var j = 0; j < items.length; j++) {
          var cj = render(items[j]);
          var bj = await canvasToFrameBlob(cj, fmt);
          var nm = String(items[j].name || ('photo_' + (j + 1))).replace(/\.[^.]+$/, '') + '.' + fmt.ext;
          entries.push({ name: 'EXIF_Frame/' + pad2(j + 1) + '_' + (ZW.safeName ? ZW.safeName(nm) : nm), blob: bj, lastModified: Date.now() });
          if ((j & 1) === 1) await nextTick();
        }
        var zip = await ZW.create(entries);
        var zname = 'EXIF_Frame_' + cfg.template + '_' + stamp() + '.zip';
        downloadFrameBlob(zip.blob, zname);
        toast('EXIF Frame ' + items.length + '장을 ZIP으로 저장했어요 (' + (zip.bytes / 1048576).toFixed(1) + 'MB)');
      } else {
        for (var k = 0; k < items.length; k++) {
          var ck = render(items[k]);
          var bk = await canvasToFrameBlob(ck, fmt);
          downloadFrameBlob(bk, 'EXIF프레임_' + cfg.template + '_' + String(items[k].name || ('photo_' + (k + 1))).replace(/\.[^.]+$/, '') + '_' + pad2(k + 1) + '.' + fmt.ext);
          await nextTick();
        }
        toast(items.length + '장을 저장했어요');
      }
    } catch (e) {
      toast('저장하지 못했어요: ' + ((e && e.message) || e));
    } finally {
      ex.busy = false;
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  /* v10 이름 호환 */
  function saveExifPng() { return saveExifFrame(); }

  /* ================================================================== */
  /* v5 ⑤ 급별 ZIP 앨범 내보내기                                           */
  /* ================================================================== */

  var ALBUM_GRADES = [
    { key: 'S', label: 'S급', desc: '전문가·공모전급 90+' },
    { key: 'A', label: 'A급', desc: '하이 아마추어 75–89' },
    { key: 'B', label: 'B급', desc: '잘 찍는다 50–74' },
    { key: 'C', label: 'C급', desc: '보통 스냅 30–49' },
    { key: 'D', label: 'D급', desc: '결함 명확 0–29' },
    { key: 'PICK', label: '추천 픽', desc: '셀렉 기준 통과 + 수동 픽' }
  ];

  function renderAlbumGrades() {
    var box = $('stAlbumGrades');
    if (!box) return;
    var counts = (window.PSApp && window.PSApp.getAlbumCounts) ? window.PSApp.getAlbumCounts() : {};
    var h = '';
    ALBUM_GRADES.forEach(function (g) {
      var n = counts[g.key] || 0;
      var on = st.album.grade === g.key;
      h += '<button type="button" class="chip album-grade' + (on ? ' is-on' : '') + '" data-grade="' + g.key + '" aria-pressed="' + (on ? 'true' : 'false') + '" title="' + g.desc + '">' + g.label + ' <span class="cnt">' + n + '</span></button>';
    });
    box.innerHTML = h;
    updateAlbumNote(counts);
  }

  function updateAlbumNote(counts) {
    var note = $('stAlbumNote');
    if (!note) return;
    if (!counts && window.PSApp && window.PSApp.getAlbumCounts) counts = window.PSApp.getAlbumCounts();
    counts = counts || {};
    var g = ALBUM_GRADES.filter(function (x) { return x.key === st.album.grade; })[0] || ALBUM_GRADES[0];
    var n = counts[st.album.grade] || 0;
    var withFile = 0;
    if (window.PSApp && window.PSApp.getAlbumPhotoIds) {
      window.PSApp.getAlbumPhotoIds(st.album.grade).forEach(function (id) {
        var p = window.PSApp.getPhoto(id);
        if (p && p.hasFile) withFile++;
      });
    }
    note.textContent = g.label + ' (' + g.desc + ') · ' + n + '장 — 이번 세션 원본 ' + withFile + '장' + (n - withFile > 0 ? ' + 화면용 미리보기 ' + (n - withFile) + '장' : '');
  }

  async function createAlbumZip(gradeKey) {
    if (st.album.busy) return null;
    if (!ZW || !ZW.create) { toast('ZIP 인코더를 불러오지 못했어요'); return null; }
    if (!window.PSApp || !window.PSApp.getAlbumPhotoIds) { toast('사진 목록을 불러오지 못했어요'); return null; }
    var key = gradeKey || st.album.grade;
    var ids = window.PSApp.getAlbumPhotoIds(key);
    if (!ids.length) { toast('이 급에는 사진이 없어요'); return null; }
    st.album.busy = true;
    var runBtn = $('stAlbumRun'); if (runBtn) runBtn.disabled = true;
    var info = $('stAlbumInfo');
    var folder = ZW.albumName(key);
    var entries = [], fullN = 0, prevN = 0, seq = 1, failed = 0;
    for (var i = 0; i < ids.length; i++) {
      if (info) info.textContent = 'ZIP 앨범 준비 중… ' + (i + 1) + ' / ' + ids.length;
      var meta = window.PSApp.getPhoto(ids[i]);
      var got = await window.PSApp.getPhotoBlob(ids[i]);
      if (!meta || !got || !got.blob) { failed++; continue; }
      var safe = ZW.safeName(meta.name || ('photo_' + seq));
      if (!got.full) safe = safe.replace(/\.[^.]+$/, '') + '.jpg';
      var num = ('000' + seq).slice(-3);
      entries.push({ name: folder + '/' + num + '_' + safe, blob: got.blob, lastModified: Date.now() });
      if (got.full) fullN++; else prevN++;
      seq++;
      if ((i & 3) === 0) await nextTick();
    }
    if (!entries.length) { st.album.busy = false; if (runBtn) runBtn.disabled = false; if (info) info.textContent = '묶을 수 있는 사진이 없어요'; toast('앨범을 만들 사진이 없어요'); return null; }
    try {
      if (info) info.textContent = 'ZIP 파일 쓰는 중… (' + entries.length + '장)';
      var zip = await ZW.create(entries);
      var fname = folder + '.zip';
      var url = URL.createObjectURL(zip.blob);
      var a = document.createElement('a');
      a.href = url; a.download = fname; a.style.display = 'none';
      document.body.appendChild(a); a.click();
      setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} a.remove(); }, 6000);
      st.album.last = { key: key, folder: folder, filename: fname, count: zip.count, bytes: zip.bytes, size: zip.size, full: fullN, preview: prevN, failed: failed };
      if (info) info.textContent = folder + '.zip 저장 시작 · ' + zip.count + '장 · ' + (zip.bytes / 1048576).toFixed(1) + 'MB (원본 ' + fullN + '장' + (prevN ? ' + 화면용 미리보기 ' + prevN + '장' : '') + (failed ? ' · 건너뜀 ' + failed + '장' : '') + ') — 내 파일에서 압축을 풀면 “' + folder + '” 앨범이 돼요';
      toast(folder + '.zip (' + zip.count + '장) 내보내기 시작');
      st.album.busy = false;
      if (runBtn) runBtn.disabled = false;
      return zip;
    } catch (e) {
      st.album.busy = false;
      if (runBtn) runBtn.disabled = false;
      if (info) info.textContent = 'ZIP 만들기 실패: ' + ((e && e.message) || e);
      toast((e && e.message) || 'ZIP 앨범을 만들지 못했어요');
      return null;
    }
  }

  function onExifToolShown() {
    if (!st.exif.items.length) { renderTemplateThumbs(); return; }
    exifSyncControls();
    drawExifFrame();
    renderTemplateThumbs();
  }

  function bindExifAlbumEvents() {
    // ---- v11 EXIF 프레임: 템플릿 카드 · 세부 설정 탭 · 일괄 저장 ----
    var tplBar = $('stExifTemplates');
    if (tplBar) tplBar.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-tpl]') : null;
      if (!b) return;
      st.exif.template = b.getAttribute('data-tpl') || 'classic';
      Array.prototype.forEach.call(tplBar.querySelectorAll('[data-tpl]'), function (c) {
        var on = c === b;
        c.classList.toggle('is-on', on);
        c.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      resetCustomFor(st.exif.template);
      scheduleExifRedraw(true);
    });

    // v12.1: 커스터마이즈 탭 입력 (data-exc) → st.exif.v12 갱신
    var cbox = $('exCustomBox');
    if (cbox) {
      var onCustom = function (ev) {
        var t = ev.target;
        var f = t && t.getAttribute ? t.getAttribute('data-exc') : null;
        if (!f) return;
        var XF = window.PSExifFrame;
        if (!XF) return;
        if (!st.exif.v12) st.exif.v12 = XF.defaultsFor(st.exif.template);
        var val;
        if (t.type === 'checkbox') val = t.checked;
        else if (t.type === 'number' || t.type === 'range') val = Number(t.value);
        else val = t.value;
        st.exif.v12[f] = val;
        if (f === 'textAlpha') { var av = $('exTextAlphaVal'); if (av) av.textContent = Math.round(Number(val) * 100) + '%'; }
        if (f === 'fontSize') { var fv = $('exFontSizeVal'); if (fv) fv.textContent = Math.round(Number(val) * 100) + '%'; }
        scheduleExifRedraw(true);
      };
      cbox.addEventListener('input', onCustom);
      cbox.addEventListener('change', onCustom);
    }
    // v13: 커스터마이즈 값 초기화 — 현재 테마 기본값으로 되돌린다
    var crst = $('exCustomReset');
    if (crst) crst.addEventListener('click', function () {
      var XF2 = window.PSExifFrame;
      if (XF2 && !XF2.has(st.exif.template)) { toast('먼저 Exif Frame 테마를 고르세요'); return; }
      resetCustomFor(st.exif.template);
      scheduleExifRedraw(true);
      toast('커스터마이즈 값을 ' + (XF2 ? XF2.templateName(st.exif.template) : '테마') + ' 기본값으로 되돌렸어요');
    });

    var tabs = $('stExifTabs');
    if (tabs) tabs.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-etab]') : null;
      if (!b) return;
      st.exif.etab = b.getAttribute('data-etab') || 'frame';
      exifSyncControls();
    });

    var ratios = $('stExifRatios');
    if (ratios) ratios.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-ratio]') : null;
      if (!b) return;
      st.exif.ratio = b.getAttribute('data-ratio') || 'orig';
      Array.prototype.forEach.call(ratios.querySelectorAll('[data-ratio]'), function (c) {
        var on = c === b;
        c.classList.toggle('is-on', on);
        c.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      scheduleExifRedraw(true);
    });

    var tgs = $('stExifToggles');
    if (tgs) tgs.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-tg]') : null;
      if (!b) return;
      var key = b.getAttribute('data-tg');
      st.exif.toggles[key] = !st.exif.toggles[key];
      var on = !!st.exif.toggles[key];
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      scheduleExifRedraw(true);
    });

    var brandSel = $('stExifBrand');
    if (brandSel) brandSel.addEventListener('change', function () {
      st.exif.brandSel = brandSel.value || 'auto';
      scheduleExifRedraw(true);
    });

    var div = $('stExifDivider');
    if (div) div.addEventListener('change', function () {
      st.exif.divider = !!div.checked;
      scheduleExifRedraw(true);
    });

    var mg = $('stExifMargin');
    if (mg) mg.addEventListener('input', function () {
      st.exif.margin = Number(mg.value) || 0;
      var v = $('stExifMarginVal'); if (v) v.textContent = st.exif.margin + '%';
      scheduleExifRedraw(true);
    });
    var rd = $('stExifRadius');
    if (rd) rd.addEventListener('input', function () {
      st.exif.radius = Number(rd.value) || 0;
      var v = $('stExifRadiusVal'); if (v) v.textContent = st.exif.radius + '%';
      scheduleExifRedraw(true);
    });
    var fz = $('stExifFontScale');
    if (fz) fz.addEventListener('input', function () {
      st.exif.fontScale = Number(fz.value) || 1;
      var v = $('stExifFontScaleVal'); if (v) v.textContent = Math.round(st.exif.fontScale * 100) + '%';
      scheduleExifRedraw(true);
    });
    var fm = $('stExifFormat');
    if (fm) fm.addEventListener('change', function () {
      st.exif.format = fm.value || 'png';
      scheduleExifRedraw(false);
    });

    // 사진 스트립 (여러 장일 때 전환·빼기)
    var phBox = $('stExifPhotos');
    if (phBox) phBox.addEventListener('click', function (ev) {
      var xb = ev.target.closest ? ev.target.closest('[data-epx]') : null;
      if (xb) {
        var xi = Number(xb.getAttribute('data-epx'));
        var ex = st.exif;
        if (xi >= 0 && xi < ex.items.length) {
          ex.items.splice(xi, 1);
          if (ex.idx > xi) ex.idx--;
          if (ex.idx >= ex.items.length) ex.idx = Math.max(0, ex.items.length - 1);
          ex.photoId = exifCurrent() ? exifCurrent().id : null;
          syncExifInputs();
          updateExifSourceLine();
          renderExifPhotos();
          ex.thumbsDirty = true;
          drawExifFrame();
          renderTemplateThumbs();
          toast(ex.items.length ? (ex.items.length + '장 남았어요') : '사진을 모두 비웠어요');
        }
        return;
      }
      var pb = ev.target.closest ? ev.target.closest('[data-ep]') : null;
      if (!pb) return;
      var i = Number(pb.getAttribute('data-ep'));
      if (i === st.exif.idx) return;
      st.exif.idx = i;
      st.exif.photoId = exifCurrent() ? exifCurrent().id : null;
      syncExifInputs();
      updateExifSourceLine();
      renderExifPhotos();
      st.exif.thumbsDirty = true;
      drawExifFrame();
      renderTemplateThumbs();
    });

    $('stExifPickBtn').addEventListener('click', loadExifSelected);
    $('stExifAddBtn').addEventListener('click', function () { st.pending = { tool: 'exif', maxSide: 1800 }; $('stFileInput').click(); });
    $('stExifClear').addEventListener('click', clearExifItems);

    var fieldMap = { stExifBody: 'body', stExifLens: 'lens', stExifFocal: 'focal', stExifAperture: 'aperture', stExifShutter: 'shutter', stExifIso: 'iso', stExifDate: 'date', stExifGps: 'gps', stExifCustom: 'caption' };
    Object.keys(fieldMap).forEach(function (id) {
      var el = $(id);
      if (!el) return;
      el.addEventListener('input', function () {
        var it = exifCurrent();
        if (!it) return;
        it.fields[fieldMap[id]] = el.value;
        scheduleExifRedraw(true);
      });
    });

    var run = $('stExifRun');
    if (run) run.addEventListener('click', function () {
      if (!exifCurrent()) { toast('먼저 사진을 불러와 주세요'); return; }
      st.exif.thumbsDirty = true;
      drawExifFrame();
      renderTemplateThumbs();
    });
    var save = $('stExifSave');
    if (save) save.addEventListener('click', saveExifFrame);

    // ---- 급별 ZIP 앨범 ----
    var grades = $('stAlbumGrades');
    if (grades) grades.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-grade]') : null;
      if (!b) return;
      st.album.grade = b.dataset.grade || 'S';
      Array.prototype.forEach.call(grades.children, function (c) {
        var on = c === b;
        c.classList.toggle('is-on', on); c.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      updateAlbumNote();
    });
    var albRun = $('stAlbumRun');
    if (albRun) albRun.addEventListener('click', function () { createAlbumZip(st.album.grade); });
  }

  /* ---- tool switching ---- */

  function setTool(tool) {
    if (TOOLS.indexOf(tool) === -1) tool = 'stack';
    st.tool = tool;
    TOOLS.forEach(function (t) {
      var p = dom[t + 'Panel'];
      if (p) p.hidden = (t !== tool);
    });
    if (tool === 'exif') setTimeout(onExifToolShown, 30);
    if (tool === 'album') renderAlbumGrades();
    Array.prototype.forEach.call(dom.seg.querySelectorAll('[data-tool]'), function (b) {
      var on = b.dataset.tool === tool;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      if (on && b.scrollIntoView) { try { b.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) {} }
    });
    if (tool === 'relief' && dom.reliefCanvas) {
      setTimeout(function () { drawRelief(); sizeReliefCanvas(); renderSetCheck(); }, 30);
    }
    // v12 모듈(필름 롤·천체·루페·IG·XMP·노출계·장비)은 이 이벤트를 받아 화면을 갱신한다
    try { window.dispatchEvent(new CustomEvent('ps-tool-shown', { detail: { tool: tool } })); } catch (e) {}
  }

  /* ---- events ---- */

  function bind() {
    dom.seg = document.querySelector('.studio-seg');
    dom.stackPanel = $('stPanelStack'); dom.panoPanel = $('stPanelPano'); dom.reliefPanel = $('stPanelRelief');
    dom.exifPanel = $('stPanelExif'); dom.albumPanel = $('stPanelAlbum');
    dom.filmPanel = $('stPanelFilm'); dom.astroPanel = $('stPanelAstro'); dom.loupePanel = $('stPanelLoupe');
    dom.igPanel = $('stPanelIg'); dom.xmpPanel = $('stPanelXmp'); dom.meterPanel = $('stPanelMeter'); dom.gearPanel = $('stPanelGear');
    dom.gearstatsPanel = $('stPanelGearStats'); dom.mapPanel = $('stPanelMap'); dom.goldenPanel = $('stPanelGolden');
    dom.exportPanel = $('stPanelExport'); dom.gearlogPanel = $('stPanelGearLog');
    dom.lutPanel = $('stPanelLut'); dom.contactPanel = $('stPanelContact'); dom.dofPanel = $('stPanelDof'); dom.printPanel = $('stPanelPrint');
    dom.recapPanel = $('stPanelRecap'); dom.dupPanel = $('stPanelDup'); dom.eventPanel = $('stPanelEvent');
    dom.matchPanel = $('stPanelMatch'); dom.levelPanel = $('stPanelLevel'); dom.splitPanel = $('stPanelSplit');
    dom.packPanel = $('stPanelPack'); dom.portfolioPanel = $('stPanelPortfolio'); dom.cr2Panel = $('stPanelCr2'); dom.insightsPanel = $('stPanelInsights');
    dom.exifMargin = $('stExifMargin');
    dom.stackList = $('stStackList'); dom.panoList = $('stPanoList'); dom.reliefList = $('stReliefList');
    dom.stackCanvas = $('stStackCanvas'); dom.panoCanvas = $('stPanoCanvas'); dom.reliefCanvas = $('stReliefCanvas');
    dom.stackInfo = $('stStackInfo'); dom.panoInfo = $('stPanoInfo'); dom.reliefInfo = $('stReliefInfo');
    dom.stackSave = $('stStackSave'); dom.panoSave = $('stPanoSave'); dom.reliefObj = $('stReliefObj');
    dom.stackRun = $('stStackRun'); dom.panoRun = $('stPanoRun'); dom.reliefRun = $('stReliefRun');
    bindExifAlbumEvents();
    dom.stackResNote = $('stStackResNote');
    dom.panoCrop = $('stPanoCrop'); dom.panoExp = $('stPanoExp'); dom.panoOverlay = $('stPanoOverlay');
    dom.panoModes = $('stPanoModes'); dom.panoBlend = $('stPanoBlend'); dom.panoNudge = $('stPanoNudge');
    dom.panoSelName = $('stPanoSelName'); dom.panoAdjVal = $('stPanoAdjVal');
    dom.reliefSetList = $('stReliefSetList');
    dom.fileInput = $('stFileInput');

    // v12.1: Exif Frame 16종 + v11 6종 템플릿 바를 만들고 기본 v12 커스텀 값을 채운다
    buildExifTemplateBar();
    if (!st.exif.v12) resetCustomFor(st.exif.template);
    if (window.PSExifFrame && window.PSExifFrame.onLogosReady) {
      window.PSExifFrame.onLogosReady(function () {
        if (st.exif.items && st.exif.items.length) scheduleExifRedraw(true);
      });
    }

    if (!dom.seg) return;

    dom.seg.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-tool]') : null;
      if (b) setTool(b.dataset.tool);
    });

    // frame list delegation (move / remove)
    [['stack', dom.stackList], ['pano', dom.panoList], ['relief', dom.reliefList]].forEach(function (pair) {
      var tool = pair[0], box = pair[1];
      if (!box) return;
      box.addEventListener('click', function (ev) {
        var rm = ev.target.closest ? ev.target.closest('[data-rm]') : null;
        var mv = ev.target.closest ? ev.target.closest('[data-mv]') : null;
        var item = ev.target.closest ? ev.target.closest('.frame-item') : null;
        if (!item) return;
        var idx = Number(item.dataset.idx);
        if (rm) { removeFrame(tool, idx); return; }
        if (mv) { moveFrame(tool, idx, Number(mv.dataset.mv)); return; }
      });
    });

    // file inputs
    dom.fileInput.addEventListener('change', function () {
      var tool = st.pending ? st.pending.tool : 'stack';
      var maxSide = st.pending && st.pending.maxSide ? st.pending.maxSide : 1920;
      addFiles(tool, dom.fileInput.files, maxSide);
      dom.fileInput.value = '';
    });
    function pickFor(tool, maxSide) {
      st.pending = { tool: tool, maxSide: maxSide || 1920 };
      dom.fileInput.click();
    }

    // stack
    $('stStackSelBtn').addEventListener('click', function () { loadSelected('stack', 1920); });
    $('stStackAddBtn').addEventListener('click', function () { pickFor('stack', 1920); });
    $('stStackClear').addEventListener('click', function () { clearFrames('stack'); });
    $('stStackModes').addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-mode]') : null;
      if (!b) return;
      st.stack.mode = b.dataset.mode;
      Array.prototype.forEach.call($('stStackModes').children, function (c) {
        var on = c.dataset.mode === st.stack.mode;
        c.classList.toggle('is-on', on);
        c.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    });
    $('stStackEv').addEventListener('input', function () {
      st.stack.ev = Number(this.value);
      $('stStackEvVal').textContent = (st.stack.ev > 0 ? '+' : '') + Number(this.value).toFixed(1) + ' EV';
    });
    $('stStackRes').addEventListener('change', function () { st.stack.res = Number(this.value); refreshInfo('stack'); });
    dom.stackRun.addEventListener('click', runStack);
    dom.stackSave.addEventListener('click', function () {
      downloadCanvas(dom.stackCanvas, '포토셀렉터_장노출스택_' + st.stack.mode + '_' + stamp() + '.png');
    });

    // pano v11 (2D)
    $('stPanoSelBtn').addEventListener('click', function () { loadSelected('pano', 1600); });
    $('stPanoAddBtn').addEventListener('click', function () { pickFor('pano', 1600); });
    $('stPanoClear').addEventListener('click', function () { clearFrames('pano'); });
    $('stPanoAlign').addEventListener('click', function () { runPanoAlign(false); });
    dom.panoRun.addEventListener('click', runPano);
    dom.panoSave.addEventListener('click', function () {
      downloadCanvas(dom.panoCanvas, '포토셀렉터_2D파노라마_' + stamp() + '.png');
    });
    if (dom.panoModes) dom.panoModes.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-layout]') : null;
      if (!b) return;
      st.pano.layout = b.getAttribute('data-layout') || 'auto';
      Array.prototype.forEach.call(dom.panoModes.children, function (c) {
        var on = c === b;
        c.classList.toggle('is-on', on);
        c.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      panoInvalidate();
      refreshInfo('pano');
    });
    if (dom.panoBlend) dom.panoBlend.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-blend]') : null;
      if (!b) return;
      st.pano.blend = b.getAttribute('data-blend') || 'cosine';
      Array.prototype.forEach.call(dom.panoBlend.children, function (c) {
        var on = c === b;
        c.classList.toggle('is-on', on);
        c.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      if (st.pano.result) runPano();
    });
    if (dom.panoExp) dom.panoExp.addEventListener('change', function () {
      st.pano.expComp = !!dom.panoExp.checked;
      if (st.pano.result) runPano();
    });
    $('stPanoCrop').addEventListener('change', function () {
      st.pano.crop = !!this.checked;
      if (st.pano.result) runPano();
    });
    var pnBox = dom.panoNudge;
    if (pnBox) pnBox.addEventListener('click', function (ev) {
      if (ev.target.closest && ev.target.closest('#stPanoAdjReset')) {
        var res = st.pano.result;
        if (res && st.pano.sel >= 0) {
          delete st.pano.adj[res.placements[st.pano.sel].i];
          runPano();
        }
        return;
      }
      var b = ev.target.closest ? ev.target.closest('[data-nx],[data-ny]') : null;
      if (!b) return;
      nudgePanoTile(Number(b.getAttribute('data-nx') || 0), Number(b.getAttribute('data-ny') || 0));
    });
    bindPanoOverlay();

    // relief (v16: 도구 목록에서 제외 — 패널이 있을 때만 바인딩)
    if ($('stReliefSelBtn')) {
      // relief
      $('stReliefSelBtn').addEventListener('click', function () { loadSelected('relief', 1280); });
      $('stReliefAddBtn').addEventListener('click', function () { pickFor('relief', 1280); });
      $('stReliefClear').addEventListener('click', function () { clearFrames('relief'); });
      $('stReliefAvg').addEventListener('change', function () { st.relief.useAvg = !!this.checked; });
      $('stReliefDepth').addEventListener('input', function () {
        st.relief.depth = Number(this.value);
        $('stReliefDepthVal').textContent = Number(this.value).toFixed(2);
        drawRelief();
      });
      $('stReliefTex').addEventListener('click', function () {
        st.relief.tex = !st.relief.tex;
        this.classList.toggle('is-on', st.relief.tex);
        this.setAttribute('aria-pressed', st.relief.tex ? 'true' : 'false');
        drawRelief();
      });
      $('stReliefWire').addEventListener('click', function () {
        st.relief.wire = !st.relief.wire;
        this.classList.toggle('is-on', st.relief.wire);
        this.setAttribute('aria-pressed', st.relief.wire ? 'true' : 'false');
        drawRelief();
      });
      $('stReliefReset').addEventListener('click', function () {
        st.relief.rx = -0.55; st.relief.ry = 0.55; st.relief.zoom = 1;
        drawRelief();
      });
      dom.reliefRun.addEventListener('click', runRelief);
      dom.reliefObj.addEventListener('click', exportObj);

      // 3D viewer drag / zoom
      var rc = dom.reliefCanvas;
      rc.addEventListener('pointerdown', function (ev) {
        if (!st.relief.relief) return;
        st.drag = { x: ev.clientX, y: ev.clientY, rx: st.relief.rx, ry: st.relief.ry };
        try { rc.setPointerCapture(ev.pointerId); } catch (e) {}
      });
      rc.addEventListener('pointermove', function (ev) {
        if (!st.drag) return;
        var dx = ev.clientX - st.drag.x, dy = ev.clientY - st.drag.y;
        st.relief.ry = st.drag.ry + dx * 0.01;
        st.relief.rx = clamp(st.drag.rx + dy * 0.01, -1.45, 1.45);
        drawRelief();
      });
      function endDrag() { st.drag = null; }
      rc.addEventListener('pointerup', endDrag);
      rc.addEventListener('pointercancel', endDrag);
      rc.addEventListener('wheel', function (ev) {
        if (!st.relief.relief) return;
        ev.preventDefault();
        st.relief.zoom = clamp(st.relief.zoom * (ev.deltaY > 0 ? 0.92 : 1.08), 0.4, 3);
        drawRelief();
      }, { passive: false });
      window.addEventListener('resize', function () {
        if (st.tool === 'relief' && dom.reliefCanvas) drawRelief();
      });

    }

    ['stack', 'pano'].forEach(function (t) { renderFrameList(t); });
    refreshInfo('stack'); refreshInfo('pano');
    st.inited = true;
  }

  function onShow() {
    if (!st.inited) return;
    if (st.tool === 'relief' && dom.reliefCanvas) { setTimeout(function () { sizeReliefCanvas(); drawRelief(); }, 30); }
    if (st.tool === 'album') renderAlbumGrades();
    if (st.tool === 'exif') setTimeout(onExifToolShown, 30);
    renderSetCheck();
    refreshInfo(st.tool);
    try { window.dispatchEvent(new CustomEvent('ps-tool-shown', { detail: { tool: st.tool } })); } catch (e) {}
  }

  window.PhotoStudio = {
    VERSION: VERSION,
    stackFrames: stackFrames,
    applyEV: applyEV,
    noiseSigma: noiseSigma,
    meanLuma: meanLuma,
    brightCount: brightCount,
    grayscale: grayscale,
    findPairOffset: findPairOffset,
    stitchPanorama: stitchPanorama,
    alignPanorama2D: alignPanorama2D,
    compositePanorama2D: compositePanorama2D,
    matchPair2D: matchPair2D,
    buildPanoPyramid: buildPanoPyramid,
    findCoveredRect: findCoveredRect,
    computeTileWeights: computeTileWeights,
    detectBrand: detectBrand,
    cleanCameraName: cleanCameraName,
    fieldsFromExif: fieldsFromExif,
    renderFrameCanvas: renderFrameCanvas,
    buildFrameModel: buildFrameModel,
    FRAME_TEMPLATES: FRAME_TEMPLATES,
    FRAME_RATIOS: FRAME_RATIOS,
    BRANDS: BRANDS,
    buildRelief: buildRelief,
    buildObj: buildObj,
    renderRelief: renderRelief,
    analyzeScanSet: analyzeScanSet,
    onShow: onShow,
    openTool: setTool,
    applyMeterFields: applyMeterFields,
    openExifForList: openExifForList,
    openExifFor: openExifFor,
    loadExifSelected: loadExifSelected,
    drawExifFrame: drawExifFrame,
    saveExifPng: saveExifPng,
    saveExifFrame: saveExifFrame,
    runPano: runPano,
    runPanoAlign: runPanoAlign,
    createAlbumZip: createAlbumZip,
    renderAlbumGrades: renderAlbumGrades,
    state: st
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
