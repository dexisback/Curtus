'use client';

import { useEffect, useRef } from 'react';
import type { RemoteAudioTrack } from 'livekit-client';

function AudioTrackPlayer({
  userId,
  track,
}: {
  userId: string;
  track: RemoteAudioTrack;
}) {
  const ref = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    track.attach(element);
    return () => {
      track.detach(element);
    };
  }, [track]);

  return <audio ref={ref} autoPlay data-room-audio={userId} />;
}

/** Plays everyone else's microphone, on whatever page you're on. */
export default function RoomAudio({
  tracks,
}: {
  tracks: Record<string, RemoteAudioTrack>;
}) {
  return (
    <div hidden>
      {Object.entries(tracks).map(([userId, track]) => (
        <AudioTrackPlayer key={userId} userId={userId} track={track} />
      ))}
    </div>
  );
}
