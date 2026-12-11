import { unstable_cache } from 'next/cache';
import { prisma } from '@/lib/db';
import { redis } from '@/lib/redis';
import { LEADERBOARD_TTL, redisKeys } from '@/shared/redis-keys';
import {
  type Period,
  getStudyDate,
  periodKey,
  periodRange,
  toDbDate,
} from '@/shared/study-day';

export type { Period };

/** Ordered leaderboard row without user profile (safe to `unstable_cache` — avatars hydrate per request). */
export type LeaderboardScoreRow = {
  userId: string;
  totalSeconds: number;
};

export type LeaderboardEntry = {
  rank: number;
  userId: string;
  name: string | null;
  image: string | null;
  totalSeconds: number;
};

type LeaderboardFilter = {
  userIds?: string[];
};

const PERIODS: Period[] = ['daily', 'weekly', 'monthly'];

// only touch a board that is already cached, so a partial one is never created
const UPDATE_IF_CACHED = `
if redis.call('exists', KEYS[1]) == 1 then
  return redis.call('zadd', KEYS[1], ARGV[1], ARGV[2])
end
return 0`;

export function normalizeLeaderboardScores(
  scores: LeaderboardScoreRow[],
  limit?: number,
): LeaderboardScoreRow[] {
  const normalized = [...scores].sort(
    (a, b) =>
      b.totalSeconds - a.totalSeconds || a.userId.localeCompare(b.userId),
  );
  return typeof limit === 'number' ? normalized.slice(0, limit) : normalized;
}

/** When `entries` is the ordered top-N list, avoids a separate DB rank query for users on the list. */
export function rankFromLeaderboardEntries(
  entries: LeaderboardEntry[],
  userId: string,
): { rank: number; totalSeconds: number } | null {
  const idx = entries.findIndex((e) => e.userId === userId);
  if (idx === -1) return null;
  return { rank: idx + 1, totalSeconds: entries[idx]!.totalSeconds };
}

function leaderboardKey(period: Period, studyDate: string) {
  return redisKeys.leaderboard(period, periodKey(period, studyDate));
}

export async function getScoresFromDb(
  period: Period,
  studyDate: string,
  userIds?: string[],
): Promise<LeaderboardScoreRow[]> {
  if (userIds && userIds.length === 0) return [];
  const { from, to } = periodRange(period, studyDate);

  const rows = await prisma.dailyStats.groupBy({
    by: ['userId'],
    where: {
      studyDate: { gte: toDbDate(from), lt: toDbDate(to) },
      user: { isAnonymous: false },
      ...(userIds ? { userId: { in: userIds } } : {}),
    },
    _sum: { totalSeconds: true },
  });

  return normalizeLeaderboardScores(
    rows
      .map((r) => ({
        userId: r.userId,
        totalSeconds: r._sum.totalSeconds ?? 0,
      }))
      .filter((r) => r.totalSeconds > 0),
  );
}

/** Swaps in a whole board at once so readers never see a partial one. */
export async function writeLeaderboard(
  period: Period,
  studyDate: string,
  scores: LeaderboardScoreRow[],
): Promise<void> {
  if (!redis) return;
  const key = leaderboardKey(period, studyDate);
  const [first, ...rest] = scores.map((s) => ({
    score: s.totalSeconds,
    member: s.userId,
  }));
  if (!first) {
    await redis.del(key);
    return;
  }
  const tmpKey = `${key}:tmp:${crypto.randomUUID()}`;
  const pipeline = redis.pipeline();
  pipeline.zadd(tmpKey, first, ...rest);
  pipeline.expire(tmpKey, LEADERBOARD_TTL[period]);
  pipeline.rename(tmpKey, key);
  await pipeline.exec();
}

export async function refreshLeaderboardsFor(
  userId: string,
  studyDates: string[],
): Promise<void> {
  const client = redis;
  if (!client) return;
  const targets = new Map<string, { period: Period; studyDate: string }>();
  for (const studyDate of studyDates) {
    for (const period of PERIODS) {
      targets.set(leaderboardKey(period, studyDate), { period, studyDate });
    }
  }

  await Promise.all(
    [...targets].map(async ([key, { period, studyDate }]) => {
      const [score] = await getScoresFromDb(period, studyDate, [userId]);
      if (!score) return;
      await client.eval(UPDATE_IF_CACHED, [key], [score.totalSeconds, userId]);
    }),
  );
}

async function getTopScores(
  period: Period,
  limit: number,
  filter?: LeaderboardFilter,
): Promise<LeaderboardScoreRow[]> {
  const studyDate = getStudyDate(new Date());
  if (filter?.userIds) {
    const scores = await getScoresFromDb(period, studyDate, filter.userIds);
    return scores.slice(0, limit);
  }

  if (redis) {
    const raw = (await redis.zrange(
      leaderboardKey(period, studyDate),
      0,
      limit - 1,
      { rev: true, withScores: true },
    )) as unknown[];

    if (raw.length > 0) {
      const pairs: LeaderboardScoreRow[] = [];
      for (let i = 0; i < raw.length; i += 2) {
        pairs.push({
          userId: String(raw[i]),
          totalSeconds: Number(raw[i + 1]),
        });
      }
      return normalizeLeaderboardScores(pairs, limit);
    }
  }

  const scores = await getScoresFromDb(period, studyDate);
  await writeLeaderboard(period, studyDate, scores);
  return scores.slice(0, limit);
}

async function attachRanksAndUsers(
  ordered: LeaderboardScoreRow[],
): Promise<LeaderboardEntry[]> {
  if (!ordered.length) return [];
  const users = await prisma.user.findMany({
    where: { id: { in: ordered.map((r) => r.userId) } },
    select: { id: true, name: true, image: true },
  });
  const userMap = new Map(users.map((u) => [u.id, u]));

  return ordered.map((r, i) => ({
    rank: i + 1,
    userId: r.userId,
    name: userMap.get(r.userId)?.name ?? null,
    image: userMap.get(r.userId)?.image ?? null,
    totalSeconds: r.totalSeconds,
  }));
}

export async function getTopN(
  period: Period,
  limit = 50,
  filter?: LeaderboardFilter,
): Promise<LeaderboardEntry[]> {
  return attachRanksAndUsers(await getTopScores(period, limit, filter));
}

export async function getUserRankAndScore(
  period: Period,
  userId: string,
  filter?: LeaderboardFilter,
): Promise<{ rank: number; totalSeconds: number } | null> {
  const userIds = filter?.userIds;
  if (userIds && !userIds.includes(userId)) return null;
  const scores = await getScoresFromDb(
    period,
    getStudyDate(new Date()),
    userIds,
  );
  const idx = scores.findIndex((entry) => entry.userId === userId);
  if (idx >= 0) {
    return { rank: idx + 1, totalSeconds: scores[idx]!.totalSeconds };
  }
  return { rank: scores.length + 1, totalSeconds: 0 };
}

/**
 * SSR leaderboard: caches ordered scores for the study day; name/image always loaded fresh from `users`
 * so avatar updates show immediately (see `attachRanksAndUsers`).
 */
export async function getGlobalDailyLeaderboardTop100Cached(): Promise<
  LeaderboardEntry[]
> {
  const scores = await unstable_cache(
    () => getTopScores('daily', 100),
    ['lb-global-daily-top100-seconds', getStudyDate(new Date())],
    { revalidate: 30 },
  )();
  return attachRanksAndUsers(scores);
}

// — leaderboard.ts: Period leaderboards (seconds) via Redis ZSET with DB fallback/seed.
