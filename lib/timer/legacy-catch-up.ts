import { prisma } from '@/lib/db';

/**
 * Fills the seconds columns on rows written by the previous app version
 * between the migration and the deploy. Safe to run any number of times.
 */
export async function catchUpLegacyRows(): Promise<number> {
  const results = await prisma.$transaction([
    prisma.$executeRaw`
      UPDATE "daily_stats" AS d
      SET "studyDate" = (d."date" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date
      WHERE d."studyDate" IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM "daily_stats" AS o
          WHERE o."userId" = d."userId"
            AND o."studyDate" = (d."date" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date
        )`,
    prisma.$executeRaw`
      UPDATE "daily_stats" SET "totalSeconds" = "totalMinutes" * 60
      WHERE "totalSeconds" < "totalMinutes" * 60`,
    prisma.$executeRaw`
      UPDATE "focus_sessions" SET "durationSec" = "durationMin" * 60
      WHERE "durationSec" = 0 AND "durationMin" > 0`,
    prisma.$executeRaw`
      UPDATE "users" SET "lifetimeFocusSeconds" = "lifetimeFocusMinutes" * 60
      WHERE "lifetimeFocusSeconds" < "lifetimeFocusMinutes" * 60`,
  ]);
  return results.reduce((total, count) => total + count, 0);
}
