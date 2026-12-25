/**
 * Starlight Studio License Client v2 (zero-dependency vanilla JS)
 *
 * Published at /shared/license-client.js.
 * Works across all standalone HTML lessons and PWAs on starlightstudio.cc.
 *
 * Public API:
 *   StarlightLicense.isUnlocked()
 *   StarlightLicense.hasRole(role)
 *   StarlightLicense.getStatus()
 *   StarlightLicense.onStatusChange(callback)
 *   StarlightLicense.activate(code, opts)
 *   StarlightLicense.release()
 *   StarlightLicense.freeSeats()
 *   StarlightLicense.startEmailChange(newEmail)
 *   StarlightLicense.replaceCodes()  (emails the owner a link)
 *   StarlightLicense.getClassLink()
 *   StarlightLicense.getDeviceId()
 *   StarlightLicense.requestPersistentStorage()
 *   StarlightLicense.openUnlockModal()
 *   StarlightLicense.preloadEncryptedBundle(url)  (starts the download early; safe to skip)
 *   StarlightLicense.loadEncryptedBundle(url)
 *   StarlightLicense.getFreshPass()
 *   StarlightLicense.checkNow()
 *   StarlightLicense.init()
 */
(function (global) {
  "use strict";

  const STORAGE_KEYS = {
    DEVICE_ID: "sl_device_id",
    CODE: "sl_code",
    PASS: "sl_pass",
    CONTENT_KEYS: "sl_content_keys",
    MAX_CLOCK: "sl_max_seen_clock",
    PENDING_RELEASE: "sl_pending_release",
    IOS_TIP_DISMISSED: "sl_ios_install_tip_dismissed",
  };

  const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours
  const AWAY_CHECK_MS = 6 * 60 * 60 * 1000; // 6 hours (Student Codes)
  const EDUCATOR_AWAY_CHECK_MS = 10 * 60 * 1000; // 10 minutes (Educator Codes)
  const MOVED_BAR_ID = "sl-moved-bar";
  const NOTICE_STACK_ID = "sl-notice-stack";

  // ---------------------------------------------------------------------------
  // License Code Auto-Formatter (5A-2)
  //   mode: "student"  -> XXXX-XXXX (max 8 alphanumeric chars)
  //   mode: "educator" -> EDU-XXXX-XXXX (adds EDU- prefix if not typed)
  //   mode: "auto"     -> student unless cleaned input starts with EDU
  // ---------------------------------------------------------------------------
  function formatLicenseCode(raw, mode) {
    const m = mode === "student" || mode === "educator" ? mode : "auto";
    const upper = String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!upper) return "";
    const isEdu = m === "educator" || (m === "auto" && upper.startsWith("EDU"));
    if (isEdu) {
      let body = upper.startsWith("EDU") ? upper.slice(3) : upper;
      body = body.slice(0, 8);
      if (!body) return upper.startsWith("EDU") && m === "auto" ? "EDU-" : "";
      return body.length > 4 ? "EDU-" + body.slice(0, 4) + "-" + body.slice(4) : "EDU-" + body;
    }
    const body = upper.slice(0, 8);
    return body.length > 4 ? body.slice(0, 4) + "-" + body.slice(4) : body;
  }

  function countAlphaNumBefore(str, pos) {
    let n = 0;
    const limit = Math.max(0, Math.min(str.length, pos));
    for (let i = 0; i < limit; i++) {
      if (/[A-Za-z0-9]/.test(str[i])) n++;
    }
    return n;
  }

  function posAfterAlphaNumCount(str, count) {
    if (count <= 0) return 0;
    let n = 0;
    for (let i = 0; i < str.length; i++) {
      if (/[A-Za-z0-9]/.test(str[i])) {
        n++;
        if (n >= count) return i + 1;
      }
    }
    return str.length;
  }

  function attachCodeFormatter(inputEl, opts) {
    if (!inputEl || inputEl.dataset.slCodeFmt === "1") return;
    inputEl.dataset.slCodeFmt = "1";
    const mode = (opts && opts.mode) || "auto";
    const apply = function () {
      const raw = inputEl.value;
      const selStart = typeof inputEl.selectionStart === "number" ? inputEl.selectionStart : raw.length;
      const alnumBefore = countAlphaNumBefore(raw, selStart);
      const rawUpper = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
      const formatted = formatLicenseCode(raw, mode);
      if (formatted === raw) return;
      const rawHadEduPrefix = rawUpper.startsWith("EDU");
      const fmtHasEduPrefix = formatted.startsWith("EDU-");
      let targetCount = alnumBefore;
      if (fmtHasEduPrefix && !rawHadEduPrefix && mode === "educator" && alnumBefore > 0) {
        targetCount = alnumBefore + 3;
      }
      inputEl.value = formatted;
      if (typeof inputEl.setSelectionRange === "function") {
        const nextPos = posAfterAlphaNumCount(formatted, targetCount);
        try {
          inputEl.setSelectionRange(nextPos, nextPos);
        } catch (_) {}
      }
    };
    inputEl.addEventListener("input", apply);
    if (inputEl.value) apply();
  }

  const cfg = Object.assign(
    {
      apiBase: "",
      unlockUrl: "/unlock/",
      subscribeUrl: "/support/#subscribe",
      keyIds: [],
    },
    global.STARLIGHT_LICENSE_CONFIG || {}
  );

  // The Educator Code has one place for each app. An app names its own (cfg.place). Lessons, LIVE, and the
  // unlock page share the unnamed one.
  const APP_NAMES = { edu: "Starlight EDU", gis: "Starlight GIS", fms: "Starlight FMS" };
  const APP_NAME = APP_NAMES[cfg.place] || "";
  const PASS_KEYS = [STORAGE_KEYS.PASS].concat(Object.keys(APP_NAMES).map((p) => STORAGE_KEYS.PASS + "_" + p));
  const OWN_PASS_KEY = APP_NAME ? STORAGE_KEYS.PASS + "_" + cfg.place : STORAGE_KEYS.PASS;
  const OTHER_COPY = APP_NAME ? "another copy of " + APP_NAME : "another browser";
  const MOVE_LABEL = APP_NAME ? "Move here" : "Move to this browser";

  const listeners = new Set();
  let currentPassPayload = null;
  let lastSeatInfo = null; // { seatsUsed, size, endsAt, movesLeft, freesLeft }
  let currentStudentCode = null; // memory only (never stored in localStorage)
  let initialized = false;
  let checkTimer = null;
  let lastCheckAt = 0; // timestamp of last check ATTEMPT (success or refusal)
  let checkInFlight = false;
  let moved = false; // the Educator Code is in use in another browser
  let awaySince = 0; // when the person left this page (only with cfg.awayCheckMs)
  let movedBarDismissed = false;
  let movedBarTimer = null;
  let pageIsLesson = false;
  let pageEverUnlocked = false;
  let listenersAttached = false;

  function isEducatorCode(code) {
    return typeof code === "string" && code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").startsWith("EDU");
  }

  function isMovedError(code, err) {
    if (!err || !isEducatorCode(code)) return false;
    if (err.code === "DEVICE_RESET") return true;
    if (err.code === "DEVICE_LIMIT_REACHED" && err.role === "educator") return true;
    return false;
  }

  function codeLast4(code) {
    const clean = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    return clean.slice(-4);
  }

  function isLessonPage() {
    if (pageIsLesson) return true;
    if (typeof document === "undefined") return false;
    return !!(
      document.getElementById("sl-protected-page") ||
      document.getElementById("sl-protected-block") ||
      document.getElementById("sl-gate-root")
    );
  }

  // ---------------------------------------------------------------------------
  // Storage, Device ID, Pass Decode, Clock Guard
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

  // A Student pass works in every app on this browser, so it is always under the shared name.
  function passKeyFor(payload) {
    return payload && payload.role === "student" ? STORAGE_KEYS.PASS : OWN_PASS_KEY;
  }

  function readPass() {
    const own = getStorage(OWN_PASS_KEY);
    if (own || !APP_NAME) return own;
    const shared = getStorage(STORAGE_KEYS.PASS);
    const payload = decodePassPayload(shared);
    return payload && payload.role === "student" ? shared : null;
  }

  function removePass() {
    removeStorage(passKeyFor(decodePassPayload(readPass())));
  }

  function removeAllPasses() {
    for (const key of PASS_KEYS) removeStorage(key);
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

  function isValidDeviceId(id) {
    return typeof id === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(id);
  }

  function getOrCreateDeviceId() {
    let id = getStorage(STORAGE_KEYS.DEVICE_ID);
    if (!isValidDeviceId(id)) {
      if (global.crypto && typeof global.crypto.randomUUID === "function") {
        id = "dev_" + global.crypto.randomUUID();
      } else {
        id =
          "dev_" +
          Math.random().toString(36).slice(2) +
          Math.random().toString(36).slice(2) +
          Date.now().toString(36);
      }
      id = id.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 48);
      setStorage(STORAGE_KEYS.DEVICE_ID, id);
    }
    return id;
  }

  function decodePassPayload(pass) {
    if (!pass || typeof pass !== "string") return null;
    const parts = pass.split(".");
    if (parts.length !== 3) return null;
    try {
      const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
      return JSON.parse(atob(b64 + pad));
    } catch (_) {
      return null;
    }
  }

  function checkAndAdvanceClock() {
    const now = Date.now();
    const prevMax = parseInt(getStorage(STORAGE_KEYS.MAX_CLOCK) || "0", 10);
    if (prevMax > 0 && now < prevMax - 60 * 60 * 1000) {
      return { ok: false, reason: "clock_tamper", now };
    }
    if (now > prevMax) {
      setStorage(STORAGE_KEYS.MAX_CLOCK, String(now));
    }
    return { ok: true, now };
  }

  function isPassValidOffline(payload) {
    if (!payload || !payload.exp) {
      return { valid: false, reason: "missing_pass" };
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
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function hexToBytes(hex) {
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
    return bytes;
  }

  function collectNeededKeyIds(extraIds) {
    const wanted = new Set();
    if (Array.isArray(cfg.keyIds)) {
      for (const k of cfg.keyIds) {
        if (typeof k === "string" && k.trim()) wanted.add(k.trim());
      }
    }
    if (Array.isArray(extraIds)) {
      for (const k of extraIds) {
        if (typeof k === "string" && k.trim()) wanted.add(k.trim());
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
            if (parsed && parsed.keyId) wanted.add(String(parsed.keyId));
          }
        } catch (_) {}
      }
    }
    const stored = getStoredKeys();
    const missing = [];
    for (const k of wanted) {
      if (!stored[k]) missing.push(k);
    }
    return missing;
  }

  async function resolveKeyForPayload(encObj) {
    const keyId = encObj && encObj.keyId ? String(encObj.keyId) : "";
    if (!keyId) {
      const err = new Error("MISSING_KEY_ID");
      err.code = "MISSING_KEY_ID";
      throw err;
    }
    const stored = getStoredKeys();
    if (stored[keyId]) return stored[keyId];

    const savedCode = getStorage(STORAGE_KEYS.CODE);
    if (savedCode && global.navigator && global.navigator.onLine && cfg.apiBase) {
      try {
        await checkWithServer(savedCode, { wantKeys: [keyId] });
        const refreshed = getStoredKeys();
        if (refreshed[keyId]) return refreshed[keyId];
      } catch (_) {}
    }

    const err = new Error("KEY_NOT_AVAILABLE");
    err.code = "KEY_NOT_AVAILABLE";
    throw err;
  }

  // ---------------------------------------------------------------------------
  // Web Crypto AES-256-GCM Decryption
  // ---------------------------------------------------------------------------
  async function decryptPayloadBytes(encObj, contentKeyHex) {
    if (!encObj || !encObj.iv || !encObj.data) {
      throw new Error("Invalid encrypted payload");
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
      { name: "AES-GCM", iv },
      cryptoKey,
      combined
    );
    return new Uint8Array(plainBuf);
  }

  async function decryptPayload(encObj, contentKeyHex) {
    const plainBytes = await decryptPayloadBytes(encObj, contentKeyHex);
    if (encObj.z !== "gzip") return new TextDecoder().decode(plainBytes);
    if (typeof global.DecompressionStream !== "function") {
      throw new Error("This browser is too old to open this app. Please update it.");
    }
    const unpacked = new Blob([plainBytes]).stream().pipeThrough(new global.DecompressionStream("gzip"));
    return new Response(unpacked).text();
  }

  // ---------------------------------------------------------------------------
  // UI Notices
  // ---------------------------------------------------------------------------
  function getNoticeStack() {
    if (typeof document === "undefined" || !document.body) return null;
    let stack = document.getElementById(NOTICE_STACK_ID);
    if (!stack) {
      stack = document.createElement("div");
      stack.id = NOTICE_STACK_ID;
      stack.style.cssText =
        "position:fixed;bottom:16px;left:50%;transform:translateX(-50%);z-index:10000;max-width:480px;width:calc(100% - 32px);display:flex;flex-direction:column;gap:8px;pointer-events:none;box-sizing:border-box;";
      document.body.appendChild(stack);
    }
    return stack;
  }

  function showCalmNotice(message, opts) {
    if (typeof document === "undefined" || !document.body) return;
    const stack = getNoticeStack();
    if (!stack) return;
    const id = (opts && opts.id) || "sl-session-notice";
    let bar = document.getElementById(id);
    if (!bar) {
      bar = document.createElement("div");
      bar.id = id;
      bar.setAttribute("role", "status");
      bar.style.cssText =
        "pointer-events:auto;box-sizing:border-box;width:100%;background:var(--surface,#fbf8f1);color:var(--text,#2b2a24);border:1px solid var(--border,#d9d1bf);border-left:4px solid var(--accent,#2e7046);border-radius:10px;padding:12px 14px;box-shadow:0 8px 24px rgba(0,0,0,0.18);font-family:system-ui,-apple-system,sans-serif;font-size:13.5px;line-height:1.45;display:flex;align-items:flex-start;gap:10px;";
      const span = document.createElement("span");
      span.style.flex = "1";
      span.textContent = message;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = "×";
      btn.setAttribute("aria-label", "Dismiss");
      btn.style.cssText =
        "border:none;background:none;color:inherit;font-size:18px;line-height:1;cursor:pointer;padding:0 2px;opacity:0.7;min-width:28px;min-height:28px;";
      btn.addEventListener("click", function () {
        if (opts && typeof opts.onDismiss === "function") opts.onDismiss();
        bar.remove();
      });
      bar.appendChild(span);
      bar.appendChild(btn);
      stack.appendChild(bar);
    } else {
      const span = bar.querySelector("span");
      if (span) span.textContent = message;
    }
  }

  function removeMovedBar() {
    if (movedBarTimer) {
      clearTimeout(movedBarTimer);
      movedBarTimer = null;
    }
    if (typeof document === "undefined") return;
    const bar = document.getElementById(MOVED_BAR_ID);
    if (bar) bar.remove();
  }

  function showMovedBar(opts) {
    if (typeof document === "undefined" || !document.body) return;
    if (movedBarDismissed && !(opts && opts.force)) return;
    if (cfg.ownMovedScreen && opts && opts.wasUnlocked) return; // The app shows its own (getStatus().moved).
    const stack = getNoticeStack();
    if (!stack) return;
    const code = (opts && opts.code) || getStorage(STORAGE_KEYS.CODE) || "";
    if (!isEducatorCode(code)) return;
    const wasUnlocked = Boolean(opts && opts.wasUnlocked);
    const lesson = isLessonPage();
    removeMovedBar();

    const bar = document.createElement("div");
    bar.id = MOVED_BAR_ID;
    bar.setAttribute("role", "status");
    bar.style.cssText =
      "pointer-events:auto;box-sizing:border-box;width:100%;background:var(--surface,#fbf8f1);color:var(--text,#2b2a24);border:1px solid var(--border,#d9d1bf);border-left:4px solid var(--accent,#2e7046);border-radius:10px;padding:12px 14px;box-shadow:0 8px 24px rgba(0,0,0,0.18);font-family:system-ui,-apple-system,sans-serif;font-size:13.5px;line-height:1.45;display:flex;flex-direction:column;gap:8px;";

    const topRow = document.createElement("div");
    topRow.style.cssText = "display:flex;align-items:flex-start;gap:10px;";

    const textCol = document.createElement("div");
    textCol.style.cssText = "flex:1;min-width:0;";

    const msgEl = document.createElement("div");
    msgEl.style.fontWeight = "600";
    msgEl.textContent = wasUnlocked
      ? "Your Educator Code is now in use in " + OTHER_COPY + ". You can finish and save your work here. This page will return to Preview the next time it opens."
      : "Your Educator Code is in use in " + OTHER_COPY + ".";
    textCol.appendChild(msgEl);

    if (!lesson) {
      const subEl = document.createElement("div");
      subEl.style.cssText = "margin-top:3px;font-size:12.5px;color:var(--text-mid,#5a574b);";
      subEl.textContent = "Work you haven't saved to a file is still in the other " + (APP_NAME ? "copy." : "browser.");
      textCol.appendChild(subEl);
    }

    const tail = codeLast4(code);
    if (tail) {
      const tailEl = document.createElement("div");
      tailEl.style.cssText = "margin-top:3px;font-size:12px;color:var(--text-mid,#5a574b);font-family:monospace;";
      tailEl.textContent = "Code ending " + tail;
      textCol.appendChild(tailEl);
    }

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.textContent = "×";
    closeBtn.setAttribute("aria-label", "Not now");
    closeBtn.title = "Not now";
    closeBtn.style.cssText =
      "border:none;background:none;color:inherit;font-size:20px;line-height:1;cursor:pointer;padding:0 4px;opacity:0.75;min-width:44px;min-height:44px;margin:-8px -8px -8px 0;flex-shrink:0;";
    closeBtn.addEventListener("click", function () {
      movedBarDismissed = true;
      removeMovedBar();
    });

    topRow.appendChild(textCol);
    topRow.appendChild(closeBtn);
    bar.appendChild(topRow);

    const errEl = document.createElement("div");
    errEl.style.cssText = "font-size:12.5px;color:#b8402c;display:none;";
    bar.appendChild(errEl);

    const actions = document.createElement("div");
    actions.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;align-items:center;";

    const moveBtn = document.createElement("button");
    moveBtn.type = "button";
    moveBtn.textContent = MOVE_LABEL;
    moveBtn.style.cssText =
      "min-height:44px;padding:8px 14px;border:none;border-radius:8px;background:var(--accent,#2e7046);color:#fff;font-size:13.5px;font-weight:600;cursor:pointer;";

    const forgetBtn = document.createElement("button");
    forgetBtn.type = "button";
    forgetBtn.textContent = "Forget my code on this browser";
    forgetBtn.style.cssText =
      "min-height:44px;padding:8px 10px;border:1px solid var(--border,#d9d1bf);border-radius:8px;background:transparent;color:var(--text-mid,#5a574b);font-size:12.5px;cursor:pointer;";

    const confirmBox = document.createElement("div");
    confirmBox.style.cssText = "display:none;flex-direction:column;gap:8px;font-size:12.5px;";
    const confirmMsg = document.createElement("div");
    confirmMsg.textContent =
      "Remove your saved code from this browser? Your projects and class files won't be deleted.";
    const confirmBtns = document.createElement("div");
    confirmBtns.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;";
    const forgetYesBtn = document.createElement("button");
    forgetYesBtn.type = "button";
    forgetYesBtn.textContent = "Forget code";
    forgetYesBtn.style.cssText =
      "min-height:44px;padding:8px 14px;border:none;border-radius:8px;background:#b8402c;color:#fff;font-size:13px;font-weight:600;cursor:pointer;";
    const forgetCancelBtn = document.createElement("button");
    forgetCancelBtn.type = "button";
    forgetCancelBtn.textContent = "Cancel";
    forgetCancelBtn.style.cssText =
      "min-height:44px;padding:8px 12px;border:1px solid var(--border,#d9d1bf);border-radius:8px;background:transparent;color:inherit;font-size:13px;cursor:pointer;";
    confirmBtns.appendChild(forgetYesBtn);
    confirmBtns.appendChild(forgetCancelBtn);
    confirmBox.appendChild(confirmMsg);
    confirmBox.appendChild(confirmBtns);

    moveBtn.addEventListener("click", async function () {
      errEl.style.display = "none";
      errEl.textContent = "";
      if (global.navigator && global.navigator.onLine === false) {
        errEl.textContent = "Connect to the internet to move your code here.";
        errEl.style.display = "block";
        return;
      }
      const savedCode = getStorage(STORAGE_KEYS.CODE) || code;
      if (!savedCode) {
        removeMovedBar();
        return;
      }
      moveBtn.disabled = true;
      moveBtn.textContent = "Moving…";
      try {
        const data = await checkWithServer(savedCode, { move: true });
        movedBarDismissed = false;
        if (isLessonPage() && currentPassPayload) {
          try {
            await unlockProtectedDom();
          } catch (_) {}
        }
        const ml = typeof data.movesLeft === "number" ? data.movesLeft : null;
        const doneMsg =
          ml === null
            ? "Moved."
            : "Moved. " + ml + (ml === 1 ? " move left today." : " moves left today.");
        actions.style.display = "none";
        confirmBox.style.display = "none";
        errEl.style.display = "none";
        msgEl.textContent = doneMsg;
        while (msgEl.nextSibling) msgEl.nextSibling.remove(); // Only the result stays.
        movedBarTimer = setTimeout(removeMovedBar, 4000);
      } catch (moveErr) {
        if (global.navigator && global.navigator.onLine === false) {
          errEl.textContent = "Connect to the internet to move your code here.";
          errEl.style.display = "block";
          moveBtn.disabled = false;
          moveBtn.textContent = "Try again";
        } else if (moveErr && moveErr.code === "MOVE_LIMIT_REACHED") {
          errEl.textContent = moveErr.message || "You've reached the daily move limit.";
          errEl.style.display = "block";
          moveBtn.disabled = true;
          moveBtn.textContent = MOVE_LABEL;
        } else {
          errEl.textContent = (moveErr && moveErr.message) || "Could not move Educator Code.";
          errEl.style.display = "block";
          moveBtn.disabled = false;
          moveBtn.textContent = "Try again";
        }
      }
    });

    forgetBtn.addEventListener("click", function () {
      actions.style.display = "none";
      confirmBox.style.display = "flex";
    });

    forgetCancelBtn.addEventListener("click", function () {
      confirmBox.style.display = "none";
      actions.style.display = "flex";
    });

    forgetYesBtn.addEventListener("click", function () {
      // This app's place is already elsewhere. Tell the server only if another app here still has one.
      const holdsOther = PASS_KEYS.some((k) => k !== OWN_PASS_KEY && getStorage(k));
      removeStorage(STORAGE_KEYS.CODE);
      removeAllPasses();
      if (holdsOther) sendRelease(code);
      removeStorage(STORAGE_KEYS.CONTENT_KEYS);
      currentStudentCode = null;
      if (!pageEverUnlocked) {
        currentPassPayload = null;
        lastSeatInfo = null;
      }
      movedBarDismissed = false;
      removeMovedBar();
      showCalmNotice(
        "Code removed from this browser. Your projects and class files weren't deleted.",
        { id: "sl-forget-notice" }
      );
    });

    actions.appendChild(moveBtn);
    actions.appendChild(forgetBtn);
    bar.appendChild(actions);
    bar.appendChild(confirmBox);
    stack.appendChild(bar);
  }

  function maybeShowIosHomeScreenTip() {
    if (typeof document === "undefined" || typeof global.navigator === "undefined") return;
    if (getStorage(STORAGE_KEYS.IOS_TIP_DISMISSED) === "1") return;
    const ua = global.navigator.userAgent || "";
    const isIos =
      /iPad|iPhone|iPod/.test(ua) ||
      (global.navigator.platform === "MacIntel" && global.navigator.maxTouchPoints > 1);
    const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
    const isStandalone =
      global.navigator.standalone === true ||
      (typeof global.matchMedia === "function" &&
        global.matchMedia("(display-mode: standalone)").matches);
    if (isIos && isSafari && !isStandalone) {
      showCalmNotice("Add this app to your Home Screen to keep your license and work safe.", {
        id: "sl-ios-home-tip",
        onDismiss: function () {
          setStorage(STORAGE_KEYS.IOS_TIP_DISMISSED, "1");
        },
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Network: /check, /release, /free-seats
  // ---------------------------------------------------------------------------
  function getStoredPassIssuedAt() {
    if (currentPassPayload && typeof currentPassPayload.iat === "number") {
      return currentPassPayload.iat;
    }
    const decoded = decodePassPayload(readPass());
    return decoded && typeof decoded.iat === "number" ? decoded.iat : undefined;
  }

  async function checkWithServer(code, opts) {
    if (!cfg.apiBase) {
      throw new Error("License server URL (apiBase) is not configured.");
    }
    // A class card has two codes, and the card code is the one with 6 characters.
    if (String(code || "").replace(/[^A-Za-z0-9]/g, "").length === 6) {
      throw new Error("That looks like your card code. Type your Student Code, which has 8 characters.");
    }
    const deviceId = getOrCreateDeviceId();
    const wantKeys = collectNeededKeyIds(opts && opts.wantKeys);
    const body = {
      code: String(code || "").trim(),
      deviceId,
      wantKeys,
    };
    if (APP_NAME) body.place = cfg.place;
    if (opts && opts.auto) body.auto = true;
    if (opts && opts.move) body.move = true;
    if (opts && typeof opts.passIssuedAt === "number") {
      body.passIssuedAt = opts.passIssuedAt;
    }

    lastCheckAt = Date.now();
    checkInFlight = true;
    let res;
    try {
      res = await fetch(cfg.apiBase.replace(/\/+$/, "") + "/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } finally {
      checkInFlight = false;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || "Could not check code.");
      err.status = res.status;
      if (data.code) err.code = data.code;
      if (typeof data.canMove === "boolean") err.canMove = data.canMove;
      if (data.role !== undefined) err.role = data.role;
      throw err;
    }

    lastCheckAt = Date.now();
    moved = false;
    const newCode = String(code || "").trim().toUpperCase();
    if (getStorage(STORAGE_KEYS.CODE) !== newCode) removeAllPasses(); // Another code's passes don't count.
    currentPassPayload = decodePassPayload(data.pass);
    // Keys, then the pass, then the code, so another tab that sees one already has the ones before it.
    if (data.contentKeys) mergeStoredKeys(data.contentKeys);
    setStorage(passKeyFor(currentPassPayload), data.pass);
    setStorage(STORAGE_KEYS.CODE, newCode);
    setStorage(STORAGE_KEYS.MAX_CLOCK, String(lastCheckAt));
    if (isPassValidOffline(currentPassPayload).valid) {
      pageEverUnlocked = true;
    }
    if (
      currentPassPayload &&
      currentPassPayload.role === "educator" &&
      typeof data.studentCode === "string" &&
      data.studentCode.trim()
    ) {
      currentStudentCode = data.studentCode.trim().toUpperCase();
    } else {
      currentStudentCode = null;
    }
    lastSeatInfo = {
      seatsUsed: typeof data.seatsUsed === "number" ? data.seatsUsed : null,
      size: typeof data.size === "number" ? data.size : null,
      endsAt: typeof data.endsAt === "number" ? data.endsAt : null,
      movesLeft: typeof data.movesLeft === "number" ? data.movesLeft : null,
      freesLeft: typeof data.freesLeft === "number" ? data.freesLeft : null,
    };
    if (opts && opts.move) {
      movedBarDismissed = false;
    }
    requestPersistentStorage();
    notifyListeners();
    return data;
  }

  async function flushPendingRelease() {
    const raw = getStorage(STORAGE_KEYS.PENDING_RELEASE);
    if (!raw || !cfg.apiBase || !(global.navigator && global.navigator.onLine)) return;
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

  async function releaseSeat() {
    const code = getStorage(STORAGE_KEYS.CODE);
    removeStorage(STORAGE_KEYS.CODE);
    removeAllPasses();
    removeStorage(STORAGE_KEYS.CONTENT_KEYS);
    currentPassPayload = null;
    lastSeatInfo = null;
    currentStudentCode = null;
    notifyListeners();
    return sendRelease(code);
  }

  // Gives up every place and seat this browser holds.
  async function sendRelease(code) {
    if (!code || !cfg.apiBase) return { ok: true, offline: false };
    const payload = { code, deviceId: getOrCreateDeviceId() };
    if (!(global.navigator && global.navigator.onLine)) {
      setStorage(STORAGE_KEYS.PENDING_RELEASE, JSON.stringify(payload));
      return { ok: true, offline: true };
    }
    try {
      const res = await fetch(cfg.apiBase.replace(/\/+$/, "") + "/release", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error("Release failed");
      removeStorage(STORAGE_KEYS.PENDING_RELEASE);
      return { ok: true, offline: false };
    } catch (_) {
      setStorage(STORAGE_KEYS.PENDING_RELEASE, JSON.stringify(payload));
      return { ok: true, offline: true };
    }
  }

  async function freeSeats() {
    if (!cfg.apiBase) {
      throw new Error("License server URL (apiBase) is not configured.");
    }
    const code = getStorage(STORAGE_KEYS.CODE);
    const pass = readPass();
    if (!code || !pass) {
      const err = new Error("Open this page on the browser where you entered your Educator Code.");
      err.code = "INVALID_PASS";
      throw err;
    }
    const res = await fetch(cfg.apiBase.replace(/\/+$/, "") + "/free-seats", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ code, pass }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || "Could not free student seats.");
      err.status = res.status;
      if (data.code) err.code = data.code;
      throw err;
    }
    if (lastSeatInfo) {
      lastSeatInfo.seatsUsed = 0;
      if (typeof data.freesLeft === "number") lastSeatInfo.freesLeft = data.freesLeft;
      notifyListeners();
    }
    return data;
  }

  async function startEmailChange(newEmail) {
    if (!cfg.apiBase) {
      throw new Error("License server URL (apiBase) is not configured.");
    }
    const code = getStorage(STORAGE_KEYS.CODE);
    const pass = readPass();
    if (!code || !pass) {
      const err = new Error("Open this page on the browser where you entered your Educator Code.");
      err.code = "INVALID_PASS";
      throw err;
    }
    const res = await fetch(cfg.apiBase.replace(/\/+$/, "") + "/owner/email-start", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ code, pass, newEmail: String(newEmail || "").trim() }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || "Could not start email change.");
      err.status = res.status;
      if (data.code) err.code = data.code;
      throw err;
    }
    return data;
  }

  async function replaceCodes() {
    if (!cfg.apiBase) {
      throw new Error("License server URL (apiBase) is not configured.");
    }
    const code = getStorage(STORAGE_KEYS.CODE);
    const pass = readPass();
    if (!code || !pass) {
      const err = new Error("Open this page on the browser where you entered your Educator Code.");
      err.code = "INVALID_PASS";
      throw err;
    }
    const res = await fetch(cfg.apiBase.replace(/\/+$/, "") + "/owner/replace-codes", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ code, pass }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || "Could not replace codes.");
      err.status = res.status;
      if (data.code) err.code = data.code;
      throw err;
    }
    return data;
  }

  async function getFreshPass() {
    const code = getStorage(STORAGE_KEYS.CODE);
    if (!code) {
      const err = new Error("Enter your code first.");
      err.code = "NOT_UNLOCKED";
      throw err;
    }
    const wasUnlocked = isUnlocked();
    let data;
    try {
      data = await checkWithServer(code);
    } catch (err) {
      if (isMovedError(code, err)) {
        moved = true;
        showMovedBar({ code, wasUnlocked, force: true });
        if (cfg.ownMovedScreen) notifyListeners(); // Other apps would redraw an open page.
      }
      throw err;
    }
    const payload = decodePassPayload(data.pass);
    return {
      pass: data.pass,
      deviceId: getOrCreateDeviceId(),
      studentCode:
        payload && payload.role === "educator" && typeof data.studentCode === "string" && data.studentCode.trim()
          ? data.studentCode.trim().toUpperCase()
          : null,
    };
  }

  async function autoCheck() {
    const code = getStorage(STORAGE_KEYS.CODE);
    if (!code || !cfg.apiBase || !(global.navigator && global.navigator.onLine)) return;
    const wasUnlocked = isUnlocked();
    try {
      await checkWithServer(code, {
        auto: true,
        passIssuedAt: getStoredPassIssuedAt(),
      });
      if (typeof document !== "undefined" && document.getElementById(MOVED_BAR_ID)) {
        movedBarDismissed = false;
        removeMovedBar();
      }
      if (isLessonPage() && currentPassPayload) {
        try {
          await unlockProtectedDom();
        } catch (_) {}
      }
    } catch (err) {
      if (err && (err.status === 403 || err.status === 404)) {
        removePass();
        currentStudentCode = null;
        if (isMovedError(code, err)) {
          // Keep saved Educator Code and show the Move bar; do not reload/redraw unlocked page.
          moved = true;
          showMovedBar({ code, wasUnlocked });
          if (cfg.ownMovedScreen) notifyListeners(); // Other apps would redraw an open page.
          return;
        }
        if (err.code === "NOT_FOUND" || err.code === "DEVICE_RESET") {
          removeStorage(STORAGE_KEYS.CODE);
          removeAllPasses();
        }
        if (err.code === "DEVICE_LIMIT_REACHED") {
          showCalmNotice(
            "All seats for this code are in use. This browser will return to Preview the next time you open the app."
          );
        } else if (err.code === "DEVICE_RESET") {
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
  }

  function maybeCheckOnReturn() {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    if (checkInFlight) return;
    const awayMs = awaySince ? Date.now() - awaySince : 0;
    awaySince = 0;
    const code = getStorage(STORAGE_KEYS.CODE);
    if (!code || !cfg.apiBase || !(global.navigator && global.navigator.onLine)) return;
    let threshold = isEducatorCode(code) ? EDUCATOR_AWAY_CHECK_MS : AWAY_CHECK_MS;
    // An app that edits shared files can ask to check sooner, after a real absence.
    if (cfg.awayCheckMs && !moved && isEducatorCode(code) && awayMs >= cfg.awayCheckMs) threshold = cfg.awayCheckMs;
    if (Date.now() - lastCheckAt >= threshold) {
      autoCheck();
    }
  }

  async function onStorageSync(e) {
    if (!e || !e.key) return;
    if (PASS_KEYS.includes(e.key) && e.newValue) {
      const payload = decodePassPayload(e.newValue);
      if (e.key !== passKeyFor(payload)) return; // Another app's place.
      const check = isPassValidOffline(payload);
      if (check.valid) {
        const wasUnlocked = isUnlocked();
        const wasMoved = moved;
        moved = false;
        currentPassPayload = payload;
        pageEverUnlocked = true;
        movedBarDismissed = false;
        removeMovedBar();
        if (wasUnlocked && wasMoved && cfg.ownMovedScreen) notifyListeners();
        if (!wasUnlocked) {
          if (isLessonPage()) {
            try {
              await unlockProtectedDom();
            } catch (_) {}
          }
          notifyListeners();
        }
      }
    } else if (e.key === STORAGE_KEYS.CODE && e.newValue) {
      // The code was entered in another app on this browser. This app takes its own place.
      if (isEducatorCode(e.newValue) && !isUnlocked() && !readPass() && !checkInFlight) autoCheck();
    } else if (e.key === STORAGE_KEYS.CODE) {
      currentStudentCode = null;
      movedBarDismissed = false;
      removeMovedBar();
      if (!pageEverUnlocked) {
        currentPassPayload = null;
        lastSeatInfo = null;
      }
    }
  }

  function startCheckTimer() {
    if (!checkTimer && typeof global.setInterval === "function") {
      checkTimer = global.setInterval(function () {
        if (global.navigator && global.navigator.onLine) {
          autoCheck();
        }
      }, CHECK_INTERVAL_MS);
    }

    if (!listenersAttached) {
      listenersAttached = true;
      if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
        document.addEventListener("visibilitychange", function () {
          if (document.visibilityState === "visible") {
            maybeCheckOnReturn();
          } else if (!awaySince) {
            awaySince = Date.now();
          }
        });
      }
      if (typeof global.addEventListener === "function") {
        global.addEventListener("focus", function () {
          maybeCheckOnReturn();
        });
        global.addEventListener("blur", function () {
          if (!awaySince) awaySince = Date.now();
        });
        global.addEventListener("online", function () {
          flushPendingRelease();
          const savedCode = getStorage(STORAGE_KEYS.CODE);
          if (savedCode && isEducatorCode(savedCode) && !readPass() && !checkInFlight) {
            autoCheck();
          }
        });
        global.addEventListener("storage", function (e) {
          onStorageSync(e);
        });
      }
    }
  }

  // ---------------------------------------------------------------------------
  // DOM Decryption & Lock Gate UI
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
    if (!currentPassPayload) return false;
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

  function attachMoveOrHelp(errEl, code, err, onSuccess) {
    if (!err || err.code !== "DEVICE_LIMIT_REACHED") return;
    if (err.canMove) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = MOVE_LABEL;
      btn.style.cssText =
        "display:inline-block;margin-left:8px;padding:4px 10px;border:none;border-radius:6px;background:var(--accent,#2e7046);color:#fff;font-size:12.5px;font-weight:600;cursor:pointer;";
      btn.addEventListener("click", async function () {
        btn.disabled = true;
        btn.textContent = "Moving…";
        try {
          await checkWithServer(code, { move: true });
          await onSuccess();
        } catch (moveErr) {
          errEl.textContent = moveErr.message || "Could not move Educator Code.";
        }
      });
      errEl.appendChild(btn);
    } else if (err.role === "student") {
      const a = document.createElement("a");
      a.href = cfg.unlockUrl + "#free-seats";
      a.textContent = " Teachers: free student seats";
      a.style.cssText =
        "color:var(--accent,#2e7046);font-weight:600;text-decoration:underline;margin-left:4px;";
      errEl.appendChild(a);
    }
  }

  function renderGateUi(reason) {
    const gateRoot = document.getElementById("sl-gate-root");
    if (!gateRoot) return;
    let msg = "Enter your Starlight Studio code to unlock this lesson.";
    if (reason === "expired") {
      msg = "Your offline pass has expired. Connect to the internet or enter your code again.";
    } else if (reason === "clock_tamper") {
      msg = "Your browser clock looks out of sync. Connect to the internet to check your code.";
    } else if (reason === "KEY_NOT_AVAILABLE") {
      msg = "This page needs a content key your browser does not have yet. Connect to the internet and try again.";
    }

    gateRoot.innerHTML = `
      <div style="max-width:460px;margin:48px auto;padding:28px 24px;border-radius:12px;border:1px solid var(--border,#d9d1bf);background:var(--surface,#fbf8f1);color:var(--text,#2b2a24);font-family:system-ui,-apple-system,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,0.12);text-align:center;">
        <h2 style="margin:0 0 8px;font-size:20px;">Starlight Studio</h2>
        <p style="margin:0 0 18px;font-size:14.5px;line-height:1.5;color:var(--text-mid,#5a574b);">${msg}</p>
        <form id="sl-inline-form" style="display:flex;gap:8px;margin-bottom:12px;">
          <input id="sl-code-input" type="text" placeholder="e.g. 7K9P-M4X2" autocomplete="off"
            style="flex:1;padding:10px 12px;border-radius:8px;border:1px solid var(--border,#d9d1bf);background:#fff;color:var(--text,#2b2a24);font-family:monospace;font-size:15px;text-transform:uppercase;" />
          <button type="submit"
            style="padding:10px 16px;border:none;border-radius:8px;background:var(--accent,#2e7046);color:#fff;font-weight:600;cursor:pointer;">Unlock</button>
        </form>
        <div id="sl-gate-err" style="min-height:18px;font-size:13px;color:#b8402c;margin-bottom:10px;"></div>
        <div style="display:flex;justify-content:center;gap:14px;font-size:13.5px;">
          <a href="${cfg.subscribeUrl}" style="color:var(--accent,#2e7046);font-weight:600;text-decoration:none;">Subscribe</a>
          <a href="${cfg.unlockUrl}" style="color:var(--text-mid,#5a574b);text-decoration:none;">Unlock page</a>
        </div>
      </div>
    `;

    const form = document.getElementById("sl-inline-form");
    const input = document.getElementById("sl-code-input");
    const errEl = document.getElementById("sl-gate-err");
    attachCodeFormatter(input, { mode: "auto" });

    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      errEl.textContent = "";
      const code = input.value.trim();
      if (!code) {
        errEl.textContent = "Please enter your code.";
        return;
      }
      try {
        await checkWithServer(code);
        await unlockProtectedDom();
      } catch (err) {
        errEl.textContent = err.message || "Code not found.";
        attachMoveOrHelp(errEl, code, err, unlockProtectedDom);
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
          <p style="margin:0 0 14px;font-size:14px;line-height:1.45;color:var(--text-mid,#5a574b);">Enter your Starlight Studio code to unlock tools and lessons on this browser.</p>
          <form id="sl-modal-form" style="display:flex;gap:8px;margin-bottom:10px;">
            <input id="sl-modal-input" type="text" placeholder="7K9P-M4X2" style="flex:1;padding:9px 11px;border-radius:7px;border:1px solid #ccc;font-family:monospace;font-size:15px;text-transform:uppercase;" />
            <button type="submit" style="padding:9px 15px;border:none;border-radius:7px;background:#2e7046;color:#fff;font-weight:600;cursor:pointer;">Unlock</button>
          </form>
          <div id="sl-modal-err" style="min-height:18px;font-size:13px;color:#b8402c;margin-bottom:8px;"></div>
          <div style="font-size:13px;display:flex;gap:12px;">
            <a href="${cfg.subscribeUrl}" style="color:#2e7046;font-weight:600;text-decoration:none;">Subscribe</a>
            <a href="${cfg.unlockUrl}" style="color:#5a574b;text-decoration:none;">Unlock page</a>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
      document
        .getElementById("sl-modal-close")
        .addEventListener("click", () => (modal.style.display = "none"));
      attachCodeFormatter(document.getElementById("sl-modal-input"), { mode: "auto" });
      document.getElementById("sl-modal-form").addEventListener("submit", async function (e) {
        e.preventDefault();
        const errEl = document.getElementById("sl-modal-err");
        const val = document.getElementById("sl-modal-input").value.trim();
        errEl.textContent = "";
        try {
          await checkWithServer(val);
          modal.style.display = "none";
          await unlockProtectedDom();
        } catch (err) {
          errEl.textContent = err.message || "Code not found.";
          attachMoveOrHelp(errEl, val, err, async () => {
            modal.style.display = "none";
            await unlockProtectedDom();
          });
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
    return isPassValidOffline(currentPassPayload).valid;
  }

  function hasRole(role) {
    if (!currentPassPayload || !isUnlocked()) return false;
    if (role === "educator") return currentPassPayload.role === "educator";
    if (role === "student") return currentPassPayload.role === "student" || currentPassPayload.role === "educator";
    return false;
  }

  function getClassLink() {
    if (
      !currentPassPayload ||
      currentPassPayload.role !== "educator" ||
      !isUnlocked() ||
      !currentStudentCode
    ) {
      return null;
    }
    let base = String(cfg.unlockUrl || "/unlock/").trim();
    if (!/^https?:\/\//i.test(base)) {
      base = "https://starlightstudio.cc" + (base.startsWith("/") ? base : "/" + base);
    }
    if (!base.endsWith("/")) base += "/";
    return base + "#" + currentStudentCode;
  }

  function getStatus() {
    const check = isPassValidOffline(currentPassPayload);
    return {
      unlocked: check.valid,
      moved,
      reason: check.reason || null,
      code: getStorage(STORAGE_KEYS.CODE),
      deviceId: getOrCreateDeviceId(),
      role: currentPassPayload ? currentPassPayload.role : null,
      size: currentPassPayload ? currentPassPayload.size : null,
      expiresAt: currentPassPayload ? currentPassPayload.exp * 1000 : null,
      seatsUsed: lastSeatInfo ? lastSeatInfo.seatsUsed : null,
      endsAt: lastSeatInfo ? lastSeatInfo.endsAt : null,
      movesLeft: lastSeatInfo ? lastSeatInfo.movesLeft : null,
      freesLeft: lastSeatInfo ? lastSeatInfo.freesLeft : null,
    };
  }

  const bundleDownloads = {};

  function downloadBundle(bundleUrl) {
    if (!bundleDownloads[bundleUrl]) {
      const job = fetch(bundleUrl).then((res) => {
        if (!res.ok) throw new Error("Failed to fetch encrypted bundle.");
        return res.json();
      });
      job.catch(() => { delete bundleDownloads[bundleUrl]; }); // A later try downloads it again.
      bundleDownloads[bundleUrl] = job;
    }
    return bundleDownloads[bundleUrl];
  }

  // Starts the download while the license is still being checked. The file stays encrypted.
  function preloadEncryptedBundle(bundleUrl) {
    downloadBundle(bundleUrl);
  }

  async function loadEncryptedBundle(bundleUrl) {
    if (!isUnlocked()) {
      throw new Error("A code is required to load this bundle.");
    }
    const encObj = await downloadBundle(bundleUrl);
    delete bundleDownloads[bundleUrl];
    const keyHex = await resolveKeyForPayload(encObj);
    const jsSource = await decryptPayload(encObj, keyHex);
    const script = document.createElement("script");
    script.textContent = jsSource;
    document.head.appendChild(script);
    return true;
  }

  async function loadEncryptedBytes(url) {
    if (!isUnlocked()) {
      throw new Error("A code is required to load this file.");
    }
    const res = await fetch(url);
    if (!res.ok) throw new Error("Failed to fetch encrypted file.");
    const encObj = await res.json();
    const keyHex = await resolveKeyForPayload(encObj);
    return decryptPayloadBytes(encObj, keyHex);
  }

  async function init() {
    if (initialized) return;
    initialized = true;

    pageIsLesson = isLessonPage();
    currentPassPayload = decodePassPayload(readPass());
    let check = isPassValidOffline(currentPassPayload);
    if (check.valid) pageEverUnlocked = true;

    if (global.navigator && global.navigator.onLine && cfg.apiBase) {
      flushPendingRelease();
    }

    const savedCode = getStorage(STORAGE_KEYS.CODE);
    if (savedCode && global.navigator && global.navigator.onLine && cfg.apiBase) {
      if (!check.valid) {
        try {
          await checkWithServer(savedCode, {
            auto: true,
            passIssuedAt: getStoredPassIssuedAt(),
          });
          check = isPassValidOffline(currentPassPayload);
          if (check.valid) pageEverUnlocked = true;
        } catch (err) {
          if (err && (err.status === 403 || err.status === 404)) {
            removePass();
            currentPassPayload = null;
            currentStudentCode = null;
            check = isPassValidOffline(null);
            if (isMovedError(savedCode, err)) {
              showMovedBar({ code: savedCode, wasUnlocked: false });
            } else if (err.code === "NOT_FOUND" || err.code === "DEVICE_RESET") {
              removeStorage(STORAGE_KEYS.CODE);
              removeAllPasses();
            }
          }
        }
      } else {
        autoCheck();
      }
    }

    startCheckTimer();
    maybeShowIosHomeScreenTip();

    if (check.valid) {
      try {
        await unlockProtectedDom();
      } catch (err) {
        renderGateUi(err && err.code === "KEY_NOT_AVAILABLE" ? "KEY_NOT_AVAILABLE" : "missing_pass");
      }
    } else {
      renderGateUi(check.reason);
    }

    notifyListeners();
  }

  global.StarlightLicense = {
    isUnlocked,
    hasRole,
    getStatus,
    onStatusChange: function (cb) {
      listeners.add(cb);
      return function () {
        listeners.delete(cb);
      };
    },
    activate: checkWithServer,
    release: releaseSeat,
    freeSeats,
    startEmailChange,
    replaceCodes,
    getClassLink,
    getDeviceId: getOrCreateDeviceId,
    requestPersistentStorage,
    openUnlockModal,
    formatLicenseCode,
    attachCodeFormatter,
    preloadEncryptedBundle,
    loadEncryptedBundle,
    loadEncryptedBytes,
    getFreshPass,
    checkNow: autoCheck,
    init,
  };

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init);
    } else {
      init();
    }
  }
})(typeof window !== "undefined" ? window : globalThis);
