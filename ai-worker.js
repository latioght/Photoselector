/* Photoselector v16 — 온디바이스 AI 추론 Worker (객체 검출 + 장면·객체 분류)
 * - 모델 1: assets/models/nanodet_plus_1.5x_416.onnx (OpenCV Zoo NanoDet-Plus-m-1.5x_416 · Apache-2.0)
 *           COCO 80종 객체 검출 · 416×416 letterbox(BGR, ImageNet mean/std) · GFL(reg_max 7) 디코드 + NMS
 * - 모델 2: assets/models/mobilenetv3_large_100.onnx (timm mobilenetv3_large_100.ra_in1k · Apache-2.0)
 *           ImageNet-1k 1000종 분류 · 256 최단변 리사이즈 → 224 중앙 크롭 · softmax top-5
 * - 런타임: assets/ort/ort.min.js + ort-wasm-simd-threaded.* (ONNX Runtime Web 1.19.2 · MIT) — 로컬 번들, 외부 요청 0
 * - 메시지: { __psai:1, id, buf(ArrayBuffer RGBA, transferable), w, h }
 *   응답  : { __psai_r:1, id, ok:true, dets:[[cls,score,x1,y1,x2,y2]...], top5:[[idx,prob]...], ms }
 *           | { __psai_r:1, id, ok:false, error }
 * - 좌표는 원본 프레임 기준 0~1 정규화 값. 워커는 OffscreenCanvas 로만 픽셀을 다룬다(문서 DOM 접근 없음). */
importScripts('assets/ort/ort.min.js');

var OBJ_MODEL = 'assets/models/nanodet_plus_1.5x_416.onnx';
var CLS_MODEL = 'assets/models/mobilenetv3_large_100.onnx';
var ORT_DIR = 'assets/ort/';
var OBJ_SIZE = 416;
var CLS_SIZE = 224;
var REG_MAX = 7;
var STRIDES = [8, 16, 32];
var SCORE_THR = 0.4;   // 오검출 억제용 임계값
var NMS_IOU = 0.5;
var MAX_DET = 12;
var OBJ_MEAN = [103.53, 116.28, 123.675];   // BGR 순서 (cv2.dnn.blobFromImage 와 동일)
var OBJ_STD = [57.375, 57.12, 58.395];
var CLS_MEAN = [0.485, 0.456, 0.406];
var CLS_STD = [0.229, 0.224, 0.225];

var objSession = null, clsSession = null;
var loadPromise = null;
var loadMs = 0;
var objInput = 'input.1', clsInput = 'pixel_values';
var clsOut = 'logits';

function load() {
  if (loadPromise) return loadPromise;
  loadPromise = (async function () {
    if (!self.ort || !self.ort.InferenceSession) throw new Error('ort missing in worker');
    ort.env.wasm.wasmPaths = new URL(ORT_DIR, self.location.href).href;
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    ort.env.logLevel = 'error';
    var t0 = performance.now();
    objSession = await ort.InferenceSession.create(OBJ_MODEL, { executionProviders: ['wasm'] });
    clsSession = await ort.InferenceSession.create(CLS_MODEL, { executionProviders: ['wasm'] });
    loadMs = Math.round(performance.now() - t0);
    objInput = objSession.inputNames[0];
    clsInput = clsSession.inputNames[0];
    clsOut = clsSession.outputNames[0];
    return true;
  })();
  return loadPromise;
}

/* 416×416 letterbox(회색 114 배경)로 그려 BGR float32 평면을 만든다. 원본 좌표 복원용 r·ox·oy 도 돌려준다. */
function makeObjTensor(bmp, w, h) {
  var sc = Math.min(OBJ_SIZE / w, OBJ_SIZE / h);
  var nw = Math.max(1, Math.round(w * sc)), nh = Math.max(1, Math.round(h * sc));
  var ox = Math.floor((OBJ_SIZE - nw) / 2), oy = Math.floor((OBJ_SIZE - nh) / 2);
  var oc = new OffscreenCanvas(OBJ_SIZE, OBJ_SIZE);
  var cx = oc.getContext('2d', { willReadFrequently: true });
  cx.fillStyle = '#727272'; cx.fillRect(0, 0, OBJ_SIZE, OBJ_SIZE);
  cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
  cx.drawImage(bmp, ox, oy, nw, nh);
  var px = cx.getImageData(0, 0, OBJ_SIZE, OBJ_SIZE).data;
  var N = OBJ_SIZE * OBJ_SIZE;
  var buf = new Float32Array(3 * N);
  for (var i = 0, p = 0; i < N; i++, p += 4) {
    buf[i] = (px[p + 2] - OBJ_MEAN[0]) / OBJ_STD[0];          // B
    buf[N + i] = (px[p + 1] - OBJ_MEAN[1]) / OBJ_STD[1];      // G
    buf[2 * N + i] = (px[p] - OBJ_MEAN[2]) / OBJ_STD[2];      // R
  }
  return { data: buf, r: sc, ox: ox, oy: oy, nw: nw, nh: nh };
}

