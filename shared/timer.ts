export const HEARTBEAT_INTERVAL_MS = 60_000;
export const STALE_AFTER_MS = 5 * 60_000;
export const MAX_SESSION_MS = 12 * 60 * 60_000;
export const MIN_SESSION_SECONDS = 10;
export const LIVE_TIMER_TTL_SECONDS = 24 * 60 * 60;

export type LiveTimer = {
  sessionId: string;
  startedAt: string;
  roomId: string | null;
};

export type LiveTimerSeen = {
  sessionId: string;
  at: string;
  roomId: string | null;
};

export function lastSeenMs(
  live: LiveTimer,
  seen: LiveTimerSeen | null,
): number {
  return Date.parse(
    seen && seen.sessionId === live.sessionId ? seen.at : live.startedAt,
  );
}

export function isTimerStale(
  live: LiveTimer,
  seen: LiveTimerSeen | null,
  nowMs = Date.now(),
): boolean {
  return (
    nowMs - lastSeenMs(live, seen) > STALE_AFTER_MS ||
    nowMs - Date.parse(live.startedAt) > MAX_SESSION_MS
  );
}
