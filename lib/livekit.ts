import { after } from 'next/server';
import { RoomServiceClient } from 'livekit-server-sdk';

import { logger } from '@/lib/logger';

export const videoRoomName = (roomId: string) => `room_${roomId}`;

export function livekitConfig() {
  const {
    LIVEKIT_URL: url,
    LIVEKIT_API_KEY: apiKey,
    LIVEKIT_API_SECRET: apiSecret,
  } = process.env;
  return url && apiKey && apiSecret ? { url, apiKey, apiSecret } : null;
}

function runAfterResponse(
  action: string,
  run: (client: RoomServiceClient) => Promise<void>,
) {
  const config = livekitConfig();
  if (!config) return;
  after(async () => {
    try {
      await run(
        new RoomServiceClient(config.url, config.apiKey, config.apiSecret),
      );
    } catch (error) {
      // usually just means nobody was connected
      logger.info('LiveKit cleanup skipped', {
        event_name: action,
        error: String(error),
      });
    }
  });
}

/** A token is only checked on connect, so removed members must be disconnected. */
export function removeFromVideoRoom(roomId: string, userId: string) {
  runAfterResponse('livekit.remove_participant', (client) =>
    client.removeParticipant(videoRoomName(roomId), userId),
  );
}

export function closeVideoRoom(roomId: string) {
  runAfterResponse('livekit.delete_room', (client) =>
    client.deleteRoom(videoRoomName(roomId)),
  );
}
