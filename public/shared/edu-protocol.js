/**
 * Starlight EDU — Shared Protocol Module (edu-protocol.js)
 *
 * Published later at /shared/edu-protocol.js.
 * Used by Starlight Educator and Starlight Live.
 * WebCrypto only, zero external libraries. Works in browsers and Node 24.
 * © 2026 Jeff Groff. All rights reserved. Licensed exclusively to Starlight Studio.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.StarlightEduProtocol = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const PROTOCOL_VERSION = "edu-1";
  const WORDS_SALT = "starlight-edu-words-v1";
  const WORDS_ITERATIONS = 200000;
  const DT_INFO = "starlight-edu-dt-v1";
  const MAX_SEALED_BYTES = 512;
  const MAX_STATE_BYTES = 1024;
  const MAX_ITEM_BYTES = 921600; // 900 KB
  const MAX_DECK_BYTES = 10 * 1024 * 1024; // 10 MB
  const MAX_MESSAGE_CHARS = 200;
  const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // no I, L, O, U
  const QR_BASE_URL = "https://starlightstudio.cc/live/";

  // Four word lists, 64 short everyday child-friendly words each (no duplicates across lists).
  const COLORS = [
    "amber", "aqua", "beige", "berry", "black", "blue", "brass", "brick",
    "bright", "bronze", "brown", "cedar", "chalk", "clay", "clear", "cloud",
    "coal", "copper", "cream", "dark", "deep", "denim", "fair", "fern",
    "frost", "gold", "gray", "green", "hazel", "ice", "indigo", "ivory",
    "jade", "jet", "lilac", "linen", "light", "maple", "moss", "navy",
    "neon", "night", "opal", "orchid", "pale", "pearl", "pink", "purple",
    "red", "rose", "ruby", "rust", "sage", "sand", "shiny", "silver",
    "sky", "slate", "snow", "soft", "sunny", "tan", "teal", "white"
  ];

  const ANIMALS = [
    "alpaca", "ant", "badger", "bat", "bear", "beaver", "bee", "bird",
    "bison", "bobcat", "bunny", "camel", "cat", "chick", "clam", "crab",
    "crane", "crow", "deer", "dog", "dove", "duck", "eagle", "elk",
    "emu", "falcon", "ferret", "finch", "fish", "fox", "frog", "gecko",
    "goat", "goose", "gull", "hare", "hawk", "heron", "hippo", "horse",
    "jay", "koala", "lamb", "lark", "lemur", "llama", "loon", "lynx",
    "mole", "moose", "moth", "mouse", "newt", "otter", "owl", "panda",
    "parrot", "pig", "pony", "puffin", "puppy", "rabbit", "robin", "seal"
  ];

  const FOODS = [
    "apple", "bagel", "banana", "bean", "bread", "bun", "butter", "cake",
    "carrot", "celery", "cheese", "cherry", "chili", "chip", "cocoa", "cookie",
    "corn", "cupcake", "date", "donut", "egg", "fig", "flour", "fudge",
    "grape", "gravy", "honey", "jam", "jelly", "juice", "kiwi", "lemon",
    "lime", "mango", "melon", "milk", "mint", "muffin", "noodle", "oat",
    "olive", "onion", "orange", "pasta", "pea", "peach", "peanut", "pear",
    "pepper", "pickle", "pie", "pizza", "plum", "potato", "pretzel", "raisin",
    "rice", "roll", "salad", "soup", "taco", "toast", "waffle", "yogurt"
  ];

  const PLACES = [
    "attic", "barn", "bay", "beach", "bench", "bridge", "brook", "cabin",
    "camp", "canal", "canyon", "cape", "cave", "city", "cliff", "coast",
    "cove", "creek", "deck", "desert", "dock", "dune", "farm", "field",
    "forest", "fort", "garden", "gate", "grove", "harbor", "hill", "home",
    "hut", "island", "jungle", "lake", "lane", "lawn", "ledge", "marsh",
    "meadow", "mill", "mount", "park", "pass", "path", "peak", "pier",
    "plain", "pond", "porch", "port", "ridge", "river", "road", "rock",
    "room", "school", "shore", "spring", "street", "town", "trail", "valley"
  ];

  const WORD_LISTS = [COLORS, ANIMALS, FOODS, PLACES];

  function getCrypto() {
    const c = globalThis.crypto;
    if (!c || !c.subtle) throw new Error("WebCrypto is not available.");
    return c;
  }

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  function bytesToBase64Url(bytes) {
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let bin = "";
    for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
    const b64 = typeof btoa === "function" ? btoa(bin) : Buffer.from(arr).toString("base64");
    return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function base64UrlToBytes(str) {
    const b64 = String(str || "").replace(/-/g, "+").replace(/_/g, "/");
    const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
    const full = b64 + pad;
    if (typeof atob === "function") {
      const bin = atob(full);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return new Uint8Array(Buffer.from(full, "base64"));
  }

  function bytesToBase64(bytes) {
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let bin = "";
    for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
    return typeof btoa === "function" ? btoa(bin) : Buffer.from(arr).toString("base64");
  }

  function base64ToBytes(str) {
    const clean = String(str || "");
    if (!clean) return new Uint8Array(0);
    if (typeof atob === "function") {
      const bin = atob(clean);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return new Uint8Array(Buffer.from(clean, "base64"));
  }

  function bytesToHex(bytes) {
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let out = "";
    for (let i = 0; i < arr.length; i++) out += arr[i].toString(16).padStart(2, "0");
    return out;
  }

  function concatBytes(a, b) {
    const ua = a instanceof Uint8Array ? a : new Uint8Array(a);
    const ub = b instanceof Uint8Array ? b : new Uint8Array(b);
    const out = new Uint8Array(ua.length + ub.length);
    out.set(ua, 0);
    out.set(ub, ua.length);
    return out;
  }

  function normalizeMatchName(str) {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .replace(/\s+/g, " ")
      .toLowerCase();
  }

  function normalizeCardCode(input) {
    let s = String(input || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
    if (s.startsWith("SLCARD1")) s = s.slice(7);
    s = s.replace(/[IL]/g, "1").replace(/O/g, "0");
    if (s.length !== 10) return null;
    for (let i = 0; i < 10; i++) {
      if (CROCKFORD.indexOf(s[i]) === -1) return null;
    }
    return s;
  }

  function normalizeStudentCode(code) {
    return String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  }

  function generateSessionId() {
    const bytes = new Uint8Array(16);
    getCrypto().getRandomValues(bytes);
    return bytesToBase64Url(bytes);
  }

  function sessionIdToBytes(sessionId) {
    const bytes = base64UrlToBytes(sessionId);
    if (bytes.length !== 16) throw new Error("Session id must be 16 bytes.");
    return bytes;
  }

  function generateOwnerSecret() {
    const bytes = new Uint8Array(32);
    getCrypto().getRandomValues(bytes);
    return bytesToBase64Url(bytes);
  }

  async function sha256Bytes(data) {
    const buf = data instanceof Uint8Array ? data : encoder.encode(String(data));
    const digest = await getCrypto().subtle.digest("SHA-256", buf);
    return new Uint8Array(digest);
  }

  async function hashOwnerSecret(ownerSecret) {
    return bytesToHex(await sha256Bytes(String(ownerSecret || "")));
  }

  async function generateEcdhKeyPair() {
    return getCrypto().subtle.generateKey(
      { name: "ECDH", namedCurve: "P-256" },
      true,
      ["deriveBits"]
    );
  }

  async function exportPublicKeyRaw(publicKey) {
    const raw = await getCrypto().subtle.exportKey("raw", publicKey);
    return new Uint8Array(raw);
  }

  async function importPublicKeyRaw(rawBytes) {
    const bytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
    return getCrypto().subtle.importKey(
      "raw",
      bytes,
      { name: "ECDH", namedCurve: "P-256" },
      true,
      []
    );
  }

  async function generateAesKey() {
    return getCrypto().subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      true,
      ["encrypt", "decrypt"]
    );
  }

  async function exportAesKeyRaw(key) {
    return new Uint8Array(await getCrypto().subtle.exportKey("raw", key));
  }

  async function importAesKeyRaw(rawBytes) {
    const bytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
    return getCrypto().subtle.importKey(
      "raw",
      bytes,
      { name: "AES-GCM" },
      true,
      ["encrypt", "decrypt"]
    );
  }

  async function aesEncrypt(key, plaintextBytes) {
    const iv = new Uint8Array(12);
    getCrypto().getRandomValues(iv);
    const data = plaintextBytes instanceof Uint8Array ? plaintextBytes : encoder.encode(String(plaintextBytes));
    const ct = new Uint8Array(
      await getCrypto().subtle.encrypt({ name: "AES-GCM", iv }, key, data)
    );
    return concatBytes(iv, ct);
  }

  async function aesDecrypt(key, combinedBytes) {
    const buf = combinedBytes instanceof Uint8Array ? combinedBytes : new Uint8Array(combinedBytes);
    if (buf.length < 13) throw new Error("Ciphertext is too short.");
    const iv = buf.slice(0, 12);
    const ct = buf.slice(12);
    const pt = await getCrypto().subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
    return new Uint8Array(pt);
  }

  async function computeFingerprint(teacherPubBytes, sessionIdBytes) {
    const sid = sessionIdBytes instanceof Uint8Array ? sessionIdBytes : sessionIdToBytes(sessionIdBytes);
    return sha256Bytes(concatBytes(teacherPubBytes, sid));
  }

  function tagToWords(joinTag) {
    const tag = Number(joinTag) & 0xffffff;
    return [
      COLORS[(tag >>> 18) & 63],
      ANIMALS[(tag >>> 12) & 63],
      FOODS[(tag >>> 6) & 63],
      PLACES[tag & 63],
    ];
  }

  function wordsToTag(words) {
    if (!Array.isArray(words) || words.length !== 4) return null;
    const indices = [];
    for (let i = 0; i < 4; i++) {
      const idx = WORD_LISTS[i].indexOf(String(words[i] || "").toLowerCase().trim());
      if (idx === -1) return null;
      indices.push(idx);
    }
    return ((indices[0] << 18) | (indices[1] << 12) | (indices[2] << 6) | indices[3]) >>> 0;
  }

  async function computeWordsAndTag(fingerprintBytes) {
    const subtle = getCrypto().subtle;
    const baseKey = await subtle.importKey(
      "raw",
      fingerprintBytes,
      "PBKDF2",
      false,
      ["deriveBits"]
    );
    const bits = await subtle.deriveBits(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        salt: encoder.encode(WORDS_SALT),
        iterations: WORDS_ITERATIONS,
      },
      baseKey,
      24
    );
    const b = new Uint8Array(bits);
    const joinTag = ((b[0] << 16) | (b[1] << 8) | b[2]) >>> 0;
    return { joinTag, words: tagToWords(joinTag) };
  }

  function buildQrUrl(sessionId, fingerprintBytes) {
    return `${QR_BASE_URL}#s=${encodeURIComponent(sessionId)}&f=${encodeURIComponent(bytesToBase64Url(fingerprintBytes))}`;
  }

  function parseQrHash(hashOrUrl) {
    const raw = String(hashOrUrl || "");
    const hashIdx = raw.indexOf("#");
    const frag = hashIdx >= 0 ? raw.slice(hashIdx + 1) : raw;
    if (!frag) return null;
    const params = new URLSearchParams(frag);
    const s = params.get("s");
    const f = params.get("f");
    if (!s || !f) return null;
    if (!/^[A-Za-z0-9_-]{22}$/.test(s)) return null;
    try {
      const fBytes = base64UrlToBytes(f);
      if (fBytes.length !== 32) return null;
      return { sessionId: s, fingerprint: fBytes };
    } catch {
      return null;
    }
  }

  async function hmacSha256(keyBytes, messageBytes) {
    const subtle = getCrypto().subtle;
    const k = await subtle.importKey(
      "raw",
      keyBytes,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    return new Uint8Array(await subtle.sign("HMAC", k, messageBytes));
  }

  async function computeStudentCodeTag(studentCode, sessionId) {
    const norm = normalizeStudentCode(studentCode);
    const mac = await hmacSha256(encoder.encode(norm), encoder.encode(String(sessionId)));
    return bytesToHex(mac).slice(0, 4);
  }

  async function deriveDeviceTeacherKey(myPrivateKey, peerPublicKey, sessionIdBytes) {
    const subtle = getCrypto().subtle;
    const sid = sessionIdBytes instanceof Uint8Array ? sessionIdBytes : sessionIdToBytes(sessionIdBytes);
    const sharedBits = await subtle.deriveBits(
      { name: "ECDH", public: peerPublicKey },
      myPrivateKey,
      256
    );
    const hkdfKey = await subtle.importKey("raw", sharedBits, "HKDF", false, ["deriveKey"]);
    return subtle.deriveKey(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: sid,
        info: encoder.encode(DT_INFO),
      },
      hkdfKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  async function computeCardProof(cardSecret, sessionIdBytes, devicePubBytes) {
    const norm = normalizeCardCode(cardSecret);
    if (!norm) throw new Error("Invalid card code.");
    const sid = sessionIdBytes instanceof Uint8Array ? sessionIdBytes : sessionIdToBytes(sessionIdBytes);
    const msg = concatBytes(sid, devicePubBytes);
    const mac = await hmacSha256(encoder.encode(norm), msg);
    return bytesToBase64Url(mac);
  }

  async function sealJoinNote(dtKey, noteObj) {
    const clean = { v: 1 };
    if (noteObj && typeof noteObj.card === "string" && noteObj.card) {
      clean.card = noteObj.card;
    } else if (noteObj && typeof noteObj.codeName === "string" && noteObj.codeName.trim()) {
      clean.codeName = noteObj.codeName.trim().slice(0, 80);
    }
    const ct = await aesEncrypt(dtKey, encoder.encode(JSON.stringify(clean)));
    if (ct.length > MAX_SEALED_BYTES) {
      throw new Error("Sealed note exceeds 512 bytes.");
    }
    return ct;
  }

  async function openJoinNote(dtKey, sealedBytes) {
    const pt = await aesDecrypt(dtKey, sealedBytes);
    const parsed = JSON.parse(decoder.decode(pt));
    if (!parsed || parsed.v !== 1) throw new Error("Invalid join note version.");
    return parsed;
  }

  async function sealAdmitMessage(dtKey, admitObj) {
    const clean = {
      v: 1,
      sessionKey: String(admitObj.sessionKey),
      keyVersion: Number(admitObj.keyVersion),
      slot: Number(admitObj.slot),
      restore: Array.isArray(admitObj.restore) ? admitObj.restore : [],
    };
    return aesEncrypt(dtKey, encoder.encode(JSON.stringify(clean)));
  }

  async function openAdmitMessage(dtKey, admitBytes) {
    const pt = await aesDecrypt(dtKey, admitBytes);
    const parsed = JSON.parse(decoder.decode(pt));
    if (!parsed || parsed.v !== 1 || typeof parsed.sessionKey !== "string") {
      throw new Error("Invalid admit message.");
    }
    return parsed;
  }

  async function computeMatchWords(devicePubBytes) {
    const hash = await sha256Bytes(devicePubBytes);
    return [COLORS[hash[0] & 63], ANIMALS[hash[1] & 63]];
  }

  async function encryptState(sessionKey, stateObj) {
    const message = String((stateObj && stateObj.message) || "").slice(0, MAX_MESSAGE_CHARS);
    const clean = {
      v: 1,
      version: Number(stateObj.version),
      joining: Boolean(stateObj.joining),
      message,
    };
    if (Array.isArray(stateObj.sc)) {
      clean.sc = stateObj.sc;
    }
    if (typeof stateObj.cur === "string" || stateObj.cur === null) {
      if (stateObj.cur !== undefined) clean.cur = stateObj.cur;
    }
    const ct = await aesEncrypt(sessionKey, encoder.encode(JSON.stringify(clean)));
    if (ct.length > MAX_STATE_BYTES) {
      throw new Error("Encrypted state exceeds 1 KB.");
    }
    return ct;
  }

  async function decryptState(sessionKey, stateBytes) {
    const pt = await aesDecrypt(sessionKey, stateBytes);
    const parsed = JSON.parse(decoder.decode(pt));
    if (!parsed || parsed.v !== 1) throw new Error("Invalid state version.");
    return parsed;
  }

  function generateScreenId() {
    const bytes = new Uint8Array(6);
    getCrypto().getRandomValues(bytes);
    return bytesToBase64Url(bytes);
  }

  async function aesEncryptAad(key, plaintextBytes, aadText) {
    const iv = new Uint8Array(12);
    getCrypto().getRandomValues(iv);
    const data = plaintextBytes instanceof Uint8Array ? plaintextBytes : encoder.encode(String(plaintextBytes));
    const ct = new Uint8Array(
      await getCrypto().subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: encoder.encode(aadText) },
        key,
        data
      )
    );
    return concatBytes(iv, ct);
  }

  async function aesDecryptAad(key, combinedBytes, aadText) {
    const buf = combinedBytes instanceof Uint8Array ? combinedBytes : new Uint8Array(combinedBytes);
    if (buf.length < 13) throw new Error("Ciphertext is too short.");
    const iv = buf.slice(0, 12);
    const ct = buf.slice(12);
    const pt = await getCrypto().subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: encoder.encode(aadText) },
      key,
      ct
    );
    return new Uint8Array(pt);
  }

  async function encryptScreen(screenKey, sessionId, screenId, obj, parts) {
    const partList = Array.isArray(parts) ? parts : [];
    const normalizedParts = partList.map((p) => (p instanceof Uint8Array ? p : new Uint8Array(p)));
    let extraTotal = 0;
    const partLengths = normalizedParts.map((p) => {
      extraTotal += p.byteLength;
      return p.byteLength;
    });
    const headerObj = Object.assign({}, obj || {}, { parts: partLengths });
    const headerBytes = encoder.encode(JSON.stringify(headerObj));
    const framed = new Uint8Array(4 + headerBytes.length + extraTotal);
    const dv = new DataView(framed.buffer, framed.byteOffset, framed.byteLength);
    dv.setUint32(0, headerBytes.length, false);
    framed.set(headerBytes, 4);
    let offset = 4 + headerBytes.length;
    for (let i = 0; i < normalizedParts.length; i++) {
      framed.set(normalizedParts[i], offset);
      offset += normalizedParts[i].byteLength;
    }
    const aad = "starlight-edu-c1|" + String(sessionId) + "|" + String(screenId);
    const ct = await aesEncryptAad(screenKey, framed, aad);
    if (ct.length > MAX_ITEM_BYTES) {
      throw new Error("Encrypted screen exceeds 900 KB.");
    }
    return ct;
  }

  async function decryptScreen(screenKey, sessionId, screenId, ctBytes) {
    const aad = "starlight-edu-c1|" + String(sessionId) + "|" + String(screenId);
    const framed = await aesDecryptAad(screenKey, ctBytes, aad);
    if (framed.length < 4) throw new Error("Screen framing is too short.");
    const dv = new DataView(framed.buffer, framed.byteOffset, framed.byteLength);
    const headerLen = dv.getUint32(0, false);
    if (headerLen === 0 || 4 + headerLen > framed.length) {
      throw new Error("Invalid screen header length.");
    }
    const header = JSON.parse(decoder.decode(framed.slice(4, 4 + headerLen)));
    if (!header || typeof header !== "object" || !Array.isArray(header.parts)) {
      throw new Error("Invalid screen format (expected v2 parts list).");
    }
    const parts = [];
    let offset = 4 + headerLen;
    for (let i = 0; i < header.parts.length; i++) {
      const len = Number(header.parts[i]);
      if (!Number.isInteger(len) || len < 0 || offset + len > framed.length) {
        throw new Error("Invalid screen part length.");
      }
      parts.push(framed.slice(offset, offset + len));
      offset += len;
    }
    if (offset !== framed.length) {
      throw new Error("Screen framing has unexpected trailing bytes.");
    }
    return { screen: header, parts };
  }

  const ALLOWED_PAGE_TABS = { lesson: true, explore: true, lab: true, quiz: true };

  function isAllowedPagePath(path, origin) {
    if (typeof path !== "string") return false;
    const raw = path.trim();
    if (!raw || raw.startsWith("//") || raw.includes("\\")) return false;
    if (raw.includes("?") || raw.includes("#")) return false;
    if (!raw.startsWith("/")) return false;
    const baseOrigin = origin || (typeof location !== "undefined" && location.origin ? location.origin : "https://starlightstudio.cc");
    let u;
    try {
      u = new URL(raw, baseOrigin);
    } catch {
      return false;
    }
    if (u.origin !== baseOrigin) return false;
    if (u.search || u.hash) return false;
    if (!u.pathname.startsWith("/learn/") || !u.pathname.endsWith(".html")) return false;
    return true;
  }

  function buildPageUrl(path, tab, origin) {
    if (!isAllowedPagePath(path, origin)) return null;
    const baseOrigin = origin || (typeof location !== "undefined" && location.origin ? location.origin : "https://starlightstudio.cc");
    const u = new URL(path.trim(), baseOrigin);
    const cleanTab = typeof tab === "string" ? tab.trim().toLowerCase() : "";
    return u.href + (ALLOWED_PAGE_TABS[cleanTab] ? "#tab=" + cleanTab : "");
  }

  async function sealResponse(key, sessionId, screenId, joinIdOrAnon, header, extraBytes) {
    const headerBytes = encoder.encode(JSON.stringify(header || {}));
    const rawBytes = extraBytes
      ? (extraBytes instanceof Uint8Array ? extraBytes : new Uint8Array(extraBytes))
      : new Uint8Array(0);
    const framed = new Uint8Array(4 + headerBytes.length + rawBytes.length);
    const dv = new DataView(framed.buffer, framed.byteOffset, framed.byteLength);
    dv.setUint32(0, headerBytes.length, false);
    framed.set(headerBytes, 4);
    if (rawBytes.length > 0) framed.set(rawBytes, 4 + headerBytes.length);
    const who = joinIdOrAnon && joinIdOrAnon !== "anon" ? String(joinIdOrAnon) : "anon";
    const aad = "starlight-edu-r1|" + String(sessionId) + "|" + String(screenId) + "|" + who;
    const ct = await aesEncryptAad(key, framed, aad);
    if (ct.length > MAX_ITEM_BYTES) {
      throw new Error("Encrypted response exceeds 900 KB.");
    }
    return ct;
  }

  async function openResponse(key, sessionId, screenId, joinIdOrAnon, ctBytes) {
    const who = joinIdOrAnon && joinIdOrAnon !== "anon" ? String(joinIdOrAnon) : "anon";
    const aad = "starlight-edu-r1|" + String(sessionId) + "|" + String(screenId) + "|" + who;
    const framed = await aesDecryptAad(key, ctBytes, aad);
    if (framed.length < 4) throw new Error("Response framing is too short.");
    const dv = new DataView(framed.buffer, framed.byteOffset, framed.byteLength);
    const headerLen = dv.getUint32(0, false);
    if (4 + headerLen > framed.length) throw new Error("Invalid response header length.");
    const header = JSON.parse(decoder.decode(framed.slice(4, 4 + headerLen)));
    const bytes = framed.slice(4 + headerLen);
    return { header, bytes };
  }

  function stepDecimals(step) {
    const s = String(step);
    const eIdx = s.search(/[eE]/);
    if (eIdx !== -1) {
      const mant = s.slice(0, eIdx);
      const exp = Number(s.slice(eIdx + 1));
      const dot = mant.indexOf(".");
      const frac = dot === -1 ? 0 : mant.length - dot - 1;
      return Math.max(0, frac - exp);
    }
    const dot = s.indexOf(".");
    return dot === -1 ? 0 : s.length - dot - 1;
  }

  async function randomValues(screenKeyRaw, askId, slot, tryNo, vars) {
    const keyBytes = screenKeyRaw instanceof Uint8Array
      ? screenKeyRaw
      : base64UrlToBytes(screenKeyRaw);
    const out = {};
    const list = Array.isArray(vars) ? vars : [];
    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      if (!v || !v.name) continue;
      const min = Number(v.min);
      const max = Number(v.max);
      const step = Number(v.step) || 1;
      const msg = "starlight-edu-rv1|" + String(askId) + "|" + String(slot) + "|" + String(tryNo) + "|" + String(v.name);
      const mac = await hmacSha256(keyBytes, encoder.encode(msg));
      const dv = new DataView(mac.buffer, mac.byteOffset, mac.byteLength);
      const u = dv.getUint32(0, false);
      const count = Math.max(1, Math.round((max - min) / step) + 1);
      const raw = min + Math.floor((u / 4294967296) * count) * step;
      const dec = stepDecimals(step);
      out[v.name] = Number(raw.toFixed(Math.min(12, dec)));
    }
    return out;
  }

  async function shuffleOrder(screenKeyRaw, askId, slot, n) {
    const keyBytes = screenKeyRaw instanceof Uint8Array
      ? screenKeyRaw
      : base64UrlToBytes(screenKeyRaw);
    const arr = [];
    for (let i = 0; i < n; i++) arr.push(i);
    for (let i = n - 1; i > 0; i--) {
      const msg = "starlight-edu-sh1|" + String(askId) + "|" + String(slot) + "|" + String(i);
      const mac = await hmacSha256(keyBytes, encoder.encode(msg));
      const dv = new DataView(mac.buffer, mac.byteOffset, mac.byteLength);
      const u = dv.getUint32(0, false);
      const j = u % (i + 1);
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function equalBytes(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
    return diff === 0;
  }

  return {
    PROTOCOL_VERSION,
    WORDS_SALT,
    WORDS_ITERATIONS,
    DT_INFO,
    MAX_SEALED_BYTES,
    MAX_STATE_BYTES,
    MAX_ITEM_BYTES,
    MAX_DECK_BYTES,
    MAX_MESSAGE_CHARS,
    COLORS,
    ANIMALS,
    FOODS,
    PLACES,
    WORD_LISTS,
    QR_BASE_URL,
    bytesToBase64Url,
    base64UrlToBytes,
    bytesToBase64,
    base64ToBytes,
    bytesToHex,
    concatBytes,
    equalBytes,
    normalizeMatchName,
    normalizeCardCode,
    normalizeStudentCode,
    generateSessionId,
    sessionIdToBytes,
    generateOwnerSecret,
    generateScreenId,
    sha256Bytes,
    hashOwnerSecret,
    generateEcdhKeyPair,
    exportPublicKeyRaw,
    importPublicKeyRaw,
    generateAesKey,
    exportAesKeyRaw,
    importAesKeyRaw,
    aesEncrypt,
    aesDecrypt,
    computeFingerprint,
    tagToWords,
    wordsToTag,
    computeWordsAndTag,
    buildQrUrl,
    parseQrHash,
    computeStudentCodeTag,
    deriveDeviceTeacherKey,
    computeCardProof,
    sealJoinNote,
    openJoinNote,
    sealAdmitMessage,
    openAdmitMessage,
    computeMatchWords,
    encryptState,
    decryptState,
    encryptScreen,
    decryptScreen,
    isAllowedPagePath,
    buildPageUrl,
    ALLOWED_PAGE_TABS,
    sealResponse,
    openResponse,
    randomValues,
    shuffleOrder,
  };
});
