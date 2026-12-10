import { beforeEach, describe, expect, it, vi } from 'vitest';

const transaction = vi.fn();
const findSession = vi.fn();

vi.mock('@/lib/db', () => ({
  prisma: {
    $transaction: transaction,
    focusSession: { findUnique: findSession },
  },
}));
vi.mock('@/lib/redis', () => ({ redis: null }));

const { finalizeSession } = await import('@/lib/timer/finalize');

const session = (seconds: number) => ({
  userId: 'a',
  sessionId: 's1',
  startedAt: new Date('2026-03-10T04:00:00.000Z'),
  endedAt: new Date(Date.parse('2026-03-10T04:00:00.000Z') + seconds * 1000),
  roomId: null,
});

describe('finalizeSession', () => {
  beforeEach(() => {
    transaction.mockReset();
    findSession.mockReset();
  });

  it('discards accidental taps without touching the database', async () => {
    await expect(finalizeSession(session(9))).resolves.toEqual({
      saved: false,
      durationSec: 9,
    });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('saves exact seconds', async () => {
    transaction.mockResolvedValue([]);
    await expect(finalizeSession(session(61))).resolves.toEqual({
      saved: true,
      durationSec: 61,
    });
  });

  it('caps a session at 12 hours', async () => {
    transaction.mockResolvedValue([]);
    const result = await finalizeSession(session(20 * 3600));
    expect(result.durationSec).toBe(12 * 3600);
  });

  it('does not count a session twice', async () => {
    transaction.mockRejectedValue(new Error('unique constraint'));
    findSession.mockResolvedValue({ id: 's1' });
    await expect(finalizeSession(session(60))).resolves.toEqual({
      saved: false,
      durationSec: 60,
    });
  });

  it('surfaces real database errors', async () => {
    transaction.mockRejectedValue(new Error('connection lost'));
    findSession.mockResolvedValue(null);
    await expect(finalizeSession(session(60))).rejects.toThrow(
      'connection lost',
    );
  });
});
