export const STUDY_DAY_TZ = 'Asia/Kolkata';
export const STUDY_DAY_RESET_HOUR = 5;

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export type Period = 'daily' | 'weekly' | 'monthly';

const formatters = new Map<string, Intl.DateTimeFormat>();

function wallClockAsUtc(instant: Date, tz: string): number {
  let formatter = formatters.get(tz);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(tz, formatter);
  }
  const parts: Record<string, number> = {};
  for (const part of formatter.formatToParts(instant)) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  return Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
}

function isoDate(utcMs: number): string {
  return new Date(utcMs).toISOString().slice(0, 10);
}

/** Study date (YYYY-MM-DD) an instant belongs to. A day runs 05:00 to 05:00. */
export function getStudyDate(instant: Date, tz = STUDY_DAY_TZ): string {
  const shifted = new Date(instant.getTime() - STUDY_DAY_RESET_HOUR * HOUR_MS);
  return isoDate(wallClockAsUtc(shifted, tz));
}

/** The instant a study date begins. */
export function studyDayStart(studyDate: string, tz = STUDY_DAY_TZ): Date {
  const wanted =
    Date.parse(`${studyDate}T00:00:00Z`) + STUDY_DAY_RESET_HOUR * HOUR_MS;
  const offsetAt = (ms: number) => wallClockAsUtc(new Date(ms), tz) - ms;
  const firstGuess = wanted - offsetAt(wanted);
  return new Date(wanted - offsetAt(firstGuess));
}

export function addDays(studyDate: string, days: number): string {
  return isoDate(Date.parse(`${studyDate}T00:00:00Z`) + days * DAY_MS);
}

export function weekStartDate(studyDate: string): string {
  const weekday = new Date(`${studyDate}T00:00:00Z`).getUTCDay();
  return addDays(studyDate, weekday === 0 ? -6 : 1 - weekday);
}

export function isoWeekKey(studyDate: string): string {
  const thursday = addDays(weekStartDate(studyDate), 3); // ISO week year is Thursday's year
  const year = thursday.slice(0, 4);
  const dayOfYear =
    (Date.parse(`${thursday}T00:00:00Z`) -
      Date.parse(`${year}-01-01T00:00:00Z`)) /
    DAY_MS;
  return `${year}-W${String(Math.floor(dayOfYear / 7) + 1).padStart(2, '0')}`;
}

export function monthKey(studyDate: string): string {
  return studyDate.slice(0, 7);
}

/** `from` is inclusive, `to` is exclusive. */
export function periodRange(
  period: Period,
  studyDate: string,
): { from: string; to: string } {
  if (period === 'daily') {
    return { from: studyDate, to: addDays(studyDate, 1) };
  }
  if (period === 'weekly') {
    const from = weekStartDate(studyDate);
    return { from, to: addDays(from, 7) };
  }
  const from = `${monthKey(studyDate)}-01`;
  const to = `${monthKey(addDays(from, 31))}-01`;
  return { from, to };
}

export function periodKey(period: Period, studyDate: string): string {
  if (period === 'daily') return studyDate;
  if (period === 'weekly') return isoWeekKey(studyDate);
  return monthKey(studyDate);
}

/** Value for a Postgres `date` column. */
export function toDbDate(studyDate: string): Date {
  return new Date(`${studyDate}T00:00:00.000Z`);
}

export function fromDbDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function splitByStudyDay(
  startedAt: Date,
  endedAt: Date,
  tz = STUDY_DAY_TZ,
): { studyDate: string; seconds: number }[] {
  const start = startedAt.getTime();
  const end = endedAt.getTime();
  const secondsSinceStart = (ms: number) => Math.floor((ms - start) / 1000);
  const portions: { studyDate: string; seconds: number }[] = [];

  let cursor = start;
  while (cursor < end) {
    const studyDate = getStudyDate(new Date(cursor), tz);
    const nextBoundary = studyDayStart(addDays(studyDate, 1), tz).getTime();
    const segmentEnd = Math.min(nextBoundary, end);
    const seconds = secondsSinceStart(segmentEnd) - secondsSinceStart(cursor);
    if (seconds > 0) portions.push({ studyDate, seconds });
    cursor = segmentEnd;
  }
  return portions;
}
