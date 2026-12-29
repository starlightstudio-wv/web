import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

// Each collection matches one form in Pages CMS (see .pages.yml).
// Images are paths under public/media, e.g. "/media/pumpkins.jpg".

const news = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/news' }),
  schema: z.object({
    title: z.string(),
    date: z.coerce.date(),
    category: z.enum(['Fundraiser', 'Launch', 'Community', 'Stories', 'Science']),
    summary: z.string(),
    image: z.string().optional(),
    // Optional project this post is about (Pages CMS stores the project's file path). Listed on that project's page.
    project: z.string().optional(),
    // Optional different image for the news cards (homepage and News page). Falls back to image.
    cardImage: z.string().optional(),
    draft: z.boolean().default(false),
  }),
});

// Pages CMS saves an empty date field as '' — treat that as "not set".
const optionalDate = z.preprocess((v) => (v === '' || v === null ? undefined : v), z.coerce.date().optional());

// One run of a workshop. A workshop that runs again gets a new offering; old ones stay as history.
const offering = z.object({
  startDate: z.coerce.date(),
  endDate: optionalDate,
  schedule: z.string().optional(),
  location: z.string().optional(),
  instructors: z.string().optional(),
  price: z.string().optional(),
  registerUrl: z.string().optional(),
  // Last day to register (inclusive). Empty = registration stays open until the last session.
  registrationDeadline: optionalDate,
  note: z.string().optional(),
});

const workshops = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/workshops' }),
  schema: z.object({
    title: z.string(),
    summary: z.string(),
    grades: z.string(),
    image: z.string().optional(),
    offerings: z.array(offering).default([]),
    draft: z.boolean().default(false),
  }),
});

// Lessons are listed on /learn/ (with the courses), and games on /arcade/.
const resources = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/resources' }),
  schema: z.object({
    title: z.string(),
    type: z.enum(['Lesson', 'Game']),
    subject: z.string(),
    // Lessons only: the Library folder in Starlight Educator, e.g. "Mechanics" or "Mechanics > Momentum".
    topic: z.string().optional(),
    grades: z.enum(['K–5', '6–8', '9–12', '9–Adult', 'College', 'All ages']),
    summary: z.string(),
    url: z.string(),
    buttonLabel: z.string().optional(),
    // Who made it, and how others may use it (see the Using our materials page)
    creator: z.string().optional(),
    license: z.enum(['All rights reserved']).default('All rights reserved'),
    // Optional second button, e.g. "Get the app"
    secondUrl: z.string().optional(),
    secondLabel: z.string().optional(),
    image: z.string().optional(),
    featured: z.boolean().default(false),
    // When it was added to the site. The homepage lists the newest first.
    added: optionalDate,
    draft: z.boolean().default(false),
  }),
});

const projects = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/projects' }),
  schema: z.object({
    title: z.string(),
    status: z.enum(['Active', 'In progress', 'Planned', 'Completed']),
    summary: z.string(),
    image: z.string().optional(),
    featured: z.boolean().default(false),
    order: z.number().default(10),
    // Raspberry Shake station, e.g. "AM.R5D61", with its location. Adds the live view and the
    // nightly list of recent earthquakes to the project page.
    seismicStation: z.string().optional(),
    stationLatitude: z.number().optional(),
    stationLongitude: z.number().optional(),
    draft: z.boolean().default(false),
  }),
});

// A course: an ordered list of lessons with its own page at /courses/<file name>/.
// The intro is the Markdown body. Every course is listed at the top of /learn/.
const courses = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/courses' }),
  schema: z.object({
    title: z.string(),
    subject: z.string(),
    grades: z.enum(['K–5', '6–8', '9–12', '9–Adult', 'College', 'All ages']),
    summary: z.string(),
    image: z.string().optional(),
    imageCredit: z.string().optional(),
    creator: z.string().optional(),
    license: z.enum(['All rights reserved']).default('All rights reserved'),
    order: z.number().default(10),
    // An app the course uses, with a button on the course page.
    app: z.object({ name: z.string(), url: z.string(), note: z.string().optional(), desktop: z.string().optional() }).optional(),
    // A book that goes with the course, shown in its own box with a link to buy it.
    book: z.object({ title: z.string(), author: z.string().optional(), image: z.string().optional(), text: z.string().optional(), url: z.string() }).optional(),
    // Lessons in a row with the same part are listed under that heading (such as Geology).
    // Each lesson can have a partner done in the app. Then the page shows numbered units, with the two lessons side by side.
    lessons: z.array(z.object({
      title: z.string(), summary: z.string().optional(), url: z.string(), topic: z.string().optional(), part: z.string().optional(),
      handsOn: z.object({ title: z.string(), summary: z.string().optional(), url: z.string() }).optional(),
    })).default([]),
    draft: z.boolean().default(false),
  }),
});

// An app: a full section on /apps/. The description is the Markdown body.
const apps = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/apps' }),
  schema: z.object({
    title: z.string(),
    status: z.string().optional(), // a tag next to the name, e.g. "Beta"
    summary: z.string(),
    url: z.string(),
    courseUrl: z.string().optional(),
    courseLabel: z.string().optional(),
    image: z.string(),
    imageAlt: z.string(),
    imageCredit: z.string().optional(),
    preview: z.array(z.string()).default([]), // what's free
    unlocked: z.array(z.string()).default([]), // what a license adds
    works: z.string().optional(), // what it runs on
    desktop: z.string().optional(),
    galleryTitle: z.string().optional(),
    gallery: z.array(z.object({ image: z.string(), alt: z.string(), caption: z.string() })).default([]),
    order: z.number().default(10),
    draft: z.boolean().default(false),
  }),
});

export const collections = { news, workshops, resources, projects, courses, apps };
