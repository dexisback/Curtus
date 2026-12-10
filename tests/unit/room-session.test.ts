import { describe, expect, it } from 'vitest';

import {
  IDLE_SESSION,
  roomSessionReducer,
  type RoomSession,
  type SessionAction,
} from '@/lib/room-session';
import type { RoomMember } from '@/shared/realtime-protocol';

const room = { id: 'r1', code: 'ABC234', name: 'Physics' };

const member = (id: string, patch: Partial<RoomMember> = {}): RoomMember => ({
  id,
  name: id,
  image: null,
  role: 'MEMBER',
  online: true,
  camera: false,
  mic: false,
  todaySeconds: 0,
  studyingSince: null,
  ...patch,
});

const run = (...actions: SessionAction[]) =>
  actions.reduce(roomSessionReducer, IDLE_SESSION);

const joined: SessionAction = {
  type: 'joined',
  selfId: 'me',
  snapshot: { roomId: 'r1', cameraLimit: 4, members: [member('me')] },
};

const live = (): RoomSession => run({ type: 'enter', room }, joined);

describe('room session', () => {
  it('goes idle → joining → live → reconnecting → live → idle', () => {
    let session = run({ type: 'enter', room });
    expect(session.status).toBe('joining');
    session = roomSessionReducer(session, joined);
    expect(session.status).toBe('live');
    session = roomSessionReducer(session, { type: 'disconnected' });
    expect(session.status).toBe('reconnecting');
    session = roomSessionReducer(session, joined);
    expect(session.status).toBe('live');
    expect(roomSessionReducer(session, { type: 'end' })).toEqual(IDLE_SESSION);
  });

  it('ignores a snapshot for a room we already moved on from', () => {
    const session = run(
      { type: 'enter', room },
      { type: 'enter', room: { ...room, id: 'r2' } },
      joined,
    );
    expect(session.status).toBe('joining');
  });

  it('adds a member who joins, without duplicating them', () => {
    const event: SessionAction = {
      type: 'member:joined',
      roomId: 'r1',
      member: member('friend'),
    };
    const session = roomSessionReducer(
      roomSessionReducer(live(), event),
      event,
    );
    expect(session.members.map((m) => m.id)).toEqual(['me', 'friend']);
  });

  it('turns the camera off when someone goes offline', () => {
    let session = roomSessionReducer(live(), {
      type: 'presence:camera',
      roomId: 'r1',
      userId: 'me',
      camera: true,
    });
    session = roomSessionReducer(session, {
      type: 'presence:online',
      roomId: 'r1',
      userId: 'me',
      online: false,
    });
    expect(session.members[0]).toMatchObject({ online: false, camera: false });
  });

  it('tracks the microphone and clears it when someone goes offline', () => {
    let session = roomSessionReducer(live(), {
      type: 'presence:mic',
      roomId: 'r1',
      userId: 'me',
      mic: true,
    });
    expect(session.members[0]).toMatchObject({ mic: true });
    session = roomSessionReducer(session, {
      type: 'presence:online',
      roomId: 'r1',
      userId: 'me',
      online: false,
    });
    expect(session.members[0]).toMatchObject({ online: false, mic: false });
  });

  it('applies timer changes and removals', () => {
    let session = roomSessionReducer(live(), {
      type: 'member:timer',
      roomId: 'r1',
      userId: 'me',
      todaySeconds: 90,
      studyingSince: '2026-01-01T00:00:00.000Z',
    });
    expect(session.members[0].todaySeconds).toBe(90);
    session = roomSessionReducer(session, {
      type: 'member:left',
      roomId: 'r1',
      userId: 'me',
    });
    expect(session.members).toEqual([]);
  });

  it('ignores events from other rooms', () => {
    const session = live();
    expect(
      roomSessionReducer(session, {
        type: 'member:left',
        roomId: 'other',
        userId: 'me',
      }),
    ).toBe(session);
  });

  it('keeps the tiles when taking a replaced session back', () => {
    let session = roomSessionReducer(live(), {
      type: 'replaced',
      roomId: 'r1',
    });
    expect(session.status).toBe('replaced');
    session = roomSessionReducer(session, { type: 'enter', room });
    expect(session.status).toBe('joining');
    expect(session.members).toHaveLength(1);
  });
});
