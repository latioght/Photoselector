/* 포토 셀렉터 v10 — 분석 Worker (미니앱 · APK · PWA = https 출처에서 사용)
 * engine.js v8 을 불러와 픽셀 분석(analyzePixels / analyzeVision(인간 시각 포함) /
 * focusMap / comp30 / style / hist)을 메인 UI 스레드 밖에서 실행합니다.
 * 단독 HTML은 engine 소스를 Blob Worker로 주입합니다.
 * 메시지: { __ps:1, id, buf(ArrayBuffer, transferable), w, h }
 * 응답  : { __psr:1, id, raw, focus, hist, ms } | { __psr:1, id, error } */
importScripts('engine.js');

self.onmessage = function (ev) {
  var d = ev.data;
  if (!d || !d.__ps) return;
  try {
    var data = new Uint8ClampedArray(d.buf);
    var E = self.PhotoEngine;
    var t0 = performance.now();
    var raw = E.analyzePixels(data, d.w, d.h);
    if (!raw) throw new Error('analysis failed');
    try { raw.vision = E.analyzeVision ? E.analyzeVision(data, d.w, d.h, raw) : null; } catch (e0) { raw.vision = null; }
    var focus = null;
    try { focus = E.focusMap ? E.focusMap(data, d.w, d.h) : null; } catch (e1) { focus = null; }
    try { raw.comp30 = E.analyzeComp30 ? E.analyzeComp30(data, d.w, d.h, raw) : null; } catch (e2) { raw.comp30 = null; }
    try { raw.style = E.analyzeStyle ? E.analyzeStyle(raw) : null; } catch (e3) { raw.style = null; }
    if (E.applyStyleSubtags) E.applyStyleSubtags(raw);
    var cr = new Float64Array(64), cg = new Float64Array(64), cb = new Float64Array(64), cy = new Float64Array(64);
    var n = d.w * d.h;
    for (var i = 0, p = 0; i < n; i++, p += 4) {
      var r = data[p], g = data[p + 1], b = data[p + 2];
      var y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      cr[r >> 2]++; cg[g >> 2]++; cb[b >> 2]++; cy[Math.min(63, y >> 2)]++;
    }
    var mx = 1;
    for (var k = 0; k < 64; k++) {
      if (cr[k] > mx) mx = cr[k];
      if (cg[k] > mx) mx = cg[k];
      if (cb[k] > mx) mx = cb[k];
      if (cy[k] > mx) mx = cy[k];
    }
    function norm(a) {
      var o = new Array(64);
      for (var j = 0; j < 64; j++) o[j] = Math.round(Math.sqrt(a[j] / mx) * 255);
      return o;
    }
    self.postMessage({
      __psr: 1, id: d.id, raw: raw, focus: focus,
      hist: { r: norm(cr), g: norm(cg), b: norm(cb), y: norm(cy) },
      ms: Math.round((performance.now() - t0) * 10) / 10
    });
  } catch (err) {
    self.postMessage({ __psr: 1, id: d.id, error: String(err && err.message || err) });
  }
};
