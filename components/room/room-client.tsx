'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { m } from 'motion/react';
import {
  ArrowLeft,
  Link2,
  LogOut,
  Mic,
  MicOff,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useStudyTimer } from '@/components/study-timer-provider';
import { useSound } from '@/components/sound-provider';
import { initialsFromName } from '@/lib/initials';
import { mergeSelfStudyTimer } from '@/lib/timer-sync';
import { QUICK } from '@/lib/ui-motion';
import type { RoomMember } from '@/shared/realtime-protocol';
import AvatarWithFallback from '@/components/ui/avatar-with-fallback';
import RoomLeaderboardCarousel, {
  type RoomTimerBoard,
  type TileVideo,
} from '@/features/dashboard/components/room-leaderboard-carousel';
import { useActiveRoom } from './active-room-provider';
import Chat, { type ChatMessage } from './chat';
import RoomMenu from './room-menu';
import RoomSettingsModal from './room-settings-modal';
import VideoTrackView from './video-track-view';

type Props = {
  roomId: string;
  code: string;
  name: string;
  currentUserId: string;
  isHost: boolean;
  initialMembers: RoomMember[];
  initialMessages: ChatMessage[];
};

const PANEL =
  'shadow-float min-h-0 rounded-2xl border border-border/45 bg-[color:var(--panel-texture-bg)] bg-[image:var(--panel-texture-image)] bg-[length:340px_340px] p-3 ring-1 ring-inset ring-black/[0.032] dark:ring-white/[0.045]';

const HEADER_BUTTON =
  'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-border/60 bg-card/80 px-3 text-[11.5px] font-medium text-foreground/90 transition-colors hover:bg-accent/60';

const STATUS = {
  idle: { label: 'Connecting…', dot: 'bg-muted-foreground/50' },
  joining: { label: 'Connecting…', dot: 'bg-amber-500 animate-pulse' },
  live: { label: 'Live', dot: 'bg-emerald-500' },
  reconnecting: { label: 'Reconnecting…', dot: 'bg-amber-500 animate-pulse' },
  replaced: { label: 'In another tab', dot: 'bg-muted-foreground/50' },
} as const;

