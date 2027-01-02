/**
 * Starlight Educator — Unencrypted Shell (educator-shell.js)
 *
 * Boots Preview mode immediately. When unlocked with an Educator Code,
 * decrypts and boots educator-unlocked.enc.json (key ID edu-1).
 * © 2026 Jeff Groff. All rights reserved. Licensed exclusively to Starlight Studio.
 */
(function () {
  "use strict";

  if (window.StarlightUpdates && typeof window.StarlightUpdates.start === "function") {
    window.StarlightUpdates.start({
      version: "starlight-educator-v41",
      accent: "#86198f",
      message: "A new version is ready. Save your class, then reload.",
      canReload: function () {
        if (document.querySelector(".modal-backdrop.open, .projector-overlay:not(.hidden)")) return false;
        if (document.getElementById("unlock-code-input")?.value) return false;
        if (!document.body.classList.contains("is-locked") && window.StarlightEducatorUnlocked?.canReloadForUpdate) {
          return Boolean(window.StarlightEducatorUnlocked.canReloadForUpdate());
        }
        return true;
      },
      beforeReload: function () {
        if (document.querySelector(".modal-backdrop.open")) return "Close the open window first, then reload.";
        if (!document.body.classList.contains("is-locked") && window.StarlightEducatorUnlocked?.prepareForUpdateReload) {
          return window.StarlightEducatorUnlocked.prepareForUpdateReload();
        }
        return true;
      }
    });
  } else if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(function () {});
  }

  var unlockedBooted = false;

  var currentTab = "roster";
  var libraryOpen = false;
  // Below 1100 px the Library covers the page instead of sitting beside it.
  function libraryCoversPage() {
    return Boolean(window.matchMedia && window.matchMedia("(max-width: 1099px)").matches);
  }
  function renderLibraryIfOpen() {
    if (!libraryOpen) return;
    if (!document.body.classList.contains("is-locked") && window.StarlightEducatorUnlocked?.renderLibraryPanel) {
      window.StarlightEducatorUnlocked.renderLibraryPanel();
    } else {
      window.StarlightEducatorPreview?.renderLibrary?.();
    }
  }
  function setLibraryOpen(open, restoreFocus) {
    libraryOpen = Boolean(open);
    var panel = document.getElementById("tab-library");
    var libBtn = document.getElementById("btn-topbar-library");
    if (panel) panel.classList.toggle("hidden", !libraryOpen);
    if (document.body && document.body.classList) {
      document.body.classList.toggle("library-open", libraryOpen);
    }
    if (libBtn) {
      libBtn.classList.toggle("active", libraryOpen);
      libBtn.setAttribute("aria-expanded", libraryOpen ? "true" : "false");
    }
    if (libraryOpen) {
      renderLibraryIfOpen();
      if (panel && libraryCoversPage() && typeof panel.focus === "function") panel.focus();
    } else if (restoreFocus && libBtn && typeof libBtn.focus === "function") {
      try { libBtn.focus(); } catch (_) {}
    }
  }

  function switchTab(target) {
    if (target === "library") {
      setLibraryOpen(true, false);
      return;
    }
    if (libraryOpen && libraryCoversPage()) setLibraryOpen(false, false);
    var prev = currentTab;
    currentTab = target;
    var tabs = document.querySelectorAll(".nav-tab");
    tabs.forEach(function (t) { t.classList.toggle("active", t.dataset.tab === target); });
    document.querySelectorAll(".tab-panel").forEach(function (panel) {
      panel.classList.toggle("hidden", panel.id !== "tab-" + target);
    });
    // In Preview the tabs hold the sample class, even if the unlocked app was open before.
    if (prev !== target && !document.body.classList.contains("is-locked") && window.StarlightEducatorUnlocked?.onTabChange) {
      window.StarlightEducatorUnlocked.onTabChange(target, prev);
    }
  }

  function openLibrary() {
    setLibraryOpen(true, false);
  }

  function closeLibrary(restoreFocus) {
    setLibraryOpen(false, restoreFocus);
  }

  function isLibraryOpen() {
    return libraryOpen;
  }

  function setupTabs() {
    var tabs = document.querySelectorAll(".nav-tab");
    tabs.forEach(function (tab) {
      tab.addEventListener("click", function () {
        switchTab(tab.dataset.tab);
      });
    });
    document.getElementById("btn-topbar-library")?.addEventListener("click", function () {
      setLibraryOpen(!libraryOpen, false);
    });
  }

  var classesBlocked = false;
  var classesBlockedMsg = "";
  var OPEN_LOCK_MSG_FEATURE = "Starred classes need Chrome or Edge on a computer, so a star always opens your latest file. Here, use <strong>File &gt; Open</strong>.";
  var OPEN_LOCK_MSG_BLOCKED = "This computer's settings don't let Educator open your files directly. Use <strong>File &gt; Open</strong>.";

  function hasFileHandleSupport() {
    return (
      typeof window.showOpenFilePicker === "function" &&
      typeof window.showSaveFilePicker === "function" &&
      typeof window.FileSystemFileHandle === "function" &&
      window.FileSystemFileHandle.prototype &&
      typeof window.FileSystemFileHandle.prototype.createWritable === "function"
    );
  }

  function isClassesLocked() {
    return classesBlocked || !hasFileHandleSupport();
  }

  function getClassesLockMessage() {
    if (classesBlocked) return classesBlockedMsg || OPEN_LOCK_MSG_BLOCKED;
    if (!hasFileHandleSupport()) return OPEN_LOCK_MSG_FEATURE;
    return "";
  }

  function applyClassesLockUI() {
    var btn = document.getElementById("btn-classes-menu");
    var starBtn = document.getElementById("btn-star-class");
    var locked = isClassesLocked();
    var isPreview = document.body.classList.contains("is-locked");
    if (btn) {
      if (isPreview) {
        btn.disabled = true;
        btn.removeAttribute("aria-disabled");
        btn.textContent = "Classes ▾";
      } else if (locked) {
        btn.disabled = false;
        btn.setAttribute("aria-disabled", "true");
        btn.textContent = "🔒 Classes";
      } else {
        btn.disabled = false;
        btn.removeAttribute("aria-disabled");
        btn.textContent = "Classes ▾";
      }
    }
    if (starBtn && locked) {
      starBtn.classList.add("hidden");
    }
  }

  function lockClassesForSession(msg) {
    classesBlocked = true;
    classesBlockedMsg = msg || OPEN_LOCK_MSG_BLOCKED;
    applyClassesLockUI();
    closeAllMenus(false);
    var starBtns = document.querySelectorAll(".start-star-btn");
    starBtns.forEach(function (el) { el.classList.add("hidden"); });
  }

  function showClassesLockNote() {
    var dd = document.getElementById("classes-menu-dropdown");
    var btn = document.getElementById("btn-classes-menu");
    if (!dd || !btn) return;
    dd.innerHTML = '<div class="classes-lock-note" role="note">' + getClassesLockMessage() + '</div>';
    dd.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    positionMenuWithinViewport(dd);
  }

  function positionMenuWithinViewport(dd) {
    if (!dd || dd.hidden) return;
    dd.style.left = "";
    dd.style.right = "";
    var rect = dd.getBoundingClientRect();
    var maxRight = document.documentElement.clientWidth - 8;
    if (rect.right > maxRight) {
      var shift = Math.min(rect.right - maxRight, Math.max(0, rect.left - 8));
      dd.style.left = (-shift) + "px";
    }
  }

  var registeredMenus = [];
  function closeAllMenus(restoreFocus) {
    registeredMenus.forEach(function (m) {
      if (!m.dd.hidden) {
        m.dd.hidden = true;
        m.btn.setAttribute("aria-expanded", "false");
        if (restoreFocus) {
          try { m.btn.focus(); } catch (_) {}
        }
      }
    });
  }

  function setTabbarVisible(visible) {
    var nav = document.querySelector(".tabbar");
    if (nav) nav.hidden = !visible;
  }

  function getCurrentTab() {
    return currentTab;
  }

  window.StarlightEducatorShell = {
    hasFileHandleSupport: hasFileHandleSupport,
    isClassesLocked: isClassesLocked,
    isClassesBlocked: function () { return classesBlocked; },
    getClassesLockMessage: getClassesLockMessage,
    lockClassesForSession: lockClassesForSession,
    applyClassesLockUI: applyClassesLockUI,
    closeAllMenus: function () { closeAllMenus(false); },
    wireMenu: wireMenu,
    showClassesLockNote: showClassesLockNote,
    switchTab: switchTab,
    openLibrary: openLibrary,
    closeLibrary: closeLibrary,
    isLibraryOpen: isLibraryOpen,
    setTabbarVisible: setTabbarVisible,
    getCurrentTab: getCurrentTab
  };

  // Every menu in Educator: one open at a time, with the arrow keys, Home, End, and Escape.
  // onOpen may return false to keep the menu closed.
  function wireMenu(btn, dd, onOpen) {
    if (!btn || !dd) return;
    registeredMenus = registeredMenus.filter(function (m) { return m.btn.isConnected !== false; });
    registeredMenus.push({ btn: btn, dd: dd });

    function getFocusableItems() {
      return Array.prototype.slice.call(dd.querySelectorAll("button, a[href], [tabindex='0']")).filter(function (el) {
        return !el.disabled && el.offsetParent !== null && !el.closest("[hidden]");
      });
    }

    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      if (btn.disabled) return;
      var willOpen = dd.hidden;
      closeAllMenus(false);
      if (!willOpen || (onOpen && onOpen() === false)) return;
      dd.hidden = false;
      btn.setAttribute("aria-expanded", "true");
      positionMenuWithinViewport(dd);
    });

    btn.addEventListener("keydown", function (e) {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      if (dd.hidden) btn.click();
      var items = getFocusableItems();
      if (items.length) items[e.key === "ArrowUp" ? items.length - 1 : 0].focus();
    });

    dd.addEventListener("click", function (e) {
      var keep = e.target && e.target.closest ? e.target.closest("[data-keep-menu-open='1']") : null;
      if (keep) {
        e.stopPropagation();
        setTimeout(function () { positionMenuWithinViewport(dd); }, 0);
        return;
      }
      if (e.target && e.target.closest && e.target.closest(".classes-lock-note")) {
        e.stopPropagation();
        return;
      }
      closeAllMenus(false);
    });

    dd.addEventListener("keydown", function (e) {
      var items = getFocusableItems();
      if (!items.length) return;
      var idx = items.indexOf(document.activeElement);
      var next = { ArrowDown: (idx + 1) % items.length, ArrowUp: (idx - 1 + items.length) % items.length, Home: 0, End: items.length - 1 }[e.key];
      if (next === undefined) return;
      e.preventDefault();
      items[next].focus();
    });

    // Tabbing out closes it.
    dd.addEventListener("focusout", function (e) {
      if (e.relatedTarget && !dd.contains(e.relatedTarget) && e.relatedTarget !== btn && !dd.hidden) closeAllMenus(false);
    });
  }

  function setupMenus() {
    wireMenu(document.getElementById("btn-file-menu"), document.getElementById("file-menu-dropdown"), function () {
      if (window.StarlightEducatorUnlocked?.renderFileRecentList) window.StarlightEducatorUnlocked.renderFileRecentList();
    });
    wireMenu(document.getElementById("btn-classes-menu"), document.getElementById("classes-menu-dropdown"), function () {
      if (isClassesLocked()) {
        showClassesLockNote();
        return false;
      }
      if (window.StarlightEducatorUnlocked?.renderClassesMenu) window.StarlightEducatorUnlocked.renderClassesMenu();
    });

    document.addEventListener("click", function (e) {
      var inside = registeredMenus.some(function (m) {
        return !m.dd.hidden && (m.dd.contains(e.target) || e.target === m.btn);
      });
      if (!inside) closeAllMenus(false);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        var anyMenuOpen = registeredMenus.some(function (m) { return !m.dd.hidden; });
        closeAllMenus(true);
        // Escape belongs to an open window or the field being edited first, then to the Library.
        var at = document.activeElement;
        var panel = document.getElementById("tab-library");
        var elsewhere = at && /^(INPUT|SELECT|TEXTAREA)$/.test(at.tagName) && !(panel && panel.contains(at));
        var busy = e.defaultPrevented || elsewhere || document.querySelector(".modal-backdrop.open, .projector-overlay:not(.hidden)");
        if (!anyMenuOpen && libraryOpen && !busy) closeLibrary(true);
      }
    });
    applyClassesLockUI();
  }

  var shellDialogStack = [];
  function dialogFocusables(container) {
    return Array.prototype.slice.call(container.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )).filter(function (el) {
      return el.offsetParent !== null && !el.closest("[hidden]");
    });
  }
  function openShellDialog(modal, opts) {
    if (!modal) return;
    opts = opts || {};
    var opener = opts.opener || document.activeElement;
    modal.classList.add("open");
    var rec = { modal: modal, opener: opener, onClose: opts.onClose || null };
    shellDialogStack = shellDialogStack.filter(function (r) { return r.modal !== modal; });
    shellDialogStack.push(rec);
    var card = modal.querySelector('[role="dialog"]') || modal;
    setTimeout(function () {
      if (!modal.classList.contains("open")) return;
      if (opts.focusEl && typeof opts.focusEl.focus === "function") {
        opts.focusEl.focus();
        return;
      }
      var firstInput = card.querySelector('input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled])');
      if (firstInput) { firstInput.focus(); return; }
      var primary = card.querySelector('.modal-actions .primary:not([disabled])');
      if (primary) { primary.focus(); return; }
      var f = dialogFocusables(card);
      if (f.length) f[0].focus();
    }, 0);
  }
  function closeShellDialog(modal) {
    if (!modal) return;
    modal.classList.remove("open");
    var rec = null;
    for (var i = shellDialogStack.length - 1; i >= 0; i--) {
      if (shellDialogStack[i].modal === modal) {
        rec = shellDialogStack.splice(i, 1)[0];
        break;
      }
    }
    if (rec && rec.opener && typeof rec.opener.focus === "function" && rec.opener.isConnected) {
      try { rec.opener.focus(); } catch (_) {}
    }
  }
  document.addEventListener("keydown", function (e) {
    if (!shellDialogStack.length) return;
    var top = shellDialogStack[shellDialogStack.length - 1];
    if (!top || !top.modal.classList.contains("open")) return;
    var card = top.modal.querySelector('[role="dialog"]') || top.modal;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (top.onClose) top.onClose();
      else closeShellDialog(top.modal);
      return;
    }
    if (e.key === "Tab") {
      var items = dialogFocusables(card);
      if (!items.length) return;
      var first = items[0];
      var last = items[items.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first || !card.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (document.activeElement === last || !card.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
      return;
    }
    if (e.key === "Enter" && !e.isComposing) {
      var t = e.target;
      if (t && t.tagName === "INPUT" && t.type !== "checkbox" && t.type !== "radio" && t.type !== "button" && card.contains(t)) {
        var mainBtn = card.querySelector('.modal-actions .primary:not([disabled])');
        if (mainBtn && !mainBtn.classList.contains("danger")) {
          e.preventDefault();
          mainBtn.click();
        }
      }
    }
  }, true);

  function setupUnlockModal() {
    var modal = document.getElementById("unlock-modal");
    var input = document.getElementById("unlock-code-input");
    var errEl = document.getElementById("unlock-error");
    var submitBtn = document.getElementById("btn-submit-unlock");
    if (input && window.StarlightLicense && typeof window.StarlightLicense.attachCodeFormatter === "function") {
      window.StarlightLicense.attachCodeFormatter(input, { mode: "educator" });
    }

    var closeModal = function () { closeShellDialog(modal); };
    var openModal = function () {
      errEl.textContent = "";
      input.value = "";
      openShellDialog(modal, { focusEl: input, onClose: closeModal });
    };

    document.getElementById("btn-open-unlock-modal")?.addEventListener("click", openModal);
    document.getElementById("btn-cancel-unlock")?.addEventListener("click", closeModal);
    modal?.addEventListener("click", function (e) {
      if (e.target === modal) closeModal();
    });

    async function doUnlock(opts) {
      var code = input.value.trim();
      if (!code) {
        errEl.textContent = "Please enter your Educator Code.";
        return;
      }
      submitBtn.disabled = true;
      submitBtn.textContent = "Checking…";
      errEl.textContent = "";
      try {
        await window.StarlightLicense.activate(code, opts);
        var st = window.StarlightLicense.getStatus ? window.StarlightLicense.getStatus() : {};
        if (st.role === "student") {
          errEl.textContent = "Starlight EDU requires an Educator Code. Student codes cannot unlock this app.";
          if (window.StarlightLicense.release) {
            try { await window.StarlightLicense.release(); } catch (_) {}
          }
          return;
        }
        closeModal();
      } catch (e) {
        errEl.textContent = e.message || "Could not verify Educator Code.";
        if (e && e.code === "DEVICE_LIMIT_REACHED" && e.canMove) {
          var move = document.createElement("button");
          move.type = "button";
          move.className = "btn-sm";
          move.textContent = "Move here";
          move.style.cssText = "display:inline-block;margin-top:6px;";
          move.addEventListener("click", function () { doUnlock({ move: true }); });
          errEl.appendChild(document.createElement("br"));
          errEl.appendChild(move);
        }
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "Unlock";
      }
    }

    submitBtn?.addEventListener("click", function () { doUnlock(); });
    input?.addEventListener("keydown", function (e) {
      if (e.key === "Enter") doUnlock();
    });

    return { openModal: openModal };
  }

  function renderInfoModal(openUnlockModal) {
    var box = document.getElementById("info-license-section");
    if (!box) return;
    var unlocked = window.StarlightLicense && window.StarlightLicense.isUnlocked();
    var info = window.StarlightLicense ? window.StarlightLicense.getStatus() : {};
    var cfg = window.STARLIGHT_LICENSE_CONFIG || {};
    var subscribeUrl = cfg.subscribeUrl || "/support/#subscribe";
    var fullDeviceId = info.deviceId || (window.StarlightLicense?.getDeviceId ? window.StarlightLicense.getDeviceId() : "");
    var shortDeviceId = fullDeviceId ? fullDeviceId.slice(-8) : "unknown";
    var deviceHtml = '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:4px;"><span>This browser: <code>dev_…' + shortDeviceId + '</code></span><button type="button" id="btn-copy-device-id" class="btn-sm" style="padding:2px 7px;font-size:12.5px;">Copy</button></div>';

    var supportLink = document.getElementById("link-support-page");
    if (supportLink && cfg.supportUrl) supportLink.href = cfg.supportUrl;

    var wireCopyDeviceBtn = function () {
      document.getElementById("btn-copy-device-id")?.addEventListener("click", async function (e) {
        var btn = e.currentTarget;
        if (!fullDeviceId) return;
        try {
          await navigator.clipboard.writeText(fullDeviceId);
          btn.textContent = "Copied!";
          setTimeout(function () { btn.textContent = "Copy"; }, 1400);
        } catch (_) {
          prompt("Browser ID:", fullDeviceId);
        }
      });
    };

    if (unlocked) {
      var daysLeft = info.expiresAt ? Math.max(0, Math.ceil((info.expiresAt - Date.now()) / 86400000)) : "?";
      var expDate = info.expiresAt ? new Date(info.expiresAt).toLocaleDateString() : "";
      var isEducator = info.role === "educator";
      var classLink = isEducator && window.StarlightLicense?.getClassLink ? window.StarlightLicense.getClassLink() : null;
      var classLinkHtml = isEducator
        ? '<div style="margin-top:8px;padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--surface);">' +
          '<div style="font-weight:600;margin-bottom:4px;">Class link</div>' +
          (classLink
            ? '<div id="info-class-link-text" style="font-family:var(--mono);font-size:12.5px;word-break:break-all;margin-bottom:6px;">' + classLink + '</div>' +
              '<button type="button" id="btn-info-copy-class-link" class="btn-sm">Copy class link</button>'
            : '<div style="font-size:12.5px;opacity:0.85;">Go online to get your class link.</div>') +
          "</div>"
        : "";
      box.innerHTML =
        '<div class="info-status-badge unlocked">✓ Unlocked</div>' +
        '<div class="info-license-meta">' +
        '<div>Code: <code>' + (info.code || "Active") + "</code></div>" +
        classLinkHtml +
        '<div>Offline grace remaining: <strong>~' + daysLeft + " days</strong>" + (expDate ? " (until " + expDate + ")" : "") + "</div>" +
        deviceHtml +
        "</div>" +
        '<div class="info-license-actions">' +
        '<button type="button" id="btn-info-refresh" class="btn-sm">Refresh License</button>' +
        '<button type="button" id="btn-info-switch" class="btn-sm">Switch Code</button>' +
        '<button type="button" id="btn-info-lock" class="btn-sm danger">Lock / Deactivate</button>' +
        "</div>" +
        '<div id="info-license-msg" class="muted hidden" style="margin-top:8px;"></div>';
      wireCopyDeviceBtn();

      document.getElementById("btn-info-copy-class-link")?.addEventListener("click", async function (e) {
        var btn = e.currentTarget;
        var link = window.StarlightLicense?.getClassLink?.();
        if (!link) return;
        try {
          await navigator.clipboard.writeText(link);
          btn.textContent = "Copied!";
        } catch (_) {
          btn.textContent = "Press and hold to copy";
        }
        setTimeout(function () { btn.textContent = "Copy class link"; }, 1600);
      });

      document.getElementById("btn-info-refresh")?.addEventListener("click", async function (e) {
        var btn = e.currentTarget;
        if (!info.code) return;
        btn.disabled = true;
        btn.textContent = "Refreshing…";
        try {
          await window.StarlightLicense.activate(info.code);
          renderInfoModal(openUnlockModal);
        } catch (err) {
          btn.disabled = false;
          btn.textContent = "Refresh License";
          var msg = document.getElementById("info-license-msg");
          if (msg) {
            msg.textContent = err.message || "Could not refresh license online.";
            msg.classList.remove("hidden");
          }
        }
      });

      document.getElementById("btn-info-switch")?.addEventListener("click", function () {
        document.getElementById("info-modal")?.classList.remove("open");
        openUnlockModal();
      });

      document.getElementById("btn-info-lock")?.addEventListener("click", async function () {
        if (!confirm("Lock this browser? Starlight apps and lessons here stay locked until you enter a code again.")) return;
        try {
          if (window.StarlightLicense?.release) await window.StarlightLicense.release();
        } catch (_) {}
        window.location.reload();
      });
    } else {
      box.innerHTML =
        '<div class="info-status-badge locked">🔒 Preview Mode</div>' +
        '<div class="info-license-meta">You are viewing the sample class tour. Enter an Educator Code to create your own classes, import student work, and manage assignments.' + deviceHtml + "</div>" +
        '<div class="info-license-actions">' +
        '<button type="button" id="btn-info-unlock" class="btn-sm primary">Enter Educator Code</button>' +
        '<a href="' + subscribeUrl + '" class="btn-sm">Get a License ↗</a>' +
        "</div>";
      wireCopyDeviceBtn();
      document.getElementById("btn-info-unlock")?.addEventListener("click", function () {
        document.getElementById("info-modal")?.classList.remove("open");
        openUnlockModal();
      });
    }
  }

  function setupInfoModal(openUnlockModal) {
    var modal = document.getElementById("info-modal");
    var close = function () { closeShellDialog(modal); };
    var open = function () {
      renderInfoModal(openUnlockModal);
      openShellDialog(modal, { onClose: close });
    };
    document.getElementById("btn-app-info")?.addEventListener("click", open);
    document.getElementById("btn-close-info-modal")?.addEventListener("click", close);
    document.getElementById("btn-done-info-modal")?.addEventListener("click", close);
    modal?.addEventListener("click", function (e) { if (e.target === modal) close(); });
  }

  // The one way to install is the downloadable app. The menu item is there only when this computer has a download.
  function setupInstall() {
    var ua = navigator.userAgent;
    var os = /Windows/.test(ua) ? "win" : (/Macintosh/.test(ua) && !(navigator.maxTouchPoints > 1) ? "mac" : "");
    var url = ((window.STARLIGHT_EDU_CONFIG || {}).desktopApp || {})[os];
    var modal = document.getElementById("install-modal");
    if (!modal || !url || /StarlightDesktop\//.test(ua)) return;
    document.querySelectorAll(".install-only").forEach(function (el) { el.classList.remove("hidden"); });
    var close = function () { closeShellDialog(modal); };
    document.getElementById("btn-install-app")?.addEventListener("click", function () {
      document.getElementById("install-body").innerHTML =
        "<p>Starlight EDU gets its own window and works like Chrome. After it opens, unlock it with your Educator Code.</p>" +
        '<a class="btn-sm primary" href="' + url + '">Download for ' + (os === "mac" ? "Mac" : "Windows") + "</a>" +
        "<p><strong>The first time you open it,</strong> " + (os === "mac"
          ? "your Mac blocks it, because we don't pay Apple to check it. Open <strong>System Settings</strong>, choose <strong>Privacy &amp; Security</strong>, scroll down, and click <strong>Open Anyway</strong>."
          : "Windows may say it protected your PC, because we don't pay to have the app signed. Click <strong>More info</strong>, and then click <strong>Run anyway</strong>.") +
        " A school computer may not allow this.</p>";
      openShellDialog(modal, { onClose: close });
    });
    document.getElementById("btn-close-install")?.addEventListener("click", close);
    modal.addEventListener("click", function (e) { if (e.target === modal) close(); });
  }

  var bootLoadingSince = 0;

  function showBootLoading() {
    var el = document.getElementById("sl-boot-loading");
    if (el) return el;
    el = document.createElement("div");
    el.id = "sl-boot-loading";
    el.setAttribute("role", "status");
    el.textContent = "Loading…";
    el.style.cssText = "position:fixed;inset:0;z-index:9998;display:flex;align-items:center;justify-content:center;background:var(--bg,#f8fafc);color:var(--text,#1e293b);font:600 16px/1.3 system-ui,-apple-system,sans-serif;text-align:center;padding:24px;";
    document.body.appendChild(el);
    // Count from the first time it shows, since it can be hidden and shown again while starting.
    if (!bootLoadingSince) bootLoadingSince = Date.now();
    setTimeout(function () {
      el.textContent = "Still loading. This can take a minute on a slow connection.";
    }, Math.max(0, 3000 - (Date.now() - bootLoadingSince)));
    return el;
  }

  function hideBootLoading() {
    var el = document.getElementById("sl-boot-loading");
    if (el) el.remove();
  }

  function hasValidStoredPassOffline() {
    try {
      var pass = localStorage.getItem("sl_pass");
      if (!pass) return false;
      var parts = pass.split(".");
      if (parts.length !== 3) return false;
      var b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      var pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
      var payload = JSON.parse(atob(b64 + pad));
      return Boolean(payload && payload.exp && payload.exp * 1000 > Date.now() && payload.role !== "student");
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

  var previewInitialized = false;
  function ensurePreviewInit() {
    if (previewInitialized) return;
    previewInitialized = true;
    if (window.StarlightEducatorPreview?.init) {
      window.StarlightEducatorPreview.init();
    }
  }

  async function bootIfUnlocked() {
    var unlocked = window.StarlightLicense && window.StarlightLicense.isUnlocked();
    var info = window.StarlightLicense && window.StarlightLicense.getStatus ? window.StarlightLicense.getStatus() : {};
    var banner = document.getElementById("preview-banner");

    if (!unlocked || info.role === "student") {
      ensurePreviewInit();
      document.body.classList.add("is-locked");
      banner?.classList.remove("hidden");
      document.querySelectorAll(".unlocked-only").forEach(function (el) { el.disabled = true; });
      applyClassesLockUI();
      setTabbarVisible(true);
      if (currentTab === "start") switchTab("roster");
      if (window.StarlightEducatorPreview?.onLockStateChange) {
        window.StarlightEducatorPreview.onLockStateChange(false);
      }
      renderLibraryIfOpen();
      return;
    }

    // Cover the page until the unlocked app is drawn, so the sample class never flashes.
    if (!unlockedBooted) showBootLoading();
    ensurePreviewInit();
    var wasLocked = document.body.classList.contains("is-locked");
    document.body.classList.remove("is-locked");
    banner?.classList.add("hidden");
    document.querySelectorAll(".unlocked-only").forEach(function (el) { el.disabled = false; });
    applyClassesLockUI();
    if (window.StarlightEducatorPreview?.onLockStateChange) {
      window.StarlightEducatorPreview.onLockStateChange(true);
    }

    if (unlockedBooted) {
      // Unlocked again after a move: put the teacher's own page back in place of the sample class.
      if (wasLocked) {
        window.StarlightEducatorUnlocked?.renderAll?.();
        renderLibraryIfOpen();
      }
      return;
    }
    unlockedBooted = true;

    try {
      document.getElementById("status-msg").textContent = "Decrypting Starlight EDU…";
      await window.StarlightLicense.loadEncryptedBundle("./educator-unlocked.enc.json");
      if (window.StarlightEducatorUnlocked && typeof window.StarlightEducatorUnlocked.init === "function") {
        window.StarlightEducatorUnlocked.init();
        renderLibraryIfOpen();
      } else {
        throw new Error("StarlightEducatorUnlocked entry point missing");
      }
    } catch (err) {
      unlockedBooted = false;
      console.error("Failed to boot unlocked Starlight EDU:", err);
      document.getElementById("status-msg").textContent = "Error loading unlocked features: " + err.message;
    } finally {
      hideBootLoading();
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    setupTabs();
    setupMenus();
    var unlockApi = setupUnlockModal();
    setupInfoModal(unlockApi.openModal);
    setupInstall();

    if (!window.StarlightLicense) {
      ensurePreviewInit();
      return;
    }

    var decided = false;
    var waitTimer = null;
    var finishDecision = function () {
      if (decided) return;
      decided = true;
      if (waitTimer) { clearTimeout(waitTimer); waitTimer = null; }
      hideBootLoading();
      bootIfUnlocked();
    };

    window.StarlightLicense.onStatusChange(function () {
      finishDecision();
      bootIfUnlocked();
      if (document.getElementById("info-modal")?.classList.contains("open")) {
        renderInfoModal(unlockApi.openModal);
      }
    });

    if (window.StarlightLicense.isUnlocked()) {
      finishDecision();
    } else if (hasValidStoredPassOffline() || hasSavedCode()) {
      showBootLoading();
      window.StarlightLicense.preloadEncryptedBundle("./educator-unlocked.enc.json");
      waitTimer = setTimeout(function () {
        finishDecision();
      }, 4000);
    } else {
      finishDecision();
    }
  });
})();
