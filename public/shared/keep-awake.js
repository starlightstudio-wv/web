/* Starlight keep-awake helper (C10)
 * Uses Screen Wake Lock when available; silently no-ops on error or unsupported browsers.
 */
(function (root) {
  "use strict";

  var wanted = false;
  var sentinel = null;
  var requesting = false;
  var bound = false;

  async function acquire() {
    if (!wanted || sentinel || requesting) return;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    var wl = typeof navigator !== "undefined" && navigator.wakeLock;
    if (!wl || typeof wl.request !== "function") return;
    requesting = true;
    try {
      var s = await wl.request("screen");
      if (!wanted) {
        try { await s.release(); } catch (_e) {}
        return;
      }
      sentinel = s;
      if (s && typeof s.addEventListener === "function") {
        s.addEventListener("release", function () {
          if (sentinel === s) sentinel = null;
        });
      }
    } catch (_err) {
      // Ignore Wake Lock errors (permission denied, low battery, unsupported).
    } finally {
      requesting = false;
    }
  }

  function release() {
    var s = sentinel;
    sentinel = null;
    if (s && typeof s.release === "function") {
      try { s.release(); } catch (_err) {}
    }
  }

  function onVisibilityChange() {
    if (wanted && typeof document !== "undefined" && document.visibilityState === "visible") {
      acquire();
    }
  }

  function bindVisibility() {
    if (bound || typeof document === "undefined" || typeof document.addEventListener !== "function") return;
    bound = true;
    document.addEventListener("visibilitychange", onVisibilityChange);
  }

  function setActive(active) {
    bindVisibility();
    var next = Boolean(active);
    if (next === wanted) {
      if (wanted && !sentinel) acquire();
      return;
    }
    wanted = next;
    if (wanted) acquire();
    else release();
  }

  root.StarlightKeepAwake = {
    setActive: setActive,
    isActive: function () { return wanted; },
    hasLock: function () { return Boolean(sentinel); }
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
