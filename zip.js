/* ZipReader — pure-JS ZIP folder reader for the Photo Selector mini-app.
 * No external library: parses the ZIP central directory itself and inflates
 * Deflate entries with the browser's built-in DecompressionStream('deflate-raw').
 * Supports Stored (0) and Deflate (8); skips encrypted entries and unsupported
 * methods with a reason so the UI can report them. Also loads in Node. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (root) root.ZipReader = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var IMG_EXT = /\.(jpe?g|png|webp|heic|heif|avif|bmp|gif)$/i;
  var MIME = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
    gif: 'image/gif', bmp: 'image/bmp', avif: 'image/avif', heic: 'image/heic', heif: 'image/heif'
  };

  function u16(dv, off) { return dv.getUint16(off, true); }
  function u32(dv, off) { return dv.getUint32(off, true); }
  function u64(dv, off) { return u32(dv, off) + u32(dv, off + 4) * 4294967296; }

  function decodeName(bytes, flags) {
    try {
      if (flags & 0x800) return new TextDecoder('utf-8').decode(bytes);
      try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
      catch (e) {
        try { return new TextDecoder('euc-kr').decode(bytes); }
        catch (e2) { return new TextDecoder('utf-8').decode(bytes); }
      }
    } catch (e3) {
      var s = '';
      for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
      return s;
    }
  }

  function dosToMs(dosTime, dosDate) {
    if (!dosDate) return 0;
    var y = 1980 + ((dosDate >> 9) & 0x7f);
    var mo = ((dosDate >> 5) & 0xf) - 1;
    var d = dosDate & 0x1f;
    var hh = (dosTime >> 11) & 0x1f;
    var mi = (dosTime >> 5) & 0x3f;
    var ss = (dosTime & 0x1f) * 2;
    var t = Date.UTC(y, Math.max(0, mo), Math.max(1, d), hh, mi, ss);
    return isFinite(t) ? t : 0;
  }

  function parseExtra64(dv, extraStart, extraLen, need) {
    // need: {uncomp, comp, offset, disk} booleans — ZIP64 extra field 0x0001
    var p = extraStart, end = extraStart + extraLen;
    var res = {};
    while (p + 4 <= end) {
      var id = u16(dv, p), sz = u16(dv, p + 2);
      var q = p + 4;
      if (id === 0x0001) {
        if (need.uncomp && q + 8 <= p + 4 + sz) { res.uncomp = u64(dv, q); q += 8; }
        if (need.comp && q + 8 <= p + 4 + sz) { res.comp = u64(dv, q); q += 8; }
        if (need.offset && q + 8 <= p + 4 + sz) { res.offset = u64(dv, q); q += 8; }
        if (need.disk && q + 4 <= p + 4 + sz) { res.disk = u32(dv, q); q += 4; }
        break;
      }
      p = q + sz;
    }
    return res;
  }

  /* Parse the central directory and return every entry (files and folders). */
  async function listEntries(file) {
    var size = file.size;
    if (size < 22) throw new Error('ZIP 파일이 너무 작아요');
    var tailLen = Math.min(size, 65557 + 20);
    var tailStart = size - tailLen;
    var tailBuf = await file.slice(tailStart).arrayBuffer();
    var dv = new DataView(tailBuf);
    var eocd = -1;
    for (var i = dv.byteLength - 22; i >= 0; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) {
        var cmtLen = dv.getUint16(i + 20, true);
        if (i + 22 + cmtLen <= dv.byteLength) { eocd = i; break; }
      }
    }
    if (eocd < 0) throw new Error('ZIP 끝 레코드(EOCD)를 찾지 못했어요 — 올바른 ZIP 파일인지 확인해 주세요');

    var total = u16(dv, eocd + 10);
    var cdSize = u32(dv, eocd + 12);
    var cdOff = u32(dv, eocd + 16);

    // ZIP64: locator sits 20 bytes before the EOCD record
    if (total === 0xffff || cdOff === 0xffffffff || cdSize === 0xffffffff) {
      var locPos = eocd - 20;
      if (locPos >= 0 && dv.getUint32(locPos, true) === 0x07064b50) {
        var z64Off = u64(dv, locPos + 8);
        if (z64Off + 56 <= size) {
          var z64Buf = await file.slice(z64Off, z64Off + 56).arrayBuffer();
          var z60 = new DataView(z64Buf);
          if (z60.getUint32(0, true) === 0x06064b50) {
            total = u64(z60, 32);
            cdSize = u64(z60, 40);
            cdOff = u64(z60, 48);
          }
        }
      }
    }

    if (cdOff === 0 || cdOff + cdSize > size) throw new Error('ZIP 중앙 디렉토리 위치가 올바르지 않아요');
    var cdBuf = await file.slice(cdOff, cdOff + cdSize).arrayBuffer();
    var cv = new DataView(cdBuf);
    var entries = [];
    var p = 0;
    for (var n = 0; n < total; n++) {
      if (p + 46 > cv.byteLength || u32(cv, p) !== 0x02014b50) break;
      var flags = u16(cv, p + 8);
      var method = u16(cv, p + 10);
      var dosTime = u16(cv, p + 12);
      var dosDate = u16(cv, p + 14);
      var compSize = u32(cv, p + 20);
      var uncompSize = u32(cv, p + 24);
      var nameLen = u16(cv, p + 28);
      var extraLen = u16(cv, p + 30);
      var commentLen = u16(cv, p + 32);
      var localOff = u32(cv, p + 42);
      var nameBytes = new Uint8Array(cdBuf, p + 46, nameLen);
      var name = decodeName(nameBytes, flags).replace(/\\/g, '/');
      if (compSize === 0xffffffff || uncompSize === 0xffffffff || localOff === 0xffffffff) {
        var z = parseExtra64(cv, p + 46 + nameLen, extraLen, {
          uncomp: uncompSize === 0xffffffff, comp: compSize === 0xffffffff, offset: localOff === 0xffffffff, disk: false
        });
        if (z.uncomp !== undefined) uncompSize = z.uncomp;
        if (z.comp !== undefined) compSize = z.comp;
        if (z.offset !== undefined) localOff = z.offset;
      }
      entries.push({
        name: name,
        method: method,
        compSize: compSize,
        uncompSize: uncompSize,
        localHeaderOffset: localOff,
        encrypted: !!(flags & 1),
        isDir: /\/$/.test(name),
        mtime: dosToMs(dosTime, dosDate)
      });
      p += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
  }

  function supportsDeflate() {
    if (typeof DecompressionStream !== 'function') return false;
    try { new DecompressionStream('deflate-raw'); return true; } catch (e) { return false; }
  }

  /* Read and inflate one entry into an ArrayBuffer. */
  async function readEntry(file, entry) {
    var lhBuf = await file.slice(entry.localHeaderOffset, entry.localHeaderOffset + 30).arrayBuffer();
    if (lhBuf.byteLength < 30) throw new Error('로컬 헤더가 짧아요');
    var lh = new DataView(lhBuf);
    if (u32(lh, 0) !== 0x04034b50) throw new Error('ZIP 로컬 헤더가 올바르지 않아요');
    var nameLen = u16(lh, 26), extraLen = u16(lh, 28);
    var dataStart = entry.localHeaderOffset + 30 + nameLen + extraLen;
    var dataEnd = dataStart + entry.compSize;
    if (dataEnd > file.size) throw new Error('압축 데이터가 파일 범위를 벗어나요');
    var comp = file.slice(dataStart, dataEnd);
    if (entry.method === 0) return await comp.arrayBuffer();
    if (entry.method === 8) {
      if (!supportsDeflate()) throw new Error('이 브라우저는 ZIP 압축 해제(DecompressionStream)를 지원하지 않아요');
      var stream = comp.stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return await new Response(stream).arrayBuffer();
    }
    throw new Error('지원하지 않는 압축 방식 (' + entry.method + ')');
  }

  function baseName(path) {
    var i = path.lastIndexOf('/');
    return i === -1 ? path : path.slice(i + 1);
  }
  function dirName(path) {
    var i = path.lastIndexOf('/');
    return i === -1 ? '' : path.slice(0, i);
  }
  function mimeOf(name) {
    var m = /\.([a-z0-9]+)$/i.exec(name);
    return (m && MIME[m[1].toLowerCase()]) || 'application/octet-stream';
  }

  function isJunk(path) {
    return path.indexOf('__MACOSX/') === 0 || /(^|\/)\._/.test(path) || /(^|\/)\.DS_Store$/i.test(path) || /(^|\/)Thumbs\.db$/i.test(path);
  }

  /* List the image entries inside a ZIP (cheap — no inflation yet). */
  async function listImages(file, opts) {
    var extRe = (opts && opts.extRe) || IMG_EXT;
    var entries = await listEntries(file);
    var images = [], skipped = [];
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      if (e.isDir) continue;
      if (isJunk(e.name)) continue;
      if (!extRe.test(e.name)) continue;
      if (e.encrypted) { skipped.push({ name: e.name, reason: '암호화된 항목' }); continue; }
      if (e.method !== 0 && e.method !== 8) { skipped.push({ name: e.name, reason: '미지원 압축 방식(' + e.method + ')' }); continue; }
      images.push(e);
    }
    return { entries: entries, images: images, skipped: skipped };
  }

  /* Inflate one image entry into a File (with folder + stable lastModified). */
  async function extractImage(file, entry) {
    var buf = await readEntry(file, entry);
    var base = baseName(entry.name);
    var dir = dirName(entry.name);
    var zipName = (file && file.name) || 'ZIP';
    var folder = dir || zipName;
    var mime = mimeOf(base);
    var lastMod = entry.mtime || 0;
    var f;
    if (typeof File === 'function') {
      try { f = new File([buf], base, { type: mime, lastModified: lastMod }); } catch (e) { f = null; }
    }
    if (!f) {
      f = new Blob([buf], { type: mime });
      try { Object.defineProperty(f, 'name', { value: base }); } catch (e2) {}
      try { Object.defineProperty(f, 'lastModified', { value: lastMod }); } catch (e3) {}
      f.name = base;
      f.lastModified = lastMod;
    }
    return { file: f, name: base, path: entry.name, folder: folder, size: entry.uncompSize || buf.byteLength, mtime: lastMod };
  }

  return {
    IMG_EXT: IMG_EXT,
    listEntries: listEntries,
    listImages: listImages,
    extractImage: extractImage,
    readEntry: readEntry,
    supportsDeflate: supportsDeflate,
    baseName: baseName,
    dirName: dirName
  };
});
