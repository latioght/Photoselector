/* PhotoClipping (v14) — ㊲ 히스토그램·클리핑(하이라이트 날림 / 섀도우 뭉개짐) 경고
 * - 상세 뷰어(#dFrame)에 실제로 표시된 사진 픽셀을 읽어, 날아간 하이라이트는 빨강(#FF3B30),
 *   뭉개진 섀도우는 파랑(#0A84FF)으로 실시간 오버레이한다. 라이트룸식 경고 토글.
 * - 판정 기준(라이트룸과 같은 방식):
 *     하이라이트 = R·G·B 중 한 채널이라도 250 이상으로 잘린 픽셀
 *     섀도우     = R·G·B 세 채널 모두 8 이하로 내려앉은 픽셀
 * - 분석은 긴 변 720px 이하로 축소한 사본에서 수행해 빠르고, 오버레이만 표시 크기에 맞춰 늘린다.
 * - 외부 라이브러리 없음 · 캔버스 픽셀만 이 기기 안에서 계산한다. */
(function (root) {
  'use strict';

  var HI_T = 250, LO_T = 8;
  var HI_RGB = [255, 59, 48], LO_RGB = [10, 132, 255];
  var MAX_ANALYSIS_SIDE = 720;

  /* 픽셀 배열(ImageData)에서 클리핑 비율을 센다. 입력 {width,height,data} → 통계 객체 */
  function analyzeImageData(img) {
    var w = (img && img.width) | 0, h = (img && img.height) | 0;
    var d = img && img.data;
    if (!w || !h || !d) return { total: 0, hi: 0, lo: 0, hiPct: 0, loPct: 0, hiT: HI_T, loT: LO_T };
    var n = w * h, hi = 0, lo = 0;
    for (var i = 0, p = 0; i < n; i++, p += 4) {
      var r = d[p], g = d[p + 1], b = d[p + 2];
      if (r >= HI_T || g >= HI_T || b >= HI_T) hi++;
      else if (r <= LO_T && g <= LO_T && b <= LO_T) lo++;
    }
    return {
      total: n, hi: hi, lo: lo,
      hiPct: n ? (hi / n) * 100 : 0, loPct: n ? (lo / n) * 100 : 0,
      hiT: HI_T, loT: LO_T
    };
  }

  /* 작은 캔버스(분석용)에서 통계를 낸다 */
  function analyzeCanvas(canvas) {
    if (!canvas || !canvas.width || !canvas.height) return null;
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    try {
      var id = ctx.getImageData(0, 0, canvas.width, canvas.height);
      return analyzeImageData(id);
    } catch (e) { return null; }
  }

  /* 클리핑 픽셀만 색칠한 오버레이 ImageData 를 만든다 (나머지는 완전 투명) */
  function buildOverlay(img) {
    var w = img.width, h = img.height, src = img.data;
    var out = new ImageData(w, h);
    var dst = out.data;
    var n = w * h;
    for (var i = 0, p = 0; i < n; i++, p += 4) {
      var r = src[p], g = src[p + 1], b = src[p + 2];
      if (r >= HI_T || g >= HI_T || b >= HI_T) {
        dst[p] = HI_RGB[0]; dst[p + 1] = HI_RGB[1]; dst[p + 2] = HI_RGB[2]; dst[p + 3] = 224;
      } else if (r <= LO_T && g <= LO_T && b <= LO_T) {
        dst[p] = LO_RGB[0]; dst[p + 1] = LO_RGB[1]; dst[p + 2] = LO_RGB[2]; dst[p + 3] = 224;
      }
    }
    return out;
  }

  /* 사진 원소(imgEl)를 긴 변 MAX_ANALYSIS_SIDE 이하로 그려 분석용 캔버스를 만든다 */
  function sampleFromImage(imgEl) {
    var nw = imgEl.naturalWidth || 0, nh = imgEl.naturalHeight || 0;
    if (!nw || !nh) return null;
    var s = Math.min(1, MAX_ANALYSIS_SIDE / Math.max(nw, nh));
    var w = Math.max(1, Math.round(nw * s)), h = Math.max(1, Math.round(nh * s));
    var off = document.createElement('canvas');
    off.width = w; off.height = h;
    var ctx = off.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    try { ctx.drawImage(imgEl, 0, 0, w, h); } catch (e) { return null; }
    return off;
  }

  /* 상태 문구: 퍼센트와 경고 강도(우수/주의/경고)를 만든다 */
  function describe(stats) {
    if (!stats || !stats.total) return { text: '클리핑 분석할 사진이 없어요.', level: 'none' };
    var hi = stats.hiPct, lo = stats.loPct;
    var level = 'ok';
    if (hi >= 3 || lo >= 8) level = 'bad';
    else if (hi >= 0.8 || lo >= 3) level = 'warn';
    var txt = '하이라이트 날림 ' + hi.toFixed(2) + '% (' + stats.hi + 'px) · 섀도우 뭉개짐 ' + lo.toFixed(2) + '% (' + stats.lo + 'px) · 기준: 채널 ' + stats.hiT + '+ / ' + stats.loT + '−';
    return { text: txt, level: level };
  }

  /* 메인 진입점: 상세 뷰어의 캔버스에 오버레이를 그리고 통계를 돌려준다.
   * imgEl — #dImg, frame — #dFrame, canvas — #dClip, infoEl — #dClipInfo */
  function draw(imgEl, frame, canvas, infoEl) {
    if (!imgEl || !frame || !canvas || !imgEl.naturalWidth) return null;
    var off = sampleFromImage(imgEl);
    if (!off) return null;
    var ctxOff = off.getContext('2d', { willReadFrequently: true });
    var id;
    try { id = ctxOff.getImageData(0, 0, off.width, off.height); } catch (e) { return null; }
    var stats = analyzeImageData(id);
    var overlay = buildOverlay(id);
    var ov = document.createElement('canvas');
    ov.width = off.width; ov.height = off.height;
    ov.getContext('2d').putImageData(overlay, 0, 0);

    var fw = frame.clientWidth, fh = frame.clientHeight;
    if (!fw || !fh) return stats;
    var dpr = Math.min(2, root.devicePixelRatio || 1);
    canvas.width = Math.round(fw * dpr);
    canvas.height = Math.round(fh * dpr);
    var c = canvas.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, fw, fh);
    c.imageSmoothingEnabled = true;
    c.drawImage(ov, 0, 0, fw, fh);

    if (infoEl) {
      var d = describe(stats);
      infoEl.hidden = false;
      infoEl.textContent = '클리핑 경고 · ' + d.text;
      infoEl.className = 'heat-info clip-info mono lr-clip-info is-' + d.level;
    }
    return stats;
  }

  /* 오버레이를 지운다 (토글 OFF · 시트 닫기) */
  function clear(canvas, infoEl) {
    if (canvas) { try { canvas.width = 0; canvas.height = 0; } catch (e) {} }
    if (infoEl) { infoEl.hidden = true; infoEl.textContent = ''; }
  }

  var api = {
    HI_T: HI_T, LO_T: LO_T, HI_RGB: HI_RGB, LO_RGB: LO_RGB,
    analyzeImageData: analyzeImageData,
    analyzeCanvas: analyzeCanvas,
    buildOverlay: buildOverlay,
    sampleFromImage: sampleFromImage,
    describe: describe,
    draw: draw,
    clear: clear
  };
  root.PSClipping = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
