/* PhotoStudio v4 — 멀티포토 합성 도구 (외부 라이브러리 0 · 전부 이 기기 안에서 계산)
 * ① 장노출 스태킹: 평균(노이즈 저감) · 중앙값(움직이는 피사체 제거) · 최댓값(별궤적/빛 궤적)
 * ② 파노라마 합성: 정규화 상호상관(NCC)으로 겹침 구간·세로 오프셋 자동 탐색 + 선형 페더링
 * ③ 2.5D 3D 릴리프: 사진 → 높이맵 → Canvas 3D 뷰어(드래그 회전) + 유효한 OBJ 메쉬 내보내기
 *    (진짜 포토그래메트리 3D 스캔이 아님을 UI에 명시)
 * 순수 픽셀 함수는 window.PhotoStudio 로 노출해 테스트에서 직접 호출할 수 있다. */
(function () {
  'use strict';

  var VERSION = 5;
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
      ctx.font = '13px Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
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
    pano: { frames: [], matches: null, overlap: null, dy: 0, crop: true, result: null },
    relief: { frames: [], useAvg: false, depth: 0.28, tex: true, wire: false, relief: null, rx: -0.55, ry: 0.55, zoom: 1 },
    exif: { style: 'white', canvas: null, name: '', w: 0, h: 0, photoId: null, result: null },
    album: { grade: 'S', busy: false, last: null },
    pending: null,
    drag: null,
    inited: false
  };

  var dom = {};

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
    if (tool === 'pano') { st.pano.matches = null; }
    renderFrameList(tool);
    refreshInfo(tool);
  }
  function removeFrame(tool, idx) {
    var frames = listOf(tool);
    frames.splice(idx, 1);
    if (tool === 'pano') st.pano.matches = null;
    renderFrameList(tool);
    refreshInfo(tool);
  }
  function clearFrames(tool) {
    st[tool].frames = [];
    if (tool === 'pano') st.pano.matches = null;
    if (tool === 'stack') { st.stack.result = null; dom.stackSave.disabled = true; dom.stackCanvas.width = 0; dom.stackCanvas.height = 0; }
    if (tool === 'pano') { st.pano.result = null; dom.panoSave.disabled = true; dom.panoCanvas.width = 0; dom.panoCanvas.height = 0; }
    if (tool === 'relief') { st.relief.relief = null; dom.reliefObj.disabled = true; var c = dom.reliefCanvas; c.getContext('2d').clearRect(0, 0, c.width, c.height); }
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
    if (tool === 'pano') st.pano.matches = null;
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
      if (tool === 'pano') st.pano.matches = null;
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

  /* ---- ② pano ---- */

  function smallGray(fr, targetH) {
    var th = targetH || 64;
    var tw = Math.max(16, Math.round(fr.w * th / fr.h));
    var c = document.createElement('canvas');
    c.width = tw; c.height = th;
    var ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(fr.canvas, 0, 0, tw, th);
    var id = ctx.getImageData(0, 0, tw, th);
    c.width = 0; c.height = 0;
    return grayscale({ w: tw, h: th, data: id.data });
  }

  function runPanoAlign() {
    var frames = st.pano.frames;
    if (frames.length < 2) { toast('파노라마는 2장 이상 필요해요'); return; }
    var grays = frames.map(function (f) { return smallGray(f, 64); });
    var matches = [];
    for (var i = 0; i < frames.length - 1; i++) {
      var m = findPairOffset(grays[i], grays[i + 1], { minOv: 0.10, maxOv: 0.45 });
      var scaleY = frames[i].h / grays[i].h;
      matches.push({ overlapFrac: m.overlapFrac, dy: m.dy, dyPx: Math.round(m.dy * scaleY), ncc: m.ncc });
    }
    st.pano.matches = matches;
    st.pano.overlap = null;
    dom.panoOverlap.value = Math.round(matches[0].overlapFrac * 100);
    var txt = matches.map(function (m, i) {
      return (i + 1) + '→' + (i + 2) + ': 겹침 ' + Math.round(m.overlapFrac * 100) + '% · 세로 ' + (m.dyPx >= 0 ? '+' : '') + m.dyPx + 'px · NCC ' + fmt2(m.ncc);
    }).join('  |  ');
    var avgNcc = matches.reduce(function (a, m) { return a + m.ncc; }, 0) / matches.length;
    dom.panoInfo.textContent = '자동 정렬 — ' + txt + (avgNcc < 0.5 ? ' · 상관도가 낮아요 — 순서·겹침을 확인하세요' : '');
    toast('자동 정렬 완료 (평균 NCC ' + fmt2(avgNcc) + ')');
  }

  function runPano() {
    var frames = st.pano.frames;
    if (frames.length < 2) { toast('파노라마는 2장 이상 필요해요'); return; }
    if (!st.pano.matches) {
      // 자동 정렬을 먼저 수행
      var grays = frames.map(function (f) { return smallGray(f, 64); });
      var matches = [];
      for (var i = 0; i < frames.length - 1; i++) {
        var m = findPairOffset(grays[i], grays[i + 1], { minOv: 0.10, maxOv: 0.45 });
        var scaleY = frames[i].h / grays[i].h;
        matches.push({ overlapFrac: m.overlapFrac, dy: m.dy, dyPx: Math.round(m.dy * scaleY), ncc: m.ncc });
      }
      st.pano.matches = matches;
      dom.panoOverlap.value = Math.round(matches[0].overlapFrac * 100);
    }
    var res = stitchPanorama(frames, {
      matches: st.pano.matches,
      overlap: st.pano.overlap,
      dy: st.pano.dy,
      crop: st.pano.crop
    });
    if (!res) { toast('합성할 수 없어요'); return; }
    dom.panoCanvas.width = res.width;
    dom.panoCanvas.height = res.height;
    dom.panoCanvas.getContext('2d').drawImage(res.canvas, 0, 0);
    st.pano.result = res;
    dom.panoSave.disabled = false;
    var sumW = frames.reduce(function (a, f) { return a + f.w; }, 0);
    var ovs = res.pairs.map(function (p, i) { return (i + 1) + '→' + (i + 2) + ' ' + Math.round(p.overlapFrac * 100) + '%/' + p.dy + 'px'; }).join(' · ');
    var nccTxt = st.pano.matches ? ' · NCC ' + st.pano.matches.map(function (m) { return fmt2(m.ncc); }).join('/') : '';
    dom.panoInfo.textContent = '파노라마 ' + res.width + '×' + res.height + ' (원본 폭 합 ' + sumW + 'px → 겹침 제거 ' + res.width + 'px)' +
      ' · ' + ovs + nccTxt +
      (st.pano.crop ? ' · 상하 크롭 ' + Math.round(res.croppedTop) + 'px' : ' · 크롭 없음') +
      (st.pano.overlap != null ? ' · 수동 겹침 ' + Math.round(st.pano.overlap * 100) + '%' : '') +
      (st.pano.dy ? ' · 세로 보정 ' + (st.pano.dy > 0 ? '+' : '') + st.pano.dy + 'px' : '');
    toast('파노라마 합성 완료 — ' + res.width + '×' + res.height);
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
        return '<li>' + String(x.name).replace(/[<>&]/g, '') + ' — 초점 ' + x.sharp + '점</li>';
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
      else if (!st.pano.matches) dom.panoInfo.textContent = frames.length + '장 준비됨 — 순서를 왼쪽→오른쪽으로 맞추고 “합성하기”(자동 정렬 포함)';
      dom.panoOverlapVal.textContent = st.pano.overlap != null ? Math.round(st.pano.overlap * 100) + '%' : (st.pano.matches ? '자동 ' + Math.round(st.pano.matches[0].overlapFrac * 100) + '%' : '자동');
      dom.panoDyVal.textContent = (st.pano.dy > 0 ? '+' : '') + st.pano.dy + 'px';
    } else if (tool === 'relief') {
      if (!st.relief.relief) dom.reliefInfo.textContent = frames.length ? frames.length + '장 준비됨 — “릴리프 만들기”' : '';
      renderSetCheck();
    }
  }

  /* ================================================================== */
  /* v5 ④ EXIF 프레임                                                     */
  /* ================================================================== */

  var EXIF_STYLES = {
    white: { name: '화이트 클래식', bg: '#f4f1ea', fg: '#1c1b18', sub: '#5d5a52', line: 'rgba(28,27,24,0.18)' },
    dark: { name: '블랙 다크룸', bg: '#0b0c0f', fg: '#ece9df', sub: '#9a968a', line: 'rgba(236,233,223,0.22)' },
    minimal: { name: '미니멀 하단바', bg: '#fbfbfb', fg: '#15171b', sub: '#6b707a', line: 'rgba(21,23,27,0.12)' },
    polaroid: { name: '폴라로이드', bg: '#faf8f2', fg: '#23211d', sub: '#6a665c', line: 'rgba(35,33,29,0.15)' }
  };

  function exifFieldValues() {
    function v(id) { var el = $(id); return el ? (el.value || '') : ''; }
    return {
      body: v('stExifBody'), lens: v('stExifLens'), focal: v('stExifFocal'), aperture: v('stExifAperture'),
      shutter: v('stExifShutter'), iso: v('stExifIso'), date: v('stExifDate'), custom: v('stExifCustom')
    };
  }

  function fillExifInputs(exif) {
    function set(id, v) { var el = $(id); if (el) el.value = v || ''; }
    if (!exif || !exif.found) {
      ['stExifBody', 'stExifLens', 'stExifFocal', 'stExifAperture', 'stExifShutter', 'stExifIso', 'stExifDate'].forEach(function (id) { set(id, ''); });
      return;
    }
    var XE = window.PhotoExif || X || {};
    set('stExifBody', (XE.bodyText ? XE.bodyText(exif) : [exif.make, exif.model].filter(Boolean).join(' ')));
    set('stExifLens', (XE.lensText ? XE.lensText(exif) : exif.lens) || '');
    var f = (XE.focalText ? XE.focalText(exif) : '');
    if (f && exif.focalLength35) f += ' (' + exif.focalLength35 + 'mm)';
    set('stExifFocal', f);
    set('stExifAperture', (XE.apertureText ? XE.apertureText(exif) : '') || '');
    set('stExifShutter', (XE.shutterText ? XE.shutterText(exif) : '') || '');
    set('stExifIso', exif.iso ? ('ISO ' + exif.iso) : '');
    set('stExifDate', exif.dateTimeText || exif.dateOnly || '');
  }

  async function loadExifImage(blob, name) {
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
    var maxSide = 1400;
    var s = Math.min(1, maxSide / Math.max(ow, oh));
    var w = Math.max(1, Math.round(ow * s)), h = Math.max(1, Math.round(oh * s));
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var ctx = c.getContext('2d'); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, w, h);
    if (bitmap && typeof bitmap.close === 'function') { try { bitmap.close(); } catch (e2) {} }
    st.exif.source = c;
    st.exif.w = ow; st.exif.h = oh;
    st.exif.name = name || 'photo';
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawExifFrame() {
    var src = st.exif.source;
    var canvas = $('stExifCanvas');
    if (!canvas) return null;
    if (!src) { canvas.width = 0; canvas.height = 0; return null; }
    var f = exifFieldValues();
    var styleId = st.exif.style || 'white';
    var S = EXIF_STYLES[styleId] || EXIF_STYLES.white;
    var sw = src.width, sh = src.height;
    var marginPct = Math.max(4, Math.min(14, Number((dom.exifMargin && dom.exifMargin.value) || 7))) / 100;
    var round = dom.exifRound ? !!dom.exifRound.checked : true;
    var innerW = 1200;
    var innerH = Math.round(innerW * sh / sw);
    var pad = Math.round(innerW * marginPct * 2.1);
    var fz = 30, fzS = 22;
    var line1 = [f.focal, f.aperture, f.shutter, f.iso].filter(Boolean).join('  ·  ');
    var line2 = [f.date, f.custom].filter(Boolean).join('   —   ');
    var titleLine = f.body || f.lens || '';
    var lensLine = (f.body && f.lens) ? f.lens : '';
    var W, H, px, py;
    if (styleId === 'minimal') {
      var barH = Math.round(fz * 3.4 + pad * 0.6);
      W = innerW + pad * 2; H = innerH + pad + barH;
      px = pad; py = pad;
    } else if (styleId === 'polaroid') {
      var top = Math.round(pad * 0.8), side = Math.round(pad * 0.8), bottomPad = Math.round(fz * 4.2 + pad);
      W = innerW + side * 2; H = top + innerH + bottomPad;
      px = side; py = top;
    } else {
      var captionBlock = Math.round(fz * 2.6 + fzS * 2.4 + pad * 1.05);
      W = innerW + pad * 2; H = innerH + pad + captionBlock;
      px = pad; py = pad;
    }
    W = Math.round(W); H = Math.round(H);
    canvas.width = W; canvas.height = H;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = S.bg; ctx.fillRect(0, 0, W, H);
    ctx.save();
    if (round) { roundRectPath(ctx, px, py, innerW, innerH, Math.round(innerW * 0.008)); ctx.clip(); }
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, px, py, innerW, innerH);
    ctx.restore();
    var baseY = py + innerH;
    if (styleId === 'minimal') {
      var barCenterY = baseY + (H - baseY) / 2;
      var single = [titleLine, line1, line2].filter(Boolean).join('  ·  ');
      ctx.fillStyle = S.fg;
      ctx.font = '600 ' + Math.round(fz * 0.78) + 'px Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.fillText(single, px, barCenterY + fz * 0.28, innerW);
    } else if (styleId === 'polaroid') {
      ctx.fillStyle = S.fg; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      ctx.font = '400 ' + Math.round(fz * 1.45) + 'px "Nanum Pen Script", "Gaegu", "Noto Sans KR", cursive, sans-serif';
      var capY = baseY + (H - baseY) * 0.5;
      var cap = [f.custom || '', f.date].filter(Boolean).join('   ');
      ctx.fillText(cap, W / 2, capY + 4, innerW);
      if (titleLine) {
        ctx.font = '500 ' + Math.round(fz * 0.62) + 'px Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
        ctx.fillStyle = S.sub;
        ctx.fillText([titleLine, line1].filter(Boolean).join('  ·  '), W / 2, capY + fz * 1.6, innerW);
      }
    } else {
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.strokeStyle = S.line; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(px, baseY + Math.round(pad * 0.55)); ctx.lineTo(px + innerW, baseY + Math.round(pad * 0.55)); ctx.stroke();
      var y1 = baseY + Math.round(pad * 0.55) + fz + 10;
      ctx.fillStyle = S.fg;
      if (styleId === 'dark') {
        ctx.font = '700 ' + fz + 'px "Bodoni Moda", "Noto Serif KR", Georgia, serif';
        ctx.fillText((titleLine || 'EXIF FRAME').toUpperCase(), px, y1, innerW);
        ctx.font = '400 ' + Math.round(fz * 0.72) + 'px Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
        ctx.fillStyle = S.sub;
        ctx.fillText([lensLine, line1].filter(Boolean).join('   |   '), px, y1 + fzS * 1.05, innerW);
        ctx.fillStyle = S.fg; ctx.textAlign = 'right';
        ctx.fillText(line2, px + innerW, y1, innerW);
        ctx.textAlign = 'left';
      } else {
        ctx.font = '700 ' + fz + 'px Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
        ctx.fillText(titleLine || 'EXIF FRAME', px, y1, innerW);
        ctx.font = '400 ' + Math.round(fz * 0.72) + 'px Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
        ctx.fillStyle = S.sub;
        ctx.fillText(lensLine, px, y1 + fzS * 1.05, innerW);
        ctx.fillStyle = S.fg; ctx.textAlign = 'right';
        ctx.fillText(line1, px + innerW, y1, innerW);
        ctx.font = '400 ' + Math.round(fz * 0.68) + 'px Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
        ctx.fillStyle = S.sub;
        ctx.fillText(line2, px + innerW, y1 + fzS * 1.05, innerW);
        ctx.textAlign = 'left';
      }
    }
    st.exif.result = canvas;
    var info = $('stExifInfo');
    if (info) info.textContent = (EXIF_STYLES[styleId] || S).name + ' · ' + W + '×' + H + ' · ' + st.exif.name;
    var saveBtn = $('stExifSave');
    if (saveBtn) saveBtn.disabled = false;
    return canvas;
  }

  function saveExifPng() {
    var c = st.exif.result || drawExifFrame();
    if (!c || !c.width) { toast('먼저 사진을 불러와 주세요'); return; }
    try {
      c.toBlob(function (blob) {
        if (!blob) { toast('PNG로 만들지 못했어요'); return; }
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = 'EXIF프레임_' + (st.exif.style || 'white') + '_' + String(st.exif.name || 'photo').replace(/\.[^.]+$/, '') + '_' + stamp() + '.png';
        a.style.display = 'none';
        document.body.appendChild(a); a.click();
        setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} a.remove(); }, 5000);
        toast('EXIF 프레임 PNG 저장을 시작했어요');
      }, 'image/png');
    } catch (e) { toast('저장을 시작하지 못했어요'); }
  }

  async function setExifSource(blob, name, exif) {
    await loadExifImage(blob, name);
    if (exif !== undefined) fillExifInputs(exif);
    var srcEl = $('stExifSource');
    if (srcEl) srcEl.textContent = (name || 'photo') + (exif && exif.found ? ' · EXIF 자동 입력됨 (수정 가능)' : ' · EXIF 없음 (직접 입력)');
    drawExifFrame();
  }

  function handleExifFiles(fileList) {
    var arr = Array.prototype.slice.call(fileList || []).filter(function (f) { return f; });
    if (!arr.length) return;
    var f = arr[0];
    (async function () {
      var exif = null;
      try {
        if (f.slice && window.PhotoExif && window.PhotoExif.parse) {
          var head = await f.slice(0, Math.min(f.size || 262144, 262144)).arrayBuffer();
          exif = window.PhotoExif.parse(head);
        }
      } catch (e) { exif = null; }
      try {
        await setExifSource(f, f.name || 'photo', exif);
        toast('EXIF 프레임에 사진을 불러왔어요');
      } catch (e2) { toast('사진을 읽지 못했어요'); }
    })();
  }

  async function openExifFor(id) {
    setTool('exif');
    if (!window.PSApp || !window.PSApp.getPhoto) { toast('사진 정보를 불러오지 못했어요'); return; }
    var meta = window.PSApp.getPhoto(id);
    if (!meta) { toast('사진을 찾지 못했어요'); return; }
    var got = await window.PSApp.getPhotoBlob(id);
    if (!got || !got.blob) { toast('이 사진의 이미지를 불러오지 못했어요'); return; }
    st.exif.photoId = id;
    await setExifSource(got.blob, meta.name, meta.exif || null);
    toast('EXIF 프레임에 ' + meta.name + ' 불러왔어요');
  }

  async function loadExifSelected() {
    var sel = (window.PSApp && window.PSApp.getSelectedPhotos) ? window.PSApp.getSelectedPhotos() : [];
    if (!sel.length) sel = (window.PSApp && window.PSApp.getAllPhotos) ? window.PSApp.getAllPhotos() : [];
    if (!sel.length) { toast('셀렉 화면에 사진이 없어요 — 먼저 사진을 분석해 주세요'); return; }
    var p = sel[0];
    var got = await window.PSApp.getPhotoBlob(p.id);
    if (!got || !got.blob) { toast('이 사진의 이미지를 불러오지 못했어요'); return; }
    st.exif.photoId = p.id;
    await setExifSource(got.blob, p.name, p.exif || null);
  }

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

  function bindExifAlbumEvents() {
    var styles = $('stExifStyles');
    if (styles) styles.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-style]') : null;
      if (!b) return;
      st.exif.style = b.dataset.style || 'white';
      Array.prototype.forEach.call(styles.children, function (c) {
        var on = c === b;
        c.classList.toggle('is-on', on); c.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      drawExifFrame();
    });
    $('stExifPickBtn').addEventListener('click', loadExifSelected);
    $('stExifAddBtn').addEventListener('click', function () { st.pending = { tool: 'exif', maxSide: 1400 }; $('stFileInput').click(); });
    $('stExifClear').addEventListener('click', function () {
      st.exif.source = null; st.exif.result = null; st.exif.name = ''; st.exif.photoId = null;
      ['stExifBody', 'stExifLens', 'stExifFocal', 'stExifAperture', 'stExifShutter', 'stExifIso', 'stExifDate'].forEach(function (id) { var e = $(id); if (e) e.value = ''; });
      var cv = $('stExifCanvas'); if (cv) { cv.width = 0; cv.height = 0; }
      var sb = $('stExifSave'); if (sb) sb.disabled = true;
      var inf = $('stExifInfo'); if (inf) inf.textContent = '';
      var src = $('stExifSource'); if (src) src.textContent = '사진을 불러오면 EXIF가 자동으로 채워져요';
    });
    var fields = ['stExifBody', 'stExifLens', 'stExifFocal', 'stExifAperture', 'stExifShutter', 'stExifIso', 'stExifDate', 'stExifCustom'];
    fields.forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener('input', function () { if (st.exif.source) drawExifFrame(); });
    });
    var mg = $('stExifMargin');
    if (mg) mg.addEventListener('input', function () {
      var v = $('stExifMarginVal'); if (v) v.textContent = mg.value + '%';
      if (st.exif.source) drawExifFrame();
    });
    var rd = $('stExifRound');
    if (rd) rd.addEventListener('change', function () { if (st.exif.source) drawExifFrame(); });
    var run = $('stExifRun'); if (run) run.addEventListener('click', function () { if (!st.exif.source) { toast('먼저 사진을 불러와 주세요'); return; } drawExifFrame(); });
    var save = $('stExifSave'); if (save) save.addEventListener('click', saveExifPng);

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
    st.tool = tool;
    ['stack', 'pano', 'relief', 'exif', 'album'].forEach(function (t) {
      var p = dom[t + 'Panel'];
      if (p) p.hidden = (t !== tool);
    });
    if (tool === 'exif') setTimeout(function () { drawExifFrame(); }, 20);
    if (tool === 'album') renderAlbumGrades();
    Array.prototype.forEach.call(dom.seg.children, function (b) {
      var on = b.dataset.tool === tool;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    if (tool === 'relief') {
      setTimeout(function () { drawRelief(); sizeReliefCanvas(); renderSetCheck(); }, 30);
    }
  }

  /* ---- events ---- */

  function bind() {
    dom.seg = document.querySelector('.studio-seg');
    dom.stackPanel = $('stPanelStack'); dom.panoPanel = $('stPanelPano'); dom.reliefPanel = $('stPanelRelief');
    dom.exifPanel = $('stPanelExif'); dom.albumPanel = $('stPanelAlbum');
    dom.exifMargin = $('stExifMargin'); dom.exifRound = $('stExifRound');
    dom.stackList = $('stStackList'); dom.panoList = $('stPanoList'); dom.reliefList = $('stReliefList');
    dom.stackCanvas = $('stStackCanvas'); dom.panoCanvas = $('stPanoCanvas'); dom.reliefCanvas = $('stReliefCanvas');
    dom.stackInfo = $('stStackInfo'); dom.panoInfo = $('stPanoInfo'); dom.reliefInfo = $('stReliefInfo');
    dom.stackSave = $('stStackSave'); dom.panoSave = $('stPanoSave'); dom.reliefObj = $('stReliefObj');
    dom.stackRun = $('stStackRun'); dom.panoRun = $('stPanoRun'); dom.reliefRun = $('stReliefRun');
    bindExifAlbumEvents();
    dom.stackResNote = $('stStackResNote');
    dom.panoOverlap = $('stPanoOverlap'); dom.panoDy = $('stPanoDy'); dom.panoCrop = $('stPanoCrop');
    dom.panoOverlapVal = $('stPanoOverlapVal'); dom.panoDyVal = $('stPanoDyVal');
    dom.reliefSetList = $('stReliefSetList');
    dom.fileInput = $('stFileInput');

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

    // pano
    $('stPanoSelBtn').addEventListener('click', function () { loadSelected('pano', 1600); });
    $('stPanoAddBtn').addEventListener('click', function () { pickFor('pano', 1600); });
    $('stPanoClear').addEventListener('click', function () { clearFrames('pano'); });
    $('stPanoAlign').addEventListener('click', runPanoAlign);
    dom.panoRun.addEventListener('click', runPano);
    dom.panoSave.addEventListener('click', function () {
      downloadCanvas(dom.panoCanvas, '포토셀렉터_파노라마_' + stamp() + '.png');
    });
    $('stPanoOverlap').addEventListener('input', function () {
      st.pano.overlap = Number(this.value) / 100;
      refreshInfo('pano');
      if (st.pano.result) runPano();
    });
    $('stPanoDy').addEventListener('input', function () {
      st.pano.dy = Number(this.value);
      refreshInfo('pano');
      if (st.pano.result) runPano();
    });
    $('stPanoCrop').addEventListener('change', function () {
      st.pano.crop = !!this.checked;
      if (st.pano.result) runPano();
    });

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
      if (st.tool === 'relief' && !dom.reliefPanel.hidden) drawRelief();
    });

    ['stack', 'pano', 'relief'].forEach(function (t) { renderFrameList(t); });
    refreshInfo('stack'); refreshInfo('pano'); refreshInfo('relief');
    st.inited = true;
  }

  function onShow() {
    if (!st.inited) return;
    if (st.tool === 'relief') { setTimeout(function () { sizeReliefCanvas(); drawRelief(); }, 30); }
    if (st.tool === 'album') renderAlbumGrades();
    if (st.tool === 'exif' && st.exif.source) setTimeout(function () { drawExifFrame(); }, 30);
    renderSetCheck();
    refreshInfo(st.tool);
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
    buildRelief: buildRelief,
    buildObj: buildObj,
    renderRelief: renderRelief,
    analyzeScanSet: analyzeScanSet,
    onShow: onShow,
    openExifFor: openExifFor,
    loadExifSelected: loadExifSelected,
    drawExifFrame: drawExifFrame,
    saveExifPng: saveExifPng,
    createAlbumZip: createAlbumZip,
    renderAlbumGrades: renderAlbumGrades,
    state: st
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
