import { prisma } from '../db.js';
import { redis } from '../redis.js';
import { logger } from '../logger.js';
import { redisErrorsTotal } from '../metrics.js';
import type {
  RoomMember,
  RoomRole,
  RoomSnapshot,
} from '../../../shared/realtime-protocol.js';
import { getStudyDate, toDbDate } from '../../../shared/study-day.js';
import {
  buildStudyStates,
  liveTimerKeys,
  type StudyState,
} from '../../../shared/study-state.js';
import type { Presence } from './presence.js';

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
    redis.mget<unknown[]>(...liveTimerKeys(userIds)).catch((error) => {
      redisErrorsTotal.inc({ operation: 'mget_live_timers' });
      logger.warn('Live timer read failed', { error: String(error) });
      return [];
    }),
  ]);
  return buildStudyStates({ userIds, today, todayRows, liveValues });
}

const memberSelect = {
  role: true,
  user: { select: { id: true, name: true, image: true } },
} as const;

type MemberRow = {
  role: RoomRole;
  user: { id: string; name: string | null; image: string | null };
};

async function toRoomMembers(
  rows: MemberRow[],
  roomId: string,
  presence: Presence,
): Promise<RoomMember[]> {
  const states = await getStudyStates(rows.map((row) => row.user.id));
  const { online, cameras, mics } = presence.room(roomId);
  return rows.map(({ role, user }) => ({
    id: user.id,
    name: user.name ?? 'Unknown',
    image: user.image,
    role,
    online: online.has(user.id),
    camera: cameras.has(user.id),
    mic: mics.has(user.id),
    todaySeconds: states.get(user.id)?.todaySeconds ?? 0,
    studyingSince: states.get(user.id)?.studyingSince ?? null,
  }));
}

export async function loadSnapshot(
  roomId: string,
  presence: Presence,
  cameraLimit: number,
): Promise<RoomSnapshot> {
  const rows = await prisma.roomMember.findMany({
    where: { roomId },
    orderBy: { joinedAt: 'asc' },
    select: memberSelect,
  });
  return {
    roomId,
    cameraLimit,
    members: await toRoomMembers(rows, roomId, presence),
  };
}

export async function loadMember(
  roomId: string,
  userId: string,
  presence: Presence,
): Promise<RoomMember | null> {
  const row = await prisma.roomMember.findUnique({
    where: { userId_roomId: { userId, roomId } },
    select: memberSelect,
  });
  if (!row) return null;
  const [member] = await toRoomMembers([row], roomId, presence);
  return member;
}

export async function isRoomMember(
  userId: string,
  roomId: string,
): Promise<boolean> {
  const row = await prisma.roomMember.findUnique({
    where: { userId_roomId: { userId, roomId } },
    select: { userId: true },
  });
  return row !== null;
}
