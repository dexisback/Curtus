import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireApiSession, withApi } from '@/lib/api-session';
import { limiters, enforce } from '@/lib/ratelimit';
import { publishRealtime } from '@/lib/realtime-bridge';
import { closeVideoRoom, removeFromVideoRoom } from '@/lib/livekit';

type Params = { params: Promise<{ code: string }> };

export const GET = withApi(async (request: Request, { params }: Params) => {
  const session = await requireApiSession();
  const ip = request.headers.get('x-forwarded-for') ?? session.user.id;
  await enforce(limiters.roomsRead, ip);
  const { code } = await params;

  const room = await prisma.room.findUnique({
    where: { code },
    select: {
      id: true,
      code: true,
      name: true,
      isPublic: true,
      createdAt: true,
      host: { select: { id: true, name: true, image: true } },
      _count: { select: { members: true } },
      members: { where: { userId: session.user.id }, select: { role: true } },
    },
  });

  if (!room)
    return NextResponse.json({ error: 'Room not found.' }, { status: 404 });

  const membership = room.members[0] ?? null;
  if (!room.isPublic && !membership)
    return NextResponse.json({ error: 'Room not found.' }, { status: 404 });

  return NextResponse.json({
    id: room.id,
    code: room.code,
    name: room.name,
    isPublic: room.isPublic,
    memberCount: room._count.members,
    host: room.host,
    createdAt: room.createdAt,
    membership: membership ? { role: membership.role } : null,
  });
});

export const DELETE = withApi(async (_request: Request, { params }: Params) => {
  const session = await requireApiSession();
  const { code } = await params;

  const room = await prisma.room.findUnique({
    where: { code },
    select: { id: true, hostId: true },
  });
  if (!room)
    return NextResponse.json({ error: 'Room not found.' }, { status: 404 });

  if (room.hostId === session.user.id) {
    await prisma.room.delete({ where: { id: room.id } });
    publishRealtime({ type: 'room.deleted', roomId: room.id });
    closeVideoRoom(room.id);
    return NextResponse.json({ deleted: true });
  }

  const membership = await prisma.roomMember.findUnique({
    where: { userId_roomId: { userId: session.user.id, roomId: room.id } },
    select: { userId: true },
  });

  if (!membership)
    return NextResponse.json(
      { error: 'Not a member of this room.' },
      { status: 403 },
    );

  await prisma.roomMember.delete({
    where: { userId_roomId: { userId: session.user.id, roomId: room.id } },
  });
  publishRealtime({
    type: 'member.left',
    roomId: room.id,
    userId: session.user.id,
  });
  removeFromVideoRoom(room.id, session.user.id);

  return NextResponse.json({ left: true });
});

// — GET: room by code; DELETE: host deletes the room, members leave it.
