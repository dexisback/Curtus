'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { EXIT, QUICK } from '@/lib/ui-motion';
import { LogOut, MoreHorizontal, Settings } from 'lucide-react';

/** Overflow menu: settings for the host, leaving for everyone else. */
export default function RoomMenu({
  isHost,
  busy,
  onOpenSettings,
  onLeave,
}: {
  isHost: boolean;
  busy: boolean;
  onOpenSettings: () => void;
  onLeave: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
      if (e.type === 'mousedown' && ref.current?.contains(e.target as Node)) {
        return;
      }
      setOpen(false);
      setConfirming(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  const itemClass =
    'flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs transition-colors hover:bg-accent/70 disabled:opacity-50';

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          setConfirming(false);
        }}
        aria-expanded={open}
        aria-label="More room actions"
        className="flex h-9 w-9 items-center justify-center rounded-lg border border-border/60 bg-card/80 text-foreground/90 transition-colors hover:bg-accent/60"
      >
        <MoreHorizontal size={16} strokeWidth={1.75} />
      </button>
      <AnimatePresence>
        {open ? (
          <m.div
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, pointerEvents: 'none', transition: EXIT }}
            transition={QUICK}
            className="shadow-float absolute right-0 z-40 mt-1.5 w-56 origin-top-right rounded-xl border border-border/60 bg-popover p-1"
          >
            {isHost ? (
              <button
                type="button"
                className={itemClass + ' text-foreground'}
                onClick={() => {
                  setOpen(false);
                  onOpenSettings();
                }}
              >
                <Settings size={14} strokeWidth={1.6} />
                Room settings
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                className={itemClass + ' text-destructive'}
                onClick={() => {
                  if (confirming) onLeave();
                  else setConfirming(true);
                }}
              >
                <LogOut size={14} strokeWidth={1.6} />
                {confirming
                  ? 'Click again to leave for good'
                  : 'Leave room permanently'}
              </button>
            )}
          </m.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
