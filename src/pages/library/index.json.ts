// /library/index.json: the lesson list Starlight Educator reads. Built from the course files,
// the Lesson cards, the published lessons, and src/data/library-materials.json (see src/lib/library.ts).
import { getCollection } from 'astro:content';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { buildLibraryIndex } from '../../lib/library';
import { subjectList, todayKey } from '../../lib/content';
import materials from '../../data/library-materials.json';

const live = ({ data }: { data: { draft?: boolean } }) => !data.draft;
const pub = (p: string) => join(process.cwd(), 'public', p);

export async function GET() {
  const courses = (await getCollection('courses', live))
    .sort((a, b) => a.data.order - b.data.order || a.data.title.localeCompare(b.data.title))
    .map((c) => ({ id: c.id, title: c.data.title, subject: subjectList(c.data.subject)[0], // Educator files a course under one subject
      grades: c.data.grades,
      // A hands-on partner is listed right after its lesson.
      lessons: c.data.lessons.flatMap((l) => (l.handsOn ? [l, { ...l.handsOn, topic: l.topic }] : [l])) }));
  const resources = (await getCollection('resources', live)).map((r) => r.data);
  const index = buildLibraryIndex({
    courses,
    resources,
    materials: materials as Record<string, { id: string; title: string; kind: string; file: string }[]>,
    readLesson: (url) => { try { return readFileSync(pub(url), 'utf8'); } catch { return null; } },
    fileBytes: (p) => { try { return statSync(pub(p)).size; } catch { return null; } },
    today: todayKey(),
    warn: (msg) => console.warn(msg),
  });
  return new Response(JSON.stringify(index, null, 1), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}
