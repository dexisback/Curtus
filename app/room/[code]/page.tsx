import { notFound, redirect } from 'next/navigation';
import { prisma } from '@/lib/db';
import { requireSession } from '@/lib/session';
import { resolveRoomCode } from '@/lib/find-room';
import { getStudyStates } from '@/lib/room-timer-boards';
import JoinRoomScreen from '@/components/room/join-room-screen';
import RoomClient from '@/components/room/room-client';

type RoomPageProps = {
  params: Promise<{ code: string }>;
};

export default async function RoomPage({ params }: RoomPageProps) {
  const session = await requireSession();
  const { code: typed } = await params;

  const code = await resolveRoomCode(typed);
  if (!code) notFound();
  if (code !== typed) redirect(`/room/${code}`);

  const room = await prisma.room.findUnique({
    where: { code },
    select: {
      id: true,
      code: true,
      name: true,
      hostId: true,
      host: { select: { name: true } },
      members: {
        select: {
          role: true,
          user: { select: { id: true, name: true, image: true } },
        },
        orderBy: { joinedAt: 'asc' },
      },
    },
  });
  if (!room) notFound();

  if (!room.members.some((m) => m.user.id === session.user.id)) {
    return (
      <JoinRoomScreen
        code={room.code}
        name={room.name}
        hostName={room.host.name}
        memberCount={room.members.length}
      />
    );
  }

  const [latestMessages, studyStates] = await Promise.all([
    prisma.message.findMany({
      where: { roomId: room.id },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        content: true,
        clientNonce: true,
        createdAt: true,
        userId: true,
        user: { select: { name: true } },
      },
    }),
    getStudyStates(room.members.map((m) => m.user.id)),
  ]);

  return (
    <RoomClient
      key={room.id}
      roomId={room.id}
      code={room.code}
      name={room.name}
      currentUserId={session.user.id}
      isHost={room.hostId === session.user.id}
      // shown until the live snapshot arrives
      initialMembers={room.members.map(({ role, user }) => ({
        id: user.id,
        name: user.name ?? 'Unknown',
        image: user.image,
        role,
        online: false,
        camera: false,
        mic: false,
        todaySeconds: studyStates.get(user.id)?.todaySeconds ?? 0,
        studyingSince: studyStates.get(user.id)?.studyingSince ?? null,
      }))}
      initialMessages={latestMessages.reverse().map((message) => ({
        id: message.id,
        content: message.content,
        clientNonce: message.clientNonce,
        userId: message.userId,
        userName: message.user.name ?? 'Unknown',
        createdAt: message.createdAt.toISOString(),
      }))}
    />
  );
}

// — Room page: invite screen for non-members, otherwise the live room view.
