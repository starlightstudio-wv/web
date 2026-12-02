import { getCollection } from 'astro:content';

const live = ({ data }: { data: { draft?: boolean } }) => !data.draft;

// "Today" at build time, as a YYYY-MM-DD date in Eastern time. The site rebuilds every
// night (see the deploy workflow), so workshop status and registration update on their own.
export const todayKey = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
const key = (d?: Date) => (d ? d.toISOString().slice(0, 10) : undefined);

type WorkshopData = { startDate?: Date; endDate?: Date; registerUrl?: string; registrationDeadline?: Date };

// past: the last session is before today (or no dates at all)
// current: today is between the first and last session
// upcoming: the first session is after today
// Registration is open until the deadline (inclusive); with no deadline, until the last session.
export function workshopStatus(w: WorkshopData) {
  const t = todayKey();
  const start = key(w.startDate);
  const end = key(w.endDate ?? w.startDate);
  const status: 'past' | 'current' | 'upcoming' = !start || !end || end < t ? 'past' : start > t ? 'upcoming' : 'current';
  const closes = w.registrationDeadline ?? w.endDate ?? w.startDate;
  const registration: 'open' | 'closed' | 'none' = !w.registerUrl || status === 'past' ? 'none' : closes && key(closes)! < t ? 'closed' : 'open';
  return { status, registration, closesOn: w.registrationDeadline };
}

export async function getNews() {
  return (await getCollection('news', live)).sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());
}

export async function getWorkshops() {
  const all = await getCollection('workshops', live);
  const byStart = (a: (typeof all)[number], b: (typeof all)[number]) => (a.data.startDate?.valueOf() ?? 0) - (b.data.startDate?.valueOf() ?? 0);
  const current = all.filter((w) => workshopStatus(w.data).status === 'current').sort(byStart);
  const upcomingOnly = all.filter((w) => workshopStatus(w.data).status === 'upcoming').sort(byStart);
  const past = all.filter((w) => workshopStatus(w.data).status === 'past').sort((a, b) => byStart(b, a));
  // "upcoming" = current and upcoming together, current first (used by the homepage and Workshops page)
  return { current, upcomingOnly, upcoming: [...current, ...upcomingOnly], past };
}

export async function getResources() {
  return (await getCollection('resources', live)).sort((a, b) => Number(b.data.featured) - Number(a.data.featured) || a.data.title.localeCompare(b.data.title));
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
