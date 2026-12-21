/**
 * Starlight Educator — Preview Tier (src/educator-preview.js)
 *
 * Read-only tour with a built-in sample class and the Starlight lesson Library.
 * Unencrypted; ships with the shell.
 * © 2026 Jeff Groff. All rights reserved. Licensed exclusively to Starlight Studio.
 */
(function (root) {
  "use strict";

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
    });
  }

  var SAMPLE_CLASS = {
    format: "starlight-class",
    schemaVersion: 1,
    class: { id: "sample-class", name: "Sample Environmental Science", term: "Spring 2026" },
    students: [
      { id: "st-1", displayName: "Avery Sample", codeName: "Avery-S", gradebookId: "1001", aliases: ["A. Sample"], cardSecret: "7K4M9P2R5T" },
      { id: "st-2", displayName: "Jordan Example", codeName: "Jordan-E", gradebookId: "1002", aliases: [], cardSecret: "9N3W6H8C4Q" },
      { id: "st-3", displayName: "Maya Demo", codeName: "Maya-D", gradebookId: "1003", aliases: ["Maya D."], cardSecret: "3P5X2G7V9R" },
      { id: "st-4", displayName: "Noah Test", codeName: "Noah-T", gradebookId: "1004", aliases: [], cardSecret: "8R2F4J6M3W" }
    ],
    activities: [
      {
        id: "act-coords",
        lesson: "gis-coordinates",
        title: "Coordinates and Locations",
        version: "1.0",
        kind: "progress"
      },
      {
        id: "act-momentum",
        lesson: "momentum-impulse",
        title: "Momentum and Impulse",
        version: "1.0",
        kind: "quiz"
      }
    ],
    submissions: [
      {
        id: "sub-1",
        studentId: "st-1",
        activityId: "act-coords",
        kind: "progress",
        issuedAt: "2026-03-10T14:20:00Z",
        rawName: "Avery Sample",
        summary: {
          lesson: { stepsSeen: 10, steps: 10, questions: 6, answered: 6, right: 6, firstTry: 5 },
          explore: { opened: 3, tools: 3 },
          lab: { title: "Grid Lab", questions: 4, answered: 4, right: 4, firstTry: 3 },
          quiz: { attempt: 1, questions: 5, answered: 5, right: 5, firstTry: 4, timesFinished: 1, bestScore: 5 }
        },
        quiz: [
          { n: 1, id: "q1", type: "mc", text: "Which line runs east to west?", state: "F", tries: 1, given: "Equator", answer: "Equator" },
          { n: 2, id: "q2", type: "mc", text: "What is the latitude of the North Pole?", state: "F", tries: 1, given: "90° N", answer: "90° N" },
          { n: 3, id: "q3", type: "mc", text: "Which meridian is 0° longitude?", state: "R", tries: 2, given: "Prime Meridian", answer: "Prime Meridian" },
          { n: 4, id: "q4", type: "num", text: "Degrees in a full circle of longitude?", state: "F", tries: 1, given: "360", answer: "360" },
          { n: 5, id: "q5", type: "mc", text: "Negative latitudes lie in which hemisphere?", state: "F", tries: 1, given: "Southern", answer: "Southern" }
        ]
      },
      {
        id: "sub-2",
        studentId: "st-2",
        activityId: "act-coords",
        kind: "progress",
        issuedAt: "2026-03-10T15:05:00Z",
        rawName: "Jordan Example",
        summary: {
          lesson: { stepsSeen: 8, steps: 10, questions: 6, answered: 5, right: 4, firstTry: 3 },
          explore: { opened: 2, tools: 3 },
          lab: { title: "Grid Lab", questions: 4, answered: 4, right: 3, firstTry: 2 },
          quiz: { attempt: 1, questions: 5, answered: 5, right: 4, firstTry: 3, timesFinished: 1, bestScore: 4 }
        },
        quiz: [
          { n: 1, id: "q1", type: "mc", text: "Which line runs east to west?", state: "F", tries: 1, given: "Equator", answer: "Equator" },
          { n: 2, id: "q2", type: "mc", text: "What is the latitude of the North Pole?", state: "W", tries: 2, given: "180° N", answer: "90° N" },
          { n: 3, id: "q3", type: "mc", text: "Which meridian is 0° longitude?", state: "R", tries: 2, given: "Prime Meridian", answer: "Prime Meridian" },
          { n: 4, id: "q4", type: "num", text: "Degrees in a full circle of longitude?", state: "F", tries: 1, given: "360", answer: "360" },
          { n: 5, id: "q5", type: "mc", text: "Negative latitudes lie in which hemisphere?", state: "F", tries: 1, given: "Southern", answer: "Southern" }
        ]
      },
      {
        id: "sub-3",
        studentId: "st-3",
        activityId: "act-momentum",
        kind: "quiz",
        issuedAt: "2026-03-12T16:10Z",
        rawName: "Maya Demo",
        attempt: 1,
        t: 5,
        ans: 5,
        ok: 5,
        f: 4,
        q: "FFFRF"
      }
    ],
    assignments: [
      { id: "asg-1", title: "Coordinates Lesson Check", date: "2026-03-11", pointsPossible: 20, category: "Lessons", activityIds: ["act-coords"], rule: "quiz_first_try" },
      { id: "asg-2", title: "Momentum Quiz", date: "2026-03-13", pointsPossible: 10, category: "Quizzes", activityIds: ["act-momentum"], rule: "quiz_best_try" }
    ],
    grades: {
      "asg-1": {
        "st-1": { score: 16, status: "", comment: "", override: false },
        "st-2": { score: 12, status: "", comment: "", override: false }
      },
      "asg-2": {
        "st-3": { score: 10, status: "", comment: "", override: false }
      }
    }
  };

  var libraryData = null;
  var unlockedActive = false;

  async function loadLibrary() {
    if (libraryData) return libraryData;
    try {
      var res = await fetch("/library/index.json");
      if (res.ok) {
        libraryData = await res.json();
        return libraryData;
      }
    } catch (_) {}
    libraryData = { schemaVersion: 1, courses: [] };
    return libraryData;
  }

  function renderLibraryInto(el) {
    if (!el) return;
    loadLibrary().then(function (data) {
      var courses = (data && data.courses) || [];
      if (!courses.length) {
        el.innerHTML = '<div class="card"><div class="empty-state">No lessons found in /library/index.json.</div></div>';
        return;
      }
      var html = '<div class="card"><div class="section-head"><div><h2>Starlight Lesson Library</h2><p class="muted" style="margin:2px 0 0;">Open any lesson in a new tab to preview or share with students.</p></div></div>';
      courses.forEach(function (c) {
        html += '<div class="course-group">';
        html += '<h3 class="course-title">' + esc(c.title) + (c.grades ? ' <span class="pill pill-excused">' + esc(c.grades) + '</span>' : '') + '</h3>';
        html += '<div class="lesson-list">';
        (c.lessons || []).forEach(function (lesson) {
          // Only lesson pages on our own site, under /learn/.
          if (!lesson || typeof lesson.url !== "string" || !/^\/learn\/[A-Za-z0-9/_.-]+\.html$/.test(lesson.url) || lesson.url.indexOf("..") !== -1) return;
          var hasMaterials = Array.isArray(lesson.materials) && lesson.materials.length > 0;
          html += '<div class="lesson-item" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">' +
            '<a href="' + esc(lesson.url) + '" target="_blank" rel="noopener noreferrer">' + esc(lesson.title) + ' ↗</a>' +
            (hasMaterials ? '<span class="muted" style="font-size:0.85em;">Teacher materials come with Educator Unlocked.</span>' : '') +
            '</div>';
        });
        html += "</div></div>";
      });
      html += "</div>";
      el.innerHTML = html;
    });
  }

  function renderSampleTour() {
    if (unlockedActive) return;

    document.getElementById("disp-class-name").textContent = SAMPLE_CLASS.class.name;
    document.getElementById("disp-class-term").textContent = SAMPLE_CLASS.class.term;
    document.getElementById("disp-class-status").textContent = "Sample class (read-only)";
    document.getElementById("class-stats").textContent =
      SAMPLE_CLASS.students.length + " students · " + SAMPLE_CLASS.activities.length + " activities";

    // Classes tab
    var classesEl = document.getElementById("tab-classes");
    var stRows = SAMPLE_CLASS.students.map(function (st) {
      var codeFmt = st.cardSecret.slice(0, 5) + "-" + st.cardSecret.slice(5);
      return "<tr><td><strong>" + esc(st.displayName) + "</strong></td><td>" + esc(st.codeName) + "</td><td>" + esc(st.gradebookId) + "</td><td><code>" + esc(codeFmt) + "</code></td></tr>";
    }).join("");
    classesEl.innerHTML =
      '<div class="card">' +
      '<div class="section-head"><div><h2>Sample Class Roster</h2><p class="muted" style="margin:2px 0 0;">Read-only tour. Unlock with an Educator Code to create classes, manage students, and print QR class cards.</p></div></div>' +
      '<div class="table-wrap"><table class="data-table"><thead><tr><th>Display Name</th><th>Code Name</th><th>Gradebook ID</th><th>Card Code</th></tr></thead><tbody>' +
      stRows + "</tbody></table></div></div>";

    // Assignments tab
    var asgEl = document.getElementById("tab-assignments");
    var asgRows = SAMPLE_CLASS.students.map(function (st) {
      var g1 = SAMPLE_CLASS.grades["asg-1"][st.id];
      var g2 = SAMPLE_CLASS.grades["asg-2"][st.id];
      return "<tr><td><strong>" + esc(st.displayName) + "</strong></td>" +
        '<td class="num">' + (g1 ? g1.score + " / 20" : "—") + "</td>" +
        '<td class="num">' + (g2 ? g2.score + " / 10" : "—") + "</td></tr>";
    }).join("");
    asgEl.innerHTML =
      '<div class="card">' +
      '<div class="section-head"><div><h2>Sample Assignments</h2><p class="muted" style="margin:2px 0 0;">Create Manual, Review, or Automatic assignments and copy gradebook columns when unlocked.</p></div></div>' +
      '<div class="table-wrap"><table class="data-table"><thead><tr><th>Student</th><th class="num">Coordinates Lesson Check (20 pts)</th><th class="num">Momentum Quiz (10 pts)</th></tr></thead><tbody>' +
      asgRows + "</tbody></table></div></div>";

    // Results tab
    var resEl = document.getElementById("tab-results");
    var resRows = SAMPLE_CLASS.students.map(function (st) {
      var sub1 = SAMPLE_CLASS.submissions.find(function (s) { return s.studentId === st.id && s.activityId === "act-coords"; });
      var sub2 = SAMPLE_CLASS.submissions.find(function (s) { return s.studentId === st.id && s.activityId === "act-momentum"; });
      var c1 = sub1
        ? "Learn " + sub1.summary.lesson.stepsSeen + "/" + sub1.summary.lesson.steps + " · Quiz " + sub1.summary.quiz.firstTry + "/" + sub1.summary.quiz.questions + " first try"
        : "—";
      var c2 = sub2
        ? "Quiz " + sub2.ok + "/" + sub2.t + " (" + sub2.f + " first try)"
        : "—";
      return "<tr><td><strong>" + esc(st.displayName) + "</strong></td><td>" + esc(c1) + "</td><td>" + esc(c2) + "</td></tr>";
    }).join("");
    resEl.innerHTML =
      '<div class="card">' +
      '<div class="section-head"><div><h2>Sample Results</h2><p class="muted" style="margin:2px 0 0;">Compare student progress across activities, review missed questions without names, and export CSVs when unlocked.</p></div></div>' +
      '<div class="table-wrap"><table class="data-table"><thead><tr><th>Student</th><th>Coordinates and Locations</th><th>Momentum and Impulse</th></tr></thead><tbody>' +
      resRows + "</tbody></table></div></div>";

    // Import tab
    var impEl = document.getElementById("tab-import");
    impEl.innerHTML =
      '<div class="card">' +
      '<div class="section-head"><div><h2>Import Student Work</h2><p class="muted" style="margin:2px 0 0;">All imports run locally in your browser. Unlock with an Educator Code to import progress files, zips, QR codes, or Google Form CSVs.</p></div></div>' +
      '<div class="import-grid">' +
      '<div class="import-tile"><h3>Progress files (.json)</h3><p>Full student work receipts from Starlight lessons (schema 2).</p></div>' +
      '<div class="import-tile"><h3>Zip archives (.zip)</h3><p>Download a folder of student files from your LMS and import it in one step.</p></div>' +
      '<div class="import-tile"><h3>Quiz QR codes (slq2)</h3><p>Scan student quiz receipts continuously with your device camera.</p></div>' +
      '<div class="import-tile"><h3>Google Form CSV</h3><p>Import a responses CSV containing a RECEIPT column with slq2 codes.</p></div>' +
      "</div></div>";

    // Live tab (Unlocked only)
    var liveEl = document.getElementById("tab-live");
    if (liveEl) {
      liveEl.innerHTML =
        '<div class="card"><div class="section-head"><div><h2>Live Sessions</h2><p class="muted" style="margin:2px 0 0;">Unlock Starlight Educator with an Educator Code to start a live session for your class.</p></div></div>' +
        '<div class="empty-state">Preview mode does not connect to Live. Enter an Educator Code to start a session, project a join code, and admit students.</div></div>';
    }

    // Library tab (live in Preview and Unlocked)
    renderLibraryInto(document.getElementById("tab-library"));
  }

  var api = {
    SAMPLE_CLASS: SAMPLE_CLASS,
    loadLibrary: loadLibrary,
    renderLibraryInto: renderLibraryInto,
    init: function () {
      renderSampleTour();
    },
    onLockStateChange: function (isUnlocked) {
      unlockedActive = Boolean(isUnlocked);
      if (!unlockedActive) {
        renderSampleTour();
      }
    }
  };

  root.StarlightEducatorPreview = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
