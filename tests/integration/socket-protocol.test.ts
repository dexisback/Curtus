import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Server } from 'socket.io';
import { io as connect, type Socket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Row = { roomId: string; userId: string; role: string };

const db = vi.hoisted(() => ({
  members: [] as Row[],
  failNextLookup: false,
}));

const asMemberRow = (row: Row) => ({
  ...row,
  user: { id: row.userId, name: `User ${row.userId}`, image: null },
});

vi.mock('../../server/src/db.js', () => ({
  prisma: {
    roomMember: {
      findUnique: async ({
        where,
      }: {
        where: { userId_roomId: { userId: string; roomId: string } };
      }) => {
        if (db.failNextLookup) {
          db.failNextLookup = false;
          throw new Error('database is down');
        }
        const { userId, roomId } = where.userId_roomId;
        const row = db.members.find(
          (m) => m.userId === userId && m.roomId === roomId,
        );
        return row ? asMemberRow(row) : null;
      },
      findMany: async ({
        where,
      }: {
        where: { roomId?: string; userId?: string };
      }) =>
        db.members
          .filter((m) =>
            where.roomId
              ? m.roomId === where.roomId
              : m.userId === where.userId,
          )
          .map(asMemberRow),
    },
    room: {
      findMany: async ({
        where,
      }: {
        where: {
          id: { in: string[] };
          OR: [unknown, { members: { some: { userId: string } } }];
        };
      }) => {
        const userId = where.OR[1].members.some.userId;
        return where.id.in
          .filter((id) =>
            db.members.some((m) => m.roomId === id && m.userId === userId),
          )
          .map((id) => ({ id }));
      },
    },
    message: {
      upsert: async ({ create }: { create: Record<string, string> }) => ({
        id: 'msg-1',
        createdAt: new Date(),
        ...create,
      }),
    },
    dailyStats: {
      findMany: async () => [{ userId: 'a', totalSeconds: 120 }],
    },
  },
}));

vi.mock('../../server/src/redis.js', () => ({
  redis: { mget: async () => [] },
}));

vi.mock('../../server/src/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('../../server/src/ratelimit.js', () => ({
  socketLimiters: {},
  socketAllow: async () => true,
}));

const { registerSocketEvents } = await import('../../server/src/events');

