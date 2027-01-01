/**
 * When a job was actually done, read off its photos.
 *
 * A project used to answer "when was this?" with a month calendar, which on a
 * two-day job is a wall of empty squares to page through (Aj, 2027-01-01).
 * These are the same facts the short way round: one line for the top of the
 * project, and one button per day somebody was there. Nobody types a date in;
 * it comes from when each photo was taken.
 *
 * Shared so the website and the phone never print different dates for one job.
 */
import { formatCalendarDate, parseCalendarDate, todayCalendarDate } from "./calendar-date";

/** One day with photos. `date` is `YYYY-MM-DD` in the viewer's own calendar. */
export type SiteDay = { date: string; count: number };

export type SiteDayMonth = {
  /** `YYYY-MM` */
  key: string;
  /** "August 2026" */
  label: string;
  days: SiteDay[];
};

type Dated = { taken_at?: string | null; created_at: string };

/** Up to this many days sit in one row. A longer job is grouped by month. */
export const SITE_DAYS_IN_A_ROW = 10;

/**
 * The local day a photo belongs to. `taken_at` is when the shutter fired;
 * `created_at` is only when it finished uploading, so it is the fallback.
 */
export function photoSiteDay(photo: Dated): string {
  return todayCalendarDate(new Date(photo.taken_at ?? photo.created_at));
}

/** Days with photos, first day on the job first. */
export function siteDaysOf(photos: Dated[]): SiteDay[] {
  const counts = new Map<string, number>();
  for (const photo of photos) {
    const day = photoSiteDay(photo);
    if (parseCalendarDate(day)) counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  return Array.from(counts, ([date, count]) => ({ date, count })).sort((a, b) =>
    a.date.localeCompare(b.date),
  );
}

const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

const WITH_YEAR: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" };

/**
 * "On site Aug 5 to Aug 7, 2026 · 28 photos on 2 days".
 *
 * The days are the ones with photos, not the length of the stretch between the
 * first and the last: a job visited in March and again in June was not on site
 * for three months. Null when there is nothing to go on.
 */
export function siteDaysLine(days: SiteDay[], locale?: string): string | null {
  if (days.length === 0) return null;
  const first = days[0].date;
  const last = days[days.length - 1].date;
  const photos = plural(
    days.reduce((n, day) => n + day.count, 0),
    "photo",
  );
  const end = formatCalendarDate(last, WITH_YEAR, locale);
  if (first === last) return `On site ${end} · ${photos}`;
  const sameYear = first.slice(0, 4) === last.slice(0, 4);
  const start = formatCalendarDate(first, sameYear ? undefined : WITH_YEAR, locale);
  return `On site ${start} to ${end} · ${photos} on ${plural(days.length, "day")}`;
}

/** "Aug 5", with the year only when the job runs across more than one. */
export function siteDayLabel(date: string, days: SiteDay[], locale?: string): string {
  const years = new Set(days.map((day) => day.date.slice(0, 4)));
  return formatCalendarDate(date, years.size > 1 ? WITH_YEAR : undefined, locale);
}

/** The days by month, or null when the job is short enough for a single row. */
export function siteDayMonths(days: SiteDay[], locale?: string): SiteDayMonth[] | null {
  if (days.length <= SITE_DAYS_IN_A_ROW) return null;
  const months = new Map<string, SiteDay[]>();
  for (const day of days) {
    const key = day.date.slice(0, 7);
    months.set(key, [...(months.get(key) ?? []), day]);
  }
  return Array.from(months, ([key, own]) => ({
    key,
    label: formatCalendarDate(`${key}-01`, { month: "long", year: "numeric" }, locale),
    days: own,
  }));
}

/**
 * The PostgREST `or` that finds one local day's photos, on the same clock as
 * `photoSiteDay`. Null for a string that is not a date.
 */
export function siteDayPhotoFilter(date: string): string | null {
  const start = parseCalendarDate(date);
  if (!start) return null;
  const from = start.toISOString();
  const to = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1).toISOString();
  return (
    `and(taken_at.gte.${from},taken_at.lt.${to}),` +
    `and(taken_at.is.null,created_at.gte.${from},created_at.lt.${to})`
  );
}

/** PostgREST hands back at most this many rows at a time. */
const DATE_PAGE = 1000;

/**
 * Every photo's date, a page at a time, so a big job is counted in full rather
 * than from whatever the grid has loaded. `readPage` gets inclusive row bounds.
 */
export async function readSiteDays(
  readPage: (from: number, to: number) => Promise<Dated[]>,
): Promise<SiteDay[]> {
  const all: Dated[] = [];
  for (let from = 0; ; from += DATE_PAGE) {
    const rows = await readPage(from, from + DATE_PAGE - 1);
    all.push(...rows);
    if (rows.length < DATE_PAGE) return siteDaysOf(all);
  }
}
