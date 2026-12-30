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
  let currentFileHandle = null;
  let currentFileName = null;
  const MAX_UNDO_HISTORY = 50;
  let undoStack = [];
  let redoStack = [];
  let lastSnapshotJson = null;
  let isApplyingHistory = false;
  let selectedBedId = null;
  let activeFieldId = "all";
  let activeView = "plan";
  let planViewMode = "crop";
  let planFieldFilter = "all";
  let openSeedModalFn = null;
  let logPlantingEventFn = null;
  const unlockedHooks = {
    onRender: [],
    onPlantingModalChange: null,
    onDrawerRender: [],
    onIpmAttention: null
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
      schemaVersion: 4,
      projectId: uid("proj"),
      sync: { processedDeltaIds: [], conflicts: [] },
      seasonStart: "2027-01-01",
      seasonEnd: "2027-12-31",
      anchorDate: "2027-04-20",
      anchorLabel: "Last frost",
      customActivityTypes: [],
      fields: [],
      beds: [],
      seeds: [],
      amendments: [],
      pesticides: [],
      supplies: [],
      plantings: [],
      ipmPlans: [],
      logs: [],
      harvests: [],
      packs: [],
      expirations: [],
      products: [],
      orders: []
    };
  }

  function uid(_prefix) {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = Math.random() * 16 | 0;
      return (c === "x" ? r : (r & 0x3 | 0x8)).toString(16);
    });
  }

  function addDays(isoDate, days) {
    if (!isoDate) return "";
    const d = new Date(isoDate + "T12:00:00");
    if (Number.isNaN(d.getTime())) return "";
    d.setDate(d.getDate() + Number(days || 0));
    return toIsoDate(d);
  }

  function diffDays(isoA, isoB) {
    if (!isoA || !isoB) return 0;
    const a = new Date(isoA + "T12:00:00");
    const b = new Date(isoB + "T12:00:00");
    if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0;
    return Math.round((b - a) / 86400000);
  }

  function todayIso() {
    return toIsoDate(new Date());
  }

  function formatUnit(qty, unit) {
    const u = (unit || "packet").trim() || "packet";
    if (u.toLowerCase() === "packet") {
      return Number(qty) === 1 ? "packet" : "packets";
    }
    return u;
  }

  function formatQtyUnit(qty, unit) {
    const n = Number(qty ?? 0);
    return `${n} ${formatUnit(n, unit)}`;
  }

  function loadFarm(rawState, { fileHandle = null, fileName = null, dirty = false } = {}) {
    let validated;
    try {
      validated = migrateFarmState(rawState);
    } catch (err) {
      alert(err.message);
      setStatus(err.message);
      return false;
    }
    state = validated;
    currentFileHandle = fileHandle || null;
    currentFileName = fileName || null;
    activeFieldId = "all";
    closeBedDrawer();
    isDirty = Boolean(dirty);
    setProjectLoaded(true);
    syncSeasonInputs();
    saveAutosave(false);
    resetHistory();
    renderAll();
    return true;
  }

  function hasDirectFileSaveSupport() {
    return typeof window.showSaveFilePicker === "function";
  }

  function syncSaveControls() {
    const canDirectSave = hasDirectFileSaveSupport();
    const hasTiedFile = canDirectSave
      ? !!(currentFileHandle && typeof currentFileHandle.createWritable === "function")
      : !!currentFileName;
    const saveItem = document.getElementById("btn-save-project");
    const saveIcon = document.getElementById("btn-save-icon");
    const saveAsItem = document.getElementById("btn-save-as-project");
    const unsavedDot = document.getElementById("save-unsaved-dot");
    const saveEnabled = hasLoadedProject && hasTiedFile;

    if (saveItem) {
      saveItem.disabled = !saveEnabled;
      saveItem.title = canDirectSave
        ? (hasTiedFile ? `Save to ${currentFileName || "file"}` : "No file yet — use Save As…")
        : (hasTiedFile ? `Downloads a new copy (${currentFileName})` : "No file yet — use Save As…");
    }
    if (saveAsItem) {
      saveAsItem.disabled = !hasLoadedProject;
    }
    if (saveIcon) {
      saveIcon.disabled = !saveEnabled;
      if (!hasLoadedProject) {
        saveIcon.title = "Save .slfms project";
      } else if (!canDirectSave) {
        saveIcon.title = "Downloads a new copy";
      } else if (hasTiedFile) {
        saveIcon.title = `Save to ${currentFileName || "file"} (Cmd/Ctrl+S)`;
      } else {
        saveIcon.title = "Save As… to link a file (Cmd/Ctrl+S)";
      }
    }
    if (unsavedDot) {
      unsavedDot.hidden = !(hasLoadedProject && isDirty);
    }
  }

  function syncUndoRedoButtons() {
    const btnUndo = document.getElementById("btn-undo");
    const btnRedo = document.getElementById("btn-redo");
    if (btnUndo) btnUndo.disabled = !hasLoadedProject || undoStack.length === 0;
    if (btnRedo) btnRedo.disabled = !hasLoadedProject || redoStack.length === 0;
  }

  const SYNC_COLLECTIONS = ["fields", "beds", "seeds", "amendments", "pesticides", "supplies", "products", "plantings", "ipmPlans", "logs", "harvests"];

  function stripSyncMeta(rec) {
    if (!rec || typeof rec !== "object") return rec;
    const copy = {};
    Object.keys(rec).sort().forEach((k) => {
      if (k !== "rev" && k !== "updatedAt") copy[k] = rec[k];
    });
    return copy;
  }

  function buildSyncIndex(target) {
    const idx = new Map();
    if (!target || typeof target !== "object") return idx;
    SYNC_COLLECTIONS.forEach((coll) => {
      const arr = Array.isArray(target[coll]) ? target[coll] : [];
      arr.forEach((rec) => {
        if (rec && rec.id) {
          idx.set(`${coll}:${rec.id}`, { sig: JSON.stringify(stripSyncMeta(rec)), rev: Number(rec.rev || 1) });
        }
      });
    });
    return idx;
  }

  function applySyncRevisions(target, prevStateObj = null) {
    if (!target || typeof target !== "object") return;
    if (!target.projectId) target.projectId = uid("proj");
    if (!target.sync || typeof target.sync !== "object") target.sync = { processedDeltaIds: [], conflicts: [] };
    if (!Array.isArray(target.sync.processedDeltaIds)) target.sync.processedDeltaIds = [];
    if (!Array.isArray(target.sync.conflicts)) target.sync.conflicts = [];
    const prevIdx = prevStateObj ? buildSyncIndex(prevStateObj) : null;
    const now = new Date().toISOString();
    SYNC_COLLECTIONS.forEach((coll) => {
      const arr = Array.isArray(target[coll]) ? target[coll] : [];
      arr.forEach((rec) => {
        if (!rec || typeof rec !== "object") return;
        if (!rec.id) rec.id = uid(coll);
        const curRev = Number.isInteger(rec.rev) && rec.rev >= 1 ? rec.rev : 0;
        if (!prevIdx) {
          if (!curRev) rec.rev = 1;
          if (!rec.updatedAt) rec.updatedAt = now;
          return;
        }
        const prev = prevIdx.get(`${coll}:${rec.id}`);
        if (!prev) {
          rec.rev = curRev || 1;
          if (!rec.updatedAt) rec.updatedAt = now;
        } else {
          const curSig = JSON.stringify(stripSyncMeta(rec));
          if (curSig !== prev.sig) {
            rec.rev = (prev.rev || curRev || 1) + 1;
            rec.updatedAt = now;
          } else if (!curRev) {
            rec.rev = prev.rev || 1;
          }
        }
      });
    });
  }

  function resetHistory() {
    applySyncRevisions(state, null);
    undoStack = [];
    redoStack = [];
    lastSnapshotJson = JSON.stringify(state);
    syncUndoRedoButtons();
  }

  function recordHistorySnapshot() {
    if (isApplyingHistory) return;
    let prevObj = null;
    if (lastSnapshotJson !== null) {
      try { prevObj = JSON.parse(lastSnapshotJson); } catch (_) { prevObj = null; }
    }
    applySyncRevisions(state, prevObj);
    const currentJson = JSON.stringify(state);
    if (lastSnapshotJson === null) {
      lastSnapshotJson = currentJson;
      syncUndoRedoButtons();
      return;
    }
    if (currentJson !== lastSnapshotJson) {
      undoStack.push(lastSnapshotJson);
      if (undoStack.length > MAX_UNDO_HISTORY) undoStack.shift();
      redoStack = [];
      lastSnapshotJson = currentJson;
      syncUndoRedoButtons();
    }
  }

  function performUndo() {
    if (!hasLoadedProject || undoStack.length === 0) return;
    const currentJson = JSON.stringify(state);
    const prevJson = undoStack.pop();
    redoStack.push(currentJson);
    isApplyingHistory = true;
    try {
      state = JSON.parse(prevJson);
      lastSnapshotJson = prevJson;
      saveAutosave(true);
      syncSeasonInputs();
      renderAll();
      setStatus("Undid last change");
    } finally {
      isApplyingHistory = false;
      syncUndoRedoButtons();
    }
  }

  function performRedo() {
    if (!hasLoadedProject || redoStack.length === 0) return;
    const currentJson = JSON.stringify(state);
    const nextJson = redoStack.pop();
    undoStack.push(currentJson);
    isApplyingHistory = true;
    try {
      state = JSON.parse(nextJson);
      lastSnapshotJson = nextJson;
      saveAutosave(true);
      syncSeasonInputs();
      renderAll();
      setStatus("Redid change");
    } finally {
      isApplyingHistory = false;
      syncUndoRedoButtons();
    }
  }

  const OLD_SCHEMA_MSG = "This farm was saved by an earlier beta of Starlight FMS and can't be opened. Please start a new farm.";
  const NEW_SCHEMA_MSG = "This farm needs a newer version of Starlight FMS.";

  function migrateFarmState(raw) {
    if (!raw || typeof raw !== "object" || raw.schemaVersion === undefined || raw.schemaVersion === null || Number(raw.schemaVersion) < 4) {
      throw new Error(OLD_SCHEMA_MSG);
    }
    if (Number(raw.schemaVersion) > 4) {
      throw new Error(NEW_SCHEMA_MSG);
    }
    const next = Object.assign(createEmptyState(), raw);
    next.schemaVersion = 4;
    if (!next.projectId) next.projectId = uid("proj");
    if (!next.sync || typeof next.sync !== "object") next.sync = { processedDeltaIds: [], conflicts: [] };
    if (!Array.isArray(next.sync.processedDeltaIds)) next.sync.processedDeltaIds = [];
    if (!Array.isArray(next.sync.conflicts)) next.sync.conflicts = [];
    next.fields = Array.isArray(next.fields) ? next.fields : [];
    next.beds = Array.isArray(next.beds) ? next.beds : [];
    next.seeds = Array.isArray(next.seeds) ? next.seeds : [];
    next.amendments = Array.isArray(next.amendments) ? next.amendments : [];
    next.pesticides = Array.isArray(next.pesticides) ? next.pesticides : [];
    next.supplies = Array.isArray(next.supplies) ? next.supplies : [];
    next.plantings = Array.isArray(next.plantings) ? next.plantings : [];
    next.ipmPlans = Array.isArray(next.ipmPlans) ? next.ipmPlans : [];
    next.logs = Array.isArray(next.logs) ? next.logs : [];
    next.harvests = Array.isArray(next.harvests) ? next.harvests : [];
    next.packs = Array.isArray(next.packs) ? next.packs : [];
    next.expirations = Array.isArray(next.expirations) ? next.expirations : [];
    next.products = Array.isArray(next.products) ? next.products : [];
    next.orders = Array.isArray(next.orders) ? next.orders : [];
    next.customActivityTypes = Array.isArray(next.customActivityTypes) ? next.customActivityTypes : [];

    next.plantings.forEach((p) => {
      if (!p.lifespan) p.lifespan = "annual";
      if (!p.plantingKind) p.plantingKind = "crop";
      if (!p.harvestStyle) p.harvestStyle = "repeated";
      if (p.curingDays === undefined || p.curingDays === null) p.curingDays = 0;
      if (p.terminatedDate === undefined) p.terminatedDate = "";
      if (p.terminateMethod === undefined) p.terminateMethod = "";
      if (p.completedDate === undefined) p.completedDate = "";
      if (p.copiedFromId === undefined) p.copiedFromId = "";
      if (typeof p.established !== "boolean") p.established = false;
      if (p.carriedFromSeason === undefined) p.carriedFromSeason = "";
      if (p.indoorDays === undefined) p.indoorDays = p.method === "transplant" ? 42 : 0;
      if (p.seasonsInGround === undefined || p.seasonsInGround === null || p.seasonsInGround === "") {
        p.seasonsInGround = "";
      } else {
        const sig = Math.floor(Number(p.seasonsInGround));
        p.seasonsInGround = Number.isFinite(sig) && sig >= 1 ? sig : "";
      }
    });

    next.harvests.forEach((h) => {
      if (typeof h.finalHarvest !== "boolean") h.finalHarvest = false;
      if (h.notes === undefined) h.notes = "";
    });

    next.seeds.forEach((seed) => {
      if (!seed.unit || !String(seed.unit).trim()) seed.unit = "packet";
    });

    return next;
  }

  function getPlantingEvents(planId) {
    return state.logs.filter((l) => l.plantingId === planId);
  }

  function getPlantingStageStatus(pl, refToday = null) {
    if (pl && pl.established) {
      const from = pl.carriedFromSeason ? ` (${pl.carriedFromSeason})` : "";
      return {
        indoorStage: null,
        outdoorStage: "established",
        hasStart: false,
        hasSow: false,
        hasPlantOut: true,
        established: true,
        badgeLabel: `Established${from}`,
        badgeClass: "badge-stage-planted"
      };
    }
    const today = refToday || todayIso();
    const { plantOut, indoorStart } = computePlantingDates(pl);
    const events = getPlantingEvents(pl.id);
    const hasStart = events.some((e) => e.stage === "start" || e.type === "start");
    const hasSow = events.some((e) => e.stage === "sow" || e.type === "sow");
    const hasPlantOut = events.some((e) => e.stage === "plantout" || e.type === "plantout");

    if (pl.method === "direct") {
      const stage = hasSow ? "logged" : (plantOut && plantOut < today ? "overdue" : "planned");
      const badgeLabel = hasSow ? "✓ Planted" : (stage === "overdue" ? "Overdue" : "Planned");
      const badgeClass = hasSow ? "badge-stage-planted" : (stage === "overdue" ? "badge-stage-overdue" : "badge-stage-planned");
      return { indoorStage: null, outdoorStage: stage, hasStart: false, hasSow, hasPlantOut: false, badgeLabel, badgeClass };
    }

    const indoorStage = hasStart ? "logged" : (indoorStart && indoorStart < today ? "overdue" : "planned");
    const outdoorStage = hasPlantOut ? "logged" : (plantOut && plantOut < today ? "overdue" : "planned");
    let badgeLabel = "Planned";
    let badgeClass = "badge-stage-planned";
    if (hasPlantOut) {
      badgeLabel = "✓ Planted";
      badgeClass = "badge-stage-planted";
    } else if (outdoorStage === "overdue" || indoorStage === "overdue") {
      badgeLabel = "Overdue";
      badgeClass = "badge-stage-overdue";
    } else if (hasStart) {
      badgeLabel = "Started";
      badgeClass = "badge-stage-started";
    }
    return { indoorStage, outdoorStage, hasStart, hasSow: false, hasPlantOut, badgeLabel, badgeClass };
  }

  function restorePlantingEventSeed(entry) {
    if (!entry) return;
    const deducted = Math.max(0, Number(entry.actualDeducted) || 0);
    if (deducted <= 0 || !entry.seedId) return;
    const seed = state.seeds.find((sd) => sd.id === entry.seedId);
    if (seed) {
      seed.packets = Math.max(0, Number((Number(seed.packets || 0) + deducted).toFixed(4)));
    }
  }

  const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function parseIsoNoon(iso) {
    if (!iso || typeof iso !== "string") return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
  }

  function toIsoDate(d) {
    const y = d.getFullYear();
    const mo = String(d.getMonth() + 1).padStart(2, "0");
    const da = String(d.getDate()).padStart(2, "0");
    return `${y}-${mo}-${da}`;
  }

  function addMonthsIso(iso, deltaMonths) {
    const d = parseIsoNoon(iso);
    if (!d) return iso || "";
    const targetDay = d.getDate();
    const base = new Date(d.getFullYear(), d.getMonth() + Number(deltaMonths || 0), 1, 12, 0, 0, 0);
    const maxDay = new Date(base.getFullYear(), base.getMonth() + 1, 0, 12, 0, 0, 0).getDate();
    base.setDate(Math.min(targetDay, maxDay));
    return toIsoDate(base);
  }

  function addYearsIso(iso, deltaYears) {
    const d = parseIsoNoon(iso);
    if (!d) return iso || "";
    const targetDay = d.getDate();
    const base = new Date(d.getFullYear() + Number(deltaYears || 0), d.getMonth(), 1, 12, 0, 0, 0);
    const maxDay = new Date(base.getFullYear(), base.getMonth() + 1, 0, 12, 0, 0, 0).getDate();
    base.setDate(Math.min(targetDay, maxDay));
    return toIsoDate(base);
  }

  function startOfMonthIso(iso) {
    const d = parseIsoNoon(iso);
    if (!d) return iso || "";
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
  }

  function endOfMonthIso(iso) {
    const d = parseIsoNoon(iso);
    if (!d) return iso || "";
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0, 12, 0, 0, 0);
    return toIsoDate(last);
  }

  function monthsBetween(startIso, endIso) {
    const s = parseIsoNoon(startIso);
    const e = parseIsoNoon(endIso);
    if (!s || !e || e < s) return [];
    const out = [];
    let cur = new Date(s.getFullYear(), s.getMonth(), 1, 12, 0, 0, 0);
    const endM = new Date(e.getFullYear(), e.getMonth(), 1, 12, 0, 0, 0);
    let safety = 0;
    while (cur <= endM && safety < 240) {
      const y = cur.getFullYear();
      const mIdx = cur.getMonth();
      const iso = `${y}-${String(mIdx + 1).padStart(2, "0")}-01`;
      const isYearStart = mIdx === 0;
      const shortYear = `'${String(y).slice(-2)}`;
      out.push({
        year: y,
        month: mIdx + 1,
        startIso: iso,
        label: MONTH_NAMES[mIdx],
        isYearStart,
        shortYear
      });
      cur = new Date(y, mIdx + 1, 1, 12, 0, 0, 0);
      safety++;
    }
    return out;
  }

  function dateRangePct(isoDate, rangeStart, rangeEnd) {
    const d = parseIsoNoon(isoDate);
    const s = parseIsoNoon(rangeStart);
    const e = parseIsoNoon(rangeEnd);
    if (!d || !s || !e) return 0;
    const span = e - s;
    if (span <= 0) return 0;
    return ((d - s) / span) * 100;
  }

  function computeGanttRange(s, view = "12m", extBefore = 0, extAfter = 0) {
    const yr = Number(s?.seasonYear || 2027);
    const anchor = s?.anchorDate || `${yr}-04-20`;
    let baseStart = `${yr}-01-01`;
    let baseEnd = `${yr}-12-31`;
    if (view === "season") {
      baseStart = startOfMonthIso(addMonthsIso(anchor, -2));
      baseEnd = endOfMonthIso(addMonthsIso(baseStart, 11));
    } else if (view === "multi") {
      baseStart = startOfMonthIso(addMonthsIso(anchor, -2));
      baseEnd = endOfMonthIso(addMonthsIso(baseStart, 23));
    }
    const before = Math.max(0, Math.floor(Number(extBefore) || 0));
    const after = Math.max(0, Math.floor(Number(extAfter) || 0));
    const rangeStart = before > 0 ? startOfMonthIso(addMonthsIso(baseStart, -before)) : baseStart;
    const rangeEnd = after > 0 ? endOfMonthIso(addMonthsIso(baseEnd, after)) : baseEnd;
    const monthCount = monthsBetween(rangeStart, rangeEnd).length || 12;
    return { rangeStart, rangeEnd, monthCount };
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
    syncSaveControls();
    syncUndoRedoButtons();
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
      recordHistorySnapshot();
      if (!isDirty) unsavedSinceAt = Date.now();
      isDirty = true;
    }
    try {
      localStorage.setItem(AUTOSAVE_KEY, JSON.stringify({ savedAt: Date.now(), isDirty, state }));
      const el = document.getElementById("autosave-status");
      if (el) el.textContent = `Autosaved ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
    } catch (_) {}
    syncSaveControls();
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
        if (!loadFarm(autosave.state, { fileHandle: null, fileName: null, dirty: true })) return;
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
          const savedName = hasSaved ? (lastSaved.filename || null) : null;
          if (!loadFarm(targetState, { fileHandle: null, fileName: savedName, dirty: false })) return;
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
      anchorDate: `${yr}-${hit[2]}`,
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
      const aLbl = state.anchorLabel || "Last frost";
      const aDate = state.anchorDate;
      frostEl.textContent = `${aLbl}: ${formatShortDate(aDate)} · End: ${formatShortDate(state.seasonEnd)}${estTag}`;
    }
  }

  let ganttZoom = "12m";
  let ganttExtendBefore = 0;
  let ganttExtendAfter = 0;
  let ganttExtendStep = 3;
  let ganttZoomedIn = false;

  function computePlantingDates(p, refState = null, rangeEndOverride = null) {
    const s = refState || state;
    const seed = (s.seeds || []).find((sd) => sd.id === p.seedId);
    const dtm = seed ? Number(seed.dtm || 60) : 60;
    const anchor = s.anchorDate || `${s.seasonYear || 2027}-04-20`;
    const events = (s.logs || []).filter((l) => l.plantingId === p.id);
    const plantedEv = events.find((e) => e.stage === "plantout" || e.type === "plantout" || e.stage === "sow" || e.type === "sow");
    const startedEv = events.find((e) => e.stage === "start" || e.type === "start");
    const plantOut = (plantedEv && plantedEv.date) ? plantedEv.date : addDays(anchor, Number(p.anchorOffsetDays || 0));
    const leadDays = Number(p.indoorDays || 0);
    const indoorStart = p.established
      ? ""
      : ((startedEv && startedEv.date) ? startedEv.date : ((p.method === "transplant" && leadDays > 0) ? addDays(plantOut, -leadDays) : ""));
    const isCover = p.plantingKind === "cover";
    if (isCover) {
      const endDate = p.terminatedDate || p.completedDate || addDays(plantOut, 60);
      return {
        plantOut,
        indoorStart,
        harvestStart: "",
        harvestEnd: endDate,
        barEnd: endDate,
        openEnded: false,
        harvestWindows: [],
        firstHarvestStart: "",
        seed,
        leadDays,
        isCover: true
      };
    }
    const curingDays = p.harvestStyle === "cured" ? Math.max(0, Number(p.curingDays || 0)) : 0;
    const firstHarvestStart = addDays(plantOut, dtm + curingDays);
    const harvestLen = p.harvestStyle === "once" ? 7 : 21;
    const seasonStart = s.seasonStart || `${s.seasonYear || 2027}-01-01`;
    const isMulti = p.lifespan === "perennial" || p.lifespan === "overwinter";
    const explicitEnd = p.terminatedDate || p.completedDate || "";
    const sigRaw = p.seasonsInGround;
    const sig = (sigRaw !== "" && sigRaw !== null && sigRaw !== undefined && Number.isFinite(Number(sigRaw)) && Number(sigRaw) >= 1)
      ? Math.floor(Number(sigRaw))
      : 0;

    let openEnded = false;
    let barEnd = "";
    const harvestWindows = [];

    if (!isMulti) {
      barEnd = explicitEnd || addDays(firstHarvestStart, harvestLen);
      const wEnd = explicitEnd && explicitEnd < addDays(firstHarvestStart, harvestLen) ? explicitEnd : addDays(firstHarvestStart, harvestLen);
      if (firstHarvestStart <= barEnd) {
        harvestWindows.push({ start: firstHarvestStart, end: wEnd >= firstHarvestStart ? wEnd : firstHarvestStart });
      }
      return {
        plantOut,
        indoorStart,
        harvestStart: firstHarvestStart,
        harvestEnd: barEnd,
        barEnd,
        openEnded: false,
        harvestWindows,
        firstHarvestStart,
        seed,
        leadDays,
        isCover: false
      };
    }

    // Perennial or overwinter: stays in the ground until terminated/completed,
    // end of seasonsInGround, or open-ended (right edge of chart with marker).
    if (explicitEnd) {
      barEnd = explicitEnd;
      openEnded = false;
    } else if (sig > 0) {
      barEnd = addDays(addYearsIso(plantOut, sig), -1);
      openEnded = false;
    } else {
      openEnded = true;
      const fallbackEnd = rangeEndOverride || addYearsIso(s.seasonEnd || `${s.seasonYear || 2027}-12-31`, 2);
      barEnd = fallbackEnd > firstHarvestStart ? fallbackEnd : addDays(firstHarvestStart, harvestLen);
    }

    // Recurring annual harvest windows from maturity until bar ends.
    let wStart = firstHarvestStart;
    let safety = 0;
    while (wStart && wStart <= barEnd && safety < 50) {
      const rawEnd = addDays(wStart, harvestLen);
      const wEnd = rawEnd > barEnd ? barEnd : rawEnd;
      harvestWindows.push({ start: wStart, end: wEnd >= wStart ? wEnd : wStart });
      wStart = addYearsIso(wStart, 1);
      safety++;
    }

    // Table's Est. Harvest column: next harvest window on or after seasonStart.
    let nextHarvest = "";
    const inSeason = harvestWindows.find((w) => w.start >= seasonStart);
    if (inSeason) {
      nextHarvest = inSeason.start;
    } else if (openEnded) {
      let cand = firstHarvestStart;
      let step = 0;
      while (cand && cand < seasonStart && step < 50) {
        cand = addYearsIso(cand, 1);
        step++;
      }
      nextHarvest = cand;
    } else {
      nextHarvest = firstHarvestStart;
    }

    return {
      plantOut,
      indoorStart,
      harvestStart: nextHarvest,
      harvestEnd: barEnd,
      barEnd,
      openEnded,
      harvestWindows,
      firstHarvestStart,
      seed,
      leadDays,
      isCover: false
    };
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
          const estTag = p.established ? ` <span class="badge badge-stage-planted" style="font-size:10px;padding:1px 5px;">Established${p.carriedFromSeason ? " · " + escapeHtml(String(p.carriedFromSeason)) : ""}</span>` : "";
          const dateLine = p.established
            ? `Established in ground · Harvest: ${harvestStart || "—"}`
            : `Out: ${plantOut} · Harvest: ${harvestStart || "—"}`;
          return `<div style="padding:6px 8px;border:1px solid var(--border-light);border-radius:6px;margin-bottom:6px;font-size:12.5px;">
            <strong>${escapeHtml(seed ? `${seed.crop} — ${seed.variety}` : "Crop")}</strong>${estTag}
            <div style="font-size:11px;color:var(--text-muted);">${dateLine}</div>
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
    let phIssueBed = null;
    let seedStockIssue = null;

    const plannedDemandBySeed = {};
    state.plantings.forEach((p) => {
      const qty = p.packetsNeeded !== undefined ? Number(p.packetsNeeded) : 1;
      if (qty > 0) plannedDemandBySeed[p.seedId] = (plannedDemandBySeed[p.seedId] || 0) + qty;
    });

    let ipmAlert = null;
    if (typeof unlockedHooks.onIpmAttention === "function") {
      try { ipmAlert = unlockedHooks.onIpmAttention(beds, state); } catch (_) {}
    }

    beds.forEach((b) => {
      if (b.lastWatered) {
        const dry = Math.floor((nowMs - new Date(b.lastWatered + "T12:00:00").getTime()) / dayMs);
        if (dry > maxDryDays) maxDryDays = dry;
      }
      const ph = Number(b.soilPH);
      if (ph && (ph < 6.0 || ph > 7.2) && !phIssueBed) phIssueBed = b.name;
      if (!seedStockIssue) {
        const badPlan = state.plantings.find((p) => {
          if (p.bedId !== b.id) return false;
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

    if (ipmAlert && ipmAlert.level === "red") {
      return { level: "red", label: "Needs Attention", reason: ipmAlert.reason || "IPM action needed", bedCount: beds.length, totalSqFt };
    }
    if (seedStockIssue) {
      return { level: "red", label: "Needs Attention", reason: `Insufficient seed stock for ${seedStockIssue}`, bedCount: beds.length, totalSqFt };
    }
    if (maxDryDays >= thresh.redDays) {
      return { level: "red", label: "Needs Attention", reason: `${maxDryDays}d since last watering`, bedCount: beds.length, totalSqFt };
    }
    if (ipmAlert && ipmAlert.level === "yellow") {
      return { level: "yellow", label: "Watch", reason: ipmAlert.reason || "IPM check due", bedCount: beds.length, totalSqFt };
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
      <thead><tr><th>Crop</th><th>Variety</th><th>Family</th><th>DTM</th><th>Qty on Hand</th><th>Status</th><th>Lot #</th></tr></thead>
      <tbody>
        ${seedsToShow.map((s) => {
          const pkts = Number(s.packets || 0);
          const unitStr = escapeHtml(formatUnit(pkts, s.unit || "packet"));
          const outBadge = pkts <= 0 ? ` <span class="badge badge-amber">Out of Stock</span>` : "";
          return `
          <tr class="stockroom-row-clickable" data-id="${s.id}" tabindex="0" role="button" title="Click to edit seed lot">
            <td><strong>${escapeHtml(s.crop)}</strong></td>
            <td>${escapeHtml(s.variety)}</td>
            <td>${escapeHtml(s.family)}</td>
            <td>${s.dtm} d</td>
            <td>${pkts} ${unitStr}${outBadge}</td>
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

    const year = Number(state.seasonYear || 2027);
    const { rangeStart, rangeEnd, monthCount } = computeGanttRange(state, ganttZoom, ganttExtendBefore, ganttExtendAfter);
    const months = monthsBetween(rangeStart, rangeEnd);
    const labelEveryOther = monthCount > 18;
    const todayIso = toIsoDate(new Date());
    const anchorDate = state.anchorDate || `${year}-04-20`;
    const anchorLabel = state.anchorLabel || "Last frost";
    const rawAnchorPct = dateRangePct(anchorDate, rangeStart, rangeEnd);
    const anchorInRange = rawAnchorPct >= 0 && rawAnchorPct <= 100;
    const rawTodayPct = dateRangePct(todayIso, rangeStart, rangeEnd);
    const todayInRange = rawTodayPct >= 0 && rawTodayPct <= 100;

    const buildBarPair = (p, idx, barText, tipPrefix) => {
      const dates = computePlantingDates(p, state, rangeEnd);
      const { plantOut, indoorStart, barEnd, openEnded, harvestWindows } = dates;
      const isCover = p.plantingKind === "cover";
      const isPerennial = p.lifespan === "perennial";
      const isOverwinter = p.lifespan === "overwinter";
      const isDone = Boolean(p.completedDate);
      const isEst = Boolean(p.established);
      const st = getPlantingStageStatus(p);
      const inCls = st.indoorStage ? `gantt-bar-stage-${st.indoorStage}` : "";
      const outCls = [
        isCover ? "gantt-bar-cover" : `gantt-bar-stage-${isEst ? "logged" : st.outdoorStage}`,
        isPerennial ? "gantt-bar-perennial" : "",
        isOverwinter ? "gantt-bar-overwinter" : "",
        isDone ? "gantt-bar-completed" : ""
      ].filter(Boolean).join(" ");
      const barTop = idx * 22 + 2;
      const inTop = idx * 22 + 5;

      let indoorHtml = "";
      if (indoorStart) {
        const rawIn = dateRangePct(indoorStart, rangeStart, rangeEnd);
        const rawOutForIn = dateRangePct(plantOut, rangeStart, rangeEnd);
        if (rawOutForIn > 0 && rawIn < 100) {
          const iLeft = Math.max(0, rawIn);
          const iRight = Math.min(100, rawOutForIn);
          if (iRight > iLeft) {
            indoorHtml = `<div class="gantt-bar-indoor ${inCls}" data-plan-id="${p.id}" style="top:${inTop}px;left:${iLeft}%;width:${Math.max(1.2, iRight - iLeft)}%;" title="Indoor Start: ${indoorStart} — ${st.indoorStage} (click to edit)">${st.indoorStage === "logged" ? "✓" : ""}</div>`;
          }
        }
      }

      const rawStart = dateRangePct(plantOut, rangeStart, rangeEnd);
      const rawEnd = openEnded ? 100 : dateRangePct(barEnd, rangeStart, rangeEnd);
      if (rawEnd < 0 || rawStart > 100) {
        return indoorHtml;
      }
      const clipLeft = rawStart < 0;
      const clipRight = openEnded || rawEnd > 100;
      const leftPct = Math.max(0, rawStart);
      const rightPct = Math.min(100, Math.max(rawStart + 0.5, rawEnd));
      const widthPct = Math.max(1.5, rightPct - leftPct);

      let harvestSegsHtml = "";
      if (!isCover && Array.isArray(harvestWindows) && harvestWindows.length) {
        harvestSegsHtml = harvestWindows.map((hw) => {
          const wS = dateRangePct(hw.start, rangeStart, rangeEnd);
          const wE = dateRangePct(hw.end, rangeStart, rangeEnd);
          if (wE < leftPct || wS > rightPct) return "";
          const cS = Math.max(leftPct, wS);
          const cE = Math.min(rightPct, Math.max(wS + 0.4, wE));
          const relL = ((cS - leftPct) / widthPct) * 100;
          const relW = Math.max(1.2, ((cE - cS) / widthPct) * 100);
          return `<span class="gantt-harvest-seg" style="left:${relL.toFixed(2)}%;width:${Math.min(100 - relL, relW).toFixed(2)}%;" title="Harvest window: ${escapeHtml(hw.start)} → ${escapeHtml(hw.end)}"></span>`;
        }).join("");
      }

      const clipCls = `${clipLeft ? " gantt-clip-left" : ""}${clipRight ? " gantt-clip-right" : ""}`;
      const clipLeftEl = clipLeft ? `<span class="gantt-clip-marker gantt-clip-marker-left" aria-hidden="true">◀</span>` : "";
      const clipRightEl = clipRight ? `<span class="gantt-clip-marker gantt-clip-marker-right" aria-hidden="true">▶</span>` : "";
      const termHtml = p.terminatedDate ? `<span class="gantt-term-marker" title="Terminated ${escapeHtml(p.terminatedDate)}"></span>` : "";
      const endLabel = openEnded ? "until removed" : barEnd;
      const lifeTag = isPerennial ? " [Perennial]" : (isOverwinter ? " [Overwinter]" : "");
      const tip = `${tipPrefix}${isEst ? " [Established]" : ""}${isCover ? " [Cover]" : ""}${lifeTag}${isDone ? " [Completed]" : ""}: ${plantOut} → ${endLabel} (click to edit)`;
      const icon = isEst ? " ★" : (st.outdoorStage === "logged" && !isCover ? " ✓" : "");
      return `${indoorHtml}<div class="gantt-bar ${outCls}${clipCls}" data-plan-id="${p.id}" style="top:${barTop}px;left:${leftPct}%;width:${widthPct}%;" title="${escapeHtml(tip)}">${harvestSegsHtml}${clipLeftEl}<span class="gantt-bar-label">${escapeHtml(barText)}${icon}</span>${termHtml}${clipRightEl}</div>`;
    };

    let rowsHtml = "";
    if (planViewMode === "bed") {
      const bedsWithPlantings = state.beds.filter((b) => visiblePlantings.some((p) => p.bedId === b.id));
      rowsHtml = bedsWithPlantings.map((bed) => {
        const field = state.fields.find((f) => f.id === bed.fieldId);
        const bedPlantings = visiblePlantings.filter((p) => p.bedId === bed.id);
        const trackH = Math.max(22, bedPlantings.length * 22);
        const barsHtml = bedPlantings.map((p, idx) => {
          const seed = state.seeds.find((sd) => sd.id === p.seedId);
          const cropLabel = seed ? seed.crop : "Crop";
          const tipPrefix = seed ? `${seed.crop} (${seed.variety})` : "Crop";
          return buildBarPair(p, idx, cropLabel, tipPrefix);
        }).join("");
        return `
          <div class="gantt-row">
            <div class="gantt-label-col"><strong>${escapeHtml(bed.name)}</strong><div style="font-size:11px;color:var(--text-muted);">${escapeHtml(field ? field.name : (bed.zone || "Plot"))}</div></div>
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
          const bedName = bed?.name || "Bed";
          return buildBarPair(p, idx, bedName, bedName);
        }).join("");
        return `
          <div class="gantt-row">
            <div class="gantt-label-col"><strong>${escapeHtml(seed ? `${seed.crop} (${seed.variety})` : "Crop")}</strong><div style="font-size:11px;color:var(--text-muted);">${escapeHtml(bedSummary)}</div></div>
            <div class="gantt-track" style="height:${trackH}px;">${barsHtml}</div>
          </div>
        `;
      }).join("");
    }

    const zoomToggleBtn = document.getElementById("gantt-zoom-toggle");
    if (zoomToggleBtn) {
      zoomToggleBtn.classList.toggle("active", ganttZoomedIn);
      zoomToggleBtn.setAttribute("aria-pressed", ganttZoomedIn ? "true" : "false");
    }

    const firstM = months[0];
    const lastM = months[months.length - 1];
    const rangeSummary = (firstM && lastM)
      ? `${firstM.label} ${firstM.year} – ${lastM.label} ${lastM.year} (${monthCount} mo)`
      : `${year}`;
    const stepOpts = [1, 2, 3, 6, 12].map((n) => `<option value="${n}"${n === ganttExtendStep ? " selected" : ""}>${n} mo</option>`).join("");
    const gridScalePct = ganttZoomedIn ? Math.max(100, Math.round((monthCount / 6) * 100)) : 100;
    // One column per month in the range, sized by its days, so labels line up with the bars.
    const monthCols = months.map((m) => `${new Date(m.year, m.month, 0).getDate()}fr`).join(" ") || "repeat(12, 1fr)";
    const monthsHtml = months.map((m, i) => {
      const showLbl = !labelEveryOther || (i % 2 === 0) || m.isYearStart;
      const text = showLbl ? (m.isYearStart ? (labelEveryOther ? String(m.year) : `${m.label} ${m.shortYear}`) : m.label) : "";
      const cls = m.isYearStart ? "gantt-month-year" : "";
      return `<span class="${cls}" title="${m.label} ${m.year}">${text}</span>`;
    }).join("");

    gantt.innerHTML = `
      <div class="gantt-controls">
        <span class="gantt-range-label">${escapeHtml(rangeSummary)}</span>
        <div class="gantt-extend-controls">
          <button type="button" class="gantt-extend-btn" data-gantt-extend="before" title="Extend timeline earlier">◀ −${ganttExtendStep}m</button>
          <select id="gantt-extend-step" class="gantt-extend-step" aria-label="Extend step in months">${stepOpts}</select>
          <button type="button" class="gantt-extend-btn" data-gantt-extend="after" title="Extend timeline later">+${ganttExtendStep}m ▶</button>
        </div>
      </div>
      <div class="gantt-scroll${ganttZoomedIn ? " zoomed" : ""}">
        <div class="gantt-grid-inner" style="width:${ganttZoomedIn ? `${gridScalePct}%` : "100%"};">
          <div class="gantt-row gantt-header-row">
            <div class="gantt-label-col" style="font-size:11px;font-weight:700;color:var(--text-muted);">${escapeHtml(ganttZoom.toUpperCase())} TIMELINE</div>
            <div class="gantt-months" style="position:relative;grid-template-columns:${monthCols};">
              ${monthsHtml}
              ${anchorInRange ? `<div class="gantt-anchor-line" style="left:${rawAnchorPct.toFixed(2)}%;"><span class="gantt-anchor-tag">${escapeHtml(anchorLabel)}</span></div>` : ""}
              ${todayInRange ? `<div class="gantt-today-line" style="left:${rawTodayPct.toFixed(2)}%;"><span class="gantt-today-tag">Today</span></div>` : ""}
            </div>
          </div>
          ${rowsHtml}
        </div>
      </div>
    `;

    gantt.querySelector("#gantt-extend-step")?.addEventListener("change", (ev) => {
      ganttExtendStep = Math.max(1, Number(ev.target.value) || 3);
      renderPlan();
    });
    gantt.querySelectorAll("[data-gantt-extend]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.dataset.ganttExtend === "before") ganttExtendBefore += ganttExtendStep;
        else ganttExtendAfter += ganttExtendStep;
        renderPlan();
      });
    });

    tbl.innerHTML = `
      <thead><tr><th>Bed</th><th>Crop &amp; Variety</th><th>Method</th><th>Seed Needed</th><th>Start Indoors</th><th>Plant Out</th><th>Est. Harvest</th><th>Status</th><th>Log</th></tr></thead>
      <tbody>
        ${visiblePlantings.map((p) => {
          const bed = state.beds.find((b) => b.id === p.bedId);
          const { plantOut, indoorStart, harvestStart, seed } = computePlantingDates(p);
          const packets = p.packetsNeeded !== undefined ? Number(p.packetsNeeded) : 1;
          const unitStr = escapeHtml(formatUnit(packets, seed?.unit || "packet"));
          const st = getPlantingStageStatus(p);
          const statusBadge = `<span class="badge ${st.badgeClass}">${st.badgeLabel}</span>`;
          const logBtns = p.established
            ? `<span style="font-size:11.5px;color:var(--text-muted);" title="Carried from ${escapeHtml(String(p.carriedFromSeason || "previous season"))} — already in the ground">In ground</span>`
            : (p.method === "direct"
                ? `<button type="button" class="btn-sm plan-row-log-btn" data-log-plan="${p.id}" data-log-stage="sow">${st.hasSow ? "Log Sow +" : "Log Sowing"}</button>`
                : `<button type="button" class="btn-sm plan-row-log-btn" data-log-plan="${p.id}" data-log-stage="start">${st.hasStart ? "Started ✓" : "Log Start"}</button> <button type="button" class="btn-sm plan-row-log-btn" data-log-plan="${p.id}" data-log-stage="plantout">${st.hasPlantOut ? "Planted ✓" : "Log Plant Out"}</button>`);
          return `
            <tr data-plan-id="${p.id}" title="Click to edit planting">
              <td><strong>${escapeHtml(bed?.name || "—")}</strong></td>
              <td>${escapeHtml(seed ? `${seed.crop} — ${seed.variety}` : "—")}</td>
              <td>${p.method === "transplant" ? "Transplant" : "Direct Sow"}</td>
              <td>${packets} ${unitStr}</td>
              <td>${indoorStart || "—"}</td>
              <td>${plantOut}</td>
              <td>${harvestStart}</td>
              <td>${statusBadge}</td>
              <td class="plan-log-cell" style="white-space:nowrap;">${logBtns}</td>
            </tr>
          `;
        }).join("")}
      </tbody>
    `;

    gantt.querySelectorAll(".gantt-bar[data-plan-id], .gantt-bar-indoor[data-plan-id]").forEach((bar) => {
      bar.addEventListener("click", () => window.openPlantingModal?.(bar.dataset.planId));
    });
    tbl.querySelectorAll(".plan-row-log-btn").forEach((btn) => {
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        window.openPlantingEventModal?.(btn.dataset.logPlan, btn.dataset.logStage);
      });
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
    const today = todayIso();
    const in14Iso = addDays(today, 14);
    let upcoming = 0;
    const usedSeedIds = new Set();
    state.plantings.forEach((p) => {
      usedSeedIds.add(p.seedId);
      const { plantOut, indoorStart } = computePlantingDates(p);
      if ((indoorStart && indoorStart >= today && indoorStart <= in14Iso) || (plantOut && plantOut >= today && plantOut <= in14Iso)) {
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
        <div class="summary-stat-label">Pest &amp; Weed Control</div>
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
    const pestPyganic = uid("pest"), pestBt = uid("pest");
    const supRowCover = uid("sup");

    state = {
      schema: "starlight-fms/v1",
      schemaVersion: 4,
      projectId: uid("proj"),
      sync: { processedDeltaIds: [], conflicts: [] },
      farmName: "Meadowbrook Homestead",
      seasonYear: 2027,
      seasonStart: "2027-01-01",
      seasonEnd: "2027-12-31",
      anchorDate: "2027-04-20",
      anchorLabel: "Last frost",
      farmZip: "26505",
      farmLat: 39.6300,
      farmLon: -79.9500,
      frostEstimated: false,
      locationEstimated: false,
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
        { id: pestPyganic, name: "PyGanic Botanical 1.4%", activeIngredient: "Pyrethrins", phiDays: 0, reiHours: 12, qty: 16, unit: "oz", minQty: 8, lotNumber: "IPM-271", omri: true, controls: ["insects"] },
        { id: pestBt, name: "Monterey B.t.", activeIngredient: "Bacillus thuringiensis", phiDays: 0, reiHours: 4, qty: 32, unit: "oz", minQty: 8, lotNumber: "IPM-274", omri: true, controls: ["insects"] }
      ],
      supplies: [
        { id: uid("sup"), name: "5/8\" Drip Tape (12\" emitter)", category: "Irrigation", qty: 1200, unit: "ft", minQty: 300, notes: "8 mil wall" },
        { id: uid("sup"), name: "72-Cell Propagation Trays", category: "Pots & Trays", qty: 24, unit: "trays", minQty: 10, notes: "Standard 1020" },
        { id: supRowCover, name: "Agribon AG-19 Row Cover", category: "Row Cover & Mulch", qty: 2, unit: "rolls", minQty: 1, notes: "83\" x 250 ft" }
      ],
      plantings: [
        { id: p1, bedId: b4, seedId: s1, method: "transplant", anchorOffsetDays: 0, indoorDays: 49 },
        { id: p2, bedId: b1, seedId: s2, method: "transplant", anchorOffsetDays: -14, indoorDays: 35 },
        { id: p3, bedId: b2, seedId: s3, method: "direct", anchorOffsetDays: -10, indoorDays: 0 },
        { id: p4, bedId: b3, seedId: s4, method: "transplant", anchorOffsetDays: -14, indoorDays: 28 },
        { id: p5, bedId: b3, seedId: s5, method: "direct", anchorOffsetDays: 20, indoorDays: 0 }
      ],
      ipmPlans: [
        {
          id: uid("ipm"),
          pest: "Flea beetles",
          kind: "insect",
          crops: ["Kale"],
          bedIds: [],
          before: "Light shot-hole damage on young spring brassicas before row cover went on.",
          threshold: "Type your own number from your Extension office or your records.",
          notes: "Keep edges of row cover buried after weeding.",
          steps: [
            { id: uid("ipms"), group: "prevent", what: "Row cover", item: { kind: "supply", id: supRowCover, name: "Agribon AG-19 Row Cover" }, qtyPerBed: 0.25, phiDays: 0, from: "plantout", date: "", offsetDays: 0, everyDays: 0 },
            { id: uid("ipms"), group: "scout", what: "Check leaf undersides and shot-hole feeding", item: null, qtyPerBed: 0, phiDays: 0, from: "plantout", date: "", offsetDays: 7, everyDays: 7 },
            { id: uid("ipms"), group: "treat", what: "PyGanic Botanical 1.4%", item: { kind: "pesticide", id: pestPyganic, name: "PyGanic Botanical 1.4%" }, qtyPerBed: 1, phiDays: 0, from: "anchor", date: "", offsetDays: 0, everyDays: 0 }
          ]
        },
        {
          id: uid("ipm"),
          pest: "Weeds in carrot bed",
          kind: "weed",
          crops: [],
          bedIds: [b2],
          before: "Fast annual weeds germinated ahead of carrots in Bed A2.",
          threshold: "Act while weeds are still in the cotyledon / white-thread stage.",
          notes: "Keep bed edge cultivated so weeds do not set seed.",
          steps: [
            { id: uid("ipms"), group: "prevent", what: "Stale seedbed", item: null, qtyPerBed: 0, phiDays: 0, from: "anchor", date: "", offsetDays: -14, everyDays: 0 },
            { id: uid("ipms"), group: "scout", what: "Walk Bed A2 for early weed flush", item: null, qtyPerBed: 0, phiDays: 0, from: "anchor", date: "", offsetDays: -5, everyDays: 7 },
            { id: uid("ipms"), group: "treat", what: "Shallow hoe and hand-weed between rows", item: null, qtyPerBed: 0, phiDays: 0, from: "anchor", date: "", offsetDays: 0, everyDays: 0 }
          ]
        }
      ],
      logs: [
        { id: uid("log"), bedId: b4, date: "2027-04-22", type: "input", omri: true, phiDays: 0, notes: "Compost tea drench at transplant" },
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
    currentFileHandle = null;
    currentFileName = null;
    isDirty = false;
    resetHistory();
    renderAll();
    setStatus("Loaded sample farm: Meadowbrook Homestead");
  }

  function defaultFarmFilename() {
    return `${(state.farmName || "starlight-farm").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.slfms`;
  }

  function downloadFarmCopy(filename, json) {
    const finalName = /\.(slfms|json)$/i.test(filename.trim()) ? filename.trim() : `${filename.trim()}.slfms`;
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = finalName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    currentFileName = finalName;
    isDirty = false;
    saveLastSavedSnapshot(finalName);
    saveAutosave(false);
    setStatus(`Saved ${finalName}`);
    return true;
  }

  async function saveProjectAs() {
    const json = JSON.stringify(state, null, 2);
    const suggested = currentFileName || defaultFarmFilename();
    if (typeof window.showSaveFilePicker === "function") {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: suggested,
          types: [{ description: "Starlight FMS Project", accept: { "application/json": [".slfms"] } }]
        });
        const writable = await handle.createWritable();
        await writable.write(json);
        await writable.close();
        currentFileHandle = handle;
        currentFileName = handle.name || suggested;
        isDirty = false;
        saveLastSavedSnapshot(currentFileName);
        saveAutosave(false);
        setStatus(`Saved ${currentFileName}`);
        return true;
      } catch (err) {
        if (err && err.name === "AbortError") return false;
        alert("Could not save farm project: " + err.message);
        return false;
      }
    }
    const fname = prompt("Save farm project file name:", suggested);
    if (!fname) return false;
    return downloadFarmCopy(fname, json);
  }

  async function saveProjectFile({ allowSaveAsFallback = false } = {}) {
    const json = JSON.stringify(state, null, 2);
    if (typeof window.showSaveFilePicker === "function") {
      if (currentFileHandle && typeof currentFileHandle.createWritable === "function") {
        try {
          if (currentFileHandle.queryPermission) {
            const q = await currentFileHandle.queryPermission({ mode: "readwrite" });
            if (q !== "granted" && currentFileHandle.requestPermission) {
              const req = await currentFileHandle.requestPermission({ mode: "readwrite" });
              if (req !== "granted") {
                setStatus("Save canceled — file permission denied.");
                return false;
              }
            }
          }
          const writable = await currentFileHandle.createWritable();
          await writable.write(json);
          await writable.close();
          isDirty = false;
          saveLastSavedSnapshot(currentFileName || currentFileHandle.name);
          saveAutosave(false);
          setStatus(`Saved ${currentFileName || currentFileHandle.name}`);
          return true;
        } catch (err) {
          if (err && err.name === "AbortError") return false;
          return saveProjectAs();
        }
      }
      return allowSaveAsFallback ? saveProjectAs() : false;
    }
    if (currentFileName) {
      return downloadFarmCopy(currentFileName, json);
    }
    return allowSaveAsFallback ? saveProjectAs() : false;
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

    const PRESET_ANCHOR_LABELS = ["Last frost", "Rains start"];
    const syncAnchorLabelUI = (prefix) => {
      const sel = document.getElementById(`${prefix}-anchor-label`);
      const wrap = document.getElementById(`${prefix}-anchor-custom-wrap`);
      if (wrap) wrap.classList.toggle("hidden", sel?.value !== "Custom");
    };
    const setAnchorLabelControls = (prefix, rawVal) => {
      const sel = document.getElementById(`${prefix}-anchor-label`);
      const customEl = document.getElementById(`${prefix}-anchor-custom`);
      const val = String(rawVal || "").trim() || "Last frost";
      if (!sel) return;
      if (PRESET_ANCHOR_LABELS.includes(val)) {
        sel.value = val;
        if (customEl) customEl.value = "";
      } else {
        sel.value = "Custom";
        if (customEl) customEl.value = val.slice(0, 30);
      }
      syncAnchorLabelUI(prefix);
    };
    const readAnchorLabelControls = (prefix) => {
      const selVal = document.getElementById(`${prefix}-anchor-label`)?.value || "Last frost";
      if (selVal === "Custom") {
        const customText = (document.getElementById(`${prefix}-anchor-custom`)?.value || "").trim().slice(0, 30);
        return customText || "Custom";
      }
      return selVal;
    };
    ["nf", "fs", "ns"].forEach((prefix) => {
      document.getElementById(`${prefix}-anchor-label`)?.addEventListener("change", () => syncAnchorLabelUI(prefix));
    });

    const openNewFarmModal = () => {
      nfFrostEst = false;
      nfLocEst = false;
      document.getElementById("nf-name").value = "";
      const defYr = new Date().getFullYear() || 2027;
      document.getElementById("nf-year").value = String(defYr);
      document.getElementById("nf-zip").value = "";
      setAnchorLabelControls("nf", "Last frost");
      document.getElementById("nf-anchor-date").value = `${defYr}-04-20`;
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
      document.getElementById(`${prefix}-anchor-date`).value = est.anchorDate;
      setAnchorLabelControls(prefix, "Last frost");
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
    ["nf-anchor-date"].forEach((id) => {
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
      next.anchorLabel = readAnchorLabelControls("nf");
      next.anchorDate = document.getElementById("nf-anchor-date").value || `${next.seasonYear}-04-20`;
      const latVal = document.getElementById("nf-lat").value;
      const lonVal = document.getElementById("nf-lon").value;
      next.farmLat = latVal !== "" ? Number(latVal) : "";
      next.farmLon = lonVal !== "" ? Number(lonVal) : "";
      next.frostEstimated = nfFrostEst;
      next.locationEstimated = nfLocEst;

      currentFileHandle = null;
      currentFileName = null;
      state = migrateFarmState(next);
      activeFieldId = "all";
      closeBedDrawer();
      resetHistory();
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
      setAnchorLabelControls("fs", state.anchorLabel || "Last frost");
      document.getElementById("fs-anchor-date").value = state.anchorDate || "";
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
    ["fs-anchor-date"].forEach((id) => {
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
      state.anchorLabel = readAnchorLabelControls("fs");
      state.anchorDate = document.getElementById("fs-anchor-date").value || `${state.seasonYear || 2027}-04-20`;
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
      const sStart = document.getElementById("ns-season-start");
      const sEnd = document.getElementById("ns-season-end");
      if (sStart) sStart.value = swapYr(nsSourceState.seasonStart) || `${nextYr}-01-01`;
      if (sEnd) sEnd.value = swapYr(nsSourceState.seasonEnd) || `${nextYr}-12-31`;
      setAnchorLabelControls("ns", nsSourceState.anchorLabel || "Last frost");
      document.getElementById("ns-anchor-date").value = swapYr(nsSourceState.anchorDate) || `${nextYr}-04-20`;
      const carryIpmCb = document.getElementById("ns-carry-ipm");
      if (carryIpmCb) carryIpmCb.checked = true;
      const sprayWarn = document.getElementById("ns-spray-records-warning");
      const sprayWarnText = document.getElementById("ns-spray-records-warning-text");
      const sprayCount = (nsSourceState.logs || []).filter((l) =>
        l && l.type === "pest_disease" && l.invKind === "pesticide" && l.ipm?.result !== "skipped"
      ).length;
      if (sprayWarn && sprayWarnText) {
        if (sprayCount > 0) {
          sprayWarnText.textContent = `This season has ${sprayCount} spray record(s) that won't carry into the new season. Export them first and keep your old .slfms farm file.`;
          sprayWarn.classList.remove("hidden");
        } else {
          sprayWarn.classList.add("hidden");
        }
      }
      newSeasonModal?.classList.add("open");
    };

    document.getElementById("btn-ns-export-spray")?.addEventListener("click", () => {
      window.StarlightFMSUnlocked?._ipm?.exportSprayRecordsCSV?.(nsSourceState || state);
    });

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
        const parsed = migrateFarmState(JSON.parse(await file.text()));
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
      next.seasonStart = document.getElementById("ns-season-start")?.value || `${next.seasonYear}-01-01`;
      next.seasonEnd = document.getElementById("ns-season-end")?.value || `${next.seasonYear}-12-31`;
      next.anchorLabel = readAnchorLabelControls("ns") || src.anchorLabel || "Last frost";
      next.anchorDate = document.getElementById("ns-anchor-date").value || `${next.seasonYear}-04-20`;
      next.customActivityTypes = JSON.parse(JSON.stringify(src.customActivityTypes || []));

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
      if (document.getElementById("ns-carry-fields")?.checked) {
        const carryAnnuals = Boolean(document.getElementById("ns-repeat-annuals")?.checked);
        const carryCovers = Boolean(document.getElementById("ns-repeat-covers")?.checked);
        const carried = [];
        const seenCopiedIds = new Set();
        const validBedIds = new Set((next.beds || []).map((b) => b.id));
        const validSeedIds = new Set((next.seeds || []).map((sd) => sd.id));

        (src.plantings || []).forEach((pl) => {
          if (!validBedIds.has(pl.bedId)) return;
          const isCover = pl.plantingKind === "cover";
          const isPerennial = pl.lifespan === "perennial";
          const isOverwinter = pl.lifespan === "overwinter";
          const isActive = !pl.terminatedDate && !pl.completedDate;

          // R16-4: Active perennial & unfinished overwinter carry as established with their logged dates
          if ((isPerennial || isOverwinter) && isActive) {
            const newPlanId = uid("plan");
            carried.push({
              ...JSON.parse(JSON.stringify(pl)),
              id: newPlanId,
              established: true,
              carriedFromSeason: src.seasonYear || "",
              completedDate: "",
              terminatedDate: "",
              terminateMethod: "",
              copiedFromId: pl.id
            });
            const srcEvs = (src.logs || []).filter((l) => l.plantingId === pl.id && (l.stage === "sow" || l.type === "sow" || l.stage === "plantout" || l.type === "plantout"));
            if (srcEvs.length) {
              srcEvs.forEach((ev) => {
                next.logs.push({
                  ...JSON.parse(JSON.stringify(ev)),
                  id: uid("log"),
                  plantingId: newPlanId,
                  requestedQty: 0,
                  actualDeducted: 0
                });
              });
            } else {
              const oldDates = computePlantingDates(pl, src);
              next.logs.push({
                id: uid("log"),
                bedId: pl.bedId,
                date: oldDates.plantOut,
                // A normal sow or plant-out event with no seed, so the log needs no extra type (Round 16 review).
                type: pl.method === "direct" ? "sow" : "plantout",
                stage: pl.method === "direct" ? "sow" : "plantout",
                plantingId: newPlanId,
                seedId: pl.seedId || "",
                unit: "",
                requestedQty: 0,
                actualDeducted: 0,
                phiDays: 0,
                omri: false,
                notes: `Carried from ${src.seasonYear || "previous season"}`
              });
            }
            seenCopiedIds.add(pl.id);
            return;
          }

          // R15-F1: Repeat last season's annual plantings / cover crops as fresh copies
          if (isCover && !carryCovers) return;
          if (!isCover && (isPerennial || isOverwinter)) return;
          if (!isCover && !carryAnnuals) return;
          if (seenCopiedIds.has(pl.id)) return;
          if (next.seeds.length && !validSeedIds.has(pl.seedId)) return;

          carried.push({
            id: uid("plan"),
            bedId: pl.bedId,
            seedId: pl.seedId,
            method: pl.method || "transplant",
            anchorOffsetDays: Number(pl.anchorOffsetDays || 0),
            indoorDays: Number(pl.indoorDays || 0),
            packetsNeeded: pl.packetsNeeded !== undefined ? pl.packetsNeeded : 1,
            lifespan: isCover ? (pl.lifespan || "annual") : "annual",
            plantingKind: pl.plantingKind || "crop",
            harvestStyle: pl.harvestStyle || "repeated",
            curingDays: Number(pl.curingDays || 0),
            terminatedDate: "",
            terminateMethod: "",
            completedDate: "",
            established: false,
            carriedFromSeason: "",
            copiedFromId: pl.id
          });
          seenCopiedIds.add(pl.id);
        });
        next.plantings = carried;
      }

      const carryFields = Boolean(document.getElementById("ns-carry-fields")?.checked);
      const carryStockroom = Boolean(document.getElementById("ns-carry-stockroom")?.checked);
      const carryIpm = Boolean(document.getElementById("ns-carry-ipm")?.checked);
      if (carryIpm && Array.isArray(src.ipmPlans)) {
        const oldYr = Number(src.seasonYear || next.seasonYear - 1);
        const yearDelta = next.seasonYear - oldYr;
        next.ipmPlans = src.ipmPlans.map((entry) => {
          const cloned = JSON.parse(JSON.stringify(entry));
          cloned.id = uid("ipm");
          const oldNotes = String(cloned.notes || "").trim();
          if (oldNotes) {
            const prefix = Number.isFinite(oldYr) ? `${oldYr}: ${oldNotes}` : oldNotes;
            cloned.before = cloned.before ? `${cloned.before}\n${prefix}` : prefix;
          }
          cloned.notes = "";
          if (!carryFields) {
            cloned.bedIds = [];
          }
          cloned.steps = (Array.isArray(cloned.steps) ? cloned.steps : []).map((st) => {
            const nextStep = { ...st, id: uid("ipms") };
            if (nextStep.from === "date" && /^\d{4}-\d{2}-\d{2}$/.test(nextStep.date || "")) {
              const yr = Number(nextStep.date.slice(0, 4)) + yearDelta;
              nextStep.date = `${yr}${nextStep.date.slice(4)}`;
            }
            if (!carryStockroom) {
              nextStep.item = null;
            }
            return nextStep;
          });
          return cloned;
        });
      }

      currentFileHandle = null;
      currentFileName = null;
      state = migrateFarmState(next);
      activeFieldId = "all";
      closeBedDrawer();
      resetHistory();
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

    document.getElementById("btn-save-project")?.addEventListener("click", () => saveProjectFile({ allowSaveAsFallback: false }));
    document.getElementById("btn-save-icon")?.addEventListener("click", () => saveProjectFile({ allowSaveAsFallback: false }));
    document.getElementById("btn-save-as-project")?.addEventListener("click", saveProjectAs);
    document.getElementById("btn-undo")?.addEventListener("click", performUndo);
    document.getElementById("btn-redo")?.addEventListener("click", performRedo);

    const fileMenuBtn = document.getElementById("btn-file-menu");
    const fileMenuDrop = document.getElementById("file-menu-dropdown");
    function closeFileMenu() {
      if (!fileMenuDrop || !fileMenuBtn) return;
      fileMenuDrop.hidden = true;
      fileMenuBtn.setAttribute("aria-expanded", "false");
    }
    fileMenuBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!fileMenuDrop) return;
      const nextHidden = !fileMenuDrop.hidden;
      fileMenuDrop.hidden = nextHidden;
      fileMenuBtn.setAttribute("aria-expanded", String(!nextHidden));
    });
    fileMenuDrop?.addEventListener("click", (e) => {
      if (e.target.closest(".file-menu-item")) closeFileMenu();
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".file-menu-wrap")) closeFileMenu();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && fileMenuDrop && !fileMenuDrop.hidden) {
        closeFileMenu();
        fileMenuBtn?.focus();
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (!mod || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "s" && !e.shiftKey) {
        if (!hasLoadedProject) return;
        e.preventDefault();
        saveProjectFile({ allowSaveAsFallback: true });
        return;
      }
      const el = document.activeElement;
      const inTextField = el && (
        el.tagName === "INPUT" ||
        el.tagName === "TEXTAREA" ||
        el.tagName === "SELECT" ||
        el.isContentEditable
      );
      if (inTextField) return;
      if (k === "z" && !e.shiftKey) {
        if (!hasLoadedProject || undoStack.length === 0) return;
        e.preventDefault();
        performUndo();
      } else if (k === "z" && e.shiftKey) {
        if (!hasLoadedProject || redoStack.length === 0) return;
        e.preventDefault();
        performRedo();
      }
    });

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
    document.getElementById("btn-open-project")?.addEventListener("click", async () => {
      if (typeof window.showOpenFilePicker === "function") {
        try {
          const [handle] = await window.showOpenFilePicker({
            types: [{ description: "Starlight FMS Project (.slfms)", accept: { "application/json": [".slfms", ".json"] } }],
            multiple: false
          });
          if (!handle) return;
          const file = await handle.getFile();
          let parsed;
          try {
            parsed = migrateFarmState(JSON.parse(await file.text()));
          } catch (schemaErr) {
            alert(schemaErr.message);
            setStatus(schemaErr.message);
            return;
          }
          state = parsed;
          currentFileHandle = handle;
          currentFileName = handle.name || file.name;
          activeFieldId = "all";
          document.getElementById("welcome-modal")?.classList.remove("open");
          document.getElementById("autosave-recovery-modal")?.classList.remove("open");
          setProjectLoaded(true);
          syncSeasonInputs();
          saveLastSavedSnapshot(currentFileName);
          isDirty = false;
          saveAutosave(false);
          resetHistory();
          renderAll();
          setStatus(`Opened ${currentFileName}`);
          return;
        } catch (err) {
          if (err && err.name === "AbortError") return;
        }
      }
      openInput?.click();
    });
    openInput?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        state = migrateFarmState(JSON.parse(await file.text()));
        activeFieldId = "all";
        document.getElementById("welcome-modal")?.classList.remove("open");
        document.getElementById("autosave-recovery-modal")?.classList.remove("open");
        setProjectLoaded(true);
        syncSeasonInputs();
        currentFileHandle = null;
        currentFileName = file.name;
        saveLastSavedSnapshot(file.name);
        isDirty = false;
        saveAutosave(false);
        resetHistory();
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

    const SEED_UNIT_OPTIONS = ["packet", "seeds", "g", "oz", "lb"];
    function syncSeedUnitOther() {
      const sel = document.getElementById("seed-unit");
      const wrap = document.getElementById("seed-unit-other-wrap");
      if (!sel || !wrap) return;
      wrap.classList.toggle("hidden", sel.value !== "__other__");
    }
    document.getElementById("seed-unit")?.addEventListener("change", syncSeedUnitOther);

    let editingSeedId = null;
    function openSeedModal(seedId = null) {
      const existing = seedId ? state.seeds.find((s) => s.id === seedId) : null;
      editingSeedId = existing ? existing.id : null;
      const titleEl = document.getElementById("seed-modal-title");
      const confirmBtn = document.getElementById("btn-confirm-seed");
      const delBtn = document.getElementById("btn-delete-seed");
      const unitSel = document.getElementById("seed-unit");
      const unitOther = document.getElementById("seed-unit-other");
      if (existing) {
        if (titleEl) titleEl.textContent = "Edit Seed Lot";
        if (confirmBtn) confirmBtn.textContent = "Save Changes";
        delBtn?.classList.remove("hidden");
        document.getElementById("seed-crop").value = existing.crop || "";
        document.getElementById("seed-variety").value = existing.variety || "";
        document.getElementById("seed-family").value = existing.family || "Solanaceae";
        document.getElementById("seed-dtm").value = existing.dtm ?? 65;
        document.getElementById("seed-packets").value = existing.packets ?? 0;
        const u = existing.unit || "packet";
        if (SEED_UNIT_OPTIONS.includes(u)) {
          if (unitSel) unitSel.value = u;
          if (unitOther) unitOther.value = "";
        } else {
          if (unitSel) unitSel.value = "__other__";
          if (unitOther) unitOther.value = u;
        }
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
        if (unitSel) unitSel.value = "packet";
        if (unitOther) unitOther.value = "";
        document.getElementById("seed-lot").value = "";
        document.getElementById("seed-organic").checked = true;
      }
      syncSeedUnitOther();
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
      const selUnit = document.getElementById("seed-unit")?.value || "packet";
      const unit = selUnit === "__other__"
        ? (document.getElementById("seed-unit-other")?.value.trim().slice(0, 20) || "unit")
        : selUnit;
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
        existing.unit = unit;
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
          unit,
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
      const unitLabelEl = document.getElementById("plan-seed-unit-label");
      const sid = document.getElementById("plan-seed")?.value;
      const seed = state.seeds.find((s) => s.id === sid);
      const unit = seed?.unit || "packet";
      if (unitLabelEl) unitLabelEl.textContent = `(${unit})`;
      if (!hintEl) return;
      if (!seed) { hintEl.textContent = ""; return; }
      const qty = Math.max(0, Number(document.getElementById("plan-packets")?.value) || 0);
      const onHand = Number(seed.packets || 0);
      const otherPlanned = state.plantings.reduce((sum, p) => {
        if (p.id === editingPlanId || p.seedId !== sid) return sum;
        const st = getPlantingStageStatus(p);
        if (p.method === "direct" ? st.hasSow : (st.hasStart || st.hasPlantOut)) return sum;
        return sum + (p.packetsNeeded !== undefined ? Number(p.packetsNeeded) : 1);
      }, 0);
      const existing = editingPlanId ? state.plantings.find((p) => p.id === editingPlanId) : null;
      const existingSt = existing ? getPlantingStageStatus(existing) : null;
      const existingSeedLogged = existing && (existing.method === "direct" ? existingSt.hasSow : (existingSt.hasStart || existingSt.hasPlantOut));
      const selfQty = existingSeedLogged ? 0 : qty;
      const totalNeeded = otherPlanned + selfQty;
      if (totalNeeded > onHand) {
        hintEl.style.color = "#b45309";
        hintEl.textContent = `Heads up: ${formatQtyUnit(onHand, unit)} on hand; ${formatQtyUnit(totalNeeded, unit)} needed across planned plantings (planning doesn't change stock).`;
      } else {
        hintEl.style.color = "var(--text-muted)";
        hintEl.textContent = `Stockroom: ${formatQtyUnit(onHand, unit)} on hand (${seed.crop} — ${seed.variety}). Planning doesn't change stock.`;
      }
    }

    function syncPlanIndoorVisibility() {
      const method = document.getElementById("plan-method")?.value || "transplant";
      const row = document.getElementById("plan-indoor-row");
      if (row) row.classList.toggle("hidden", method !== "transplant");
    }

    function syncPlanDatesFromOffset() {
      const offsetEl = document.getElementById("plan-anchor-offset");
      const pDateEl = document.getElementById("plan-planting-date");
      const iDaysEl = document.getElementById("plan-indoor-days");
      const sDateEl = document.getElementById("plan-start-date");
      const offset = Math.max(-365, Math.min(365, Number(offsetEl?.value) || 0));
      const pDate = addDays(state.anchorDate, offset);
      if (pDateEl && pDate) pDateEl.value = pDate;
      const lead = Math.max(0, Math.min(365, Number(iDaysEl?.value) || 0));
      if (sDateEl && pDate) sDateEl.value = addDays(pDate, -lead);
    }

    function syncPlanOffsetFromPlantingDate() {
      const offsetEl = document.getElementById("plan-anchor-offset");
      const pDateEl = document.getElementById("plan-planting-date");
      const iDaysEl = document.getElementById("plan-indoor-days");
      const sDateEl = document.getElementById("plan-start-date");
      if (!pDateEl?.value) return;
      const offset = Math.max(-365, Math.min(365, diffDays(state.anchorDate, pDateEl.value)));
      if (offsetEl) offsetEl.value = offset;
      const lead = Math.max(0, Math.min(365, Number(iDaysEl?.value) || 0));
      if (sDateEl) sDateEl.value = addDays(pDateEl.value, -lead);
    }

    function syncPlanStartDateFromLeadDays() {
      const pDateEl = document.getElementById("plan-planting-date");
      const iDaysEl = document.getElementById("plan-indoor-days");
      const sDateEl = document.getElementById("plan-start-date");
      if (!pDateEl?.value || !sDateEl) return;
      const lead = Math.max(0, Math.min(365, Number(iDaysEl?.value) || 0));
      sDateEl.value = addDays(pDateEl.value, -lead);
    }

    function syncPlanLeadDaysFromStartDate() {
      const pDateEl = document.getElementById("plan-planting-date");
      const iDaysEl = document.getElementById("plan-indoor-days");
      const sDateEl = document.getElementById("plan-start-date");
      if (!pDateEl?.value || !sDateEl?.value || !iDaysEl) return;
      const lead = Math.max(0, Math.min(365, diffDays(sDateEl.value, pDateEl.value)));
      iDaysEl.value = lead;
    }

    window.openPlantingModal = function openPlantingModal(planId = null) {
      if (!state.beds.length || !state.seeds.length) return alert("Add at least one bed and one seed lot first (or load Sample Data).");
      document.getElementById("plan-bed").innerHTML = state.beds.map((b) => `<option value="${b.id}">${escapeHtml(b.name)} (${escapeHtml(b.zone)})</option>`).join("");
      document.getElementById("plan-seed").innerHTML = state.seeds.map((s) => `<option value="${s.id}">${escapeHtml(s.crop)} — ${escapeHtml(s.variety)} (${s.dtm}d, ${Number(s.packets || 0)} ${escapeHtml(s.unit || "packet")})</option>`).join("");
      const titleEl = document.getElementById("plan-modal-title");
      const confirmBtn = document.getElementById("btn-confirm-planting");
      const delBtn = document.getElementById("btn-delete-planting");
      const logRow = document.getElementById("plan-log-buttons-row");
      const btnLogSow = document.getElementById("btn-plan-log-sow");
      const btnLogStart = document.getElementById("btn-plan-log-start");
      const btnLogOut = document.getElementById("btn-plan-log-plantout");
      const existing = planId ? state.plantings.find((p) => p.id === planId) : null;
      if (existing) {
        editingPlanId = existing.id;
        if (titleEl) titleEl.textContent = "Edit Planting";
        if (confirmBtn) confirmBtn.textContent = "Save Changes";
        delBtn?.classList.remove("hidden");
        document.getElementById("plan-bed").value = existing.bedId;
        document.getElementById("plan-seed").value = existing.seedId;
        document.getElementById("plan-method").value = existing.method || "transplant";
        document.getElementById("plan-anchor-offset").value = existing.anchorOffsetDays ?? 14;
        document.getElementById("plan-indoor-days").value = existing.indoorDays ?? 0;
        document.getElementById("plan-packets").value = existing.packetsNeeded !== undefined ? existing.packetsNeeded : 1;
        document.getElementById("plan-lifespan").value = existing.lifespan || "annual";
        const sigEl = document.getElementById("plan-seasons-in-ground");
        if (sigEl) sigEl.value = existing.seasonsInGround !== undefined && existing.seasonsInGround !== null ? String(existing.seasonsInGround) : "";
        document.getElementById("plan-kind").value = existing.plantingKind || "crop";
        document.getElementById("plan-harvest-style").value = existing.harvestStyle || "repeated";
        document.getElementById("plan-curing-days").value = existing.curingDays || 0;
        document.getElementById("plan-terminated-date").value = existing.terminatedDate || "";
        document.getElementById("plan-terminate-method").value = existing.terminateMethod || "";
        if (logRow) {
          if (existing.established) {
            logRow.classList.add("hidden");
          } else {
            logRow.classList.remove("hidden");
            const isDirect = existing.method === "direct";
            btnLogSow?.classList.toggle("hidden", !isDirect);
            btnLogStart?.classList.toggle("hidden", isDirect);
            btnLogOut?.classList.toggle("hidden", isDirect);
          }
        }
      } else {
        editingPlanId = null;
        if (titleEl) titleEl.textContent = "Schedule Planting";
        if (confirmBtn) confirmBtn.textContent = "Schedule";
        delBtn?.classList.add("hidden");
        if (logRow) logRow.classList.add("hidden");
        document.getElementById("plan-method").value = "transplant";
        document.getElementById("plan-anchor-offset").value = 14;
        document.getElementById("plan-indoor-days").value = 42;
        document.getElementById("plan-packets").value = 1;
        document.getElementById("plan-lifespan").value = "annual";
        const sigEl = document.getElementById("plan-seasons-in-ground");
        if (sigEl) sigEl.value = "";
        document.getElementById("plan-kind").value = "crop";
        document.getElementById("plan-harvest-style").value = "repeated";
        document.getElementById("plan-curing-days").value = 0;
        document.getElementById("plan-terminated-date").value = "";
        document.getElementById("plan-terminate-method").value = "";
      }
      renderPlanLoggedEvents(editingPlanId);
      syncPlanIndoorVisibility();
      syncPlanDatesFromOffset();
      document.getElementById("plan-lifespan")?.dispatchEvent(new Event("change"));
      unlockedHooks.onPlantingModalChange?.();
      updatePlantingStockHint();
      planModal.classList.add("open");
    };

    function renderPlanLoggedEvents(planId) {
      const wrap = document.getElementById("plan-logged-events-wrap");
      const listEl = document.getElementById("plan-logged-events-list");
      if (!wrap || !listEl) return;
      if (!planId) {
        wrap.classList.add("hidden");
        listEl.innerHTML = "";
        return;
      }
      const events = getPlantingEvents(planId);
      if (!events.length) {
        wrap.classList.add("hidden");
        listEl.innerHTML = "";
        return;
      }
      const stageLabels = { start: "Seeds Started", sow: "Sowing", plantout: "Planted Out" };
      wrap.classList.remove("hidden");
      listEl.innerHTML = events.map((ev) => {
        const lbl = stageLabels[ev.stage || ev.type] || ev.stage || ev.type;
        const usesSeed = ev.stage === "start" || ev.stage === "sow" || ev.type === "start" || ev.type === "sow";
        const amtText = usesSeed
          ? ` · ${escapeHtml(formatQtyUnit(ev.actualDeducted ?? 0, ev.unit || "packet"))}`
          : "";
        return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:3px 0;border-bottom:1px solid var(--border-light,#e2e8f0);">
          <span><strong>${escapeHtml(lbl)}</strong> · ${escapeHtml(ev.date || "")}${amtText}</span>
          <button type="button" class="btn-sm danger plan-remove-evt-btn" data-evt-id="${escapeHtml(ev.id)}" style="padding:2px 7px;font-size:11px;">Remove</button>
        </div>`;
      }).join("");
      listEl.querySelectorAll(".plan-remove-evt-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const evtId = btn.dataset.evtId;
          const ev = state.logs.find((l) => l.id === evtId);
          if (!ev) return;
          const usesSeed = ev.stage === "start" || ev.stage === "sow" || ev.type === "start" || ev.type === "sow";
          const restoreMsg = usesSeed && Number(ev.actualDeducted || 0) > 0
            ? ` and restore ${formatQtyUnit(ev.actualDeducted, ev.unit || "packet")} to stock`
            : "";
          if (!confirm(`Remove this logged event (${ev.date || ""})${restoreMsg}?`)) return;
          if (usesSeed) restorePlantingEventSeed(ev);
          state.logs = state.logs.filter((l) => l.id !== evtId);
          saveAutosave();
          renderAll();
          renderPlanLoggedEvents(planId);
          updatePlantingStockHint();
          setStatus("Removed logged planting event");
        });
      });
    }

    document.getElementById("plan-bed")?.addEventListener("change", () => unlockedHooks.onPlantingModalChange?.());
    document.getElementById("plan-seed")?.addEventListener("change", () => { unlockedHooks.onPlantingModalChange?.(); updatePlantingStockHint(); });
    document.getElementById("plan-method")?.addEventListener("change", () => {
      syncPlanIndoorVisibility();
      const logRow = document.getElementById("plan-log-buttons-row");
      if (editingPlanId && logRow && !logRow.classList.contains("hidden")) {
        const isDirect = document.getElementById("plan-method").value === "direct";
        document.getElementById("btn-plan-log-sow")?.classList.toggle("hidden", !isDirect);
        document.getElementById("btn-plan-log-start")?.classList.toggle("hidden", isDirect);
        document.getElementById("btn-plan-log-plantout")?.classList.toggle("hidden", isDirect);
      }
    });
    document.getElementById("plan-anchor-offset")?.addEventListener("input", syncPlanDatesFromOffset);
    document.getElementById("plan-planting-date")?.addEventListener("change", syncPlanOffsetFromPlantingDate);
    document.getElementById("plan-indoor-days")?.addEventListener("input", syncPlanStartDateFromLeadDays);
    document.getElementById("plan-start-date")?.addEventListener("change", syncPlanLeadDaysFromStartDate);
    document.getElementById("plan-packets")?.addEventListener("input", updatePlantingStockHint);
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
      const anchorOffsetDays = Math.max(-365, Math.min(365, Number(document.getElementById("plan-anchor-offset").value) || 0));
      const indoorDays = method === "transplant" ? Math.max(0, Math.min(365, Number(document.getElementById("plan-indoor-days").value) || 0)) : 0;
      const packetsNeeded = Math.max(0, Number(document.getElementById("plan-packets").value) || 0);
      const lifespan = document.getElementById("plan-lifespan")?.value || "annual";
      const rawSig = document.getElementById("plan-seasons-in-ground")?.value ?? "";
      const parsedSig = Math.floor(Number(rawSig));
      const seasonsInGround = (lifespan === "perennial" || lifespan === "overwinter") && rawSig !== "" && Number.isFinite(parsedSig) && parsedSig >= 1 ? parsedSig : "";
      const plantingKind = document.getElementById("plan-kind")?.value || "crop";
      const harvestStyle = document.getElementById("plan-harvest-style")?.value || "repeated";
      const curingDays = harvestStyle === "cured" ? Math.max(0, Number(document.getElementById("plan-curing-days")?.value) || 0) : 0;
      const terminatedDate = document.getElementById("plan-terminated-date")?.value || "";
      const terminateMethod = document.getElementById("plan-terminate-method")?.value || "";

      const existing = editingPlanId ? state.plantings.find((p) => p.id === editingPlanId) : null;
      if (existing) {
        existing.bedId = bedId;
        existing.seedId = seedId;
        existing.method = method;
        existing.anchorOffsetDays = anchorOffsetDays;
        existing.indoorDays = indoorDays;
        existing.packetsNeeded = packetsNeeded;
        existing.lifespan = lifespan;
        existing.seasonsInGround = seasonsInGround;
        existing.plantingKind = plantingKind;
        existing.harvestStyle = harvestStyle;
        existing.curingDays = curingDays;
        existing.terminatedDate = terminatedDate;
        existing.terminateMethod = terminateMethod;
      } else {
        state.plantings.push({
          id: uid("plan"),
          bedId,
          seedId,
          method,
          anchorOffsetDays,
          indoorDays,
          packetsNeeded,
          lifespan,
          seasonsInGround,
          plantingKind,
          harvestStyle,
          curingDays,
          terminatedDate,
          terminateMethod,
          completedDate: "",
          copiedFromId: ""
        });
      }
      editingPlanId = null;
      planModal.classList.remove("open");
      saveAutosave();
      renderAll();
    });

    // Planting Event Log Modal (R13-3, R13-4 — works in Preview & Unlocked)
    const peModal = document.getElementById("planting-event-modal");
    let activePePlanId = null;
    let activePeStage = "sow";
    const PE_LABELS = { sow: "Log Sowing", start: "Log Seeds Started", plantout: "Log Planted Out" };

    function logPlantingEvent({ plantingId, stage, date, bedId, seedId, requestedQty, notes }) {
      return logPlantingEventImpl({ plantingId, stage, date, bedId, seedId, requestedQty, notes });
    }
    logPlantingEventFn = logPlantingEvent;
    function logPlantingEventImpl({ plantingId, stage, date, bedId, seedId, requestedQty, notes }) {
      const targetPlan = plantingId ? state.plantings.find((p) => p.id === plantingId) : null;
      if (targetPlan && targetPlan.established && (stage === "sow" || stage === "start" || stage === "plantout")) {
        setStatus("Established planting is already in the ground — no seed deducted.");
        return false;
      }
      const usesSeed = stage === "sow" || stage === "start";
      let actualDeducted = 0;
      let unit = "packet";
      const reqAmt = usesSeed ? Math.max(0, Number(requestedQty) || 0) : 0;
      if (usesSeed && seedId) {
        const seed = state.seeds.find((sd) => sd.id === seedId);
        if (seed) {
          unit = seed.unit || "packet";
          const onHand = Math.max(0, Number(seed.packets || 0));
          if (reqAmt > onHand) {
            const ok = window.confirm(`Only ${formatQtyUnit(onHand, unit)} on hand; this uses ${formatQtyUnit(reqAmt, unit)}. Log it anyway?`);
            if (!ok) return false;
            actualDeducted = onHand;
            seed.packets = 0;
          } else {
            actualDeducted = reqAmt;
            seed.packets = Math.max(0, Number((onHand - reqAmt).toFixed(4)));
          }
        }
      }
      state.logs.push({
        id: uid("log"),
        bedId: bedId || "",
        date: date || todayIso(),
        type: stage,
        stage,
        plantingId: plantingId || "",
        seedId: usesSeed ? (seedId || "") : "",
        unit,
        requestedQty: reqAmt,
        actualDeducted,
        phiDays: 0,
        omri: false,
        notes: (notes || "").trim()
      });
      saveAutosave();
      renderAll();
      return true;
    }

    function updatePeSeedNote() {
      const noteEl = document.getElementById("pe-stock-note");
      const unitEl = document.getElementById("pe-unit-label");
      const sid = document.getElementById("pe-seed")?.value;
      const seed = state.seeds.find((sd) => sd.id === sid);
      const unit = seed?.unit || "packet";
      if (unitEl) unitEl.textContent = `(${unit})`;
      if (!noteEl) return;
      if (activePeStage === "plantout") {
        noteEl.style.color = "var(--text-muted)";
        noteEl.textContent = "Planting out does not deduct seed from stock.";
        return;
      }
      if (!seed) { noteEl.textContent = ""; return; }
      const onHand = Math.max(0, Number(seed.packets || 0));
      const amt = Math.max(0, Number(document.getElementById("pe-amount")?.value) || 0);
      if (amt > onHand) {
        noteEl.style.color = "#b91c1c";
        noteEl.textContent = `Only ${formatQtyUnit(onHand, unit)} on hand; logging ${formatQtyUnit(amt, unit)} will deduct ${formatQtyUnit(onHand, unit)} and stop at 0.`;
      } else {
        noteEl.style.color = "var(--text-muted)";
        noteEl.textContent = `Stockroom: ${formatQtyUnit(onHand, unit)} on hand.`;
      }
    }

    window.openPlantingEventModal = function openPlantingEventModal(planId, stage) {
      const pl = state.plantings.find((p) => p.id === planId);
      if (!pl || !peModal) return;
      const targetStage = stage || (pl.method === "direct" ? "sow" : "start");
      const existingEvt = state.logs.find((l) => l.plantingId === pl.id && (l.stage === targetStage || l.type === targetStage));
      if (existingEvt) {
        if (!confirm(`Already logged on ${existingEvt.date || "earlier"}. Log again?`)) return;
      }
      activePePlanId = pl.id;
      activePeStage = targetStage;
      const seed = state.seeds.find((sd) => sd.id === pl.seedId);
      document.getElementById("pe-modal-title").textContent = PE_LABELS[activePeStage] || "Log Planting Event";
      document.getElementById("pe-modal-subtitle").textContent = seed
        ? `${seed.crop} — ${seed.variety} (planned values pre-filled; edit to match what actually happened)`
        : "Edit values to match what actually happened.";
      document.getElementById("pe-date").value = todayIso();
      document.getElementById("pe-bed").innerHTML = state.beds.map((b) => `<option value="${b.id}">${escapeHtml(b.name)} (${escapeHtml(b.zone)})</option>`).join("");
      document.getElementById("pe-bed").value = pl.bedId;
      document.getElementById("pe-seed").innerHTML = state.seeds.map((sd) => `<option value="${sd.id}">${escapeHtml(sd.crop)} — ${escapeHtml(sd.variety)} (${Number(sd.packets || 0)} ${escapeHtml(sd.unit || "packet")})</option>`).join("");
      document.getElementById("pe-seed").value = pl.seedId;
      document.getElementById("pe-amount").value = pl.packetsNeeded !== undefined ? pl.packetsNeeded : 1;
      document.getElementById("pe-notes").value = "";
      const usesSeed = activePeStage === "sow" || activePeStage === "start";
      document.getElementById("pe-seed-fields")?.classList.toggle("hidden", !usesSeed);
      updatePeSeedNote();
      peModal.classList.add("open");
    };

    document.getElementById("pe-seed")?.addEventListener("change", updatePeSeedNote);
    document.getElementById("pe-amount")?.addEventListener("input", updatePeSeedNote);
    document.getElementById("btn-cancel-pe")?.addEventListener("click", () => { peModal?.classList.remove("open"); });
    document.getElementById("btn-confirm-pe")?.addEventListener("click", () => {
      if (!activePePlanId) return;
      const ok = logPlantingEvent({
        plantingId: activePePlanId,
        stage: activePeStage,
        date: document.getElementById("pe-date").value || todayIso(),
        bedId: document.getElementById("pe-bed").value,
        seedId: document.getElementById("pe-seed").value,
        requestedQty: document.getElementById("pe-amount").value,
        notes: document.getElementById("pe-notes").value
      });
      if (ok) {
        peModal?.classList.remove("open");
        setStatus(`Logged ${PE_LABELS[activePeStage]?.replace(/^Log /, "") || "planting event"}`);
      }
    });

    document.getElementById("btn-plan-log-sow")?.addEventListener("click", () => {
      if (!editingPlanId) return;
      const id = editingPlanId;
      planModal.classList.remove("open");
      window.openPlantingEventModal(id, "sow");
    });
    document.getElementById("btn-plan-log-start")?.addEventListener("click", () => {
      if (!editingPlanId) return;
      const id = editingPlanId;
      planModal.classList.remove("open");
      window.openPlantingEventModal(id, "start");
    });
    document.getElementById("btn-plan-log-plantout")?.addEventListener("click", () => {
      if (!editingPlanId) return;
      const id = editingPlanId;
      planModal.classList.remove("open");
      window.openPlantingEventModal(id, "plantout");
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
    document.querySelectorAll("[data-gantt-zoom]").forEach((btn) => {
      btn.addEventListener("click", () => {
        ganttZoom = btn.dataset.ganttZoom || "12m";
        ganttExtendBefore = 0;
        ganttExtendAfter = 0;
        document.querySelectorAll("[data-gantt-zoom]").forEach((b) => b.classList.toggle("active", b === btn));
        renderPlan();
      });
    });
    document.getElementById("gantt-zoom-toggle")?.addEventListener("click", () => {
      ganttZoomedIn = !ganttZoomedIn;
      renderPlan();
      if (ganttZoomedIn) {
        const scroller = document.querySelector("#gantt-container .gantt-scroll");
        const anchorLine = document.querySelector("#gantt-container .gantt-anchor-line");
        if (scroller && anchorLine) {
          const anchorRect = anchorLine.getBoundingClientRect();
          const scrollerRect = scroller.getBoundingClientRect();
          const target = scroller.scrollLeft + (anchorRect.left - scrollerRect.left) - (scroller.clientWidth / 2);
          scroller.scrollLeft = Math.max(0, target);
        }
      }
    });
    const syncPlanLifespanUI = () => {
      const lf = document.getElementById("plan-lifespan")?.value || "annual";
      const show = lf === "perennial" || lf === "overwinter";
      document.getElementById("plan-seasons-in-ground-wrap")?.classList.toggle("hidden", !show);
    };
    document.getElementById("plan-lifespan")?.addEventListener("change", syncPlanLifespanUI);
    const syncPlanKindUI = () => {
      const isCover = document.getElementById("plan-kind")?.value === "cover";
      document.getElementById("plan-harvest-style-wrap")?.classList.toggle("hidden", isCover);
      document.getElementById("plan-terminate-wrap")?.classList.toggle("hidden", !isCover);
      const isCured = document.getElementById("plan-harvest-style")?.value === "cured";
      document.getElementById("plan-curing-days-wrap")?.classList.toggle("hidden", !isCured);
    };
    document.getElementById("plan-kind")?.addEventListener("change", syncPlanKindUI);
    document.getElementById("plan-harvest-style")?.addEventListener("change", syncPlanKindUI);
  }


  window.__StarlightFMSCore = {
    getState: () => state,
    setState: (next) => { const validated = migrateFarmState(next); state = validated; saveAutosave(); renderAll(); },
    getSelectedBedId: () => selectedBedId,
    getActiveFieldId: () => activeFieldId,
    setActiveFieldId: (id) => { activeFieldId = id; renderAll(); },
    getActiveView: () => activeView,
    setActiveView: (v) => { activeView = v || "plan"; },
    setPlanFieldFilter: (id) => { planFieldFilter = id || "all"; renderPlan(); },
    hasUnsavedChanges: () => hasLoadedProject && isDirty,
    hasOpenProject: () => hasLoadedProject,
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
    todayIso,
    addDays,
    diffDays,
    toIsoDate,
    computePlantingDates,
    computeGanttRange,
    dateRangePct,
    monthsBetween,
    migrateFarmState,
    hasLoadedProject: () => hasLoadedProject,
    applySyncRevisions,
    pushUndoSnapshot: (prevJson) => {
      undoStack.push(prevJson);
      if (undoStack.length > MAX_UNDO_HISTORY) undoStack.shift();
      redoStack = [];
      lastSnapshotJson = JSON.stringify(state);
      syncUndoRedoButtons();
      isDirty = true;
      syncSaveControls();
    },
    setApplyingHistory: (flag) => { isApplyingHistory = Boolean(flag); },
    formatUnit,
    formatQtyUnit,
    getPlantingStageStatus,
    logPlantingEvent: (opts) => logPlantingEventFn?.(opts),
    restorePlantingEventSeed,
    openPlantingEventModal: (planId, stage) => window.openPlantingEventModal?.(planId, stage),
    isStockroomInStockOnly: () => Boolean(window.__StarlightFMSInStockOnly),
    registerRenderHook: (fn) => unlockedHooks.onRender.push(fn),
    registerDrawerHook: (fn) => unlockedHooks.onDrawerRender.push(fn),
    setPlantingWarningHook: (fn) => { unlockedHooks.onPlantingModalChange = fn; },
    setIpmAttentionHook: (fn) => { unlockedHooks.onIpmAttention = fn; }
  };

  window.StarlightFMSPreview = {
    init() {
      setupModalsAndActions();
      syncSeasonInputs();
      renderAll();
      checkStartupState();
      resetHistory();
      setInterval(checkSaveReminder, 60000);
    }
  };
})();
