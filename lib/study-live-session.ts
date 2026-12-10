import { randomUUID } from 'node:crypto';

import { prisma } from '@/lib/db';
import { publishRealtime } from '@/lib/realtime-bridge';
import { redis } from '@/lib/redis';
import { finalizeSession, type FinalizeResult } from '@/lib/timer/finalize';
import { buildTimerState, type TimerState } from '@/lib/timer-state';
import { DAY_SECONDS_TTL, redisKeys } from '@/shared/redis-keys';
import { getStudyDate, toDbDate } from '@/shared/study-day';
import {
  isTimerStale,
  lastSeenMs,
  LIVE_TIMER_TTL_SECONDS,
  type LiveTimer,
  type LiveTimerSeen,
} from '@/shared/timer';

const UNAVAILABLE = 'Study timer requires Redis in this deployment.';

export async function readTodaySeconds(
  userId: string,
  studyDate = getStudyDate(new Date()),
): Promise<number> {
  const key = redisKeys.daySeconds(userId, studyDate);
  const cached = await redis?.get<number>(key);
  if (cached !== null && cached !== undefined) return Number(cached);

  const row = await prisma.dailyStats.findUnique({
    where: {
      userId_studyDate: { userId, studyDate: toDbDate(studyDate) },
    },
    select: { totalSeconds: true },
  });
  const seconds = row?.totalSeconds ?? 0;
  await redis?.set(key, seconds, { ex: DAY_SECONDS_TTL });
  return seconds;
}

export async function readLiveTimer(
  userId: string,
): Promise<{ live: LiveTimer; seen: LiveTimerSeen | null } | null> {
  if (!redis) return null;
  const [live, seen] = await Promise.all([
    redis.get<LiveTimer>(redisKeys.liveTimer(userId)),
    redis.get<LiveTimerSeen>(redisKeys.liveTimerSeen(userId)),
  ]);
  return live ? { live, seen } : null;
}

/** Claims the live session atomically, then saves it. Puts it back if saving fails. */
async function closeLiveTimer(
  userId: string,
  endedAtFor: (live: LiveTimer, seen: LiveTimerSeen | null) => Date,
): Promise<FinalizeResult | null> {
  if (!redis) return null;
  const liveKey = redisKeys.liveTimer(userId);
  const live = await redis.getdel<LiveTimer>(liveKey);
  if (!live) return null;

  try {
    const stored = await redis.get<LiveTimerSeen>(
      redisKeys.liveTimerSeen(userId),
    );
    const seen = stored?.sessionId === live.sessionId ? stored : null;
    const result = await finalizeSession({
      userId,
      sessionId: live.sessionId,
      startedAt: new Date(live.startedAt),
      endedAt: endedAtFor(live, seen),
      roomId: seen?.roomId ?? live.roomId,
    });
    await Promise.all([
      redis.del(redisKeys.liveTimerSeen(userId)),
      redis.srem(redisKeys.liveTimerUsers, userId),
    ]);
    publishRealtime({ type: 'timer.changed', userId });
    return result;
  } catch (error) {
    await redis.set(liveKey, live, { nx: true, ex: LIVE_TIMER_TTL_SECONDS });
    throw error;
  }
}

/** Ends a session whose heartbeats stopped, counting time up to the last one. */
export async function endStaleSession(userId: string): Promise<boolean> {
  const current = await readLiveTimer(userId);
  if (!current || !isTimerStale(current.live, current.seen)) return false;
  const closed = await closeLiveTimer(
    userId,
    (live, seen) => new Date(lastSeenMs(live, seen)),
  );
  return closed !== null;
}

async function memberRoomId(
  userId: string,
  roomId: string | null,
): Promise<string | null> {
  if (!roomId) return null;
  const membership = await prisma.roomMember.findUnique({
    where: { userId_roomId: { userId, roomId } },
    select: { roomId: true },
  });
  return membership?.roomId ?? null;
}

/** Starting while already running keeps the running session. */
export async function startLiveStudySession(
  userId: string,
  requestedRoomId: string | null = null,
): Promise<{ ok: true } | { error: string }> {
  if (!redis) return { error: UNAVAILABLE };
  await endStaleSession(userId);

  const live: LiveTimer = {
    sessionId: randomUUID(),
    startedAt: new Date().toISOString(),
    roomId: await memberRoomId(userId, requestedRoomId),
  };
  const created = await redis.set(redisKeys.liveTimer(userId), live, {
    nx: true,
    ex: LIVE_TIMER_TTL_SECONDS,
  });

  if (created) {
    const seen: LiveTimerSeen = {
      sessionId: live.sessionId,
      at: live.startedAt,
      roomId: live.roomId,
    };
    await Promise.all([
      redis.set(redisKeys.liveTimerSeen(userId), seen, {
        ex: LIVE_TIMER_TTL_SECONDS,
      }),
      redis.sadd(redisKeys.liveTimerUsers, userId),
    ]);
    publishRealtime({ type: 'timer.changed', userId });
  }
  return { ok: true };
}

/** `endedAt` lets the client trim idle time; it can never extend a session. */
export async function stopLiveStudySession(
  userId: string,
  options: { endedAt?: Date } = {},
): Promise<FinalizeResult | { error: string }> {
  if (!redis) return { error: UNAVAILABLE };
  const now = Date.now();
  const result = await closeLiveTimer(userId, (live, seen) => {
    const requested = options.endedAt?.getTime() ?? now;
    const latest = isTimerStale(live, seen, now) ? lastSeenMs(live, seen) : now;
    return new Date(Math.min(requested, latest));
  });
  return result ?? { saved: false, durationSec: 0 };
}

export async function heartbeatLiveStudySession(
  userId: string,
  sessionId: string,
  requestedRoomId: string | null,
): Promise<{ active: boolean; endedReason?: 'stale' }> {
  if (!redis) return { active: false };
  if (await endStaleSession(userId)) {
    return { active: false, endedReason: 'stale' };
  }
  const current = await readLiveTimer(userId);
  if (!current || current.live.sessionId !== sessionId) {
    return { active: false };
  }

  const { live, seen } = current;
  const knownRoomId =
    (seen?.sessionId === sessionId ? seen.roomId : null) ?? live.roomId;
  // leaving a room keeps the session attributed to it
  const roomId =
    requestedRoomId && requestedRoomId !== knownRoomId
      ? ((await memberRoomId(userId, requestedRoomId)) ?? knownRoomId)
      : knownRoomId;

  const next: LiveTimerSeen = {
    sessionId,
    at: new Date().toISOString(),
    roomId,
  };
  await redis.set(redisKeys.liveTimerSeen(userId), next, {
    ex: LIVE_TIMER_TTL_SECONDS,
  });
  return { active: true };
}

export async function readTimerState(userId: string): Promise<TimerState> {
  if (!redis) {
    return buildTimerState({
      live: null,
      todaySeconds: 0,
      redisAvailable: false,
    });
  }
  const endedStale = await endStaleSession(userId);
  const [current, todaySeconds] = await Promise.all([
    readLiveTimer(userId),
    readTodaySeconds(userId),
  ]);
  return buildTimerState({
    live: current?.live ?? null,
    todaySeconds,
    endedReason: endedStale ? 'stale' : undefined,
  });
}

// — study-live-session.ts: live study timer in Redis: start, heartbeat, stop, stale cleanup.
