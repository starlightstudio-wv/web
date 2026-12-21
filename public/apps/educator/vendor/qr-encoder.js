/**
 * Compact zero-dependency ISO/IEC 18004 byte-mode Level-L QR encoder (Versions 1–10) -> SVG string.
 * Reused verbatim from dev/learn/lesson-kit/starter-template.html.
 * © 2026 Starlight Studio, a 501(c)(3) nonprofit. All rights reserved.
 */
(function (root) {
  "use strict";

  var EXP = new Array(512), LOG = new Array(256);
  var x = 1;
  for (var i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
  for (i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  function gmul(a, b) { return a && b ? EXP[LOG[a] + LOG[b]] : 0; }
  function rsGen(deg) {
    var p = [1];
    for (var i = 0; i < deg; i++) {
      var np = new Array(p.length + 1).fill(0);
      for (var j = 0; j < p.length; j++) { np[j] ^= p[j]; np[j + 1] ^= gmul(p[j], EXP[i]); }
      p = np;
    }
    return p;
  }
  function rsRem(data, ecLen) {
    var gen = rsGen(ecLen), res = data.slice().concat(new Array(ecLen).fill(0));
    for (var i = 0; i < data.length; i++) {
      var f = res[i];
      if (!f) continue;
      for (var j = 0; j < gen.length; j++) res[i + j] ^= gmul(gen[j], f);
    }
    return res.slice(data.length);
  }
  // Level L: [version, dataCodewords, ecPerBlock, blocksG1, dcG1, blocksG2, dcG2, alignCenters]
  var VER = [
    [1, 19, 7, 1, 19, 0, 0, []],
    [2, 34, 10, 1, 34, 0, 0, [6, 18]],
    [3, 55, 15, 1, 55, 0, 0, [6, 22]],
    [4, 80, 20, 1, 80, 0, 0, [6, 26]],
    [5, 108, 26, 1, 108, 0, 0, [6, 30]],
    [6, 136, 18, 2, 68, 0, 0, [6, 34]],
    [7, 156, 20, 2, 78, 0, 0, [6, 22, 38]],
    [8, 194, 24, 2, 97, 0, 0, [6, 24, 42]],
    [9, 232, 30, 2, 116, 0, 0, [6, 26, 46]],
    [10, 274, 18, 2, 68, 2, 69, [6, 28, 50]]
  ];
  function utf8Bytes(str) {
    if (typeof TextEncoder !== "undefined") return Array.prototype.slice.call(new TextEncoder().encode(str));
    var out = [], enc = unescape(encodeURIComponent(str));
    for (var i = 0; i < enc.length; i++) out.push(enc.charCodeAt(i));
    return out;
  }
  function bchFormat(d) {
    var v = d << 10;
    for (var i = 14; i >= 10; i--) if ((v >> i) & 1) v ^= 0x537 << (i - 10);
    return ((d << 10) | v) ^ 0x5412;
  }
  function bchVersion(ver) {
    var v = ver << 12;
    for (var i = 17; i >= 12; i--) if ((v >> i) & 1) v ^= 0x1f25 << (i - 12);
    return (ver << 12) | v;
  }
  function encode(text) {
    var bytes = utf8Bytes(text);
    var spec = null;
    for (var i = 0; i < VER.length; i++) {
      var hdr = VER[i][0] <= 9 ? 12 : 20;
      if (bytes.length * 8 + hdr <= VER[i][1] * 8) { spec = VER[i]; break; }
    }
    if (!spec) return null;
    var ver = spec[0], totalDC = spec[1], ecLen = spec[2], b1 = spec[3], d1 = spec[4], b2 = spec[5], d2 = spec[6], align = spec[7];
    var bits = [];
    function pushBits(val, len) { for (var k = len - 1; k >= 0; k--) bits.push((val >> k) & 1); }
    pushBits(4, 4);
    pushBits(bytes.length, ver <= 9 ? 8 : 16);
    for (i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);
    var maxBits = totalDC * 8;
    var term = Math.min(4, maxBits - bits.length);
    for (i = 0; i < term; i++) bits.push(0);
    while (bits.length % 8) bits.push(0);
    var dc = [];
    for (i = 0; i < bits.length; i += 8) {
      var b = 0; for (var k = 0; k < 8; k++) b = (b << 1) | bits[i + k]; dc.push(b);
    }
    var pad = [0xec, 0x11], pi = 0;
    while (dc.length < totalDC) dc.push(pad[pi++ % 2]);
    var blocks = [], ecBlocks = [], off = 0;
    for (i = 0; i < b1; i++) { var bl = dc.slice(off, off + d1); off += d1; blocks.push(bl); ecBlocks.push(rsRem(bl, ecLen)); }
    for (i = 0; i < b2; i++) { bl = dc.slice(off, off + d2); off += d2; blocks.push(bl); ecBlocks.push(rsRem(bl, ecLen)); }
    var cw = [], maxD = Math.max(d1, d2);
    for (i = 0; i < maxD; i++) for (var j = 0; j < blocks.length; j++) if (i < blocks[j].length) cw.push(blocks[j][i]);
    for (i = 0; i < ecLen; i++) for (j = 0; j < ecBlocks.length; j++) cw.push(ecBlocks[j][i]);

    var sz = ver * 4 + 17;
    var mod = [], resv = [];
    for (var r = 0; r < sz; r++) { mod.push(new Array(sz).fill(0)); resv.push(new Array(sz).fill(false)); }
    function setM(rr, cc, v, lock) { mod[rr][cc] = v ? 1 : 0; if (lock) resv[rr][cc] = true; }
    function finder(r0, c0) {
      for (var dr = -1; dr <= 7; dr++) for (var dc2 = -1; dc2 <= 7; dc2++) {
        var rr = r0 + dr, cc = c0 + dc2;
        if (rr < 0 || cc < 0 || rr >= sz || cc >= sz) continue;
        var inSq = dr >= 0 && dr <= 6 && dc2 >= 0 && dc2 <= 6;
        var on = inSq && (dr === 0 || dr === 6 || dc2 === 0 || dc2 === 6 || (dr >= 2 && dr <= 4 && dc2 >= 2 && dc2 <= 4));
        setM(rr, cc, on ? 1 : 0, true);
      }
    }
    finder(0, 0); finder(0, sz - 7); finder(sz - 7, 0);
    for (i = 8; i < sz - 8; i++) { setM(6, i, i % 2 === 0 ? 1 : 0, true); setM(i, 6, i % 2 === 0 ? 1 : 0, true); }
    for (var ai = 0; ai < align.length; ai++) for (var aj = 0; aj < align.length; aj++) {
      var ar = align[ai], ac = align[aj];
      if ((ai === 0 && aj === 0) || (ai === 0 && aj === align.length - 1) || (ai === align.length - 1 && aj === 0)) continue;
      for (var dr = -2; dr <= 2; dr++) for (var dc2 = -2; dc2 <= 2; dc2++) {
        var on = Math.max(Math.abs(dr), Math.abs(dc2)) !== 1;
        setM(ar + dr, ac + dc2, on ? 1 : 0, true);
      }
    }
    setM(sz - 8, 8, 1, true);
    for (i = 0; i < 9; i++) { if (i !== 6) { resv[8][i] = true; resv[i][8] = true; } }
    for (i = 0; i < 8; i++) { resv[8][sz - 1 - i] = true; resv[sz - 1 - i][8] = true; }
    if (ver >= 7) {
      var vb = bchVersion(ver);
      for (i = 0; i < 18; i++) {
        var bit = (vb >> i) & 1;
        setM(Math.floor(i / 3), sz - 11 + (i % 3), bit, true);
        setM(sz - 11 + (i % 3), Math.floor(i / 3), bit, true);
      }
    }
    var bitIdx = 0, totalBits = cw.length * 8, up = true;
    for (var col = sz - 1; col >= 1; col -= 2) {
      if (col === 6) col--;
      for (var step = 0; step < sz; step++) {
        var rr = up ? sz - 1 - step : step;
        for (var dx = 0; dx < 2; dx++) {
          var cc = col - dx;
          if (resv[rr][cc]) continue;
          var v = 0;
          if (bitIdx < totalBits) v = (cw[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
          bitIdx++;
          if ((rr + cc) % 2 === 0) v ^= 1;
          mod[rr][cc] = v;
        }
      }
      up = !up;
    }
    var fb = bchFormat(8);
    for (i = 0; i < 15; i++) {
      var fbit = (fb >> i) & 1;
      if (i < 6) mod[i][8] = fbit;
      else if (i < 8) mod[i + 1][8] = fbit;
      else mod[sz - 15 + i][8] = fbit;
      if (i < 8) mod[8][sz - 1 - i] = fbit;
      else if (i < 9) mod[8][15 - i] = fbit;
      else mod[8][14 - i] = fbit;
    }
    return { size: sz, modules: mod, version: ver };
  }
  function toSVG(text, label) {
    var q = encode(text);
    if (!q) return null;
    var qz = 4, total = q.size + qz * 2, d = "";
    for (var r = 0; r < q.size; r++) for (var c = 0; c < q.size; c++) {
      if (q.modules[r][c]) d += "M" + (c + qz) + "," + (r + qz) + "h1v1h-1z";
    }
    var aria = String(label || "QR code").replace(/"/g, "&quot;");
    return {
      version: q.version,
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + total + " " + total + '" shape-rendering="crispEdges" role="img" aria-label="' + aria + '"><rect width="100%" height="100%" fill="#ffffff"/><path d="' + d + '" fill="#000000"/></svg>'
    };
  }

  var api = { encode: encode, toSVG: toSVG };
  root.StarlightQR = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
