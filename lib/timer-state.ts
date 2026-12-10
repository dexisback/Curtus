import { getStudyDate } from '@/shared/study-day';
import type { LiveTimer } from '@/shared/timer';

export type TimerState = {
  active: boolean;
  sessionId: string | null;
  startedAt: string | null;
  todaySeconds: number;
  dayKey: string;
  redisAvailable: boolean;
  endedReason?: 'stale';
};

export function buildTimerState({
  live,
  todaySeconds,
  redisAvailable = true,
  endedReason,
  now = new Date(),
}: {
  live: LiveTimer | null;
  todaySeconds: number;
  redisAvailable?: boolean;
  endedReason?: 'stale';
  now?: Date;
}): TimerState {
  return {
    active: live !== null,
    sessionId: live?.sessionId ?? null,
    startedAt: live?.startedAt ?? null,
    todaySeconds: Math.max(0, Math.floor(todaySeconds)),
    dayKey: getStudyDate(now),
    redisAvailable,
    ...(endedReason ? { endedReason } : {}),
  };
}
