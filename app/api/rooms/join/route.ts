import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiSession, withApi } from '@/lib/api-session';
import { parseRequestJson } from '@/lib/api';
import { limiters, enforce } from '@/lib/ratelimit';
import { resolveRoomCode } from '@/lib/find-room';
import { publishRealtime } from '@/lib/realtime-bridge';

const joinRoomSchema = z.object({
  code: z.string().trim().min(1).max(12),
});

export const POST = withApi(async (request: Request) => {
  const session = await requireApiSession();
  const [rlHeaders, parsed] = await Promise.all([
    enforce(limiters.roomsJoin, session.user.id),
    parseRequestJson(request, joinRoomSchema),
  ]);
  if (!parsed.success) return parsed.response;

  const code = await resolveRoomCode(parsed.data.code);
  const room = code
    ? await prisma.room.findUnique({
        where: { code },
        select: { id: true, code: true },
      })
    : null;

  if (!room)
    return NextResponse.json({ error: 'Room not found.' }, { status: 404 });

  await prisma.roomMember.upsert({
    where: { userId_roomId: { userId: session.user.id, roomId: room.id } },
    update: {},
    create: { userId: session.user.id, roomId: room.id, role: 'MEMBER' },
  });
  publishRealtime({
    type: 'member.joined',
    roomId: room.id,
    userId: session.user.id,
  });

  return NextResponse.json({ code: room.code }, { headers: rlHeaders });
});

// — POST: join a room by code (membership row).
