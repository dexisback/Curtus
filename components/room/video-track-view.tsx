'use client';

import { useEffect, useRef } from 'react';
import type { VideoTrack } from 'livekit-client';

/** Renders a LiveKit video track. Attaching lets LiveKit pick the right quality. */
export default function VideoTrackView({
  track,
  className,
}: {
  track: VideoTrack;
  className?: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    track.attach(element);
    return () => {
      track.detach(element);
    };
  }, [track]);

  // live camera feed with no audio, so there is nothing to caption
  return <video ref={ref} autoPlay playsInline muted className={className} />;
}
