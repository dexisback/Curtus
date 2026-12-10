import { NextResponse } from 'next/server';
import { verifyQStash } from '@/lib/jobs/auth';
import { redis } from '@/lib/redis';
import { endStaleSession, readLiveTimer } from '@/lib/study-live-session';
import { finalizeSession } from '@/lib/timer/finalize';
import { logger } from '@/lib/logger';
import { withObservedSpan } from '@/lib/observability';
import { redisKeys } from '@/shared/redis-keys';

const LEGACY_MAX_SESSION_MS = 4 * 60 * 60 * 1000;

/** Sessions left in the old key format by the previous app version. */
async function finalizeLegacySessions(client: NonNullable<typeof redis>) {
  let cursor = '0';
  let count = 0;
  do {
    const [next, keys] = await client.scan(cursor, {
      match: 'user:*:liveSession',
      count: 100,
    });
    cursor = String(next);

    for (const key of keys) {
      const userId = key.split(':')[1];
      const legacy = await client.getdel<{
        startedAt: string;
        roomId: string | null;
      }>(key);
      if (!userId || !legacy) continue;
      const startedAt = new Date(legacy.startedAt);
      await finalizeSession({
        userId,
        sessionId: crypto.randomUUID(),
        startedAt,
        endedAt: new Date(
          Math.min(Date.now(), startedAt.getTime() + LEGACY_MAX_SESSION_MS),
        ),
        roomId: legacy.roomId,
      });
      count++;
    }
  } while (cursor !== '0');
  return count;
}

export async function POST(req: Request) {
  const requestId = crypto.randomUUID();
  const log = logger.child({
    request_id: requestId,
    event_name: 'job.reconcile_sessions',
  });
  return withObservedSpan(
    'job.reconcile_sessions',
    {
      'http.method': 'POST',
      'http.route': '/api/jobs/reconcile-sessions',
      request_id: requestId,
    },
    async () => {
      try {
        await verifyQStash(req);
      } catch {
        log.warn('Rejected reconcile sessions job', {
          error_code: 'UNAUTHORIZED',
        });
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }

      if (!redis) {
        log.warn('Skipped reconcile sessions', {
          error_code: 'REDIS_UNAVAILABLE',
        });
        return NextResponse.json({ ok: true, skipped: 'redis_unavailable' });
      }

      let reconciled = 0;
      for (const userId of await redis.smembers(redisKeys.liveTimerUsers)) {
        try {
          if (await endStaleSession(userId)) reconciled++;
          else if (!(await readLiveTimer(userId))) {
            await redis.srem(redisKeys.liveTimerUsers, userId);
          }
        } catch (err) {
          log.error('Failed to reconcile session', {
            error_code: 'RECONCILE_FAILED',
            user_id_hash: userId,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
      const legacy = await finalizeLegacySessions(redis);

      return NextResponse.json({ ok: true, reconciled, legacy });
    },
  );
}

// — QStash job (every 2 min): end live sessions whose heartbeats stopped.
