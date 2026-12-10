import type { Prisma } from '@prisma/client';

import {
  addDays,
  fromDbDate,
  getStudyDate,
  toDbDate,
} from '@/shared/study-day';

export type Streak = {
  current: number;
  longest: number;
  lastStudyDate: string | null;
};

type StreakRow = {
  currentStreak: number;
  longestStreak: number;
  lastActiveDate: Date | null;
  lastActiveStudyDate: Date | null;
};

function fromRow(row: StreakRow): Streak {
  const dates = [
    row.lastActiveStudyDate ? fromDbDate(row.lastActiveStudyDate) : null,
    row.lastActiveDate ? getStudyDate(row.lastActiveDate) : null,
  ].filter((d): d is string => d !== null);
  return {
    current: row.currentStreak,
    longest: row.longestStreak,
    lastStudyDate: dates.sort().at(-1) ?? null,
  };
}

export function advanceStreak(streak: Streak, studyDate: string): Streak {
  const { lastStudyDate } = streak;
  if (lastStudyDate && studyDate <= lastStudyDate) return streak;
  const current =
    lastStudyDate === addDays(studyDate, -1) ? streak.current + 1 : 1;
  return {
    current,
    longest: Math.max(current, streak.longest),
    lastStudyDate: studyDate,
  };
}

/** A streak is alive only if the user studied today or yesterday. */
export function currentStreakOn(
  row: StreakRow | null,
  today = getStudyDate(new Date()),
): number {
  if (!row) return 0;
  const { current, lastStudyDate } = fromRow(row);
  return lastStudyDate && lastStudyDate >= addDays(today, -1) ? current : 0;
}

export async function recordStreakDays(
  tx: Prisma.TransactionClient,
  userId: string,
  studyDates: string[],
) {
  const row = await tx.streak.findUnique({ where: { userId } });
  const next = studyDates.reduce<Streak>(
    advanceStreak,
    row ? fromRow(row) : { current: 0, longest: 0, lastStudyDate: null },
  );
  if (!next.lastStudyDate) return;

  const data = {
    currentStreak: next.current,
    longestStreak: next.longest,
    lastActiveDate: new Date(`${next.lastStudyDate}T05:00:00.000Z`),
    lastActiveStudyDate: toDbDate(next.lastStudyDate),
  };
  await tx.streak.upsert({
    where: { userId },
    create: { userId, ...data },
    update: data,
  });
}
