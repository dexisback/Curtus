import { describe, expect, it } from 'vitest';

import { Presence } from '../../server/src/rooms/presence';

describe('server presence', () => {
  it('keeps one session per user and reports the replaced one', () => {
    const presence = new Presence();
    expect(presence.join('a', 'r1', 's1')).toBeNull();
    expect(presence.join('a', 'r1', 's1')).toBeNull();
    expect(presence.join('a', 'r2', 's2')).toMatchObject({
      roomId: 'r1',
      socketId: 's1',
    });
    expect(presence.room('r1').online.size).toBe(0);
    expect(presence.room('r2').online).toContain('a');
  });

  it('only lets the owning socket end a session', () => {
    const presence = new Presence();
    presence.join('a', 'r1', 's1');
    presence.join('a', 'r1', 's2');
    expect(presence.leave('a', 's1')).toBeNull();
    expect(presence.leave('a', 's2')).not.toBeNull();
    expect(presence.activeRoomCount()).toBe(0);
  });

  it('caps cameras per room', () => {
    const presence = new Presence();
    presence.join('a', 'r1', 's1');
    presence.join('b', 'r1', 's2');
    expect(presence.setCamera('a', 's1', 'r1', true, 1)).toBe('ok');
    expect(presence.setCamera('a', 's1', 'r1', true, 1)).toBe('ok');
    expect(presence.setCamera('b', 's2', 'r1', true, 1)).toBe('camera_full');
    expect(presence.setCamera('a', 's1', 'r1', false, 1)).toBe('ok');
    expect(presence.setCamera('b', 's2', 'r1', true, 1)).toBe('ok');
    expect(presence.setCamera('b', 'stale', 'r1', true, 1)).toBe('not_in_room');
  });
});
