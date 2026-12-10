import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { sendRealtimeEvent } from '@/lib/realtime-bridge';
import {
  INTERNAL_EVENTS_PATH,
  SIGNATURE_HEADER,
  signInternalEvent,
  TIMESTAMP_HEADER,
} from '@/shared/internal-events';
import { handleInternalEventRequest } from '../../server/src/internal-events';

vi.mock('../../server/src/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const apply = vi.fn(async () => {});
let server: Server;
let url: string;

beforeAll(async () => {
  server = createServer((req, res) => {
    void handleInternalEventRequest(req, res, apply);
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  url = `http://localhost:${(server.address() as AddressInfo).port}`;
  vi.stubEnv('INTERNAL_EVENTS_SECRET', 'test-secret');
  vi.stubEnv('SOCKET_INTERNAL_URL', url);
});

afterAll(() => {
  vi.unstubAllEnvs();
  server.close();
});

function post(body: string, secret: string, timestamp = Date.now()) {
  return fetch(`${url}${INTERNAL_EVENTS_PATH}`, {
    method: 'POST',
    headers: {
      [TIMESTAMP_HEADER]: String(timestamp),
      [SIGNATURE_HEADER]: signInternalEvent(body, String(timestamp), secret),
    },
    body,
  });
}

const event = JSON.stringify({ type: 'room.deleted', roomId: 'room-1' });

describe('web app to socket server bridge', () => {
  it('delivers an event signed by the web app', async () => {
    await sendRealtimeEvent({
      type: 'member.kicked',
      roomId: 'room-1',
      userId: 'b',
    });
    expect(apply).toHaveBeenCalledWith({
      type: 'member.kicked',
      roomId: 'room-1',
      userId: 'b',
    });
  });

  it('rejects the wrong secret', async () => {
    expect((await post(event, 'guess')).status).toBe(401);
    expect(apply).not.toHaveBeenCalled();
  });

  it('rejects a replayed old request', async () => {
    const old = Date.now() - 5 * 60_000;
    expect((await post(event, 'test-secret', old)).status).toBe(401);
  });

  it('rejects unknown events', async () => {
    const body = JSON.stringify({ type: 'member.promoted', roomId: 'r' });
    expect((await post(body, 'test-secret')).status).toBe(400);
    expect(apply).not.toHaveBeenCalled();
  });
});
