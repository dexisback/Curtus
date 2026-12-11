import { randomUUID } from 'node:crypto';

import { prisma } from '@/lib/db';
import { redis } from '@/lib/redis';
import { refreshLeaderboardsFor } from '@/lib/leaderboard';
import { recordStreakDays } from '@/lib/streak';
import { stopLiveStudySession } from '@/lib/study-live-session';
import { redisKeys } from '@/shared/redis-keys';
import { fromDbDate } from '@/shared/study-day';

/**
 * Moves everything a guest did into the account they signed in to, then
 * deletes the guest. Study time adds onto the account's own days; the
 * account keeps its own settings if it already has them.
 */
export async function moveGuestData(guestId: string, userId: string) {
  if (guestId === userId) return;
  await stopLiveStudySession(guestId); // saves a running session first

  const studyDates = await prisma.$transaction(async (tx) => {
    const guest = await tx.user.findUniqueOrThrow({
      where: { id: guestId },
      select: {
        isAnonymous: true,
        lifetimeFocusSeconds: true,
        lifetimeFocusMinutes: true,
      },
    });
    if (!guest.isAnonymous) throw new Error('Only guests can be merged');

    await tx.task.updateMany({ where: { userId: guestId }, data: { userId } });
    await tx.focusSession.updateMany({
      where: { userId: guestId },
      data: { userId },
    });
    await tx.libraryItem.updateMany({
      where: { userId: guestId },
      data: { userId },
    });

    const rows = await tx.dailyStats.findMany({
      where: { userId: guestId, studyDate: { not: null } },
      select: { studyDate: true, totalSeconds: true, totalMinutes: true },
    });
    const days = rows.map((row) => ({
      studyDate: fromDbDate(row.studyDate!),
      seconds: Math.max(row.totalSeconds, row.totalMinutes * 60),
    }));
    for (const { studyDate, seconds } of days) {
      await tx.$executeRaw`
        INSERT INTO "daily_stats" AS d ("id", "userId", "date", "studyDate", "totalSeconds", "totalMinutes")
        VALUES (${randomUUID()}, ${userId}, ${`${studyDate} 05:00:00`}::timestamp, ${studyDate}::date, ${seconds}, ${Math.floor(seconds / 60)})
        ON CONFLICT ("userId", "date") DO UPDATE SET
          "studyDate" = EXCLUDED."studyDate",
          "totalSeconds" = GREATEST(d."totalSeconds", d."totalMinutes" * 60) + EXCLUDED."totalSeconds",
          "totalMinutes" = (GREATEST(d."totalSeconds", d."totalMinutes" * 60) + EXCLUDED."totalSeconds") / 60`;
    }

    const lifetime = Math.max(
      guest.lifetimeFocusSeconds,
      guest.lifetimeFocusMinutes * 60,
    );
    if (lifetime > 0) {
      await tx.$executeRaw`
        UPDATE "users" SET
          "lifetimeFocusSeconds" = GREATEST("lifetimeFocusSeconds", "lifetimeFocusMinutes" * 60) + ${lifetime},
          "lifetimeFocusMinutes" = (GREATEST("lifetimeFocusSeconds", "lifetimeFocusMinutes" * 60) + ${lifetime}) / 60
        WHERE "id" = ${userId}`;
    }

    const dates = days.map((day) => day.studyDate).sort();
    await recordStreakDays(tx, userId, dates);

    const hasSettings = await tx.userSettings.findUnique({
      where: { userId },
      select: { userId: true },
    });
    if (!hasSettings) {
      await tx.userSettings.updateMany({
        where: { userId: guestId },
        data: { userId },
      });
    }

    await tx.user.delete({ where: { id: guestId } });
    return dates;
  });

  if (redis && studyDates.length > 0) {
    await redis.del(...studyDates.map((d) => redisKeys.daySeconds(userId, d)));
    await refreshLeaderboardsFor(userId, studyDates);
  }
}
