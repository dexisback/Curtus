'use client';

import { useEffect, useState } from 'react';
import type {
  RoomTimerBoard,
  RoomTimerMember,
} from '@/features/dashboard/components/room-leaderboard-carousel';
import { ROOM_BOARD_MEMBER_PREVIEW_LIMIT } from '@/lib/dashboard-room';
import { initialsFromName } from '@/lib/initials';
import { connectWithAuth, emitWithAck, getSocket } from '@/lib/socket';
import { TIMER_POLL_INTERVAL_MS } from '@/lib/timer-sync';
import type { RoomMember } from '@/shared/realtime-protocol';

function timerFields(state: {
  todaySeconds: number;
  studyingSince: string | null;
}) {
  return {
    active: state.studyingSince !== null,
    startedAtIso: state.studyingSince ?? new Date(0).toISOString(),
    todaySeconds: state.todaySeconds,
  };
}

export function toBoardMember(member: RoomMember): RoomTimerMember {
  return {
    id: member.id,
    name: member.name,
    image: member.image,
    initials: initialsFromName(member.name),
    ...timerFields(member),
  };
}

function updateMembers(
  boards: RoomTimerBoard[],
  roomId: string,
  update: (members: RoomTimerMember[]) => RoomTimerMember[],
) {
  return boards.map((board) =>
    board.id === roomId
      ? {
          ...board,
          members: update(board.members).slice(
            0,
            ROOM_BOARD_MEMBER_PREVIEW_LIMIT,
          ),
        }
      : board,
  );
}

/** Room mini-boards that update live, polling only while the socket is down. */
export function useLiveRoomBoards(
  mode: 'dashboard' | 'rooms',
  initialBoards: RoomTimerBoard[],
) {
  const [boards, setBoards] = useState(initialBoards);
  const [source, setSource] = useState(initialBoards);
  if (source !== initialBoards) {
    // the server sent fresh boards
    setSource(initialBoards);
    setBoards(initialBoards);
  }
  const roomIds = boards.map((board) => board.id).join(',');

  useEffect(() => {
    const socket = connectWithAuth();
    if (!socket || !roomIds) return;

    const watch = async () => {
      const reply = await emitWithAck(socket, 'room:watch', {
        roomIds: roomIds.split(','),
      });
      if (!reply.ok) return;
      setBoards((prev) =>
        reply.snapshots.reduce(
          (next, snapshot) =>
            updateMembers(next, snapshot.roomId, () =>
              snapshot.members.map(toBoardMember),
            ),
          prev,
        ),
      );
    };
    const onTimer = (event: {
      roomId: string;
      userId: string;
      todaySeconds: number;
      studyingSince: string | null;
    }) => {
      setBoards((prev) =>
        updateMembers(prev, event.roomId, (members) =>
          members.map((member) =>
            member.id === event.userId
              ? { ...member, ...timerFields(event) }
              : member,
          ),
        ),
      );
    };
    const onJoined = (event: { roomId: string; member: RoomMember }) => {
      setBoards((prev) =>
        updateMembers(prev, event.roomId, (members) => [
          ...members.filter((member) => member.id !== event.member.id),
          toBoardMember(event.member),
        ]),
      );
    };
    const onLeft = (event: { roomId: string; userId: string }) => {
      setBoards((prev) =>
        updateMembers(prev, event.roomId, (members) =>
          members.filter((member) => member.id !== event.userId),
        ),
      );
    };

    if (socket.connected) void watch();
    socket.on('connect', watch);
    socket.on('member:timer', onTimer);
    socket.on('member:joined', onJoined);
    socket.on('member:left', onLeft);
    return () => {
      socket.off('connect', watch);
      socket.off('member:timer', onTimer);
      socket.off('member:joined', onJoined);
      socket.off('member:left', onLeft);
      if (socket.connected) {
        socket.emit('room:watch', { roomIds: [] }, () => {});
      }
    };
  }, [roomIds]);

  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      if (getSocket()?.connected || document.visibilityState !== 'visible') {
        return;
      }
      try {
        const res = await fetch(`/api/room-boards?mode=${mode}`, {
          credentials: 'include',
          cache: 'no-store',
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { boards?: RoomTimerBoard[] };
        if (data.boards) setBoards(data.boards);
      } catch {
        /* offline: the next tick retries */
      }
    };
    const id = setInterval(() => void refresh(), TIMER_POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [mode]);

  return boards;
}
