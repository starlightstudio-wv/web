/**
 * Starlight FMS — Unencrypted Preview Shell (fms-shell.js)
 *
 * Boots StarlightFMSPreview immediately on page load.
 * Unlocked features (GeoJSON Spatial Maps & Weather, Grow & Harvest,
 * Pack & Sell, Farm Stand Register, Stockroom Supplies, Log, and Exports)
 * remain encrypted in fms-unlocked.enc.json.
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
      banner.style.cssText = "position:fixed;bottom:14px;left:50%;transform:translateX(-50%);z-index:9999;display:flex;align-items:center;gap:10px;padding:10px 14px;border-radius:10px;background:#14532d;color:#f0fdf4;font:500 13px/1.3 system-ui,-apple-system,sans-serif;box-shadow:0 8px 24px rgba(15,23,42,0.28);max-width:92vw;flex-wrap:wrap;justify-content:center;";
      const msg = document.createElement("span");
      msg.textContent = "A new version is ready. Save your work, then reload.";
      msg.title = "Browser autosave already protects your work.";
      const help = document.createElement("span");
      help.textContent = "(Browser autosave already protects your work.)";
      help.style.cssText = "font-size:11px;opacity:0.85;";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = "Reload";
      btn.style.cssText = "padding:5px 12px;border:none;border-radius:6px;background:#16a34a;color:#fff;font-weight:600;font-size:12px;cursor:pointer;";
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
      const hasUnsaved = Boolean(window.__StarlightFMSCore?.hasUnsavedChanges?.());
      if (!hasUnsaved) {
        updateReloading = true;
        window.location.reload();
      } else {
        showUpdateBanner();
      }
    });
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  let proBooted = false;

  function switchView(viewName, subtabName) {
    const tabs = document.querySelectorAll(".view-tab");
    const targetTab = Array.from(tabs).find((t) => t.dataset.view === viewName);
    if (!targetTab) return;
    if (document.body.classList.contains("is-locked") && targetTab.classList.contains("unlocked-lockable")) {
      return;
    }
    tabs.forEach((t) => t.classList.remove("active"));
    targetTab.classList.add("active");
    document.querySelectorAll(".fms-workspace .view-panel").forEach((panel) => {
      panel.classList.toggle("hidden", panel.id !== `view-${viewName}`);
    });
    if (subtabName) {
      const subBtn = document.querySelector(`#view-${viewName} .subtab-btn[data-${viewName}-tab="${subtabName}"]`);
      subBtn?.click();
    }
    if (window.__StarlightFMSCore?.setActiveView) {
      window.__StarlightFMSCore.setActiveView(viewName);
      window.__StarlightFMSCore.renderAll?.();
    }
  }

  function setupViewTabs() {
    document.querySelectorAll(".view-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        switchView(tab.dataset.view);
      });
    });
  }

  function setupPlanSubtabs() {
    const tabs = document.querySelectorAll(".plan-subtab");
    tabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        tabs.forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        const target = tab.dataset.planTab;
        document.getElementById("subview-plan-layout")?.classList.toggle("hidden", target !== "layout");
        document.getElementById("subview-plan-schedule")?.classList.toggle("hidden", target !== "plan");
        if (target === "plan" && window.__StarlightFMSCore?.setPlanFieldFilter) {
          const activeFid = window.__StarlightFMSCore.getActiveFieldId();
          window.__StarlightFMSCore.setPlanFieldFilter(activeFid || "all");
        }
      });
    });
  }

  function setupPackSellSubtabs() {
    const tabs = document.querySelectorAll(".pack-sell-subtab");
    tabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        tabs.forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        const target = tab.dataset.packSellTab;
        document.getElementById("subview-pack-sell-harvest")?.classList.toggle("hidden", target !== "harvest-pack");
        document.getElementById("subview-pack-sell-orders")?.classList.toggle("hidden", target !== "stand-orders");
      });
    });
  }

  function setupStockroomSubtabs() {
    const tabs = document.querySelectorAll(".stockroom-subtab");
    const panels = ["seeds", "amendments", "pesticides", "supplies"];
    tabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        if (document.body.classList.contains("is-locked") && tab.classList.contains("unlocked-lockable")) {
          return;
        }
        tabs.forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        const target = tab.dataset.stockroomTab;
        panels.forEach((p) => {
          document.getElementById(`subview-stockroom-${p}`)?.classList.toggle("hidden", p !== target);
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

    document.getElementById("btn-open-unlock-modal")?.addEventListener("click", openModal);
    document.getElementById("btn-cancel-unlock")?.addEventListener("click", closeModal);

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
          link.style.cssText = "display:inline-block;margin-top:6px;color:#15803d;font-weight:600;text-decoration:underline;";
          errEl.appendChild(document.createElement("br"));
          errEl.appendChild(link);
        }
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "Unlock";
      }
    }

    submitBtn?.addEventListener("click", () => doUnlock());
    input?.addEventListener("keydown", (e) => {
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
          <div>Offline grace remaining: <strong>~${daysLeft} days</strong></div>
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


      document.getElementById("btn-info-refresh")?.addEventListener("click", async () => {
        if (!info.code || !window.StarlightLicense) return;
        await window.StarlightLicense.activate(info.code);
        renderInfoModal(openUnlockModal);
      });
      document.getElementById("btn-info-switch")?.addEventListener("click", () => {
        document.getElementById("info-modal")?.classList.remove("open");
        if (typeof openUnlockModal === "function") openUnlockModal();
      });
      document.getElementById("btn-info-lock")?.addEventListener("click", async (e) => {
        if (!confirm("Lock Starlight FMS and free this browser's license slot?")) return;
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
          Preview Plan &amp; Plant tools, Seed Stockroom, and <code>.slfms</code> Save/Open are active. Unlock for GeoJSON Spatial Maps &amp; Weather, Grow &amp; Harvest, Pack &amp; Sell, Farm Stand Register, Log, Stockroom Supplies, and Exports.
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
      banner?.classList.remove("hidden");
      return;
    }

    document.body.classList.remove("is-locked");
    banner?.classList.add("hidden");

    if (proBooted) return;
    proBooted = true;
    showBootLoading();

    try {
      document.getElementById("status-msg").textContent = "Decrypting unlocked FMS engine…";
      await window.StarlightLicense.loadEncryptedBundle("./fms-unlocked.enc.json");
      if (window.StarlightFMSUnlocked && typeof window.StarlightFMSUnlocked.init === "function") {
        window.StarlightFMSUnlocked.init(window.__StarlightFMSCore);
        window.__StarlightFMSCore.setStatus("Ready — Unlocked Mode");
      } else {
        throw new Error("StarlightFMSUnlocked entry point missing");
      }
    } catch (err) {
      proBooted = false;
      console.error("Failed to boot Pro FMS core:", err);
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
    setupViewTabs();
    setupPlanSubtabs();
    setupPackSellSubtabs();
    setupStockroomSubtabs();
    const unlockApi = setupUnlockModal();
    setupInfoModal(unlockApi?.openModal);

    if (window.StarlightFMSPreview && typeof window.StarlightFMSPreview.init === "function") {
      window.StarlightFMSPreview.init();
    }
    if (window.__StarlightFMSCore) {
      window.__StarlightFMSCore.switchView = switchView;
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
      window.StarlightLicense.preloadEncryptedBundle("./fms-unlocked.enc.json");
      waitTimer = setTimeout(() => finishDecision(), 4000);
    } else {
      finishDecision();
    }
  });
})();
