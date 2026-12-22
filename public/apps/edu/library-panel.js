/**
 * Starlight Educator — Shared Library Panel (library-panel.js)
 * https://starlightstudio.cc
 *
 * The Library's list, folders, and search, for both Preview and Unlocked. Not encrypted;
 * the Unlocked actions are passed in.
 * © 2026 Jeff Groff. All rights reserved. Licensed exclusively to Starlight Studio.
 */
(function (root) {
  "use strict";

  var GRADE_ORDER = ["K–5", "6–8", "9–12", "College", "All ages"];
  var LIBRARY_FILE_RE = /^\/library\/[A-Za-z0-9_-]+\/[A-Za-z0-9._-]+\.enc\.json$/;
  var COURSE_URL_RE = /^\/[A-Za-z0-9/_.-]*$/;
  var PAGE_PATH_FALLBACK_RE = /^\/[A-Za-z0-9/_.-]+\.html$/;
  var STORAGE_KEY = "sl_edu_library_state_v1";
  var LOAD_ERROR_MSG = "The Library couldn't be loaded. Check your connection.";

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
    });
  }

  function normSearch(s) {
    return String(s == null ? "" : s)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  }

  function normalizeGrade(g) {
    var raw = String(g == null ? "" : g).trim();
    if (!raw) return "All ages";
    var compact = raw.replace(/-/g, "–");
    for (var i = 0; i < GRADE_ORDER.length; i++) {
      if (GRADE_ORDER[i].toLowerCase() === compact.toLowerCase()) return GRADE_ORDER[i];
    }
    return "All ages";
  }

  function normalizeSubject(s) {
    var raw = String(s == null ? "" : s).trim();
    return raw || "Other";
  }

  function normalizeTopic(t) {
    if (!Array.isArray(t)) return [];
    return t.map(function (p) { return String(p == null ? "" : p).trim(); }).filter(Boolean);
  }

  function isAllowedPagePath(url, origin) {
    if (typeof url !== "string" || !url) return false;
    var P = root.StarlightEduProtocol;
    if (P && typeof P.isAllowedPagePath === "function") {
      return P.isAllowedPagePath(url, origin || "https://starlightstudio.cc");
    }
    return PAGE_PATH_FALLBACK_RE.test(url) && url.indexOf("..") === -1;
  }

  function isAllowedCourseUrl(url) {
    if (typeof url !== "string" || !url) return false;
    return COURSE_URL_RE.test(url) && url.indexOf("..") === -1 && url.indexOf("//") === -1;
  }

  function parseLibraryIndex(data) {
    var origin = (typeof window !== "undefined" && window.location && window.location.origin)
      ? window.location.origin
      : "https://starlightstudio.cc";
    if (!data || data.schemaVersion !== 2) {
      return { schemaVersion: 2, updated: "", courses: [], lessons: [], byId: {} };
    }

    var seenIds = {};
    var lessons = [];
    var byId = {};

    (Array.isArray(data.lessons) ? data.lessons : []).forEach(function (raw) {
      if (!raw || !raw.id || typeof raw.url !== "string") return;
      var id = String(raw.id);
      if (seenIds[id]) return;
      if (!isAllowedPagePath(raw.url, origin)) return;
      seenIds[id] = true;

      var mats = (Array.isArray(raw.materials) ? raw.materials : []).filter(function (m) {
        return m && (m.kind === "pdf" || m.kind === "deck") &&
          typeof m.file === "string" &&
          LIBRARY_FILE_RE.test(m.file) &&
          m.file.indexOf("..") === -1;
      });

      var lesson = {
        id: id,
        title: String(raw.title || id),
        url: raw.url,
        subject: normalizeSubject(raw.subject),
        grades: normalizeGrade(raw.grades),
        topic: normalizeTopic(raw.topic),
        materials: mats
      };
      lessons.push(lesson);
      byId[id] = lesson;
    });

    var courses = [];
    (Array.isArray(data.courses) ? data.courses : []).forEach(function (c) {
      if (!c || !c.id || !c.title) return;
      var lessonIds = [];
      var seenInCourse = {};
      (Array.isArray(c.lessons) ? c.lessons : []).forEach(function (lid) {
        var id = typeof lid === "string" ? lid : (lid && lid.id ? String(lid.id) : "");
        if (!id || !byId[id] || seenInCourse[id]) return;
        seenInCourse[id] = true;
        lessonIds.push(id);
      });
      if (!lessonIds.length) return;
      courses.push({
        id: String(c.id),
        title: String(c.title),
        subject: normalizeSubject(c.subject),
        grades: normalizeGrade(c.grades),
        url: isAllowedCourseUrl(c.url) ? c.url : "",
        lessons: lessonIds
      });
    });

    return {
      schemaVersion: 2,
      updated: String(data.updated || ""),
      courses: courses,
      lessons: lessons,
      byId: byId
    };
  }

  function makeUniqueCount(ids) {
    var set = {};
    ids.forEach(function (id) { set[id] = true; });
    return Object.keys(set).length;
  }

  function buildLibraryTree(parsed, opts) {
    var coursesOnly = Boolean(opts && opts.coursesOnly);
    var data = parsed || { courses: [], lessons: [], byId: {} };
    var byId = data.byId || {};
    var courses = Array.isArray(data.courses) ? data.courses : [];
    var lessons = Array.isArray(data.lessons) ? data.lessons : [];

    // Map lessonId -> list of courses it belongs to
    var lessonToCourses = {};
    courses.forEach(function (c) {
      (c.lessons || []).forEach(function (lid) {
        if (!lessonToCourses[lid]) lessonToCourses[lid] = [];
        lessonToCourses[lid].push({ id: c.id, title: c.title, grades: c.grades, subject: c.subject });
      });
    });

    // Grade -> Subject buckets
    var gradeMap = {};
    function ensureSubject(grade, subject) {
      if (!gradeMap[grade]) gradeMap[grade] = {};
      if (!gradeMap[grade][subject]) {
        gradeMap[grade][subject] = {
          subject: subject,
          courses: [],
          topics: {},
          directLessons: []
        };
      }
      return gradeMap[grade][subject];
    }

    // 1. Place courses under their grade + subject
    courses.forEach(function (c) {
      var resolvedLessons = (c.lessons || []).map(function (lid) { return byId[lid]; }).filter(Boolean);
      if (!resolvedLessons.length) return;
      var bucket = ensureSubject(normalizeGrade(c.grades), normalizeSubject(c.subject));
      bucket.courses.push({
        id: c.id,
        title: c.title,
        subject: normalizeSubject(c.subject),
        grades: normalizeGrade(c.grades),
        url: c.url || "",
        lessons: resolvedLessons,
        lessonIds: resolvedLessons.map(function (l) { return l.id; }),
        count: resolvedLessons.length
      });
    });

    // 2. Place lessons under topics (if they have topic) or directly under subject (if in no course and no topic)
    if (!coursesOnly) {
      lessons.forEach(function (lesson) {
        var hasTopic = Array.isArray(lesson.topic) && lesson.topic.length > 0;
        var inCourse = Boolean(lessonToCourses[lesson.id] && lessonToCourses[lesson.id].length > 0);
        if (!hasTopic && inCourse) return;

        var bucket = ensureSubject(normalizeGrade(lesson.grades), normalizeSubject(lesson.subject));
        if (!hasTopic) {
          bucket.directLessons.push(lesson);
          return;
        }
        var cursor = bucket.topics;
        for (var i = 0; i < lesson.topic.length; i++) {
          var seg = lesson.topic[i];
          if (!cursor[seg]) {
            cursor[seg] = { name: seg, children: {}, lessons: [] };
          }
          if (i === lesson.topic.length - 1) {
            cursor[seg].lessons.push({
              lesson: lesson,
              courses: lessonToCourses[lesson.id] || []
            });
          } else {
            cursor = cursor[seg].children;
          }
        }
      });
    }

    function finalizeTopics(topicMap, keyPrefix) {
      var names = Object.keys(topicMap).sort(function (a, b) { return a.localeCompare(b); });
      var nodes = [];
      names.forEach(function (name) {
        var raw = topicMap[name];
        var key = keyPrefix + "/t:" + name;
        var subTopics = finalizeTopics(raw.children, key);
        var sortedLessons = raw.lessons.slice().sort(function (a, b) {
          return a.lesson.title.localeCompare(b.lesson.title);
        });
        var ids = [];
        sortedLessons.forEach(function (entry) { ids.push(entry.lesson.id); });
        subTopics.forEach(function (st) { st.lessonIds.forEach(function (id) { ids.push(id); }); });
        var count = makeUniqueCount(ids);
        if (!count) return;
        nodes.push({
          key: key,
          name: name,
          topics: subTopics,
          lessons: sortedLessons,
          lessonIds: Object.keys(ids.reduce(function (m, id) { m[id] = true; return m; }, {})),
          count: count
        });
      });
      return nodes;
    }

    var gradeNodes = [];
    GRADE_ORDER.forEach(function (grade) {
      var subjectsObj = gradeMap[grade];
      if (!subjectsObj) return;
      var subjectNames = Object.keys(subjectsObj).sort(function (a, b) { return a.localeCompare(b); });
      var subjectNodes = [];
      var gradeIds = [];

      subjectNames.forEach(function (subj) {
        var bucket = subjectsObj[subj];
        var subjKey = "g:" + grade + "/s:" + subj;
        var courseNodes = bucket.courses.slice().sort(function (a, b) {
          return a.title.localeCompare(b.title);
        }).map(function (c) {
          return Object.assign({}, c, { key: "c:" + c.id });
        });
        var topicNodes = finalizeTopics(bucket.topics, subjKey);
        var directLessons = bucket.directLessons.slice().sort(function (a, b) {
          return a.title.localeCompare(b.title);
        });

        var subjIds = [];
        courseNodes.forEach(function (c) { c.lessonIds.forEach(function (id) { subjIds.push(id); }); });
        topicNodes.forEach(function (t) { t.lessonIds.forEach(function (id) { subjIds.push(id); }); });
        directLessons.forEach(function (l) { subjIds.push(l.id); });

        var count = makeUniqueCount(subjIds);
        if (!count) return;
        subjIds.forEach(function (id) { gradeIds.push(id); });

        subjectNodes.push({
          key: subjKey,
          subject: subj,
          courses: courseNodes,
          topics: topicNodes,
          directLessons: directLessons,
          lessonIds: Object.keys(subjIds.reduce(function (m, id) { m[id] = true; return m; }, {})),
          count: count
        });
      });

      var gCount = makeUniqueCount(gradeIds);
      if (!gCount) return;
      gradeNodes.push({
        key: "g:" + grade,
        grade: grade,
        subjects: subjectNodes,
        count: gCount
      });
    });

    return {
      grades: gradeNodes,
      lessonToCourses: lessonToCourses
    };
  }

  function searchLibrary(parsed, query, opts) {
    var q = normSearch(query);
    if (!q) return [];
    var coursesOnly = Boolean(opts && opts.coursesOnly);
    var data = parsed || { courses: [], lessons: [], byId: {} };
    var courses = Array.isArray(data.courses) ? data.courses : [];
    var lessons = Array.isArray(data.lessons) ? data.lessons : [];

    var lessonToCourses = {};
    courses.forEach(function (c) {
      (c.lessons || []).forEach(function (lid) {
        if (!lessonToCourses[lid]) lessonToCourses[lid] = [];
        lessonToCourses[lid].push(c);
      });
    });

    var results = [];
    lessons.forEach(function (lesson) {
      var lCourses = lessonToCourses[lesson.id] || [];
      if (coursesOnly && !lCourses.length) return;

      var haystackParts = [
        lesson.title,
        lesson.subject,
        lesson.grades,
        (lesson.topic || []).join(" "),
        lCourses.map(function (c) { return c.title + " " + c.subject; }).join(" ")
      ];
      var hay = normSearch(haystackParts.join(" "));
      if (!q.split(/\s+/).every(function (word) { return hay.indexOf(word) !== -1; })) return;

      var pathParts = [lesson.grades, lesson.subject];
      if (lCourses.length) {
        pathParts.push(lCourses.map(function (c) { return c.title; }).join(", "));
      }
      if (lesson.topic && lesson.topic.length) {
        pathParts.push(lesson.topic.join(" › "));
      }
      results.push({
        lesson: lesson,
        courses: lCourses,
        path: pathParts.filter(Boolean).join(" › ")
      });
    });

    results.sort(function (a, b) { return a.lesson.title.localeCompare(b.lesson.title); });
    return results;
  }

  function loadPersistedState() {
    var fallback = { openFolders: {}, coursesOnly: false };
    try {
      if (typeof localStorage === "undefined") return fallback;
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return fallback;
      var obj = JSON.parse(raw);
      return {
        openFolders: obj && typeof obj.openFolders === "object" && obj.openFolders ? obj.openFolders : {},
        coursesOnly: Boolean(obj && obj.coursesOnly)
      };
    } catch (_) {
      return fallback;
    }
  }

  function savePersistedState(st) {
    try {
      if (typeof localStorage === "undefined") return;
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        openFolders: st.openFolders || {},
        coursesOnly: Boolean(st.coursesOnly)
      }));
    } catch (_) {}
  }

  function isFolderOpen(st, key, defaultOpen) {
    if (st && st.openFolders && Object.prototype.hasOwnProperty.call(st.openFolders, key)) {
      return Boolean(st.openFolders[key]);
    }
    return Boolean(defaultOpen);
  }

  // Shared loader with no failure caching
  var cachedIndex = null;
  var inflightPromise = null;

  function fetchLibraryIndex(forceRetry) {
    if (!forceRetry && cachedIndex) return Promise.resolve(cachedIndex);
    if (!forceRetry && inflightPromise) return inflightPromise;
    // no-cache: ask the server whether it changed, so a new Library shows up right away.
    inflightPromise = fetch("/library/index.json", { cache: "no-cache" }).then(function (res) {
      if (!res || !res.ok) throw new Error("HTTP " + (res ? res.status : "error"));
      return res.json();
    }).then(function (raw) {
      if (!raw || raw.schemaVersion !== 2) throw new Error("Invalid schema");
      var parsed = parseLibraryIndex(raw);
      cachedIndex = parsed;
      inflightPromise = null;
      return parsed;
    }).catch(function (err) {
      inflightPromise = null;
      throw err;
    });
    return inflightPromise;
  }

  function clearCacheForTest() {
    cachedIndex = null;
    inflightPromise = null;
  }

  var uiState = {
    query: "",
    persisted: loadPersistedState()
  };

  function renderLessonRowHtml(lesson, opts) {
    var mode = opts.mode === "unlocked" ? "unlocked" : "preview";
    var numPrefix = typeof opts.number === "number" ? '<span class="lib-lesson-num">' + opts.number + '.</span> ' : "";
    var courseAttr = opts.courseId ? ' data-course-id="' + esc(opts.courseId) + '"' : "";
    var html = '<div class="lib-lesson-row" data-lesson-id="' + esc(lesson.id) + '"' + courseAttr + '>';
    html += '<div class="lib-lesson-head">';
    html += '<div class="lib-lesson-title">' + numPrefix + esc(lesson.title) + '</div>';
    html += '</div>';

    if (opts.pathText) {
      html += '<div class="lib-lesson-path">' + esc(opts.pathText) + '</div>';
    }

    if (Array.isArray(opts.partOfCourses) && opts.partOfCourses.length) {
      html += '<div class="lib-part-of">';
      opts.partOfCourses.forEach(function (c, i) {
        if (i > 0) html += ' ';
        html += 'Part of <button type="button" class="lib-jump-course" data-course-id="' + esc(c.id) + '" data-lesson-id="' + esc(lesson.id) + '" data-grade="' + esc(c.grades) + '" data-subject="' + esc(c.subject) + '"><em>' + esc(c.title) + '</em></button>';
      });
      html += '</div>';
    }

    html += '<div class="lib-lesson-actions">';
    html += '<a class="btn-sm lib-open-link" href="' + esc(lesson.url) + '" target="_blank" rel="noopener noreferrer">Open ↗</a>';
    if (mode === "unlocked" && typeof opts.onAddToDeck === "function") {
      html += '<button type="button" class="btn-sm lib-btn-add-deck" data-lesson-id="' + esc(lesson.id) + '">Add to deck</button>';
    }
    html += '</div>';

    var mats = Array.isArray(lesson.materials) ? lesson.materials : [];
    if (mats.length) {
      html += '<div class="lib-materials">';
      mats.forEach(function (m) {
        var sizeLabel = m.bytes ? " (" + Math.max(1, Math.round(m.bytes / 1024)) + " KB)" : "";
        html += '<div class="lib-material-row">';
        if (mode === "unlocked") {
          html += '<span class="lib-material-name">' + esc(m.title || m.id) + esc(sizeLabel) + '</span>';
          html += '<div class="lib-material-actions">';
          if (m.kind === "pdf") {
            html += '<button type="button" class="btn-sm lib-btn-pdf-open" data-lesson-id="' + esc(lesson.id) + '" data-mat-id="' + esc(m.id) + '">Open</button>';
            html += '<button type="button" class="btn-sm lib-btn-pdf-dl" data-lesson-id="' + esc(lesson.id) + '" data-mat-id="' + esc(m.id) + '">Download</button>';
          } else if (m.kind === "deck") {
            html += '<button type="button" class="btn-sm lib-btn-deck-import" data-lesson-id="' + esc(lesson.id) + '" data-mat-id="' + esc(m.id) + '">Add to my decks</button>';
          }
          html += '</div>';
        } else {
          html += '<span class="lib-material-name lib-material-locked">🔒 ' + esc(m.title || m.id) + '</span>';
        }
        html += '</div>';
      });
      html += '</div>';
    }

    html += '</div>';
    return html;
  }

  function renderTopicNodeHtml(node, st, opts) {
    var open = isFolderOpen(st, node.key, false) ? " open" : "";
    var html = '<details class="lib-folder lib-topic" data-folder-key="' + esc(node.key) + '"' + open + '>';
    html += '<summary class="lib-folder-summary"><span class="lib-folder-name">' + esc(node.name) + '</span><span class="lib-count">' + node.count + '</span></summary>';
    html += '<div class="lib-folder-body">';
    node.topics.forEach(function (sub) {
      html += renderTopicNodeHtml(sub, st, opts);
    });
    node.lessons.forEach(function (entry) {
      html += renderLessonRowHtml(entry.lesson, {
        mode: opts.mode,
        onAddToDeck: opts.onAddToDeck,
        partOfCourses: entry.courses
      });
    });
    html += '</div></details>';
    return html;
  }

  function renderBodyHtml(parsed, st, opts) {
    var q = uiState.query;
    if (normSearch(q)) {
      var hits = searchLibrary(parsed, q, { coursesOnly: st.coursesOnly });
      if (!hits.length) {
        return '<div class="empty-state lib-empty">No lessons match "' + esc(q) + '".</div>';
      }
      var flatHtml = '<div class="lib-search-results">';
      hits.forEach(function (h) {
        flatHtml += renderLessonRowHtml(h.lesson, {
          mode: opts.mode,
          onAddToDeck: opts.onAddToDeck,
          pathText: h.path
        });
      });
      flatHtml += '</div>';
      return flatHtml;
    }

    var tree = buildLibraryTree(parsed, { coursesOnly: st.coursesOnly });
    if (!tree.grades.length) {
      return '<div class="empty-state lib-empty">' + (st.coursesOnly ? "No courses found." : "The Library has no lessons yet.") + '</div>';
    }

    var html = '<div class="lib-tree">';
    tree.grades.forEach(function (g) {
      var gOpen = isFolderOpen(st, g.key, true) ? " open" : "";
      html += '<details class="lib-folder lib-grade" data-folder-key="' + esc(g.key) + '"' + gOpen + '>';
      html += '<summary class="lib-folder-summary lib-grade-summary"><span class="lib-folder-name">' + esc(g.grade) + '</span><span class="lib-count">' + g.count + '</span></summary>';
      html += '<div class="lib-folder-body">';

      g.subjects.forEach(function (s) {
        var sOpen = isFolderOpen(st, s.key, false) ? " open" : "";
        html += '<details class="lib-folder lib-subject" data-folder-key="' + esc(s.key) + '"' + sOpen + '>';
        html += '<summary class="lib-folder-summary"><span class="lib-folder-name">' + esc(s.subject) + '</span><span class="lib-count">' + s.count + '</span></summary>';
        html += '<div class="lib-folder-body">';

        // Courses first
        s.courses.forEach(function (c) {
          var cOpen = isFolderOpen(st, c.key, false) ? " open" : "";
          var countLabel = "Course · " + c.count + (c.count === 1 ? " lesson" : " lessons");
          html += '<details class="lib-folder lib-course" data-folder-key="' + esc(c.key) + '" data-course-folder="' + esc(c.id) + '"' + cOpen + '>';
          html += '<summary class="lib-folder-summary lib-course-summary">';
          html += '<span class="lib-course-mark" aria-hidden="true">▤</span><span class="lib-folder-name">' + esc(c.title) + '<span class="lib-course-label">' + esc(countLabel) + '</span></span>';
          html += '</summary>';
          html += '<div class="lib-folder-body">';
          if (c.url) {
            html += '<a class="lib-course-link" href="' + esc(c.url) + '" target="_blank" rel="noopener noreferrer">Course page ↗</a>';
          }
          c.lessons.forEach(function (lesson, idx) {
            html += renderLessonRowHtml(lesson, {
              mode: opts.mode,
              onAddToDeck: opts.onAddToDeck,
              number: idx + 1,
              courseId: c.id
            });
          });
          html += '</div></details>';
        });

        // Topics next
        s.topics.forEach(function (t) {
          html += renderTopicNodeHtml(t, st, opts);
        });

        // Direct lessons (no course, no topic)
        s.directLessons.forEach(function (lesson) {
          html += renderLessonRowHtml(lesson, {
            mode: opts.mode,
            onAddToDeck: opts.onAddToDeck
          });
        });

        html += '</div></details>';
      });

      html += '</div></details>';
    });
    html += '</div>';
    return html;
  }

  var HEAD_HTML =
    '<div class="lib-panel-head">' +
    '<h2 class="lib-panel-title">Library</h2>' +
    '<button type="button" id="btn-close-library" class="icon-btn lib-close-btn" aria-label="Close Library" title="Close Library">✕</button>' +
    '</div>';

  function wireClose(el) {
    el.querySelector("#btn-close-library")?.addEventListener("click", function () {
      root.StarlightEducatorShell?.closeLibrary?.(true);
    });
  }

  function renderInto(el, parsed, options) {
    if (!el) return;
    var opts = options || {};
    var st = uiState.persisted;
    var data = parsed || { courses: [], lessons: [], byId: {} };

    var headerHtml =
      '<div class="lib-top">' + HEAD_HTML +
      '<div class="lib-controls">' +
      '<input id="lib-search-input" type="search" class="form-control lib-search-input" placeholder="Search lessons, courses, topics…" aria-label="Search Library" value="' + esc(uiState.query) + '" />' +
      '<label class="lib-courses-toggle"><input id="lib-courses-only" type="checkbox"' + (st.coursesOnly ? " checked" : "") + ' /> Courses only</label>' +
      '</div>' +
      '<div id="lib-feedback" class="lib-feedback hidden" role="status" aria-live="polite"></div></div>' +
      '<div id="lib-body" class="lib-body">' + renderBodyHtml(data, st, opts) + '</div>';

    var scrollAt = el.scrollTop;
    el.innerHTML = headerHtml;
    if (scrollAt) el.scrollTop = scrollAt;
    wireShellAndControls(el, data, opts);
  }

  function renderError(el, onRetry) {
    if (!el) return;
    el.innerHTML =
      HEAD_HTML +
      '<div class="lib-error-box" role="alert">' +
      '<p>' + esc(LOAD_ERROR_MSG) + '</p>' +
      '<button type="button" id="btn-lib-retry" class="btn-sm primary">Try again</button>' +
      '</div>';
    wireClose(el);
    el.querySelector("#btn-lib-retry")?.addEventListener("click", function () {
      if (typeof onRetry === "function") onRetry();
    });
  }

  function showFeedback(text, actionLabel, onAction) {
    var box = typeof document !== "undefined" ? document.getElementById("lib-feedback") : null;
    if (!box) return;
    box.innerHTML = "";
    if (!text) {
      box.classList.add("hidden");
      return;
    }
    var span = document.createElement("span");
    span.textContent = text;
    box.appendChild(span);
    if (actionLabel && typeof onAction === "function") {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn-sm lib-feedback-action";
      btn.textContent = actionLabel;
      btn.addEventListener("click", onAction);
      box.appendChild(btn);
    }
    box.classList.remove("hidden");
  }

  function wireBodyEvents(bodyEl, parsed, opts) {
    if (!bodyEl) return;
    var byId = (parsed && parsed.byId) || {};

    // Persist open/closed state of folders
    bodyEl.querySelectorAll("details.lib-folder").forEach(function (det) {
      det.addEventListener("toggle", function () {
        var key = det.dataset.folderKey;
        if (!key) return;
        uiState.persisted.openFolders[key] = Boolean(det.open);
        savePersistedState(uiState.persisted);
      });
    });

    // Jump from topic "Part of course" to the course folder and scroll to lesson
    bodyEl.querySelectorAll(".lib-jump-course").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var cid = btn.dataset.courseId;
        var lid = btn.dataset.lessonId;
        var grade = btn.dataset.grade;
        var subject = btn.dataset.subject;
        var gKey = "g:" + grade;
        var sKey = gKey + "/s:" + subject;
        var cKey = "c:" + cid;
        uiState.persisted.openFolders[gKey] = true;
        uiState.persisted.openFolders[sKey] = true;
        uiState.persisted.openFolders[cKey] = true;
        savePersistedState(uiState.persisted);
        [gKey, sKey, cKey].forEach(function (key) {
          bodyEl.querySelectorAll("details.lib-folder").forEach(function (d) { if (d.dataset.folderKey === key) d.open = true; });
        });
        var target = Array.prototype.find.call(bodyEl.querySelectorAll(".lib-lesson-row"), function (row) {
          return row.dataset.courseId === cid && row.dataset.lessonId === lid;
        });
        if (target) {
          target.tabIndex = -1;
          target.focus({ preventScroll: true });
          target.scrollIntoView({ behavior: "smooth", block: "center" });
        }
        if (target && target.classList) {
          target.classList.add("lib-highlight");
          setTimeout(function () { target.classList.remove("lib-highlight"); }, 1400);
        }
      });
    });

    if (opts.mode === "unlocked") {
      bodyEl.querySelectorAll(".lib-btn-add-deck").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var lesson = byId[btn.dataset.lessonId];
          if (lesson && typeof opts.onAddToDeck === "function") opts.onAddToDeck(lesson, btn);
        });
      });

      var findMat = function (btn) {
        var lesson = byId[btn.dataset.lessonId];
        if (!lesson || !Array.isArray(lesson.materials)) return null;
        return lesson.materials.find(function (m) { return m.id === btn.dataset.matId; }) || null;
      };

      bodyEl.querySelectorAll(".lib-btn-pdf-open").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var m = findMat(btn);
          if (m && typeof opts.onOpenPdf === "function") opts.onOpenPdf(m, false);
        });
      });
      bodyEl.querySelectorAll(".lib-btn-pdf-dl").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var m = findMat(btn);
          if (m && typeof opts.onOpenPdf === "function") opts.onOpenPdf(m, true);
        });
      });
      bodyEl.querySelectorAll(".lib-btn-deck-import").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var m = findMat(btn);
          if (m && typeof opts.onImportDeck === "function") opts.onImportDeck(m, btn);
        });
      });
    }
  }

  function wireShellAndControls(el, parsed, opts) {
    wireClose(el);

    var bodyEl = el.querySelector("#lib-body");
    wireBodyEvents(bodyEl, parsed, opts);

    var searchInput = el.querySelector("#lib-search-input");
    if (searchInput) {
      searchInput.addEventListener("input", function () {
        uiState.query = searchInput.value;
        if (bodyEl) {
          bodyEl.innerHTML = renderBodyHtml(parsed, uiState.persisted, opts);
          wireBodyEvents(bodyEl, parsed, opts);
        }
      });
    }

    var coursesToggle = el.querySelector("#lib-courses-only");
    if (coursesToggle) {
      coursesToggle.addEventListener("change", function () {
        uiState.persisted.coursesOnly = Boolean(coursesToggle.checked);
        savePersistedState(uiState.persisted);
        if (bodyEl) {
          bodyEl.innerHTML = renderBodyHtml(parsed, uiState.persisted, opts);
          wireBodyEvents(bodyEl, parsed, opts);
        }
      });
    }
  }

  function mount(el, options) {
    if (!el) return Promise.resolve(null);
    var opts = options || {};
    var load = function (forceRetry) {
      if (!cachedIndex) {
        el.innerHTML = HEAD_HTML + '<p class="lib-loading" role="status">Loading the Library…</p>';
        wireClose(el);
      }
      return fetchLibraryIndex(forceRetry).then(function (parsed) {
        renderInto(el, parsed, opts);
        if (typeof opts.onLoaded === "function") opts.onLoaded(parsed);
        return parsed;
      }).catch(function () {
        renderError(el, function () { load(true); });
        return null;
      });
    };
    return load(false);
  }

  var api = {
    GRADE_ORDER: GRADE_ORDER,
    LOAD_ERROR_MSG: LOAD_ERROR_MSG,
    normSearch: normSearch,
    parseLibraryIndex: parseLibraryIndex,
    buildLibraryTree: buildLibraryTree,
    searchLibrary: searchLibrary,
    fetchLibraryIndex: fetchLibraryIndex,
    clearCacheForTest: clearCacheForTest,
    renderInto: renderInto,
    renderError: renderError,
    showFeedback: showFeedback,
    mount: mount
  };

  root.StarlightLibraryPanel = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
