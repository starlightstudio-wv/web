/**
 * Starlight Educator — Zero-dependency ZIP Archive Reader (src/zip-reader.js)
 *
 * Supports STORE (method 0) and DEFLATE (method 8 via DecompressionStream('deflate-raw')).
 * Handles nested folder paths, ignores macOS __MACOSX metadata and directory entries,
 * inflates only .json and .csv files, and enforces size/entry caps against zip bombs.
 * © 2026 Jeff Groff. All rights reserved. Licensed exclusively to Starlight Studio.
 */
(function (root) {
  "use strict";

  var EOCD_SIG = 0x06054b50;
  var CD_SIG = 0x02014b50;
  var LFH_SIG = 0x04034b50;

  var MAX_ZIP_BYTES = 50 * 1024 * 1024;       // 50 MB zip file
  var MAX_ENTRIES = 2000;                      // 2,000 entries max
  var MAX_ENTRY_BYTES = 2 * 1024 * 1024;       // 2 MB inflated per entry
  var MAX_TOTAL_BYTES = 100 * 1024 * 1024;     // 100 MB inflated total

  function u16(dv, off) { return dv.getUint16(off, true); }
  function u32(dv, off) { return dv.getUint32(off, true); }

  function decodeUtf8(bytes) {
    if (typeof TextDecoder !== "undefined") return new TextDecoder("utf-8").decode(bytes);
    var out = "";
    for (var i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
    return out;
  }

  function isAllowedEntry(fileName, allowedExts) {
    var lower = String(fileName || "").toLowerCase();
    var list = Array.isArray(allowedExts) ? allowedExts : [".json", ".csv"];
    for (var i = 0; i < list.length; i++) {
      if (lower.endsWith(list[i])) return true;
    }
    return false;
  }

  async function inflateRawWithCap(compressedBytes, maxBytes) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("Deflate decompression is not supported in this browser.");
    }
    var ds = new DecompressionStream("deflate-raw");
    var writer = ds.writable.getWriter();
    // Write asynchronously and ignore cancellation errors if we abort early on cap
    var writePromise = writer.write(compressedBytes).then(function () {
      return writer.close();
    }).catch(function () {});

    var reader = ds.readable.getReader();
    var chunks = [];
    var total = 0;
    try {
      while (true) {
        var step = await reader.read();
        if (step.done) break;
        total += step.value.byteLength;
        if (total > maxBytes) {
          try { await reader.cancel("entry exceeds cap"); } catch (_) {}
          return null;
        }
        chunks.push(step.value);
      }
    } finally {
      await writePromise;
    }

    var merged = new Uint8Array(total);
    var off = 0;
    for (var i = 0; i < chunks.length; i++) {
      merged.set(chunks[i], off);
      off += chunks[i].byteLength;
    }
    return merged;
  }

  async function readZip(input, opts) {
    opts = opts || {};
    var allowedExts = Array.isArray(opts.allowExtensions) ? opts.allowExtensions : [".json", ".csv"];
    var entryCap = (typeof opts.maxEntryBytes === "number" && opts.maxEntryBytes > 0) ? opts.maxEntryBytes : MAX_ENTRY_BYTES;
    // Class files (the teacher's own) open with larger limits than student zips, and
    // strict: anything skipped is an error, never a silent loss.
    var zipCap = (typeof opts.maxZipBytes === "number" && opts.maxZipBytes > 0) ? opts.maxZipBytes : MAX_ZIP_BYTES;
    var totalCap = (typeof opts.maxTotalBytes === "number" && opts.maxTotalBytes > 0) ? opts.maxTotalBytes : MAX_TOTAL_BYTES;
    var entriesCap = (typeof opts.maxEntries === "number" && opts.maxEntries > 0) ? opts.maxEntries : MAX_ENTRIES;
    var strict = Boolean(opts.strict);
    var bytes = input instanceof Uint8Array
      ? input
      : input instanceof ArrayBuffer
        ? new Uint8Array(input)
        : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);

    if (bytes.byteLength > zipCap) {
      var err = new Error("ZIP file is too large (max " + Math.round(zipCap / 1048576) + " MB).");
      err.code = "ZIP_TOO_LARGE";
      throw err;
    }

    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var minOff = Math.max(0, bytes.length - 65557);
    var eocdOff = -1;
    for (var i = bytes.length - 22; i >= minOff; i--) {
      if (u32(dv, i) === EOCD_SIG) { eocdOff = i; break; }
    }
    if (eocdOff === -1) {
      throw new Error("Not a valid ZIP archive.");
    }

    var totalEntries = u16(dv, eocdOff + 10);
    if (totalEntries > entriesCap) {
      var e2 = new Error("ZIP file has too many entries (max " + entriesCap.toLocaleString("en-US") + ").");
      e2.code = "ZIP_TOO_MANY_ENTRIES";
      throw e2;
    }
    var cdSize = u32(dv, eocdOff + 12);
    var cdOff = u32(dv, eocdOff + 16);
    var cdEnd = Math.min(bytes.length, cdOff + cdSize);

    var files = [];
    var skippedTooLarge = 0;
    var skippedOther = 0;
    var totalInflated = 0;
    var pos = cdOff;

    for (var idx = 0; idx < totalEntries && pos + 46 <= cdEnd; idx++) {
      if (u32(dv, pos) !== CD_SIG) break;
      var method = u16(dv, pos + 10);
      var compSize = u32(dv, pos + 20);
      var uncompSize = u32(dv, pos + 24);
      var nameLen = u16(dv, pos + 28);
      var extraLen = u16(dv, pos + 30);
      var commentLen = u16(dv, pos + 32);
      var localOff = u32(dv, pos + 42);
      var nameBytes = bytes.subarray(pos + 46, pos + 46 + nameLen);
      var fileName = decodeUtf8(nameBytes).replace(/\\/g, "/");
      pos += 46 + nameLen + extraLen + commentLen;

      // Skip directories and macOS AppleDouble junk
      if (!fileName || fileName.endsWith("/") || fileName.indexOf("__MACOSX/") === 0) continue;

      // Check entry name before inflating against allowed extensions
      if (!isAllowedEntry(fileName, allowedExts)) {
        skippedOther++;
        continue;
      }

      // Check declared uncompressed size before inflating
      if (uncompSize > entryCap || (totalInflated + uncompSize) > totalCap) {
        skippedTooLarge++;
        continue;
      }

      if (localOff + 30 > bytes.length || u32(dv, localOff) !== LFH_SIG) {
        skippedOther++;
        continue;
      }

      var lfNameLen = u16(dv, localOff + 26);
      var lfExtraLen = u16(dv, localOff + 28);
      var dataStart = localOff + 30 + lfNameLen + lfExtraLen;
      var rawSlice = bytes.subarray(dataStart, dataStart + compSize);

      var data = null;
      var remainingTotal = totalCap - totalInflated;
      var cap = Math.min(entryCap, remainingTotal);

      if (method === 0) {
        if (rawSlice.byteLength > cap) {
          skippedTooLarge++;
          continue;
        }
        data = rawSlice.slice();
      } else if (method === 8) {
        data = await inflateRawWithCap(rawSlice, cap);
        if (data === null) {
          skippedTooLarge++;
          continue;
        }
      } else {
        skippedOther++;
        continue;
      }

      totalInflated += data.byteLength;
      var entryBytes = data;
      files.push({
        name: fileName,
        bytes: entryBytes,
        text: (function (b) { return function () { return decodeUtf8(b); }; })(entryBytes)
      });
    }

    if (strict && (skippedTooLarge > 0 || skippedOther > 0)) {
      var e3 = new Error("Part of this file could not be read, so it was not opened.");
      e3.code = "ZIP_INCOMPLETE";
      throw e3;
    }

    // Attach counts without breaking callers that iterate the returned array
    files.skippedTooLarge = skippedTooLarge;
    files.skippedOther = skippedOther;
    return files;
  }

  var api = {
    readZip: readZip,
    MAX_ZIP_BYTES: MAX_ZIP_BYTES,
    MAX_ENTRIES: MAX_ENTRIES,
    MAX_ENTRY_BYTES: MAX_ENTRY_BYTES,
    MAX_TOTAL_BYTES: MAX_TOTAL_BYTES
  };
  root.StarlightZipReader = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
