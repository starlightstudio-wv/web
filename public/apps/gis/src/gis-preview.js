/**
 * Starlight GIS — Free Core Engine (Unencrypted)
 * Handles Pan/Select/Create/Edit, Undo/Redo, Open/Import (vector),
 * Layers, Styling, Attribute Table, Display CRS, and Free Basemaps (OSM + USGS Satellite).
 */
(function () {
  "use strict";

  const PREVIEW_BASEMAPS = new Set(["osm", "usgs-imagery"]);

  const BASEMAPS = {
    osm: {
      tiles: [],
      styleUrl: "https://tiles.openfreemap.org/styles/bright",
      swatch: "#eef2f6",
      attribution: "© OpenFreeMap © OpenStreetMap contributors"
    },
    "usgs-topo": {
      tiles: ["https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}"],
      attribution: "USGS The National Map"
    },
    "usgs-imagery": {
      tiles: ["https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}"],
      attribution: "USGS Imagery"
    },
    "usgs-hillshade": {
      tiles: ["https://basemap.nationalmap.gov/arcgis/rest/services/USGSShadedReliefOnly/MapServer/tile/{z}/{y}/{x}"],
      attribution: "USGS Shaded Relief"
    },
    "ofm-liberty": {
      tiles: [],
      styleUrl: "https://tiles.openfreemap.org/styles/liberty",
      swatch: "#dfe9d8",
      attribution: "© OpenFreeMap © OpenStreetMap contributors"
    },
    "ofm-positron": {
      tiles: [],
      styleUrl: "https://tiles.openfreemap.org/styles/positron",
      swatch: "#f1f5f9",
      attribution: "© OpenFreeMap © OpenStreetMap contributors"
    },
    "esri-imagery": {
      tiles: [],
      styleUrl: "https://basemapstyles-api.arcgis.com/arcgis/rest/services/styles/v2/styles/arcgis/imagery",
      swatch: "#2f4f3e",
      attribution: "Powered by Esri",
      requiresKey: "esri"
    },
    "esri-topo": {
      tiles: [],
      styleUrl: "https://basemapstyles-api.arcgis.com/arcgis/rest/services/styles/v2/styles/arcgis/topographic",
      swatch: "#e7ead8",
      attribution: "Powered by Esri",
      requiresKey: "esri"
    },
    "esri-street": {
      tiles: [],
      styleUrl: "https://basemapstyles-api.arcgis.com/arcgis/rest/services/styles/v2/styles/arcgis/streets",
      swatch: "#eae6df",
      attribution: "Powered by Esri",
      requiresKey: "esri"
    },
    "esri-outdoor": {
      tiles: [],
      styleUrl: "https://basemapstyles-api.arcgis.com/arcgis/rest/services/styles/v2/styles/arcgis/outdoor",
      swatch: "#dce8d5",
      attribution: "Powered by Esri",
      requiresKey: "esri"
    },
    "carto-positron": {
      tiles: ["https://basemaps.cartocdn.com/rastertiles/light_all/{z}/{x}/{y}.png"],
      attribution: "© OpenStreetMap contributors, © CARTO",
      requiresKey: "carto"
    },
    "carto-dark": {
      tiles: ["https://basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}.png"],
      attribution: "© OpenStreetMap contributors, © CARTO",
      requiresKey: "carto"
    },
    "carto-voyager": {
      tiles: ["https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png"],
      attribution: "© OpenStreetMap contributors, © CARTO",
      requiresKey: "carto"
    },
    blank: { tiles: [], attribution: "" }
  };

  const COLOR_RAMPS = {
    blues: ["#eff6ff", "#bfdbfe", "#60a5fa", "#2563eb", "#1e3a8a"],
    greens: ["#f0fdf4", "#bbf7d0", "#4ade80", "#16a34a", "#14532d"],
    oranges: ["#fff7ed", "#fed7aa", "#fb923c", "#ea580c", "#7c2d12"],
    purples: ["#faf5ff", "#e9d5ff", "#c084fc", "#9333ea", "#581c87"],
    viridis: ["#440154", "#3b528b", "#21918c", "#5ec962", "#fde725"],
    magma: ["#000004", "#51127c", "#b73779", "#fc8961", "#fcfdbf"],
    inferno: ["#000004", "#57106e", "#bc3754", "#f98e09", "#fcffa4"],
    ylorrd: ["#ffffb2", "#fecc5c", "#fd8d3c", "#f03b20", "#bd0026"],
    plasma: ["#0d0887", "#7e03a8", "#cc4778", "#f89540", "#f0f921"],
    rdylbu: ["#d73027", "#fc8d59", "#ffffbf", "#91bfdb", "#4575b4"],
    grayscale: ["#f8fafc", "#cbd5e1", "#64748b", "#334155", "#0f172a"],
    hillshade: ["#000000", "#404040", "#808080", "#bfbfbf", "#ffffff"],
    aspect: ["#ef4444", "#f97316", "#facc15", "#22c55e", "#06b6d4", "#3b82f6", "#a855f7", "#ec4899", "#ef4444"]
  };
  const RAMP_LABELS = {
    blues: "Blues",
    greens: "Greens",
    oranges: "Oranges",
    purples: "Purples",
    viridis: "Viridis",
    magma: "Magma",
    inferno: "Inferno",
    ylorrd: "Yellow–Red",
    plasma: "Plasma",
    rdylbu: "Red-Yellow-Blue",
    grayscale: "Grayscale",
    hillshade: "Hillshade (Dark to Light)",
    aspect: "Aspect Wheel"
  };

  const CATEGORY_PALETTE = [
    "#2563eb", "#dc2626", "#059669", "#d97706", "#7c3aed",
    "#0891b2", "#db2777", "#65a30d", "#ea580c", "#4f46e5",
    "#0d9488", "#e11d48", "#84cc16", "#9333ea", "#f59e0b",
    "#0284c7", "#be123c", "#15803d", "#a16207", "#6366f1"
  ];

  // Built-in CRS catalog (live map always stays Web Mercator EPSG:3857)
  const BUILTIN_CRS = [
    { id: "EPSG:4326", name: "WGS 84 (Lat/Lon — EPSG:4326)", epsg: "EPSG:4326", proj4: "+proj=longlat +datum=WGS84 +no_defs", units: "deg", groups: ["display", "csv", "layout"] },
    { id: "EPSG:3857", name: "Web Mercator (Meters — EPSG:3857)", epsg: "EPSG:3857", proj4: "+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +wktext +no_defs", units: "m", groups: ["display", "csv", "layout"] },
    { id: "EPSG:5070", name: "CONUS Albers Equal Area (EPSG:5070)", epsg: "EPSG:5070", proj4: "+proj=aea +lat_0=23 +lon_0=-96 +lat_1=29.5 +lat_2=45.5 +x_0=0 +y_0=0 +datum=NAD83 +units=m +no_defs", units: "m", groups: ["layout", "display"] },
    { id: "EPSG:2163", name: "US National Atlas Equal Area (EPSG:2163)", epsg: "EPSG:2163", proj4: "+proj=laea +lat_0=45 +lon_0=-100 +x_0=0 +y_0=0 +a=6370997 +b=6370997 +units=m +no_defs", units: "m", groups: ["display", "layout"] },
    { id: "ESRI:102008", name: "North America Albers Equal Area (ESRI:102008)", epsg: "ESRI:102008", proj4: "+proj=aea +lat_1=20 +lat_2=60 +lat_0=40 +lon_0=-96 +x_0=0 +y_0=0 +datum=NAD83 +units=m +no_defs", units: "m", groups: ["display", "layout"] },
    { id: "EPSG:32150", name: "State Plane: WV North NAD83 (m — EPSG:32150)", epsg: "EPSG:32150", proj4: "+proj=lcc +lat_0=38.5 +lon_0=-79.5 +lat_1=40.25 +lat_2=39 +x_0=600000 +y_0=0 +datum=NAD83 +units=m +no_defs", units: "m", groups: ["display", "csv", "layout"] },
    { id: "EPSG:32151", name: "State Plane: WV South NAD83 (m — EPSG:32151)", epsg: "EPSG:32151", proj4: "+proj=lcc +lat_0=37 +lon_0=-81 +lat_1=38.88333333333333 +lat_2=37.48333333333333 +x_0=600000 +y_0=0 +datum=NAD83 +units=m +no_defs", units: "m", groups: ["display", "csv", "layout"] },
    { id: "EPSG:26853", name: "State Plane: WV North NAD83 (ftUS — EPSG:26853)", epsg: "EPSG:26853", proj4: "+proj=lcc +lat_0=38.5 +lon_0=-79.5 +lat_1=40.25 +lat_2=39 +x_0=600000.0000000001 +y_0=0 +datum=NAD83 +units=us-ft +no_defs", units: "us-ft", groups: ["display", "csv", "layout"] },
    { id: "EPSG:26854", name: "State Plane: WV South NAD83 (ftUS — EPSG:26854)", epsg: "EPSG:26854", proj4: "+proj=lcc +lat_0=37 +lon_0=-81 +lat_1=38.88333333333333 +lat_2=37.48333333333333 +x_0=600000.0000000001 +y_0=0 +datum=NAD83 +units=us-ft +no_defs", units: "us-ft", groups: ["display", "csv", "layout"] },
    { id: "EPSG:32146", name: "State Plane: VA North NAD83 (m — EPSG:32146)", epsg: "EPSG:32146", proj4: "+proj=lcc +lat_0=37.66666666666666 +lon_0=-78.5 +lat_1=39.2 +lat_2=38.03333333333333 +x_0=3500000 +y_0=2000000 +datum=NAD83 +units=m +no_defs", units: "m", groups: ["layout"] },
    { id: "EPSG:32128", name: "State Plane: PA North NAD83 (m — EPSG:32128)", epsg: "EPSG:32128", proj4: "+proj=lcc +lat_0=40.16666666666666 +lon_0=-77.75 +lat_1=41.95 +lat_2=40.88333333333333 +x_0=600000 +y_0=0 +datum=NAD83 +units=m +no_defs", units: "m", groups: ["layout"] },
    { id: "EPSG:32118", name: "State Plane: NY Long Island NAD83 (m — EPSG:32118)", epsg: "EPSG:32118", proj4: "+proj=lcc +lat_0=40.16666666666666 +lon_0=-74 +lat_1=41.03333333333333 +lat_2=40.66666666666666 +x_0=300000 +y_0=0 +datum=NAD83 +units=m +no_defs", units: "m", groups: ["layout"] },
    { id: "EPSG:32139", name: "State Plane: TX Central NAD83 (m — EPSG:32139)", epsg: "EPSG:32139", proj4: "+proj=lcc +lat_0=29.66666666666667 +lon_0=-100.3333333333333 +lat_1=31.88333333333333 +lat_2=30.11666666666667 +x_0=700000 +y_0=3000000 +datum=NAD83 +units=m +no_defs", units: "m", groups: ["layout"] },
    { id: "EPSG:26943", name: "State Plane: CA Zone 3 NAD83 (m — EPSG:26943)", epsg: "EPSG:26943", proj4: "+proj=lcc +lat_0=36.5 +lon_0=-120.5 +lat_1=38.43333333333333 +lat_2=37.06666666666667 +x_0=2000000 +y_0=500000 +datum=NAD83 +units=m +no_defs", units: "m", groups: ["layout"] }
  ];
  const registeredCustomCrsIds = new Set();

  // Register built-in PCS definitions for proj4
  if (typeof proj4 !== "undefined") {
    BUILTIN_CRS.forEach((c) => {
      if (c.id !== "EPSG:4326" && c.id !== "EPSG:3857") {
        proj4.defs(c.id, c.proj4);
      }
    });
  }

  let map = null;
  let state = {
    projectId: null,
    sync: { processedDeltaIds: [], conflicts: [] },
    projectName: "Untitled Project",
    layers: [],
    activeLayerId: null,
    selectedFeatureId: null,
    selectedFeatureIds: [],
    selectedSubType: "feature",
    selectedSubIndex: -1,
    tool: "pan",
    basemap: "osm",
    displayCrs: "EPSG:4326",
    customCrs: [],
    layout: null,
    undoStack: [],
    redoStack: []
  };

  let drawCoords = [];
  let tableOnlySelected = false;
  let tableSearchQuery = "";
  let tableSearchLayerId = null;
  let tableSearchTimer = null;
  const tableSearchPinnedIds = new Set();
  const tableSortState = new Map();
  let _attrTableDelegated = false;

  function hasOwnProp(obj, key) {
    return obj !== null && obj !== undefined && Object.prototype.hasOwnProperty.call(obj, key);
  }
  function getOwnProp(obj, key) {
    return hasOwnProp(obj, key) ? obj[key] : undefined;
  }
  function getFieldEntryName(fld) {
    return typeof fld === "string" ? fld : (fld && typeof fld === "object" ? fld.name : "");
  }
  function resetTableUiState() {
    tableOnlySelected = false;
    tableSearchQuery = "";
    tableSearchLayerId = null;
    tableSearchPinnedIds.clear();
    if (tableSearchTimer) { clearTimeout(tableSearchTimer); tableSearchTimer = null; }
    tableSortState.clear();
    const chk = document.getElementById("table-only-selected");
    if (chk) chk.checked = false;
    const sInp = document.getElementById("table-search-input");
    if (sInp) sInp.value = "";
  }
  let measureCoords = [];
  let measureFinished = false;
  let _lastMeasureClickTime = 0;
  let _lastMeasureClickPx = null;
  let vertexMarkers = [];
  let pendingCsv = null;
  let multiSelectIds = [];
  let multiSelectIdx = 0;

  // Autosave & Recovery State
  const AUTOSAVE_DB_NAME = "sl_autosave_db";
  const AUTOSAVE_STORE = "drafts";
  const AUTOSAVE_KEY = "current_draft";
  const LAST_SAVED_KEY = "last_saved";
  let hasLoadedProject = false;
  let currentFileHandle = null;
  let currentFileLastModified = 0;
  let currentFileName = null;
  let hasUserEdited = false;
  let isDirty = false;
  let hasUnsavedFileChanges = false;
  let autosaveTimer = null;
  let autosaveInFlight = false;

  function openAutosaveDb() {
    return new Promise((resolve) => {
      if (typeof indexedDB === "undefined") return resolve(null);
      try {
        const req = indexedDB.open(AUTOSAVE_DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(AUTOSAVE_STORE)) {
            db.createObjectStore(AUTOSAVE_STORE, { keyPath: "id" });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
  }

  async function idbGetDraft() {
    const db = await openAutosaveDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(AUTOSAVE_STORE, "readonly");
        const req = tx.objectStore(AUTOSAVE_STORE).get(AUTOSAVE_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
  }

  async function idbPutDraft(record) {
    const db = await openAutosaveDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(AUTOSAVE_STORE, "readwrite");
        tx.objectStore(AUTOSAVE_STORE).put(record);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (_) {
        resolve(false);
      }
    });
  }

  async function idbClearDraft() {
    const db = await openAutosaveDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(AUTOSAVE_STORE, "readwrite");
        tx.objectStore(AUTOSAVE_STORE).delete(AUTOSAVE_KEY);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (_) {
        resolve(false);
      }
    });
  }

  async function idbGetLastSaved() {
    const db = await openAutosaveDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(AUTOSAVE_STORE, "readonly");
        const req = tx.objectStore(AUTOSAVE_STORE).get(LAST_SAVED_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
  }

  async function idbPutLastSaved(record) {
    const db = await openAutosaveDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(AUTOSAVE_STORE, "readwrite");
        tx.objectStore(AUTOSAVE_STORE).put(record);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (_) {
        resolve(false);
      }
    });
  }

  const BASEMAP_LABELS = {
    osm: "Street Map (OpenFreeMap)",
    "usgs-topo": "USGS Topo",
    "usgs-imagery": "USGS Satellite",
    "usgs-hillshade": "USGS Hillshade",
    "ofm-liberty": "OpenFreeMap Liberty",
    "ofm-positron": "OpenFreeMap Positron",
    "esri-imagery": "Esri World Imagery (API key)",
    "esri-topo": "Esri World Topo (API key)",
    "esri-street": "Esri World Street (API key)",
    "esri-outdoor": "Esri Outdoor (API key)",
    "carto-positron": "CARTO Positron",
    "carto-dark": "CARTO Dark Matter",
    "carto-voyager": "CARTO Voyager",
    blank: "Blank Canvas"
  };

  function getBasemapDisplayName(key) {
    return BASEMAP_LABELS[key] || key || "Street Map (OpenFreeMap)";
  }

  function detectProj4Units(proj4Str) {
    const s = String(proj4Str || "");
    if (/\+proj=longlat\b/i.test(s)) return "deg";
    const m = s.match(/\+units=([a-zA-Z0-9_-]+)/i);
    if (!m) return "m";
    const u = m[1].toLowerCase();
    if (u === "us-ft" || u === "ftus") return "us-ft";
    if (u === "ft") return "ft";
    if (u === "deg" || u === "degree") return "deg";
    return "m";
  }

  function normalizeProj4Def(proj4Str) {
    let def = String(proj4Str || "").trim();
    if (!def) return def;
    if (/\+proj=(aeqd|laea|eqdc)\b/i.test(def)) {
      if (!/\+x_0=/i.test(def)) def += " +x_0=0";
      if (!/\+y_0=/i.test(def)) def += " +y_0=0";
    }
    return def;
  }

  function validateProj4Def(proj4Str, sampleLonLat = null) {
    const def = normalizeProj4Def(proj4Str);
    if (!def) return { ok: false, error: "PROJ4 definition cannot be empty." };
    if (typeof proj4 === "undefined") return { ok: false, error: "proj4 library is not loaded." };
    let conv;
    try {
      conv = proj4("EPSG:4326", def);
    } catch (err) {
      return { ok: false, error: `Invalid PROJ4 syntax: ${err.message || err}` };
    }
    let testPt = sampleLonLat;
    if (!testPt) {
      const lonMatch = def.match(/\+lon_0=([+-]?[0-9.]+)/i);
      const latMatch = def.match(/\+lat_0=([+-]?[0-9.]+)/i);
      const lon = lonMatch ? Number(lonMatch[1]) : (map ? map.getCenter().lng : -79.5);
      const lat = latMatch ? Number(latMatch[1]) : (map ? map.getCenter().lat : 38.5);
      testPt = (Number.isFinite(lon) && Number.isFinite(lat)) ? [lon, lat] : [-79.5, 38.5];
    }
    try {
      const fwd = conv.forward(testPt);
      const inv = conv.inverse(fwd);
      if (!Array.isArray(fwd) || !Array.isArray(inv) || !fwd.every(Number.isFinite) || !inv.every(Number.isFinite)) {
        return { ok: false, error: "Round-trip check returned non-finite coordinates. Check projection parameters." };
      }
      const errDeg = Math.hypot(inv[0] - testPt[0], inv[1] - testPt[1]);
      if (errDeg > 0.01) {
        return { ok: false, error: `Round-trip check error too large (${errDeg.toFixed(4)}°). Verify datum/projection parameters.` };
      }
      return {
        ok: true,
        units: detectProj4Units(def),
        testLonLat: testPt,
        projected: fwd,
        roundTrip: inv,
        errDeg
      };
    } catch (err) {
      return { ok: false, error: `Round-trip check failed: ${err.message || err}` };
    }
  }

  function clearCustomCrsDefs() {
    if (typeof proj4 !== "undefined" && proj4.defs) {
      registeredCustomCrsIds.forEach((id) => {
        try { delete proj4.defs[id]; } catch (_) { /* ignore */ }
      });
    }
    registeredCustomCrsIds.clear();
  }

  function registerCustomCrsList(list) {
    clearCustomCrsDefs();
    const clean = Array.isArray(list) ? list.filter((c) => c && c.id && c.proj4) : [];
    state.customCrs = clean.map((c) => ({
      id: String(c.id),
      name: String(c.name || c.id).trim(),
      epsg: c.epsg ? String(c.epsg).trim() : "",
      proj4: normalizeProj4Def(c.proj4),
      units: c.units || detectProj4Units(c.proj4)
    }));
    if (typeof proj4 !== "undefined") {
      state.customCrs.forEach((c) => {
        try {
          proj4.defs(c.id, c.proj4);
          registeredCustomCrsIds.add(c.id);
        } catch (_) { /* ignore bad saved entry */ }
      });
    }
  }

  function getAllCrs() {
    return [...BUILTIN_CRS, ...(state.customCrs || [])];
  }

  function findCrsEntry(id) {
    return getAllCrs().find((c) => c.id === id) || null;
  }

  function getCrsUnits(id) {
    const entry = findCrsEntry(id);
    if (entry?.units) return entry.units;
    return id === "EPSG:4326" ? "deg" : "m";
  }

  function formatUnitLabel(units) {
    if (units === "us-ft") return "ftUS";
    if (units === "ft") return "ft";
    if (units === "deg") return "°";
    return "m";
  }

  function getCrsDisplayName(crs) {
    const entry = findCrsEntry(crs);
    if (entry) {
      return entry.epsg && entry.epsg !== entry.name && !entry.name.includes(entry.epsg)
        ? `${entry.name} (${entry.epsg})`
        : entry.name;
    }
    const sel = document.getElementById("crs-select");
    if (sel) {
      const opt = Array.from(sel.options).find((o) => o.value === crs);
      if (opt) return opt.textContent;
    }
    return crs === "CUSTOM_USER_CRS" ? "Custom PROJ4" : (crs || "EPSG:4326");
  }

  function syncCrsDropdown(selectEl, { group = null, includeManage = false, preserveValue = null } = {}) {
    if (!selectEl) return;
    const prev = preserveValue ?? selectEl.value;
    selectEl.innerHTML = "";
    const builtins = group ? BUILTIN_CRS.filter((c) => (c.groups || []).includes(group)) : BUILTIN_CRS;
    builtins.forEach((c) => {
      const opt = document.createElement("option");
      opt.value = c.id;
      opt.textContent = c.name;
      selectEl.appendChild(opt);
    });
    if (group === "layout") {
      const autoOpt = document.createElement("option");
      autoOpt.value = "AUTO_UTM";
      autoOpt.textContent = "Auto UTM Zone (WGS 84)";
      selectEl.appendChild(autoOpt);
    }
    if (state.customCrs && state.customCrs.length) {
      const og = document.createElement("option");
      og.disabled = true;
      og.textContent = "── Custom Project CRS ──";
      selectEl.appendChild(og);
      state.customCrs.forEach((c) => {
        const opt = document.createElement("option");
        opt.value = c.id;
        opt.textContent = c.epsg && !c.name.includes(c.epsg) ? `${c.name} (${c.epsg})` : c.name;
        selectEl.appendChild(opt);
      });
    }
    const utmOpt = document.createElement("option");
    utmOpt.value = "__utm__";
    utmOpt.textContent = "UTM Zone…";
    selectEl.appendChild(utmOpt);
    if (includeManage) {
      const opt = document.createElement("option");
      opt.value = "CUSTOM";
      opt.textContent = "Manage Custom CRS…";
      selectEl.appendChild(opt);
    }
    if (prev && Array.from(selectEl.options).some((o) => o.value === prev && !o.disabled)) {
      selectEl.value = prev;
    } else if (selectEl.options.length) {
      selectEl.value = selectEl.options[0].value;
    }
  }

  function syncAllCrsDropdowns() {
    syncCrsDropdown(document.getElementById("crs-select"), { group: "display", includeManage: true, preserveValue: state.displayCrs });
    syncCrsDropdown(document.getElementById("csv-crs"), { group: "csv" });
    syncCrsDropdown(document.getElementById("np-crs"), { group: "display", preserveValue: state.displayCrs });
    syncCrsDropdown(document.getElementById("ps-crs"), { group: "display", preserveValue: state.displayCrs });
    const layoutCrs = document.getElementById("layout-frame-crs");
    if (layoutCrs) syncCrsDropdown(layoutCrs, { group: "layout", includeManage: true });
  }

  function populateBasemapSelect(selectEl, selectedKey) {
    if (!selectEl) return;
    const unlocked = isUnlocked();
    const hasEsriKey = !!getEsriApiKey();
    const hasCartoKey = !!getCartoApiKey();
    const keys = Object.keys(BASEMAPS).filter((k) => {
      if (!unlocked && !PREVIEW_BASEMAPS.has(k)) return false;
      if (BASEMAPS[k]?.requiresKey === "esri" && !hasEsriKey) return false;
      if (BASEMAPS[k]?.requiresKey === "carto" && !hasCartoKey) return false;
      return true;
    });
    selectEl.innerHTML = keys
      .map((k) => `<option value="${escHtml(k)}">${escHtml(getBasemapDisplayName(k))}</option>`)
      .join("");
    const target = selectedKey && keys.includes(selectedKey) ? selectedKey : "osm";
    selectEl.value = target;
  }

  function renderProjectInfoBar() {
    const nameEl = document.getElementById("disp-project-name");
    const statusEl = document.getElementById("disp-project-status");
    const crsEl = document.getElementById("disp-project-crs");
    const bmEl = document.getElementById("disp-project-basemap");
    const statsEl = document.getElementById("project-stats");
    if (nameEl) nameEl.textContent = state.projectName || "Untitled Project";
    if (statusEl) {
      if (hasUnsavedFileChanges) {
        statusEl.textContent = "Unsaved changes";
        statusEl.className = "project-meta-warn";
      } else {
        statusEl.textContent = "Saved";
        statusEl.className = "project-meta-ok";
      }
    }
    if (crsEl) crsEl.textContent = getCrsDisplayName(state.displayCrs);
    if (bmEl) bmEl.textContent = getBasemapDisplayName(state.basemap);
    if (statsEl) {
      const featCount = state.layers.reduce((acc, l) => acc + (l.geojson?.features?.length || 0), 0);
      statsEl.textContent = `${state.layers.length} layer${state.layers.length === 1 ? "" : "s"} · ${featCount} feature${featCount === 1 ? "" : "s"}`;
    }
    syncSaveControls();
  }

  function hasDirectFileSaveSupport() {
    return typeof window.showSaveFilePicker === "function";
  }

  function syncCoordFormatVisibility() {
    const btn = document.getElementById("btn-coord-format");
    const isDeg = getCrsUnits(state.displayCrs) === "deg";
    if (btn) {
      btn.classList.toggle("hidden", !isDeg);
    }
    if (typeof updateMeasurePanel === "function" && state.tool === "measure") updateMeasurePanel();
    if (!btn) return;
    if (isDeg && typeof window.__renderLastStatusCoords === "function") {
      window.__renderLastStatusCoords();
    }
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
    // Single rule: Save icon & Save menu item are enabled whenever the red unsaved dot shows
    const showUnsaved = !!(hasLoadedProject && hasUnsavedFileChanges);
    const saveEnabled = showUnsaved;

    if (saveItem) {
      saveItem.disabled = !saveEnabled;
      saveItem.title = !hasLoadedProject
        ? "Save project (.slgis)"
        : (!saveEnabled
          ? "All changes saved"
          : (canDirectSave
            ? (hasTiedFile ? `Save to ${currentFileName || "file"}` : "Save As… to link a file")
            : `Downloads a new copy (${currentFileName || "project.slgis"})`));
    }
    if (saveAsItem) {
      saveAsItem.disabled = !hasLoadedProject;
    }
    if (saveIcon) {
      saveIcon.disabled = !saveEnabled;
      if (!hasLoadedProject) {
        saveIcon.title = "Save project (.slgis)";
      } else if (!saveEnabled) {
        saveIcon.title = "All changes saved";
      } else if (!canDirectSave) {
        saveIcon.title = "Downloads a new copy";
      } else if (hasTiedFile) {
        saveIcon.title = `Save to ${currentFileName || "file"} (Cmd/Ctrl+S)`;
      } else {
        saveIcon.title = "Save As… to link a file (Cmd/Ctrl+S)";
      }
    }
    if (unsavedDot) {
      unsavedDot.hidden = !showUnsaved;
    }
  }

  function setProjectLoaded(loaded) {
    hasLoadedProject = !!loaded;
    document.body.classList.toggle("no-project", !loaded);
    syncSaveControls();
    if (loaded) {
      requestAnimationFrame(() => map?.resize());
    }
  }

  function float32ToBase64(arr) {
    const f32 = arr instanceof Float32Array ? arr : new Float32Array(arr);
    const bytes = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength);
    if (typeof Buffer !== "undefined" && typeof Buffer.from === "function") {
      return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
    }
    const chunk = 0x8000;
    let binary = "";
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function base64ToFloat32(b64) {
    if (typeof b64 !== "string" || !b64) return new Float32Array(0);
    let bytes;
    if (typeof Buffer !== "undefined" && typeof Buffer.from === "function") {
      const buf = Buffer.from(b64, "base64");
      bytes = new Uint8Array(buf.byteLength);
      bytes.set(buf);
    } else {
      const binary = atob(b64);
      bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    }
    return new Float32Array(bytes.buffer);
  }

  function uint8ToBase64(arr) {
    const bytes = arr instanceof Uint8Array ? arr : new Uint8Array(arr);
    if (typeof Buffer !== "undefined" && typeof Buffer.from === "function") {
      return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
    }
    const chunk = 0x8000;
    let binary = "";
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function base64ToUint8(b64) {
    if (typeof b64 !== "string" || !b64) return new Uint8Array(0);
    if (typeof Buffer !== "undefined" && typeof Buffer.from === "function") {
      const buf = Buffer.from(b64, "base64");
      const out = new Uint8Array(buf.byteLength);
      out.set(buf);
      return out;
    }
    const binary = atob(b64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  }

  const OLD_RASTER_MSG = "This project has rasters from an earlier beta. Please start a new project, and import them again.";

  function computeBandStats(values, nodata = null) {
    let min = Infinity, max = -Infinity;
    const n = values ? values.length : 0;
    for (let i = 0; i < n; i++) {
      const v = values[i];
      if (v !== undefined && Number.isFinite(v) && (nodata === null || nodata === undefined || v !== nodata)) {
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
    if (!Number.isFinite(min)) { min = 0; max = 1; }
    return { min, max };
  }

  function computeAutoStretch(values, nodata = null) {
    const sample = [];
    const n = values ? values.length : 0;
    const step = Math.max(1, Math.floor(n / 4000));
    for (let i = 0; i < n; i += step) {
      const v = values[i];
      if (v !== undefined && Number.isFinite(v) && (nodata === null || nodata === undefined || v !== nodata)) {
        sample.push(v);
      }
    }
    if (!sample.length) return { low: 0, high: 1 };
    sample.sort((a, b) => a - b);
    const loIdx = Math.floor(sample.length * 0.02);
    const hiIdx = Math.min(sample.length - 1, Math.floor(sample.length * 0.98));
    let low = sample[loIdx];
    let high = sample[hiIdx];
    if (!Number.isFinite(low)) low = 0;
    if (!Number.isFinite(high)) high = low + 1;
    if (high <= low) high = low + 1;
    return { low, high };
  }

  function getRasterBands(raster) {
    return Array.isArray(raster?.bands) ? raster.bands : [];
  }

  function getBandById(raster, bandId) {
    const bands = getRasterBands(raster);
    if (!bandId) return null;
    return bands.find((b) => b.id === bandId) || null;
  }

  function rasterIsRgb(raster) {
    if (!raster || !raster.show || raster.show.mode !== "rgb") return false;
    const bands = getRasterBands(raster);
    if (bands.length < 2) return false;
    return !!(raster.show.r && raster.show.g && raster.show.b &&
      getBandById(raster, raster.show.r.band) &&
      getBandById(raster, raster.show.g.band) &&
      getBandById(raster, raster.show.b.band));
  }

  function getActiveBand(raster) {
    const bands = getRasterBands(raster);
    if (!bands.length) return null;
    if (raster.show && raster.show.mode === "one" && raster.show.band) {
      const found = bands.find((b) => b.id === raster.show.band);
      if (found) return found;
    }
    return bands[0];
  }

  function defaultRgbShow(raster) {
    const bands = getRasterBands(raster);
    const b0 = bands[0];
    const b1 = bands[1] || b0;
    const b2 = bands[2] || b0;
    const mkCh = (b) => {
      const st = computeAutoStretch(b.values, raster.nodata);
      return { band: b.id, low: st.low, high: st.high, strength: 1 };
    };
    return { mode: "rgb", r: mkCh(b0), g: mkCh(b1), b: mkCh(b2) };
  }

  function parseLayerBandValue(val) {
    const s = String(val || "");
    const idx = s.indexOf("|");
    if (idx === -1) return { layerId: s, bandId: null };
    return { layerId: s.slice(0, idx), bandId: s.slice(idx + 1) || null };
  }

  function getRasterBandLabel(layer, band) {
    const bands = getRasterBands(layer?.raster);
    if (bands.length > 1 && band) return `${layer.name}: ${band.name}`;
    return layer?.name || "";
  }

  function getRasterBandMenuItems(layers) {
    const items = [];
    (layers || []).forEach((l) => {
      if (!l || !l.raster) return;
      const bands = getRasterBands(l.raster);
      if (bands.length > 1) {
        bands.forEach((b) => {
          items.push({ value: `${l.id}|${b.id}`, label: `${l.name}: ${b.name}`, layer: l, band: b });
        });
      } else if (bands.length === 1) {
        items.push({ value: l.id, label: l.name, layer: l, band: bands[0] });
      }
    });
    return items;
  }

  function rasterFrom(value) {
    if (!value) return null;
    const { layerId, bandId } = parseLayerBandValue(value);
    const lyr = state.layers.find((l) => l.id === layerId && l.geometryType === "raster" && l.raster);
    if (!lyr) return null;
    const r = lyr.raster;
    const band = bandId ? getBandById(r, bandId) : getActiveBand(r);
    if (!band) return null;
    return {
      width: r.width,
      height: r.height,
      bbox: r.bbox,
      nodata: r.nodata,
      srcCrs: r.srcCrs,
      origWidth: r.origWidth,
      origHeight: r.origHeight,
      downsampled: r.downsampled,
      origCellSize: r.origCellSize,
      cellSizeM: r.cellSizeM,
      resampling: r.resampling,
      terrainType: r.terrainType,
      units: r.units,
      values: band.values,
      min: band.min,
      max: band.max,
      bandId: band.id,
      bandName: band.name,
      layerId: lyr.id,
      layerName: lyr.name,
      displayName: getRasterBandLabel(lyr, band),
      layer: lyr,
      band
    };
  }

  function snapshotLayerForUndo(l) {
    if (l && l.geometryType === "raster" && l.raster) {
      const { bands, show, ...rasterMeta } = l.raster;
      const cloned = clone({ ...l, raster: rasterMeta });
      cloned.raster.bands = (bands || []).map((b) => ({
        id: b.id,
        name: b.name,
        min: b.min,
        max: b.max,
        values: b.values
      }));
      if (show) cloned.raster.show = clone(show);
      return cloned;
    }
    return clone(l);
  }

  function snapshotStateForUndo() {
    return {
      layers: state.layers.map(snapshotLayerForUndo),
      activeLayerId: state.activeLayerId,
      selectedFeatureId: state.selectedFeatureId
    };
  }

  function buildProjectPayload() {
    if (!state.projectId) state.projectId = uid("proj");
    if (!state.sync || typeof state.sync !== "object") state.sync = { processedDeltaIds: [], conflicts: [] };
    return {
      version: 3,
      schemaVersion: 3,
      projectId: state.projectId,
      sync: clone(state.sync),
      app: "StarlightGIS",
      projectName: state.projectName || "Untitled Project",
      basemap: state.basemap,
      displayCrs: state.displayCrs,
      declination: Number.isFinite(Number(state.declination)) ? Number(state.declination) : 0,
      crs: clone(state.customCrs || []),
      center: map ? map.getCenter().toArray() : [-98.5, 39.8],
      zoom: map ? map.getZoom() : 4,
      layout: (typeof unlockedHooks.serializeLayout === "function")
        ? unlockedHooks.serializeLayout()
        : (state.layout ? clone(state.layout) : null),
      layers: state.layers.map((l) => {
        if (l.geometryType === "raster" && l.raster) {
          const { bands, show, ...rasterMeta } = l.raster;
          const outRaster = {
            ...rasterMeta,
            bands: (bands || []).map((b) => ({
              id: b.id,
              name: b.name,
              min: b.min,
              max: b.max,
              valuesEncoding: "float32-base64",
              valuesBase64: float32ToBase64(b.values)
            })),
            show: clone(show || { mode: "one", band: bands?.[0]?.id || "b1" })
          };
          return { ...l, raster: outRaster };
        }
        return l;
      })
    };
  }

  function countProjectStats(payload) {
    const layers = Array.isArray(payload?.layers) ? payload.layers : [];
    const featureCount = layers.reduce((acc, l) => acc + (l.geojson?.features?.length || 0), 0);
    return { layerCount: layers.length, featureCount };
  }

  const OLD_GIS_SCHEMA_MSG = "This project was saved by an earlier beta of Starlight GIS and can't be opened. Please start a new project.";
  const NEW_GIS_SCHEMA_MSG = "This project needs a newer version of Starlight GIS.";
  let lastSyncSigMap = null;

  function stripGisMeta(obj) {
    if (!obj || typeof obj !== "object") return obj;
    const out = {};
    Object.keys(obj).sort().forEach((k) => {
      if (k !== "rev" && k !== "updatedAt") out[k] = obj[k];
    });
    return out;
  }

  function layerMetaSig(l) {
    const { geojson, raster, rev, updatedAt, ...meta } = l || {};
    return JSON.stringify(stripGisMeta(meta));
  }

  function featSig(f) {
    return JSON.stringify({
      geometry: f?.geometry || null,
      properties: stripGisMeta(f?.properties || {})
    });
  }

  function buildGisSyncMap(layers) {
    const mapOut = new Map();
    (layers || []).forEach((l) => {
      if (!l || !l.id) return;
      mapOut.set(`lyr:${l.id}`, { sig: layerMetaSig(l), rev: Number(l.rev || 1) });
      (l.geojson?.features || []).forEach((f) => {
        const fid = f?.properties?._id;
        if (fid) mapOut.set(`feat:${fid}`, { sig: featSig(f), rev: Number(f.rev || 1) });
      });
    });
    return mapOut;
  }

  function applyGisSyncRevisions(layers, usePrevMap = true) {
    const prev = usePrevMap ? lastSyncSigMap : null;
    const now = new Date().toISOString();
    (layers || []).forEach((l) => {
      if (!l || typeof l !== "object") return;
      if (!l.id) l.id = uid("lyr");
      const lCurRev = Number.isInteger(l.rev) && l.rev >= 1 ? l.rev : 0;
      const lPrev = prev?.get(`lyr:${l.id}`);
      if (!lPrev) {
        if (!lCurRev) l.rev = 1;
        if (!l.updatedAt) l.updatedAt = now;
      } else {
        if (layerMetaSig(l) !== lPrev.sig) {
          l.rev = (lPrev.rev || lCurRev || 1) + 1;
          l.updatedAt = now;
        } else if (!lCurRev) {
          l.rev = lPrev.rev || 1;
        }
      }
      (l.geojson?.features || []).forEach((f) => {
        if (!f || typeof f !== "object") return;
        if (!f.properties || typeof f.properties !== "object") f.properties = {};
        if (!f.properties._id) f.properties._id = uid("feat");
        const fCurRev = Number.isInteger(f.rev) && f.rev >= 1 ? f.rev : 0;
        const fPrev = prev?.get(`feat:${f.properties._id}`);
        if (!fPrev) {
          if (!fCurRev) f.rev = 1;
          if (!f.updatedAt) f.updatedAt = now;
        } else {
          if (featSig(f) !== fPrev.sig) {
            f.rev = (fPrev.rev || fCurRev || 1) + 1;
            f.updatedAt = now;
          } else if (!fCurRev) {
            f.rev = fPrev.rev || 1;
          }
        }
      });
    });
    lastSyncSigMap = buildGisSyncMap(layers);
  }

  function applyProjectData(data, fallbackName = null) {
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error(OLD_GIS_SCHEMA_MSG);
    const ver = Number(data.version ?? data.schemaVersion);
    if (!Number.isFinite(ver) || ver < 3) throw new Error(OLD_GIS_SCHEMA_MSG);
    if (ver > 3) throw new Error(NEW_GIS_SCHEMA_MSG);
    if (!Array.isArray(data.layers)) throw new Error("This project file is missing its layers list.");

    // 1. Validate and decode EVERYTHING into local variables before touching state or the map
    const KNOWN_GEOM_TYPES = new Set(["point", "line", "polygon", "raster"]);
    const cleanFallback = fallbackName ? String(fallbackName).replace(/\.(slgis|json)$/i, "") : null;
    const nextProjectId = data.projectId ? String(data.projectId) : uid("proj");
    const nextSync = (data.sync && typeof data.sync === "object" && !Array.isArray(data.sync))
      ? {
          processedDeltaIds: Array.isArray(data.sync.processedDeltaIds) ? data.sync.processedDeltaIds.slice() : [],
          conflicts: Array.isArray(data.sync.conflicts) ? clone(data.sync.conflicts) : []
        }
      : { processedDeltaIds: [], conflicts: [] };
    const nextProjectName = (data.projectName && String(data.projectName).trim()) || cleanFallback || "Untitled Project";
    const nextDeclination = Number.isFinite(Number(data.declination)) ? Number(data.declination) : 0;
    const nextCustomCrs = Array.isArray(data.crs) ? clone(data.crs) : [];
    const nextLayout = (data.layout && typeof data.layout === "object" && !Array.isArray(data.layout))
      ? clone(data.layout)
      : null;

    const nextLayers = data.layers.map((l, idx) => {
      const label = `Layer ${idx + 1}`;
      if (!l || typeof l !== "object" || Array.isArray(l)) {
        throw new Error(`This project file has a damaged layer (${label} is not valid).`);
      }
      const gtype = l.geometryType;
      if (!KNOWN_GEOM_TYPES.has(gtype)) {
        throw new Error(`This project file has a damaged layer (${label} has an unknown type).`);
      }
      const normStyle = (l.style && typeof l.style === "object" && !Array.isArray(l.style))
        ? clone(l.style)
        : defaultStyle();
      const normBase = {
        ...l,
        id: l.id ? String(l.id) : uid("lyr"),
        name: (typeof l.name === "string" && l.name.trim()) ? l.name : label,
        geometryType: gtype,
        visible: l.visible !== false,
        locked: !!l.locked,
        fields: Array.isArray(l.fields) ? l.fields.slice() : [],
        style: normStyle
      };
      if (gtype === "raster") {
        if (!l.raster || typeof l.raster !== "object" || Array.isArray(l.raster)) {
          throw new Error(`This project file has a damaged raster layer (${normBase.name}).`);
        }
        if (!Array.isArray(l.raster.bands)) {
          if (l.raster.valuesBase64 !== undefined || l.raster.values !== undefined || l.raster.rgb !== undefined) {
            throw new Error(OLD_RASTER_MSG);
          }
          throw new Error(`This project file has a damaged raster layer (${normBase.name}).`);
        }
        const { bands: rawBands, show: rawShow, ...rasterMeta } = l.raster;
        const rw = Number(rasterMeta.width);
        const rh = Number(rasterMeta.height);
        if (!Number.isInteger(rw) || rw <= 0 || !Number.isInteger(rh) || rh <= 0) {
          throw new Error(`This project file has damaged raster dimensions (${normBase.name}).`);
        }
        if (!Array.isArray(rasterMeta.bbox) || rasterMeta.bbox.length !== 4 || !rasterMeta.bbox.every((v) => typeof v === "number" && Number.isFinite(v))) {
          throw new Error(`This project file has damaged raster bounds (${normBase.name}).`);
        }
        if (rawBands.length === 0) {
          throw new Error(`This project file has a damaged raster layer (${normBase.name}).`);
        }
        const expectedLen = rw * rh;
        const seenBandIds = new Set();
        const decodedBands = rawBands.map((b, bIdx) => {
          if (!b || typeof b !== "object" || Array.isArray(b)) {
            throw new Error(`This project file has a damaged raster band (${normBase.name}).`);
          }
          if (typeof b.id !== "string" || !b.id.trim() || seenBandIds.has(b.id)) {
            throw new Error(`This project file has a damaged raster band (${normBase.name}, band ${bIdx + 1}).`);
          }
          seenBandIds.add(b.id);
          if (typeof b.name !== "string" || !b.name.trim()) {
            throw new Error(`This project file has a damaged raster band name (${normBase.name}, band ${bIdx + 1}).`);
          }
          let decoded;
          if (b.valuesBase64 !== undefined) {
            if (typeof b.valuesBase64 !== "string") {
              throw new Error(`This project file has damaged raster data (${normBase.name}, ${b.name}).`);
            }
            try {
              decoded = b.valuesBase64.length > 0 ? base64ToFloat32(b.valuesBase64) : new Float32Array(0);
            } catch (_) {
              throw new Error(`This project file has damaged raster data (${normBase.name}, ${b.name}).`);
            }
          } else if (b.values instanceof Float32Array) {
            decoded = new Float32Array(b.values);
          } else {
            throw new Error(`This project file is missing raster data (${normBase.name}, ${b.name}).`);
          }
          if (decoded.length !== expectedLen) {
            throw new Error(`This project file has damaged raster data (${normBase.name}, ${b.name}).`);
          }
          if (!Number.isFinite(b.min) || !Number.isFinite(b.max)) {
            throw new Error(`This project file has damaged raster numbers (${normBase.name}, ${b.name}).`);
          }
          return { id: b.id, name: b.name, min: b.min, max: b.max, values: decoded };
        });
        if (!rawShow || typeof rawShow !== "object" || Array.isArray(rawShow)) {
          throw new Error(`This project file has damaged raster display settings (${normBase.name}).`);
        }
        let decodedShow;
        if (rawShow.mode === "one") {
          if (typeof rawShow.band !== "string" || !seenBandIds.has(rawShow.band)) {
            throw new Error(`This project file has damaged raster display settings (${normBase.name}).`);
          }
          decodedShow = { mode: "one", band: rawShow.band };
        } else if (rawShow.mode === "rgb") {
          if (decodedBands.length < 2) {
            throw new Error(`This project file has damaged raster display settings (${normBase.name}).`);
          }
          const checkCh = (ch) => {
            if (!ch || typeof ch !== "object" || !seenBandIds.has(ch.band)) {
              throw new Error(`This project file has damaged raster display settings (${normBase.name}).`);
            }
            if (!Number.isFinite(ch.low) || !Number.isFinite(ch.high) || !Number.isFinite(ch.strength) || !(ch.low < ch.high)) {
              throw new Error(`This project file has damaged raster display numbers (${normBase.name}).`);
            }
            return { band: ch.band, low: ch.low, high: ch.high, strength: ch.strength };
          };
          decodedShow = { mode: "rgb", r: checkCh(rawShow.r), g: checkCh(rawShow.g), b: checkCh(rawShow.b) };
        } else {
          throw new Error(`This project file has damaged raster display settings (${normBase.name}).`);
        }
        normBase.raster = { ...rasterMeta, width: rw, height: rh, bands: decodedBands, show: decodedShow };
        if (!normBase.geojson || typeof normBase.geojson !== "object" || !Array.isArray(normBase.geojson.features)) {
          normBase.geojson = { type: "FeatureCollection", features: [] };
        }
        return normBase;
      }
      if (!l.geojson || typeof l.geojson !== "object" || !Array.isArray(l.geojson.features)) {
        throw new Error(`This project file has a damaged layer (${normBase.name} is missing its features list).`);
      }
      normBase.geojson = { ...l.geojson, type: l.geojson.type || "FeatureCollection", features: l.geojson.features.slice() };
      normBase.selectedFeatureIds = [];
      normBase.selectedFeatureId = null;
      return normBase;
    });

    let nextBasemap = state.basemap;
    if (data.basemap) {
      const bmDef = BASEMAPS[data.basemap];
      const keyOk = bmDef?.requiresKey === "esri"
        ? !!getEsriApiKey()
        : (bmDef?.requiresKey === "carto" ? !!getCartoApiKey() : true);
      nextBasemap = ((isUnlocked() || PREVIEW_BASEMAPS.has(data.basemap)) && keyOk) ? data.basemap : "osm";
    }
    const nextCenter = (Array.isArray(data.center) && data.center.length === 2 && Number.isFinite(Number(data.center[0])) && Number.isFinite(Number(data.center[1])))
      ? [Number(data.center[0]), Number(data.center[1])]
      : null;
    const nextZoom = (data.zoom !== undefined && Number.isFinite(Number(data.zoom))) ? Number(data.zoom) : null;

    // 2. Snapshot current state so we can roll back completely if anything throws during apply
    const prevSnapshot = {
      projectId: state.projectId,
      sync: state.sync,
      projectName: state.projectName,
      declination: state.declination,
      layers: state.layers,
      activeLayerId: state.activeLayerId,
      selectedFeatureId: state.selectedFeatureId,
      selectedFeatureIds: state.selectedFeatureIds,
      selectedSubType: state.selectedSubType,
      selectedSubIndex: state.selectedSubIndex,
      basemap: state.basemap,
      displayCrs: state.displayCrs,
      customCrs: clone(state.customCrs || []),
      layout: state.layout ? clone(state.layout) : null,
      unlockedLayout: (typeof unlockedHooks.serializeLayout === "function") ? unlockedHooks.serializeLayout() : null,
      undoStack: state.undoStack,
      redoStack: state.redoStack,
      lastSyncSigMap,
      hasLoadedProject,
      multiSelectIds: multiSelectIds.slice(),
      multiSelectIdx,
      center: map ? map.getCenter().toArray() : null,
      zoom: map ? map.getZoom() : null
    };

    try {
      state.projectId = nextProjectId;
      state.sync = nextSync;
      state.projectName = nextProjectName;
      state.declination = nextDeclination;
      registerCustomCrsList(nextCustomCrs);
      state.layers = nextLayers;
      applyGisSyncRevisions(state.layers, false);
      state.activeLayerId = nextLayers[0]?.id || null;
      state.layout = nextLayout;
      state.displayCrs = (data.displayCrs && findCrsEntry(data.displayCrs)) ? data.displayCrs : "EPSG:4326";
      syncCoordFormatVisibility();
      syncAllCrsDropdowns();
      if (data.basemap) {
        setBasemap(nextBasemap);
      }
      requestPersistentStorageSafe();
      setProjectLoaded(true);
      if (map && nextCenter && nextZoom !== null) {
        map.jumpTo({ center: nextCenter, zoom: nextZoom });
      }
      if (typeof window._starlightClearLcpMarkers === "function") window._starlightClearLcpMarkers();
      refreshAll();
      renderProjectInfoBar();
    } catch (err) {
      // Restore everything exactly as it was before this open attempt
      state.projectId = prevSnapshot.projectId;
      state.sync = prevSnapshot.sync;
      state.projectName = prevSnapshot.projectName;
      state.declination = prevSnapshot.declination;
      state.layers = prevSnapshot.layers;
      state.activeLayerId = prevSnapshot.activeLayerId;
      state.selectedFeatureId = prevSnapshot.selectedFeatureId;
      state.selectedFeatureIds = prevSnapshot.selectedFeatureIds;
      state.selectedSubType = prevSnapshot.selectedSubType;
      state.selectedSubIndex = prevSnapshot.selectedSubIndex;
      state.layout = prevSnapshot.layout;
      state.displayCrs = prevSnapshot.displayCrs;
      state.undoStack = prevSnapshot.undoStack;
      try {
        if (typeof unlockedHooks.resetLayout === "function") unlockedHooks.resetLayout();
        if (prevSnapshot.unlockedLayout && typeof unlockedHooks.loadLayout === "function") {
          unlockedHooks.loadLayout(prevSnapshot.unlockedLayout);
        }
      } catch (_) {}
      state.redoStack = prevSnapshot.redoStack;
      lastSyncSigMap = prevSnapshot.lastSyncSigMap;
      multiSelectIds = prevSnapshot.multiSelectIds;
      multiSelectIdx = prevSnapshot.multiSelectIdx;
      try { registerCustomCrsList(prevSnapshot.customCrs); } catch (_) {}
      try { syncCoordFormatVisibility(); } catch (_) {}
      try { syncAllCrsDropdowns(); } catch (_) {}
      try { setBasemap(prevSnapshot.basemap); } catch (_) {}
      try { setProjectLoaded(prevSnapshot.hasLoadedProject); } catch (_) {}
      try {
        if (map && prevSnapshot.center && prevSnapshot.zoom !== null) {
          map.jumpTo({ center: prevSnapshot.center, zoom: prevSnapshot.zoom });
        }
      } catch (_) {}
      try { refreshAll(); } catch (_) {}
      try { renderProjectInfoBar(); } catch (_) {}
      console.error("Failed to open project:", err);
      throw new Error("This file is damaged or couldn't be read.");
    }

    // 3. L1-F9 & L1-S1: Clear undo/redo, selection, and layout undo stacks BEFORE updating Undo button
    state.undoStack = [];
    state.redoStack = [];
    state.selectedFeatureId = null;
    state.selectedFeatureIds = [];
    state.selectedSubType = "feature";
    state.selectedSubIndex = -1;
    multiSelectIds = [];
    multiSelectIdx = 0;
    if (typeof unlockedHooks.resetLayout === "function") unlockedHooks.resetLayout();
    if (nextLayout && typeof unlockedHooks.loadLayout === "function") {
      try { unlockedHooks.loadLayout(nextLayout); } catch (lErr) { console.error("Failed to load layout:", lErr); }
    } else if (!nextLayout && typeof unlockedHooks.ensureDefaultLayoutIfActive === "function") {
      try { unlockedHooks.ensureDefaultLayoutIfActive(); } catch (_) {}
    }
    if (typeof unlockedHooks.clearLayoutUndo === "function") unlockedHooks.clearLayoutUndo();
    if (typeof unlockedHooks.clearAnalysisSettings === "function") unlockedHooks.clearAnalysisSettings();
    resetTableUiState();
    clearVertexMarkers();
    showInspector(null);
    updateMultiNav();
    syncSelectButtonLabel();
    updateUndoButtons();
  }

  function setCurrentFileHandle(handle, name, lastModified = null) {
    currentFileHandle = handle || null;
    if (name) currentFileName = name;
    if (typeof lastModified === "number" && Number.isFinite(lastModified)) {
      currentFileLastModified = lastModified;
    } else if (!handle) {
      currentFileLastModified = 0;
    }
  }

  function persistLastSavedSnapshot(fileName, payloadOverride = null) {
    const payload = payloadOverride || buildProjectPayload();
    const stats = countProjectStats(payload);
    idbPutLastSaved({
      id: LAST_SAVED_KEY,
      savedAt: Date.now(),
      fileName: fileName || currentFileName || null,
      fileHandle: currentFileHandle || null,
      fileLastModified: currentFileLastModified || 0,
      projectName: payload.projectName || state.projectName || "Untitled Project",
      layerCount: stats.layerCount,
      featureCount: stats.featureCount,
      payload
    });
  }

  let lastFileSavedAt = 0;
  let unsavedSinceAt = 0;
  let lastSaveReminderAt = 0;

  function requestPersistentStorageSafe() {
    try { window.StarlightLicense?.requestPersistentStorage?.(); } catch (_) {}
  }

  function checkSaveReminder() {
    if (!hasLoadedProject || !hasUnsavedFileChanges) return;
    const now = Date.now();
    if (lastSaveReminderAt && (now - lastSaveReminderAt) < 30 * 60 * 1000) return;
    const unsavedTooLong = unsavedSinceAt && (now - unsavedSinceAt) >= 30 * 60 * 1000;
    const fileTooOld = lastFileSavedAt && (now - lastFileSavedAt) >= 7 * 86400000;
    if (unsavedTooLong || fileTooOld) {
      lastSaveReminderAt = now;
      setStatus("Reminder: save a .slgis backup file to keep your changes safe.", { persist: true });
    }
  }

  function markProjectSaved(fileName) {
    isDirty = false;
    hasUnsavedFileChanges = false;
    unsavedSinceAt = 0;
    lastFileSavedAt = Date.now();
    lastSaveReminderAt = 0;
    if (fileName) currentFileName = fileName;
    if (autosaveTimer) {
      clearTimeout(autosaveTimer);
      autosaveTimer = null;
    }
    idbClearDraft();
    persistLastSavedSnapshot(currentFileName);
    renderProjectInfoBar();
  }

  async function performAutosave() {
    if (!hasLoadedProject || !isDirty || !hasUserEdited || autosaveInFlight) return;
    autosaveInFlight = true;
    try {
      const payload = buildProjectPayload();
      const stats = countProjectStats(payload);
      // R13-10: Autosave goes to browser cache (IndexedDB) only; disk files change only on explicit Save.
      const ok = await idbPutDraft({
        id: AUTOSAVE_KEY,
        savedAt: Date.now(),
        fileName: currentFileName,
        fileHandle: currentFileHandle || null,
        fileLastModified: currentFileLastModified || 0,
        projectName: state.projectName || "Untitled Project",
        layerCount: stats.layerCount,
        featureCount: stats.featureCount,
        hasUnsavedWork: true,
        payload
      });
      if (ok) {
        isDirty = false;
        setStatus("Autosaved to browser cache");
      }
      checkSaveReminder();
    } finally {
      autosaveInFlight = false;
    }
  }

  function scheduleAutosave(markEdited = true) {
    if (!hasLoadedProject) return;
    if (markEdited) {
      applyGisSyncRevisions(state.layers, true);
      hasUserEdited = true;
      if (!hasUnsavedFileChanges) {
        hasUnsavedFileChanges = true;
        unsavedSinceAt = Date.now();
        renderProjectInfoBar();
      }
    }
    if (!hasUserEdited) return;
    isDirty = true;
    if (autosaveTimer) clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => {
      autosaveTimer = null;
      performAutosave();
    }, 1500);
  }

  function flushAutosaveToCache() {
    if (!hasLoadedProject || !isDirty || !hasUserEdited) return;
    const payload = buildProjectPayload();
    const stats = countProjectStats(payload);
    idbPutDraft({
      id: AUTOSAVE_KEY,
      savedAt: Date.now(),
      fileName: currentFileName,
      fileHandle: currentFileHandle || null,
      fileLastModified: currentFileLastModified || 0,
      projectName: state.projectName || "Untitled Project",
      layerCount: stats.layerCount,
      featureCount: stats.featureCount,
      hasUnsavedWork: true,
      payload
    });
  }

  const unlockedHooks = {};

  function registerProHooks(hooks) {
    Object.assign(unlockedHooks, hooks || {});
  }

  function isUnlocked() {
    return !document.body.classList.contains("is-locked");
  }

  function escHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function updateMultiNav() {
    const multiNavEl = document.getElementById("multi-select-nav");
    const multiCountEl = document.getElementById("multi-select-count");
    if (!multiNavEl || !multiCountEl) return;
    if (multiSelectIds.length > 1) {
      multiNavEl.classList.remove("hidden");
      multiCountEl.textContent = `${multiSelectIdx + 1} / ${multiSelectIds.length}`;
    } else {
      multiNavEl.classList.add("hidden");
    }
  }

  function hasAnySelection() {
    return state.layers.some((l) => (l.selectedFeatureIds && l.selectedFeatureIds.length > 0) || l.selectedFeatureId)
      || (state.selectedFeatureIds && state.selectedFeatureIds.length > 0)
      || !!state.selectedFeatureId;
  }

  function syncSelectButtonLabel() {
    const btn = document.getElementById("tool-select");
    if (!btn) return;
    if (state.tool === "select" && hasAnySelection()) {
      btn.textContent = "Deselect";
      btn.title = "Unselect all currently selected features";
    } else {
      btn.textContent = "Select";
      btn.title = "Click or drag box to select features";
    }
  }

  function syncActiveLayerSelectionToState() {
    const active = getActiveLayer();
    if (active) {
      state.selectedFeatureIds = Array.isArray(active.selectedFeatureIds) ? [...active.selectedFeatureIds] : [];
      state.selectedFeatureId = active.selectedFeatureId || null;
    } else {
      state.selectedFeatureIds = [];
      state.selectedFeatureId = null;
    }
  }

  function setLayerSelection(layer, ids, primaryId = null) {
    if (!layer) return;
    const unique = Array.from(new Set((ids || []).filter(Boolean)));
    layer.selectedFeatureIds = unique;
    layer.selectedFeatureId = primaryId && unique.includes(primaryId) ? primaryId : (unique[0] || null);
    if (layer.id === state.activeLayerId) {
      state.selectedFeatureIds = [...layer.selectedFeatureIds];
      state.selectedFeatureId = layer.selectedFeatureId;
    }
  }

  function pruneHiddenSelection(layer) {
    if (!layer || layer.geometryType === "raster") return;
    const visibleIds = new Set(getVisibleFeatures(layer).map((f) => f.properties?._id).filter(Boolean));
    const prevIds = Array.isArray(layer.selectedFeatureIds) ? layer.selectedFeatureIds : [];
    const keptIds = prevIds.filter((id) => visibleIds.has(id));
    const nextPrimary = layer.selectedFeatureId && visibleIds.has(layer.selectedFeatureId)
      ? layer.selectedFeatureId
      : (keptIds[0] || null);
    setLayerSelection(layer, keptIds, nextPrimary);
    if (layer.id === state.activeLayerId) {
      multiSelectIds = [...keptIds];
      multiSelectIdx = nextPrimary ? Math.max(0, keptIds.indexOf(nextPrimary)) : 0;
      syncHighlightOverlay();
      const primaryFeat = nextPrimary
        ? (layer.geojson?.features || []).find((f) => f.properties?._id === nextPrimary) || null
        : null;
      showInspector(primaryFeat);
      updateMultiNav();
      renderAttributeTable();
      syncSelectButtonLabel();
    }
  }

  function hideSelectionAnalysisNote() {
    const resEl = document.getElementById("analysis-result");
    if (resEl && /^(?:Selected\s+\d+\s|(?:[A-Z][a-z ]+ — )?\d+ selected feature)/i.test(resEl.textContent.trim())) {
      resEl.classList.add("hidden");
    }
    document.getElementById("btn-selection-to-layer")?.classList.add("hidden");
  }

  function getVisibleFeatures(layer) {
    if (!layer) return [];
    const all = layer.geojson?.features || [];
    if (layer.geometryType === "raster") return all;
    if (layer.filter && Array.isArray(layer.filter.conditions) && layer.filter.conditions.length) {
      return all.filter((f) => matchesLayerFilter(f, layer.filter));
    }
    return all;
  }

  function isLayerFiltered(layer) {
    return Boolean(layer && layer.geometryType !== "raster" && layer.filter && Array.isArray(layer.filter.conditions) && layer.filter.conditions.length);
  }

  function getLayerFeaturesForAnalysis(layer, selOnly) {
    if (!layer) return [];
    const all = getVisibleFeatures(layer);
    if (!selOnly) return all;
    const selIds = new Set(layer.selectedFeatureIds || []);
    if (layer.selectedFeatureId) selIds.add(layer.selectedFeatureId);
    if (layer.id === state.activeLayerId) {
      (state.selectedFeatureIds || []).forEach((id) => selIds.add(id));
      if (state.selectedFeatureId) selIds.add(state.selectedFeatureId);
    }
    return all.filter((f) => selIds.has(f.properties?._id));
  }

  function clearActiveLayerSelection() {
    const active = getActiveLayer();
    if (active) {
      active.selectedFeatureIds = [];
      active.selectedFeatureId = null;
    }
    state.selectedFeatureIds = [];
    state.selectedFeatureId = null;
    state.selectedSubType = "feature";
    state.selectedSubIndex = -1;
    multiSelectIds = [];
    multiSelectIdx = 0;
    clearVertexMarkers();
    syncHighlightOverlay();
    showInspector(null);
    updateMultiNav();
    updateUndoButtons();
    renderAttributeTable();
    updateEditHelperBar();
    syncSelectButtonLabel();
    hideSelectionAnalysisNote();
  }

  function clearAllSelections() {
    state.layers.forEach((l) => {
      l.selectedFeatureIds = [];
      l.selectedFeatureId = null;
    });
    state.selectedFeatureIds = [];
    state.selectedFeatureId = null;
    state.selectedSubType = "feature";
    state.selectedSubIndex = -1;
    multiSelectIds = [];
    multiSelectIdx = 0;
    clearVertexMarkers();
    syncHighlightOverlay();
    showInspector(null);
    updateMultiNav();
    updateUndoButtons();
    renderAttributeTable();
    updateEditHelperBar();
    syncSelectButtonLabel();
    hideSelectionAnalysisNote();
    setStatus("Cleared all selections");
  }

  function uid(_prefix = "id") {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = Math.random() * 16 | 0;
      return (c === "x" ? r : (r & 0x3 | 0x8)).toString(16);
    });
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  let statusResetTimer = null;

  function setStatus(msg, opts = {}) {
    const el = document.getElementById("status-msg");
    if (!el) return;
    if (statusResetTimer) {
      clearTimeout(statusResetTimer);
      statusResetTimer = null;
    }
    el.textContent = msg;
    el.title = msg || "";
    if (!opts.persist && msg && msg !== "Ready") {
      const ms = Number.isFinite(opts.timeout) ? opts.timeout : 4000;
      statusResetTimer = setTimeout(() => {
        statusResetTimer = null;
        const curEl = document.getElementById("status-msg");
        if (curEl && curEl.textContent === msg) {
          curEl.textContent = "Ready";
          curEl.title = "Ready";
        }
      }, ms);
    }
  }

  function getActiveLayer() {
    return state.layers.find((l) => l.id === state.activeLayerId) || null;
  }

  function pushUndo() {
    state.undoStack.push(snapshotStateForUndo());
    if (state.undoStack.length > 50) state.undoStack.shift();
    state.redoStack = [];
    updateUndoButtons();
    scheduleAutosave(true);
  }

  function syncAfterUndoRedo() {
    state.selectedSubType = "feature";
    state.selectedSubIndex = -1;
    syncActiveLayerSelectionToState();
    // Keep the Inspector's list if it still holds the selection (the arrows select one feature at a time)
    const sel = state.selectedFeatureIds || [];
    if (sel.length !== 1 || !multiSelectIds.includes(sel[0])) multiSelectIds = [...sel];
    multiSelectIdx = state.selectedFeatureId ? Math.max(0, multiSelectIds.indexOf(state.selectedFeatureId)) : 0;
    refreshAll();
    const { feat } = findSelectedFeatureAndLayer();
    showInspector(feat);
    updateMultiNav();
    syncSelectButtonLabel();
    if (state.tool === "edit") {
      renderVertexMarkers();
      updateEditHelperBar();
    }
    updateUndoButtons();
  }

  function isLayoutModeActive() {
    return typeof unlockedHooks.isLayoutModeActive === "function"
      ? unlockedHooks.isLayoutModeActive()
      : !!document.querySelector(".workspace")?.classList.contains("layout-mode");
  }

  function undo() {
    if (isLayoutModeActive()) {
      if (typeof unlockedHooks.layoutUndo === "function") unlockedHooks.layoutUndo();
      return;
    }
    // While drawing, Undo removes the last vertex and keeps the tool (Round 14 review).
    if ((state.tool === "line" || state.tool === "polygon" || state.tool === "transect") && drawCoords.length > 0) {
      drawCoords.pop();
      updateDrawPreview();
      updateUndoButtons();
      setStatus("Removed last vertex");
      return;
    }
    if (!state.undoStack.length) return;
    state.redoStack.push(snapshotStateForUndo());
    const prev = state.undoStack.pop();
    state.layers = prev.layers;
    state.activeLayerId = prev.activeLayerId;
    state.selectedFeatureId = prev.selectedFeatureId;
    syncAfterUndoRedo();
    scheduleAutosave(true);
    setStatus("Undid last action");
  }

  function redo() {
    if (isLayoutModeActive()) {
      if (typeof unlockedHooks.layoutRedo === "function") unlockedHooks.layoutRedo();
      return;
    }
    finishActiveEdit();
    if (!state.redoStack.length) return;
    state.undoStack.push(snapshotStateForUndo());
    const next = state.redoStack.pop();
    state.layers = next.layers;
    state.activeLayerId = next.activeLayerId;
    state.selectedFeatureId = next.selectedFeatureId;
    syncAfterUndoRedo();
    scheduleAutosave(true);
    setStatus("Redid action");
  }

  function isLayerEditable(l) {
    return Boolean(l && l.visible && !l.locked && l.geometryType !== "raster");
  }

  function updateToolAvailability() {
    const l = getActiveLayer();
    const canEdit = isLayerEditable(l);
    const createBtn = document.getElementById("tool-create");
    const editBtn = document.getElementById("tool-edit");
    if (createBtn) {
      createBtn.disabled = !canEdit;
      createBtn.classList.toggle("active", state.tool === "point" || state.tool === "line" || state.tool === "polygon");
      const labelMap = { point: "+ Point", line: "+ Line", polygon: "+ Polygon" };
      createBtn.textContent = canEdit && labelMap[l.geometryType] ? labelMap[l.geometryType] : "+ Create";
    }
    if (editBtn) {
      editBtn.disabled = !canEdit;
      editBtn.classList.toggle("active", state.tool === "edit");
    }
    if (!canEdit && state.tool !== "select" && state.tool !== "pan" && state.tool !== "transect") {
      setTool("pan");
    }
    updateEditHelperBar();
    syncSelectButtonLabel();
  }

  function updateUndoButtons() {
    const inLayout = isLayoutModeActive();
    const undoBtn = document.getElementById("btn-undo");
    const redoBtn = document.getElementById("btn-redo");
    if (undoBtn) {
      undoBtn.disabled = inLayout
        ? !(typeof unlockedHooks.hasLayoutUndo === "function" && unlockedHooks.hasLayoutUndo())
        : (state.undoStack.length === 0 && drawCoords.length === 0);
    }
    if (redoBtn) {
      redoBtn.disabled = inLayout
        ? !(typeof unlockedHooks.hasLayoutRedo === "function" && unlockedHooks.hasLayoutRedo())
        : state.redoStack.length === 0;
    }
    updateToolAvailability();
  }

  function defaultStyle(color = "#2563eb") {
    return {
      mode: "single",
      fill: color,
      stroke: "#1e293b",
      fillOpacity: 0.75,
      strokeOpacity: 0.95,
      size: 7,
      strokeWidth: 2,
      field: "",
      ramp: "blues",
      gradMode: "classes",
      gradClasses: 5,
      gradMethod: "jenks",
      gradCurve: "linear",
      categoryColors: {},
      labelField: "",
      labelFont: "Noto Sans Regular",
      labelSize: 12,
      labelColor: "#0f172a",
      labelHaloColor: "#ffffff",
      labelHaloWidth: 1.5,
      labelAnchor: "top",
      labelOffset: 1.0,
      labelNoOverlap: true,
      pointShape: "circle",
      showFill: true,
      showStroke: true,
      allScales: true,
      minZoom: 0,
      maxZoom: 24
    };
  }

  function hexToRgba(hex, alpha = 1) {
    const clean = String(hex || "#1e293b").replace("#", "");
    const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
    const r = parseInt(full.slice(0, 2), 16) || 0;
    const g = parseInt(full.slice(2, 4), 16) || 0;
    const b = parseInt(full.slice(4, 6), 16) || 0;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function buildSymbolPath(ctx, shape) {
    ctx.beginPath();
    if (shape === "square") {
      ctx.rect(24, 24, 48, 48);
    } else if (shape === "triangle") {
      ctx.moveTo(48, 20); ctx.lineTo(74, 70); ctx.lineTo(22, 70); ctx.closePath();
    } else if (shape === "diamond") {
      ctx.moveTo(48, 19); ctx.lineTo(77, 48); ctx.lineTo(48, 77); ctx.lineTo(19, 48); ctx.closePath();
    } else if (shape === "star") {
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 28 : 12.5;
        const a = (Math.PI / 5) * i - Math.PI / 2;
        const x = 48 + Math.cos(a) * r;
        const y = 48 + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
    } else if (shape === "pin") {
      ctx.moveTo(48, 78);
      ctx.bezierCurveTo(35, 60, 26, 48, 26, 37);
      ctx.arc(48, 37, 22, Math.PI, 0, false);
      ctx.bezierCurveTo(70, 48, 61, 60, 48, 78);
      ctx.closePath();
      ctx.moveTo(55, 37);
      ctx.arc(48, 37, 7, 0, Math.PI * 2, true);
    } else if (shape === "teardrop") {
      ctx.moveTo(48, 78);
      ctx.bezierCurveTo(35, 60, 26, 48, 26, 37);
      ctx.arc(48, 37, 22, Math.PI, 0, false);
      ctx.bezierCurveTo(70, 48, 61, 60, 48, 78);
      ctx.closePath();
    } else if (shape === "tree") {
      ctx.moveTo(48, 17); ctx.lineTo(66, 40); ctx.lineTo(56, 40);
      ctx.lineTo(70, 58); ctx.lineTo(52, 58); ctx.lineTo(52, 75);
      ctx.lineTo(44, 75); ctx.lineTo(44, 58); ctx.lineTo(26, 58);
      ctx.lineTo(40, 40); ctx.lineTo(30, 40); ctx.closePath();
    } else if (shape === "flag") {
      ctx.rect(28, 20, 6, 56);
      ctx.moveTo(34, 21); ctx.lineTo(70, 32); ctx.lineTo(34, 45); ctx.closePath();
    } else if (shape === "home") {
      ctx.moveTo(48, 20); ctx.lineTo(74, 42); ctx.lineTo(67, 42);
      ctx.lineTo(67, 72); ctx.lineTo(29, 72); ctx.lineTo(29, 42);
      ctx.lineTo(22, 42); ctx.closePath();
    } else {
      ctx.arc(48, 48, 24, 0, Math.PI * 2);
    }
  }

  // Draw one point symbol on any canvas, the same size as on the map (radius in pixels)
  function drawPointSymbol(ctx, shape, x, y, radius, fill, stroke, strokeW) {
    ctx.save();
    if (!shape || shape === "circle") {
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.lineWidth = strokeW;
    } else {
      const k = radius / 20;
      ctx.translate(x - 48 * k, y - 48 * k);
      ctx.scale(k, k);
      buildSymbolPath(ctx, shape);
      ctx.lineWidth = Math.max(1.5, strokeW * 2.4);
      ctx.lineJoin = "round";
    }
    if (stroke) { ctx.strokeStyle = stroke; ctx.stroke(); }
    if (fill) { ctx.fillStyle = fill; ctx.fill("evenodd"); }
    ctx.restore();
  }

  function legendSymbolHtml(item, maxR) {
    const w = Math.ceil(maxR * 2.8) + 4;
    const h = Math.ceil(item.radius * 2.8) + 4;
    const c = document.createElement("canvas");
    c.width = w * 2;
    c.height = h * 2;
    const ctx = c.getContext("2d");
    ctx.scale(2, 2);
    drawPointSymbol(ctx, item.shape, w / 2, h / 2, item.radius, item.color, item.stroke || "#1e293b", 1);
    return `<img src="${c.toDataURL()}" width="${w}" height="${h}" alt="" style="flex-shrink:0;" />`;
  }

  function getVectorSymbolImage(shape, fillHex, strokeHex, strokeW, fillOp, strokeOp) {
    const key = `sl-vec-${shape}-${fillHex}-${strokeHex}-${strokeW}-${fillOp}-${strokeOp}`.replace(/[^a-z0-9_-]/gi, "_");
    if (!map) return key;
    if (map.hasImage(key)) return key;
    const size = 96;
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const ctx = c.getContext("2d");
    buildSymbolPath(ctx, shape);
    if (strokeOp > 0 && strokeW > 0) {
      ctx.strokeStyle = hexToRgba(strokeHex, strokeOp);
      ctx.lineWidth = Math.max(1.5, strokeW * 2.4);
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.stroke();
    }
    if (fillOp > 0) {
      ctx.fillStyle = hexToRgba(fillHex, fillOp);
      ctx.fill("evenodd");
    }
    const imgData = ctx.getImageData(0, 0, size, size);
    map.addImage(key, imgData, { pixelRatio: 2 });
    return key;
  }

  function ensureFeatureIds(fc) {
    (fc.features || []).forEach((f) => {
      if (!f.properties) f.properties = {};
      if (!f.properties._id) f.properties._id = uid("feat");
    });
    return fc;
  }

  function detectGeometryType(fc) {
    for (const f of fc?.features || []) {
      const t = f.geometry?.type || "";
      if (t.includes("Point")) return "point";
      if (t.includes("Line")) return "line";
      if (t.includes("Polygon")) return "polygon";
    }
    return "point";
  }

  function createLayer(name, geometryType = "point", geojson = { type: "FeatureCollection", features: [] }, color) {
    const palColor = color || CATEGORY_PALETTE[state.layers.length % CATEGORY_PALETTE.length];
    const gtype = geometryType || detectGeometryType(geojson);
    const st = defaultStyle(palColor);
    if (gtype === "line" && color) st.stroke = color;
    st.labelAnchor = gtype === "polygon" ? "inside-center" : (gtype === "line" ? "line-above" : "top");
    const layer = {
      id: uid("lyr"),
      name,
      geometryType: gtype,
      visible: true,
      locked: false,
      fields: [],
      geojson: ensureFeatureIds(geojson),
      style: st
    };
    state.layers.unshift(layer);
    state.activeLayerId = layer.id;
    return layer;
  }

  function importSplitFeatureCollection(fc, baseName) {
    const buckets = { point: [], line: [], polygon: [] };
    (fc?.features || []).forEach((f) => {
      const t = f.geometry?.type || "";
      if (t.includes("Point")) buckets.point.push(f);
      else if (t.includes("Line")) buckets.line.push(f);
      else if (t.includes("Polygon")) buckets.polygon.push(f);
    });
    const nonEmpty = Object.entries(buckets).filter(([, arr]) => arr.length > 0);
    if (!nonEmpty.length) {
      return [createLayer(baseName, "point", { type: "FeatureCollection", features: [] })];
    }
    const labels = { point: "Points", line: "Lines", polygon: "Polygons" };
    return nonEmpty.map(([gtype, features]) => {
      const lname = nonEmpty.length === 1 ? baseName : `${baseName} (${labels[gtype]})`;
      return createLayer(lname, gtype, { type: "FeatureCollection", features });
    });
  }

  function hexToRgb(hex) {
    const h = String(hex || "#000000").replace("#", "");
    const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.padEnd(6, "0");
    const n = parseInt(full, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function rgbToHex(r, g, b) {
    const toHex = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }

  function lerpHexColor(c1, c2, t) {
    const [r1, g1, b1] = hexToRgb(c1);
    const [r2, g2, b2] = hexToRgb(c2);
    return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
  }

  function sampleRampColor(ramp, t) {
    const clamped = Math.max(0, Math.min(1, t));
    if (!ramp.length) return "#2563eb";
    if (ramp.length === 1) return ramp[0];
    const scaled = clamped * (ramp.length - 1);
    const idx = Math.min(ramp.length - 2, Math.floor(scaled));
    return lerpHexColor(ramp[idx], ramp[idx + 1], scaled - idx);
  }

  function sampleRampColors(ramp, count) {
    if (count <= 1) return [sampleRampColor(ramp, 0.5)];
    const out = [];
    for (let i = 0; i < count; i++) out.push(sampleRampColor(ramp, i / (count - 1)));
    return out;
  }

  function mapValueWithMidpoint(val, min, max, midpoint) {
    if (!Number.isFinite(max) || !Number.isFinite(min) || max <= min) return 0.5;
    const rawMid = (midpoint !== undefined && midpoint !== null && String(midpoint).trim() !== "")
      ? Number(midpoint)
      : (min + max) / 2;
    if (!Number.isFinite(rawMid)) return Math.max(0, Math.min(1, (val - min) / (max - min)));
    const mid = Math.max(min + 1e-9, Math.min(max - 1e-9, rawMid));
    if (val <= mid) return Math.max(0, Math.min(0.5, 0.5 * ((val - min) / (mid - min))));
    return Math.max(0.5, Math.min(1, 0.5 + 0.5 * ((val - mid) / (max - mid))));
  }

  function evaluateAttributeConditions(props, conditions, joinOp = "AND") {
    if (!Array.isArray(conditions) || !conditions.length) return true;
    const evalOne = (c) => {
      if (!c || !c.field) return true;
      const raw = props?.[c.field];
      const op = c.op || "=";
      const val = String(c.val ?? "");
      const caseSens = !!c.caseSensitive;
      const sRaw = String(raw ?? "");
      const cmpRaw = caseSens ? sRaw : sRaw.toLowerCase();
      const cmpVal = caseSens ? val : val.toLowerCase();
      if (op === "contains") return cmpRaw.includes(cmpVal);
      if (op === "starts") return cmpRaw.startsWith(cmpVal);
      const numVal = Number(val);
      const rNum = Number(raw);
      const bothNum = val.trim() !== "" && !Number.isNaN(numVal) && raw !== "" && raw !== null && raw !== undefined && !Number.isNaN(rNum);
      if (op === "=") return bothNum ? rNum === numVal : cmpRaw === cmpVal;
      if (op === "!=") return bothNum ? rNum !== numVal : cmpRaw !== cmpVal;
      if (op === ">") return bothNum && rNum > numVal;
      if (op === ">=") return bothNum && rNum >= numVal;
      if (op === "<") return bothNum && rNum < numVal;
      if (op === "<=") return bothNum && rNum <= numVal;
      return false;
    };
    if (String(joinOp).toUpperCase() === "OR") return conditions.some(evalOne);
    return conditions.every(evalOne);
  }

  function matchesLayerFilter(feature, filter) {
    if (!filter || !Array.isArray(filter.conditions) || !filter.conditions.length) return true;
    return evaluateAttributeConditions(feature?.properties, filter.conditions, filter.joinOp || "AND");
  }

  function computeJenksBreaks(sorted, k) {
    const uniq = Array.from(new Set(sorted));
    if (uniq.length <= k) {
      const mid = [];
      for (let i = 0; i < uniq.length - 1; i++) mid.push((uniq[i] + uniq[i + 1]) / 2);
      return mid;
    }
    let data = sorted;
    if (data.length > 350) {
      data = [];
      for (let i = 0; i < 350; i++) data.push(sorted[Math.floor((i * (sorted.length - 1)) / 349)]);
    }
    const n = data.length;
    const mat1 = Array.from({ length: n + 1 }, () => new Array(k + 1).fill(0));
    const mat2 = Array.from({ length: n + 1 }, () => new Array(k + 1).fill(Infinity));
    for (let i = 1; i <= k; i++) {
      mat1[1][i] = 1;
      mat2[1][i] = 0;
    }
    for (let l = 2; l <= n; l++) {
      let sum = 0;
      let sumSq = 0;
      for (let m = 1; m <= l; m++) {
        const lower = l - m + 1;
        const val = data[lower - 1];
        sum += val;
        sumSq += val * val;
        const variance = sumSq - (sum * sum) / m;
        const i4 = lower - 1;
        if (i4 !== 0) {
          for (let j = 2; j <= k; j++) {
            const candidate = variance + mat2[i4][j - 1];
            if (mat2[l][j] >= candidate) {
              mat1[l][j] = lower;
              mat2[l][j] = candidate;
            }
          }
        }
      }
      mat1[l][1] = 1;
      mat2[l][1] = sumSq - (sum * sum) / l;
    }
    const breaks = new Array(k - 1);
    let kIdx = n;
    for (let j = k; j >= 2; j--) {
      const id = mat1[kIdx][j] - 1;
      breaks[j - 2] = data[id];
      kIdx = mat1[kIdx][j] - 1;
    }
    return breaks;
  }

  function computeClassBreaks(nums, k, method) {
    const sorted = [...nums].sort((a, b) => a - b);
    const min = sorted[0];
    const max = sorted[sorted.length - 1];
    if (max <= min || k < 2) return [];
    let raw = [];
    if (method === "equal") {
      const step = (max - min) / k;
      for (let i = 1; i < k; i++) raw.push(min + step * i);
    } else if (method === "quantile") {
      for (let i = 1; i < k; i++) raw.push(sorted[Math.floor((i * sorted.length) / k)]);
    } else if (method === "stddev") {
      const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
      const variance = sorted.reduce((a, b) => a + (b - mean) * (b - mean), 0) / sorted.length;
      const sd = Math.sqrt(variance) || (max - min) / k;
      const half = (k - 1) / 2;
      for (let i = 0; i < k - 1; i++) {
        raw.push(mean + (i - half + 0.5) * sd);
      }
    } else {
      raw = computeJenksBreaks(sorted, k);
    }
    const allowMax = method !== "equal" && method !== "stddev";
    const clean = [];
    for (const b of raw) {
      const belowTop = allowMax ? b <= max : b < max;
      if (b > min && belowTop && (!clean.length || b > clean[clean.length - 1] + 1e-9)) {
        clean.push(b);
      }
    }
    return clean;
  }

  function applyCurve(t, curve) {
    if (curve === "geometric") return t * t;
    if (curve === "log") return Math.log(1 + 9 * t) / Math.LN10;
    return t;
  }

  function inspectCustomBreaks(str, min, max) {
    if (typeof str !== "string" || !str.trim()) {
      return { valid: [], badTokens: [], outOfRange: [] };
    }
    const tokens = str.split(/[,\s;]+/).map((t) => t.trim()).filter(Boolean);
    const badTokens = [];
    const outOfRange = [];
    const valid = [];
    const hasBounds = Number.isFinite(min) && Number.isFinite(max);
    for (const tok of tokens) {
      const n = Number(tok);
      if (!Number.isFinite(n)) {
        badTokens.push(tok);
      } else if (hasBounds && (n <= min || n >= max)) {
        outOfRange.push(tok);
      } else {
        valid.push(n);
      }
    }
    return {
      valid: Array.from(new Set(valid)).sort((a, b) => a - b),
      badTokens,
      outOfRange
    };
  }

  function parseCustomBreaks(str) {
    return inspectCustomBreaks(str).valid;
  }

  function sampleRasterValuesForStats(raster, maxSamples = 4000) {
    const vals = raster?.values || getActiveBand(raster)?.values || [];
    const nodata = raster?.nodata;
    const valid = [];
    const step = Math.max(1, Math.floor(vals.length / maxSamples));
    for (let i = 0; i < vals.length; i += step) {
      const v = vals[i];
      if (v !== undefined && Number.isFinite(v) && (nodata === null || nodata === undefined || v !== nodata)) {
        valid.push(v);
      }
    }
    return valid;
  }

  function computeRasterClassBreaks(raster, style) {
    const band = raster?.values ? raster : getActiveBand(raster);
    const nums = sampleRasterValuesForStats(raster, 4000);
    const min = Number.isFinite(band?.min) ? band.min : (nums.length ? Math.min(...nums) : 0);
    const max = Number.isFinite(band?.max) ? band.max : (nums.length ? Math.max(...nums) : min);
    const custom = parseCustomBreaks(style?.customBreaks || "");
    if (custom.length > 0) {
      const inRange = custom.filter((b) => b > min && b < max);
      return inRange;
    }
    const k = Math.max(2, Math.min(9, Number(style?.gradClasses ?? 5)));
    const method = style?.gradMethod || "jenks";
    if (!nums.length) return [];
    const breaks = computeClassBreaks(nums, k, method);
    if (breaks.length > 0) return breaks;
    if (max <= min) return [];
    const out = [];
    for (let i = 1; i < k; i++) out.push(min + ((max - min) * i) / k);
    return out;
  }

  function getRasterUniqueValuesInfo(raster, maxCount = 64) {
    const vals = raster?.values || getActiveBand(raster)?.values || [];
    const nodata = raster?.nodata;
    const seen = new Set();
    let extraCount = 0;
    const extraSeen = new Set();
    for (let i = 0; i < vals.length; i++) {
      const v = vals[i];
      if (v === undefined || !Number.isFinite(v) || (nodata !== null && nodata !== undefined && v === nodata)) continue;
      const rounded = Math.abs(v - Math.round(v)) < 1e-6 ? Math.round(v) : Number(v.toFixed(4));
      if (seen.has(rounded)) continue;
      if (seen.size < maxCount) {
        seen.add(rounded);
      } else if (!extraSeen.has(rounded)) {
        extraSeen.add(rounded);
        extraCount++;
      }
    }
    return { values: Array.from(seen).sort((a, b) => a - b), extraCount };
  }

  function getRasterUniqueValues(raster, maxCount = 64) {
    return getRasterUniqueValuesInfo(raster, maxCount).values;
  }

  function formatLegendNumbers(values) {
    const finite = values.filter((v) => Number.isFinite(v));
    if (!finite.length) return values.map(() => "—");
    const range = Math.max(...finite) - Math.min(...finite);
    const allWhole = finite.every((v) => Math.abs(v - Math.round(v)) < 1e-9);
    let decimals = allWhole ? 0 : (range > 0 && range < 0.1 ? 3 : (range > 0 && range < 10 ? 2 : 1));
    if (decimals > 0) {
      const distinct = Array.from(new Set(finite));
      while (decimals < 3) {
        const seen = new Set();
        let collision = false;
        for (const v of distinct) {
          const s = v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
          if (seen.has(s)) { collision = true; break; }
          seen.add(s);
        }
        if (!collision) break;
        decimals++;
      }
    }
    return values.map((v) => {
      if (!Number.isFinite(v)) return "—";
      const s = v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
      return s.replace(/^-/, "\u2212");
    });
  }

  function formatRangeText(lo, hi) {
    const [a, b] = formatLegendNumbers([lo, hi]);
    return `${a} to ${b}`;
  }

  function formatClassRangeLabel(loStr, hiStr, loVal, hiVal) {
    if (Math.abs(hiVal - loVal) < 1e-9 || loStr === hiStr) return loStr;
    return `${loStr} to ${hiStr}`;
  }

  function pickProportionalLegendValues(maxVal, minVal = null) {
    if (!Number.isFinite(maxVal) || maxVal <= 0) return [];
    if (minVal === maxVal) return [maxVal];
    const hasMin = Number.isFinite(minVal) && minVal > 0 && minVal < maxVal;
    // Narrow ranges (e.g. 2 to 4.8): pick up to 3 round values spread inside [minVal, maxVal]
    if (hasMin && (maxVal / minVal) < 10) {
      const span = maxVal - minVal;
      const stepMag = Math.pow(10, Math.floor(Math.log10(span || 1)));
      const niceSteps = [0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10];
      let cands = [];
      for (const mult of niceSteps) {
        const step = Number((stepMag * mult).toPrecision(12));
        if (!(step > 0)) continue;
        const start = Math.ceil(minVal / step - 1e-9) * step;
        const vals = [];
        const count = Math.min(200, Math.floor((maxVal - start) / step + 1e-9) + 1);
        for (let k = 0; k < count; k++) {
          const rv = Number((start + k * step).toPrecision(12));
          if (rv >= minVal && rv <= maxVal) vals.push(rv);
        }
        if (vals.length >= 3 && vals.length <= 5) { cands = vals; break; }
        if (!cands.length && vals.length >= 2) cands = vals;
      }
      if (cands.length >= 3) {
        return [cands[cands.length - 1], cands[Math.floor((cands.length - 1) / 2)], cands[0]];
      }
      if (cands.length > 0) return [...cands].reverse();
      return [maxVal, minVal];
    }
    const mag = Math.pow(10, Math.floor(Math.log10(maxVal)));
    const mults = [5, 2, 1];
    const cands = [];
    for (let exp = 0; exp >= -4; exp--) {
      const base = mag * Math.pow(10, exp);
      for (const m of mults) {
        const v = Number((m * base).toPrecision(6));
        if (v > 0 && v <= maxVal) cands.push(v);
      }
    }
    if (!cands.length) return [maxVal];
    const top = cands[0];
    const picked = [top];
    const midTarget = top / 5;
    const lowTarget = top / 50;
    const pickClosest = (target) => {
      let best = null;
      let bestRatio = Infinity;
      for (const c of cands) {
        if (picked.includes(c) || c >= picked[picked.length - 1]) continue;
        const ratio = Math.abs(Math.log(c / target));
        if (ratio < bestRatio) { bestRatio = ratio; best = c; }
      }
      if (best !== null) picked.push(best);
    };
    pickClosest(midTarget);
    pickClosest(lowTarget);
    return picked;
  }

  function computePaint(layer) {
    const s = layer.style;
    if (layer.geometryType === "raster" && layer.raster) {
      const r = layer.raster;
      if (rasterIsRgb(r)) {
        const rName = getBandById(r, r.show.r.band)?.name || "Red";
        const gName = getBandById(r, r.show.g.band)?.name || "Green";
        const bName = getBandById(r, r.show.b.band)?.name || "Blue";
        return {
          colorExpr: s.fill,
          strokeExpr: s.stroke,
          radiusExpr: 7,
          legendItems: [
            { key: "R", label: `Red: ${rName}`, color: "#dc2626" },
            { key: "G", label: `Green: ${gName}`, color: "#16a34a" },
            { key: "B", label: `Blue: ${bName}`, color: "#2563eb" }
          ],
          continuousMeta: null
        };
      }
      const band = getActiveBand(r) || { values: new Float32Array(0), min: 0, max: 1 };
      const ramp = COLOR_RAMPS[s.ramp] || COLOR_RAMPS.viridis;
      const legendItems = [];
      let continuousMeta = null;
      const mode = s.gradMode || "classes";
      if (mode === "continuous") {
        const isAspect = s.ramp === "aspect" || r.terrainType === "aspect";
        const hasCustomMid = !isAspect && s.ramp === "rdylbu" && s.midpoint !== undefined && s.midpoint !== null && String(s.midpoint).trim() !== "" && Number.isFinite(Number(s.midpoint));
        continuousMeta = isAspect
          ? { min: 0, max: 360, ramp, curve: "linear", midpoint: null, isAspect: true }
          : { min: band.min, max: band.max, ramp, curve: "linear", midpoint: hasCustomMid ? Number(s.midpoint) : null };
      } else if (mode === "unique") {
        if (!s.uniqueColors || typeof s.uniqueColors !== "object") s.uniqueColors = {};
        if (!s.uniqueLabels || typeof s.uniqueLabels !== "object") s.uniqueLabels = {};
        const uvals = getRasterUniqueValues(r, 64);
        uvals.forEach((v, i) => {
          const key = String(v);
          if (!s.uniqueColors[key]) s.uniqueColors[key] = CATEGORY_PALETTE[i % CATEGORY_PALETTE.length];
          const label = s.uniqueLabels[key] !== undefined && s.uniqueLabels[key] !== ""
            ? s.uniqueLabels[key]
            : key;
          legendItems.push({ key, label, color: s.uniqueColors[key] });
        });
      } else {
        const breaks = computeRasterClassBreaks(r, s);
        const classCount = breaks.length + 1;
        const min = Number.isFinite(band.min) ? band.min : 0;
        const max = Number.isFinite(band.max) ? band.max : min;
        const hasCustomMid = s.ramp === "rdylbu" && s.midpoint !== undefined && s.midpoint !== null && String(s.midpoint).trim() !== "" && Number.isFinite(Number(s.midpoint));
        const colors = hasCustomMid
          ? Array.from({ length: classCount }, (_, i) => {
              const lo = i === 0 ? min : breaks[i - 1];
              const hi = i === classCount - 1 ? max : breaks[i];
              return sampleRampColor(ramp, mapValueWithMidpoint((lo + hi) / 2, min, max, s.midpoint));
            })
          : sampleRampColors(ramp, classCount);
        const rBounds = [min, ...breaks, max];
        const rLabels = formatLegendNumbers(rBounds);
        for (let i = 0; i < classCount; i++) {
          legendItems.push({ label: formatClassRangeLabel(rLabels[i], rLabels[i + 1], rBounds[i], rBounds[i + 1]), color: colors[i] });
        }
      }
      return { colorExpr: s.fill, strokeExpr: s.stroke, radiusExpr: 7, legendItems, continuousMeta };
    }
    const features = layer.geojson.features || [];
    let colorExpr = s.fill;
    let strokeExpr = s.stroke;
    let radiusExpr = Math.max(4.5, s.size);
    const legendItems = [];
    let continuousMeta = null;
    let vectorPaintMeta = null;

    if (s.mode === "category" && s.field) {
      if (!s.categoryColors || typeof s.categoryColors !== "object") s.categoryColors = {};
      const vals = Array.from(
        new Set(features.map((f) => f.properties?.[s.field]).filter((v) => v !== undefined && v !== null && v !== ""))
      ).slice(0, 24);
      if (vals.length) {
        const fillMatch = ["match", ["to-string", ["get", s.field]]];
        const strokeMatch = ["match", ["to-string", ["get", s.field]]];
        vals.forEach((v, i) => {
          const key = String(v);
          const defFill = CATEGORY_PALETTE[i % CATEGORY_PALETTE.length];
          const defStroke = s.stroke || "#1e293b";
          if (!s.categoryColors[key]) {
            s.categoryColors[key] = { fill: defFill, stroke: layer.geometryType === "line" ? defFill : defStroke };
          }
          const entry = s.categoryColors[key];
          const fCol = entry.fill || defFill;
          const sCol = entry.stroke || defStroke;
          fillMatch.push(key, fCol);
          strokeMatch.push(key, sCol);
          legendItems.push({ type: "category", key, label: key, fill: fCol, stroke: sCol });
        });
        fillMatch.push("#94a3b8");
        strokeMatch.push(s.stroke || "#475569");
        colorExpr = fillMatch;
        strokeExpr = strokeMatch;
      }
    } else if (s.mode === "graduated" && s.field) {
      const nums = features.map((f) => Number(f.properties?.[s.field])).filter((n) => !Number.isNaN(n));
      if (nums.length) {
        const min = Math.min(...nums);
        const max = Math.max(...nums);
        const ramp = COLOR_RAMPS[s.ramp] || COLOR_RAMPS.blues;
        if (max > min) {
          const hasCustomMid = s.ramp === "rdylbu" && s.midpoint !== undefined && s.midpoint !== null && String(s.midpoint).trim() !== "" && Number.isFinite(Number(s.midpoint));
          if (s.gradMode === "continuous") {
            const curve = s.gradCurve || "linear";
            const expr = ["interpolate", ["linear"], ["to-number", ["get", s.field], min]];
            if (hasCustomMid) {
              const mid = Math.max(min + 1e-9, Math.min(max - 1e-9, Number(s.midpoint)));
              const pts = [
                [min, sampleRampColor(ramp, 0)],
                [(min + mid) / 2, sampleRampColor(ramp, 0.25)],
                [mid, sampleRampColor(ramp, 0.5)],
                [(mid + max) / 2, sampleRampColor(ramp, 0.75)],
                [max, sampleRampColor(ramp, 1)]
              ];
              pts.forEach(([val, col], i) => {
                if (i === 0 || val > expr[expr.length - 2] + 1e-9) expr.push(val, col);
              });
            } else {
              const stops = 6;
              for (let i = 0; i <= stops; i++) {
                const t = i / stops;
                const val = min + (max - min) * applyCurve(t, curve);
                const col = sampleRampColor(ramp, t);
                if (i === 0 || val > expr[expr.length - 2] + 1e-9) {
                  expr.push(val, col);
                }
              }
            }
            colorExpr = expr;
            continuousMeta = { min, max, ramp, curve, midpoint: hasCustomMid ? Number(s.midpoint) : null };
            vectorPaintMeta = { mode: "graduated", gradMode: "continuous", field: s.field, min, max, ramp, curve, midpoint: hasCustomMid ? Number(s.midpoint) : null, stops: expr.slice(3) };
          } else {
            const custom = parseCustomBreaks(s.customBreaks || "");
            let breaks;
            if (custom.length > 0) {
              breaks = custom.filter((b) => b > min && b < max);
            } else {
              const k = Math.max(2, Math.min(9, Number(s.gradClasses ?? 5)));
              const method = s.gradMethod || "jenks";
              breaks = computeClassBreaks(nums, k, method);
            }
            const bounds = [min, ...breaks, max];
            const colors = hasCustomMid
              ? Array.from({ length: breaks.length + 1 }, (_, i) => sampleRampColor(ramp, mapValueWithMidpoint((bounds[i] + bounds[i + 1]) / 2, min, max, s.midpoint)))
              : sampleRampColors(ramp, breaks.length + 1);
            if (breaks.length > 0) {
              const expr = ["step", ["to-number", ["get", s.field], min], colors[0]];
              for (let i = 0; i < breaks.length; i++) {
                expr.push(breaks[i], colors[i + 1]);
              }
              colorExpr = expr;
            } else {
              colorExpr = colors[0];
            }
            vectorPaintMeta = { mode: "graduated", gradMode: "classes", field: s.field, min, max, breaks, colors, ramp, midpoint: hasCustomMid ? Number(s.midpoint) : null };
            const allWholeClasses = nums.every((n) => Math.abs(n - Math.round(n)) < 1e-9)
              && breaks.every((b) => Math.abs(b - Math.round(b)) < 1e-9);
            if (allWholeClasses) {
              for (let i = 0; i < colors.length; i++) {
                const lo = Math.round(bounds[i]);
                const isLast = i === colors.length - 1;
                const hi = isLast ? Math.round(bounds[i + 1]) : Math.max(lo, Math.round(bounds[i + 1]) - 1);
                const [loLbl, hiLbl] = formatLegendNumbers([lo, hi]);
                legendItems.push({ label: formatClassRangeLabel(loLbl, hiLbl, lo, hi), color: colors[i] });
              }
            } else {
              const vLabels = formatLegendNumbers(bounds);
              // When the top class is the maximum alone, the class below it ends at the next-largest value.
              const below = breaks[breaks.length - 1] === max ? Math.max(...nums.filter((n) => n < max)) : null;
              for (let i = 0; i < colors.length; i++) {
                const nextToTop = below !== null && i === colors.length - 2;
                const hi = nextToTop ? below : bounds[i + 1];
                const hiLbl = nextToTop ? formatLegendNumbers([...bounds, below]).pop() : vLabels[i + 1];
                legendItems.push({ label: formatClassRangeLabel(vLabels[i], hiLbl, bounds[i], hi), color: colors[i] });
              }
            }
          }
        }
      }
    } else if (s.mode === "proportional" && s.field) {
      const nums = features
        .map((f) => {
          const rv = f.properties?.[s.field];
          return (rv === null || rv === undefined || rv === "") ? NaN : Number(rv);
        })
        .filter((n) => Number.isFinite(n) && n > 0);
      if (nums.length) {
        const min = Math.min(...nums);
        const max = Math.max(...nums);
        const maxR = Math.max(3, 3 * Number(s.size ?? 7));
        const valExpr = ["to-number", ["get", s.field], -1];
        radiusExpr = [
          "case",
          ["all", ["has", s.field], [">", valExpr, 0]],
          ["max", 1.5, ["*", maxR, ["sqrt", ["/", valExpr, max]]]],
          0
        ];
        vectorPaintMeta = { mode: "proportional", field: s.field, min, max, maxR };
        const roundVals = pickProportionalLegendValues(max, min);
        roundVals.forEach((v) => {
          const r = Math.max(1.5, maxR * Math.sqrt(v / max));
          legendItems.push({
            type: "proportional",
            value: v,
            radius: r,
            label: v.toLocaleString("en-US"),
            color: s.fill,
            stroke: s.stroke,
            shape: s.pointShape || "circle"
          });
        });
      }
    }

    return { colorExpr, strokeExpr, radiusExpr, legendItems, continuousMeta, vectorPaintMeta };
  }

  const _renderedRasterSources = new Map();

  function syncMapLayers() {
    if (!map || !map.getStyle()) return;

    const styleObj = map.getStyle();
    const keepSources = new Set(["osm-tiles", "draw-preview-src", "selected-highlight-src", "v3-profile-hover-src"]);
    state.layers.forEach((l) => {
      keepSources.add(`src_${l.id}`);
      keepSources.add(`src_${l.id}_lbl`);
    });

    (styleObj.layers || []).forEach((ml) => {
      if (ml.id.startsWith("lyr_") && !keepSources.has(ml.source)) {
        if (map.getLayer(ml.id)) map.removeLayer(ml.id);
      }
    });
    Object.keys(styleObj.sources || {}).forEach((srcId) => {
      if (srcId.startsWith("src_") && !keepSources.has(srcId)) {
        if (map.getSource(srcId)) map.removeSource(srcId);
        _renderedRasterSources.delete(srcId);
      }
    });

    for (let i = state.layers.length - 1; i >= 0; i--) {
      const l = state.layers[i];
      if (!l.visible) clearHiddenLayerSelection(l);
      const srcId = `src_${l.id}`;
      const vis = l.visible ? "visible" : "none";
      const gtype = l.geometryType || detectGeometryType(l.geojson);
      const useAll = l.style.allScales !== false;
      const minZ = useAll ? 0 : Math.max(0, Math.min(24, Number(l.style.minZoom ?? 0)));
      const maxZ = useAll ? 24 : Math.max(minZ, Math.min(24, Number(l.style.maxZoom ?? 24)));

      if (gtype === "raster" && l.raster) {
        if (typeof unlockedHooks.renderRasterToDataUrl === "function") {
          const rendered = unlockedHooks.renderRasterToDataUrl(l.raster, l.style);
          const rastId = `lyr_${l.id}_rast`;
          const coordKey = rendered.coordinates ? JSON.stringify(rendered.coordinates) : "";
          const prev = _renderedRasterSources.get(srcId);
          if (!map.getSource(srcId)) {
            map.addSource(srcId, { type: "image", url: rendered.url, coordinates: rendered.coordinates });
            _renderedRasterSources.set(srcId, { url: rendered.url, coordKey });
          } else if (!prev || prev.url !== rendered.url || prev.coordKey !== coordKey) {
            map.getSource(srcId).updateImage({ url: rendered.url, coordinates: rendered.coordinates });
            _renderedRasterSources.set(srcId, { url: rendered.url, coordKey });
          }
          if (!map.getLayer(rastId)) {
            map.addLayer({ id: rastId, type: "raster", source: srcId, paint: { "raster-resampling": "nearest" } });
          }
          map.setLayoutProperty(rastId, "visibility", vis);
          map.setPaintProperty(rastId, "raster-opacity", Number(l.style.fillOpacity ?? 0.85));
          map.setLayerZoomRange(rastId, minZ, maxZ);
        }
        continue;
      }

      const { colorExpr, strokeExpr, radiusExpr } = computePaint(l);

      const filteredData = isLayerFiltered(l)
        ? { type: "FeatureCollection", features: getVisibleFeatures(l) }
        : l.geojson;
      if (!map.getSource(srcId)) {
        map.addSource(srcId, { type: "geojson", data: filteredData, tolerance: 0 });
      } else {
        map.getSource(srcId).setData(filteredData);
      }
      const showFill = l.style.showFill !== false;
      const showStroke = l.style.showStroke !== false;
      const fillOp = showFill ? Number(l.style.fillOpacity ?? l.style.opacity ?? 0.75) : 0;
      const strokeOp = showStroke ? Number(l.style.strokeOpacity ?? 0.95) : 0;
      const strokeW = showStroke ? Math.max(0.5, Number(l.style.strokeWidth ?? 2)) : 0;
      const fillId = `lyr_${l.id}_fill`;
      const lineId = `lyr_${l.id}_line`;
      const ptId = `lyr_${l.id}_pt`;
      const symId = `lyr_${l.id}_sym`;
      const lblId = `lyr_${l.id}_lbl`;
      const lblSrcId = `src_${l.id}_lbl`;

      if (gtype === "polygon") {
        if (!map.getLayer(fillId)) {
          map.addLayer({ id: fillId, type: "fill", source: srcId, paint: {} });
        }
        map.setLayoutProperty(fillId, "visibility", vis);
        map.setPaintProperty(fillId, "fill-color", colorExpr);
        map.setPaintProperty(fillId, "fill-opacity", fillOp);
        map.setLayerZoomRange(fillId, minZ, maxZ);
      }

      if (gtype === "line" || gtype === "polygon") {
        if (!map.getLayer(lineId)) {
          map.addLayer({ id: lineId, type: "line", source: srcId, paint: {} });
        }
        map.setLayoutProperty(lineId, "visibility", vis);
        const lineCol = l.style.mode === "category"
          ? strokeExpr
          : (gtype === "line" && l.style.mode === "graduated" ? colorExpr : l.style.stroke);
        map.setPaintProperty(lineId, "line-color", lineCol);
        map.setPaintProperty(lineId, "line-width", Math.max(0.5, Number(l.style.strokeWidth ?? 2)));
        map.setPaintProperty(lineId, "line-opacity", strokeOp);
        map.setLayerZoomRange(lineId, minZ, maxZ);
      }

      if (gtype === "point") {
        const shape = l.style.pointShape || "circle";
        if (!map.getLayer(ptId)) {
          map.addLayer({ id: ptId, type: "circle", source: srcId, paint: {} });
        }
        if (!map.getLayer(symId)) {
          map.addLayer({
            id: symId,
            type: "symbol",
            source: srcId,
            layout: { "icon-allow-overlap": true, "icon-ignore-placement": true },
            paint: {}
          });
        }
        if (shape === "circle") {
          map.setLayoutProperty(ptId, "visibility", vis);
          map.setPaintProperty(ptId, "circle-color", colorExpr);
          map.setPaintProperty(ptId, "circle-radius", radiusExpr);
          map.setPaintProperty(ptId, "circle-opacity", fillOp);
          map.setPaintProperty(ptId, "circle-stroke-color", l.style.mode === "category" ? strokeExpr : l.style.stroke);
          map.setPaintProperty(ptId, "circle-stroke-opacity", strokeOp);
          const propStrokeW = (l.style.mode === "proportional" && l.style.field && Array.isArray(radiusExpr))
            ? ["case", [">", radiusExpr, 0], strokeW, 0]
            : strokeW;
          map.setPaintProperty(ptId, "circle-stroke-width", propStrokeW);
          map.setLayerZoomRange(ptId, minZ, maxZ);
          map.setLayoutProperty(symId, "visibility", "none");
        } else {
          map.setLayoutProperty(ptId, "visibility", "none");
          map.setLayoutProperty(symId, "visibility", vis);
          let iconExpr = getVectorSymbolImage(shape, l.style.fill, l.style.stroke, strokeW, fillOp, strokeOp);
          if (typeof colorExpr !== "string" && Array.isArray(colorExpr)) {
            if (colorExpr[0] === "match") {
              const strokeMap = {};
              if (Array.isArray(strokeExpr) && strokeExpr[0] === "match") {
                for (let k = 2; k < strokeExpr.length - 1; k += 2) strokeMap[strokeExpr[k]] = strokeExpr[k + 1];
              }
              const expr = ["match", colorExpr[1]];
              for (let k = 2; k < colorExpr.length - 1; k += 2) {
                const catKey = colorExpr[k];
                const catStroke = strokeMap[catKey] || l.style.stroke;
                expr.push(catKey, getVectorSymbolImage(shape, colorExpr[k + 1], catStroke, strokeW, fillOp, strokeOp));
              }
              expr.push(getVectorSymbolImage(shape, colorExpr[colorExpr.length - 1], l.style.stroke, strokeW, fillOp, strokeOp));
              iconExpr = expr;
            } else if (colorExpr[0] === "step") {
              const expr = ["step", colorExpr[1], getVectorSymbolImage(shape, colorExpr[2], l.style.stroke, strokeW, fillOp, strokeOp)];
              for (let k = 3; k < colorExpr.length; k += 2) {
                expr.push(colorExpr[k], getVectorSymbolImage(shape, colorExpr[k + 1], l.style.stroke, strokeW, fillOp, strokeOp));
              }
              iconExpr = expr;
            } else if (colorExpr[0] === "interpolate") {
              const expr = ["step", colorExpr[2], getVectorSymbolImage(shape, colorExpr[4], l.style.stroke, strokeW, fillOp, strokeOp)];
              for (let k = 5; k < colorExpr.length; k += 2) {
                expr.push(colorExpr[k], getVectorSymbolImage(shape, colorExpr[k + 1], l.style.stroke, strokeW, fillOp, strokeOp));
              }
              iconExpr = expr;
            }
          }
          map.setLayoutProperty(symId, "icon-image", iconExpr);
          const iconSize = typeof radiusExpr === "number" ? Math.max(0.45, radiusExpr / 10) : ["/", radiusExpr, 10];
          map.setLayoutProperty(symId, "icon-size", iconSize);
          map.setPaintProperty(symId, "icon-opacity", 1);
          map.setLayerZoomRange(symId, minZ, maxZ);
        }
      }

      const activeLblSource = gtype === "polygon" ? lblSrcId : srcId;
      if (gtype === "polygon") {
        const lblPoints = { type: "FeatureCollection", features: [] };
        if (l.visible && l.style.labelField && typeof turf !== "undefined") {
          const pos = l.style.labelAnchor || "inside-center";
          getVisibleFeatures(l).forEach((f) => {
            if (!f.geometry) return;
            try {
              const bb = turf.bbox(f);
              const cx = (bb[0] + bb[2]) / 2;
              const cy = (bb[1] + bb[3]) / 2;
              let pt = turf.pointOnFeature(f).geometry.coordinates;
              if (pos === "inside-top") pt = [cx, cy + (bb[3] - cy) * 0.45];
              else if (pos === "inside-bottom") pt = [cx, cy - (cy - bb[1]) * 0.45];
              else if (pos === "inside-left") pt = [cx - (cx - bb[0]) * 0.45, cy];
              else if (pos === "inside-right") pt = [cx + (bb[2] - cx) * 0.45, cy];
              else if (pos === "outside-top") pt = [cx, bb[3]];
              else if (pos === "outside-bottom") pt = [cx, bb[1]];
              else if (pos === "outside-left") pt = [bb[0], cy];
              else if (pos === "outside-right") pt = [bb[2], cy];
              else if (pos === "outside-top-left") pt = [bb[0], bb[3]];
              else if (pos === "outside-top-right") pt = [bb[2], bb[3]];
              else if (pos === "outside-bottom-left") pt = [bb[0], bb[1]];
              else if (pos === "outside-bottom-right") pt = [bb[2], bb[1]];
              lblPoints.features.push({
                type: "Feature",
                properties: f.properties,
                geometry: { type: "Point", coordinates: pt }
              });
            } catch {}
          });
        }
        if (!map.getSource(lblSrcId)) {
          map.addSource(lblSrcId, { type: "geojson", data: lblPoints });
        } else {
          map.getSource(lblSrcId).setData(lblPoints);
        }
      }

      if (!map.getLayer(lblId)) {
        map.addLayer({
          id: lblId,
          type: "symbol",
          source: activeLblSource,
          layout: { "text-optional": true },
          paint: {}
        });
      }
      if (l.visible && l.style.labelField) {
        const off = Number(l.style.labelOffset ?? 1.0);
        const noOverlap = l.style.labelNoOverlap !== false;
        let placement = "point";
        let anchor = "top";
        let offset = [0, off];

        if (gtype === "line") {
          const lp = l.style.labelAnchor || "line-above";
          if (lp === "line-on") {
            placement = "line"; anchor = "center"; offset = [0, 0];
          } else if (lp === "line-below") {
            placement = "line"; anchor = "top"; offset = [0, off];
          } else if (lp === "line-horizontal") {
            placement = "point"; anchor = "center"; offset = [0, -off];
          } else {
            placement = "line"; anchor = "bottom"; offset = [0, -off];
          }
        } else if (gtype === "polygon") {
          const pp = l.style.labelAnchor || "inside-center";
          const polyMap = {
            "inside-center": ["center", [0, 0]],
            "inside-top": ["center", [0, 0]],
            "inside-bottom": ["center", [0, 0]],
            "inside-left": ["center", [0, 0]],
            "inside-right": ["center", [0, 0]],
            "outside-top": ["bottom", [0, -off]],
            "outside-bottom": ["top", [0, off]],
            "outside-left": ["right", [-off, 0]],
            "outside-right": ["left", [off, 0]],
            "outside-top-left": ["bottom-right", [-0.7 * off, -0.7 * off]],
            "outside-top-right": ["bottom-left", [0.7 * off, -0.7 * off]],
            "outside-bottom-left": ["top-right", [-0.7 * off, 0.7 * off]],
            "outside-bottom-right": ["top-left", [0.7 * off, 0.7 * off]]
          };
          const cfg = polyMap[pp] || ["center", [0, 0]];
          anchor = cfg[0];
          offset = cfg[1];
        } else {
          anchor = l.style.labelAnchor || "top";
          const offsetMap = {
            center: [0, 0], top: [0, off], bottom: [0, -off],
            left: [off, 0], right: [-off, 0],
            "top-left": [0.8 * off, 0.8 * off], "top-right": [-0.8 * off, 0.8 * off],
            "bottom-left": [0.8 * off, -0.8 * off], "bottom-right": [-0.8 * off, -0.8 * off]
          };
          offset = offsetMap[anchor] || [0, off];
        }

        map.setLayoutProperty(lblId, "visibility", "visible");
        map.setLayoutProperty(lblId, "symbol-placement", placement);
        map.setLayoutProperty(lblId, "text-field", ["to-string", ["get", l.style.labelField]]);
        map.setLayoutProperty(lblId, "text-font", [l.style.labelFont || "Noto Sans Regular"]);
        map.setLayoutProperty(lblId, "text-size", Number(l.style.labelSize ?? 12));
        map.setLayoutProperty(lblId, "text-anchor", anchor);
        map.setLayoutProperty(lblId, "text-offset", offset);
        map.setLayoutProperty(lblId, "text-allow-overlap", !noOverlap);
        map.setLayoutProperty(lblId, "text-ignore-placement", !noOverlap);
        map.setPaintProperty(lblId, "text-color", l.style.labelColor || "#0f172a");
        map.setPaintProperty(lblId, "text-halo-color", l.style.labelHaloColor || "#ffffff");
        map.setPaintProperty(lblId, "text-halo-width", Number(l.style.labelHaloWidth ?? 1.5));
      } else {
        map.setLayoutProperty(lblId, "visibility", "none");
      }
      map.setLayerZoomRange(lblId, minZ, maxZ);
    }

    syncHighlightOverlay();

    // L4-F1: keep map layers in list order (top layer in front), with overlays above every layer.
    const desiredOrder = [];
    for (let i = state.layers.length - 1; i >= 0; i--) {
      const l = state.layers[i];
      const gtype = l.geometryType || detectGeometryType(l.geojson);
      if (gtype === "raster") {
        desiredOrder.push(`lyr_${l.id}_rast`);
      } else if (gtype === "polygon") {
        desiredOrder.push(`lyr_${l.id}_fill`, `lyr_${l.id}_line`, `lyr_${l.id}_lbl`);
      } else if (gtype === "line") {
        desiredOrder.push(`lyr_${l.id}_line`, `lyr_${l.id}_lbl`);
      } else if (gtype === "point") {
        desiredOrder.push(`lyr_${l.id}_pt`, `lyr_${l.id}_sym`, `lyr_${l.id}_lbl`);
      }
    }
    desiredOrder.push(
      "selected-highlight-line",
      "selected-highlight-pt",
      "draw-preview-fill",
      "draw-preview-line",
      "draw-preview-pt",
      "measure-preview-line",
      "measure-preview-pt",
      "v3-profile-hover-pt"
    );
    const existingDesired = desiredOrder.filter((id) => map.getLayer(id));
    if (existingDesired.length > 1) {
      const desiredSet = new Set(existingDesired);
      const actualOrder = (map.getStyle().layers || [])
        .map((ml) => ml.id)
        .filter((id) => desiredSet.has(id));
      let mismatchIdx = -1;
      for (let i = 0; i < existingDesired.length; i++) {
        if (actualOrder[i] !== existingDesired[i]) {
          mismatchIdx = i;
          break;
        }
      }
      if (mismatchIdx !== -1) {
        for (let i = mismatchIdx; i < existingDesired.length; i++) {
          map.moveLayer(existingDesired[i]);
        }
      }
    }
  }

  function clearHiddenLayerSelection(l) {
    if (!l || l.visible) return false;
    const layerFeatIds = new Set((l.geojson?.features || []).map((f) => f.properties?._id).filter(Boolean));
    const hadLayerSel = (Array.isArray(l.selectedFeatureIds) && l.selectedFeatureIds.length > 0) || !!l.selectedFeatureId;
    const hadGlobalSel = l.id === state.activeLayerId || (state.selectedFeatureId && layerFeatIds.has(state.selectedFeatureId));
    if (!hadLayerSel && !hadGlobalSel) return false;
    l.selectedFeatureIds = [];
    l.selectedFeatureId = null;
    if (l.id === state.activeLayerId) {
      state.selectedFeatureIds = [];
      state.selectedFeatureId = null;
      state.selectedSubType = "feature";
      state.selectedSubIndex = -1;
      multiSelectIds = [];
      multiSelectIdx = 0;
      clearVertexMarkers();
      showInspector(null);
      updateMultiNav();
      syncSelectButtonLabel();
    } else if (state.selectedFeatureId && layerFeatIds.has(state.selectedFeatureId)) {
      state.selectedFeatureId = null;
      state.selectedSubType = "feature";
      state.selectedSubIndex = -1;
      clearVertexMarkers();
      showInspector(null);
    }
    return true;
  }

  function syncHighlightOverlay() {
    if (!map || !map.getStyle()) return;
    const fc = { type: "FeatureCollection", features: [] };
    for (const l of state.layers) {
      if (!l.visible || l.geometryType === "raster") continue;
      const lIds = new Set(l.selectedFeatureIds || []);
      if (l.selectedFeatureId) lIds.add(l.selectedFeatureId);
      if (l.id === state.activeLayerId) {
        (state.selectedFeatureIds || []).forEach((id) => lIds.add(id));
        if (state.selectedFeatureId) lIds.add(state.selectedFeatureId);
      }
      if (!lIds.size) continue;
      (l.geojson.features || []).forEach((f) => {
        if (lIds.has(f.properties?._id)) fc.features.push(f);
      });
    }
    if (!map.getSource("selected-highlight-src")) {
      map.addSource("selected-highlight-src", { type: "geojson", data: fc });
      map.addLayer({
        id: "selected-highlight-line",
        type: "line",
        source: "selected-highlight-src",
        paint: { "line-color": "#f59e0b", "line-width": 4 }
      });
      map.addLayer({
        id: "selected-highlight-pt",
        type: "circle",
        source: "selected-highlight-src",
        filter: ["==", ["geometry-type"], "Point"],
        paint: { "circle-radius": 10, "circle-color": "transparent", "circle-stroke-color": "#f59e0b", "circle-stroke-width": 3 }
      });
    } else {
      map.getSource("selected-highlight-src").setData(fc);
    }
  }

  let usingVectorStyle = true;

  function getCartoApiKey() {
    try { return (localStorage.getItem("sl_carto_api_key") || "").trim(); } catch (_) { return ""; }
  }

  function getEsriApiKey() {
    try { return (localStorage.getItem("sl_esri_api_key") || "").trim(); } catch (_) { return ""; }
  }

  function setBasemap(key) {
    if (!isUnlocked() && !PREVIEW_BASEMAPS.has(key)) {
      setStatus("Unlock Starlight GIS to use this basemap.");
      return;
    }
    const bm = BASEMAPS[key] || BASEMAPS.osm;
    if (bm.styleUrl) {
      let styleUrl = bm.styleUrl;
      if (bm.requiresKey === "esri") {
        const apiKey = getEsriApiKey();
        if (!apiKey) {
          setStatus("Enter an ArcGIS Location Platform API key in the Basemap tab to use Esri maps.");
          document.getElementById("esri-key-edit-wrap")?.classList.remove("hidden");
          document.getElementById("esri-key-saved-wrap")?.classList.add("hidden");
          const inp = document.getElementById("esri-api-key-input");
          if (inp) {
            inp.focus();
            inp.style.borderColor = "#dc2626";
            setTimeout(() => { inp.style.borderColor = ""; }, 1600);
          }
          return;
        }
        styleUrl = `${bm.styleUrl}?token=${encodeURIComponent(apiKey)}`;
      }
      state.basemap = key;
      document.querySelectorAll("#basemap-list .basemap-card").forEach((c) => {
        c.classList.toggle("active", c.dataset.basemap === key);
      });
      if (!map) return;
      usingVectorStyle = true;
      _renderedRasterSources.clear();
      // diff: false forces a full style load, so "style.load" fires and our layers are re-added.
      // A diffed setStyle drops the app's layers without firing it (seen when resuming a project).
      map.setStyle(styleUrl, { diff: false });
      map.once("style.load", () => {
        syncMapLayers();
        syncHighlightOverlay();
        if (typeof window._starlightSyncLcpMarkers === "function") window._starlightSyncLcpMarkers();
      });
      return;
    }

    let tiles = bm.tiles;
    if (bm.requiresKey === "carto") {
      const apiKey = getCartoApiKey();
      if (!apiKey) {
        setStatus("Enter a free CARTO Basemaps API key in the Basemap tab to use CARTO maps.");
        document.getElementById("carto-key-edit-wrap")?.classList.remove("hidden");
        document.getElementById("carto-key-saved-wrap")?.classList.add("hidden");
        const inp = document.getElementById("carto-api-key-input");
        if (inp) {
          inp.focus();
          inp.style.borderColor = "#dc2626";
          setTimeout(() => { inp.style.borderColor = ""; }, 1600);
        }
        return;
      }
      tiles = bm.tiles.map((u) => `${u}?key=${encodeURIComponent(apiKey)}`);
    }
    state.basemap = key;
    document.querySelectorAll("#basemap-list .basemap-card").forEach((c) => {
      c.classList.toggle("active", c.dataset.basemap === key);
    });
    if (!map || !map.getStyle()) return;
    if (usingVectorStyle) {
      usingVectorStyle = false;
      _renderedRasterSources.clear();
      const emptyStyle = { version: 8, glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf", sources: {}, layers: [] };
      if (key !== "blank") {
        const sourceDef = { type: "raster", tiles, tileSize: 256, attribution: bm.attribution };
        if (bm.maxzoom) sourceDef.maxzoom = bm.maxzoom;
        emptyStyle.sources["osm-tiles"] = sourceDef;
        emptyStyle.layers.push({ id: "basemap-layer", type: "raster", source: "osm-tiles" });
      }
      map.setStyle(emptyStyle, { diff: false });
      map.once("style.load", () => {
        syncMapLayers();
        syncHighlightOverlay();
        if (typeof window._starlightSyncLcpMarkers === "function") window._starlightSyncLcpMarkers();
      });
      return;
    }
    if (key === "blank") {
      if (map.getLayer("basemap-layer")) map.setLayoutProperty("basemap-layer", "visibility", "none");
      return;
    }
    if (map.getLayer("basemap-layer")) map.removeLayer("basemap-layer");
    if (map.getSource("osm-tiles")) map.removeSource("osm-tiles");
    const sourceDef = {
      type: "raster",
      tiles,
      tileSize: 256,
      attribution: bm.attribution
    };
    if (bm.maxzoom) sourceDef.maxzoom = bm.maxzoom;
    map.addSource("osm-tiles", sourceDef);
    const firstLayerId = map.getStyle().layers[0]?.id;
    map.addLayer({ id: "basemap-layer", type: "raster", source: "osm-tiles" }, firstLayerId);
  }

  function getLayerTypeBadge(layer) {
    const gtype = layer.geometryType || detectGeometryType(layer.geojson);
    if (gtype === "raster") {
      return {
        title: "Raster Layer",
        svg: '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><rect x="1" y="1" width="4" height="4" opacity="0.9"/><rect x="6" y="1" width="4" height="4" opacity="0.4"/><rect x="11" y="1" width="4" height="4" opacity="0.8"/><rect x="1" y="6" width="4" height="4" opacity="0.5"/><rect x="6" y="6" width="4" height="4" opacity="0.9"/><rect x="11" y="6" width="4" height="4" opacity="0.3"/><rect x="1" y="11" width="4" height="4" opacity="0.8"/><rect x="6" y="11" width="4" height="4" opacity="0.5"/><rect x="11" y="11" width="4" height="4" opacity="0.9"/></svg>'
      };
    }
    if (gtype === "line") {
      return {
        title: "Line Layer",
        svg: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><polyline points="2,13 6,6 10,9 14,3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
      };
    }
    if (gtype === "polygon") {
      return {
        title: "Polygon Layer",
        svg: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><polygon points="3,5 8,2 14,6 12,13 4,13" fill="currentColor" fill-opacity="0.28" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>'
      };
    }
    return {
      title: "Point Layer",
      svg: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="4" fill="currentColor"/><circle cx="8" cy="8" r="6.5" stroke="currentColor" stroke-width="1.2" opacity="0.45"/></svg>'
    };
  }

  function openRasterInfoModal(l) {
    if (!l || !l.raster) return;
    const r = l.raster;
    const bands = getRasterBands(r);
    const activeBand = getActiveBand(r);
    const total = r.width * r.height;
    const calcBandStats = (b) => {
      let valid = 0, sum = 0, sumSq = 0;
      const vals = b.values || [];
      for (let i = 0; i < vals.length; i++) {
        const v = vals[i];
        if (v !== undefined && !Number.isNaN(v) && (r.nodata === null || r.nodata === undefined || v !== r.nodata)) {
          valid++;
          sum += v;
          sumSq += v * v;
        }
      }
      const mean = valid ? sum / valid : 0;
      const variance = valid ? Math.max(0, sumSq / valid - mean * mean) : 0;
      return { valid, mean, stdDev: Math.sqrt(variance) };
    };
    const activeStats = activeBand ? calcBandStats(activeBand) : { valid: 0, mean: 0, stdDev: 0 };
    const valid = activeStats.valid;
    const [w, s, e, n] = r.bbox || [0, 0, 0, 0];
    const midLatRad = ((s + n) / 2) * (Math.PI / 180);
    const estCellXM = r.width ? Math.abs(e - w) * 111320 * Math.cos(midLatRad) / r.width : 0;
    const estCellYM = r.height ? Math.abs(n - s) * 110540 / r.height : 0;
    const cellSizeM = r.cellSizeM || { x: estCellXM, y: estCellYM };
    const formatCell = (cs) => {
      if (!cs) return "—";
      const cx = Number(cs.x ?? cs[0] ?? 0);
      const cy = Number(cs.y ?? cs[1] ?? cx);
      if (!Number.isFinite(cx) || cx <= 0) return "—";
      return `${cx.toFixed(1)} × ${cy.toFixed(1)} m`;
    };
    const origCellStr = r.origCellSize
      ? (r.origCellSize.unit === "deg"
        ? `${Number(r.origCellSize.x).toFixed(6)}° × ${Number(r.origCellSize.y).toFixed(6)}° (${formatCell(r.origCellSize.meters)})`
        : r.origCellSize.unit && r.origCellSize.unit !== "m"
          ? `${Number(r.origCellSize.x).toFixed(1)} × ${Number(r.origCellSize.y).toFixed(1)} ${escHtml(r.origCellSize.unit)}${r.origCellSize.meters ? ` (${formatCell(r.origCellSize.meters)})` : ""}`
          : formatCell(r.origCellSize))
      : formatCell(cellSizeM);
    const resamplingLabel = r.resampling === "nearest"
      ? "Nearest cell (Categories)"
      : r.resampling === "bilinear"
        ? "Bilinear (Measurements)"
        : "—";
    const titleEl = document.getElementById("raster-info-title");
    const bodyEl = document.getElementById("raster-info-body");
    if (titleEl) titleEl.textContent = `Raster Info — ${l.name}`;
    if (bodyEl) {
      const isRgb = rasterIsRgb(r);
      const rgbNote = (bId) => {
        if (!isRgb) return "";
        const roles = [];
        if (r.show.r.band === bId) roles.push("Red");
        if (r.show.g.band === bId) roles.push("Green");
        if (r.show.b.band === bId) roles.push("Blue");
        return roles.length ? ` <span style="font-size:10px;color:#475569;">(${roles.join(", ")})</span>` : "";
      };
      const bandTableRows = bands.map((b) => {
        const st = calcBandStats(b);
        return `<tr>
          <td><input type="text" class="form-control raster-band-name-inp" data-band-id="${escHtml(b.id)}" value="${escHtml(b.name)}" style="font-size:12px;padding:2px 6px;height:24px;min-width:110px;" />${rgbNote(b.id)}</td>
          <td style="text-align:right;">${Number.isFinite(b.min) ? b.min.toFixed(3) : "—"}</td>
          <td style="text-align:right;">${Number.isFinite(b.max) ? b.max.toFixed(3) : "—"}</td>
          <td style="text-align:right;">${st.valid ? st.mean.toFixed(3) : "—"}</td>
          <td style="text-align:right;">${st.valid ? st.stdDev.toFixed(3) : "—"}</td>
        </tr>`;
      }).join("");
      bodyEl.innerHTML = `
        <table class="raster-stats-table">
          <tr><th>Dimensions</th><td>${escHtml(r.width)} × ${escHtml(r.height)} cells (${total.toLocaleString()} total)${r.downsampled ? ` <span style="color:#b45309;">(downsampled from ${escHtml(r.origWidth)} × ${escHtml(r.origHeight)})</span>` : ""}</td></tr>
          <tr><th>Bands</th><td>${bands.length}</td></tr>
          <tr><th>Cell Size (m)</th><td>${formatCell(cellSizeM)}</td></tr>
          <tr><th>Original CRS</th><td>${escHtml(r.srcCrs || "EPSG:4326 (built-in / unspecified)")}</td></tr>
          <tr><th>Original Cell Size</th><td>${origCellStr}</td></tr>
          <tr><th>Resampling</th><td>${escHtml(resamplingLabel)}</td></tr>
          <tr><th>NoData Value</th><td>${r.nodata !== null && r.nodata !== undefined ? escHtml(r.nodata) : "None"}</td></tr>
          <tr><th>Valid Pixels</th><td>${valid.toLocaleString()} (${total ? ((valid / total) * 100).toFixed(1) : "0.0"}%)</td></tr>
          <tr><th>Extent (W, S, E, N)</th><td>${w.toFixed(4)}, ${s.toFixed(4)}, ${e.toFixed(4)}, ${n.toFixed(4)}</td></tr>
        </table>
        <div style="font-weight:600;font-size:12px;margin:10px 0 4px;">Bands</div>
        <div id="raster-band-name-err" style="color:#dc2626;font-size:11.5px;margin-bottom:4px;display:none;"></div>
        <table class="raster-stats-table" style="font-size:11.5px;">
          <thead><tr><th style="text-align:left;">Name</th><th style="text-align:right;">Min</th><th style="text-align:right;">Max</th><th style="text-align:right;">Mean</th><th style="text-align:right;">Std. Dev.</th></tr></thead>
          <tbody>${bandTableRows}</tbody>
        </table>`;
      bodyEl.querySelectorAll(".raster-band-name-inp").forEach((inp) => {
        inp.addEventListener("change", () => {
          const bId = inp.dataset.bandId;
          const bandObj = getBandById(r, bId);
          const errEl = document.getElementById("raster-band-name-err");
          if (!bandObj) return;
          const nextName = inp.value.trim();
          if (!nextName) {
            inp.value = bandObj.name;
            if (errEl) { errEl.textContent = "Band name cannot be blank."; errEl.style.display = "block"; }
            return;
          }
          const dup = bands.some((other) => other.id !== bId && other.name.trim().toLowerCase() === nextName.toLowerCase());
          if (dup) {
            inp.value = bandObj.name;
            if (errEl) { errEl.textContent = `Another band is already named "${nextName}".`; errEl.style.display = "block"; }
            return;
          }
          if (errEl) { errEl.textContent = ""; errEl.style.display = "none"; }
          if (nextName === bandObj.name) return;
          pushUndo();
          bandObj.name = nextName;
          refreshAll();
          setStatus(`Renamed band to "${nextName}"`);
        });
      });
      const hasClasses = !isRgb && activeBand && (l.style?.gradMode === "unique" || (l.style?.uniqueLabels && Object.keys(l.style.uniqueLabels).length > 0));
      if (hasClasses && valid > 0 && r.width > 0 && r.height > 0) {
        const dLonDeg = Math.abs(e - w) / r.width;
        const dLatDeg = Math.abs(n - s) / r.height;
        const cellHKm = dLatDeg * 111.195;
        const classMap = new Map();
        const activeVals = activeBand.values;
        for (let row = 0; row < r.height; row++) {
          const latDeg = n - ((row + 0.5) / r.height) * (n - s);
          const rowAreaKm2 = Math.abs(dLonDeg * 111.195 * Math.cos(latDeg * Math.PI / 180) * cellHKm);
          const rowOff = row * r.width;
          for (let col = 0; col < r.width; col++) {
            const v = activeVals[rowOff + col];
            if (v === undefined || Number.isNaN(v) || (r.nodata !== null && r.nodata !== undefined && v === r.nodata)) continue;
            const key = String(Math.abs(v - Math.round(v)) < 1e-6 ? Math.round(v) : Number(v.toFixed(4)));
            let rec = classMap.get(key);
            if (!rec) { rec = { key, num: v, count: 0, areaKm2: 0 }; classMap.set(key, rec); }
            rec.count++;
            rec.areaKm2 += rowAreaKm2;
          }
        }
        const sortedClasses = Array.from(classMap.values()).sort((a, b) => a.num - b.num);
        if (sortedClasses.length > 0 && sortedClasses.length <= 64) {
          const uLabels = l.style?.uniqueLabels || {};
          const rowsHtml = sortedClasses.map((rec) => {
            const lbl = uLabels[rec.key] !== undefined && uLabels[rec.key] !== "" ? uLabels[rec.key] : rec.key;
            const pct = (rec.count / valid) * 100;
            return `<tr><th>${escHtml(lbl)}</th><td>${rec.areaKm2.toFixed(1)} km² (${pct.toFixed(1)}%)</td></tr>`;
          }).join("");
          const clsHeading = bands.length > 1 ? `Classes (${escHtml(activeBand.name)})` : "Classes";
          const wrap = document.createElement("div");
          wrap.innerHTML = `<div style="font-weight:600;font-size:12px;margin:10px 0 4px;">${clsHeading}</div><table class="raster-stats-table">${rowsHtml}</table>`;
          bodyEl.appendChild(wrap);
        }
      }
    }
    document.getElementById("raster-info-modal")?.classList.add("open");
  }

  function renderLayerSwatchHtml(l) {
    const s = l.style || {};
    const gtype = l.geometryType || detectGeometryType(l.geojson);
    const mode = s.mode || "single";

    if (gtype === "raster" || mode === "graduated") {
      const ramp = COLOR_RAMPS[s.ramp || (gtype === "raster" ? "viridis" : "blues")] || COLOR_RAMPS.blues;
      const isCont = (s.gradMode || "classes") === "continuous";
      if (isCont) {
        const gid = `swg_${String(l.id).replace(/[^a-z0-9_-]/gi, "")}`;
        const stops = ramp.map((col, idx) => `<stop offset="${Math.round((idx / Math.max(1, ramp.length - 1)) * 100)}%" stop-color="${escHtml(col)}"/>`).join("");
        return `<span class="layer-swatch-svg" title="Graduated color ramp"><svg width="16" height="16" viewBox="0 0 16 16"><defs><linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1">${stops}</linearGradient></defs><rect x="1" y="1" width="14" height="14" rx="3" fill="url(#${gid})" stroke="rgba(15,23,42,0.28)" stroke-width="1"/></svg></span>`;
      }
      const bands = sampleRampColors(ramp, 4);
      return `<span class="layer-swatch-svg" title="Graduated classes"><svg width="16" height="16" viewBox="0 0 16 16"><clipPath id="swc_${String(l.id).replace(/[^a-z0-9_-]/gi, "")}"><rect x="1" y="1" width="14" height="14" rx="3"/></clipPath><g clip-path="url(#swc_${String(l.id).replace(/[^a-z0-9_-]/gi, "")})">${bands.map((c, i) => `<rect x="${1 + i * 3.5}" y="1" width="3.6" height="14" fill="${escHtml(c)}"/>`).join("")}</g><rect x="1" y="1" width="14" height="14" rx="3" fill="none" stroke="rgba(15,23,42,0.28)" stroke-width="1"/></svg></span>`;
    }

    if (mode === "category") {
      const entries = Object.values(s.categoryColors || {});
      const cols = [0, 1, 2, 3].map((i) => {
        const ent = entries[i];
        if (ent) { const c = gtype === "line" ? ent.stroke : ent.fill; return c ? escHtml(c) : CATEGORY_PALETTE[i]; }
        return CATEGORY_PALETTE[i];
      });
      return `<span class="layer-swatch-svg" title="Categorized symbology"><svg width="16" height="16" viewBox="0 0 16 16"><rect x="1.2" y="1.2" width="6.1" height="6.1" rx="1.3" fill="${cols[0]}" stroke="rgba(15,23,42,0.2)" stroke-width="0.7"/><rect x="8.7" y="1.2" width="6.1" height="6.1" rx="1.3" fill="${cols[1]}" stroke="rgba(15,23,42,0.2)" stroke-width="0.7"/><rect x="1.2" y="8.7" width="6.1" height="6.1" rx="1.3" fill="${cols[2]}" stroke="rgba(15,23,42,0.2)" stroke-width="0.7"/><rect x="8.7" y="8.7" width="6.1" height="6.1" rx="1.3" fill="${cols[3]}" stroke="rgba(15,23,42,0.2)" stroke-width="0.7"/></svg></span>`;
    }

    const showFill = s.showFill !== false;
    const showStroke = s.showStroke !== false;
    const fillCol = showFill ? escHtml(hexToRgba(s.fill || "#2563eb", Number(s.fillOpacity ?? 0.75))) : "none";
    const strokeCol = showStroke ? escHtml(hexToRgba(s.stroke || "#1e293b", Number(s.strokeOpacity ?? 0.95))) : "none";

    if (gtype === "line") {
      const lineStroke = showStroke ? escHtml(hexToRgba(s.stroke || s.fill || "#2563eb", Number(s.strokeOpacity ?? 0.95))) : "#cbd5e1";
      const dash = showStroke ? "" : ' stroke-dasharray="2.5 2"';
      return `<span class="layer-swatch-svg" title="Line symbology"><svg width="16" height="16" viewBox="0 0 16 16"><rect x="1" y="1" width="14" height="14" rx="3" fill="#f8fafc" stroke="rgba(15,23,42,0.16)" stroke-width="1"/><line x1="3.2" y1="12.8" x2="12.8" y2="3.2" stroke="${lineStroke}" stroke-width="2.6" stroke-linecap="round"${dash}/></svg></span>`;
    }

    if (gtype === "point") {
      const shape = s.pointShape || "circle";
      const sw = showStroke ? 1.8 : 1;
      const st = showStroke ? strokeCol : "rgba(148,163,184,0.65)";
      const dash = (!showFill && !showStroke) ? ' stroke-dasharray="2 2"' : "";
      let shapeEl = `<circle cx="8" cy="8" r="5.2" fill="${fillCol}" stroke="${st}" stroke-width="${sw}"${dash}/>`;
      if (shape === "square") shapeEl = `<rect x="2.8" y="2.8" width="10.4" height="10.4" rx="1.5" fill="${fillCol}" stroke="${st}" stroke-width="${sw}"${dash}/>`;
      else if (shape === "triangle") shapeEl = `<polygon points="8,2.2 13.8,13 2.2,13" fill="${fillCol}" stroke="${st}" stroke-width="${sw}" stroke-linejoin="round"${dash}/>`;
      else if (shape === "diamond") shapeEl = `<polygon points="8,1.8 14.2,8 8,14.2 1.8,8" fill="${fillCol}" stroke="${st}" stroke-width="${sw}" stroke-linejoin="round"${dash}/>`;
      return `<span class="layer-swatch-svg" title="Point symbology"><svg width="16" height="16" viewBox="0 0 16 16">${shapeEl}</svg></span>`;
    }

    const polyStroke = showStroke ? strokeCol : "rgba(148,163,184,0.65)";
    const polySw = showStroke ? 2 : 1;
    const noFillSlash = !showFill ? '<line x1="2.5" y1="13.5" x2="13.5" y2="2.5" stroke="#ef4444" stroke-width="1.2" opacity="0.8"/>' : "";
    return `<span class="layer-swatch-svg" title="Polygon symbology"><svg width="16" height="16" viewBox="0 0 16 16"><rect x="1.5" y="1.5" width="13" height="13" rx="2.5" fill="${fillCol}" stroke="${polyStroke}" stroke-width="${polySw}"/>${noFillSlash}</svg></span>`;
  }

  function renderLayerList() {
    const expBtn = document.getElementById("btn-export-data");
    if (expBtn) expBtn.disabled = !isUnlocked() || !getActiveLayer();

    const container = document.getElementById("layer-list");
    container.innerHTML = "";
    if (!state.layers.length) {
      container.innerHTML = '<div style="font-size:12.5px;color:var(--text-muted);padding:8px;">No layers yet. Click <b>+ New Layer</b> or <b>Sample Data</b>.</div>';
      return;
    }
    state.layers.forEach((l, idx) => {
      const card = document.createElement("div");
      card.className = "layer-card" + (l.id === state.activeLayerId ? " active" : "");
      const badge = getLayerTypeBadge(l);
      const isRaster = l.geometryType === "raster";
      card.innerHTML = `
        <div class="layer-row">
          <input type="checkbox" ${l.visible ? "checked" : ""} title="Toggle visibility" />
          ${renderLayerSwatchHtml(l)}
          <span class="layer-name" title="${l.id === state.activeLayerId ? "Click to rename" : escHtml(l.name)}">${escHtml(l.name)}</span>
          <span class="layer-type-badge" title="${badge.title}">${badge.svg}</span>
        </div>
        <div class="layer-meta">
          <span>${(() => {
            if (isRaster && l.raster) return `${escHtml(l.raster.width)}×${escHtml(l.raster.height)} cells`;
            const total = l.geojson.features.length;
            if (!isLayerFiltered(l)) return `${total} feature${total === 1 ? "" : "s"}`;
            const shown = getVisibleFeatures(l).length;
            return `${shown}/${total} shown`;
          })()}</span>
          <div class="layer-actions">
            <button class="icon-btn" data-act="solo" title="Show Only This Layer">👁</button>
            <button class="icon-btn layer-lock-btn ${l.locked ? "is-locked" : ""}" data-act="lock" title="${l.locked ? "Unlock layer" : "Lock layer"}">${l.locked ? "🔒" : "🔓"}</button>
            <button class="icon-btn" data-act="zoom" title="Zoom to layer">🔍</button>
            ${isRaster
              ? '<button class="icon-btn" data-act="info" title="Raster Info &amp; Statistics">ℹ️</button>'
              : '<button class="icon-btn" data-act="table" title="Open Attribute Table">📋</button>'}
            <button class="icon-btn" data-act="up" title="Move up" ${idx === 0 ? "disabled" : ""}>▲</button>
            <button class="icon-btn" data-act="down" title="Move down" ${idx === state.layers.length - 1 ? "disabled" : ""}>▼</button>
            <button class="icon-btn" data-act="del" title="Remove layer">🗑</button>
          </div>
        </div>
        ${!isRaster && isLayerFiltered(l) ? `<div class="layer-filter-row"><span class="layer-filter-badge" title="Layer filter is active">Filtered</span><button type="button" class="icon-btn layer-clear-filter-btn" data-act="clear-filter" title="Clear filter">Clear filter</button></div>` : ""}
      `;

      const nameSpan = card.querySelector(".layer-name");
      if (nameSpan) {
        nameSpan.addEventListener("click", (e) => {
          if (l.id !== state.activeLayerId) return;
          e.stopPropagation();
          const inp = document.createElement("input");
          inp.type = "text";
          inp.className = "layer-name-input";
          inp.value = l.name;
          nameSpan.replaceWith(inp);
          inp.focus();
          inp.select();
          let finished = false;
          const finish = (save) => {
            if (finished) return;
            finished = true;
            const next = inp.value.trim();
            if (save && next && next !== l.name) {
              pushUndo();
              l.name = next;
              refreshAll();
              setStatus(`Renamed layer to "${l.name}"`);
            } else {
              renderLayerList();
            }
          };
          inp.addEventListener("click", (ev) => ev.stopPropagation());
          inp.addEventListener("keydown", (ev) => {
            if (ev.key === "Enter") { ev.preventDefault(); finish(true); }
            if (ev.key === "Escape") { ev.preventDefault(); finish(false); }
          });
          inp.addEventListener("blur", () => finish(true));
        });
      }

      card.querySelector('input[type="checkbox"]').addEventListener("click", (e) => {
        e.stopPropagation();
        pushUndo();
        l.visible = e.target.checked;
        if (!l.visible) {
          clearHiddenLayerSelection(l);
          renderAttributeTable();
        }
        syncMapLayers();
        updateToolAvailability();
        if (typeof unlockedHooks.renderAnalysisParams === "function") unlockedHooks.renderAnalysisParams();
      });

      card.querySelectorAll(".icon-btn").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const act = btn.dataset.act;
          if (act === "solo") {
            pushUndo();
            state.layers.forEach((other) => {
              other.visible = (other.id === l.id);
              if (!other.visible) clearHiddenLayerSelection(other);
            });
            refreshAll();
            setStatus(`Showing only "${l.name}"`);
          }
          if (act === "clear-filter") {
            pushUndo();
            l.filter = null;
            refreshAll();
            setStatus(`Cleared filter on "${l.name}"`);
          }
          if (act === "lock") {
            pushUndo();
            l.locked = !l.locked;
            if (l.locked && state.activeLayerId === l.id) {
              clearVertexMarkers();
            }
            renderLayerList();
            updateToolAvailability();
          }
          if (act === "zoom") zoomToLayer(l);
          if (act === "info") openRasterInfoModal(l);
          if (act === "table") {
            state.activeLayerId = l.id;
            const st = tableSortState.get(l.id);
            if (st) st.order = computeSortedFeatureOrder(l, st.key, st.dir);
            document.getElementById("attr-drawer").classList.remove("collapsed");
            refreshAll();
          }
          if (act === "up" && idx > 0) {
            pushUndo();
            [state.layers[idx - 1], state.layers[idx]] = [state.layers[idx], state.layers[idx - 1]];
            refreshAll();
          }
          if (act === "down" && idx < state.layers.length - 1) {
            pushUndo();
            [state.layers[idx + 1], state.layers[idx]] = [state.layers[idx], state.layers[idx + 1]];
            refreshAll();
          }
          if (act === "del") {
            pushUndo();
            const wasActive = state.activeLayerId === l.id;
            state.layers = state.layers.filter((x) => x.id !== l.id);
            if (wasActive) {
              state.activeLayerId = state.layers[0]?.id || null;
              syncActiveLayerSelectionToState();
              if (state.tool === "point" || state.tool === "line" || state.tool === "polygon" || state.tool === "edit") {
                setTool("pan");
              }
            }
            refreshAll();
          }
        });
      });

      card.addEventListener("click", () => {
        const wasDifferent = state.activeLayerId !== l.id;
        if (wasDifferent) {
          finishActiveEdit();
          if (state.tool === "edit") setTool("pan");
        }
        state.activeLayerId = l.id;
        syncActiveLayerSelectionToState();
        multiSelectIds = [...state.selectedFeatureIds];
        multiSelectIdx = Math.max(0, multiSelectIds.indexOf(state.selectedFeatureId));
        clearVertexMarkers();
        refreshAll();
        const activeFeat = state.selectedFeatureId
          ? (l.geojson.features || []).find((f) => f.properties?._id === state.selectedFeatureId)
          : null;
        showInspector(activeFeat || null);
        updateMultiNav();
        syncSelectButtonLabel();
      });

      container.appendChild(card);
    });
  }

  function getLayerFields(layer) {
    if (!layer) return [];
    const keys = new Set();
    (layer.geojson.features || []).forEach((f) => {
      Object.keys(f.properties || {}).forEach((k) => {
        if (k !== "_id") keys.add(k);
      });
    });
    (layer.fields || []).forEach((fld) => {
      const nm = getFieldEntryName(fld);
      if (nm && nm !== "_id") keys.add(nm);
    });
    return Array.from(keys);
  }

  function renderStylePanel() {
    const l = getActiveLayer();
    const controls = document.getElementById("style-controls");
    if (!l) {
      controls.style.opacity = "0.5";
      return;
    }
    controls.style.opacity = "1";

    const s = l.style;
    const isPoint = l.geometryType === "point";
    const isLine = l.geometryType === "line";
    const isRaster = l.geometryType === "raster";

    const propOpt = document.querySelector('#style-mode option[value="proportional"]');
    if (propOpt) {
      propOpt.hidden = !isPoint;
      propOpt.disabled = !isPoint;
    }
    if (!isPoint && s.mode === "proportional") s.mode = "single";
    document.getElementById("style-mode").value = s.mode;
    document.getElementById("style-fill").value = s.fill;
    document.getElementById("style-stroke").value = s.stroke;
    const _syncSliderNum = (sid, val) => {
      const sEl = document.getElementById(sid);
      const nEl = document.getElementById(sid + "-num");
      if (sEl) sEl.value = val;
      if (nEl && document.activeElement !== nEl) nEl.value = val; // Leave the box alone while someone types in it.
    };
    _syncSliderNum("style-size", s.size ?? 7);
    _syncSliderNum("style-stroke-width", s.strokeWidth ?? 2);
    _syncSliderNum("style-fill-opacity", s.fillOpacity ?? s.opacity ?? 0.75);
    _syncSliderNum("style-stroke-opacity", s.strokeOpacity ?? 0.95);

    const activeRamp = s.ramp || "blues";
    const rampColors = COLOR_RAMPS[activeRamp] || COLOR_RAMPS.blues;
    const rampTrigLbl = document.getElementById("ramp-trigger-label");
    const rampTrigBar = document.getElementById("ramp-trigger-bar");
    const rampMenu = document.getElementById("ramp-menu");
    if (rampTrigLbl && rampTrigBar) {
      rampTrigLbl.textContent = RAMP_LABELS[activeRamp] || activeRamp;
      rampTrigBar.style.background = `linear-gradient(to right, ${rampColors.join(", ")})`;
    }
    if (rampMenu) {
      rampMenu.innerHTML = Object.keys(COLOR_RAMPS)
        .map((rk) => {
          const grad = `linear-gradient(to right, ${COLOR_RAMPS[rk].join(", ")})`;
          return `<button type="button" class="ramp-option${rk === activeRamp ? " active" : ""}" data-ramp="${escHtml(rk)}"><span>${escHtml(RAMP_LABELS[rk] || rk)}</span><span class="ramp-bar" style="background:${grad};"></span></button>`;
        })
        .join("");
      rampMenu.querySelectorAll(".ramp-option").forEach((opt) => {
        opt.addEventListener("click", () => {
          l.style.ramp = opt.dataset.ramp;
          rampMenu.classList.add("hidden");
          syncMapLayers();
          renderLayerList();
          renderStylePanel();
          scheduleAutosave(true);
        });
      });
    }

    const gradModeSel = document.getElementById("grad-mode");
    const gradClassesSel = document.getElementById("grad-classes");
    const gradMethodSel = document.getElementById("grad-method");
    const gradCurveSel = document.getElementById("grad-curve");
    const customBreaksInp = document.getElementById("raster-custom-breaks");
    if (gradModeSel) {
      const uniqOpt = gradModeSel.querySelector('option[value="unique"]');
      if (uniqOpt) {
        uniqOpt.hidden = !isRaster;
        uniqOpt.disabled = !isRaster;
      }
      if (!isRaster && s.gradMode === "unique") s.gradMode = "classes";
      gradModeSel.value = s.gradMode || "classes";
    }
    if (gradClassesSel) gradClassesSel.value = String(s.gradClasses ?? 5);
    if (gradMethodSel) gradMethodSel.value = s.gradMethod || "jenks";
    if (gradCurveSel) gradCurveSel.value = s.gradCurve || "linear";
    if (customBreaksInp && document.activeElement !== customBreaksInp) {
      customBreaksInp.value = s.customBreaks || "";
    }

    document.getElementById("btn-no-fill").classList.toggle("active", s.showFill === false);
    document.getElementById("style-fill").classList.toggle("color-off", s.showFill === false);
    document.getElementById("btn-no-stroke").classList.toggle("active", s.showStroke === false);
    document.getElementById("style-stroke").classList.toggle("color-off", s.showStroke === false);

    document.getElementById("style-mode").closest(".form-row").classList.toggle("hidden", isRaster);
    document.getElementById("style-point-shape-row").classList.toggle("hidden", !isPoint);
    document.getElementById("style-size-wrap").classList.toggle("hidden", !isPoint);
    document.getElementById("style-stroke-width-wrap").classList.toggle("hidden", isRaster);
    document.getElementById("style-stroke-opacity-wrap").classList.toggle("hidden", isRaster);
    document.getElementById("style-fill-wrap").classList.toggle("hidden", isLine || isRaster);
    document.getElementById("style-fill-opacity-wrap").classList.toggle("hidden", isLine);

    const activeShape = s.pointShape || "circle";
    document.querySelectorAll("#symbol-grid .symbol-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.shape === activeShape);
    });

    const fields = getLayerFields(l);
    const fieldSel = document.getElementById("style-field");
    const labelSel = document.getElementById("label-field");
    fieldSel.innerHTML = fields.length
      ? fields.map((f) => `<option value="${escHtml(f)}">${escHtml(f)}</option>`).join("")
      : '<option value="">(No fields yet)</option>';
    if (s.field && fields.includes(s.field)) fieldSel.value = s.field;
    else if (fields.length) s.field = fields[0];

    labelSel.innerHTML = '<option value="">(None)</option>' + fields.map((f) => `<option value="${escHtml(f)}">${escHtml(f)}</option>`).join("");
    labelSel.value = s.labelField || "";
    document.getElementById("label-style-opts").classList.toggle("hidden", !s.labelField);
    document.getElementById("label-font").value = s.labelFont || "Noto Sans Regular";
    document.getElementById("label-size").value = s.labelSize ?? 12;
    document.getElementById("label-color").value = s.labelColor || "#0f172a";
    document.getElementById("label-halo-color").value = s.labelHaloColor || "#ffffff";
    document.getElementById("label-halo-width").value = s.labelHaloWidth ?? 1.5;
    const _lhwNum = document.getElementById("label-halo-width-num");
    if (_lhwNum && document.activeElement !== _lhwNum) _lhwNum.value = s.labelHaloWidth ?? 1.5;
    const anchorSel = document.getElementById("label-anchor");
    const anchorChoices = isPoint
      ? [
          ["top", "Below"], ["bottom", "Above"], ["left", "Right"], ["right", "Left"],
          ["center", "Center"], ["top-left", "Bottom-Right"], ["top-right", "Bottom-Left"],
          ["bottom-left", "Top-Right"], ["bottom-right", "Top-Left"]
        ]
      : isLine
      ? [
          ["line-above", "Above Line"], ["line-on", "On Line"],
          ["line-below", "Below Line"], ["line-horizontal", "Horizontal (Midpoint)"]
        ]
      : [
          ["inside-center", "Inside — Center"], ["inside-top", "Inside — Top"],
          ["inside-bottom", "Inside — Bottom"], ["inside-left", "Inside — Left"],
          ["inside-right", "Inside — Right"], ["outside-top", "Outside — Above"],
          ["outside-bottom", "Outside — Below"], ["outside-left", "Outside — Left"],
          ["outside-right", "Outside — Right"], ["outside-top-left", "Outside — Top-Left"],
          ["outside-top-right", "Outside — Top-Right"], ["outside-bottom-left", "Outside — Bottom-Left"],
          ["outside-bottom-right", "Outside — Bottom-Right"]
        ];
    anchorSel.innerHTML = anchorChoices.map(([v, txt]) => `<option value="${v}">${txt}</option>`).join("");
    const validAnchorVals = anchorChoices.map(([v]) => v);
    if (!validAnchorVals.includes(s.labelAnchor)) {
      s.labelAnchor = validAnchorVals[0];
    }
    anchorSel.value = s.labelAnchor;
    document.getElementById("label-offset").value = s.labelOffset ?? 1.0;
    const _loNum = document.getElementById("label-offset-num");
    if (_loNum && document.activeElement !== _loNum) _loNum.value = s.labelOffset ?? 1.0;
    document.getElementById("label-no-overlap").checked = s.labelNoOverlap !== false;

    document.getElementById("style-single-opts").classList.toggle("hidden", isRaster || s.mode === "category" || s.mode === "graduated");
    document.getElementById("style-field-opts").classList.toggle("hidden", !isRaster && s.mode === "single");
    document.getElementById("style-field").closest(".form-row").classList.toggle("hidden", isRaster);
    document.getElementById("style-grad-opts").classList.toggle("hidden", !isRaster && s.mode !== "graduated");
    const isRgbRaster = isRaster && rasterIsRgb(l.raster);
    const rBandControls = document.getElementById("raster-band-controls");
    const rShowModeRow = document.getElementById("raster-show-mode-row");
    const rShowModeSel = document.getElementById("raster-show-mode");
    const rBandSelRow = document.getElementById("raster-band-select-row");
    const rBandSel = document.getElementById("raster-band-select");
    const rRgbControls = document.getElementById("raster-rgb-controls");
    const rBands = isRaster ? getRasterBands(l.raster) : [];
    const hasMultiBands = isRaster && rBands.length >= 2;
    if (rBandControls) rBandControls.classList.toggle("hidden", !hasMultiBands);
    if (rShowModeRow) rShowModeRow.classList.toggle("hidden", !hasMultiBands);
    if (rBandSelRow) rBandSelRow.classList.toggle("hidden", !hasMultiBands || isRgbRaster);
    if (rRgbControls) rRgbControls.classList.toggle("hidden", !isRgbRaster);
    if (hasMultiBands && rShowModeSel) {
      rShowModeSel.value = isRgbRaster ? "rgb" : "one";
      rShowModeSel.onchange = () => {
        pushUndo();
        if (rShowModeSel.value === "rgb") {
          l.raster.show = defaultRgbShow(l.raster);
        } else {
          const curBand = l.raster.show?.r?.band || rBands[0].id;
          l.raster.show = { mode: "one", band: curBand };
          l.style.customBreaks = ""; // they may belong to another band's numbers
          delete l.style.midpoint;
        }
        refreshAll();
      };
    }
    if (hasMultiBands && !isRgbRaster && rBandSel) {
      const actBand = getActiveBand(l.raster);
      rBandSel.innerHTML = rBands.map((b) => `<option value="${escHtml(b.id)}"${b.id === actBand?.id ? " selected" : ""}>${escHtml(b.name)}</option>`).join("");
      rBandSel.onchange = () => {
        pushUndo();
        l.raster.show = { mode: "one", band: rBandSel.value };
        l.style.customBreaks = "";
        delete l.style.midpoint;
        refreshAll();
      };
    }
    if (isRgbRaster && rRgbControls) {
      const chDefs = [
        { key: "r", label: "Red", color: "#dc2626" },
        { key: "g", label: "Green", color: "#16a34a" },
        { key: "b", label: "Blue", color: "#2563eb" }
      ];
      const fmtNum = (v) => Number.isFinite(v) ? String(Number(v.toPrecision(6))) : "0";
      rRgbControls.innerHTML = chDefs.map((cd) => {
        const ch = l.raster.show[cd.key];
        const bOpts = rBands.map((b) => `<option value="${escHtml(b.id)}"${b.id === ch.band ? " selected" : ""}>${escHtml(b.name)}</option>`).join("");
        return `<div class="rgb-ch-box" data-ch="${cd.key}" style="border:1px solid #e2e8f0;border-left:3px solid ${cd.color};border-radius:4px;padding:6px 8px;margin-bottom:6px;background:#fff;">
          <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;">
            <strong style="font-size:11.5px;min-width:38px;color:${cd.color};">${cd.label}</strong>
            <select class="form-control rgb-band-sel" data-ch="${cd.key}" style="flex:1;font-size:11.5px;padding:2px 4px;height:24px;">${bOpts}</select>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:4px;">
            <label style="font-size:10.5px;color:#475569;">Low <input type="number" step="any" class="form-control rgb-low-inp" data-ch="${cd.key}" value="${escHtml(fmtNum(ch.low))}" style="width:100%;font-size:11px;padding:2px 4px;height:22px;" /></label>
            <label style="font-size:10.5px;color:#475569;">High <input type="number" step="any" class="form-control rgb-high-inp" data-ch="${cd.key}" value="${escHtml(fmtNum(ch.high))}" style="width:100%;font-size:11px;padding:2px 4px;height:22px;" /></label>
          </div>
          <label style="display:flex;align-items:center;gap:6px;font-size:10.5px;color:#475569;">
            Strength <input type="range" class="rgb-str-inp" data-ch="${cd.key}" min="0" max="2" step="0.05" value="${escHtml(ch.strength ?? 1)}" style="flex:1;" />
            <input type="number" class="form-control slider-num rgb-str-num" data-ch="${cd.key}" min="0" max="2" step="0.05" value="${escHtml(ch.strength ?? 1)}" aria-label="${cd.label} strength value" />
          </label>
        </div>`;
      }).join("") + `<button type="button" id="btn-raster-reset-colors" class="btn-sm" style="width:100%;margin-bottom:4px;">Reset Colors</button>`;
      const schedRgbUpdate = () => {
        if (window.__slRgbDebounce) clearTimeout(window.__slRgbDebounce);
        window.__slRgbDebounce = setTimeout(() => {
          window.__slRgbDebounce = null;
          syncMapLayers();
          renderLayerList();
          scheduleAutosave(true);
        }, 100);
      };
      rRgbControls.querySelectorAll(".rgb-band-sel").forEach((sel) => {
        sel.addEventListener("change", () => {
          const chKey = sel.dataset.ch;
          const b = getBandById(l.raster, sel.value);
          if (!b) return;
          pushUndo();
          const st = computeAutoStretch(b.values, l.raster.nodata);
          l.raster.show[chKey] = { band: b.id, low: st.low, high: st.high, strength: 1 };
          refreshAll();
        });
      });
      rRgbControls.querySelectorAll(".rgb-low-inp, .rgb-high-inp").forEach((inp) => {
        inp.addEventListener("change", () => {
          const chKey = inp.dataset.ch;
          const ch = l.raster.show[chKey];
          const isLow = inp.classList.contains("rgb-low-inp");
          const v = inp.value.trim() === "" ? NaN : Number(inp.value);
          if (!Number.isFinite(v)) {
            inp.value = fmtNum(isLow ? ch.low : ch.high);
            setStatus("Low and High must be valid numbers.");
            return;
          }
          const nextLow = isLow ? v : ch.low;
          const nextHigh = isLow ? ch.high : v;
          if (!(nextLow < nextHigh)) {
            inp.value = fmtNum(isLow ? ch.low : ch.high);
            setStatus("Low must be less than High.");
            return;
          }
          pushUndo();
          ch.low = nextLow;
          ch.high = nextHigh;
          schedRgbUpdate();
        });
      });
      rRgbControls.querySelectorAll(".rgb-str-inp").forEach((rng) => {
        let dragPushed = false;
        const numEl = rRgbControls.querySelector(`.rgb-str-num[data-ch="${rng.dataset.ch}"]`);
        numEl?.addEventListener("input", () => {
          const v = Number(numEl.value);
          if (numEl.value.trim() === "" || !Number.isFinite(v)) return;
          rng.value = String(Math.max(0, Math.min(2, v)));
          rng.dispatchEvent(new Event("input", { bubbles: true }));
        });
        numEl?.addEventListener("change", () => { numEl.value = rng.value; dragPushed = false; });
        rng.addEventListener("pointerdown", () => { dragPushed = false; });
        rng.addEventListener("input", () => {
          const chKey = rng.dataset.ch;
          const ch = l.raster.show[chKey];
          if (!dragPushed) { pushUndo(); dragPushed = true; }
          const v = Math.max(0, Math.min(2, Number(rng.value)));
          ch.strength = v;
          if (numEl && document.activeElement !== numEl) numEl.value = rng.value;
          schedRgbUpdate();
        });
        rng.addEventListener("change", () => { dragPushed = false; });
      });
      document.getElementById("btn-raster-reset-colors")?.addEventListener("click", () => {
        pushUndo();
        ["r", "g", "b"].forEach((chKey) => {
          const ch = l.raster.show[chKey];
          const b = getBandById(l.raster, ch.band);
          if (b) {
            const st = computeAutoStretch(b.values, l.raster.nodata);
            ch.low = st.low;
            ch.high = st.high;
          }
          ch.strength = 1;
        });
        refreshAll();
        setStatus(`Reset colors on "${l.name}"`);
      });
    }
    const gradModeRow = document.getElementById("grad-mode")?.closest(".form-row");
    if (gradModeRow) gradModeRow.classList.toggle("hidden", isRgbRaster);
    const rampPickerRow = document.getElementById("ramp-picker")?.closest(".form-row");
    if (rampPickerRow) rampPickerRow.classList.toggle("hidden", isRgbRaster || (isRaster && (s.gradMode || "classes") === "unique"));
    document.getElementById("grad-curve").closest(".form-row").classList.toggle("hidden", isRaster);
    document.getElementById("grad-classes-opts").classList.toggle("hidden", isRgbRaster || (s.gradMode || "classes") !== "classes");
    const customBreaksRow = document.getElementById("raster-custom-breaks-row");
    const isGradVector = !isRaster && s.mode === "graduated";
    const showCustomBreaks = !isRgbRaster && (isRaster || isGradVector) && (s.gradMode || "classes") === "classes";
    if (customBreaksRow) customBreaksRow.classList.toggle("hidden", !showCustomBreaks);
    const customBreaksEl = document.getElementById("raster-custom-breaks");
    if (customBreaksEl && customBreaksEl !== document.activeElement) customBreaksEl.value = s.customBreaks || "";
    const midpointRow = document.getElementById("grad-midpoint-row");
    const showMidpoint = !isRgbRaster && (isRaster || isGradVector) && s.ramp === "rdylbu" && (s.gradMode || "classes") !== "unique";
    if (midpointRow) midpointRow.classList.toggle("hidden", !showMidpoint);
    const midpointEl = document.getElementById("grad-midpoint");
    if (midpointEl && midpointEl !== document.activeElement) midpointEl.value = s.midpoint !== undefined && s.midpoint !== null ? s.midpoint : "";
    let usingValidCustomBreaks = false;
    const customBreaksNote = document.getElementById("raster-custom-breaks-note");
    if (showCustomBreaks && typeof s.customBreaks === "string" && s.customBreaks.trim()) {
      let min = 0, max = 0, hasData = false;
      if (isRaster && l.raster) {
        const activeB = getActiveBand(l.raster);
        const nums = sampleRasterValuesForStats(l.raster, 4000);
        min = Number.isFinite(activeB?.min) ? activeB.min : (nums.length ? Math.min(...nums) : 0);
        max = Number.isFinite(activeB?.max) ? activeB.max : (nums.length ? Math.max(...nums) : min);
        hasData = true;
      } else if (isGradVector && s.field) {
        const nums = (l.geojson.features || []).map((f) => Number(f.properties?.[s.field])).filter((n) => !Number.isNaN(n));
        if (nums.length) { min = Math.min(...nums); max = Math.max(...nums); hasData = true; }
      }
      const info = hasData ? inspectCustomBreaks(s.customBreaks, min, max) : { valid: parseCustomBreaks(s.customBreaks), badTokens: [], outOfRange: [] };
      usingValidCustomBreaks = (info.valid || []).length > 0;
      if (customBreaksNote) {
        const msgs = [];
        if (usingValidCustomBreaks) msgs.push("Clear Custom Breaks to use a method.");
        const parts = [];
        if (info.badTokens.length) parts.push(`${info.badTokens.join(", ")} (not a number)`);
        if (info.outOfRange.length) {
          const minLbl = Number.isInteger(min) ? min : Number(min.toFixed(1));
          const maxLbl = Number.isInteger(max) ? max : Number(max.toFixed(1));
          const oorLbl = info.outOfRange.length === 2 ? `${info.outOfRange[0]} and ${info.outOfRange[1]}` : info.outOfRange.join(", ");
          parts.push(`${oorLbl} (not between ${minLbl} and ${maxLbl})`);
        }
        if (parts.length) msgs.push(`Not used: ${parts.join(", ")}.`);
        if (msgs.length) {
          customBreaksNote.textContent = msgs.join(" ");
          customBreaksNote.classList.remove("hidden");
        } else {
          customBreaksNote.textContent = "";
          customBreaksNote.classList.add("hidden");
        }
      }
    } else if (customBreaksNote) {
      customBreaksNote.textContent = "";
      customBreaksNote.classList.add("hidden");
    }
    const gradClassesEl = document.getElementById("grad-classes");
    const gradMethodEl = document.getElementById("grad-method");
    if (gradClassesEl) gradClassesEl.disabled = usingValidCustomBreaks;
    if (gradMethodEl) gradMethodEl.disabled = usingValidCustomBreaks;
    document.getElementById("grad-continuous-opts").classList.toggle("hidden", isRaster || (s.gradMode || "classes") !== "continuous");
    document.getElementById("label-field").closest(".form-row").classList.toggle("hidden", isRaster);
    if (isRaster) document.getElementById("label-style-opts").classList.add("hidden");

    const allScales = s.allScales !== false;
    const allChk = document.getElementById("scale-all-checkbox");
    if (allChk) {
      allChk.checked = allScales;
      document.getElementById("scale-range-opts").classList.toggle("hidden", allScales);
      document.getElementById("scale-min-zoom").value = s.minZoom ?? 0;
      document.getElementById("scale-max-zoom").value = s.maxZoom ?? 24;
    }

    const { legendItems, continuousMeta } = computePaint(l);
    const legEl = document.getElementById("style-legend");
    if (continuousMeta) {
      legEl.classList.remove("hidden");
      const gradCss = `linear-gradient(to right, ${continuousMeta.ramp.join(", ")})`;
      if (continuousMeta.isAspect) {
        legEl.innerHTML = `
          <div class="grad-legend-bar" style="background:${gradCss};"></div>
          <div class="grad-legend-labels">
            <span>N</span><span>E</span><span>S</span><span>W</span><span>N</span>
          </div>`;
      } else {
        const midVal = (continuousMeta.midpoint !== null && continuousMeta.midpoint !== undefined && Number.isFinite(continuousMeta.midpoint))
          ? continuousMeta.midpoint
          : continuousMeta.min + (continuousMeta.max - continuousMeta.min) * applyCurve(0.5, continuousMeta.curve);
        const [cMinLbl, cMidLbl, cMaxLbl] = formatLegendNumbers([continuousMeta.min, midVal, continuousMeta.max]);
        legEl.innerHTML = `
          <div class="grad-legend-bar" style="background:${gradCss};"></div>
          <div class="grad-legend-labels">
            <span>${cMinLbl}</span>
            <span>${cMidLbl}</span>
            <span>${cMaxLbl}</span>
          </div>`;
      }
    } else if (legendItems.length) {
      legEl.classList.remove("hidden");
      if (isRaster && (s.gradMode || "classes") === "unique") {
        const NLCD_CLASSES = {
          "11": { name: "Open Water", color: "#466b9f" },
          "12": { name: "Perennial Ice/Snow", color: "#d1def8" },
          "21": { name: "Developed, Open Space", color: "#dec5c5" },
          "22": { name: "Developed, Low Intensity", color: "#d99282" },
          "23": { name: "Developed, Medium Intensity", color: "#eb0000" },
          "24": { name: "Developed High Intensity", color: "#ab0000" },
          "31": { name: "Barren Land (Rock/Sand/Clay)", color: "#b3ac9f" },
          "41": { name: "Deciduous Forest", color: "#68ab5f" },
          "42": { name: "Evergreen Forest", color: "#1c5f2c" },
          "43": { name: "Mixed Forest", color: "#b5c58f" },
          "51": { name: "Dwarf Scrub", color: "#af963c" },
          "52": { name: "Shrub/Scrub", color: "#ccb879" },
          "71": { name: "Grassland/Herbaceous", color: "#dfdfc2" },
          "72": { name: "Sedge/Herbaceous", color: "#d1d182" },
          "73": { name: "Lichens", color: "#a3cc51" },
          "74": { name: "Moss", color: "#82ba9e" },
          "81": { name: "Pasture/Hay", color: "#dcd939" },
          "82": { name: "Cultivated Crops", color: "#ab6c28" },
          "90": { name: "Woody Wetlands", color: "#b8d9eb" },
          "95": { name: "Emergent Herbaceous Wetlands", color: "#6c9fb8" }
        };
        const uInfo = getRasterUniqueValuesInfo(l.raster, 64);
        const isNlcd = uInfo.values.length >= 4 && uInfo.extraCount === 0 &&
          uInfo.values.every((v) => Number.isFinite(v) && Math.abs(v - Math.round(v)) < 1e-6 && NLCD_CLASSES[String(Math.round(v))]);
        const nlcdBtnHtml = isNlcd
          ? '<button type="button" id="btn-apply-nlcd" class="btn-sm" style="width:100%;margin-bottom:6px;">Use Land Cover Names and Colors</button>'
          : "";
        const extraNote = uInfo.extraCount > 0
          ? `<div class="raster-uval-extra-note" style="font-size:11px;color:#b45309;margin-top:6px;line-height:1.35;">Showing 64 of ${64 + uInfo.extraCount} categories (${uInfo.extraCount} left out and shown in gray). Consider switching to Continuous (Smooth).</div>`
          : "";
        legEl.innerHTML = nlcdBtnHtml + legendItems
          .map((item) => `
            <div class="legend-item" data-uval="${escHtml(item.key)}" style="gap:6px;">
              <input type="color" class="raster-uval-color" value="${escHtml(item.color)}" style="width:22px;height:22px;padding:0;border:none;background:none;cursor:pointer;" title="Color for ${escHtml(item.key)}" />
              <span style="font-size:11px;color:#475569;min-width:26px;">${escHtml(item.key)}</span>
              <input type="text" class="form-control raster-uval-label" value="${escHtml(s.uniqueLabels?.[item.key] ?? "")}" placeholder="Label" style="flex:1;padding:2px 6px;font-size:11px;height:22px;" />
            </div>`)
          .join("") + extraNote;
        document.getElementById("btn-apply-nlcd")?.addEventListener("click", () => {
          pushUndo();
          l.style.uniqueColors = l.style.uniqueColors || {};
          l.style.uniqueLabels = l.style.uniqueLabels || {};
          uInfo.values.forEach((v) => {
            const k = String(Math.round(v));
            const entry = NLCD_CLASSES[k];
            if (entry) {
              l.style.uniqueColors[k] = entry.color;
              l.style.uniqueLabels[k] = entry.name;
            }
          });
          refreshAll();
          setStatus(`Applied NLCD land cover names and colors to "${l.name}"`);
        });
        legEl.querySelectorAll(".legend-item[data-uval]").forEach((row) => {
          const key = row.dataset.uval;
          const cInp = row.querySelector(".raster-uval-color");
          const lInp = row.querySelector(".raster-uval-label");
          if (cInp) {
            cInp.addEventListener("input", () => {
              l.style.uniqueColors = l.style.uniqueColors || {};
              l.style.uniqueColors[key] = cInp.value;
              if (window.__slRasterColorDebounce) clearTimeout(window.__slRasterColorDebounce);
              window.__slRasterColorDebounce = setTimeout(() => {
                window.__slRasterColorDebounce = null;
                syncMapLayers();
                renderLayerList();
                scheduleAutosave(true);
              }, 100);
            });
          }
          if (lInp) {
            lInp.addEventListener("input", () => {
              l.style.uniqueLabels = l.style.uniqueLabels || {};
              l.style.uniqueLabels[key] = lInp.value;
              scheduleAutosave(true);
            });
          }
        });
      } else if (s.mode === "category") {
        const openKey = legEl.dataset.openKey || "";
        legEl.innerHTML = legendItems
          .map((item) => {
            const isOpen = openKey === item.key;
            const swStyle = isLine
              ? `background:${escHtml(item.stroke)};border-color:${escHtml(item.stroke)};`
              : `background:${escHtml(item.fill)};border-color:${escHtml(item.stroke)};`;
            return `<div class="cat-item${isOpen ? " open" : ""}" data-key="${escHtml(item.key)}">
              <div class="cat-row"><span class="cat-swatch-dual" style="${swStyle}"></span><span>${escHtml(item.label)}</span></div>
              <div class="cat-editor${isOpen ? "" : " hidden"}">
                ${isLine ? "" : `<label>Fill <input type="color" class="cat-fill-inp" value="${escHtml(item.fill)}" /></label>`}
                <label>Stroke <input type="color" class="cat-stroke-inp" value="${escHtml(item.stroke)}" /></label>
              </div>
            </div>`;
          })
          .join("");
        legEl.querySelectorAll(".cat-item").forEach((el) => {
          const key = el.dataset.key;
          el.querySelector(".cat-row").addEventListener("click", () => {
            legEl.dataset.openKey = legEl.dataset.openKey === key ? "" : key;
            renderStylePanel();
          });
          const fInp = el.querySelector(".cat-fill-inp");
          const sInp = el.querySelector(".cat-stroke-inp");
          const sw = el.querySelector(".cat-swatch-dual");
          if (fInp) {
            fInp.addEventListener("input", () => {
              l.style.categoryColors[key] = l.style.categoryColors[key] || {};
              l.style.categoryColors[key].fill = fInp.value;
              sw.style.background = fInp.value;
              syncMapLayers();
              renderLayerList();
              scheduleAutosave(true);
            });
          }
          if (sInp) {
            sInp.addEventListener("input", () => {
              l.style.categoryColors[key] = l.style.categoryColors[key] || {};
              l.style.categoryColors[key].stroke = sInp.value;
              sw.style.borderColor = sInp.value;
              if (isLine) sw.style.background = sInp.value;
              syncMapLayers();
              renderLayerList();
              scheduleAutosave(true);
            });
          }
        });
      } else if (s.mode === "proportional" && legendItems.some((it) => it.type === "proportional")) {
        const maxR = Math.max(...legendItems.map((it) => it.radius));
        legEl.innerHTML = legendItems
          .map((item) => `<div class="legend-item" style="align-items:center;gap:8px;">${legendSymbolHtml(item, maxR)}<span>${escHtml(item.label)}</span></div>`)
          .join("");
      } else {
        const fillOp = s.showFill !== false ? Number(s.fillOpacity ?? 0.75) : 0;
        const strokeOp = s.showStroke !== false ? Number(s.strokeOpacity ?? 0.95) : 0;
        const isLine = l.geometryType === "line";
        legEl.innerHTML = legendItems
          .map((item) => {
            const rawFill = item.fill || item.color || s.fill || "#2563eb";
            const rawStroke = item.stroke || s.stroke || "#334155";
            if (isLine) {
              const lc = hexToRgba(item.color || rawStroke, strokeOp);
              return `<div class="legend-item"><span class="layer-swatch" style="background:#ffffff;border-color:transparent;display:inline-flex;align-items:center;"><span style="display:block;width:100%;height:${Math.max(2, Math.min(4, Number(s.strokeWidth ?? 2)))}px;background:${escHtml(lc)};border-radius:1px;"></span></span><span>${escHtml(item.label)}</span></div>`;
            }
            const fc = hexToRgba(rawFill, fillOp);
            const sc = hexToRgba(rawStroke, strokeOp);
            return `<div class="legend-item"><span class="layer-swatch" style="background-color:#ffffff;background-image:linear-gradient(${escHtml(fc)}, ${escHtml(fc)});border:1px solid ${escHtml(sc)};"></span><span>${escHtml(item.label)}</span></div>`;
          })
          .join("");
      }
    } else {
      legEl.classList.add("hidden");
      legEl.innerHTML = "";
    }
  }

  function getNumericGeodesicMeasure(feat) {
    if (typeof turf === "undefined" || !feat?.geometry) return null;
    const t = feat.geometry.type;
    if (t === "Polygon" || t === "MultiPolygon") {
      const m2 = turf.area(feat);
      return Number.isFinite(m2) ? m2 : null;
    }
    if (t === "LineString" || t === "MultiLineString") {
      const km = turf.length(feat, { units: "kilometers" });
      return Number.isFinite(km) ? km : null;
    }
    return null;
  }

  function isCellValueEmpty(v) {
    return v === undefined || v === null || (typeof v === "string" && v.trim() === "");
  }

  function computeSortedFeatureOrder(layer, key, dir) {
    const features = layer?.geojson?.features || [];
    const entries = features.map((feat, idx) => {
      const fid = feat.properties?._id;
      let val;
      if (key === "__idx__") {
        val = idx + 1;
      } else if (key === "__type__") {
        val = feat.geometry?.type || "";
      } else if (key === "__measure__") {
        val = getNumericGeodesicMeasure(feat);
      } else {
        val = getOwnProp(feat.properties, key);
      }
      return { fid, idx, val, empty: isCellValueEmpty(val) };
    });

    let allNumeric = key === "__idx__" || key === "__measure__";
    if (!allNumeric && key !== "__type__") {
      allNumeric = true;
      for (let i = 0; i < entries.length; i++) {
        if (entries[i].empty) continue;
        const v = entries[i].val;
        const n = typeof v === "number" ? v : Number(String(v).trim());
        if (!Number.isFinite(n)) {
          allNumeric = false;
          break;
        }
      }
    }

    if (allNumeric) {
      for (let i = 0; i < entries.length; i++) {
        if (!entries[i].empty) {
          entries[i].cmp = typeof entries[i].val === "number" ? entries[i].val : Number(String(entries[i].val).trim());
        }
      }
      entries.sort((a, b) => {
        if (a.empty && b.empty) return a.idx - b.idx;
        if (a.empty) return 1;
        if (b.empty) return -1;
        const d = (a.cmp - b.cmp) * dir;
        return d !== 0 ? d : a.idx - b.idx;
      });
    } else {
      for (let i = 0; i < entries.length; i++) {
        if (!entries[i].empty) {
          entries[i].cmp = String(entries[i].val);
        }
      }
      entries.sort((a, b) => {
        if (a.empty && b.empty) return a.idx - b.idx;
        if (a.empty) return 1;
        if (b.empty) return -1;
        const d = a.cmp.localeCompare(b.cmp, undefined, { numeric: true, sensitivity: "base" }) * dir;
        return d !== 0 ? d : a.idx - b.idx;
      });
    }
    return entries.map((e) => e.fid);
  }

  function openDeleteFieldModal(layer, fname) {
    const modal = document.getElementById("delete-field-modal");
    const msgEl = document.getElementById("delete-field-msg");
    const warnEl = document.getElementById("delete-field-warn");
    const cancelBtn = document.getElementById("btn-cancel-delete-field");
    const confirmBtn = document.getElementById("btn-confirm-delete-field");
    if (!modal || !msgEl || !cancelBtn || !confirmBtn || !layer || layer.locked) return;

    const total = (layer.geojson?.features || []).length;
    msgEl.textContent = `Delete the column ${fname} from all ${total} feature${total === 1 ? "" : "s"}?`;

    const styleUses = layer.style && layer.style.mode !== "single" && layer.style.field === fname;
    const labelUses = layer.style && layer.style.labelField === fname;
    const filterUses = Boolean(
      layer.filter && Array.isArray(layer.filter.conditions) && layer.filter.conditions.some((c) => c && c.field === fname)
    );
    const uses = [];
    const actions = [];
    if (styleUses) { uses.push("style"); actions.push("reset the style to Single Color"); }
    if (labelUses) { uses.push("labels"); actions.push("turn off labels"); }
    if (filterUses) { uses.push("filter"); actions.push("remove the filter"); }

    if (warnEl) {
      if (uses.length) {
        warnEl.textContent = `This column is used by: ${uses.join(", ")}. Deleting it will ${actions.join(", ")}.`;
        warnEl.classList.remove("hidden");
      } else {
        warnEl.textContent = "";
        warnEl.classList.add("hidden");
      }
    }

    const cleanup = () => {
      modal.classList.remove("open");
      cancelBtn.removeEventListener("click", onCancel);
      confirmBtn.removeEventListener("click", onConfirm);
      document.removeEventListener("keydown", onKey);
    };
    const onCancel = () => cleanup();
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); cleanup(); }
    };
    const onConfirm = () => {
      cleanup();
      pushUndo();
      (layer.geojson?.features || []).forEach((f) => {
        if (f.properties && hasOwnProp(f.properties, fname)) {
          delete f.properties[fname];
        }
      });
      if (Array.isArray(layer.fields)) {
        layer.fields = layer.fields.filter((fld) => getFieldEntryName(fld) !== fname);
      }
      if (styleUses) {
        layer.style.mode = "single";
        layer.style.field = "";
      }
      if (labelUses) {
        layer.style.labelField = "";
      }
      if (filterUses) {
        layer.filter = null;
      }
      const st = tableSortState.get(layer.id);
      if (st && st.key === fname) tableSortState.delete(layer.id);
      refreshAll();
      if (layer.id === state.activeLayerId && state.selectedFeatureId) {
        showInspector((layer.geojson?.features || []).find((f) => f.properties?._id === state.selectedFeatureId) || null);
      }
    };

    cancelBtn.addEventListener("click", onCancel);
    confirmBtn.addEventListener("click", onConfirm);
    document.addEventListener("keydown", onKey);
    modal.classList.add("open");
    setTimeout(() => cancelBtn.focus(), 20);
  }

  function confirmFieldOverwrite(layerName, fieldNames) {
    return new Promise((resolve) => {
      const modal = document.getElementById("overwrite-field-modal");
      const msgEl = document.getElementById("overwrite-field-msg");
      const cancelBtn = document.getElementById("btn-cancel-overwrite");
      const confirmBtn = document.getElementById("btn-confirm-overwrite");
      if (!modal || !msgEl || !cancelBtn || !confirmBtn || !Array.isArray(fieldNames) || !fieldNames.length) {
        resolve(true);
        return;
      }
      if (fieldNames.length === 1) {
        msgEl.textContent = `${layerName} already has a field named ${fieldNames[0]}. Replace its values?`;
      } else {
        msgEl.textContent = `${layerName} already has fields named ${fieldNames.join(", ")}. Replace their values?`;
      }

      const finish = (ok) => {
        modal.classList.remove("open");
        cancelBtn.removeEventListener("click", onCancel);
        confirmBtn.removeEventListener("click", onConfirm);
        document.removeEventListener("keydown", onKey);
        resolve(ok);
      };
      const onCancel = () => finish(false);
      const onConfirm = () => finish(true);
      const onKey = (e) => {
        if (e.key === "Escape") { e.preventDefault(); finish(false); }
      };

      cancelBtn.addEventListener("click", onCancel);
      confirmBtn.addEventListener("click", onConfirm);
      document.addEventListener("keydown", onKey);
      modal.classList.add("open");
      setTimeout(() => cancelBtn.focus(), 20);
    });
  }

  function wireAttrTableDelegation() {
    if (_attrTableDelegated) return;
    const table = document.getElementById("attr-table");
    if (!table) return;
    _attrTableDelegated = true;

    const searchInp = document.getElementById("table-search-input");
    if (searchInp) {
      searchInp.value = tableSearchQuery;
      searchInp.addEventListener("input", () => {
        if (tableSearchTimer) clearTimeout(tableSearchTimer);
        tableSearchTimer = setTimeout(() => {
          tableSearchTimer = null;
          tableSearchQuery = searchInp.value;
          tableSearchPinnedIds.clear();
          renderAttributeTable();
        }, 150);
      });
      searchInp.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          if (tableSearchTimer) { clearTimeout(tableSearchTimer); tableSearchTimer = null; }
          searchInp.value = "";
          tableSearchQuery = "";
          tableSearchPinnedIds.clear();
          renderAttributeTable();
        }
      });
    }
    const onlySelChk = document.getElementById("table-only-selected");
    if (onlySelChk) {
      onlySelChk.checked = tableOnlySelected;
      onlySelChk.addEventListener("change", () => {
        tableOnlySelected = !!onlySelChk.checked;
        renderAttributeTable();
      });
    }

    table.addEventListener("click", (e) => {
      const l = getActiveLayer();
      if (!l) return;

      const delBtn = e.target.closest(".table-del-field");
      if (delBtn) {
        e.stopPropagation();
        if (delBtn.disabled || l.locked) return;
        const fname = delBtn.dataset.field;
        if (fname !== undefined) openDeleteFieldModal(l, fname);
        return;
      }

      const sortBtn = e.target.closest(".table-sort");
      if (sortBtn) {
        e.stopPropagation();
        const key = sortBtn.dataset.field;
        if (key === undefined) return;
        const cur = tableSortState.get(l.id);
        if (cur && cur.key === key) {
          if (cur.dir === 1) {
            cur.dir = -1;
            cur.order = computeSortedFeatureOrder(l, key, -1);
          } else {
            tableSortState.delete(l.id);
          }
        } else {
          tableSortState.set(l.id, { key, dir: 1, order: computeSortedFeatureOrder(l, key, 1) });
        }
        renderAttributeTable();
        return;
      }

      if (e.target.closest("input.cell-input")) {
        return;
      }

      const row = e.target.closest("tr[data-fid]");
      if (row) {
        const fid = row.dataset.fid;
        if (tableOnlySelected) {
          const feat = (l.geojson?.features || []).find((f) => f.properties?._id === fid);
          if (feat) {
            // Make this the current feature, so that the trash button and the arrows act on the one the Inspector shows
            setLayerSelection(l, [...(l.selectedFeatureIds || []), fid], fid);
            multiSelectIdx = Math.max(0, multiSelectIds.indexOf(fid));
            showInspector(feat);
            updateMultiNav();
            renderAttributeTable();
            if (typeof turf !== "undefined" && feat.geometry) {
              const bbox = turf.bbox(feat);
              const center = feat.geometry.type === "Point"
                ? feat.geometry.coordinates
                : [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2];
              map.panTo(center);
            }
          }
        } else {
          selectFeature(fid, true);
        }
      }
    });

    table.addEventListener("change", (e) => {
      const inp = e.target.closest("input.cell-input");
      if (!inp) return;
      const l = getActiveLayer();
      if (!l) return;
      const feat = (l.geojson?.features || []).find((f) => f.properties?._id === inp.dataset.fid);
      if (!feat) return;
      const fname = inp.dataset.field;
      const fieldDef = (l.fields || []).find((fld) => fld && typeof fld === "object" && fld.name === fname);
      const raw = inp.value;
      let nextVal;
      if (fieldDef && fieldDef.type === "number") {
        const trimmed = raw.trim();
        if (trimmed === "") {
          nextVal = "";
        } else {
          const num = Number(trimmed);
          if (!Number.isFinite(num)) {
            inp.value = String(getOwnProp(feat.properties, fname) ?? "");
            setStatus(`${fname} holds numbers only.`);
            return;
          }
          nextVal = num;
        }
      } else if (fieldDef && fieldDef.type === "string") {
        nextVal = raw;
      } else {
        const num = Number(raw);
        nextVal = raw !== "" && !Number.isNaN(num) && String(num) === raw.trim() ? num : raw;
      }
      pushUndo();
      if (!feat.properties) feat.properties = {};
      if (fname === "__proto__" || fname === "constructor" || fname === "prototype") {
        Object.defineProperty(feat.properties, fname, { value: nextVal, writable: true, enumerable: true, configurable: true });
      } else {
        feat.properties[fname] = nextVal;
      }
      if (tableSearchQuery.trim()) tableSearchPinnedIds.add(inp.dataset.fid); // the row stays until the search changes
      syncMapLayers();
      renderStylePanel();
      if (state.selectedFeatureId === inp.dataset.fid) showInspector(feat);
    });
  }

  function renderAttributeTable() {
    wireAttrTableDelegation();
    const l = getActiveLayer();
    const table = document.getElementById("attr-table");
    const title = document.getElementById("attr-layer-title");
    const count = document.getElementById("attr-count");
    const wrap = document.querySelector(".attr-table-wrap");
    const drawer = document.getElementById("attr-drawer");
    const prevScrollTop = wrap ? wrap.scrollTop : 0;

    resetTableDeleteConfirm();
    const tDelBtn = document.getElementById("btn-table-delete");
    if (tDelBtn) {
      const selInLayer = l && state.selectedFeatureId && (l.geojson.features || []).some((f) => f.properties._id === state.selectedFeatureId);
      if (!l || !selInLayer) {
        tDelBtn.disabled = true;
        tDelBtn.title = "Select a feature to delete";
      } else if (!isLayerEditable(l)) {
        tDelBtn.disabled = true;
        tDelBtn.title = "Layer is locked";
      } else {
        tDelBtn.disabled = false;
        tDelBtn.title = "Delete selected feature";
      }
    }

    if (!l) {
      title.textContent = "Attribute Table";
      count.textContent = "0 features";
      table.innerHTML = "";
      return;
    }

    if (tableSearchLayerId !== l.id) {
      tableSearchLayerId = l.id;
      tableSearchQuery = "";
      tableSearchPinnedIds.clear();
      if (tableSearchTimer) { clearTimeout(tableSearchTimer); tableSearchTimer = null; }
      const sInp = document.getElementById("table-search-input");
      if (sInp) sInp.value = "";
    }

    title.textContent = `Attributes: ${l.name}`;
    const allFeatures = l.geojson.features || [];
    const totalCount = allFeatures.length;

    if (drawer && drawer.classList.contains("collapsed")) {
      const totalFmt = totalCount.toLocaleString("en-US");
      count.textContent = `${totalFmt} feature${totalCount === 1 ? "" : "s"}`;
      table.innerHTML = "";
      return;
    }

    const selSet = new Set();
    if (Array.isArray(l.selectedFeatureIds) && l.selectedFeatureIds.length) {
      l.selectedFeatureIds.forEach((id) => selSet.add(id));
    }
    if (l.selectedFeatureId) selSet.add(l.selectedFeatureId);
    if (l.id === state.activeLayerId) {
      if (Array.isArray(state.selectedFeatureIds)) {
        state.selectedFeatureIds.forEach((id) => selSet.add(id));
      }
      if (state.selectedFeatureId) selSet.add(state.selectedFeatureId);
    }

    const origIdxMap = new Map();
    const featById = new Map();
    for (let i = 0; i < allFeatures.length; i++) {
      const f = allFeatures[i];
      const fid = f.properties?._id;
      origIdxMap.set(fid, i + 1);
      featById.set(fid, f);
    }

    const sortState = tableSortState.get(l.id) || null;
    let orderedFeatures;
    if (sortState && Array.isArray(sortState.order)) {
      orderedFeatures = [];
      const seen = new Set();
      for (let i = 0; i < sortState.order.length; i++) {
        const fid = sortState.order[i];
        const f = featById.get(fid);
        if (f) {
          orderedFeatures.push(f);
          seen.add(fid);
        }
      }
      for (let i = 0; i < allFeatures.length; i++) {
        const fid = allFeatures[i].properties?._id;
        if (!seen.has(fid)) orderedFeatures.push(allFeatures[i]);
      }
    } else {
      orderedFeatures = allFeatures;
    }

    const fields = getLayerFields(l);
    const qLower = tableSearchQuery.trim().toLowerCase();
    const baseFeatures = tableOnlySelected
      ? orderedFeatures.filter((f) => selSet.has(f.properties?._id))
      : orderedFeatures;
    const displayFeatures = qLower
      ? baseFeatures.filter((f) => {
          const fid = f.properties?._id;
          if (fid && tableSearchPinnedIds.has(fid)) return true;
          for (let j = 0; j < fields.length; j++) {
            const v = getOwnProp(f.properties, fields[j]);
            if (v != null && String(v).toLowerCase().includes(qLower)) return true;
          }
          return false;
        })
      : baseFeatures;

    const totalFmt = totalCount.toLocaleString("en-US");
    if (tableOnlySelected || qLower) {
      count.textContent = `${displayFeatures.length.toLocaleString("en-US")} of ${totalFmt} feature${totalCount === 1 ? "" : "s"}`;
    } else {
      count.textContent = `${totalFmt} feature${totalCount === 1 ? "" : "s"}`;
    }
    const isPointLayer = l.geometryType === "point";
    const ariaSortFor = (key) => {
      if (!sortState || sortState.key !== key) return "none";
      return sortState.dir === 1 ? "ascending" : "descending";
    };
    const sortArrowFor = (key) => {
      if (!sortState || sortState.key !== key) return "";
      return sortState.dir === 1 ? ' <span class="table-sort-ind" aria-hidden="true">▲</span>' : ' <span class="table-sort-ind" aria-hidden="true">▼</span>';
    };

    const parts = [];
    parts.push("<thead><tr>");
    parts.push(`<th aria-sort="${ariaSortFor("__idx__")}"><button type="button" class="table-sort" data-field="__idx__">#${sortArrowFor("__idx__")}</button></th>`);
    parts.push(`<th aria-sort="${ariaSortFor("__type__")}"><button type="button" class="table-sort" data-field="__type__">Type${sortArrowFor("__type__")}</button></th>`);
    if (isPointLayer) {
      parts.push("<th>Geodesic Measure</th>");
    } else {
      parts.push(`<th aria-sort="${ariaSortFor("__measure__")}"><button type="button" class="table-sort" data-field="__measure__">Geodesic Measure${sortArrowFor("__measure__")}</button></th>`);
    }
    const delDis = l.locked ? " disabled" : "";
    for (let i = 0; i < fields.length; i++) {
      const f = fields[i];
      const ef = escHtml(f);
      parts.push(`<th aria-sort="${ariaSortFor(f)}"><span class="th-inner"><button type="button" class="table-sort" data-field="${ef}">${ef}${sortArrowFor(f)}</button><button type="button" class="table-del-field" data-field="${ef}" aria-label="Delete column ${ef}" title="Delete column ${ef}"${delDis}>✕</button></span></th>`);
    }
    parts.push("</tr></thead><tbody>");

    if (displayFeatures.length === 0 && (qLower || tableOnlySelected)) {
      const colSpan = 3 + fields.length;
      const emptyMsg = qLower ? "No rows match." : "No features are selected.";
      parts.push(`<tr><td colspan="${colSpan}" class="table-empty-msg">${emptyMsg}</td></tr>`);
    } else {
      for (let i = 0; i < displayFeatures.length; i++) {
        const feat = displayFeatures[i];
        const fid = feat.properties?._id;
        const efid = escHtml(fid);
        const origNum = origIdxMap.get(fid) || (i + 1);
        const sel = selSet.has(fid) ? ' class="selected-row"' : "";
        const measure = formatGeodesicMeasure(feat);
        parts.push(`<tr data-fid="${efid}"${sel}><td>${origNum}</td><td>${escHtml(feat.geometry?.type || "")}</td><td>${escHtml(measure)}</td>`);
        for (let j = 0; j < fields.length; j++) {
          const f = fields[j];
          const val = getOwnProp(feat.properties, f) ?? "";
          parts.push(`<td><input class="cell-input" data-fid="${efid}" data-field="${escHtml(f)}" value="${escHtml(val)}" /></td>`);
        }
        parts.push("</tr>");
      }
    }
    parts.push("</tbody>");
    table.innerHTML = parts.join("");

    if (wrap) {
      wrap.scrollTop = prevScrollTop;
      if (drawer && !drawer.classList.contains("collapsed") && state.selectedFeatureId) {
        const selRow = table.querySelector("tr.selected-row");
        if (selRow) {
          const wrapRect = wrap.getBoundingClientRect();
          const rowRect = selRow.getBoundingClientRect();
          const theadH = table.querySelector("thead")?.getBoundingClientRect().height || 0;
          if (rowRect.top < wrapRect.top + theadH) {
            wrap.scrollTop -= (wrapRect.top + theadH - rowRect.top);
          } else if (rowRect.bottom > wrapRect.bottom) {
            wrap.scrollTop += (rowRect.bottom - wrapRect.bottom);
          }
        }
      }
    }
  }

  function formatGeodesicMeasure(feat) {
    if (typeof turf === "undefined" || !feat?.geometry) return "--";
    const t = feat.geometry.type;
    if (t === "Polygon" || t === "MultiPolygon") {
      const m2 = turf.area(feat);
      const km2 = m2 / 1e6;
      const acres = m2 * 0.000247105;
      return km2 >= 1 ? `${km2.toFixed(2)} km² (${acres.toFixed(0)} ac)` : `${m2.toFixed(0)} m² (${acres.toFixed(2)} ac)`;
    }
    if (t === "LineString" || t === "MultiLineString") {
      const km = turf.length(feat, { units: "kilometers" });
      const mi = km * 0.621371;
      return `${km.toFixed(2)} km (${mi.toFixed(2)} mi)`;
    }
    if (t === "Point") {
      const [lon, lat] = feat.geometry.coordinates;
      return `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
    }
    return "--";
  }

  function computeAzimuthDeg(p1, p2) {
    if (typeof turf !== "undefined" && typeof turf.bearing === "function") {
      const b = turf.bearing(turf.point(p1), turf.point(p2));
      return ((b % 360) + 360) % 360;
    }
    const rad = Math.PI / 180;
    const lat1 = p1[1] * rad, lat2 = p2[1] * rad;
    const dLon = (p2[0] - p1[0]) * rad;
    const y = Math.sin(dLon) * Math.cos(lat2);
    const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
    return ((Math.atan2(y, x) * 180 / Math.PI) + 360) % 360;
  }

  function formatQuadrantBearing(az) {
    const a = ((Number(az) % 360) + 360) % 360;
    if (a === 0 || a === 360) return "N 0.0° E";
    if (a === 90) return "N 90.0° E";
    if (a === 180) return "S 0.0° E";
    if (a === 270) return "S 90.0° W";
    if (a < 90) return `N ${a.toFixed(1)}° E`;
    if (a < 180) return `S ${(180 - a).toFixed(1)}° E`;
    if (a < 270) return `S ${(a - 180).toFixed(1)}° W`;
    return `N ${(360 - a).toFixed(1)}° W`;
  }

  function formatDMS(deg, isLat) {
    const num = Number(deg);
    if (!Number.isFinite(num)) return "--";
    const hemi = isLat ? (num >= 0 ? "N" : "S") : (num >= 0 ? "E" : "W");
    const abs = Math.abs(num);
    let d = Math.floor(abs);
    const mFloat = (abs - d) * 60;
    let m = Math.floor(mFloat);
    let s = (mFloat - m) * 60;
    if (s >= 59.95) { s = 0; m += 1; }
    if (m >= 60) { m = 0; d += 1; }
    return `${d}° ${String(m).padStart(2, "0")}' ${s.toFixed(1).padStart(4, "0")}" ${hemi}`;
  }

  function parseSingleDms(str, defaultPos = true) {
    const s = String(str || "").trim().toUpperCase();
    if (!s) return NaN;
    const hemiMatch = s.match(/[NSEW]/);
    const hemi = hemiMatch ? hemiMatch[0] : null;
    const nums = s.replace(/[NSEW]/g, " ").match(/-?\d+(?:\.\d+)?/g);
    if (!nums || !nums.length) return NaN;
    const d = Math.abs(Number(nums[0]));
    const m = nums.length >= 2 ? Number(nums[1]) : 0;
    const sec = nums.length >= 3 ? Number(nums[2]) : 0;
    if (!Number.isFinite(d) || !Number.isFinite(m) || !Number.isFinite(sec)) return NaN;
    if (m < 0 || m >= 60 || sec < 0 || sec >= 60) return NaN;
    let val = d + m / 60 + sec / 3600;
    if (hemi === "S" || hemi === "W") val = -val;
    else if (!hemi && (String(nums[0]).startsWith("-") || !defaultPos)) val = -val;
    return val;
  }

  function parseTypedCoords(text, fmt) {
    const raw = String(text || "").trim();
    if (!raw) throw new Error("Enter coordinates first.");
    if (fmt === "dms") {
      let parts = raw.split(",").map((x) => x.trim()).filter(Boolean);
      if (parts.length !== 2) {
        const m1 = raw.match(/^(.*?[NSns])\s+([\d°'"″′\.\s\-+]+[EWew])$/);
        const m2 = raw.match(/^(.*?[EWew])\s+([\d°'"″′\.\s\-+]+[NSns])$/);
        const m3 = raw.match(/^([NSns]\s*[\d°'"″′\.\s\-+]+)\s+([EWew]\s*[\d°'"″′\.\s\-+]+)$/);
        const m4 = raw.match(/^([EWew]\s*[\d°'"″′\.\s\-+]+)\s+([NSns]\s*[\d°'"″′\.\s\-+]+)$/);
        const m = m1 || m2 || m3 || m4;
        if (m) parts = [m[1].trim(), m[2].trim()];
      }
      if (parts.length !== 2) throw new Error("Enter latitude and longitude separated by a comma (e.g. 44° 27' 37.8″ N, 110° 49' 41.2″ W).");
      const k0 = /[NSns]/.test(parts[0]) ? "lat" : (/[EWew]/.test(parts[0]) ? "lon" : "");
      const k1 = /[NSns]/.test(parts[1]) ? "lat" : (/[EWew]/.test(parts[1]) ? "lon" : "");
      if (k0 && k1 && k0 === k1) {
        throw new Error(k0 === "lat"
          ? "Both values are labeled N/S (latitude). Provide one latitude (N/S) and one longitude (E/W)."
          : "Both values are labeled E/W (longitude). Provide one latitude (N/S) and one longitude (E/W).");
      }
      let latStr = parts[0], lonStr = parts[1];
      if ((k0 === "lon" && (!k1 || k1 === "lat")) || (k1 === "lat" && !k0)) {
        latStr = parts[1];
        lonStr = parts[0];
      }
      const lat = parseSingleDms(latStr, true);
      const lon = parseSingleDms(lonStr, true);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        throw new Error("Could not read valid DMS latitude (−90 to 90) and longitude (−180 to 180).");
      }
      return [lon, lat];
    }
    const nums = raw.split(/[,\s]+/).filter(Boolean).map(Number);
    if (nums.length !== 2 || !Number.isFinite(nums[0]) || !Number.isFinite(nums[1])) {
      throw new Error("Enter two numbers separated by a comma.");
    }
    if (fmt === "dd-latlon") {
      const [lat, lon] = nums;
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Error("Latitude must be between −90 and 90, and longitude between −180 and 180.");
      return [lon, lat];
    }
    if (fmt === "dd-lonlat") {
      const [lon, lat] = nums;
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Error("Longitude must be between −180 and 180, and latitude between −90 and 90.");
      return [lon, lat];
    }
    if (fmt === "crs") {
      const out = reprojectCoord([nums[0], nums[1]], state.displayCrs, "EPSG:4326");
      if (!out || !Number.isFinite(out[0]) || !Number.isFinite(out[1]) || Math.abs(out[1]) > 90 || Math.abs(out[0]) > 180) {
        throw new Error("Those coordinates could not be converted to valid latitude and longitude.");
      }
      return [out[0], out[1]];
    }
    throw new Error("Choose a coordinate format.");
  }

  function updateStatusScale() {
    const el = document.getElementById("status-scale");
    if (!el || !map) return;
    const lat = map.getCenter().lat;
    const z = map.getZoom();
    const mPerPx = (78271.51696 * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, z);
    const ratio = mPerPx / 0.0002645833;
    if (!Number.isFinite(ratio) || ratio <= 0) { el.textContent = "1:--"; return; }
    const rounded = ratio >= 100000 ? Math.round(ratio / 1000) * 1000
      : ratio >= 10000 ? Math.round(ratio / 100) * 100
      : ratio >= 1000 ? Math.round(ratio / 10) * 10
      : Math.max(1, Math.round(ratio));
    el.textContent = `1:${rounded.toLocaleString()}`;
  }

  function showInspector(feat) {
    const card = document.getElementById("inspector-card");
    const body = document.getElementById("inspector-body");
    if (!feat) {
      card.classList.add("hidden");
      return;
    }
    card.classList.remove("hidden");
    const entries = Object.entries(feat.properties || {}).filter(([k]) => k !== "_id");
    let html = `<div style="margin-bottom:6px;"><strong>${escHtml(feat.geometry.type)}</strong> · <span style="color:var(--primary);">${escHtml(formatGeodesicMeasure(feat))}</span></div>`;
    if (feat.geometry?.type === "Point" && getCrsUnits(state.displayCrs) !== "deg" && Array.isArray(feat.geometry.coordinates)) {
      const [lon, lat] = feat.geometry.coordinates;
      const proj = reprojectCoord([lon, lat], "EPSG:4326", state.displayCrs);
      if (proj && Number.isFinite(proj[0]) && Number.isFinite(proj[1])) {
        const uLbl = formatUnitLabel(getCrsUnits(state.displayCrs));
        html += `<div style="margin:-2px 0 6px;font-size:11.5px;color:#334155;">X: <strong>${proj[0].toLocaleString(undefined, { maximumFractionDigits: 2 })} ${escHtml(uLbl)}</strong>, Y: <strong>${proj[1].toLocaleString(undefined, { maximumFractionDigits: 2 })} ${escHtml(uLbl)}</strong> · ${escHtml(getCrsDisplayName(state.displayCrs))}</div>`;
      }
    }
    if (!entries.length) {
      html += '<div style="color:var(--text-muted);">No attributes yet. Open the Table to add fields or values.</div>';
    } else {
      html += '<table style="width:100%;border-collapse:collapse;font-size:12px;">';
      entries.forEach(([k, v]) => {
        html += `<tr><td style="padding:3px 4px;color:var(--text-muted);border-bottom:1px solid #f1f5f9;">${escHtml(k)}</td><td style="padding:3px 4px;font-weight:600;border-bottom:1px solid #f1f5f9;">${escHtml(v)}</td></tr>`;
      });
      html += "</table>";
    }
    const gType = feat.geometry?.type;
    const decl = Number.isFinite(Number(state.declination)) ? Number(state.declination) : 0;
    if (gType === "LineString" || gType === "MultiLineString") {
      const lines = gType === "LineString" ? [feat.geometry.coordinates || []] : (feat.geometry.coordinates || []);
      const segs = [];
      lines.forEach((coords, pIdx) => {
        for (let i = 0; i + 1 < coords.length; i++) {
          const p1 = coords[i], p2 = coords[i + 1];
          if (!p1 || !p2) continue;
          const az = computeAzimuthDeg(p1, p2);
          const back = (az + 180) % 360;
          const mag = ((az - decl) % 360 + 360) % 360;
          const distKm = (typeof turf !== "undefined") ? turf.distance(turf.point(p1), turf.point(p2), { units: "kilometers" }) : null;
          segs.push({ pIdx: pIdx + 1, sIdx: i + 1, az, back, mag, distKm });
        }
      });
      if (segs.length) {
        const shown = segs.slice(0, 50);
        html += `<div style="margin-top:8px;padding-top:6px;border-top:1px solid #e2e8f0;">`;
        html += `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">`;
        html += `<strong style="font-size:11.5px;">Bearings</strong>`;
        html += `<label style="font-size:10.5px;color:#475569;display:flex;align-items:center;gap:3px;">Declination (east is +) <input type="number" id="inspector-declination" step="0.1" value="${escHtml(decl)}" style="width:58px;padding:1px 4px;font-size:11px;border:1px solid #cbd5e1;border-radius:4px;" /></label>`;
        html += `</div>`;
        if (segs.length === 1) {
          const s = segs[0];
          html += `<table style="width:100%;border-collapse:collapse;font-size:11.5px;">`;
          html += `<tr><td style="padding:2px 4px;color:var(--text-muted);">Azimuth (True)</td><td style="padding:2px 4px;font-weight:600;">${s.az.toFixed(1)}°</td></tr>`;
          html += `<tr><td style="padding:2px 4px;color:var(--text-muted);">Quadrant</td><td style="padding:2px 4px;font-weight:600;">${escHtml(formatQuadrantBearing(s.az))}</td></tr>`;
          html += `<tr><td style="padding:2px 4px;color:var(--text-muted);">Back Bearing</td><td style="padding:2px 4px;font-weight:600;">${s.back.toFixed(1)}° (${escHtml(formatQuadrantBearing(s.back))})</td></tr>`;
          if (decl !== 0) {
            html += `<tr><td style="padding:2px 4px;color:var(--text-muted);">Magnetic (${decl >= 0 ? "+" : ""}${decl.toFixed(1)}°)</td><td style="padding:2px 4px;font-weight:600;">${s.mag.toFixed(1)}° (${escHtml(formatQuadrantBearing(s.mag))})</td></tr>`;
          }
          html += `</table>`;
        } else {
          html += `<div style="max-height:140px;overflow:auto;"><table style="width:100%;border-collapse:collapse;font-size:10.5px;">`;
          html += `<tr><th style="text-align:left;padding:2px;">#</th><th style="text-align:left;padding:2px;">Az.</th><th style="text-align:left;padding:2px;">Quad.</th><th style="text-align:left;padding:2px;">Back</th>${decl !== 0 ? '<th style="text-align:left;padding:2px;">Mag.</th>' : ""}</tr>`;
          shown.forEach((s, idx) => {
            html += `<tr><td style="padding:2px;color:#64748b;">${idx + 1}</td><td style="padding:2px;font-weight:600;">${s.az.toFixed(1)}°</td><td style="padding:2px;">${escHtml(formatQuadrantBearing(s.az))}</td><td style="padding:2px;">${s.back.toFixed(1)}°</td>${decl !== 0 ? `<td style="padding:2px;">${s.mag.toFixed(1)}°</td>` : ""}</tr>`;
          });
          html += `</table></div>`;
          if (segs.length > 50) html += `<div style="font-size:10.5px;color:#64748b;margin-top:2px;">Showing first 50 of ${segs.length} segments.</div>`;
        }
        html += `</div>`;
      }
    } else if (gType === "Point") {
      html += `<div style="margin-top:8px;padding-top:6px;border-top:1px solid #e2e8f0;">`;
      html += `<strong style="font-size:11.5px;display:block;margin-bottom:4px;">Point by Bearing &amp; Distance</strong>`;
      html += `<div style="display:grid;grid-template-columns:1fr 1fr 62px;gap:4px;margin-bottom:4px;">`;
      html += `<input type="number" id="inp-bd-az" step="0.1" value="45" placeholder="Az (°)" class="form-control" style="font-size:11px;padding:2px 4px;" title="Azimuth (0–360° clockwise from north)" />`;
      html += `<input type="number" id="inp-bd-dist" step="any" min="0" value="1" placeholder="Dist" class="form-control" style="font-size:11px;padding:2px 4px;" title="Distance" />`;
      html += `<select id="inp-bd-units" class="form-control" style="font-size:11px;padding:2px;"><option value="km">km</option><option value="m">m</option><option value="mi">mi</option><option value="ft">ft</option></select>`;
      html += `</div>`;
      html += `<button type="button" id="btn-bd-add" class="btn-sm" style="width:100%;font-size:11px;">Add Point</button>`;
      html += `</div>`;
    }
    body.innerHTML = html;
    const declInp = document.getElementById("inspector-declination");
    if (declInp) {
      declInp.addEventListener("change", () => {
        const v = Number(declInp.value);
        state.declination = Number.isFinite(v) ? v : 0;
        showInspector(feat);
      });
    }
    const bdBtn = document.getElementById("btn-bd-add");
    if (bdBtn) {
      bdBtn.addEventListener("click", () => {
        const azRaw = String(document.getElementById("inp-bd-az")?.value ?? "").trim();
        const distRaw = String(document.getElementById("inp-bd-dist")?.value ?? "").trim();
        const u = document.getElementById("inp-bd-units")?.value || "km";
        if (!azRaw || !distRaw) {
          setStatus("Enter both an azimuth and a positive distance.");
          return;
        }
        const az = Number(azRaw);
        const distVal = Number(distRaw);
        if (!Number.isFinite(az) || !Number.isFinite(distVal) || distVal <= 0) {
          setStatus("Enter a valid azimuth and positive distance.");
          return;
        }
        const factorKm = u === "m" ? 0.001 : u === "mi" ? 1.609344 : u === "ft" ? 0.0003048 : 1;
        const dest = turf.destination(feat, distVal * factorKm, ((az % 360) + 360) % 360, { units: "kilometers" });
        pushUndo();
        const startLayer = state.layers.find((l) => (l.geojson?.features || []).some((f) => f === feat || f.properties?._id === feat.properties?._id)) || null;
        let targetLyr = null;
        if (startLayer && startLayer.isBearingPoints && !startLayer.locked && startLayer.geometryType === "point") {
          targetLyr = startLayer;
        } else {
          const usedNames = new Set(state.layers.map((l) => l.name));
          let lyrName = "Bearing Points";
          let n = 2;
          while (usedNames.has(lyrName)) {
            lyrName = `Bearing Points ${n++}`;
          }
          targetLyr = createLayer(lyrName, "point", { type: "FeatureCollection", features: [] });
          targetLyr.isBearingPoints = true;
        }
        const prevLeg = Number.isInteger(Number(feat.properties?.leg)) && Number(feat.properties.leg) >= 1 ? Number(feat.properties.leg) : 0;
        const legNum = prevLeg + 1;
        const normAz = Number((((az % 360) + 360) % 360).toFixed(2));
        dest.properties = {
          _id: uid("feat"),
          name: `Leg ${legNum}`,
          from: feat.properties?.name || "",
          leg: legNum,
          azimuth: normAz,
          distance: distVal,
          units: u
        };
        targetLyr.geojson.features.push(dest);
        targetLyr.fields = targetLyr.fields || [];
        ["name", "from", "leg", "azimuth", "distance", "units"].forEach((fld) => {
          if (!targetLyr.fields.includes(fld)) targetLyr.fields.push(fld);
        });
        selectFeature(dest.properties._id, true);
        refreshAll();
        setStatus(`Added point at ${(((az % 360) + 360) % 360).toFixed(1)}°, ${distVal} ${u}.`);
      });
    }
  }

  function selectFeature(fid, panTo = false) {
    state.selectedSubType = "feature";
    state.selectedSubIndex = -1;
    let found = null;
    let targetLayer = null;
    for (const l of state.layers) {
      found = (l.geojson.features || []).find((f) => f.properties._id === fid);
      if (found) {
        targetLayer = l;
        state.activeLayerId = l.id;
        setLayerSelection(l, fid ? [fid] : [], fid);
        break;
      }
    }
    if (!targetLayer) {
      const active = getActiveLayer();
      if (active) setLayerSelection(active, [], null);
      else {
        state.selectedFeatureId = null;
        state.selectedFeatureIds = [];
      }
    }
    syncHighlightOverlay();
    showInspector(found);
    updateUndoButtons();
    renderAttributeTable();
    syncSelectButtonLabel();
    if (found && panTo && typeof turf !== "undefined") {
      const bbox = turf.bbox(found);
      const center = found.geometry.type === "Point"
        ? found.geometry.coordinates
        : [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2];
      map.panTo(center);
    }
    if (state.tool === "edit") renderVertexMarkers();
  }

  function refreshAll() {
    syncMapLayers();
    renderLayerList();
    renderStylePanel();
    renderAttributeTable();
    updateUndoButtons();
    renderProjectInfoBar();
    if (typeof unlockedHooks.renderAnalysisParams === "function") unlockedHooks.renderAnalysisParams();
  }

  function zoomToLayer(layer) {
    if (!layer) return;
    if (layer.geometryType === "raster" && layer.raster?.bbox) {
      const [w, s, e, n] = layer.raster.bbox;
      map.fitBounds([[w, s], [e, n]], { padding: 50, maxZoom: 14 });
      return;
    }
    if (!layer.geojson.features.length || typeof turf === "undefined") return;
    const bbox = turf.bbox(layer.geojson);
    if (Number.isFinite(bbox[0])) {
      map.fitBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]], { padding: 50, maxZoom: 14 });
    }
  }

  // ---------- Drawing, Vertex & Edge Editing ----------
  let pendingDeleteConfirm = false;
  let pendingTableDeleteConfirm = false;
  let moveFeatureMode = false;
  const TRASH_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px;"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>';

  function resetDeleteConfirm() {
    pendingDeleteConfirm = false;
    const delBtn = document.getElementById("btn-edit-delete");
    if (delBtn) {
      delBtn.textContent = "Delete";
      delBtn.classList.remove("confirm-delete");
    }
  }

  function resetTableDeleteConfirm() {
    pendingTableDeleteConfirm = false;
    const tDelBtn = document.getElementById("btn-table-delete");
    if (tDelBtn) {
      tDelBtn.innerHTML = TRASH_SVG;
      tDelBtn.classList.remove("confirm-delete");
    }
  }

  function updateEditHelperBar() {
    const helper = document.getElementById("draw-helper");
    const helperText = document.getElementById("draw-helper-text");
    const finishBtn = document.getElementById("btn-finish-draw");
    const addVtxBtn = document.getElementById("btn-add-vertex");
    const moveBtn = document.getElementById("btn-edit-move");
    const delBtn = document.getElementById("btn-edit-delete");
    if (!helper) return;

    if (state.tool === "point") {
      helper.classList.remove("hidden");
      helperText.textContent = "Click or tap map to place a point";
      finishBtn.classList.add("hidden");
      addVtxBtn.classList.add("hidden");
      moveBtn.classList.add("hidden");
      delBtn.classList.add("hidden");
      resetDeleteConfirm();
    } else if (state.tool === "line" || state.tool === "polygon") {
      helper.classList.remove("hidden");
      helperText.textContent = `Click or tap to add ${state.tool} vertices`;
      finishBtn.classList.remove("hidden");
      addVtxBtn.classList.add("hidden");
      moveBtn.classList.add("hidden");
      delBtn.classList.add("hidden");
      resetDeleteConfirm();
    } else if (state.tool === "transect") {
      helper.classList.remove("hidden");
      helperText.textContent = "Click transect points on map, then Finish Shape or dbl-click";
      finishBtn.classList.remove("hidden");
      addVtxBtn.classList.add("hidden");
      moveBtn.classList.add("hidden");
      delBtn.classList.add("hidden");
      resetDeleteConfirm();
    } else if (state.tool === "edit") {
      helper.classList.remove("hidden");
      finishBtn.classList.add("hidden");
      if (!state.selectedFeatureId) {
        helperText.textContent = "Click a feature in the active layer to edit";
        addVtxBtn.classList.add("hidden");
        moveBtn.classList.add("hidden");
        delBtn.classList.add("hidden");
        moveFeatureMode = false;
        resetDeleteConfirm();
      } else {
        const { feat } = findSelectedFeatureAndLayer();
        const isLineOrPoly = feat && (feat.geometry.type === "LineString" || feat.geometry.type === "Polygon");
        moveBtn.classList.toggle("hidden", !(isLineOrPoly && state.selectedSubType === "feature"));
        moveBtn.classList.toggle("active", moveFeatureMode);
        addVtxBtn.classList.toggle("hidden", !(state.selectedSubType === "edge" && state.selectedSubIndex >= 0));
        delBtn.classList.remove("hidden");
        if (!pendingDeleteConfirm) delBtn.textContent = "Delete";
        if (moveFeatureMode) {
          helperText.textContent = "Drag feature on map to move";
        } else if (state.selectedSubType === "vertex") {
          helperText.textContent = "Vertex selected";
        } else if (state.selectedSubType === "edge") {
          helperText.textContent = "Edge selected";
        } else {
          helperText.textContent = "Feature selected";
        }
      }
    } else {
      helper.classList.add("hidden");
      moveFeatureMode = false;
      resetDeleteConfirm();
    }
  }

  // Change 1: Snapping while drawing (Preview)
  let snapEnabled = true;
  let lastSnapTarget = null;
  let _lastDrawClickTime = 0;
  let _lastDrawClickPx = null;

  function hideSnapIndicator() {
    const el = document.getElementById("snap-indicator");
    if (el) el.classList.add("hidden");
    lastSnapTarget = null;
  }

  function updateSnapIndicator(snap) {
    const el = document.getElementById("snap-indicator");
    if (!el || !map || !snap || !snap.coord) {
      hideSnapIndicator();
      return;
    }
    const px = map.project(snap.coord);
    el.style.left = `${px.x}px`;
    el.style.top = `${px.y}px`;
    el.classList.remove("hidden", "vertex", "edge");
    el.classList.add(snap.kind === "vertex" ? "vertex" : "edge");
    lastSnapTarget = snap;
  }

  function collectCoordsFromGeom(geom, out) {
    if (!geom) return;
    const t = geom.type;
    if (t === "Point") out.push(geom.coordinates);
    else if (t === "MultiPoint" || t === "LineString") (geom.coordinates || []).forEach((c) => out.push(c));
    else if (t === "MultiLineString" || t === "Polygon") (geom.coordinates || []).forEach((ring) => (ring || []).forEach((c) => out.push(c)));
    else if (t === "MultiPolygon") (geom.coordinates || []).forEach((poly) => (poly || []).forEach((ring) => (ring || []).forEach((c) => out.push(c))));
  }

  function collectLineStringsFromGeom(geom, out) {
    if (!geom) return;
    const t = geom.type;
    if (t === "LineString" && geom.coordinates?.length >= 2) out.push(geom.coordinates);
    else if (t === "MultiLineString") (geom.coordinates || []).forEach((c) => { if (c?.length >= 2) out.push(c); });
    else if (t === "Polygon") (geom.coordinates || []).forEach((r) => { if (r?.length >= 2) out.push(r); });
    else if (t === "MultiPolygon") (geom.coordinates || []).forEach((poly) => (poly || []).forEach((r) => { if (r?.length >= 2) out.push(r); }));
  }

  function findSnapTarget(lngLat, excludeFeatId = null, excludeCoord = null) {
    if (!snapEnabled || !map || !lngLat) return null;
    const TOL = 12;
    const ptr = map.project(lngLat);
    const bbox = [[ptr.x - TOL, ptr.y - TOL], [ptr.x + TOL, ptr.y + TOL]];
    const visibleVecIds = new Set(
      state.layers.filter((l) => l.visible && l.geometryType !== "raster").map((l) => l.id)
    );
    if (!visibleVecIds.size) return null;

    // Query rendered features only inside the 12px box, then read EXACT stored coords from layer.geojson
    const layerStyleIds = [];
    visibleVecIds.forEach((lid) => {
      [`lyr_${lid}_fill`, `lyr_${lid}_line`, `lyr_${lid}_pt`, `lyr_${lid}_sym`].forEach((sid) => {
        if (map.getLayer(sid)) layerStyleIds.push(sid);
      });
    });
    if (!layerStyleIds.length) return null;

    let rendered = [];
    try {
      rendered = map.queryRenderedFeatures(bbox, { layers: layerStyleIds });
    } catch (_) {
      return null;
    }
    if (!rendered.length) return null;

    const seenFids = new Set();
    const candidates = [];
    for (let i = 0; i < rendered.length; i++) {
      const rf = rendered[i];
      const fid = rf?.properties?._id;
      if (!fid || seenFids.has(fid)) continue;
      seenFids.add(fid);
      for (const l of state.layers) {
        if (!visibleVecIds.has(l.id)) continue;
        const stored = (l.geojson?.features || []).find((f) => f?.properties?._id === fid);
        if (stored && stored.geometry) {
          candidates.push(stored);
          break;
        }
      }
    }
    if (!candidates.length) return null;

    // Pass 1: points & corners (vertices) ALWAYS win over lines
    let bestV = null;
    let bestVD = TOL + 0.001;
    const verts = [];
    for (let i = 0; i < candidates.length; i++) {
      const f = candidates[i];
      verts.length = 0;
      collectCoordsFromGeom(f.geometry, verts);
      const isExcludedFeat = excludeFeatId && f.properties?._id === excludeFeatId;
      for (let j = 0; j < verts.length; j++) {
        const c = verts[j];
        if (!c || c.length < 2) continue;
        if (isExcludedFeat && excludeCoord && Math.abs(c[0] - excludeCoord[0]) < 1e-10 && Math.abs(c[1] - excludeCoord[1]) < 1e-10) {
          continue;
        }
        const sp = map.project(c);
        const d = Math.hypot(sp.x - ptr.x, sp.y - ptr.y);
        if (d <= TOL && d < bestVD) {
          bestVD = d;
          bestV = { coord: [c[0], c[1]], kind: "vertex", distPx: d };
        }
      }
    }
    if (bestV) return bestV;

    // Pass 2: nearest point on a line or polygon edge
    if (typeof turf === "undefined") return null;
    let bestE = null;
    let bestED = TOL + 0.001;
    const lines = [];
    const targetPt = turf.point(lngLat);
    for (let i = 0; i < candidates.length; i++) {
      const f = candidates[i];
      if (excludeFeatId && f.properties?._id === excludeFeatId) continue;
      lines.length = 0;
      collectLineStringsFromGeom(f.geometry, lines);
      for (let j = 0; j < lines.length; j++) {
        try {
          const lineFeat = turf.lineString(lines[j]);
          const np = turf.nearestPointOnLine(lineFeat, targetPt, { units: "kilometers" });
          const nc = np?.geometry?.coordinates;
          if (!nc) continue;
          const sp = map.project(nc);
          const d = Math.hypot(sp.x - ptr.x, sp.y - ptr.y);
          if (d <= TOL && d < bestED) {
            bestED = d;
            bestE = { coord: [nc[0], nc[1]], kind: "edge", distPx: d };
          }
        } catch (_) {}
      }
    }
    return bestE;
  }

  function setTool(toolName) {
    if (typeof window.__StarlightExitOrbit === "function") window.__StarlightExitOrbit();
    const l = getActiveLayer();
    if (toolName !== "select" && toolName !== "pan" && toolName !== "transect" && toolName !== "measure" && !isLayerEditable(l)) {
      toolName = "pan";
    }
    const prevTool = state.tool;
    state.tool = toolName;
    moveFeatureMode = false;
    drawCoords = [];
    updateDrawPreview();
    clearVertexMarkers();
    if (toolName !== "measure" && (prevTool === "measure" || measureCoords.length > 0)) {
      measureCoords = [];
      measureFinished = false;
      updateMeasurePreview();
    }
    const measurePanel = document.getElementById("measure-panel");
    if (measurePanel) {
      measurePanel.classList.toggle("hidden", toolName !== "measure");
    }
    if (toolName === "measure") {
      updateMeasurePanel();
    }

    document.querySelectorAll("[data-tool]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tool === toolName);
    });
    const createBtn = document.getElementById("tool-create");
    if (createBtn) {
      createBtn.classList.toggle("active", toolName === "point" || toolName === "line" || toolName === "polygon");
    }
    const snapBtn = document.getElementById("btn-snap");
    const showSnap = toolName === "point" || toolName === "line" || toolName === "polygon" || toolName === "edit" || toolName === "measure" || toolName === "transect";
    if (snapBtn) {
      snapBtn.classList.toggle("hidden", !showSnap);
      snapBtn.classList.toggle("active", snapEnabled);
      snapBtn.setAttribute("aria-pressed", String(snapEnabled));
    }
    if (!showSnap) hideSnapIndicator();

    if (map) {
      if (toolName === "select") map.dragPan.disable();
      else map.dragPan.enable();

      if (toolName === "point" || toolName === "line" || toolName === "polygon" || toolName === "transect" || toolName === "measure") {
        map.getCanvas().style.cursor = "crosshair";
      } else if (toolName === "pan") {
        map.getCanvas().style.cursor = "grab";
      } else if (toolName === "edit") {
        map.getCanvas().style.cursor = "pointer";
        if (state.selectedFeatureId) renderVertexMarkers();
      } else {
        map.getCanvas().style.cursor = "default";
      }
    }
    updateEditHelperBar();
  }

  function updateDrawPreview(hoverCoord = null) {
    if (!map || !map.getStyle()) return;
    const pts = hoverCoord ? [...drawCoords, hoverCoord] : [...drawCoords];
    const features = [];
    pts.forEach((c) => features.push({ type: "Feature", geometry: { type: "Point", coordinates: c } }));
    if ((state.tool === "line" || state.tool === "transect") && pts.length >= 2) {
      features.push({ type: "Feature", geometry: { type: "LineString", coordinates: pts } });
    } else if (state.tool === "polygon" && pts.length >= 3) {
      features.push({ type: "Feature", geometry: { type: "Polygon", coordinates: [[...pts, pts[0]]] } });
    }
    const fc = { type: "FeatureCollection", features };
    if (!map.getSource("draw-preview-src")) {
      map.addSource("draw-preview-src", { type: "geojson", data: fc });
      map.addLayer({
        id: "draw-preview-fill",
        type: "fill",
        source: "draw-preview-src",
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "fill-color": "#2563eb", "fill-opacity": 0.25 }
      });
      map.addLayer({
        id: "draw-preview-line",
        type: "line",
        source: "draw-preview-src",
        paint: { "line-color": "#2563eb", "line-width": 2.5, "line-dasharray": [2, 2] }
      });
      map.addLayer({
        id: "draw-preview-pt",
        type: "circle",
        source: "draw-preview-src",
        filter: ["==", ["geometry-type"], "Point"],
        paint: { "circle-radius": 5, "circle-color": "#fff", "circle-stroke-color": "#2563eb", "circle-stroke-width": 2 }
      });
    } else {
      map.getSource("draw-preview-src").setData(fc);
    }
  }

  function measureGreatCircleMeters(a, b) {
    const R = 6371000;
    const toRad = (d) => (d * Math.PI) / 180;
    const p1 = toRad(a[1]);
    const p2 = toRad(b[1]);
    const dp = toRad(b[1] - a[1]);
    const dl = toRad(b[0] - a[0]);
    const h = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  // Two decimals under 10, one under 100, and whole numbers above.
  function formatMeasured(v) {
    const d = v < 10 ? 2 : v < 100 ? 1 : 0;
    return v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  function formatGroundDistance(meters) {
    if (!Number.isFinite(meters) || meters <= 0) return "—";
    if (meters < 1000) {
      return `${formatMeasured(meters)} m (${formatMeasured(meters / 0.3048)} ft)`;
    }
    return `${formatMeasured(meters / 1000)} km (${formatMeasured(meters / 1609.344)} mi)`;
  }

  function measureMapDistanceInCrs(a, b, crsId) {
    const units = getCrsUnits(crsId);
    if (units === "deg") return null;
    if (typeof proj4 === "undefined") return null;
    try {
      const entry = findCrsEntry(crsId);
      const def = entry?.proj4 || crsId;
      const p1 = proj4("EPSG:4326", def, a);
      const p2 = proj4("EPSG:4326", def, b);
      if (!p1 || !p2 || !Number.isFinite(p1[0]) || !Number.isFinite(p1[1]) || !Number.isFinite(p2[0]) || !Number.isFinite(p2[1])) {
        return null;
      }
      return Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    } catch (_) {
      return null;
    }
  }

  function mapUnitToMeters(units) {
    if (units === "ft") return 0.3048;
    if (units === "us-ft") return 1200 / 3937;
    return 1;
  }

  function formatMapDistance(dist, units) {
    if (!Number.isFinite(dist) || dist <= 0) return "—";
    const uLbl = formatUnitLabel(units);
    const valStr = formatMeasured(dist);
    if (units === "m" && dist >= 1000) return `${valStr} m (${formatMeasured(dist / 1000)} km)`;
    return `${valStr} ${uLbl}`;
  }

  function updateMeasurePanel(hoverCoord = null) {
    const panel = document.getElementById("measure-panel");
    if (!panel) return;
    const crsEl = document.getElementById("measure-crs");
    const gLegEl = document.getElementById("measure-ground-leg");
    const gTotEl = document.getElementById("measure-ground-total");
    const mLegEl = document.getElementById("measure-map-leg");
    const mTotEl = document.getElementById("measure-map-total");
    const rLegEl = document.getElementById("measure-ratio-leg");
    const rTotEl = document.getElementById("measure-ratio-total");

    const crsId = state.displayCrs || "EPSG:4326";
    if (crsEl) crsEl.textContent = getCrsDisplayName(crsId);

    const units = getCrsUnits(crsId);
    const isDeg = units === "deg";
    document.getElementById("measure-note")?.classList.toggle("hidden", !isDeg);
    const finishBtn = document.getElementById("btn-measure-finish");
    if (finishBtn) finishBtn.disabled = measureFinished || measureCoords.length < 2;
    const pts = (!measureFinished && hoverCoord && measureCoords.length > 0)
      ? [...measureCoords, hoverCoord]
      : [...measureCoords];

    if (pts.length < 2) {
      if (gLegEl) gLegEl.textContent = "—";
      if (gTotEl) gTotEl.textContent = "—";
      if (mLegEl) mLegEl.textContent = "—";
      if (mTotEl) mTotEl.textContent = "—";
      if (rLegEl) rLegEl.textContent = "—";
      if (rTotEl) rTotEl.textContent = "—";
      return;
    }

    let groundTotal = 0;
    let groundLeg = 0;
    let mapTotal = 0;
    let mapLeg = 0;
    let mapValid = !isDeg;

    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const g = measureGreatCircleMeters(a, b);
      groundLeg = g;
      groundTotal += g;
      if (mapValid) {
        const md = measureMapDistanceInCrs(a, b, crsId);
        if (md === null) {
          mapValid = false;
        } else {
          mapLeg = md;
          mapTotal += md;
        }
      }
    }

    if (gLegEl) gLegEl.textContent = formatGroundDistance(groundLeg);
    if (gTotEl) gTotEl.textContent = formatGroundDistance(groundTotal);

    if (!mapValid) {
      if (mLegEl) mLegEl.textContent = "—";
      if (mTotEl) mTotEl.textContent = "—";
      if (rLegEl) rLegEl.textContent = "—";
      if (rTotEl) rTotEl.textContent = "—";
    } else {
      const toM = mapUnitToMeters(units);
      if (mLegEl) mLegEl.textContent = formatMapDistance(mapLeg, units);
      if (mTotEl) mTotEl.textContent = formatMapDistance(mapTotal, units);
      if (rLegEl) rLegEl.textContent = groundLeg > 0 ? ((mapLeg * toM) / groundLeg).toFixed(2) : "—";
      if (rTotEl) rTotEl.textContent = groundTotal > 0 ? ((mapTotal * toM) / groundTotal).toFixed(2) : "—";
    }
  }

  function updateMeasurePreview(hoverCoord = null) {
    if (!map || !map.getStyle()) return;
    const pts = (!measureFinished && hoverCoord && measureCoords.length > 0)
      ? [...measureCoords, hoverCoord]
      : [...measureCoords];
    const features = [];
    pts.forEach((c) => {
      features.push({ type: "Feature", geometry: { type: "Point", coordinates: c } });
    });
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      if (a[0] === b[0] && a[1] === b[1]) continue;
      let addedGc = false;
      if (typeof turf !== "undefined" && typeof turf.greatCircle === "function") {
        try {
          const gc = turf.greatCircle(turf.point(a), turf.point(b), { npoints: 64 });
          if (gc && gc.geometry) {
            features.push(gc);
            addedGc = true;
          }
        } catch (_) {}
      }
      if (!addedGc) {
        features.push({ type: "Feature", geometry: { type: "LineString", coordinates: [a, b] } });
      }
    }
    const fc = { type: "FeatureCollection", features };
    if (!map.getSource("measure-preview-src")) {
      map.addSource("measure-preview-src", { type: "geojson", data: fc });
      map.addLayer({
        id: "measure-preview-line",
        type: "line",
        source: "measure-preview-src",
        filter: ["any", ["==", ["geometry-type"], "LineString"], ["==", ["geometry-type"], "MultiLineString"]],
        paint: { "line-color": "#d97706", "line-width": 2.75, "line-dasharray": [2.5, 1.5] }
      });
      map.addLayer({
        id: "measure-preview-pt",
        type: "circle",
        source: "measure-preview-src",
        filter: ["==", ["geometry-type"], "Point"],
        paint: { "circle-radius": 5, "circle-color": "#fff", "circle-stroke-color": "#d97706", "circle-stroke-width": 2 }
      });
    } else {
      map.getSource("measure-preview-src").setData(fc);
    }
  }

  function finishMeasure() {
    if (measureCoords.length === 0) return;
    measureFinished = true;
    updateMeasurePreview();
    updateMeasurePanel();
  }

  function clearMeasure() {
    measureCoords = [];
    measureFinished = false;
    updateMeasurePreview();
    updateMeasurePanel();
  }

  function finishDrawing() {
    if (state.tool === "transect") {
      if (drawCoords.length >= 2) {
        if (typeof unlockedHooks.setLastTransectCoords === "function") unlockedHooks.setLastTransectCoords([...drawCoords]);
        drawCoords = [];
        updateDrawPreview();
        setTool("pan");
        if (document.getElementById("analysis-tool")?.value === "elev-profile" && typeof unlockedHooks.computeAndRenderElevationProfile === "function") {
          unlockedHooks.computeAndRenderElevationProfile();
        }
      }
      return;
    }
    const l = getActiveLayer();
    if (!isLayerEditable(l)) return;

    if (state.tool === "line" && l.geometryType === "line" && drawCoords.length >= 2) {
      pushUndo();
      const feat = {
        type: "Feature",
        properties: { _id: uid("feat"), name: `Line ${l.geojson.features.length + 1}` },
        geometry: { type: "LineString", coordinates: [...drawCoords] }
      };
      l.geojson.features.push(feat);
      drawCoords = [];
      updateDrawPreview();
      selectFeature(feat.properties._id);
      refreshAll();
    } else if (state.tool === "polygon" && l.geometryType === "polygon" && drawCoords.length >= 3) {
      pushUndo();
      const feat = {
        type: "Feature",
        properties: { _id: uid("feat"), name: `Polygon ${l.geojson.features.length + 1}` },
        geometry: { type: "Polygon", coordinates: [[...drawCoords, drawCoords[0]]] }
      };
      l.geojson.features.push(feat);
      drawCoords = [];
      updateDrawPreview();
      selectFeature(feat.properties._id);
      refreshAll();
    }
  }

  function finishActiveEdit() {
    if (state.tool !== "point" && state.tool !== "line" && state.tool !== "polygon") return;
    finishDrawing();
    if (drawCoords.length) {
      drawCoords = [];
      updateDrawPreview();
    }
    setTool("pan");
  }

  function clearVertexMarkers() {
    vertexMarkers.forEach((m) => m.remove());
    vertexMarkers = [];
  }

  function findSelectedFeatureAndLayer() {
    if (!state.selectedFeatureId) return { layer: null, feat: null };
    for (const l of state.layers) {
      const f = l.geojson.features.find((x) => x.properties._id === state.selectedFeatureId);
      if (f) return { layer: l, feat: f };
    }
    return { layer: null, feat: null };
  }

  function liveUpdateFeatureSource(layer) {
    const src = map && map.getSource(`src_${layer.id}`);
    if (src) src.setData(layer.geojson);
    syncHighlightOverlay();
  }

  function deleteVertexAt(layer, feat, idx) {
    const g = feat.geometry;
    if (g.type === "LineString") {
      if (g.coordinates.length <= 2) {
        setStatus("Cannot delete: a line needs at least 2 vertices");
        return false;
      }
      pushUndo();
      g.coordinates.splice(idx, 1);
    } else if (g.type === "Polygon") {
      const ring = g.coordinates[0].slice(0, -1);
      if (ring.length <= 3) {
        setStatus("Cannot delete: a polygon needs at least 3 sides");
        return false;
      }
      pushUndo();
      ring.splice(idx, 1);
      ring.push([...ring[0]]);
      g.coordinates[0] = ring;
    } else {
      return false;
    }
    state.selectedSubType = "feature";
    state.selectedSubIndex = -1;
    refreshAll();
    showInspector(feat);
    renderVertexMarkers();
    updateEditHelperBar();
    return true;
  }

  function deleteEdgeAt(layer, feat, edgeIdx) {
    const g = feat.geometry;
    if (g.type === "LineString") {
      if (g.coordinates.length < 4) {
        setStatus("Cannot delete edge: a line must keep at least 2 vertices");
        return false;
      }
      pushUndo();
      g.coordinates.splice(edgeIdx, 2);
    } else if (g.type === "Polygon") {
      const ring = g.coordinates[0].slice(0, -1);
      if (ring.length < 5) {
        setStatus("Cannot delete edge: a polygon must keep at least 3 sides");
        return false;
      }
      pushUndo();
      const idxA = edgeIdx;
      const idxB = (edgeIdx + 1) % ring.length;
      const toRemove = new Set([idxA, idxB]);
      const nextRing = ring.filter((_, i) => !toRemove.has(i));
      nextRing.push([...nextRing[0]]);
      g.coordinates[0] = nextRing;
    } else {
      return false;
    }
    state.selectedSubType = "feature";
    state.selectedSubIndex = -1;
    refreshAll();
    showInspector(feat);
    renderVertexMarkers();
    updateEditHelperBar();
    return true;
  }

  function renderVertexMarkers() {
    clearVertexMarkers();
    const { layer, feat } = findSelectedFeatureAndLayer();
    if (!feat || !layer || !isLayerEditable(layer)) return;

    const g = feat.geometry;
    let coords = [];
    if (g.type === "Point") coords = [g.coordinates];
    else if (g.type === "LineString") coords = g.coordinates;
    else if (g.type === "Polygon") coords = g.coordinates[0].slice(0, -1);
    else return;

    const edgeMarkerRefs = [];
    function refreshEdgeMidpoints() {
      const cur = g.type === "Polygon" ? g.coordinates[0].slice(0, -1) : g.coordinates;
      edgeMarkerRefs.forEach(({ marker, idxA, idxB }) => {
        const a = cur[idxA];
        const b = cur[idxB];
        if (a && b) marker.setLngLat([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
      });
    }

    const vertexMarkerRefs = [];

    if (g.type === "LineString" || g.type === "Polygon") {
      const edgeCount = g.type === "Polygon" ? coords.length : coords.length - 1;
      for (let i = 0; i < edgeCount; i++) {
        const idxA = i;
        const idxB = (i + 1) % coords.length;
        const a = coords[idxA];
        const b = coords[idxB];
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

        const el = document.createElement("div");
        const isSel = state.selectedSubType === "edge" && state.selectedSubIndex === i;
        el.className = "edge-handle" + (isSel ? " selected" : "");
        el.title = "Click to select edge · Drag to move edge";

        const marker = new maplibregl.Marker({ element: el, draggable: true }).setLngLat(mid).addTo(map);
        let dragState = null;

        el.addEventListener("click", (e) => {
          e.stopPropagation();
          resetDeleteConfirm();
          state.selectedSubType = "edge";
          state.selectedSubIndex = i;
          renderVertexMarkers();
          updateEditHelperBar();
        });

        el.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          e.stopPropagation();
          deleteEdgeAt(layer, feat, i);
        });

        marker.on("dragstart", () => {
          pushUndo();
          const cur = g.type === "Polygon" ? g.coordinates[0].slice(0, -1) : g.coordinates;
          dragState = {
            startMid: marker.getLngLat(),
            startA: [...cur[idxA]],
            startB: [...cur[idxB]]
          };
        });

        marker.on("drag", () => {
          if (!dragState) return;
          const now = marker.getLngLat();
          const dlng = now.lng - dragState.startMid.lng;
          const dlat = now.lat - dragState.startMid.lat;
          const nextA = [dragState.startA[0] + dlng, dragState.startA[1] + dlat];
          const nextB = [dragState.startB[0] + dlng, dragState.startB[1] + dlat];

          if (g.type === "LineString") {
            g.coordinates[idxA] = nextA;
            g.coordinates[idxB] = nextB;
          } else {
            const ring = g.coordinates[0];
            ring[idxA] = nextA;
            ring[idxB] = nextB;
            if (idxA === 0) ring[ring.length - 1] = [...nextA];
            if (idxB === 0) ring[ring.length - 1] = [...nextB];
          }
          if (vertexMarkerRefs[idxA]) vertexMarkerRefs[idxA].setLngLat(nextA);
          if (vertexMarkerRefs[idxB]) vertexMarkerRefs[idxB].setLngLat(nextB);
          refreshEdgeMidpoints();
          liveUpdateFeatureSource(layer);
        });

        marker.on("dragend", () => {
          dragState = null;
          showInspector(feat);
          renderAttributeTable();
        });

        edgeMarkerRefs.push({ marker, idxA, idxB });
        vertexMarkers.push(marker);
      }
    }

    coords.forEach((pt, idx) => {
      const el = document.createElement("div");
      const isSel = state.selectedSubType === "vertex" && state.selectedSubIndex === idx;
      el.className = "vertex-handle" + (isSel ? " selected" : "");
      el.title = "Click to select · Drag to move · Right-click to delete";

      const marker = new maplibregl.Marker({ element: el, draggable: true }).setLngLat(pt).addTo(map);
      vertexMarkerRefs[idx] = marker;

      el.addEventListener("click", (e) => {
        e.stopPropagation();
        resetDeleteConfirm();
        state.selectedSubType = "vertex";
        state.selectedSubIndex = idx;
        renderVertexMarkers();
        updateEditHelperBar();
      });

      marker.on("dragstart", () => pushUndo());

      marker.on("drag", () => {
        const ll = marker.getLngLat();
        const curPt = g.type === "Point" ? g.coordinates : (g.type === "LineString" ? g.coordinates[idx] : g.coordinates[0][idx]);
        const snap = findSnapTarget([ll.lng, ll.lat], feat.properties?._id, curPt);
        const pos = snap ? snap.coord : [ll.lng, ll.lat];
        if (snap) updateSnapIndicator(snap);
        else hideSnapIndicator();
        if (g.type === "Point") g.coordinates = pos;
        else if (g.type === "LineString") g.coordinates[idx] = pos;
        else if (g.type === "Polygon") {
          g.coordinates[0][idx] = pos;
          if (idx === 0) g.coordinates[0][g.coordinates[0].length - 1] = [...pos];
        }
        refreshEdgeMidpoints();
        liveUpdateFeatureSource(layer);
      });

      marker.on("dragend", () => {
        if (lastSnapTarget?.coord) {
          marker.setLngLat(lastSnapTarget.coord);
        }
        hideSnapIndicator();
        showInspector(feat);
        renderAttributeTable();
      });

      el.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        deleteVertexAt(layer, feat, idx);
      });

      vertexMarkers.push(marker);
    });
  }

  function reprojectCoord(coord, fromCrs, toCrs = "EPSG:4326") {
    if (!fromCrs || fromCrs === toCrs || typeof proj4 === "undefined") return coord;
    return proj4(fromCrs, toCrs, coord);
  }

  function reprojectGeoJSON(fc, fromCrs) {
    if (!fromCrs || fromCrs === "EPSG:4326" || typeof proj4 === "undefined") return fc;
    const walk = (coords) => (typeof coords[0] === "number" ? reprojectCoord(coords, fromCrs, "EPSG:4326") : coords.map(walk));
    const out = clone(fc);
    (out.features || []).forEach((f) => {
      if (f.geometry?.coordinates) f.geometry.coordinates = walk(f.geometry.coordinates);
    });
    return out;
  }

  function parseCsv(text) {
    const rows = [];
    let row = [];
    let cell = "";
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') inQuotes = false;
        else cell += ch;
      } else {
        if (ch === '"') inQuotes = true;
        else if (ch === ",") { row.push(cell.trim()); cell = ""; }
        else if (ch === "\n" || ch === "\r") {
          if (ch === "\r" && text[i + 1] === "\n") i++;
          row.push(cell.trim());
          if (row.some((c) => c !== "")) rows.push(row);
          row = [];
          cell = "";
        } else cell += ch;
      }
    }
    if (cell.length || row.length) {
      row.push(cell.trim());
      if (row.some((c) => c !== "")) rows.push(row);
    }
    const headers = rows.shift() || [];
    return { headers, records: rows.map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ""]))) };
  }

  function loadSampleData() {
    pushUndo();
    const parks = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { name: "Yellowstone", state: "WY/MT/ID", biome: "Geothermal Forest", visitors_m: 4.5 },
          geometry: { type: "Polygon", coordinates: [[[-111.1, 44.1], [-109.8, 44.1], [-109.8, 45.0], [-111.1, 45.0], [-111.1, 44.1]]] }
        },
        {
          type: "Feature",
          properties: { name: "Grand Canyon", state: "AZ", biome: "Canyon Desert", visitors_m: 4.7 },
          geometry: { type: "Polygon", coordinates: [[[-113.2, 35.9], [-111.7, 35.9], [-111.7, 36.4], [-113.2, 36.4], [-113.2, 35.9]]] }
        },
        {
          type: "Feature",
          properties: { name: "Great Smoky Mountains", state: "NC/TN", biome: "Temperate Forest", visitors_m: 13.3 },
          geometry: { type: "Polygon", coordinates: [[[-84.0, 35.4], [-83.0, 35.4], [-83.0, 35.8], [-84.0, 35.8], [-84.0, 35.4]]] }
        }
      ]
    };
    const trails = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { name: "Rim-to-Rim Trail", difficulty: "Hard", length_km: 38 },
          geometry: { type: "LineString", coordinates: [[-112.15, 36.2], [-112.1, 36.1], [-112.05, 36.05]] }
        },
        {
          type: "Feature",
          properties: { name: "Appalachian Segment", difficulty: "Moderate", length_km: 52 },
          geometry: { type: "LineString", coordinates: [[-83.8, 35.55], [-83.5, 35.62], [-83.2, 35.7]] }
        }
      ]
    };
    const hasDem = isUnlocked() && typeof unlockedHooks.createSampleDemRaster === "function";
    if (hasDem) {
      unlockedHooks.createSampleDemRaster(true);
    }
    const lyr1 = createLayer("US National Parks (Sample)", "polygon", parks, "#059669");
    lyr1.style.mode = "graduated";
    lyr1.style.field = "visitors_m";
    lyr1.style.ramp = "greens";
    lyr1.style.labelField = "name";
    createLayer("Park Trails (Sample)", "line", trails, "#ea580c");
    refreshAll();
    zoomToLayer(lyr1);
    setStatus(hasDem ? "Loaded sample classroom dataset (with Smoky Mtns DEM)" : "Loaded sample classroom dataset");
  }

  function injectTopbarControls() {
    if (!document.getElementById("sl-free-topbar-styles")) {
      const styleEl = document.createElement("style");
      styleEl.id = "sl-free-topbar-styles";
      styleEl.textContent = `
        .topbar .sl-undo-group { border-right: none; padding-right: 0; }
        .view-switch-group { display: inline-flex; align-items: center; background: rgba(15,23,42,0.35); border: 1px solid rgba(148,163,184,0.35); border-radius: 7px; padding: 2px; gap: 2px; margin-right: 4px; }
        .view-switch-group .tb-btn { border: none; padding: 4px 10px; border-radius: 5px; }
      `;
      document.head.appendChild(styleEl);
    }

    const topbarEl = document.querySelector(".topbar");
    if (topbarEl && !document.getElementById("view-mode-switch")) {
      const switcher = document.createElement("div");
      switcher.id = "view-mode-switch";
      switcher.className = "view-switch-group";
      switcher.innerHTML = `
        <button type="button" id="btn-view-map" class="tb-btn requires-project active" title="Switch to Map View">Map</button>
        <button type="button" id="btn-view-layout" class="tb-btn requires-project unlocked-lockable" title="Switch to Print &amp; Map Layout View"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="15" y1="9" x2="15" y2="21"/></svg> Layout <span class="unlocked-lock-badge">🔒</span></button>
      `;
      const fileGroupEl = topbarEl.querySelector(".file-menu-group");
      const brandEl = topbarEl.querySelector(".brand");
      if (fileGroupEl) fileGroupEl.after(switcher);
      else if (brandEl) brandEl.after(switcher);
      else topbarEl.prepend(switcher);

      document.getElementById("btn-import-data")?.closest(".tool-group")?.classList.add("sl-map-only");
      document.getElementById("tool-pan")?.closest(".tool-group")?.classList.add("sl-map-only");

      const undoGroup = document.getElementById("btn-undo")?.closest(".tool-group");
      const toggleInfoBtn = document.getElementById("btn-toggle-info-bar");
      const infoBtn = document.getElementById("btn-app-info");
      const anchorBtn = toggleInfoBtn || infoBtn;
      if (undoGroup) {
        undoGroup.classList.add("sl-undo-group");
        if (anchorBtn) topbarEl.insertBefore(undoGroup, anchorBtn);
        else topbarEl.appendChild(undoGroup);
      }
    }
  }

  function injectUnlockedBasemapPlaceholders() {
    const basemapListEl = document.getElementById("basemap-list");
    if (basemapListEl) {
      const extraBasemaps = [
        { key: "ofm-liberty", title: "OpenFreeMap Liberty", sub: "Vector street & terrain (open)" },
        { key: "ofm-positron", title: "OpenFreeMap Positron", sub: "Minimalist light print (open)" },
        { key: "esri-imagery", title: "Esri World Imagery", sub: "Global satellite (API key)" },
        { key: "esri-topo", title: "Esri World Topo", sub: "Global topographic (API key)" },
        { key: "esri-street", title: "Esri World Street", sub: "Global street map (API key)" },
        { key: "esri-outdoor", title: "Esri Outdoor", sub: "Terrain & trails (API key)" },
        { key: "carto-positron", title: "CARTO Positron", sub: "Light minimalist (API key)" },
        { key: "carto-dark", title: "CARTO Dark Matter", sub: "Dark theme (API key)" },
        { key: "carto-voyager", title: "CARTO Voyager", sub: "Street & terrain labels (API key)" }
      ];
      const blankCard = basemapListEl.querySelector('[data-basemap="blank"]');
      extraBasemaps.forEach((bm) => {
        if (basemapListEl.querySelector(`[data-basemap="${bm.key}"]`) || !BASEMAPS[bm.key]) return;
        const def = BASEMAPS[bm.key];
        let thumbHtml = "";
        if (def.tiles && def.tiles.length) {
          const baseThumb = def.tiles[0].replace("{z}", "4").replace("{x}", "4").replace("{y}", "6");
          const key = def.requiresKey === "carto" ? getCartoApiKey() : "";
          const thumbUrl = key ? `${baseThumb}?key=${encodeURIComponent(key)}` : baseThumb;
          thumbHtml = `<img class="basemap-thumb" src="${thumbUrl}" alt="${bm.title}" />`;
        } else {
          thumbHtml = `<div class="basemap-thumb" style="background:${def.swatch || "#e2e8f0"};border:1px solid #cbd5e1;"></div>`;
        }
        const card = document.createElement("div");
        card.className = "basemap-card unlocked-lockable";
        const unlocked = isUnlocked();
        if (def.requiresKey === "esri" && (!unlocked || !getEsriApiKey())) card.classList.add("hidden");
        if (def.requiresKey === "carto" && (!unlocked || !getCartoApiKey())) card.classList.add("hidden");
        card.dataset.basemap = bm.key;
        card.innerHTML = `${thumbHtml}<div><div class="basemap-label">${escHtml(bm.title)} <span class="unlocked-lock-badge">🔒</span></div><div class="basemap-sub">${escHtml(bm.sub)}</div></div>`;
        if (blankCard) basemapListEl.insertBefore(card, blankCard);
        else basemapListEl.appendChild(card);
      });
    }

    const basemapTabEl = document.getElementById("tab-basemap");
    if (basemapTabEl && !document.getElementById("carto-key-panel")) {
      const hasSavedKey = !!getCartoApiKey();
      const panel = document.createElement("div");
      panel.id = "carto-key-panel";
      panel.className = "unlocked-lockable";
      panel.style.cssText = "margin-top:12px;padding:10px;border:1px solid #e2e8f0;border-radius:8px;background:#f8fafc;";
      panel.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px;">
          <label for="carto-api-key-input" style="font-size:12px;font-weight:600;color:#0f172a;margin:0;">CARTO Basemaps API Key <span class="unlocked-lock-badge">🔒</span></label>
          <a href="https://carto.com/basemaps/apikey/" target="_blank" rel="noopener noreferrer" style="font-size:11px;color:#2563eb;text-decoration:none;font-weight:500;">Get free key ↗</a>
        </div>
        <div id="carto-key-saved-wrap" class="${hasSavedKey ? "" : "hidden"}" style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <span style="font-size:12px;color:#15803d;font-weight:500;">● API key saved</span>
          <button type="button" id="btn-modify-carto-key" class="btn-sm">Modify Key</button>
        </div>
        <div id="carto-key-edit-wrap" class="${hasSavedKey ? "hidden" : ""}">
          <input id="carto-api-key-input" type="password" class="form-control" autocomplete="off" placeholder="Paste CARTO API key..." value="${escHtml(getCartoApiKey())}" style="margin-bottom:6px;font-size:12px;" />
          <div style="display:flex;gap:6px;">
            <button type="button" id="btn-save-carto-key" class="btn-sm primary" style="flex:1;">Save</button>
            <button type="button" id="btn-clear-carto-key" class="btn-sm">Clear</button>
          </div>
        </div>
      `;
      basemapTabEl.appendChild(panel);
    }
    if (basemapTabEl && !document.getElementById("esri-key-panel")) {
      const hasEsriKey = !!getEsriApiKey();
      const esriPanel = document.createElement("div");
      esriPanel.id = "esri-key-panel";
      esriPanel.className = "unlocked-lockable";
      esriPanel.style.cssText = "margin-top:10px;padding:10px;border:1px solid #e2e8f0;border-radius:8px;background:#f8fafc;";
      esriPanel.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px;">
          <label for="esri-api-key-input" style="font-size:12px;font-weight:600;color:#0f172a;margin:0;">ArcGIS Location Platform Key <span class="unlocked-lock-badge">🔒</span></label>
          <a href="https://location.arcgis.com/" target="_blank" rel="noopener noreferrer" style="font-size:11px;color:#2563eb;text-decoration:none;font-weight:500;">Get free key ↗</a>
        </div>
        <div id="esri-key-saved-wrap" class="${hasEsriKey ? "" : "hidden"}" style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <span style="font-size:12px;color:#15803d;font-weight:500;">● API key saved</span>
          <button type="button" id="btn-modify-esri-key" class="btn-sm">Modify Key</button>
        </div>
        <div id="esri-key-edit-wrap" class="${hasEsriKey ? "hidden" : ""}">
          <input id="esri-api-key-input" type="password" class="form-control" autocomplete="off" placeholder="Paste ArcGIS API key..." value="${escHtml(getEsriApiKey())}" style="margin-bottom:6px;font-size:12px;" />
          <div style="display:flex;gap:6px;">
            <button type="button" id="btn-save-esri-key" class="btn-sm primary" style="flex:1;">Save</button>
            <button type="button" id="btn-clear-esri-key" class="btn-sm">Clear</button>
          </div>
        </div>
      `;
      basemapTabEl.appendChild(esriPanel);
    }
  }

  function syncEsriBasemapVisibility() {
    const unlocked = isUnlocked();
    const hasEsriKey = unlocked && !!getEsriApiKey();
    const hasCartoKey = unlocked && !!getCartoApiKey();
    document.querySelectorAll('#basemap-list .basemap-card[data-basemap^="esri-"]').forEach((c) => {
      c.classList.toggle("hidden", !hasEsriKey);
    });
    document.querySelectorAll('#basemap-list .basemap-card[data-basemap^="carto-"]').forEach((c) => {
      c.classList.toggle("hidden", !hasCartoKey);
    });
    if ((state.basemap?.startsWith("esri-") && !hasEsriKey) || (state.basemap?.startsWith("carto-") && !hasCartoKey)) {
      setBasemap("osm");
    }
    const npBm = document.getElementById("np-basemap");
    const psBm = document.getElementById("ps-basemap");
    if (npBm) populateBasemapSelect(npBm, npBm.value || "osm");
    if (psBm) populateBasemapSelect(psBm, psBm.value || state.basemap);
  }

  function onLockStateChange(unlocked) {
    const expBtn = document.getElementById("btn-export-data");
    if (expBtn) expBtn.disabled = !unlocked || !getActiveLayer();

    syncEsriBasemapVisibility();

    if (!unlocked) {
      if (!PREVIEW_BASEMAPS.has(state.basemap)) {
        setBasemap("osm");
      }
      const analysisTab = document.querySelector('.sidebar-tab[data-tab="analysis"]');
      if (analysisTab && analysisTab.classList.contains("active")) {
        document.querySelector('.sidebar-tab[data-tab="layers"]')?.click();
      }
      document.querySelector(".workspace")?.classList.remove("layout-mode");
      document.querySelector(".app-root")?.classList.remove("layout-mode");
      document.getElementById("btn-view-map")?.classList.add("active");
      document.getElementById("btn-view-layout")?.classList.remove("active");
    }
    renderProjectInfoBar();
    updateUndoButtons();
  }

  function init(existingMap) {
    map = existingMap;

    document.addEventListener("pointerdown", (e) => {
      if (state.tool !== "point" && state.tool !== "line" && state.tool !== "polygon") return;
      if (e.target && e.target.closest && e.target.closest("#map .maplibregl-canvas, .maplibregl-control-container, #draw-helper, #inspector-card, [data-tool], #tool-create, #btn-undo, #btn-redo, #btn-snap")) return;
      finishActiveEdit();
    }, true);

    injectTopbarControls();
    injectUnlockedBasemapPlaceholders();
    syncEsriBasemapVisibility();
    setInterval(checkSaveReminder, 60000);

    // A newer picture or base map cancels the one still loading. That isn't a fault, so don't report it.
    map.on("error", (e) => { if (e?.error?.name !== "AbortError") console.error(e?.error || e); });
    map.on("move", updateStatusScale);
    map.on("zoom", updateStatusScale);
    map.on("resize", updateStatusScale);
    updateStatusScale();

    let _lastMouseLngLat = null;
    const renderStatusCoords = (lng, lat) => {
      const out = reprojectCoord([lng, lat], "EPSG:4326", state.displayCrs);
      const units = getCrsUnits(state.displayCrs);
      const isDeg = units === "deg";
      const isWholeUnit = units === "m" || units === "ft" || units === "us-ft";
      const fmt = (n) => (isDeg ? n.toFixed(5) : (isWholeUnit ? String(Math.round(n)) : n.toFixed(2)));
      const uLbl = formatUnitLabel(units);
      const scEl = document.getElementById("status-coords");
      if (!scEl) return;
      if (isDeg) {
        if (state.coordFormat === "dms") {
          scEl.innerHTML = `<span class="coord-val coord-dms-lat">${escHtml(formatDMS(out[1], true))}</span>, <span class="coord-val coord-dms-lon">${escHtml(formatDMS(out[0], false))}</span>`;
        } else {
          scEl.innerHTML = `Lon: <span class="coord-val coord-deg-lon">${escHtml(fmt(out[0]))}</span>, Lat: <span class="coord-val coord-deg-lat">${escHtml(fmt(out[1]))}</span>`;
        }
      } else {
        const uEsc = escHtml(uLbl);
        scEl.innerHTML = `X: <span class="coord-val coord-proj">${escHtml(fmt(out[0]))}</span> ${uEsc}, Y: <span class="coord-val coord-proj">${escHtml(fmt(out[1]))}</span> ${uEsc}`;
      }
    };
    window.__renderLastStatusCoords = () => {
      if (_lastMouseLngLat) renderStatusCoords(_lastMouseLngLat[0], _lastMouseLngLat[1]);
    };

    map.on("mousemove", (e) => {
      const { lng, lat } = e.lngLat;
      _lastMouseLngLat = [lng, lat];
      renderStatusCoords(lng, lat);
      const canSnapTool = state.tool === "point" || state.tool === "line" || state.tool === "polygon" || state.tool === "measure" || state.tool === "transect";
      const snap = canSnapTool ? findSnapTarget([lng, lat]) : null;
      if (snap) updateSnapIndicator(snap);
      else if (canSnapTool) hideSnapIndicator();
      if ((state.tool === "line" || state.tool === "polygon" || state.tool === "transect") && drawCoords.length) {
        updateDrawPreview(snap ? snap.coord : [lng, lat]);
      }
      if (state.tool === "measure" && !measureFinished && measureCoords.length) {
        const hover = snap ? snap.coord : [lng, lat];
        updateMeasurePreview(hover);
        updateMeasurePanel(hover);
      }
    });

    map.on("click", (e) => {
      // A tool button that still has the focus would take Enter and Escape away from the map.
      if (document.activeElement?.tagName === "BUTTON") document.activeElement.blur();
      const rawCoord = [e.lngLat.lng, e.lngLat.lat];
      const canSnapTool = state.tool === "point" || state.tool === "line" || state.tool === "polygon" || state.tool === "measure" || state.tool === "transect";
      const snap = canSnapTool ? findSnapTarget(rawCoord) : null;
      const coord = snap ? snap.coord : rawCoord;
      if (state.tool === "measure") {
        const now = Date.now();
        const curPx = map.project(rawCoord);
        if (
          !measureFinished &&
          measureCoords.length > 0 &&
          _lastMeasureClickPx &&
          (now - _lastMeasureClickTime) < 350 &&
          Math.hypot(curPx.x - _lastMeasureClickPx.x, curPx.y - _lastMeasureClickPx.y) <= 4
        ) {
          return;
        }
        _lastMeasureClickTime = now;
        _lastMeasureClickPx = curPx;
        if (measureFinished) {
          measureCoords = [];
          measureFinished = false;
        }
        measureCoords.push(coord);
        updateMeasurePreview();
        updateMeasurePanel();
        return;
      }
      if (state.tool === "point") {
        const l = getActiveLayer();
        if (!isLayerEditable(l) || l.geometryType !== "point") return;
        pushUndo();
        const feat = {
          type: "Feature",
          properties: { _id: uid("feat"), name: `Point ${l.geojson.features.length + 1}` },
          geometry: { type: "Point", coordinates: coord }
        };
        l.geojson.features.push(feat);
        selectFeature(feat.properties._id);
        refreshAll();
        return;
      }
      if (state.tool === "line" || state.tool === "polygon" || state.tool === "transect") {
        const now = Date.now();
        const curPx = map.project(rawCoord);
        if (
          drawCoords.length > 0 &&
          _lastDrawClickPx &&
          (now - _lastDrawClickTime) < 350 &&
          Math.hypot(curPx.x - _lastDrawClickPx.x, curPx.y - _lastDrawClickPx.y) <= 4
        ) {
          // Change 8: Ignore rapid second click from double-click finish
          return;
        }
        _lastDrawClickTime = now;
        _lastDrawClickPx = curPx;
        drawCoords.push(coord);
        updateDrawPreview();
        updateUndoButtons();
        return;
      }
      const showRasterInspector = (rLyr, requireValue = false) => {
        const r = rLyr?.raster;
        if (!r || !rLyr.visible) return false;
        const [w, s, eMax, n] = r.bbox || [0, 0, 0, 0];
        const lon = coord[0];
        const lat = coord[1];
        const card = document.getElementById("inspector-card");
        const body = document.getElementById("inspector-body");
        if (lon < w || lon > eMax || lat < s || lat > n || r.width <= 0 || r.height <= 0) {
          if (!requireValue && card) card.classList.add("hidden");
          return false;
        }
        const col = Math.min(r.width - 1, Math.max(0, Math.floor(((lon - w) / (eMax - w)) * r.width)));
        const row = Math.min(r.height - 1, Math.max(0, Math.floor(((n - lat) / (n - s)) * r.height)));
        const idxCell = row * r.width + col;
        const bands = getRasterBands(r);
        const isRgb = rasterIsRgb(r);
        const isCellEmpty = (v) => v === undefined || Number.isNaN(v) || (r.nodata !== null && r.nodata !== undefined && v === r.nodata);
        const anyValid = bands.some((b) => !isCellEmpty(b.values?.[idxCell]));
        if (requireValue && !anyValid) return false;
        let valueRowsHtml = "";
        if (bands.length === 1) {
          const rawVal = bands[0].values[idxCell];
          const isEmpty = isCellEmpty(rawVal);
          const isFlatAspect = r.terrainType === "aspect" && !isEmpty && Math.abs(rawVal - (-1)) < 1e-6;
          const unitStr = (!isFlatAspect && r.units) ? ` ${r.units}` : "";
          const valText = isEmpty ? "NoData (empty)" : (isFlatAspect ? "Flat" : (Math.abs(rawVal - Math.round(rawVal)) < 1e-6 ? String(Math.round(rawVal)) : rawVal.toFixed(4)));
          const labelKey = isEmpty ? null : String(Math.abs(rawVal - Math.round(rawVal)) < 1e-6 ? Math.round(rawVal) : Number(rawVal.toFixed(4)));
          const customLbl = labelKey && rLyr.style?.uniqueLabels?.[labelKey] ? ` (${rLyr.style.uniqueLabels[labelKey]})` : "";
          valueRowsHtml = `<tr><th>Value</th><td><strong>${escHtml(valText)}${!isEmpty ? escHtml(unitStr) : ""}</strong>${escHtml(customLbl)}</td></tr>`;
        } else {
          valueRowsHtml = bands.map((b) => {
            const rawVal = b.values[idxCell];
            const isEmpty = isCellEmpty(rawVal);
            const valText = isEmpty ? "NoData" : (Math.abs(rawVal - Math.round(rawVal)) < 1e-6 ? String(Math.round(rawVal)) : rawVal.toFixed(4));
            const roles = [];
            if (isRgb) {
              if (r.show.r.band === b.id) roles.push("red");
              if (r.show.g.band === b.id) roles.push("green");
              if (r.show.b.band === b.id) roles.push("blue");
            }
            const roleStr = roles.length ? ` (shown as ${roles.join(", ")})` : "";
            return `<tr><th>${escHtml(b.name)}${escHtml(roleStr)}</th><td><strong>${escHtml(valText)}</strong></td></tr>`;
          }).join("");
        }
        let crsCoordRow = "";
        if (state.displayCrs && state.displayCrs !== "EPSG:4326" && typeof proj4 !== "undefined") {
          try {
            const entry = findCrsEntry(state.displayCrs);
            const pt = proj4("EPSG:4326", entry?.proj4 || state.displayCrs, [lon, lat]);
            crsCoordRow = `<tr><th>${escHtml(state.displayCrs)}</th><td>${pt[0].toFixed(2)}, ${pt[1].toFixed(2)}</td></tr>`;
          } catch (_) {}
        }
        if (card && body) {
          card.classList.remove("hidden");
          document.getElementById("multi-select-nav")?.classList.add("hidden");
          body.innerHTML = `
            <div data-raster-cell style="font-weight:600;margin-bottom:6px;">${escHtml(rLyr.name)} <span style="opacity:0.65;font-weight:400;">(Raster cell)</span></div>
            <table class="raster-stats-table" style="width:100%;font-size:12px;">
              ${valueRowsHtml}
              <tr><th>Row, Col</th><td>${row}, ${col}</td></tr>
              <tr><th>Lon, Lat</th><td>${lon.toFixed(6)}, ${lat.toFixed(6)}</td></tr>
              ${crsCoordRow}
            </table>`;
        }
        return true;
      };

      const inspectTopVisibleRaster = () => {
        for (let i = 0; i < state.layers.length; i++) {
          const cand = state.layers[i];
          if (cand && cand.visible && cand.geometryType === "raster" && cand.raster) {
            const st = cand.style || {};
            const z = map.getZoom();
            if (st.allScales === false && (z < Number(st.minZoom ?? 0) || z > Number(st.maxZoom ?? 24))) continue; // Not drawn at this scale
            if (showRasterInspector(cand, true)) return true;
          }
        }
        // Nothing to read here, so don't leave the last cell's value on the screen.
        if (document.querySelector("#inspector-body [data-raster-cell]")) document.getElementById("inspector-card")?.classList.add("hidden");
        return false;
      };

      const active = getActiveLayer();
      if (state.tool === "pan") {
        const panLayerIds = (active && active.visible && active.geometryType !== "raster")
          ? [`lyr_${active.id}_pt`, `lyr_${active.id}_sym`, `lyr_${active.id}_line`, `lyr_${active.id}_fill`].filter((id) => map.getLayer(id))
          : [];
        const panHits = panLayerIds.length ? map.queryRenderedFeatures(e.point, { layers: panLayerIds }) : [];
        if (!panHits.length) {
          inspectTopVisibleRaster();
        }
        return;
      }

      if (active && active.visible && active.geometryType === "raster" && active.raster && state.tool === "select") {
        showRasterInspector(active, false);
        return;
      }
      const layerIds = (active && active.visible && active.geometryType !== "raster")
        ? [`lyr_${active.id}_pt`, `lyr_${active.id}_sym`, `lyr_${active.id}_line`, `lyr_${active.id}_fill`].filter((id) => map.getLayer(id))
        : [];
      const hits = layerIds.length ? map.queryRenderedFeatures(e.point, { layers: layerIds }) : [];
      if (hits.length && hits[0].properties?._id) {
        const uniqueClick = Array.from(new Set(hits.map((h) => h.properties?._id).filter(Boolean)));
        multiSelectIds = uniqueClick;
        multiSelectIdx = 0;
        selectFeature(uniqueClick[0]);
        updateMultiNav();
      } else {
        clearActiveLayerSelection();
        inspectTopVisibleRaster();
      }
    });

    map.on("dblclick", (e) => {
      if (state.tool === "measure") {
        e.preventDefault();
        finishMeasure();
        return;
      }
      if (state.tool === "line" || state.tool === "polygon" || state.tool === "transect") {
        e.preventDefault();
        finishDrawing();
      }
    });

    document.querySelectorAll("[data-tool]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.dataset.tool === "select" && state.tool === "select" && hasAnySelection()) {
          clearAllSelections();
          return;
        }
        if (btn.dataset.tool === "measure" && state.tool === "measure") {
          setTool("pan");
          return;
        }
        if (state.tool !== "transect") finishDrawing(); // Keeps a shape that wasn't finished.
        setTool(btn.dataset.tool);
      });
    });
    document.getElementById("tool-create").addEventListener("click", () => {
      const l = getActiveLayer();
      if (!isLayerEditable(l)) return;
      if (state.tool !== "transect") finishDrawing();
      setTool(l.geometryType);
    });
    document.getElementById("btn-finish-draw").addEventListener("click", finishDrawing);
    document.getElementById("btn-measure-finish")?.addEventListener("click", finishMeasure);
    document.getElementById("btn-measure-close")?.addEventListener("click", () => setTool("pan"));
    document.getElementById("btn-snap")?.addEventListener("click", () => {
      snapEnabled = !snapEnabled;
      const b = document.getElementById("btn-snap");
      if (b) {
        b.classList.toggle("active", snapEnabled);
        b.setAttribute("aria-pressed", String(snapEnabled));
      }
      if (!snapEnabled) hideSnapIndicator();
      setStatus(snapEnabled ? "Snapping on" : "Snapping off");
    });
    document.getElementById("btn-cancel-draw").addEventListener("click", () => setTool("pan"));
    document.getElementById("btn-add-vertex").addEventListener("click", () => {
      const { layer, feat } = findSelectedFeatureAndLayer();
      if (!layer || !feat || !isLayerEditable(layer)) return;
      if (state.selectedSubType !== "edge" || state.selectedSubIndex < 0) return;
      const g = feat.geometry;
      const edgeIdx = state.selectedSubIndex;
      if (g.type === "LineString") {
        const a = g.coordinates[edgeIdx];
        const b = g.coordinates[edgeIdx + 1];
        if (!a || !b) return;
        pushUndo();
        g.coordinates.splice(edgeIdx + 1, 0, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
      } else if (g.type === "Polygon") {
        const ring = g.coordinates[0].slice(0, -1);
        const a = ring[edgeIdx];
        const b = ring[(edgeIdx + 1) % ring.length];
        if (!a || !b) return;
        pushUndo();
        ring.splice(edgeIdx + 1, 0, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
        ring.push([...ring[0]]);
        g.coordinates[0] = ring;
      } else return;
      state.selectedSubType = "vertex";
      state.selectedSubIndex = edgeIdx + 1;
      refreshAll();
      showInspector(feat);
      renderVertexMarkers();
      updateEditHelperBar();
    });

    document.getElementById("btn-edit-move").addEventListener("click", () => {
      moveFeatureMode = !moveFeatureMode;
      if (moveFeatureMode) {
        map.getCanvas().style.cursor = "grab";
        renderVertexMarkers();
      } else {
        map.getCanvas().style.cursor = "pointer";
        renderVertexMarkers();
      }
      updateEditHelperBar();
    });

    let wholeDrag = null;
    map.on("mousedown", (e) => {
      if (state.tool !== "edit" || !moveFeatureMode) return;
      const { layer, feat } = findSelectedFeatureAndLayer();
      if (!layer || !feat || !isLayerEditable(layer)) return;
      if (feat.geometry.type !== "LineString" && feat.geometry.type !== "Polygon") return;
      e.preventDefault();
      map.dragPan.disable();
      map.getCanvas().style.cursor = "grabbing";
      pushUndo();
      wholeDrag = {
        layer,
        feat,
        startLngLat: e.lngLat,
        origCoords: clone(feat.geometry.coordinates),
        origMarkers: vertexMarkers.map((m) => ({ m, ll: m.getLngLat() }))
      };
    });
    map.on("mousemove", (e) => {
      if (!wholeDrag) return;
      const dlng = e.lngLat.lng - wholeDrag.startLngLat.lng;
      const dlat = e.lngLat.lat - wholeDrag.startLngLat.lat;
      const shift = (c) => (typeof c[0] === "number" ? [c[0] + dlng, c[1] + dlat] : c.map(shift));
      wholeDrag.feat.geometry.coordinates = shift(wholeDrag.origCoords);
      wholeDrag.origMarkers.forEach(({ m, ll }) => {
        m.setLngLat([ll.lng + dlng, ll.lat + dlat]);
      });
      liveUpdateFeatureSource(wholeDrag.layer);
    });
    map.on("mouseup", () => {
      if (!wholeDrag) return;
      map.dragPan.enable();
      map.getCanvas().style.cursor = moveFeatureMode ? "grab" : "pointer";
      showInspector(wholeDrag.feat);
      renderAttributeTable();
      wholeDrag = null;
    });

    const selectBoxEl = document.getElementById("select-box");
    let boxDrag = null;

    document.getElementById("btn-multi-prev").addEventListener("click", () => {
      if (multiSelectIds.length < 2) return;
      multiSelectIdx = (multiSelectIdx - 1 + multiSelectIds.length) % multiSelectIds.length;
      selectFeature(multiSelectIds[multiSelectIdx]);
      updateMultiNav();
    });
    document.getElementById("btn-multi-next").addEventListener("click", () => {
      if (multiSelectIds.length < 2) return;
      multiSelectIdx = (multiSelectIdx + 1) % multiSelectIds.length;
      selectFeature(multiSelectIds[multiSelectIdx]);
      updateMultiNav();
    });
    document.getElementById("btn-multi-select-all")?.addEventListener("click", () => {
      const active = getActiveLayer();
      if (!active || !multiSelectIds.length) return;
      setLayerSelection(active, multiSelectIds, multiSelectIds[multiSelectIdx] || multiSelectIds[0]);
      syncHighlightOverlay();
      renderAttributeTable();
      syncSelectButtonLabel();
      setStatus(`Selected all ${multiSelectIds.length} features in "${active.name}"`);
    });

    const mapCanvas = map.getCanvas();
    mapCanvas.addEventListener("mousedown", (e) => {
      if (state.tool !== "select" || e.button !== 0) return;
      const rect = mapCanvas.getBoundingClientRect();
      boxDrag = { startX: e.clientX - rect.left, startY: e.clientY - rect.top };
      selectBoxEl.style.left = boxDrag.startX + "px";
      selectBoxEl.style.top = boxDrag.startY + "px";
      selectBoxEl.style.width = "0px";
      selectBoxEl.style.height = "0px";
    });
    window.addEventListener("mousemove", (e) => {
      if (!boxDrag) return;
      const rect = mapCanvas.getBoundingClientRect();
      const curX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
      const curY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
      const left = Math.min(boxDrag.startX, curX);
      const top = Math.min(boxDrag.startY, curY);
      const width = Math.abs(curX - boxDrag.startX);
      const height = Math.abs(curY - boxDrag.startY);
      if (width > 4 || height > 4) selectBoxEl.classList.remove("hidden");
      selectBoxEl.style.left = left + "px";
      selectBoxEl.style.top = top + "px";
      selectBoxEl.style.width = width + "px";
      selectBoxEl.style.height = height + "px";
    });
    window.addEventListener("mouseup", (e) => {
      if (!boxDrag) return;
      const rect = mapCanvas.getBoundingClientRect();
      const curX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
      const curY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
      const minX = Math.min(boxDrag.startX, curX);
      const minY = Math.min(boxDrag.startY, curY);
      const maxX = Math.max(boxDrag.startX, curX);
      const maxY = Math.max(boxDrag.startY, curY);
      selectBoxEl.classList.add("hidden");
      boxDrag = null;
      if (maxX - minX < 5 && maxY - minY < 5) return;

      const active = getActiveLayer();
      const layerIds = (active && active.visible && active.geometryType !== "raster")
        ? [`lyr_${active.id}_pt`, `lyr_${active.id}_sym`, `lyr_${active.id}_line`, `lyr_${active.id}_fill`].filter((id) => map.getLayer(id))
        : [];
      const hits = layerIds.length ? map.queryRenderedFeatures([[minX, minY], [maxX, maxY]], { layers: layerIds }) : [];
      const uniqueIds = Array.from(new Set(hits.map((h) => h.properties?._id).filter(Boolean)));
      multiSelectIds = uniqueIds;
      multiSelectIdx = 0;
      if (uniqueIds.length) {
        selectFeature(uniqueIds[0]);
      } else {
        clearActiveLayerSelection();
      }
      updateMultiNav();
    });

    function deleteCurrentSelectionNow({ announce = false } = {}) {
      const { layer, feat } = findSelectedFeatureAndLayer();
      if (!layer || !feat || !isLayerEditable(layer)) return false;
      if (state.selectedSubType === "vertex" && state.selectedSubIndex >= 0) {
        return deleteVertexAt(layer, feat, state.selectedSubIndex);
      }
      if (state.selectedSubType === "edge" && state.selectedSubIndex >= 0) {
        return deleteEdgeAt(layer, feat, state.selectedSubIndex);
      }
      resetDeleteConfirm();
      pushUndo();
      layer.geojson.features = layer.geojson.features.filter((f) => f.properties._id !== state.selectedFeatureId);
      state.selectedFeatureId = null;
      state.selectedSubType = "feature";
      state.selectedSubIndex = -1;
      clearVertexMarkers();
      showInspector(null);
      refreshAll();
      if (announce) setStatus("Deleted 1 feature. Undo brings it back.");
      return true;
    }
    document.getElementById("btn-edit-delete").addEventListener("click", () => {
      const { layer, feat } = findSelectedFeatureAndLayer();
      if (!layer || !feat || !isLayerEditable(layer)) return;
      if (state.selectedSubType === "vertex" && state.selectedSubIndex >= 0) {
        deleteVertexAt(layer, feat, state.selectedSubIndex);
        return;
      }
      if (state.selectedSubType === "edge" && state.selectedSubIndex >= 0) {
        deleteEdgeAt(layer, feat, state.selectedSubIndex);
        return;
      }
      const delBtn = document.getElementById("btn-edit-delete");
      if (!pendingDeleteConfirm) {
        pendingDeleteConfirm = true;
        delBtn.textContent = "Confirm";
        delBtn.classList.add("confirm-delete");
        return;
      }
      deleteCurrentSelectionNow();
    });
    document.getElementById("btn-undo").addEventListener("click", undo);
    document.getElementById("btn-redo").addEventListener("click", redo);
    document.getElementById("btn-close-inspector").addEventListener("click", () => showInspector(null));
    const btnCoordFmt = document.getElementById("btn-coord-format");
    if (btnCoordFmt) {
      btnCoordFmt.addEventListener("click", () => {
        state.coordFormat = state.coordFormat === "dms" ? "dd" : "dms";
        btnCoordFmt.textContent = state.coordFormat === "dms" ? "DMS" : "DD";
        if (typeof window.__renderLastStatusCoords === "function") window.__renderLastStatusCoords();
      });
    }
    const tcModal = document.getElementById("typed-coords-modal");
    const closeTc = () => tcModal?.classList.remove("open");
    document.getElementById("btn-typed-coords")?.addEventListener("click", () => {
      const errEl = document.getElementById("tc-error");
      if (errEl) errEl.textContent = "";
      tcModal?.classList.add("open");
      document.getElementById("tc-input")?.focus();
    });
    document.getElementById("btn-close-typed-coords")?.addEventListener("click", closeTc);
    document.getElementById("btn-tc-cancel")?.addEventListener("click", closeTc);
    document.getElementById("btn-tc-goto")?.addEventListener("click", () => {
      const errEl = document.getElementById("tc-error");
      try {
        const lonlat = parseTypedCoords(document.getElementById("tc-input")?.value, document.getElementById("tc-format")?.value);
        if (map) map.flyTo({ center: lonlat, zoom: Math.max(map.getZoom(), 11) });
        setStatus(`Centered at ${lonlat[1].toFixed(5)}, ${lonlat[0].toFixed(5)}`);
        closeTc();
      } catch (e) {
        if (errEl) errEl.textContent = e.message || String(e);
      }
    });
    document.getElementById("btn-tc-add")?.addEventListener("click", () => {
      const errEl = document.getElementById("tc-error");
      try {
        const lonlat = parseTypedCoords(document.getElementById("tc-input")?.value, document.getElementById("tc-format")?.value);
        const lbl = (document.getElementById("tc-name")?.value || "").trim();
        pushUndo();
        let targetLyr = getActiveLayer();
        if (!targetLyr || targetLyr.geometryType !== "point" || targetLyr.locked) {
          targetLyr = createLayer("Typed Points", "point", { type: "FeatureCollection", features: [] });
        }
        const feat = {
          type: "Feature",
          properties: { _id: uid("feat"), name: lbl || `Point ${targetLyr.geojson.features.length + 1}` },
          geometry: { type: "Point", coordinates: lonlat }
        };
        targetLyr.geojson.features.push(feat);
        selectFeature(feat.properties._id, true);
        if (map) map.flyTo({ center: lonlat, zoom: Math.max(map.getZoom(), 11) });
        refreshAll();
        setStatus(`Added "${feat.properties.name}" at ${lonlat[1].toFixed(5)}, ${lonlat[0].toFixed(5)}.`);
        closeTc();
      } catch (e) {
        if (errEl) errEl.textContent = e.message || String(e);
      }
    });

    const newLayerModal = document.getElementById("new-layer-modal");
    document.getElementById("btn-add-layer").addEventListener("click", () => {
      finishActiveEdit();
      document.getElementById("new-layer-name").value = `Layer ${state.layers.length + 1}`;
      newLayerModal.classList.add("open");
      setTimeout(() => document.getElementById("new-layer-name").focus(), 50);
    });
    document.getElementById("btn-cancel-new-layer").addEventListener("click", () => {
      newLayerModal.classList.remove("open");
    });
    document.getElementById("btn-confirm-new-layer").addEventListener("click", () => {
      const name = document.getElementById("new-layer-name").value.trim() || `Layer ${state.layers.length + 1}`;
      const gtype = document.getElementById("new-layer-type").value;
      pushUndo();
      createLayer(name, gtype);
      newLayerModal.classList.remove("open");
      refreshAll();
    });

    const updateZoomReadout = () => {
      const el = document.getElementById("current-zoom-readout");
      if (el && map) el.textContent = `Zoom: ${map.getZoom().toFixed(1)}`;
    };
    map.on("zoom", updateZoomReadout);
    updateZoomReadout();

    document.getElementById("scale-all-checkbox").addEventListener("change", (e) => {
      const l = getActiveLayer();
      if (!l) return;
      l.style.allScales = e.target.checked;
      if (e.target.checked) {
        l.style.minZoom = 0;
        l.style.maxZoom = 24;
      } else {
        l.style.minZoom = Number(document.getElementById("scale-min-zoom").value || 0);
        l.style.maxZoom = Number(document.getElementById("scale-max-zoom").value || 24);
      }
      syncMapLayers();
      renderStylePanel();
      scheduleAutosave(true);
    });
    ["scale-min-zoom", "scale-max-zoom"].forEach((id) => {
      document.getElementById(id).addEventListener("input", () => {
        const l = getActiveLayer();
        if (!l) return;
        l.style.allScales = false;
        document.getElementById("scale-all-checkbox").checked = false;
        const minEl = document.getElementById("scale-min-zoom");
        const maxEl = document.getElementById("scale-max-zoom");
        let minZ = Math.max(0, Math.min(24, Number(minEl.value || 0)));
        let maxZ = Math.max(0, Math.min(24, Number(maxEl.value || 24)));
        if (id === "scale-min-zoom" && minZ > maxZ) {
          maxZ = minZ;
          maxEl.value = maxZ;
        } else if (id === "scale-max-zoom" && maxZ < minZ) {
          minZ = maxZ;
          minEl.value = minZ;
        }
        minEl.max = maxZ;
        maxEl.min = minZ;
        l.style.minZoom = minZ;
        l.style.maxZoom = maxZ;
        syncMapLayers();
        scheduleAutosave(true);
      });
    });

    document.querySelectorAll("#basemap-list .basemap-card").forEach((card) => {
      card.addEventListener("click", () => {
        setBasemap(card.dataset.basemap);
        renderProjectInfoBar();
        scheduleAutosave(true);
      });
    });

    syncAllCrsDropdowns();
    document.getElementById("crs-select").addEventListener("change", (e) => {
      if (e.target.value === "CUSTOM") {
        e.target.value = state.displayCrs;
        openManageCrsModal();
      } else if (e.target.value === "__utm__") {
        e.target.value = state.displayCrs;
        openUtmZoneModal(e.target);
      } else {
        state.displayCrs = e.target.value;
        syncCoordFormatVisibility();
        renderProjectInfoBar();
        const cur = findSelectedFeatureAndLayer();
        if (cur?.feat) showInspector(cur.feat);
        scheduleAutosave(true);
      }
    });

    // Manage Coordinate Systems Modal
    const crsManageModal = document.getElementById("crs-manage-modal");
    let editingCrsId = null;

    function showCrsValidation(msg, ok) {
      const el = document.getElementById("crs-validate-output");
      if (!el) return;
      if (!msg) { el.style.display = "none"; el.textContent = ""; return; }
      el.style.display = "block";
      el.style.background = ok ? "#ecfdf5" : "#fef2f2";
      el.style.color = ok ? "#065f46" : "#991b1b";
      el.style.border = ok ? "1px solid #a7f3d0" : "1px solid #fecaca";
      el.textContent = msg;
    }

    function resetCrsForm() {
      editingCrsId = null;
      const t = document.getElementById("crs-form-title");
      if (t) t.textContent = "Add Custom CRS";
      const n = document.getElementById("crs-input-name"); if (n) n.value = "";
      const ep = document.getElementById("crs-input-epsg"); if (ep) ep.value = "";
      const un = document.getElementById("crs-input-units"); if (un) un.value = "m";
      const p = document.getElementById("crs-input-proj4"); if (p) p.value = "";
      const cBtn = document.getElementById("btn-crs-cancel-edit"); if (cBtn) cBtn.style.display = "none";
      showCrsValidation("", null);
    }

    function renderCrsManagerLists() {
      const customList = document.getElementById("crs-custom-list");
      if (customList) {
        const items = state.customCrs || [];
        if (!items.length) {
          customList.innerHTML = `<div style="font-size:12px;color:#64748b;padding:4px;">No custom coordinate systems in this project yet.</div>`;
        } else {
          customList.innerHTML = items.map((c) => `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:5px 6px;border-bottom:1px solid #e2e8f0;font-size:12px;">
              <div style="min-width:0;">
                <div style="font-weight:700;color:#0f172a;">${escHtml(c.name)} ${c.epsg ? `<span style="font-weight:400;color:#475569;">(${escHtml(c.epsg)})</span>` : ""} <span style="font-size:11px;color:#64748b;">[${escHtml(formatUnitLabel(c.units))}]</span></div>
                <div style="font-family:monospace;font-size:10.5px;color:#64748b;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escHtml(c.proj4)}</div>
              </div>
              <div style="display:flex;gap:4px;flex-shrink:0;">
                <button type="button" class="btn-sm btn-crs-edit" data-crs-id="${escHtml(c.id)}" style="padding:2px 6px;font-size:11px;">Edit</button>
                <button type="button" class="btn-sm btn-crs-use" data-crs-id="${escHtml(c.id)}" style="padding:2px 6px;font-size:11px;">Use</button>
                <button type="button" class="btn-sm danger btn-crs-del" data-crs-id="${escHtml(c.id)}" style="padding:2px 6px;font-size:11px;">Delete</button>
              </div>
            </div>
          `).join("");
          customList.querySelectorAll(".btn-crs-edit").forEach((btn) => {
            btn.addEventListener("click", () => {
              const item = (state.customCrs || []).find((x) => x.id === btn.dataset.crsId);
              if (!item) return;
              editingCrsId = item.id;
              document.getElementById("crs-form-title").textContent = "Edit Custom CRS";
              document.getElementById("crs-input-name").value = item.name;
              document.getElementById("crs-input-epsg").value = item.epsg || "";
              document.getElementById("crs-input-units").value = item.units || "m";
              document.getElementById("crs-input-proj4").value = item.proj4;
              document.getElementById("btn-crs-cancel-edit").style.display = "inline-block";
              showCrsValidation("", null);
            });
          });
          customList.querySelectorAll(".btn-crs-use").forEach((btn) => {
            btn.addEventListener("click", () => {
              state.displayCrs = btn.dataset.crsId;
              syncAllCrsDropdowns();
              renderProjectInfoBar();
              scheduleAutosave(true);
              setStatus(`Display CRS set to ${getCrsDisplayName(state.displayCrs)}`);
            });
          });
          customList.querySelectorAll(".btn-crs-del").forEach((btn) => {
            btn.addEventListener("click", () => {
              const id = btn.dataset.crsId;
              state.customCrs = (state.customCrs || []).filter((x) => x.id !== id);
              registerCustomCrsList(state.customCrs);
              if (state.displayCrs === id) state.displayCrs = "EPSG:4326";
              if (editingCrsId === id) resetCrsForm();
              syncAllCrsDropdowns();
              renderCrsManagerLists();
              renderProjectInfoBar();
              scheduleAutosave(true);
              setStatus("Custom CRS deleted");
            });
          });
        }
      }
      const builtinList = document.getElementById("crs-builtin-list");
      if (builtinList) {
        builtinList.innerHTML = BUILTIN_CRS.map((c) =>
          `<div style="padding:3px 4px;border-bottom:1px solid #f1f5f9;font-size:11.5px;display:flex;justify-content:space-between;gap:8px;"><span><strong>${escHtml(c.id)}</strong> — ${escHtml(c.name)}</span><span style="color:#64748b;">${escHtml(formatUnitLabel(c.units))}</span></div>`
        ).join("");
      }
    }

    function openManageCrsModal() {
      resetCrsForm();
      renderCrsManagerLists();
      crsManageModal?.classList.add("open");
    }

    document.querySelectorAll(".btn-open-crs-manager").forEach((btn) => {
      btn.addEventListener("click", () => openManageCrsModal());
    });
    document.getElementById("btn-close-crs-manage")?.addEventListener("click", () => crsManageModal?.classList.remove("open"));
    document.getElementById("btn-done-crs-manage")?.addEventListener("click", () => crsManageModal?.classList.remove("open"));
    document.getElementById("btn-crs-cancel-edit")?.addEventListener("click", () => resetCrsForm());
    // Change 2: UTM Zone Picker Modal
    const utmModal = document.getElementById("utm-zone-modal");
    let utmTargetSelect = null;
    let utmApplyCallback = null;
    function syncUtmDatumAvailability() {
      const z = Math.max(1, Math.min(60, Math.round(Number(document.getElementById("utm-zone-num")?.value) || 1)));
      const h = document.getElementById("utm-zone-hemi")?.value === "S" ? "S" : "N";
      const dSel = document.getElementById("utm-zone-datum");
      const note = document.getElementById("utm-datum-note");
      if (!dSel) return;
      const nadOpt = dSel.querySelector('option[value="NAD83"]');
      const hasNad = h === "N" && z >= 1 && z <= 23;
      if (nadOpt) nadOpt.disabled = !hasNad;
      if (!hasNad) {
        dSel.value = "WGS84";
        if (note) note.textContent = "NAD 83 is only defined for UTM zones 1N to 23N, so WGS 84 is used here.";
      } else {
        if (note) note.textContent = "NAD 83 is recommended for most U.S. government data in zones 1N–23N.";
      }
    }
    function openUtmZoneModal(targetSelect, onApply = null) {
      utmTargetSelect = targetSelect || document.getElementById("crs-select");
      utmApplyCallback = typeof onApply === "function" ? onApply : null;
      const center = map ? map.getCenter() : { lng: -110.8, lat: 44.5 };
      const z = Math.max(1, Math.min(60, Math.floor((center.lng + 180) / 6) + 1));
      const h = center.lat >= 0 ? "N" : "S";
      const zInp = document.getElementById("utm-zone-num");
      const hSel = document.getElementById("utm-zone-hemi");
      const dSel = document.getElementById("utm-zone-datum");
      if (zInp) zInp.value = String(z);
      if (hSel) hSel.value = h;
      if (dSel) dSel.value = (h === "N" && z <= 23) ? "NAD83" : "WGS84";
      syncUtmDatumAvailability();
      utmModal?.classList.add("open");
    }
    window.__slOpenUtmZoneModal = openUtmZoneModal;
    document.getElementById("utm-zone-num")?.addEventListener("input", syncUtmDatumAvailability);
    document.getElementById("utm-zone-hemi")?.addEventListener("change", syncUtmDatumAvailability);
    document.getElementById("btn-close-utm-modal")?.addEventListener("click", () => { utmApplyCallback = null; utmModal?.classList.remove("open"); });
    document.getElementById("btn-utm-cancel")?.addEventListener("click", () => { utmApplyCallback = null; utmModal?.classList.remove("open"); });
    document.getElementById("btn-utm-apply")?.addEventListener("click", () => {
      const z = Math.max(1, Math.min(60, Math.round(Number(document.getElementById("utm-zone-num")?.value) || 1)));
      const h = document.getElementById("utm-zone-hemi")?.value === "S" ? "S" : "N";
      const hasNad = h === "N" && z >= 1 && z <= 23;
      const datum = (hasNad && document.getElementById("utm-zone-datum")?.value === "NAD83") ? "NAD83" : "WGS84";
      const epsg = datum === "NAD83"
        ? `EPSG:${26900 + z}`
        : `EPSG:${(h === "N" ? 32600 : 32700) + z}`;
      const south = h === "S" ? " +south" : "";
      const proj4Str = `+proj=utm +zone=${z}${south} +datum=${datum} +units=m +no_defs`;
      const name = `${datum === "NAD83" ? "NAD 83" : "WGS 84"} / UTM Zone ${z}${h} (${epsg})`;
      state.customCrs = state.customCrs || [];
      const isSameUtmDef = (entry) => {
        if (!entry || !entry.proj4) return false;
        const p = String(entry.proj4).toLowerCase();
        if (!/\+proj=utm\b/.test(p)) return false;
        const zm = p.match(/\+zone=(\d+)\b/);
        if (!zm || Number(zm[1]) !== z) return false;
        if (/\+south\b/.test(p) !== (h === "S")) return false;
        const dm = p.match(/\+datum=([a-z0-9_-]+)/);
        const entryDatum = dm ? dm[1] : "";
        return entryDatum === datum.toLowerCase();
      };
      const existing = state.customCrs.find((c) => (c.epsg === epsg || c.id === epsg) && isSameUtmDef(c));
      let chosenEntry = existing || null;
      if (!chosenEntry) {
        let newId = epsg;
        let suffix = 2;
        while (state.customCrs.some((c) => c.id === newId) || BUILTIN_CRS.some((c) => c.id === newId)) {
          newId = `${epsg}-${suffix++}`;
        }
        chosenEntry = { id: newId, name, epsg, proj4: proj4Str, units: "m", groups: ["display", "csv", "layout"] };
        state.customCrs.push(chosenEntry);
        if (typeof proj4 !== "undefined") {
          try {
            proj4.defs(chosenEntry.id, chosenEntry.proj4);
            registeredCustomCrsIds.add(chosenEntry.id);
          } catch (_) {}
        }
      }
      const chosenId = findCrsEntry(chosenEntry.id) ? chosenEntry.id : "EPSG:4326";
      const cb = utmApplyCallback;
      utmApplyCallback = null;
      if (cb) {
        syncAllCrsDropdowns();
        cb(chosenEntry);
      } else if (utmTargetSelect?.id === "crs-select") {
        state.displayCrs = chosenId;
        syncAllCrsDropdowns();
        syncCoordFormatVisibility();
        renderProjectInfoBar();
        const cur = findSelectedFeatureAndLayer();
        if (cur?.feat) showInspector(cur.feat);
        scheduleAutosave(true);
      } else {
        syncAllCrsDropdowns();
        if (utmTargetSelect && Array.from(utmTargetSelect.options).some((o) => o.value === chosenId)) {
          utmTargetSelect.value = chosenId;
        }
      }
      utmModal?.classList.remove("open");
      setStatus(`Selected ${chosenEntry.name}`);
    });
    ["csv-crs", "np-crs", "ps-crs"].forEach((selId) => {
      const el = document.getElementById(selId);
      if (!el) return;
      let prevVal = el.value;
      el.addEventListener("focus", () => { prevVal = el.value; });
      el.addEventListener("change", () => {
        if (el.value === "__utm__") {
          el.value = prevVal && prevVal !== "__utm__" ? prevVal : "EPSG:4326";
          openUtmZoneModal(el);
        } else {
          prevVal = el.value;
        }
      });
    });
    document.getElementById("btn-crs-test")?.addEventListener("click", () => {
      const p4 = document.getElementById("crs-input-proj4")?.value.trim();
      const res = validateProj4Def(p4);
      if (!res.ok) {
        showCrsValidation(res.error, false);
        return;
      }
      document.getElementById("crs-input-units").value = res.units;
      const u = formatUnitLabel(res.units);
      showCrsValidation(
        `Valid! (${res.testLonLat[0].toFixed(3)}, ${res.testLonLat[1].toFixed(3)}) → (${res.projected[0].toFixed(2)} ${u}, ${res.projected[1].toFixed(2)} ${u}) → round-trip error ${res.errDeg.toExponential(1)}°`,
        true
      );
    });
    document.getElementById("btn-crs-save")?.addEventListener("click", () => {
      const name = document.getElementById("crs-input-name")?.value.trim();
      const epsg = document.getElementById("crs-input-epsg")?.value.trim();
      const p4 = normalizeProj4Def(document.getElementById("crs-input-proj4")?.value.trim());
      if (!name) { showCrsValidation("Please enter a display name.", false); return; }
      const res = validateProj4Def(p4);
      if (!res.ok) { showCrsValidation(res.error, false); return; }
      const units = document.getElementById("crs-input-units")?.value || res.units;
      const list = clone(state.customCrs || []);
      if (editingCrsId) {
        const idx = list.findIndex((c) => c.id === editingCrsId);
        if (idx >= 0) list[idx] = { id: editingCrsId, name, epsg, proj4: p4, units };
      } else {
        const baseSlug = (epsg || name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || uid();
        let id = `custom:${baseSlug}`;
        let suffix = 2;
        while (findCrsEntry(id)) { id = `custom:${baseSlug}-${suffix++}`; }
        list.push({ id, name, epsg, proj4: p4, units });
      }
      registerCustomCrsList(list);
      syncAllCrsDropdowns();
      renderCrsManagerLists();
      renderProjectInfoBar();
      scheduleAutosave(true);
      resetCrsForm();
      showCrsValidation("Saved and registered for this project.", true);
      setStatus(`Saved custom CRS: ${name}`);
    });

    const drawer = document.getElementById("attr-drawer");
    document.getElementById("btn-close-table").addEventListener("click", () => {
      resetTableDeleteConfirm();
      drawer.classList.add("collapsed");
      const tbl = document.getElementById("attr-table");
      if (tbl) tbl.innerHTML = "";
    });

    const tableDelBtn = document.getElementById("btn-table-delete");
    if (tableDelBtn) {
      tableDelBtn.addEventListener("click", () => {
        const l = getActiveLayer();
        if (!l || !state.selectedFeatureId || !isLayerEditable(l)) return;
        const exists = (l.geojson.features || []).some((f) => f.properties._id === state.selectedFeatureId);
        if (!exists) return;
        if (!pendingTableDeleteConfirm) {
          pendingTableDeleteConfirm = true;
          tableDelBtn.textContent = "Confirm";
          tableDelBtn.classList.add("confirm-delete");
          return;
        }
        resetTableDeleteConfirm();
        pushUndo();
        const deletedId = state.selectedFeatureId;
        l.geojson.features = l.geojson.features.filter((f) => f.properties._id !== deletedId);
        multiSelectIds = multiSelectIds.filter((id) => id !== deletedId);
        multiSelectIdx = 0;
        state.selectedFeatureId = null;
        state.selectedSubType = "feature";
        state.selectedSubIndex = -1;
        clearVertexMarkers();
        showInspector(null);
        updateMultiNav();
        refreshAll();
      });
    }

    const fieldModal = document.getElementById("field-modal");
    const fieldErrEl = document.getElementById("field-modal-error");
    const clearFieldErr = () => {
      if (fieldErrEl) {
        fieldErrEl.textContent = "";
        fieldErrEl.classList.add("hidden");
      }
    };
    document.getElementById("new-field-name")?.addEventListener("input", clearFieldErr);
    document.getElementById("btn-add-field").addEventListener("click", () => {
      document.getElementById("new-field-name").value = "";
      document.getElementById("new-field-default").value = "";
      clearFieldErr();
      fieldModal.classList.add("open");
      setTimeout(() => document.getElementById("new-field-name").focus(), 50);
    });
    document.getElementById("btn-cancel-field").addEventListener("click", () => {
      clearFieldErr();
      fieldModal.classList.remove("open");
    });
    document.getElementById("btn-confirm-field").addEventListener("click", () => {
      const l = getActiveLayer();
      const fname = document.getElementById("new-field-name").value.trim();
      const ftype = document.getElementById("new-field-type").value;
      const defRaw = document.getElementById("new-field-default").value;
      if (!l || !fname) return;
      const existingFields = getLayerFields(l);
      if (existingFields.includes(fname)) {
        if (fieldErrEl) {
          fieldErrEl.textContent = `This layer already has a field named ${fname}.`;
          fieldErrEl.classList.remove("hidden");
        }
        return;
      }
      clearFieldErr();
      pushUndo();
      const defVal = ftype === "number" ? (defRaw === "" ? 0 : Number(defRaw)) : defRaw;
      l.fields = l.fields || [];
      if (!l.fields.some((fld) => getFieldEntryName(fld) === fname)) {
        l.fields.push({ name: fname, type: ftype, defaultValue: defVal });
      }
      l.geojson.features.forEach((f) => {
        if (!f.properties) f.properties = {};
        if (!hasOwnProp(f.properties, fname)) {
          if (fname === "__proto__" || fname === "constructor" || fname === "prototype") {
            Object.defineProperty(f.properties, fname, { value: defVal, writable: true, enumerable: true, configurable: true });
          } else {
            f.properties[fname] = defVal;
          }
        }
      });
      fieldModal.classList.remove("open");
      refreshAll();
    });

    document.querySelectorAll("#symbol-grid .symbol-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const l = getActiveLayer();
        if (!l) return;
        l.style.pointShape = btn.dataset.shape;
        syncMapLayers();
        renderLayerList();
        renderStylePanel();
        scheduleAutosave(true);
      });
    });

    document.getElementById("btn-no-fill").addEventListener("click", () => {
      const l = getActiveLayer();
      if (!l) return;
      l.style.showFill = l.style.showFill === false;
      syncMapLayers();
      renderLayerList();
      renderStylePanel();
      scheduleAutosave(true);
    });
    document.getElementById("btn-no-stroke").addEventListener("click", () => {
      const l = getActiveLayer();
      if (!l) return;
      l.style.showStroke = l.style.showStroke === false;
      syncMapLayers();
      renderLayerList();
      renderStylePanel();
      scheduleAutosave(true);
    });

    const rampTrig = document.getElementById("ramp-trigger");
    const rampMenuEl = document.getElementById("ramp-menu");
    if (rampTrig && rampMenuEl) {
      rampTrig.addEventListener("click", (e) => {
        e.stopPropagation();
        rampMenuEl.classList.toggle("hidden");
      });
      document.addEventListener("click", (e) => {
        if (!e.target.closest("#ramp-picker")) rampMenuEl.classList.add("hidden");
      });
    }

    [
      "style-mode", "style-fill", "style-stroke", "style-size", "style-stroke-width",
      "style-fill-opacity", "style-stroke-opacity", "style-field",
      "grad-mode", "grad-classes", "grad-method", "grad-curve", "raster-custom-breaks", "grad-midpoint",
      "label-field", "label-font", "label-size", "label-color", "label-halo-color",
      "label-halo-width", "label-anchor", "label-offset", "label-no-overlap"
    ].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      const evt = el.type === "checkbox" || el.tagName === "SELECT" ? "change" : "input";
      const _numEl = el.type === "range" ? document.getElementById(id + "-num") : null;
      if (_numEl) {
        _numEl.addEventListener("input", () => {
          const raw = _numEl.value.trim();
          if (raw === "") return;
          const v = Number(raw);
          if (!Number.isFinite(v)) return;
          const lo = Number(el.min);
          const hi = Number(el.max);
          const clamped = Math.max(Number.isFinite(lo) ? lo : v, Math.min(Number.isFinite(hi) ? hi : v, v));
          el.value = String(clamped);
          el.dispatchEvent(new Event("input", { bubbles: true }));
        });
        _numEl.addEventListener("change", () => {
          _numEl.value = el.value; // The slider holds the value in use, inside its limits and on a step.
        });
      }
      el.addEventListener(evt, () => {
        if (_numEl && document.activeElement !== _numEl) _numEl.value = el.value;
        const l = getActiveLayer();
        if (!l) return;
        if (id === "style-fill") l.style.showFill = true;
        if (id === "style-stroke") l.style.showStroke = true;
        l.style.mode = document.getElementById("style-mode").value;
        l.style.fill = document.getElementById("style-fill").value;
        l.style.stroke = document.getElementById("style-stroke").value;
        l.style.size = Number(document.getElementById("style-size").value);
        l.style.strokeWidth = Number(document.getElementById("style-stroke-width").value);
        l.style.fillOpacity = Number(document.getElementById("style-fill-opacity").value);
        l.style.strokeOpacity = Number(document.getElementById("style-stroke-opacity").value);
        const nextField = document.getElementById("style-field").value;
        const fieldChanged = id === "style-field" && nextField !== l.style.field;
        l.style.field = nextField;
        l.style.gradMode = document.getElementById("grad-mode").value;
        l.style.gradClasses = Number(document.getElementById("grad-classes").value);
        l.style.gradMethod = document.getElementById("grad-method").value;
        l.style.gradCurve = document.getElementById("grad-curve").value;
        const cbEl = document.getElementById("raster-custom-breaks");
        const mpEl = document.getElementById("grad-midpoint");
        if (fieldChanged) {
          l.style.customBreaks = "";
          l.style.midpoint = "";
          if (cbEl) cbEl.value = "";
          if (mpEl) mpEl.value = "";
        } else {
          if (cbEl) l.style.customBreaks = cbEl.value;
          if (mpEl) l.style.midpoint = mpEl.value.trim() === "" ? "" : Number(mpEl.value);
        }
        l.style.labelField = document.getElementById("label-field").value;
        l.style.labelFont = document.getElementById("label-font").value;
        l.style.labelSize = Number(document.getElementById("label-size").value);
        l.style.labelColor = document.getElementById("label-color").value;
        l.style.labelHaloColor = document.getElementById("label-halo-color").value;
        l.style.labelHaloWidth = Number(document.getElementById("label-halo-width").value);
        l.style.labelAnchor = document.getElementById("label-anchor").value;
        l.style.labelOffset = Number(document.getElementById("label-offset").value);
        l.style.labelNoOverlap = document.getElementById("label-no-overlap").checked;
        syncMapLayers();
        renderLayerList();
        renderStylePanel();
        scheduleAutosave(true);
      });
    });

    // Open Project (.slgis)
    const openInput = document.getElementById("file-open-project");
    document.getElementById("btn-open-project").addEventListener("click", async () => {
      finishActiveEdit();
      if (typeof window.showOpenFilePicker === "function") {
        try {
          const [handle] = await window.showOpenFilePicker({
            types: [
              { description: "Starlight GIS Project (.slgis)", accept: { "application/json": [".slgis", ".json"] } }
            ],
            multiple: false
          });
          if (!handle) return;
          if (handle.queryPermission && handle.requestPermission) {
            const perm = await handle.queryPermission({ mode: "readwrite" });
            if (perm !== "granted") {
              await handle.requestPermission({ mode: "readwrite" }).catch(() => {});
            }
          }
          const file = await handle.getFile();
          setStatus(`Opening ${file.name}…`, { persist: true });
          const data = JSON.parse(await file.text());
          const nextLm = file.lastModified || 0;
          applyProjectData(data, handle.name);
          currentFileHandle = handle;
          currentFileLastModified = nextLm;
          currentFileName = handle.name;
          hasUserEdited = false;
          isDirty = false;
          hasUnsavedFileChanges = false;
          renderProjectInfoBar();
          await idbClearDraft();
          persistLastSavedSnapshot(handle.name);
          document.getElementById("welcome-modal")?.classList.remove("open");
          document.getElementById("autosave-recovery-modal")?.classList.remove("open");
          setStatus(`Opened ${handle.name}`);
          return;
        } catch (err) {
          if (err && err.name === "AbortError") return;
          setStatus("Ready", { persist: true });
          alert("Could not open project: " + err.message);
          return;
        }
      }
      openInput.click();
    });
    openInput.addEventListener("change", async (e) => {
      finishActiveEdit();
      const file = e.target.files[0];
      if (!file) return;
      try {
        setStatus(`Opening ${file.name}…`, { persist: true });
        const data = JSON.parse(await file.text());
        applyProjectData(data, file.name);
        currentFileHandle = null;
        currentFileLastModified = 0;
        currentFileName = file.name;
        hasUserEdited = false;
        isDirty = false;
        hasUnsavedFileChanges = false;
        renderProjectInfoBar();
        await idbClearDraft();
        persistLastSavedSnapshot(file.name);
        document.getElementById("welcome-modal")?.classList.remove("open");
        document.getElementById("autosave-recovery-modal")?.classList.remove("open");
        setStatus(`Opened ${file.name}`);
      } catch (err) {
        setStatus("Ready", { persist: true });
        alert("Could not open project: " + err.message);
      }
      openInput.value = "";
    });

    // Save / Save As (.slgis) (R13-9)
    function getDefaultProjectSlug() {
      return (state.projectName || "starlight-project")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "-")
        .replace(/^-+|-+$/g, "") || "starlight-project";
    }

    function downloadProjectCopy(fileName, jsonText) {
      const finalName = /\.(slgis|json)$/i.test(fileName.trim()) ? fileName.trim() : `${fileName.trim()}.slgis`;
      const blob = new Blob([jsonText], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = finalName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      markProjectSaved(finalName);
      setStatus(`Saved ${finalName}`);
      return true;
    }

    async function saveProjectAs() {
      finishActiveEdit();
      if (!hasLoadedProject) return false;
      const payload = buildProjectPayload();
      const jsonText = JSON.stringify(payload);
      const defaultSlug = getDefaultProjectSlug();
      if (typeof window.showSaveFilePicker === "function") {
        try {
          const handle = await window.showSaveFilePicker({
            suggestedName: currentFileName || `${defaultSlug}.slgis`,
            types: [
              { description: "Starlight GIS Project (.slgis)", accept: { "application/json": [".slgis"] } }
            ]
          });
          const writable = await handle.createWritable();
          await writable.write(jsonText);
          await writable.close();
          let lm = Date.now();
          try { lm = (await handle.getFile()).lastModified || lm; } catch (_) {}
          setCurrentFileHandle(handle, handle.name, lm);
          markProjectSaved(handle.name);
          setStatus(`Saved ${handle.name}`);
          return true;
        } catch (err) {
          if (err && err.name === "AbortError") return false;
          setStatus("Ready", { persist: true });
          alert("Could not save project: " + err.message);
          return false;
        }
      }
      const fname = prompt("Save project file name:", currentFileName || `${defaultSlug}.slgis`);
      if (!fname) return false;
      return downloadProjectCopy(fname, jsonText);
    }

    function askSaveConflictChoice() {
      return new Promise((resolve) => {
        const modal = document.getElementById("save-conflict-modal");
        if (!modal) return resolve("cancel");
        const done = (choice) => {
          modal.classList.remove("open");
          resolve(choice);
        };
        document.getElementById("btn-conflict-replace").onclick = () => done("replace");
        document.getElementById("btn-conflict-save-as").onclick = () => done("save-as");
        document.getElementById("btn-conflict-cancel").onclick = () => done("cancel");
        modal.classList.add("open");
      });
    }

    async function saveCurrentProject({ allowSaveAsFallback = true } = {}) {
      finishActiveEdit();
      if (!hasLoadedProject) return false;
      if (typeof window.showSaveFilePicker === "function") {
        if (currentFileHandle && typeof currentFileHandle.createWritable === "function") {
          try {
            // Ask permission FIRST right after click (before any slow payload build)
            if (currentFileHandle.queryPermission) {
              const q = await currentFileHandle.queryPermission({ mode: "readwrite" });
              if (q !== "granted" && currentFileHandle.requestPermission) {
                const req = await currentFileHandle.requestPermission({ mode: "readwrite" });
                if (req !== "granted") {
                  setStatus("Nothing was saved — file permission was denied.");
                  return false;
                }
              }
            }
            // Check whether file changed on disk since last open/save
            if (typeof currentFileHandle.getFile === "function") {
              const diskFile = await currentFileHandle.getFile();
              if (currentFileLastModified > 0 && diskFile.lastModified && diskFile.lastModified !== currentFileLastModified) {
                const choice = await askSaveConflictChoice();
                if (choice === "cancel") {
                  setStatus("Save canceled — keeping unsaved changes.");
                  return false;
                }
                if (choice === "save-as") {
                  return saveProjectAs();
                }
              }
            }
            const payload = buildProjectPayload();
            const jsonText = JSON.stringify(payload);
            const writable = await currentFileHandle.createWritable();
            await writable.write(jsonText);
            await writable.close();
            try { currentFileLastModified = (await currentFileHandle.getFile()).lastModified || Date.now(); } catch (_) { currentFileLastModified = Date.now(); }
            markProjectSaved(currentFileName || currentFileHandle.name);
            setStatus(`Saved ${currentFileName || currentFileHandle.name}`);
            return true;
          } catch (err) {
            if (err && err.name === "AbortError") return false;
            return saveProjectAs();
          }
        }
        return allowSaveAsFallback ? saveProjectAs() : false;
      }
      const payload = buildProjectPayload();
      const jsonText = JSON.stringify(payload);
      if (currentFileName) {
        return downloadProjectCopy(currentFileName, jsonText);
      }
      return allowSaveAsFallback ? saveProjectAs() : false;
    }

    // File menu dropdown wiring (R13-9)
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
      if (e.defaultPrevented) return;
      // EA-5: Shared Enter/Escape handler for the frontmost open modal
      const openModals = Array.from(document.querySelectorAll(".modal-backdrop.open"));
      if (openModals.length > 0) {
        const topModal = openModals[openModals.length - 1];
        if (e.key === "Escape") {
          const escBtn = topModal.querySelector("[data-escape]");
          if (escBtn && !escBtn.disabled) {
            e.preventDefault();
            escBtn.click();
          }
          return;
        }
        if (e.key === "Enter") {
          const target = e.target;
          const isSingleLineInput = target && target.tagName === "INPUT" && /^(text|number|search|email|password|url)$/i.test(target.type || "text");
          if (isSingleLineInput) {
            const enterBtn = topModal.querySelector("[data-enter]");
            if (enterBtn && !enterBtn.disabled) {
              e.preventDefault();
              enterBtn.click();
            }
          }
        }
        return;
      }
      if (e.key === "Escape" && fileMenuDrop && !fileMenuDrop.hidden) {
        closeFileMenu();
        fileMenuBtn?.focus();
        return;
      }
      if (fileMenuDrop && !fileMenuDrop.hidden) return;
      if (!hasLoadedProject) return;

      const keyLower = (e.key || "").toLowerCase();
      const mod = e.metaKey || e.ctrlKey;
      const ae = document.activeElement;
      const isTextField = Boolean(ae && (
        ae.tagName === "TEXTAREA" ||
        ae.tagName === "SELECT" ||
        ae.isContentEditable ||
        (ae.tagName === "INPUT" && !/^(checkbox|radio|color|range|button|submit|reset)$/i.test(ae.type || "text"))
      ));

      if (mod && !e.shiftKey && !e.altKey && keyLower === "s") {
        e.preventDefault();
        saveCurrentProject({ allowSaveAsFallback: true });
        return;
      }
      if (isTextField) return;

      // Undo / Redo (map or Layout)
      if (mod && !e.altKey && keyLower === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && keyLower === "y") {
        e.preventDefault();
        redo();
        return;
      }

      if (isLayoutModeActive()) return;

      if (e.key === "Escape") {
        if (state.tool === "measure") {
          clearMeasure();
          return;
        }
        if ((state.tool === "line" || state.tool === "polygon" || state.tool === "transect") && drawCoords.length > 0) {
          drawCoords = [];
          updateDrawPreview();
          updateUndoButtons();
          setStatus("Canceled shape");
          return;
        }
        if (state.tool !== "pan") {
          setTool("pan");
          setStatus("Pan tool");
        }
        return;
      }

      if (e.key === "Enter") {
        if (ae && ae.tagName === "BUTTON") return;
        if (state.tool === "measure" && measureCoords.length >= 2) {
          e.preventDefault();
          finishMeasure();
          return;
        }
        if ((state.tool === "line" || state.tool === "polygon" || state.tool === "transect") && drawCoords.length > 0) {
          e.preventDefault();
          finishDrawing();
          return;
        }
        return;
      }

      if (e.key === "Delete" || e.key === "Backspace") {
        if (state.tool === "select" || state.tool === "edit") {
          const deleted = deleteCurrentSelectionNow({ announce: true });
          if (deleted) e.preventDefault();
        }
      }
    });

    document.getElementById("btn-save-project")?.addEventListener("click", () => saveCurrentProject({ allowSaveAsFallback: true }));
    document.getElementById("btn-save-icon")?.addEventListener("click", () => saveCurrentProject({ allowSaveAsFallback: true }));
    document.getElementById("btn-save-as-project")?.addEventListener("click", saveProjectAs);

    // New Project & Unsaved Prompt
    const newProjModal = document.getElementById("new-project-modal");
    const unsavedModal = document.getElementById("unsaved-prompt-modal");

    function openNewProjectModal() {
      const npName = document.getElementById("np-name");
      const npCrs = document.getElementById("np-crs");
      const npBasemap = document.getElementById("np-basemap");
      if (npName) npName.value = "";
      if (npCrs) npCrs.value = "EPSG:4326";
      if (npBasemap) populateBasemapSelect(npBasemap, "osm");
      newProjModal?.classList.add("open");
      setTimeout(() => npName?.focus(), 50);
    }

    async function resetToNewProject({ projectName, displayCrs, basemap } = {}) {
      if (autosaveTimer) {
        clearTimeout(autosaveTimer);
        autosaveTimer = null;
      }
      state.projectId = uid("proj");
      state.sync = { processedDeltaIds: [], conflicts: [] };
      lastSyncSigMap = null;
      state.projectName = (projectName && String(projectName).trim()) || "Untitled Project";
      state.layers = [];
      state.activeLayerId = null;
      state.selectedFeatureId = null;
      state.selectedFeatureIds = [];
      state.selectedSubType = "feature";
      state.selectedSubIndex = -1;
      state.undoStack = [];
      state.redoStack = [];
      state.layout = null;
      if (typeof unlockedHooks.resetLayout === "function") unlockedHooks.resetLayout();
      if (typeof unlockedHooks.ensureDefaultLayoutIfActive === "function") {
        try { unlockedHooks.ensureDefaultLayoutIfActive(); } catch (_) {}
      }
      if (typeof unlockedHooks.clearLayoutUndo === "function") unlockedHooks.clearLayoutUndo();
      if (typeof unlockedHooks.clearAnalysisSettings === "function") unlockedHooks.clearAnalysisSettings();
      multiSelectIds = [];
      multiSelectIdx = 0;
      drawCoords = [];
      clearVertexMarkers();
      updateDrawPreview();
      showInspector(null);
      resetTableUiState();
      document.getElementById("attr-drawer")?.classList.add("collapsed");
      const resetTbl = document.getElementById("attr-table");
      if (resetTbl) resetTbl.innerHTML = "";
      setTool("pan");
      const targetCrs = displayCrs || "EPSG:4326";
      const keepCustom = (state.customCrs || []).find((c) => c.id === targetCrs);
      registerCustomCrsList(keepCustom ? [keepCustom] : []);
      state.displayCrs = findCrsEntry(targetCrs) ? targetCrs : "EPSG:4326";
      syncAllCrsDropdowns();
      const targetBasemap = basemap && (isUnlocked() || PREVIEW_BASEMAPS.has(basemap)) ? basemap : "osm";
      setBasemap(targetBasemap);
      createLayer("My Places", "point");
      currentFileHandle = null;
      currentFileLastModified = 0;
      currentFileName = null;
      hasUserEdited = false;
      isDirty = false;
      hasUnsavedFileChanges = false;
      unsavedSinceAt = 0;
      lastFileSavedAt = Date.now();
      requestPersistentStorageSafe();
      setProjectLoaded(true);
      await idbClearDraft();
      refreshAll();
      updateMultiNav();
      renderProjectInfoBar();
      setStatus(`Started project "${state.projectName}"`);
    }

    document.getElementById("btn-hide-all-layers")?.addEventListener("click", () => {
      if (!state.layers.some((l) => l.visible)) return;
      pushUndo();
      state.layers.forEach((l) => {
        l.visible = false;
        clearHiddenLayerSelection(l);
      });
      refreshAll();
      setStatus("Hid all layers");
    });

    document.getElementById("btn-new-project")?.addEventListener("click", () => {
      finishActiveEdit();
      if (hasLoadedProject && hasUnsavedFileChanges) {
        unsavedModal?.classList.add("open");
        return;
      }
      openNewProjectModal();
    });
    document.getElementById("btn-unsaved-cancel")?.addEventListener("click", () => {
      unsavedModal?.classList.remove("open");
    });
    document.getElementById("btn-unsaved-discard")?.addEventListener("click", () => {
      unsavedModal?.classList.remove("open");
      openNewProjectModal();
    });
    document.getElementById("btn-unsaved-save")?.addEventListener("click", async () => {
      const saved = await saveCurrentProject();
      if (!saved) return;
      unsavedModal?.classList.remove("open");
      openNewProjectModal();
    });
    document.getElementById("btn-cancel-new-project")?.addEventListener("click", () => {
      newProjModal?.classList.remove("open");
    });
    document.getElementById("btn-confirm-new-project")?.addEventListener("click", async () => {
      const nameVal = document.getElementById("np-name")?.value || "";
      const crsVal = document.getElementById("np-crs")?.value || "EPSG:4326";
      const bmVal = document.getElementById("np-basemap")?.value || "osm";
      newProjModal?.classList.remove("open");
      await resetToNewProject({ projectName: nameVal, displayCrs: crsVal, basemap: bmVal });
    });

    // Collapsible Project Info Strip
    const infoBarEl = document.getElementById("project-info-bar");
    const toggleInfoBtn = document.getElementById("btn-toggle-info-bar");
    function setInfoBarCollapsed(collapsed) {
      infoBarEl?.classList.toggle("collapsed", collapsed);
      document.body.classList.toggle("info-bar-collapsed", collapsed);
      if (toggleInfoBtn) {
        toggleInfoBtn.setAttribute("aria-expanded", collapsed ? "false" : "true");
        toggleInfoBtn.title = collapsed ? "Show Project info bar" : "Hide Project info bar";
      }
      try {
        localStorage.setItem("sl_info_bar_collapsed", collapsed ? "1" : "0");
      } catch (_) {}
      requestAnimationFrame(() => map?.resize());
    }
    toggleInfoBtn?.addEventListener("click", () => {
      setInfoBarCollapsed(!infoBarEl?.classList.contains("collapsed"));
    });
    try {
      if (localStorage.getItem("sl_info_bar_collapsed") === "1") setInfoBarCollapsed(true);
    } catch (_) {}

    // Project Details / Settings Modal + Sample Data Confirmation
    const projectSettingsModal = document.getElementById("project-settings-modal");
    const sampleConfirmModal = document.getElementById("sample-confirm-modal");
    document.getElementById("btn-project-settings")?.addEventListener("click", () => {
      const psName = document.getElementById("ps-name");
      const psCrs = document.getElementById("ps-crs");
      const psBm = document.getElementById("ps-basemap");
      if (psName) psName.value = state.projectName || "Untitled Project";
      if (psCrs) psCrs.value = Array.from(psCrs.options).some((o) => o.value === state.displayCrs) ? state.displayCrs : "EPSG:4326";
      if (psBm) populateBasemapSelect(psBm, state.basemap);
      projectSettingsModal?.classList.add("open");
      setTimeout(() => psName?.focus(), 50);
    });
    document.getElementById("btn-cancel-project-settings")?.addEventListener("click", () => {
      projectSettingsModal?.classList.remove("open");
    });
    document.getElementById("btn-save-project-settings")?.addEventListener("click", () => {
      const psName = document.getElementById("ps-name")?.value.trim();
      const psCrs = document.getElementById("ps-crs")?.value;
      const psBm = document.getElementById("ps-basemap")?.value;
      if (psName) state.projectName = psName;
      if (psCrs) {
        state.displayCrs = psCrs;
        const crsSel = document.getElementById("crs-select");
        if (crsSel && Array.from(crsSel.options).some((o) => o.value === psCrs)) {
          crsSel.value = psCrs;
        }
      }
      if (psBm && (isUnlocked() || PREVIEW_BASEMAPS.has(psBm))) {
        setBasemap(psBm);
      }
      projectSettingsModal?.classList.remove("open");
      renderProjectInfoBar();
      scheduleAutosave(true);
      setStatus("Updated project details");
    });
    document.getElementById("btn-load-sample")?.addEventListener("click", () => {
      sampleConfirmModal?.classList.add("open");
    });
    document.getElementById("btn-sample-cancel")?.addEventListener("click", () => {
      sampleConfirmModal?.classList.remove("open");
    });
    document.getElementById("btn-sample-confirm")?.addEventListener("click", () => {
      sampleConfirmModal?.classList.remove("open");
      projectSettingsModal?.classList.remove("open");
      loadSampleData();
    });

    // Welcome Modal
    const welcomeModal = document.getElementById("welcome-modal");
    document.getElementById("btn-close-welcome")?.addEventListener("click", () => {
      welcomeModal?.classList.remove("open");
    });
    document.getElementById("btn-welcome-new")?.addEventListener("click", () => {
      welcomeModal?.classList.remove("open");
      openNewProjectModal();
    });
    document.getElementById("btn-welcome-open")?.addEventListener("click", () => {
      welcomeModal?.classList.remove("open");
      document.getElementById("btn-open-project")?.click();
    });

    // Import Data (GeoJSON, KML, GPX, Shapefile .zip, CSV; GeoTIFF requires Pro)
    const importInput = document.getElementById("file-import-data");
    document.getElementById("btn-import-data").addEventListener("click", () => {
      finishActiveEdit();
      importInput.click();
    });
    let importInProgress = false;
    let resolveCsvWait = null;
    const SUPPORTED_IMPORT_EXTS = new Set(["geojson", "json", "kml", "gpx", "csv", "zip", "tif", "tiff"]);

    function waitForCsvModal(file, parsed) {
      return new Promise((resolve) => {
        pendingCsv = { name: file.name.replace(/\.[^.]+$/, ""), ...parsed };
        const lonSel = document.getElementById("csv-lon-col");
        const latSel = document.getElementById("csv-lat-col");
        lonSel.innerHTML = parsed.headers.map((h) => `<option value="${escHtml(h)}">${escHtml(h)}</option>`).join("");
        latSel.innerHTML = parsed.headers.map((h) => `<option value="${escHtml(h)}">${escHtml(h)}</option>`).join("");
        const guessLon = parsed.headers.find((h) => /^(lon|lng|longitude|x)$/i.test(h));
        const guessLat = parsed.headers.find((h) => /^(lat|latitude|y)$/i.test(h));
        if (guessLon) lonSel.value = guessLon;
        if (guessLat) latSel.value = guessLat;
        document.getElementById("csv-import-warning")?.classList.add("hidden");
        const impAnyOpen = document.getElementById("btn-csv-import-anyway");
        if (impAnyOpen) impAnyOpen.disabled = false;
        resolveCsvWait = resolve;
        document.getElementById("csv-modal").classList.add("open");
      });
    }

    function zoomToCombinedLayers(layers) {
      if (!Array.isArray(layers) || !layers.length) return;
      if (layers.length === 1) {
        zoomToLayer(layers[0]);
        return;
      }
      if (typeof turf === "undefined") {
        zoomToLayer(layers[0]);
        return;
      }
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const l of layers) {
        if (!l) continue;
        let bb = null;
        if (l.geometryType === "raster" && l.raster?.bbox) bb = l.raster.bbox;
        else if (l.geojson?.features?.length) {
          try { bb = turf.bbox(l.geojson); } catch (_) {}
        }
        if (bb && bb.every(Number.isFinite)) {
          if (bb[0] < minX) minX = bb[0];
          if (bb[1] < minY) minY = bb[1];
          if (bb[2] > maxX) maxX = bb[2];
          if (bb[3] > maxY) maxY = bb[3];
        }
      }
      if (Number.isFinite(minX) && Number.isFinite(minY) && Number.isFinite(maxX) && Number.isFinite(maxY)) {
        map.fitBounds([[minX, minY], [maxX, maxY]], { padding: 48, maxZoom: 14, duration: 500 });
      }
    }

    async function importSingleDataFile(file) {
      const ext = (file.name.split(".").pop() || "").toLowerCase();
      if (ext === "slgis") {
        return { ok: false, reason: "Use Open to open a project." };
      }
      if (!SUPPORTED_IMPORT_EXTS.has(ext)) {
        return { ok: false, reason: "This file type can't be imported." };
      }
      setStatus(`Importing ${file.name}…`, { persist: true });
      if (ext === "geojson" || ext === "json") {
        const obj = JSON.parse(await file.text());
        const fc = obj.type === "FeatureCollection" ? obj : { type: "FeatureCollection", features: obj.type === "Feature" ? [obj] : [{ type: "Feature", properties: {}, geometry: obj }] };
        pushUndo();
        const created = importSplitFeatureCollection(fc, file.name.replace(/\.[^.]+$/, ""));
        refreshAll();
        return { ok: true, layers: created };
      }
      if (ext === "kml" || ext === "gpx") {
        const doc = new DOMParser().parseFromString(await file.text(), "text/xml");
        const fc = ext === "kml" ? toGeoJSON.kml(doc) : toGeoJSON.gpx(doc);
        pushUndo();
        const created = importSplitFeatureCollection(fc, file.name.replace(/\.[^.]+$/, ""));
        refreshAll();
        return { ok: true, layers: created };
      }
      if (ext === "zip") {
        const buf = await file.arrayBuffer();
        const res = await shp(buf);
        const list = Array.isArray(res) ? res : [res];
        pushUndo();
        const createdAll = [];
        list.forEach((fc, idx) => {
          const created = importSplitFeatureCollection(fc, fc.fileName || `${file.name} (${idx + 1})`);
          createdAll.push(...created);
        });
        refreshAll();
        return { ok: true, layers: createdAll };
      }
      if (ext === "csv") {
        const parsed = parseCsv(await file.text());
        const csv = await waitForCsvModal(file, parsed);
        if (!csv) return { ok: false, canceled: true };
        return { ok: true, layers: [csv.layer], note: csv.note };
      }
      if (ext === "tif" || ext === "tiff") {
        if (!isUnlocked() || typeof unlockedHooks.importGeoTiffFile !== "function") {
          return { ok: false, reason: "GeoTIFF raster import requires Unlocked Starlight GIS." };
        }
        const imported = await unlockedHooks.importGeoTiffFile(file);
        if (!imported || (Array.isArray(imported) && !imported.length)) {
          return { ok: false, canceled: true };
        }
        const layers = Array.isArray(imported) ? imported : [imported];
        return { ok: true, layers, note: layers.length > 1 ? `Imported ${layers.length} layers from ${file.name}` : "" };
      }
    }

    async function importDataFiles(fileList) {
      const files = Array.from(fileList || []).filter(Boolean);
      if (!files.length || importInProgress) return;
      importInProgress = true;
      finishActiveEdit();
      const allCreated = [];
      const failures = [];
      let succeeded = 0;
      let note = "";
      try {
        for (const file of files) {
          try {
            const res = await importSingleDataFile(file);
            if (res && res.ok) {
              succeeded++;
              note = res.note || "";
              if (Array.isArray(res.layers)) allCreated.push(...res.layers);
            } else if (res && !res.canceled) {
              failures.push(`${file.name}: ${res.reason || "Could not import."}`);
            }
          } catch (err) {
            failures.push(`${file.name}: ${err && err.message ? err.message : "Could not import."}`);
          }
        }
        if (allCreated.length) {
          zoomToCombinedLayers(allCreated);
        }
        if (files.length === 1) {
          if (succeeded === 1) setStatus(note || `Imported ${files[0].name}`);
          else setStatus("Ready", { persist: true });
        } else if (succeeded === files.length) {
          setStatus(`Imported ${files.length} files`);
        } else {
          setStatus(`Imported ${succeeded} of ${files.length} files`);
        }
        if (failures.length) {
          alert((failures.length === 1 ? "This file couldn't be imported:" : "These files couldn't be imported:") + "\n\n" + failures.join("\n"));
        }
      } finally {
        importInProgress = false;
        importInput.value = "";
      }
    }

    importInput.addEventListener("change", (e) => {
      importDataFiles(e.target.files);
    });

    // EA-6: Map drag-and-drop import (and swallow stray file drops elsewhere)
    (function wireMapDragDrop() {
      const mapEl = document.getElementById("map");
      if (!mapEl) return;
      const overlay = document.createElement("div");
      overlay.className = "map-drop-overlay hidden";
      overlay.textContent = "Drop files to import";
      mapEl.appendChild(overlay);
      let dragDepth = 0;

      const hasFiles = (e) => Array.from(e.dataTransfer?.types || []).includes("Files");
      const canAcceptDrop = () => hasLoadedProject && !isLayoutModeActive() && !importInProgress && !document.querySelector(".modal-backdrop.open");

      document.addEventListener("dragover", (e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        if (!mapEl.contains(e.target) || !canAcceptDrop()) {
          if (e.dataTransfer) e.dataTransfer.dropEffect = "none";
        }
      });
      document.addEventListener("drop", (e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        dragDepth = 0;
        overlay.classList.add("hidden");
        if (!mapEl.contains(e.target) || !canAcceptDrop()) return;
        importDataFiles(e.dataTransfer.files);
      });
      mapEl.addEventListener("dragenter", (e) => {
        if (!hasFiles(e) || !canAcceptDrop()) return;
        e.preventDefault();
        dragDepth++;
        overlay.classList.remove("hidden");
      });
      mapEl.addEventListener("dragleave", (e) => {
        if (!hasFiles(e)) return;
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) overlay.classList.add("hidden");
      });
    })();

    const csvWarnBox = document.getElementById("csv-import-warning");
    const csvWarnText = document.getElementById("csv-warning-text");
    const csvImportAnywayBtn = document.getElementById("btn-csv-import-anyway");
    const hideCsvWarn = () => {
      if (csvWarnBox) csvWarnBox.classList.add("hidden");
      if (csvImportAnywayBtn) csvImportAnywayBtn.disabled = false;
    };
    document.getElementById("btn-cancel-csv").addEventListener("click", () => {
      hideCsvWarn();
      document.getElementById("csv-modal").classList.remove("open");
      pendingCsv = null;
      if (resolveCsvWait) { const r = resolveCsvWait; resolveCsvWait = null; r(null); }
    });
    document.getElementById("btn-csv-go-back")?.addEventListener("click", hideCsvWarn);
    ["csv-lon-col", "csv-lat-col", "csv-crs"].forEach((id) => {
      document.getElementById(id)?.addEventListener("change", hideCsvWarn);
    });

    function executeCsvImport(skipValidation = false) {
      if (!pendingCsv) return;
      const lonCol = document.getElementById("csv-lon-col").value;
      const latCol = document.getElementById("csv-lat-col").value;
      const srcCrs = document.getElementById("csv-crs").value;
      const isDeg = getCrsUnits(srcCrs) === "deg";

      let badNumCount = 0;
      let badRangeCount = 0;
      let firstBadEx = null;
      let allLookLikeDeg = true;
      const validFeatures = [];

      pendingCsv.records.forEach((rec) => {
        const rx = String(rec[lonCol] ?? "").trim();
        const ry = String(rec[latCol] ?? "").trim();
        if (rx === "" || ry === "") { badNumCount++; return; }
        const x = Number(rx);
        const y = Number(ry);
        if (!Number.isFinite(x) || !Number.isFinite(y)) { badNumCount++; return; }
        if (Math.abs(x) > 180 || Math.abs(y) > 90) allLookLikeDeg = false;

        if (isDeg) {
          if (Math.abs(x) > 180 || Math.abs(y) > 90) {
            badRangeCount++;
            if (!firstBadEx) firstBadEx = `X = ${rx}, Y = ${ry}`;
            return;
          }
          validFeatures.push({ type: "Feature", properties: { ...rec }, geometry: { type: "Point", coordinates: [x, y] } });
        } else {
          const out = reprojectCoord([x, y], srcCrs, "EPSG:4326");
          if (!out || !Number.isFinite(out[0]) || !Number.isFinite(out[1]) || Math.abs(out[0]) > 180 || Math.abs(out[1]) > 90) {
            badRangeCount++;
            if (!firstBadEx) firstBadEx = `X = ${rx}, Y = ${ry}`;
            return;
          }
          validFeatures.push({ type: "Feature", properties: { ...rec }, geometry: { type: "Point", coordinates: [out[0], out[1]] } });
        }
      });

      const numericTotal = validFeatures.length + badRangeCount;
      const looksLikeDegProblem = !isDeg && numericTotal > 0 && allLookLikeDeg;

      if (!skipValidation && (badRangeCount > 0 || looksLikeDegProblem)) {
        const parts = [];
        if (badRangeCount > 0) {
          if (isDeg) {
            parts.push(`${badRangeCount === numericTotal ? "All " + badRangeCount : badRangeCount} of ${numericTotal} rows are outside the range for latitude and longitude. The first is ${firstBadEx}. These look like meters or feet, so choose a projected coordinate system such as a UTM zone.`);
          } else {
            parts.push(`${badRangeCount === numericTotal ? "All " + badRangeCount : badRangeCount} of ${numericTotal} rows do not land on a real place on Earth in ${getCrsDisplayName(srcCrs)}. The first is ${firstBadEx}. Check that your X/Y columns and coordinate system match.`);
          }
        } else if (looksLikeDegProblem) {
          parts.push(`All ${numericTotal} rows have X within ±180 and Y within ±90, which look like latitude and longitude degrees rather than ${getCrsDisplayName(srcCrs)}. Choose WGS 84 (EPSG:4326) if these are degrees.`);
        }
        if (badNumCount > 0) {
          parts.push(`${badNumCount} row${badNumCount === 1 ? "" : "s"} had blank or non-numeric coordinates.`);
        }
        if (validFeatures.length === 0) {
          parts.push("No valid rows are left to import.");
        }
        if (csvImportAnywayBtn) csvImportAnywayBtn.disabled = validFeatures.length === 0;
        if (csvWarnText) csvWarnText.textContent = parts.join(" ");
        csvWarnBox?.classList.remove("hidden");
        return;
      }

      if (validFeatures.length === 0) {
        if (csvImportAnywayBtn) csvImportAnywayBtn.disabled = true;
        if (csvWarnText) csvWarnText.textContent = "No valid rows are left to import. Check your column choices and coordinate system.";
        csvWarnBox?.classList.remove("hidden");
        return;
      }

      hideCsvWarn();
      pushUndo();
      const l = createLayer(pendingCsv.name, "point", { type: "FeatureCollection", features: validFeatures });
      document.getElementById("csv-modal").classList.remove("open");
      pendingCsv = null;
      refreshAll();
      const skippedTotal = badNumCount + badRangeCount;
      const skipNote = skippedTotal > 0 ? ` (${skippedTotal} skipped)` : "";
      const note = `Imported ${validFeatures.length} point${validFeatures.length === 1 ? "" : "s"} into ${l.name}${skipNote}.`;
      setStatus(note);
      if (resolveCsvWait) { const r = resolveCsvWait; resolveCsvWait = null; r({ layer: l, note }); } // importDataFiles() zooms at the end
    }
    document.getElementById("btn-confirm-csv").addEventListener("click", () => executeCsvImport(false));
    document.getElementById("btn-csv-import-anyway")?.addEventListener("click", () => executeCsvImport(true));

    const rasterInfoModal = document.getElementById("raster-info-modal");
    // Change 6: Resizable left panel & attribute table (persisted in localStorage, not in project file)
    (function wireResizers() {
      const sb = document.querySelector(".sidebar");
      const sbHandle = document.getElementById("sidebar-resizer");
      const drawer = document.getElementById("attr-drawer");
      const tbHandle = document.getElementById("table-resizer");
      const SB_KEY = "starlight_gis_sidebar_w";
      const TB_KEY = "starlight_gis_table_h";
      const clampSb = (w) => Math.max(240, Math.min(600, window.innerWidth - 320, Math.round(w)));
      const clampTb = (h) => Math.max(120, Math.min(Math.round(window.innerHeight * 0.7), Math.round(h)));

      if (sb && sbHandle) {
        const savedSb = Number(localStorage.getItem(SB_KEY));
        if (Number.isFinite(savedSb) && savedSb >= 240) {
          const w = clampSb(savedSb);
          sb.style.width = w + "px";
          sbHandle.setAttribute("aria-valuenow", String(w));
        }
        const applySb = (w) => {
          const cw = clampSb(w);
          sb.style.width = cw + "px";
          sbHandle.setAttribute("aria-valuenow", String(cw));
          localStorage.setItem(SB_KEY, String(cw));
          map?.resize();
        };
        sbHandle.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          sbHandle.setPointerCapture?.(e.pointerId);
          sbHandle.classList.add("dragging");
          const onMove = (ev) => applySb(ev.clientX);
          const onUp = () => {
            sbHandle.classList.remove("dragging");
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
          };
          window.addEventListener("pointermove", onMove);
          window.addEventListener("pointerup", onUp);
        });
        sbHandle.addEventListener("dblclick", () => {
          sb.style.width = "";
          localStorage.removeItem(SB_KEY);
          map?.resize();
        });
        sbHandle.addEventListener("keydown", (e) => {
          const step = e.shiftKey ? 48 : 16;
          if (e.key === "ArrowRight") { e.preventDefault(); applySb(sb.getBoundingClientRect().width + step); }
          else if (e.key === "ArrowLeft") { e.preventDefault(); applySb(sb.getBoundingClientRect().width - step); }
        });
      }

      if (drawer && tbHandle) {
        const savedTb = Number(localStorage.getItem(TB_KEY));
        if (Number.isFinite(savedTb) && savedTb >= 120) {
          const h = clampTb(savedTb);
          drawer.style.height = h + "px";
          tbHandle.setAttribute("aria-valuenow", String(h));
        }
        const applyTb = (h) => {
          const ch = clampTb(h);
          drawer.style.height = ch + "px";
          tbHandle.setAttribute("aria-valuenow", String(ch));
          localStorage.setItem(TB_KEY, String(ch));
          map?.resize();
        };
        tbHandle.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          tbHandle.setPointerCapture?.(e.pointerId);
          tbHandle.classList.add("dragging");
          const startY = e.clientY;
          const startH = drawer.getBoundingClientRect().height;
          const onMove = (ev) => applyTb(startH + (startY - ev.clientY));
          const onUp = () => {
            tbHandle.classList.remove("dragging");
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
          };
          window.addEventListener("pointermove", onMove);
          window.addEventListener("pointerup", onUp);
        });
        tbHandle.addEventListener("dblclick", () => {
          drawer.style.height = "";
          localStorage.removeItem(TB_KEY);
          map?.resize();
        });
        tbHandle.addEventListener("keydown", (e) => {
          const step = e.shiftKey ? 48 : 16;
          if (e.key === "ArrowUp") { e.preventDefault(); applyTb(drawer.getBoundingClientRect().height + step); }
          else if (e.key === "ArrowDown") { e.preventDefault(); applyTb(drawer.getBoundingClientRect().height - step); }
        });
      }

      window.addEventListener("resize", () => {
        if (sb && sb.style.width) sb.style.width = clampSb(parseFloat(sb.style.width)) + "px";
        if (drawer && drawer.style.height) drawer.style.height = clampTb(parseFloat(drawer.style.height)) + "px";
      });
    })();
    syncCoordFormatVisibility();

    document.getElementById("btn-close-raster-info")?.addEventListener("click", () => {
      rasterInfoModal?.classList.remove("open");
    });
    rasterInfoModal?.addEventListener("click", (e) => {
      if (e.target === rasterInfoModal) rasterInfoModal.classList.remove("open");
    });

    function makeDraggable(el, handle, storageKey) {
      if (!el || !handle) return;
      try {
        const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
        if (saved && typeof saved.left === "number" && typeof saved.top === "number") {
          el.style.left = saved.left + "px";
          el.style.top = saved.top + "px";
          el.style.right = "auto";
          el.style.transform = "none";
        }
      } catch (_) {}

      let dragging = false;
      let startX = 0, startY = 0, origLeft = 0, origTop = 0;

      handle.addEventListener("pointerdown", (e) => {
        if (e.target.closest("button, input, select")) return;
        dragging = true;
        const parentRect = el.parentElement.getBoundingClientRect();
        const rect = el.getBoundingClientRect();
        origLeft = rect.left - parentRect.left;
        origTop = rect.top - parentRect.top;
        el.style.left = origLeft + "px";
        el.style.top = origTop + "px";
        el.style.right = "auto";
        el.style.transform = "none";
        startX = e.clientX;
        startY = e.clientY;
        handle.setPointerCapture(e.pointerId);
      });

      handle.addEventListener("pointermove", (e) => {
        if (!dragging) return;
        const parentRect = el.parentElement.getBoundingClientRect();
        const maxLeft = Math.max(0, parentRect.width - el.offsetWidth);
        const maxTop = Math.max(0, parentRect.height - el.offsetHeight);
        const nextLeft = Math.max(0, Math.min(maxLeft, origLeft + (e.clientX - startX)));
        const nextTop = Math.max(0, Math.min(maxTop, origTop + (e.clientY - startY)));
        el.style.left = nextLeft + "px";
        el.style.top = nextTop + "px";
      });

      const stopDrag = () => {
        if (!dragging) return;
        dragging = false;
        try {
          localStorage.setItem(storageKey, JSON.stringify({
            left: parseFloat(el.style.left) || 0,
            top: parseFloat(el.style.top) || 0
          }));
        } catch (_) {}
      };
      handle.addEventListener("pointerup", stopDrag);
      handle.addEventListener("pointercancel", stopDrag);
    }

    makeDraggable(document.getElementById("draw-helper"), document.getElementById("draw-helper"), "sl_pos_draw_helper");
    makeDraggable(document.getElementById("inspector-card"), document.querySelector("#inspector-card .panel-section-head"), "sl_pos_inspector");

    const workspaceEl = document.querySelector(".workspace");
    const setSidebarCollapsed = (collapsed) => {
      if (!workspaceEl) return;
      workspaceEl.classList.toggle("sidebar-collapsed", !!collapsed);
      try { localStorage.setItem("sl_sidebar_collapsed", collapsed ? "1" : "0"); } catch (_) {}
      requestAnimationFrame(() => map?.resize());
    };
    document.getElementById("btn-collapse-sidebar")?.addEventListener("click", () => setSidebarCollapsed(true));
    document.getElementById("btn-expand-sidebar")?.addEventListener("click", () => setSidebarCollapsed(false));
    try {
      if (localStorage.getItem("sl_sidebar_collapsed") === "1") setSidebarCollapsed(true);
    } catch (_) {}

    setProjectLoaded(false);
    renderProjectInfoBar();
    renderLayerList();
    renderStylePanel();
    renderAttributeTable();
    setTool("pan");
    updateUndoButtons();
    if (map) {
      if (map.getStyle()) {
        syncMapLayers();
      }
      map.once("load", syncMapLayers);

      let tileLoadTimer = null;
      const finishTileStatus = () => {
        clearTimeout(tileLoadTimer);
        if (document.getElementById("status-msg")?.textContent === "Loading map tiles…") {
          setStatus("Ready", { persist: true });
        }
      };
      map.on("dataloading", () => {
        if (map.areTilesLoaded()) return;
        const cur = document.getElementById("status-msg")?.textContent || "";
        if (/^(Importing|Opening|Decrypting) /i.test(cur)) return;
        clearTimeout(tileLoadTimer);
        tileLoadTimer = setTimeout(() => {
          if (!map.areTilesLoaded()) setStatus("Loading map tiles…", { persist: true });
        }, 180);
      });
      map.on("idle", finishTileStatus);
      map.on("sourcedata", () => {
        if (map.areTilesLoaded()) finishTileStatus();
      });
      map.on("moveend", () => {
        if (hasUserEdited) scheduleAutosave(false);
      });
    }

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flushAutosaveToCache();
    });
    window.addEventListener("pagehide", flushAutosaveToCache);

    (async function checkStartupState() {
      const [draft, lastSaved] = await Promise.all([idbGetDraft(), idbGetLastSaved()]);
      const hasDraft = !!(draft && draft.hasUnsavedWork && draft.payload && Array.isArray(draft.payload.layers));
      const hasLastSaved = !!(lastSaved && lastSaved.payload && Array.isArray(lastSaved.payload.layers));

      if (!hasDraft && !hasLastSaved) {
        welcomeModal?.classList.add("open");
        return;
      }

      const modal = document.getElementById("autosave-recovery-modal");
      const titleEl = document.getElementById("autosave-modal-title");
      const subEl = document.getElementById("autosave-modal-sub");
      const metaEl = document.getElementById("autosave-recovery-meta");
      const btnResume = document.getElementById("btn-autosave-resume");
      const btnResumeSaved = document.getElementById("btn-autosave-resume-saved");
      const btnSave = document.getElementById("btn-autosave-save");
      const btnOpenFile = document.getElementById("btn-autosave-open-file");
      const btnNew = document.getElementById("btn-autosave-new");
      const btnClose = document.getElementById("btn-autosave-close");
      if (!modal) return;

      if (titleEl) {
        titleEl.textContent = hasDraft ? "Resume Unsaved Work?" : "Welcome Back";
      }
      if (subEl) {
        subEl.textContent = hasDraft
          ? "You have unsaved work in the browser cache. Resume it, open your last saved project, or start fresh."
          : "Pick up where you left off with your most recent project, open another file, or start a new one.";
      }

      if (metaEl) {
        const parts = [];
        if (hasDraft) {
          const when = draft.savedAt ? new Date(draft.savedAt).toLocaleString() : "recently";
          const name = draft.projectName || draft.payload?.projectName || "Untitled Project";
          parts.push(`<div><strong>Unsaved Cache:</strong> ${escHtml(name)} (${draft.layerCount ?? draft.payload.layers.length} layer(s), ${draft.featureCount ?? 0} feature(s)) · ${escHtml(when)}</div>`);
        }
        if (hasLastSaved) {
          const when = lastSaved.savedAt ? new Date(lastSaved.savedAt).toLocaleString() : "recently";
          const label = lastSaved.fileName ? `${lastSaved.projectName || "Project"} (${lastSaved.fileName})` : (lastSaved.projectName || "Saved Project");
          parts.push(`<div><strong>Last Saved:</strong> ${escHtml(label)} · ${escHtml(when)}</div>`);
        }
        metaEl.innerHTML = parts.join("");
      }

      btnResume?.classList.toggle("hidden", !hasDraft);
      btnSave?.classList.toggle("hidden", !hasDraft);
      if (btnResumeSaved) {
        btnResumeSaved.classList.toggle("hidden", !hasLastSaved);
        btnResumeSaved.classList.toggle("primary", !hasDraft && hasLastSaved);
        if (hasLastSaved) {
          const label = lastSaved.fileName || lastSaved.projectName || "Saved Project";
          btnResumeSaved.textContent = `Resume Saved: ${label}`;
        }
      }

      modal.classList.add("open");

      if (btnResume) {
        btnResume.onclick = () => {
          try {
            applyProjectData(draft.payload, draft.fileName || draft.projectName);
            currentFileHandle = draft.fileHandle || null;
            currentFileLastModified = draft.fileLastModified || 0;
            currentFileName = draft.fileName || null;
            hasUserEdited = true;
            isDirty = false;
            hasUnsavedFileChanges = true;
            unsavedSinceAt = draft.savedAt || Date.now();
            lastFileSavedAt = lastSaved?.savedAt || 0;
            renderProjectInfoBar();
            modal.classList.remove("open");
            setStatus("Resumed unsaved work from browser cache");
            checkSaveReminder();
          } catch (err) {
            alert("Could not resume cached project: " + err.message);
          }
        };
      }

      if (btnResumeSaved) {
        btnResumeSaved.onclick = async () => {
          try {
            applyProjectData(lastSaved.payload, lastSaved.fileName || lastSaved.projectName);
            currentFileHandle = lastSaved.fileHandle || null;
            currentFileLastModified = lastSaved.fileLastModified || 0;
            currentFileName = lastSaved.fileName || null;
            hasUserEdited = false;
            isDirty = false;
            hasUnsavedFileChanges = false;
            unsavedSinceAt = 0;
            lastFileSavedAt = lastSaved.savedAt || Date.now();
            renderProjectInfoBar();
            await idbClearDraft();
            modal.classList.remove("open");
            setStatus(`Resumed ${lastSaved.fileName || lastSaved.projectName || "saved project"}`);
          } catch (err) {
            alert("Could not resume saved project: " + err.message);
          }
        };
      }

      if (btnSave) {
        btnSave.onclick = async () => {
          const jsonText = JSON.stringify(draft.payload);
          const suggested = draft.fileName || "starlight-recovered.slgis";
          if (typeof window.showSaveFilePicker === "function") {
            try {
              const handle = await window.showSaveFilePicker({
                suggestedName: suggested,
                types: [
                  { description: "Starlight GIS Project (.slgis)", accept: { "application/json": [".slgis"] } }
                ]
              });
              const writable = await handle.createWritable();
              await writable.write(jsonText);
              await writable.close();
              let lm = Date.now();
              try { lm = (await handle.getFile()).lastModified || lm; } catch (_) {}
              try {
                applyProjectData(draft.payload, handle.name);
              } catch (err) { // the file is saved, but this version can't open it
                alert("Could not resume cached project: " + err.message);
                return;
              }
              setCurrentFileHandle(handle, handle.name, lm);
              hasUserEdited = false;
              isDirty = false;
              hasUnsavedFileChanges = false;
              renderProjectInfoBar();
              await idbClearDraft();
              persistLastSavedSnapshot(handle.name, draft.payload);
              modal.classList.remove("open");
              setStatus(`Saved ${handle.name}`);
              return;
            } catch (err) {
              if (err && err.name === "AbortError") return;
            }
          }
          const blob = new Blob([jsonText], { type: "application/json" });
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = /\.(slgis|json)$/i.test(suggested) ? suggested : `${suggested}.slgis`;
          a.click();
          try {
            applyProjectData(draft.payload, a.download);
          } catch (err) {
            alert("Could not resume cached project: " + err.message);
            return;
          }
          currentFileHandle = null;
          currentFileName = a.download;
          hasUserEdited = false;
          isDirty = false;
          hasUnsavedFileChanges = false;
          await idbClearDraft();
          persistLastSavedSnapshot(a.download, draft.payload);
          modal.classList.remove("open");
          setStatus(`Saved ${a.download}`);
        };
      }

      if (btnOpenFile) {
        btnOpenFile.onclick = () => {
          modal.classList.remove("open");
          document.getElementById("btn-open-project")?.click();
        };
      }

      if (btnNew) {
        btnNew.onclick = () => {
          modal.classList.remove("open");
          openNewProjectModal();
        };
      }

      if (btnClose) {
        btnClose.onclick = () => {
          modal.classList.remove("open");
        };
      }
    })();
  }

  window.__StarlightCore = {
    getMap: () => map,
    finishActiveEdit,
    hasUnsavedChanges: () => hasLoadedProject && hasUnsavedFileChanges,
    hasOpenProject: () => hasLoadedProject,
    state,
    BASEMAPS,
    COLOR_RAMPS,
    RAMP_LABELS,
    CATEGORY_PALETTE,
    uid,
    clone,
    escHtml,
    setStatus,
    getActiveLayer,
    pushUndo,
    updateUndoButtons,
    refreshAll,
    syncMapLayers,
    syncHighlightOverlay,
    renderLayerList,
    renderStylePanel,
    renderAttributeTable,
    showInspector,
    selectFeature,
    computeAzimuthDeg,
    formatQuadrantBearing,
    formatDMS,
    parseTypedCoords,
    zoomToLayer,
    setTool,
    setBasemap,
    getCartoApiKey,
    getEsriApiKey,
    syncEsriBasemapVisibility,
    getLayerFields,
    getVisibleFeatures,
    isLayerFiltered,
    getLayerFeaturesForAnalysis,
    createLayer,
    computePaint,
    hexToRgb,
    hexToRgba,
    sampleRampColor,
    sampleRampColors,
    mapValueWithMidpoint,
    evaluateAttributeConditions,
    matchesLayerFilter,
    computeClassBreaks,
    parseCsv,
    findSelectedFeatureAndLayer,
    setLayerSelection,
    pruneHiddenSelection,
    updateMultiNav,
    syncSelectButtonLabel,
    getMultiSelectIds: () => multiSelectIds,
    setMultiSelectIds: (ids) => { multiSelectIds = ids; },
    getMultiSelectIdx: () => multiSelectIdx,
    setMultiSelectIdx: (i) => { multiSelectIdx = i; },
    BUILTIN_CRS,
    getAllCrs,
    findCrsEntry,
    getCrsUnits,
    formatUnitLabel,
    getCrsDisplayName,
    formatLegendNumbers,
    formatRangeText,
    findSnapTarget,
    updateSnapIndicator,
    hideSnapIndicator,
    confirmFieldOverwrite,
    drawPointSymbol,
    legendSymbolHtml,
    validateProj4Def,
    syncAllCrsDropdowns,
    registerCustomCrsList,
    clearCustomCrsDefs,
    openManageCrsModal: () => document.querySelector(".btn-open-crs-manager")?.click(),
    openUtmZoneModal: (targetSelect, onApply) => { if (typeof window.__slOpenUtmZoneModal === "function") window.__slOpenUtmZoneModal(targetSelect, onApply); },
    float32ToBase64,
    base64ToFloat32,
    snapshotStateForUndo,
    parseCustomBreaks,
    computeRasterClassBreaks,
    getRasterUniqueValues,
    computeBandStats,
    computeAutoStretch,
    getRasterBands,
    getBandById,
    getActiveBand,
    rasterIsRgb,
    defaultRgbShow,
    parseLayerBandValue,
    getRasterBandLabel,
    getRasterBandMenuItems,
    rasterFrom,
    buildProjectPayload,
    applyProjectData,
    hasLoadedProject: () => hasLoadedProject,
    applyGisSyncRevisions,
    stripGisMeta,
    escHtml,
    setCurrentFileHandle,
    markProjectSaved,
    scheduleAutosave,
    registerProHooks
  };


  window.StarlightGISPreview = {
    init,
    onLockStateChange
  };
})();
