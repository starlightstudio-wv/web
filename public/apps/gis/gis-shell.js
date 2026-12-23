/**
 * Starlight GIS — Unencrypted Preview Shell (gis-shell.js)
 *
 * Boots the Preview GIS tier (StarlightGISPreview) immediately on page load.
 * Locked features (Layout Composer, Analysis/Raster/Charts, Export,
 * Unlocked Basemaps & CARTO API Key) remain encrypted in gis-unlocked.enc.json until unlocked.
 */
(function () {
  "use strict";

  if ("serviceWorker" in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let updateReloading = false;
    const showUpdateBanner = () => {
      if (document.getElementById("sw-update-banner")) return;
      const banner = document.createElement("div");
      banner.id = "sw-update-banner";
      banner.setAttribute("role", "status");
      banner.style.cssText = "position:fixed;bottom:14px;left:50%;transform:translateX(-50%);z-index:9999;display:flex;align-items:center;gap:10px;padding:10px 14px;border-radius:10px;background:#1e293b;color:#f8fafc;font:500 13px/1.3 system-ui,-apple-system,sans-serif;box-shadow:0 8px 24px rgba(15,23,42,0.28);max-width:92vw;flex-wrap:wrap;justify-content:center;";
      const msg = document.createElement("span");
      msg.textContent = "A new version is ready. Save your work, then reload.";
      msg.title = "Browser autosave already protects your work.";
      const help = document.createElement("span");
      help.textContent = "(Browser autosave already protects your work.)";
      help.style.cssText = "font-size:11px;opacity:0.8;";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = "Reload";
      btn.style.cssText = "padding:5px 12px;border:none;border-radius:6px;background:#2563eb;color:#fff;font-weight:600;font-size:12px;cursor:pointer;";
      btn.addEventListener("click", () => {
        if (updateReloading) return;
        updateReloading = true;
        window.location.reload();
      });
      banner.append(msg, help, btn);
      document.body.appendChild(banner);
    };
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController || updateReloading) return;
      const hasUnsaved = Boolean(window.__StarlightCore?.hasUnsavedChanges?.());
      if (!hasUnsaved) {
        updateReloading = true;
        window.location.reload();
      } else {
        showUpdateBanner();
      }
    });
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  let map = null;
  let proBooted = false;

  function initPreviewMap() {
    if (typeof maplibregl === "undefined") {
      document.getElementById("status-msg").textContent = "Offline: map library unavailable";
      return null;
    }
    map = new maplibregl.Map({
      container: "map",
      style: "https://tiles.openfreemap.org/styles/bright",
      center: [-96.5, 38.5],
      zoom: 3.6
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: true, showZoom: true, visualizePitch: true }), "bottom-right");
    map.addControl(createOrbitControl(), "bottom-right");
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 120, unit: "metric" }), "bottom-left");
    return map;
  }

  function createOrbitControl() {
    return {
      onAdd(m) {
        const container = document.createElement("div");
        container.className = "maplibregl-ctrl maplibregl-ctrl-group";
        const btn = document.createElement("button");
        btn.type = "button";
        btn.id = "btn-map-orbit";
        btn.className = "sl-orbit-btn";
        btn.title = "Click: Tilt & Rotate with mouse/finger · Double-click: Reset perspective";
        btn.setAttribute("aria-label", "Tilt & Rotate Map");
        btn.innerHTML = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 4.5-8 4.5-8-4.5z"/><path d="M4 12.5c0 2.8 3.6 5 8 5s8-2.2 8-5"/><polyline points="17 15 20 12.5 17.5 10"/></svg>`;
        container.appendChild(btn);

        let orbitActive = false;
        let dragState = null;

        const setOrbit = (next) => {
          orbitActive = !!next;
          window.__StarlightOrbitMode = orbitActive;
          btn.classList.toggle("active", orbitActive);
          const canvas = m.getCanvas();
          const statusEl = document.getElementById("status-msg");
          if (orbitActive) {
            m.dragPan.disable();
            canvas.style.cursor = "grab";
            if (statusEl) statusEl.textContent = "Tilt & Rotate: drag map with mouse or finger · double-click button to reset";
          } else {
            dragState = null;
            const selectActive = document.getElementById("tool-select")?.classList.contains("active");
            if (!selectActive) m.dragPan.enable();
            const panActive = document.getElementById("tool-pan")?.classList.contains("active");
            canvas.style.cursor = panActive ? "grab" : (selectActive ? "default" : "");
            if (statusEl && statusEl.textContent.startsWith("Tilt & Rotate:")) statusEl.textContent = "Ready";
          }
        };

        window.__StarlightExitOrbit = () => {
          if (orbitActive) setOrbit(false);
        };

        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          setOrbit(!orbitActive);
        });

        btn.addEventListener("dblclick", (e) => {
          e.preventDefault();
          e.stopPropagation();
          setOrbit(false);
          m.easeTo({ pitch: 0, bearing: 0, duration: 350 });
          const statusEl = document.getElementById("status-msg");
          if (window.__StarlightCore?.setStatus) window.__StarlightCore.setStatus("Reset map perspective (north-up, 2D)");
          else if (statusEl) statusEl.textContent = "Reset map perspective (north-up, 2D)";
        });

        const canvas = m.getCanvas();
        canvas.addEventListener("pointerdown", (e) => {
          if (!orbitActive) return;
          if (e.pointerType === "mouse" && e.button !== 0) return;
          dragState = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            startBearing: m.getBearing(),
            startPitch: m.getPitch()
          };
          canvas.style.cursor = "grabbing";
          try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
        });

        canvas.addEventListener("pointermove", (e) => {
          if (!orbitActive || !dragState || e.pointerId !== dragState.pointerId) return;
          e.preventDefault();
          const dx = e.clientX - dragState.startX;
          const dy = e.clientY - dragState.startY;
          m.setBearing(dragState.startBearing + dx * 0.35);
          m.setPitch(Math.max(0, Math.min(60, dragState.startPitch - dy * 0.35)));
        });

        const endDrag = (e) => {
          if (!dragState || e.pointerId !== dragState.pointerId) return;
          dragState = null;
          if (orbitActive) canvas.style.cursor = "grab";
          try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
        };
        canvas.addEventListener("pointerup", endDrag);
        canvas.addEventListener("pointercancel", endDrag);

        window.addEventListener("keydown", (e) => {
          if (e.key === "Escape" && orbitActive) setOrbit(false);
        });

        this._container = container;
        return container;
      },
      onRemove() {
        this._container?.remove();
      }
    };
  }

  function setupSidebarTabs() {
    const tabs = document.querySelectorAll(".sidebar-tab");
    tabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        if (document.body.classList.contains("is-locked") && tab.classList.contains("unlocked-lockable")) {
          return;
        }
        tabs.forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        const target = tab.dataset.tab;
        document.querySelectorAll(".sidebar .sidebar-body").forEach((panel) => {
          panel.classList.toggle("hidden", panel.id !== `tab-${target}`);
        });
      });
    });
  }

  function setupUnlockModal() {
    const modal = document.getElementById("unlock-modal");
    const input = document.getElementById("unlock-code-input");
    const errEl = document.getElementById("unlock-error");
    const submitBtn = document.getElementById("btn-submit-unlock");
    if (input && window.StarlightLicense && typeof window.StarlightLicense.attachCodeFormatter === "function") {
      window.StarlightLicense.attachCodeFormatter(input, { mode: "auto" });
    }

    const openModal = () => {
      errEl.textContent = "";
      input.value = "";
      modal.classList.add("open");
      setTimeout(() => input.focus(), 50);
    };
    const closeModal = () => modal.classList.remove("open");

    document.getElementById("btn-open-unlock-modal").addEventListener("click", openModal);
    document.getElementById("btn-cancel-unlock").addEventListener("click", closeModal);

    async function doUnlock(opts) {
      const code = input.value.trim();
      if (!code) {
        errEl.textContent = "Please enter your license code.";
        return;
      }
      submitBtn.disabled = true;
      submitBtn.textContent = "Checking…";
      errEl.textContent = "";
      try {
        await window.StarlightLicense.activate(code, opts);
        closeModal();
      } catch (e) {
        errEl.textContent = e.message || "Could not verify license code.";
        if (e && e.code === "DEVICE_LIMIT_REACHED" && e.canMove) {
          // Educator Code open in another browser: offer to move it here.
          const move = document.createElement("button");
          move.type = "button";
          move.className = "btn-sm";
          move.textContent = "Move to this browser";
          move.style.cssText = "display:inline-block;margin-top:6px;";
          move.addEventListener("click", () => doUnlock({ move: true }));
          errEl.appendChild(document.createElement("br"));
          errEl.appendChild(move);
        } else if (e && e.code === "DEVICE_LIMIT_REACHED" && e.role === "student") {
          const cfg = window.STARLIGHT_LICENSE_CONFIG || {};
          const freeUrl = (cfg.unlockUrl || "/unlock/") + "#free-seats";
          const link = document.createElement("a");
          link.href = freeUrl;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = "Teachers: free all student seats ↗";
          link.style.cssText = "display:inline-block;margin-top:6px;color:#2563eb;font-weight:600;text-decoration:underline;";
          errEl.appendChild(document.createElement("br"));
          errEl.appendChild(link);
        }
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "Unlock";
      }
    }

    submitBtn.addEventListener("click", () => doUnlock());
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") doUnlock();
    });

    return { openModal };
  }

  function renderInfoModal(openUnlockModal) {
    const box = document.getElementById("info-license-section");
    if (!box) return;
    const unlocked = window.StarlightLicense && window.StarlightLicense.isUnlocked();
    const info = window.StarlightLicense ? window.StarlightLicense.getStatus() : {};
    const cfg = window.STARLIGHT_LICENSE_CONFIG || {};
    const subscribeUrl = cfg.subscribeUrl || "/support/#subscribe";
    const fullDeviceId = info.deviceId || (window.StarlightLicense?.getDeviceId ? window.StarlightLicense.getDeviceId() : "");
    const shortDeviceId = fullDeviceId ? fullDeviceId.slice(-8) : "unknown";
    const deviceHtml = `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:4px;"><span>This browser: <code>dev_…${shortDeviceId}</code></span><button type="button" id="btn-copy-device-id" class="btn-sm" style="padding:2px 7px;font-size:11px;">Copy</button></div>`;

    const supportLink = document.getElementById("link-support-page");
    if (supportLink && cfg.supportUrl) {
      supportLink.href = cfg.supportUrl;
    }

    const wireCopyDeviceBtn = () => {
      document.getElementById("btn-copy-device-id")?.addEventListener("click", async (e) => {
        const btn = e.currentTarget;
        if (!fullDeviceId) return;
        try {
          await navigator.clipboard.writeText(fullDeviceId);
          btn.textContent = "Copied!";
          setTimeout(() => { btn.textContent = "Copy"; }, 1400);
        } catch (_) {
          prompt("Browser ID:", fullDeviceId);
        }
      });
    };

    if (unlocked) {
      const daysLeft = info.expiresAt
        ? Math.max(0, Math.ceil((info.expiresAt - Date.now()) / 86400000))
        : "?";
      const expDate = info.expiresAt ? new Date(info.expiresAt).toLocaleDateString() : "";
      const isEducator = info.role === "educator";
      const classLink = isEducator && window.StarlightLicense?.getClassLink
        ? window.StarlightLicense.getClassLink()
        : null;
      const classLinkHtml = isEducator
        ? `<div style="margin-top:8px;padding:8px 10px;border-radius:8px;border:1px solid var(--border,#d9d1bf);background:var(--surface-2,rgba(0,0,0,0.03));">
            <div style="font-weight:600;margin-bottom:4px;">Class link</div>
            ${classLink
              ? `<div id="info-class-link-text" style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;word-break:break-all;overflow-wrap:anywhere;margin-bottom:6px;">${classLink}</div>
                 <button type="button" id="btn-info-copy-class-link" class="btn-sm">Copy class link</button>`
              : `<div style="font-size:12px;opacity:0.85;">Go online to get your class link.</div>`}
          </div>`
        : "";
      box.innerHTML = `
        <div class="info-status-badge unlocked">✓ Unlocked</div>
        <div class="info-license-meta">
          <div>Code: <code>${info.code || "Active"}</code></div>
          ${classLinkHtml}
          <div>Offline grace remaining: <strong>~${daysLeft} days</strong>${expDate ? ` (until ${expDate})` : ""}</div>
          ${deviceHtml}
        </div>
        <div class="info-license-actions">
          <button type="button" id="btn-info-refresh" class="btn-sm">Refresh License</button>
          <button type="button" id="btn-info-switch" class="btn-sm">Switch Code</button>
          <button type="button" id="btn-info-lock" class="btn-sm danger">Lock / Deactivate</button>
        </div>
        <div id="info-license-msg" class="info-license-msg hidden"></div>
      `;
      wireCopyDeviceBtn();
      document.getElementById("btn-info-copy-class-link")?.addEventListener("click", async (e) => {
        const btn = e.currentTarget;
        const link = window.StarlightLicense?.getClassLink?.();
        if (!link) return;
        let copied = false;
        try {
          await navigator.clipboard.writeText(link);
          copied = true;
        } catch (_) {
          const textEl = document.getElementById("info-class-link-text");
          if (textEl) {
            try {
              const range = document.createRange();
              range.selectNodeContents(textEl);
              const sel = window.getSelection();
              sel?.removeAllRanges();
              sel?.addRange(range);
            } catch (_) {}
          }
        }
        btn.textContent = copied ? "Copied!" : "Press and hold to copy";
        setTimeout(() => { btn.textContent = "Copy class link"; }, 1600);
      });


      document.getElementById("btn-info-refresh")?.addEventListener("click", async (e) => {
        const btn = e.currentTarget;
        const msgEl = document.getElementById("info-license-msg");
        if (!info.code || !window.StarlightLicense) return;
        btn.disabled = true;
        btn.textContent = "Refreshing…";
        try {
          await window.StarlightLicense.activate(info.code);
          renderInfoModal(openUnlockModal);
          const newMsg = document.getElementById("info-license-msg");
          if (newMsg) {
            newMsg.textContent = "License verified and offline grace period refreshed.";
            newMsg.style.color = "var(--accent)";
            newMsg.classList.remove("hidden");
          }
        } catch (err) {
          btn.disabled = false;
          btn.textContent = "Refresh License";
          if (msgEl) {
            msgEl.textContent = err.message || "Could not refresh license online.";
            msgEl.style.color = "var(--danger)";
            msgEl.classList.remove("hidden");
          }
        }
      });

      document.getElementById("btn-info-switch")?.addEventListener("click", () => {
        document.getElementById("info-modal")?.classList.remove("open");
        if (typeof openUnlockModal === "function") openUnlockModal();
      });

      document.getElementById("btn-info-lock")?.addEventListener("click", async (e) => {
        if (!confirm("Lock Starlight GIS and free this browser's license slot?")) return;
        const btn = e.currentTarget;
        const msgEl = document.getElementById("info-license-msg");
        btn.disabled = true;
        btn.textContent = "Signing out…";
        try {
          if (window.StarlightLicense?.release) {
            await window.StarlightLicense.release();
          } else {
            localStorage.removeItem("sl_license_code");
            localStorage.removeItem("sl_license_token");
          }
        } catch (_) {}
        if (msgEl) {
          msgEl.textContent = "This browser is signed out, and its slot is free.";
          msgEl.style.color = "var(--accent)";
          msgEl.classList.remove("hidden");
        }
        setTimeout(() => window.location.reload(), 650);
      });
    } else {
      box.innerHTML = `
        <div class="info-status-badge locked">🔒 Preview Mode</div>
        <div class="info-license-meta">
          Preview features are active. Enter a license code to unlock Print Layout, Spatial Analysis, Export, and all Basemaps.
          ${deviceHtml}
        </div>
        <div class="info-license-actions">
          <button type="button" id="btn-info-unlock" class="btn-sm primary">Enter License Code</button>
          <a href="${subscribeUrl}" class="btn-sm" style="text-decoration:none;display:inline-flex;align-items:center;">Get a License ↗</a>
        </div>
      `;
      wireCopyDeviceBtn();

      document.getElementById("btn-info-unlock")?.addEventListener("click", () => {
        document.getElementById("info-modal")?.classList.remove("open");
        if (typeof openUnlockModal === "function") openUnlockModal();
      });
    }
  }

  function setupInfoModal(openUnlockModal) {
    const infoModal = document.getElementById("info-modal");
    const openInfo = () => {
      renderInfoModal(openUnlockModal);
      infoModal?.classList.add("open");
    };
    const closeInfo = () => infoModal?.classList.remove("open");

    document.getElementById("btn-app-info")?.addEventListener("click", openInfo);
    document.getElementById("btn-close-info-modal")?.addEventListener("click", closeInfo);
    document.getElementById("btn-done-info-modal")?.addEventListener("click", closeInfo);
    infoModal?.addEventListener("click", (e) => {
      if (e.target === infoModal) closeInfo();
    });
  }

  async function bootCoreIfUnlocked() {
    const unlocked = window.StarlightLicense && window.StarlightLicense.isUnlocked();
    const banner = document.getElementById("preview-banner");

    if (!unlocked) {
      document.body.classList.add("is-locked");
      banner.classList.remove("hidden");
      if (window.StarlightGISPreview && typeof window.StarlightGISPreview.onLockStateChange === "function") {
        window.StarlightGISPreview.onLockStateChange(false);
      }
      return;
    }

    document.body.classList.remove("is-locked");
    banner.classList.add("hidden");
    if (window.StarlightGISPreview && typeof window.StarlightGISPreview.onLockStateChange === "function") {
      window.StarlightGISPreview.onLockStateChange(true);
    }

    if (proBooted) return;
    proBooted = true;
    showBootLoading();

    try {
      document.getElementById("status-msg").textContent = "Decrypting unlocked engine…";
      await window.StarlightLicense.loadEncryptedBundle("./gis-unlocked.enc.json");
      if (window.StarlightGISUnlocked && typeof window.StarlightGISUnlocked.init === "function") {
        window.StarlightGISUnlocked.init(window.__StarlightCore);
        if (window.__StarlightCore?.setStatus) window.__StarlightCore.setStatus("Ready", { persist: true });
        else document.getElementById("status-msg").textContent = "Ready";
      } else {
        throw new Error("StarlightGISUnlocked entry point missing");
      }
    } catch (err) {
      proBooted = false;
      console.error("Failed to boot Unlocked GIS core:", err);
      document.getElementById("status-msg").textContent = "Error loading unlocked features: " + err.message;
    } finally {
      hideBootLoading();
    }
  }

  let bootLoadingSince = 0;

  function showBootLoading() {
    let el = document.getElementById("sl-boot-loading");
    if (el) return el;
    el = document.createElement("div");
    el.id = "sl-boot-loading";
    el.setAttribute("role", "status");
    el.textContent = "Loading…";
    el.style.cssText = "position:fixed;inset:0;z-index:9998;display:flex;align-items:center;justify-content:center;background:var(--bg,#f8fafc);color:var(--text,#1e293b);font:600 16px/1.3 system-ui,-apple-system,sans-serif;text-align:center;padding:24px;";
    document.body.appendChild(el);
    // Count from the first time it shows, since it can be hidden and shown again while starting.
    if (!bootLoadingSince) bootLoadingSince = Date.now();
    setTimeout(() => {
      el.textContent = "Still loading. This can take a minute on a slow connection.";
    }, Math.max(0, 3000 - (Date.now() - bootLoadingSince)));
    return el;
  }

  function hideBootLoading() {
    document.getElementById("sl-boot-loading")?.remove();
  }

  function hasValidStoredPassOffline() {
    try {
      const pass = localStorage.getItem("sl_pass");
      if (!pass) return false;
      const parts = pass.split(".");
      if (parts.length !== 3) return false;
      const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
      const payload = JSON.parse(atob(b64 + pad));
      return Boolean(payload && payload.exp && payload.exp * 1000 > Date.now());
    } catch (_) {
      return false;
    }
  }

  function hasSavedCode() {
    try {
      return Boolean(localStorage.getItem("sl_code"));
    } catch (_) {
      return false;
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    initPreviewMap();
    setupSidebarTabs();
    const unlockApi = setupUnlockModal();
    setupInfoModal(unlockApi?.openModal);

    if (window.StarlightGISPreview && typeof window.StarlightGISPreview.init === "function") {
      window.StarlightGISPreview.init(map);
    }

    if (!window.StarlightLicense) return;

    let decided = false;
    let waitTimer = null;
    const finishDecision = () => {
      if (decided) return;
      decided = true;
      if (waitTimer) { clearTimeout(waitTimer); waitTimer = null; }
      hideBootLoading();
      bootCoreIfUnlocked();
    };

    window.StarlightLicense.onStatusChange(() => {
      finishDecision();
      bootCoreIfUnlocked();
      if (document.getElementById("info-modal")?.classList.contains("open")) {
        renderInfoModal(unlockApi?.openModal);
      }
    });

    if (window.StarlightLicense.isUnlocked()) {
      finishDecision();
    } else if (hasValidStoredPassOffline() || hasSavedCode()) {
      showBootLoading();
      window.StarlightLicense.preloadEncryptedBundle("./gis-unlocked.enc.json");
      waitTimer = setTimeout(() => finishDecision(), 4000);
    } else {
      finishDecision();
    }
  });
})();
