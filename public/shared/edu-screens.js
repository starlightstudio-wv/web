/**
 * Starlight EDU — Shared Screen Renderer & Grader (edu-screens.js)
 *
 * Published later at /shared/edu-screens.js.
 * Used by Starlight Educator (preview & projector) and Starlight Live (students).
 * All text is set with textContent only (no HTML, no Markdown).
 * © 2026 Jeff Groff. All rights reserved. Licensed exclusively to Starlight Studio.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    const math = require("./edu-math.js");
    const proto = require("./edu-protocol.js");
    module.exports = factory(math, proto);
  } else {
    root.StarlightEduScreens = factory(root.StarlightEduMath, root.StarlightEduProtocol);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (EduMath, EduProtocol) {
  "use strict";

  const PDF_TOO_LARGE_MSG = "This PDF is too big to send here. Ask your teacher for another way to hand it in.";
  const MAX_PHOTO_DIM = 1600;
  const MAX_PIC_DIM = 1280;
  const MAX_PIC_BYTES = 250 * 1024;
  const PHOTO_QUALITY_STEPS = [0.85, 0.80, 0.75, 0.70, 0.65, 0.60, 0.55, 0.50];
  const PIC_QUALITY_STEPS = [0.80, 0.75, 0.70, 0.65, 0.60, 0.55, 0.50];
  const DEFAULT_ENVELOPE_OVERHEAD = 1024;

  let activeSpeech = { synth: null, btn: null };

  function joinSpeech(parts) {
    let out = "";
    for (let i = 0; i < (parts || []).length; i++) {
      const s = String(parts[i] == null ? "" : parts[i]).trim();
      if (!s) continue;
      if (!out) {
        out = s;
      } else if (/[.!?]$/.test(out)) {
        out += " " + s;
      } else {
        out += ". " + s;
      }
    }
    return out;
  }

  function cloneValue(obj) {
    return JSON.parse(JSON.stringify(obj));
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

  function formatValues(values, specVars) {
    const out = {};
    if (!values || typeof values !== "object") return out;
    const byName = {};
    if (Array.isArray(specVars)) {
      for (let i = 0; i < specVars.length; i++) {
        const v = specVars[i];
        if (v && v.name) byName[String(v.name)] = v;
      }
    }
    const keys = Object.keys(values);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const num = Number(values[k]);
      const v = byName[k];
      if (!Number.isFinite(num)) {
        out[k] = String(values[k]);
      } else if (v && Number.isInteger(v.decimals) && v.decimals >= 0 && v.decimals <= 6) {
        out[k] = num.toFixed(v.decimals);
      } else if (v && v.step != null) {
        out[k] = num.toFixed(decimalsOfStep(v.step));
      } else {
        out[k] = String(values[k]);
      }
    }
    return out;
  }

  function substituteVars(text, vars) {
    const str = String(text || "");
    if (!vars || typeof vars !== "object") return str;
    return str.replace(/\{([a-zA-Z][a-zA-Z0-9_]*)\}/g, function (match, name) {
      if (Object.prototype.hasOwnProperty.call(vars, name)) {
        return String(vars[name]);
      }
      return match;
    });
  }

  function appendMultilineText(el, text) {
    const lines = String(text || "").split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (i > 0) el.appendChild(document.createElement("br"));
      el.appendChild(document.createTextNode(lines[i]));
    }
  }

  function isPdfHeader(bytes) {
    if (!bytes || bytes.length < 5) return false;
    return (
      bytes[0] === 0x25 && // %
      bytes[1] === 0x50 && // P
      bytes[2] === 0x44 && // D
      bytes[3] === 0x46 && // F
      bytes[4] === 0x2d    // -
    );
  }

  function isJpegHeader(bytes) {
    if (!bytes || bytes.length < 3) return false;
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }

  function pickLocalVoice(speechSynth, lang) {
    if (!speechSynth || typeof speechSynth.getVoices !== "function") return null;
    const voices = speechSynth.getVoices() || [];
    const locals = voices.filter((v) => v && v.localService === true);
    if (locals.length === 0) return null;
    const rawLang = String(
      lang ||
      (typeof document !== "undefined" && document.documentElement && document.documentElement.lang) ||
      "en"
    ).toLowerCase();
    const prefix = rawLang.split("-")[0] || "en";
    const exact = locals.find((v) => String(v.lang || "").toLowerCase() === rawLang);
    if (exact) return exact;
    const langMatch = locals.find((v) => String(v.lang || "").toLowerCase().startsWith(prefix));
    return langMatch || locals[0];
  }

  function stopReadAloud(speechSynth) {
    const synth = speechSynth || activeSpeech.synth || (typeof window !== "undefined" ? window.speechSynthesis : null);
    if (synth && typeof synth.cancel === "function") {
      try { synth.cancel(); } catch {}
    }
    if (activeSpeech.btn) {
      activeSpeech.btn.setAttribute("aria-pressed", "false");
      activeSpeech.btn.classList.remove("is-speaking");
      activeSpeech.btn = null;
    }
    activeSpeech.synth = null;
  }

  function createReadAloudButton(getText, opts) {
    const options = opts && typeof opts === "object" ? opts : {};
    const synth = options.speechSynthesis || (typeof window !== "undefined" ? window.speechSynthesis : null);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "edu-read-aloud-btn";
    btn.textContent = "\uD83D\uDD0A Read aloud";
    btn.setAttribute("aria-label", "Read aloud");
    btn.setAttribute("aria-pressed", "false");

    const syncVisibility = () => {
      const voice = pickLocalVoice(synth, options.lang);
      btn.hidden = !voice;
      btn.style.display = voice ? "" : "none";
    };
    syncVisibility();
    if (synth && typeof synth.addEventListener === "function") {
      synth.addEventListener("voiceschanged", syncVisibility);
    }

    btn.addEventListener("click", () => {
      const voice = pickLocalVoice(synth, options.lang);
      if (!voice || !synth) return;
      const wasActive = activeSpeech.btn === btn;
      stopReadAloud(synth);
      if (wasActive) return;
      const text = typeof getText === "function" ? String(getText() || "").trim() : String(getText || "").trim();
      if (!text) return;
      const Utter = options.SpeechSynthesisUtterance || (typeof SpeechSynthesisUtterance !== "undefined" ? SpeechSynthesisUtterance : null);
      if (!Utter) return;
      const u = new Utter(text);
      u.voice = voice;
      u.lang = voice.lang || "en";
      activeSpeech.synth = synth;
      activeSpeech.btn = btn;
      btn.setAttribute("aria-pressed", "true");
      btn.classList.add("is-speaking");
      const done = () => {
        if (activeSpeech.btn === btn) {
          btn.setAttribute("aria-pressed", "false");
          btn.classList.remove("is-speaking");
          activeSpeech.btn = null;
          activeSpeech.synth = null;
        }
      };
      u.onend = done;
      u.onerror = done;
      synth.speak(u);
    });

    btn._eduSyncVoice = syncVisibility;
    btn._eduDisposeVoice = () => {
      if (synth && typeof synth.removeEventListener === "function") {
        synth.removeEventListener("voiceschanged", syncVisibility);
      }
    };
    return btn;
  }

  async function canvasToJpegBytes(canvas, quality) {
    if (typeof canvas.toBlob === "function") {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      if (!blob) throw new Error("Could not encode photo.");
      const buf = typeof blob.arrayBuffer === "function"
        ? await blob.arrayBuffer()
        : await new Response(blob).arrayBuffer();
      return new Uint8Array(buf);
    }
    if (typeof canvas.toDataURL === "function") {
      const dataUrl = canvas.toDataURL("image/jpeg", quality);
      const b64 = String(dataUrl).split(",")[1] || "";
      return EduProtocol.base64ToBytes(b64);
    }
    throw new Error("Canvas export is not available.");
  }

  async function shrinkPhotoToJpeg(fileOrBlob, opts) {
    const options = opts && typeof opts === "object" ? opts : {};
    const maxDim = Number(options.maxDim) || MAX_PHOTO_DIM;
    const maxBytes = Number(options.maxBytes) || (EduProtocol && EduProtocol.MAX_ITEM_BYTES) || 921600;
    const targetBytes = Number(options.targetBytes) || maxBytes;
    const estimateSize = typeof options.estimateEncryptedSize === "function"
      ? options.estimateEncryptedSize
      : (byteLen) => byteLen + DEFAULT_ENVELOPE_OVERHEAD;
    const bitmapFn = typeof options.createImageBitmap === "function"
      ? options.createImageBitmap
      : (typeof createImageBitmap === "function" ? createImageBitmap : null);
    const makeCanvas = typeof options.createCanvas === "function"
      ? options.createCanvas
      : () => document.createElement("canvas");
    const qualities = Array.isArray(options.qualities) && options.qualities.length > 0
      ? options.qualities
      : PHOTO_QUALITY_STEPS;

    if (!bitmapFn) throw new Error("This browser cannot resize photos.");
    const bmp = await bitmapFn(fileOrBlob, { imageOrientation: "from-image" });
    try {
      let w = Number(bmp.width) || 0;
      let h = Number(bmp.height) || 0;
      if (w <= 0 || h <= 0) throw new Error("Invalid image size.");
      if (w > maxDim || h > maxDim) {
        const scale = maxDim / Math.max(w, h);
        w = Math.max(1, Math.round(w * scale));
        h = Math.max(1, Math.round(h * scale));
      }
      const canvas = makeCanvas();
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(bmp, 0, 0, w, h);

      let lastUnderMax = null;
      for (let i = 0; i < qualities.length; i++) {
        const q = qualities[i];
        const bytes = await canvasToJpegBytes(canvas, q);
        const est = estimateSize(bytes.length);
        if (est <= targetBytes) {
          return { bytes, width: w, height: h, quality: q, type: "image/jpeg" };
        }
        if (est <= maxBytes) {
          lastUnderMax = { bytes, width: w, height: h, quality: q, type: "image/jpeg" };
        }
      }
      if (lastUnderMax) return lastUnderMax;
      throw new Error("This photo is too big to send here.");
    } finally {
      if (bmp && typeof bmp.close === "function") bmp.close();
    }
  }

  function forStudents(screen, opts) {
    const includeKey = Boolean(opts && opts.includeKey);
    const out = {
      id: String(screen.id || ""),
      title: String(screen.title || ""),
      anonymous: Boolean(screen.anonymous),
      notes: Boolean(screen.notes),
      blocks: [],
    };
    const deckPos = opts && Number.isInteger(opts.n) && opts.n > 0
      ? opts.n
      : (Number.isInteger(screen.n) && screen.n > 0 ? screen.n : null);
    if (deckPos !== null) out.n = deckPos;

    const mapPromptBlock = (p) => {
      if (!p || typeof p !== "object") return null;
      if (p.type === "picture") {
        return {
          type: "picture",
          id: String(p.id || ""),
          part: Number.isInteger(p.part) ? p.part : 0,
          alt: String(p.alt || "").slice(0, 200),
          caption: String(p.caption || "").slice(0, 200),
          w: Number(p.w) || 0,
          h: Number(p.h) || 0,
        };
      }
      return {
        type: "text",
        text: String(p.text || ""),
        readAloud: Boolean(p.readAloud),
      };
    };

    const blocks = Array.isArray(screen.blocks) ? screen.blocks : [];
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (!b || typeof b !== "object") continue;
      if (b.type === "text") {
        out.blocks.push({ type: "text", text: String(b.text || ""), readAloud: Boolean(b.readAloud) });
        continue;
      }
      if (b.type === "picture") {
        out.blocks.push({
          type: "picture",
          id: String(b.id || ""),
          part: Number.isInteger(b.part) ? b.part : 0,
          alt: String(b.alt || "").slice(0, 200),
          caption: String(b.caption || "").slice(0, 200),
          w: Number(b.w) || 0,
          h: Number(b.h) || 0,
        });
        continue;
      }
      if (b.type === "page") {
        out.blocks.push({
          type: "page",
          id: String(b.id || ""),
          path: String(b.path || ""),
          title: String(b.title || "Lesson"),
          tab: typeof b.tab === "string" ? b.tab : "",
        });
        continue;
      }
      if (b.type === "ask") {
        const keepKey = includeKey || Boolean(b.feedbackNow);
        const ans = b.answer && typeof b.answer === "object" ? b.answer : {};
        const studentAns = { kind: String(ans.kind || "text") };
        if (studentAns.kind === "choice") {
          studentAns.options = Array.isArray(ans.options)
            ? ans.options.map((o) => ({ id: String(o.id), text: String(o.text || "") }))
            : [];
          studentAns.multiple = Boolean(ans.multiple);
          studentAns.shuffle = Boolean(ans.shuffle);
          if (keepKey) {
            studentAns.correct = Array.isArray(ans.correct) ? ans.correct.map(String) : [];
          }
        } else if (studentAns.kind === "number") {
          studentAns.vars = Array.isArray(ans.vars) ? cloneValue(ans.vars) : [];
          studentAns.units = Array.isArray(ans.units) ? ans.units.map(String) : [];
          studentAns.angles = ans.angles === "rad" ? "rad" : "deg";
          studentAns.newValuesEachTry = Boolean(ans.newValuesEachTry);
          studentAns.sameNumbers = Boolean(ans.sameNumbers);
          if (keepKey) {
            studentAns.formula = String(ans.formula || "");
            studentAns.tolerance = ans.tolerance
              ? cloneValue(ans.tolerance)
              : { type: "percent", value: 2 };
          }
        } else if (studentAns.kind === "text") {
          studentAns.maxChars = Math.min(500, Math.max(1, Number(ans.maxChars) || 200));
        } else if (studentAns.kind === "attach") {
          const allowed = Array.isArray(ans.accept)
            ? ans.accept.filter((k) => k === "receipt" || k === "photo" || k === "pdf")
            : [];
          studentAns.accept = allowed.length > 0 ? [...new Set(allowed)] : ["receipt"];
          studentAns.lesson = typeof ans.lesson === "string" && ans.lesson.trim() ? ans.lesson.trim() : null;
        }

        out.blocks.push({
          type: "ask",
          id: String(b.id || ""),
          prompt: Array.isArray(b.prompt) ? b.prompt.map(mapPromptBlock).filter(Boolean) : [],
          answer: studentAns,
          submit: {
            max: Math.min(10, Math.max(1, Number((b.submit && b.submit.max) || 1))),
            keep: b.submit && b.submit.keep === "all" ? "all" : "latest",
          },
          points: Number.isFinite(Number(b.points)) ? Number(b.points) : 1,
          feedbackNow: Boolean(b.feedbackNow),
        });
      }
    }
    return out;
  }

  function grade(askBlock, answer, values) {
    if (!askBlock || !askBlock.answer) return null;
    const spec = askBlock.answer;
    const max = Number.isFinite(Number(askBlock.points)) ? Number(askBlock.points) : 1;

    if (spec.kind === "text" || spec.kind === "attach") {
      return null;
    }

    if (spec.kind === "choice") {
      const expected = Array.isArray(spec.correct)
        ? [...new Set(spec.correct.map(String))].sort()
        : [];
      const given = answer && Array.isArray(answer.choice)
        ? [...new Set(answer.choice.map(String))].sort()
        : [];
      const ok =
        expected.length === given.length &&
        expected.every((v, i) => v === given[i]);
      return { earned: ok ? max : 0, max, correct: ok };
    }

    if (spec.kind === "number") {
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
      let expectedVal;
      try {
        const tree = EduMath.parse(String(spec.formula || ""));
        expectedVal = EduMath.evaluate(tree, values || {}, {
          angles: spec.angles === "rad" ? "rad" : "deg",
        });
      } catch {
        return { earned: 0, max, correct: false };
      }
      const ok = EduMath.checkNumber(givenVal, expectedVal, spec.tolerance);
      return { earned: ok ? max : 0, max, correct: ok };
    }

    return null;
  }

  async function computeAskValues(askBlock, screenKeyRaw, slot, tryNo) {
    const spec = askBlock && askBlock.answer;
    if (!spec || spec.kind !== "number" || !Array.isArray(spec.vars) || spec.vars.length === 0) {
      return {};
    }
    if (spec.sameNumbers) { slot = 1; tryNo = 1; } // The teacher chose the same numbers for everyone.
    const effectiveTry = spec.newValuesEachTry && !spec.sameNumbers ? Math.max(1, Number(tryNo) || 1) : 1;
    if (!screenKeyRaw) {
      const fallback = {};
      for (const v of spec.vars) fallback[v.name] = Number(v.min);
      return fallback;
    }
    return EduProtocol.randomValues(screenKeyRaw, askBlock.id, slot || 1, effectiveTry, spec.vars);
  }

  async function render(container, studentScreen, ctx) {
    const options = ctx && typeof ctx === "object" ? ctx : {};
    const slot = Number(options.slot) || 1;
    const screenKeyRaw = options.screenKey || null;
    const drafts = options.drafts || {};
    const submissionCounts = options.submissionCounts || {};
    const submissionStatuses = options.submissionStatuses || {};
    const submissionFeedback = options.submissionFeedback || {};
    const closed = Boolean(options.closed);
    const readOnly = Boolean(options.readOnly);
    const onDraft = typeof options.onDraft === "function" ? options.onDraft : null;
    const onSubmit = typeof options.onSubmit === "function" ? options.onSubmit : null;
    const onOpenPage = typeof options.onOpenPage === "function" ? options.onOpenPage : null;
    const onKeepNotes = typeof options.onKeepNotes === "function" ? options.onKeepNotes : null;
    const partsList = Array.isArray(options.parts) ? options.parts : [];
    const objectUrls = Array.isArray(options.objectUrls) ? options.objectUrls : [];
    const voiceBtns = [];
    const origin = options.origin || (typeof location !== "undefined" ? location.origin : "https://starlightstudio.cc");

    if (typeof container._eduCleanup === "function") {
      try { container._eduCleanup(); } catch {}
    }

    container.textContent = "";
    const wrap = document.createElement("div");
    wrap.className = "edu-screen-body";

    const openLightbox = (url, alt, caption) => {
      const overlay = document.createElement("div");
      overlay.className = "edu-picture-lightbox";
      overlay.setAttribute("role", "dialog");
      overlay.setAttribute("aria-label", alt || "Picture");
      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "edu-lightbox-close";
      closeBtn.textContent = "Close";
      const img = document.createElement("img");
      img.className = "edu-lightbox-img";
      img.src = url;
      img.alt = alt || "";
      const dismiss = () => overlay.remove();
      closeBtn.addEventListener("click", dismiss);
      overlay.addEventListener("click", (e) => { if (e.target === overlay || e.target === img) dismiss(); });
      overlay.appendChild(closeBtn);
      overlay.appendChild(img);
      if (caption) {
        const cap = document.createElement("p");
        cap.className = "edu-lightbox-caption";
        cap.textContent = caption;
        overlay.appendChild(cap);
      }
      document.body.appendChild(overlay);
    };

    const renderPictureBlock = (picBlock) => {
      const fig = document.createElement("figure");
      fig.className = "edu-picture-block";
      const partIdx = Number.isInteger(picBlock.part) ? picBlock.part : -1;
      const bytes = (partIdx >= 0 && partsList[partIdx]) ? partsList[partIdx] : null;
      if (!bytes || !isJpegHeader(bytes)) {
        const ph = document.createElement("p");
        ph.className = "edu-picture-missing";
        ph.textContent = picBlock.alt ? "Picture: " + picBlock.alt : "Picture unavailable.";
        fig.appendChild(ph);
      } else {
        const url = URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
        objectUrls.push(url);
        const img = document.createElement("img");
        img.className = "edu-picture-img";
        img.src = url;
        img.alt = String(picBlock.alt || "");
        img.style.maxWidth = "100%";
        if (picBlock.w > 0 && picBlock.h > 0) {
          img.width = picBlock.w;
          img.height = picBlock.h;
        }
        img.addEventListener("click", () => openLightbox(url, picBlock.alt, picBlock.caption));
        fig.appendChild(img);
      }
      if (picBlock.caption) {
        const cap = document.createElement("figcaption");
        cap.className = "edu-picture-caption";
        cap.textContent = String(picBlock.caption);
        fig.appendChild(cap);
      }
      return fig;
    };

    if (studentScreen.title) {
      const h = document.createElement("h2");
      h.className = "edu-screen-title";
      h.textContent = studentScreen.title;
      wrap.appendChild(h);
    }

    if (studentScreen.anonymous) {
      const note = document.createElement("p");
      note.className = "edu-anon-note";
      note.textContent = "This poll doesn't show your name to your teacher.";
      wrap.appendChild(note);
    }

    if (closed) {
      const closedNote = document.createElement("p");
      closedNote.className = "edu-closed-note";
      closedNote.textContent = "Answers are closed.";
      wrap.appendChild(closedNote);
    }

    const blocks = Array.isArray(studentScreen.blocks) ? studentScreen.blocks : [];
    const screenPicAlts = blocks.filter((b) => b && b.type === "picture" && b.alt).map((b) => String(b.alt));

    for (let bi = 0; bi < blocks.length; bi++) {
      const block = blocks[bi];
      if (!block) continue;

      if (block.type === "text") {
        const row = document.createElement("div");
        row.className = "edu-text-row";
        const p = document.createElement("p");
        p.className = "edu-text-block";
        appendMultilineText(p, block.text);
        row.appendChild(p);
        if (block.readAloud) {
          const speakParts = [String(block.text || "")];
          const nextBlock = blocks[bi + 1];
          if (nextBlock && nextBlock.type === "picture" && nextBlock.alt) {
            speakParts.push(String(nextBlock.alt));
          } else if (bi === 0 && screenPicAlts.length > 0 && !blocks.some((x, xi) => xi > 0 && x && x.type === "text" && x.readAloud)) {
            speakParts.push(joinSpeech(screenPicAlts));
          }
          const btn = createReadAloudButton(joinSpeech(speakParts), {
            speechSynthesis: options.speechSynthesis,
            lang: options.lang,
          });
          voiceBtns.push(btn);
          row.appendChild(btn);
        }
        wrap.appendChild(row);
        continue;
      }

      if (block.type === "picture") {
        wrap.appendChild(renderPictureBlock(block));
        continue;
      }

      if (block.type === "page") {
        const card = document.createElement("div");
        card.className = "edu-page-card";
        if (!EduProtocol || !EduProtocol.isAllowedPagePath(block.path, origin)) {
          const msg = document.createElement("p");
          msg.className = "edu-page-refused";
          msg.textContent = "This page can't open here.";
          card.appendChild(msg);
        } else {
          const title = document.createElement("p");
          title.className = "edu-page-title";
          title.textContent = String(block.title || "Lesson");
          card.appendChild(title);
          if (onOpenPage && !readOnly) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "edu-open-page-btn";
            btn.textContent = "Open lesson";
            btn.addEventListener("click", () => onOpenPage(block));
            card.appendChild(btn);
          }
        }
        wrap.appendChild(card);
        continue;
      }

      if (block.type === "pageTitle") {
        const noteCard = document.createElement("div");
        noteCard.className = "edu-page-card";
        const t = document.createElement("p");
        t.className = "edu-page-title";
        t.textContent = "Lesson: " + String(block.title || "Lesson");
        noteCard.appendChild(t);
        wrap.appendChild(noteCard);
        continue;
      }

      if (block.type === "ask") {
        const askId = String(block.id || "");
        const maxSubs = Math.min(10, Math.max(1, Number((block.submit && block.submit.max) || 1)));
        const usedSubs = Number(submissionCounts[askId] || 0);
        const tryNo = usedSubs + 1;
        const limitReached = usedSubs >= maxSubs;
        const disabled = closed || readOnly || limitReached;

        const values = await computeAskValues(block, screenKeyRaw, slot, tryNo);
        const draft = drafts[askId] || {};

        const card = document.createElement("div");
        card.className = "edu-ask-block";
        card.dataset.askId = askId;

        const promptWrap = document.createElement("div");
        promptWrap.className = "edu-ask-prompt";
        const prompts = Array.isArray(block.prompt) ? block.prompt : [];
        const promptPicAlts = prompts.filter((pr) => pr && pr.type === "picture" && pr.alt).map((pr) => String(pr.alt));
        for (let pi = 0; pi < prompts.length; pi++) {
          const pr = prompts[pi];
          if (!pr) continue;
          if (pr.type === "picture") {
            promptWrap.appendChild(renderPictureBlock(pr));
            continue;
          }
          const pRow = document.createElement("div");
          pRow.className = "edu-text-row";
          const p = document.createElement("p");
          const displayValues = formatValues(values, block.answer && block.answer.vars);
          const subText = substituteVars(pr.text, displayValues);
          appendMultilineText(p, subText);
          pRow.appendChild(p);
          if (pr.readAloud) {
            const speakText = promptPicAlts.length > 0 ? joinSpeech([subText].concat(promptPicAlts)) : subText;
            const btn = createReadAloudButton(speakText, {
              speechSynthesis: options.speechSynthesis,
              lang: options.lang,
            });
            voiceBtns.push(btn);
            pRow.appendChild(btn);
          }
          promptWrap.appendChild(pRow);
        }
        card.appendChild(promptWrap);

        const spec = block.answer || { kind: "text" };
        let currentAnswer = null;
        const statusEl = document.createElement("span");
        statusEl.className = "edu-ask-status";

        if (spec.kind === "choice") {
          const opts = Array.isArray(spec.options) ? spec.options : [];
          let order = opts.map((_, idx) => idx);
          if (spec.shuffle && screenKeyRaw && opts.length > 1) {
            order = await EduProtocol.shuffleOrder(screenKeyRaw, askId, slot, opts.length);
          }
          const selected = new Set(Array.isArray(draft.choice) ? draft.choice.map(String) : []);
          const listEl = document.createElement("div");
          listEl.className = "edu-choice-list";

          const buttons = [];
          const syncChoice = () => {
            for (const item of buttons) {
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
            btn.disabled = disabled;
            btn.textContent = substituteVars(opt.text, formatValues(values, spec.vars));
            btn.addEventListener("click", () => {
              if (disabled) return;
              if (spec.multiple) {
                if (selected.has(opt.id)) selected.delete(opt.id);
                else selected.add(opt.id);
              } else {
                selected.clear();
                selected.add(opt.id);
              }
              syncChoice();
              if (onDraft) onDraft(askId, { choice: Array.from(selected) });
            });
            buttons.push({ id: opt.id, btn });
            listEl.appendChild(btn);
          }
          syncChoice();
          card.appendChild(listEl);
        } else if (spec.kind === "number") {
          const row = document.createElement("div");
          row.className = "edu-number-row";

          const input = document.createElement("input");
          input.type = "text";
          input.inputMode = "decimal";
          input.className = "edu-number-input";
          input.placeholder = "Type a number";
          input.disabled = disabled;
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
            unitEl.disabled = disabled;
            for (const u of units) {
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

          const readNumberDraft = () => ({
            value: input.value.trim(),
            unit: units.length === 1 ? units[0] : (unitEl ? unitEl.value : ""),
            values,
          });
          currentAnswer = readNumberDraft();

          input.addEventListener("input", () => {
            currentAnswer = readNumberDraft();
            if (onDraft) onDraft(askId, currentAnswer);
          });
          if (unitEl) {
            unitEl.addEventListener("change", () => {
              currentAnswer = readNumberDraft();
              if (onDraft) onDraft(askId, currentAnswer);
            });
          }

          card.appendChild(row);
        } else if (spec.kind === "attach") {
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
            nameLbl.textContent = `${item.name} (${Math.max(1, Math.round(item.size / 1024))} KB)`;
            previewEl.appendChild(nameLbl);
          };

          const handlePhotoFile = async (file) => {
            if (!file || disabled) return;
            statusEl.textContent = "Shrinking photo…";
            try {
              const shrunk = await shrinkPhotoToJpeg(file);
              const safeName = String(file.name || "photo.jpg").replace(/\.[^.]+$/, "") + ".jpg";
              attachState.value = {
                kind: "photo",
                type: "image/jpeg",
                name: safeName,
                size: shrunk.bytes.length,
                bytes: shrunk.bytes,
              };
              showAttachPreview(attachState.value);
              statusEl.textContent = "Ready to send.";
            } catch (err) {
              attachState.value = null;
              showAttachPreview(null);
              statusEl.textContent = err && err.message ? err.message : "Could not read that photo.";
            }
          };

          const handlePdfFile = async (file) => {
            if (!file || disabled) return;
            statusEl.textContent = "Checking PDF…";
            try {
              const maxBytes = (EduProtocol && EduProtocol.MAX_ITEM_BYTES) || 921600;
              if (file.size + DEFAULT_ENVELOPE_OVERHEAD > maxBytes) {
                attachState.value = null;
                showAttachPreview(null);
                statusEl.textContent = PDF_TOO_LARGE_MSG;
                return;
              }
              const bytes = new Uint8Array(await file.arrayBuffer());
              if (!isPdfHeader(bytes)) {
                attachState.value = null;
                showAttachPreview(null);
                statusEl.textContent = "That file isn't a PDF.";
                return;
              }
              if (bytes.length + DEFAULT_ENVELOPE_OVERHEAD > maxBytes) {
                attachState.value = null;
                showAttachPreview(null);
                statusEl.textContent = PDF_TOO_LARGE_MSG;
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
              statusEl.textContent = "Ready to send.";
            } catch {
              attachState.value = null;
              showAttachPreview(null);
              statusEl.textContent = "Could not read that PDF.";
            }
          };

          if (acceptList.includes("receipt")) {
            const rNote = document.createElement("p");
            rNote.className = "edu-attach-receipt-note";
            const rawTitle = typeof spec.lessonTitle === "string" ? spec.lessonTitle.trim().slice(0, 120) : "";
            const lead = rawTitle ? `Open ${rawTitle} and tap ` : "Open your Starlight lesson and tap ";
            rNote.appendChild(document.createTextNode(lead));
            const btnName = document.createElement("strong");
            btnName.textContent = "Hand in to my teacher";
            rNote.appendChild(btnName);
            rNote.appendChild(document.createTextNode(" on your progress slip."));
            attachWrap.appendChild(rNote);
          }

          if (acceptList.includes("photo")) {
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

          if (acceptList.includes("pdf")) {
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
          card.appendChild(attachWrap);
          card._eduGetAttach = () => attachState.value;
          card._eduClearAttach = () => {
            attachState.value = null;
            showAttachPreview(null);
          };
          currentAnswer = {};
        } else {
          const maxChars = Math.min(500, Math.max(1, Number(spec.maxChars) || 200));
          const ta = document.createElement("textarea");
          ta.className = "edu-text-input";
          ta.rows = 3;
          ta.maxLength = maxChars;
          ta.disabled = disabled;
          ta.placeholder = "Type your answer";
          ta.value = typeof draft.text === "string" ? draft.text : "";

          const counter = document.createElement("div");
          counter.className = "edu-char-count";
          const updateCount = () => {
            counter.textContent = `${ta.value.length} / ${maxChars}`;
          };
          updateCount();

          currentAnswer = { text: ta.value };
          ta.addEventListener("input", () => {
            updateCount();
            currentAnswer = { text: ta.value };
            if (onDraft) onDraft(askId, currentAnswer);
          });

          card.appendChild(ta);
          card.appendChild(counter);
        }

        const footer = document.createElement("div");
        footer.className = "edu-ask-footer";

        if (!readOnly && onSubmit) {
          const subBtn = document.createElement("button");
          subBtn.type = "button";
          subBtn.className = "edu-submit-btn";
          subBtn.textContent = limitReached ? "Submitted" : "Submit";
          subBtn.disabled = disabled;
          subBtn.addEventListener("click", () => {
            if (disabled) return;
            let payload = currentAnswer;
            if (spec.kind === "number") {
              const raw = String((currentAnswer && currentAnswer.value) || "").trim();
              const num = Number(raw);
              if (raw === "" || !Number.isFinite(num)) {
                statusEl.textContent = "Please type a valid number.";
                return;
              }
              payload = {
                value: num,
                unit: (currentAnswer && currentAnswer.unit) || "",
                values,
              };
            } else if (spec.kind === "choice") {
              if (!currentAnswer || !Array.isArray(currentAnswer.choice) || currentAnswer.choice.length === 0) {
                statusEl.textContent = "Please pick an answer first.";
                return;
              }
            } else if (spec.kind === "text") {
              const txt = String((currentAnswer && currentAnswer.text) || "").trim();
              if (!txt) {
                statusEl.textContent = "Please type an answer first.";
                return;
              }
              payload = { text: txt };
            } else if (spec.kind === "attach") {
              const att = typeof card._eduGetAttach === "function" ? card._eduGetAttach() : null;
              if (!att || !att.bytes) {
                statusEl.textContent = "Please choose a file first.";
                return;
              }
              onSubmit(askId, {}, { block, values, tryNo, attach: att });
              if (typeof card._eduClearAttach === "function") card._eduClearAttach();
              return;
            }
            onSubmit(askId, payload, { block, values, tryNo });
          });
          footer.appendChild(subBtn);
        }

        const parts = [];
        if (submissionStatuses[askId]) parts.push(submissionStatuses[askId]);
        if (maxSubs > 1) parts.push(`${Math.min(usedSubs, maxSubs)} of ${maxSubs} sent`);
        if (submissionFeedback[askId]) parts.push(submissionFeedback[askId]);
        statusEl.textContent = parts.join(" · ");
        footer.appendChild(statusEl);

        card.appendChild(footer);
        wrap.appendChild(card);
      }
    }

    if (studentScreen.notes && onKeepNotes && !readOnly) {
      const notesBtn = document.createElement("button");
      notesBtn.type = "button";
      notesBtn.className = "edu-keep-notes-btn";
      notesBtn.textContent = "Keep in my notes";
      notesBtn.addEventListener("click", () => onKeepNotes(studentScreen, partsList, notesBtn));
      wrap.appendChild(notesBtn);
    }

    container.appendChild(wrap);
    container._eduCleanup = () => {
      stopReadAloud(options.speechSynthesis);
      for (let i = 0; i < voiceBtns.length; i++) {
        if (typeof voiceBtns[i]._eduDisposeVoice === "function") voiceBtns[i]._eduDisposeVoice();
      }
      while (objectUrls.length) {
        try { URL.revokeObjectURL(objectUrls.pop()); } catch {}
      }
    };
  }

  return {
    forStudents,
    render,
    grade,
    computeAskValues,
    substituteVars,
    formatValues,
    isPdfHeader,
    isJpegHeader,
    shrinkPhotoToJpeg,
    pickLocalVoice,
    stopReadAloud,
    createReadAloudButton,
    MAX_PIC_DIM,
    MAX_PIC_BYTES,
    PIC_QUALITY_STEPS,
    PDF_TOO_LARGE_MSG,
  };
});
