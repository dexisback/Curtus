import { describe, expect, it } from 'vitest';
import { mergeSelfStudyTimer } from '../../lib/timer-sync';

describe('mergeSelfStudyTimer', () => {
  it('keeps merged self row at completed baseline seconds', () => {
    const boards = [
      {
        id: 'room-1',
        roomName: 'Room',
        roomCode: 'ABCD',
        members: [
          {
            id: 'self',
            name: 'Me',
            initials: 'ME',
            active: false,
            startedAtIso: new Date(0).toISOString(),
            todaySeconds: 0,
          },
        ],
      },
    ];

    const merged = mergeSelfStudyTimer(boards, 'self', {
      active: true,
      startedAtMs: Date.parse('2026-05-06T10:00:00.000Z'),
      todaySeconds: 120,
    });

    expect(merged[0]?.members[0]?.todaySeconds).toBe(120);
    expect(merged[0]?.members[0]?.active).toBe(true);
  });
});
