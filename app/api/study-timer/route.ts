import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiSession, withApi } from '@/lib/api-session';
import { parseRequestJson } from '@/lib/api';
import { limiters, enforce } from '@/lib/ratelimit';
import {
  heartbeatLiveStudySession,
  readTimerState,
  startLiveStudySession,
  stopLiveStudySession,
} from '@/lib/study-live-session';

export const GET = withApi(async () => {
  const session = await requireApiSession();
  await enforce(limiters.sessionsRead, session.user.id);
  const timer = await readTimerState(session.user.id);
  return NextResponse.json({ timer });
});

const roomId = z.string().min(1).max(64).nullish();

const postSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start'), roomId }),
  z.object({
    action: z.literal('stop'),
    endedAt: z.iso.datetime().optional(),
  }),
  z.object({
    action: z.literal('heartbeat'),
    sessionId: z.string().min(1).max(64),
    roomId,
  }),
]);

export const POST = withApi(async (request: Request) => {
  const session = await requireApiSession();
  const userId = session.user.id;

  const parsed = await parseRequestJson(request, postSchema);
  if (!parsed.success) return parsed.response;
  const body = parsed.data;

  if (body.action === 'heartbeat') {
    await enforce(limiters.timerHeartbeat, userId);
    const beat = await heartbeatLiveStudySession(
      userId,
      body.sessionId,
      body.roomId ?? null,
    );
    return NextResponse.json({ ok: true, ...beat });
  }

  await enforce(limiters.studyTimer, userId);

  if (body.action === 'start') {
    const result = await startLiveStudySession(userId, body.roomId ?? null);
    if ('error' in result) {
      return NextResponse.json({ error: result.error }, { status: 503 });
    }
    const timer = await readTimerState(userId);
    return NextResponse.json({ ok: true, timer });
  }

  const stopped = await stopLiveStudySession(userId, {
    endedAt: body.endedAt ? new Date(body.endedAt) : undefined,
  });
  if ('error' in stopped) {
    return NextResponse.json({ error: stopped.error }, { status: 503 });
  }
  const timer = await readTimerState(userId);
  return NextResponse.json({ ok: true, timer, session: stopped });
});

// — GET: timer state; POST: start / heartbeat / stop.
