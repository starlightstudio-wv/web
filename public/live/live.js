/**
 * Starlight Live — Student live session client (live.js)
 * © 2026 Jeff Groff. All rights reserved. Licensed exclusively to Starlight Studio.
 */
(function () {
  "use strict";

  if (window.StarlightUpdates && typeof window.StarlightUpdates.start === "function") {
    window.StarlightUpdates.start({
      version: "starlight-live-v32",
      accent: "#86198f",
      message: "A new version is ready. Reload when you finish.",
      isBusy: function () {
        if (openPageOverlayEl && openPageOverlayEl.style.display !== "none") return true;
        // Only these screens can be interrupted. The ended screen may be offering unsent answers.
        return !["loading", "locked", "find", "notes"].includes(state.view);
      },
      canReload: function () { return true; }
    });
  } else if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(function () {});
  }

  var P = window.StarlightEduProtocol;
  var B = window.StarlightEduBlocks;
  var S = window.StarlightEduScreens;
  var SESSION_STORAGE_KEY = "sl_live_session_v1";
  var IDB_NAME = "starlight-live-db";
  var IDB_VERSION = 2;
  var IDB_STORE_DRAFTS = "drafts";
  var IDB_STORE_OUTBOX = "outbox";
  var IDB_STORE_NOTES = "notes";
  var MAX_NOTES_BYTES = 50 * 1024 * 1024; // 50 MB
  var HANDOFF_DB_NAME = "starlight-handoff";
  var HANDOFF_STORE_NAME = "outbox";
  var HANDIN_CHANNEL_NAME = "starlight-handin";
  var JOIN_MARK_KEY = "starlight-live-joined";
  var HANDOFF_KEEP_MS = 4 * 60 * 60 * 1000; // unsent work on this device is deleted after this
  var POLL_MS = 2000;
  var HEARTBEAT_INTERVAL_MS = 2 * 60 * 1000;
  var HEARTBEAT_VISIBILITY_MIN_MS = 60 * 1000;
  var TEACHER_DROPPED_MS = 3 * 60 * 1000;
  // One small drawing for each join word (edu-shared/word-pictures.js), as inline SVG.
  var WORD_PICTURES = window.StarlightWordPictures || {};
  function wordPicHtml(word, cls) {
    return WORD_PICTURES[word] ? '<span class="' + cls + '" aria-hidden="true">' + WORD_PICTURES[word] + "</span>" : "";
  }

  var state = {
    view: "loading", // locked | find | words | scan-session | who | card-scan | card-type | codename | waiting | in | removed | ended | reload | notes | note-view
    prevViewBeforeNotes: "find",
    errorMsg: "",
    wordStep: 0,
    wordSubstep: "group", // "group" | "word"
    pickedGroupIdx: 0,
    pickedWords: [],
    wordsRetryable: false,
    focusWordsHeading: false,
    sessionId: null,
    teacherPubBytes: null,
    deviceKeyPair: null,
    devicePubBytes: null,
    dtKey: null,
    sessionKey: null,
    keyVersion: 0,
    slot: 1,
    anonSlots: {}, // one random recipe number per anonymous screen, so its answers can be checked but not traced
    joinId: null,
    joinToken: null,
    matchNumber: "",
    teacherMessage: "",
    teacherSeenAt: 0,
    teacherDropped: false,
    connFails: 0,
    isOffline: false,
    lastStateVersion: 0,
    screens: [], // [[screenId, screenKeyB64Url, flags], ...]
    curScreenId: null,
    selectedScreenId: null,
    pendingCurScreenId: null,
    screenCache: {}, // screenId -> decrypted student screen object
    screenPartsCache: {}, // screenId -> array of Uint8Array raw parts
    drafts: {}, // "<screenId>:<askId>" -> answer draft
    submissionCounts: {}, // "<screenId>:<askId>" -> number
    submissionStatuses: {}, // "<screenId>:<askId>" -> status string
    submissionFeedback: {}, // "<screenId>:<askId>" -> feedback string
    submittedAnswers: {}, // "<screenId>:<partId>" -> { value, unit } for follow-through
    outboxItems: [], // durable unsent items for this session
    outboxTimer: null,
    heartbeatTimer: null,
    lastHeartbeatAt: 0,
    joinedAt: 0,
    cardCodeDraft: "",
    codeNameDraft: "",
    wantNewName: false,
    newNameDraft: "",
    pendingCardSecret: null,
    lastCardSecret: null,
    nameNotice: null,
    pickAnotherMode: false,
    pollTimer: null,
    scanHandle: null,
    scanActive: false,
    scanToken: 0,
    lastRenderedKey: "",
    openPage: null, // { screenId, block, url, title }
    notesList: [],
    selectedNote: null,
    confirmDeleteNoteId: null
  };

  var openPageOverlayEl = null;
  var openPageFrameEl = null;

  function eduBase() {
    var cfg = window.STARLIGHT_EDU_CONFIG || {};
    return String(cfg.eduApiBase || "https://edu.starlightstudio.cc").replace(/\/+$/, "");
  }

  function unlockUrl() {
    var cfg = window.STARLIGHT_LICENSE_CONFIG || {};
    return cfg.unlockUrl || "/unlock/";
  }

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
    });
  }

  function openLiveDb() {
    return new Promise(function (resolve, reject) {
      if (typeof indexedDB === "undefined") { resolve(null); return; }
      var req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE_DRAFTS)) db.createObjectStore(IDB_STORE_DRAFTS);
        if (!db.objectStoreNames.contains(IDB_STORE_OUTBOX)) db.createObjectStore(IDB_STORE_OUTBOX);
        if (!db.objectStoreNames.contains(IDB_STORE_NOTES)) db.createObjectStore(IDB_STORE_NOTES);
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  async function idbPut(storeName, key, value) {
    try {
      var db = await openLiveDb();
      if (!db) return;
      await new Promise(function (resolve, reject) {
        var tx = db.transaction(storeName, "readwrite");
        tx.objectStore(storeName).put(value, key);
        tx.oncomplete = resolve;
        tx.onerror = function () { reject(tx.error); };
      });
    } catch (_) {}
  }

  async function idbDelete(storeName, key) {
    try {
      var db = await openLiveDb();
      if (!db) return;
      await new Promise(function (resolve, reject) {
        var tx = db.transaction(storeName, "readwrite");
        tx.objectStore(storeName).delete(key);
        tx.oncomplete = resolve;
        tx.onerror = function () { reject(tx.error); };
      });
    } catch (_) {}
  }

  async function idbGetAllEntries(storeName) {
    try {
      var db = await openLiveDb();
      if (!db) return [];
      return await new Promise(function (resolve) {
        var tx = db.transaction(storeName, "readonly");
        var store = tx.objectStore(storeName);
        var out = [];
        var req = store.openCursor();
        req.onsuccess = function (e) {
          var cur = e.target.result;
          if (!cur) { resolve(out); return; }
          out.push({ key: cur.key, value: cur.value });
          cur.continue();
        };
        req.onerror = function () { resolve(out); };
      });
    } catch (_) {
      return [];
    }
  }

  function draftKey(screenId, askId) {
    return String(state.sessionId || "") + "|" + String(state.slot || 1) + "|" + String(screenId || "") + "|" + String(askId || "");
  }

  function localAskKey(screenId, askId) {
    return String(screenId || "") + ":" + String(askId || "");
  }

  async function loadDraftsForSession(sessionId) {
    state.drafts = {};
    var entries = await idbGetAllEntries(IDB_STORE_DRAFTS);
    var prefix = String(sessionId) + "|" + String(state.slot || 1) + "|";
    for (var i = 0; i < entries.length; i++) {
      var k = String(entries[i].key || "");
      if (k.indexOf(prefix) === 0) {
        var parts = k.slice(prefix.length).split("|");
        if (parts.length === 2) {
          state.drafts[localAskKey(parts[0], parts[1])] = entries[i].value;
        }
      }
    }
  }

  async function loadOutboxForSession(sessionId, pruneOther) {
    var entries = await idbGetAllEntries(IDB_STORE_OUTBOX);
    var items = [];
    for (var i = 0; i < entries.length; i++) {
      var v = entries[i].value;
      if (!v) continue;
      if (v.sessionId === sessionId) {
        if (state.joinId && v.joinId && v.joinId !== state.joinId) {
          if (pruneOther) await idbDelete(IDB_STORE_OUTBOX, entries[i].key);
          continue;
        }
        if (state.joinId && !v.joinId) {
          if (pruneOther) await idbDelete(IDB_STORE_OUTBOX, entries[i].key);
          continue;
        }
        items.push(v);
      }
    }
    state.outboxItems = items;
  }

  function syncKeepAwake() {
    if (window.StarlightKeepAwake && typeof window.StarlightKeepAwake.setActive === "function") {
      window.StarlightKeepAwake.setActive(state.view === "waiting" || state.view === "in");
    }
  }

  function isBrowserOffline() {
    return typeof navigator !== "undefined" && navigator.onLine === false;
  }

  function recordPollOk() {
    var wasOffline = Boolean(state.isOffline);
    state.connFails = 0;
    state.isOffline = false;
    return wasOffline;
  }

  function recordPollFail() {
    state.connFails = Number(state.connFails || 0) + 1;
    var nextOff = state.connFails >= 2 || isBrowserOffline();
    var changed = nextOff !== Boolean(state.isOffline);
    state.isOffline = nextOff;
    return changed;
  }

  function scheduleNextPoll(fn) {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    state.pollTimer = setTimeout(fn, POLL_MS);
  }

  function stopPolling() {
    if (state.pollTimer) {
      clearTimeout(state.pollTimer);
      state.pollTimer = null;
    }
  }

  function stopOutboxTimer() {
    if (state.outboxTimer) {
      clearTimeout(state.outboxTimer);
      state.outboxTimer = null;
    }
  }

  function stopScanner() {
    state.scanActive = false;
    state.scanToken++;
    if (state.scanHandle && typeof state.scanHandle.stop === "function") {
      state.scanHandle.stop();
    }
    state.scanHandle = null;
  }

  // Which join on this device is the newest, and when it was last used. handin.js reads it, to tell
  // a student who has no class open. It holds no name.
  function joinMark() {
    try { return JSON.parse(localStorage.getItem(JOIN_MARK_KEY) || "null"); } catch (_) { return null; }
  }
  function saveJoinMark() {
    try { localStorage.setItem(JOIN_MARK_KEY, JSON.stringify({ joinId: state.joinId, at: Date.now() })); } catch (_) {}
  }

  function clearSavedSession() {
    var mark = joinMark();
    if (mark && mark.joinId === state.joinId) {
      try { localStorage.removeItem(JOIN_MARK_KEY); } catch (_) {}
    }
    try { sessionStorage.removeItem(SESSION_STORAGE_KEY); } catch (_) {}
  }

  async function saveSessionState() {
    try {
      if (!state.sessionId || !state.joinId || !state.joinToken || !state.deviceKeyPair) return;
      var privJwk = await crypto.subtle.exportKey("jwk", state.deviceKeyPair.privateKey);
      var pubJwk = await crypto.subtle.exportKey("jwk", state.deviceKeyPair.publicKey);
      var data = {
        sessionId: state.sessionId,
        teacherPub: P.bytesToBase64(state.teacherPubBytes),
        devicePrivJwk: privJwk,
        devicePubJwk: pubJwk,
        devicePub: P.bytesToBase64(state.devicePubBytes),
        joinId: state.joinId,
        joinToken: state.joinToken,
        joinedAt: state.joinedAt,
        matchNumber: state.matchNumber,
        keyVersion: state.keyVersion,
        slot: state.slot,
        anonSlots: state.anonSlots,
        sessionKey: state.sessionKey ? P.bytesToBase64(await P.exportAesKeyRaw(state.sessionKey)) : null,
        view: state.view === "in" ? "in" : "waiting",
        // So a reload still shows what was already submitted.
        submissionCounts: state.submissionCounts,
        submissionFeedback: state.submissionFeedback,
        submittedAnswers: state.submittedAnswers
      };
      sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(data));
    } catch (_) {}
  }

  async function restoreSessionState() {
    try {
      var raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (!raw) return false;
      var data = JSON.parse(raw);
      if (!data || !data.sessionId || !data.joinId || !data.joinToken || !data.devicePrivJwk || !data.devicePubJwk) {
        return false;
      }
      var priv = await crypto.subtle.importKey("jwk", data.devicePrivJwk, { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
      var pub = await crypto.subtle.importKey("jwk", data.devicePubJwk, { name: "ECDH", namedCurve: "P-256" }, true, []);
      state.sessionId = data.sessionId;
      state.teacherPubBytes = P.base64ToBytes(data.teacherPub);
      state.deviceKeyPair = { privateKey: priv, publicKey: pub };
      state.devicePubBytes = P.base64ToBytes(data.devicePub);
      var teacherKey = await P.importPublicKeyRaw(state.teacherPubBytes);
      state.dtKey = await P.deriveDeviceTeacherKey(priv, teacherKey, P.sessionIdToBytes(state.sessionId));
      state.joinId = data.joinId;
      state.joinToken = data.joinToken;
      state.joinedAt = Number(data.joinedAt) || Date.now();
      state.matchNumber = (typeof data.matchNumber === "string" && /^\d{4}$/.test(data.matchNumber)) ? data.matchNumber : await P.computeMatchNumber(state.devicePubBytes);
      state.keyVersion = Number(data.keyVersion || 0);
      state.slot = Number(data.slot || 1);
      state.anonSlots = data.anonSlots || {};
      if (data.sessionKey) {
        state.sessionKey = await P.importAesKeyRaw(P.base64ToBytes(data.sessionKey));
      }
      if (data.submissionCounts && typeof data.submissionCounts === "object") {
        state.submissionCounts = data.submissionCounts;
        Object.keys(state.submissionCounts).forEach(function (k) {
          if (Number(state.submissionCounts[k]) > 0) state.submissionStatuses[k] = "Sent ✓";
        });
      }
      if (data.submissionFeedback && typeof data.submissionFeedback === "object") {
        state.submissionFeedback = data.submissionFeedback;
      }
      if (data.submittedAnswers && typeof data.submittedAnswers === "object") {
        state.submittedAnswers = data.submittedAnswers;
      }
      await loadDraftsForSession(state.sessionId);
      await loadOutboxForSession(state.sessionId);
      state.outboxItems.forEach(function (it) {
        var key = localAskKey(it.screenId, it.partId);
        state.submissionStatuses[key] = it.failed ? "Could not send. Tell your teacher." : "Waiting to send…";
      });
      state.view = data.view === "in" && state.sessionKey ? "in" : "waiting";
      return true;
    } catch (_) {
      clearSavedSession();
      return false;
    }
  }

  function resetToFind(msg) {
    stopPolling();
    stopOutboxTimer();
    stopScanner();
    clearSavedSession();
    state.sessionId = null;
    state.teacherPubBytes = null;
    state.deviceKeyPair = null;
    state.devicePubBytes = null;
    state.dtKey = null;
    state.sessionKey = null;
    state.keyVersion = 0;
    state.slot = 1;
    state.anonSlots = {};
    state.joinId = null;
    state.joinToken = null;
    state.matchNumber = "";
    state.lastHeartbeatAt = 0;
    state.teacherSeenAt = 0;
    state.teacherDropped = false;
    state.teacherMessage = "";
    state.lastStateVersion = 0;
    state.screens = [];
    state.curScreenId = null;
    state.selectedScreenId = null;
    state.pendingCurScreenId = null;
    state.screenCache = {};
    state.drafts = {};
    state.submissionCounts = {};
    state.submissionStatuses = {};
    state.submissionFeedback = {};
    state.submittedAnswers = {};
    state.outboxItems = [];
    state.wantNewName = false;
    state.newNameDraft = "";
    state.pendingCardSecret = null;
    state.lastCardSecret = null;
    state.nameNotice = null;
    state.pickAnotherMode = false;
    state.cardCodeDraft = "";
    state.codeNameDraft = "";
    state.pickedWords = [];
    state.wordStep = 0;
    state.errorMsg = msg || "";
    state.view = "find";
    state.lastRenderedKey = "";
    render();
  }

  async function eduFetch(path, opts) {
    var res = await fetch(eduBase() + path, opts || {});
    var data = await res.json().catch(function () { return {}; });
    return { ok: res.ok, status: res.status, data: data };
  }

  async function verifyHelloAndAdvance(sessionId, opts) {
    state.errorMsg = "";
    var resp = await eduFetch("/s/" + encodeURIComponent(sessionId) + "/hello");
    if (resp.status === 410) {
      state.view = "ended";
      clearSavedSession();
      render();
      return false;
    }
    if (!resp.ok) {
      if (opts && opts.expectedWords && (resp.status === 429 || resp.status >= 500)) throw { status: resp.status };
      state.errorMsg = resp.data.error || "Could not find that session.";
      render();
      return false;
    }
    var hello = resp.data;
    if (hello.protocol !== P.PROTOCOL_VERSION) {
      state.errorMsg = "Update needed. Tap to reload.";
      state.view = "reload";
      render();
      return false;
    }

    var teacherPubBytes = P.base64ToBytes(hello.teacherPub);
    var sidBytes = P.sessionIdToBytes(sessionId);
    var fp = await P.computeFingerprint(teacherPubBytes, sidBytes);

    if (opts && opts.expectedFingerprint) {
      if (!P.equalBytes(fp, opts.expectedFingerprint)) {
        state.errorMsg = "This link doesn't match. Scan the code on the board again.";
        state.view = "find";
        render();
        return false;
      }
    }

    if (opts && Array.isArray(opts.expectedWords)) {
      var res = await P.computeWordsAndTag(fp);
      var match = res.words.every(function (w, i) { return w === opts.expectedWords[i]; });
      if (!match) {
        return false;
      }
    }

    var licStatus = window.StarlightLicense ? window.StarlightLicense.getStatus() : {};
    var savedCode = licStatus.code || "";
    if (hello.anyLicense !== true && savedCode && licStatus.role === "student") {
      var myTag = await P.computeStudentCodeTag(savedCode, sessionId);
      if (myTag !== hello.studentTag) {
        state.errorMsg = "This session takes only your teacher's Student Code. Ask your teacher for it.";
        state.view = "find";
        render();
        return false;
      }
    }

    if (!hello.joining) {
      state.errorMsg = "Joining is closed right now. Ask your teacher to show the code again.";
      state.view = "find";
      render();
      return false;
    }

    state.sessionId = sessionId;
    state.teacherPubBytes = teacherPubBytes;
    state.view = "who";
    render();
    return true;
  }

  // Back to the word picker with a message. keepPicks leaves the three words and offers Try again.
  function showWordsAgain(message, keepPicks) {
    state.errorMsg = message;
    state.wordsRetryable = Boolean(keepPicks);
    if (!keepPicks) {
      state.pickedWords = [];
      state.wordStep = 0;
      state.wordSubstep = "group";
    }
    state.focusWordsHeading = true;
    state.view = "words";
    render();
  }

  async function findByWords() {
    var wrongWords = "Check the words on the board, and tap them in order.";
    var tag = P.wordsToTag(state.pickedWords);
    if (tag == null) return showWordsAgain(wrongWords, false);
    state.view = "checking";
    state.errorMsg = "";
    state.wordsRetryable = false;
    render();

    // Only a real "no match" clears the words. Any other trouble keeps them, with Try again.
    try {
      var resp = await eduFetch("/find?tag=" + encodeURIComponent(String(tag)));
      if (!resp.ok) throw { status: resp.status };
      var ids = Array.isArray(resp.data.sessions) ? resp.data.sessions : [];
      for (var i = 0; i < ids.length; i++) {
        var ok = await verifyHelloAndAdvance(ids[i], { expectedWords: state.pickedWords });
        if (ok) return;
        if (state.view === "reload" || state.errorMsg === "This session takes only your teacher's Student Code. Ask your teacher for it.") return;
      }
    } catch (err) {
      var status = err && err.status;
      return showWordsAgain(
        status === 429 ? "Too many tries right now. Wait a moment and try again."
          : status ? "Something went wrong. Wait a moment and try again."
            : "You seem to be offline. Check your connection and try again.", true);
    }
    showWordsAgain(wrongWords, false);
  }

  async function performJoin(noteObj) {
    state.errorMsg = "";
    state.view = "joining";
    state.sessionKey = null;
    state.lastTry = noteObj || {};
    render();

    try {
      var pair = await P.generateEcdhKeyPair();
      var devPubBytes = await P.exportPublicKeyRaw(pair.publicKey);
      var teacherKey = await P.importPublicKeyRaw(state.teacherPubBytes);
      var sidBytes = P.sessionIdToBytes(state.sessionId);
      var dtKey = await P.deriveDeviceTeacherKey(pair.privateKey, teacherKey, sidBytes);

      var sealedPayload = { v: 1 };
      state.nameNotice = null;
      if (noteObj && noteObj.cardSecret) {
        sealedPayload.card = await P.computeCardProof(noteObj.cardSecret, sidBytes, devPubBytes);
        var cleanedNew = noteObj.newName ? P.cleanNewCodeName(noteObj.newName) : "";
        if (cleanedNew) {
          sealedPayload.newName = cleanedNew;
          state.lastCardSecret = noteObj.cardSecret;
        } else {
          state.lastCardSecret = null;
        }
      } else if (noteObj && noteObj.codeName) {
        sealedPayload.codeName = noteObj.codeName;
        sealedPayload.ask = noteObj.ask;
        state.lastCardSecret = null;
      } else {
        state.lastCardSecret = null;
      }
      var sealedBytes = await P.sealJoinNote(dtKey, sealedPayload);

      var pass = "";
      try { pass = localStorage.getItem("sl_pass") || ""; } catch (_) {}
      if (!pass && window.StarlightLicense && window.StarlightLicense.getFreshPass) {
        var fresh = await window.StarlightLicense.getFreshPass();
        pass = fresh.pass;
      }

      var joinBody = function (p) {
        return {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            pass: p,
            devicePub: P.bytesToBase64(devPubBytes),
            sealed: P.bytesToBase64(sealedBytes)
          })
        };
      };
      var joinPath = "/s/" + encodeURIComponent(state.sessionId) + "/join";
      var resp = await eduFetch(joinPath, joinBody(pass));
      if (resp.status === 401 && window.StarlightLicense && window.StarlightLicense.getFreshPass) {
        var refreshed = await window.StarlightLicense.getFreshPass();
        resp = await eduFetch(joinPath, joinBody(refreshed.pass));
      }

      if (resp.status === 410) {
        state.view = "ended";
        render();
        return;
      }
      if (!resp.ok) {
        state.errorMsg = resp.data.error || "Could not join the session.";
        state.view = "who";
        render();
        return;
      }

      state.deviceKeyPair = pair;
      state.devicePubBytes = devPubBytes;
      state.dtKey = dtKey;
      state.joinId = resp.data.joinId;
      state.joinToken = resp.data.joinToken;
      state.matchNumber = await P.computeMatchNumber(devPubBytes);
      state.view = "joining";
      state.joinedAt = Date.now();
      saveJoinMark();
      await saveSessionState();
      render();
      pollMe();
    } catch (err) {
      state.errorMsg = err.message || "Could not join the session.";
      state.view = "who";
      render();
    }
  }

  function applyRestoreList(list) {
    if (!Array.isArray(list)) return;
    for (var i = 0; i < list.length; i++) {
      var entry = list[i];
      if (!entry || !entry.s || !entry.p) continue;
      var k = localAskKey(entry.s, entry.p);
      var n = Number(entry.n || 0);
      if (n > Number(state.submissionCounts[k] || 0)) {
        state.submissionCounts[k] = n;
        state.submissionStatuses[k] = "Sent ✓";
      }
    }
  }

  function stopHeartbeatLoop() {
    if (state.heartbeatTimer) {
      clearInterval(state.heartbeatTimer);
      state.heartbeatTimer = null;
    }
  }

  async function sendHeartbeat(force) {
    if (state.view !== "in" || !state.sessionId || !state.joinId || !state.joinToken) return;
    var now = Date.now();
    if (!force && state.lastHeartbeatAt > 0 && now - state.lastHeartbeatAt < HEARTBEAT_VISIBILITY_MIN_MS) {
      return;
    }
    try {
      var resp = await eduFetch("/s/" + encodeURIComponent(state.sessionId) + "/hb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ joinId: state.joinId, joinToken: state.joinToken })
      });
      if (resp.ok || resp.status === 429) {
        state.lastHeartbeatAt = Date.now();
        var mark = joinMark();
        if (mark && mark.joinId === state.joinId) saveJoinMark();
      } else if (resp.status === 403 && state.view === "in") {
        pollMe(); // Joined on another device, or removed: show that instead of a dead screen.
      }
    } catch (_) {}
  }

  function startHeartbeatLoop() {
    stopHeartbeatLoop();
    sendHeartbeat(false);
    state.heartbeatTimer = setInterval(function () {
      if (document.visibilityState === "hidden") return;
      sendHeartbeat(false);
    }, HEARTBEAT_INTERVAL_MS);
  }

  async function sendLeaveBestEffort() {
    if (!state.sessionId || !state.joinId || !state.joinToken) return;
    try {
      await eduFetch("/s/" + encodeURIComponent(state.sessionId) + "/leave", {
        method: "POST",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ joinId: state.joinId, joinToken: state.joinToken })
      });
    } catch (_) {}
  }

  async function pollMe() {
    stopPolling();
    if (!state.sessionId || !state.joinId || !state.joinToken) return;
    try {
      var resp = await eduFetch("/s/" + encodeURIComponent(state.sessionId) + "/me", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ joinId: state.joinId, joinToken: state.joinToken })
      });
      if (resp.status === 410) {
        stopHeartbeatLoop();
        state.lastCardSecret = null;
        state.pendingCardSecret = null;
        state.view = "ended";
        clearSavedSession();
        render();
        return;
      }
      if (resp.ok) {
        if (recordPollOk()) render();
        if (resp.data.status === "removed" || resp.data.status === "left") {
          stopHeartbeatLoop();
          state.lastCardSecret = null;
          state.pendingCardSecret = null;
          state.nameNotice = null;
          // Turned away before being let in: the teacher's page didn't recognize the code or name.
          state.view = resp.data.status === "left" ? "find" : state.sessionKey ? "removed" : "unknown";
          clearSavedSession();
          render();
          return;
        }
        // Most students are let in within a few seconds, so keep "Joining your class…" until then.
        if (resp.data.status === "waiting" && state.view !== "waiting" && Date.now() - state.joinedAt > 6000) {
          state.view = "waiting";
          render();
        }
        if (resp.data.status === "admitted" && resp.data.admit) {
          var admit = await P.openAdmitMessage(state.dtKey, P.base64ToBytes(resp.data.admit));
          state.sessionKey = await P.importAesKeyRaw(P.base64UrlToBytes(admit.sessionKey));
          state.keyVersion = Number(admit.keyVersion || resp.data.keyVersion || 1);
          state.slot = Number(admit.slot || 1);
          state.pendingCardSecret = null;
          if (admit.name && typeof admit.name === "object" && (admit.name.status === "set" || admit.name.status === "waiting" || admit.name.status === "taken")) {
            state.nameNotice = {
              status: admit.name.status,
              codeName: P.cleanNewCodeName(String(admit.name.codeName || ""))
            };
            if (admit.name.status !== "taken") state.lastCardSecret = null;
          } else {
            state.nameNotice = null;
            state.lastCardSecret = null;
          }
          applyRestoreList(admit.restore);
          await loadDraftsForSession(state.sessionId);
          await loadOutboxForSession(state.sessionId, true);
          state.view = "in";
          await saveSessionState();
          render();
          startHeartbeatLoop();
          flushOutbox();
          pollState();
          drainHandoffQueue();
          return;
        }
      } else if (resp.status === 0 || resp.status >= 500) {
        if (recordPollFail()) render();
      }
    } catch (_) {
      if (recordPollFail()) render();
    }
    scheduleNextPoll(pollMe);
  }

  function hasUnsubmittedDraftOnScreen(screenId) {
    if (!screenId) return false;
    var entry = state.screens.find(function (s) { return s[0] === screenId; });
    if (!entry || !(entry[2] & 1)) return false; // closed
    var screen = state.screenCache[screenId];
    if (!screen || !Array.isArray(screen.blocks)) return false;
    for (var i = 0; i < screen.blocks.length; i++) {
      var b = screen.blocks[i];
      if (!b || b.type !== "ask") continue;
      var parts = Array.isArray(b.parts) ? b.parts : [];
      for (var j = 0; j < parts.length; j++) {
        var p = parts[j];
        if (!p || !p.id) continue;
        var k = localAskKey(screenId, p.id);
        var d = state.drafts[k];
        if (!d) continue;
        var hasContent =
          (Array.isArray(d.choice) && d.choice.length > 0) ||
          (typeof d.value === "string" && d.value.trim() !== "") ||
          (typeof d.text === "string" && d.text.trim() !== "");
        if (hasContent && Number(state.submissionCounts[k] || 0) === 0) return true;
      }
    }
    return false;
  }

  async function fetchScreenContent(screenId, screenKeyB64Url) {
    if (state.screenCache[screenId]) return state.screenCache[screenId];
    try {
      var res = await fetch(
        eduBase() + "/s/" + encodeURIComponent(state.sessionId) + "/c/" + encodeURIComponent(screenId)
      );
      if (!res.ok) return null;
      var buf = new Uint8Array(await res.arrayBuffer());
      var key = await P.importAesKeyRaw(P.base64UrlToBytes(screenKeyB64Url));
      var dec = await P.decryptScreen(key, state.sessionId, screenId, buf);
      state.screenCache[screenId] = dec.screen;
      state.screenPartsCache[screenId] = dec.parts || [];
      return dec.screen;
    } catch (_) {
      return null;
    }
  }

  async function pollState() {
    stopPolling();
    if (!state.sessionId || !state.sessionKey) return;
    try {
      var resp = await eduFetch("/s/" + encodeURIComponent(state.sessionId) + "/state");
      if (resp.status === 410) {
        stopHeartbeatLoop();
        state.view = "ended";
        stopOutboxTimer();
        clearSavedSession();
        render();
        return;
      }
      if (resp.ok) {
        var clearedOffline = recordPollOk();
        var nextTeacherSeen = Number(resp.data.teacherSeenAt || 0);
        if (nextTeacherSeen > 0) {
          state.teacherSeenAt = nextTeacherSeen;
        }
        // Both times are the server's, so a wrong clock on this device can't show the banner.
        var serverNow = Number(resp.data.now || 0);
        var nextDropped = state.teacherSeenAt > 0 && serverNow - state.teacherSeenAt > TEACHER_DROPPED_MS;
        var droppedChanged = nextDropped !== state.teacherDropped;
        state.teacherDropped = nextDropped;
        var serverKeyVer = Number(resp.data.keyVersion || 1);
        if (serverKeyVer > state.keyVersion) {
          pollMe();
          return;
        }
        var stateChanged = droppedChanged || clearedOffline;
        if (resp.data.state && Number(resp.data.version || 0) >= state.lastStateVersion) {
          try {
            var dec = await P.decryptState(state.sessionKey, P.base64ToBytes(resp.data.state));
            var prevCur = state.curScreenId;
            var changed = false;

            if (Number(resp.data.version || 0) !== state.lastStateVersion) {
              state.lastStateVersion = Number(resp.data.version || 0);
            }
            var nextMsg = String(dec.message || "");
            if (nextMsg !== state.teacherMessage) {
              state.teacherMessage = nextMsg;
              changed = true;
            }
            var nextScreens = Array.isArray(dec.sc) ? dec.sc : [];
            if (JSON.stringify(nextScreens) !== JSON.stringify(state.screens)) {
              state.screens = nextScreens;
              changed = true;
            }
            var nextCur = typeof dec.cur === "string" ? dec.cur : null;
            if (nextCur !== prevCur) {
              state.curScreenId = nextCur;
              state.errorMsg = "";
              changed = true;
              if (nextCur) {
                var selectedStillShown = state.selectedScreenId && nextScreens.some(function (s) { return s[0] === state.selectedScreenId; });
                if (!selectedStillShown || !hasUnsubmittedDraftOnScreen(state.selectedScreenId)) {
                  state.selectedScreenId = nextCur;
                  state.pendingCurScreenId = null;
                } else {
                  state.pendingCurScreenId = nextCur;
                }
              }
            }

            if (nextScreens.length > 0 && !state.selectedScreenId) {
              state.selectedScreenId = nextCur || nextScreens[0][0];
              changed = true;
            }
            if (state.selectedScreenId && !nextScreens.some(function (s) { return s[0] === state.selectedScreenId; })) {
              state.selectedScreenId = nextScreens.length > 0 ? (nextCur || nextScreens[0][0]) : null;
              state.pendingCurScreenId = null;
              changed = true;
            }

            for (var i = 0; i < nextScreens.length; i++) {
              var sEntry = nextScreens[i];
              if (!state.screenCache[sEntry[0]]) {
                await fetchScreenContent(sEntry[0], sEntry[1]);
                changed = true;
              }
            }

            if (changed) {
              stateChanged = true;
            }
          } catch (_) {}
        }
        if (stateChanged) {
          render();
          drainHandoffQueue();
        }
      } else if (resp.status === 0 || resp.status >= 500) {
        if (recordPollFail()) render();
      }
    } catch (_) {
      if (recordPollFail()) render();
    }
    scheduleNextPoll(pollState);
  }

  async function flushOutbox(retryMs) {
    // One send loop at a time; a Submit during a send runs the loop again afterward.
    if (state.outboxFlushing) { state.outboxFlushAgain = true; return; }
    state.outboxFlushing = true;
    try {
      await flushOutboxOnce(retryMs);
    } finally {
      state.outboxFlushing = false;
    }
    if (state.outboxFlushAgain) {
      state.outboxFlushAgain = false;
      flushOutbox();
    }
  }

  async function flushOutboxOnce(retryMs) {
    stopOutboxTimer();
    if (!state.sessionId || !state.joinId || !state.joinToken || state.outboxItems.length === 0) return;

    var remaining = [];
    var needRetry = false;
    for (var i = 0; i < state.outboxItems.length; i++) {
      var item = state.outboxItems[i];
      if (!item || item.sessionId !== state.sessionId || (item.joinId && item.joinId !== state.joinId)) continue;
      if (item.failed) { remaining.push(item); continue; }
      var k = localAskKey(item.screenId, item.partId);
      try {
        var payload = {
          joinId: state.joinId,
          joinToken: state.joinToken,
          screenId: item.screenId,
          anon: Boolean(item.anon),
          ct: item.ct,
        };
        if (item.anon && item.epk) payload.epk = item.epk;
        if (item.anon && item.rid) payload.rid = item.rid;
        var resp = await eduFetch("/s/" + encodeURIComponent(state.sessionId) + "/r", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (resp.status === 410) {
          remaining.push(item);
          for (var j = i + 1; j < state.outboxItems.length; j++) remaining.push(state.outboxItems[j]);
          state.outboxItems = remaining;
          state.view = "ended";
          clearSavedSession();
          render();
          return;
        }
        if (resp.ok || resp.status === 409) {
          await idbDelete(IDB_STORE_OUTBOX, item.id);
          state.submissionStatuses[k] = resp.ok ? "Sent ✓" : "Not sent. You already answered this poll.";
        } else if (resp.status === 400 || resp.status === 403 || resp.status === 404) {
          // Retrying can't fix these. Keep the answer for the save-a-file offer.
          item.failed = true;
          await idbPut(IDB_STORE_OUTBOX, item.id, item);
          remaining.push(item);
          state.submissionStatuses[k] = "Could not send. Tell your teacher.";
        } else {
          remaining.push(item);
          needRetry = true;
        }
      } catch (_) {
        remaining.push(item);
        needRetry = true;
      }
    }

    state.outboxItems = remaining;
    renderCurrentScreenIfNeeded();
    if (needRetry) {
      var nextWait = retryMs ? Math.min(30000, retryMs * 2) : 2000;
      state.outboxTimer = setTimeout(function () { flushOutbox(nextWait); }, nextWait);
    }
  }

  function anonSlotFor(screenId) {
    if (!state.anonSlots[screenId]) {
      state.anonSlots[screenId] = crypto.getRandomValues(new Uint32Array(1))[0] + 1;
      saveSessionState(); // A reload keeps the same numbers.
    }
    return state.anonSlots[screenId];
  }

  async function submitAnswer(screenId, screenEntry, partId, answer, meta) {
    var anon = Boolean(screenEntry[2] & 2);
    var k = localAskKey(screenId, partId);
    if (meta && meta.part && meta.part.kind === "number" && answer && Number.isFinite(Number(answer.value))) {
      state.submittedAnswers[k] = {
        value: Number(answer.value),
        unit: typeof answer.unit === "string" ? answer.unit : "",
      };
    }
    var subBytes = new Uint8Array(8);
    crypto.getRandomValues(subBytes);
    var header = {
      part: partId,
      try: meta.tryNo || 1,
      at: state.lastStateVersion,
      sub: P.bytesToBase64Url(subBytes),
      answer: answer,
    };
    if (meta && meta.earlier && typeof meta.earlier === "object" && Object.keys(meta.earlier).length > 0) {
      header.earlier = meta.earlier;
    }
    // Different numbers on an anonymous screen: send the recipe number, so Educator can work out the same ones.
    var numbersSpec = (meta && meta.ask && meta.ask.numbers) || {};
    if (anon && Array.isArray(numbersSpec.vars) && numbersSpec.vars.length && !numbersSpec.same) {
      header.slot = anonSlotFor(screenId);
    }
    var rawTrailer = null;
    if (meta && meta.attach && meta.attach.bytes) {
      rawTrailer = meta.attach.bytes;
      header.attach = {
        kind: String(meta.attach.kind || "photo"),
        type: String(meta.attach.type || "application/octet-stream"),
        name: String(meta.attach.name || "attachment"),
        size: rawTrailer.length,
      };
      if (Number.isInteger(meta.attach.receiptBytes) && meta.attach.receiptBytes >= 1) {
        header.attach.receiptBytes = meta.attach.receiptBytes;
      }
      if (meta.attach.photoName) {
        header.attach.photoName = String(meta.attach.photoName);
      }
    }

    // Check the size first: sealing stops with an error when an item is over the limit.
    var maxBytes = (P && P.MAX_ITEM_BYTES) || 921600;
    var tooBig = (rawTrailer ? rawTrailer.length : 0) + new TextEncoder().encode(JSON.stringify(header)).length + 64 > maxBytes;
    var ctBytes;
    var epkB64 = null;
    if (tooBig) {
      ctBytes = null;
    } else if (anon) {
      var epkPair = await P.generateEcdhKeyPair();
      var epkRaw = await P.exportPublicKeyRaw(epkPair.publicKey);
      var teacherKey = await P.importPublicKeyRaw(state.teacherPubBytes);
      var anonKey = await P.deriveDeviceTeacherKey(epkPair.privateKey, teacherKey, P.sessionIdToBytes(state.sessionId));
      ctBytes = await P.sealResponse(anonKey, state.sessionId, screenId, "anon", header, rawTrailer);
      epkB64 = P.bytesToBase64(epkRaw);
    } else {
      ctBytes = await P.sealResponse(state.dtKey, state.sessionId, screenId, state.joinId, header, rawTrailer);
    }

    if (tooBig) {
      if (meta && typeof meta.onTooBig === "function") meta.onTooBig();
      state.submissionStatuses[k] = (meta && meta.attach && meta.attach.kind === "pdf")
        ? "This PDF is too big to send here. Ask your teacher for another way to hand it in."
        : "This file is too big to send here.";
      renderCurrentScreenIfNeeded();
      return false;
    }

    var outboxItem = {
      id: P.bytesToBase64Url(subBytes),
      sessionId: state.sessionId,
      joinId: state.joinId,
      screenId: screenId,
      partId: partId,
      anon: anon,
      ct: P.bytesToBase64(ctBytes),
      epk: epkB64,
    };
    // Lets the server spot a retry. It isn't in the answer, so it can't link the answer to this device.
    if (anon) outboxItem.rid = P.bytesToBase64Url(crypto.getRandomValues(new Uint8Array(8)));

    await idbPut(IDB_STORE_OUTBOX, outboxItem.id, outboxItem);
    state.outboxItems.push(outboxItem);
    state.submissionCounts[k] = Number(state.submissionCounts[k] || 0) + 1;
    state.submissionStatuses[k] = "Waiting to send…";
    saveSessionState();

    if (meta.part && meta.part.feedback && S && typeof S.grade === "function") {
      var res = S.grade(meta.part, answer, meta.values, window.StarlightEduBlocks.gradeContext(meta.ask && meta.ask.parts, meta.part, meta.values, meta.earlier));
      if (res) {
        if (res.correct !== null) state.submissionFeedback[k] = res.correct ? "Correct ✓" : "Not quite."; // Null: no right answer was marked.
      }
    }

    // Clear draft after submit
    delete state.drafts[k];
    await idbDelete(IDB_STORE_DRAFTS, draftKey(screenId, partId));
    if (state.pendingCurScreenId && !hasUnsubmittedDraftOnScreen(state.selectedScreenId)) {
      state.pendingCurScreenId = null;
    }

    renderCurrentScreenIfNeeded();
    flushOutbox();
    return true;
  }

  // ---- Lesson hand-in via starlight-handoff IndexedDB + BroadcastChannel ----
  var handinChannel = null;
  var handinDraining = false;

  function openHandoffDb() {
    return new Promise(function (resolve) {
      if (typeof indexedDB === "undefined") { resolve(null); return; }
      try {
        var req = indexedDB.open(HANDOFF_DB_NAME, 1);
        req.onupgradeneeded = function () {
          var db = req.result;
          if (!db.objectStoreNames.contains(HANDOFF_STORE_NAME)) {
            db.createObjectStore(HANDOFF_STORE_NAME);
          }
        };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { resolve(null); };
      } catch (_) {
        resolve(null);
      }
    });
  }

  async function listHandoffEntries() {
    var db = await openHandoffDb();
    if (!db) return [];
    return await new Promise(function (resolve) {
      try {
        var tx = db.transaction(HANDOFF_STORE_NAME, "readonly");
        var store = tx.objectStore(HANDOFF_STORE_NAME);
        var out = [];
        var req = store.openCursor();
        req.onsuccess = function (e) {
          var cur = e.target.result;
          if (!cur) { resolve(out); return; }
          out.push({ key: cur.key, value: cur.value });
          cur.continue();
        };
        req.onerror = function () { resolve(out); };
      } catch (_) {
        resolve([]);
      }
    });
  }

  async function deleteHandoffEntry(key) {
    var db = await openHandoffDb();
    if (!db) return;
    await new Promise(function (resolve) {
      try {
        var tx = db.transaction(HANDOFF_STORE_NAME, "readwrite");
        tx.objectStore(HANDOFF_STORE_NAME).delete(key);
        tx.oncomplete = resolve;
        tx.onerror = resolve;
      } catch (_) {
        resolve();
      }
    });
  }

  function findOpenReceiptTarget(receiptLesson) {
    if (!Array.isArray(state.screens) || state.screens.length === 0) return null;
    var ordered = [];
    if (state.curScreenId) {
      var curEntry = state.screens.find(function (s) { return s[0] === state.curScreenId; });
      if (curEntry) ordered.push(curEntry);
    }
    for (var i = state.screens.length - 1; i >= 0; i--) {
      var e = state.screens[i];
      if (!ordered.some(function (x) { return x[0] === e[0]; })) ordered.push(e);
    }

    var fallback = null;
    for (var oi = 0; oi < ordered.length; oi++) {
      var entry = ordered[oi];
      if (!(entry[2] & 1)) continue;
      var scr = state.screenCache[entry[0]];
      if (!scr || !Array.isArray(scr.blocks)) continue;
      for (var bi = 0; bi < scr.blocks.length; bi++) {
        var b = scr.blocks[bi];
        if (!b || b.type !== "ask") continue;
        var parts = Array.isArray(b.parts) ? b.parts : [];
        for (var pi = 0; pi < parts.length; pi++) {
          var part = parts[pi];
          if (!part) continue;
          var def = B && B.getPartKindDef(part.kind);
          if (!def || typeof def.acceptsReceipt !== "function") continue;
          var match = def.acceptsReceipt(part, receiptLesson);
          if (match === "exact") {
            return { screenId: entry[0], screenEntry: entry, ask: b, part: part, partId: part.id };
          }
          if (match === "fallback" && !fallback) {
            fallback = { screenId: entry[0], screenEntry: entry, ask: b, part: part, partId: part.id };
          }
        }
      }
    }
    return fallback;
  }

  var recentHandins = [];

  function rememberHandin(id, status, hasPhoto) {
    if (!id) return;
    var idx = recentHandins.findIndex(function (r) { return r.id === id; });
    if (idx !== -1) recentHandins.splice(idx, 1);
    recentHandins.push({ id: id, status: status, photo: Boolean(hasPhoto) });
    if (recentHandins.length > 20) recentHandins.shift();
  }

  function recallHandin(id) {
    if (!id) return null;
    for (var i = recentHandins.length - 1; i >= 0; i--) {
      if (recentHandins[i].id === id) return recentHandins[i];
    }
    return null;
  }

  function replyHandin(id, status, hasPhoto) {
    if (!id || !handinChannel) return;
    try {
      var msg = { type: "handin-reply", id: id, status: status };
      if (hasPhoto) msg.photo = true;
      handinChannel.postMessage(msg);
    } catch (_) {}
  }

  async function submitHandin(receipt, photo) {
    if (state.view !== "in" || !state.sessionKey) {
      return { status: "not-joined", photo: false };
    }
    var target = findOpenReceiptTarget((receipt && receipt.lesson) || null);
    if (!target) {
      return { status: "not-collecting", photo: false };
    }
    var jsonBytes = new TextEncoder().encode(JSON.stringify(receipt));
    var attach = {
      kind: "receipt",
      type: "application/json",
      name: String((receipt && receipt.lesson) || "lesson") + "-receipt.json",
      size: jsonBytes.length,
      bytes: jsonBytes,
    };
    var hasPhoto = false;
    if (photo && photo.bytes) {
      var pBytes = photo.bytes instanceof Uint8Array
        ? photo.bytes
        : (ArrayBuffer.isView(photo.bytes)
          ? new Uint8Array(photo.bytes.buffer, photo.bytes.byteOffset, photo.bytes.byteLength)
          : new Uint8Array(photo.bytes));
      var isJpeg = (B && typeof B.isJpegHeader === "function")
        ? B.isJpegHeader(pBytes)
        : (pBytes.length >= 3 && pBytes[0] === 0xff && pBytes[1] === 0xd8 && pBytes[2] === 0xff);
      if (isJpeg) {
        var combined = new Uint8Array(jsonBytes.length + pBytes.length);
        combined.set(jsonBytes, 0);
        combined.set(pBytes, jsonBytes.length);
        attach.bytes = combined;
        attach.size = combined.length;
        attach.receiptBytes = jsonBytes.length;
        attach.photoName = String(photo.name || "photo.jpg");
        hasPhoto = true;
      }
    }
    var k = localAskKey(target.screenId, target.partId);
    var tryNo = Number(state.submissionCounts[k] || 0) + 1;
    var tooBig = false;
    var ok = await submitAnswer(target.screenId, target.screenEntry, target.partId, {}, {
      ask: target.ask,
      part: target.part,
      values: {},
      tryNo: tryNo,
      attach: attach,
      onTooBig: function () { tooBig = true; }
    });
    if (tooBig) return { status: "too-big", photo: false };
    if (ok) return { status: "sent", photo: hasPhoto };
    return { status: "waiting", photo: false };
  }

  var handinPendingTriggers = [];

  async function drainHandoffQueue(triggerId) {
    // One drain at a time; a hand-in that arrives during a drain gets its own pass afterward.
    if (handinDraining) { handinPendingTriggers.push(triggerId || null); return; }
    handinDraining = true;
    try {
      // On a shared device, never send work that was saved before this student joined. It may be someone else's.
      var joined = state.view === "in" && Boolean(state.sessionKey);
      var mark = joinMark();
      if (joined && mark && mark.joinId !== state.joinId) return; // someone joined in a newer tab
      var oldest = Math.max(joined ? state.joinedAt : 0, Date.now() - HANDOFF_KEEP_MS);
      var entries = [];
      var saved = await listHandoffEntries();
      for (var n = 0; n < saved.length; n++) {
        if (Number(saved[n].value && saved[n].value.createdAt) >= oldest) entries.push(saved[n]);
        else await deleteHandoffEntry(saved[n].key);
      }
      if (!joined) {
        if (triggerId) replyHandin(triggerId, "not-joined", false);
        return;
      }
      saveJoinMark();
      if (entries.length === 0) {
        if (triggerId) {
          var cached = recallHandin(triggerId);
          if (cached) {
            replyHandin(triggerId, cached.status, cached.photo);
          } else {
            var t = findOpenReceiptTarget(null);
            replyHandin(triggerId, t ? "sent" : "not-collecting", false);
          }
        }
        return;
      }
      // Already sent by an earlier pass, while another hand-in is still waiting.
      var earlier = recallHandin(triggerId);
      if (earlier) replyHandin(triggerId, earlier.status, earlier.photo);
      for (var i = 0; i < entries.length; i++) {
        var item = entries[i].value;
        var recId = (item && item.id) || String(entries[i].key);
        var receipt = item && item.receipt ? item.receipt : null;
        if (!receipt || typeof receipt !== "object") {
          await deleteHandoffEntry(entries[i].key);
          continue;
        }
        var res = await submitHandin(receipt, item && item.photo ? item.photo : null);
        if (res.status === "sent" || res.status === "too-big") {
          await deleteHandoffEntry(entries[i].key);
          rememberHandin(recId, res.status, res.photo);
          replyHandin(recId, res.status, res.photo);
        } else if (recId === triggerId) {
          replyHandin(recId, res.status, false);
        }
      }
    } finally {
      handinDraining = false;
    }
    if (handinPendingTriggers.length > 0) {
      var next = handinPendingTriggers.shift();
      drainHandoffQueue(next);
    }
  }

  function setupHandinListener() {
    if (typeof BroadcastChannel === "undefined") return;
    try {
      handinChannel = new BroadcastChannel(HANDIN_CHANNEL_NAME);
      handinChannel.addEventListener("message", function (ev) {
        var data = ev && ev.data ? ev.data : null;
        if (!data || data.type !== "handin" || !data.id) return;
        drainHandoffQueue(data.id);
      });
    } catch (_) {}
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible") drainHandoffQueue();
    });
  }

  // ---- Framed lesson / sim page view (Round 4A-3) ----
  function syncPageOverlayBanner() {
    if (!openPageOverlayEl) return;
    var banner = openPageOverlayEl.querySelector(".live-page-banner");
    if (!banner) return;
    if (state.view === "ended") {
      banner.textContent = "This session has ended";
      banner.style.display = "";
    } else if (state.pendingCurScreenId) {
      banner.textContent = "New from your teacher";
      banner.style.display = "";
    } else {
      banner.textContent = "";
      banner.style.display = "none";
    }
  }

  function destroyPageOverlay() {
    if (openPageOverlayEl) {
      try { openPageOverlayEl.remove(); } catch (_) {}
    }
    openPageOverlayEl = null;
    openPageFrameEl = null;
    state.openPage = null;
  }

  function hidePageOverlay() {
    if (openPageOverlayEl) openPageOverlayEl.style.display = "none";
  }

  function openPageFrame(screenId, block) {
    var url = P.buildPageUrl(block.path, block.tab, window.location.origin);
    if (!url) {
      state.errorMsg = "This page can't open here.";
      render();
      return;
    }
    if (state.openPage && state.openPage.screenId === screenId && state.openPage.url === url && openPageOverlayEl) {
      openPageOverlayEl.style.display = "flex";
      syncPageOverlayBanner();
      return;
    }
    destroyPageOverlay();
    if (S && typeof S.stopReadAloud === "function") S.stopReadAloud();

    var overlay = document.createElement("div");
    overlay.id = "live-page-overlay";
    overlay.className = "live-page-overlay";

    var backBtn = document.createElement("button");
    backBtn.type = "button";
    backBtn.className = "live-page-back-btn";
    backBtn.textContent = "\u25C2 Class";
    backBtn.setAttribute("aria-label", "Back to class");
    backBtn.addEventListener("click", function () { hidePageOverlay(); });

    var banner = document.createElement("span");
    banner.className = "live-page-banner";
    banner.style.display = "none";

    var frame = document.createElement("iframe");
    frame.className = "live-page-frame";
    frame.src = url;
    frame.title = String(block.title || "Lesson");
    frame.setAttribute("referrerpolicy", "same-origin");
    frame.setAttribute("allow", "fullscreen");

    frame.addEventListener("load", function () {
      try {
        var loc = frame.contentWindow && frame.contentWindow.location;
        if (!loc || loc.origin !== window.location.origin) {
          throw new Error("cross-origin");
        }
        var pathname = loc.pathname || "";
        if (!P.isAllowedPagePath(pathname, window.location.origin)) {
          throw new Error("disallowed-path");
        }
      } catch (err) {
        destroyPageOverlay();
        state.errorMsg = (err && err.message === "disallowed-path")
          ? "That link leaves the lesson, so the lesson closed."
          : "This page can't open here.";
        render();
      }
    });

    overlay.appendChild(banner);
    overlay.appendChild(frame);
    overlay.appendChild(backBtn);
    document.body.appendChild(overlay);

    openPageOverlayEl = overlay;
    openPageFrameEl = frame;
    state.openPage = { screenId: screenId, block: block, url: url, title: String(block.title || "Lesson") };
    syncPageOverlayBanner();
  }

  async function handleFramedHandinMessage(ev) {
    if (!ev || ev.origin !== window.location.origin) return;
    if (!openPageFrameEl || ev.source !== openPageFrameEl.contentWindow) return;
    var data = ev.data;
    if (!data || data.type !== "starlight-handin" || !data.id || !data.receipt || typeof data.receipt !== "object") return;
    var reply = function (status, hasPhoto) {
      try {
        var msg = { type: "starlight-handin-reply", id: data.id, status: status };
        if (hasPhoto) msg.photo = true;
        ev.source.postMessage(msg, window.location.origin);
      } catch (_) {}
    };
    var res = await submitHandin(data.receipt, data.photo || null);
    if (res.status === "sent" || res.status === "too-big") {
      rememberHandin(data.id, res.status, res.photo);
    }
    reply(res.status, res.photo);
  }

  // ---- Class notes (Round 4A-4) ----
  function buildNoteFromScreen(screen, parts, meta) {
    var srcBlocks = Array.isArray(screen && screen.blocks) ? screen.blocks : [];
    var srcParts = Array.isArray(parts) ? parts : [];
    var outBlocks = [];
    var outParts = [];
    var totalBytes = 0;

    for (var i = 0; i < srcBlocks.length; i++) {
      var b = srcBlocks[i];
      if (!b || typeof b !== "object" || b.type === "ask") continue;
      var def = B && B.getShowTypeDef(b.type);
      if (def && typeof def.toNoteBlock === "function") {
        var res = def.toNoteBlock(b, srcParts, outParts);
        if (res && res.block) {
          outBlocks.push(res.block);
          totalBytes += Number(res.bytes || 0);
        }
      }
    }

    var m = meta || {};
    var id = "note-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
    var note = {
      id: id,
      className: String(m.className || ""),
      deckTitle: String(m.deckTitle || ""),
      screenTitle: String((screen && screen.title) || m.screenTitle || "Screen Notes"),
      savedAt: Date.now(),
      blocks: outBlocks,
      parts: outParts,
      byteSize: Math.max(1, totalBytes)
    };
    return note;
  }

  async function loadNotesList() {
    var entries = await idbGetAllEntries(IDB_STORE_NOTES);
    var list = entries.map(function (e) { return e.value; }).filter(Boolean);
    list.sort(function (a, b) { return (b.savedAt || 0) - (a.savedAt || 0); });
    state.notesList = list;
    return list;
  }

  async function saveScreenAsNote(screen, parts, btn) {
    var existing = await loadNotesList();
    var usedBytes = existing.reduce(function (sum, n) { return sum + Number(n.byteSize || 0); }, 0);
    var note = buildNoteFromScreen(screen, parts, {
      className: state.teacherMessage || "",
      deckTitle: "",
      screenTitle: (screen && screen.title) || "Screen Notes"
    });
    if (usedBytes + note.byteSize > MAX_NOTES_BYTES) {
      state.errorMsg = "Your notes are full. Delete some old notes first.";
      if (btn) btn.textContent = "Notes full";
      render();
      return false;
    }
    await idbPut(IDB_STORE_NOTES, note.id, note);
    if (btn) {
      btn.textContent = "Saved to My notes \u2713";
      btn.disabled = true;
    }
    return true;
  }

  async function deleteNoteById(noteId) {
    await idbDelete(IDB_STORE_NOTES, noteId);
    state.confirmDeleteNoteId = null;
    state.selectedNote = null;
    await loadNotesList();
    state.errorMsg = "";
    state.view = "notes";
    render();
  }

  function downloadUnsentFile() {
    var payload = {
      format: "starlight-live-unsent",
      v: 1,
      sessionId: state.sessionId,
      joinId: state.joinId,
      items: state.outboxItems.map(function (it) {
        var row = { screenId: it.screenId, anon: Boolean(it.anon), ct: it.ct };
        if (it.anon && it.epk) row.epk = it.epk;
        return row;
      }),
    };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "starlight-live-unsent.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  async function startQrScan(mode) {
    var qrScan = window.StarlightQrScan;
    if (!qrScan || !qrScan.isSupported()) {
      state.errorMsg = "Camera access is not available in this browser. Use the words or type your code instead.";
      state.view = mode === "session" ? "find" : "who";
      render();
      return;
    }
    stopScanner();
    var token = state.scanToken;
    state.errorMsg = "";
    state.scanActive = true;
    state.view = mode === "session" ? "scan-session" : "card-scan";
    render();
    var video = document.getElementById("live-scan-video");
    try {
      var handle = await qrScan.start(video, function (raw) {
        if (!state.scanActive || token !== state.scanToken) return;
        var val = String(raw || "").trim();
        if (mode === "session") {
          var parsed = P.parseQrHash(val);
          if (parsed) {
            stopScanner();
            verifyHelloAndAdvance(parsed.sessionId, { expectedFingerprint: parsed.fingerprint });
          }
        } else {
          var normCard = P.normalizeCardCode(val);
          if (normCard) {
            stopScanner();
            if (state.wantNewName) {
              state.pendingCardSecret = normCard;
              state.pickAnotherMode = false;
              state.newNameDraft = "";
              state.errorMsg = "";
              state.view = "pick-new-name";
              render();
            } else {
              performJoin({ cardSecret: normCard });
            }
          }
        }
      });
      if (token !== state.scanToken) { handle.stop(); return; }
      state.scanHandle = handle;
    } catch (_) {
      if (token !== state.scanToken) return;
      stopScanner();
      state.errorMsg = mode === "session"
        ? "Could not open the camera. Tap the words on the board instead."
        : "Could not open the camera. Type your card code or code name instead.";
      state.view = mode === "session" ? "find" : "who";
      render();
    }
  }

  function submitOnEnter(inputId, buttonId) {
    var input = document.getElementById(inputId);
    if (!input) return;
    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        document.getElementById(buttonId)?.click();
      }
    });
  }

  async function renderCurrentScreenIfNeeded() {
    var host = document.getElementById("live-screen-host");
    if (!host || !state.selectedScreenId) return;
    var entry = state.screens.find(function (s) { return s[0] === state.selectedScreenId; });
    if (!entry) return;
    var screen = state.screenCache[entry[0]];
    if (!screen) {
      host.textContent = "Loading screen…";
      return;
    }

    var localDrafts = {};
    var localCounts = {};
    var localStatuses = {};
    var localFeedback = {};
    var localSubmittedAnswers = {};
    var prefix = entry[0] + ":";
    Object.keys(state.drafts).forEach(function (k) {
      if (k.indexOf(prefix) === 0) localDrafts[k.slice(prefix.length)] = state.drafts[k];
    });
    Object.keys(state.submissionCounts).forEach(function (k) {
      if (k.indexOf(prefix) === 0) localCounts[k.slice(prefix.length)] = state.submissionCounts[k];
    });
    Object.keys(state.submissionStatuses).forEach(function (k) {
      if (k.indexOf(prefix) === 0) localStatuses[k.slice(prefix.length)] = state.submissionStatuses[k];
    });
    Object.keys(state.submissionFeedback).forEach(function (k) {
      if (k.indexOf(prefix) === 0) localFeedback[k.slice(prefix.length)] = state.submissionFeedback[k];
    });
    Object.keys(state.submittedAnswers).forEach(function (k) {
      if (k.indexOf(prefix) === 0) localSubmittedAnswers[k.slice(prefix.length)] = state.submittedAnswers[k];
    });

    await S.render(host, screen, {
      slot: (B && B.screenIsAnonymous(screen)) ? anonSlotFor(entry[0]) : state.slot,
      screenKey: P.base64UrlToBytes(entry[1]),
      parts: state.screenPartsCache[entry[0]] || [],
      origin: window.location.origin,
      closed: !(entry[2] & 1),
      textSize: screen.textSize,
      drafts: localDrafts,
      submissionCounts: localCounts,
      submissionStatuses: localStatuses,
      submissionFeedback: localFeedback,
      submittedAnswers: localSubmittedAnswers,
      onOpenPage: function (pageBlock) {
        openPageFrame(entry[0], pageBlock);
      },
      onKeepNotes: function (stuScreen, stuParts, btn) {
        saveScreenAsNote(stuScreen, stuParts, btn);
      },
      onDraft: function (askId, draft) {
        var k = localAskKey(entry[0], askId);
        state.drafts[k] = draft;
        idbPut(IDB_STORE_DRAFTS, draftKey(entry[0], askId), draft);
      },
      onSubmit: function (askId, answer, meta) {
        submitAnswer(entry[0], entry, askId, answer, meta);
      },
    });
  }

  function render() {
    window.StarlightUpdates?.recheck(); // A waiting update goes in once nothing is in use.
    var root = document.getElementById("live-root");
    var leaveBtn = document.getElementById("btn-live-leave");
    if (!root) return;
    if (leaveBtn) {
      leaveBtn.classList.toggle("hidden", !["who", "pick-new-name", "unknown", "waiting", "in"].includes(state.view));
    }

    var errHtml = state.errorMsg ? '<div class="error-box">' + esc(state.errorMsg) + "</div>" : "";

    if (state.view === "loading" || state.view === "checking" || state.view === "joining") {
      var label = state.view === "checking" ? "Checking the board…" : state.view === "joining" ? "Joining your class…" : "Loading…";
      root.innerHTML = '<div class="live-card"><h1>' + label + "</h1></div>";
      return;
    }

    if (state.view === "locked") {
      root.innerHTML =
        '<div class="live-card">' +
        "<h1>Ask your teacher for your class link.</h1>" +
        "<p>This browser needs to be unlocked before you can join a live session.</p>" +
        '<div class="btn-stack"><a class="big-btn primary" href="' + esc(unlockUrl()) + '">Go to Unlock</a></div>' +
        "</div>";
      return;
    }

    if (state.view === "reload") {
      root.innerHTML =
        '<div class="live-card">' + errHtml +
        "<h1>Update needed.</h1>" +
        '<div class="btn-stack"><button id="btn-live-reload" class="big-btn primary" type="button">Tap to reload</button></div>' +
        "</div>";
      document.getElementById("btn-live-reload")?.addEventListener("click", async function () {
        try {
          if (typeof caches !== "undefined" && caches.keys) {
            var keys = await caches.keys();
            await Promise.all(keys.filter(function (k) { return k.indexOf("starlight-live-") === 0; }).map(function (k) { return caches.delete(k); }));
          }
        } catch (_) {}
        location.reload();
      });
      return;
    }

    if (state.view === "find") {
      var canScan = Boolean(window.StarlightQrScan && window.StarlightQrScan.isSupported());
      root.innerHTML =
        '<div class="live-card">' + errHtml +
        "<h1>Join your class</h1>" +
        "<p>Tap the three words on the board to join.</p>" +
        '<div class="btn-stack">' +
        '<button id="btn-start-words" class="big-btn primary" type="button">Tap the words on the board</button>' +
        (canScan ? '<button id="btn-scan-session" class="big-btn" type="button">Scan the code on the board</button>' : "") +
        '<button id="btn-open-notes" class="big-btn ghost" type="button">My notes</button>' +
        "</div></div>";
      document.getElementById("btn-start-words")?.addEventListener("click", function () {
        state.pickedWords = [];
        state.wordStep = 0;
        state.wordSubstep = "group";
        state.wordsRetryable = false;
        state.errorMsg = "";
        state.focusWordsHeading = true;
        state.view = "words";
        render();
      });
      document.getElementById("btn-scan-session")?.addEventListener("click", function () { startQrScan("session"); });
      document.getElementById("btn-open-notes")?.addEventListener("click", async function () {
        state.prevViewBeforeNotes = "find";
        await loadNotesList();
        state.errorMsg = "";
        state.view = "notes";
        render();
      });
      return;
    }

    if (state.view === "words") {
      var groups = P.WORD_GROUPS;
      var pills = [0, 1, 2].map(function (i) {
        var pw = state.pickedWords[i];
        if (pw) {
          var pgrp = P.wordGroup(pw) || { title: "", color: "#e2e8f0", textColor: "#0f172a" };
          var srText = "Word " + (i + 1) + ", " + pgrp.title + ", " + pw;
          return '<span class="picked-slot filled" role="img" style="background:' + esc(pgrp.color) + ';color:' + esc(pgrp.textColor) + ';" aria-label="' + esc(srText) + '">' +
            '<span class="picked-slot-num" aria-hidden="true">' + (i + 1) + "</span>" +
            wordPicHtml(pw, "picked-slot-pic") +
            '<span class="picked-slot-word" aria-hidden="true">' + esc(pw) + "</span>" +
            "</span>";
        }
        return '<span class="picked-slot empty" role="img" aria-label="Word ' + (i + 1) + ' not picked">' +
          '<span class="picked-slot-num" aria-hidden="true">' + (i + 1) + "</span>" +
          "</span>";
      }).join("");

      var retryHtml = state.wordsRetryable
        ? '<button id="btn-words-retry" class="big-btn primary" type="button">Try again</button>'
        : "";

      var headingText = "";
      var bodyHtml = "";
      if (state.wordsRetryable) {
        headingText = "Your three words";
      } else if (state.wordSubstep === "group") {
        headingText = "Word " + (state.wordStep + 1) + " of 3: tap its color.";
        bodyHtml = '<div class="group-grid">' + groups.map(function (g, idx) {
          return '<button class="group-btn" data-gidx="' + idx + '" type="button" style="background:' + esc(g.color) + ';color:' + esc(g.textColor) + ';">' +
            esc(g.title) + "</button>";
        }).join("") + "</div>";
      } else {
        var curGrp = groups[state.pickedGroupIdx] || groups[0];
        var sortedWords = curGrp.words.slice().sort();
        headingText = "Word " + (state.wordStep + 1) + " of 3: tap the word.";
        var wordBtns = sortedWords.map(function (w) {
          return '<button class="word-btn" data-word="' + esc(w) + '" type="button">' + wordPicHtml(w, "word-tile-pic") + "<span>" + esc(w) + "</span></button>";
        }).join("");
        bodyHtml =
          '<div class="word-group-band" style="background:' + esc(curGrp.color) + ';color:' + esc(curGrp.textColor) + ';">' + esc(curGrp.title) + "</div>" +
          '<div class="word-grid word-grid-grouped" style="border-color:' + esc(curGrp.color) + ';">' + wordBtns + "</div>";
      }

      root.innerHTML =
        '<div class="live-card">' + errHtml +
        '<h1 id="words-heading" tabindex="-1">' + esc(headingText) + "</h1>" +
        '<div class="picked-words picked-slots-3">' + pills + "</div>" +
        bodyHtml +
        '<div class="btn-stack" style="margin-top:16px;">' + retryHtml + '<button id="btn-words-back" class="big-btn ghost" type="button">Back</button></div>' +
        "</div>";

      if (state.focusWordsHeading) {
        state.focusWordsHeading = false;
        try { document.getElementById("words-heading")?.focus(); } catch (_) {}
      }

      root.querySelectorAll(".group-btn").forEach(function (btn) {
        btn.addEventListener("click", function () {
          state.pickedGroupIdx = Number(btn.dataset.gidx || 0);
          state.wordSubstep = "word";
          state.errorMsg = "";
          state.wordsRetryable = false;
          state.focusWordsHeading = true;
          render();
        });
      });

      root.querySelectorAll(".word-btn").forEach(function (btn) {
        btn.addEventListener("click", function () {
          state.pickedWords[state.wordStep] = btn.dataset.word;
          state.errorMsg = "";
          state.wordsRetryable = false;
          if (state.wordStep < 2) {
            state.wordStep += 1;
            state.wordSubstep = "group";
            state.focusWordsHeading = true;
            render();
          } else {
            findByWords();
          }
        });
      });

      document.getElementById("btn-words-retry")?.addEventListener("click", function () {
        findByWords();
      });

      document.getElementById("btn-words-back")?.addEventListener("click", function () {
        state.errorMsg = "";
        state.wordsRetryable = false;
        // One tap at a time: a kept third word, then the group, then the word before it.
        state.focusWordsHeading = true;
        if (state.pickedWords.length > state.wordStep) {
          state.pickedWords = state.pickedWords.slice(0, state.wordStep);
        } else if (state.wordSubstep === "word") {
          state.wordSubstep = "group";
        } else if (state.wordStep === 0) {
          state.focusWordsHeading = false;
          state.view = "find";
        } else {
          state.wordStep -= 1;
          state.pickedGroupIdx = Math.max(0, P.WORD_GROUPS.indexOf(P.wordGroup(state.pickedWords[state.wordStep])));
          state.pickedWords = state.pickedWords.slice(0, state.wordStep);
          state.wordSubstep = "word";
        }
        render();
      });
      return;
    }

    if (state.view === "scan-session" || state.view === "card-scan") {
      root.innerHTML =
        '<div class="live-card">' +
        "<h1>" + (state.view === "scan-session" ? "Scan the code on the board" : "Scan your class card") + "</h1>" +
        '<video id="live-scan-video" class="scan-video" playsinline muted></video>' +
        '<div class="btn-stack"><button id="btn-cancel-scan" class="big-btn ghost" type="button">Cancel</button></div>' +
        "</div>";
      document.getElementById("btn-cancel-scan")?.addEventListener("click", function () {
        stopScanner();
        state.view = state.view === "scan-session" ? "find" : "who";
        render();
      });
      return;
    }

    if (state.view === "who") {
      var canScanCard = Boolean(window.StarlightQrScan && window.StarlightQrScan.isSupported());
      root.innerHTML =
        '<div class="live-card">' + errHtml +
        "<h1>Who are you?</h1>" +
        '<div class="btn-stack">' +
        (canScanCard ? '<button id="btn-who-scan" class="big-btn primary" type="button">Scan your class card</button>' : "") +
        '<button id="btn-who-card" class="big-btn' + (canScanCard ? "" : " primary") + '" type="button">Type your card code</button>' +
        '<label class="new-name-opt"><input id="chk-want-new-name" type="checkbox"' + (state.wantNewName ? " checked" : "") + ' /><span>I want to pick a new code name</span></label>' +
        '<button id="btn-who-name" class="big-btn" type="button">Type your code name</button>' +
        '<button id="btn-who-none" class="big-btn ghost" type="button">I don\'t have a card code or code name</button>' +
        "</div></div>";
      document.getElementById("chk-want-new-name")?.addEventListener("change", function (e) {
        state.wantNewName = Boolean(e.target && e.target.checked);
      });
      document.getElementById("btn-who-scan")?.addEventListener("click", function () { startQrScan("card"); });
      document.getElementById("btn-who-card")?.addEventListener("click", function () { state.errorMsg = ""; state.view = "card-type"; render(); });
      document.getElementById("btn-who-name")?.addEventListener("click", function () { state.errorMsg = ""; state.view = "codename"; render(); });
      document.getElementById("btn-who-none")?.addEventListener("click", function () { performJoin({}); });
      return;
    }

    if (state.view === "card-type") {
      root.innerHTML =
        '<div class="live-card">' + errHtml +
        "<h1>Type your card code</h1>" +
        "<p>Enter the 6 characters on your class card.</p>" +
        '<input id="inp-card-code" class="big-input code-input" type="text" placeholder="XXX-XXX" autocomplete="off" value="' + esc(state.cardCodeDraft) + '" />' +
        '<div class="btn-stack">' +
        '<button id="btn-submit-card" class="big-btn primary" type="button">' + (state.wantNewName ? "Next" : "Join") + "</button>" +
        '<button id="btn-back-who" class="big-btn ghost" type="button">Back</button>' +
        "</div></div>";
      var cardInp = document.getElementById("inp-card-code");
      if (cardInp) {
        cardInp.addEventListener("input", function () { state.cardCodeDraft = cardInp.value; });
      }
      document.getElementById("btn-back-who")?.addEventListener("click", function () { state.view = "who"; render(); });
      submitOnEnter("inp-card-code", "btn-submit-card");
      document.getElementById("btn-submit-card")?.addEventListener("click", function () {
        var raw = document.getElementById("inp-card-code").value;
        state.cardCodeDraft = raw;
        var norm = P.normalizeCardCode(raw);
        if (!norm) {
          state.errorMsg = P.normalizeStudentCode(raw).length === 8
            ? "That looks like your Student Code, and this device already has it. Type the card code instead."
            : "Please check your 6-character card code.";
          render();
          return;
        }
        state.cardCodeDraft = "";
        if (state.wantNewName) {
          state.pendingCardSecret = norm;
          state.pickAnotherMode = false;
          state.newNameDraft = "";
          state.errorMsg = "";
          state.view = "pick-new-name";
          render();
          return;
        }
        performJoin({ cardSecret: norm });
      });
      return;
    }

    if (state.view === "pick-new-name") {
      root.innerHTML =
        '<div class="live-card">' + errHtml +
        "<h1>Pick a new code name</h1>" +
        "<p>Only your teacher sees it.</p>" +
        '<input id="inp-new-code-name" class="big-input" type="text" maxlength="40" placeholder="Your new code name" autocomplete="off" value="' + esc(state.newNameDraft) + '" />' +
        '<div class="btn-stack">' +
        '<button id="btn-submit-new-name" class="big-btn primary" type="button">Join</button>' +
        '<button id="btn-back-who" class="big-btn ghost" type="button">Back</button>' +
        "</div></div>";
      var newNameInp = document.getElementById("inp-new-code-name");
      if (newNameInp) {
        newNameInp.addEventListener("input", function () { state.newNameDraft = newNameInp.value; });
        newNameInp.focus();
      }
      document.getElementById("btn-back-who")?.addEventListener("click", function () {
        // From "Pick another", the student is still in class.
        state.view = state.pickAnotherMode ? "in" : "who";
        state.pendingCardSecret = null;
        state.pickAnotherMode = false;
        state.newNameDraft = "";
        state.errorMsg = "";
        render();
      });
      submitOnEnter("inp-new-code-name", "btn-submit-new-name");
      document.getElementById("btn-submit-new-name")?.addEventListener("click", async function (ev) {
        var raw = document.getElementById("inp-new-code-name").value;
        state.newNameDraft = raw;
        var cleaned = P.cleanNewCodeName(raw);
        if (!cleaned) {
          state.errorMsg = "Please type a new code name.";
          render();
          return;
        }
        var cardSec = state.pendingCardSecret;
        state.pendingCardSecret = null;
        state.newNameDraft = "";
        if (state.pickAnotherMode) {
          state.pickAnotherMode = false;
          stopHeartbeatLoop();
          stopPolling();
          ev.currentTarget.disabled = true;
          // Leave first, or the new join looks like a second device.
          await Promise.race([sendLeaveBestEffort(), new Promise(function (r) { setTimeout(r, 3000); })]);
          clearSavedSession();
          state.sessionKey = null;
          state.joinId = null;
          state.joinToken = null;
          state.screens = [];
          state.curScreenId = null;
          state.selectedScreenId = null;
          state.screenCache = {};
        }
        if (!cardSec) {
          state.errorMsg = "Please scan your card or type your card code again.";
          state.view = "who";
          render();
          return;
        }
        performJoin({ cardSecret: cardSec, newName: cleaned });
      });
      return;
    }

    if (state.view === "codename") {
      root.innerHTML =
        '<div class="live-card">' + errHtml +
        "<h1>Type your code name</h1>" +
        '<input id="inp-code-name" class="big-input" type="text" maxlength="80" placeholder="Your code name" autocomplete="off" value="' + esc(state.codeNameDraft) + '" />' +
        '<div class="btn-stack">' +
        '<button id="btn-submit-name" class="big-btn primary" type="button">Join</button>' +
        '<button id="btn-back-who" class="big-btn ghost" type="button">Back</button>' +
        "</div></div>";
      var nameInp = document.getElementById("inp-code-name");
      if (nameInp) {
        nameInp.addEventListener("input", function () { state.codeNameDraft = nameInp.value; });
      }
      document.getElementById("btn-back-who")?.addEventListener("click", function () { state.view = "who"; render(); });
      submitOnEnter("inp-code-name", "btn-submit-name");
      document.getElementById("btn-submit-name")?.addEventListener("click", function () {
        var raw = document.getElementById("inp-code-name").value;
        state.codeNameDraft = raw;
        var name = raw.trim();
        if (!name) {
          state.errorMsg = "Please type your code name.";
          render();
          return;
        }
        state.codeNameDraft = "";
        performJoin({ codeName: name });
      });
      return;
    }

    if (state.view === "unknown") {
      var tried = state.lastTry || {};
      root.innerHTML =
        '<div class="live-card">' +
        "<h1>" + (tried.codeName ? "We don't know the code name " + esc(tried.codeName) + "." : "We don't know that card code.") + "</h1>" +
        "<p>Check it and try again. Capital letters and spaces don't matter.</p>" +
        '<div class="btn-stack">' +
        '<button id="btn-try-again" class="big-btn primary" type="button">Try again</button>' +
        '<button id="btn-ask-teacher" class="big-btn ghost" type="button">Ask my teacher</button>' +
        "</div></div>";
      document.getElementById("btn-try-again")?.addEventListener("click", function () {
        state.codeNameDraft = tried.codeName || "";
        state.cardCodeDraft = tried.cardSecret ? tried.cardSecret.slice(0, 3) + "-" + tried.cardSecret.slice(3) : "";
        state.view = tried.codeName ? "codename" : "card-type";
        render();
      });
      document.getElementById("btn-ask-teacher")?.addEventListener("click", function () {
        performJoin(tried.codeName ? { codeName: tried.codeName, ask: true } : {});
      });
      return;
    }

    if (state.view === "waiting") {
      syncKeepAwake();
      root.innerHTML =
        '<div class="live-card">' +
        "<h1>Waiting for your teacher…</h1>" +
        "<p>If your teacher asks, your number is <strong class='match-number-inline'>" + esc(state.matchNumber || "----") + "</strong></p>" +
        "</div>";
      return;
    }

    syncKeepAwake();
    if (state.view === "in") {
      syncPageOverlayBanner();
      if (state.openPage && state.openPage.screenId !== state.selectedScreenId) {
        destroyPageOverlay();
      }
      var offlineNow = Boolean(state.isOffline || isBrowserOffline());
      var droppedBanner = offlineNow
        ? '<div class="teacher-dropped-banner" role="status">You\'re offline. Your answers will send when you\'re back.</div>'
        : state.teacherDropped
        ? '<div class="teacher-dropped-banner" role="status">Your teacher\'s connection dropped. Stay on this page.</div>'
        : "";
      var nameNoticeHtml = "";
      if (state.nameNotice) {
        if (state.nameNotice.status === "set") {
          nameNoticeHtml = '<div class="name-notice name-notice-set" role="status">Your code name is ' + esc(state.nameNotice.codeName) + ".</div>";
        } else if (state.nameNotice.status === "waiting") {
          nameNoticeHtml = '<div class="name-notice name-notice-waiting" role="status">Your teacher will check your new code name.</div>';
        } else if (state.nameNotice.status === "taken") {
          nameNoticeHtml = '<div class="name-notice name-notice-taken" role="status">Someone already uses ' + esc(state.nameNotice.codeName) + "." +
            (state.lastCardSecret ? ' <button id="btn-pick-another-name" class="name-notice-btn" type="button">Pick another</button>' : "") +
            "</div>";
        }
      }
      var wirePickAnother = function () {
        document.getElementById("btn-pick-another-name")?.addEventListener("click", function () {
          if (!state.lastCardSecret) return;
          state.pendingCardSecret = state.lastCardSecret;
          state.pickAnotherMode = true;
          state.newNameDraft = "";
          state.errorMsg = "";
          state.view = "pick-new-name";
          render();
        });
      };
      if (state.screens.length === 0) {
        root.innerHTML =
          '<div class="live-card">' +
          droppedBanner +
          nameNoticeHtml +
          '<div class="in-badge">You\'re in!</div>' +
          (state.teacherMessage
            ? '<div class="teacher-message">' + esc(state.teacherMessage) + "</div>"
            : "<p>Watch the board for your teacher's next step.</p>") +
          '<div class="btn-stack" style="margin-top:12px;"><button id="btn-in-notes" class="big-btn ghost" type="button">My notes</button></div>' +
          "</div>";
        wirePickAnother();
        document.getElementById("btn-in-notes")?.addEventListener("click", async function () {
          state.prevViewBeforeNotes = "in";
          await loadNotesList();
          state.errorMsg = "";
          state.view = "notes";
          render();
        });
        return;
      }

      var navHtml = state.screens.map(function (s, idx) {
        var cls = "screen-num-btn";
        if (s[0] === state.curScreenId) cls += " is-current";
        if (s[0] === state.selectedScreenId) cls += " is-selected";
        var cached = state.screenCache[s[0]];
        var displayNum = (cached && Number.isInteger(cached.n) && cached.n > 0) ? cached.n : (idx + 1);
        return '<button type="button" class="' + cls + '" data-screen-id="' + esc(s[0]) + '">' + displayNum + "</button>";
      }).join("");

      var nextBanner = state.pendingCurScreenId
        ? '<button type="button" id="btn-next-ready" class="next-ready-btn">Next screen is ready</button>'
        : "";

      root.innerHTML =
        '<div class="live-card screen-mode">' +
        droppedBanner +
        nameNoticeHtml +
        errHtml +
        (state.teacherMessage ? '<div class="teacher-message">' + esc(state.teacherMessage) + "</div>" : "") +
        '<div class="screen-nav">' + navHtml +
        '<button type="button" id="btn-in-notes" class="screen-num-btn" title="My notes">Notes</button>' +
        "</div>" +
        nextBanner +
        '<div id="live-screen-host"></div>' +
        "</div>";

      wirePickAnother();
      root.querySelectorAll(".screen-num-btn[data-screen-id]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          if (S && typeof S.stopReadAloud === "function") S.stopReadAloud();
          if (state.openPage && state.openPage.screenId !== btn.dataset.screenId) {
            destroyPageOverlay();
          }
          state.selectedScreenId = btn.dataset.screenId;
          state.errorMsg = "";
          if (state.selectedScreenId === state.pendingCurScreenId) {
            state.pendingCurScreenId = null;
          }
          render();
        });
      });

      document.getElementById("btn-in-notes")?.addEventListener("click", async function () {
        if (S && typeof S.stopReadAloud === "function") S.stopReadAloud();
        state.prevViewBeforeNotes = "in";
        await loadNotesList();
        state.errorMsg = "";
        state.view = "notes";
        render();
      });

      document.getElementById("btn-next-ready")?.addEventListener("click", function () {
        if (S && typeof S.stopReadAloud === "function") S.stopReadAloud();
        if (state.openPage && state.openPage.screenId !== state.pendingCurScreenId) {
          destroyPageOverlay();
        }
        state.selectedScreenId = state.pendingCurScreenId;
        state.pendingCurScreenId = null;
        state.errorMsg = "";
        render();
      });

      renderCurrentScreenIfNeeded();
      return;
    }

    if (state.view === "notes") {
      state.errorMsg = "";
      if (S && typeof S.stopReadAloud === "function") S.stopReadAloud();
      var notesHtml = state.notesList.length
        ? '<div class="notes-list">' + state.notesList.map(function (n) {
          var when = n.savedAt ? new Date(n.savedAt).toLocaleString() : "";
          var meta = [n.deckTitle, when].filter(Boolean).join(" · ");
          return '<button type="button" class="note-item-btn" data-note-id="' + esc(n.id) + '">' +
            "<strong>" + esc(n.screenTitle || "Screen Notes") + "</strong>" +
            (meta ? '<span class="note-item-meta">' + esc(meta) + "</span>" : "") +
            "</button>";
        }).join("") + "</div>"
        : "<p>No saved notes yet.</p>";
      root.innerHTML =
        '<div class="live-card">' + errHtml +
        "<h1>My notes</h1>" +
        notesHtml +
        '<div class="btn-stack" style="margin-top:16px;"><button id="btn-notes-back" class="big-btn ghost" type="button">Back</button></div>' +
        "</div>";
      root.querySelectorAll(".note-item-btn").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var found = state.notesList.find(function (n) { return n.id === btn.dataset.noteId; });
          if (!found) return;
          state.selectedNote = found;
          state.confirmDeleteNoteId = null;
          state.errorMsg = "";
          state.view = "note-view";
          render();
        });
      });
      document.getElementById("btn-notes-back")?.addEventListener("click", function () {
        state.errorMsg = "";
        state.view = state.prevViewBeforeNotes || "find";
        render();
      });
      return;
    }

    if (state.view === "note-view" && state.selectedNote) {
      var note = state.selectedNote;
      var confirmDel = state.confirmDeleteNoteId === note.id;
      var delHtml = confirmDel
        ? '<div class="error-box" style="margin-top:12px;">Delete this note? ' +
          '<button id="btn-note-del-yes" class="big-btn primary" type="button" style="min-height:44px;margin-top:8px;">Delete</button> ' +
          '<button id="btn-note-del-no" class="big-btn ghost" type="button" style="min-height:44px;margin-top:8px;">Cancel</button></div>'
        : '<button id="btn-note-del" class="big-btn ghost" type="button">Delete</button>';
      root.innerHTML =
        '<div class="live-card screen-mode">' +
        '<div id="live-note-host"></div>' +
        delHtml +
        '<div class="btn-stack" style="margin-top:12px;"><button id="btn-note-view-back" class="big-btn ghost" type="button">Back to My notes</button></div>' +
        "</div>";
      var noteHost = document.getElementById("live-note-host");
      if (noteHost) {
        S.render(noteHost, {
          title: note.screenTitle || "Screen Notes",
          anonymous: false,
          notes: false,
          blocks: Array.isArray(note.blocks) ? note.blocks : []
        }, {
          readOnly: true,
          parts: Array.isArray(note.parts) ? note.parts : [],
          origin: window.location.origin
        });
      }
      document.getElementById("btn-note-del")?.addEventListener("click", function () {
        state.confirmDeleteNoteId = note.id;
        render();
      });
      document.getElementById("btn-note-del-no")?.addEventListener("click", function () {
        state.confirmDeleteNoteId = null;
        render();
      });
      document.getElementById("btn-note-del-yes")?.addEventListener("click", function () {
        deleteNoteById(note.id);
      });
      document.getElementById("btn-note-view-back")?.addEventListener("click", function () {
        if (S && typeof S.stopReadAloud === "function") S.stopReadAloud();
        state.selectedNote = null;
        state.confirmDeleteNoteId = null;
        state.errorMsg = "";
        state.view = "notes";
        render();
      });
      return;
    }

    if (state.view === "removed") {
      destroyPageOverlay();
      if (S && typeof S.stopReadAloud === "function") S.stopReadAloud();
      root.innerHTML =
        '<div class="live-card">' +
        "<h1>Your teacher removed this device from the session.</h1>" +
        '<div class="btn-stack"><button id="btn-rejoin" class="big-btn primary" type="button">Join again</button></div>' +
        "</div>";
      document.getElementById("btn-rejoin")?.addEventListener("click", function () { resetToFind(""); });
      return;
    }

    if (state.view === "ended") {
      syncPageOverlayBanner();
      if (S && typeof S.stopReadAloud === "function") S.stopReadAloud();
      var unsentBtn = state.outboxItems.length > 0
        ? '<button id="btn-save-unsent" class="big-btn primary" type="button">Save a file for your teacher</button>'
        : "";
      root.innerHTML =
        '<div class="live-card">' +
        "<h1>This session has ended.</h1>" +
        (state.outboxItems.length > 0
          ? "<p>Some answers weren't sent yet. Save a file to give to your teacher.</p>"
          : "") +
        '<div class="btn-stack">' +
        unsentBtn +
        '<button id="btn-find-new" class="big-btn' + (unsentBtn ? "" : " primary") + '" type="button">Join another session</button>' +
        "</div></div>";
      document.getElementById("btn-save-unsent")?.addEventListener("click", downloadUnsentFile);
      document.getElementById("btn-find-new")?.addEventListener("click", function () {
        destroyPageOverlay();
        resetToFind("");
      });
      return;
    }
  }

  async function boot() {
    function doLeaveNow() {
      stopHeartbeatLoop();
      sendLeaveBestEffort(); // Don't wait: Leave works at once, even with no connection.
      destroyPageOverlay();
      if (S && typeof S.stopReadAloud === "function") S.stopReadAloud();
      resetToFind("");
    }

    function showLeaveUnsentPrompt(count) {
      var existing = document.getElementById("leave-unsent-overlay");
      if (existing) existing.remove();
      var overlay = document.createElement("div");
      overlay.id = "leave-unsent-overlay";
      overlay.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,0.55);display:flex;align-items:center;justify-content:center;padding:16px;z-index:10000;";
      var msg = count === 1
        ? "1 answer hasn't been sent yet."
        : (count + " answers haven't been sent yet.");
      overlay.innerHTML =
        '<div class="live-card" style="max-width:420px;width:100%;margin:0;">' +
        "<h1>" + msg + "</h1>" +
        "<p>You can keep trying to send it, save a file for your teacher, or leave without sending.</p>" +
        '<div class="btn-stack">' +
        '<button id="btn-leave-keep-trying" class="big-btn primary" type="button">Keep trying</button>' +
        '<button id="btn-leave-save-file" class="big-btn" type="button">Save a file for my teacher</button>' +
        '<button id="btn-leave-anyway" class="big-btn" type="button">Leave without sending</button>' +
        "</div></div>";
      document.body.appendChild(overlay);
      document.getElementById("btn-leave-keep-trying")?.addEventListener("click", function () {
        overlay.remove();
        flushOutbox();
      });
      document.getElementById("btn-leave-save-file")?.addEventListener("click", function () {
        downloadUnsentFile();
      });
      document.getElementById("btn-leave-anyway")?.addEventListener("click", function () {
        overlay.remove();
        doLeaveNow();
      });
    }

    document.getElementById("btn-live-leave")?.addEventListener("click", async function () {
      var myUnsent = state.outboxItems.filter(function (it) { return it && it.joinId === state.joinId; });
      if (myUnsent.length === 0) {
        doLeaveNow();
        return;
      }
      var btn = document.getElementById("btn-live-leave");
      if (btn) btn.disabled = true;
      try {
        var deadline = Date.now() + 3000;
        flushOutbox();
        while (Date.now() < deadline) {
          var leftNow = state.outboxItems.filter(function (it) { return it && it.joinId === state.joinId && !it.failed; });
          if (leftNow.length === 0) break;
          if (!state.outboxFlushing) flushOutbox();
          await new Promise(function (resolve) { setTimeout(resolve, 150); });
        }
      } catch (_) {}
      if (btn) btn.disabled = false;
      var stillUnsent = state.outboxItems.filter(function (it) { return it && it.joinId === state.joinId; });
      if (stillUnsent.length === 0) {
        doLeaveNow();
      } else {
        showLeaveUnsentPrompt(stillUnsent.length);
      }
    });
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") {
        stopPolling();
        return;
      }
      if (document.visibilityState === "visible") {
        if (state.view === "in") {
          sendHeartbeat(false);
          pollState();
        } else if (state.view === "waiting" || state.view === "joining") {
          pollMe();
        }
      }
    });
    window.addEventListener("online", function () {
      if (state.isOffline) {
        state.isOffline = false;
        state.connFails = 0;
        render();
      }
      if (state.view === "in") {
        pollState();
        flushOutbox();
      } else if (state.view === "waiting" || state.view === "joining") {
        pollMe();
      }
    });
    window.addEventListener("offline", function () {
      if (!state.isOffline) {
        state.isOffline = true;
        render();
      }
    });
    setupHandinListener();
    window.addEventListener("message", handleFramedHandinMessage);

    var licReady = window.StarlightLicense;
    if (licReady && typeof licReady.init === "function") {
      await licReady.init();
    }
    if (!licReady || !licReady.isUnlocked()) {
      state.view = "locked";
      render();
      return;
    }

    var qr = P.parseQrHash(window.location.hash);
    if (qr) {
      try { history.replaceState(null, "", window.location.pathname + window.location.search); } catch (_) {}
      await verifyHelloAndAdvance(qr.sessionId, { expectedFingerprint: qr.fingerprint });
      return;
    }

    var restored = await restoreSessionState();
    if (restored) {
      render();
      if (state.view === "in") {
        startHeartbeatLoop();
        flushOutbox();
        pollState();
        drainHandoffQueue();
      } else {
        pollMe();
      }
      return;
    }

    state.view = "find";
    render();
    drainHandoffQueue();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
