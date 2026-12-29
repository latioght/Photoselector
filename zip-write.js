/* ZipWriter — pure-JS STORED (no compression) ZIP album encoder for 포토 셀렉터 v5.
 * No external library. Writes real .zip archives with UTF-8 (Korean) file names,
 * one folder per grade, and a proper central directory + EOCD so Android's
 * 내 파일 / any desktop unzip tool extracts them into a folder that Samsung
 * Gallery shows as an album. Also loads in Node for verification. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (root) root.ZipWriter = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var CRC_TABLE = null;
  function makeCrcTable() {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  }
  function crc32(bytes) {
    if (!CRC_TABLE) CRC_TABLE = makeCrcTable();
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function utf8(str) {
    if (typeof TextEncoder === 'function') return new TextEncoder().encode(str);
    var out = [];
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 63));
      else out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return new Uint8Array(out);
  }

  function dosDateTime(date) {
    var d = date instanceof Date ? date : new Date(date || Date.now());
    var y = d.getFullYear();
    if (y < 1980) y = 1980;
    var time = ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((Math.floor(d.getSeconds() / 2)) & 31);
    var day = (((y - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31);
    return { time: time, day: day };
  }

  function writeU16(dv, off, v) { dv.setUint16(off, v & 0xFFFF, true); }
  function writeU32(dv, off, v) { dv.setUint32(off, v >>> 0, true); }

  /* Safe file name fragment (strip path separators / illegal chars). */
  function safeName(name) {
    return String(name || 'photo.jpg').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '').slice(0, 120) || 'photo.jpg';
  }

  /* Build a STORED zip from entries [{ name, blob }] (name uses '/' for folders).
   * Returns { blob, size, files, bytes, truncated } ; rejects if offsets overflow 4GB. */
  async function create(entries, opts) {
    opts = opts || {};
    var now = new Date();
    var parts = [];
    var central = [];
    var offset = 0;
    var totalBytes = 0;
    var list = [];
    var limit = opts.maxBytes || (1024 * 1024 * 1024); // 1GB safety cap
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      if (!e || !e.blob) continue;
      var name = String(e.name || '').replace(/^\/+/, '');
      if (!name) continue;
      var nameBytes = utf8(name);
      var buf;
      try { buf = new Uint8Array(await e.blob.arrayBuffer()); }
      catch (err) { throw new Error('파일을 읽지 못했어요: ' + name); }
      if (totalBytes + buf.length > limit) {
        throw new Error('앨범 용량이 너무 커요 (1GB 초과) — 급별로 나눠서 내보내 주세요');
      }
      if (offset + 30 + nameBytes.length + buf.length + 46 + nameBytes.length + 22 >= 0xFFFFFFFF) {
        throw new Error('ZIP 4GB 한계에 도달했어요 — 급별로 나눠서 내보내 주세요');
      }
      var crc = crc32(buf);
      var dt = dosDateTime(e.lastModified ? new Date(e.lastModified) : now);
      var lh = new Uint8Array(30 + nameBytes.length);
      var ldv = new DataView(lh.buffer);
      writeU32(ldv, 0, 0x04034b50);
      writeU16(ldv, 4, 20);          // version needed
      writeU16(ldv, 6, 0x0800);      // UTF-8 names
      writeU16(ldv, 8, 0);           // method: stored
      writeU16(ldv, 10, dt.time);
      writeU16(ldv, 12, dt.day);
      writeU32(ldv, 14, crc);
      writeU32(ldv, 18, buf.length); // compressed size
      writeU32(ldv, 22, buf.length); // uncompressed size
      writeU16(ldv, 26, nameBytes.length);
      writeU16(ldv, 28, 0);          // extra length
      lh.set(nameBytes, 30);
      parts.push(lh, buf);

      central.push({ nameBytes: nameBytes, crc: crc, size: buf.length, offset: offset, time: dt.time, day: dt.day });
      offset += lh.length + buf.length;
      totalBytes += buf.length;
      list.push({ name: name, size: buf.length });
    }

    var cdStart = offset;
    var cdParts = [];
    for (var c = 0; c < central.length; c++) {
      var ce = central[c];
      var ch = new Uint8Array(46 + ce.nameBytes.length);
      var cdv = new DataView(ch.buffer);
      writeU32(cdv, 0, 0x02014b50);
      writeU16(cdv, 4, 0x031E);      // version made by (unix, 3.0)
      writeU16(cdv, 6, 20);          // version needed
      writeU16(cdv, 8, 0x0800);      // UTF-8
      writeU16(cdv, 10, 0);          // stored
      writeU16(cdv, 12, ce.time);
      writeU16(cdv, 14, ce.day);
      writeU32(cdv, 16, ce.crc);
      writeU32(cdv, 20, ce.size);
      writeU32(cdv, 24, ce.size);
      writeU16(cdv, 28, ce.nameBytes.length);
      writeU16(cdv, 30, 0);          // extra
      writeU16(cdv, 32, 0);          // comment
      writeU16(cdv, 34, 0);          // disk start
      writeU16(cdv, 36, 0);          // internal attributes
      writeU32(cdv, 38, 0);          // external attributes
      writeU32(cdv, 42, ce.offset);
      ch.set(ce.nameBytes, 46);
      cdParts.push(ch);
      offset += ch.length;
    }
    var cdSize = offset - cdStart;
    var eocd = new Uint8Array(22);
    var edv = new DataView(eocd.buffer);
    writeU32(edv, 0, 0x06054b50);
    writeU16(edv, 4, 0);
    writeU16(edv, 6, 0);
    writeU16(edv, 8, central.length);
    writeU16(edv, 10, central.length);
    writeU32(edv, 12, cdSize);
    writeU32(edv, 16, cdStart);
    writeU16(edv, 20, 0);

    var allParts = parts.concat(cdParts).concat([eocd]);
    var blob = new Blob(allParts, { type: 'application/zip' });
    return { blob: blob, size: blob.size, files: list, bytes: totalBytes, count: list.length };
  }

  /* Folder path helper for a grade album. */
  function albumName(gradeKey) {
    var map = { S: 'S급_앨범', A: 'A급_앨범', B: 'B급_앨범', C: 'C급_앨범', D: 'D급_앨범', PICK: '추천픽_앨범' };
    return map[gradeKey] || (gradeKey + '급_앨범');
  }

  return { crc32: crc32, create: create, albumName: albumName, safeName: safeName, utf8: utf8 };
});
