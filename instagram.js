/* PhotoInsta v5 — 인스타(@latioght) 탭 '내가 가져온 사진' 섹션 (v6: 내장 723장 분석은 insta-analysis.js): 게시물 + 보관 스토리(사진만) 평가 모음.
 * Honest limits: a web mini-app cannot reach Instagram in real time (no login /
 * API / Meta story access). Data comes from (1) the official Instagram export
 * .zip (posts / archived_posts / stories photo files + content JSON dates) or
 * (2) manual photo add with kind + date. New items are refreshed only when the
 * user asks (수동 새로고침 prompt link). Everything persists in IndexedDB
 * ('insta' + 'instaThumbs' stores of photo_selector_v5). */
(function (root) {
  'use strict';
  var E = root.PhotoEngine, X = root.PhotoExif, Z = root.ZipReader, IDB = root.PhotoStore;

  var IMG_RE = /\.(jpe?g|png|webp|heic|heif)$/i;
  var VIDEO_RE = /\.(mp4|mov|m4v|webm|3gp|avi)$/i;
  var KINDS = { post: '게시물', archived: '보관 스토리' };
  var KIND_ORDER = ['post', 'archived'];

  var st = {
    items: new Map(),      // id -> record
    thumbs: new Map(),     // id -> object URL
    order: [],             // ids
    filter: 'all',
    sort: 'date_desc',
    gran: 'month',
    addKind: 'post',
    busy: false,
    toast: null,
    inited: false,
    dom: {},
    analysisCanvas: null
  };

  function $(id) { return document.getElementById(id); }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function hashStr(s) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function toast(msg) { if (st.toast) st.toast(msg); }
  function nextFrame() { return new Promise(function (res) { requestAnimationFrame(function () { res(); }); }); }

  function dateStrOf(ms) {
    var d = new Date(ms);
    if (isNaN(d.getTime())) return todayStr();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  /* ------------------------------------------------------------------ */
  /* analysis (same v5 engine)                                           */
  /* ------------------------------------------------------------------ */

  function canvasBlob(c, q) {
    return new Promise(function (res) {
      try {
        if (typeof c.toBlob === 'function') c.toBlob(function (b) { res(b || null); }, 'image/jpeg', q);
        else res(null);
      } catch (e) { res(null); }
    });
  }

  async function decodeToCanvas(file, exif, headBuf) {
    var dims = null;
    if (X && X.imageDims && headBuf) { try { dims = X.imageDims(headBuf); } catch (e) { dims = null; } }
    if (!dims && exif && exif.pixelX && exif.pixelY) dims = { w: exif.pixelX, h: exif.pixelY };
    var ow = dims ? dims.w : 0, oh = dims ? dims.h : 0;
    if (exif && exif.orientation >= 5 && exif.orientation <= 8) { var t = ow; ow = oh; oh = t; }
    var src = null, isBmp = false;
    if (typeof createImageBitmap === 'function') {
      if (ow && oh) {
        var sc = Math.min(1, 960 / Math.max(ow, oh));
        var tw = Math.max(1, Math.round(ow * sc)), th = Math.max(1, Math.round(oh * sc));
        try {
          src = await createImageBitmap(file, { imageOrientation: 'from-image', resizeWidth: tw, resizeHeight: th, resizeQuality: 'medium' });
          isBmp = true;
        } catch (e1) { src = null; }
      }
      if (!src) {
        try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); isBmp = true; } catch (e2) { src = null; }
        if (src) { ow = src.width; oh = src.height; }
      }
    }
    if (!src) {
      var url = URL.createObjectURL(file);
      try {
        var img = new Image();
        await new Promise(function (res, rej) {
          img.onload = function () { res(); };
          img.onerror = function () { rej(new Error('decode failed')); };
          img.src = url;
        });
        ow = img.naturalWidth || img.width; oh = img.naturalHeight || img.height;
        src = img;
      } finally { URL.revokeObjectURL(url); }
    }
    if (!ow || !oh) throw new Error('empty image');
    var vsc = Math.min(1, 960 / Math.max(ow, oh));
    var vw = Math.max(1, Math.round(ow * vsc)), vh = Math.max(1, Math.round(oh * vsc));
    var c = document.createElement('canvas'); c.width = vw; c.height = vh;
    var ctx = c.getContext('2d'); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, vw, vh);
    if (isBmp && src && typeof src.close === 'function') { try { src.close(); } catch (e3) {} }
    return { canvas: c, w: ow, h: oh };
  }

  async function evaluateFile(file) {
    var headBuf = null, exif = null;
    if (file && typeof file.slice === 'function') {
      try { headBuf = await file.slice(0, Math.min(file.size || 262144, 262144)).arrayBuffer(); } catch (e) { headBuf = null; }
    }
    if (X && X.parse && headBuf) { try { exif = X.parse(headBuf); } catch (e2) { exif = null; } }
    if (!exif) exif = X && X.empty ? X.empty() : { found: false };
    var d = await decodeToCanvas(file, exif, headBuf);
    var vw = d.canvas.width, vh = d.canvas.height;
    // analysis 480px
    if (!st.analysisCanvas) st.analysisCanvas = document.createElement('canvas');
    var ac = st.analysisCanvas;
    var asc = Math.min(1, 480 / Math.max(vw, vh));
    var aw = Math.max(1, Math.round(vw * asc)), ah = Math.max(1, Math.round(vh * asc));
    ac.width = aw; ac.height = ah;
    var actx = ac.getContext('2d', { willReadFrequently: true });
    actx.imageSmoothingEnabled = true; actx.imageSmoothingQuality = 'high';
    actx.drawImage(d.canvas, 0, 0, aw, ah);
    var imgData = actx.getImageData(0, 0, aw, ah);
    var raw = E.analyzePixels(imgData.data, aw, ah);
    if (!raw) throw new Error('analysis failed');
    try { raw.comp30 = E.analyzeComp30 ? E.analyzeComp30(imgData.data, aw, ah, raw) : null; } catch (eC) { raw.comp30 = null; }
    try { raw.style = E.analyzeStyle ? E.analyzeStyle(raw) : null; } catch (eS) { raw.style = null; }
    if (E.applyStyleSubtags) E.applyStyleSubtags(raw);
    if (E.attachExif) E.attachExif(raw, exif); else raw.exif = (exif && exif.found) ? exif : null;
    ac.width = 1; ac.height = 1;
    var genre = raw.sceneAuto ? raw.sceneAuto.genre : 'street';
    var sc = E.scoreRaw(raw, { genre: genre });
    var diag = E.diagnose(raw, sc);
    var recipe = E.buildRecipe ? E.buildRecipe(raw, sc) : [];
    // 320px thumb
    var tsc = Math.min(1, 320 / Math.max(vw, vh));
    var tc = document.createElement('canvas'); tc.width = Math.max(1, Math.round(vw * tsc)); tc.height = Math.max(1, Math.round(vh * tsc));
    var tctx = tc.getContext('2d'); tctx.imageSmoothingEnabled = true; tctx.imageSmoothingQuality = 'high';
    tctx.drawImage(d.canvas, 0, 0, tc.width, tc.height);
    var thumb = await canvasBlob(tc, 0.72);
    tc.width = 0; tc.height = 0; d.canvas.width = 0; d.canvas.height = 0;
    return { raw: raw, scores: sc, diag: diag, recipe: recipe, thumb: thumb, w: d.w, h: d.h, exif: (exif && exif.found) ? exif : null, genre: genre };
  }

  function makeRecord(id, file, kind, date, ev) {
    return {
      id: id, kind: kind, date: date, name: file.name || 'instagram.jpg',
      size: file.size || 0, w: ev.w, h: ev.h,
      total: ev.scores.total, grade: ev.scores.grade,
      scoreParts: { sharp: ev.scores.sharp, exposure: ev.scores.exposure, composition: ev.scores.composition, color: ev.scores.color, wb: ev.scores.wb, mood: ev.scores.mood },
      genre: ev.genre, exif: ev.exif || null,
      warnings: (ev.diag.warnings || []).map(function (w) { return w.text; }).slice(0, 4),
      recipe: (ev.recipe || []).map(function (r) { return r.title + ': ' + r.action; }).slice(0, 2),
      style: (ev.raw && ev.raw.style) ? ev.raw.style.tags || [] : [],
      subtags: (ev.raw && ev.raw.subtags) || [],
      cropText: (ev.raw && ev.raw.comp30 && ev.raw.comp30.crop) ? ev.raw.comp30.crop.text : '',
      savedAt: Date.now()
    };
  }

  async function addEvaluated(rec, thumbBlob) {
    st.items.set(rec.id, rec);
    if (!st.order.includes(rec.id)) st.order.push(rec.id);
    if (thumbBlob) {
      try {
        var u = URL.createObjectURL(thumbBlob);
        var old = st.thumbs.get(rec.id);
        if (old) { try { URL.revokeObjectURL(old); } catch (e) { } }
        st.thumbs.set(rec.id, u);
      } catch (e2) { }
    }
    if (IDB && IDB.putInsta) { try { await IDB.putInsta(rec, thumbBlob || null); } catch (e3) { } }
  }

  async function processBatch(jobs, label) {
    if (st.busy) { toast('지금 처리 중이에요. 끝나면 다시 시도해 주세요'); return; }
    if (!jobs.length) { toast('가져올 사진이 없어요'); return; }
    st.busy = true;
    var prog = st.dom.instaProgress;
    if (prog) { prog.hidden = false; prog.textContent = label + ' 0 / ' + jobs.length + '…'; }
    var done = 0, failed = 0, dup = 0;
    var started = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    var lastYield = started;
    for (var i = 0; i < jobs.length; i++) {
      var job = jobs[i];
      if (st.items.has(job.id)) { dup++; done++; continue; }
      try {
        var ev = await evaluateFile(job.file);
        var rec = makeRecord(job.id, job.file, job.kind, job.date, ev);
        await addEvaluated(rec, ev.thumb);
      } catch (err) {
        failed++;
        if (root.console) console.warn('insta eval failed:', job.file && job.file.name, err);
      }
      done++;
      if (prog) {
        var now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        prog.textContent = label + ' ' + done + ' / ' + jobs.length + '…';
        if (now - lastYield >= 16) { await nextFrame(); lastYield = now; }
      } else {
        await nextFrame();
      }
    }
    st.busy = false;
    if (prog) {
      prog.textContent = label + ' 완료 · ' + (done - failed) + '장 평가' + (dup ? ' · 이미 있던 ' + dup + '장 건너뜀' : '') + (failed ? ' · ' + failed + '장 읽지 못함' : '');
    }
    renderAll();
    toast('인스타 사진 ' + (done - failed) + '장 평가 완료');
  }

  /* ------------------------------------------------------------------ */
  /* Instagram export .zip import                                        */
  /* ------------------------------------------------------------------ */

  function collectJsonDates(obj, map) {
    if (!obj || typeof obj !== 'object') return;
    if (Array.isArray(obj)) { for (var i = 0; i < obj.length; i++) collectJsonDates(obj[i], map); return; }
    if (typeof obj.uri === 'string' && typeof obj.creation_timestamp === 'number') {
      var ts = obj.creation_timestamp;
      if (ts < 1e12) ts *= 1000;
      map[obj.uri.replace(/^\/+/, '')] = ts;
    }
    for (var k in obj) {
      if (Object.prototype.hasOwnProperty.call(obj, k) && k !== 'uri') collectJsonDates(obj[k], map);
    }
  }

  function kindOfPath(name) {
    var low = name.toLowerCase();
    if (/archived[_\/-]?stories|(^|\/)stories?\//.test(low)) return 'archived';
    if (/archived[_\/-]?posts|(^|\/)posts?\//.test(low)) return 'post';
    if (/(^|\/)archived_stories/.test(low)) return 'archived';
    return null;
  }

  function dateFromPath(name) {
    var m = /(?:^|\/)(20\d{2})(\d{2})(?:\/|$)/.exec(name);
    if (m) {
      var mo = Math.min(12, Math.max(1, parseInt(m[2], 10)));
      return m[1] + '-' + pad2(mo) + '-01';
    }
    return null;
  }

  async function importZipFiles(fileList) {
    if (st.busy) { toast('지금 처리 중이에요. 끝나면 다시 시도해 주세요'); return; }
    if (!Z || !Z.listEntries) { toast('ZIP 읽기 기능을 불러오지 못했어요'); return; }
    var zips = Array.prototype.slice.call(fileList || []).filter(function (f) {
      return f && (/\.zip$/i.test(f.name || '') || /zip/i.test(f.type || ''));
    });
    if (!zips.length) { toast('ZIP 파일이 없어요'); return; }
    st.busy = true;
    var prog = st.dom.instaProgress;
    if (prog) { prog.hidden = false; prog.textContent = '인스타 내보내기 ZIP 분석 준비 중…'; }
    var jobs = [], videos = 0, others = 0, unreadable = 0, jsonCount = 0;
    for (var zi = 0; zi < zips.length; zi++) {
      var zf = zips[zi];
      var entries = [];
      try { entries = await Z.listEntries(zf); } catch (e) { unreadable++; continue; }
      var metaMap = {};
      // 1) JSON metadata first (content/*.json → uri → creation_timestamp)
      for (var e = 0; e < entries.length; e++) {
        var en = entries[e];
        if (en.isDir || en.encrypted) continue;
        if (!/\.json$/i.test(en.name)) continue;
        try {
          var buf = await Z.readEntry(zf, en);
          var txt = new TextDecoder('utf-8').decode(buf);
          var js = JSON.parse(txt);
          collectJsonDates(js, metaMap);
          jsonCount++;
        } catch (eJ) { /* ignore broken json */ }
      }
      // 2) images under posts / archived_posts / stories
      for (var j = 0; j < entries.length; j++) {
        var ent = entries[j];
        if (ent.isDir || ent.encrypted) continue;
        if (Z.baseName(ent.name).indexOf('._') === 0) continue;
        if (ent.name.indexOf('__MACOSX/') === 0) continue;
        if (VIDEO_RE.test(ent.name)) { videos++; continue; }
        if (!IMG_RE.test(ent.name)) continue;
        var kind = kindOfPath(ent.name);
        if (!kind) { others++; continue; }
        var uri = ent.name.replace(/^\/+/, '');
        var ts = metaMap[uri];
        if (!ts) {
          // try matching by basename (some exports nest media under extra folders)
          var base = Z.baseName(uri);
          for (var mk in metaMap) { if (mk === uri || Z.baseName(mk) === base) { ts = metaMap[mk]; break; } }
        }
        var date = ts ? dateStrOf(ts) : (dateFromPath(ent.name) || (ent.mtime ? dateStrOf(ent.mtime) : todayStr()));
        jobs.push({ zipFile: zf, entry: ent, kind: kind, date: date, uri: uri });
      }
    }
    // dedupe & extract sequentially, then evaluate
    var files = [];
    for (var q = 0; q < jobs.length; q++) {
      var job = jobs[q];
      try {
        var ex = await Z.extractImage(job.zipFile, job.entry);
        var id = 'ig' + hashStr(job.uri + '|' + (ex.size || 0));
        files.push({ id: id, file: ex.file, kind: job.kind, date: job.date });
      } catch (eE) { unreadable++; }
      if ((q & 7) === 0) await nextFrame();
    }
    st.busy = false;
    // report
    var info = st.dom.instaImportInfo, line = st.dom.instaImportInfoLine;
    if (info && line) {
      line.innerHTML = '<b>ZIP 가져오기</b> — 사진 ' + files.length + '장 (게시물 ' + files.filter(function (f) { return f.kind === 'post'; }).length + ' · 보관 스토리 ' + files.filter(function (f) { return f.kind === 'archived'; }).length + ')' +
        ' · 메타데이터 JSON ' + jsonCount + '개' +
        (videos ? ' · 동영상 ' + videos + '개 제외' : '') +
        (others ? ' · 관계없는 이미지 ' + others + '장 제외' : '') +
        (unreadable ? ' · 읽지 못함 ' + unreadable + '개' : '');
      info.hidden = false;
    }
    await processBatch(files, '인스타 사진 평가');
  }

  /* ------------------------------------------------------------------ */
  /* manual add                                                          */
  /* ------------------------------------------------------------------ */

  async function addManualFiles(fileList, kind, date) {
    var arr = Array.prototype.slice.call(fileList || []).filter(function (f) {
      return f && (IMG_RE.test(f.name || '') || (f.type && f.type.indexOf('image/') === 0));
    });
    if (!arr.length) { toast('이미지 파일이 없어요 (동영상은 제외돼요)'); return; }
    var k = KINDS[kind] ? kind : 'post';
    var d = /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : todayStr();
    var jobs = arr.map(function (f) {
      return { id: 'igm' + hashStr((f.name || '') + '|' + (f.size || 0) + '|' + (f.lastModified || 0) + '|' + k + '|' + d), file: f, kind: k, date: d };
    });
    await processBatch(jobs, (KINDS[k] || '사진') + ' 추가');
  }

  /* ------------------------------------------------------------------ */
  /* stats + chart                                                       */
  /* ------------------------------------------------------------------ */

  function monthKey(date) { return String(date || '').slice(0, 7); }
  function yearKey(date) { return String(date || '').slice(0, 4); }
  function daysAgo(n) {
    var d = new Date();
    d.setDate(d.getDate() - n);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function computeStats(items) {
    var n = items.length;
    if (!n) return { n: 0, avg: 0, max: 0, counts: { post: 0, archived: 0 }, delta: null, recentN: 0, prevN: 0, recentAvg: 0, prevAvg: 0 };
    var sum = 0, max = 0, counts = { post: 0, archived: 0 };
    items.forEach(function (it) {
      sum += it.total; if (it.total > max) max = it.total;
      if (counts[it.kind] != null) counts[it.kind]++;
    });
    var cut = daysAgo(92); // ~3개월
    var rSum = 0, rN = 0, pSum = 0, pN = 0;
    items.forEach(function (it) {
      var dt = it.date || '';
      if (dt >= cut) { rSum += it.total; rN++; } else { pSum += it.total; pN++; }
    });
    var delta = (rN > 0 && pN > 0) ? (rSum / rN) - (pSum / pN) : null;
    return {
      n: n, avg: sum / n, max: max, counts: counts, delta: delta,
      recentN: rN, prevN: pN, recentAvg: rN ? rSum / rN : 0, prevAvg: pN ? pSum / pN : 0
    };
  }

  function seriesOf(items, gran) {
    var map = new Map();
    items.forEach(function (it) {
      var k = gran === 'year' ? yearKey(it.date) : monthKey(it.date);
      if (!k) return;
      var e = map.get(k) || { sum: 0, n: 0 };
      e.sum += it.total; e.n++;
      map.set(k, e);
    });
    var keys = Array.from(map.keys()).sort();
    return keys.map(function (k) { return { key: k, avg: map.get(k).sum / map.get(k).n, n: map.get(k).n }; });
  }

  function drawChart() {
    var canvas = st.dom.instaChart;
    if (!canvas) return;
    var items = Array.from(st.items.values());
    var series = seriesOf(items, st.gran);
    var rect = canvas.getBoundingClientRect();
    var cssW = Math.max(260, Math.round(rect.width || 340));
    var cssH = 230;
    var dpr = Math.min(2, (root.devicePixelRatio || 1));
    canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr);
    canvas.style.height = cssH + 'px';
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    var padL = 30, padR = 12, padT = 14, padB = 34;
    var pw = cssW - padL - padR, ph = cssH - padT - padB;
    function yOf(v) { return padT + (1 - Math.max(0, Math.min(100, v)) / 100) * ph; }
    // background
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    ctx.fillRect(padL, padT, pw, ph);
    // grid 0/25/50/75/100
    ctx.font = '10px Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    [0, 25, 50, 75, 100].forEach(function (v) {
      var y = Math.round(yOf(v)) + 0.5;
      ctx.strokeStyle = v === 0 || v === 100 ? 'rgba(160,170,190,0.28)' : 'rgba(160,170,190,0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(cssW - padR, y); ctx.stroke();
      ctx.fillStyle = 'rgba(180,188,204,0.75)';
      ctx.fillText(String(v), padL - 4, y);
    });
    // benchmark lines: 50 (잘 찍는다) / 80 (하이 아마추어) / 100 (전문가)
    var guides = [
      { v: 50, label: '잘 찍는다 50', col: 'rgba(251,146,60,0.85)' },
      { v: 80, label: '하이 아마추어 80', col: 'rgba(52,211,153,0.9)' },
      { v: 100, label: '전문가 100', col: 'rgba(247,201,72,0.95)' }
    ];
    guides.forEach(function (g) {
      var y = Math.round(yOf(g.v)) + 0.5;
      ctx.setLineDash(g.v === 100 ? [] : [5, 4]);
      ctx.strokeStyle = g.col; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(cssW - padR, y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
      ctx.fillStyle = g.col;
      ctx.fillText(g.label, padL + 4, y - 2);
    });
    if (!series.length) {
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(190,198,214,0.72)';
      ctx.font = '12px Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
      ctx.fillText('아직 평가한 사진이 없어요 — ZIP을 가져오거나 사진을 추가하면 그래프가 그려져요', padL + pw / 2, padT + ph / 2);
      canvas.dataset.drawn = 'empty';
      return;
    }
    var n = series.length;
    function xOf(i) { return n === 1 ? padL + pw / 2 : padL + (i / (n - 1)) * pw; }
    // line
    ctx.beginPath();
    series.forEach(function (s, i) { var x = xOf(i), y = yOf(s.avg); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
    ctx.strokeStyle = '#4EA1FF'; ctx.lineWidth = 2.2; ctx.lineJoin = 'round'; ctx.stroke();
    // area
    ctx.lineTo(xOf(n - 1), padT + ph); ctx.lineTo(xOf(0), padT + ph); ctx.closePath();
    ctx.fillStyle = 'rgba(125,211,252,0.10)'; ctx.fill();
    // points + labels
    series.forEach(function (s, i) {
      var x = xOf(i), y = yOf(s.avg);
      ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fillStyle = s.avg >= 80 ? '#3ECF8E' : (s.avg >= 50 ? '#4EA1FF' : '#C98F62');
      ctx.fill();
      ctx.strokeStyle = 'rgba(10,12,16,0.9)'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillStyle = 'rgba(235,240,248,0.92)';
      ctx.font = '10px Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
      if (n <= 14 || i % Math.ceil(n / 10) === 0) ctx.fillText(String(Math.round(s.avg)), x, y - 7);
    });
    // x labels
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(180,188,204,0.8)';
    ctx.font = '10px Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
    var step = Math.max(1, Math.ceil(n / (cssW < 360 ? 6 : 9)));
    series.forEach(function (s, i) {
      if (i % step !== 0 && i !== n - 1) return;
      var lab = st.gran === 'year' ? s.key : s.key.slice(2).replace('-', '.');
      ctx.fillText(lab + '(' + s.n + ')', xOf(i), padT + ph + 6);
    });
    canvas.dataset.drawn = '1';
    canvas.dataset.points = String(n);
  }

  /* ------------------------------------------------------------------ */
  /* render                                                              */
  /* ------------------------------------------------------------------ */

  function sortedFiltered() {
    var items = Array.from(st.items.values());
    if (st.filter !== 'all') items = items.filter(function (it) { return it.kind === st.filter; });
    items.sort(function (a, b) {
      if (st.sort === 'date_asc') return (a.date || '').localeCompare(b.date || '') || (a.savedAt || 0) - (b.savedAt || 0);
      if (st.sort === 'total_desc') return (b.total - a.total) || (b.savedAt || 0) - (a.savedAt || 0);
      if (st.sort === 'total_asc') return (a.total - b.total) || (b.savedAt || 0) - (a.savedAt || 0);
      return (b.date || '').localeCompare(a.date || '') || (b.savedAt || 0) - (a.savedAt || 0);
    });
    return items;
  }

  function renderStats() {
    var items = Array.from(st.items.values());
    var s = computeStats(items);
    if (st.dom.instaAvg) st.dom.instaAvg.textContent = s.n ? String(Math.round(s.avg)) : '—';
    if (st.dom.instaGrade) {
      if (s.n) {
        var g = E.gradeOf(Math.round(s.avg));
        var gi = E.gradeInfo(g);
        st.dom.instaGrade.textContent = g + ' · ' + gi.title;
        st.dom.instaGrade.className = 'is-grade grade-' + g;
      } else { st.dom.instaGrade.textContent = ''; st.dom.instaGrade.className = 'is-grade'; }
    }
    if (st.dom.instaMax) st.dom.instaMax.textContent = s.n ? (s.max + '점') : '—';
    if (st.dom.instaDelta) {
      if (s.delta == null) { st.dom.instaDelta.textContent = s.n ? '비교할 이전 기록 없음' : '—'; st.dom.instaDelta.className = 'is-v mono'; }
      else {
        var d = Math.round(s.delta * 10) / 10;
        st.dom.instaDelta.textContent = (d > 0 ? '+' : '') + d.toFixed(1) + '점 (' + Math.round(s.recentAvg) + ' vs ' + Math.round(s.prevAvg) + ')';
        st.dom.instaDelta.className = 'is-v mono ' + (d > 0 ? 'up' : (d < 0 ? 'down' : 'flat'));
      }
    }
    if (st.dom.instaCounts) {
      st.dom.instaCounts.innerHTML =
        '<span class="is-cnt"><b>' + s.n + '</b> 누적</span>' +
        '<span class="is-cnt">게시물 <b>' + s.counts.post + '</b></span>' +
        '<span class="is-cnt">보관 스토리 <b>' + s.counts.archived + '</b></span>';
    }
    if (st.dom.instaMyCount) st.dom.instaMyCount.textContent = String(s.n);
    if (st.dom.instaListCount) st.dom.instaListCount.textContent = String(items.length);
  }

  function renderList() {
    var box = st.dom.instaList;
    if (!box) return;
    var items = sortedFiltered();
    if (st.dom.instaEmpty) st.dom.instaEmpty.hidden = items.length > 0;
    if (!items.length) { box.innerHTML = ''; return; }
    var h = '';
    items.forEach(function (it) {
      var thumb = st.thumbs.get(it.id) || '';
      var gi = E.gradeInfo(it.grade);
      var g = it.total >= 80 ? '' : (it.total >= 50 ? ' mid' : ' low');
      var exTxt = (it.exif && it.exif.found && X.chip) ? X.chip(it.exif) : '';
      var parts = it.scoreParts || {};
      h += '<article class="insta-card" data-id="' + esc(it.id) + '">' +
        '<div class="ic-thumb">' + (thumb ? '<img src="' + thumb + '" alt="" loading="lazy" decoding="async">' : '') +
        '<span class="score-badge grade-' + it.grade + '"><span class="score-num">' + it.total + '</span><span class="grade">' + it.grade + '</span></span>' +
        '<span class="ic-kind ic-kind-' + it.kind + '">' + esc(KINDS[it.kind] || it.kind) + '</span></div>' +
        '<div class="ic-body">' +
        '<p class="ic-name">' + esc(it.name) + '</p>' +
        '<p class="ic-meta mono">' + esc(it.date || '') + ' · ' + esc(it.genre ? ((E.GENRES[it.genre] && E.GENRES[it.genre].name) || it.genre) : '') + (exTxt ? ' · ' + esc(exTxt) : '') + '</p>' +
        '<p class="ic-subs mono">초점 ' + (parts.sharp != null ? parts.sharp : '-') + ' · 노출 ' + (parts.exposure != null ? parts.exposure : '-') + ' · 구도 ' + (parts.composition != null ? parts.composition : '-') + ' · 색감 ' + (parts.color != null ? parts.color : '-') + ' · 감성 ' + (parts.mood != null ? parts.mood : '-') + '</p>' +
        (it.style && it.style.length ? '<p class="ic-tags">' + it.style.map(function (t) { return '<span class="subtag">' + esc(t) + '</span>'; }).join('') + '</p>' : '') +
        (it.warnings && it.warnings.length ? '<p class="ic-warn">' + esc(it.warnings[0]) + '</p>' : '') +
        (it.cropText ? '<p class="ic-crop">' + esc(it.cropText) + '</p>' : '') +
        '</div>' +
        '<button type="button" class="rec-del ic-del" data-idel="' + esc(it.id) + '" aria-label="삭제">삭제</button>' +
        '</article>';
    });
    box.innerHTML = h;
  }

  function renderAll() {
    renderStats();
    renderList();
    drawChart();
  }

  /* ------------------------------------------------------------------ */
  /* events / init                                                       */
  /* ------------------------------------------------------------------ */

  function bind() {
    var d = st.dom;
    if (d.instaGran) {
      d.instaGran.addEventListener('click', function (ev) {
        var b = ev.target.closest ? ev.target.closest('[data-gran]') : null;
        if (!b) return;
        st.gran = b.dataset.gran === 'year' ? 'year' : 'month';
        Array.prototype.forEach.call(d.instaGran.children, function (c) {
          var on = c === b;
          c.classList.toggle('is-on', on); c.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        drawChart();
      });
    }
    if (d.instaFilter) {
      d.instaFilter.addEventListener('click', function (ev) {
        var b = ev.target.closest ? ev.target.closest('[data-kindfilter]') : null;
        if (!b) return;
        st.filter = b.dataset.kindfilter || 'all';
        Array.prototype.forEach.call(d.instaFilter.children, function (c) {
          var on = c === b;
          c.classList.toggle('is-on', on); c.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        renderList();
      });
    }
    if (d.instaSort) d.instaSort.addEventListener('change', function () { st.sort = d.instaSort.value; renderList(); });
    if (d.instaZipBtn) d.instaZipBtn.addEventListener('click', function () { d.instaZipInput.click(); });
    if (d.instaZipInput) d.instaZipInput.addEventListener('change', function () { importZipFiles(d.instaZipInput.files); d.instaZipInput.value = ''; });
    if (d.instaAddBtn) d.instaAddBtn.addEventListener('click', function () {
      d.instaAddForm.hidden = !d.instaAddForm.hidden;
      if (!d.instaAddForm.hidden && d.instaDate && !d.instaDate.value) d.instaDate.value = todayStr();
    });
    if (d.instaKindChips) d.instaKindChips.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-kind]') : null;
      if (!b) return;
      st.addKind = b.dataset.kind === 'archived' ? 'archived' : 'post';
      Array.prototype.forEach.call(d.instaKindChips.children, function (c) {
        var on = c === b;
        c.classList.toggle('is-on', on); c.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    });
    if (d.instaAddPick) d.instaAddPick.addEventListener('click', function () { d.instaFileInput.click(); });
    if (d.instaFileInput) d.instaFileInput.addEventListener('change', function () {
      var date = (d.instaDate && d.instaDate.value) || todayStr();
      addManualFiles(d.instaFileInput.files, st.addKind, date);
      d.instaFileInput.value = '';
    });
    if (d.instaList) d.instaList.addEventListener('click', function (ev) {
      var del = ev.target.closest ? ev.target.closest('[data-idel]') : null;
      if (!del) return;
      var id = del.dataset.idel;
      var card = del.closest ? del.closest('.insta-card') : null;
      if (del.dataset.armed !== '1') {
        del.dataset.armed = '1'; del.textContent = '정말 삭제?';
        setTimeout(function () { if (del) { del.dataset.armed = ''; del.textContent = '삭제'; } }, 2600);
        return;
      }
      st.items.delete(id); st.order = st.order.filter(function (x) { return x !== id; });
      var old = st.thumbs.get(id); if (old) { try { URL.revokeObjectURL(old); } catch (e) { } }
      st.thumbs.delete(id);
      if (IDB && IDB.deleteInsta) { try { IDB.deleteInsta(id); } catch (e2) { } }
      if (card) card.remove();
      renderAll();
      toast('인스타 기록을 삭제했어요');
    });
    root.addEventListener('resize', function () { if (!d.viewInsta || d.viewInsta.hidden) return; drawChart(); });
  }

  function cacheDom() {
    ['viewInsta', 'instaAvg', 'instaGrade', 'instaMax', 'instaDelta', 'instaCounts', 'instaGran', 'instaChart',
      'instaZipBtn', 'instaAddBtn', 'instaAddForm', 'instaKindChips', 'instaDate', 'instaAddPick', 'instaZipInput', 'instaFileInput',
      'instaImportInfo', 'instaImportInfoLine', 'instaProgress', 'instaListCount', 'instaFilter', 'instaSort', 'instaList', 'instaEmpty',
      'instaMyCount'].forEach(function (id) { st.dom[id] = $(id); });
  }

  async function loadPersisted() {
    if (!IDB || !IDB.getAllInsta) return;
    var recs = [], th = [];
    try { recs = await IDB.getAllInsta(); } catch (e) { recs = []; }
    try { th = await IDB.getAllInstaThumbs(); } catch (e2) { th = []; }
    var tmap = new Map();
    th.forEach(function (t) { if (t && t.id && t.blob) tmap.set(t.id, t.blob); });
    recs.forEach(function (r) {
      if (!r || !r.id) return;
      st.items.set(r.id, r);
      if (st.order.indexOf(r.id) === -1) st.order.push(r.id);
      var b = tmap.get(r.id);
      if (b) { try { st.thumbs.set(r.id, URL.createObjectURL(b)); } catch (e3) { } }
    });
    if (recs.length) { renderAll(); }
  }

  var api = {
    init: function (opts) {
      if (st.inited) return;
      st.toast = (opts && opts.toast) || null;
      st.inited = true;
      cacheDom();
      if (st.dom.instaDate) st.dom.instaDate.value = todayStr();
      bind();
      renderAll();
      loadPersisted().then(function () { renderAll(); });
    },
    onShow: function () { renderAll(); },
    renderAll: renderAll,
    drawChart: drawChart,
    computeStats: computeStats,
    seriesOf: seriesOf,
    importZipFiles: importZipFiles,
    addManualFiles: addManualFiles,
    kindOfPath: kindOfPath,
    dateFromPath: dateFromPath,
    collectJsonDates: collectJsonDates,
    getItems: function () { return Array.from(st.items.values()); },
    _state: st
  };
  root.PhotoInsta = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
