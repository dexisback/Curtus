import type { Server, Socket } from 'socket.io';
import { z } from 'zod';

import { prisma } from './db.js';
import { logger } from './logger.js';
import { withSocketSpan } from './observability.js';
import {
  eventProcessingDurationMs,
  roomJoinDurationMs,
  roomJoinFailuresTotal,
  roomsActive,
} from './metrics.js';
import { socketAllow, socketLimiters } from './ratelimit.js';
import { Presence, type Participation } from './rooms/presence.js';
import {
  getStudyStates,
  isRoomMember,
  loadMember,
  loadSnapshot,
} from './rooms/state.js';
import type { InternalEvent } from '../../shared/internal-events.js';
import {
  MAX_WATCHED_ROOMS,
  type ClientToServerEvents,
  type RealtimeError,
  type Reply,
  type ServerToClientEvents,
} from '../../shared/realtime-protocol.js';

export type { ClientToServerEvents, ServerToClientEvents };

export type SocketData = {
  userId: string;
  userName: string;
  requestId?: string;
};

type StudyServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

type StudySocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

const id = z.string().min(1).max(64);
const roomSchema = z.object({ roomId: id });
const watchSchema = z.object({
  roomIds: z.array(id).max(MAX_WATCHED_ROOMS),
});
const mediaSchema = z.object({ roomId: id, on: z.boolean() });
const chatSchema = z.object({
  roomId: id,
  content: z.string().trim().min(1).max(1_000),
  clientNonce: z.string().trim().min(8).max(80),
});

export const roomChannel = (roomId: string) => `room:${roomId}`;
export const watchChannel = (roomId: string) => `watch:${roomId}`;
export const userChannel = (userId: string) => `user:${userId}`;
/** Everyone who should see changes to a room: people in it and people watching. */
const audience = (roomId: string) => [
  roomChannel(roomId),
  watchChannel(roomId),
];

function fail(error: RealtimeError) {
  return { ok: false as const, error };
}

