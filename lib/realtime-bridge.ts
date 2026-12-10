import { after } from 'next/server';

import { logger } from '@/lib/logger';
import {
  INTERNAL_EVENTS_PATH,
  internalEventsSecret,
  SIGNATURE_HEADER,
  signInternalEvent,
  TIMESTAMP_HEADER,
  type InternalEvent,
} from '@/shared/internal-events';

export async function sendRealtimeEvent(event: InternalEvent): Promise<void> {
  const baseUrl = (
    process.env.SOCKET_INTERNAL_URL || process.env.NEXT_PUBLIC_SOCKET_URL
  )?.replace(/\/$/, '');
  const secret = internalEventsSecret();
  if (!baseUrl || !secret) return;

  const body = JSON.stringify(event);
  const timestamp = String(Date.now());
  try {
    const res = await fetch(`${baseUrl}${INTERNAL_EVENTS_PATH}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [TIMESTAMP_HEADER]: timestamp,
        [SIGNATURE_HEADER]: signInternalEvent(body, timestamp, secret),
      },
      body,
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) {
      logger.warn('Realtime event rejected', {
        event_name: event.type,
        status: res.status,
      });
    }
  } catch (error) {
    logger.warn('Realtime event not delivered', {
      event_name: event.type,
      error: String(error),
    });
  }
}

/** Sends after the response, so realtime never slows a request down. */
export function publishRealtime(event: InternalEvent): void {
  try {
    after(() => sendRealtimeEvent(event));
  } catch {
    void sendRealtimeEvent(event); // not inside a request
  }
}
