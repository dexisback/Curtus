import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';

import { logger } from './logger.js';
import {
  internalEventsSecret,
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  verifyInternalEvent,
  type InternalEvent,
} from '../../shared/internal-events.js';

const MAX_BODY_BYTES = 4_096;
const id = z.string().min(1).max(64);

const eventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.enum(['member.joined', 'member.left', 'member.kicked']),
    roomId: id,
    userId: id,
  }),
  z.object({
    type: z.literal('member.role_changed'),
    roomId: id,
    userId: id,
    role: z.enum(['HOST', 'COHOST', 'MEMBER']),
  }),
  z.object({ type: z.literal('room.deleted'), roomId: id }),
  z.object({ type: z.literal('timer.changed'), userId: id }),
]);

async function readBody(request: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) return null;
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function handleInternalEventRequest(
  request: IncomingMessage,
  response: ServerResponse,
  apply: (event: InternalEvent) => Promise<void>,
) {
  const end = (status: number) => {
    response.writeHead(status);
    response.end();
  };
  try {
    const secret = internalEventsSecret();
    const body = await readBody(request);
    if (body === null) return end(413);

    const verified =
      secret !== null &&
      verifyInternalEvent(
        body,
        String(request.headers[TIMESTAMP_HEADER] ?? ''),
        String(request.headers[SIGNATURE_HEADER] ?? ''),
        secret,
      );
    if (!verified) return end(401);

    const parsed = eventSchema.safeParse(JSON.parse(body));
    if (!parsed.success) return end(400);

    await apply(parsed.data as InternalEvent);
    end(204);
  } catch (error) {
    logger.error('Internal event failed', {
      error_code: 'INTERNAL_EVENT_FAILED',
      error: error instanceof Error ? error.message : String(error),
    });
    end(500);
  }
}
