import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', () => ({ prisma: {} }));
vi.mock('@/lib/redis', () => ({ redis: null }));

const { normalizeLeaderboardScores } = await import('../../lib/leaderboard');

describe('normalizeLeaderboardScores', () => {
  it('sorts by total seconds descending', () => {
    expect(
      normalizeLeaderboardScores([
        { userId: 'charlie', totalSeconds: 10 },
        { userId: 'alpha', totalSeconds: 45 },
        { userId: 'bravo', totalSeconds: 20 },
      ]),
    ).toEqual([
      { userId: 'alpha', totalSeconds: 45 },
      { userId: 'bravo', totalSeconds: 20 },
      { userId: 'charlie', totalSeconds: 10 },
    ]);
  });

  it('breaks ties by user id ascending', () => {
    expect(
      normalizeLeaderboardScores([
        { userId: 'zeta', totalSeconds: 60 },
        { userId: 'alpha', totalSeconds: 60 },
        { userId: 'mike', totalSeconds: 60 },
      ]).map((r) => r.userId),
    ).toEqual(['alpha', 'mike', 'zeta']);
  });
});
