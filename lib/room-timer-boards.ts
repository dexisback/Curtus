import { prisma } from '@/lib/db';
import { redis } from '@/lib/redis';
import { ROOM_BOARD_MEMBER_PREVIEW_LIMIT } from '@/lib/dashboard-room';
import { initialsFromName } from '@/lib/initials';
import { getStudyDate, toDbDate } from '@/shared/study-day';
import {
  buildStudyStates,
  liveTimerKeys,
  type StudyState,
} from '@/shared/study-state';

export type RoomBoardsMode = 'dashboard' | 'rooms';

/** Today's completed seconds and running timer for each user. */
export async function getStudyStates(
  userIds: string[],
): Promise<Map<string, StudyState>> {
  if (userIds.length === 0) return new Map();
  const today = getStudyDate(new Date());

  const [todayRows, liveValues] = await Promise.all([
    prisma.dailyStats.findMany({
      where: { userId: { in: userIds }, studyDate: toDbDate(today) },
      select: { userId: true, totalSeconds: true },
    }),
    redis
      ? redis.mget<unknown[]>(...liveTimerKeys(userIds)).catch((err) => {
          // Keep board APIs and RSC pages resilient when Upstash fetch throws (can surface as ErrorEvent).
          console.warn('[room-boards] live session read failed', err);
          return [];
        })
      : [],
  ]);

  return buildStudyStates({ userIds, today, todayRows, liveValues });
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
