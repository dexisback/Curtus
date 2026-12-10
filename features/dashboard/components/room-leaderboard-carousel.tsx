'use client';

import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import {
  ChevronLeft,
  ChevronRight,
  Mic,
  MicOff,
  Video,
  VideoOff,
} from 'lucide-react';
import type { VideoTrack } from 'livekit-client';
import AvatarWithFallback from '@/components/ui/avatar-with-fallback';
import VideoTrackView from '@/components/room/video-track-view';
import { ENTER, EXIT, MOVE } from '@/lib/ui-motion';

export type RoomTimerMember = {
  id: string;
  name: string;
  image?: string | null;
  initials: string;
  active: boolean;
  startedAtIso: string;
  todaySeconds: number;
  /** In the room right now. Only set in the room view. */
  online?: boolean;
  /** Microphone on. Only set in the room view. */
  mic?: boolean;
};

export type TileVideo =
  | { state: 'off' | 'connecting' | 'error' }
  | { state: 'live'; track: VideoTrack; weak: boolean };

export type SelfMediaToggle = {
  on: boolean;
  starting: boolean;
  error: string | null;
  onToggle: () => void;
};

export type RoomTimerBoard = {
  id: string;
  roomName: string;
  roomCode: string;
  members: RoomTimerMember[];
};