let httpServer: HttpServer;
let io: Server;
let realtime: ReturnType<typeof registerSocketEvents>;
let clients: Socket[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

async function client(userId: string): Promise<Socket> {
  const { port } = httpServer.address() as AddressInfo;
  const socket = connect(`http://localhost:${port}`, {
    auth: { userId },
    transports: ['websocket'],
    forceNew: true,
  });
  clients.push(socket);
  await new Promise<void>((resolve) => socket.once('connect', resolve));
  return socket;
}

/** Records every event a socket receives. */
function record(socket: Socket) {
  const events: [string, Any][] = [];
  socket.onAny((name, payload) => events.push([name, payload]));
  return events;
}

const ask = (socket: Socket, event: string, payload: unknown): Promise<Any> =>
  socket.timeout(2_000).emitWithAck(event, payload);

const join = (socket: Socket, roomId = 'room-1') =>
  ask(socket, 'room:join', { roomId });

const named = (events: [string, Any][], name: string) =>
  events.filter(([n]) => n === name).map(([, payload]) => payload);

beforeEach(async () => {
  db.members = [
    { roomId: 'room-1', userId: 'a', role: 'HOST' },
    { roomId: 'room-1', userId: 'b', role: 'MEMBER' },
    { roomId: 'room-2', userId: 'a', role: 'HOST' },
  ];
  db.failNextLookup = false;
  httpServer = createServer();
  io = new Server(httpServer);
  io.use((socket, next) => {
    const userId = socket.handshake.auth.userId as string;
    socket.data = { userId, userName: `User ${userId}` };
    void socket.join(`user:${userId}`);
    next();
  });
  realtime = registerSocketEvents(io as Any, { cameraLimit: 1 });
  await new Promise<void>((resolve) => httpServer.listen(0, resolve));
});

afterEach(async () => {
  clients.forEach((socket) => socket.disconnect());
  clients = [];
  await io.close();
});

describe('room presence', () => {
  it('returns a snapshot of every member, online or not', async () => {
    const a = await client('a');
    const reply = await join(a);

    expect(reply.ok).toBe(true);
    expect(reply.selfId).toBe('a');
    expect(reply.snapshot.members).toEqual([
      expect.objectContaining({ id: 'a', online: true, todaySeconds: 120 }),
      expect.objectContaining({ id: 'b', online: false, todaySeconds: 0 }),
    ]);
  });

  it('rejects people who are not members', async () => {
    const stranger = await client('stranger');
    await expect(join(stranger)).resolves.toEqual({
      ok: false,
      error: 'not_member',
    });
  });

  it('answers even when the database fails', async () => {
    const a = await client('a');
    db.failNextLookup = true;
    await expect(join(a)).resolves.toEqual({
      ok: false,
      error: 'server_error',
    });
  });

  it('rejects malformed payloads', async () => {
    const a = await client('a');
    await expect(ask(a, 'room:join', { roomId: 7 })).resolves.toEqual({
      ok: false,
      error: 'invalid_payload',
    });
  });

  it('tells others when someone arrives, exits or drops', async () => {
    const a = await client('a');
    await join(a);
    const seen = record(a);

    const b = await client('b');
    await join(b);
    await ask(b, 'room:exit', { roomId: 'room-1' });
    await join(b);
    b.disconnect();

    await vi.waitFor(() =>
      expect(named(seen, 'presence:online').map((p) => p.online)).toEqual([
        true,
        false,
        true,
        false,
      ]),
    );
  });

  it('hands the session to the newest tab without flashing offline', async () => {
    const a = await client('a');
    await join(a);
    const b1 = await client('b');
    await join(b1);

    const seenByA = record(a);
    const seenByB1 = record(b1);
    const b2 = await client('b');
    await join(b2);
    b1.disconnect(); // the old tab closing must not take b offline

    await vi.waitFor(() =>
      expect(named(seenByB1, 'session:replaced')).toEqual([
        { roomId: 'room-1' },
      ]),
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(named(seenByA, 'presence:online').map((p) => p.online)).toEqual([
      true,
    ]);
    expect(realtime.presence.room('room-1').online).toContain('b');
  });

  it('leaves the old room when joining another', async () => {
    const b = await client('b');
    await join(b);
    const a = await client('a');
    await join(a);
    const seenByB = record(b);

    await join(a, 'room-2');

    await vi.waitFor(() =>
      expect(named(seenByB, 'presence:online')).toEqual([
        { roomId: 'room-1', userId: 'a', online: false },
      ]),
    );
  });
});

describe('camera slots', () => {
  it('enforces the limit and frees slots on disconnect', async () => {
    const a = await client('a');
    const b = await client('b');
    await join(a);
    await join(b);
    const on = (socket: Socket) =>
      ask(socket, 'camera:set', { roomId: 'room-1', on: true });
    const seenByB = record(b);

    await expect(on(a)).resolves.toEqual({ ok: true });
    await expect(on(b)).resolves.toEqual({ ok: false, error: 'camera_full' });
    a.disconnect();
    await vi.waitFor(() =>
      expect(named(seenByB, 'presence:camera').at(-1)?.camera).toBe(false),
    );
    await expect(on(b)).resolves.toEqual({ ok: true });
  });

  it('requires being in the room', async () => {
    const a = await client('a');
    await expect(
      ask(a, 'camera:set', { roomId: 'room-1', on: true }),
    ).resolves.toEqual({ ok: false, error: 'not_in_room' });
  });
});

describe('microphone', () => {
  const mic = (socket: Socket, on: boolean) =>
    ask(socket, 'mic:set', { roomId: 'room-1', on });

  it('has no cap and shows up in presence and snapshots', async () => {
    const a = await client('a');
    const b = await client('b');
    await join(a);
    await join(b);
    const seenByB = record(b);

    // cameraLimit is 1 here; microphones are not limited by it
    await expect(mic(a, true)).resolves.toEqual({ ok: true });
    await expect(mic(b, true)).resolves.toEqual({ ok: true });
    await vi.waitFor(() =>
      expect(named(seenByB, 'presence:mic')).toContainEqual({
        roomId: 'room-1',
        userId: 'a',
        mic: true,
      }),
    );

    const reply = await join(b);
    expect(reply.snapshot.members).toEqual([
      expect.objectContaining({ id: 'a', mic: true }),
      expect.objectContaining({ id: 'b', mic: true }),
    ]);
  });

  it('reaches people watching the room from the dashboard', async () => {
    const watcher = await client('b');
    await ask(watcher, 'room:watch', { roomIds: ['room-1'] });
    const seen = record(watcher);
    const a = await client('a');
    await join(a);

    await mic(a, true);
    await vi.waitFor(() =>
      expect(named(seen, 'presence:mic')).toEqual([
        { roomId: 'room-1', userId: 'a', mic: true },
      ]),
    );
  });

  it('turns off on disconnect', async () => {
    const a = await client('a');
    const b = await client('b');
    await join(a);
    await join(b);
    await mic(a, true);
    const seenByB = record(b);

    a.disconnect();
    await vi.waitFor(() =>
      expect(named(seenByB, 'presence:mic').at(-1)).toEqual({
        roomId: 'room-1',
        userId: 'a',
        mic: false,
      }),
    );
  });

  it('requires being in the room', async () => {
    const a = await client('a');
    await expect(mic(a, true)).resolves.toEqual({
      ok: false,
      error: 'not_in_room',
    });
  });
});

describe('chat', () => {
  const message = {
    roomId: 'room-1',
    content: 'hello',
    clientNonce: 'nonce-123',
  };

  it('delivers to everyone in the room', async () => {
    const a = await client('a');
    const b = await client('b');
    await join(a);
    await join(b);
    const seenByB = record(b);

    const reply = await ask(a, 'chat:send', message);

    expect(reply.message).toMatchObject({ content: 'hello', userId: 'a' });
    await vi.waitFor(() =>
      expect(named(seenByB, 'chat:message')).toHaveLength(1),
    );
  });

  it('evicts someone whose membership was removed', async () => {
    const b = await client('b');
    await join(b);
    const seen = record(b);
    db.members = db.members.filter((m) => m.userId !== 'b');

    await expect(ask(b, 'chat:send', message)).resolves.toEqual({
      ok: false,
      error: 'not_member',
    });
    await vi.waitFor(() => expect(named(seen, 'room:kicked')).toHaveLength(1));
  });
});

describe('events pushed by the web app', () => {
  it('shows a new member without a refresh', async () => {
    const a = await client('a');
    await join(a);
    const seen = record(a);
    db.members.push({ roomId: 'room-1', userId: 'c', role: 'MEMBER' });

    await realtime.apply({
      type: 'member.joined',
      roomId: 'room-1',
      userId: 'c',
    });

    await vi.waitFor(() =>
      expect(named(seen, 'member:joined')[0]?.member).toMatchObject({
        id: 'c',
        name: 'User c',
        online: false,
      }),
    );
  });

  it('kicks immediately', async () => {
    const a = await client('a');
    const b = await client('b');
    await join(a);
    await join(b);
    const seenByA = record(a);
    const seenByB = record(b);

    await realtime.apply({
      type: 'member.kicked',
      roomId: 'room-1',
      userId: 'b',
    });

    await vi.waitFor(() => {
      expect(named(seenByB, 'room:kicked')).toEqual([{ roomId: 'room-1' }]);
      expect(named(seenByA, 'member:left')).toEqual([
        { roomId: 'room-1', userId: 'b' },
      ]);
    });
    expect(realtime.presence.get('b')).toBeNull();
  });

  it('closes a deleted room', async () => {
    const b = await client('b');
    await join(b);
    const seen = record(b);

    await realtime.apply({ type: 'room.deleted', roomId: 'room-1' });

    await vi.waitFor(() => expect(named(seen, 'room:deleted')).toHaveLength(1));
    expect(realtime.presence.get('b')).toBeNull();
  });

  it('pushes timer changes to the room and to the user', async () => {
    const a = await client('a');
    const b = await client('b');
    await join(a);
    await join(b);
    const seenByA = record(a);
    const seenByB = record(b);

    await realtime.apply({ type: 'timer.changed', userId: 'a' });

    await vi.waitFor(() => {
      expect(named(seenByB, 'member:timer')).toContainEqual({
        roomId: 'room-1',
        userId: 'a',
        todaySeconds: 120,
        studyingSince: null,
      });
      expect(named(seenByA, 'timer:changed')).toHaveLength(1);
    });
  });
});

describe('watching rooms', () => {
  it('streams updates for your rooms only, without joining them', async () => {
    const watcher = await client('b');
    const seen = record(watcher);
    const reply = await ask(watcher, 'room:watch', {
      roomIds: ['room-1', 'room-2'],
    });
    expect(reply.snapshots.map((s: Any) => s.roomId)).toEqual(['room-1']);

    const a = await client('a');
    await join(a);

    await vi.waitFor(() =>
      expect(named(seen, 'presence:online')).toHaveLength(1),
    );
    expect(realtime.presence.get('b')).toBeNull();
  });
});
