import { NextResponse } from 'next/server';
import { AccessToken, TrackSource } from 'livekit-server-sdk';

import { requireApiSession, withApi } from '@/lib/api-session';
import { prisma } from '@/lib/db';
import { livekitConfig, videoRoomName } from '@/lib/livekit';
import { logger } from '@/lib/logger';
import { enforce, limiters } from '@/lib/ratelimit';

type Params = { params: Promise<{ code: string }> };

export const POST = withApi(async (_request: Request, { params }: Params) => {
  const session = await requireApiSession();
  const userId = session.user.id;
  await enforce(limiters.videoToken, userId);
  const { code } = await params;

  const config = livekitConfig();
  if (!config) {
    logger.warn('Video is not configured', {
      missing: ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'].filter(
        (name) => !process.env[name],
      ),
    });
    return NextResponse.json(
      { error: 'Video is not configured.' },
      { status: 503 },
    );
  }

  const room = await prisma.room.findUnique({
    where: { code },
    select: {
      id: true,
      members: { where: { userId }, select: { userId: true } },
    },
  });
  if (!room || room.members.length === 0) {
    return NextResponse.json({ error: 'Room not found.' }, { status: 404 });
  }

  const token = new AccessToken(config.apiKey, config.apiSecret, {
    identity: userId,
    name: session.user.name,
    ttl: '1h',
  });
  token.addGrant({
    roomJoin: true,
    room: videoRoomName(room.id),
    canSubscribe: true,
    canPublish: true,
    canPublishSources: [TrackSource.CAMERA, TrackSource.MICROPHONE],
    canPublishData: false,
  });

  return NextResponse.json({ token: await token.toJwt(), url: config.url });
});

// — POST: LiveKit access token for a room member (camera and microphone).
