import { describe, expect, it } from 'vitest';

import { buildStudyStates, liveTimerKeys } from '@/shared/study-state';

// 10:00 IST on 2026-03-10
const now = Date.parse('2026-03-10T04:30:00.000Z');
const live = (startedAt: string) => ({
  sessionId: 's',
  startedAt,
  roomId: null,
});
const seen = (at: string) => ({ sessionId: 's', at, roomId: null });

function stateFor(startedAt: string, lastSeenAt: string) {
  return buildStudyStates({
    userIds: ['a'],
    today: '2026-03-10',
    todayRows: [{ userId: 'a', totalSeconds: 300 }],
    liveValues: [live(startedAt), seen(lastSeenAt)],
    now,
  }).get('a');
}

describe('study state', () => {
  it('reads timer keys before heartbeat keys', () => {
    expect(liveTimerKeys(['a', 'b'])).toEqual([
      'user:a:live',
      'user:b:live',
      'user:a:live:seen',
      'user:b:live:seen',
    ]);
  });

  it('reports a running timer', () => {
    expect(
      stateFor('2026-03-10T04:00:00.000Z', '2026-03-10T04:29:30.000Z'),
    ).toEqual({
      todaySeconds: 300,
      studyingSince: '2026-03-10T04:00:00.000Z',
    });
  });

  it('counts a session from before 05:00 IST only from 05:00', () => {
    expect(
      stateFor('2026-03-09T22:00:00.000Z', '2026-03-10T04:29:30.000Z')
        ?.studyingSince,
    ).toBe('2026-03-09T23:30:00.000Z');
  });

  it('treats a timer without heartbeats as stopped', () => {
    expect(
      stateFor('2026-03-10T03:00:00.000Z', '2026-03-10T04:00:00.000Z')
        ?.studyingSince,
    ).toBeNull();
  });
});