/* 256 최단변 리사이즈 → 224 중앙 크롭 → RGB normalize. */
function makeClsTensor(bmp, w, h) {
  var sc = 256 / Math.min(w, h);
  var cw = Math.round(w * sc), ch = Math.round(h * sc);
  var left = Math.round((cw - CLS_SIZE) / 2), top = Math.round((ch - CLS_SIZE) / 2);
  var sx = left / sc, sy = top / sc, sw = CLS_SIZE / sc, sh = CLS_SIZE / sc;
  var oc = new OffscreenCanvas(CLS_SIZE, CLS_SIZE);
  var cx = oc.getContext('2d', { willReadFrequently: true });
  cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
  cx.drawImage(bmp, sx, sy, sw, sh, 0, 0, CLS_SIZE, CLS_SIZE);
  var px = cx.getImageData(0, 0, CLS_SIZE, CLS_SIZE).data;
  var N = CLS_SIZE * CLS_SIZE;
  var buf = new Float32Array(3 * N);
  for (var i = 0, p = 0; i < N; i++, p += 4) {
    buf[i] = (px[p] / 255 - CLS_MEAN[0]) / CLS_STD[0];
    buf[N + i] = (px[p + 1] / 255 - CLS_MEAN[1]) / CLS_STD[1];
    buf[2 * N + i] = (px[p + 2] / 255 - CLS_MEAN[2]) / CLS_STD[2];
  }
  return buf;
}

function iou(a, b) {
  var x0 = Math.max(a[0], b[0]), y0 = Math.max(a[1], b[1]);
  var x1 = Math.min(a[2], b[2]), y1 = Math.min(a[3], b[3]);
  var iw = Math.max(0, x1 - x0), ih = Math.max(0, y1 - y0);
  var inter = iw * ih;
  var ua = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter;
  return ua > 0 ? inter / ua : 0;
}

/* GFL(Generalized Focal Loss) 분포 디코드: 상자 4변 × 8구간 softmax 기대값 × stride */
function decodeBox(bbox, n, stride) {
  var d = [0, 0, 0, 0];
  for (var side = 0; side < 4; side++) {
    var base = n * 32 + side * 8;
    var mx = -1e9, k;
    for (k = 0; k < 8; k++) { var v = bbox[base + k]; if (v > mx) mx = v; }
    var sum = 0, exp = 0;
    for (k = 0; k < 8; k++) { var e = Math.exp(bbox[base + k] - mx); exp += e; sum += e * k; }
    d[side] = exp > 0 ? (sum / exp) * stride : 0;
  }
  return d;
}

