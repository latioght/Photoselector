/* PhotoAIFace (v13) — 온디바이스 YuNet 얼굴 검출 (ONNX Runtime Web WASM · 완전 오프라인)
 * - 모델: assets/models/yunet_2023mar.onnx (232KB · Apache-2.0 · OpenCV Zoo YuNet)
 * - 런타임: assets/ort/ort.min.js + ort-wasm-simd-threaded.mjs + .wasm (ONNX Runtime Web 1.19.2 · MIT)
 * - 하는 일: 분석용 RGBA 픽셀을 640×640 으로 맞춰 추론 → 얼굴 개수·바운딩 박스·5점 키포인트(눈·코·입) →
 *   ① 독사진 / 2인 / 단체사진 자동 분류  ② 얼굴 위치 기반 구도·여백(가장자리 잘림) 점수
 *   ③ 얼굴 영역 라플라시안 분산으로 인물 초점(얼굴 샤프니스) 점수 실측 → 채점 보정(applyToScores)
 * - WebAssembly/런타임/모델 로드 실패 시 예외를 던지지 않고 { ok:false, fallback:true } 를 돌려준다.
 *   그러면 앱은 기존 엔진 v8 휴리스틱(피부톤·얼굴 신뢰도)을 그대로 쓴다(안전 폴백).
 * - 좌표는 모두 이미지 기준 0~1 정규화 값이라 표시 크기와 무관하게 오버레이를 그릴 수 있다. */
