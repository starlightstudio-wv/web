// Checks the Library index builder:  node tests/library.test.mjs
import assert from 'node:assert/strict';
import { buildLibraryIndex } from '../src/lib/library.ts';

const pages = { '/learn/a.html': 'aLesson', '/learn/b.html': 'bLesson', '/learn/c.html': 'cLesson', '/learn/copy.html': 'aLesson' };
const run = (courses, resources, materials = {}) => {
  const warnings = [];
  const index = buildLibraryIndex({
    courses, resources, materials, today: '2026-12-22', warn: (m) => warnings.push(m),
    readLesson: (u) => (pages[u] ? `const SAVE_KEY = '${pages[u]}.v1';` : null), fileBytes: () => 10,
  });
  return { ...index, warnings, by: Object.fromEntries(index.lessons.map((l) => [l.id, l])) };
};
const course = (id, urls, extra = {}) => ({ id, title: id, subject: 'Physics', grades: 'College', lessons: urls.map((url) => ({ title: 'In course ' + url, url, ...extra })) });
const card = (url, extra = {}) => ({ title: 'Card ' + url, type: 'Lesson', subject: 'STEAM', grades: 'K–5', url, ...extra });

let r = run([course('one', ['/learn/a.html', '/learn/b.html']), course('two', ['/learn/a.html'])], [card('/learn/a.html', { topic: 'Mechanics >  Momentum' }), card('/learn/c.html')]);
assert.equal(r.schemaVersion, 2);
assert.deepEqual(r.lessons.map((l) => l.id), ['aLesson', 'bLesson', 'cLesson'], 'each lesson once');
assert.deepEqual(r.courses.map((c) => c.lessons), [['aLesson', 'bLesson'], ['aLesson']], 'a lesson can be in two courses');
assert.deepEqual(r.by.aLesson.topic, ['Mechanics', 'Momentum']);
assert.equal(r.by.aLesson.title, 'Card /learn/a.html', 'the card decides');
assert.equal(r.by.aLesson.grades, 'K–5');
assert.equal(r.by.bLesson.subject, 'Physics', 'no card: the course decides');
assert.equal('topic' in r.by.cLesson, false);
assert.deepEqual(r.warnings, []);

r = run([course('one', ['/learn/a.html'], { topic: 'From course' })], [card('/learn/a.html')]);
assert.deepEqual(r.by.aLesson.topic, ['From course'], 'the course topic fills in for a card without one');

r = run([course('gone', ['/learn/missing.html', 'https://evil.example/a.html', '/learn/../a.html'])], [card('/learn/a.html'), card('/learn/copy.html'), card('/learn/b.html', { type: 'Game' })]);
assert.deepEqual(r.courses, [], 'no empty courses');
assert.deepEqual(r.lessons.map((l) => l.id), ['aLesson'], 'repeated ids, games, and bad addresses are left out');
assert.equal(r.warnings.length, 4);

r = run([], [card('/learn/a.html')], { aLesson: [
  { id: 'g', title: 'Guide', kind: 'pdf', file: '/library/aLesson/g.pdf.enc.json' },
  { id: 'x', title: 'Other lesson', kind: 'pdf', file: '/library/bLesson/g.pdf.enc.json' }] });
assert.deepEqual(r.by.aLesson.materials.map((m) => m.id), ['g']);
console.log('Library index: all checks passed.');
