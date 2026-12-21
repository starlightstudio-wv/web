/**
 * Starlight EDU — Shared QR Scanner (edu-shared/qr-scan.js)
 *
 * Uses native BarcodeDetector when available; otherwise lazy-loads
 * vendor/jsQR.js once on first scan and decodes frames on a canvas
 * at most 640 px wide (~8 frames/sec).
 *
 * Starlight EDU, a Starlight Studio app by Jeff Groff.
 * https://starlightstudio.cc
 * © 2026 Jeff Groff. All rights reserved. Licensed exclusively to Starlight Studio.
 */
(function (root) {
  "use strict";

  var jsQrPromise = null;
  var scriptBaseUrl = null;
  try {
    if (typeof document !== "undefined" && document.currentScript && document.currentScript.src) {
      scriptBaseUrl = new URL("./vendor/jsQR.js", document.currentScript.src).href;
    }
  } catch (_) {}

  function resolveJsQrUrl() {
    if (scriptBaseUrl) return scriptBaseUrl;
    return "/shared/vendor/jsQR.js";
  }

  function loadJsQr() {
    if (typeof root.jsQR === "function") {
      return Promise.resolve(root.jsQR);
    }
    if (jsQrPromise) return jsQrPromise;
    jsQrPromise = new Promise(function (resolve, reject) {
      if (typeof document === "undefined" || !document.createElement) {
        jsQrPromise = null;
        reject(new Error("Cannot load QR decoder in this environment."));
        return;
      }
      var existing = document.querySelector("script[data-starlight-jsqr]");
      if (existing) {
        existing.addEventListener("load", function () {
          if (typeof root.jsQR === "function") resolve(root.jsQR);
          else reject(new Error("QR decoder failed to initialize."));
        });
        existing.addEventListener("error", function () {
          jsQrPromise = null;
          reject(new Error("Could not load QR decoder."));
        });
        return;
      }
      var script = document.createElement("script");
      script.src = resolveJsQrUrl();
      script.async = true;
      script.setAttribute("data-starlight-jsqr", "1");
      script.onload = function () {
        if (typeof root.jsQR === "function") {
          resolve(root.jsQR);
        } else {
          jsQrPromise = null;
          reject(new Error("QR decoder failed to initialize."));
        }
      };
      script.onerror = function () {
        jsQrPromise = null;
        reject(new Error("Could not load QR decoder."));
      };
      (document.head || document.body || document.documentElement).appendChild(script);
    });
    return jsQrPromise;
  }

  function isSupported() {
    return typeof navigator !== "undefined" &&
      Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === "function");
  }

  async function start(videoElement, onCode, opts) {
    opts = opts || {};
    if (!videoElement) {
      throw new Error("A video element is required to start scanning.");
    }
    if (!isSupported()) {
      throw new Error("Camera access is not available in this browser.");
    }

    videoElement.setAttribute("playsinline", "");
    videoElement.setAttribute("muted", "");
    videoElement.playsInline = true;
    videoElement.muted = true;

    var hasNative = typeof root.BarcodeDetector === "function";
    var decoder = null;
    var jsQrFn = null;

    // Load jsQR only when BarcodeDetector is missing, before keeping camera open longer than needed.
    if (!hasNative) {
      jsQrFn = await loadJsQr();
    } else {
      decoder = new root.BarcodeDetector({ formats: ["qr_code"] });
    }

    var stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" }
    });
    videoElement.srcObject = stream;
    if (typeof videoElement.play === "function") {
      await videoElement.play();
    }

    var active = true;
    var timer = null;
    var rafId = null;
    var canvas = null;
    var ctx = null;
    var intervalMs = Number(opts.intervalMs || 125); // ~8 fps

    function stopTracks() {
      try {
        if (stream && typeof stream.getTracks === "function") {
          stream.getTracks().forEach(function (t) {
            if (t && typeof t.stop === "function") t.stop();
          });
        }
      } catch (_) {}
      try {
        if (videoElement.srcObject === stream) videoElement.srcObject = null;
      } catch (_) {}
    }

    function stop() {
      if (!active) return;
      active = false;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      if (rafId !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      stopTracks();
    }

    async function tickNative() {
      if (!active) return;
      try {
        var codes = await decoder.detect(videoElement);
        if (active && Array.isArray(codes)) {
          for (var i = 0; i < codes.length; i++) {
            var raw = codes[i] && codes[i].rawValue;
            if (raw && active) onCode(String(raw));
          }
        }
      } catch (_) {}
      if (!active) return;
      if (typeof requestAnimationFrame === "function") {
        rafId = requestAnimationFrame(tickNative);
      } else {
        timer = setTimeout(tickNative, intervalMs);
      }
    }

    function tickJsQr() {
      if (!active) return;
      try {
        var vw = videoElement.videoWidth || 0;
        var vh = videoElement.videoHeight || 0;
        if (vw > 0 && vh > 0) {
          var scale = vw > 640 ? 640 / vw : 1;
          var w = Math.max(1, Math.round(vw * scale));
          var h = Math.max(1, Math.round(vh * scale));
          if (!canvas) {
            canvas = document.createElement("canvas");
            ctx = canvas.getContext("2d", { willReadFrequently: true });
          }
          if (canvas.width !== w) canvas.width = w;
          if (canvas.height !== h) canvas.height = h;
          ctx.drawImage(videoElement, 0, 0, w, h);
          var img = ctx.getImageData(0, 0, w, h);
          var result = jsQrFn(img.data, w, h, { inversionAttempts: "dontInvert" });
          if (result && result.data && active) {
            onCode(String(result.data));
          }
        }
      } catch (_) {}
      if (active) {
        timer = setTimeout(tickJsQr, intervalMs);
      }
    }

    if (hasNative) {
      tickNative();
    } else {
      tickJsQr();
    }

    return {
      stop: stop,
      mode: hasNative ? "native" : "jsqr"
    };
  }

  var api = {
    start: start,
    isSupported: isSupported,
    _loadJsQr: loadJsQr,
    _resetForTests: function () { jsQrPromise = null; }
  };

  root.StarlightQrScan = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