function decodeDetections(outs, geo, w, h) {
  var cands = [];
  for (var lv = 0; lv < STRIDES.length; lv++) {
    var stride = STRIDES[lv];
    var fw = OBJ_SIZE / stride, fh = OBJ_SIZE / stride;
    var count = fw * fh;
    // 출력 이름은 export 마다 달라서(792/814/… 등) 데이터 길이로 분류(N×80)와 박스(N×32)를 찾는다
    var cls = null, box = null;
    for (var oi = 0; oi < objSession.outputNames.length; oi++) {
      var arr = outs[objSession.outputNames[oi]].data;
      if (arr.length === count * 80) cls = arr;
      else if (arr.length === count * 32) box = arr;
    }
    if (!cls || !box) continue;
    for (var n = 0; n < count; n++) {
      var best = 0, bestC = -1, base = n * 80;
      for (var c = 0; c < 80; c++) { var s = cls[base + c]; if (s > best) { best = s; bestC = c; } }
      if (best < SCORE_THR) continue;
      var gx = n % fw, gy = (n / fw) | 0;
      var cx = gx * stride + 0.5 * (stride - 1);
      var cy = gy * stride + 0.5 * (stride - 1);
      var d = decodeBox(box, n, stride);
      var x1 = cx - d[0], y1 = cy - d[1], x2 = cx + d[2], y2 = cy + d[3];
      // letterbox 좌표 → 원본 정규화 좌표
      var nx1 = (x1 - geo.ox) / (geo.r * w), ny1 = (y1 - geo.oy) / (geo.r * h);
      var nx2 = (x2 - geo.ox) / (geo.r * w), ny2 = (y2 - geo.oy) / (geo.r * h);
      nx1 = Math.max(0, Math.min(1, nx1)); ny1 = Math.max(0, Math.min(1, ny1));
      nx2 = Math.max(0, Math.min(1, nx2)); ny2 = Math.max(0, Math.min(1, ny2));
      if (nx2 - nx1 < 0.01 || ny2 - ny1 < 0.01) continue;
      cands.push([bestC, best, nx1, ny1, nx2, ny2]);
    }
  }
  cands.sort(function (a, b) { return b[1] - a[1]; });
  var keep = [];
  for (var i = 0; i < cands.length && keep.length < MAX_DET; i++) {
    var c0 = cands[i], ok = true;
    for (var j = 0; j < keep.length; j++) {
      if (keep[j][0] !== c0[0]) continue;
      var inter = Math.max(0, Math.min(keep[j][4], c0[4]) - Math.max(keep[j][2], c0[2])) *
                  Math.max(0, Math.min(keep[j][5], c0[5]) - Math.max(keep[j][3], c0[3]));
      var areaK = (keep[j][4] - keep[j][2]) * (keep[j][5] - keep[j][3]);
      var areaC = (c0[4] - c0[2]) * (c0[5] - c0[3]);
      var minA = Math.min(areaK, areaC);
      // 같은 클래스의 겹침(NMS) + 큰 박스 안에 거의 들어가는 중복 박스(포함률 65%↑)는 하나만 남긴다
      if (iou(keep[j], c0) > NMS_IOU || (minA > 0 && inter / minA > 0.65)) { ok = false; break; }
    }
    if (ok) keep.push(c0);
  }
  return keep;
}

self.onmessage = async function (ev) {
  var d = ev.data;
  if (!d || !d.__psai) return;
  var t0 = performance.now();
  try {
    await load();
    var w = d.w, h = d.h;
    var rgba = new Uint8ClampedArray(d.buf);
    var bmp = await createImageBitmap(new ImageData(rgba, w, h));
    // 1) 객체 검출 (NanoDet)
    var tObj0 = performance.now();
    var geo = makeObjTensor(bmp, w, h);
    var o1 = await objSession.run((function () { var o = {}; o[objInput] = new ort.Tensor('float32', geo.data, [1, 3, OBJ_SIZE, OBJ_SIZE]); return o; })());
    var dets = decodeDetections(o1, geo, w, h);
    var tObj1 = performance.now();
    // 2) 장면·객체 분류 (MobileNetV3 ImageNet-1k)
    var clsBuf = makeClsTensor(bmp, w, h);
    var o2 = await clsSession.run((function () { var o = {}; o[clsInput] = new ort.Tensor('float32', clsBuf, [1, 3, CLS_SIZE, CLS_SIZE]); return o; })());
    var logits = o2[clsOut].data;
    var mx = -1e9, i;
    for (i = 0; i < logits.length; i++) if (logits[i] > mx) mx = logits[i];
    var exps = new Float32Array(logits.length), sum = 0;
    for (i = 0; i < logits.length; i++) { exps[i] = Math.exp(logits[i] - mx); sum += exps[i]; }
    var top = [];
    for (i = 0; i < exps.length; i++) top.push([i, exps[i] / sum]);
    top.sort(function (a, b) { return b[1] - a[1]; });
    top = top.slice(0, 5).map(function (x) { return [x[0], Math.round(x[1] * 10000) / 10000]; });
    var t1 = performance.now();
    try { if (bmp && bmp.close) bmp.close(); } catch (eC) {}
    self.postMessage({
      __psai_r: 1, id: d.id, ok: true,
      dets: dets.map(function (x) { return [x[0], Math.round(x[1] * 1000) / 1000, Math.round(x[2] * 1000) / 1000, Math.round(x[3] * 1000) / 1000, Math.round(x[4] * 1000) / 1000, Math.round(x[5] * 1000) / 1000]; }),
      top5: top,
      ms: { obj: Math.round(tObj1 - tObj0), cls: Math.round(t1 - tObj1), total: Math.round(t1 - t0), load: loadMs }
    });
  } catch (err) {
    self.postMessage({ __psai_r: 1, id: d.id, ok: false, error: String((err && err.message) || err) });
  }
};
