/* Photoselector v18 — 온디바이스 AI 추론 Worker (객체·장면 + 세그멘테이션 + 단안 깊이 + CLIP 시맨틱)
 * - 모델 1: assets/models/nanodet_plus_1.5x_416.onnx (OpenCV Zoo NanoDet-Plus-m-1.5x_416 · Apache-2.0)
 *           COCO 80종 객체 검출 · 416×416 letterbox(BGR, ImageNet mean/std) · GFL(reg_max 7) 디코드 + NMS
 * - 모델 2: assets/models/mobilenetv3_large_100.onnx (timm mobilenetv3_large_100.ra_in1k · Apache-2.0)
 *           ImageNet-1k 1000종 분류 · 256 최단변 리사이즈 → 224 중앙 크롭 · softmax top-5
 * - 모델 3 (지연 로드): assets/models/pp_mobileseg_base_ade20k_128.onnx
 *           (PaddleSeg PP-MobileSeg-Base ADE20K 512×512 · Apache-2.0 · NVIDIA 라이선스 SegFormer-B0 대체)
 *           출력 로짓 [1,150,128,128] (AveragePool 4×4 후처리를 그래프에 추가) → 128² 라벨맵·하늘 확률 마스크
 * - 모델 4 (지연 로드): assets/models/u2netp.onnx (U-2-Net 저용량 salient object · Apache-2.0)
 *           320×320 · 출력 d0 [1,1,320,320] → 128×128 주 피사체(살리언시) 확률 마스크
 * - 모델 5 (v18, 지연 로드): assets/models/depth_anything_v2_small_quant.onnx
 *           (Depth Anything V2 Small int8 동적 양자화 · Apache-2.0 · 27.3MB)
 *           단안 상대 깊이(역깊이, 클수록 가까움) · 입력 [1,3,h,w] (h,w 14의 배수, 긴 변 392) → predicted_depth [1,h,w]
 *           → 64×64 깊이맵(near=255) + 레이어 비율·중심 근접도·상하 원근·초점 위치 지표
 * - 모델 6 (v18, 지연 로드): assets/models/clip_vit_b32_vision_quant.onnx
 *           (Xenova/clip-vit-base-patch32 vision_model int8 · MIT · 89.1MB) · 224×224 중앙 크롭 → image_embeds 512
 *           + assets/models/clip_text_embeddings.json (빌드 타임 CLIP text_model fp32 로 사전 계산한 78개 프롬프트 × 10그룹)
 *           → 코사인 유사도 ×100 → 그룹별 softmax (전문가 인상·빛·구도·색감·감정·이야기·장르·공간감·화질·독창성)
 * - 런타임: assets/ort/ort.min.js + ort-wasm-simd-threaded.* (ONNX Runtime Web 1.19.2 · MIT) — 로컬 번들, 외부 요청 0
 * - 메시지: { __psai:1, id, buf(ArrayBuffer RGBA, transferable), w, h, kind?:''|'seg'|'deep' }
 *   응답(기본): { __psai_r:1, id, ok:true, dets:[[cls,score,x1,y1,x2,y2]...], top5:[[idx,prob]...], ms }
 *   응답(seg) : { __psai_r:1, id, ok:true, kind:'seg', label(Uint8Array 128²), sky(Uint8Array 128² 0~255),
 *               subject(Uint8Array 128² 0~255), counts:[[classId,cellCount]...], ms:{seg,u2,total,load} }
 *   응답(deep): { __psai_r:1, id, ok:true, kind:'deep', depth:{ map(Uint8Array 64² 0~255), w:64, h:64, metrics, ms },
 *               clip:{ groups:{gid:[[promptId,prob]...top3]}, top:{gid:{id,prob}}, ms }, ms:{depth,clip,total,load} }
 *           | { __psai_r:1, id, ok:false, error }
 * - 좌표는 원본 프레임 기준 0~1 정규화 값. 워커는 OffscreenCanvas 로만 픽셀을 다룬다(문서 DOM 접근 없음). */
importScripts('assets/ort/ort.min.js');