export function registerSocketEvents(
  io: StudyServer,
  { cameraLimit = Number(process.env.ROOM_CAMERA_LIMIT) || 4 } = {},
) {
  const presence = new Presence();

  /** Turns off whatever camera and microphone the ending session had on. */
  function announceMediaOff(userId: string, session: Participation) {
    const { roomId } = session;
    if (session.camera) {
      io.to(audience(roomId)).emit('presence:camera', {
        roomId,
        userId,
        camera: false,
      });
    }
    if (session.mic) {
      io.to(audience(roomId)).emit('presence:mic', {
        roomId,
        userId,
        mic: false,
      });
    }
  }

  function announceOffline(userId: string, session: Participation) {
    const { roomId } = session;
    announceMediaOff(userId, session);
    io.to(audience(roomId)).emit('presence:online', {
      roomId,
      userId,
      online: false,
    });
    roomsActive.set(presence.activeRoomCount());
  }

  io.on('connection', (socket: StudySocket) => {
    const { userId, userName } = socket.data;

    /** Validates, traces and always acks, even when the handler throws. */
    function handle<T>(
      event: keyof ClientToServerEvents,
      schema: z.ZodType<T>,
      run: (data: T) => Promise<Reply<object>>,
    ) {
      const listener = async (payload: unknown, ack: unknown) => {
        const reply = (response: Reply<object>) => {
          if (typeof ack === 'function') ack(response);
        };
        const done = eventProcessingDurationMs.startTimer({
          event_name: event,
        });
        try {
          const parsed = schema.safeParse(payload);
          if (!parsed.success) {
            reply(fail('invalid_payload'));
            return;
          }
          reply(
            await withSocketSpan(
              `socket.${event}`,
              {
                event_name: event,
                socket_id: socket.id,
                user_id_hash: userId,
              },
              () => run(parsed.data),
            ),
          );
        } catch (error) {
          logger.error('Socket handler failed', {
            event_name: event,
            error_code: 'SOCKET_HANDLER_FAILED',
            user_id_hash: userId,
            error: error instanceof Error ? error.message : String(error),
          });
          reply(fail('server_error'));
        } finally {
          done();
        }
      };
      socket.on(event, listener as never);
    }

    handle('room:join', roomSchema, async ({ roomId }) => {
      const done = roomJoinDurationMs.startTimer();
      try {
        const allowed = await socketAllow(
          socketLimiters.roomJoin,
          `room:join:${userId}`,
        );
        if (!allowed) {
          roomJoinFailuresTotal.inc({ reason: 'rate_limited' });
          return fail('rate_limited');
        }
        if (!(await isRoomMember(userId, roomId))) {
          roomJoinFailuresTotal.inc({ reason: 'not_member' });
          return fail('not_member');
        }
        // the socket may have dropped while we were checking
        if (!socket.connected) return fail('server_error');

        const replaced = presence.join(userId, roomId, socket.id);
        if (replaced) {
          io.in(replaced.socketId).socketsLeave(roomChannel(replaced.roomId));
          if (replaced.socketId !== socket.id) {
            io.to(replaced.socketId).emit('session:replaced', {
              roomId: replaced.roomId,
            });
          }
          if (replaced.roomId !== roomId) announceOffline(userId, replaced);
          else announceMediaOff(userId, replaced);
        }

        await socket.join(roomChannel(roomId));
        socket
          .to(audience(roomId))
          .emit('presence:online', { roomId, userId, online: true });
        roomsActive.set(presence.activeRoomCount());

        const snapshot = await loadSnapshot(roomId, presence, cameraLimit);
        const member = snapshot.members.find((m) => m.id === userId);
        if (member) {
          // others may not have this member yet if the web app's event got lost
          socket.to(audience(roomId)).emit('member:joined', { roomId, member });
        }

        return { ok: true, selfId: userId, snapshot };
      } finally {
        done();
      }
    });

    handle('room:exit', roomSchema, async ({ roomId }) => {
      const session = presence.get(userId);
      if (session?.roomId === roomId && presence.leave(userId, socket.id)) {
        await socket.leave(roomChannel(roomId));
        announceOffline(userId, session);
      }
      return { ok: true };
    });

    handle('camera:set', mediaSchema, async ({ roomId, on }) => {
      const result = presence.setCamera(
        userId,
        socket.id,
        roomId,
        on,
        cameraLimit,
      );
      if (result !== 'ok') return fail(result);
      io.to(audience(roomId)).emit('presence:camera', {
        roomId,
        userId,
        camera: on,
      });
      return { ok: true };
    });

    handle('mic:set', mediaSchema, async ({ roomId, on }) => {
      const result = presence.setMic(userId, socket.id, roomId, on);
      if (result !== 'ok') return fail(result);
      io.to(audience(roomId)).emit('presence:mic', { roomId, userId, mic: on });
      return { ok: true };
    });

    let latestWatch = 0;
    handle('room:watch', watchSchema, async ({ roomIds }) => {
      const request = ++latestWatch;
      let visible: { id: string }[] = [];
      if (roomIds.length > 0) {
        const allowed = await socketAllow(
          socketLimiters.roomWatch,
          `room:watch:${userId}`,
        );
        if (!allowed) return fail('rate_limited');
        visible = await prisma.room.findMany({
          where: {
            id: { in: roomIds },
            OR: [{ isPublic: true }, { members: { some: { userId } } }],
          },
          select: { id: true },
        });
      }
      // a newer request (like unsubscribing on page change) wins
      if (request !== latestWatch) return { ok: true, snapshots: [] };

      for (const channel of socket.rooms) {
        if (channel.startsWith('watch:')) await socket.leave(channel);
      }
      await socket.join(visible.map((room) => watchChannel(room.id)));

      return {
        ok: true,
        snapshots: await Promise.all(
          visible.map((room) => loadSnapshot(room.id, presence, cameraLimit)),
        ),
      };
    });

    handle('chat:send', chatSchema, async (data) => {
      const { roomId, content, clientNonce } = data;
      const session = presence.get(userId);
      if (session?.socketId !== socket.id || session.roomId !== roomId) {
        return fail('not_in_room');
      }
      const allowed = await socketAllow(
        socketLimiters.chatSend,
        `chat:send:${userId}`,
      );
      if (!allowed) return fail('rate_limited');
      // cheap safety net in case a kick event never reached this server
      if (!(await isRoomMember(userId, roomId))) {
        await apply({ type: 'member.kicked', roomId, userId });
        return fail('not_member');
      }

      // retries reuse the nonce, so a message is only stored once
      const message = await prisma.message.upsert({
        where: {
          roomId_userId_clientNonce: { roomId, userId, clientNonce },
        },
        update: {},
        create: { content, clientNonce, roomId, userId },
      });
      const payload = {
        id: message.id,
        roomId: message.roomId,
        content: message.content,
        clientNonce: message.clientNonce,
        userId: message.userId,
        userName,
        createdAt: message.createdAt.toISOString(),
      };
      io.to(roomChannel(roomId)).emit('chat:message', payload);
      return { ok: true, message: payload };
    });

    socket.on('disconnect', () => {
      const session = presence.leave(userId, socket.id);
      if (session) announceOffline(userId, session);
    });
  });

  /** Changes made through the web API, pushed to everyone affected. */
  async function apply(event: InternalEvent): Promise<void> {
    if (event.type === 'timer.changed') {
      const { userId } = event;
      const [memberships, states] = await Promise.all([
        prisma.roomMember.findMany({
          where: { userId },
          select: { roomId: true },
        }),
        getStudyStates([userId]),
      ]);
      const state = states.get(userId)!;
      for (const { roomId } of memberships) {
        io.to(audience(roomId)).emit('member:timer', {
          roomId,
          userId,
          ...state,
        });
      }
      io.to(userChannel(userId)).emit('timer:changed');
      return;
    }

    const { roomId } = event;

    if (event.type === 'room.deleted') {
      io.to(audience(roomId)).emit('room:deleted', { roomId });
      presence.removeRoom(roomId);
      io.socketsLeave(audience(roomId));
      roomsActive.set(presence.activeRoomCount());
      return;
    }

    const { userId } = event;

    if (event.type === 'member.joined') {
      const member = await loadMember(roomId, userId, presence);
      if (member) {
        io.to(audience(roomId)).emit('member:joined', { roomId, member });
      }
      return;
    }

    if (event.type === 'member.role_changed') {
      io.to(audience(roomId)).emit('member:updated', {
        roomId,
        userId,
        role: event.role,
      });
      return;
    }

    // member.left / member.kicked
    presence.remove(userId, roomId);
    io.in(userChannel(userId)).socketsLeave(audience(roomId));
    if (event.type === 'member.kicked') {
      io.to(userChannel(userId)).emit('room:kicked', { roomId });
    }
    io.to([...audience(roomId), userChannel(userId)]).emit('member:left', {
      roomId,
      userId,
    });
    roomsActive.set(presence.activeRoomCount());
  }

  return { presence, apply };
}

// — events.ts: Socket.IO handlers — room presence, camera slots, microphones, chat, and events pushed by the web app.
