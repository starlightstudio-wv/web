// Builds /library/index.json, the list Starlight Educator's Library and lesson picker read. It
// comes from the same files as the site, so it never needs editing by hand:
//  - lessons: every lesson once, from the courses and the Lesson cards. A lesson's card decides
//    its title, subject, grade level, and topic; without a card, its first course does.
//  - courses: src/content/courses, each listing its lesson ids in order;
//  - teacher materials from src/data/library-materials.json (written by the materials build
//    script; the files themselves are encrypted under public/library/<lesson id>/).
// A topic is typed as text, with ">" between levels ("Mechanics > Momentum").
// A lesson's id is its save key without the version (momentumLesson.v1 → momentumLesson), read
// from the published lesson file, because that is the id its receipts carry. A scrambled lesson
// has it in a lesson-id tag, because scrambling changes the line with the save key.
// Plain TypeScript with no Astro imports, so it can be tested with Node on its own.

export type CourseIn = { id: string; title: string; subject: string; grades: string; lessons: { title: string; url: string; topic?: string }[] };
export type ResourceIn = { title: string; type: string; subject: string; grades: string; url: string; topic?: string };
export type MaterialIn = { id: string; title: string; kind: string; file: string };
export type Material = MaterialIn & { bytes: number };
export type Lesson = { id: string; title: string; url: string; subject: string; grades: string; topic?: string[]; materials?: Material[] };
export type Course = { id: string; title: string; subject: string; grades: string; url: string; lessons: string[] };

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
const LESSON_ID = /<meta name="lesson-id" content="([A-Za-z][A-Za-z0-9_]*)">/;
const SAVE_KEY = /SAVE_KEY = '([A-Za-z][A-Za-z0-9_]*)\.v\d+'/;

const topicPath = (s?: string) => (s ?? '').split('>').map((t) => t.trim()).filter(Boolean);

export function buildLibraryIndex(input: LibraryInput) {
  const { warn } = input;

  const lessons = new Map<string, Lesson>(); // by id
  const byUrl = new Map<string, Lesson | null>(); // every address already looked at, skipped ones too

  // Adds a lesson the first time its address is seen, and returns it (or null if it was skipped).
  function add(title: string, url: string, subject: string, grades: string, topic?: string): Lesson | null {
    if (!byUrl.has(url)) {
      const l = read(title, url, subject, grades, topic);
      byUrl.set(url, l);
      if (l) lessons.set(l.id, l);
    }
    return byUrl.get(url)!;
  }

  function read(title: string, url: string, subject: string, grades: string, topic?: string): Lesson | null {
    if (!LESSON_URL.test(url) || url.includes('..')) { warn(`Library: skipped "${title}": ${url} isn't a /learn/ lesson page.`); return null; }
    const html = input.readLesson(url);
    if (html === null) { warn(`Library: skipped "${title}": public${url} isn't published.`); return null; }
    const m = LESSON_ID.exec(html) ?? SAVE_KEY.exec(html);
    if (!m) { warn(`Library: skipped "${title}": public${url} has no SAVE_KEY.`); return null; }
    // Educator keys everything by lesson id, so a repeated id is a mistake in the files.
    if (lessons.has(m[1])) { warn(`Library: skipped a second "${m[1]}" (${url}).`); return null; }
    const out: Lesson = { id: m[1], title, url, subject, grades };
    if (topicPath(topic).length) out.topic = topicPath(topic);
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

  // Cards first, so a lesson that also belongs to a course keeps its card's details.
  const courseTopic = new Map<string, string>();
  for (const c of input.courses) for (const l of c.lessons) if (l.topic && !courseTopic.has(l.url)) courseTopic.set(l.url, l.topic);
  for (const r of input.resources) if (r.type === 'Lesson') add(r.title, r.url, r.subject, r.grades, r.topic || courseTopic.get(r.url));

  const courses: Course[] = [];
  for (const c of input.courses) {
    const ids = c.lessons.map((l) => add(l.title, l.url, c.subject, c.grades, courseTopic.get(l.url))?.id).filter((id): id is string => !!id);
    if (ids.length) courses.push({ id: c.id, title: c.title, subject: c.subject, grades: c.grades, url: `/courses/${c.id}/`, lessons: [...new Set(ids)] });
  }

  // Course lessons first, in teaching order, then the rest by subject and title (the lesson picker's order).
  const rest = [...lessons.values()].sort((a, b) => a.subject.localeCompare(b.subject) || a.title.localeCompare(b.title)).map((l) => l.id);
  const order = [...new Set([...courses.flatMap((c) => c.lessons), ...rest])];
  return { schemaVersion: 2, updated: input.today, courses, lessons: order.map((id) => lessons.get(id)!) };
}
