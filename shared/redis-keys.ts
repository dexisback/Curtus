export const redisKeys = {
  liveTimer: (userId: string) => `user:${userId}:live`,
  liveTimerSeen: (userId: string) => `user:${userId}:live:seen`,
  liveTimerUsers: 'timers:live',
  daySeconds: (userId: string, studyDate: string) =>
    `user:${userId}:sec:${studyDate}`,
  leaderboard: (period: 'daily' | 'weekly' | 'monthly', periodKey: string) =>
    `lb:${period[0]}:${periodKey}`,
};

export const DAY_SECONDS_TTL = 3 * 24 * 60 * 60;

export const LEADERBOARD_TTL = {
  daily: 3 * 24 * 60 * 60,
  weekly: 10 * 24 * 60 * 60,
  monthly: 40 * 24 * 60 * 60,
};
