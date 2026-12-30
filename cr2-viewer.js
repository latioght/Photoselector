/* PhotoCr2Viewer (v15) — ㊱ 캐논 .CR2 RAW 기본 헤더 / 내장 프리뷰 뷰어
 * - Canon EOS 5D Mark IV / 80D 등이 만드는 .CR2 는 TIFF 구조(IFD 체인) 안에
 *   카메라가 만든 JPEG 프리뷰(보통 최대 해상도)와 촬영 EXIF 를 함께 담고 있다.
 * - 여기서는 TIFF 헤더·IFD 를 직접 파싱해 ① 내장 JPEG 프리뷰를 꺼내 보여 주고
 *   ② 카메라·렌즈·ISO·셔터·조리개·촬영시각을 표시한다.
 * - 복잡한 센서 디모자이킹(RAW 픽셀 현상)은 지원하지 않는다 — 빠른 1차 선별용임을 화면에 표시한다.
 * - 외부 라이브러리 없음 · 파일은 기기 밖으로 나가지 않는다. */
(function (root) {
  'use strict';

  var S = root.PSSafe || { escHtml: function (x) { return String(x).replace(/[<>&"]/g, ''); } };
  var esc = S.escHtml;

  var TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };
  var TAG_NAMES = {
    0x010F: 'make', 0x0110: 'model', 0x0131: 'software', 0x0132: 'dateTime', 0x8769: 'exifIfd',
    0x829A: 'exposureTime', 0x829D: 'fNumber', 0x8827: 'iso', 0x9003: 'dateTimeOriginal', 0x9004: 'dateTimeDigitized',
    0x920A: 'focalLength', 0xA434: 'lensModel', 0x0201: 'jpegOffset', 0x0202: 'jpegLength',
    0x0111: 'stripOffset', 0x0117: 'stripLength', 0x0103: 'compression'
  };

  var state = { inited: false, last: null, lastUrl: '', busy: false };

  function $(id) { return document.getElementById(id); }
  function toast(msg) { try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast(msg); } catch (e) {} }

  /* ================================================================== */
  /* TIFF / CR2 파서 (순수 함수 · ArrayBuffer 입력)                        */
  /* ================================================================== */

  function readAscii(u8, off, len) {
    var s = '';
    for (var i = 0; i < len && off + i < u8.length; i++) {
      var c = u8[off + i];
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s.replace(/\0+$/, '').trim();
  }

  /* IFD 1개 읽기 → { entries: {tag: {type,count,value...}}, next } */
  function readIfd(dv, u8, offset, le, limit) {
    if (offset < 8 || offset + 2 > limit) return null;
    var n = dv.getUint16(offset, le);
    if (n > 200) return null;
    var pos = offset + 2;
    if (pos + n * 12 > limit) return null;
    var entries = [];
    for (var i = 0; i < n; i++) {
      var eOff = pos + i * 12;
      var tag = dv.getUint16(eOff, le), type = dv.getUint16(eOff + 2, le);
      var count = dv.getUint32(eOff + 4, le);
      var size = (TYPE_SIZE[type] || 1) * count;
      var valOff = size <= 4 ? eOff + 8 : dv.getUint32(eOff + 8, le);
      entries.push({ tag: tag, type: type, count: count, size: size, valOff: valOff, inline: size <= 4 });
    }
    var nextOff = pos + n * 12 + 4 <= limit ? dv.getUint32(pos + n * 12, le) : 0;
    return { entries: entries, next: nextOff };
  }

  /* 첫 번째 값(숫자) 읽기 */
  function numVal(dv, u8, e, le) {
    var off = e.valOff;
    if (off + Math.min(8, e.size) > u8.length) return null;
    if (e.type === 3) return dv.getUint16(off, le);
    if (e.type === 1) return u8[off];
    if (e.type === 4) return dv.getUint32(off, le);
    if (e.type === 9) return dv.getInt32(off, le);
    if (e.type === 5) { var d = dv.getUint32(off + 4, le); return d ? dv.getUint32(off, le) / d : 0; }
    if (e.type === 10) { var sd = dv.getInt32(off + 4, le); return sd ? dv.getInt32(off, le) / sd : 0; }
    return null;
  }
  function strVal(u8, e, le, dv) {
    if (e.type !== 2) return '';
    return readAscii(u8, e.valOff, Math.min(e.count, 128));
  }

  /* .CR2(또는 TIFF) 바이트 → { ok, byteOrder, make, model, lens, iso, exposureTime, fNumber, focalLength, dateTimeOriginal, preview:{offset,length,bytes} } */
  function parseCr2(buffer) {
    var u8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    var out = { ok: false, error: '', byteOrder: '', make: '', model: '', software: '', lens: '', iso: null, exposureTime: null, fNumber: null, focalLength: null, dateTimeOriginal: '', preview: null, ifdCount: 0, isCr2: false };
    if (!u8 || u8.length < 16) { out.error = '파일이 너무 작습니다'; return out; }
    var le;
    if (u8[0] === 0x49 && u8[1] === 0x49) le = true;          // 'II' 리틀엔디언
    else if (u8[0] === 0x4D && u8[1] === 0x4D) le = false;    // 'MM' 빅엔디언
    else { out.error = 'TIFF 헤더가 아닙니다 (II/MM 아님)'; return out; }
    out.byteOrder = le ? 'II (little-endian)' : 'MM (big-endian)';
    var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    var magic = dv.getUint16(2, le);
    if (magic !== 42) { out.error = 'TIFF 매직(42) 불일치: ' + magic; return out; }
    if (u8.length >= 12 && u8[8] === 0x43 && u8[9] === 0x52 && u8[10] === 0x02) out.isCr2 = true;
    var ifd0 = dv.getUint32(4, le);
    var limit = u8.length;
    var visited = {};
    var queue = [ifd0, 16 !== ifd0 ? 16 : 0];
    // CR2 헤더 12..15 = RAW IFD 오프셋 — 프리뷰 IFD 는 보통 IFD0 의 next 체인에 있다
    if (out.isCr2 && u8.length >= 16) { var rawIfd = dv.getUint32(12, le); if (rawIfd) queue.push(rawIfd); }
    var exifIfdOff = 0;
    var previews = [];
    var guard = 0;
    var seen = {};
    while (queue.length && guard++ < 24) {
      var off = queue.shift();
      if (!off || off < 8 || off >= limit || seen[off]) continue;
      seen[off] = true;
      var ifd = readIfd(dv, u8, off, le, limit);
      if (!ifd) continue;
      out.ifdCount++;
      var map = {};
      ifd.entries.forEach(function (e) { map[e.tag] = e; });
      // IFD0 기본 정보
      if (map[0x010F]) out.make = strVal(u8, map[0x010F], le, dv) || out.make;
      if (map[0x0110]) out.model = strVal(u8, map[0x0110], le, dv) || out.model;
      if (map[0x0131]) out.software = strVal(u8, map[0x0131], le, dv) || out.software;
      if (map[0x0132] && !out.dateTimeOriginal) out.dateTimeOriginal = strVal(u8, map[0x0132], le, dv);
      if (map[0x8769] && !exifIfdOff) { exifIfdOff = numVal(dv, u8, map[0x8769], le); if (exifIfdOff) queue.push(exifIfdOff); }
      // Exif 촬영 정보
      if (map[0x829A]) { var et = numVal(dv, u8, map[0x829A], le); if (et != null) out.exposureTime = et; }
      if (map[0x829D]) { var fn = numVal(dv, u8, map[0x829D], le); if (fn != null) out.fNumber = fn; }
      if (map[0x8827]) { var iso = numVal(dv, u8, map[0x8827], le); if (iso != null) out.iso = iso; }
      if (map[0x9003]) out.dateTimeOriginal = strVal(u8, map[0x9003], le, dv) || out.dateTimeOriginal;
      if (map[0x920A]) { var fl = numVal(dv, u8, map[0x920A], le); if (fl != null) out.focalLength = fl; }
      if (map[0xA434]) out.lens = strVal(u8, map[0xA434], le, dv) || out.lens;
      // 내장 JPEG 프리뷰: JPEGInterchangeFormat(0x0201) + Length(0x0202)
      if (map[0x0201] && map[0x0202]) {
        var po = numVal(dv, u8, map[0x0201], le), pl = numVal(dv, u8, map[0x0202], le);
        if (po > 0 && pl > 0 && po + pl <= limit && u8[po] === 0xFF && u8[po + 1] === 0xD8) previews.push({ offset: po, length: pl });
      }
      // 스트립 방식 JPEG(compression=6)
      if (map[0x0111] && map[0x0117]) {
        var comp = map[0x0103] ? numVal(dv, u8, map[0x0103], le) : 6;
        var so = numVal(dv, u8, map[0x0111], le), sl = numVal(dv, u8, map[0x0117], le);
        if (comp === 6 && so > 0 && sl > 0 && so + sl <= limit && u8[so] === 0xFF && u8[so + 1] === 0xD8) previews.push({ offset: so, length: sl });
      }
      if (ifd.next) queue.push(ifd.next);
    }
    if (!previews.length) { out.error = '내장 JPEG 프리뷰를 찾지 못했습니다'; }
    else {
      previews.sort(function (a, b) { return b.length - a.length; });
      out.preview = { offset: previews[0].offset, length: previews[0].length, bytes: u8.subarray(previews[0].offset, previews[0].offset + previews[0].length) };
    }
    out.ok = !!(out.preview || out.model);
    return out;
  }

  /* ================================================================== */
  /* 표시                                                                */
  /* ================================================================== */

  function fmtShutter(t) {
    if (!t) return '—';
    if (t >= 1) return (Math.round(t * 10) / 10) + 's';
    return '1/' + Math.round(1 / t) + 's';
  }

  function renderResult(res, fileName, fileSize) {
    var img = $('cr2Img');
    var info = $('cr2Info');
    var ex = $('cr2Exif');
    if (state.lastUrl) { try { URL.revokeObjectURL(state.lastUrl); } catch (e) {} state.lastUrl = ''; }
    if (!res) return;
    var rows = [
      ['파일', fileName + ' (' + Math.round(fileSize / 1024) + 'KB)'],
      ['컨테이너', res.isCr2 ? '.CR2 (Canon RAW · TIFF/IFD 구조)' : 'TIFF'],
      ['바이트 순서', res.byteOrder],
      ['IFD 수', String(res.ifdCount)],
      ['카메라', (res.make ? res.make + ' ' : '') + (res.model || '—')],
      ['렌즈', res.lens || '—'],
      ['초점거리', res.focalLength ? (Math.round(res.focalLength) + 'mm') : '—'],
      ['조리개', res.fNumber ? ('f/' + res.fNumber) : '—'],
      ['셔터', fmtShutter(res.exposureTime)],
      ['ISO', res.iso != null ? String(res.iso) : '—'],
      ['촬영시각', res.dateTimeOriginal || '—'],
      ['내장 프리뷰', res.preview ? ('JPEG ' + res.preview.length.toLocaleString ? res.preview.length : res.preview.length + 'B') : '없음']
    ];
    if (res.preview) {
      rows[rows.length - 1][1] = 'JPEG ' + Math.round(res.preview.length / 1024) + 'KB (@' + res.preview.offset + ')';
      var blob = new Blob([res.preview.bytes], { type: 'image/jpeg' });
      state.lastUrl = URL.createObjectURL(blob);
      if (img) { img.src = state.lastUrl; img.hidden = false; }
    } else if (img) { img.hidden = true; img.removeAttribute('src'); }
    if (ex) ex.innerHTML = rows.map(function (r) { return '<div class="cr2-row"><span class="cr2-k">' + esc(r[0]) + '</span><span class="cr2-v mono">' + esc(r[1]) + '</span></div>'; }).join('');
    if (info) {
      info.textContent = (res.ok ? 'CR2 파싱 성공' : '파싱 실패: ' + (res.error || '알 수 없음')) +
        ' · 센서 RAW 디모자이킹(현상)은 미지원 — 카메라 내장 JPEG 프리뷰와 EXIF 로 빠른 1차 선별만 합니다.';
    }
  }

  function loadBuffer(buf, name) {
    var res = parseCr2(buf);
    state.last = { result: res, name: name || 'raw.cr2', size: buf.byteLength || (buf.length || 0) };
    // 프리뷰 크기를 이미지 로드 후 자연 크기로 보강
    renderResult(res, state.last.name, state.last.size);
    return res;
  }

  function loadFile(file) {
    if (!file) return Promise.resolve(null);
    return file.arrayBuffer().then(function (buf) { return loadBuffer(buf, file.name); });
  }

  function clear() {
    state.last = null;
    if (state.lastUrl) { try { URL.revokeObjectURL(state.lastUrl); } catch (e) {} state.lastUrl = ''; }
    var img = $('cr2Img'); if (img) { img.hidden = true; img.removeAttribute('src'); }
    var ex = $('cr2Exif'); if (ex) ex.innerHTML = '';
    var info = $('cr2Info'); if (info) info.textContent = '아직 .CR2 파일을 불러오지 않았습니다.';
  }

  function bind() {
    if (state.inited) return;
    state.inited = true;
    var fi = $('cr2File');
    if (fi) fi.addEventListener('change', function () {
      var f = fi.files && fi.files[0];
      if (f) loadFile(f);
      fi.value = '';
    });
    var btn = $('cr2PickBtn');
    if (btn) btn.addEventListener('click', function () { if (fi) fi.click(); });
    var cl = $('cr2Clear'); if (cl) cl.addEventListener('click', clear);
    root.addEventListener('ps-tool-shown', function (ev) { if (ev && ev.detail && ev.detail.tool === 'cr2') { /* 대기 */ } });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  root.PSCr2Viewer = {
    state: state, parseCr2: parseCr2, loadBuffer: loadBuffer, loadFile: loadFile, clear: clear, fmtShutter: fmtShutter
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.PSCr2Viewer;
})(typeof window !== 'undefined' ? window : globalThis);
