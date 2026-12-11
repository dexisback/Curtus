'use client';

import { useEffect, useState } from 'react';
import { useSound } from '@/components/sound-provider';
import { useStudyTimer } from '@/components/study-timer-provider';
import RoomLeaderboardCarousel, {
  type RoomTimerBoard,
  type RoomTimerMember,
  type TileVideo,
} from '@/features/dashboard/components/room-leaderboard-carousel';
import { toBoardMember } from '@/hooks/use-live-room-boards';
import { mergeSelfStudyTimer } from '@/lib/timer-sync';
import { useActiveRoom } from './active-room-provider';

/** Loads other people's video while a page showing room tiles is open. */
export function useWatchRoomVideo() {
  const { setViewing } = useActiveRoom();

  useEffect(() => {
    setViewing(true);
    return () => setViewing(false);
  }, [setViewing]);
}

export function useRoomVideo(roomId: string, currentUserId: string) {
  const { room, members, cameraOn, cameraStarting, media } = useActiveRoom();

  return function videoForMember(userId: string): TileVideo {
    const wantsVideo =
      userId === currentUserId
        ? cameraOn || cameraStarting
        : members.some((m) => m.id === userId && m.camera);
    if (room?.id !== roomId || !wantsVideo || media.status === 'unavailable') {
      return { state: 'off' };
    }
    const track = media.tracks[userId];
    if (track) {
      return { state: 'live', track, weak: media.weakIds.includes(userId) };
    }
    return { state: media.status === 'error' ? 'error' : 'connecting' };
  };
}

/** Room tiles with live video, camera and mic. Used on every page that shows a room. */
export default function LiveRoomCarousel({
  boards,
  currentUserId,
  compact,
  stage,
  onMemberClick,
}: {
  boards: RoomTimerBoard[];
  currentUserId: string;
  compact?: boolean;
  stage?: boolean;
  onMemberClick?: (member: RoomTimerMember) => void;
}) {
  const session = useActiveRoom();
  const timer = useStudyTimer();
  const { play } = useSound();
  const [pickedId, setPickedId] = useState<string | null>(null);
  const activeId = session.room?.id;

  const liveBoards = boards.map((board) =>
    board.id === activeId && session.members.length > 0
      ? {
          ...board,
          members: session.members.map((member) => ({
            ...toBoardMember(member),
            online: member.online,
            mic: member.mic,
          })),
        }
      : board,
  );
  // your own tile follows the same timer as the navbar and dock
  const displayBoards = mergeSelfStudyTimer(liveBoards, currentUserId, {
    active: timer.active,
    startedAtMs: timer.startedAtMs,
    todaySeconds: timer.todaySeconds,
  });
  const current =
    displayBoards.find((board) => board.id === pickedId) ??
    displayBoards.find((board) => board.id === activeId) ??
    displayBoards[0];
  const videoForMember = useRoomVideo(current?.id ?? '', currentUserId);

  if (!current) return null;

  const here = current.id === activeId;
  const room = {
    id: current.id,
    code: current.roomCode,
    name: current.roomName,
  };
  const showControls = !here || session.status === 'live';

  // turning either one on from a room you're not in enters it first
  const toggleCamera = () => {
    play('tap');
    if (here) session.toggleCamera();
    else session.enter(room, { camera: true });
  };
  const toggleMic = () => {
    play('tap');
    if (here) session.toggleMic();
    else session.enter(room, { mic: true });
  };

  return (
    <RoomLeaderboardCarousel
      boards={displayBoards}
      boardId={current.id}
      onBoardChange={(board) => setPickedId(board.id)}
      compact={compact}
      stage={stage}
      onMemberClick={onMemberClick}
      currentUserId={currentUserId}
      videoForMember={videoForMember}
      onRetryVideo={session.media.retry}
      selfCamera={
        showControls
          ? {
              on: here && session.cameraOn,
              starting: here && session.cameraStarting,
              error: here ? session.cameraError : null,
              onToggle: toggleCamera,
            }
          : undefined
      }
      selfMic={
        showControls
          ? {
              on: here && session.micOn,
              starting: here && session.micStarting,
              error: here ? session.micError : null,
              onToggle: toggleMic,
            }
          : undefined
      }
    />
  );
}
