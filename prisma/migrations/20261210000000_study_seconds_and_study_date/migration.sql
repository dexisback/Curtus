-- Additive: the previous app version keeps working after this runs.
ALTER TABLE "users" ADD COLUMN "lifetimeFocusSeconds" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "focus_sessions"
ADD COLUMN "durationSec" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "startedAt" TIMESTAMP(3);

ALTER TABLE "daily_stats"
ADD COLUMN "studyDate" DATE,
ADD COLUMN "totalSeconds" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "streaks" ADD COLUMN "lastActiveStudyDate" DATE;

-- Backfill from the minute columns.
UPDATE "users" SET "lifetimeFocusSeconds" = "lifetimeFocusMinutes" * 60;

UPDATE "focus_sessions"
SET "durationSec" = "durationMin" * 60,
    "startedAt" = "completedAt" - ("durationMin" * INTERVAL '1 minute');

UPDATE "streaks"
SET "lastActiveStudyDate" = ("lastActiveDate" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date
WHERE "lastActiveDate" IS NOT NULL;

UPDATE "daily_stats"
SET "studyDate" = ("date" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date;

-- Merge rows that land on the same study day.
UPDATE "daily_stats" AS d
SET "totalMinutes" = r."minutes"
FROM (
  SELECT "id",
         SUM("totalMinutes") OVER (PARTITION BY "userId", "studyDate") AS "minutes",
         ROW_NUMBER() OVER (PARTITION BY "userId", "studyDate" ORDER BY "date", "id") AS "position"
  FROM "daily_stats"
) AS r
WHERE d."id" = r."id" AND r."position" = 1;

DELETE FROM "daily_stats" AS d
USING (
  SELECT "id",
         ROW_NUMBER() OVER (PARTITION BY "userId", "studyDate" ORDER BY "date", "id") AS "position"
  FROM "daily_stats"
) AS r
WHERE d."id" = r."id" AND r."position" > 1;

UPDATE "daily_stats"
SET "date" = "studyDate" + TIME '05:00',
    "totalSeconds" = "totalMinutes" * 60;

CREATE UNIQUE INDEX "daily_stats_userId_studyDate_key" ON "daily_stats"("userId", "studyDate");
CREATE INDEX "daily_stats_studyDate_userId_idx" ON "daily_stats"("studyDate", "userId");