var OBJ_MODEL = 'assets/models/nanodet_plus_1.5x_416.onnx';
var CLS_MODEL = 'assets/models/mobilenetv3_large_100.onnx';
var SEG_MODEL = 'assets/models/pp_mobileseg_base_ade20k_128.onnx';
var U2_MODEL = 'assets/models/u2netp.onnx';
var DEPTH_MODEL = 'assets/models/depth_anything_v2_small_quant.onnx';
var CLIP_MODEL = 'assets/models/clip_vit_b32_vision_quant.onnx';
var CLIP_TEXT = 'assets/models/clip_text_embeddings.json';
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
var SEG_SIZE = 512;    // PP-MobileSeg 입력 512×512
var U2_SIZE = 320;     // U2NetP 입력 320×320
var MASK_SIZE = 128;   // 출력 마스크 해상도 (PP-MobileSeg AveragePool 격자와 동일)
var SEG_SKY = 2;       // ADE20K class id 2 = sky
var SEG_CLASSES = 150;
var DEPTH_SIDE = 392;  // 14의 배수 (Depth Anything V2 패치 스트라이드 14)
var DEPTH_MAP = 64;    // 깊이맵 출력 해상도
var CLIP_SIZE = 224;
var CLIP_MEAN = [0.48145466, 0.4578275, 0.40821073];
var CLIP_STD = [0.26862954, 0.26130258, 0.27577711];

var objSession = null, clsSession = null;
var loadPromise = null;
var loadMs = 0;
var objInput = 'input.1', clsInput = 'pixel_values';
var clsOut = 'logits';

/* 지연 로드 세션 — 실패해도 다른 추론은 계속 동작 */
var segSession = null, u2Session = null, segLoadPromise = null, segLoadMs = 0;
var segInput = 'pixel_values', segOut = 'logits', u2Input = 'input.1', u2Out = '';
var depthSession = null, depthLoadPromise = null, depthLoadMs = 0, depthInput = 'pixel_values';
var clipSession = null, clipLoadPromise = null, clipLoadMs = 0, clipInput = 'pixel_values';
var clipText = null, clipTextPromise = null;

function ortSetup() {
  if (!self.ort || !self.ort.InferenceSession) throw new Error('ort missing in worker');
  ort.env.wasm.wasmPaths = new URL(ORT_DIR, self.location.href).href;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.logLevel = 'error';
}

function load() {
  if (loadPromise) return loadPromise;
  loadPromise = (async function () {
    try {
      ortSetup();
      var t0 = performance.now();
      objSession = await ort.InferenceSession.create(OBJ_MODEL, { executionProviders: ['wasm'] });
      clsSession = await ort.InferenceSession.create(CLS_MODEL, { executionProviders: ['wasm'] });
      loadMs = Math.round(performance.now() - t0);
      objInput = objSession.inputNames[0];
      clsInput = clsSession.inputNames[0];
      clsOut = clsSession.outputNames[0];
      return true;
    } catch (e) {
      loadPromise = null;
      throw e;
    }
  })();
  return loadPromise;
}

function loadSeg() {
  if (segLoadPromise) return segLoadPromise;
  segLoadPromise = (async function () {
    try {
      ortSetup();
      var t0 = performance.now();
      segSession = await ort.InferenceSession.create(SEG_MODEL, { executionProviders: ['wasm'] });
      u2Session = await ort.InferenceSession.create(U2_MODEL, { executionProviders: ['wasm'] });
      segLoadMs = Math.round(performance.now() - t0);
      segInput = segSession.inputNames[0];
      segOut = segSession.outputNames[0];
      u2Input = u2Session.inputNames[0];
      u2Out = u2Session.outputNames[0];
      return true;
    } catch (e) {
      segLoadPromise = null;
      throw e;
    }
  })();
  return segLoadPromise;
}

/* v18: 깊이 모델(Depth Anything V2 Small quant) 지연 로드 — 동적 입력 [1,3,h,w] */
function loadDepth() {
  if (depthLoadPromise) return depthLoadPromise;
  depthLoadPromise = (async function () {
    try {
      ortSetup();
      var t0 = performance.now();
      depthSession = await ort.InferenceSession.create(DEPTH_MODEL, { executionProviders: ['wasm'] });
      depthLoadMs = Math.round(performance.now() - t0);
      depthInput = depthSession.inputNames[0];
      return true;
    } catch (e) { depthLoadPromise = null; throw e; }
  })();
  return depthLoadPromise;
}