(function (root) {
  'use strict';

  var MODEL_URL = 'assets/models/yunet_2023mar.onnx';
  var ORT_DIR = 'assets/ort/';
  var ORT_SCRIPT = 'assets/ort/ort.min.js';
  var INPUT_SIZE = 640;                 // YuNet 2023mar 고정 입력 크기
  var STRIDES = [8, 16, 32];            // 3개 스트라이드 헤드
  var SCORE_THRESHOLD = 0.6;            // sqrt(cls*obj) 기준 검출 임계값
  var NMS_IOU = 0.3;                    // 중복 박스 제거 IoU
  var MAX_FACES = 20;                   // 한 장에서 남기는 최대 얼굴 수
  var MIN_FACE_SIDE = 0.025;            // v14: 한 변이 프레임의 2.5% 미만인 자잘한 박스는 오검출로 보고 버림

  var state = {
    inited: false,
    loading: null,       // 로드 중 Promise (중복 로드 방지)
    ready: false,
    failed: false,
    reason: '',
    session: null,
    loadMs: 0,
    runs: 0,
    lastMs: 0,
    rotFallback: true,     // v15: 0° 검출이 0명일 때만 90°/270° 회전 재검사(정상 컷은 1회만 실행)
    rotRuns: 0,            // v15: 회전 폴백으로 추가 실행한 횟수(실측용)
    lastRotation: 0        // v15: 마지막 검출에 쓰인 회전 각도(0/90/270)
  };

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function isSupported() {
    return typeof root.WebAssembly !== 'undefined' && typeof root.document !== 'undefined';
  }

  /* ORT 스크립트가 아직 없으면 <script> 로 같은 출처 파일을 불러온다 (CSP 'self' 허용) */
  function loadOrtScript() {
    return new Promise(function (resolve, reject) {
      if (root.ort && root.ort.InferenceSession) { resolve(); return; }
      var s = document.createElement('script');
      s.src = ORT_SCRIPT;
      s.async = true;
      s.onload = function () { (root.ort && root.ort.InferenceSession) ? resolve() : reject(new Error('ort global missing')); };
      s.onerror = function () { reject(new Error('ort script load failed')); };
      (document.head || document.documentElement).appendChild(s);
    });
  }

  /* 세션 준비 (lazy, 1회). 성공 true / 실패 false. 실패해도 앱은 계속 동작한다. */
  function ensureLoaded() {
    if (state.ready) return Promise.resolve(true);
    if (state.failed) return Promise.resolve(false);
    if (state.loading) return state.loading;
    state.loading = (async function () {
      var t0 = (root.performance && root.performance.now) ? root.performance.now() : Date.now();
      try {
        if (!isSupported()) throw new Error('webassembly unavailable');
        await loadOrtScript();
        var ort = root.ort;
        // 1스레드 + 프록시 없음: SharedArrayBuffer(COOP/COEP) 없이 WASM 단일 스레드로 안전하게 실행
        ort.env.wasm.wasmPaths = new URL(ORT_DIR, document.baseURI || root.location.href).href;
        ort.env.wasm.numThreads = 1;
        ort.env.wasm.proxy = false;
        ort.env.logLevel = 'error';
        state.session = await ort.InferenceSession.create(MODEL_URL, { executionProviders: ['wasm'] });
        state.ready = true;
        var t1 = (root.performance && root.performance.now) ? root.performance.now() : Date.now();
        state.loadMs = Math.round(t1 - t0);
        return true;
      } catch (e) {
        state.failed = true;
        state.reason = String((e && e.message) || e);
        state.session = null;
        return false;
      } finally {
        state.loading = null;
      }
    })();
    return state.loading;
  }

  /* ---------- 전처리: RGBA(w×h) → 640×640 BGR float32 평면 (OpenCV YuNet 과 동일) ---------- */
  function makeInputTensor(rgba, w, h) {
    var src = document.createElement('canvas');
    src.width = w; src.height = h;
    src.getContext('2d').putImageData(new root.ImageData(new Uint8ClampedArray(rgba.buffer ? rgba : rgba), w, h), 0, 0);
    var dst = document.createElement('canvas');
    dst.width = INPUT_SIZE; dst.height = INPUT_SIZE;
    var dctx = dst.getContext('2d', { willReadFrequently: true });
    dctx.imageSmoothingEnabled = true; dctx.imageSmoothingQuality = 'high';
    dctx.drawImage(src, 0, 0, INPUT_SIZE, INPUT_SIZE);
    var px = dctx.getImageData(0, 0, INPUT_SIZE, INPUT_SIZE).data;
    src.width = 0; src.height = 0; dst.width = 0; dst.height = 0;
    var N = INPUT_SIZE * INPUT_SIZE;
    var buf = new Float32Array(3 * N);
    for (var i = 0, p = 0; i < N; i++, p += 4) {
      buf[i] = px[p + 2];            // B
      buf[N + i] = px[p + 1];        // G
      buf[2 * N + i] = px[p];        // R
    }
    return new root.ort.Tensor('float32', buf, [1, 3, INPUT_SIZE, INPUT_SIZE]);
  }

  /* ---------- 후처리: 3개 스트라이드 디코드 + NMS → 정규화 얼굴 목록 ---------- */
  function iou(a, b) {
    var x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y);
    var x1 = Math.min(a.x + a.w, b.x + b.w), y1 = Math.min(a.y + a.h, b.y + b.h);
    var iw = Math.max(0, x1 - x0), ih = Math.max(0, y1 - y0);
    var inter = iw * ih;
    var uni = a.w * a.h + b.w * b.h - inter;
    return uni > 0 ? inter / uni : 0;
  }

  function decodeOutputs(out) {
    var cands = [];
    for (var si = 0; si < STRIDES.length; si++) {
      var stride = STRIDES[si];
      var cls = out['cls_' + stride].data, obj = out['obj_' + stride].data;
      var bbox = out['bbox_' + stride].data, kps = out['kps_' + stride].data;
      var fw = INPUT_SIZE / stride, fh = INPUT_SIZE / stride;
      var count = fw * fh;
      for (var n = 0; n < count; n++) {
        var score = Math.sqrt(Math.max(0, cls[n]) * Math.max(0, obj[n]));
        if (score < SCORE_THRESHOLD) continue;
        var gx = n % fw, gy = (n / fw) | 0;
        var cx = (bbox[n * 4] + gx) * stride;
        var cy = (bbox[n * 4 + 1] + gy) * stride;
        var bw = Math.exp(bbox[n * 4 + 2]) * stride;
        var bh = Math.exp(bbox[n * 4 + 3]) * stride;
        var box = { x: cx - bw / 2, y: cy - bh / 2, w: bw, h: bh };
        var pts = [];
        for (var k = 0; k < 5; k++) {
          pts.push([(kps[n * 10 + k * 2] + gx) * stride, (kps[n * 10 + k * 2 + 1] + gy) * stride]);
        }
        // 0~1 정규화 + 화면 밖으로 나간 값은 잘라낸다
        var nb = {
          x: clamp(box.x / INPUT_SIZE, 0, 1), y: clamp(box.y / INPUT_SIZE, 0, 1),
          w: clamp(bw / INPUT_SIZE, 0, 1), h: clamp(bh / INPUT_SIZE, 0, 1),
          score: Math.round(score * 1000) / 1000
        };
        if (nb.x + nb.w > 1) nb.w = 1 - nb.x;
        if (nb.y + nb.h > 1) nb.h = 1 - nb.y;
        if (nb.w <= 0.005 || nb.h <= 0.005) continue;
        // v14: 마스크·안경·패턴 무늬에서 튀는 2% 내외의 자잘한 오검출 박스 제거 (실제 인물 컷은 5% 이상)
        if (nb.w < MIN_FACE_SIDE || nb.h < MIN_FACE_SIDE) continue;
        var nk = pts.map(function (pt) { return [Math.round(clamp(pt[0] / INPUT_SIZE, 0, 1) * 1000) / 1000, Math.round(clamp(pt[1] / INPUT_SIZE, 0, 1) * 1000) / 1000]; });
        cands.push({ x: nb.x, y: nb.y, w: nb.w, h: nb.h, score: nb.score, kps: nk });
      }
    }
    cands.sort(function (a, b) { return b.score - a.score; });
    var keep = [];
    for (var i = 0; i < cands.length && keep.length < MAX_FACES; i++) {
      var ok = true;
      for (var j = 0; j < keep.length; j++) {
        if (iou(cands[i], keep[j]) > NMS_IOU) { ok = false; break; }
      }
      if (ok) keep.push(cands[i]);
    }
    return keep;
  }

  /* ---------- 장면 분류: 얼굴 수 → 독사진 / 2인 / 단체사진 ---------- */
  function classifyScene(count) {
    if (!count) return 'none';
    if (count === 1) return 'solo';
    if (count === 2) return 'duo';
    return 'group';
  }
  function sceneLabel(scene) {
    return scene === 'solo' ? '독사진' : (scene === 'duo' ? '2인' : (scene === 'group' ? '단체사진' : '인물 없음'));
  }

  /* ---------- 구도·여백 점수: 얼굴이 가장자리에 잘렸는지, 머리 여백이 있는지 ---------- */
  function evalSpace(faces) {
    if (!faces || !faces.length) return { score: 100, clipped: 0, headroom: 1, edgeMargin: 1 };
    var totalW = 0, sum = 0, clipped = 0, minEdge = 1, headroomBad = 0;
    for (var i = 0; i < faces.length; i++) {
      var f = faces[i];
      var ml = f.x, mr = 1 - (f.x + f.w), mt = f.y, mb = 1 - (f.y + f.h);
      var edge = Math.min(ml, mr, mt, mb);
      var s;
      var cut = (ml <= 0.004 || mr <= 0.004 || mt <= 0.004 || mb <= 0.004);
      // 눈 키포인트(0,1) 중 하나라도 화면 밖이면 잘린 얼굴로 본다
      if (f.kps && f.kps.length >= 2) {
        if (f.kps[0][0] <= 0.002 || f.kps[1][0] >= 0.998 || f.kps[0][1] <= 0.002 || f.kps[1][1] >= 0.998) cut = true;
      }
      if (cut) { s = 25; clipped++; }
      else if (edge < 0.02) s = 48;
      else if (edge < 0.05) s = 72;
      else s = 96;
      if (!cut && mt < 0.02) { s -= 14; headroomBad++; }     // 머리가 위로 너무 붙음
      // 피사체가 프레임의 중앙/삼분할 중 어디에 있어도 좋지만, 정중앙에서 과하게 벗어나면 살짝 감점
      var cx = f.x + f.w / 2;
      if (cx < 0.06 || cx > 0.94) s -= 10;
      s = clamp(s, 0, 100);
      var weight = f.w * f.h + 0.0001;
      sum += s * weight; totalW += weight;
      if (edge < minEdge) minEdge = edge;
    }
    return {
      score: Math.round(sum / totalW),
      clipped: clipped,
      edgeMargin: Math.round(minEdge * 1000) / 1000,
      headroom: headroomBad ? 0.5 : 1
    };
  }

  /* ---------- 얼굴 영역 샤프니스: 박스 안쪽 라플라시안 분산을 엔진 v8 과 같은 logMap 눈금으로 ---------- */
  function logMap(v, lo, hi) {
    var lv = Math.log10(Math.max(0, v) + 1);
    return clamp((lv - lo) / (hi - lo), 0, 1) * 100;
  }

  function faceSharpness(rgba, w, h, faces) {
    if (!faces || !faces.length || !w || !h || !rgba || rgba.length < w * h * 4) return 0;
    // 1) 회색조 평면 (분석 버퍼 그대로)
    var n = w * h;
    var gray = new Float32Array(n);
    for (var i = 0, p = 0; i < n; i++, p += 4) gray[i] = 0.2126 * rgba[p] + 0.7152 * rgba[p + 1] + 0.0722 * rgba[p + 2];
    // 2) 가장 큰 얼굴(최대 2개)만 — 안쪽 70% 영역에서 4이웃 라플라시안 분산
    var order = faces.map(function (f, idx) { return { f: f, a: f.w * f.h, idx: idx }; })
      .sort(function (a, b) { return b.a - a.a; }).slice(0, 2);
    var sum = 0, sq = 0, cnt = 0;
    for (var oi = 0; oi < order.length; oi++) {
      var f = order[oi].f;
      var x0 = Math.round((f.x + f.w * 0.15) * w), x1 = Math.round((f.x + f.w * 0.85) * w);
      var y0 = Math.round((f.y + f.h * 0.15) * h), y1 = Math.round((f.y + f.h * 0.85) * h);
      x0 = Math.max(1, x0); y0 = Math.max(1, y0); x1 = Math.min(w - 1, x1); y1 = Math.min(h - 1, y1);
      var step = Math.max(1, Math.floor(Math.sqrt((x1 - x0) * (y1 - y0) / 6000)));
      for (var y = y0; y < y1; y += step) {
        for (var x = x0; x < x1; x += step) {
          var c = y * w + x;
          var lap = 4 * gray[c] - gray[c - 1] - gray[c + 1] - gray[c - w] - gray[c + w];
          sum += lap; sq += lap * lap; cnt++;
        }
      }
    }
    if (cnt < 8) return 0;
    var mean = sum / cnt;
    var lapVar = Math.max(0, sq / cnt - mean * mean);
    return Math.round(logMap(lapVar, 0.95, 3.15));
  }

  /* ---------- 공개: 분석 픽셀에서 얼굴을 검출한다 ----------
   * 입력: rgba (분석용 480px 버퍼), w, h
   * 출력: { ok, engine:'YuNet', model, count, faces, scene, sceneLabel, faceSharp, spaceScore, clipped, ms, loadMs }
   *        실패 시 { ok:false, fallback:true, reason } */
  /* 여러 장을 동시에 가져오면 분석 레인이 병렬로 돌기 때문에 ORT WASM 세션에 run 이 동시에 들어올 수 있다.
   * 단일 스레드 WASM 세션은 동시 run 을 지원하지 않으므로(크래시) 큐로 한 번에 하나씩 직렬 실행한다. */
  var runChain = Promise.resolve();
  function analyze(rgba, w, h, opts) {
    var next = runChain.then(function () { return analyzeOnce(rgba, w, h, opts); }, function () { return analyzeOnce(rgba, w, h, opts); });
    runChain = next.then(function () {}, function () {});
    return next;
  }

  /* v15: 회전 폴백 옵션 on/off (기본 on) */
  function setRotationFallback(on) { state.rotFallback = !!on; return state.rotFallback; }

  /* ---------- v15: 회전 폴백 유틸 ---------- */

  /* RGBA 버퍼를 90°(CW) 또는 270°(CW=90° CCW) 회전해 새 버퍼로 돌려준다.
   * 90° CW: 원본 (x,y) → 회전 (x'=h-1-y, y'=x). 회전 후 크기는 (h × w). */
  function rotateRgba(rgba, w, h, dir) {
    var out = new Uint8ClampedArray(rgba.length);
    var x, y, sp, dp;
    if (dir === 90) {
      for (y = 0; y < h; y++) {
        for (x = 0; x < w; x++) {
          sp = (y * w + x) * 4;
          dp = (x * h + (h - 1 - y)) * 4;
          out[dp] = rgba[sp]; out[dp + 1] = rgba[sp + 1]; out[dp + 2] = rgba[sp + 2]; out[dp + 3] = rgba[sp + 3];
        }
      }
      return { data: out, w: h, h: w };
    }
    // 270° CW (90° CCW): 원본 (x,y) → 회전 (x'=y, y'=w-1-x)
    for (y = 0; y < h; y++) {
      for (x = 0; x < w; x++) {
        sp = (y * w + x) * 4;
        dp = ((w - 1 - x) * h + y) * 4;
        out[dp] = rgba[sp]; out[dp + 1] = rgba[sp + 1]; out[dp + 2] = rgba[sp + 2]; out[dp + 3] = rgba[sp + 3];
      }
    }
    return { data: out, w: h, h: w };
  }

  /* 회전된 이미지에서 검출한 정규화 얼굴 박스·키포인트를 원본 좌표로 되돌린다.
   * 90° CW: 회전 (u',v') → 원본 (u = v', v = 1 - u')
   * 270° CW: 회전 (u',v') → 원본 (u = 1 - v', v = u') */
  function facesBackFromRotation(faces, dir) {
    return faces.map(function (f) {
      var x, y, ww, hh;
      if (dir === 90) { x = f.y; y = 1 - (f.x + f.w); ww = f.h; hh = f.w; }
      else { x = 1 - (f.y + f.h); y = f.x; ww = f.h; hh = f.w; }
      var pts = (f.pts || []).map(function (pt) {
        if (dir === 90) return [pt[1], 1 - pt[0]];
        return [1 - pt[1], pt[0]];
      });
      return { x: x, y: y, w: ww, h: hh, score: f.score, pts: pts };
    }).filter(function (f) { return f.w >= MIN_FACE_SIDE && f.h >= MIN_FACE_SIDE; });
  }

  /* 한 번의 YuNet 추론 (RGBA → faces) */
  async function infer(rgba, w, h) {
    var tensor = makeInputTensor(rgba, w, h);
    var out = await state.session.run({ input: tensor });
    state.runs++;
    return decodeOutputs(out);
  }

  async function analyzeOnce(rgba, w, h, opts) {
    if (!rgba || !w || !h) return { ok: false, fallback: true, reason: 'no pixels' };
    var okLoad = await ensureLoaded();
    if (!okLoad) return { ok: false, fallback: true, reason: state.reason || 'wasm unavailable' };
    var t0 = (root.performance && root.performance.now) ? root.performance.now() : Date.now();
    var useRot = (opts && opts.rotFallback != null) ? !!opts.rotFallback : !!state.rotFallback;
    try {
      var faces = await infer(rgba, w, h);
      var rotation = 0;
      // v15: 1차(0°)에서 0명일 때만 90°/270° 회전 재검사 — 정상 컷은 추가 추론 0회(속도 영향 없음)
      if (!faces.length && useRot) {
        var dirs = [90, 270];
        for (var di = 0; di < dirs.length; di++) {
          var rot = rotateRgba(rgba, w, h, dirs[di]);
          var rf = await infer(rot.data, rot.w, rot.h);
          state.rotRuns++;
          if (rf.length) {
            var back = facesBackFromRotation(rf, dirs[di]);
            if (back.length) { faces = back; rotation = dirs[di]; break; }
          }
        }
      }
      state.lastRotation = rotation;
      var ms = Math.round(((root.performance && root.performance.now) ? root.performance.now() : Date.now()) - t0);
      state.lastMs = ms;
      var scene = classifyScene(faces.length);
      var space = evalSpace(faces);
      var faceSharp = faces.length ? faceSharpness(rgba, w, h, faces) : 0;
      return {
        ok: true, engine: 'YuNet', model: 'yunet_2023mar.onnx',
        count: faces.length, faces: faces, scene: scene, sceneLabel: sceneLabel(scene),
        faceSharp: faceSharp, spaceScore: space.score, clipped: space.clipped, edgeMargin: space.edgeMargin,
        ms: ms, loadMs: state.loadMs, rotation: rotation, rotFallback: rotation !== 0
      };
    } catch (e) {
      return { ok: false, fallback: true, reason: String((e && e.message) || e) };
    }
  }

  /* ---------- 채점 보정: 엔진 v8 점수에 YuNet 실측값을 반영한다 ----------
   * - 인물 초점: 얼굴 영역 샤프니스(faceSharp)를 초점 점수에 혼합 (인물 장르 45% · 기타 25%)
   * - 구도: 얼굴 여백 점수(spaceScore, 기본 70 = 중립)를 구도 점수에 반영
   * - 종합: 두 지표의 가중 변화량을 total 에 더한다 (최대 ±8점으로 제한)
   * - 얼굴이 0명이거나 보정 실패면 원본 점수를 그대로 돌려준다. */
  function applyToScores(base, raw, genre) {
    if (!base || !raw) return base;
    var ai = raw.aiFace;
    if (!ai || !ai.ok || !ai.count || !ai.faces || !ai.faces.length) return base;
    var out = {};
    Object.keys(base).forEach(function (k) { out[k] = base[k]; });
    var wSharp = (genre === 'portrait') ? 0.45 : 0.25;
    var oldSharp = Number(base.sharp) || 0;
    var newSharp = Math.round(clamp(oldSharp * (1 - wSharp) + (Number(ai.faceSharp) || 0) * wSharp, 0, 100));
    var oldComp = Number(base.composition) || 0;
    var compDelta = clamp(((Number(ai.spaceScore) || 70) - 70) * 0.35, -18, 8);
    var newComp = Math.round(clamp(oldComp + compDelta, 0, 100));
    var wt = base.weights || {};
    var dTotal = (newSharp - oldSharp) * ((Number(wt.sharp) || 16) / 100) + (newComp - oldComp) * ((Number(wt.composition) || 16) / 100);
    dTotal = clamp(dTotal, -8, 8);
    var total = Math.round(clamp((Number(base.total) || 0) + dTotal, 0, 100));
    out.sharp = newSharp;
    out.composition = newComp;
    out.total = total;
    out.grade = (root.PhotoEngine && root.PhotoEngine.gradeOf) ? root.PhotoEngine.gradeOf(total) : base.grade;
    out.aiApplied = true;
    out.aiFace = {
      count: ai.count, scene: ai.scene, sceneLabel: ai.sceneLabel,
      faceSharp: ai.faceSharp, spaceScore: ai.spaceScore, clipped: ai.clipped,
      deltaSharp: newSharp - oldSharp, deltaComp: newComp - oldComp, deltaTotal: Math.round(dTotal * 10) / 10
    };
    return out;
  }

  function status() {
    return {
      supported: isSupported(), ready: state.ready, failed: state.failed, reason: state.reason,
      loadMs: state.loadMs, runs: state.runs, lastMs: state.lastMs,
      rotFallback: state.rotFallback, rotRuns: state.rotRuns, lastRotation: state.lastRotation,
      model: MODEL_URL, runtime: 'onnxruntime-web 1.19.2 (wasm, 1 thread)'
    };
  }

  root.PSAIFace = {
    MODEL_URL: MODEL_URL,
    SCORE_THRESHOLD: SCORE_THRESHOLD, MIN_FACE_SIDE: MIN_FACE_SIDE,
    ensureLoaded: ensureLoaded,
    analyze: analyze,
    setRotationFallback: setRotationFallback,
    rotateRgba: rotateRgba,
    facesBackFromRotation: facesBackFromRotation,
    applyToScores: applyToScores,
    classifyScene: classifyScene,
    sceneLabel: sceneLabel,
    evalSpace: evalSpace,
    faceSharpness: faceSharpness,
    decodeOutputs: decodeOutputs,
    iou: iou,
    status: status,
    state: state
  };
})(window);
