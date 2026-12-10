import { NextResponse } from 'next/server';
import { verifyQStash } from '@/lib/jobs/auth';
import { redis } from '@/lib/redis';
import {
  getScoresFromDb,
  writeLeaderboard,
  type Period,
} from '@/lib/leaderboard';
import { catchUpLegacyRows } from '@/lib/timer/legacy-catch-up';
import { logger } from '@/lib/logger';
import { withObservedSpan } from '@/lib/observability';
import { addDays, getStudyDate, periodKey } from '@/shared/study-day';

export async function POST(req: Request) {
  const requestId = crypto.randomUUID();
  const log = logger.child({
    request_id: requestId,
    event_name: 'job.rebuild_leaderboards',
  });
  return withObservedSpan(
    'job.rebuild_leaderboards',
    {
      'http.method': 'POST',
      'http.route': '/api/jobs/rebuild-leaderboards',
      request_id: requestId,
    },
    async () => {
      try {
        await verifyQStash(req);
      } catch {
        log.warn('Rejected rebuild leaderboards job', {
          error_code: 'UNAUTHORIZED',
        });
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }

      const caughtUp = await catchUpLegacyRows();

      if (!redis) {
        log.warn('Skipped rebuild leaderboards', {
          error_code: 'REDIS_UNAVAILABLE',
        });
        return NextResponse.json({ ok: true, skipped: 'redis_unavailable' });
      }

      const today = getStudyDate(new Date());
      const targets: [Period, string][] = [
        ['daily', today],
        ['daily', addDays(today, -1)],
        ['weekly', today],
        ['monthly', today],
      ];
      const rebuilt: Record<string, number> = {};

      for (const [period, studyDate] of targets) {
        const label = `${period}:${periodKey(period, studyDate)}`;
        try {
          const scores = await getScoresFromDb(period, studyDate);
          await writeLeaderboard(period, studyDate, scores);
          rebuilt[label] = scores.length;
        } catch (err) {
          log.error('Failed to rebuild leaderboard', {
            period: label,
            error_code: 'LEADERBOARD_REBUILD_FAILED',
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }

      log.info('Rebuilt leaderboards', { caught_up_rows: caughtUp });
      return NextResponse.json({ ok: true, rebuilt, caughtUp });
    },
  );
}

// — QStash job (hourly): rebuild Redis leaderboard ZSETs from DB.
