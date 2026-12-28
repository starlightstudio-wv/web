/**
 * Starlight Studio — Shared App Update Handler (app-updates.js)
 * © 2026 Jeff Groff. All rights reserved. Licensed exclusively to Starlight Studio.
 *
 * Registers ./sw.js, checks for updates when returning to a visible tab (at most once an hour),
 * and handles reload / update banner logic without interrupting active work.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.StarlightUpdates = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var ONE_HOUR_MS = 60 * 60 * 1000;
  var BANNER_ID = "sw-update-banner";
  var DEFAULT_MSG = "A new version is ready. Save your work, then reload.";
  var SAVE_FAIL_MSG = "Couldn't save. Save your class, then reload.";

  var activeController = null;
  var state = {
    started: false,
    hadController: false,
    pending: false,
    reloading: false,
    lastCheckAt: 0,
    registration: null,
    opts: null,
    bannerEl: null
  };

  function safeBool(fn) {
    if (typeof fn !== "function") return false;
    try { return Boolean(fn()); } catch (_) { return false; }
  }

  function removeBanner() {
    var existing = state.bannerEl || (typeof document !== "undefined" && document.getElementById(BANNER_ID));
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
    state.bannerEl = null;
  }

  function showUpdateBanner(overrideMsg) {
    if (typeof document === "undefined" || !document.body) return;
    var opts = state.opts || {};
    var accent = opts.accent || "#2563eb";
    var message = overrideMsg || opts.message || DEFAULT_MSG;
    var existing = document.getElementById(BANNER_ID);
    if (existing) {
      var msgEl = existing.querySelector("[data-sw-update-msg='1']");
      if (msgEl) msgEl.textContent = message;
      var btnEl = existing.querySelector("button");
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.textContent = "Reload";
      }
      state.bannerEl = existing;
      return;
    }

    var banner = document.createElement("div");
    banner.id = BANNER_ID;
    banner.setAttribute("role", "status");
    banner.style.cssText =
      "position:fixed;bottom:42px;left:50%;transform:translateX(-50%);z-index:9999;" +
      "display:flex;align-items:center;gap:10px;padding:8px 12px;border-radius:10px;" +
      "background:#1e293b;color:#f8fafc;font:500 13px/1.35 system-ui,-apple-system,sans-serif;" +
      "box-shadow:0 8px 24px rgba(15,23,42,0.28);width:max-content;max-width:calc(100vw - 24px);" +
      "box-sizing:border-box;flex-wrap:wrap;justify-content:center;";

    var msg = document.createElement("span");
    msg.setAttribute("data-sw-update-msg", "1");
    msg.textContent = message;
    msg.style.cssText = "flex:1 1 auto;min-width:0;text-align:center;";

    var btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "Reload";
    btn.style.cssText =
      "min-height:44px;padding:8px 16px;border:none;border-radius:8px;" +
      "background:" + accent + ";color:#fff;font-weight:700;font-size:13.5px;" +
      "cursor:pointer;flex:0 0 auto;white-space:nowrap;";

    btn.addEventListener("click", function () {
      if (state.reloading) return;
      if (typeof opts.beforeReload === "function") {
        btn.disabled = true;
        btn.textContent = "Saving…";
        Promise.resolve().then(function () {
          return opts.beforeReload();
        }).then(function (ok) {
          if (ok === false || typeof ok === "string") { // Not yet. A string says why.
            btn.disabled = false;
            btn.textContent = "Reload";
            msg.textContent = ok || message;
            return;
          }
          doReload();
        }).catch(function () {
          btn.disabled = false;
          btn.textContent = "Reload";
          msg.textContent = SAVE_FAIL_MSG;
        });
      } else {
        doReload();
      }
    });

    banner.appendChild(msg);
    banner.appendChild(btn);
    document.body.appendChild(banner);
    state.bannerEl = banner;
  }

  function doReload() {
    if (state.reloading) return;
    state.reloading = true;
    state.pending = false;
    try {
      if (typeof window !== "undefined" && window.location && typeof window.location.reload === "function") {
        window.location.reload();
      }
    } catch (_) {
      state.reloading = false;
    }
  }

  function evaluatePending() {
    if (!state.pending || state.reloading) return;
    var opts = state.opts || {};
    if (safeBool(opts.isBusy)) {
      return;
    }
    if (safeBool(opts.canReload)) {
      doReload();
    } else {
      state.pending = false;
      showUpdateBanner();
    }
  }

  function askControllerVersion(controller, cb) {
    var done = false;
    var finish = function (ver) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      cb(ver);
    };
    var timer = setTimeout(function () { finish(null); }, 2000);
    try {
      if (typeof MessageChannel === "undefined" || !controller || typeof controller.postMessage !== "function") {
        finish(null);
        return;
      }
      var ch = new MessageChannel();
      ch.port1.onmessage = function (ev) {
        var ver = ev && ev.data && typeof ev.data.version === "string" ? ev.data.version : null;
        finish(ver);
      };
      controller.postMessage({ type: "version" }, [ch.port2]);
    } catch (_) {
      finish(null);
    }
  }

  function onControllerChange() {
    if (!state.hadController || state.reloading) return;
    var opts = state.opts || {};
    var pageVersion = typeof opts.version === "string" && opts.version ? opts.version : null;
    if (pageVersion && typeof navigator !== "undefined" && navigator.serviceWorker && navigator.serviceWorker.controller) {
      askControllerVersion(navigator.serviceWorker.controller, function (ctrlVersion) {
        if (state.reloading) return;
        if (ctrlVersion && ctrlVersion === pageVersion) {
          state.pending = false;
          return;
        }
        state.pending = true;
        evaluatePending();
      });
      return;
    }
    state.pending = true;
    evaluatePending();
  }

  function onVisibilityChange() {
    if (typeof document === "undefined" || document.visibilityState !== "visible") return;
    var reg = state.registration;
    if (!reg || typeof reg.update !== "function") return;
    var now = Date.now();
    if (now - state.lastCheckAt >= ONE_HOUR_MS) {
      state.lastCheckAt = now;
      try {
        var p = reg.update();
        if (p && typeof p.catch === "function") p.catch(function () {});
      } catch (_) {}
    }
  }

  function start(opts) {
    state.opts = opts || {};
    state.pending = false;
    state.reloading = false;
    state.lastCheckAt = Date.now();
    removeBanner();

    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
      return null;
    }
    var sw = navigator.serviceWorker;
    state.hadController = Boolean(sw.controller);
    if (activeController && typeof sw.removeEventListener === "function") {
      sw.removeEventListener("controllerchange", activeController);
    }
    activeController = onControllerChange;
    if (typeof sw.addEventListener === "function") {
      sw.addEventListener("controllerchange", activeController);
    }
    if (!state.started && typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("visibilitychange", onVisibilityChange);
    }
    state.started = true;

    try {
      var regPromise = sw.register("./sw.js");
      if (regPromise && typeof regPromise.then === "function") {
        regPromise.then(function (reg) {
          state.registration = reg || null;
        }).catch(function () {});
      }
      return regPromise;
    } catch (_) {
      return null;
    }
  }

  function recheck() {
    evaluatePending();
  }

  function resetForTests() {
    removeBanner();
    if (activeController && typeof navigator !== "undefined" && navigator.serviceWorker && typeof navigator.serviceWorker.removeEventListener === "function") {
      navigator.serviceWorker.removeEventListener("controllerchange", activeController);
    }
    activeController = null;
    state = {
      started: false,
      hadController: false,
      pending: false,
      reloading: false,
      lastCheckAt: 0,
      registration: null,
      opts: null,
      bannerEl: null
    };
  }

  return {
    start: start,
    recheck: recheck,
    _resetForTests: resetForTests
  };
});