function formatTimer(seconds: number) {
  const hh = String(Math.floor(seconds / 3600)).padStart(2, '0');
  const mm = String(Math.floor((seconds % 3600) / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function elapsedSeconds(iso: string, nowMs: number) {
  const started = new Date(iso).getTime();
  return Math.max(0, Math.floor((nowMs - started) / 1000));
}

export default function RoomLeaderboardCarousel({
  boards,
  compact = false,
  onMemberClick,
  onBoardChange,
  videoForMember,
  onRetryVideo,
  currentUserId,
  selfCamera,
  selfMic,
}: {
  boards: RoomTimerBoard[];
  compact?: boolean;
  onMemberClick?: (member: RoomTimerMember) => void;
  onBoardChange?: (board: RoomTimerBoard, index: number) => void;
  /** Set in the room view, where tiles can show video. */
  videoForMember?: (userId: string) => TileVideo;
  onRetryVideo?: () => void;
  currentUserId?: string | null;
  selfCamera?: SelfMediaToggle;
  selfMic?: SelfMediaToggle;
}) {
  const reduceMotion = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [nowMs, setNowMs] = useState(0);
  const [mounted, setMounted] = useState(false);
  const safeIndex =
    boards.length === 0 ? 0 : Math.min(index, boards.length - 1);
  const current = boards[safeIndex];

  useEffect(() => {
    queueMicrotask(() => {
      setMounted(true);
      setNowMs(Date.now());
    });
    const i = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(i);
  }, []);

  const nextBoard = () => {
    if (boards.length === 0) return;
    const i = Math.min(index, boards.length - 1);
    const next = (i + 1) % boards.length;
    setIndex(next);
    onBoardChange?.(boards[next], next);
  };
  const prevBoard = () => {
    if (boards.length === 0) return;
    const i = Math.min(index, boards.length - 1);
    const next = (i - 1 + boards.length) % boards.length;
    setIndex(next);
    onBoardChange?.(boards[next], next);
  };

  const sortedMembers = useMemo(() => {
    if (!current) return [];
    return [...current.members].sort((a, b) => {
      const aSec = a.active ? elapsedSeconds(a.startedAtIso, nowMs) : 0;
      const bSec = b.active ? elapsedSeconds(b.startedAtIso, nowMs) : 0;
      if (aSec !== bSec) return bSec - aSec;
      return b.todaySeconds - a.todaySeconds;
    });
  }, [current, nowMs]);

  if (!current) return null;

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-border/50 px-2.5 pb-2 pt-2.5">
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold tracking-tight text-foreground [text-wrap:balance]">
            {current.roomName}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <m.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={prevBoard}
            className="flex h-7 w-7 items-center justify-center rounded-full border border-border/60 bg-card/70
              text-muted-foreground transition-colors duration-150 hover:bg-accent/70 hover:text-foreground"
            aria-label="Previous room"
          >
            <ChevronLeft size={13} strokeWidth={1.8} />
          </m.button>
          <m.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={nextBoard}
            className="flex h-7 w-7 items-center justify-center rounded-full border border-border/60 bg-card/70
              text-muted-foreground transition-colors duration-150 hover:bg-accent/70 hover:text-foreground"
            aria-label="Next room"
          >
            <ChevronRight size={13} strokeWidth={1.8} />
          </m.button>
        </div>
      </div>

      <div
        className="min-h-0 flex-1 overflow-visible px-2 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:overflow-y-auto"
        style={{ msOverflowStyle: 'none' }}
      >
        <div className="relative grid grid-cols-2 gap-2 sm:grid-cols-3">
          <AnimatePresence key={current.id} mode="popLayout">
            {sortedMembers.map((member) => {
              const sessionRunning =
                mounted && member.active
                  ? elapsedSeconds(member.startedAtIso, nowMs)
                  : 0;
              const completedTodaySeconds = Math.max(
                0,
                member.todaySeconds ?? 0,
              );
              /** Always show cumulative today time; while active, add current session elapsed to completed baseline. */
              const displaySeconds = member.active
                ? completedTodaySeconds + sessionRunning
                : completedTodaySeconds;
              const video = videoForMember?.(member.id) ?? { state: 'off' };
              const live = video.state === 'live';
              const isSelf = Boolean(
                currentUserId && member.id === currentUserId,
              );
              const selfError =
                isSelf && video.state === 'off' ? selfCamera?.error : null;
              const cardClickable = Boolean(onMemberClick);

              return (
                <m.div
                  key={member.id}
                  layout={reduceMotion ? false : 'position'}
                  tabIndex={cardClickable ? 0 : undefined}
                  aria-label={cardClickable ? `Open ${member.name}` : undefined}
                  initial={{ opacity: 0, y: reduceMotion ? 0 : 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{
                    opacity: 0,
                    scale: reduceMotion ? 1 : 0.96,
                    transition: EXIT,
                  }}
                  transition={{ ...ENTER, layout: MOVE }}
                  whileTap={cardClickable ? { scale: 0.985 } : undefined}
                  onClick={
                    cardClickable ? () => onMemberClick?.(member) : undefined
                  }
                  onKeyDown={
                    cardClickable
                      ? (e) => {
                          if (e.target !== e.currentTarget) return;
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onMemberClick?.(member);
                          }
                        }
                      : undefined
                  }
                  data-member-id={member.id}
                  data-video-state={videoForMember ? video.state : undefined}
                  data-mic={
                    member.mic === undefined
                      ? undefined
                      : member.mic
                        ? 'on'
                        : 'off'
                  }
                  className={
                    'relative flex min-h-[7.5rem] w-full flex-col overflow-hidden rounded-[6px] border border-border/50 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background ' +
                    (cardClickable ? 'cursor-pointer ' : '') +
                    (live
                      ? 'bg-[#161925] ring-1 ring-[#161925]/90'
                      : 'bg-card ring-1 ring-inset ring-black/[0.03] transition-[background-color] duration-150 hover:bg-muted/35 dark:ring-white/[0.045]')
                  }
                >
                  {video.state === 'live' ? (
                    <>
                      <VideoTrackView
                        track={video.track}
                        className="absolute inset-0 h-full w-full object-cover"
                      />
                      <div
                        className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#161925]/92 via-[#161925]/38 to-transparent pt-8 pb-1.5"
                        aria-hidden
                      />
                      <div className="pointer-events-none absolute inset-x-0 bottom-1.5 px-2 text-center">
                        <p className="truncate text-[10.5px] font-medium text-white drop-shadow-sm">
                          {member.name}
                        </p>
                        <p className="tabular-nums text-[11px] font-semibold tracking-tight text-white/95 drop-shadow">
                          {formatTimer(displaySeconds)}
                        </p>
                      </div>
                      {video.weak ? (
                        <span className="pointer-events-none absolute bottom-10 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-amber-500/90 px-1.5 py-0.5 text-[9px] font-medium text-black">
                          Weak connection
                        </span>
                      ) : null}
                    </>
                  ) : (
                    <div className="flex flex-col items-center justify-center px-2 py-2">
                      <AvatarWithFallback
                        name={member.name}
                        src={member.image}
                        initials={member.initials}
                        className={
                          (compact ? 'h-9 w-9' : 'h-10 w-10') +
                          ' rounded-full [outline:1px_solid_rgba(0,0,0,0.08)]' +
                          (video.state === 'connecting' ? ' animate-pulse' : '')
                        }
                        fallbackClassName="rounded-full bg-muted text-[11px] font-semibold text-foreground"
                      />
                      <p className="mt-1 max-w-full truncate text-[10.5px] font-medium text-foreground/90">
                        {member.name}
                      </p>
                      <p className="tabular-nums text-[12px] font-semibold tracking-tight text-foreground">
                        {formatTimer(displaySeconds)}
                      </p>
                      {video.state === 'connecting' ? (
                        <p className="mt-0.5 animate-pulse text-[10px] text-muted-foreground">
                          Connecting video…
                        </p>
                      ) : null}
                      {video.state === 'error' ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRetryVideo?.();
                          }}
                          className="mt-1 rounded-md border border-border/70 px-2 py-0.5 text-[10px] font-medium text-foreground hover:bg-accent/60"
                        >
                          Video failed · Retry
                        </button>
                      ) : null}
                      {selfError ? (
                        <p className="mt-1 line-clamp-2 text-center text-[10px] text-rose-600">
                          {selfError}
                        </p>
                      ) : null}
                    </div>
                  )}

                  {member.online !== undefined ? (
                    <span
                      className={
                        'absolute left-1.5 top-1.5 h-2 w-2 rounded-full ring-2 ring-card ' +
                        (member.online
                          ? 'bg-emerald-500'
                          : 'bg-muted-foreground/30')
                      }
                      title={member.online ? 'In the room' : 'Not in the room'}
                      data-online={member.online}
                    />
                  ) : null}

                  {!isSelf && member.mic ? (
                    <span
                      className="absolute right-1.5 top-1.5 z-20 flex h-5 w-5 items-center justify-center rounded-full bg-[#161925]/58 text-white"
                      title="Microphone on"
                    >
                      <Mic
                        size={11}
                        strokeWidth={2}
                        aria-label="Microphone on"
                      />
                    </span>
                  ) : null}

                  {isSelf && (selfCamera || selfMic) ? (
                    <div className="absolute right-1 top-1 z-20 flex flex-col gap-1 sm:flex-row">
                      {selfCamera ? (
                        <m.button
                          type="button"
                          whileTap={{ scale: 0.95 }}
                          disabled={selfCamera.starting}
                          onClick={(e) => {
                            e.stopPropagation();
                            selfCamera.onToggle();
                          }}
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/22 bg-[#161925]/58 sm:h-8 sm:w-8 text-white shadow-md backdrop-blur-sm transition-colors hover:bg-[#161925]/72 disabled:opacity-60"
                          aria-label={
                            selfCamera.on ? 'Turn camera off' : 'Turn camera on'
                          }
                          title={
                            selfCamera.on
                              ? 'Camera on — click to turn off'
                              : 'Camera off — click to turn on'
                          }
                        >
                          {selfCamera.starting ? (
                            <span className="h-3.5 w-3.5 animate-pulse rounded-full bg-white/70" />
                          ) : selfCamera.on ? (
                            <Video size={15} strokeWidth={1.85} />
                          ) : (
                            <VideoOff size={15} strokeWidth={1.85} />
                          )}
                        </m.button>
                      ) : null}
                      {selfMic ? (
                        <m.button
                          type="button"
                          whileTap={{ scale: 0.95 }}
                          disabled={selfMic.starting}
                          onClick={(e) => {
                            e.stopPropagation();
                            selfMic.onToggle();
                          }}
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/22 bg-[#161925]/58 sm:h-8 sm:w-8 text-white shadow-md backdrop-blur-sm transition-colors hover:bg-[#161925]/72 disabled:opacity-60"
                          aria-label={
                            selfMic.on
                              ? 'Turn microphone off'
                              : 'Turn microphone on'
                          }
                          title={
                            selfMic.on
                              ? 'Microphone on — click to turn off'
                              : 'Microphone off — click to turn on'
                          }
                        >
                          {selfMic.starting ? (
                            <span className="h-3.5 w-3.5 animate-pulse rounded-full bg-white/70" />
                          ) : selfMic.on ? (
                            <Mic size={15} strokeWidth={1.85} />
                          ) : (
                            <MicOff size={15} strokeWidth={1.85} />
                          )}
                        </m.button>
                      ) : null}
                    </div>
                  ) : null}
                </m.div>
              );
            })}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

// — Rotating mini leaderboards; optional live video tiles + per-room camera toggle (room view).
