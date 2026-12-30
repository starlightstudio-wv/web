/**
 * Starlight EDU — Shared Block & Part Type Registry (edu-blocks.js)
 *
 * Published later at /shared/edu-blocks.js.
 * Loaded by Starlight Educator, Projector, and Starlight Live before edu-screens.js.
 * One list of Show types (showTypes) and one list of Ask part kinds (partKinds).
 * All text is set with textContent only (no HTML, no Markdown).
 * © 2026 Jeff Groff. All rights reserved. Licensed exclusively to Starlight Studio.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    const math = require("./edu-math.js");
    const proto = require("./edu-protocol.js");
    module.exports = factory(math, proto);
  } else {
    root.StarlightEduBlocks = factory(root.StarlightEduMath, root.StarlightEduProtocol);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (EduMath, EduProtocol) {
  "use strict";

  const LIMITS = {
    maxScreens: 30,
    maxBlocksPerScreen: 8,
    maxPartsPerAsk: 8,
    maxTries: 10,
    maxTextChars: 2000,
    maxShortTextChars: 500,
    maxChoiceOptions: 8,
    minChoiceOptions: 2,
    maxVars: 6,
    maxAltChars: 200,
    maxCaptionChars: 200,
    maxLessonTitleChars: 120,
    maxPoints: 1000,
  };

  const PART_A_NAME_RE = /^part[A-H]$/;

  function clone(val) {
    return val === undefined ? undefined : JSON.parse(JSON.stringify(val));
  }

  function makeId(prefix) {
    if (typeof globalThis !== "undefined" && globalThis.crypto && typeof globalThis.crypto.getRandomValues === "function") {
      const b = new Uint8Array(6);
      globalThis.crypto.getRandomValues(b);
      let hex = "";
      for (let i = 0; i < b.length; i++) hex += b[i].toString(16).padStart(2, "0");
      return (prefix || "id_") + hex;
    }
    return (prefix || "id_") + Math.random().toString(36).slice(2, 10);
  }

  function copyUnknownKeys(raw, target, knownKeys) {
    if (!raw || typeof raw !== "object") return target;
    const keys = Object.keys(raw);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (!Object.prototype.hasOwnProperty.call(knownKeys, k)) {
        target[k] = clone(raw[k]);
      }
    }
    return target;
  }

  function makeKeySet(arr) {
    const out = Object.create(null);
    for (let i = 0; i < arr.length; i++) out[arr[i]] = true;
    return out;
  }

  function partLabel(index) {
    const idx = Math.max(0, Number(index) || 0);
    return "Part " + String.fromCharCode(65 + idx);
  }

  function partRefName(index) {
    const idx = Math.max(0, Math.min(7, Number(index) || 0));
    return "part" + String.fromCharCode(65 + idx);
  }

  function partIndexFromRef(name) {
    if (typeof name !== "string" || !PART_A_NAME_RE.test(name)) return -1;
    return name.charCodeAt(4) - 65;
  }

  function normalizeTextSize(size) {
    if (size === "large" || size === "xlarge") return size;
    return "standard";
  }

  function getFormulaPartRefs(formula) {
    if (typeof formula !== "string" || !formula.trim()) return [];
    let tree;
    try {
      tree = EduMath.parse(formula);
    } catch {
      return [];
    }
    const used = EduMath.names(tree);
    const out = [];
    for (let i = 0; i < used.length; i++) {
      const idx = partIndexFromRef(used[i]);
      if (idx >= 0) out.push({ name: used[i], index: idx });
    }
    return out;
  }

  // The correct answers to the Number parts before this one, as partA, partB, and so on.
  function earlierPartValues(parts, index, values) {
    const out = Object.create(null);
    const list = Array.isArray(parts) ? parts : [];
    for (let i = 0; i < index && i < list.length; i++) {
      const p = list[i];
      if (!p || p.kind !== "number" || !p.answer || !p.answer.formula) continue;
      try {
        const v = EduMath.evaluate(EduMath.parse(String(p.answer.formula)), Object.assign({}, values, out), {
          angles: p.answer.angles === "rad" ? "rad" : "deg",
        });
        if (Number.isFinite(v)) out[partRefName(i)] = v;
      } catch {}
    }
    return out;
  }

  // Everything grade() needs besides the answer. `earlier` is the student's own earlier answers, by part id.
  // One with a unit the part doesn't accept is left out, so it gets no follow-through.
  function gradeContext(parts, part, values, earlier) {
    const list = Array.isArray(parts) ? parts : [];
    const index = list.findIndex((p) => p && part && p.id === part.id);
    const studentPartValues = Object.create(null);
    for (let i = 0; i < index; i++) {
      const p = list[i];
      const a = p && p.kind === "number" && earlier && Object.prototype.hasOwnProperty.call(earlier, p.id) ? earlier[p.id] : null;
      if (!a || a.value == null || a.value === "" || !Number.isFinite(Number(a.value))) continue;
      const units = p.answer && Array.isArray(p.answer.units) ? p.answer.units.filter(Boolean) : [];
      if (units.length === 0 || units.indexOf(String(a.unit || "")) !== -1) studentPartValues[partRefName(i)] = Number(a.value);
    }
    return { correctPartValues: earlierPartValues(list, index, values), studentPartValues };
  }

  // Moves, duplicates, or removes a part, and keeps every formula pointing at the same parts.
  function updateFormulaPartRefs(parts, action) {
    const list = clone(Array.isArray(parts) ? parts : []);
    const kind = action && action.type;
    const fromIdx = action && Number.isInteger(action.from) ? action.from : -1;
    const toIdx = action && Number.isInteger(action.to) ? action.to : fromIdx;

    if (fromIdx < 0 || fromIdx >= list.length) {
      return { ok: false, error: "Invalid part position." };
    }

    const order = list.map((_, i) => i);

    if (kind === "remove") {
      if (list.length <= 1) {
        return { ok: false, error: "A question needs at least one part." };
      }
      for (let i = 0; i < list.length; i++) {
        if (i === fromIdx) continue;
        const p = list[i];
        if (!p || p.kind !== "number" || !p.answer || typeof p.answer.formula !== "string") continue;
        const refs = getFormulaPartRefs(p.answer.formula);
        if (refs.some((r) => r.index === fromIdx)) {
          return {
            ok: false,
            error: partLabel(i) + " uses " + partLabel(fromIdx) + ". Change " + partLabel(i) + "'s formula before removing " + partLabel(fromIdx) + ".",
          };
        }
      }
      order.splice(fromIdx, 1);
      list.splice(fromIdx, 1);
    } else if (kind === "move") {
      if (toIdx < 0 || toIdx >= list.length) {
        return { ok: false, error: "Can't move that part further." };
      }
      if (fromIdx === toIdx) return { ok: true, parts: list };
      const [movedOrig] = order.splice(fromIdx, 1);
      order.splice(toIdx, 0, movedOrig);
      const [movedPart] = list.splice(fromIdx, 1);
      list.splice(toIdx, 0, movedPart);

      const origToNew = Object.create(null);
      for (let newIdx = 0; newIdx < order.length; newIdx++) {
        origToNew[order[newIdx]] = newIdx;
      }
      for (let newIdx = 0; newIdx < list.length; newIdx++) {
        const p = list[newIdx];
        if (!p || p.kind !== "number" || !p.answer || typeof p.answer.formula !== "string") continue;
        const refs = getFormulaPartRefs(p.answer.formula);
        for (let r = 0; r < refs.length; r++) {
          const depOrig = refs[r].index;
          if (!Object.prototype.hasOwnProperty.call(origToNew, depOrig)) continue;
          const depNew = origToNew[depOrig];
          if (depNew >= newIdx) {
            const origUser = order[newIdx];
            if (origUser === fromIdx && toIdx < fromIdx) {
              return {
                ok: false,
                error: "Can't move " + partLabel(fromIdx) + " above " + partLabel(depOrig) + ", because it uses " + partLabel(depOrig) + ".",
              };
            }
            return {
              ok: false,
              error: partLabel(origUser) + " uses " + partLabel(depOrig) + ", so " + partLabel(depOrig) + " must stay above " + partLabel(origUser) + ".",
            };
          }
        }
      }
    } else if (kind === "duplicate") {
      if (list.length >= LIMITS.maxPartsPerAsk) {
        return { ok: false, error: "A question can have at most " + LIMITS.maxPartsPerAsk + " parts." };
      }
      const dup = clone(list[fromIdx]);
      dup.id = makeId("part_");
      order.splice(fromIdx + 1, 0, -1);
      list.splice(fromIdx + 1, 0, dup);
    } else {
      return { ok: false, error: "Unknown part action." };
    }

    const remap = Object.create(null);
    for (let newIdx = 0; newIdx < order.length; newIdx++) {
      const origIdx = order[newIdx];
      if (origIdx >= 0 && origIdx !== newIdx) {
        remap[partRefName(origIdx)] = partRefName(newIdx);
      }
    }

    if (Object.keys(remap).length > 0) {
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        if (!p || p.kind !== "number" || !p.answer || typeof p.answer.formula !== "string" || !p.answer.formula.trim()) continue;
        // Only the names change, so the rest of the formula stays the way the teacher typed it.
        p.answer.formula = p.answer.formula.replace(/\b[A-Za-z]\w*/g, (name) => remap[name] || name);
      }
    }

    return { ok: true, parts: list };
  }

  function lessonTabLabel(tabKey, gradeLevel) {
    const key = String(tabKey || "").trim().toLowerCase();
    const gl = String(gradeLevel || "").trim().toLowerCase().replace(/\u2013|\u2014/g, "-").replace(/\s+/g, "");
    const isK5 = /^(k-?[1-5]|k-?5|1-?5|2-?5|3-?5|4-?5|elementary|grade[sk]?[1-5])$/.test(gl);
    if (isK5) {
      if (key === "lesson") return "Learn";
      if (key === "explore") return "Play";
      if (key === "lab") return "Experiment";
      if (key === "quiz") return "Challenge";
    } else {
      if (key === "lesson") return "Learn";
      if (key === "explore") return "Explore";
      if (key === "lab") return "Lab";
      if (key === "quiz") return "Quiz";
    }
    return "";
  }

  function isJpegHeader(bytes) {
    if (!bytes || bytes.length < 3) return false;
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }

  function isPdfHeader(bytes) {
    if (!bytes || bytes.length < 5) return false;
    return (
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46 &&
      bytes[4] === 0x2d
    );
  }

  function appendMultilineText(el, text) {
    const lines = String(text || "").split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (i > 0) el.appendChild(document.createElement("br"));
      el.appendChild(document.createTextNode(lines[i]));
    }
  }

  function roundDisplay(num, decimals) {
    if (!Number.isFinite(num)) return num;
    const dec = Number.isInteger(decimals) && decimals >= 0 && decimals <= 6 ? decimals : 2;
    const f = Math.pow(10, dec);
    return Math.round(num * f) / f;
  }

  const SUPERSCRIPT_MAP = {
    "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4",
    "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9",
    "⁻": "-", "⁺": "+"
  };

  function normalizeSuperscripts(s) {
    return String(s || "").replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]/g, (ch) => SUPERSCRIPT_MAP[ch] || ch);
  }

  function normalizeUnitKey(u) {
    return normalizeSuperscripts(String(u || "").trim())
      .replace(/\^/g, "")
      .replace(/[·•*-]/g, "*")
      .replace(/\s*([/*])\s*/g, "$1")
      .replace(/\s+/g, " ");
  }

  function parseNumberAnswer(text, units) {
    const raw = String(text == null ? "" : text).trim();
    if (!raw) return { ok: false, error: "Please type a valid number." };
    // Reject hex/binary/octal literals such as 0x10.
    if (/^[+\u2212-]?0[xXbBoO]/.test(raw)) {
      return { ok: false, error: "Please type a valid number." };
    }
    const normalized = raw.replace(/\u2212/g, "-");
    // Match leading number with optional thousands commas, e-notation, or x/× 10^n notation.
    const numMatch = normalized.match(
      /^([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?|[+-]?\.\d+)(?:(?:[eE][+-]?\d+)|(?:\s*[xX×*]\s*10(?:\^?[+-]?\d+|[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+)))?/
    );
    if (!numMatch) return { ok: false, error: "Please type a valid number." };
    const numToken = numMatch[0];
    const rest = normalized.slice(numToken.length).trim();
    // Reject comma-as-decimal like "1,5" or trailing malformed comma groups.
    if (/^,\d/.test(rest)) {
      return { ok: false, error: "Please type a valid number." };
    }
    const jsNumStr = numToken.replace(/,/g, "");
    const sciMatch = jsNumStr.match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*[xX×*]\s*10(?:\^?([+-]?\d+)|([⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+))$/);
    let num;
    if (sciMatch) {
      const mant = Number(sciMatch[1]);
      const expStr = sciMatch[2] !== undefined ? sciMatch[2] : normalizeSuperscripts(sciMatch[3]);
      const exp = Number(expStr);
      if (!Number.isFinite(mant) || !Number.isFinite(exp)) {
        return { ok: false, error: "Please type a valid number." };
      }
      num = mant * Math.pow(10, exp);
    } else {
      num = Number(jsNumStr);
    }
    if (!Number.isFinite(num)) return { ok: false, error: "Please type a valid number." };
    if (!rest) {
      return { ok: true, value: num, unit: null, rawUnit: "" };
    }
    const allowed = Array.isArray(units) ? units.map((u) => String(u || "").trim()).filter(Boolean) : [];
    const normRest = normalizeUnitKey(rest);
    let matched = null;
    for (let i = 0; i < allowed.length; i++) {
      if (normalizeUnitKey(allowed[i]) === normRest) {
        matched = allowed[i];
        break;
      }
    }
    if (matched !== null) {
      return { ok: true, value: num, unit: matched, rawUnit: rest };
    }
    return {
      ok: false,
      value: num,
      unit: null,
      rawUnit: rest,
      error: allowed.length > 1
        ? "Type just the number, and choose a unit from the menu."
        : (allowed.length === 1 ? "Type just the number. The unit is already there." : "Type just the number."),
    };
  }

  function cutNearWordBoundary(text, maxLen) {
    const clean = String(text || "").replace(/\s+/g, " ").trim();
    if (!clean) return "";
    const limit = maxLen || 40;
    if (clean.length <= limit) return clean;
    const slice = clean.slice(0, limit);
    const lastSpace = slice.lastIndexOf(" ");
    const cut = lastSpace >= 12 ? slice.slice(0, lastSpace) : slice;
    return cut.replace(/[,;:–—\-]+$/, "").trim() + "…";
  }

  function extractFirstTextFromShowList(list) {
    const arr = Array.isArray(list) ? list : [];
    for (let i = 0; i < arr.length; i++) {
      const b = arr[i];
      if (b && b.type === "text" && typeof b.text === "string" && b.text.trim()) {
        return b.text.trim();
      }
    }
    return "";
  }

  function screenLabel(deckScreen, index) {
    const fallback = "Screen " + ((Number.isInteger(index) ? index : 0) + 1);
    if (!deckScreen || typeof deckScreen !== "object") return fallback;
    const title = typeof deckScreen.title === "string" ? deckScreen.title.trim() : "";
    if (title) return title;
    const blocks = Array.isArray(deckScreen.blocks) ? deckScreen.blocks : [];
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (!b || b.type !== "ask") continue;
      const parts = Array.isArray(b.parts) ? b.parts : [];
      for (let j = 0; j < parts.length; j++) {
        const t = extractFirstTextFromShowList(parts[j] && parts[j].prompt);
        if (t) return cutNearWordBoundary(t, 40);
      }
      const introText = extractFirstTextFromShowList(b.intro);
      if (introText) return cutNearWordBoundary(introText, 40);
    }
    const textBlock = extractFirstTextFromShowList(blocks);
    if (textBlock) return cutNearWordBoundary(textBlock, 40);
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b && b.type === "page" && typeof b.title === "string" && b.title.trim()) {
        return cutNearWordBoundary(b.title.trim(), 40);
      }
    }
    return fallback;
  }

  function decimalsOfStep(step) {
    const str = String(step);
    const eIdx = str.search(/[eE]/);
    if (eIdx !== -1) {
      const mant = str.slice(0, eIdx);
      const exp = Number(str.slice(eIdx + 1));
      const dot = mant.indexOf(".");
      const frac = dot === -1 ? 0 : mant.length - dot - 1;
      return Math.min(6, Math.max(0, frac - exp));
    }
    const dot = str.indexOf(".");
    return dot === -1 ? 0 : Math.min(6, str.length - dot - 1);
  }

  // ---- Show block type definitions ----
  const TEXT_KNOWN_KEYS = makeKeySet(["type", "id", "text", "readAloud"]);
  const PIC_KNOWN_KEYS = makeKeySet(["type", "id", "part", "decorative", "alt", "caption", "w", "h"]);
  const PAGE_KNOWN_KEYS = makeKeySet(["type", "id", "path", "title", "tab"]);

  const showTypes = {
    text: {
      type: "text",
      label: "Text",
      idPrefix: "txt",
      describesItself: true,
      allowInAsk: true,
      onePerScreen: false,
      secretKeys: [],
      defaults: { text: "", readAloud: false },
      limits: { maxChars: LIMITS.maxTextChars },
      clean(raw) {
        const src = raw && typeof raw === "object" ? raw : {};
        const text = String(src.text == null ? "" : src.text);
        if (text.length > LIMITS.maxTextChars) {
          throw new Error("Text blocks can be at most " + LIMITS.maxTextChars + " characters.");
        }
        const out = {
          type: "text",
          id: typeof src.id === "string" && src.id.trim() ? src.id.trim() : makeId("blk_"),
          text,
          readAloud: Boolean(src.readAloud),
        };
        return copyUnknownKeys(src, out, TEXT_KNOWN_KEYS);
      },
      toStudent(block) {
        const src = block && typeof block === "object" ? block : {};
        return {
          type: "text",
          id: String(src.id || ""),
          text: String(src.text == null ? "" : src.text),
          readAloud: Boolean(src.readAloud),
        };
      },
      buildPayload(block) {
        return this.toStudent(block);
      },
      speechText(block, ctx) {
        const raw = String((block && block.text) || "");
        return ctx && typeof ctx.substitute === "function" ? ctx.substitute(raw) : raw;
      },
      render(block, ctx) {
        const row = document.createElement("div");
        row.className = "edu-text-row";
        const p = document.createElement("p");
        p.className = "edu-text-block";
        const raw = String((block && block.text) || "");
        const text = ctx && typeof ctx.substitute === "function" ? ctx.substitute(raw) : raw;
        appendMultilineText(p, text);
        row.appendChild(p);
        if (block && block.readAloud && ctx && typeof ctx.createReadAloudButton === "function") {
          const speakText = typeof ctx.speechForBlock === "function" ? ctx.speechForBlock(text) : text;
          const btn = ctx.createReadAloudButton(speakText);
          if (btn) row.appendChild(btn);
        }
        return row;
      },
      toNoteBlock(block) {
        const text = String((block && block.text) || "");
        return {
          block: {
            type: "text",
            id: String((block && block.id) || ""),
            text,
            readAloud: Boolean(block && block.readAloud),
          },
          bytes: text.length,
        };
      },
    },

    picture: {
      type: "picture",
      label: "Picture",
      idPrefix: "pic",
      describesItself: false,
      allowInAsk: true,
      onePerScreen: false,
      secretKeys: [],
      defaults: { decorative: true, caption: "", w: 0, h: 0 },
      limits: { maxAltChars: LIMITS.maxAltChars, maxCaptionChars: LIMITS.maxCaptionChars },
      pictureIds(block) {
        return block && block.id ? [String(block.id)] : [];
      },
      clean(raw) {
        const src = raw && typeof raw === "object" ? raw : {};
        const decorative = src.decorative === undefined ? !(typeof src.alt === "string" && src.alt.trim()) : Boolean(src.decorative);
        const caption = String(src.caption == null ? "" : src.caption).trim();
        if (caption.length > LIMITS.maxCaptionChars) {
          throw new Error("Picture captions can be at most " + LIMITS.maxCaptionChars + " characters.");
        }
        const out = {
          type: "picture",
          id: typeof src.id === "string" && src.id.trim() ? src.id.trim() : makeId("pic_"),
          decorative,
          caption,
          w: Math.max(0, Number(src.w) || 0),
          h: Math.max(0, Number(src.h) || 0),
        };
        if (!decorative) {
          const alt = String(src.alt == null ? "" : src.alt).trim();
          if (alt.length > LIMITS.maxAltChars) {
            throw new Error("Picture descriptions can be at most " + LIMITS.maxAltChars + " characters.");
          }
          if (!alt) {
            throw new Error("Describe the picture for students who can't see it, or mark it as decorative.");
          }
          out.alt = alt;
        }
        if (Number.isInteger(src.part) && src.part >= 0) {
          out.part = src.part;
        }
        return copyUnknownKeys(src, out, PIC_KNOWN_KEYS);
      },
      toStudent(block) {
        const src = block && typeof block === "object" ? block : {};
        const decorative = Boolean(src.decorative);
        const out = {
          type: "picture",
          id: String(src.id || ""),
          part: Number.isInteger(src.part) ? src.part : 0,
          decorative,
          alt: decorative ? "" : String(src.alt || "").slice(0, LIMITS.maxAltChars),
          caption: String(src.caption || "").slice(0, LIMITS.maxCaptionChars),
          w: Math.max(0, Number(src.w) || 0),
          h: Math.max(0, Number(src.h) || 0),
        };
        return out;
      },
      buildPayload(block, helpers) {
        const partIdx = helpers && typeof helpers.addPicturePart === "function"
          ? helpers.addPicturePart(block.id)
          : (Number.isInteger(block.part) ? block.part : 0);
        if (partIdx === null || partIdx === undefined) return null;
        const out = this.toStudent(block);
        out.part = partIdx;
        return out;
      },
      speechText(block) {
        if (!block || block.decorative) return "";
        return String(block.alt || "").trim();
      },
      render(block, ctx) {
        const fig = document.createElement("figure");
        fig.className = "edu-picture-block";
        const partsList = (ctx && Array.isArray(ctx.parts)) ? ctx.parts : [];
        const partIdx = Number.isInteger(block && block.part) ? block.part : -1;
        const bytes = (partIdx >= 0 && partsList[partIdx]) ? partsList[partIdx] : null;
        const decorative = Boolean(block && block.decorative);
        const alt = decorative ? "" : String((block && block.alt) || "");
        const caption = String((block && block.caption) || "");

        if (!bytes || !isJpegHeader(bytes)) {
          const ph = document.createElement("p");
          ph.className = "edu-picture-missing";
          ph.textContent = alt ? "Picture: " + alt : "Picture unavailable.";
          fig.appendChild(ph);
        } else {
          const url = URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
          if (ctx && Array.isArray(ctx.objectUrls)) ctx.objectUrls.push(url);
          const img = document.createElement("img");
          img.className = "edu-picture-img";
          img.src = url;
          img.alt = alt;
          if (decorative) img.setAttribute("role", "presentation");
          img.style.maxWidth = "100%";
          if (block.w > 0 && block.h > 0) {
            img.width = block.w;
            img.height = block.h;
          }
          if (ctx && typeof ctx.openLightbox === "function") {
            img.addEventListener("click", () => ctx.openLightbox(url, alt, caption));
          }
          fig.appendChild(img);
        }
        if (caption) {
          const cap = document.createElement("figcaption");
          cap.className = "edu-picture-caption";
          cap.textContent = caption;
          fig.appendChild(cap);
        }
        return fig;
      },
      toNoteBlock(block, srcParts, outParts) {
        const pBytes = Number.isInteger(block.part) && srcParts[block.part] ? srcParts[block.part] : null;
        if (!pBytes || !isJpegHeader(pBytes)) return null;
        const partIdx = outParts.length;
        outParts.push(new Uint8Array(pBytes));
        return {
          block: {
            type: "picture",
            id: String(block.id || ""),
            part: partIdx,
            decorative: Boolean(block.decorative),
            alt: block.decorative ? "" : String(block.alt || "").slice(0, LIMITS.maxAltChars),
            caption: String(block.caption || "").slice(0, LIMITS.maxCaptionChars),
            w: Number(block.w) || 0,
            h: Number(block.h) || 0,
          },
          bytes: pBytes.byteLength,
        };
      },
    },

    page: {
      type: "page",
      label: "Lesson",
      idPrefix: "pg",
      describesItself: false,
      allowInAsk: false,
      onePerScreen: true,
      secretKeys: [],
      defaults: { path: "", title: "Lesson", tab: "" },
      limits: { maxTitleChars: LIMITS.maxLessonTitleChars },
      clean(raw, ctx) {
        const src = raw && typeof raw === "object" ? raw : {};
        const path = String(src.path || "").trim();
        const origin = ctx && ctx.origin ? ctx.origin : undefined;
        if (!EduProtocol || !EduProtocol.isAllowedPagePath(path, origin)) {
          throw new Error("That lesson address isn't allowed.");
        }
        const rawTab = typeof src.tab === "string" ? src.tab.trim().toLowerCase() : "";
        const tab = (rawTab && EduProtocol.ALLOWED_PAGE_TABS && EduProtocol.ALLOWED_PAGE_TABS[rawTab]) ? rawTab : "";
        const out = {
          type: "page",
          id: typeof src.id === "string" && src.id.trim() ? src.id.trim() : makeId("blk_"),
          path,
          title: String(src.title || "Lesson").trim().slice(0, LIMITS.maxLessonTitleChars) || "Lesson",
          tab,
        };
        return copyUnknownKeys(src, out, PAGE_KNOWN_KEYS);
      },
      toStudent(block) {
        const src = block && typeof block === "object" ? block : {};
        return {
          type: "page",
          id: String(src.id || ""),
          path: String(src.path || ""),
          title: String(src.title || "Lesson").slice(0, LIMITS.maxLessonTitleChars),
          tab: typeof src.tab === "string" ? src.tab : "",
        };
      },
      buildPayload(block) {
        return this.toStudent(block);
      },
      speechText(block) {
        return String((block && block.title) || "Lesson");
      },
      render(block, ctx) {
        const card = document.createElement("div");
        card.className = "edu-page-card";
        const origin = (ctx && ctx.origin) || (typeof location !== "undefined" ? location.origin : "https://starlightstudio.cc");
        if (ctx && ctx.noteOnly) {
          const t = document.createElement("p");
          t.className = "edu-page-title";
          t.textContent = "Lesson: " + String((block && block.title) || "Lesson");
          card.appendChild(t);
          return card;
        }
        if (!EduProtocol || !EduProtocol.isAllowedPagePath(block && block.path, origin)) {
          const msg = document.createElement("p");
          msg.className = "edu-page-refused";
          msg.textContent = "This page can't open here.";
          card.appendChild(msg);
          return card;
        }
        const title = document.createElement("p");
        title.className = "edu-page-title";
        title.textContent = String((block && block.title) || "Lesson");
        card.appendChild(title);
        if (ctx && typeof ctx.onOpenPage === "function" && !ctx.readOnly) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "edu-open-page-btn";
          btn.textContent = "Open lesson";
          btn.addEventListener("click", () => ctx.onOpenPage(block));
          card.appendChild(btn);
        }
        return card;
      },
      toNoteBlock(block) {
        const title = String((block && block.title) || "Lesson");
        return { block: { type: "page", id: String(block.id || ""), path: "", title, tab: "", _noteOnly: true }, bytes: title.length };
      },
    },
  };

  // ---- Part kind definitions ----
  const CHOICE_ANS_KEYS = makeKeySet(["options", "multiple", "correct", "shuffle"]);
  const NUMBER_ANS_KEYS = makeKeySet(["formula", "tolerance", "units", "angles", "followThrough"]);
  const TEXT_ANS_KEYS = makeKeySet(["maxChars"]);
  const HANDIN_ANS_KEYS = makeKeySet(["accept", "lesson", "lessonTitle"]);

  const partKinds = {
    choice: {
      kind: "choice",
      label: "Choice",
      canBeAnonymous: true,
      secretKeys: ["correct"],
      defaults: { options: [], multiple: false, correct: [], shuffle: false },
      limits: { minOptions: LIMITS.minChoiceOptions, maxOptions: LIMITS.maxChoiceOptions },
      clean(rawAns) {
        const src = rawAns && typeof rawAns === "object" ? rawAns : {};
        const rawOpts = Array.isArray(src.options) ? src.options : [];
        if (rawOpts.length < LIMITS.minChoiceOptions || rawOpts.length > LIMITS.maxChoiceOptions) {
          throw new Error("Choice questions need between 2 and 8 options.");
        }
        const options = [];
        const seenIds = Object.create(null);
        for (let i = 0; i < rawOpts.length; i++) {
          const o = rawOpts[i];
          if (!o || typeof o !== "object") throw new Error("Each choice option needs text.");
          const oid = typeof o.id === "string" && o.id.trim() ? o.id.trim() : makeId("opt_");
          if (seenIds[oid]) throw new Error("Choice option ids must be unique.");
          seenIds[oid] = true;
          const otext = String(o.text == null ? "" : o.text).trim();
          if (!otext) throw new Error("Choice options can't be empty.");
          options.push(copyUnknownKeys(o, { id: oid, text: otext }, makeKeySet(["id", "text"])));
        }
        const rawCorrect = Array.isArray(src.correct) ? src.correct.map(String) : [];
        const correct = [];
        for (let i = 0; i < rawCorrect.length; i++) {
          if (seenIds[rawCorrect[i]] && correct.indexOf(rawCorrect[i]) === -1) {
            correct.push(rawCorrect[i]);
          }
        }
        const out = {
          options,
          multiple: Boolean(src.multiple),
          correct,
          shuffle: Boolean(src.shuffle),
        };
        return copyUnknownKeys(src, out, CHOICE_ANS_KEYS);
      },
      toStudent(ans, opts) {
        const src = ans && typeof ans === "object" ? ans : {};
        const includeKey = Boolean(opts && opts.includeKey);
        const out = {
          options: Array.isArray(src.options)
            ? src.options.map((o) => ({ id: String(o.id), text: String(o.text || "") }))
            : [],
          multiple: Boolean(src.multiple),
          shuffle: Boolean(src.shuffle),
        };
        if (includeKey) {
          out.correct = Array.isArray(src.correct) ? src.correct.map(String) : [];
        }
        return out;
      },
      buildPayload(ans, opts) {
        return this.toStudent(ans, opts);
      },
      grade(part, answer) {
        const spec = part && part.answer ? part.answer : {};
        const max = Number.isFinite(Number(part && part.points)) ? Number(part.points) : 1;
        const expected = Array.isArray(spec.correct) ? [...new Set(spec.correct.map(String))].sort() : [];
        const given = answer && Array.isArray(answer.choice) ? [...new Set(answer.choice.map(String))].sort() : [];
        // No right answer marked: full points for answering, and it's neither right nor wrong.
        if (expected.length === 0) return { earned: given.length ? max : 0, max, correct: null };
        const ok = expected.length === given.length && expected.every((v, i) => v === given[i]);
        return { earned: ok ? max : 0, max, correct: ok };
      },
      async render(part, ctx) {
        const spec = part.answer || {};
        const opts = Array.isArray(spec.options) ? spec.options : [];
        let order = opts.map((_, idx) => idx);
        if (spec.shuffle && ctx.screenKey && opts.length > 1) {
          order = await EduProtocol.shuffleOrder(ctx.screenKey, ctx.partId, ctx.slot, opts.length);
        }
        const selected = new Set(Array.isArray(ctx.draft && ctx.draft.choice) ? ctx.draft.choice.map(String) : []);
        const listEl = document.createElement("div");
        listEl.className = "edu-choice-list";
        const buttons = [];
        let currentAnswer = { choice: Array.from(selected) };

        const syncChoice = () => {
          for (let i = 0; i < buttons.length; i++) {
            const item = buttons[i];
            const isOn = selected.has(item.id);
            item.btn.classList.toggle("selected", isOn);
            item.btn.setAttribute("aria-pressed", isOn ? "true" : "false");
          }
          currentAnswer = { choice: Array.from(selected) };
        };

        for (let oi = 0; oi < order.length; oi++) {
          const opt = opts[order[oi]];
          if (!opt) continue;
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "edu-choice-btn";
          btn.disabled = Boolean(ctx.disabled);
          btn.textContent = ctx.substitute ? ctx.substitute(opt.text) : String(opt.text || "");
          btn.addEventListener("click", () => {
            if (ctx.disabled) return;
            if (spec.multiple) {
              if (selected.has(opt.id)) selected.delete(opt.id);
              else selected.add(opt.id);
            } else {
              selected.clear();
              selected.add(opt.id);
            }
            syncChoice();
            if (ctx.onDraft) ctx.onDraft({ choice: Array.from(selected) });
          });
          buttons.push({ id: opt.id, btn });
          listEl.appendChild(btn);
        }
        syncChoice();
        ctx.card.appendChild(listEl);

        return {
          getSubmitPayload() {
            if (!currentAnswer || !Array.isArray(currentAnswer.choice) || currentAnswer.choice.length === 0) {
              return { error: "Please pick an answer first." };
            }
            return { payload: currentAnswer };
          },
        };
      },
      summarize(entries, part) {
        const spec = part && part.answer ? part.answer : {};
        const options = Array.isArray(spec.options) ? spec.options : [];
        const correctSet = new Set(Array.isArray(spec.correct) ? spec.correct.map(String) : []);
        const counts = Object.create(null);
        for (let i = 0; i < options.length; i++) counts[String(options[i].id)] = 0;
        let total = 0;
        const list = Array.isArray(entries) ? entries : [];
        for (let i = 0; i < list.length; i++) {
          const e = list[i];
          if (!e || !e.answer) continue;
          total += 1;
          const chosen = Array.isArray(e.answer.choice) ? e.answer.choice : [];
          for (let j = 0; j < chosen.length; j++) {
            const cid = String(chosen[j]);
            if (Object.prototype.hasOwnProperty.call(counts, cid)) counts[cid] += 1;
          }
        }
        return {
          form: "bars",
          canProject: true,
          total,
          bars: options.map((o) => {
            const id = String(o.id);
            const c = counts[id] || 0;
            return {
              id,
              label: String(o.text || id),
              count: c,
              pct: total > 0 ? Math.round((c / total) * 100) : 0,
              isCorrect: correctSet.has(id),
            };
          }),
        };
      },
      formatAnswer(entry, part) {
        const spec = part && part.answer ? part.answer : {};
        const optMap = Object.create(null);
        if (Array.isArray(spec.options)) {
          for (let i = 0; i < spec.options.length; i++) {
            optMap[String(spec.options[i].id)] = String(spec.options[i].text || "");
          }
        }
        const chosen = entry && entry.answer && Array.isArray(entry.answer.choice)
          ? entry.answer.choice.map((id) => optMap[String(id)] || String(id))
          : [];
        return chosen.join(", ") || "(no choice)";
      },
      formatCorrect(part) {
        const spec = part && part.answer ? part.answer : {};
        const optMap = Object.create(null);
        if (Array.isArray(spec.options)) {
          for (let i = 0; i < spec.options.length; i++) {
            optMap[String(spec.options[i].id)] = String(spec.options[i].text || "");
          }
        }
        const corr = Array.isArray(spec.correct) ? spec.correct.map((id) => optMap[String(id)] || String(id)) : [];
        return corr.join(", ") || "any answer";
      },
    },

    number: {
      kind: "number",
      label: "Number",
      canBeAnonymous: true,
      secretKeys: ["formula", "tolerance"],
      defaults: { formula: "", tolerance: { type: "percent", value: 2 }, units: [], angles: "deg", followThrough: false },
      limits: { maxUnits: 12 },
      clean(rawAns, ctx) {
        const src = rawAns && typeof rawAns === "object" ? rawAns : {};
        const formula = String(src.formula == null ? "" : src.formula).trim();
        if (!formula) throw new Error("Number questions need a formula or correct number.");
        let tree;
        try {
          tree = EduMath.parse(formula);
        } catch (err) {
          throw new Error(err && err.message ? err.message : "Could not read that formula.");
        }
        const varsList = (ctx && Array.isArray(ctx.vars)) ? ctx.vars : [];
        const allowedNames = Object.create(null);
        for (let i = 0; i < varsList.length; i++) {
          if (varsList[i] && varsList[i].name) allowedNames[varsList[i].name] = true;
        }
        const partIdx = (ctx && Number.isInteger(ctx.partIndex)) ? ctx.partIndex : 0;
        const allParts = (ctx && Array.isArray(ctx.parts)) ? ctx.parts : [];
        const used = EduMath.names(tree);
        for (let i = 0; i < used.length; i++) {
          const nm = used[i];
          if (allowedNames[nm]) continue;
          const refIdx = partIndexFromRef(nm);
          if (refIdx >= 0) {
            if (refIdx >= partIdx) {
              throw new Error(partLabel(partIdx) + " can only use an earlier part's answer, not " + partLabel(refIdx) + ".");
            }
            const target = allParts[refIdx];
            if (target && target.kind !== "number") {
              throw new Error(partLabel(refIdx) + " isn't a Number part, so " + partLabel(partIdx) + " can't use " + nm + ".");
            }
            continue;
          }
          throw new Error("There's no number named " + nm + ".");
        }
        let tol = { type: "percent", value: 2 };
        if (src.tolerance && typeof src.tolerance === "object") {
          const tType = src.tolerance.type === "sigfigs" ? "sigfigs" : "percent";
          const tVal = Number(src.tolerance.value);
          if (!Number.isFinite(tVal) || tVal < 0) throw new Error("Tolerance must be a number 0 or higher.");
          tol = { type: tType, value: tVal };
        }
        const units = Array.isArray(src.units)
          ? src.units.map((u) => String(u || "").trim()).filter(Boolean).slice(0, 12)
          : [];
        const out = {
          formula,
          tolerance: tol,
          units,
          angles: src.angles === "rad" ? "rad" : "deg",
          followThrough: Boolean(src.followThrough),
        };
        return copyUnknownKeys(src, out, NUMBER_ANS_KEYS);
      },
      toStudent(ans, opts) {
        const src = ans && typeof ans === "object" ? ans : {};
        const includeKey = Boolean(opts && opts.includeKey);
        const out = {
          units: Array.isArray(src.units) ? src.units.map(String) : [],
          angles: src.angles === "rad" ? "rad" : "deg",
        };
        if (includeKey) {
          out.formula = String(src.formula || "");
          out.tolerance = src.tolerance ? clone(src.tolerance) : { type: "percent", value: 2 };
          if (src.followThrough) out.followThrough = true;
        }
        return out;
      },
      buildPayload(ans, opts) {
        return this.toStudent(ans, opts);
      },
      grade(part, answer, values, ctx) {
        const spec = part && part.answer ? part.answer : {};
        const max = Number.isFinite(Number(part && part.points)) ? Number(part.points) : 1;
        const givenVal = answer && Number(answer.value);
        if (!Number.isFinite(givenVal)) {
          return { earned: 0, max, correct: false };
        }
        const allowedUnits = Array.isArray(spec.units) ? spec.units.map(String).filter(Boolean) : [];
        if (allowedUnits.length > 0) {
          const givenUnit = answer && typeof answer.unit === "string" ? answer.unit : "";
          if (allowedUnits.indexOf(givenUnit) === -1) {
            return { earned: 0, max, correct: false };
          }
        }
        const anglesOpt = { angles: spec.angles === "rad" ? "rad" : "deg" };
        let tree;
        try {
          tree = EduMath.parse(String(spec.formula || ""));
        } catch {
          return { earned: 0, max, correct: false };
        }
        const baseVals = Object.assign({}, values || {});
        if (ctx && ctx.correctPartValues && typeof ctx.correctPartValues === "object") {
          Object.assign(baseVals, ctx.correctPartValues);
        }
        let expectedVal;
        try {
          expectedVal = EduMath.evaluate(tree, baseVals, anglesOpt);
        } catch {
          expectedVal = NaN;
        }
        if (Number.isFinite(expectedVal) && EduMath.checkNumber(givenVal, expectedVal, spec.tolerance)) {
          return { earned: max, max, correct: true };
        }
        // Follow-through: if enabled and student has valid earlier answers for every referenced part.
        if (spec.followThrough && ctx && ctx.studentPartValues && typeof ctx.studentPartValues === "object") {
          const refs = getFormulaPartRefs(String(spec.formula || ""));
          if (refs.length > 0) {
            let allPresent = true;
            const ftVals = Object.assign({}, baseVals);
            for (let i = 0; i < refs.length; i++) {
              const rName = refs[i].name;
              const sVal = ctx.studentPartValues[rName];
              if (!Number.isFinite(sVal)) {
                allPresent = false;
                break;
              }
              ftVals[rName] = sVal;
            }
            if (allPresent) {
              try {
                const ftExpected = EduMath.evaluate(tree, ftVals, anglesOpt);
                if (Number.isFinite(ftExpected) && EduMath.checkNumber(givenVal, ftExpected, spec.tolerance)) {
                  const firstRef = refs[0];
                  const fromLabel = "part " + firstRef.name.slice(4);
                  return { earned: max, max, correct: true, followThroughFrom: fromLabel };
                }
              } catch {}
            }
          }
        }
        return { earned: 0, max, correct: false };
      },
      async render(part, ctx) {
        const spec = part.answer || {};
        const draft = ctx.draft || {};
        const row = document.createElement("div");
        row.className = "edu-number-row";

        const input = document.createElement("input");
        input.type = "text";
        input.inputMode = "decimal";
        input.className = "edu-number-input";
        input.placeholder = "Type a number";
        input.disabled = Boolean(ctx.disabled);
        input.value = draft.value !== undefined && draft.value !== null ? String(draft.value) : "";
        row.appendChild(input);

        const units = Array.isArray(spec.units) ? spec.units.filter(Boolean) : [];
        let unitEl = null;
        if (units.length === 1) {
          const lbl = document.createElement("span");
          lbl.className = "edu-unit-fixed";
          lbl.textContent = units[0];
          row.appendChild(lbl);
        } else if (units.length > 1) {
          unitEl = document.createElement("select");
          unitEl.className = "edu-unit-select";
          unitEl.disabled = Boolean(ctx.disabled);
          for (let i = 0; i < units.length; i++) {
            const u = units[i];
            const o = document.createElement("option");
            o.value = u;
            o.textContent = u;
            unitEl.appendChild(o);
          }
          if (draft.unit && units.indexOf(draft.unit) !== -1) {
            unitEl.value = draft.unit;
          }
          row.appendChild(unitEl);
        }

        const readDraft = () => ({
          value: input.value.trim(),
          unit: units.length === 1 ? units[0] : (unitEl ? unitEl.value : ""),
          values: ctx.values || {},
        });
        let currentAnswer = readDraft();
        input.addEventListener("input", () => {
          currentAnswer = readDraft();
          if (ctx.onDraft) ctx.onDraft(currentAnswer);
        });
        if (unitEl) {
          unitEl.addEventListener("change", () => {
            currentAnswer = readDraft();
            if (ctx.onDraft) ctx.onDraft(currentAnswer);
          });
        }
        ctx.card.appendChild(row);

        let userPickedUnit = Boolean(draft.unit && units.indexOf(draft.unit) !== -1);
        if (unitEl) {
          unitEl.addEventListener("change", () => { userPickedUnit = true; });
        }
        return {
          getSubmitPayload() {
            const raw = String((currentAnswer && currentAnswer.value) || "").trim();
            const parsed = parseNumberAnswer(raw, units);
            if (!parsed.ok) {
              return { error: parsed.error || "Please type a valid number." };
            }
            let chosenUnit = (currentAnswer && currentAnswer.unit) || "";
            if (parsed.unit && units.length > 1) {
              if (userPickedUnit && chosenUnit && chosenUnit !== parsed.unit) {
                return { error: "You typed " + parsed.rawUnit + ", but chose " + chosenUnit + ". Which one?" };
              }
              chosenUnit = parsed.unit;
              if (unitEl) unitEl.value = parsed.unit;
            }
            return {
              payload: {
                value: parsed.value,
                unit: chosenUnit,
                values: ctx.values || {},
              },
            };
          },
        };
      },
      summarize(entries, part, opts) {
        const spec = part && part.answer ? part.answer : {};
        const ask = opts && opts.ask ? opts.ask : null;
        const numbers = (ask && ask.numbers) || {};
        const vars = Array.isArray(numbers.vars) ? numbers.vars : [];
        const hasVars = vars.length > 0 && !numbers.same && !(opts && opts.sharedValues);
        const list = Array.isArray(entries) ? entries : [];
        let total = 0;
        let correctCount = 0;
        const rawNums = [];

        for (let i = 0; i < list.length; i++) {
          const e = list[i];
          if (!e) continue;
          total += 1;
          if (e.correct) correctCount += 1;
          const v = e.answer && e.answer.value != null ? Number(e.answer.value) : NaN;
          if (Number.isFinite(v)) rawNums.push(v);
        }

        const pctCorrect = total > 0 ? Math.round((correctCount / total) * 100) : 0;
        if (hasVars) {
          return {
            form: "dots",
            canProject: true,
            hasVars: true,
            total,
            correctCount,
            pctCorrect,
          };
        }

        let correctValue = null;
        let tolLow = null;
        let tolHigh = null;
        let decimals = 2;
        if (spec.formula && (vars.length === 0 || (opts && opts.sharedValues && typeof opts.sharedValues === "object"))) {
          const baseVals = (opts && opts.sharedValues && typeof opts.sharedValues === "object") ? opts.sharedValues : {};
          try {
            const tree = EduMath.parse(String(spec.formula));
            const scope = Object.assign({}, baseVals, gradeContext(ask && ask.parts, part, baseVals).correctPartValues);
            const ev = EduMath.evaluate(tree, scope, { angles: spec.angles === "rad" ? "rad" : "deg" });
            if (Number.isFinite(ev)) {
              correctValue = ev;
              const tol = spec.tolerance || { type: "percent", value: 2 };
              if (tol.type === "percent") {
                const span = Math.abs(ev) === 0 ? 1e-9 : Math.abs(ev) * (Number(tol.value) / 100);
                tolLow = ev - span;
                tolHigh = ev + span;
              } else if (tol.type === "sigfigs") {
                const sf = Math.max(1, Number(tol.value) || 3);
                const mag = Math.abs(ev) > 0 ? Math.floor(Math.log10(Math.abs(ev))) : 0;
                const half = 0.5 * Math.pow(10, mag - sf + 1);
                tolLow = ev - half;
                tolHigh = ev + half;
              }
            }
          } catch {}
        }
        if (rawNums.some((n) => !Number.isInteger(n)) || (correctValue !== null && !Number.isInteger(correctValue))) {
          decimals = 2;
        } else {
          decimals = 0;
        }
        const stacks = new Map();
        for (let i = 0; i < rawNums.length; i++) {
          const key = roundDisplay(rawNums[i], decimals);
          stacks.set(key, (stacks.get(key) || 0) + 1);
        }
        const dots = Array.from(stacks.entries())
          .sort((a, b) => a[0] - b[0])
          .map(([value, count]) => ({ value, count }));

        return {
          form: "dots",
          canProject: true,
          hasVars: false,
          total,
          correctCount,
          pctCorrect,
          dots,
          rawValues: rawNums,
          correctValue,
          tolLow,
          tolHigh,
          decimals,
          unit: Array.isArray(spec.units) && spec.units.length === 1 ? spec.units[0] : "",
        };
      },
      formatAnswer(entry) {
        const a = entry && entry.answer ? entry.answer : {};
        return String(a.value != null ? a.value : "") + (a.unit ? " " + a.unit : "");
      },
      formatCorrect(part, values, ask) {
        const spec = part && part.answer ? part.answer : {};
        if (!spec.formula) return "—";
        try {
          const tree = EduMath.parse(String(spec.formula));
          const scope = Object.assign({}, values, gradeContext(ask && ask.parts, part, values).correctPartValues);
          const ev = EduMath.evaluate(tree, scope, { angles: spec.angles === "rad" ? "rad" : "deg" });
          const units = Array.isArray(spec.units) && spec.units.length ? " " + spec.units[0] : "";
          return Number.isFinite(ev) ? (String(Number(ev.toPrecision(6))) + units) : spec.formula;
        } catch {
          return spec.formula;
        }
      },
    },

    text: {
      kind: "text",
      teacherScored: true,
      label: "Short text",
      canBeAnonymous: true,
      secretKeys: [],
      defaults: { maxChars: 200 },
      limits: { maxChars: LIMITS.maxShortTextChars },
      clean(rawAns) {
        const src = rawAns && typeof rawAns === "object" ? rawAns : {};
        const maxChars = Math.min(LIMITS.maxShortTextChars, Math.max(1, Math.floor(Number(src.maxChars) || 200)));
        const out = { maxChars };
        return copyUnknownKeys(src, out, TEXT_ANS_KEYS);
      },
      toStudent(ans) {
        const src = ans && typeof ans === "object" ? ans : {};
        return {
          maxChars: Math.min(LIMITS.maxShortTextChars, Math.max(1, Math.floor(Number(src.maxChars) || 200))),
        };
      },
      buildPayload(ans) {
        return this.toStudent(ans);
      },
      grade() {
        return null; // teacher scored
      },
      async render(part, ctx) {
        const spec = part.answer || {};
        const draft = ctx.draft || {};
        const maxChars = Math.min(LIMITS.maxShortTextChars, Math.max(1, Number(spec.maxChars) || 200));
        const ta = document.createElement("textarea");
        ta.className = "edu-text-input";
        ta.rows = 3;
        ta.maxLength = maxChars;
        ta.disabled = Boolean(ctx.disabled);
        ta.placeholder = "Type your answer";
        ta.value = typeof draft.text === "string" ? draft.text : "";

        const counter = document.createElement("div");
        counter.className = "edu-char-count";
        const updateCount = () => {
          counter.textContent = ta.value.length + " / " + maxChars;
        };
        updateCount();

        let currentAnswer = { text: ta.value };
        ta.addEventListener("input", () => {
          updateCount();
          currentAnswer = { text: ta.value };
          if (ctx.onDraft) ctx.onDraft(currentAnswer);
        });

        ctx.card.appendChild(ta);
        ctx.card.appendChild(counter);

        return {
          getSubmitPayload() {
            const txt = String((currentAnswer && currentAnswer.text) || "").trim();
            if (!txt) return { error: "Please type an answer first." };
            return { payload: { text: txt } };
          },
        };
      },
      summarize(entries) {
        const list = Array.isArray(entries) ? entries : [];
        return {
          form: "list",
          canProject: false,
          total: list.length,
          message: "Text answers: read them in Results.",
          items: list.map((e) => ({
            text: e && e.answer ? String(e.answer.text || "") : "",
          })),
        };
      },
      formatAnswer(entry) {
        return entry && entry.answer ? String(entry.answer.text || "") : "";
      },
      formatCorrect() {
        return "(teacher scored)";
      },
    },

    handin: {
      kind: "handin",
      label: "Hand in",
      teacherScored: true,
      acceptsAttachment: true,
      canBeAnonymous: false,
      secretKeys: [],
      defaults: { accept: ["receipt"], lesson: null },
      limits: {},
      clean(rawAns) {
        const src = rawAns && typeof rawAns === "object" ? rawAns : {};
        const allowed = Array.isArray(src.accept)
          ? [...new Set(src.accept.filter((k) => k === "receipt" || k === "photo" || k === "pdf"))]
          : [];
        if (allowed.length === 0) {
          throw new Error("Hand in needs at least one thing to accept (lesson, photo, or PDF).");
        }
        const lesson = (typeof src.lesson === "string" && src.lesson.trim()) ? src.lesson.trim() : null;
        const out = { accept: allowed, lesson };
        return copyUnknownKeys(src, out, HANDIN_ANS_KEYS);
      },
      toStudent(ans) {
        const src = ans && typeof ans === "object" ? ans : {};
        const allowed = Array.isArray(src.accept)
          ? [...new Set(src.accept.filter((k) => k === "receipt" || k === "photo" || k === "pdf"))]
          : [];
        const out = {
          accept: allowed.length > 0 ? allowed : ["receipt"],
          lesson: typeof src.lesson === "string" && src.lesson.trim() ? src.lesson.trim() : null,
        };
        if (typeof src.lessonTitle === "string" && src.lessonTitle.trim()) {
          out.lessonTitle = src.lessonTitle.trim().slice(0, LIMITS.maxLessonTitleChars);
        }
        if (typeof src.lessonPath === "string" && src.lessonPath.trim()) {
          out.lessonPath = src.lessonPath.trim();
        }
        return out;
      },
      buildPayload(ans, opts, helpers) {
        const out = this.toStudent(ans, opts);
        if (out.lesson && helpers) {
          if (typeof helpers.libraryTitleFor === "function") {
            const title = helpers.libraryTitleFor(out.lesson);
            if (title) out.lessonTitle = String(title).trim().slice(0, LIMITS.maxLessonTitleChars);
          }
          if (typeof helpers.libraryPathFor === "function") {
            const p = helpers.libraryPathFor(out.lesson);
            if (p) out.lessonPath = String(p).trim();
          }
        }
        return out;
      },
      grade() {
        return null; // teacher scored
      },
      acceptsReceipt(part, receiptLesson) {
        const spec = part && part.answer ? part.answer : {};
        const accepts = Array.isArray(spec.accept) ? spec.accept : [];
        if (accepts.indexOf("receipt") === -1) return null;
        const blockLesson = spec.lesson ? String(spec.lesson) : null;
        if (receiptLesson && blockLesson && blockLesson === String(receiptLesson)) return "exact";
        if (!blockLesson) return "fallback";
        return null;
      },
      validateAttachment(part, attachMeta, rawBytes) {
        const spec = part && part.answer ? part.answer : {};
        const accepts = Array.isArray(spec.accept) ? spec.accept : [];
        const kind = String((attachMeta && attachMeta.kind) || "");
        if (accepts.indexOf(kind) === -1) return null;
        const name = String((attachMeta && attachMeta.name) || "");
        const size = rawBytes && rawBytes.length ? rawBytes.length : 0;
        if (!size) return null;
        // The type comes from the checked kind, never from the student's device.
        if (kind === "photo") {
          return isJpegHeader(rawBytes) ? { kind, type: "image/jpeg", name: name || "photo.jpg", size } : null;
        }
        if (kind === "pdf") {
          return isPdfHeader(rawBytes) ? { kind, type: "application/pdf", name: name || "document.pdf", size } : null;
        }
        if (kind === "receipt") {
          const rb = attachMeta && attachMeta.receiptBytes;
          if (rb != null) {
            const validRb = Number.isInteger(rb) && rb >= 1 && rb <= size;
            if (!validRb) {
              return { kind, type: "application/json", name: name || "receipt.json", size };
            }
            const photoBytes = rawBytes.subarray(rb);
            if (photoBytes.length > 0 && isJpegHeader(photoBytes)) {
              return {
                kind,
                type: "application/json",
                name: name || "receipt.json",
                size,
                receiptBytes: rb,
                photoName: String((attachMeta && attachMeta.photoName) || "photo.jpg")
              };
            }
            return { kind, type: "application/json", name: name || "receipt.json", size, receiptBytes: rb };
          }
          return { kind, type: "application/json", name: name || "receipt.json", size };
        }
        return null;
      },
      async render(part, ctx) {
        const spec = part.answer || {};
        const disabled = Boolean(ctx.disabled);
        const statusEl = ctx.statusEl;
        const acceptList = Array.isArray(spec.accept) ? spec.accept : [];
        const attachState = { value: null, previewUrl: null };
        const attachWrap = document.createElement("div");
        attachWrap.className = "edu-attach-wrap";
        const previewEl = document.createElement("div");
        previewEl.className = "edu-attach-preview";
        const btnRow = document.createElement("div");
        btnRow.className = "edu-attach-buttons";

        const clearPreviewUrl = () => {
          if (attachState.previewUrl) {
            try { URL.revokeObjectURL(attachState.previewUrl); } catch {}
            attachState.previewUrl = null;
          }
        };

        const showAttachPreview = (item) => {
          clearPreviewUrl();
          previewEl.textContent = "";
          if (!item) return;
          if (item.kind === "photo") {
            const blob = new Blob([item.bytes], { type: item.type || "image/jpeg" });
            const url = URL.createObjectURL(blob);
            attachState.previewUrl = url;
            const img = document.createElement("img");
            img.className = "edu-attach-thumb";
            img.alt = item.name || "Photo preview";
            img.src = url;
            previewEl.appendChild(img);
          }
          const nameLbl = document.createElement("span");
          nameLbl.className = "edu-attach-name";
          nameLbl.textContent = item.name + " (" + Math.max(1, Math.round(item.size / 1024)) + " KB)";
          previewEl.appendChild(nameLbl);
        };

        const handlePhotoFile = async (file) => {
          if (!file || disabled) return;
          if (statusEl) statusEl.textContent = "Shrinking photo…";
          try {
            const shrunk = await ctx.shrinkPhotoToJpeg(file);
            const safeName = String(file.name || "photo.jpg").replace(/\.[^.]+$/, "") + ".jpg";
            attachState.value = {
              kind: "photo",
              type: "image/jpeg",
              name: safeName,
              size: shrunk.bytes.length,
              bytes: shrunk.bytes,
            };
            showAttachPreview(attachState.value);
            if (ctx && typeof ctx.onSubmitReadyChange === "function") ctx.onSubmitReadyChange(true);
            if (statusEl) statusEl.textContent = "Ready to send.";
          } catch (err) {
            attachState.value = null;
            showAttachPreview(null);
            if (ctx && typeof ctx.onSubmitReadyChange === "function") ctx.onSubmitReadyChange(false);
            if (statusEl) statusEl.textContent = err && err.message ? err.message : "Could not read that photo.";
          }
        };

        const handlePdfFile = async (file) => {
          if (!file || disabled) return;
          if (statusEl) statusEl.textContent = "Checking PDF…";
          try {
            const maxBytes = (EduProtocol && EduProtocol.MAX_ITEM_BYTES) || 921600;
            const overhead = ctx.envelopeOverhead || 1024;
            const tooBig = ctx.pdfTooLargeMsg || "This PDF is too big to send here. Ask your teacher for another way to hand it in.";
            if (file.size + overhead > maxBytes) {
              attachState.value = null;
              showAttachPreview(null);
              if (statusEl) statusEl.textContent = tooBig;
              return;
            }
            const bytes = new Uint8Array(await file.arrayBuffer());
            if (!isPdfHeader(bytes)) {
              attachState.value = null;
              showAttachPreview(null);
              if (statusEl) statusEl.textContent = "That file isn't a PDF.";
              return;
            }
            if (bytes.length + overhead > maxBytes) {
              attachState.value = null;
              showAttachPreview(null);
              if (statusEl) statusEl.textContent = tooBig;
              return;
            }
            attachState.value = {
              kind: "pdf",
              type: "application/pdf",
              name: String(file.name || "handin.pdf"),
              size: bytes.length,
              bytes,
            };
            showAttachPreview(attachState.value);
            if (ctx && typeof ctx.onSubmitReadyChange === "function") ctx.onSubmitReadyChange(true);
            if (statusEl) statusEl.textContent = "Ready to send.";
          } catch {
            attachState.value = null;
            showAttachPreview(null);
            if (ctx && typeof ctx.onSubmitReadyChange === "function") ctx.onSubmitReadyChange(false);
            if (statusEl) statusEl.textContent = "Could not read that PDF.";
          }
        };

        const lessonOnly = acceptList.length === 1 && acceptList[0] === "receipt";
        const lessonPath = typeof spec.lessonPath === "string" ? spec.lessonPath.trim() : "";
        const origin = (ctx && ctx.origin) || (typeof location !== "undefined" ? location.origin : "https://starlightstudio.cc");
        const sameScreenHasLesson = Boolean(
          lessonPath && ctx && ctx.screen && Array.isArray(ctx.screen.blocks) &&
          ctx.screen.blocks.some((b) => b && b.type === "page" && String(b.path || "").trim() === lessonPath)
        );
        const canOpenLesson = Boolean(
          acceptList.indexOf("receipt") !== -1 && spec.lesson && lessonPath && !sameScreenHasLesson &&
          EduProtocol && EduProtocol.isAllowedPagePath(lessonPath, origin) && ctx && typeof ctx.onOpenPage === "function" && !ctx.readOnly
        );
        const hasFiles = acceptList.indexOf("photo") !== -1 || acceptList.indexOf("pdf") !== -1;

        if (acceptList.indexOf("receipt") !== -1) {
          const rNote = document.createElement("p");
          rNote.className = "edu-attach-receipt-note";
          const rawTitle = typeof spec.lessonTitle === "string" ? spec.lessonTitle.trim().slice(0, LIMITS.maxLessonTitleChars) : "";
          const lead = rawTitle ? "Open " + rawTitle + ", and tap " : "Open your Starlight lesson, and tap ";
          rNote.appendChild(document.createTextNode(lead));
          const btnName = document.createElement("strong");
          btnName.textContent = "Hand in to my teacher";
          rNote.appendChild(btnName);
          rNote.appendChild(document.createTextNode("."));
          attachWrap.appendChild(rNote);
          if (canOpenLesson) {
            const openBtn = document.createElement("button");
            openBtn.type = "button";
            openBtn.className = "edu-open-page-btn";
            openBtn.textContent = "Open lesson";
            openBtn.addEventListener("click", () => {
              ctx.onOpenPage({ type: "page", path: lessonPath, title: rawTitle || "Lesson", tab: "" });
            });
            btnRow.appendChild(openBtn);
          }
        }

        if (acceptList.indexOf("photo") !== -1) {
          const camInput = document.createElement("input");
          camInput.type = "file";
          camInput.accept = "image/*";
          camInput.setAttribute("capture", "environment");
          camInput.className = "edu-hidden-file";
          camInput.disabled = disabled;
          camInput.addEventListener("change", () => {
            const f = camInput.files && camInput.files[0];
            camInput.value = "";
            if (f) handlePhotoFile(f);
          });
          const camBtn = document.createElement("button");
          camBtn.type = "button";
          camBtn.className = "edu-attach-btn";
          camBtn.textContent = "Take a photo";
          camBtn.disabled = disabled;
          camBtn.addEventListener("click", () => { if (!disabled) camInput.click(); });
          btnRow.appendChild(camBtn);
          attachWrap.appendChild(camInput);

          const picInput = document.createElement("input");
          picInput.type = "file";
          picInput.accept = "image/*";
          picInput.className = "edu-hidden-file";
          picInput.disabled = disabled;
          picInput.addEventListener("change", () => {
            const f = picInput.files && picInput.files[0];
            picInput.value = "";
            if (f) handlePhotoFile(f);
          });
          const picBtn = document.createElement("button");
          picBtn.type = "button";
          picBtn.className = "edu-attach-btn";
          picBtn.textContent = "Choose a picture";
          picBtn.disabled = disabled;
          picBtn.addEventListener("click", () => { if (!disabled) picInput.click(); });
          btnRow.appendChild(picBtn);
          attachWrap.appendChild(picInput);
        }

        if (acceptList.indexOf("pdf") !== -1) {
          const pdfInput = document.createElement("input");
          pdfInput.type = "file";
          pdfInput.accept = "application/pdf";
          pdfInput.className = "edu-hidden-file";
          pdfInput.disabled = disabled;
          pdfInput.addEventListener("change", () => {
            const f = pdfInput.files && pdfInput.files[0];
            pdfInput.value = "";
            if (f) handlePdfFile(f);
          });
          const pdfBtn = document.createElement("button");
          pdfBtn.type = "button";
          pdfBtn.className = "edu-attach-btn";
          pdfBtn.textContent = "Choose a PDF";
          pdfBtn.disabled = disabled;
          pdfBtn.addEventListener("click", () => { if (!disabled) pdfInput.click(); });
          btnRow.appendChild(pdfBtn);
          attachWrap.appendChild(pdfInput);
        }

        attachWrap.appendChild(btnRow);
        attachWrap.appendChild(previewEl);
        ctx.card.appendChild(attachWrap);

        return {
          noSubmit: lessonOnly,
          requireFileForSubmit: hasFiles,
          hasFile() { return Boolean(attachState.value && attachState.value.bytes); },
          handedInLabel: lessonOnly && Number(ctx.usedSubs || 0) > 0 ? "Handed in ✓" : "",
          getSubmitPayload() {
            const att = attachState.value;
            if (!att || !att.bytes) return { error: "Please choose a file first." };
            return { payload: {}, attach: att };
          },
          afterSubmit() {
            attachState.value = null;
            showAttachPreview(null);
            if (ctx && typeof ctx.onSubmitReadyChange === "function") ctx.onSubmitReadyChange(false);
          },
        };
      },
      summarize(entries) {
        const list = Array.isArray(entries) ? entries : [];
        return {
          form: "list",
          canProject: false,
          total: list.length,
          message: "Hand-ins: review them in Results.",
          items: list.map((e) => ({
            text: e && e.attach ? String(e.attach.name || "Hand in") : "Hand in",
          })),
        };
      },
      formatAnswer(entry, _part, ctx) {
        const att = entry && entry.attach ? entry.attach : null;
        if (!att) return "(hand-in)";
        if (att.kind === "photo") return "Photo: " + String(att.name || "photo.jpg");
        if (att.kind === "pdf") return "PDF: " + String(att.name || "file.pdf");
        if (att.kind === "receipt") {
          const title = ctx && typeof ctx.lessonTitleForReceipt === "function"
            ? ctx.lessonTitleForReceipt(att.name)
            : String(att.name || "lesson").replace(/-receipt\.json$/i, "").replace(/\.json$/i, "");
          return "Lesson: " + title;
        }
        return String(att.name || "Hand in");
      },
      formatCorrect() {
        return "";
      },
    },
  };

  // ---- Cleaning helpers ----
  function cleanNumbers(rawNumbers, partCount) {
    const src = rawNumbers && typeof rawNumbers === "object" ? rawNumbers : {};
    const rawVars = Array.isArray(src.vars) ? src.vars : [];
    if (rawVars.length > LIMITS.maxVars) {
      throw new Error("A question can have at most " + LIMITS.maxVars + " random numbers.");
    }
    const vars = [];
    const seen = Object.create(null);
    for (let i = 0; i < rawVars.length; i++) {
      const v = rawVars[i];
      if (!v || typeof v !== "object") continue;
      const name = String(v.name || "").trim();
      if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(name)) {
        throw new Error("Variable names must start with a letter and use only letters, numbers, or _.");
      }
      if (PART_A_NAME_RE.test(name)) {
        throw new Error("Variable names can't be " + name + " (reserved for earlier answers).");
      }
      if (seen[name]) throw new Error("Duplicate variable name: " + name);
      seen[name] = true;
      const min = Number(v.min);
      const max = Number(v.max);
      const step = Number(v.step) || 1;
      if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(step) || step <= 0 || max < min) {
        throw new Error("Check the range and step for variable " + name + ".");
      }
      const cleaned = { name, min, max, step };
      if (Number.isInteger(v.decimals) && v.decimals >= 0 && v.decimals <= 6) {
        cleaned.decimals = v.decimals;
      }
      vars.push(copyUnknownKeys(v, cleaned, makeKeySet(["name", "min", "max", "step", "decimals"])));
    }
    return {
      vars,
      same: Boolean(src.same),
      newEachTry: partCount === 1 ? Boolean(src.newEachTry) : false,
    };
  }

  function cleanShowList(rawList, ctx, insideAsk) {
    const list = Array.isArray(rawList) ? rawList : [];
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (!b || typeof b !== "object" || typeof b.type !== "string") continue;
      const def = Object.prototype.hasOwnProperty.call(showTypes, b.type) ? showTypes[b.type] : null;
      if (!def) {
        // Unknown Show block: keep verbatim.
        out.push(clone(b));
        continue;
      }
      if (insideAsk && def.allowInAsk === false) {
        throw new Error(def.label + " blocks can't go inside a question.");
      }
      out.push(def.clean(b, ctx));
    }
    return out;
  }

  const ASK_KNOWN_KEYS = makeKeySet(["type", "id", "anonymous", "intro", "numbers", "parts"]);
  const PART_KNOWN_KEYS = makeKeySet(["id", "kind", "prompt", "points", "tries", "keep", "feedback", "answer"]);

  function cleanAskBlock(raw, ctx) {
    const src = raw && typeof raw === "object" ? raw : {};
    const rawParts = Array.isArray(src.parts) ? src.parts : [];
    if (rawParts.length < 1 || rawParts.length > LIMITS.maxPartsPerAsk) {
      throw new Error("A question needs between 1 and " + LIMITS.maxPartsPerAsk + " parts.");
    }
    const intro = cleanShowList(src.intro, ctx, true);
    const numbers = cleanNumbers(src.numbers, rawParts.length);

    let anonAllowed = true;
    const parts = [];
    for (let i = 0; i < rawParts.length; i++) {
      const p = rawParts[i];
      if (!p || typeof p !== "object" || typeof p.kind !== "string") {
        throw new Error("Each question part needs a kind.");
      }
      const def = Object.prototype.hasOwnProperty.call(partKinds, p.kind) ? partKinds[p.kind] : null;
      if (!def) {
        // Unknown part kind: keep verbatim.
        parts.push(clone(p));
        continue;
      }
      if (def.canBeAnonymous === false) anonAllowed = false;
      const prompt = cleanShowList(p.prompt, ctx, true);
      const rawPoints = p.points === undefined ? 1 : Number(p.points);
      const points = Number.isFinite(rawPoints) && rawPoints >= 0 && rawPoints <= LIMITS.maxPoints ? rawPoints : 1;
      const rawTries = p.tries === undefined ? 1 : Number(p.tries);
      const tries = Math.min(LIMITS.maxTries, Math.max(1, Math.floor(Number.isFinite(rawTries) ? rawTries : 1)));
      const keep = p.keep === "all" ? "all" : "latest";
      const feedback = Boolean(p.feedback);
      const answer = def.clean(p.answer || {}, {
        vars: numbers.vars,
        parts: rawParts,
        partIndex: i,
        origin: ctx && ctx.origin,
      });
      const cleanedPart = {
        id: typeof p.id === "string" && p.id.trim() ? p.id.trim() : makeId("prt_"),
        kind: p.kind,
        prompt,
        points,
        tries,
        keep,
        feedback,
        answer,
      };
      parts.push(copyUnknownKeys(p, cleanedPart, PART_KNOWN_KEYS));
    }

    const out = {
      type: "ask",
      id: typeof src.id === "string" && src.id.trim() ? src.id.trim() : makeId("ask_"),
      anonymous: anonAllowed ? Boolean(src.anonymous) : false,
      intro,
      numbers,
      parts,
    };
    return copyUnknownKeys(src, out, ASK_KNOWN_KEYS);
  }

  function cleanBlock(raw, ctx) {
    if (!raw || typeof raw !== "object" || typeof raw.type !== "string") {
      throw new Error("Invalid block.");
    }
    if (raw.type === "ask") return cleanAskBlock(raw, ctx);
    const def = Object.prototype.hasOwnProperty.call(showTypes, raw.type) ? showTypes[raw.type] : null;
    if (!def) {
      return clone(raw);
    }
    return def.clean(raw, ctx);
  }

  // ---- Student copy helpers ----
  function toStudentShowList(rawList, opts) {
    const list = Array.isArray(rawList) ? rawList : [];
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (!b || typeof b !== "object" || typeof b.type !== "string") continue;
      const def = Object.prototype.hasOwnProperty.call(showTypes, b.type) ? showTypes[b.type] : null;
      if (!def) {
        out.push({ type: String(b.type), id: String(b.id || ""), unknown: true });
        continue;
      }
      out.push(def.toStudent(b, opts));
    }
    return out;
  }

  function buildStudentVars(rawVars) {
    if (!Array.isArray(rawVars)) return [];
    const out = [];
    for (let i = 0; i < rawVars.length; i++) {
      const v = rawVars[i];
      if (!v || typeof v !== "object") continue;
      const item = {
        name: String(v.name || ""),
        min: Number(v.min),
        max: Number(v.max),
        step: Number(v.step) || 1,
      };
      if (Number.isInteger(v.decimals) && v.decimals >= 0 && v.decimals <= 6) {
        item.decimals = v.decimals;
      }
      out.push(item);
    }
    return out;
  }

  function convertBlockForStudent(block, opts, helpers) {
    if (!block || typeof block !== "object" || typeof block.type !== "string") return null;
    const useHelpers = Boolean(helpers);
    const mapShow = (list) => {
      const arr = Array.isArray(list) ? list : [];
      const out = [];
      for (let i = 0; i < arr.length; i++) {
        const sb = arr[i];
        if (!sb || typeof sb !== "object") continue;
        const sDef = Object.prototype.hasOwnProperty.call(showTypes, sb.type) ? showTypes[sb.type] : null;
        if (!sDef) {
          out.push({ type: String(sb.type || "unknown"), id: String(sb.id || ""), unknown: true });
          continue;
        }
        const built = useHelpers && typeof sDef.buildPayload === "function"
          ? sDef.buildPayload(sb, helpers)
          : sDef.toStudent(sb, opts);
        if (built) out.push(built);
      }
      return out;
    };
    if (block.type === "ask") {
      const includeKey = Boolean(opts && opts.includeKey);
      const numSrc = block.numbers && typeof block.numbers === "object" ? block.numbers : {};
      const parts = Array.isArray(block.parts) ? block.parts : [];
      const studentParts = [];
      // Instant feedback is worked out on the student's page, so it also needs the formulas of the parts its formula uses.
      const needsKey = [];
      for (let i = parts.length - 1; i >= 0; i--) {
        if (parts[i] && parts[i].answer && (parts[i].feedback || needsKey[i])) {
          getFormulaPartRefs(parts[i].answer.formula).forEach((r) => { needsKey[r.index] = true; });
        }
      }
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        if (!p || typeof p !== "object" || typeof p.kind !== "string") continue;
        const pDef = Object.prototype.hasOwnProperty.call(partKinds, p.kind) ? partKinds[p.kind] : null;
        if (!pDef) {
          studentParts.push({ id: String(p.id || ""), kind: String(p.kind || "unknown"), unknown: true });
          continue;
        }
        const keepKey = includeKey || needsKey[i] || Boolean(p.feedback);
        const builtAns = useHelpers && typeof pDef.buildPayload === "function"
          ? pDef.buildPayload(p.answer || {}, { includeKey: keepKey }, helpers)
          : pDef.toStudent(p.answer || {}, { includeKey: keepKey });
        studentParts.push({
          id: String(p.id || ""),
          kind: p.kind,
          prompt: mapShow(p.prompt),
          points: Number.isFinite(Number(p.points)) ? Number(p.points) : 1,
          tries: Math.min(LIMITS.maxTries, Math.max(1, Number(p.tries) || 1)),
          keep: p.keep === "all" ? "all" : "latest",
          feedback: Boolean(p.feedback),
          answer: builtAns,
        });
      }
      return {
        type: "ask",
        id: String(block.id || ""),
        anonymous: Boolean(block.anonymous),
        intro: mapShow(block.intro),
        numbers: {
          vars: buildStudentVars(numSrc.vars),
          same: Boolean(numSrc.same),
          newEachTry: Boolean(numSrc.newEachTry),
        },
        parts: studentParts,
      };
    }
    const def = Object.prototype.hasOwnProperty.call(showTypes, block.type) ? showTypes[block.type] : null;
    if (!def) {
      return { type: String(block.type), id: String(block.id || ""), unknown: true };
    }
    return useHelpers && typeof def.buildPayload === "function"
      ? def.buildPayload(block, helpers)
      : def.toStudent(block, opts);
  }

  function toStudentBlock(block, opts) {
    return convertBlockForStudent(block, opts, null);
  }

  function buildPayloadBlock(block, opts, helpers) {
    return convertBlockForStudent(block, opts, helpers || {});
  }

  // ---- Inspection helpers ----
  function isAskAnonymous(askBlock) {
    if (!askBlock || !askBlock.anonymous) return false;
    const parts = Array.isArray(askBlock.parts) ? askBlock.parts : [];
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (!p) continue;
      const def = Object.prototype.hasOwnProperty.call(partKinds, p.kind) ? partKinds[p.kind] : null;
      if (def && def.canBeAnonymous === false) return false;
    }
    return true;
  }

  function screenIsAnonymous(screen) {
    const blocks = Array.isArray(screen && screen.blocks) ? screen.blocks : [];
    for (let i = 0; i < blocks.length; i++) {
      if (blocks[i] && blocks[i].type === "ask") return isAskAnonymous(blocks[i]);
    }
    return false;
  }

  function screenAnswerLimit(screen) {
    const blocks = Array.isArray(screen && screen.blocks) ? screen.blocks : [];
    let total = 0;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (!b || b.type !== "ask") continue;
      const parts = Array.isArray(b.parts) ? b.parts : [];
      for (let j = 0; j < parts.length; j++) {
        total += Math.min(LIMITS.maxTries, Math.max(1, Number((parts[j] && parts[j].tries) || 1)));
      }
    }
    return Math.max(1, total);
  }

  function hasUnknownInShowList(list) {
    const arr = Array.isArray(list) ? list : [];
    for (let i = 0; i < arr.length; i++) {
      const b = arr[i];
      if (!b || typeof b !== "object") continue;
      if (!Object.prototype.hasOwnProperty.call(showTypes, b.type)) return b.type || "unknown";
    }
    return null;
  }

  function findUnknownTypeInDeck(deck) {
    const screens = Array.isArray(deck && deck.screens) ? deck.screens : [];
    for (let si = 0; si < screens.length; si++) {
      const s = screens[si];
      const blocks = Array.isArray(s && s.blocks) ? s.blocks : [];
      for (let bi = 0; bi < blocks.length; bi++) {
        const b = blocks[bi];
        if (!b || typeof b !== "object") continue;
        if (b.type === "ask") {
          const iu = hasUnknownInShowList(b.intro);
          if (iu) return { screenIdx: si, screenTitle: s.title || ("Screen " + (si + 1)), type: iu };
          const parts = Array.isArray(b.parts) ? b.parts : [];
          for (let pi = 0; pi < parts.length; pi++) {
            const p = parts[pi];
            if (!p || !Object.prototype.hasOwnProperty.call(partKinds, p.kind)) {
              return { screenIdx: si, screenTitle: s.title || ("Screen " + (si + 1)), type: (p && p.kind) || "unknown" };
            }
            const pu = hasUnknownInShowList(p.prompt);
            if (pu) return { screenIdx: si, screenTitle: s.title || ("Screen " + (si + 1)), type: pu };
          }
        } else if (!Object.prototype.hasOwnProperty.call(showTypes, b.type)) {
          return { screenIdx: si, screenTitle: s.title || ("Screen " + (si + 1)), type: b.type || "unknown" };
        }
      }
    }
    return null;
  }

  function collectPictureIdsFromShowList(list, out) {
    const arr = Array.isArray(list) ? list : [];
    for (let i = 0; i < arr.length; i++) {
      const b = arr[i];
      if (!b || typeof b !== "object") continue;
      const def = Object.prototype.hasOwnProperty.call(showTypes, b.type) ? showTypes[b.type] : null;
      if (def && typeof def.pictureIds === "function") {
        const ids = def.pictureIds(b);
        for (let j = 0; j < ids.length; j++) out.add(ids[j]);
      }
    }
  }

  function collectDeckPictureIds(deck) {
    const out = new Set();
    const screens = Array.isArray(deck && deck.screens) ? deck.screens : [];
    for (let i = 0; i < screens.length; i++) {
      const blocks = Array.isArray(screens[i] && screens[i].blocks) ? screens[i].blocks : [];
      for (let j = 0; j < blocks.length; j++) {
        const b = blocks[j];
        if (!b || typeof b !== "object") continue;
        if (b.type === "ask") {
          collectPictureIdsFromShowList(b.intro, out);
          const parts = Array.isArray(b.parts) ? b.parts : [];
          for (let k = 0; k < parts.length; k++) {
            collectPictureIdsFromShowList(parts[k] && parts[k].prompt, out);
          }
        } else {
          collectPictureIdsFromShowList([b], out);
        }
      }
    }
    return out;
  }

  function findPartInDeck(deck, partId) {
    const screens = Array.isArray(deck && deck.screens) ? deck.screens : [];
    for (let si = 0; si < screens.length; si++) {
      const s = screens[si];
      const blocks = Array.isArray(s && s.blocks) ? s.blocks : [];
      for (let bi = 0; bi < blocks.length; bi++) {
        const b = blocks[bi];
        if (!b || b.type !== "ask") continue;
        const parts = Array.isArray(b.parts) ? b.parts : [];
        for (let pi = 0; pi < parts.length; pi++) {
          if (parts[pi] && parts[pi].id === partId) {
            return { screen: s, screenIdx: si, ask: b, part: parts[pi], partIdx: pi };
          }
        }
      }
    }
    return null;
  }

  function getScreenAsk(screen) {
    const blocks = Array.isArray(screen && screen.blocks) ? screen.blocks : [];
    for (let i = 0; i < blocks.length; i++) {
      if (blocks[i] && blocks[i].type === "ask") return blocks[i];
    }
    return null;
  }

  function getPartKindDef(kind) {
    return (typeof kind === "string" && Object.prototype.hasOwnProperty.call(partKinds, kind))
      ? partKinds[kind]
      : null;
  }

  function getShowTypeDef(type) {
    return (typeof type === "string" && Object.prototype.hasOwnProperty.call(showTypes, type))
      ? showTypes[type]
      : null;
  }

  return {
    LIMITS,
    showTypes,
    partKinds,
    makeId,
    clone,
    partLabel,
    lessonTabLabel,
    isJpegHeader,
    isPdfHeader,
    decimalsOfStep,
    parseNumberAnswer,
    screenLabel,
    cleanNumbers,
    cleanShowList,
    cleanAskBlock,
    cleanBlock,
    toStudentShowList,
    toStudentBlock,
    buildPayloadBlock,
    isAskAnonymous,
    screenIsAnonymous,
    screenAnswerLimit,
    findUnknownTypeInDeck,
    collectDeckPictureIds,
    findPartInDeck,
    getScreenAsk,
    partRefName,
    partIndexFromRef,
    normalizeTextSize,
    getFormulaPartRefs,
    gradeContext,
    updateFormulaPartRefs,
    getPartKindDef,
    getShowTypeDef,
  };
});
