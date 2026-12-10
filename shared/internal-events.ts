/** Signed server-to-server events from the web app to the socket server. */
import { createHmac, timingSafeEqual } from 'node:crypto';

import type { RoomRole } from './realtime-protocol';

export type InternalEvent =
  | { type: 'member.joined'; roomId: string; userId: string }
  | { type: 'member.left'; roomId: string; userId: string }
  | { type: 'member.kicked'; roomId: string; userId: string }
  | {
      type: 'member.role_changed';
      roomId: string;
      userId: string;
      role: RoomRole;
    }
  | { type: 'room.deleted'; roomId: string }
  | { type: 'timer.changed'; userId: string };

export const INTERNAL_EVENTS_PATH = '/internal/events';
export const TIMESTAMP_HEADER = 'x-curtus-timestamp';
export const SIGNATURE_HEADER = 'x-curtus-signature';
const MAX_AGE_MS = 60_000;

/** Falls back to a key derived from BETTER_AUTH_SECRET, which both services have. */
export function internalEventsSecret(): string | null {
  if (process.env.INTERNAL_EVENTS_SECRET) {
    return process.env.INTERNAL_EVENTS_SECRET;
  }
  const base = process.env.BETTER_AUTH_SECRET;
  if (!base) return null;
  return createHmac('sha256', base)
    .update('curtus:internal-events')
    .digest('hex');
}

export function signInternalEvent(
  body: string,
  timestamp: string,
  secret: string,
): string {
  return createHmac('sha256', secret)
    .update(`${timestamp}.${body}`)
    .digest('hex');
}

export function verifyInternalEvent(
  body: string,
  timestamp: string,
  signature: string,
  secret: string,
  now = Date.now(),
): boolean {
  if (!(Math.abs(now - Number(timestamp)) <= MAX_AGE_MS)) return false;
  const expected = Buffer.from(signInternalEvent(body, timestamp, secret));
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
