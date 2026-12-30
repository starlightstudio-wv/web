/**
 * Starlight EDU — Shared Screen Renderer & Grader (edu-screens.js)
 *
 * Published later at /shared/edu-screens.js.
 * Used by Starlight Educator (preview & projector) and Starlight Live (students).
 * Delegates all per-type logic to StarlightEduBlocks (edu-blocks.js).
 * All text is set with textContent only (no HTML, no Markdown).
 * © 2026 Jeff Groff. All rights reserved. Licensed exclusively to Starlight Studio.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    const math = require("./edu-math.js");
    const proto = require("./edu-protocol.js");
    const blocks = require("./edu-blocks.js");
    module.exports = factory(math, proto, blocks);
  } else {
    root.StarlightEduScreens = factory(root.StarlightEduMath, root.StarlightEduProtocol, root.StarlightEduBlocks);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (_EduMath, EduProtocol, EduBlocks) {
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
        out[k] = num.toFixed(EduBlocks.decimalsOfStep(v.step));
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

  function isPdfHeader(bytes) {
    return EduBlocks.isPdfHeader(bytes);
  }

  function isJpegHeader(bytes) {
    return EduBlocks.isJpegHeader(bytes);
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
    const out = {
      id: String((screen && screen.id) || ""),
      title: String((screen && screen.title) || ""),
      notes: Boolean(screen && screen.notes),
      blocks: [],
    };
    const ts = opts && opts.textSize ? opts.textSize : (screen && screen.textSize ? screen.textSize : "");
    if (ts === "large" || ts === "xlarge") out.textSize = ts;
    const deckPos = opts && Number.isInteger(opts.n) && opts.n > 0
      ? opts.n
      : (screen && Number.isInteger(screen.n) && screen.n > 0 ? screen.n : null);
    if (deckPos !== null) out.n = deckPos;

    const blocks = Array.isArray(screen && screen.blocks) ? screen.blocks : [];
    for (let i = 0; i < blocks.length; i++) {
      const mapped = EduBlocks.toStudentBlock(blocks[i], opts);
      if (mapped) out.blocks.push(mapped);
    }
    return out;
  }

  function grade(part, answer, values, ctx) {
    if (!part || typeof part !== "object") return null;
    const def = EduBlocks.getPartKindDef(part.kind);
    if (!def || typeof def.grade !== "function") return null;
    return def.grade(part, answer, values, ctx);
  }

  async function computeAskValues(askBlock, screenKeyRaw, slot, tryNo) {
    const numbers = askBlock && askBlock.numbers && typeof askBlock.numbers === "object" ? askBlock.numbers : null;
    if (!numbers || !Array.isArray(numbers.vars) || numbers.vars.length === 0) {
      return {};
    }
    const parts = Array.isArray(askBlock.parts) ? askBlock.parts : [];
    let effectiveSlot = slot || 1;
    let effectiveTry = 1;
    if (numbers.same) {
      effectiveSlot = 1;
      effectiveTry = 1;
    } else if (numbers.newEachTry && parts.length === 1) {
      effectiveTry = Math.max(1, Number(tryNo) || 1);
    }
    if (!screenKeyRaw) {
      const fallback = {};
      for (const v of numbers.vars) fallback[v.name] = Number(v.min);
      return fallback;
    }
    return EduProtocol.randomValues(screenKeyRaw, askBlock.id, effectiveSlot, effectiveTry, numbers.vars);
  }

  function renderUnknownPlaceholder() {
    const p = document.createElement("p");
    p.className = "edu-unknown-block";
    p.textContent = "This part can't be shown here.";
    return p;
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
    const textSize = EduBlocks.normalizeTextSize(options.textSize || studentScreen.textSize);
    wrap.className = "edu-screen-body edu-text-" + textSize;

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

    const makeShowReadBtn = (text) => {
      const btn = createReadAloudButton(text, {
        speechSynthesis: options.speechSynthesis,
        lang: options.lang,
      });
      voiceBtns.push(btn);
      return btn;
    };

    const renderShowList = (targetEl, list, substituteFn, noteOnly) => {
      const arr = Array.isArray(list) ? list : [];
      const speechExtras = [];
      for (let i = 0; i < arr.length; i++) {
        const sb = arr[i];
        if (!sb) continue;
        const sDef = EduBlocks.getShowTypeDef(sb.type);
        if (sDef && typeof sDef.speechText === "function" && sb.type !== "text") {
          const st = sDef.speechText(sb, { substitute: substituteFn });
          if (st) speechExtras.push(st);
        }
      }
      for (let i = 0; i < arr.length; i++) {
        const sb = arr[i];
        if (!sb) continue;
        const sDef = EduBlocks.getShowTypeDef(sb.type);
        if (!sDef || sb.unknown) {
          targetEl.appendChild(renderUnknownPlaceholder());
          continue;
        }
        const el = sDef.render(sb, {
          parts: partsList,
          objectUrls,
          origin,
          readOnly,
          noteOnly: Boolean(noteOnly || sb._noteOnly),
          onOpenPage,
          openLightbox,
          substitute: substituteFn,
          createReadAloudButton: makeShowReadBtn,
          speechForBlock: (baseText) => {
            const parts = [baseText];
            if (speechExtras.length > 0 && sb.readAloud) {
              const next = arr[i + 1];
              const nDef = next && EduBlocks.getShowTypeDef(next.type);
              const nextSpeech = nDef && next.type !== "text" && typeof nDef.speechText === "function"
                ? nDef.speechText(next, { substitute: substituteFn })
                : "";
              if (nextSpeech) parts.push(nextSpeech);
            }
            return joinSpeech(parts);
          },
        });
        if (el) targetEl.appendChild(el);
      }
    };

    if (studentScreen.title) {
      const h = document.createElement("h2");
      h.className = "edu-screen-title";
      h.textContent = studentScreen.title;
      wrap.appendChild(h);
    }

    if (closed) {
      const closedNote = document.createElement("p");
      closedNote.className = "edu-closed-note";
      closedNote.textContent = "Answers are closed.";
      wrap.appendChild(closedNote);
    }

    const blocks = Array.isArray(studentScreen.blocks) ? studentScreen.blocks : [];

    for (let bi = 0; bi < blocks.length; bi++) {
      const block = blocks[bi];
      if (!block) continue;

      if (block.type === "ask") {
        const askId = String(block.id || "");
        const parts = Array.isArray(block.parts) ? block.parts : [];
        const numVars = (block.numbers && Array.isArray(block.numbers.vars)) ? block.numbers.vars : [];

        const singleTryNo = parts.length === 1
          ? Number(submissionCounts[String((parts[0] && parts[0].id) || "")] || 0) + 1
          : 1;
        const values = await computeAskValues(block, screenKeyRaw, slot, singleTryNo);
        const displayValues = formatValues(values, numVars);
        const substituteFn = (t) => substituteVars(t, displayValues);

        const askWrap = document.createElement("div");
        askWrap.className = "edu-ask-group";
        askWrap.dataset.askId = askId;

        if (EduBlocks.isAskAnonymous(block)) {
          const note = document.createElement("p");
          note.className = "edu-anon-note";
          note.textContent = "This poll doesn't show your name to your teacher.";
          askWrap.appendChild(note);
        }

        if (Array.isArray(block.intro) && block.intro.length > 0) {
          const introEl = document.createElement("div");
          introEl.className = "edu-ask-intro";
          renderShowList(introEl, block.intro, substituteFn, false);
          askWrap.appendChild(introEl);
        }

        const multiPart = parts.length >= 2;
        const submittedAnswers = (options.submittedAnswers && typeof options.submittedAnswers === "object") ? options.submittedAnswers : {};
        const collectEarlier = (currentIdx) => {
          const earlier = {};
          for (let ei = 0; ei < currentIdx; ei++) {
            const ep = parts[ei];
            if (!ep || ep.kind !== "number") continue;
            const eId = String(ep.id || "");
            const saved = submittedAnswers[eId];
            if (saved && Number.isFinite(Number(saved.value))) {
              earlier[eId] = {
                value: Number(saved.value),
                unit: typeof saved.unit === "string" ? saved.unit : "",
              };
            }
          }
          return earlier;
        };
        for (let pi = 0; pi < parts.length; pi++) {
          const part = parts[pi];
          if (!part) continue;
          const partId = String(part.id || "");
          const pDef = EduBlocks.getPartKindDef(part.kind);

          const card = document.createElement("div");
          card.className = "edu-ask-block";
          card.dataset.askId = askId;
          card.dataset.partId = partId;

          if (multiPart) {
            const ph = document.createElement("h3");
            ph.className = "edu-part-heading";
            ph.textContent = EduBlocks.partLabel(pi);
            card.appendChild(ph);
          }

          if (!pDef || part.unknown) {
            card.appendChild(renderUnknownPlaceholder());
            askWrap.appendChild(card);
            continue;
          }

          const maxSubs = Math.min(EduBlocks.LIMITS.maxTries, Math.max(1, Number(part.tries) || 1));
          const usedSubs = Number(submissionCounts[partId] || 0);
          const tryNo = usedSubs + 1;
          const limitReached = usedSubs >= maxSubs;
          const disabled = closed || readOnly || limitReached;

          const promptWrap = document.createElement("div");
          promptWrap.className = "edu-ask-prompt";
          renderShowList(promptWrap, part.prompt, substituteFn, false);
          card.appendChild(promptWrap);

          const statusEl = document.createElement("span");
          statusEl.className = "edu-ask-status";

          let subBtn = null;
          const handle = await pDef.render(part, {
            card,
            partId,
            askId,
            slot,
            screen: studentScreen,
            origin,
            usedSubs,
            screenKey: screenKeyRaw,
            values,
            draft: drafts[partId] || {},
            disabled,
            readOnly,
            statusEl,
            onOpenPage,
            substitute: substituteFn,
            shrinkPhotoToJpeg,
            envelopeOverhead: DEFAULT_ENVELOPE_OVERHEAD,
            pdfTooLargeMsg: PDF_TOO_LARGE_MSG,
            onDraft: onDraft ? (d) => onDraft(partId, d) : null,
            onSubmitReadyChange: (ready) => {
              if (subBtn && !disabled) subBtn.disabled = !ready;
            },
          });

          const footer = document.createElement("div");
          footer.className = "edu-ask-footer";

          if (!readOnly && onSubmit && handle && !handle.noSubmit && typeof handle.getSubmitPayload === "function") {
            subBtn = document.createElement("button");
            subBtn.type = "button";
            subBtn.className = "edu-submit-btn";
            subBtn.textContent = limitReached ? "Submitted" : "Submit";
            subBtn.disabled = disabled || Boolean(handle.requireFileForSubmit && typeof handle.hasFile === "function" && !handle.hasFile());
            subBtn.addEventListener("click", () => {
              if (disabled) return;
              const result = handle.getSubmitPayload();
              if (!result || result.error) {
                statusEl.textContent = (result && result.error) || "Check your answer first.";
                return;
              }
              const earlier = collectEarlier(pi);
              onSubmit(partId, result.payload, {
                ask: block,
                part,
                values,
                tryNo,
                attach: result.attach || null,
                earlier: Object.keys(earlier).length > 0 ? earlier : null,
              });
              if (typeof handle.afterSubmit === "function") handle.afterSubmit();
            });
            footer.appendChild(subBtn);
          }

          const statusParts = [];
          if (handle && handle.handedInLabel) statusParts.push(handle.handedInLabel);
          else if (submissionStatuses[partId]) statusParts.push(submissionStatuses[partId]);
          if (maxSubs > 1) statusParts.push(Math.min(usedSubs, maxSubs) + " of " + maxSubs + " sent");
          if (submissionFeedback[partId]) statusParts.push(submissionFeedback[partId]);
          statusEl.textContent = statusParts.join(" · ");
          footer.appendChild(statusEl);

          card.appendChild(footer);
          askWrap.appendChild(card);
        }

        wrap.appendChild(askWrap);
        continue;
      }

      const sDef = EduBlocks.getShowTypeDef(block.type);
      if (!sDef || block.unknown) {
        wrap.appendChild(renderUnknownPlaceholder());
        continue;
      }
      renderShowList(wrap, [block], (t) => String(t || ""), false);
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
    joinSpeech,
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
