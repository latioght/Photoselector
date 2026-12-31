/* Photoselector v18 — Service Worker (오프라인 PWA 지원)
 * 전략: 같은 출처 GET 요청은 네트워크 우선(network-first) → 실패 시 캐시 폴백.
 * 온라인일 때는 항상 최신 파일을 받고, 오프라인일 때만 캐시를 사용합니다.
 * 앱 파일을 바꿀 때는 CACHE 버전을 올려 주세요(install 때 이전 캐시 정리). */
var CACHE = 'photo-selector-v18';
var PRECACHE = [
  './',
  './index.html',
  './styles.css',
  './ui-v18.css',
  './exif.js',
  './zip.js',
  './zip-write.js',
  './idb.js',
  './safe.js',
  './i18n.js',
  './scoreScale.js',
  './engine.js',
  './engine-worker.js',
  './exif-frame.js',
  './studio.js',
  './insta-seed.js',
  './instagram.js',
  './insta-analysis.js',
  './gear.js',
  './loupe.js',
  './ai-face.js',
  './ai-vision.js',
  './ai-worker.js',
  './compare-metrics.js',
  './critique.js',
  './gear-stats.js',
  './export-batch.js',
  './lut-pack.js',
  './dup-cleaner.js',
  './clipping.js',
  './lr-editor.js',
  './pro-develop.js',
  './color-match.js',
  './auto-level.js',
  './carousel-split.js',
  './portfolio-book.js',
  './studio-pack.js',
  './insights-backup.js',
  './cr2-viewer.js',
  './app.js',
  './report.js',
  './firebase-cloud.js',
  './manifest.json',
  './assets/ort/ort.min.js',
  './assets/ort/ort-wasm-simd-threaded.mjs',
  './assets/ort/ort-wasm-simd-threaded.wasm',
  './assets/models/yunet_2023mar.onnx',
  './assets/models/nanodet_plus_1.5x_416.onnx',
  './assets/models/mobilenetv3_large_100.onnx',
  './assets/models/pp_mobileseg_base_ade20k_128.onnx',
  './assets/models/u2netp.onnx',
  './assets/models/depth_anything_v2_small_quant.onnx',
  './assets/models/clip_vit_b32_vision_quant.onnx',
  './assets/models/clip_text_embeddings.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
  './fonts/inter-400.ttf',
  './fonts/inter-500.ttf',
  './fonts/inter-600.ttf',
  './fonts/inter-700.ttf',
  './fonts/inter-800.ttf',
  './logos/canon.svg',
  './logos/sony.svg',
  './logos/nikon.svg',
  './logos/fujifilm.svg',
  './logos/leica.svg',
  './logos/panasonic.svg',
  './logos/olympus.svg',
  './logos/pentax.svg',
  './logos/ricoh.svg',
  './logos/apple.svg',
  './logos/samsung.svg',
  './logos/xiaomi.svg',
  './logos/hasselblad.svg',
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return cache.addAll(PRECACHE.map(function (u) { return new Request(u, { cache: 'reload' }); }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k !== CACHE) return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf('/__picked/') === 0) return; // Android 폴더 선택 가상 경로는 캐시하지 않음

  event.respondWith(
    fetch(req).then(function (res) {
      if (res && res.ok) {
        var copy = res.clone();
        caches.open(CACHE).then(function (cache) { cache.put(req, copy); });
      }
      return res;
    }).catch(function () {
      return caches.match(req).then(function (hit) {
        if (hit) return hit;
        if (req.mode === 'navigate') return caches.match('./index.html');
        return new Response('offline', { status: 503, statusText: 'Offline' });
      });
    })
  );
});
