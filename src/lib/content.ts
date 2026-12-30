import { getCollection } from 'astro:content';

const live = ({ data }: { data: { draft?: boolean } }) => !data.draft;

// "Today" at build time, as a YYYY-MM-DD date in Eastern time. The site rebuilds every
// night (see the deploy workflow), so workshop status and registration update on their own.
export const todayKey = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
const key = (d?: Date) => (d ? d.toISOString().slice(0, 10) : undefined);

export type Offering = {
  startDate: Date; endDate?: Date; schedule?: string; location?: string; instructors?: string;
  price?: string; registerUrl?: string; registrationDeadline?: Date; note?: string;
};

// past: the last session is before today
// current: today is between the first and last session
// upcoming: the first session is after today
// Registration is open until the deadline (inclusive); with no deadline, until the last session.
export function offeringStatus(o: Offering) {
  const t = todayKey();
  const start = key(o.startDate)!;
  const end = key(o.endDate ?? o.startDate)!;
  const status: 'past' | 'current' | 'upcoming' = end < t ? 'past' : start > t ? 'upcoming' : 'current';
  const closes = o.registrationDeadline ?? o.endDate ?? o.startDate;
  const registration: 'open' | 'closed' | 'none' = !o.registerUrl || status === 'past' ? 'none' : key(closes)! < t ? 'closed' : 'open';
  return { status, registration, closesOn: o.registrationDeadline };
}

const newestFirst = (a: Offering, b: Offering) => b.startDate.valueOf() - a.startDate.valueOf();

// A workshop's offerings split into active (current or upcoming, soonest first) and past (newest first).
export function splitOfferings(offerings: Offering[]) {
  const active = offerings
    .filter((o) => offeringStatus(o).status !== 'past')
    .sort((a, b) => (offeringStatus(a).status === 'current' ? 0 : 1) - (offeringStatus(b).status === 'current' ? 0 : 1) || a.startDate.valueOf() - b.startDate.valueOf());
  const past = offerings.filter((o) => offeringStatus(o).status === 'past').sort(newestFirst);
  return { active, past };
}

export async function getNews() {
  return (await getCollection('news', live)).sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());
}

export async function getWorkshops() {
  const all = await getCollection('workshops', live);
  // Every current or upcoming offering, as its own row (current first, then soonest)
  const upcoming = all
    .flatMap((workshop) => splitOfferings(workshop.data.offerings).active.map((offering) => ({ workshop, offering })))
    .sort((a, b) => (offeringStatus(a.offering).status === 'current' ? 0 : 1) - (offeringStatus(b.offering).status === 'current' ? 0 : 1) || a.offering.startDate.valueOf() - b.offering.startDate.valueOf());
  // Workshops with nothing scheduled, most recently offered first
  const past = all
    .filter((w) => splitOfferings(w.data.offerings).active.length === 0)
    .map((workshop) => ({ workshop, offering: splitOfferings(workshop.data.offerings).past[0] as Offering | undefined, times: workshop.data.offerings.length }))
    .sort((a, b) => (b.offering?.startDate.valueOf() ?? 0) - (a.offering?.startDate.valueOf() ?? 0));
  return { upcoming, past };
}

export async function getResources() {
  return (await getCollection('resources', live)).sort((a, b) => Number(b.data.featured) - Number(a.data.featured) || a.data.title.localeCompare(b.data.title));
}

export async function getApps() {
  return (await getCollection('apps', live)).sort((a, b) => a.data.order - b.data.order || a.data.title.localeCompare(b.data.title));
}

// Newest first by the Date added field (undated ones last), then by title.
export const newestResources = <T extends { data: { added?: Date; title: string } }>(rs: T[]) =>
  [...rs].sort((a, b) => (b.data.added?.valueOf() ?? 0) - (a.data.added?.valueOf() ?? 0) || a.data.title.localeCompare(b.data.title));

// A course can have two subjects, with a comma between them. The first one decides its color and icon.
export const subjectList = (subject: string) => subject.split(',').map((s) => s.trim()).filter(Boolean);
// Each subject has a color, used on its tag and along the top of its card.
const SUBJECT_COLORS: Record<string, string> = { physics: 'blue', steam: 'orange', strategy: 'purple', 'environmental science': 'green' };
export const subjectColor = (subject: string) => SUBJECT_COLORS[(subjectList(subject)[0] ?? '').toLowerCase()] ?? 'gray';
// Each subject also has a card icon (games always get the controller). Other subjects get the book.
const SUBJECT_ICONS: Record<string, string> = { physics: 'pendulum', 'environmental science': 'mountains', steam: 'palette' };
export const subjectIcon = (subject: string) => SUBJECT_ICONS[(subjectList(subject)[0] ?? '').toLowerCase()] ?? 'book';
export const gradesLabel = (g: string) => (/^\d|^K/.test(g) ? `Grades ${g}` : g);
// The Learn page's grade level buttons, and the ones that find each grade level.
export const GRADE_FILTERS = ['K–5', '6–8', '9–12', 'College', 'Adult', 'All ages'];
export const gradeFilters = (g: string) => (g === '9–Adult' ? ['9–12', 'College', 'Adult'] : [g]);

// How many lessons a course has, counting each lesson's hands-on partner.
export const lessonCount = (lessons: { handsOn?: unknown }[]) => lessons.length + lessons.filter((l) => l.handsOn).length;

export async function getCourses() {
  return (await getCollection('courses', live)).sort((a, b) => a.data.order - b.data.order || a.data.title.localeCompare(b.data.title));
}

export async function getProjects() {
  return (await getCollection('projects', live)).sort((a, b) => a.data.order - b.data.order || a.data.title.localeCompare(b.data.title));
}

const fmt = (d: Date, opts: Intl.DateTimeFormatOptions) => d.toLocaleDateString('en-US', { timeZone: 'UTC', ...opts });
export const longDate = (d: Date) => fmt(d, { month: 'short', day: 'numeric', year: 'numeric' });
export const monthShort = (d: Date) => fmt(d, { month: 'short' });
export const dayNum = (d: Date) => fmt(d, { day: 'numeric' });

export function dateRange(start?: Date, end?: Date) {
  if (!start) return '';
  if (!end || end.valueOf() === start.valueOf()) return longDate(start);
  const sameYear = start.getUTCFullYear() === end.getUTCFullYear();
  return `${fmt(start, sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' })} – ${longDate(end)}`;
}
