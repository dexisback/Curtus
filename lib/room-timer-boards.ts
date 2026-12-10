import { prisma } from '@/lib/db';
import { redis } from '@/lib/redis';
import { ROOM_BOARD_MEMBER_PREVIEW_LIMIT } from '@/lib/dashboard-room';
import { redisKeys } from '@/shared/redis-keys';
import { getStudyDate, studyDayStart, toDbDate } from '@/shared/study-day';
import {
  isTimerStale,
  type LiveTimer,
  type LiveTimerSeen,
} from '@/shared/timer';

function initialsFromName(displayName: string) {
  const parts = displayName.trim().split(/\s+/);
  if (parts.length === 0) return '??';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export type RoomBoardsMode = 'dashboard' | 'rooms';

export type MemberStudyState = {
  todaySeconds: number;
  /** Start of the running session, clamped to today. Null when not studying. */
  studyingSince: string | null;
};

/** Today's completed seconds and running timer for each user. */
export async function getStudyStates(
  userIds: string[],
): Promise<Map<string, MemberStudyState>> {
  if (userIds.length === 0) return new Map();
  const today = getStudyDate(new Date());
  const dayStartMs = studyDayStart(today).getTime();

  const rows = await prisma.dailyStats.findMany({
    where: { userId: { in: userIds }, studyDate: toDbDate(today) },
    select: { userId: true, totalSeconds: true },
  });
  const secondsByUser = new Map(rows.map((r) => [r.userId, r.totalSeconds]));

  const liveByUser = new Map<string, string>();
  if (redis) {
    try {
      const values = await redis.mget<(LiveTimer | LiveTimerSeen | null)[]>(
        ...userIds.map(redisKeys.liveTimer),
        ...userIds.map(redisKeys.liveTimerSeen),
      );
      userIds.forEach((id, i) => {
        const live = values[i] as LiveTimer | null;
        const seen = values[userIds.length + i] as LiveTimerSeen | null;
        if (!live || isTimerStale(live, seen)) return;
        const since = Math.max(Date.parse(live.startedAt), dayStartMs);
        liveByUser.set(id, new Date(since).toISOString());
      });
    } catch (err) {
      // Keep board APIs and RSC pages resilient when Upstash fetch throws (can surface as ErrorEvent).
      console.warn(
        '[room-boards] live session read failed; continuing without live status',
        err,
      );
    }
  }

  return new Map(
    userIds.map((id) => [
      id,
      {
        todaySeconds: secondsByUser.get(id) ?? 0,
        studyingSince: liveByUser.get(id) ?? null,
      },
    ]),
  );
}

const boardRoomSelect = {
  id: true,
  code: true,
  name: true,
  members: {
    take: ROOM_BOARD_MEMBER_PREVIEW_LIMIT,
    select: { user: { select: { id: true, name: true, image: true } } },
    orderBy: { joinedAt: 'asc' as const },
  },
};

/** Shared loader for dashboard + /rooms mini boards. */
export async function getRoomTimerBoards(userId: string, mode: RoomBoardsMode) {
  const rooms =
    mode === 'dashboard'
      ? (
          await prisma.roomMember.findMany({
            where: { userId },
            orderBy: { joinedAt: 'desc' },
            take: 6,
            select: { room: { select: boardRoomSelect } },
          })
        ).map((m) => m.room)
      : await prisma.room.findMany({
          where: {
            OR: [{ isPublic: true }, { members: { some: { userId } } }],
          },
          orderBy: { createdAt: 'desc' },
          take: 6,
          select: boardRoomSelect,
        });

  const states = await getStudyStates(
    Array.from(
      new Set(rooms.flatMap((room) => room.members.map((m) => m.user.id))),
    ),
  );

  return rooms.map((room) => ({
    id: room.id,
    roomName: room.name,
    roomCode: room.code,
    members: room.members.map((member) => {
      const displayName = member.user.name ?? 'Unknown';
      const state = states.get(member.user.id);
      return {
        id: member.user.id,
        name: displayName,
        initials: initialsFromName(displayName),
        image: member.user.image,
        active: Boolean(state?.studyingSince),
        startedAtIso: state?.studyingSince ?? new Date(0).toISOString(),
        todaySeconds: state?.todaySeconds ?? 0,
      };
    }),
  }));
}
