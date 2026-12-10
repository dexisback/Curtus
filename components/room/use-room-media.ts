'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Room, VideoTrack } from 'livekit-client';

import { cameraErrorMessage } from '@/lib/camera-errors';

export type MediaStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error'
  | 'unavailable';

// don't drop the connection if it's needed again a moment later
const LINGER_MS = 15_000;

const loadLiveKit = () => import('livekit-client');

type Options = {
  roomCode: string | null;
  /** True while we're sending our camera or looking at someone else's. */
  wanted: boolean;
  publishCamera: boolean;
  onCameraError: (message: string) => void;
};

/** One LiveKit connection: publishes our camera and exposes everyone's video. */
export function useRoomMedia({
  roomCode,
  wanted,
  publishCamera,
  onCameraError,
}: Options) {
  const [status, setStatus] = useState<MediaStatus>('idle');
  const [tracks, setTracks] = useState<Record<string, VideoTrack>>({});
  const [weakIds, setWeakIds] = useState<string[]>([]);
  const [connectedRoom, setConnectedRoom] = useState<Room | null>(null);
  const [attempt, setAttempt] = useState(0);

  const roomRef = useRef<Room | null>(null);
  const generationRef = useRef(0);
  const publishRef = useRef(publishCamera);
  const publishQueueRef = useRef<Promise<void>>(Promise.resolve());
  const onCameraErrorRef = useRef(onCameraError);

  useEffect(() => {
    publishRef.current = publishCamera;
    onCameraErrorRef.current = onCameraError;
  });

  const disconnect = useCallback(() => {
    generationRef.current++;
    const room = roomRef.current;
    roomRef.current = null;
    void room?.disconnect();
    setConnectedRoom(null);
    setTracks({});
    setWeakIds([]);
    setStatus('idle');
  }, []);

  const connect = useCallback(async (code: string) => {
    const generation = ++generationRef.current;
    const stale = () => generation !== generationRef.current;
    setStatus('connecting');
    try {
      const res = await fetch(`/api/rooms/${code}/video/token`, {
        method: 'POST',
      });
      if (stale()) return;
      if (res.status === 503) {
        setStatus('unavailable');
        if (publishRef.current) {
          onCameraErrorRef.current('Video is not configured');
        }
        return;
      }
      if (!res.ok) throw new Error(`Video token request failed: ${res.status}`);
      const { token, url } = (await res.json()) as {
        token: string;
        url: string;
      };
      const lk = await loadLiveKit();
      if (stale()) return;

      const room = new lk.Room({
        adaptiveStream: true,
        dynacast: true,
        videoCaptureDefaults: {
          resolution: { width: 640, height: 360, frameRate: 15 },
        },
        publishDefaults: {
          simulcast: true,
          videoSimulcastLayers: [lk.VideoPresets.h180],
          videoEncoding: { maxBitrate: 450_000, maxFramerate: 15 },
        },
      });
      roomRef.current = room;

      const sync = () => {
        if (roomRef.current !== room) return;
        const nextTracks: Record<string, VideoTrack> = {};
        const weak: string[] = [];
        for (const participant of [
          room.localParticipant,
          ...room.remoteParticipants.values(),
        ]) {
          const camera = participant.getTrackPublication(
            lk.Track.Source.Camera,
          );
          if (camera?.videoTrack && !camera.isMuted) {
            nextTracks[participant.identity] = camera.videoTrack;
          }
          if (participant.connectionQuality === lk.ConnectionQuality.Poor) {
            weak.push(participant.identity);
          }
        }
        setTracks(nextTracks);
        setWeakIds(weak);
      };

      room
        .on(lk.RoomEvent.TrackSubscribed, sync)
        .on(lk.RoomEvent.TrackUnsubscribed, sync)
        .on(lk.RoomEvent.TrackMuted, sync)
        .on(lk.RoomEvent.TrackUnmuted, sync)
        .on(lk.RoomEvent.LocalTrackPublished, sync)
        .on(lk.RoomEvent.LocalTrackUnpublished, sync)
        .on(lk.RoomEvent.ParticipantDisconnected, sync)
        .on(lk.RoomEvent.ConnectionQualityChanged, sync)
        .on(lk.RoomEvent.Reconnecting, () => setStatus('reconnecting'))
        .on(lk.RoomEvent.Reconnected, () => {
          setStatus('connected');
          sync();
        })
        .on(lk.RoomEvent.Disconnected, () => {
          // our own disconnects clear the ref first, so this is a real drop
          if (roomRef.current !== room) return;
          roomRef.current = null;
          setConnectedRoom(null);
          setTracks({});
          setStatus('error');
        });

      await room.connect(url, token);
      if (stale()) {
        void room.disconnect();
        return;
      }
      setStatus('connected');
      setConnectedRoom(room);
      sync();
    } catch (error) {
      if (stale()) return;
      console.warn('[video] connection failed', error);
      const room = roomRef.current;
      roomRef.current = null;
      void room?.disconnect();
      setStatus('error');
    }
  }, []);

  // leaving the room (or retrying) tears the connection down immediately
  useEffect(() => disconnect, [roomCode, attempt, disconnect]);

  useEffect(() => {
    if (!roomCode) return;
    if (wanted) {
      if (!roomRef.current) void connect(roomCode);
      return;
    }
    const timer = setTimeout(disconnect, LINGER_MS);
    return () => clearTimeout(timer);
  }, [roomCode, wanted, attempt, connect, disconnect]);

  useEffect(() => {
    if (!connectedRoom) return;
    // queued so rapid toggles apply one at a time and the last one wins
    publishQueueRef.current = publishQueueRef.current.then(async () => {
      if (roomRef.current !== connectedRoom) return;
      const { localParticipant } = connectedRoom;
      try {
        const lk = await loadLiveKit();
        if (publishRef.current) {
          await localParticipant.setCameraEnabled(true);
        } else {
          const camera = localParticipant.getTrackPublication(
            lk.Track.Source.Camera,
          );
          // stopping the track also turns the camera light off
          if (camera?.track) {
            await localParticipant.unpublishTrack(camera.track, true);
          }
        }
      } catch (error) {
        console.warn('[video] camera failed', error);
        if (publishRef.current) {
          onCameraErrorRef.current(cameraErrorMessage(error));
        }
      }
    });
  }, [connectedRoom, publishCamera]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  return { status, tracks, weakIds, retry };
}
