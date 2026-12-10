import { redisKeys } from './redis-keys';
import { studyDayStart } from './study-day';
import { isTimerStale, type LiveTimer, type LiveTimerSeen } from './timer';

export type StudyState = {
  /** Completed study time today. */
  todaySeconds: number;
  /** Start of the running session, clamped to today. Null when not studying. */
  studyingSince: string | null;
};

/** Redis keys to read, in the order `buildStudyStates` expects them. */
export function liveTimerKeys(userIds: string[]): string[] {
  return [
    ...userIds.map(redisKeys.liveTimer),
    ...userIds.map(redisKeys.liveTimerSeen),
  ];
}

export function buildStudyStates({
  userIds,
  today,
  todayRows,
  liveValues,
  now = Date.now(),
}: {
  userIds: string[];
  today: string;
  todayRows: { userId: string; totalSeconds: number }[];
  /** Values for `liveTimerKeys(userIds)`; empty if Redis is unavailable. */
  liveValues: unknown[];
  now?: number;
}): Map<string, StudyState> {
  const dayStartMs = studyDayStart(today).getTime();
  const secondsByUser = new Map(
    todayRows.map((row) => [row.userId, row.totalSeconds]),
  );

  return new Map(
    userIds.map((id, i) => {
      const live = (liveValues[i] ?? null) as LiveTimer | null;
      const seen = (liveValues[userIds.length + i] ??
        null) as LiveTimerSeen | null;
      const running = live !== null && !isTimerStale(live, seen, now);
      return [
        id,
        {
          todaySeconds: secondsByUser.get(id) ?? 0,
          studyingSince: running
            ? new Date(
                Math.max(Date.parse(live.startedAt), dayStartMs),
              ).toISOString()
            : null,
        },
      ];
    }),
  );
}
