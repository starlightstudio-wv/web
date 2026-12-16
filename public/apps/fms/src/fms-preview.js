/**
 * Starlight FMS — Preview Tier Engine (src/fms-preview.js)
 */
(function () {
  "use strict";

  const AUTOSAVE_KEY = "sl_fms_autosave_v1";
  const LAST_SAVED_KEY = "sl_fms_last_saved_v1";
  let state = createEmptyState();
  let isDirty = false;
  let hasLoadedProject = false;
  let selectedBedId = null;
  let activeFieldId = "all";
  let activeView = "plan";
  let planViewMode = "crop";
  let planFieldFilter = "all";
  let openSeedModalFn = null;
  const unlockedHooks = {
    onRender: [],
    onPlantingModalChange: null,
    onDrawerRender: []
  };

  function createEmptyState() {
    return {
      schema: "starlight-fms/v1",
      farmName: "My Homestead",
      seasonYear: 2027,
      farmZip: "",
      farmLat: "",
      farmLon: "",
      frostEstimated: false,
      locationEstimated: false,
      lastFrostDate: "2027-04-20",
      firstFrostDate: "2027-10-15",
      fields: [],
      beds: [],
      seeds: [],
      amendments: [],
      pesticides: [],
      supplies: [],
      plantings: [],
      logs: [],
      harvests: [],
      packs: [],
      expirations: [],
      products: [],
      orders: []
    };
  }

  function uid(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  }

  function addDays(isoDate, days) {
    if (!isoDate) return "";
    const d = new Date(isoDate + "T12:00:00");
    if (Number.isNaN(d.getTime())) return "";
    d.setDate(d.getDate() + Number(days || 0));
    return d.toISOString().slice(0, 10);
  }

  function dayOfYearPct(isoDate, year) {
    if (!isoDate) return 0;
    const d = new Date(isoDate + "T12:00:00");
    const start = new Date(`${year}-01-01T12:00:00`);
    const end = new Date(`${year}-12-31T12:00:00`);
    return Math.max(0, Math.min(100, ((d - start) / (end - start)) * 100));
  }

  function setStatus(msg) {
    const el = document.getElementById("status-msg");
    if (el) el.textContent = msg;
  }

  function escapeHtml(str) {
    return String(str ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function setProjectLoaded(loaded) {
    hasLoadedProject = Boolean(loaded);
    document.body.classList.toggle("no-project", !hasLoadedProject);
    document.querySelectorAll(".requires-project").forEach((el) => {
      el.disabled = !hasLoadedProject;
    });
  }

  let lastFileSavedAt = 0;
  let unsavedSinceAt = 0;
  let lastSaveReminderAt = 0;

  function requestPersistentStorageSafe() {
    try { window.StarlightLicense?.requestPersistentStorage?.(); } catch (_) {}
  }

  function checkSaveReminder() {
    if (!isDirty || !hasMeaningfulData(state)) return;
    const now = Date.now();
    if (lastSaveReminderAt && (now - lastSaveReminderAt) < 30 * 60 * 1000) return;
    const unsavedTooLong = unsavedSinceAt && (now - unsavedSinceAt) >= 30 * 60 * 1000;
    const fileTooOld = lastFileSavedAt && (now - lastFileSavedAt) >= 7 * 86400000;
    if (unsavedTooLong || fileTooOld) {
      lastSaveReminderAt = now;
      setStatus("Reminder: save a .slfms backup file to keep your farm changes safe.");
    }
  }

  function saveLastSavedSnapshot(filename) {
    lastFileSavedAt = Date.now();
    unsavedSinceAt = 0;
    lastSaveReminderAt = 0;
    requestPersistentStorageSafe();
    try {
      localStorage.setItem(LAST_SAVED_KEY, JSON.stringify({
        filename: filename || "farm-project.slfms",
        savedAt: lastFileSavedAt,
        state
      }));
    } catch (_) {}
  }

  function saveAutosave(markDirty = true) {
    if (markDirty) {
      if (!isDirty) unsavedSinceAt = Date.now();
      isDirty = true;
    }
    try {
      localStorage.setItem(AUTOSAVE_KEY, JSON.stringify({ savedAt: Date.now(), isDirty, state }));
      const el = document.getElementById("autosave-status");
      if (el) el.textContent = `Autosaved ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
    } catch (_) {}
    try { checkSaveReminder(); } catch (_) {} // a reminder problem must never stop the screen from redrawing
  }

  function hasMeaningfulData(s) {
    if (!s) return false;
    return ((s.fields?.length || 0) + (s.beds?.length || 0) + (s.seeds?.length || 0) + (s.plantings?.length || 0) + (s.logs?.length || 0)) > 0
      || (s.farmName && s.farmName !== "My Homestead");
  }

  function checkStartupState() {
    setProjectLoaded(false);
    const welcomeModal = document.getElementById("welcome-modal");
    const recoveryModal = document.getElementById("autosave-recovery-modal");
    let autosave = null;
    let lastSaved = null;
    try { autosave = JSON.parse(localStorage.getItem(AUTOSAVE_KEY) || "null"); } catch (_) {}
    try { lastSaved = JSON.parse(localStorage.getItem(LAST_SAVED_KEY) || "null"); } catch (_) {}

    const hasAuto = hasMeaningfulData(autosave?.state);
    const hasSaved = hasMeaningfulData(lastSaved?.state);
    if (!hasAuto && !hasSaved) {
      welcomeModal?.classList.add("open");
      return;
    }

    const titleEl = document.getElementById("autosave-modal-title");
    const subEl = document.getElementById("autosave-modal-sub");
    const metaEl = document.getElementById("autosave-recovery-meta");
    const btnUnsaved = document.getElementById("btn-autosave-resume");
    const btnSaved = document.getElementById("btn-autosave-resume-saved");

    const autoDirty = Boolean(autosave?.isDirty) && hasAuto;
    if (titleEl) titleEl.textContent = autoDirty ? "Resume Unsaved Work?" : "Welcome Back";
    if (subEl) {
      subEl.textContent = autoDirty
        ? "You have unsaved changes from your last session. Resume where you left off, open a saved project, or start a new farm."
        : "Resume your most recent project, open another file, or start a new farm.";
    }

    const refState = (hasAuto ? autosave.state : lastSaved.state);
    const metaLines = [
      `<strong>${escapeHtml(refState.farmName || "Farm")}</strong> (${escapeHtml(refState.seasonYear || "")}) · ${refState.beds?.length || 0} beds, ${refState.seeds?.length || 0} seed lots, ${refState.plantings?.length || 0} plantings`
    ];
    if (lastSaved?.filename) {
      const dt = lastSaved.savedAt ? new Date(lastSaved.savedAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
      metaLines.push(`Last saved file: <code>${escapeHtml(lastSaved.filename)}</code>${dt ? ` (${dt})` : ""}`);
    }
    if (metaEl) metaEl.innerHTML = metaLines.join("<br>");

    if (btnUnsaved) {
      btnUnsaved.classList.toggle("hidden", !autoDirty);
      btnUnsaved.onclick = () => {
        state = Object.assign(createEmptyState(), autosave.state);
        activeFieldId = "all";
        isDirty = true;
        unsavedSinceAt = autosave.savedAt || Date.now();
        lastFileSavedAt = lastSaved?.savedAt || 0;
        requestPersistentStorageSafe();
        setProjectLoaded(true);
        syncSeasonInputs();
        renderAll();
        recoveryModal?.classList.remove("open");
        setStatus("Resumed unsaved farm session");
        checkSaveReminder();
      };
    }

    if (btnSaved) {
      const canResumeSaved = hasSaved || (!autoDirty && hasAuto);
      btnSaved.classList.toggle("hidden", !canResumeSaved);
      if (canResumeSaved) {
        btnSaved.classList.toggle("primary", !autoDirty);
        btnSaved.textContent = lastSaved?.filename
          ? `Resume Saved: ${lastSaved.filename}`
          : "Resume Last Session";
        btnSaved.onclick = () => {
          const targetState = hasSaved ? lastSaved.state : autosave.state;
          state = Object.assign(createEmptyState(), targetState);
          activeFieldId = "all";
          isDirty = false;
          unsavedSinceAt = 0;
          lastFileSavedAt = lastSaved?.savedAt || Date.now();
          requestPersistentStorageSafe();
          setProjectLoaded(true);
          syncSeasonInputs();
          saveAutosave(false);
          renderAll();
          recoveryModal?.classList.remove("open");
          setStatus(lastSaved?.filename ? `Resumed ${lastSaved.filename}` : "Resumed last farm session");
        };
      }
    }

    recoveryModal?.classList.add("open");
  }

  const ZIP_PREFIX_CLIMATE = [
    [6, 9, "01-15", "12-20", 18.22, -66.59],
    [10, 27, "04-25", "10-15", 42.36, -71.06],
    [28, 29, "04-20", "10-20", 41.82, -71.41],
    [30, 38, "05-10", "10-01", 43.21, -71.54],
    [39, 49, "05-15", "09-28", 44.31, -69.78],
    [50, 59, "05-18", "09-25", 44.26, -72.58],
    [60, 69, "04-22", "10-18", 41.76, -72.68],
    [70, 89, "04-15", "10-25", 40.22, -74.76],
    [100, 119, "04-12", "10-28", 40.71, -74.01],
    [120, 149, "05-05", "10-08", 42.65, -73.76],
    [150, 179, "04-28", "10-12", 40.44, -79.99],
    [180, 196, "04-18", "10-20", 39.95, -75.17],
    [197, 199, "04-12", "10-25", 39.16, -75.52],
    [200, 219, "04-12", "10-26", 38.91, -77.04],
    [220, 246, "04-15", "10-22", 37.54, -77.44],
    [247, 268, "04-25", "10-14", 39.63, -79.95],
    [270, 289, "04-05", "11-01", 35.78, -78.64],
    [290, 299, "03-22", "11-12", 34.00, -81.03],
    [300, 319, "03-25", "11-10", 33.75, -84.39],
    [320, 329, "02-25", "12-01", 30.33, -81.66],
    [330, 349, "01-25", "12-18", 27.95, -82.46],
    [350, 369, "03-25", "11-08", 33.52, -86.81],
    [370, 385, "04-08", "10-28", 36.16, -86.78],
    [386, 397, "03-22", "11-10", 32.30, -90.18],
    [400, 427, "04-15", "10-20", 38.25, -85.76],
    [430, 459, "04-25", "10-15", 39.96, -83.00],
    [460, 479, "04-22", "10-16", 39.77, -86.16],
    [480, 499, "05-05", "10-10", 42.73, -84.56],
    [500, 528, "04-25", "10-12", 41.59, -93.62],
    [530, 549, "05-08", "10-05", 43.07, -89.40],
    [550, 567, "05-12", "10-01", 44.98, -93.27],
    [570, 577, "05-10", "10-02", 44.37, -100.35],
    [580, 588, "05-18", "09-22", 46.81, -100.78],
    [590, 599, "05-20", "09-20", 46.60, -112.03],
    [600, 629, "04-22", "10-16", 40.12, -88.24],
    [630, 658, "04-12", "10-24", 38.63, -90.20],
    [660, 679, "04-15", "10-20", 39.05, -95.68],
    [680, 693, "04-25", "10-12", 41.26, -95.93],
    [700, 714, "03-05", "11-22", 30.45, -91.19],
    [716, 729, "03-28", "11-05", 34.75, -92.29],
    [730, 749, "04-02", "11-02", 35.47, -97.52],
    [750, 779, "03-15", "11-18", 32.78, -96.80],
    [780, 799, "03-05", "11-24", 29.42, -98.49],
    [800, 816, "05-12", "09-28", 39.74, -104.99],
    [820, 831, "05-22", "09-18", 41.14, -104.82],
    [832, 838, "05-15", "09-25", 43.62, -116.20],
    [840, 847, "05-05", "10-08", 40.76, -111.89],
    [850, 865, "02-20", "12-01", 33.45, -112.07],
    [870, 884, "04-20", "10-20", 35.08, -106.65],
    [889, 898, "03-25", "11-10", 36.17, -115.14],
    [900, 935, "02-05", "12-10", 34.05, -118.24],
    [936, 961, "03-01", "11-25", 38.58, -121.49],
    [967, 968, "01-01", "12-31", 21.31, -157.86],
    [970, 979, "04-10", "10-28", 45.52, -122.68],
    [980, 994, "04-05", "11-02", 47.61, -122.33],
    [995, 999, "05-25", "09-10", 61.22, -149.90]
  ];

  let zctaCentroidsCache = null;

  async function loadZctaCentroids() {
    if (zctaCentroidsCache) return zctaCentroidsCache;
    try {
      const res = await fetch("./zcta-centroids.json");
      if (res.ok) {
        zctaCentroidsCache = await res.json();
        return zctaCentroidsCache;
      }
    } catch (_) {}
    return null;
  }

  async function estimateClimateFromZip(zipRaw, year) {
    const clean = String(zipRaw || "").replace(/\D/g, "").slice(0, 5);
    if (clean.length < 3) return null;
    const prefix = Number(clean.slice(0, 3));
    const yr = Number(year) || 2027;
    const hit = ZIP_PREFIX_CLIMATE.find(([lo, hi]) => prefix >= lo && prefix <= hi);
    if (!hit) return null;
    let lat = hit[4];
    let lon = hit[5];
    if (clean.length === 5) {
      const zctas = await loadZctaCentroids();
      const coords = zctas && zctas[clean];
      if (Array.isArray(coords) && coords.length === 2) {
        lat = Number(coords[0]);
        lon = Number(coords[1]);
      }
    }
    return {
      zip: clean,
      lastFrostDate: `${yr}-${hit[2]}`,
      firstFrostDate: `${yr}-${hit[3]}`,
      lat,
      lon
    };
  }

  function formatShortDate(iso) {
    if (!iso) return "—";
    const d = new Date(iso + "T12:00:00");
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString([], { month: "short", day: "numeric" });
  }

  function syncSeasonInputs() {
    const nameEl = document.getElementById("disp-farm-name");
    const yearEl = document.getElementById("disp-season-year");
    const locEl = document.getElementById("disp-farm-location");
    const frostEl = document.getElementById("disp-frost-dates");
    if (nameEl) nameEl.textContent = state.farmName || "My Homestead";
    if (yearEl) yearEl.textContent = `${state.seasonYear || 2027} Season`;
    if (locEl) {
      const hasCoords = state.farmLat !== "" && state.farmLon !== "" && state.farmLat !== undefined && state.farmLon !== undefined && Number.isFinite(Number(state.farmLat)) && Number.isFinite(Number(state.farmLon));
      const parts = [];
      if (state.farmZip) parts.push(`ZIP ${state.farmZip}`);
      if (hasCoords) {
        parts.push(`Lat ${Number(state.farmLat).toFixed(4)}, Lon ${Number(state.farmLon).toFixed(4)}${state.locationEstimated ? " (Est.)" : ""}`);
      }
      locEl.textContent = parts.length ? parts.join(" · ") : "Location not set";
    }
    if (frostEl) {
      const estTag = state.frostEstimated ? " (Est.)" : "";
      frostEl.textContent = `Frost: ${formatShortDate(state.lastFrostDate)} – ${formatShortDate(state.firstFrostDate)}${estTag}`;
    }
  }

  function computePlantingDates(p) {
    const seed = state.seeds.find((s) => s.id === p.seedId);
    const dtm = seed ? Number(seed.dtm || 60) : 60;
    const plantOut = addDays(state.lastFrostDate, p.frostOffsetDays);
    const indoorStart = p.method === "transplant" && p.indoorWeeks > 0 ? addDays(plantOut, -Number(p.indoorWeeks) * 7) : "";
    const harvestStart = addDays(plantOut, dtm);
    const harvestEnd = addDays(harvestStart, 21);
    return { plantOut, indoorStart, harvestStart, harvestEnd, seed };
  }

  function renderSeasonStats() {
    const totalSqFt = state.beds.reduce((sum, b) => sum + Number(b.areaSqFt || (b.lengthFt * b.widthFt) || 0), 0);
    const el = document.getElementById("season-stats");
    if (el) el.textContent = `${state.beds.length} beds · ${Math.round(totalSqFt).toLocaleString()} sq ft · ${state.plantings.length} plantings`;
  }

  function getVisibleBeds() {
    if (activeFieldId === "all") return state.beds;
    return state.beds.filter((b) => b.fieldId === activeFieldId);
  }

  function openBedDrawer(bedId) {
    const bed = state.beds.find((b) => b.id === bedId);
    if (!bed) return;
    selectedBedId = bedId;
    renderBeds();

    const drawer = document.getElementById("bed-drawer");
    const title = document.getElementById("drawer-bed-title");
    const sub = document.getElementById("drawer-bed-sub");
    const body = document.getElementById("drawer-body");
    if (!drawer || !body) return;

    const area = Math.round(bed.areaSqFt || bed.lengthFt * bed.widthFt || 0);
    const field = state.fields.find((f) => f.id === bed.fieldId);
    const isGrowView = activeView === "grow";
    const attn = evaluateBedAttention(bed);
    const isManual = bed.attentionOverride && bed.attentionOverride !== "auto";
    const attnCls = attn.level === "red" ? "alert" : (attn.level === "yellow" ? "warn" : "good");
    const attnBadgeCls = attn.level === "red" ? "badge-red" : (attn.level === "yellow" ? "badge-amber" : "badge-green");

    title.textContent = bed.name;
    sub.textContent = `${field ? field.name + " · " : ""}${bed.zone || "Plot"} · ${area} sq ft · ${bed.rows || 1} rows`;

    const bedPlantings = state.plantings.filter((p) => p.bedId === bed.id);
    const plantingsHtml = bedPlantings.length
      ? bedPlantings.map((p) => {
          const { plantOut, harvestStart, seed } = computePlantingDates(p);
          return `<div style="padding:6px 8px;border:1px solid var(--border-light);border-radius:6px;margin-bottom:6px;font-size:12.5px;">
            <strong>${escapeHtml(seed ? `${seed.crop} — ${seed.variety}` : "Crop")}</strong>
            <div style="font-size:11px;color:var(--text-muted);">Out: ${plantOut} · Harvest: ${harvestStart}</div>
          </div>`;
        }).join("")
      : `<div style="font-size:12.5px;color:var(--text-muted);margin-bottom:6px;">No crops assigned yet.</div>`;

    const isGeoBed = bed.source === "geojson" || (Array.isArray(bed.geometry) && bed.geometry.length >= 3);
    const disAttr = isGrowView ? "disabled" : "";
    const dimsHtml = isGeoBed
      ? `<div class="form-grid-2">
          <div class="form-row" style="margin-bottom:0;">
            <label>GIS Polygon Area</label>
            <input type="text" class="form-control" value="${area.toLocaleString()} sq ft" disabled title="Computed from GeoJSON polygon vertices" />
          </div>
          <div class="form-row" style="margin-bottom:0;">
            <label for="dr-rows">Rows</label>
            <input id="dr-rows" type="number" min="1" step="1" class="form-control" value="${Number(bed.rows || 1)}" ${disAttr} />
          </div>
        </div>`
      : `<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;">
          <div class="form-row" style="margin-bottom:0;">
            <label for="dr-length">Length (ft)</label>
            <input id="dr-length" type="number" min="1" step="0.5" class="form-control" value="${Number(bed.lengthFt || 25)}" ${disAttr} />
          </div>
          <div class="form-row" style="margin-bottom:0;">
            <label for="dr-width">Width (ft)</label>
            <input id="dr-width" type="number" min="1" step="0.5" class="form-control" value="${Number(bed.widthFt || 4)}" ${disAttr} />
          </div>
          <div class="form-row" style="margin-bottom:0;">
            <label for="dr-rows">Rows</label>
            <input id="dr-rows" type="number" min="1" step="1" class="form-control" value="${Number(bed.rows || 1)}" ${disAttr} />
          </div>
        </div>`;

    body.innerHTML = `
      <div class="drawer-attn-banner ${attnCls}">
        <div class="drawer-attn-head">
          <span class="badge ${attnBadgeCls}">${escapeHtml(attn.label)}</span>
          <span style="font-size:11px;color:var(--text-muted);">${isManual ? "Manual override" : "Auto status"}</span>
        </div>
        <div class="drawer-attn-reason">${escapeHtml(attn.reason)}</div>
      </div>

      <div class="drawer-section">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <div class="drawer-section-title" style="margin:0;">Bed Specs</div>
          ${isGrowView ? `<span style="font-size:11px;color:var(--text-muted);">Locked in Grow &amp; Harvest</span>` : (isGeoBed ? `<span style="font-size:11px;color:var(--text-muted);">Area from GIS polygon</span>` : "")}
        </div>
        <div class="form-grid-2">
          <div class="form-row">
            <label for="dr-name">Bed Name</label>
            <input id="dr-name" type="text" class="form-control" value="${escapeHtml(bed.name || "")}" ${disAttr} />
          </div>
          <div class="form-row">
            <label for="dr-zone">Plot / Block</label>
            <input id="dr-zone" type="text" class="form-control" value="${escapeHtml(bed.zone || "")}" ${disAttr} />
          </div>
        </div>
        ${dimsHtml}
      </div>

      <div class="drawer-section">
        <div class="drawer-section-title">Irrigation &amp; Soil Health</div>
        <div class="form-grid-2">
          <div class="form-row">
            <label for="dr-irrigation">Irrigation</label>
            <select id="dr-irrigation" class="form-control">
              <option value="Drip" ${bed.irrigation === "Drip" ? "selected" : ""}>Drip</option>
              <option value="Overhead" ${bed.irrigation === "Overhead" ? "selected" : ""}>Overhead</option>
              <option value="Hand" ${bed.irrigation === "Hand" ? "selected" : ""}>Hand</option>
              <option value="None" ${bed.irrigation === "None" ? "selected" : ""}>None / Dryland</option>
            </select>
          </div>
          <div class="form-row">
            <label for="dr-watered">Last Watered</label>
            <input id="dr-watered" type="date" class="form-control" value="${escapeHtml(bed.lastWatered || "")}" />
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-row">
            <label for="dr-ph">Soil pH</label>
            <input id="dr-ph" type="number" step="0.1" min="3" max="10" class="form-control" placeholder="6.5" value="${escapeHtml(bed.soilPH ?? "")}" />
          </div>
          <div class="form-row">
            <label for="dr-om">Organic Matter (%)</label>
            <input id="dr-om" type="number" step="0.1" min="0" max="100" class="form-control" placeholder="4.2" value="${escapeHtml(bed.soilOM ?? "")}" />
          </div>
        </div>
        <div class="form-row" style="margin-bottom:0;">
          <label for="dr-soil-notes">Soil / Bed Notes</label>
          <input id="dr-soil-notes" type="text" class="form-control" placeholder="e.g., Loam, compost added fall" value="${escapeHtml(bed.soilNotes || "")}" />
        </div>
      </div>

      <div class="drawer-section">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <div class="drawer-section-title" style="margin:0;">Plantings (${bedPlantings.length})</div>
          <button id="btn-drawer-assign-crop" class="btn-sm primary">+ Assign Crop</button>
        </div>
        ${plantingsHtml}
      </div>

      <div id="drawer-unlocked-slot"></div>

      <div id="drawer-del-wrap" class="drawer-section">
        <button id="btn-drawer-del-bed" class="btn-sm danger" style="width:100%;">Delete Bed</button>
      </div>
    `;

    if (!isGrowView) {
      ["dr-name", "dr-zone", "dr-length", "dr-width", "dr-rows"].forEach((id) => {
        document.getElementById(id)?.addEventListener("change", () => {
          const nextName = document.getElementById("dr-name").value.trim();
          if (nextName) bed.name = nextName;
          bed.zone = document.getElementById("dr-zone").value.trim() || "Main Plot";
          if (!isGeoBed) {
            const nextLen = Math.max(1, Number(document.getElementById("dr-length").value) || 25);
            const nextWid = Math.max(1, Number(document.getElementById("dr-width").value) || 4);
            bed.lengthFt = nextLen;
            bed.widthFt = nextWid;
            bed.areaSqFt = Math.round(nextLen * nextWid);
          }
          bed.rows = Math.max(1, Math.round(Number(document.getElementById("dr-rows").value) || 1));
          saveAutosave();
          renderAll();
        });
      });
    }

    ["dr-irrigation", "dr-watered", "dr-ph", "dr-om", "dr-soil-notes"].forEach((id) => {
      document.getElementById(id)?.addEventListener("change", () => {
        bed.irrigation = document.getElementById("dr-irrigation").value;
        bed.lastWatered = document.getElementById("dr-watered").value;
        bed.soilPH = document.getElementById("dr-ph").value;
        bed.soilOM = document.getElementById("dr-om").value;
        bed.soilNotes = document.getElementById("dr-soil-notes").value.trim();
        saveAutosave();
        renderAll();
      });
    });

    document.getElementById("btn-drawer-assign-crop")?.addEventListener("click", () => {
      if (!state.seeds.length) return alert("Add a seed lot first in Stockroom → Seeds.");
      document.getElementById("plan-bed").innerHTML = state.beds.map((b) => `<option value="${b.id}" ${b.id === bed.id ? "selected" : ""}>${escapeHtml(b.name)} (${escapeHtml(b.zone)})</option>`).join("");
      document.getElementById("plan-seed").innerHTML = state.seeds.map((s) => `<option value="${s.id}">${escapeHtml(s.crop)} — ${escapeHtml(s.variety)} (${s.dtm}d)</option>`).join("");
      unlockedHooks.onPlantingModalChange?.();
      document.getElementById("planting-modal")?.classList.add("open");
    });

    unlockedHooks.onDrawerRender.forEach((fn) => {
      try { fn(bed, document.getElementById("drawer-unlocked-slot")); } catch (_) {}
    });

    const renderDrawerDelBtn = () => {
      const wrap = document.getElementById("drawer-del-wrap");
      if (!wrap) return;
      wrap.innerHTML = `<button id="btn-drawer-del-bed" class="btn-sm danger" style="width:100%;">Delete Bed</button>`;
      document.getElementById("btn-drawer-del-bed")?.addEventListener("click", () => {
        wrap.innerHTML = `
          <div class="confirm-delete-row">
            <button id="btn-drawer-confirm-del" class="btn-sm danger btn-confirm-delete">Confirm</button>
            <button id="btn-drawer-cancel-del" class="btn-sm">Cancel</button>
          </div>
        `;
        document.getElementById("btn-drawer-cancel-del")?.addEventListener("click", renderDrawerDelBtn);
        document.getElementById("btn-drawer-confirm-del")?.addEventListener("click", () => {
          state.beds = state.beds.filter((b) => b.id !== bed.id);
          state.plantings = state.plantings.filter((p) => p.bedId !== bed.id);
          state.logs = state.logs.filter((l) => l.bedId !== bed.id);
          closeBedDrawer();
          saveAutosave();
          renderAll();
        });
      });
    };
    renderDrawerDelBtn();
    const delWrap = document.getElementById("drawer-del-wrap");
    if (delWrap) delWrap.classList.toggle("hidden", isGrowView);

    drawer.classList.remove("hidden");
  }

  function getThresholds() {
    try {
      const saved = JSON.parse(localStorage.getItem("sfms_field_thresholds") || "null");
      if (saved && Number.isFinite(saved.yellowDays) && Number.isFinite(saved.redDays)) return saved;
    } catch (_) {}
    return { yellowDays: 3, redDays: 5 };
  }

  function evaluateAttentionForBeds(beds, override) {
    const ov = override || "auto";
    const totalSqFt = beds.reduce((s, b) => s + Number(b.areaSqFt || (b.lengthFt * b.widthFt) || 0), 0);
    if (ov !== "auto") {
      const labels = { green: "Good", yellow: "Watch", red: "Needs Attention" };
      return { level: ov, label: labels[ov] || "Good", reason: "Manual status", bedCount: beds.length, totalSqFt };
    }
    if (!beds.length) {
      return { level: "green", label: "Good", reason: "No beds assigned yet", bedCount: 0, totalSqFt: 0 };
    }
    const thresh = getThresholds();
    const nowMs = Date.now();
    const dayMs = 86400000;
    let maxDryDays = 0;
    let pestBed = null;
    let phIssueBed = null;
    let seedStockIssue = null;

    const plannedDemandBySeed = {};
    state.plantings.forEach((p) => {
      if (p.verified) return;
      const qty = p.packetsNeeded !== undefined ? Number(p.packetsNeeded) : 1;
      if (qty > 0) plannedDemandBySeed[p.seedId] = (plannedDemandBySeed[p.seedId] || 0) + qty;
    });

    beds.forEach((b) => {
      const bedLogs = state.logs.filter((l) => l.bedId === b.id);
      const recentPest = bedLogs.find((l) => l.type === "pest_disease" && l.date && (nowMs - new Date(l.date + "T12:00:00").getTime()) <= 7 * dayMs);
      if (recentPest && !pestBed) pestBed = b.name;
      if (b.lastWatered) {
        const dry = Math.floor((nowMs - new Date(b.lastWatered + "T12:00:00").getTime()) / dayMs);
        if (dry > maxDryDays) maxDryDays = dry;
      }
      const ph = Number(b.soilPH);
      if (ph && (ph < 6.0 || ph > 7.2) && !phIssueBed) phIssueBed = b.name;
      if (!seedStockIssue) {
        const badPlan = state.plantings.find((p) => {
          if (p.bedId !== b.id || p.verified) return false;
          const qty = p.packetsNeeded !== undefined ? Number(p.packetsNeeded) : 1;
          if (qty <= 0) return false;
          const seed = state.seeds.find((s) => s.id === p.seedId);
          const onHand = Number(seed?.packets || 0);
          return (plannedDemandBySeed[p.seedId] || 0) > onHand;
        });
        if (badPlan) {
          const seed = state.seeds.find((s) => s.id === badPlan.seedId);
          seedStockIssue = seed ? `${seed.crop} (${seed.variety})` : "seed lot";
        }
      }
    });

    if (pestBed) {
      return { level: "red", label: "Needs Attention", reason: `Active IPM/pest log${beds.length > 1 ? " on " + pestBed : ""}`, bedCount: beds.length, totalSqFt };
    }
    if (seedStockIssue) {
      return { level: "red", label: "Needs Attention", reason: `Insufficient seed stock for ${seedStockIssue}`, bedCount: beds.length, totalSqFt };
    }
    if (maxDryDays >= thresh.redDays) {
      return { level: "red", label: "Needs Attention", reason: `${maxDryDays}d since last watering`, bedCount: beds.length, totalSqFt };
    }
    if (maxDryDays >= thresh.yellowDays) {
      return { level: "yellow", label: "Watch", reason: `${maxDryDays}d since last watering`, bedCount: beds.length, totalSqFt };
    }
    if (phIssueBed) {
      return { level: "yellow", label: "Watch", reason: `Soil pH check${beds.length > 1 ? " on " + phIssueBed : ""}`, bedCount: beds.length, totalSqFt };
    }
    return { level: "green", label: "Good", reason: "Watering & IPM on track", bedCount: beds.length, totalSqFt };
  }

  function evaluateBedAttention(bed) {
    return evaluateAttentionForBeds([bed], bed.attentionOverride);
  }

  function evaluateFieldAttention(field) {
    return evaluateAttentionForBeds(state.beds.filter((b) => b.fieldId === field.id), field.attentionOverride);
  }

  function closeBedDrawer() {
    selectedBedId = null;
    document.getElementById("bed-drawer")?.classList.add("hidden");
    renderBeds();
  }

  function renderFieldNavAndHeader() {
    const activeField = state.fields.find((f) => f.id === activeFieldId);
    if (activeFieldId !== "all" && !activeField) {
      activeFieldId = "all";
    }
    const isFieldsView = activeFieldId === "all";

    const titleEl = document.getElementById("plots-panel-title");
    const subEl = document.getElementById("plots-panel-sub");
    const backBtn = document.getElementById("btn-back-to-fields");
    const addFieldBtn = document.getElementById("btn-add-field-zone");
    const addBedBtn = document.getElementById("btn-add-bed");
    const jumpLabel = document.getElementById("field-bed-jump-label");
    const jumpSel = document.getElementById("field-bed-jump");

    if (isFieldsView) {
      if (titleEl) titleEl.textContent = "Fields";
      if (subEl) subEl.textContent = "Click any field card to view its beds and plots, or create a new field.";
      backBtn?.classList.add("hidden");
      addFieldBtn?.classList.remove("hidden");
      addBedBtn?.classList.add("hidden");
      if (jumpLabel) jumpLabel.textContent = "Jump to Field:";
      if (jumpSel) {
        jumpSel.innerHTML = [
          `<option value="">Select a Field…</option>`,
          ...state.fields.map((f) => {
            const cnt = state.beds.filter((b) => b.fieldId === f.id).length;
            return `<option value="${f.id}">${escapeHtml(f.name)} (${cnt} beds)</option>`;
          })
        ].join("");
        jumpSel.disabled = state.fields.length === 0;
      }
    } else {
      if (titleEl) titleEl.textContent = `${activeField.name} — Beds & Plots`;
      if (subEl) subEl.textContent = "Click any bed card or spatial polygon to inspect soil health, irrigation, plantings, and field tasks.";
      backBtn?.classList.remove("hidden");
      addFieldBtn?.classList.add("hidden");
      addBedBtn?.classList.remove("hidden");
      if (jumpLabel) jumpLabel.textContent = "Jump to Bed:";
      if (jumpSel) {
        const fieldBeds = state.beds.filter((b) => b.fieldId === activeFieldId);
        jumpSel.innerHTML = [
          `<option value="">Select a Bed…</option>`,
          ...fieldBeds.map((b) => `<option value="${b.id}" ${b.id === selectedBedId ? "selected" : ""}>${escapeHtml(b.name)}</option>`)
        ].join("");
        jumpSel.disabled = fieldBeds.length === 0;
      }
    }
  }

  function renderBeds() {
    renderFieldNavAndHeader();
    const grid = document.getElementById("bed-grid");
    if (!grid) return;

    if (activeFieldId === "all") {
      if (!state.fields.length) {
        grid.innerHTML = `<div class="card empty-state" style="grid-column:1/-1;">No fields created yet. Click <strong>+ New Field</strong> or load <strong>Sample Data</strong> in <strong>⚙️ Farm &amp; Season</strong> to get started.</div>`;
        return;
      }
      grid.innerHTML = state.fields.map((f) => {
        const st = evaluateFieldAttention(f);
        const ov = f.attentionOverride || "auto";
        const badgeCls = st.level === "red" ? "badge-red" : (st.level === "yellow" ? "badge-amber" : "badge-green");
        const seg1 = st.level === "green" ? "on-green" : (st.level === "yellow" ? "on-yellow" : "on-red");
        const seg2 = st.level === "yellow" ? "on-yellow" : (st.level === "red" ? "on-red" : "");
        const seg3 = st.level === "red" ? "on-red" : "";
        return `
          <div class="field-health-card" data-fid="${f.id}" title="Click to open ${escapeHtml(f.name)}">
            <div class="field-health-head">
              <span class="field-health-name">${escapeHtml(f.name)} →</span>
              <span class="badge ${badgeCls}">${st.label}</span>
            </div>
            <div class="field-gauge-wrap">
              <div class="field-gauge-bar" title="${escapeHtml(st.reason)}">
                <span class="field-gauge-seg ${seg1}"></span>
                <span class="field-gauge-seg ${seg2}"></span>
                <span class="field-gauge-seg ${seg3}"></span>
              </div>
              <span style="font-size:11.5px;color:var(--text-muted);white-space:nowrap;">${st.bedCount} beds · ${Math.round(st.totalSqFt)} ft²</span>
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
              <span style="font-size:11.5px;color:var(--text-muted);">${escapeHtml(st.reason)}</span>
              <div class="field-attn-toggle" data-fid="${f.id}">
                <button class="field-attn-btn ${ov === "auto" ? "active" : ""}" data-val="auto" title="Auto from metrics">Auto</button>
                <button class="field-attn-btn ${ov === "green" ? "active" : ""}" data-val="green" title="Set Green">🟢</button>
                <button class="field-attn-btn ${ov === "yellow" ? "active" : ""}" data-val="yellow" title="Set Yellow">🟡</button>
                <button class="field-attn-btn ${ov === "red" ? "active" : ""}" data-val="red" title="Set Red">🔴</button>
              </div>
            </div>
            <div class="field-del-wrap" data-fid="${f.id}">
              <button class="btn-sm danger btn-del-field" data-fid="${f.id}" style="width:100%;margin-top:2px;">Delete Field</button>
            </div>
          </div>
        `;
      }).join("");

      grid.querySelectorAll(".field-health-card").forEach((card) => {
        card.addEventListener("click", (e) => {
          if (e.target.closest(".field-attn-toggle") || e.target.closest(".field-del-wrap")) return;
          activeFieldId = card.dataset.fid;
          closeBedDrawer();
          renderAll();
        });
      });

      grid.querySelectorAll(".field-attn-toggle .field-attn-btn").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const fid = btn.closest(".field-attn-toggle")?.dataset.fid;
          const fld = state.fields.find((f) => f.id === fid);
          if (!fld) return;
          fld.attentionOverride = btn.dataset.val;
          saveAutosave();
          renderAll();
        });
      });

      const wireFieldDelWrap = (wrap) => {
        const fid = wrap.dataset.fid;
        const bedCount = state.beds.filter((b) => b.fieldId === fid).length;
        wrap.querySelector(".btn-del-field")?.addEventListener("click", (e) => {
          e.stopPropagation();
          wrap.innerHTML = `
            <div class="confirm-delete-warn">Deleting this field will also delete all ${bedCount} bed(s) assigned to it.</div>
            <div class="confirm-delete-row">
              <button class="btn-sm danger btn-confirm-delete btn-confirm-del-field">Confirm</button>
              <button class="btn-sm btn-cancel-del-field">Cancel</button>
            </div>
          `;
          wrap.querySelector(".btn-cancel-del-field")?.addEventListener("click", (ev) => {
            ev.stopPropagation();
            wrap.innerHTML = `<button class="btn-sm danger btn-del-field" data-fid="${fid}" style="width:100%;margin-top:2px;">Delete Field</button>`;
            wireFieldDelWrap(wrap);
          });
          wrap.querySelector(".btn-confirm-del-field")?.addEventListener("click", (ev) => {
            ev.stopPropagation();
            const removedBedIds = new Set(state.beds.filter((b) => b.fieldId === fid).map((b) => b.id));
            state.fields = state.fields.filter((f) => f.id !== fid);
            state.beds = state.beds.filter((b) => b.fieldId !== fid);
            state.plantings = state.plantings.filter((p) => !removedBedIds.has(p.bedId));
            state.logs = state.logs.filter((l) => !removedBedIds.has(l.bedId));
            if (activeFieldId === fid) activeFieldId = "all";
            saveAutosave();
            renderAll();
            setStatus("Deleted field and its assigned beds");
          });
        });
      };
      grid.querySelectorAll(".field-del-wrap").forEach(wireFieldDelWrap);
      return;
    }

    const beds = getVisibleBeds();
    if (!beds.length) {
      grid.innerHTML = `<div class="card empty-state" style="grid-column:1/-1;">No beds in this field yet. Click <strong>+ Add Bed / Plot</strong> to create one.</div>`;
      return;
    }

    grid.innerHTML = beds.map((bed) => {
      const area = Math.round(bed.areaSqFt || bed.lengthFt * bed.widthFt || 0);
      const cropLabels = state.plantings.filter((p) => p.bedId === bed.id).map((p) => {
        const seed = state.seeds.find((s) => s.id === p.seedId);
        return seed ? `${seed.crop} (${seed.variety})` : "Crop";
      });
      const sourceBadge = bed.source === "geojson"
        ? `<span class="badge badge-green">GIS GeoJSON</span>`
        : `<span class="badge badge-slate">${bed.lengthFt}×${bed.widthFt} ft</span>`;
      const selClass = bed.id === selectedBedId ? " selected" : "";

      const st = evaluateBedAttention(bed);
      const ov = bed.attentionOverride || "auto";
      const badgeCls = st.level === "red" ? "badge-red" : (st.level === "yellow" ? "badge-amber" : "badge-green");
      const seg1 = st.level === "green" ? "on-green" : (st.level === "yellow" ? "on-yellow" : "on-red");
      const seg2 = st.level === "yellow" ? "on-yellow" : (st.level === "red" ? "on-red" : "");
      const seg3 = st.level === "red" ? "on-red" : "";

      return `
        <div class="bed-card${selClass}" data-bed-id="${bed.id}">
          <div class="bed-card-head">
            <div class="bed-title">${escapeHtml(bed.name)}</div>
            <span class="bed-zone">${escapeHtml(bed.zone || "Main Plot")}</span>
          </div>
          <div class="bed-meta">${sourceBadge}<span>${area.toLocaleString()} sq ft</span><span>${bed.irrigation || "Drip"}</span></div>
          <div class="bed-visual">${bed.rows || 1} rows · ${bed.soilPH ? `pH ${bed.soilPH}` : `${area} sq ft`}</div>
          <div class="bed-crops-list"><strong>Planned:</strong> ${cropLabels.length ? cropLabels.map(escapeHtml).join(", ") : "<span style='color:var(--text-muted)'>Unassigned</span>"}</div>
          <div style="border-top:1px solid var(--border-light);padding-top:6px;display:flex;flex-direction:column;gap:6px;">
            <div class="field-gauge-wrap">
              <div class="field-gauge-bar" title="${escapeHtml(st.reason)}">
                <span class="field-gauge-seg ${seg1}"></span>
                <span class="field-gauge-seg ${seg2}"></span>
                <span class="field-gauge-seg ${seg3}"></span>
              </div>
              <span class="badge ${badgeCls}">${st.label}</span>
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
              <span style="font-size:11px;color:var(--text-muted);">${escapeHtml(st.reason)}</span>
              <div class="field-attn-toggle bed-attn-toggle" data-bid="${bed.id}">
                <button class="field-attn-btn ${ov === "auto" ? "active" : ""}" data-val="auto" title="Auto from metrics">Auto</button>
                <button class="field-attn-btn ${ov === "green" ? "active" : ""}" data-val="green" title="Set Green">🟢</button>
                <button class="field-attn-btn ${ov === "yellow" ? "active" : ""}" data-val="yellow" title="Set Yellow">🟡</button>
                <button class="field-attn-btn ${ov === "red" ? "active" : ""}" data-val="red" title="Set Red">🔴</button>
              </div>
            </div>
          </div>
        </div>
      `;
    }).join("");

    grid.querySelectorAll(".bed-card").forEach((card) => {
      card.addEventListener("click", (e) => {
        if (e.target.closest(".bed-attn-toggle")) return;
        openBedDrawer(card.dataset.bedId);
      });
    });

    grid.querySelectorAll(".bed-attn-toggle .field-attn-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const bid = btn.closest(".bed-attn-toggle")?.dataset.bid;
        const bed = state.beds.find((b) => b.id === bid);
        if (!bed) return;
        bed.attentionOverride = btn.dataset.val;
        saveAutosave();
        renderAll();
      });
    });
  }

  function renderSeeds() {
    const tbl = document.getElementById("seeds-table");
    if (!tbl) return;
    let stockroomOnly = Boolean(window.__StarlightFMSInStockOnly);
    const seedsToShow = stockroomOnly
      ? state.seeds.filter((s) => Number(s.packets || 0) > 0)
      : state.seeds;
    if (!seedsToShow.length) {
      tbl.innerHTML = `<tr><td class="empty-state">${state.seeds.length && stockroomOnly ? "No seeds currently in stock. Turn off <strong>In Stock Only</strong> to view out-of-stock items." : "No seed lots added yet. Click <strong>+ Add Seed Lot</strong> to build your catalog."}</td></tr>`;
      return;
    }

    tbl.innerHTML = `
      <thead><tr><th>Crop</th><th>Variety</th><th>Family</th><th>DTM</th><th>Packets</th><th>Status</th><th>Lot #</th></tr></thead>
      <tbody>
        ${seedsToShow.map((s) => {
          const pkts = Number(s.packets || 0);
          const outBadge = pkts <= 0 ? ` <span class="badge badge-amber">Out of Stock</span>` : "";
          return `
          <tr class="stockroom-row-clickable" data-id="${s.id}" tabindex="0" role="button" title="Click to edit seed lot">
            <td><strong>${escapeHtml(s.crop)}</strong></td>
            <td>${escapeHtml(s.variety)}</td>
            <td>${escapeHtml(s.family)}</td>
            <td>${s.dtm} d</td>
            <td>${pkts}${outBadge}</td>
            <td>${s.organic ? `<span class="badge badge-green">Organic</span>` : `<span class="badge badge-slate">Conventional</span>`}</td>
            <td><code>${escapeHtml(s.lotNumber || "—")}</code></td>
          </tr>
        `;
        }).join("")}
      </tbody>
    `;

    tbl.querySelectorAll("tbody tr[data-id]").forEach((row) => {
      row.addEventListener("click", () => openSeedModalFn?.(row.dataset.id));
      row.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openSeedModalFn?.(row.dataset.id);
        }
      });
    });
  }

  function renderPlan() {
    const gantt = document.getElementById("gantt-container");
    const tbl = document.getElementById("plan-table");
    const fieldSel = document.getElementById("plan-field-filter");
    const btnCrop = document.getElementById("plan-view-crop");
    const btnBed = document.getElementById("plan-view-bed");
    if (!gantt || !tbl) return;

    if (planFieldFilter !== "all" && !state.fields.some((f) => f.id === planFieldFilter)) {
      planFieldFilter = "all";
    }
    if (fieldSel) {
      fieldSel.innerHTML = [
        `<option value="all">All Fields</option>`,
        ...state.fields.map((f) => `<option value="${f.id}" ${f.id === planFieldFilter ? "selected" : ""}>${escapeHtml(f.name)}</option>`)
      ].join("");
    }
    btnCrop?.classList.toggle("active", planViewMode === "crop");
    btnBed?.classList.toggle("active", planViewMode === "bed");

    if (!state.plantings.length) {
      gantt.innerHTML = `<div class="empty-state">Schedule plantings to see your seasonal Gantt timeline.</div>`;
      tbl.innerHTML = `<tr><td class="empty-state">No plantings scheduled yet.</td></tr>`;
      return;
    }

    const visiblePlantings = planFieldFilter === "all"
      ? state.plantings
      : state.plantings.filter((p) => {
          const bed = state.beds.find((b) => b.id === p.bedId);
          return bed && bed.fieldId === planFieldFilter;
        });

    if (!visiblePlantings.length) {
      gantt.innerHTML = `<div class="empty-state">No plantings scheduled for this field.</div>`;
      tbl.innerHTML = `<tr><td class="empty-state">No plantings scheduled for this field.</td></tr>`;
      return;
    }

    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const year = Number(state.seasonYear || 2027);
    let rowsHtml = "";

    if (planViewMode === "bed") {
      const bedsWithPlantings = state.beds.filter((b) => visiblePlantings.some((p) => p.bedId === b.id));
      rowsHtml = bedsWithPlantings.map((bed) => {
        const field = state.fields.find((f) => f.id === bed.fieldId);
        const bedPlantings = visiblePlantings.filter((p) => p.bedId === bed.id);
        const trackH = Math.max(22, bedPlantings.length * 22);
        const barsHtml = bedPlantings.map((p, idx) => {
          const { plantOut, indoorStart, harvestEnd, seed } = computePlantingDates(p);
          const outPct = dayOfYearPct(plantOut, year);
          const endPct = Math.max(outPct + 4, dayOfYearPct(harvestEnd, year));
          const inPct = indoorStart ? dayOfYearPct(indoorStart, year) : outPct;
          const cropLabel = seed ? seed.crop : "Crop";
          const tip = `${seed ? seed.crop + " (" + seed.variety + ")" : "Crop"}: ${plantOut} → ${harvestEnd} (click to edit)`;
          const barTop = idx * 22 + 2;
          const inTop = idx * 22 + 5;
          return `
            ${indoorStart ? `<div class="gantt-bar-indoor" data-plan-id="${p.id}" style="top:${inTop}px;left:${inPct}%;width:${Math.max(2, outPct - inPct)}%;" title="Indoor Start: ${indoorStart} (click to edit)"></div>` : ""}
            <div class="gantt-bar" data-plan-id="${p.id}" style="top:${barTop}px;left:${outPct}%;width:${Math.max(4, endPct - outPct)}%;" title="${escapeHtml(tip)}">${escapeHtml(cropLabel)}${p.verified ? " ✓" : ""}</div>
          `;
        }).join("");
        return `
          <div class="gantt-row">
            <div><strong>${escapeHtml(bed.name)}</strong><div style="font-size:11px;color:var(--text-muted);">${escapeHtml(field ? field.name : (bed.zone || "Plot"))}</div></div>
            <div class="gantt-track" style="height:${trackH}px;">${barsHtml}</div>
          </div>
        `;
      }).join("");
    } else {
      const seedIds = [];
      visiblePlantings.forEach((p) => {
        if (!seedIds.includes(p.seedId)) seedIds.push(p.seedId);
      });
      rowsHtml = seedIds.map((sid) => {
        const seed = state.seeds.find((s) => s.id === sid);
        const seedPlantings = visiblePlantings.filter((p) => p.seedId === sid);
        const trackH = Math.max(22, seedPlantings.length * 22);
        const bedSummary = seedPlantings.length === 1
          ? (state.beds.find((b) => b.id === seedPlantings[0].bedId)?.name || "Bed")
          : `${seedPlantings.length} beds`;
        const barsHtml = seedPlantings.map((p, idx) => {
          const bed = state.beds.find((b) => b.id === p.bedId);
          const { plantOut, indoorStart, harvestEnd } = computePlantingDates(p);
          const outPct = dayOfYearPct(plantOut, year);
          const endPct = Math.max(outPct + 4, dayOfYearPct(harvestEnd, year));
          const inPct = indoorStart ? dayOfYearPct(indoorStart, year) : outPct;
          const barTop = idx * 22 + 2;
          const inTop = idx * 22 + 5;
          return `
            ${indoorStart ? `<div class="gantt-bar-indoor" data-plan-id="${p.id}" style="top:${inTop}px;left:${inPct}%;width:${Math.max(2, outPct - inPct)}%;" title="Indoor Start: ${indoorStart} (click to edit)"></div>` : ""}
            <div class="gantt-bar" data-plan-id="${p.id}" style="top:${barTop}px;left:${outPct}%;width:${Math.max(4, endPct - outPct)}%;" title="${escapeHtml((bed?.name || "Bed") + ": " + plantOut + " → " + harvestEnd + " (click to edit)")}">${escapeHtml(bed?.name || "Bed")}${p.verified ? " ✓" : ""}</div>
          `;
        }).join("");
        return `
          <div class="gantt-row">
            <div><strong>${escapeHtml(seed ? `${seed.crop} (${seed.variety})` : "Crop")}</strong><div style="font-size:11px;color:var(--text-muted);">${escapeHtml(bedSummary)}</div></div>
            <div class="gantt-track" style="height:${trackH}px;">${barsHtml}</div>
          </div>
        `;
      }).join("");
    }

    gantt.innerHTML = `
      <div class="gantt-row" style="border-bottom:1px solid var(--border);padding-bottom:4px;">
        <div style="font-size:11px;font-weight:700;color:var(--text-muted);">${year} TIMELINE</div>
        <div class="gantt-months">${months.map((m) => `<span>${m}</span>`).join("")}</div>
      </div>
      ${rowsHtml}
    `;

    tbl.innerHTML = `
      <thead><tr><th>Bed</th><th>Crop &amp; Variety</th><th>Method</th><th>Packets</th><th>Start Indoors</th><th>Plant Out</th><th>Est. Harvest</th><th>Status</th></tr></thead>
      <tbody>
        ${visiblePlantings.map((p) => {
          const bed = state.beds.find((b) => b.id === p.bedId);
          const { plantOut, indoorStart, harvestStart, seed } = computePlantingDates(p);
          const packets = p.packetsNeeded !== undefined ? Number(p.packetsNeeded) : 1;
          const statusBadge = p.verified
            ? `<span class="badge badge-green">✓ Planted</span>`
            : `<span class="badge badge-slate">Planned</span>`;
          return `
            <tr data-plan-id="${p.id}" title="Click to edit planting">
              <td><strong>${escapeHtml(bed?.name || "—")}</strong></td>
              <td>${escapeHtml(seed ? `${seed.crop} — ${seed.variety}` : "—")}</td>
              <td>${p.method === "transplant" ? "Transplant" : "Direct Sow"}</td>
              <td>${packets}</td>
              <td>${indoorStart || "—"}</td>
              <td>${plantOut}</td>
              <td>${harvestStart}</td>
              <td>${statusBadge}</td>
            </tr>
          `;
        }).join("")}
      </tbody>
    `;

    gantt.querySelectorAll(".gantt-bar[data-plan-id], .gantt-bar-indoor[data-plan-id]").forEach((bar) => {
      bar.addEventListener("click", () => window.openPlantingModal?.(bar.dataset.planId));
    });
    tbl.querySelectorAll("tbody tr[data-plan-id]").forEach((row) => {
      row.addEventListener("click", () => window.openPlantingModal?.(row.dataset.planId));
    });
  }

  function syncPreviewLimits() {
    const isLocked = document.body.classList.contains("is-locked");

    const btnAddField = document.getElementById("btn-add-field-zone");
    if (btnAddField) {
      const fieldAtLimit = isLocked && state.fields.length >= 1;
      btnAddField.disabled = fieldAtLimit;
      btnAddField.innerHTML = fieldAtLimit ? `+ New Field <span class="unlocked-lock-badge">🔒</span>` : "+ New Field";
      btnAddField.title = fieldAtLimit
        ? "Preview mode is limited to 1 field. Unlock for unlimited fields."
        : "Create a new field";
    }

    const btnAddBed = document.getElementById("btn-add-bed");
    if (btnAddBed) {
      const noFields = state.fields.length === 0;
      const bedAtLimit = isLocked && state.beds.length >= 1;
      btnAddBed.disabled = noFields || bedAtLimit;
      btnAddBed.innerHTML = bedAtLimit ? `+ Add Bed / Plot <span class="unlocked-lock-badge">🔒</span>` : "+ Add Bed / Plot";
      btnAddBed.title = noFields
        ? "Create a field first before adding beds."
        : (bedAtLimit ? "Preview mode is limited to 1 field and 1 bed. Unlock for unlimited beds." : "Add a new bed or plot");
    }
  }

  function renderPlanSummaryStrip() {
    const el = document.getElementById("plan-summary-strip");
    if (!el) return;
    const totalSqFt = state.beds.reduce((sum, b) => sum + Number(b.areaSqFt || (b.lengthFt * b.widthFt) || 0), 0);
    const todayIso = new Date().toISOString().slice(0, 10);
    const in14Iso = addDays(todayIso, 14);
    let upcoming = 0;
    const usedSeedIds = new Set();
    state.plantings.forEach((p) => {
      usedSeedIds.add(p.seedId);
      const { plantOut, indoorStart } = computePlantingDates(p);
      if ((indoorStart && indoorStart >= todayIso && indoorStart <= in14Iso) || (plantOut && plantOut >= todayIso && plantOut <= in14Iso)) {
        upcoming++;
      }
    });
    let lowSeeds = 0;
    usedSeedIds.forEach((sid) => {
      const s = state.seeds.find((x) => x.id === sid);
      if (!s || Number(s.packets || 0) <= 0) lowSeeds++;
    });
    const seedWarn = lowSeeds > 0;
    el.innerHTML = `
      <div class="summary-stat-card">
        <div class="summary-stat-label">Fields &amp; Beds</div>
        <div class="summary-stat-val">${state.fields.length} field${state.fields.length === 1 ? "" : "s"} · ${state.beds.length} bed${state.beds.length === 1 ? "" : "s"}</div>
        <div class="summary-stat-sub">${Math.round(totalSqFt).toLocaleString()} sq ft mapped</div>
      </div>
      <div class="summary-stat-card">
        <div class="summary-stat-label">Planting Schedule</div>
        <div class="summary-stat-val">${state.plantings.length} planting${state.plantings.length === 1 ? "" : "s"}</div>
        <div class="summary-stat-sub">${upcoming} starting/planting in 14d</div>
      </div>
      <div class="summary-stat-card ${seedWarn ? "warn" : ""}">
        <div class="summary-stat-label">Seed Readiness</div>
        <div class="summary-stat-val">${state.seeds.length} seed lot${state.seeds.length === 1 ? "" : "s"}</div>
        <div class="summary-stat-sub">${seedWarn ? `${lowSeeds} planned lot(s) at 0 packets` : (state.plantings.length ? "All planned crops stocked" : "Add seeds &amp; schedule plantings")}</div>
      </div>
    `;
  }

  function renderStockroomSummaryStrip() {
    const el = document.getElementById("stockroom-summary-strip");
    if (!el) return;
    const isLocked = document.body.classList.contains("is-locked");
    const totalPackets = state.seeds.reduce((sum, s) => sum + Number(s.packets || 0), 0);
    const amends = state.amendments || [];
    const pests = state.pesticides || [];
    const sups = state.supplies || [];
    const lowAmend = amends.filter((a) => Number(a.minQty) > 0 && Number(a.qty) <= Number(a.minQty)).length;
    const lowPest = pests.filter((p) => Number(p.minQty) > 0 && Number(p.qty) <= Number(p.minQty)).length;
    const lowSup = sups.filter((s) => Number(s.minQty) > 0 && Number(s.qty) <= Number(s.minQty)).length;
    const totalLow = lowAmend + lowPest + lowSup;
    el.innerHTML = `
      <div class="summary-stat-card">
        <div class="summary-stat-label">Seeds</div>
        <div class="summary-stat-val">${state.seeds.length} lot${state.seeds.length === 1 ? "" : "s"}</div>
        <div class="summary-stat-sub">${totalPackets} packet${totalPackets === 1 ? "" : "s"} on hand</div>
      </div>
      <div class="summary-stat-card ${!isLocked && lowAmend > 0 ? "warn" : ""}">
        <div class="summary-stat-label">Soil Amendments</div>
        <div class="summary-stat-val">${isLocked ? "🔒 Locked" : `${amends.length} item${amends.length === 1 ? "" : "s"}`}</div>
        <div class="summary-stat-sub">${isLocked ? "OMRI &amp; NPK tracking" : (lowAmend > 0 ? `${lowAmend} low stock` : "Stocked")}</div>
      </div>
      <div class="summary-stat-card ${!isLocked && lowPest > 0 ? "warn" : ""}">
        <div class="summary-stat-label">Pesticides / IPM</div>
        <div class="summary-stat-val">${isLocked ? "🔒 Locked" : `${pests.length} item${pests.length === 1 ? "" : "s"}`}</div>
        <div class="summary-stat-sub">${isLocked ? "PHI &amp; REI tracking" : (lowPest > 0 ? `${lowPest} low stock` : "Stocked")}</div>
      </div>
      <div class="summary-stat-card ${!isLocked && totalLow > 0 ? "warn" : ""}">
        <div class="summary-stat-label">Supplies &amp; Alerts</div>
        <div class="summary-stat-val">${isLocked ? "🔒 Locked" : `${sups.length} item${sups.length === 1 ? "" : "s"}`}</div>
        <div class="summary-stat-sub">${isLocked ? "Irrigation, trays &amp; packaging" : (totalLow > 0 ? `${totalLow} low-stock alert${totalLow === 1 ? "" : "s"}` : "No low-stock alerts")}</div>
      </div>
    `;
  }

  function renderAll() {
    renderSeasonStats();
    syncPreviewLimits();
    renderPlanSummaryStrip();
    renderStockroomSummaryStrip();
    renderBeds();
    renderSeeds();
    renderPlan();
    unlockedHooks.onRender.forEach((fn) => { try { fn(); } catch (_) {} });
    if (selectedBedId && !document.getElementById("bed-drawer")?.classList.contains("hidden")) {
      openBedDrawer(selectedBedId);
    }
  }

  function loadSampleData() {
    const f1 = uid("fld"), f2 = uid("fld");
    const b1 = uid("bed"), b2 = uid("bed"), b3 = uid("bed"), b4 = uid("bed");
    const s1 = uid("seed"), s2 = uid("seed"), s3 = uid("seed"), s4 = uid("seed"), s5 = uid("seed");
    const p1 = uid("plan"), p2 = uid("plan"), p3 = uid("plan"), p4 = uid("plan"), p5 = uid("plan");

    state = {
      schema: "starlight-fms/v1",
      farmName: "Meadowbrook Homestead",
      seasonYear: 2027,
      farmZip: "26505",
      farmLat: 39.6300,
      farmLon: -79.9500,
      frostEstimated: false,
      locationEstimated: false,
      lastFrostDate: "2027-04-20",
      firstFrostDate: "2027-10-15",
      fields: [
        { id: f1, name: "Market Plot", lat: 39.6300, lon: -79.9500 },
        { id: f2, name: "Kitchen & Tunnel", lat: 39.6312, lon: -79.9488 }
      ],
      beds: [
        {
          id: b1, fieldId: f1, name: "Bed A1", zone: "Market Plot", lengthFt: 30, widthFt: 4, areaSqFt: 120, rows: 2,
          source: "geojson", irrigation: "Drip", lastWatered: "2027-05-03", soilPH: "6.4", soilOM: "4.8", soilNotes: "Silty loam, composted",
          geometry: [[-79.95020, 39.63000], [-79.95008, 39.63000], [-79.95008, 39.63005], [-79.95020, 39.63005]]
        },
        {
          id: b2, fieldId: f1, name: "Bed A2", zone: "Market Plot", lengthFt: 30, widthFt: 4, areaSqFt: 120, rows: 3,
          source: "geojson", irrigation: "Overhead", lastWatered: "2027-04-28", soilPH: "6.2", soilOM: "4.1", soilNotes: "Needs lime in fall",
          geometry: [[-79.95020, 39.63007], [-79.95008, 39.63007], [-79.95008, 39.63012], [-79.95020, 39.63012]]
        },
        {
          id: b3, fieldId: f2, name: "Bed B1", zone: "Kitchen Garden", lengthFt: 20, widthFt: 4, areaSqFt: 80, rows: 4,
          source: "form", irrigation: "Hand", lastWatered: "2027-05-05", soilPH: "6.7", soilOM: "6.2", soilNotes: "Raised bed mix"
        },
        {
          id: b4, fieldId: f2, name: "High Tunnel 1", zone: "Protected", lengthFt: 40, widthFt: 4, areaSqFt: 160, rows: 2,
          source: "geojson", irrigation: "Drip", lastWatered: "2027-05-05", soilPH: "6.5", soilOM: "5.5", soilNotes: "Covered year-round",
          geometry: [[-79.94895, 39.63115], [-79.94880, 39.63115], [-79.94880, 39.63122], [-79.94895, 39.63122]]
        }
      ],
      seeds: [
        { id: s1, crop: "Tomato", variety: "Sungold", family: "Solanaceae", dtm: 65, packets: 2, organic: true, lotNumber: "ORG-2701" },
        { id: s2, crop: "Kale", variety: "Lacinato", family: "Brassicaceae", dtm: 60, packets: 3, organic: true, lotNumber: "ORG-2704" },
        { id: s3, crop: "Carrot", variety: "Napoli", family: "Apiaceae", dtm: 58, packets: 4, organic: true, lotNumber: "ORG-2709" },
        { id: s4, crop: "Lettuce", variety: "Salanova Red", family: "Asteraceae", dtm: 48, packets: 2, organic: true, lotNumber: "ORG-2712" },
        { id: s5, crop: "Bush Bean", variety: "Provider", family: "Fabaceae", dtm: 50, packets: 3, organic: false, lotNumber: "CV-2718" }
      ],
      amendments: [
        { id: uid("amend"), name: "Organic Compost", npk: "2-1-1", qty: 12, unit: "bags", minQty: 4, lotNumber: "AM-2701", omri: true },
        { id: uid("amend"), name: "Neptune's Harvest Fish & Seaweed", npk: "2-3-1", qty: 2.5, unit: "gal", minQty: 1, lotNumber: "AM-2705", omri: true }
      ],
      pesticides: [
        { id: uid("pest"), name: "PyGanic Botanical 1.4%", activeIngredient: "Pyrethrins", phiDays: 0, reiHours: 12, qty: 16, unit: "oz", minQty: 8, lotNumber: "IPM-271", omri: true },
        { id: uid("pest"), name: "Monterey B.t.", activeIngredient: "Bacillus thuringiensis", phiDays: 0, reiHours: 4, qty: 32, unit: "oz", minQty: 8, lotNumber: "IPM-274", omri: true }
      ],
      supplies: [
        { id: uid("sup"), name: "5/8\" Drip Tape (12\" emitter)", category: "Irrigation", qty: 1200, unit: "ft", minQty: 300, notes: "8 mil wall" },
        { id: uid("sup"), name: "72-Cell Propagation Trays", category: "Pots & Trays", qty: 24, unit: "trays", minQty: 10, notes: "Standard 1020" },
        { id: uid("sup"), name: "Agribon AG-19 Row Cover", category: "Row Cover & Mulch", qty: 2, unit: "rolls", minQty: 1, notes: "83\" x 250 ft" }
      ],
      plantings: [
        { id: p1, bedId: b4, seedId: s1, method: "transplant", frostOffsetDays: 0, indoorWeeks: 7 },
        { id: p2, bedId: b1, seedId: s2, method: "transplant", frostOffsetDays: -14, indoorWeeks: 5 },
        { id: p3, bedId: b2, seedId: s3, method: "direct", frostOffsetDays: -10, indoorWeeks: 0 },
        { id: p4, bedId: b3, seedId: s4, method: "transplant", frostOffsetDays: -14, indoorWeeks: 4 },
        { id: p5, bedId: b3, seedId: s5, method: "direct", frostOffsetDays: 20, indoorWeeks: 0 }
      ],
      logs: [
        { id: uid("log"), bedId: b4, date: "2027-04-22", type: "omri_input", phiDays: 0, notes: "Compost tea drench (OMRI) at transplant" },
        { id: uid("log"), bedId: b1, date: "2027-05-04", type: "pest_disease", phiDays: 0, notes: "Flea beetle check — row cover secured" }
      ],
      harvests: [
        { id: "harv_sample_1", plantingId: p4, date: "2027-05-28", qty: 24, remainingQty: 14, unit: "heads" },
        { id: "harv_sample_2", plantingId: p1, date: "2027-06-28", qty: 32, remainingQty: 12, unit: "pints" }
      ],
      packs: [
        { id: "pack_sample_1", harvestId: "harv_sample_2", lotCode: "20270628-HT1-TOM", cropLabel: "Tomato (Sungold)", packDate: "2027-06-28", qty: 20, remainingQty: 20, bulkQtyUsed: 20, unit: "pints", storageLocation: "Walk-in Cooler", expiryDate: "2027-07-05", notes: "Hydrocooled, 1-pt clamshells" },
        { id: "pack_sample_2", harvestId: "harv_sample_1", lotCode: "20270528-B1-LET", cropLabel: "Lettuce (Salanova Red)", packDate: "2027-05-28", qty: 10, remainingQty: 8, bulkQtyUsed: 10, unit: "heads", storageLocation: "Cold Room", expiryDate: "2027-06-03", notes: "Triple-washed" }
      ],
      expirations: [
        { id: uid("exp"), targetType: "pack", targetId: "pack_sample_2", itemLabel: "Lettuce (Salanova Red) — Cold Room", date: "2027-05-31", qty: 2, unit: "heads", reason: "Cull / Quality Grade-Out" }
      ],
      products: [
        { id: uid("prod"), name: "Sungold Cherry Tomatoes (1 pt)", price: 5.00, stock: 24, stripeUrl: "" },
        { id: uid("prod"), name: "Salanova Salad Head", price: 4.00, stock: 18, stripeUrl: "" }
      ],
      orders: [
        { id: uid("ord"), productId: null, productName: "Sungold Cherry Tomatoes (1 pt)", qty: 4, total: 20.00, channel: "Stripe", customer: "Elena R.", date: "2027-06-29" }
      ]
    };

    activeFieldId = "all";
    setProjectLoaded(true);
    syncSeasonInputs();
    saveAutosave(false);
    isDirty = false;
    renderAll();
    setStatus("Loaded sample farm: Meadowbrook Homestead");
  }

  async function saveProjectFile() {
    const json = JSON.stringify(state, null, 2);
    const filename = `${(state.farmName || "starlight-farm").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.slfms`;
    if (window.showSaveFilePicker) {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: filename,
          types: [{ description: "Starlight FMS Project", accept: { "application/json": [".slfms"] } }]
        });
        const writable = await handle.createWritable();
        await writable.write(json);
        await writable.close();
        isDirty = false;
        saveLastSavedSnapshot(handle.name || filename);
        saveAutosave(false);
        setStatus(`Saved ${filename}`);
        return true;
      } catch (err) {
        if (err.name === "AbortError") return false;
      }
    }
    const blob = new Blob([json], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
    isDirty = false;
    saveLastSavedSnapshot(filename);
    saveAutosave(false);
    setStatus(`Downloaded ${filename}`);
    return true;
  }

  function setupModalsAndActions() {
    document.getElementById("btn-close-drawer")?.addEventListener("click", closeBedDrawer);

    const newFarmModal = document.getElementById("new-farm-modal");
    const unsavedModal = document.getElementById("unsaved-prompt-modal");
    const farmSettingsModal = document.getElementById("farm-settings-modal");
    const newSeasonModal = document.getElementById("new-season-modal");
    let nfFrostEst = false;
    let nfLocEst = false;
    let fsFrostEst = false;
    let fsLocEst = false;
    let nsSourceState = null;

    const openNewFarmModal = () => {
      nfFrostEst = false;
      nfLocEst = false;
      document.getElementById("nf-name").value = "";
      document.getElementById("nf-year").value = String(new Date().getFullYear() || 2027);
      document.getElementById("nf-zip").value = "";
      document.getElementById("nf-last-frost").value = "2027-04-20";
      document.getElementById("nf-first-frost").value = "2027-10-15";
      document.getElementById("nf-lat").value = "";
      document.getElementById("nf-lon").value = "";
      const fh = document.getElementById("nf-frost-hint");
      if (fh) { fh.textContent = "Enter a US ZIP code to estimate frost dates, or set them manually."; fh.classList.remove("est"); }
      const lh = document.getElementById("nf-loc-hint");
      if (lh) { lh.textContent = ""; lh.classList.remove("est"); }
      newFarmModal?.classList.add("open");
    };

    const runZipEstimate = async (prefix) => {
      const zip = document.getElementById(`${prefix}-zip`)?.value || "";
      const yr = Number(document.getElementById(`${prefix}-year`)?.value) || 2027;
      const est = await estimateClimateFromZip(zip, yr);
      const fh = document.getElementById(`${prefix}-frost-hint`);
      const lh = document.getElementById(`${prefix}-loc-hint`);
      if (!est) {
        if (fh) { fh.textContent = "Could not estimate from that ZIP — please enter frost dates manually."; fh.classList.remove("est"); }
        return;
      }
      document.getElementById(`${prefix}-last-frost`).value = est.lastFrostDate;
      document.getElementById(`${prefix}-first-frost`).value = est.firstFrostDate;
      document.getElementById(`${prefix}-lat`).value = String(est.lat);
      document.getElementById(`${prefix}-lon`).value = String(est.lon);
      if (prefix === "nf") { nfFrostEst = true; nfLocEst = true; }
      else { fsFrostEst = true; fsLocEst = true; }
      if (fh) { fh.textContent = `Estimated from ZIP ${est.zip} — adjust if needed.`; fh.classList.add("est"); }
      if (lh) { lh.textContent = `Estimated from ZIP ${est.zip} — adjust if needed.`; lh.classList.add("est"); }
    };

    document.getElementById("btn-nf-estimate")?.addEventListener("click", () => runZipEstimate("nf"));
    document.getElementById("nf-zip")?.addEventListener("change", () => {
      if ((document.getElementById("nf-zip").value || "").replace(/\D/g, "").length >= 3) runZipEstimate("nf");
    });
    ["nf-last-frost", "nf-first-frost"].forEach((id) => {
      document.getElementById(id)?.addEventListener("change", () => {
        nfFrostEst = false;
        const fh = document.getElementById("nf-frost-hint");
        if (fh) { fh.textContent = "Manual frost dates."; fh.classList.remove("est"); }
      });
    });
    ["nf-lat", "nf-lon"].forEach((id) => {
      document.getElementById(id)?.addEventListener("change", () => {
        nfLocEst = false;
        const lh = document.getElementById("nf-loc-hint");
        if (lh) { lh.textContent = "Manual coordinates."; lh.classList.remove("est"); }
      });
    });

    const welcomeModal = document.getElementById("welcome-modal");
    const recoveryModal = document.getElementById("autosave-recovery-modal");

    document.getElementById("btn-close-welcome")?.addEventListener("click", () => welcomeModal?.classList.remove("open"));
    welcomeModal?.addEventListener("click", (e) => {
      if (e.target === welcomeModal) welcomeModal.classList.remove("open");
    });
    document.getElementById("btn-welcome-new")?.addEventListener("click", () => {
      welcomeModal?.classList.remove("open");
      openNewFarmModal();
    });
    document.getElementById("btn-welcome-open")?.addEventListener("click", () => {
      document.getElementById("file-open-project")?.click();
    });

    document.getElementById("btn-autosave-close")?.addEventListener("click", () => recoveryModal?.classList.remove("open"));
    recoveryModal?.addEventListener("click", (e) => {
      if (e.target === recoveryModal) recoveryModal.classList.remove("open");
    });
    document.getElementById("btn-autosave-open-file")?.addEventListener("click", () => {
      document.getElementById("file-open-project")?.click();
    });
    document.getElementById("btn-autosave-new")?.addEventListener("click", () => {
      recoveryModal?.classList.remove("open");
      openNewFarmModal();
    });

    document.getElementById("btn-new-farm")?.addEventListener("click", () => {
      const hasData = hasLoadedProject && isDirty && (state.fields.length || state.beds.length || state.seeds.length || state.plantings.length || state.logs.length);
      if (hasData) {
        unsavedModal?.classList.add("open");
      } else {
        openNewFarmModal();
      }
    });
    document.getElementById("btn-unsaved-cancel")?.addEventListener("click", () => unsavedModal?.classList.remove("open"));
    document.getElementById("btn-unsaved-discard")?.addEventListener("click", () => {
      unsavedModal?.classList.remove("open");
      openNewFarmModal();
    });
    document.getElementById("btn-unsaved-save")?.addEventListener("click", async () => {
      const saved = await saveProjectFile();
      if (saved) {
        unsavedModal?.classList.remove("open");
        openNewFarmModal();
      }
    });

    document.getElementById("btn-cancel-new-farm")?.addEventListener("click", () => newFarmModal?.classList.remove("open"));
    document.getElementById("btn-confirm-new-farm")?.addEventListener("click", () => {
      const next = createEmptyState();
      next.farmName = document.getElementById("nf-name").value.trim() || "My Homestead";
      next.seasonYear = Number(document.getElementById("nf-year").value) || 2027;
      next.farmZip = document.getElementById("nf-zip").value.trim();
      next.lastFrostDate = document.getElementById("nf-last-frost").value || `${next.seasonYear}-04-20`;
      next.firstFrostDate = document.getElementById("nf-first-frost").value || `${next.seasonYear}-10-15`;
      const latVal = document.getElementById("nf-lat").value;
      const lonVal = document.getElementById("nf-lon").value;
      next.farmLat = latVal !== "" ? Number(latVal) : "";
      next.farmLon = lonVal !== "" ? Number(lonVal) : "";
      next.frostEstimated = nfFrostEst;
      next.locationEstimated = nfLocEst;

      state = next;
      activeFieldId = "all";
      closeBedDrawer();
      newFarmModal?.classList.remove("open");
      lastFileSavedAt = Date.now();
      unsavedSinceAt = 0;
      requestPersistentStorageSafe();
      setProjectLoaded(true);
      syncSeasonInputs();
      saveAutosave(false);
      isDirty = false;
      renderAll();
      setStatus(`Created new farm: ${state.farmName}`);
    });

    // Farm & Season Settings Modal
    document.getElementById("btn-farm-settings")?.addEventListener("click", () => {
      fsFrostEst = Boolean(state.frostEstimated);
      fsLocEst = Boolean(state.locationEstimated);
      document.getElementById("fs-name").value = state.farmName || "";
      document.getElementById("fs-year").value = state.seasonYear || 2027;
      document.getElementById("fs-zip").value = state.farmZip || "";
      document.getElementById("fs-last-frost").value = state.lastFrostDate || "";
      document.getElementById("fs-first-frost").value = state.firstFrostDate || "";
      document.getElementById("fs-lat").value = state.farmLat !== "" && state.farmLat !== undefined ? state.farmLat : "";
      document.getElementById("fs-lon").value = state.farmLon !== "" && state.farmLon !== undefined ? state.farmLon : "";
      const fh = document.getElementById("fs-frost-hint");
      if (fh) {
        fh.textContent = fsFrostEst && state.farmZip ? `Estimated from ZIP ${state.farmZip} — adjust if needed.` : "Adjust frost dates or enter a US ZIP code to estimate.";
        fh.classList.toggle("est", fsFrostEst);
      }
      const lh = document.getElementById("fs-loc-hint");
      if (lh) {
        lh.textContent = fsLocEst && state.farmZip ? `Estimated from ZIP ${state.farmZip} — adjust if needed.` : "";
        lh.classList.toggle("est", fsLocEst);
      }
      farmSettingsModal?.classList.add("open");
    });
    document.getElementById("btn-fs-estimate")?.addEventListener("click", () => runZipEstimate("fs"));
    ["fs-last-frost", "fs-first-frost"].forEach((id) => {
      document.getElementById(id)?.addEventListener("change", () => {
        fsFrostEst = false;
        const fh = document.getElementById("fs-frost-hint");
        if (fh) { fh.textContent = "Manual frost dates."; fh.classList.remove("est"); }
      });
    });
    ["fs-lat", "fs-lon"].forEach((id) => {
      document.getElementById(id)?.addEventListener("change", () => {
        fsLocEst = false;
        const lh = document.getElementById("fs-loc-hint");
        if (lh) { lh.textContent = "Manual coordinates."; lh.classList.remove("est"); }
      });
    });
    document.getElementById("btn-cancel-farm-settings")?.addEventListener("click", () => farmSettingsModal?.classList.remove("open"));
    document.getElementById("btn-save-farm-settings")?.addEventListener("click", () => {
      state.farmName = document.getElementById("fs-name").value.trim() || "My Homestead";
      state.seasonYear = Number(document.getElementById("fs-year").value) || 2027;
      state.farmZip = document.getElementById("fs-zip").value.trim();
      state.lastFrostDate = document.getElementById("fs-last-frost").value;
      state.firstFrostDate = document.getElementById("fs-first-frost").value;
      const latVal = document.getElementById("fs-lat").value;
      const lonVal = document.getElementById("fs-lon").value;
      state.farmLat = latVal !== "" ? Number(latVal) : "";
      state.farmLon = lonVal !== "" ? Number(lonVal) : "";
      state.frostEstimated = fsFrostEst;
      state.locationEstimated = fsLocEst;
      farmSettingsModal?.classList.remove("open");
      syncSeasonInputs();
      saveAutosave();
      renderAll();
      setStatus("Updated farm & season settings");
    });

    // Start New Season Modal
    const openNewSeasonModal = (srcState, label) => {
      nsSourceState = srcState || state;
      const nextYr = Number(nsSourceState.seasonYear || state.seasonYear || 2027) + 1;
      document.getElementById("ns-year").value = String(nextYr);
      document.getElementById("ns-source-label").textContent = label || `${nsSourceState.farmName} (${nsSourceState.seasonYear})`;
      const swapYr = (iso) => iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${nextYr}${iso.slice(4)}` : "";
      document.getElementById("ns-last-frost").value = swapYr(nsSourceState.lastFrostDate) || `${nextYr}-04-20`;
      document.getElementById("ns-first-frost").value = swapYr(nsSourceState.firstFrostDate) || `${nextYr}-10-15`;
      newSeasonModal?.classList.add("open");
    };

    document.getElementById("btn-open-new-season")?.addEventListener("click", () => {
      farmSettingsModal?.classList.remove("open");
      openNewSeasonModal(state, `Current: ${state.farmName} (${state.seasonYear})`);
    });
    const prevSeasonInput = document.getElementById("file-import-prev-season");
    document.getElementById("btn-ns-choose-file")?.addEventListener("click", () => prevSeasonInput?.click());
    prevSeasonInput?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const parsed = Object.assign(createEmptyState(), JSON.parse(await file.text()));
        openNewSeasonModal(parsed, `File: ${file.name}`);
      } catch (err) {
        alert("Could not read .slfms file: " + err.message);
      }
      e.target.value = "";
    });
    document.getElementById("btn-cancel-new-season")?.addEventListener("click", () => newSeasonModal?.classList.remove("open"));
    document.getElementById("btn-confirm-new-season")?.addEventListener("click", () => {
      const src = nsSourceState || state;
      const next = createEmptyState();
      next.farmName = src.farmName || state.farmName || "My Homestead";
      next.seasonYear = Number(document.getElementById("ns-year").value) || (Number(src.seasonYear || 2027) + 1);
      next.farmZip = src.farmZip ?? state.farmZip ?? "";
      next.farmLat = src.farmLat ?? state.farmLat ?? "";
      next.farmLon = src.farmLon ?? state.farmLon ?? "";
      next.frostEstimated = Boolean(src.frostEstimated);
      next.locationEstimated = Boolean(src.locationEstimated);
      next.lastFrostDate = document.getElementById("ns-last-frost").value || `${next.seasonYear}-04-20`;
      next.firstFrostDate = document.getElementById("ns-first-frost").value || `${next.seasonYear}-10-15`;

      if (document.getElementById("ns-carry-fields")?.checked) {
        next.fields = JSON.parse(JSON.stringify(src.fields || []));
        next.beds = JSON.parse(JSON.stringify(src.beds || []));
      }
      if (document.getElementById("ns-carry-stockroom")?.checked) {
        next.seeds = JSON.parse(JSON.stringify(src.seeds || []));
        next.amendments = JSON.parse(JSON.stringify(src.amendments || []));
        next.pesticides = JSON.parse(JSON.stringify(src.pesticides || []));
        next.supplies = JSON.parse(JSON.stringify(src.supplies || []));
        next.products = JSON.parse(JSON.stringify(src.products || []));
      }
      if (document.getElementById("ns-carry-plantings")?.checked && document.getElementById("ns-carry-fields")?.checked && document.getElementById("ns-carry-stockroom")?.checked) {
        next.plantings = JSON.parse(JSON.stringify(src.plantings || []));
      }

      state = next;
      activeFieldId = "all";
      closeBedDrawer();
      newSeasonModal?.classList.remove("open");
      syncSeasonInputs();
      saveAutosave(false);
      isDirty = false;
      renderAll();
      setStatus(`Started ${state.seasonYear} season for ${state.farmName}`);
    });

    // Collapsible Farm & Season Strip
    const SEASON_BAR_KEY = "sl_fms_season_bar_collapsed";
    const seasonBarEl = document.getElementById("season-bar");
    const toggleSeasonBarBtn = document.getElementById("btn-toggle-season-bar");
    const applySeasonBarCollapsed = (collapsed) => {
      if (!seasonBarEl) return;
      seasonBarEl.classList.toggle("collapsed", collapsed);
      document.body.classList.toggle("season-bar-collapsed", collapsed);
      if (toggleSeasonBarBtn) {
        toggleSeasonBarBtn.title = collapsed ? "Show Farm & Season info bar" : "Hide Farm & Season info bar";
        toggleSeasonBarBtn.setAttribute("aria-expanded", collapsed ? "false" : "true");
      }
    };
    try {
      applySeasonBarCollapsed(localStorage.getItem(SEASON_BAR_KEY) === "1");
    } catch (_) {}
    toggleSeasonBarBtn?.addEventListener("click", () => {
      const next = !seasonBarEl?.classList.contains("collapsed");
      applySeasonBarCollapsed(next);
      try { localStorage.setItem(SEASON_BAR_KEY, next ? "1" : "0"); } catch (_) {}
    });

    document.getElementById("btn-save-project")?.addEventListener("click", saveProjectFile);

    const sampleConfirmModal = document.getElementById("sample-confirm-modal");
    document.getElementById("btn-load-sample")?.addEventListener("click", () => {
      farmSettingsModal?.classList.remove("open");
      sampleConfirmModal?.classList.add("open");
    });
    document.getElementById("btn-sample-cancel")?.addEventListener("click", () => {
      sampleConfirmModal?.classList.remove("open");
    });
    document.getElementById("btn-sample-confirm")?.addEventListener("click", () => {
      sampleConfirmModal?.classList.remove("open");
      loadSampleData();
    });

    const openInput = document.getElementById("file-open-project");
    document.getElementById("btn-open-project")?.addEventListener("click", () => openInput?.click());
    openInput?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        state = Object.assign(createEmptyState(), JSON.parse(await file.text()));
        activeFieldId = "all";
        document.getElementById("welcome-modal")?.classList.remove("open");
        document.getElementById("autosave-recovery-modal")?.classList.remove("open");
        setProjectLoaded(true);
        syncSeasonInputs();
        saveLastSavedSnapshot(file.name);
        saveAutosave(false);
        isDirty = false;
        renderAll();
        setStatus(`Opened ${file.name}`);
      } catch (err) {
        alert("Could not open .slfms file: " + err.message);
      }
      e.target.value = "";
    });

    document.getElementById("btn-back-to-fields")?.addEventListener("click", () => {
      activeFieldId = "all";
      closeBedDrawer();
      renderAll();
    });

    document.getElementById("field-bed-jump")?.addEventListener("change", (e) => {
      const val = e.target.value;
      if (!val) return;
      if (activeFieldId === "all") {
        activeFieldId = val;
        closeBedDrawer();
        renderAll();
      } else {
        openBedDrawer(val);
      }
    });

    const fieldModal = document.getElementById("field-modal");
    document.getElementById("btn-add-field-zone")?.addEventListener("click", () => {
      if (document.body.classList.contains("is-locked") && state.fields.length >= 1) return;
      fieldModal?.classList.add("open");
    });
    document.getElementById("btn-cancel-field")?.addEventListener("click", () => fieldModal?.classList.remove("open"));
    document.getElementById("btn-confirm-field")?.addEventListener("click", () => {
      if (document.body.classList.contains("is-locked") && state.fields.length >= 1) {
        fieldModal?.classList.remove("open");
        return;
      }
      const name = document.getElementById("field-name").value.trim();
      if (!name) return alert("Enter a field name.");
      const lat = document.getElementById("field-lat").value;
      const lon = document.getElementById("field-lon").value;
      const fld = { id: uid("fld"), name, lat: lat ? Number(lat) : "", lon: lon ? Number(lon) : "" };
      state.fields.push(fld);
      fieldModal?.classList.remove("open");
      document.getElementById("field-name").value = "";
      activeFieldId = fld.id;
      saveAutosave();
      renderAll();
    });

    const bedModal = document.getElementById("bed-modal");
    document.getElementById("btn-add-bed")?.addEventListener("click", () => {
      if (!state.fields.length) return alert("Create a field first before adding a bed.");
      if (document.body.classList.contains("is-locked") && state.beds.length >= 1) return;
      bedModal.classList.add("open");
    });
    document.getElementById("btn-cancel-bed")?.addEventListener("click", () => bedModal.classList.remove("open"));
    document.getElementById("btn-confirm-bed")?.addEventListener("click", () => {
      if (!state.fields.length || (document.body.classList.contains("is-locked") && state.beds.length >= 1)) {
        bedModal.classList.remove("open");
        return;
      }
      const targetFieldId = activeFieldId !== "all" ? activeFieldId : state.fields[0].id;
      const lengthFt = Number(document.getElementById("bed-length").value) || 25;
      const widthFt = Number(document.getElementById("bed-width").value) || 4;
      state.beds.push({
        id: uid("bed"),
        fieldId: targetFieldId,
        name: document.getElementById("bed-name").value.trim() || `Bed ${state.beds.length + 1}`,
        zone: document.getElementById("bed-zone").value.trim() || "Main Plot",
        lengthFt,
        widthFt,
        areaSqFt: Math.round(lengthFt * widthFt),
        rows: Number(document.getElementById("bed-rows").value) || 3,
        irrigation: "Drip",
        lastWatered: "",
        soilPH: "",
        soilOM: "",
        soilNotes: "",
        source: "form"
      });
      bedModal.classList.remove("open");
      document.getElementById("bed-name").value = "";
      saveAutosave();
      renderAll();
    });

    const seedModal = document.getElementById("seed-modal");
    document.getElementById("btn-stockroom-in-stock-only")?.addEventListener("click", (e) => {
      window.__StarlightFMSInStockOnly = !window.__StarlightFMSInStockOnly;
      const on = Boolean(window.__StarlightFMSInStockOnly);
      e.currentTarget.classList.toggle("primary", on);
      e.currentTarget.textContent = on ? "✓ In Stock Only" : "In Stock Only";
      renderAll();
    });

    let editingSeedId = null;
    function openSeedModal(seedId = null) {
      const existing = seedId ? state.seeds.find((s) => s.id === seedId) : null;
      editingSeedId = existing ? existing.id : null;
      const titleEl = document.getElementById("seed-modal-title");
      const confirmBtn = document.getElementById("btn-confirm-seed");
      const delBtn = document.getElementById("btn-delete-seed");
      if (existing) {
        if (titleEl) titleEl.textContent = "Edit Seed Lot";
        if (confirmBtn) confirmBtn.textContent = "Save Changes";
        delBtn?.classList.remove("hidden");
        document.getElementById("seed-crop").value = existing.crop || "";
        document.getElementById("seed-variety").value = existing.variety || "";
        document.getElementById("seed-family").value = existing.family || "Solanaceae";
        document.getElementById("seed-dtm").value = existing.dtm ?? 65;
        document.getElementById("seed-packets").value = existing.packets ?? 0;
        document.getElementById("seed-lot").value = existing.lotNumber || "";
        document.getElementById("seed-organic").checked = Boolean(existing.organic);
      } else {
        if (titleEl) titleEl.textContent = "Add Seed Lot";
        if (confirmBtn) confirmBtn.textContent = "Add Seed";
        delBtn?.classList.add("hidden");
        document.getElementById("seed-crop").value = "";
        document.getElementById("seed-variety").value = "";
        document.getElementById("seed-family").value = "Solanaceae";
        document.getElementById("seed-dtm").value = "65";
        document.getElementById("seed-packets").value = "1";
        document.getElementById("seed-lot").value = "";
        document.getElementById("seed-organic").checked = true;
      }
      seedModal.classList.add("open");
    }
    openSeedModalFn = openSeedModal;

    document.getElementById("btn-add-seed")?.addEventListener("click", () => openSeedModal(null));
    document.getElementById("btn-cancel-seed")?.addEventListener("click", () => {
      editingSeedId = null;
      seedModal.classList.remove("open");
    });
    document.getElementById("btn-delete-seed")?.addEventListener("click", () => {
      const existing = editingSeedId ? state.seeds.find((s) => s.id === editingSeedId) : null;
      if (!existing) return;
      const label = existing.variety ? `${existing.crop} — ${existing.variety}` : existing.crop;
      if (!confirm(`Delete seed lot "${label}"? This will also remove any plantings using this seed.`)) return;
      state.seeds = state.seeds.filter((s) => s.id !== existing.id);
      state.plantings = state.plantings.filter((p) => p.seedId !== existing.id);
      editingSeedId = null;
      seedModal.classList.remove("open");
      saveAutosave();
      renderAll();
      setStatus(`Deleted seed lot: ${label}`);
    });
    document.getElementById("btn-confirm-seed")?.addEventListener("click", () => {
      const crop = document.getElementById("seed-crop").value.trim();
      if (!crop) return alert("Enter a crop name.");
      const rawPackets = document.getElementById("seed-packets").value;
      const packets = rawPackets === "" ? 0 : Math.max(0, Number(rawPackets) || 0);
      const variety = document.getElementById("seed-variety").value.trim() || "Standard";
      const family = document.getElementById("seed-family").value;
      const dtm = Number(document.getElementById("seed-dtm").value) || 60;
      const lotNumber = document.getElementById("seed-lot").value.trim();
      const organic = document.getElementById("seed-organic").checked;
      const existing = editingSeedId ? state.seeds.find((s) => s.id === editingSeedId) : null;
      if (existing) {
        existing.crop = crop;
        existing.variety = variety;
        existing.family = family;
        existing.dtm = dtm;
        existing.packets = packets;
        existing.lotNumber = lotNumber;
        existing.organic = organic;
      } else {
        state.seeds.push({
          id: uid("seed"),
          crop,
          variety,
          family,
          dtm,
          packets,
          lotNumber,
          organic
        });
      }
      editingSeedId = null;
      seedModal.classList.remove("open");
      saveAutosave();
      renderAll();
    });

    const planModal = document.getElementById("planting-modal");
    let editingPlanId = null;

    function updatePlantingStockHint() {
      const hintEl = document.getElementById("plan-stock-hint");
      if (!hintEl) return;
      const sid = document.getElementById("plan-seed")?.value;
      const seed = state.seeds.find((s) => s.id === sid);
      const qty = Math.max(0, Number(document.getElementById("plan-packets")?.value) || 0);
      const verified = !!document.getElementById("plan-verified")?.checked;
      if (!seed) { hintEl.textContent = ""; return; }
      const onHand = Number(seed.packets || 0);
      const existing = editingPlanId ? state.plantings.find((x) => x.id === editingPlanId) : null;
      const otherPlanned = state.plantings.reduce((sum, p) => {
        if (p.id === editingPlanId || p.verified || p.seedId !== sid) return sum;
        return sum + (p.packetsNeeded !== undefined ? Number(p.packetsNeeded) : 1);
      }, 0);
      const effectiveOnHand = (existing && existing.verified && existing.seedId === sid)
        ? onHand + (existing.packetsNeeded !== undefined ? Number(existing.packetsNeeded) : 1)
        : onHand;
      const totalNeeded = otherPlanned + qty;
      if (!verified && totalNeeded > effectiveOnHand) {
        hintEl.style.color = "#b91c1c";
        hintEl.textContent = `Insufficient seed stock: ${onHand} pkt(s) in stockroom, ${totalNeeded} pkt(s) needed across unverified plantings.`;
      } else {
        hintEl.style.color = "var(--text-muted)";
        hintEl.textContent = `Stockroom: ${onHand} packet(s) available (${seed.crop} — ${seed.variety}).`;
      }
    }

    window.openPlantingModal = function openPlantingModal(planId = null) {
      if (!state.beds.length || !state.seeds.length) return alert("Add at least one bed and one seed lot first (or load Sample Data).");
      document.getElementById("plan-bed").innerHTML = state.beds.map((b) => `<option value="${b.id}">${escapeHtml(b.name)} (${escapeHtml(b.zone)})</option>`).join("");
      document.getElementById("plan-seed").innerHTML = state.seeds.map((s) => `<option value="${s.id}">${escapeHtml(s.crop)} — ${escapeHtml(s.variety)} (${s.dtm}d, ${Number(s.packets || 0)} pkt)</option>`).join("");
      const titleEl = document.getElementById("plan-modal-title");
      const confirmBtn = document.getElementById("btn-confirm-planting");
      const delBtn = document.getElementById("btn-delete-planting");
      const existing = planId ? state.plantings.find((p) => p.id === planId) : null;
      if (existing) {
        editingPlanId = existing.id;
        if (titleEl) titleEl.textContent = "Edit Planting";
        if (confirmBtn) confirmBtn.textContent = "Save Changes";
        delBtn?.classList.remove("hidden");
        document.getElementById("plan-bed").value = existing.bedId;
        document.getElementById("plan-seed").value = existing.seedId;
        document.getElementById("plan-method").value = existing.method || "transplant";
        document.getElementById("plan-frost-offset").value = existing.frostOffsetDays ?? 14;
        document.getElementById("plan-indoor-weeks").value = existing.indoorWeeks ?? 6;
        document.getElementById("plan-packets").value = existing.packetsNeeded !== undefined ? existing.packetsNeeded : 1;
        document.getElementById("plan-verified").checked = !!existing.verified;
      } else {
        editingPlanId = null;
        if (titleEl) titleEl.textContent = "Schedule Planting";
        if (confirmBtn) confirmBtn.textContent = "Schedule";
        delBtn?.classList.add("hidden");
        document.getElementById("plan-method").value = "transplant";
        document.getElementById("plan-frost-offset").value = 14;
        document.getElementById("plan-indoor-weeks").value = 6;
        document.getElementById("plan-packets").value = 1;
        document.getElementById("plan-verified").checked = false;
      }
      unlockedHooks.onPlantingModalChange?.();
      updatePlantingStockHint();
      planModal.classList.add("open");
    };

    document.getElementById("plan-bed")?.addEventListener("change", () => unlockedHooks.onPlantingModalChange?.());
    document.getElementById("plan-seed")?.addEventListener("change", () => { unlockedHooks.onPlantingModalChange?.(); updatePlantingStockHint(); });
    document.getElementById("plan-packets")?.addEventListener("input", updatePlantingStockHint);
    document.getElementById("plan-verified")?.addEventListener("change", updatePlantingStockHint);
    document.getElementById("btn-add-planting")?.addEventListener("click", () => window.openPlantingModal(null));
    document.getElementById("btn-cancel-planting")?.addEventListener("click", () => { editingPlanId = null; planModal.classList.remove("open"); });
    document.getElementById("btn-delete-planting")?.addEventListener("click", () => {
      if (!editingPlanId) return;
      state.plantings = state.plantings.filter((p) => p.id !== editingPlanId);
      editingPlanId = null;
      planModal.classList.remove("open");
      saveAutosave();
      renderAll();
      setStatus("Deleted planting");
    });
    document.getElementById("btn-confirm-planting")?.addEventListener("click", () => {
      const bedId = document.getElementById("plan-bed").value;
      const seedId = document.getElementById("plan-seed").value;
      const method = document.getElementById("plan-method").value;
      const frostOffsetDays = Number(document.getElementById("plan-frost-offset").value) || 0;
      const indoorWeeks = Number(document.getElementById("plan-indoor-weeks").value) || 0;
      const packetsNeeded = Math.max(0, Number(document.getElementById("plan-packets").value) || 0);
      const verified = !!document.getElementById("plan-verified").checked;

      const existing = editingPlanId ? state.plantings.find((p) => p.id === editingPlanId) : null;
      if (existing) {
        const wasVerified = !!existing.verified;
        const oldSeed = state.seeds.find((s) => s.id === existing.seedId);
        const oldQty = existing.packetsNeeded !== undefined ? Number(existing.packetsNeeded) : 1;
        const newSeed = state.seeds.find((s) => s.id === seedId);
        if (wasVerified && oldSeed) {
          oldSeed.packets = Math.max(0, Number(oldSeed.packets || 0) + oldQty);
        }
        if (verified && newSeed) {
          newSeed.packets = Math.max(0, Number(newSeed.packets || 0) - packetsNeeded);
        }
        existing.bedId = bedId;
        existing.seedId = seedId;
        existing.method = method;
        existing.frostOffsetDays = frostOffsetDays;
        existing.indoorWeeks = indoorWeeks;
        existing.packetsNeeded = packetsNeeded;
        existing.verified = verified;
        if (verified && !existing.verifiedAt) existing.verifiedAt = new Date().toISOString().slice(0, 10);
        if (!verified) delete existing.verifiedAt;
      } else {
        if (verified) {
          const seed = state.seeds.find((s) => s.id === seedId);
          if (seed) seed.packets = Math.max(0, Number(seed.packets || 0) - packetsNeeded);
        }
        state.plantings.push({
          id: uid("plan"),
          bedId,
          seedId,
          method,
          frostOffsetDays,
          indoorWeeks,
          packetsNeeded,
          verified,
          ...(verified ? { verifiedAt: new Date().toISOString().slice(0, 10) } : {})
        });
      }
      editingPlanId = null;
      planModal.classList.remove("open");
      saveAutosave();
      renderAll();
    });

    document.getElementById("plan-view-crop")?.addEventListener("click", () => {
      planViewMode = "crop";
      renderPlan();
    });
    document.getElementById("plan-view-bed")?.addEventListener("click", () => {
      planViewMode = "bed";
      renderPlan();
    });
    document.getElementById("plan-field-filter")?.addEventListener("change", (e) => {
      planFieldFilter = e.target.value || "all";
      renderPlan();
    });
  }

  window.__StarlightFMSCore = {
    getState: () => state,
    setState: (next) => { state = next; saveAutosave(); renderAll(); },
    getSelectedBedId: () => selectedBedId,
    getActiveFieldId: () => activeFieldId,
    setActiveFieldId: (id) => { activeFieldId = id; renderAll(); },
    getActiveView: () => activeView,
    setActiveView: (v) => { activeView = v || "plan"; },
    setPlanFieldFilter: (id) => { planFieldFilter = id || "all"; renderPlan(); },
    getVisibleBeds,
    evaluateBedAttention,
    evaluateFieldAttention,
    openBedDrawer,
    closeBedDrawer,
    saveAutosave,
    renderAll,
    setStatus,
    uid,
    escapeHtml,
    computePlantingDates,
    isStockroomInStockOnly: () => Boolean(window.__StarlightFMSInStockOnly),
    registerRenderHook: (fn) => unlockedHooks.onRender.push(fn),
    registerDrawerHook: (fn) => unlockedHooks.onDrawerRender.push(fn),
    setPlantingWarningHook: (fn) => { unlockedHooks.onPlantingModalChange = fn; }
  };

  window.StarlightFMSPreview = {
    init() {
      setupModalsAndActions();
      syncSeasonInputs();
      renderAll();
      checkStartupState();
      setInterval(checkSaveReminder, 60000);
    }
  };
})();
