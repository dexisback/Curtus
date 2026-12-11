import { connection } from 'next/server';
import {
  getGlobalDailyLeaderboardTop100Cached,
  getUserRankAndScore,
  rankFromLeaderboardEntries,
} from '@/lib/leaderboard';
import { getServerSession } from '@/lib/session';
import { prisma } from '@/lib/db';
import LeaderboardClient from './leaderboard-client';

export default async function LeaderboardPage() {
  await connection(); // per request only: the build must not query the database
  const [session, initialEntries] = await Promise.all([
    getServerSession(),
    getGlobalDailyLeaderboardTop100Cached(),
  ]);

  let initialMe: { rank: number; totalSeconds: number } | null = null;
  let rooms: { id: string; name: string }[] = [];
  let currentUserName: string | null = session?.user.name ?? null;
  let currentUserImage: string | null = session?.user.image ?? null;
  if (session) {
    const fromList = rankFromLeaderboardEntries(
      initialEntries,
      session.user.id,
    );
    const [meFallback, memberships, latestUser] = await Promise.all([
      fromList || session.user.isAnonymous // guests aren't ranked
        ? Promise.resolve(null)
        : getUserRankAndScore('daily', session.user.id),
      prisma.roomMember.findMany({
        where: { userId: session.user.id },
        orderBy: { joinedAt: 'desc' },
        select: { room: { select: { id: true, name: true } } },
      }),
      prisma.user.findUnique({
        where: { id: session.user.id },
        select: { name: true, image: true },
      }),
    ]);
    initialMe = fromList ?? meFallback;
    rooms = memberships.map((m) => m.room);
    currentUserName = latestUser?.name ?? currentUserName;
    currentUserImage = latestUser?.image ?? currentUserImage;
  }

  return (
    <LeaderboardClient
      initialEntries={initialEntries}
      initialMe={initialMe}
      currentUserId={session?.user.id ?? null}
      currentUserName={currentUserName}
      currentUserImage={currentUserImage}
      rooms={rooms}
    />
  );
}

// — Leaderboard server page: loads top entries + user rank.
