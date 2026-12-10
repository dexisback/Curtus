/** Socket protocol shared by the web app and the socket server. Types and constants only. */
export const PROTOCOL_VERSION = 2;
export const CLIENT_OUTDATED = 'client_outdated';
export const MAX_WATCHED_ROOMS = 12;

export type RoomRole = 'HOST' | 'COHOST' | 'MEMBER';

export type RoomMember = {
  id: string;
  name: string;
  image: string | null;
  role: RoomRole;
  /** In the room right now. */
  online: boolean;
  camera: boolean;
  mic: boolean;
  /** Completed study time today. */
  todaySeconds: number;
  /** Start of the running timer (clamped to today), null when not studying. */
  studyingSince: string | null;
};

export type RoomSnapshot = {
  roomId: string;
  members: RoomMember[];
  cameraLimit: number;
};

export type ChatMessagePayload = {
  id: string;
  roomId: string;
  content: string;
  clientNonce: string | null;
  userId: string;
  userName: string;
  createdAt: string;
};

export type RealtimeError =
  | 'invalid_payload'
  | 'not_member'
  | 'not_in_room'
  | 'rate_limited'
  | 'camera_full'
  | 'server_error';

export type Reply<T extends object = object> =
  | ({ ok: true } & T)
  | { ok: false; error: RealtimeError };

export type RoomEvent =
  | { type: 'member:joined'; roomId: string; member: RoomMember }
  | { type: 'member:left'; roomId: string; userId: string }
  | { type: 'member:updated'; roomId: string; userId: string; role: RoomRole }
  | { type: 'presence:online'; roomId: string; userId: string; online: boolean }
  | { type: 'presence:camera'; roomId: string; userId: string; camera: boolean }
  | { type: 'presence:mic'; roomId: string; userId: string; mic: boolean }
  | {
      type: 'member:timer';
      roomId: string;
      userId: string;
      todaySeconds: number;
      studyingSince: string | null;
    };

type RoomEventPayload<T extends RoomEvent['type']> = Omit<
  Extract<RoomEvent, { type: T }>,
  'type'
>;

export type ClientToServerEvents = {
  'room:join': (
    payload: { roomId: string },
    ack: (reply: Reply<{ snapshot: RoomSnapshot; selfId: string }>) => void,
  ) => void;
  'room:exit': (
    payload: { roomId: string },
    ack: (reply: Reply) => void,
  ) => void;
  'room:watch': (
    payload: { roomIds: string[] },
    ack: (reply: Reply<{ snapshots: RoomSnapshot[] }>) => void,
  ) => void;
  'camera:set': (
    payload: { roomId: string; on: boolean },
    ack: (reply: Reply) => void,
  ) => void;
  'mic:set': (
    payload: { roomId: string; on: boolean },
    ack: (reply: Reply) => void,
  ) => void;
  'chat:send': (
    payload: { roomId: string; content: string; clientNonce: string },
    ack: (reply: Reply<{ message: ChatMessagePayload }>) => void,
  ) => void;
};

export type ServerToClientEvents = {
  'member:joined': (payload: RoomEventPayload<'member:joined'>) => void;
  'member:left': (payload: RoomEventPayload<'member:left'>) => void;
  'member:updated': (payload: RoomEventPayload<'member:updated'>) => void;
  'presence:online': (payload: RoomEventPayload<'presence:online'>) => void;
  'presence:camera': (payload: RoomEventPayload<'presence:camera'>) => void;
  'presence:mic': (payload: RoomEventPayload<'presence:mic'>) => void;
  'member:timer': (payload: RoomEventPayload<'member:timer'>) => void;
  'room:kicked': (payload: { roomId: string }) => void;
  'room:deleted': (payload: { roomId: string }) => void;
  /** Another tab or device took over this user's room session. */
  'session:replaced': (payload: { roomId: string }) => void;
  /** This user's study timer changed somewhere else. */
  'timer:changed': () => void;
  'chat:message': (message: ChatMessagePayload) => void;
};
