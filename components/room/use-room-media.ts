'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { RemoteAudioTrack, Room, VideoTrack } from 'livekit-client';

import { mediaErrorMessage } from '@/lib/media-errors';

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
  /** True while we're sending our camera or mic, or someone is worth watching or hearing. */
  wanted: boolean;
  publishCamera: boolean;
  publishMic: boolean;
  onCameraError: (message: string) => void;
  onMicError: (message: string) => void;
};

/**
 * One LiveKit connection: publishes our camera and microphone and exposes
 * everyone's video and audio.
 */
export function useRoomMedia({
  roomCode,
  wanted,
  publishCamera,
  publishMic,
  onCameraError,
  onMicError,
}: Options) {
  const [status, setStatus] = useState<MediaStatus>('idle');
  const [tracks, setTracks] = useState<Record<string, VideoTrack>>({});
  const [audioTracks, setAudioTracks] = useState<
    Record<string, RemoteAudioTrack>
  >({});
  const [localMic, setLocalMic] = useState(false);
  const [canPlayAudio, setCanPlayAudio] = useState(true);
  const [weakIds, setWeakIds] = useState<string[]>([]);
  const [connectedRoom, setConnectedRoom] = useState<Room | null>(null);
  const [attempt, setAttempt] = useState(0);

  const roomRef = useRef<Room | null>(null);
  const generationRef = useRef(0);
  const publishRef = useRef(publishCamera);
  const publishMicRef = useRef(publishMic);
  const publishQueueRef = useRef<Promise<void>>(Promise.resolve());
  const onCameraErrorRef = useRef(onCameraError);
  const onMicErrorRef = useRef(onMicError);

  useEffect(() => {
    publishRef.current = publishCamera;
    publishMicRef.current = publishMic;
    onCameraErrorRef.current = onCameraError;
    onMicErrorRef.current = onMicError;
  });

  const disconnect = useCallback(() => {
    generationRef.current++;
    const room = roomRef.current;
    roomRef.current = null;
    void room?.disconnect();
    setConnectedRoom(null);
    setTracks({});
    setAudioTracks({});
    setLocalMic(false);
    setCanPlayAudio(true);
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
        if (publishMicRef.current) {
          onMicErrorRef.current('Microphone is not available right now');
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
        audioCaptureDefaults: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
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
        // only other people's microphones are played; ours would echo
        const nextAudio: Record<string, RemoteAudioTrack> = {};
        for (const participant of room.remoteParticipants.values()) {
          const mic = participant.getTrackPublication(
            lk.Track.Source.Microphone,
          );
          if (mic?.audioTrack && !mic.isMuted) {
            nextAudio[participant.identity] =
              mic.audioTrack as RemoteAudioTrack;
          }
        }
        const ownMic = room.localParticipant.getTrackPublication(
          lk.Track.Source.Microphone,
        );
        setTracks(nextTracks);
        setAudioTracks(nextAudio);
        setLocalMic(Boolean(ownMic?.track && !ownMic.isMuted));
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
        .on(lk.RoomEvent.AudioPlaybackStatusChanged, () =>
          setCanPlayAudio(room.canPlaybackAudio),
        )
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
          setAudioTracks({});
          setLocalMic(false);
          setCanPlayAudio(true);
          setStatus('error');
        });

      await room.connect(url, token);
      if (stale()) {
        void room.disconnect();
        return;
      }
      setStatus('connected');
      setConnectedRoom(room);
      setCanPlayAudio(room.canPlaybackAudio);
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
          onCameraErrorRef.current(mediaErrorMessage(error, 'camera'));
        }
      }
    });
  }, [connectedRoom, publishCamera]);

  useEffect(() => {
    if (!connectedRoom) return;
    // same queue as the camera, so camera and mic changes apply one at a time
    publishQueueRef.current = publishQueueRef.current.then(async () => {
      if (roomRef.current !== connectedRoom) return;
      const { localParticipant } = connectedRoom;
      try {
        const lk = await loadLiveKit();
        if (publishMicRef.current) {
          await localParticipant.setMicrophoneEnabled(true);
        } else {
          const mic = localParticipant.getTrackPublication(
            lk.Track.Source.Microphone,
          );
          // stopping the track also turns the browser's mic indicator off
          if (mic?.track) {
            await localParticipant.unpublishTrack(mic.track, true);
          }
        }
      } catch (error) {
        console.warn('[audio] microphone failed', error);
        if (publishMicRef.current) {
          onMicErrorRef.current(mediaErrorMessage(error, 'microphone'));
        }
      }
    });
  }, [connectedRoom, publishMic]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const startAudio = useCallback(() => {
    void roomRef.current?.startAudio();
  }, []);

  return {
    status,
    tracks,
    audioTracks,
    localMic,
    canPlayAudio,
    startAudio,
    weakIds,
    retry,
  };
}
