import { TokenVerifier } from 'livekit-server-sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const findRoom = vi.fn();

vi.mock('@/lib/api-session', () => ({
  requireApiSession: async () => ({ user: { id: 'user-1', name: 'Asha' } }),
  withApi: (handler: unknown) => handler,
}));
vi.mock('@/lib/ratelimit', () => ({
  limiters: {},
  enforce: async () => ({}),
}));
vi.mock('@/lib/db', () => ({ prisma: { room: { findUnique: findRoom } } }));

const SECRET = 'test-secret-that-is-long-enough-for-hs256';

async function requestToken() {
  const { POST } = await import('../../app/api/rooms/[code]/video/token/route');
  return POST(new Request('http://localhost', { method: 'POST' }), {
    params: Promise.resolve({ code: 'ABC234' }),
  });
}

describe('video token route', () => {
  beforeEach(() => {
    vi.stubEnv('LIVEKIT_URL', 'wss://example.livekit.cloud');
    vi.stubEnv('LIVEKIT_API_KEY', 'test-key');
    vi.stubEnv('LIVEKIT_API_SECRET', SECRET);
    findRoom.mockResolvedValue({
      id: 'room-1',
      members: [{ userId: 'user-1' }],
    });
  });

  afterEach(() => vi.unstubAllEnvs());

  it('lets a member publish a camera and nothing else', async () => {
    const res = await requestToken();
    const body = await res.json();
    const claims = await new TokenVerifier('test-key', SECRET).verify(
      body.token,
    );

    expect(body.url).toBe('wss://example.livekit.cloud');
    expect(claims.sub).toBe('user-1');
    expect(claims.video).toMatchObject({
      room: 'room_room-1',
      roomJoin: true,
      canSubscribe: true,
      canPublishData: false,
      canPublishSources: ['camera', 'microphone'],
    });
  });

  it('refuses people who are not members', async () => {
    findRoom.mockResolvedValue({ id: 'room-1', members: [] });
    expect((await requestToken()).status).toBe(404);
  });

  it('says so when video is not configured', async () => {
    vi.stubEnv('LIVEKIT_API_SECRET', '');
    expect((await requestToken()).status).toBe(503);
  });
});
