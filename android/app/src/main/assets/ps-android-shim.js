/* 포토 셀렉터 v5 — Android WebView 브리지 셰임 (앱 APK 전용)
 * 1) blob:/data: 앵커 다운로드(a.download + a.click())를 네이티브 저장으로 연결
 *    (PNG·CSV·TXT·JSON·OBJ·급별 ZIP 앨범 → Download/PhotoSelector/)
 * 2) <input type="file" webkitdirectory> 클릭을 네이티브 폴더 선택기(ACTION_OPEN_DOCUMENT_TREE)로 연결
 */
(function () {
  'use strict';
  if (window.__psAndroidShimInstalled) return;
  var A = window.AndroidDownload;
  if (!A) return;
  window.__psAndroidShimInstalled = true;

  var CHUNK_BYTES = 262140; // 12의 배수(3과 4의 공배수) → 청크별 base64 패딩/경계 문제 없음
  var blobMap = {};             // blob: URL -> Blob (URL.createObjectURL 훅)

  /* ------------------------------------------------------------------ */
  /* base64 / 저장                                                        */
  /* ------------------------------------------------------------------ */
  function arrayBufferToBase64(buf) {
    var bytes = new Uint8Array(buf);
    var binary = '';
    var STEP = 0x8000;
    for (var i = 0; i < bytes.length; i += STEP) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(bytes.length, i + STEP)));
    }
    return btoa(binary);
  }

  function defaultName(mime) {
    var t = String(mime || '').toLowerCase();
    if (t.indexOf('image/png') === 0) return 'photo-selector.png';
    if (t.indexOf('image/jpeg') === 0) return 'photo-selector.jpg';
    if (t.indexOf('application/zip') === 0 || t.indexOf('x-zip') > -1) return 'album.zip';
    if (t.indexOf('text/csv') === 0) return 'photo-selector.csv';
    if (t.indexOf('application/json') === 0) return 'backup.json';
    if (t.indexOf('text/plain') === 0) return 'photo-selector.txt';
    return 'photo-selector.bin';
  }

  function toast(msg) {
    try { A.toast(String(msg)); } catch (e) {}
  }

  function saveBlob(filename, blob) {
    if (!blob) { toast('저장할 내용이 없어요'); return; }
    var name = filename ? String(filename) : defaultName(blob.type);
    var mime = blob.type || 'application/octet-stream';
    var started = false;
    try {
      started = A.beginDownload(name, mime);
    } catch (e) {
      started = false;
    }
    if (!started) {
      toast('저장 권한이 필요해요. 권한을 허용한 뒤 다시 눌러 주세요.');
      return;
    }
    toast(name + ' 저장 중…');
    var size = blob.size;
    var off = 0;

    function next() {
      if (off >= size) return Promise.resolve(true);
      var end = Math.min(size, off + CHUNK_BYTES);
      return blob.slice(off, end).arrayBuffer().then(function (buf) {
        A.writeChunk(arrayBufferToBase64(buf));
        off = end;
        return next();
      });
    }

    next().then(function () {
      var savedPath = A.finishDownload();
      if (savedPath) toast('저장 완료: ' + savedPath);
      else toast('저장하지 못했어요');
    }).catch(function (err) {
      try { A.cancelDownload(); } catch (e2) {}
      toast('저장 실패: ' + (err && err.message ? err.message : err));
    });
  }

  function handleDownload(filename, url) {
    try {
      var known = blobMap[url];
      if (known) { saveBlob(filename, known); return; }
    } catch (e0) {}
    if (url.indexOf('data:') === 0) {
      try {
        var parts = url.split(',');
        var meta = parts[0] || '';
        var isB64 = /;base64/i.test(meta);
        var mimeM = /^data:([^;,]+)?/i.exec(meta);
        var mime = (mimeM && mimeM[1]) || 'application/octet-stream';
        var body = parts.slice(1).join(',');
        var blob;
        if (isB64) {
          var bin = atob(body);
          var arr = new Uint8Array(bin.length);
          for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
          blob = new Blob([arr], { type: mime });
        } else {
          blob = new Blob([decodeURIComponent(body)], { type: mime });
        }
        saveBlob(filename, blob);
      } catch (e) { toast('저장하지 못했어요'); }
      return;
    }
    fetch(url).then(function (r) { return r.blob(); }).then(function (blob) {
      saveBlob(filename, blob);
    }).catch(function () { toast('저장하지 못했어요'); });
  }

  // DownloadListener 등 네이티브에서 URL을 넘길 때 사용
  window.__psSaveUrl = function (url, mimetype) {
    if (!url) return;
    if (url.indexOf('data:') === 0) {
      handleDownload(defaultName(mimetype), url);
      return;
    }
    fetch(url).then(function (r) { return r.blob(); }).then(function (blob) {
      if (mimetype && !blob.type) blob = blob.slice(0, blob.size, mimetype);
      saveBlob(defaultName(mimetype || blob.type), blob);
    }).catch(function () { toast('저장하지 못했어요'); });
  };

  /* ------------------------------------------------------------------ */
  /* blob: URL 추적 + 앵커 클릭 가로채기                                    */
  /* ------------------------------------------------------------------ */
  try {
    var origCreate = URL.createObjectURL;
    URL.createObjectURL = function (obj) {
      var u = origCreate.call(URL, obj);
      try { if (obj && typeof obj.size === 'number') blobMap[u] = obj; } catch (e) {}
      return u;
    };
    var origRevoke = URL.revokeObjectURL;
    URL.revokeObjectURL = function (u) {
      try { delete blobMap[u]; } catch (e) {}
      return origRevoke.call(URL, u);
    };
  } catch (e) {}

  try {
    var origAnchorClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      try {
        var href = this.getAttribute('href') || '';
        var hasDl = this.hasAttribute('download');
        if (hasDl && (href.indexOf('blob:') === 0 || href.indexOf('data:') === 0)) {
          handleDownload(this.getAttribute('download') || '', href);
          return;
        }
      } catch (e) {}
      return origAnchorClick.apply(this, arguments);
    };
  } catch (e) {}

  try {
    document.addEventListener('click', function (ev) {
      var t = ev.target;
      while (t && t !== document && t.tagName !== 'A') t = t.parentNode;
      if (!t || t.tagName !== 'A' || !t.hasAttribute('download')) return;
      var href = t.getAttribute('href') || '';
      if (href.indexOf('blob:') === 0 || href.indexOf('data:') === 0) {
        ev.preventDefault();
        ev.stopPropagation();
        handleDownload(t.getAttribute('download') || '', href);
      }
    }, true);
  } catch (e) {}

  /* ------------------------------------------------------------------ */
  /* 폴더 선택 (webkitdirectory) → ACTION_OPEN_DOCUMENT_TREE               */
  /* ------------------------------------------------------------------ */
  try {
    var origInputClick = HTMLInputElement.prototype.click;
    HTMLInputElement.prototype.click = function () {
      try {
        if (this.type === 'file' && this.hasAttribute('webkitdirectory') && A.pickFolder) {
          window.__psPendingFolderInput = this;
          A.pickFolder();
          return;
        }
      } catch (e) {}
      return origInputClick.apply(this, arguments);
    };
  } catch (e) {}

  window.__psOnFolderCancel = function () {
    window.__psPendingFolderInput = null;
    toast('폴더 선택을 취소했어요');
  };

  window.__psOnFolderPicked = function (token) {
    var input = window.__psPendingFolderInput;
    if (!input) return;
    var dtRef = null;
    toast('선택한 폴더의 사진을 불러오는 중…');
    var base = location.origin + '/__picked/' + token + '/';
    fetch(base + 'manifest.json', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (files) {
        if (!files || !files.length) { toast('이 폴더에는 사진이 없어요'); return null; }
        var dt = new DataTransfer();
        dtRef = dt;
        var idx = 0;
        var CONC = 4;

        function loadOne(f) {
          var segs = String(f.path).split('/').map(encodeURIComponent).join('/');
          return fetch(base + segs).then(function (resp) {
            if (!resp.ok) throw new Error('read failed: ' + f.path);
            return resp.blob();
          }).then(function (blob) {
            var file;
            try {
              file = new File([blob], f.name, { type: f.mime || blob.type || 'image/jpeg', lastModified: f.mtime || Date.now() });
            } catch (eF) {
              file = new File([blob], f.name, { type: f.mime || blob.type || 'image/jpeg' });
            }
            try { Object.defineProperty(file, 'webkitRelativePath', { value: f.rel, configurable: true }); } catch (eP) {}
            dt.items.add(file);
          });
        }

        function worker() {
          if (idx >= files.length) return Promise.resolve();
          var f = files[idx++];
          return loadOne(f).then(worker).catch(function (errLoad) {
            return worker();
          });
        }

        var workers = [];
        for (var w = 0; w < CONC; w++) workers.push(worker());
        return Promise.all(workers).then(function () { return files.length; });
      })
      .then(function (count) {
        if (!count) return;
        try { input.files = dtRef.files; } catch (eS) {}
        input.dispatchEvent(new Event('change', { bubbles: true }));
        toast(count + '장을 폴더에서 불러왔어요');
      })
      .catch(function () {
        toast('폴더를 읽지 못했어요. 다른 폴더를 선택해 주세요.');
      });
  };
})();
