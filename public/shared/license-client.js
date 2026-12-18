/**
 * Starlight Studio Freemium Client Module (zero-dependency vanilla JS)
 *
 * Works across all standalone HTML lessons and PWAs on starlightstudio.cc.
 *
 * Features:
 *   - Shared localStorage persistence for JWT, license code, key ring, deviceId, and clock guard
 *   - Web Crypto API (AES-256-GCM) in-memory decryption of:
 *       * Whole-body encrypted HTML lessons (#sl-protected-page)
 *       * Partial-block encrypted HTML previews (#sl-protected-block)
 *       * Encrypted JS bundles for PWAs via StarlightLicense.loadEncryptedBundle(url)
 *   - Offline grace-period verification + backward-clock tampering check
 *   - Silent online heartbeat ping on open and every 60 minutes while open
 *   - Non-blocking session notice when a background check is refused (never locks mid-session)
 *   - Classroom #XXXX-XXXX hash link prompt + history.replaceState cleanup
 *   - Safari / iOS storage persistence & one-time Home Screen tip
 *   - Public API:
 *       StarlightLicense.isUnlocked()
 *       StarlightLicense.onStatusChange(callback)
 *       StarlightLicense.activate(code)
 *       StarlightLicense.release()
 *       StarlightLicense.freeStudentSeats()
 *       StarlightLicense.getDeviceId()
 *       StarlightLicense.requestPersistentStorage()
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
    CONTENT_KEYS: "sl_content_keys",
    MAX_CLOCK: "sl_max_seen_clock",
    PENDING_RELEASE: "sl_pending_release",
    IOS_TIP_DISMISSED: "sl_ios_install_tip_dismissed",
  };

  const HEARTBEAT_INTERVAL_MS = 60 * 60 * 1000; // 60 minutes

  const cfg = Object.assign(
    {
      apiBase: "",
      unlockUrl: "/unlock/",
      subscribeUrl: "/support/#subscribe",
      previewMode: false,
      keyIds: [],
    },
    global.STARLIGHT_LICENSE_CONFIG || {}
  );

  const listeners = new Set();
  let currentTokenPayload = null;
  let initialized = false;
  let heartbeatTimer = null;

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

  function getStoredKeys() {
    try {
      const raw = getStorage(STORAGE_KEYS.CONTENT_KEYS);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function mergeStoredKeys(newKeys) {
    if (!newKeys || typeof newKeys !== "object") return;
    const merged = Object.assign({}, getStoredKeys(), newKeys);
    setStorage(STORAGE_KEYS.CONTENT_KEYS, JSON.stringify(merged));
  }

  function requestPersistentStorage() {
    try {
      if (
        global.navigator &&
        global.navigator.storage &&
        typeof global.navigator.storage.persist === "function"
      ) {
        return global.navigator.storage.persist().catch(() => false);
      }
    } catch (_) {}
    return Promise.resolve(false);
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
    if (!payload || !payload.exp) {
      return { valid: false, reason: "missing_token" };
    }
    const storedKeys = getStoredKeys();
    const hasKey =
      (payload.keys && Object.keys(payload.keys).length > 0) ||
      Object.keys(storedKeys).length > 0;
    if (!hasKey) {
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

  function collectPageKeyIds(extraIds) {
    const set = new Set();
    if (Array.isArray(cfg.keyIds)) {
      for (const k of cfg.keyIds) {
        if (typeof k === "string" && k.trim()) set.add(k.trim());
      }
    }
    if (Array.isArray(extraIds)) {
      for (const k of extraIds) {
        if (typeof k === "string" && k.trim()) set.add(k.trim());
      }
    }
    if (typeof document !== "undefined") {
      const els = [
        document.getElementById("sl-protected-page"),
        document.getElementById("sl-protected-block"),
      ];
      for (const el of els) {
        if (!el) continue;
        try {
          const raw = el.getAttribute("data-sl-payload");
          if (raw) {
            const parsed = JSON.parse(raw);
            set.add(parsed && parsed.keyId ? parsed.keyId : "v1");
          }
        } catch (_) {}
      }
    }
    for (const k of Object.keys(getStoredKeys())) {
      set.add(k);
    }
    if (set.size === 0) set.add("v1");
    return Array.from(set);
  }

  async function resolveKeyForPayload(encObj) {
    const keyId = encObj && encObj.keyId ? encObj.keyId : "v1";
    const fromPayload =
      currentTokenPayload &&
      currentTokenPayload.keys &&
      currentTokenPayload.keys[keyId];
    if (fromPayload) return fromPayload;

    const stored = getStoredKeys();
    if (stored[keyId]) return stored[keyId];

    // Attempt on-demand fetch if online with a saved license code
    const savedCode = getStorage(STORAGE_KEYS.LICENSE_CODE);
    if (savedCode && global.navigator && global.navigator.onLine && cfg.apiBase) {
      try {
        await verifyWithServer(savedCode, { keyIds: [keyId] });
        const refreshed = getStoredKeys();
        if (refreshed[keyId]) return refreshed[keyId];
        if (
          currentTokenPayload &&
          currentTokenPayload.keys &&
          currentTokenPayload.keys[keyId]
        ) {
          return currentTokenPayload.keys[keyId];
        }
      } catch (_) {}
    }

    const err = new Error("KEY_VERSION_MISMATCH");
    err.code = "KEY_VERSION_MISMATCH";
    throw err;
  }

  // ---------------------------------------------------------------------------
  // Web Crypto AES-256-GCM Decryption
  // ---------------------------------------------------------------------------
  async function decryptPayload(encObj, contentKeyHex) {
    if (!encObj || !encObj.iv || !encObj.data) {
      throw new Error("Invalid encrypted payload");
    }
    if (
      !encObj.keyId &&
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
  // UI Notices (non-blocking session notice & iOS Home Screen tip)
  // ---------------------------------------------------------------------------
  function showCalmNotice(message, opts) {
    if (typeof document === "undefined" || !document.body) return;
    const id = (opts && opts.id) || "sl-session-notice";
    let bar = document.getElementById(id);
    if (!bar) {
      bar = document.createElement("div");
      bar.id = id;
      bar.setAttribute("role", "status");
      bar.style.cssText =
        "position:fixed;bottom:16px;left:50%;transform:translateX(-50%);z-index:10000;max-width:480px;width:calc(100% - 32px);background:var(--surface,#fbf8f1);color:var(--text,#2b2a24);border:1px solid var(--border,#d9d1bf);border-left:4px solid var(--accent,#2e7046);border-radius:10px;padding:12px 14px;box-shadow:0 8px 24px rgba(0,0,0,0.18);font-family:system-ui,-apple-system,sans-serif;font-size:13.5px;line-height:1.45;display:flex;align-items:flex-start;gap:10px;";
      const span = document.createElement("span");
      span.style.flex = "1";
      span.textContent = message;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = "×";
      btn.setAttribute("aria-label", "Dismiss");
      btn.style.cssText =
        "border:none;background:none;color:inherit;font-size:18px;line-height:1;cursor:pointer;padding:0 2px;opacity:0.7;";
      btn.addEventListener("click", function () {
        if (opts && typeof opts.onDismiss === "function") opts.onDismiss();
        bar.remove();
      });
      bar.appendChild(span);
      bar.appendChild(btn);
      document.body.appendChild(bar);
    } else {
      const span = bar.querySelector("span");
      if (span) span.textContent = message;
    }
  }

  function maybeShowIosHomeScreenTip() {
    if (typeof document === "undefined" || typeof global.navigator === "undefined") return;
    if (getStorage(STORAGE_KEYS.IOS_TIP_DISMISSED) === "1") return;
    const ua = global.navigator.userAgent || "";
    const isIos =
      /iPad|iPhone|iPod/.test(ua) ||
      (global.navigator.platform === "MacIntel" &&
        global.navigator.maxTouchPoints > 1);
    const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
    const isStandalone =
      global.navigator.standalone === true ||
      (typeof global.matchMedia === "function" &&
        global.matchMedia("(display-mode: standalone)").matches);
    if (isIos && isSafari && !isStandalone) {
      showCalmNotice(
        "Add this app to your Home Screen to keep your license and work safe.",
        {
          id: "sl-ios-home-tip",
          onDismiss: function () {
            setStorage(STORAGE_KEYS.IOS_TIP_DISMISSED, "1");
          },
        }
      );
    }
  }

  // ---------------------------------------------------------------------------
  // Network: Activation, Release & Silent Heartbeat
  // ---------------------------------------------------------------------------
  async function verifyWithServer(code, opts) {
    if (!cfg.apiBase) {
      throw new Error("License server URL (apiBase) is not configured.");
    }
    const deviceId = getOrCreateDeviceId();
    const keyIds = collectPageKeyIds(opts && opts.keyIds);
    const body = {
      code: code.trim(),
      deviceId: deviceId,
      keyIds: keyIds,
    };
    if (opts && opts.heartbeat) {
      body.heartbeat = true;
    }
    if (opts && (opts.auto || opts.heartbeat)) {
      body.auto = true;
    }
    if (opts && opts.takeover) {
      body.takeover = true;
    }
    if (opts && typeof opts.tokenIssuedAt === "number") {
      body.tokenIssuedAt = opts.tokenIssuedAt;
    }

    const res = await fetch(cfg.apiBase.replace(/\/+$/, "") + "/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || "License verification failed");
      err.status = res.status;
      if (data.code) err.code = data.code;
      if (typeof data.canTakeover === "boolean") err.canTakeover = data.canTakeover;
      if (data.role !== undefined) err.role = data.role;
      throw err;
    }
    setStorage(STORAGE_KEYS.LICENSE_CODE, code.trim().toUpperCase());
    setStorage(STORAGE_KEYS.TOKEN, data.token);
    setStorage(STORAGE_KEYS.MAX_CLOCK, String(Date.now()));
    currentTokenPayload = decodeJwtPayload(data.token);
    if (data.keys) {
      mergeStoredKeys(data.keys);
    } else if (currentTokenPayload && currentTokenPayload.keys) {
      mergeStoredKeys(currentTokenPayload.keys);
    }
    requestPersistentStorage();
    notifyListeners();
    return data;
  }

  async function flushPendingRelease() {
    const raw = getStorage(STORAGE_KEYS.PENDING_RELEASE);
    if (!raw || !cfg.apiBase || !global.navigator.onLine) return;
    try {
      const pending = JSON.parse(raw);
      if (!pending || !pending.code || !pending.deviceId) {
        removeStorage(STORAGE_KEYS.PENDING_RELEASE);
        return;
      }
      const res = await fetch(cfg.apiBase.replace(/\/+$/, "") + "/release", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(pending),
      });
      if (res.ok || res.status === 400 || res.status === 404) {
        removeStorage(STORAGE_KEYS.PENDING_RELEASE);
      }
    } catch (_) {}
  }

  async function releaseDevice() {
    const code = getStorage(STORAGE_KEYS.LICENSE_CODE);
    const deviceId = getOrCreateDeviceId();
    removeStorage(STORAGE_KEYS.LICENSE_CODE);
    removeStorage(STORAGE_KEYS.TOKEN);
    removeStorage(STORAGE_KEYS.CONTENT_KEYS);
    currentTokenPayload = null;
    notifyListeners();
    if (!code || !cfg.apiBase) return { ok: true, offline: false };
    const payload = { code: code, deviceId: deviceId };
    if (!global.navigator.onLine) {
      setStorage(STORAGE_KEYS.PENDING_RELEASE, JSON.stringify(payload));
      return { ok: true, offline: true };
    }
    try {
      const res = await fetch(cfg.apiBase.replace(/\/+$/, "") + "/release", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error("Release request failed");
      removeStorage(STORAGE_KEYS.PENDING_RELEASE);
      return { ok: true, offline: false };
    } catch (_) {
      setStorage(STORAGE_KEYS.PENDING_RELEASE, JSON.stringify(payload));
      return { ok: true, offline: true };
    }
  }

  async function freeStudentSeats() {
    if (!cfg.apiBase) {
      throw new Error("License server URL (apiBase) is not configured.");
    }
    const token = getStorage(STORAGE_KEYS.TOKEN);
    if (!token) {
      const err = new Error("Open this page on the browser where you entered your Educator Key.");
      err.code = "INVALID_TOKEN";
      throw err;
    }
    const res = await fetch(cfg.apiBase.replace(/\/+$/, "") + "/free-student-seats", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify({ token: token }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || "Could not free student seats.");
      err.status = res.status;
      if (data.code) err.code = data.code;
      throw err;
    }
    return data;
  }

  function getStoredTokenIssuedAt() {
    if (currentTokenPayload && typeof currentTokenPayload.iat === "number") {
      return currentTokenPayload.iat;
    }
    const raw = getStorage(STORAGE_KEYS.TOKEN);
    const decoded = decodeJwtPayload(raw);
    return decoded && typeof decoded.iat === "number" ? decoded.iat : undefined;
  }

  async function silentHeartbeat() {
    const code = getStorage(STORAGE_KEYS.LICENSE_CODE);
    if (!code || !cfg.apiBase || !global.navigator.onLine) return;
    const tokenIssuedAt = getStoredTokenIssuedAt();
    try {
      await verifyWithServer(code, { heartbeat: true, auto: true, tokenIssuedAt: tokenIssuedAt });
    } catch (err) {
      // Never lock mid-session: keep currentTokenPayload in memory, clear stored
      // token so next open starts in Preview, and show a calm non-blocking notice.
      if (err && (err.status === 403 || err.status === 404)) {
        removeStorage(STORAGE_KEYS.TOKEN);
        if (err.code === "DEVICE_LIMIT_REACHED") {
          showCalmNotice(
            "All seats for this code are in use. This browser will return to Preview the next time you open the app."
          );
        } else {
          removeStorage(STORAGE_KEYS.LICENSE_CODE);
          if (err.code === "DEVICE_RESET") {
            showCalmNotice(
              "This code was reset or moved to another browser. This browser will return to Preview the next time you open the app."
            );
          } else {
            showCalmNotice(
              "This license is no longer active. This browser will return to Preview the next time you open the app."
            );
          }
        }
      }
      // Network/offline errors leave existing offline grace token intact
    }
  }

  function startHeartbeatTimer() {
    if (heartbeatTimer || typeof global.setInterval !== "function") return;
    heartbeatTimer = global.setInterval(function () {
      if (global.navigator && global.navigator.onLine) {
        silentHeartbeat();
      }
    }, HEARTBEAT_INTERVAL_MS);
  }

  // ---------------------------------------------------------------------------
  // Classroom Hash Link (#XXXX-XXXX or #EDU-XXXX-XXXX)
  // ---------------------------------------------------------------------------
  function checkClassroomHashLink() {
    if (typeof global.location === "undefined" || !global.location.hash) return;
    const m = global.location.hash.match(/^#((?:EDU-)?[A-Za-z0-9]{4}-[A-Za-z0-9]{4})$/i);
    if (!m) return;
    const code = m[1].toUpperCase();
    // Strip the code from the address bar immediately
    try {
      if (global.history && typeof global.history.replaceState === "function") {
        global.history.replaceState(
          null,
          "",
          global.location.pathname + global.location.search
        );
      }
    } catch (_) {}

    if (typeof document === "undefined" || !document.body) return;

    if (code.startsWith("EDU-")) {
      showCalmNotice(
        "That's an Educator Key. It works in one browser only; share the Student Key with your class.",
        { id: "sl-edu-hash-warning" }
      );
      return;
    }

    let modal = document.getElementById("sl-hash-prompt-modal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "sl-hash-prompt-modal";
      modal.style.cssText =
        "position:fixed;inset:0;z-index:10001;background:rgba(0,0,0,0.55);display:flex;align-items:center;justify-content:center;padding:16px;";
      modal.innerHTML = `
        <div style="position:relative;max-width:400px;width:100%;background:var(--surface,#fbf8f1);color:var(--text,#2b2a24);border-radius:12px;padding:24px;font-family:system-ui,-apple-system,sans-serif;box-shadow:0 16px 40px rgba(0,0,0,0.3);text-align:center;">
          <h3 style="margin:0 0 10px;font-size:18px;">Unlock with code <span id="sl-hash-code-label" style="font-family:monospace;"></span>?</h3>
          <p style="margin:0 0 16px;font-size:14px;line-height:1.45;color:var(--text-mid,#5a574b);">Tap Unlock to activate Starlight Studio on this browser.</p>
          <div id="sl-hash-err" style="min-height:18px;font-size:13px;color:#b8402c;margin-bottom:10px;"></div>
          <div style="display:flex;gap:10px;justify-content:center;">
            <button id="sl-hash-cancel" type="button" style="padding:9px 16px;border-radius:7px;border:1px solid var(--border,#d9d1bf);background:transparent;color:inherit;font-weight:600;cursor:pointer;">Cancel</button>
            <button id="sl-hash-confirm" type="button" style="padding:9px 18px;border:none;border-radius:7px;background:var(--accent,#2e7046);color:#fff;font-weight:600;cursor:pointer;">Unlock</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
    }
    const labelEl = document.getElementById("sl-hash-code-label");
    if (labelEl) labelEl.textContent = code;
    const errEl = document.getElementById("sl-hash-err");
    if (errEl) errEl.textContent = "";

    document.getElementById("sl-hash-cancel").onclick = function () {
      modal.remove();
    };
    document.getElementById("sl-hash-confirm").onclick = async function () {
      const btn = document.getElementById("sl-hash-confirm");
      btn.disabled = true;
      btn.textContent = "Unlocking…";
      if (errEl) errEl.textContent = "";
      try {
        await verifyWithServer(code);
        modal.remove();
        await unlockProtectedDom();
      } catch (err) {
        btn.disabled = false;
        btn.textContent = "Unlock";
        if (errEl) errEl.textContent = err.message || "Could not unlock.";
      }
    };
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
      const keyHex = await resolveKeyForPayload(encObj);
      const html = await decryptPayload(encObj, keyHex);
      if (gateRoot) gateRoot.remove();
      wholePageEl.insertAdjacentHTML("afterend", html);
      const parent = wholePageEl.parentElement;
      wholePageEl.remove();
      executeScriptsIn(parent);
      return true;
    }

    if (blockEl) {
      const encObj = JSON.parse(blockEl.getAttribute("data-sl-payload"));
      const keyHex = await resolveKeyForPayload(encObj);
      const html = await decryptPayload(encObj, keyHex);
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
        "Your browser clock appears out of sync. Connect to the internet to refresh your license.";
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
        if (err && err.code === "DEVICE_LIMIT_REACHED") {
          if (err.canTakeover) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.textContent = "Move to this browser";
            btn.style.cssText =
              "display:inline-block;margin-left:8px;padding:4px 10px;border:none;border-radius:6px;background:var(--accent,#2e7046);color:#fff;font-size:12.5px;font-weight:600;cursor:pointer;";
            btn.addEventListener("click", async function () {
              btn.disabled = true;
              btn.textContent = "Moving…";
              try {
                await verifyWithServer(code, { takeover: true });
                await unlockProtectedDom();
              } catch (moveErr) {
                errEl.textContent = moveErr.message || "Could not move Educator Key.";
              }
            });
            errEl.appendChild(btn);
          } else if (err.role === "student") {
            const a = document.createElement("a");
            a.href = cfg.unlockUrl + "#free-seats";
            a.textContent = " Teachers: free all student seats";
            a.style.cssText =
              "color:var(--accent,#2e7046);font-weight:600;text-decoration:underline;margin-left:4px;";
            errEl.appendChild(a);
          }
        }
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
          <p style="margin:0 0 14px;font-size:14px;line-height:1.45;color:var(--text-mid,#5a574b);">Enter your Starlight Studio license code to unlock all tools and lessons on this browser.</p>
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
            if (err && err.code === "DEVICE_LIMIT_REACHED") {
              if (err.canTakeover) {
                const btn = document.createElement("button");
                btn.type = "button";
                btn.textContent = "Move to this browser";
                btn.style.cssText =
                  "display:inline-block;margin-left:8px;padding:4px 10px;border:none;border-radius:6px;background:#2e7046;color:#fff;font-size:12.5px;font-weight:600;cursor:pointer;";
                btn.addEventListener("click", async function () {
                  btn.disabled = true;
                  btn.textContent = "Moving…";
                  try {
                    await verifyWithServer(val, { takeover: true });
                    modal.style.display = "none";
                    await unlockProtectedDom();
                  } catch (moveErr) {
                    errEl.textContent = moveErr.message || "Could not move Educator Key.";
                  }
                });
                errEl.appendChild(btn);
              } else if (err.role === "student") {
                const a = document.createElement("a");
                a.href = cfg.unlockUrl + "#free-seats";
                a.textContent = " Teachers: free all student seats";
                a.style.cssText =
                  "color:#2e7046;font-weight:600;text-decoration:underline;margin-left:4px;";
                errEl.appendChild(a);
              }
            }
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

  function hasEntitlement(name) {
    if (!currentTokenPayload || !Array.isArray(currentTokenPayload.entitlements)) {
      return false;
    }
    return currentTokenPayload.entitlements.indexOf(name) !== -1;
  }

  function getStatus() {
    const check = isPayloadValidOffline(currentTokenPayload);
    return {
      unlocked: check.valid,
      reason: check.reason || null,
      code: getStorage(STORAGE_KEYS.LICENSE_CODE),
      deviceId: getOrCreateDeviceId(),
      expiresAt: currentTokenPayload ? currentTokenPayload.exp * 1000 : null,
      keyVersion: currentTokenPayload ? currentTokenPayload.keyVersion : null,
      role: currentTokenPayload ? currentTokenPayload.role || null : null,
      entitlements:
        currentTokenPayload && Array.isArray(currentTokenPayload.entitlements)
          ? currentTokenPayload.entitlements.slice()
          : [],
      maxDevices: currentTokenPayload
        ? currentTokenPayload.maxDevices || null
        : null,
      recycleHours: currentTokenPayload
        ? currentTokenPayload.recycleHours || null
        : null,
    };
  }

  async function loadEncryptedBundle(bundleUrl) {
    if (!isUnlocked()) {
      throw new Error("License required to load encrypted bundle.");
    }
    const res = await fetch(bundleUrl);
    if (!res.ok) throw new Error("Failed to fetch encrypted bundle.");
    const encObj = await res.json();
    const keyHex = await resolveKeyForPayload(encObj);
    const jsSource = await decryptPayload(encObj, keyHex);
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

    if (global.navigator && global.navigator.onLine && cfg.apiBase) {
      flushPendingRelease();
    }

    // If offline check fails or we are online with a saved code, try silent refresh
    const savedCode = getStorage(STORAGE_KEYS.LICENSE_CODE);
    if (savedCode && global.navigator && global.navigator.onLine && cfg.apiBase) {
      if (!check.valid) {
        const tokenIssuedAt = getStoredTokenIssuedAt();
        try {
          await verifyWithServer(savedCode, { auto: true, tokenIssuedAt: tokenIssuedAt });
          check = isPayloadValidOffline(currentTokenPayload);
        } catch (err) {
          if (err && (err.status === 403 || err.status === 404)) {
            removeStorage(STORAGE_KEYS.TOKEN);
            if (err.code !== "DEVICE_LIMIT_REACHED") {
              removeStorage(STORAGE_KEYS.LICENSE_CODE);
            }
            currentTokenPayload = null;
            check = isPayloadValidOffline(null);
          }
        }
      } else {
        // Non-blocking background heartbeat on open
        silentHeartbeat();
      }
    }

    startHeartbeatTimer();
    maybeShowIosHomeScreenTip();
    checkClassroomHashLink();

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
    hasEntitlement: hasEntitlement,
    getStatus: getStatus,
    onStatusChange: function (cb) {
      listeners.add(cb);
      return function () {
        listeners.delete(cb);
      };
    },
    activate: verifyWithServer,
    release: releaseDevice,
    freeStudentSeats: freeStudentSeats,
    getDeviceId: getOrCreateDeviceId,
    requestPersistentStorage: requestPersistentStorage,
    openUnlockModal: openUnlockModal,
    loadEncryptedBundle: loadEncryptedBundle,
    silentHeartbeat: silentHeartbeat,
    init: init,
  };

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init);
    } else {
      init();
    }
  }
})(typeof window !== "undefined" ? window : globalThis);