/* v18: CLIP vision encoder + 사전 계산 텍스트 임베딩(JSON) 지연 로드 */
function loadClip() {
  if (clipLoadPromise) return clipLoadPromise;
  clipLoadPromise = (async function () {
    try {
      ortSetup();
      var t0 = performance.now();
      clipSession = await ort.InferenceSession.create(CLIP_MODEL, { executionProviders: ['wasm'] });
      clipLoadMs = Math.round(performance.now() - t0);
      clipInput = clipSession.inputNames[0];
      if (!clipText) {
        var res = await fetch(new URL(CLIP_TEXT, self.location.href).href);
        clipText = await res.json();
      }
      return true;
    } catch (e) { clipLoadPromise = null; throw e; }
  })();
  return clipLoadPromise;
}

/* v18: 메모리 안전 — 무거운 모델군(세그 29MB ↔ 깊이·CLIP 116MB)을 한 워커에 동시에 올리면
 *   WASM 힙 피크가 겹쳐 OrtRun 이 실패(OOM)한다. 무거운 작업이 바뀔 때 반대쪽 세션을 release() 로 내려
 *   한 시점에 한 모델군만 상주시킨다(상주 최대 ~116MB). 다시 쓸 때 지연 재로드. */
async function releaseSegModels() {
  try { if (segSession && segSession.release) await segSession.release(); } catch (e0) {}
  try { if (u2Session && u2Session.release) await u2Session.release(); } catch (e1) {}
  segSession = null; u2Session = null; segLoadPromise = null; segLoadMs = 0;
}
async function releaseDeepModels(keepText) {
  try { if (depthSession && depthSession.release) await depthSession.release(); } catch (e0) {}
  try { if (clipSession && clipSession.release) await clipSession.release(); } catch (e1) {}
  depthSession = null; clipSession = null; depthLoadPromise = null; clipLoadPromise = null;
  depthLoadMs = 0; clipLoadMs = 0;
  if (!keepText) clipText = null;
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

/* v18: PP-MobileSeg 512×512 정사각 리사이즈(학습과 동일한 squash) + ImageNet 정규화 RGB */
function makeSegTensor(bmp) {
  var oc = new OffscreenCanvas(SEG_SIZE, SEG_SIZE);
  var cx = oc.getContext('2d', { willReadFrequently: true });
  cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
  cx.drawImage(bmp, 0, 0, SEG_SIZE, SEG_SIZE);
  var px = cx.getImageData(0, 0, SEG_SIZE, SEG_SIZE).data;
  var N = SEG_SIZE * SEG_SIZE;
  var buf = new Float32Array(3 * N);
  for (var i = 0, p = 0; i < N; i++, p += 4) {
    buf[i] = (px[p] / 255 - CLS_MEAN[0]) / CLS_STD[0];
    buf[N + i] = (px[p + 1] / 255 - CLS_MEAN[1]) / CLS_STD[1];
    buf[2 * N + i] = (px[p + 2] / 255 - CLS_MEAN[2]) / CLS_STD[2];
  }
  return buf;
}

/* U2NetP 320×320 입력 (RGB, ImageNet mean/std) */
function makeU2Tensor(bmp) {
  var oc = new OffscreenCanvas(U2_SIZE, U2_SIZE);
  var cx = oc.getContext('2d', { willReadFrequently: true });
  cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
  cx.drawImage(bmp, 0, 0, U2_SIZE, U2_SIZE);
  var px = cx.getImageData(0, 0, U2_SIZE, U2_SIZE).data;
  var N = U2_SIZE * U2_SIZE;
  var buf = new Float32Array(3 * N);
  for (var i = 0, p = 0; i < N; i++, p += 4) {
    buf[i] = (px[p] / 255 - CLS_MEAN[0]) / CLS_STD[0];
    buf[N + i] = (px[p + 1] / 255 - CLS_MEAN[1]) / CLS_STD[1];
    buf[2 * N + i] = (px[p + 2] / 255 - CLS_MEAN[2]) / CLS_STD[2];
  }
  return buf;
}

/* v18: Depth Anything V2 — 긴 변을 392(14의 배수)로 맞추고 비율 유지, RGB ImageNet 정규화 */
function makeDepthTensor(bmp, w, h) {
  var sc = DEPTH_SIDE / Math.max(w, h);
  var tw = Math.max(14, Math.min(DEPTH_SIDE, Math.round(w * sc / 14) * 14));
  var th = Math.max(14, Math.min(DEPTH_SIDE, Math.round(h * sc / 14) * 14));
  var oc = new OffscreenCanvas(tw, th);
  var cx = oc.getContext('2d', { willReadFrequently: true });
  cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
  cx.drawImage(bmp, 0, 0, tw, th);
  var px = cx.getImageData(0, 0, tw, th).data;
  var N = tw * th;
  var buf = new Float32Array(3 * N);
  for (var i = 0, p = 0; i < N; i++, p += 4) {
    buf[i] = (px[p] / 255 - CLS_MEAN[0]) / CLS_STD[0];
    buf[N + i] = (px[p + 1] / 255 - CLS_MEAN[1]) / CLS_STD[1];
    buf[2 * N + i] = (px[p + 2] / 255 - CLS_MEAN[2]) / CLS_STD[2];
  }
  return { data: buf, w: tw, h: th };
}

/* v18: CLIP vision 입력 — 소스의 가운데 정사각형(min(w,h))을 224×224 로 Catmull-Rom 바이큐빅 리샘플 + CLIP mean/std.
 * (canvas drawImage 의 큰 축소는 사실상 bilinear 라서 양자화 CLIP 결과가 크게 흔들렸다 — PIL/ torchvision bicubic 과 같은 필터로 고정) */
function cubicW(t) {
  var a = -0.5, at = Math.abs(t);
  if (at <= 1) return (a + 2) * at * at * at - (a + 3) * at * at + 1;
  if (at < 2) return a * at * at * at - 5 * a * at * at + 8 * a * at - 4 * a;
  return 0;
}
function makeClipTensor(bmp, w, h) {
  // 1) 큰 사진은 절반 크기로 한 번 부드럽게 줄여 에일리어싱을 줄인다 (≤ 448 → 바로 리샘플)
  var smin = Math.min(w, h);
  var sw = w, sh = h, src = bmp;
  if (smin > 448) {
    var k = Math.max(1, Math.floor(smin / 336));   /* 512 → 2배 축소, 1080 → 3배 */
    sw = Math.max(1, Math.round(w / k)); sh = Math.max(1, Math.round(h / k));
    var pre = new OffscreenCanvas(sw, sh);
    var pc = pre.getContext('2d', { willReadFrequently: true });
    pc.imageSmoothingEnabled = true; pc.imageSmoothingQuality = 'high';
    pc.drawImage(bmp, 0, 0, sw, sh);
    src = pre;
  } else {
    var base = new OffscreenCanvas(sw, sh);
    var bc = base.getContext('2d', { willReadFrequently: true });
    bc.drawImage(bmp, 0, 0, sw, sh);
    src = base;
  }
  var sc2 = src.getContext('2d', { willReadFrequently: true });
  var sp = sc2.getImageData(0, 0, sw, sh).data;
  var sq = Math.min(sw, sh);
  var ox = (sw - sq) / 2, oy = (sh - sq) / 2;
  var scale = sq / CLIP_SIZE;
  var N = CLIP_SIZE * CLIP_SIZE;
  var buf = new Float32Array(3 * N);
  for (var dy = 0; dy < CLIP_SIZE; dy++) {
    var fy = oy + (dy + 0.5) * scale - 0.5;
    var y0 = Math.floor(fy), ty = fy - y0;
    for (var dx = 0; dx < CLIP_SIZE; dx++) {
      var fx = ox + (dx + 0.5) * scale - 0.5;
      var x0 = Math.floor(fx), tx = fx - x0;
      var r = 0, g = 0, b = 0;
      for (var j = -1; j <= 2; j++) {
        var wy = cubicW(ty - j);
        var yy = Math.max(0, Math.min(sh - 1, y0 + j));
        var row = yy * sw;
        for (var i = -1; i <= 2; i++) {
          var wx = cubicW(tx - i);
          var xx = Math.max(0, Math.min(sw - 1, x0 + i));
          var pp = (row + xx) * 4, ww = wx * wy;
          r += sp[pp] * ww; g += sp[pp + 1] * ww; b += sp[pp + 2] * ww;
        }
      }
      var di = dy * CLIP_SIZE + dx;
      buf[di] = (Math.max(0, Math.min(255, r)) / 255 - CLIP_MEAN[0]) / CLIP_STD[0];
      buf[N + di] = (Math.max(0, Math.min(255, g)) / 255 - CLIP_MEAN[1]) / CLIP_STD[1];
      buf[2 * N + di] = (Math.max(0, Math.min(255, b)) / 255 - CLIP_MEAN[2]) / CLIP_STD[2];
    }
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

/* v18: 세그멘테이션 추론 — PP-MobileSeg-Base(ADE20K 150종 · Apache-2.0) + U2NetP(살리언시 주 피사체)
 * 반환 마스크 3종은 모두 128×128:
 *   label  : 픽셀별 최고 확률 ADE20K 클래스 id
 *   sky    : 하늘(class 2) 소프트 확률 0~255 (softmax 기반)
 *   subject: U2NetP d0 정규화 확률 0~255 (주 피사체 살리언시) */
async function runSeg(bmp) {
  var t0 = performance.now();
  // 1) PP-MobileSeg-Base ADE20K — 출력은 그래프에 넣은 AveragePool(4×4) 덕분에 [1,150,128,128]
  var segData = makeSegTensor(bmp);
  var o1;
  try { o1 = await segSession.run((function () { var o = {}; o[segInput] = new ort.Tensor('float32', segData, [1, 3, SEG_SIZE, SEG_SIZE]); return o; })()); }
  catch (eS1) { throw new Error('ppseg-run:' + String((eS1 && eS1.message) || eS1)); }
  var logits = o1[segOut].data;
  var N = MASK_SIZE * MASK_SIZE;
  var cells = logits.length / SEG_CLASSES;
  var label = new Uint8Array(N), sky = new Uint8Array(N);
  var counts = new Uint32Array(SEG_CLASSES);
  var gridW = Math.round(Math.sqrt(cells)), gridH = gridW;
  if (gridW * gridH !== cells) { gridW = MASK_SIZE; gridH = cells / MASK_SIZE; }
  var tSeg1 = performance.now();
  for (var cy = 0; cy < MASK_SIZE; cy++) {
    var gy = Math.min(gridH - 1, Math.floor(cy * gridH / MASK_SIZE));
    for (var cx = 0; cx < MASK_SIZE; cx++) {
      var gx = Math.min(gridW - 1, Math.floor(cx * gridW / MASK_SIZE));
      var idx = gy * gridW + gx;
      var mx = -1e9, bi = 0, c;
      for (c = 0; c < SEG_CLASSES; c++) { var v = logits[c * cells + idx]; if (v > mx) { mx = v; bi = c; } }
      var sum = 0;
      for (c = 0; c < SEG_CLASSES; c++) sum += Math.exp(logits[c * cells + idx] - mx);
      var pSky = Math.exp(logits[SEG_SKY * cells + idx] - mx) / (sum || 1);
      label[cy * MASK_SIZE + cx] = bi;
      sky[cy * MASK_SIZE + cx] = Math.max(0, Math.min(255, Math.round(pSky * 255)));
      counts[bi]++;
    }
  }
  var countList = [];
  for (var ci = 0; ci < SEG_CLASSES; ci++) if (counts[ci] > 0) countList.push([ci, counts[ci]]);
  countList.sort(function (a, b) { return b[1] - a[1]; });
  countList = countList.slice(0, 12);
  // 2) U2NetP 살리언시
  var u2Data = makeU2Tensor(bmp);
  var o2;
  try { o2 = await u2Session.run((function () { var o = {}; o[u2Input] = new ort.Tensor('float32', u2Data, [1, 3, U2_SIZE, U2_SIZE]); return o; })()); }
  catch (eS2) { throw new Error('u2-run:' + String((eS2 && eS2.message) || eS2)); }
  var d0 = o2[u2Out].data;   // [1,1,320,320]
  var dN = U2_SIZE * U2_SIZE;
  var mn = 1e9, mx2 = -1e9;
  for (var k = 0; k < dN; k++) { var val = d0[k]; if (val < mn) mn = val; if (val > mx2) mx2 = val; }
  var rng = (mx2 - mn) || 1;
  var subject = new Uint8Array(N);
  for (var sy = 0; sy < MASK_SIZE; sy++) {
    var fy = (sy + 0.5) * U2_SIZE / MASK_SIZE - 0.5;
    var y0 = Math.max(0, Math.min(U2_SIZE - 1, Math.floor(fy))), y1 = Math.min(U2_SIZE - 1, y0 + 1), ty = Math.max(0, Math.min(1, fy - y0));
    for (var sx = 0; sx < MASK_SIZE; sx++) {
      var fx = (sx + 0.5) * U2_SIZE / MASK_SIZE - 0.5;
      var x0 = Math.max(0, Math.min(U2_SIZE - 1, Math.floor(fx))), x1 = Math.min(U2_SIZE - 1, x0 + 1), tx = Math.max(0, Math.min(1, fx - x0));
      var a = (d0[y0 * U2_SIZE + x0] * (1 - tx) + d0[y0 * U2_SIZE + x1] * tx);
      var b = (d0[y1 * U2_SIZE + x0] * (1 - tx) + d0[y1 * U2_SIZE + x1] * tx);
      var vv = (a * (1 - ty) + b * ty - mn) / rng;
      subject[sy * MASK_SIZE + sx] = Math.max(0, Math.min(255, Math.round(vv * 255)));
    }
  }
  var t1 = performance.now();
  return {
    label: label, sky: sky, subject: subject, counts: countList,
    ms: { seg: Math.round(tSeg1 - t0), u2: Math.round(t1 - tSeg1), total: Math.round(t1 - t0), load: segLoadMs }
  };
}

/* v18: 단안 깊이 추정 — Depth Anything V2 Small (상대 역깊이: 클수록 가깝다)
 * 반환: 64×64 깊이맵(near=255) + 레이어/원근/초점 위치 지표 (모두 실제 모델 출력에서 계산) */
async function runDepth(bmp, w, h) {
  var t0 = performance.now();
  var dt = makeDepthTensor(bmp, w, h);
  var out = await depthSession.run((function () { var o = {}; o[depthInput] = new ort.Tensor('float32', dt.data, [1, 3, dt.h, dt.w]); return o; })());
  var raw = out[depthSession.outputNames[0]].data;   // [1, H, W] (H,W = 14의 배수)
  var W = dt.w, H = dt.h;
  // 출력 해상도가 입력과 다르면(다운샘플) 비율로 읽는다
  var total = raw.length;
  var oh = H, ow = W;
  if (total !== W * H) { ow = Math.round(Math.sqrt(total * W / H)); oh = Math.round(total / ow); if (ow * oh !== total) { ow = W; oh = H; } }
  // p2 / p98 (샘플링) 로 정규화 범위 결정
  var samp = [];
  var stepP = Math.max(1, Math.floor(total / 4096));
  for (var i = 0; i < total; i += stepP) samp.push(raw[i]);
  samp.sort(function (a, b) { return a - b; });
  var pLo = samp[Math.floor(samp.length * 0.02)] || 0;
  var pHi = samp[Math.floor(samp.length * 0.98)] || (samp[samp.length - 1] || 1);
  var range = pHi - pLo;
  if (!(range > 1e-6)) range = 1;
  // 64×64 깊이맵 + 지표
  var map = new Uint8Array(DEPTH_MAP * DEPTH_MAP);
  var sum = 0, sum2 = 0, n = 0;
  var near = 0, mid = 0, far = 0, zeroArea = 0;
  var topSum = 0, topN = 0, botSum = 0, botN = 0, ctrSum = 0, ctrN = 0, edgeSum = 0, edgeN = 0;
  var hotX = 0, hotY = 0, hotN = 0;
  var rows = new Float32Array(DEPTH_MAP);
  for (var my = 0; my < DEPTH_MAP; my++) {
    var sy0 = Math.floor(my * oh / DEPTH_MAP), sy1 = Math.max(sy0 + 1, Math.floor((my + 1) * oh / DEPTH_MAP));
    for (var mx = 0; mx < DEPTH_MAP; mx++) {
      var sx0 = Math.floor(mx * ow / DEPTH_MAP), sx1 = Math.max(sx0 + 1, Math.floor((mx + 1) * ow / DEPTH_MAP));
      var acc = 0, cnt = 0, rawAcc = 0;
      for (var yy = sy0; yy < sy1; yy++) {
        var rowBase = yy * ow;
        for (var xx = sx0; xx < sx1; xx++) { var rv = raw[rowBase + xx]; rawAcc += rv; acc += Math.max(0, Math.min(1, (rv - pLo) / range)); cnt++; }
      }
      var v = cnt ? acc / cnt : 0;
      var rAvg = cnt ? rawAcc / cnt : 0;
      map[my * DEPTH_MAP + mx] = Math.max(0, Math.min(255, Math.round(v * 255)));
      sum += v; sum2 += v * v; n++;
      if (v >= 0.66) near++; else if (v >= 0.33) mid++; else far++;
      if (rAvg <= pLo + range * 0.05) zeroArea++;
      var fx = (mx + 0.5) / DEPTH_MAP, fy = (my + 0.5) / DEPTH_MAP;
      if (fy < 0.25) { topSum += v; topN++; }
      if (fy > 0.75) { botSum += v; botN++; }
      if (fx > 0.35 && fx < 0.65 && fy > 0.35 && fy < 0.65) { ctrSum += v; ctrN++; } else { edgeSum += v; edgeN++; }
      if (v >= 0.8) { hotX += fx; hotY += fy; hotN++; }
      rows[my] += v;
    }
    rows[my] /= DEPTH_MAP;
  }
  var mean = sum / n, variance = Math.max(0, sum2 / n - mean * mean);
  // 깊이 경계(불연속) 강도 — 레이어 분리감 지표: 인접 셀 평균 절대차
  var edgeAcc = 0, edgeCnt = 0;
  for (var ey = 0; ey < DEPTH_MAP - 1; ey++) {
    for (var ex = 0; ex < DEPTH_MAP - 1; ex++) {
      var c0 = map[ey * DEPTH_MAP + ex] / 255;
      edgeAcc += Math.abs(c0 - map[ey * DEPTH_MAP + ex + 1] / 255) + Math.abs(c0 - map[(ey + 1) * DEPTH_MAP + ex] / 255);
      edgeCnt += 2;
    }
  }
  // 상단(하늘/먼 곳) vs 하단(가까운 지면) 기울기 — 원근/시점 지표
  var topMean = topN ? topSum / topN : 0, botMean = botN ? botSum / botN : 0;
  var ctrMean = ctrN ? ctrSum / ctrN : 0, edgeMean = edgeN ? edgeSum / edgeN : 0;
  var t1 = performance.now();
  return {
    map: map, w: DEPTH_MAP, h: DEPTH_MAP,
    metrics: {
      nearPct: Math.round(near / n * 1000) / 10, midPct: Math.round(mid / n * 1000) / 10, farPct: Math.round(far / n * 1000) / 10,
      contrast: Math.round(Math.sqrt(variance) * 1000) / 1000,
      centerDelta: Math.round((ctrMean - edgeMean) * 1000) / 1000,
      topFar: Math.round(topMean * 1000) / 1000, bottomNear: Math.round(botMean * 1000) / 1000,
      perspective: Math.round((botMean - topMean) * 1000) / 1000,
      seam: Math.round(edgeAcc / edgeCnt * 1000) / 1000,
      farZeroPct: Math.round(zeroArea / n * 1000) / 10,
      hotspot: hotN ? { x: Math.round(hotX / hotN * 1000) / 1000, y: Math.round(hotY / hotN * 1000) / 1000, areaPct: Math.round(hotN / n * 1000) / 10 } : null,
      shape: [oh, ow]
    },
    ms: Math.round(t1 - t0)
  };
}

/* v18: CLIP ViT-B/32 시맨틱 — 이미지 임베딩 × 사전 계산 텍스트 임베딩 → 그룹별 softmax */
async function runClip(bmp, w, h) {
  var t0 = performance.now();
  var cd = makeClipTensor(bmp, w, h);
  var out = await clipSession.run((function () { var o = {}; o[clipInput] = new ort.Tensor('float32', cd, [1, 3, CLIP_SIZE, CLIP_SIZE]); return o; })());
  var emb = out[clipSession.outputNames[0]].data;
  var norm = 0;
  for (var i = 0; i < emb.length; i++) norm += emb[i] * emb[i];
  norm = Math.sqrt(norm) || 1;
  var groups = {}, top = {};
  var scale = clipText.logitScale || 100;
  for (var gi = 0; gi < clipText.groups.length; gi++) {
    var g = clipText.groups[gi];
    var probs = new Array(g.prompts.length), best = 0, bestI = 0;
    for (var pi = 0; pi < g.prompts.length; pi++) {
      var e = g.prompts[pi].emb, dot = 0;
      for (var k = 0; k < e.length; k++) dot += emb[k] * e[k];
      var cos = dot / norm;
      probs[pi] = cos * scale;
    }
    var mx = -1e9;
    for (var q = 0; q < probs.length; q++) if (probs[q] > mx) mx = probs[q];
    var exps = 0;
    for (var q2 = 0; q2 < probs.length; q2++) { probs[q2] = Math.exp(probs[q2] - mx); exps += probs[q2]; }
    var arr = [];
    for (var q3 = 0; q3 < probs.length; q3++) { probs[q3] /= exps; arr.push({ id: g.prompts[q3].id, p: probs[q3] }); }
    arr.sort(function (a, b) { return b.p - a.p; });
    groups[g.id] = arr.map(function (x) { return [x.id, Math.round(x.p * 1000) / 1000]; });
    top[g.id] = { id: arr[0].id, p: Math.round(arr[0].p * 1000) / 1000 };
  }
  var t1 = performance.now();
  return { groups: groups, top: top, ms: Math.round(t1 - t0) };
}

self.onmessage = async function (ev) {
  var d = ev.data;
  if (!d || !d.__psai) return;
  var t0 = performance.now();
  try {
    var w = d.w, h = d.h;
    var rgba = new Uint8ClampedArray(d.buf);
    var bmp = await createImageBitmap(new ImageData(rgba, w, h));
    if (d.kind === 'seg') {
      try {
        await loadSeg();
        var r = await runSeg(bmp);
        try { if (bmp && bmp.close) bmp.close(); } catch (eC1) {}
        self.postMessage({
          __psai_r: 1, id: d.id, ok: true, kind: 'seg',
          label: r.label, sky: r.sky, subject: r.subject, counts: r.counts, ms: r.ms
        }, [r.label.buffer, r.sky.buffer, r.subject.buffer]);
      } catch (eSeg) {
        self.postMessage({ __psai_r: 1, id: d.id, ok: false, error: 'seg: ' + String((eSeg && (eSeg.stack || eSeg.message)) || eSeg).slice(0, 300) });
      }
      return;
    }
    if (d.kind === 'depth') {
      /* v18: 깊이 전용 잡 — 이 워커는 depth 모델만 올린다(잡이 끝나면 메인 스레드가 워커를 종료해 WASM 힙 회수) */
      try {
        await loadDepth();
        var dep = await runDepth(bmp, w, h);
        try { if (bmp && bmp.close) bmp.close(); } catch (eC2) {}
        self.postMessage({
          __psai_r: 1, id: d.id, ok: true, kind: 'depth',
          depth: { map: dep.map, w: dep.w, h: dep.h, metrics: dep.metrics },
          ms: { depth: dep.ms, load: depthLoadMs }
        }, [dep.map.buffer]);
      } catch (eDep) {
        self.postMessage({ __psai_r: 1, id: d.id, ok: false, error: 'depth: ' + String((eDep && (eDep.stack || eDep.message)) || eDep).slice(0, 300) });
      }
      return;
    }
    if (d.kind === 'clip') {
      /* v18: CLIP 시맨틱 전용 잡 — 이 워커는 CLIP vision 모델만 올린다 */
      try {
        await loadClip();
        var clp = await runClip(bmp, w, h);
        try { if (bmp && bmp.close) bmp.close(); } catch (eC3) {}
        self.postMessage({
          __psai_r: 1, id: d.id, ok: true, kind: 'clip',
          clip: { groups: clp.groups, top: clp.top, ms: clp.ms },
          ms: { clip: clp.ms, load: clipLoadMs }
        });
      } catch (eClp) {
        self.postMessage({ __psai_r: 1, id: d.id, ok: false, error: 'clip: ' + String((eClp && (eClp.stack || eClp.message)) || eClp).slice(0, 300) });
      }
      return;
    }
    await load();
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
