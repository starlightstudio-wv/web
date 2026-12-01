import { getCollection } from 'astro:content';

const live = ({ data }: { data: { draft?: boolean } }) => !data.draft;

// "Today" at build time. The site rebuilds every night (see the deploy workflow),
// so workshops move from Upcoming to Past on their own.
export const today = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
};

export async function getNews() {
  return (await getCollection('news', live)).sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());
}

export async function getWorkshops() {
  const all = await getCollection('workshops', live);
  const t = today().valueOf();
  const isUpcoming = (w: (typeof all)[number]) => {
    const end = w.data.endDate ?? w.data.startDate;
    return !!end && end.valueOf() >= t;
  };
  const upcoming = all.filter(isUpcoming).sort((a, b) => (a.data.startDate?.valueOf() ?? 0) - (b.data.startDate?.valueOf() ?? 0));
  const past = all.filter((w) => !isUpcoming(w)).sort((a, b) => (b.data.startDate?.valueOf() ?? 0) - (a.data.startDate?.valueOf() ?? 0));
  return { upcoming, past };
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
