'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { ENTER, EXIT, QUICK } from '@/lib/ui-motion';
import {
  ChevronDown,
  DoorOpen,
  LogOut,
  Mic,
  MicOff,
  Video,
  VideoOff,
} from 'lucide-react';
import { useStudyTimer } from '@/components/study-timer-provider';
import { formatClock } from '@/lib/study-time-format';
import { computeSelfTimerTotalSeconds } from '@/lib/timer-sync';
import { useActiveRoom } from './active-room-provider';

const MEDIA_BUTTON =
  'flex h-10 w-7 shrink-0 items-center justify-center transition-colors hover:bg-muted/60 disabled:opacity-50';

const ITEM =
  'flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs text-foreground/85 transition-colors hover:bg-accent/70';

/** Navbar reminder that you're still in a room, from any page. */
export default function ActiveRoomPill() {
  const {
    room,
    status,
    cameraOn,
    cameraStarting,
    toggleCamera,
    micOn,
    micStarting,
    toggleMic,
    exit,
  } = useActiveRoom();
  const timer = useStudyTimer();
  const reduceMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
      if (e.type === 'mousedown' && ref.current?.contains(e.target as Node)) {
        return;
      }
      setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  let dot = 'bg-muted-foreground/50';
  let label = 'In room';
  if (status === 'replaced') {
    label = 'In another tab';
  } else if (status !== 'live') {
    dot = 'bg-amber-500 animate-pulse';
    label = status === 'reconnecting' ? 'Reconnecting…' : 'Joining…';
  } else if (timer.active) {
    dot = 'bg-emerald-500 motion-safe:animate-pulse';
    label = formatClock(computeSelfTimerTotalSeconds(timer));
  }

  const offset = reduceMotion ? 0 : -8;

  return (
    <AnimatePresence initial={false}>
      {room ? (
        <m.div
          key="active-room"
          ref={ref}
          initial={{ opacity: 0, y: offset }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: offset, transition: EXIT }}
          transition={ENTER}
          className="relative flex min-w-0 items-center rounded-xl bg-muted/40"
          data-testid="active-room-pill"
        >
          <Link
            href={`/room/${room.code}`}
            className="flex h-10 min-w-0 items-center gap-1.5 rounded-l-xl pl-2.5 pr-1 text-[11px] font-semibold text-foreground transition-colors hover:bg-muted/60"
            aria-label={`Go to ${room.name}`}
          >
            <span className={'h-2 w-2 shrink-0 rounded-full ' + dot} />
            <span className="hidden whitespace-nowrap tabular-nums min-[420px]:inline">
              {label}
            </span>
            <span className="hidden max-w-[8rem] truncate font-medium text-muted-foreground md:inline">
              · {room.name}
            </span>
          </Link>
          <button
            type="button"
            onClick={toggleCamera}
            disabled={cameraStarting}
            className={
              MEDIA_BUTTON +
              (cameraOn ? ' text-foreground' : ' text-muted-foreground')
            }
            aria-label={cameraOn ? 'Turn camera off' : 'Turn camera on'}
            title={cameraOn ? 'Turn camera off' : 'Turn camera on'}
          >
            {cameraOn ? (
              <Video size={14} strokeWidth={1.8} />
            ) : (
              <VideoOff size={14} strokeWidth={1.8} />
            )}
          </button>
          <button
            type="button"
            onClick={toggleMic}
            disabled={micStarting}
            className={
              MEDIA_BUTTON +
              (micOn ? ' text-foreground' : ' text-muted-foreground')
            }
            aria-label={micOn ? 'Turn microphone off' : 'Turn microphone on'}
            title={micOn ? 'Turn microphone off' : 'Turn microphone on'}
          >
            {micOn ? (
              <Mic size={14} strokeWidth={1.8} />
            ) : (
              <MicOff size={14} strokeWidth={1.8} />
            )}
          </button>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-label="Room menu"
            className="flex h-10 w-7 items-center justify-center rounded-r-xl text-muted-foreground transition-colors hover:bg-muted/60"
          >
            <ChevronDown size={13} strokeWidth={1.8} />
          </button>

          <AnimatePresence>
            {open ? (
              <m.div
                initial={{ opacity: 0, y: -4, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, pointerEvents: 'none', transition: EXIT }}
                transition={QUICK}
                className="shadow-float absolute right-0 top-full z-[150] mt-1.5 w-48 origin-top-right rounded-xl border border-border/60 bg-popover p-1"
              >
                <p className="truncate px-2.5 py-1.5 text-[11px] font-semibold text-foreground">
                  {room.name}
                </p>
                <Link
                  href={`/room/${room.code}`}
                  onClick={() => setOpen(false)}
                  className={ITEM}
                >
                  <DoorOpen size={14} strokeWidth={1.6} />
                  Go to room
                </Link>
                <button
                  type="button"
                  className={ITEM}
                  onClick={() => {
                    setOpen(false);
                    exit();
                  }}
                >
                  <LogOut size={14} strokeWidth={1.6} />
                  Exit room
                </button>
              </m.div>
            ) : null}
          </AnimatePresence>
        </m.div>
      ) : null}
    </AnimatePresence>
  );
}