export default function RoomClient({
  roomId,
  code,
  name,
  currentUserId,
  isHost,
  initialMembers,
  initialMessages,
}: Props) {
  const router = useRouter();
  const { play } = useSound();
  const timer = useStudyTimer();
  const session = useActiveRoom();
  const { enter, exit, setViewing, media } = session;
  const [busy, setBusy] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [focusedId, setFocusedId] = useState<string | null>(null);

  useEffect(() => {
    enter({ id: roomId, code, name });
  }, [enter, roomId, code, name]);

  useEffect(() => {
    setViewing(true);
    return () => setViewing(false);
  }, [setViewing]);

  const here = session.room?.id === roomId;
  const status = here ? session.status : 'idle';
  const members =
    here && session.members.length > 0 ? session.members : initialMembers;

  const board = useMemo<RoomTimerBoard>(
    () => ({
      id: roomId,
      roomName: name,
      roomCode: code,
      members: members.map((member) => ({
        id: member.id,
        name: member.name,
        image: member.image,
        initials: initialsFromName(member.name),
        active: member.studyingSince !== null,
        startedAtIso: member.studyingSince ?? new Date(0).toISOString(),
        todaySeconds: member.todaySeconds,
        online: member.online,
        mic: member.mic,
      })),
    }),
    [roomId, name, code, members],
  );

  // your own tile follows the same timer as the navbar and dock
  const displayBoard = mergeSelfStudyTimer([board], currentUserId, {
    active: timer.active,
    startedAtMs: timer.startedAtMs,
    todaySeconds: timer.todaySeconds,
  })[0]!;

  function videoForMember(userId: string): TileVideo {
    const cameraOn =
      userId === currentUserId
        ? session.cameraOn || session.cameraStarting
        : members.some((m) => m.id === userId && m.camera);
    if (!here || !cameraOn || media.status === 'unavailable') {
      return { state: 'off' };
    }
    const track = media.tracks[userId];
    if (track) {
      return { state: 'live', track, weak: media.weakIds.includes(userId) };
    }
    return { state: media.status === 'error' ? 'error' : 'connecting' };
  }

  const toggleCamera = () => {
    play('tap');
    session.toggleCamera();
  };

  const toggleMic = () => {
    play('tap');
    session.toggleMic();
  };

  function copyInviteLink() {
    navigator.clipboard
      .writeText(`${window.location.origin}/room/${code}`)
      .then(() => toast.success('Invite link copied'))
      .catch(() => toast.error(`Couldn't copy. The room code is ${code}`));
  }

  function exitRoom() {
    play('tap');
    exit();
    router.push('/rooms');
  }

  /** Deletes the room for the host, or the membership for everyone else. */
  async function leaveForGood() {
    setBusy(true);
    exit(); // first, so we don't get notified about our own action
    const res = await fetch(`/api/rooms/${code}`, { method: 'DELETE' }).catch(
      () => null,
    );
    if (!res?.ok) {
      setBusy(false);
      enter({ id: roomId, code, name });
      toast.error(
        isHost ? "Couldn't delete the room" : "Couldn't leave the room",
      );
      return;
    }
    router.push('/rooms');
    router.refresh();
  }

  const focused = displayBoard.members.find((m) => m.id === focusedId);
  const focusedVideo = focused ? videoForMember(focused.id) : null;
  const { label, dot } = STATUS[status];

  return (
    <div className="flex min-h-dvh w-full flex-col overflow-x-hidden overflow-y-auto px-4 pb-5 pt-3 sm:px-6 md:h-full md:min-h-0 md:overflow-hidden">
      <div className="mb-3 flex items-center justify-between gap-2">
        <Link
          href="/rooms"
          className={HEADER_BUTTON}
          aria-label="Back to rooms"
        >
          <ArrowLeft size={13} strokeWidth={1.8} />
          <span className="hidden sm:inline">Back</span>
        </Link>
        <div className="min-w-0 flex-1 text-center">
          <h1 className="truncate text-[14px] font-semibold tracking-tight text-foreground">
            {name}
          </h1>
          <p className="flex items-center justify-center gap-1.5 text-[10.5px] text-muted-foreground">
            <span className={'h-1.5 w-1.5 rounded-full ' + dot} aria-hidden />
            <span role="status" data-testid="room-status">
              {label}
            </span>
            <span aria-hidden>·</span>
            Code: {code}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={copyInviteLink}
            className={HEADER_BUTTON}
            aria-label="Copy invite link"
          >
            <Link2 size={14} strokeWidth={1.75} />
            <span className="hidden md:inline">Copy invite link</span>
          </button>
          <button
            type="button"
            onClick={exitRoom}
            className={HEADER_BUTTON}
            aria-label="Exit room"
          >
            <LogOut size={14} strokeWidth={1.75} />
            <span className="hidden sm:inline">Exit room</span>
          </button>
          <RoomMenu
            isHost={isHost}
            busy={busy}
            onOpenSettings={() => setSettingsOpen(true)}
            onLeave={() => void leaveForGood()}
          />
        </div>
      </div>

      {isHost && (
        <RoomSettingsModal
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          roomName={name}
          roomCode={code}
          onDeleteRoom={leaveForGood}
          deleteBusy={busy}
        />
      )}

      {status === 'replaced' ? (
        <div
          role="alert"
          className="mb-3 flex flex-wrap items-center justify-center gap-3 rounded-xl border border-border/60 bg-card px-4 py-2.5 text-[12px] text-foreground"
        >
          Active in another tab
          <button
            type="button"
            onClick={() => enter({ id: roomId, code, name })}
            className="app-cta-surface rounded-[6px] px-3 py-1.5 text-[11px] font-medium text-cta-foreground"
          >
            Use here
          </button>
        </div>
      ) : null}

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2.3fr)_minmax(19rem,0.9fr)]">
        <div className={PANEL}>
          <div className="flex min-h-0 flex-col rounded-xl bg-background p-2 md:h-full">
            {members.length === 1 && !focused ? (
              <div className="mx-2 mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-border/70 px-3 py-2 text-[11.5px] text-muted-foreground">
                Share the code to study together
                <button
                  type="button"
                  onClick={copyInviteLink}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border/70 px-2 py-1 font-mono text-[11px] font-medium text-foreground hover:bg-accent/60"
                >
                  {code}
                  <Link2 size={12} strokeWidth={1.75} />
                </button>
              </div>
            ) : null}
            {focused ? (
              <m.div
                key="focused-video"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={QUICK}
                className="relative flex h-full min-h-[18rem] flex-col overflow-hidden rounded-[10px] border border-border/50 bg-[#161925] md:min-h-0"
              >
                <button
                  type="button"
                  onClick={() => setFocusedId(null)}
                  className="absolute right-2 top-2 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-background/80 text-foreground backdrop-blur-sm transition-colors hover:bg-background"
                  aria-label="Close focused preview"
                >
                  <X size={14} />
                </button>
                <div className="flex min-h-0 flex-1 items-center justify-center">
                  {focusedVideo?.state === 'live' ? (
                    <div className="h-full w-full bg-[#161925] p-2">
                      <VideoTrackView
                        track={focusedVideo.track}
                        className="h-full w-full rounded-[8px] bg-neutral-950 object-cover"
                      />
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-3 py-10 text-center">
                      <AvatarWithFallback
                        name={focused.name}
                        src={focused.image}
                        initials={focused.initials}
                        className="h-20 w-20 rounded-full [outline:1px_solid_rgba(255,255,255,0.16)]"
                        fallbackClassName="rounded-full bg-white/10 text-[22px] font-semibold text-white"
                      />
                      <p className="text-[12px] text-white/80">
                        {focusedVideo?.state === 'connecting'
                          ? 'Connecting video…'
                          : focusedVideo?.state === 'error'
                            ? 'Video failed to load.'
                            : focused.id === currentUserId &&
                                session.cameraError
                              ? session.cameraError
                              : `${focused.name} has video off.`}
                      </p>
                      {focusedVideo?.state === 'error' ? (
                        <button
                          type="button"
                          onClick={media.retry}
                          className="rounded-md bg-white/15 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-white/25"
                        >
                          Retry
                        </button>
                      ) : null}
                    </div>
                  )}
                </div>
                {focused.id === currentUserId && (
                  <div className="pointer-events-none absolute bottom-3 left-0 right-0 flex justify-center">
                    <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-white/15 bg-[#161925]/65 px-2 py-1.5 text-white/90 backdrop-blur-md">
                      <m.button
                        type="button"
                        whileTap={{ scale: 0.95 }}
                        disabled={session.cameraStarting}
                        onClick={toggleCamera}
                        className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25 disabled:opacity-50"
                        aria-label={
                          session.cameraOn
                            ? 'Turn camera off'
                            : 'Turn camera on'
                        }
                      >
                        {session.cameraStarting ? (
                          <span className="h-3.5 w-3.5 animate-pulse rounded-full bg-white/70" />
                        ) : session.cameraOn ? (
                          <Video size={16} strokeWidth={1.85} />
                        ) : (
                          <VideoOff size={16} strokeWidth={1.85} />
                        )}
                      </m.button>
                      <m.button
                        type="button"
                        whileTap={{ scale: 0.95 }}
                        disabled={session.micStarting}
                        onClick={toggleMic}
                        className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25 disabled:opacity-50"
                        aria-label={
                          session.micOn
                            ? 'Turn microphone off'
                            : 'Turn microphone on'
                        }
                      >
                        {session.micStarting ? (
                          <span className="h-3.5 w-3.5 animate-pulse rounded-full bg-white/70" />
                        ) : session.micOn ? (
                          <Mic size={16} strokeWidth={1.85} />
                        ) : (
                          <MicOff size={16} strokeWidth={1.85} />
                        )}
                      </m.button>
                    </div>
                  </div>
                )}
              </m.div>
            ) : (
              <div key="leaderboard-grid" className="min-h-0 flex-1">
                <RoomLeaderboardCarousel
                  boards={[displayBoard]}
                  onMemberClick={(member) => setFocusedId(member.id)}
                  videoForMember={videoForMember}
                  onRetryVideo={media.retry}
                  currentUserId={currentUserId}
                  selfCamera={
                    status === 'live'
                      ? {
                          on: session.cameraOn,
                          starting: session.cameraStarting,
                          error: session.cameraError,
                          onToggle: toggleCamera,
                        }
                      : undefined
                  }
                  selfMic={
                    status === 'live'
                      ? {
                          on: session.micOn,
                          starting: session.micStarting,
                          error: session.micError,
                          onToggle: toggleMic,
                        }
                      : undefined
                  }
                />
              </div>
            )}
          </div>
        </div>

        <div className={PANEL}>
          <div className="flex min-h-0 flex-col rounded-xl bg-background p-3 md:h-full">
            <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
              Chat panel
            </p>
            <Chat
              roomCode={code}
              roomId={roomId}
              messages={initialMessages}
              currentUserId={currentUserId}
              live={status === 'live'}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
