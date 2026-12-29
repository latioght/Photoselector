/* PhotoExif v5 — 순수 JS JPEG EXIF 판독기 (외부 라이브러리 0)
 * JPEG 바이트의 APP1/Exif 세그먼트 → TIFF 헤더(Big/Little Endian) → IFD0 + ExifIFD를
 * 직접 읽어 Orientation, Make/Model, LensModel, 초점거리(+35mm 환산), FNumber,
 * ExposureTime, ISO, 촬영일시, 노출보정(EV), 조리개·WB·측광 모드 등을 돌려준다.
 * v5 adds: FocalLengthIn35mmFilm, ExposureBiasValue, LensInfo, ExposureProgram,
 * MeteringMode, WhiteBalance, BodySerialNumber, Software/Artist/Copyright,
 * full-chip formatting helpers, and a cheap header-only imageDims() reader so the
 * app can decode photos straight to a small size with createImageBitmap resize.
 * JPEG가 아니거나(EXIF 없음 PNG/WebP/스크린샷) 손상돼 있으면 예외 없이
 * { found:false, ... } 를 반환한다. Node에서도 로드 가능. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (root) root.PhotoExif = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var VERSION = 5;
  var ORIENT_TEXT = {
    1: '정상', 2: '좌우 반전', 3: '180° 회전', 4: '상하 반전',
    5: '90° 회전 + 반전', 6: '90° 회전', 7: '270° 회전 + 반전', 8: '270° 회전'
  };
  var ORIENT_ROT = { 3: 180, 6: 90, 8: 270 };
  var METER_TEXT = {
    0: '미상', 1: '평균', 2: '중앙 중점', 3: '스팟', 4: '멀티 스팟', 5: '패턴', 6: '부분', 255: '기타'
  };
  var PROGRAM_TEXT = {
    0: '미정의', 1: '수동', 2: '프로그램 AE', 3: '조리개 우선', 4: '셔터 우선', 5: '크리에이티브', 6: '액션', 7: '인물', 8: '풍경', 9: '저조도'
  };
  var WB_TEXT = { 0: '자동', 1: '수동', 2: '미상', 255: '기타' };

  function empty() {
    return {
      found: false, make: '', model: '', lens: '', lensMake: '', lensInfo: '',
      orientation: 0, orientationText: '', rotationDeg: 0,
      dateTime: '', dateTimeOriginal: '', dateOnly: '', dateTimeText: '',
      focalLength: 0, focalLength35: 0, fNumber: 0, maxAperture: 0, exposureTime: 0,
      iso: 0, exposureBias: 0, hasExposureBias: false,
      meteringMode: 0, meteringText: '', exposureProgram: 0, programText: '',
      whiteBalance: 0, wbText: '', flash: false, software: '', artist: '', copyright: '',
      bodySerial: '', pixelX: 0, pixelY: 0, byteOrder: ''
    };
  }

  function cleanAscii(s) {
    if (!s) return '';
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c === 0) break;
      if (c >= 32 || c === 9) out += s.charAt(i);
    }
    return out.replace(/\s+/g, ' ').trim();
  }

  function toNumber(v) {
    if (typeof v !== 'number' || !isFinite(v)) return 0;
    return Math.round(v * 1000) / 1000;
  }

  function readIFD(dv, tiff, ifdOff, out, isExif) {
    var le = out._le;
    var total = dv.byteLength;
    if (ifdOff <= 0 || tiff + ifdOff + 2 > total) return 0;
    var count = dv.getUint16(tiff + ifdOff, le);
    if (count > 512) count = 512;
    var exifPtr = 0;
    for (var i = 0; i < count; i++) {
      var p = tiff + ifdOff + 2 + i * 12;
      if (p + 12 > total) break;
      var tag = dv.getUint16(p, le);
      var type = dv.getUint16(p + 2, le);
      var cnt = dv.getUint32(p + 4, le);
      if (cnt > 100000) continue;
      var unit = type === 1 || type === 2 || type === 6 || type === 7 ? 1
        : (type === 3 || type === 8 ? 2 : (type === 4 || type === 9 || type === 11 ? 4 : 8));
      var bytes = unit * cnt;
      var valOff = bytes <= 4 ? p + 8 : tiff + dv.getUint32(p + 8, le);
      if (valOff < 0 || valOff + Math.min(bytes, 4) > total) continue;
      if (valOff + bytes > total && type !== 2) continue;

      function num(idx) {
        var q = valOff + idx * unit;
        if (q + unit > total) return 0;
        if (type === 1 || type === 7) return dv.getUint8(q);
        if (type === 6) return dv.getInt8(q);
        if (type === 3) return dv.getUint16(q, le);
        if (type === 8) return dv.getInt16(q, le);
        if (type === 4 || type === 9) return dv.getUint32(q, le);
        if (type === 5) { var d0 = dv.getUint32(q + 4, le); return d0 ? dv.getUint32(q, le) / d0 : 0; }
        if (type === 10) { var s0 = dv.getInt32(q + 4, le); return s0 ? dv.getInt32(q, le) / s0 : 0; }
        if (type === 12) return dv.getFloat64(q, le);
        return 0;
      }
      function str() {
        var s = '';
        var n = Math.min(cnt, 256);
        for (var k = 0; k < n; k++) s += String.fromCharCode(dv.getUint8(valOff + k));
        return cleanAscii(s);
      }
      function ratio() {
        if ((type === 5 || type === 10 || type === 12) && cnt >= 1) return num(0);
        if ((type === 3 || type === 4 || type === 8 || type === 9) && cnt >= 2) {
          var dn = num(1);
          return dn ? num(0) / dn : 0;
        }
        return num(0);
      }

      if (!isExif) {
        if (tag === 0x010F) out.make = str();
        else if (tag === 0x0110) out.model = str();
        else if (tag === 0x0112) out.orientation = num(0) | 0;
        else if (tag === 0x0131) out.software = str();
        else if (tag === 0x0132) out.dateTime = str();
        else if (tag === 0x013B) out.artist = str();
        else if (tag === 0x8298) out.copyright = str();
        else if (tag === 0x8769) exifPtr = num(0) | 0;
        else if (tag === 0x010E) out.imageDescription = str();
      } else {
        if (tag === 0x829A) out.exposureTime = toNumber(ratio());
        else if (tag === 0x829D) out.fNumber = toNumber(ratio());
        else if (tag === 0x8822) out.exposureProgram = num(0) | 0;
        else if (tag === 0x8827) out.iso = Math.round(num(0));
        else if (tag === 0x9003) out.dateTimeOriginal = str();
        else if (tag === 0x9004) out.dateTimeDigitized = str();
        else if (tag === 0x9204) { out.exposureBias = toNumber(ratio()); out.hasExposureBias = true; }
        else if (tag === 0x9205) out.maxAperture = toNumber(ratio());
        else if (tag === 0x9209) out.flash = (num(0) & 1) === 1;
        else if (tag === 0x920A) out.focalLength = toNumber(ratio());
        else if (tag === 0xA002) out.pixelX = num(0) | 0;
        else if (tag === 0xA003) out.pixelY = num(0) | 0;
        else if (tag === 0xA402) out.exposureMode = num(0) | 0;
        else if (tag === 0xA403) out.whiteBalance = num(0) | 0;
        else if (tag === 0xA405) out.focalLength35 = num(0) | 0;
        else if (tag === 0xA407) out.meteringMode = num(0) | 0;
        else if (tag === 0xA430) out.ownerName = str();
        else if (tag === 0xA431) out.bodySerial = str();
        else if (tag === 0xA432) {
          var r0 = ratio(); // may be unreliable for multi-value; read individually below
          if (cnt >= 4 && (type === 5 || type === 10)) {
            var f1 = num(0), f2 = num(1);
            var sep = (f1 && f2) ? ' ' + fmtShort(f1) + '-' + fmtShort(f2) + 'mm' : '';
            out.lensInfo = sep;
          }
        }
        else if (tag === 0xA433) out.lensMake = str();
        else if (tag === 0xA434) out.lens = str();
      }
    }
    return exifPtr;
  }

  function parseJpeg(bytes) {
    var out = empty();
    if (!bytes || bytes.length < 20) return out;
    if (bytes[0] !== 0xFF || bytes[1] !== 0xD8) return out;
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var len = bytes.length;
    var pos = 2;
    var guard = 0;
    while (pos + 4 <= len && guard++ < 256) {
      if (bytes[pos] !== 0xFF) { pos++; continue; }
      var marker = bytes[pos + 1];
      if (marker === 0xFF) { pos++; continue; }
      if (marker === 0xD9 || marker === 0xDA) break;
      if (marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7)) { pos += 2; continue; }
      var segLen = dv.getUint16(pos + 2, false);
      if (segLen < 2 || pos + 2 + segLen > len) break;
      if (marker === 0xE1 && segLen >= 8) {
        if (bytes[pos + 4] === 0x45 && bytes[pos + 5] === 0x78 && bytes[pos + 6] === 0x69 &&
            bytes[pos + 7] === 0x66 && bytes[pos + 8] === 0x00 && bytes[pos + 9] === 0x00) {
          var tiff = pos + 10;
          if (tiff + 8 > len) break;
          var bo = (bytes[tiff] << 8) | bytes[tiff + 1];
          var le;
          if (bo === 0x4949) { le = true; out.byteOrder = 'II'; }
          else if (bo === 0x4D4D) { le = false; out.byteOrder = 'MM'; }
          else break;
          if (dv.getUint16(tiff + 2, le) !== 42) break;
          out._le = le;
          var ifd0 = dv.getUint32(tiff + 4, le);
          var exifPtr = readIFD(dv, tiff, ifd0, out, false);
          if (exifPtr) readIFD(dv, tiff, exifPtr, out, true);
          out.found = true;
          break;
        }
      }
      pos += 2 + segLen;
    }
    delete out._le;
    if (!out.found) return empty();
    finalize(out);
    return out;
  }

  function finalize(out) {
    var dt = out.dateTimeOriginal || out.dateTime || '';
    out.dateTimeOriginal = dt;
    var m = /^(\d{4})[:\-](\d{2})[:\-](\d{2})[ T]?(\d{2})?:?(\d{2})?:?(\d{2})?/.exec(dt);
    out.dateOnly = m ? (m[1] + '-' + m[2] + '-' + m[3]) : '';
    out.dateTimeText = m ? (m[1] + '.' + m[2] + '.' + m[3] + (m[4] ? ' ' + m[4] + ':' + (m[5] || '00') : '')) : '';
    if (out.orientation >= 1 && out.orientation <= 8) {
      out.orientationText = ORIENT_TEXT[out.orientation] || '';
      out.rotationDeg = ORIENT_ROT[out.orientation] || 0;
    } else {
      out.orientation = 0; out.orientationText = ''; out.rotationDeg = 0;
    }
    out.meteringText = METER_TEXT[out.meteringMode] || '';
    out.programText = PROGRAM_TEXT[out.exposureProgram] || '';
    out.wbText = WB_TEXT[out.whiteBalance] || '';
  }

  function parse(buffer) {
    try {
      if (!buffer) return empty();
      var bytes;
      if (buffer instanceof Uint8Array) bytes = buffer;
      else if (typeof ArrayBuffer !== 'undefined' && buffer instanceof ArrayBuffer) bytes = new Uint8Array(buffer);
      else if (buffer.buffer) bytes = new Uint8Array(buffer.buffer, buffer.byteOffset || 0, buffer.byteLength);
      else return empty();
      return parseJpeg(bytes);
    } catch (e) {
      return empty();
    }
  }

  /* ---- cheap header-only dimensions (JPEG SOF / PNG IHDR / WebP) ---- */
  function imageDims(buffer) {
    try {
      if (!buffer) return null;
      var b = (buffer instanceof Uint8Array) ? buffer : new Uint8Array(buffer);
      if (b.length < 24) return null;
      // PNG
      if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) {
        var dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
        return { w: dv.getUint32(16, false), h: dv.getUint32(20, false), type: 'png' };
      }
      // JPEG: walk markers to SOFn
      if (b[0] === 0xFF && b[1] === 0xD8) {
        var d2 = new DataView(b.buffer, b.byteOffset, b.byteLength);
        var pos = 2, guard = 0;
        while (pos + 4 <= b.length && guard++ < 256) {
          if (b[pos] !== 0xFF) { pos++; continue; }
          var mk = b[pos + 1];
          if (mk === 0xFF) { pos++; continue; }
          if (mk === 0xD8 || mk === 0x01 || (mk >= 0xD0 && mk <= 0xD7)) { pos += 2; continue; }
          if (mk === 0xD9 || mk === 0xDA) break;
          var segLen = d2.getUint16(pos + 2, false);
          if (segLen < 2) break;
          if ((mk >= 0xC0 && mk <= 0xC3) || (mk >= 0xC5 && mk <= 0xC7) || (mk >= 0xC9 && mk <= 0xCB) || (mk >= 0xCD && mk <= 0xCF)) {
            if (pos + 9 <= b.length) {
              return { w: d2.getUint16(pos + 7, false), h: d2.getUint16(pos + 5, false), type: 'jpeg' };
            }
            break;
          }
          pos += 2 + segLen;
        }
        return null;
      }
      // WebP
      if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) {
        var d3 = new DataView(b.buffer, b.byteOffset, b.byteLength);
        var fourcc = String.fromCharCode(b[12], b[13], b[14], b[15]);
        if (fourcc === 'VP8X' && b.length >= 30) {
          var w = 1 + (b[24] | (b[25] << 8) | (b[26] << 16));
          var h = 1 + (b[27] | (b[28] << 8) | (b[29] << 16));
          return { w: w, h: h, type: 'webp' };
        }
        if (fourcc === 'VP8 ' && b.length >= 30) {
          return { w: d3.getUint16(26, true) & 0x3FFF, h: d3.getUint16(28, true) & 0x3FFF, type: 'webp' };
        }
        if (fourcc === 'VP8L' && b.length >= 25) {
          var bits = d3.getUint32(21, true);
          return { w: (bits & 0x3FFF) + 1, h: ((bits >> 14) & 0x3FFF) + 1, type: 'webp' };
        }
      }
      return null;
    } catch (e) { return null; }
  }

  /* ---- formatting helpers (shared by card chip + diagnosis + EXIF frame) ---- */

  function fmtShort(f) {
    var s = Math.abs(f - Math.round(f)) < 0.05 ? String(Math.round(f)) : f.toFixed(1).replace(/\.0$/, '');
    return s;
  }
  function focalText(exif) {
    if (!exif || !exif.focalLength) return '';
    return fmtShort(exif.focalLength) + 'mm';
  }
  function focal35Text(exif) {
    if (!exif || !exif.focalLength35) return '';
    return exif.focalLength35 + 'mm(35mm)';
  }
  function apertureText(exif) {
    if (!exif || !exif.fNumber) return '';
    var a = exif.fNumber;
    var s = a >= 10 ? (Math.abs(a - Math.round(a)) < 0.05 ? String(Math.round(a)) : a.toFixed(1)) : a.toFixed(1);
    return 'f/' + s;
  }
  function shutterText(exif) {
    if (!exif || !exif.exposureTime) return '';
    var t = exif.exposureTime;
    if (t >= 0.5) {
      var s = Math.round(t * 10) / 10;
      return (Math.abs(s - Math.round(s)) < 0.05 ? String(Math.round(s)) : s.toFixed(1)) + 's';
    }
    var d = Math.round(1 / t);
    if (d < 1) d = 1;
    return '1/' + d + 's';
  }
  function isoText(exif) {
    return (exif && exif.iso) ? ('ISO ' + exif.iso) : '';
  }
  function evText(exif) {
    if (!exif || !exif.hasExposureBias) return '';
    var v = exif.exposureBias;
    if (Math.abs(v) < 0.05) return 'EV 0';
    return 'EV ' + (v > 0 ? '+' : '') + v.toFixed(1);
  }
  function bodyText(exif) {
    if (!exif) return '';
    var mk = (exif.make || '').trim(), md = (exif.model || '').trim();
    if (!mk && !md) return '';
    if (!mk) return md;
    if (!md) return mk;
    var mkFirst = mk.split(' ')[0].toLowerCase();
    if (md.toLowerCase().indexOf(mkFirst) === 0) return md;
    return mk + ' ' + md;
  }
  function lensText(exif) {
    if (!exif) return '';
    return exif.lens || (exif.lensMake ? (exif.lensMake + (exif.lensInfo || '')) : '');
  }
  function chip(exif) {
    if (!exif || !exif.found) return 'EXIF 없음';
    var parts = [focalText(exif), apertureText(exif), shutterText(exif), isoText(exif), exif.dateOnly];
    parts = parts.filter(function (x) { return !!x; });
    return parts.length ? parts.join(' · ') : 'EXIF 없음';
  }
  /* Longer summary line: body · lens · focal(35mm) · f · shutter · ISO · EV · date */
  function fullChip(exif) {
    if (!exif || !exif.found) return 'EXIF 없음';
    var parts = [bodyText(exif), lensText(exif), focalText(exif), focal35Text(exif), apertureText(exif), shutterText(exif), isoText(exif), evText(exif), exif.dateOnly];
    parts = parts.filter(function (x) { return !!x; });
    return parts.length ? parts.join(' · ') : 'EXIF 없음';
  }

  return {
    VERSION: VERSION,
    parse: parse,
    empty: empty,
    chip: chip,
    fullChip: fullChip,
    imageDims: imageDims,
    focalText: focalText,
    focal35Text: focal35Text,
    apertureText: apertureText,
    shutterText: shutterText,
    isoText: isoText,
    evText: evText,
    bodyText: bodyText,
    lensText: lensText,
    ORIENT_TEXT: ORIENT_TEXT
  };
});
