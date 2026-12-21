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

  var MESSAGES = {
    sent: "Handed in \u2713",
    "not-joined": "Join your class session first.",
    "not-collecting": "Your teacher isn't collecting lessons right now.",
    waiting: "Switch to your class tab to finish handing in."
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

  function putReceipt(db, id, receipt) {
    return new Promise(function (resolve, reject) {
      try {
        var tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put({ id: id, receipt: receipt, createdAt: Date.now() }, id);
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

  function send(receipt, opts) {
    opts = opts || {};
    var timeoutMs = typeof opts.timeoutMs === "number" ? opts.timeoutMs : TIMEOUT_MS;
    var id = makeId();
    var validStatuses = { sent: true, "not-joined": true, "not-collecting": true, waiting: true };

    var framed = getSameOriginParent(opts);
    if (framed) {
      // In a Starlight Live frame the receipt goes straight to Live. If nothing answers (the
      // parent isn't Live) or Live can't send it yet, fall back to the hand-off store, so the
      // receipt is kept and "Switch to your class tab" is true.
      return sendFramed(framed, receipt, id, timeoutMs, validStatuses).then(function (status) {
        return status === "waiting" ? sendViaStore(receipt, opts, makeId(), timeoutMs, validStatuses) : status;
      });
    }
    return sendViaStore(receipt, opts, id, timeoutMs, validStatuses);
  }

  function sendFramed(framed, receipt, id, timeoutMs, validStatuses) {
      return new Promise(function (resolve) {
        var settled = false;
        var timer = null;

        function onMsg(ev) {
          if (!ev || ev.origin !== framed.origin || ev.source !== framed.parent) return;
          var data = ev.data;
          if (!data || data.type !== "starlight-handin-reply" || data.id !== id) return;
          if (validStatuses[data.status]) finish(data.status);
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
          framed.parent.postMessage({ type: "starlight-handin", id: id, receipt: receipt }, framed.origin);
        } catch (_) {
          finish("waiting");
        }
      });
  }

  function sendViaStore(receipt, opts, id, timeoutMs, validStatuses) {
    var BC = opts.BroadcastChannel || (typeof BroadcastChannel !== "undefined" ? BroadcastChannel : null);

    return openDb(opts).then(function (db) {
      return putReceipt(db, id, receipt).then(function () {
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
              finish(data.status);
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
