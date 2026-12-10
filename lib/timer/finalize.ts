import { randomUUID } from 'node:crypto';

import { prisma } from '@/lib/db';
import { redis } from '@/lib/redis';
import { refreshLeaderboardsFor } from '@/lib/leaderboard';
import { recordStreakDays } from '@/lib/streak';
import { DAY_SECONDS_TTL, redisKeys } from '@/shared/redis-keys';
import { splitByStudyDay } from '@/shared/study-day';
import { MAX_SESSION_MS, MIN_SESSION_SECONDS } from '@/shared/timer';

export type FinalizeInput = {
  userId: string;
  sessionId: string;
  startedAt: Date;
  endedAt: Date;
  roomId: string | null;
};

export type FinalizeResult = { saved: boolean; durationSec: number };

type DayTotal = { studyDate: string; totalSeconds: number };

/** The only place a finished study session is written. Safe to call twice. */
export async function finalizeSession({
  userId,
  sessionId,
  startedAt,
  endedAt,
  roomId,
}: FinalizeInput): Promise<FinalizeResult> {
  const startMs = startedAt.getTime();
  const endMs = Math.min(
    Math.max(endedAt.getTime(), startMs),
    startMs + MAX_SESSION_MS,
  );
  const completedAt = new Date(endMs);
  const durationSec = Math.floor((endMs - startMs) / 1000);
  if (durationSec < MIN_SESSION_SECONDS) return { saved: false, durationSec };

  const portions = splitByStudyDay(startedAt, completedAt);
  let dayTotals: DayTotal[];

  try {
    dayTotals = await prisma.$transaction(async (tx) => {
      const room = roomId
        ? await tx.room.findUnique({
            where: { id: roomId },
            select: { id: true },
          })
        : null;

      await tx.focusSession.create({
        data: {
          id: sessionId,
          userId,
          roomId: room?.id ?? null,
          startedAt,
          completedAt,
          durationSec,
          durationMin: Math.floor(durationSec / 60),
        },
      });

      // GREATEST repairs rows last written with minutes only
      await tx.$executeRaw`
        UPDATE "users" SET
          "lifetimeFocusSeconds" = GREATEST("lifetimeFocusSeconds", "lifetimeFocusMinutes" * 60) + ${durationSec},
          "lifetimeFocusMinutes" = (GREATEST("lifetimeFocusSeconds", "lifetimeFocusMinutes" * 60) + ${durationSec}) / 60
        WHERE "id" = ${userId}`;

      const totals: DayTotal[] = [];
      for (const { studyDate, seconds } of portions) {
        const [row] = await tx.$queryRaw<{ totalSeconds: number }[]>`
          INSERT INTO "daily_stats" AS d ("id", "userId", "date", "studyDate", "totalSeconds", "totalMinutes")
          VALUES (${randomUUID()}, ${userId}, ${`${studyDate} 05:00:00`}::timestamp, ${studyDate}::date, ${seconds}, ${Math.floor(seconds / 60)})
          ON CONFLICT ("userId", "date") DO UPDATE SET
            "studyDate" = EXCLUDED."studyDate",
            "totalSeconds" = GREATEST(d."totalSeconds", d."totalMinutes" * 60) + EXCLUDED."totalSeconds",
            "totalMinutes" = (GREATEST(d."totalSeconds", d."totalMinutes" * 60) + EXCLUDED."totalSeconds") / 60
          RETURNING "totalSeconds"`;
        totals.push({ studyDate, totalSeconds: Number(row.totalSeconds) });
      }

      await recordStreakDays(
        tx,
        userId,
        portions.map((p) => p.studyDate),
      );
      return totals;
    });
  } catch (error) {
    const alreadySaved = await prisma.focusSession.findUnique({
      where: { id: sessionId },
      select: { id: true },
    });
    if (alreadySaved) return { saved: false, durationSec };
    throw error;
  }

  await updateCaches(userId, dayTotals);
  return { saved: true, durationSec };
}

/** The database is already correct here, so cache failures are only logged. */
async function updateCaches(userId: string, dayTotals: DayTotal[]) {
  if (!redis) return;
  const client = redis;
  try {
    await Promise.all(
      dayTotals.map(({ studyDate, totalSeconds }) =>
        client.set(redisKeys.daySeconds(userId, studyDate), totalSeconds, {
          ex: DAY_SECONDS_TTL,
        }),
      ),
    );
    await refreshLeaderboardsFor(
      userId,
      dayTotals.map((d) => d.studyDate),
    );
  } catch (error) {
    console.warn('[finalize] cache update failed', error);
  }
}
