'use client';

import type { ReactNode } from 'react';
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
import { useNowSeconds } from '@/hooks/use-now-seconds';
import { formatClock } from '@/lib/study-time-format';
import { ENTER, EXIT, MOVE } from '@/lib/ui-motion';

export type RoomTimerMember = {
  id: string;
  name: string;
  image?: string | null;
  initials: string;
  active: boolean;
  startedAtIso: string;
  todaySeconds: number;
  /** In the room right now. Only known for the room you're in. */
  online?: boolean;
  /** Microphone on. Only known for the room you're in. */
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

const BOARD_BUTTON =
  'flex h-7 w-7 items-center justify-center rounded-full border border-border/60 bg-card/70 text-muted-foreground transition-colors duration-150 hover:bg-accent/70 hover:text-foreground';

const SELF_BUTTON =
  'flex h-7 w-7 items-center justify-center rounded-lg border border-white/22 bg-[#161925]/58 sm:h-8 sm:w-8 text-white shadow-md backdrop-blur-sm transition-colors hover:bg-[#161925]/72 disabled:opacity-60';

/** Today's time, counting up while the member is studying. */
function MemberClock({ member }: { member: RoomTimerMember }) {
  const nowSeconds = useNowSeconds(member.active);
  const completed = Math.max(0, member.todaySeconds);
  if (!member.active || nowSeconds === 0) return formatClock(completed);
  const startedMs = Date.parse(member.startedAtIso);
  const running = Math.max(
    0,
    Math.floor((nowSeconds * 1000 - startedMs) / 1000),
  );
  return formatClock(completed + running);
}

/** Room page: tiles share the space, centered while they fit. */
function stageColumns(count: number) {
  if (count <= 1) return 'mx-auto w-full max-w-2xl grid-cols-1';
  if (count <= 4) return 'mx-auto w-full max-w-5xl grid-cols-2';
  return 'mx-auto w-full max-w-5xl grid-cols-2 xl:grid-cols-3';
}

/** Longest-running session first, then most time today. */
function byStudyTime(a: RoomTimerMember, b: RoomTimerMember) {
  if (a.active !== b.active) return a.active ? -1 : 1;
  if (a.active && a.startedAtIso !== b.startedAtIso) {
    return Date.parse(a.startedAtIso) - Date.parse(b.startedAtIso);
  }
  return b.todaySeconds - a.todaySeconds;
}

function SelfMediaButton({
  toggle,
  label,
  onIcon,
  offIcon,
}: {
  toggle: SelfMediaToggle;
  label: 'camera' | 'microphone';
  onIcon: ReactNode;
  offIcon: ReactNode;
}) {
  const name = label === 'camera' ? 'Camera' : 'Microphone';
  return (
    <m.button
      type="button"
      whileTap={{ scale: 0.95 }}
      disabled={toggle.starting}
      onClick={(e) => {
        e.stopPropagation();
        toggle.onToggle();
      }}
      className={SELF_BUTTON}
      aria-label={toggle.on ? `Turn ${label} off` : `Turn ${label} on`}
      title={
        toggle.on
          ? `${name} on — click to turn off`
          : `${name} off — click to turn on`
      }
    >
      {toggle.starting ? (
        <span className="h-3.5 w-3.5 animate-pulse rounded-full bg-white/70" />
      ) : toggle.on ? (
        onIcon
      ) : (
        offIcon
      )}
    </m.button>
  );
}

function LiveTileContent({
  member,
  video,
  stage,
}: {
  member: RoomTimerMember;
  video: Extract<TileVideo, { state: 'live' }>;
  stage: boolean;
}) {
  return (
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
        <p
          className={
            'truncate font-medium text-white drop-shadow-sm ' +
            (stage ? 'text-[11.5px] sm:text-[12.5px]' : 'text-[10.5px]')
          }
        >
          {member.name}
        </p>
        <p
          className={
            'tabular-nums font-semibold tracking-tight text-white/95 drop-shadow ' +
            (stage ? 'text-[12.5px] sm:text-[14px]' : 'text-[11px]')
          }
        >
          <MemberClock member={member} />
        </p>
      </div>
      {video.weak ? (
        <span className="pointer-events-none absolute bottom-10 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-amber-500/90 px-1.5 py-0.5 text-[9px] font-medium text-black">
          Weak connection
        </span>
      ) : null}
    </>
  );
}

function AvatarTileContent({
  member,
  video,
  compact,
  stage,
  selfError,
  onRetryVideo,
}: {
  member: RoomTimerMember;
  video: TileVideo;
  compact: boolean;
  stage: boolean;
  selfError: string | null;
  onRetryVideo?: () => void;
}) {
  const avatarSize = stage
    ? 'h-12 w-12 sm:h-16 sm:w-16'
    : compact
      ? 'h-9 w-9'
      : 'h-10 w-10';
  return (
    <div
      className={
        'flex flex-col items-center justify-center px-2 py-2' +
        (stage ? ' flex-1' : '')
      }
    >
      <AvatarWithFallback
        name={member.name}
        src={member.image}
        initials={member.initials}
        className={
          avatarSize +
          ' rounded-full [outline:1px_solid_rgba(0,0,0,0.08)]' +
          (video.state === 'connecting' ? ' animate-pulse' : '')
        }
        fallbackClassName="rounded-full bg-muted text-[11px] font-semibold text-foreground"
      />
      <p
        className={
          'max-w-full truncate font-medium text-foreground/90 ' +
          (stage ? 'mt-2 text-[11.5px] sm:text-[12.5px]' : 'mt-1 text-[10.5px]')
        }
      >
        {member.name}
      </p>
      <p
        className={
          'tabular-nums font-semibold tracking-tight text-foreground ' +
          (stage ? 'text-[13px] sm:text-[15px]' : 'text-[12px]')
        }
      >
        <MemberClock member={member} />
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
  );
}

export default function RoomLeaderboardCarousel({
  boards,
  boardId,
  compact = false,
  stage = false,
  onMemberClick,
  onBoardChange,
  videoForMember,
  onRetryVideo,
  currentUserId,
  selfCamera,
  selfMic,
}: {
  boards: RoomTimerBoard[];
  boardId: string;
  compact?: boolean;
  /** Room page: no header of its own, tiles fill the space. */
  stage?: boolean;
  onMemberClick?: (member: RoomTimerMember) => void;
  onBoardChange: (board: RoomTimerBoard) => void;
  videoForMember: (userId: string) => TileVideo;
  onRetryVideo?: () => void;
  currentUserId?: string | null;
  selfCamera?: SelfMediaToggle;
  selfMic?: SelfMediaToggle;
}) {
  const reduceMotion = useReducedMotion();
  const safeIndex = Math.max(
    0,
    boards.findIndex((board) => board.id === boardId),
  );
  const current = boards[safeIndex];

  if (!current) return null;

  const showBoard = (step: number) => {
    onBoardChange(boards[(safeIndex + step + boards.length) % boards.length]);
  };
  const sortedMembers = [...current.members].sort(byStudyTime);
  const cardClickable = Boolean(onMemberClick);

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      {stage ? null : (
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
              onClick={() => showBoard(-1)}
              className={BOARD_BUTTON}
              aria-label="Previous room"
            >
              <ChevronLeft size={13} strokeWidth={1.8} />
            </m.button>
            <m.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={() => showBoard(1)}
              className={BOARD_BUTTON}
              aria-label="Next room"
            >
              <ChevronRight size={13} strokeWidth={1.8} />
            </m.button>
          </div>
        </div>
      )}

      <div
        className={
          'min-h-0 flex-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ' +
          (stage
            ? 'flex flex-col lg:overflow-y-auto'
            : 'overflow-visible px-2 py-2 md:overflow-y-auto')
        }
        style={{ msOverflowStyle: 'none' }}
      >
        <div
          className={
            'relative grid ' +
            (stage
              ? 'my-auto gap-3 ' + stageColumns(sortedMembers.length)
              : 'grid-cols-2 gap-2 sm:grid-cols-3')
          }
        >
          <AnimatePresence key={current.id} mode="popLayout">
            {sortedMembers.map((member) => {
              const video = videoForMember(member.id);
              const isSelf = Boolean(
                currentUserId && member.id === currentUserId,
              );
              const selfError =
                isSelf && video.state === 'off'
                  ? (selfCamera?.error ?? null)
                  : null;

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
                  data-video-state={video.state}
                  data-mic={
                    member.mic === undefined
                      ? undefined
                      : member.mic
                        ? 'on'
                        : 'off'
                  }
                  className={
                    'relative flex w-full flex-col overflow-hidden border border-border/50 text-left outline-none ' +
                    (stage
                      ? 'aspect-[4/3] rounded-[10px] sm:aspect-video '
                      : 'min-h-[7.5rem] rounded-[6px] ') +
                    'focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background ' +
                    (cardClickable ? 'cursor-pointer ' : '') +
                    (video.state === 'live'
                      ? 'bg-[#161925] ring-1 ring-[#161925]/90 dark:bg-[#0a0a0b] dark:ring-white/10'
                      : 'bg-card ring-1 ring-inset ring-black/[0.03] transition-[background-color] duration-150 hover:bg-muted/35 dark:ring-white/[0.045]')
                  }
                >
                  {video.state === 'live' ? (
                    <LiveTileContent
                      member={member}
                      video={video}
                      stage={stage}
                    />
                  ) : (
                    <AvatarTileContent
                      member={member}
                      video={video}
                      compact={compact}
                      stage={stage}
                      selfError={selfError}
                      onRetryVideo={onRetryVideo}
                    />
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
                        <SelfMediaButton
                          toggle={selfCamera}
                          label="camera"
                          onIcon={<Video size={15} strokeWidth={1.85} />}
                          offIcon={<VideoOff size={15} strokeWidth={1.85} />}
                        />
                      ) : null}
                      {selfMic ? (
                        <SelfMediaButton
                          toggle={selfMic}
                          label="microphone"
                          onIcon={<Mic size={15} strokeWidth={1.85} />}
                          offIcon={<MicOff size={15} strokeWidth={1.85} />}
                        />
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
