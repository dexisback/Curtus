import type {
  RoomEvent,
  RoomMember,
  RoomSnapshot,
} from '@/shared/realtime-protocol';

export type ActiveRoom = { id: string; code: string; name: string };

export type SessionStatus =
  | 'idle'
  | 'joining'
  | 'live'
  | 'reconnecting'
  /** The same user opened this room somewhere else. */
  | 'replaced';

export type RoomSession = {
  room: ActiveRoom | null;
  status: SessionStatus;
  selfId: string | null;
  members: RoomMember[];
  cameraLimit: number;
};

export const IDLE_SESSION: RoomSession = {
  room: null,
  status: 'idle',
  selfId: null,
  members: [],
  cameraLimit: 4,
};

export type SessionAction =
  | { type: 'enter'; room: ActiveRoom }
  | { type: 'joined'; selfId: string; snapshot: RoomSnapshot }
  | { type: 'disconnected' }
  | { type: 'replaced'; roomId: string }
  | { type: 'end' }
  | RoomEvent;

export function applyRoomEvent(
  members: RoomMember[],
  event: RoomEvent,
): RoomMember[] {
  if (event.type === 'member:joined') {
    return members.some((m) => m.id === event.member.id)
      ? members.map((m) => (m.id === event.member.id ? event.member : m))
      : [...members, event.member];
  }
  if (event.type === 'member:left') {
    return members.filter((m) => m.id !== event.userId);
  }

  return members.map((member) => {
    if (member.id !== event.userId) return member;
    switch (event.type) {
      case 'member:updated':
        return { ...member, role: event.role };
      case 'presence:online':
        return {
          ...member,
          online: event.online,
          camera: event.online && member.camera,
          mic: event.online && member.mic,
        };
      case 'presence:camera':
        return { ...member, camera: event.camera };
      case 'presence:mic':
        return { ...member, mic: event.mic };
      case 'member:timer':
        return {
          ...member,
          todaySeconds: event.todaySeconds,
          studyingSince: event.studyingSince,
        };
    }
  });
}

export function roomSessionReducer(
  session: RoomSession,
  action: SessionAction,
): RoomSession {
  switch (action.type) {
    case 'enter':
      return {
        ...IDLE_SESSION,
        // taking a session back keeps the tiles on screen while rejoining
        ...(session.room?.id === action.room.id
          ? { members: session.members, selfId: session.selfId }
          : {}),
        room: action.room,
        status: 'joining',
      };
    case 'joined':
      if (action.snapshot.roomId !== session.room?.id) return session;
      return {
        ...session,
        status: 'live',
        selfId: action.selfId,
        members: action.snapshot.members,
        cameraLimit: action.snapshot.cameraLimit,
      };
    case 'disconnected':
      return session.status === 'live'
        ? { ...session, status: 'reconnecting' }
        : session;
    case 'replaced':
      return action.roomId === session.room?.id
        ? { ...session, status: 'replaced' }
        : session;
    case 'end':
      return IDLE_SESSION;
    default:
      return action.roomId === session.room?.id
        ? { ...session, members: applyRoomEvent(session.members, action) }
        : session;
  }
}
