import { requireSession } from '@/lib/session';
import { prisma } from '@/lib/db';
import { currentStreakOn } from '@/lib/streak';
import {
  addDays,
  fromDbDate,
  getStudyDate,
  periodRange,
  toDbDate,
  type Period,
} from '@/shared/study-day';
import SessionsLoadMore from '@/components/sessions-load-more';
import { CalendarDays } from 'lucide-react';
import FriendsPanel, {
  type FriendItem,
} from '@/components/profile/friends-panel';
import ProfileHeaderEditor from '@/components/profile/profile-header-editor';
import { formatClock, formatDurationCompact } from '@/lib/study-time-format';

export default async function ProfilePage() {
  const session = await requireSession();
  const userId = session.user.id;
  const now = new Date();

  const today = getStudyDate(now);
  const sevenDaysAgo = addDays(today, -6);
  const thirtyFiveDaysAgo = addDays(today, -34);
  const periodTotal = (period: Period) => {
    const { from, to } = periodRange(period, today);
    return prisma.dailyStats.aggregate({
      where: { userId, studyDate: { gte: toDbDate(from), lt: toDbDate(to) } },
      _sum: { totalSeconds: true },
    });
  };

  let user: {
    name: string | null;
    image: string | null;
    email: string | null;
    lifetimeFocusSeconds: number;
    createdAt: Date;
  } | null = null;
  let streakRow: {
    currentStreak: number;
    longestStreak: number;
    lastActiveDate: Date | null;
    lastActiveStudyDate: Date | null;
  } | null = null;
  const emptySum = { _sum: { totalSeconds: 0 as number | null } };
  let todayAgg = emptySum;
  let weekAgg = emptySum;
  let monthAgg = emptySum;
  let dayRows: { studyDate: Date | null; totalSeconds: number }[] = [];
  let recentSessions: {
    id: string;
    durationMin: number;
    durationSec: number;
    completedAt: Date;
    room: { code: string; name: string } | null;
  }[] = [];
  let relatedRoomMemberships: {
    room: { members: { user: { id: string; name: string | null } }[] };
  }[] = [];
  let pingRows: {
    createdAt: Date;
    fromUserId: string;
    toUserId: string;
    fromUser: {
      id: string;
      name: string | null;
      image: string | null;
      email: string | null;
    };
    toUser: {
      id: string;
      name: string | null;
      image: string | null;
      email: string | null;
    };
  }[] = [];

  try {
    [
      user,
      streakRow,
      todayAgg,
      weekAgg,
      monthAgg,
      dayRows,
      recentSessions,
      relatedRoomMemberships,
      pingRows,
    ] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          name: true,
          image: true,
          email: true,
          lifetimeFocusSeconds: true,
          createdAt: true,
        },
      }),
      prisma.streak.findUnique({ where: { userId } }),
      periodTotal('daily'),
      periodTotal('weekly'),
      periodTotal('monthly'),
      prisma.dailyStats.findMany({
        where: {
          userId,
          studyDate: {
            gte: toDbDate(thirtyFiveDaysAgo),
            lte: toDbDate(today),
          },
        },
        select: { studyDate: true, totalSeconds: true },
      }),
      prisma.focusSession.findMany({
        where: { userId },
        orderBy: { completedAt: 'desc' },
        take: 20,
        select: {
          id: true,
          durationMin: true,
          durationSec: true,
          completedAt: true,
          room: { select: { code: true, name: true } },
        },
      }),
      prisma.roomMember.findMany({
        where: { userId },
        select: {
          room: {
            select: {
              members: {
                select: { user: { select: { id: true, name: true } } },
              },
            },
          },
        },
        take: 8,
      }),
      prisma.ping.findMany({
        where: {
          OR: [{ fromUserId: userId }, { toUserId: userId }],
        },
        orderBy: { createdAt: 'desc' },
        take: 200,
        select: {
          createdAt: true,
          fromUserId: true,
          toUserId: true,
          fromUser: {
            select: { id: true, name: true, image: true, email: true },
          },
          toUser: {
            select: { id: true, name: true, image: true, email: true },
          },
        },
      }),
    ]);
  } catch (err) {
    console.warn(
      '[profile] failed to load profile aggregates; rendering fallbacks',
      err,
    );
  }

  const secondsByDate = new Map(
    dayRows.map((row) => [fromDbDate(row.studyDate!), row.totalSeconds]),
  );

  // Build a 7-slot strip with zero-fill for missing days
  const last7Days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(sevenDaysAgo, i);
    return { date, totalSeconds: secondsByDate.get(date) ?? 0 };
  });
  const maxSeconds = Math.max(...last7Days.map((d) => d.totalSeconds), 1);

  const STATS = [
    {
      label: 'Today',
      value: formatDurationCompact(todayAgg._sum.totalSeconds ?? 0),
    },
    {
      label: 'This Week',
      value: formatDurationCompact(weekAgg._sum.totalSeconds ?? 0),
    },
    {
      label: 'This Month',
      value: formatDurationCompact(monthAgg._sum.totalSeconds ?? 0),
    },
    {
      label: 'Lifetime',
      value: formatDurationCompact(user?.lifetimeFocusSeconds ?? 0),
    },
    { label: 'Current Streak', value: `${currentStreakOn(streakRow, today)}d` },
    { label: 'Longest Streak', value: `${streakRow?.longestStreak ?? 0}d` },
  ];

  const collaboratorCandidates = relatedRoomMemberships.flatMap((membership) =>
    membership.room.members
      .map((member) => member.user)
      .filter((member) => member.id !== userId && member.name),
  );
  const collaboratorsMap = new Map<string, string>();
  for (const collaborator of collaboratorCandidates) {
    if (!collaboratorsMap.has(collaborator.id)) {
      collaboratorsMap.set(collaborator.id, collaborator.name as string);
    }
  }
  const collaborators = Array.from(collaboratorsMap.values()).slice(0, 4);
  const friendsMap = new Map<string, FriendItem>();
  for (const row of pingRows) {
    const other = row.fromUserId === userId ? row.toUser : row.fromUser;
    if (!other || friendsMap.has(other.id)) continue;
    friendsMap.set(other.id, {
      id: other.id,
      name: other.name ?? 'Unknown',
      email: other.email ?? '',
      image: other.image ?? null,
      connectedAt: row.createdAt.toISOString(),
    });
  }
  const initialFriends = Array.from(friendsMap.values()).slice(0, 8);

  const heatmap = Array.from({ length: 35 }, (_, i) => {
    const date = addDays(thirtyFiveDaysAgo, i);
    return { date, seconds: secondsByDate.get(date) ?? 0 };
  });
  const heatmapMax = Math.max(1, ...heatmap.map((d) => d.seconds));

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-y-auto px-4 pb-8 pt-2 sm:px-6">
      <div className="mx-auto w-full max-w-5xl space-y-5 pt-2">
        {/* ── Header tile ── */}
        <ProfileHeaderEditor
          initialName={user?.name ?? 'Unknown'}
          initialEmail={session.user.isAnonymous ? '' : (user?.email ?? '')}
          initialImage={user?.image ?? null}
          joinedLabel={new Date(user?.createdAt ?? now).toLocaleDateString()}
        />

        {/* ── User stats (single surface) ── */}
        <div
          className="bg-[color:var(--panel-texture-bg)] bg-[image:var(--panel-texture-image)] bg-[length:340px_340px] rounded-2xl border border-border/50 p-5
            shadow-[0_1px_2px_rgba(17,24,39,0.04),0_6px_18px_rgba(17,24,39,0.07),inset_0_1px_0_rgb(255_255_255/calc(0.5*var(--edge-k,1)))]"
        >
          <p className="mb-4 text-[12px] font-semibold tracking-tight text-foreground">
            User stats
          </p>
          <div className="grid grid-cols-1 divide-y divide-border/40 rounded-xl border border-border/50 bg-background/75 sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-3">
            {STATS.map(({ label, value }) => (
              <div key={label} className="px-4 py-3">
                <p className="text-[10.5px] text-muted-foreground">{label}</p>
                <p className="mt-0.5 text-[22px] font-semibold tabular-nums tracking-tight text-foreground">
                  {value}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.2fr_1fr]">
          {/* ── Calendar-style heatmap ── */}
          <div
            className="bg-[color:var(--panel-texture-bg)] bg-[image:var(--panel-texture-image)] bg-[length:340px_340px] rounded-2xl border border-border/50 p-5
              shadow-[0_1px_2px_rgba(17,24,39,0.04),0_6px_18px_rgba(17,24,39,0.07),inset_0_1px_0_rgb(255_255_255/calc(0.5*var(--edge-k,1)))]"
          >
            <p className="mb-3 flex items-center gap-2 text-[12px] font-semibold text-foreground">
              <CalendarDays size={13} />
              Study calendar
            </p>
            <div className="grid grid-cols-7 gap-1.5">
              {heatmap.map(({ date, seconds }) => (
                <div
                  key={date}
                  title={`${date}: ${formatDurationCompact(seconds)} (${formatClock(seconds)})`}
                  className="aspect-square rounded-[4px] border border-border/40 bg-cta"
                  style={{
                    opacity: Math.max(
                      0.08,
                      Math.min(0.95, seconds / heatmapMax),
                    ),
                  }}
                />
              ))}
            </div>
            <div className="mt-2 grid grid-cols-7 text-center text-[9px] text-muted-foreground">
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(
                (label) => (
                  <span key={label}>{label}</span>
                ),
              )}
            </div>
            <div
              className="mt-3 flex items-end gap-2"
              style={{ height: '82px' }}
            >
              {last7Days.map(({ date, totalSeconds }) => {
                const barH = Math.max(
                  4,
                  Math.round((totalSeconds / maxSeconds) * 64),
                );
                const dayLabel = new Date(date + 'T12:00:00Z')
                  .toLocaleDateString(undefined, { weekday: 'short' })
                  .slice(0, 2);
                return (
                  <div
                    key={date}
                    className="flex flex-1 flex-col items-center gap-1"
                  >
                    <div className="relative flex w-full flex-1 items-end">
                      <div
                        className="w-full rounded-sm bg-cta/70"
                        style={{ height: `${barH}px` }}
                        title={`${date}: ${formatDurationCompact(totalSeconds)} (${formatClock(totalSeconds)})`}
                      />
                    </div>
                    <span className="tabular-nums text-[10px] text-muted-foreground">
                      {dayLabel}
                    </span>
                    <span className="tabular-nums text-[9px] text-muted-foreground/85">
                      {formatClock(totalSeconds)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <FriendsPanel
            initialFriends={initialFriends}
            fallbackNames={collaborators}
          />
        </div>

        {/* ── Recent sessions ── */}
        <div
          className="bg-[color:var(--panel-texture-bg)] bg-[image:var(--panel-texture-image)] bg-[length:340px_340px] rounded-2xl border border-border/50 p-5
            shadow-[0_1px_2px_rgba(17,24,39,0.04),0_6px_18px_rgba(17,24,39,0.07),inset_0_1px_0_rgb(255_255_255/calc(0.5*var(--edge-k,1)))]"
        >
          <p className="mb-4 text-[12px] font-semibold text-foreground">
            Recent sessions
          </p>
          <SessionsLoadMore
            initialItems={recentSessions.map((s) => ({
              id: s.id,
              durationSec: s.durationSec || s.durationMin * 60,
              completedAt: s.completedAt.toISOString(),
              roomCode: s.room?.code ?? null,
              roomName: s.room?.name ?? null,
            }))}
            initialNextCursor={
              recentSessions.length >= 20
                ? (recentSessions[recentSessions.length - 1]?.id ?? null)
                : null
            }
          />
        </div>
      </div>
    </div>
  );
}

// — Profile page: header editor, friends, stats.
