// Builds /library/index.json, the lesson list Starlight Educator reads (Library tab and the
// lesson picker). It comes from the same files as the site, so it never needs editing by hand:
//  - each course in src/content/courses, with its lessons in order;
//  - each Lesson card in src/content/resources that isn't already in a course, grouped by
//    subject and grade band;
//  - teacher materials from src/data/library-materials.json (written by the materials build
//    script; the files themselves are encrypted under public/library/<lesson id>/).
// A lesson's id is its save key without the version (momentumLesson.v1 → momentumLesson), read
// from the published lesson file, because that is the id its receipts carry.
// Plain TypeScript with no Astro imports, so it can be tested with Node on its own.

export type CourseIn = { id: string; title: string; subject: string; grades: string; lessons: { title: string; url: string }[] };
export type ResourceIn = { title: string; type: string; subject: string; grades: string; url: string };
export type MaterialIn = { id: string; title: string; kind: string; file: string };
export type Material = MaterialIn & { bytes: number };
export type Lesson = { id: string; title: string; url: string; materials?: Material[] };
export type Course = { id: string; title: string; subject?: string; grades?: string; url: string; lessons: Lesson[] };

export type LibraryInput = {
  courses: CourseIn[];
  resources: ResourceIn[];
  materials: Record<string, MaterialIn[]>;
  readLesson: (url: string) => string | null; // the published lesson's HTML, or null
  fileBytes: (path: string) => number | null; // a published file's size, or null if missing
  today: string;
  warn: (msg: string) => void;
};

const LESSON_URL = /^\/learn\/[A-Za-z0-9/_.-]+\.html$/;
const MATERIAL_FILE = /^\/library\/[A-Za-z0-9_-]+\/[A-Za-z0-9._-]+\.enc\.json$/;
const SAVE_KEY = /SAVE_KEY = '([A-Za-z][A-Za-z0-9_]*)\.v\d+'/;

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function buildLibraryIndex(input: LibraryInput) {
  const { warn } = input;

  function lesson(title: string, url: string): Lesson | null {
    if (!LESSON_URL.test(url) || url.includes('..')) { warn(`Library: skipped "${title}": ${url} isn't a /learn/ lesson page.`); return null; }
    const html = input.readLesson(url);
    if (html === null) { warn(`Library: skipped "${title}": public${url} isn't published.`); return null; }
    const m = SAVE_KEY.exec(html);
    if (!m) { warn(`Library: skipped "${title}": public${url} has no SAVE_KEY.`); return null; }
    const out: Lesson = { id: m[1], title, url };
    const mats: Material[] = [];
    for (const mat of input.materials[out.id] ?? []) {
      const ok = mat && typeof mat.id === 'string' && typeof mat.title === 'string' && (mat.kind === 'pdf' || mat.kind === 'deck') &&
        MATERIAL_FILE.test(mat.file) && !mat.file.includes('..') && mat.file.startsWith(`/library/${out.id}/`);
      const bytes = ok ? input.fileBytes(mat.file) : null;
      if (!ok || bytes === null) { warn(`Library: skipped material "${mat?.title}" for ${out.id}: bad entry or missing file.`); continue; }
      mats.push({ id: mat.id, title: mat.title, kind: mat.kind, file: mat.file, bytes });
    }
    if (mats.length) out.materials = mats;
    return out;
  }

  const courses: Course[] = [];
  const inCourse = new Set<string>();
  for (const c of input.courses) {
    const lessons = c.lessons.map((l) => lesson(l.title, l.url)).filter((l): l is Lesson => !!l);
    c.lessons.forEach((l) => inCourse.add(l.url));
    if (lessons.length) courses.push({ id: c.id, title: c.title, subject: c.subject, grades: c.grades, url: `/courses/${c.id}/`, lessons });
  }

  // Lessons outside a course, one group per subject and grade band, in a stable order.
  const groups = new Map<string, Course>();
  const loose = input.resources
    .filter((r) => r.type === 'Lesson' && !inCourse.has(r.url))
    .sort((a, b) => a.subject.localeCompare(b.subject) || a.grades.localeCompare(b.grades) || a.title.localeCompare(b.title));
  for (const r of loose) {
    const l = lesson(r.title, r.url);
    if (!l) continue;
    const key = `${r.subject}|${r.grades}`;
    if (!groups.has(key)) groups.set(key, { id: slug(`${r.subject} ${r.grades}`), title: r.subject, subject: r.subject, grades: r.grades, url: '/resources/', lessons: [] });
    groups.get(key)!.lessons.push(l);
  }
  courses.push(...groups.values());

  // Educator keys everything by lesson id, so a repeated id is a mistake in the files.
  const seen = new Set<string>();
  for (const c of courses) {
    c.lessons = c.lessons.filter((l) => {
      if (seen.has(l.id)) { warn(`Library: skipped a second "${l.id}" (${l.url}).`); return false; }
      seen.add(l.id); return true;
    });
  }

  return { schemaVersion: 1, updated: input.today, courses: courses.filter((c) => c.lessons.length) };
}
