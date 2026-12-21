/**
 * Starlight Educator — Zero-dependency ZIP Archive Writer (src/zip-writer.js)
 *
 * Writes standard STORE (method 0, no compression) ZIP archives with CRC-32.
 * Used for schema version 2 .slclass files (plain and passphrase-encrypted).
 * © 2026 Jeff Groff. All rights reserved. Licensed exclusively to Starlight Studio.
 */
(function (root) {
  "use strict";

  var CRC_TABLE = new Uint32Array(256);
  for (var n = 0; n < 256; n++) {
    var c = n;
    for (var k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    CRC_TABLE[n] = c >>> 0;
  }

  function crc32(bytes) {
    var c = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) {
      c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function encodeUtf8(str) {
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(String(str || ""));
    var s = String(str || "");
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
    return out;
  }

  function toBytes(data) {
    if (typeof data === "string") return encodeUtf8(data);
    if (data instanceof Uint8Array) return data;
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (data && data.buffer) return new Uint8Array(data.buffer, data.byteOffset || 0, data.byteLength);
    return new Uint8Array(0);
  }

  /**
   * entries: Array<{ name: string, data: Uint8Array | ArrayBuffer | string }>
   * returns: Uint8Array containing the complete ZIP archive.
   */
  function writeZip(entries) {
    var list = Array.isArray(entries) ? entries : [];
    var localParts = [];
    var centralParts = [];
    var offset = 0;

    for (var i = 0; i < list.length; i++) {
      var entry = list[i];
      var nameBytes = encodeUtf8(String(entry.name || "").replace(/\\/g, "/"));
      var dataBytes = toBytes(entry.data);
      var crc = crc32(dataBytes);
      var size = dataBytes.byteLength;

      // Local file header (30 bytes + name)
      var lfh = new Uint8Array(30 + nameBytes.length);
      var ldv = new DataView(lfh.buffer);
      ldv.setUint32(0, 0x04034b50, true); // signature
      ldv.setUint16(4, 20, true);         // version needed
      ldv.setUint16(6, 0x0800, true);     // UTF-8 flag
      ldv.setUint16(8, 0, true);          // method 0 = STORE
      ldv.setUint16(10, 0, true);         // mod time
      ldv.setUint16(12, 0x5421, true);    // mod date (2022-01-01)
      ldv.setUint32(14, crc, true);
      ldv.setUint32(18, size, true);      // compressed size
      ldv.setUint32(22, size, true);      // uncompressed size
      ldv.setUint16(26, nameBytes.length, true);
      ldv.setUint16(28, 0, true);         // extra len
      lfh.set(nameBytes, 30);

      localParts.push(lfh, dataBytes);

      // Central directory header (46 bytes + name)
      var cdh = new Uint8Array(46 + nameBytes.length);
      var cdv = new DataView(cdh.buffer);
      cdv.setUint32(0, 0x02014b50, true); // signature
      cdv.setUint16(4, 20, true);         // version made by
      cdv.setUint16(6, 20, true);         // version needed
      cdv.setUint16(8, 0x0800, true);     // UTF-8 flag
      cdv.setUint16(10, 0, true);         // method 0 = STORE
      cdv.setUint16(12, 0, true);         // mod time
      cdv.setUint16(14, 0x5421, true);    // mod date
      cdv.setUint32(16, crc, true);
      cdv.setUint32(20, size, true);
      cdv.setUint32(24, size, true);
      cdv.setUint16(28, nameBytes.length, true);
      cdv.setUint16(30, 0, true);         // extra len
      cdv.setUint16(32, 0, true);         // comment len
      cdv.setUint16(34, 0, true);         // disk number
      cdv.setUint16(36, 0, true);         // internal attrs
      cdv.setUint32(38, 0, true);         // external attrs
      cdv.setUint32(42, offset, true);    // local header offset
      cdh.set(nameBytes, 46);

      centralParts.push(cdh);
      offset += lfh.byteLength + size;
    }

    var cdOffset = offset;
    var cdSize = 0;
    for (var j = 0; j < centralParts.length; j++) cdSize += centralParts[j].byteLength;

    // End of central directory record (22 bytes)
    var eocd = new Uint8Array(22);
    var edv = new DataView(eocd.buffer);
    edv.setUint32(0, 0x06054b50, true);
    edv.setUint16(4, 0, true);
    edv.setUint16(6, 0, true);
    edv.setUint16(8, list.length, true);
    edv.setUint16(10, list.length, true);
    edv.setUint32(12, cdSize, true);
    edv.setUint32(16, cdOffset, true);
    edv.setUint16(20, 0, true);

    var total = cdOffset + cdSize + 22;
    var out = new Uint8Array(total);
    var pos = 0;
    for (var p = 0; p < localParts.length; p++) {
      out.set(localParts[p], pos);
      pos += localParts[p].byteLength;
    }
    for (var q = 0; q < centralParts.length; q++) {
      out.set(centralParts[q], pos);
      pos += centralParts[q].byteLength;
    }
    out.set(eocd, pos);
    return out;
  }

  var api = {
    writeZip: writeZip,
    crc32: crc32
  };
  root.StarlightZipWriter = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
