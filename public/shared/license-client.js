/**
 * Starlight Studio Freemium Client Module (zero-dependency vanilla JS)
 *
 * Works across all standalone HTML lessons and PWAs on starlightstudio.cc.
 *
 * Features:
 *   - Shared localStorage persistence for JWT, license code, deviceId, and clock guard
 *   - Web Crypto API (AES-256-GCM) in-memory decryption of:
 *       * Whole-body encrypted HTML lessons (#sl-protected-page)
 *       * Partial-block encrypted HTML previews (#sl-protected-block)
 *       * Encrypted JS bundles for PWAs via StarlightLicense.loadEncryptedBundle(url)
 *   - Offline grace-period verification + backward-clock tampering check
 *   - Silent online heartbeat ping to refresh JWT & update device lastSeen
 *   - keyVersion mismatch detection for clean key-rotation upgrades
 *   - Public API:
 *       StarlightLicense.isUnlocked()
 *       StarlightLicense.onStatusChange(callback)
 *       StarlightLicense.activate(code)
 *       StarlightLicense.openUnlockModal()
 *       StarlightLicense.loadEncryptedBundle(url)
 *       StarlightLicense.getStatus()
 */
(function (global) {
  "use strict";

  const STORAGE_KEYS = {
    DEVICE_ID: "sl_device_id",
    LICENSE_CODE: "sl_license_code",
    TOKEN: "sl_license_token",
    MAX_CLOCK: "sl_max_seen_clock",
  };

  const cfg = Object.assign(
    {
      apiBase: "",
      unlockUrl: "/unlock.html",
      subscribeUrl: "/unlock.html#subscribe",
      previewMode: false,
    },
    global.STARLIGHT_LICENSE_CONFIG || {}
  );

  const listeners = new Set();
  let currentTokenPayload = null;
  let initialized = false;

  // ---------------------------------------------------------------------------
  // Helpers: Storage, Device ID, JWT Decode, Clock Guard
  // ---------------------------------------------------------------------------
  function getStorage(key) {
    try {
      return global.localStorage.getItem(key);
    } catch (_) {
      return null;
    }
  }

  function setStorage(key, val) {
    try {
      global.localStorage.setItem(key, val);
    } catch (_) {}
  }

  function removeStorage(key) {
    try {
      global.localStorage.removeItem(key);
    } catch (_) {}
  }

  function getOrCreateDeviceId() {
    let id = getStorage(STORAGE_KEYS.DEVICE_ID);
    if (!id) {
      if (global.crypto && typeof global.crypto.randomUUID === "function") {
        id = "dev_" + global.crypto.randomUUID();
      } else {
        id =
          "dev_" +
          Math.random().toString(36).slice(2) +
          Date.now().toString(36);
      }
      setStorage(STORAGE_KEYS.DEVICE_ID, id);
    }
    return id;
  }

  function decodeJwtPayload(token) {
    if (!token || typeof token !== "string") return null;
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    try {
      const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
      const json = atob(b64 + pad);
      return JSON.parse(json);
    } catch (_) {
      return null;
    }
  }

  function checkAndAdvanceClock() {
    const now = Date.now();
    const prevMax = parseInt(getStorage(STORAGE_KEYS.MAX_CLOCK) || "0", 10);
    // Allow up to 1 hour of normal timezone/NTP jitter, flag large backward jumps
    if (prevMax > 0 && now < prevMax - 60 * 60 * 1000) {
      return { ok: false, reason: "clock_tamper", now };
    }
    if (now > prevMax) {
      setStorage(STORAGE_KEYS.MAX_CLOCK, String(now));
    }
    return { ok: true, now };
  }

  function isPayloadValidOffline(payload) {
    if (!payload || !payload.contentKey || !payload.exp) {
      return { valid: false, reason: "missing_token" };
    }
    const clock = checkAndAdvanceClock();
    if (!clock.ok) {
      return { valid: false, reason: "clock_tamper" };
    }
    if (clock.now > payload.exp * 1000) {
      return { valid: false, reason: "expired" };
    }
    return { valid: true, payload };
  }

  function base64ToBytes(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }

  function hexToBytes(hex) {
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
    }
    return bytes;
  }

  // ---------------------------------------------------------------------------
  // Web Crypto AES-256-GCM Decryption
  // ---------------------------------------------------------------------------
  async function decryptPayload(encObj, contentKeyHex) {
    if (!encObj || !encObj.iv || !encObj.data) {
      throw new Error("Invalid encrypted payload");
    }
    if (
      currentTokenPayload &&
      typeof encObj.v === "number" &&
      typeof currentTokenPayload.keyVersion === "number" &&
      encObj.v > currentTokenPayload.keyVersion
    ) {
      const err = new Error("KEY_VERSION_MISMATCH");
      err.code = "KEY_VERSION_MISMATCH";
      throw err;
    }

    const keyBytes = hexToBytes(contentKeyHex);
    const cryptoKey = await global.crypto.subtle.importKey(
      "raw",
      keyBytes,
      { name: "AES-GCM" },
      false,
      ["decrypt"]
    );

    const iv = base64ToBytes(encObj.iv);
    const combined = base64ToBytes(encObj.data);

    const plainBuf = await global.crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv },
      cryptoKey,
      combined
    );

    return new TextDecoder().decode(plainBuf);
  }

  // ---------------------------------------------------------------------------
  // Network: Activation & Silent Heartbeat
  // ---------------------------------------------------------------------------
  async function verifyWithServer(code) {
    if (!cfg.apiBase) {
      throw new Error("License server URL (apiBase) is not configured.");
    }
    const deviceId = getOrCreateDeviceId();
    const res = await fetch(cfg.apiBase.replace(/\/+$/, "") + "/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: code.trim(), deviceId: deviceId }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || "License verification failed");
      err.status = res.status;
      throw err;
    }
    setStorage(STORAGE_KEYS.LICENSE_CODE, code.trim().toUpperCase());
    setStorage(STORAGE_KEYS.TOKEN, data.token);
    setStorage(STORAGE_KEYS.MAX_CLOCK, String(Date.now()));
    currentTokenPayload = decodeJwtPayload(data.token);
    notifyListeners();
    return data;
  }

  async function silentHeartbeat() {
    const code = getStorage(STORAGE_KEYS.LICENSE_CODE);
    if (!code || !cfg.apiBase || !global.navigator.onLine) return;
    try {
      await verifyWithServer(code);
    } catch (err) {
      // If server explicitly revoked/rejected (403/404), clear local token
      if (err && (err.status === 403 || err.status === 404)) {
        removeStorage(STORAGE_KEYS.TOKEN);
        currentTokenPayload = null;
        notifyListeners();
      }
      // Network/offline errors leave existing offline grace token intact
    }
  }

  // ---------------------------------------------------------------------------
  // DOM Injection & Lock Gate UI
  // ---------------------------------------------------------------------------
  function executeScriptsIn(container) {
    const scripts = Array.from(container.querySelectorAll("script"));
    for (const oldScript of scripts) {
      const newScript = document.createElement("script");
      for (const attr of oldScript.attributes) {
        newScript.setAttribute(attr.name, attr.value);
      }
      newScript.textContent = oldScript.textContent;
      oldScript.parentNode.replaceChild(newScript, oldScript);
    }
  }

  async function unlockProtectedDom() {
    if (!currentTokenPayload) return false;

    const wholePageEl = document.getElementById("sl-protected-page");
    const blockEl = document.getElementById("sl-protected-block");
    const gateRoot = document.getElementById("sl-gate-root");

    if (wholePageEl) {
      const encObj = JSON.parse(wholePageEl.getAttribute("data-sl-payload"));
      const html = await decryptPayload(encObj, currentTokenPayload.contentKey);
      if (gateRoot) gateRoot.remove();
      wholePageEl.insertAdjacentHTML("afterend", html);
      const parent = wholePageEl.parentElement;
      wholePageEl.remove();
      // Remove gate scripts before executing restored scripts
      executeScriptsIn(parent);
      return true;
    }

    if (blockEl) {
      const encObj = JSON.parse(blockEl.getAttribute("data-sl-payload"));
      const html = await decryptPayload(encObj, currentTokenPayload.contentKey);
      if (gateRoot) gateRoot.remove();
      blockEl.innerHTML = html;
      blockEl.removeAttribute("data-sl-payload");
      executeScriptsIn(blockEl);
      return true;
    }

    return true;
  }

  function renderGateUi(reason) {
    const gateRoot = document.getElementById("sl-gate-root");
    if (!gateRoot) return;

    let msg =
      "Subscribe to Starlight Studio to unlock this lesson and all interactive tools.";
    if (reason === "expired") {
      msg =
        "Your offline grace period has expired. Connect to the internet or enter your license code to continue.";
    } else if (reason === "clock_tamper") {
      msg =
        "Your device clock appears out of sync. Connect to the internet to refresh your license.";
    } else if (reason === "KEY_VERSION_MISMATCH") {
      msg =
        "This lesson was recently updated. Connect to the internet once to refresh your access.";
    }

    gateRoot.innerHTML = `
      <div style="max-width:460px;margin:48px auto;padding:28px 24px;border-radius:12px;border:1px solid var(--border,#d9d1bf);background:var(--surface,#fbf8f1);color:var(--text,#2b2a24);font-family:system-ui,-apple-system,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,0.12);text-align:center;">
        <div style="font-size:28px;margin-bottom:8px;">🔒</div>
        <h2 style="margin:0 0 8px;font-size:20px;">Starlight Studio Access</h2>
        <p style="margin:0 0 18px;font-size:14.5px;line-height:1.5;color:var(--text-mid,#5a574b);">${msg}</p>
        <form id="sl-inline-form" style="display:flex;gap:8px;margin-bottom:12px;">
          <input id="sl-code-input" type="text" placeholder="e.g. 7K9P-M4X2" autocomplete="off"
            style="flex:1;padding:10px 12px;border-radius:8px;border:1px solid var(--border,#d9d1bf);background:var(--input-bg,#fff);color:var(--text,#2b2a24);font-family:monospace;font-size:15px;text-transform:uppercase;" />
          <button type="submit"
            style="padding:10px 16px;border:none;border-radius:8px;background:var(--accent,#2e7046);color:#fff;font-weight:600;cursor:pointer;">Unlock</button>
        </form>
        <div id="sl-gate-err" style="min-height:18px;font-size:13px;color:#b8402c;margin-bottom:10px;"></div>
        <div style="display:flex;justify-content:center;gap:14px;font-size:13.5px;">
          <a href="${cfg.subscribeUrl}" style="color:var(--accent,#2e7046);font-weight:600;text-decoration:none;">Subscribe</a>
          <span style="opacity:0.4;">•</span>
          <a href="${cfg.unlockUrl}#recover" style="color:var(--text-mid,#5a574b);text-decoration:none;">Forgot Code?</a>
        </div>
      </div>
    `;

    const form = document.getElementById("sl-inline-form");
    const input = document.getElementById("sl-code-input");
    const errEl = document.getElementById("sl-gate-err");

    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      errEl.textContent = "";
      const code = input.value.trim();
      if (!code) {
        errEl.textContent = "Please enter your license code.";
        return;
      }
      try {
        await verifyWithServer(code);
        await unlockProtectedDom();
      } catch (err) {
        errEl.textContent = err.message || "Invalid license code.";
      }
    });
  }

  function openUnlockModal() {
    let modal = document.getElementById("sl-unlock-modal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "sl-unlock-modal";
      modal.style.cssText =
        "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,0.55);display:flex;align-items:center;justify-content:center;padding:16px;";
      modal.innerHTML = `
        <div style="position:relative;max-width:420px;width:100%;background:var(--surface,#fbf8f1);color:var(--text,#2b2a24);border-radius:12px;padding:24px;font-family:system-ui,-apple-system,sans-serif;box-shadow:0 16px 40px rgba(0,0,0,0.3);">
          <button id="sl-modal-close" aria-label="Close" style="position:absolute;top:10px;right:12px;border:none;background:none;font-size:22px;cursor:pointer;color:inherit;">×</button>
          <h3 style="margin:0 0 8px;font-size:18px;">Unlock Full Access</h3>
          <p style="margin:0 0 14px;font-size:14px;line-height:1.45;color:var(--text-mid,#5a574b);">Enter your Starlight Studio license code to unlock all tools and lessons on this device.</p>
          <form id="sl-modal-form" style="display:flex;gap:8px;margin-bottom:10px;">
            <input id="sl-modal-input" type="text" placeholder="7K9P-M4X2" style="flex:1;padding:9px 11px;border-radius:7px;border:1px solid #ccc;font-family:monospace;font-size:15px;text-transform:uppercase;" />
            <button type="submit" style="padding:9px 15px;border:none;border-radius:7px;background:#2e7046;color:#fff;font-weight:600;cursor:pointer;">Unlock</button>
          </form>
          <div id="sl-modal-err" style="min-height:18px;font-size:13px;color:#b8402c;margin-bottom:8px;"></div>
          <div style="font-size:13px;display:flex;gap:12px;">
            <a href="${cfg.subscribeUrl}" style="color:#2e7046;font-weight:600;text-decoration:none;">Subscribe</a>
            <a href="${cfg.unlockUrl}#recover" style="color:#5a574b;text-decoration:none;">Forgot Code?</a>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
      document
        .getElementById("sl-modal-close")
        .addEventListener("click", () => (modal.style.display = "none"));
      document
        .getElementById("sl-modal-form")
        .addEventListener("submit", async function (e) {
          e.preventDefault();
          const errEl = document.getElementById("sl-modal-err");
          const val = document.getElementById("sl-modal-input").value.trim();
          errEl.textContent = "";
          try {
            await verifyWithServer(val);
            modal.style.display = "none";
            await unlockProtectedDom();
          } catch (err) {
            errEl.textContent = err.message || "Invalid license code.";
          }
        });
    }
    modal.style.display = "flex";
  }

  function notifyListeners() {
    const unlocked = isUnlocked();
    for (const cb of listeners) {
      try {
        cb(unlocked, getStatus());
      } catch (_) {}
    }
  }

  function isUnlocked() {
    const check = isPayloadValidOffline(currentTokenPayload);
    return check.valid;
  }

  function getStatus() {
    const check = isPayloadValidOffline(currentTokenPayload);
    return {
      unlocked: check.valid,
      reason: check.reason || null,
      code: getStorage(STORAGE_KEYS.LICENSE_CODE),
      expiresAt: currentTokenPayload ? currentTokenPayload.exp * 1000 : null,
      keyVersion: currentTokenPayload ? currentTokenPayload.keyVersion : null,
    };
  }

  async function loadEncryptedBundle(bundleUrl) {
    if (!isUnlocked()) {
      throw new Error("License required to load encrypted bundle.");
    }
    const res = await fetch(bundleUrl);
    if (!res.ok) throw new Error("Failed to fetch encrypted bundle.");
    const encObj = await res.json();
    const jsSource = await decryptPayload(encObj, currentTokenPayload.contentKey);
    const script = document.createElement("script");
    script.textContent = jsSource;
    document.head.appendChild(script);
    return true;
  }

  async function init() {
    if (initialized) return;
    initialized = true;

    const rawToken = getStorage(STORAGE_KEYS.TOKEN);
    currentTokenPayload = decodeJwtPayload(rawToken);
    let check = isPayloadValidOffline(currentTokenPayload);

    // If offline check fails or we are online with a saved code, try silent refresh
    const savedCode = getStorage(STORAGE_KEYS.LICENSE_CODE);
    if (savedCode && global.navigator.onLine && cfg.apiBase) {
      if (!check.valid) {
        try {
          await verifyWithServer(savedCode);
          check = isPayloadValidOffline(currentTokenPayload);
        } catch (_) {}
      } else {
        // Non-blocking background heartbeat
        silentHeartbeat();
      }
    }

    if (check.valid) {
      try {
        await unlockProtectedDom();
      } catch (err) {
        if (err && err.code === "KEY_VERSION_MISMATCH") {
          renderGateUi("KEY_VERSION_MISMATCH");
        } else {
          renderGateUi("missing_token");
        }
      }
    } else {
      renderGateUi(check.reason);
    }

    notifyListeners();
  }

  global.StarlightLicense = {
    isUnlocked: isUnlocked,
    getStatus: getStatus,
    onStatusChange: function (cb) {
      listeners.add(cb);
      return function () {
        listeners.delete(cb);
      };
    },
    activate: verifyWithServer,
    openUnlockModal: openUnlockModal,
    loadEncryptedBundle: loadEncryptedBundle,
    init: init,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})(window);
