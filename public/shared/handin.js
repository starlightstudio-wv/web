/**
 * Starlight EDU — Lesson Hand-In Helper (edu-shared/handin.js)
 *
 * Published later at /shared/handin.js for lessons to hand in progress receipts
 * through Starlight Live via IndexedDB ("starlight-handoff") + BroadcastChannel.
 * © 2026 Jeff Groff. All rights reserved. Licensed exclusively to Starlight Studio.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.StarlightHandIn = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var DB_NAME = "starlight-handoff";
  var STORE_NAME = "outbox";
  var CHANNEL_NAME = "starlight-handin";
  var TIMEOUT_MS = 4000;
  // Live keeps { joinId, at } here while a student is in a class (JOIN_MARK_KEY in live.js).
  var JOIN_MARK_KEY = "starlight-live-joined";
  var JOIN_MARK_MS = 4 * 60 * 60 * 1000;

  var MESSAGES = {
    sent: "Handed in \u2713",
    "sent-no-photo": "Your answers were sent, but your picture wasn't. Reload your class page, and hand in again.",
    "too-big": "Your picture is too big to send. Choose a smaller one.",
    "not-joined": "Join your class first. Then come back, and hand in again.",
    "not-collecting": "Your teacher isn't collecting lessons right now.",
    waiting: "Switch to your class tab to finish handing in.",
    "no-class": "You aren't in a Starlight Live class. Print or download your work, and turn it in the way your teacher asks."
  };

  function makeId() {
    if (typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.randomUUID === "function") {
      return globalThis.crypto.randomUUID();
    }
    var bytes = new Uint8Array(12);
    if (typeof globalThis.crypto !== "undefined" && globalThis.crypto.getRandomValues) {
      globalThis.crypto.getRandomValues(bytes);
    } else {
      for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    var hex = "";
    for (var j = 0; j < bytes.length; j++) hex += bytes[j].toString(16).padStart(2, "0");
    return hex;
  }

  function openDb(opts) {
    var idb = (opts && opts.indexedDB) || (typeof indexedDB !== "undefined" ? indexedDB : null);
    return new Promise(function (resolve, reject) {
      if (!idb) { reject(new Error("IndexedDB is not available.")); return; }
      try {
        var req = idb.open(DB_NAME, 1);
        req.onupgradeneeded = function () {
          var db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error || new Error("Could not open hand-in store.")); };
      } catch (err) {
        reject(err);
      }
    });
  }

  function normalizePhoto(photo) {
    if (!photo || !photo.bytes) return null;
    var bytes = photo.bytes instanceof Uint8Array
      ? photo.bytes
      : (ArrayBuffer.isView(photo.bytes)
        ? new Uint8Array(photo.bytes.buffer, photo.bytes.byteOffset, photo.bytes.byteLength)
        : (photo.bytes instanceof ArrayBuffer ? new Uint8Array(photo.bytes) : null));
    if (!bytes || !bytes.length) return null;
    return { name: String(photo.name || "photo.jpg"), bytes: bytes };
  }

  function putReceipt(db, id, receipt, photo) {
    return new Promise(function (resolve, reject) {
      try {
        var tx = db.transaction(STORE_NAME, "readwrite");
        var rec = { id: id, receipt: receipt, createdAt: Date.now() };
        if (photo) rec.photo = photo;
        tx.objectStore(STORE_NAME).put(rec, id);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error || new Error("Could not save receipt.")); };
      } catch (err) {
        reject(err);
      }
    });
  }

  function getSameOriginParent(opts) {
    var win = (opts && opts.win) || (typeof window !== "undefined" ? window : null);
    if (!win) return null;
    var parentWin = (opts && opts.parent) || win.parent;
    if (!parentWin || parentWin === win) return null;
    try {
      var myOrigin = win.location && win.location.origin;
      var parentOrigin = parentWin.location && parentWin.location.origin;
      if (!myOrigin || !parentOrigin || myOrigin !== parentOrigin) return null;
      return { win: win, parent: parentWin, origin: myOrigin };
    } catch (_) {
      return null;
    }
  }

  function resolveReplyStatus(data, sentPhoto) {
    if (data.status === "sent" && sentPhoto && data.photo !== true) {
      return "sent-no-photo";
    }
    return data.status;
  }

  function send(receipt, opts) {
    opts = opts || {};
    var timeoutMs = typeof opts.timeoutMs === "number" ? opts.timeoutMs : TIMEOUT_MS;
    var id = makeId();
    var photo = normalizePhoto(opts.photo);
    var validStatuses = {
      sent: true,
      "sent-no-photo": true,
      "too-big": true,
      "not-joined": true,
      "not-collecting": true,
      waiting: true
    };

    var framed = getSameOriginParent(opts);
    if (framed) {
      // In a Starlight Live frame the receipt goes straight to Live. If nothing answers (the
      // parent isn't Live) or Live can't send it yet, fall back to the hand-off store, so the
      // receipt is kept and "Switch to your class tab" is true.
      return sendFramed(framed, receipt, photo, id, timeoutMs, validStatuses).then(function (status) {
        return status === "waiting" ? sendViaStore(receipt, photo, opts, makeId(), timeoutMs, validStatuses) : status;
      });
    }
    return sendViaStore(receipt, photo, opts, id, timeoutMs, validStatuses);
  }

  function sendFramed(framed, receipt, photo, id, timeoutMs, validStatuses) {
      return new Promise(function (resolve) {
        var settled = false;
        var timer = null;

        function onMsg(ev) {
          if (!ev || ev.origin !== framed.origin || ev.source !== framed.parent) return;
          var data = ev.data;
          if (!data || data.type !== "starlight-handin-reply" || data.id !== id) return;
          if (validStatuses[data.status]) finish(resolveReplyStatus(data, Boolean(photo)));
        }

        function finish(status) {
          if (settled) return;
          settled = true;
          if (timer) clearTimeout(timer);
          if (typeof framed.win.removeEventListener === "function") {
            framed.win.removeEventListener("message", onMsg);
          }
          resolve(status);
        }

        if (typeof framed.win.addEventListener === "function") {
          framed.win.addEventListener("message", onMsg);
        }
        timer = setTimeout(function () { finish("waiting"); }, timeoutMs);
        try {
          var msg = { type: "starlight-handin", id: id, receipt: receipt };
          if (photo) msg.photo = photo;
          framed.parent.postMessage(msg, framed.origin);
        } catch (_) {
          finish("waiting");
        }
      });
  }

  function mayBeInClass() {
    try {
      var mark = JSON.parse(localStorage.getItem(JOIN_MARK_KEY) || "null");
      return Boolean(mark && Date.now() - Number(mark.at) < JOIN_MARK_MS);
    } catch (_) {
      return false;
    }
  }

  function removeReceipt(db, id) {
    return new Promise(function (resolve) {
      try {
        var tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(id);
        tx.oncomplete = tx.onerror = function () { resolve(); };
      } catch (_) {
        resolve();
      }
    });
  }

  // Work stays saved only while a class can still collect it. Otherwise the next student on a shared
  // device could send it.
  function sendViaStore(receipt, photo, opts, id, timeoutMs, validStatuses) {
    var answered = false;
    var BC = opts.BroadcastChannel || (typeof BroadcastChannel !== "undefined" ? BroadcastChannel : null);

    return openDb(opts).then(function (db) {
      return putReceipt(db, id, receipt, photo).then(function () {
        if (!BC) return "waiting";
        return new Promise(function (resolve) {
          var settled = false;
          var ch = null;
          var timer = null;

          function finish(status) {
            if (settled) return;
            settled = true;
            if (timer) clearTimeout(timer);
            if (ch && typeof ch.close === "function") {
              try { ch.close(); } catch (_) {}
            }
            resolve(status);
          }

          try {
            ch = new BC(CHANNEL_NAME);
          } catch (_) {
            finish("waiting");
            return;
          }

          var onMsg = function (ev) {
            var data = ev && ev.data ? ev.data : ev;
            if (!data || data.id !== id) return;
            if (data.type === "handin-reply" && validStatuses[data.status]) {
              answered = true;
              finish(resolveReplyStatus(data, Boolean(photo)));
            }
          };

          if (typeof ch.addEventListener === "function") {
            ch.addEventListener("message", onMsg);
          } else {
            ch.onmessage = onMsg;
          }

          timer = setTimeout(function () { finish("waiting"); }, timeoutMs);
          try {
            ch.postMessage({ type: "handin", id: id });
          } catch (_) {
            finish("waiting");
          }
        });
      }).then(function (status) {
        if (status === "waiting" && !answered && !mayBeInClass()) status = "no-class";
        if (status !== "no-class" && status !== "not-joined") return status;
        return removeReceipt(db, id).then(function () { return status; });
      });
    }).catch(function () {
      return "waiting";
    });
  }

  function messageFor(status) {
    return MESSAGES[status] || MESSAGES.waiting;
  }

  return {
    DB_NAME: DB_NAME,
    STORE_NAME: STORE_NAME,
    CHANNEL_NAME: CHANNEL_NAME,
    TIMEOUT_MS: TIMEOUT_MS,
    MESSAGES: MESSAGES,
    send: send,
    messageFor: messageFor
  };
});
