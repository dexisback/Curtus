'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, m } from 'motion/react';
import { Ban, MoreVertical, UserMinus, UserPlus, X } from 'lucide-react';
import {
  formatMinutesClock,
  formatMinutesCompact,
} from '@/lib/study-time-format';

const EASE_OUT: readonly [number, number, number, number] = [0, 0, 0.58, 1];
const EASE_IN: readonly [number, number, number, number] = [0.42, 0, 1, 1];

export type ProfileModalUser = {
  id: string;
  name: string;
  initials: string;
  rank: number;
  hours: number;
  accentColor?: string;
};

type ProfileModalProps = {
  user: ProfileModalUser;
  onExited: () => void;
  viewerIsHost?: boolean;
};

type ActivityDay = {
  date: string;
  totalMinutes: number;
};

function weekdayLabel(isoDate: string): string {
  return new Date(`${isoDate}T12:00:00Z`).toLocaleDateString(undefined, {
    weekday: 'short',
  });
}

function shortDateLabel(isoDate: string): string {
  return new Date(`${isoDate}T12:00:00Z`).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

function ActivityCalendarShell({ userId }: { userId: string }) {
  const [days, setDays] = useState<ActivityDay[]>([]);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/users/${userId}/activity`, {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = (await res.json()) as { days?: ActivityDay[] };
        if (cancelled) return;
        const nextDays = data.days ?? [];
        setDays(nextDays);
        setSelectedDate(
          (prev) => prev ?? nextDays[nextDays.length - 1]?.date ?? null,
        );
      } finally {
        // Safe unconditionally: setting state after unmount is a no-op in React 18+.
        setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const maxMinutes = Math.max(1, ...days.map((d) => d.totalMinutes));
  const selected = days.find((d) => d.date === selectedDate) ?? null;

  const weekdayHeaders = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  return (
    <div className="flex flex-col gap-2">
      <p className="text-center text-balance text-[10.5px] font-medium text-muted-foreground">
        Study activity (last 35 days)
      </p>
      <div className="mx-auto w-full max-w-[280px]">
        <div className="mb-1 grid w-full grid-cols-7 gap-[3px]">
          {weekdayHeaders.map((label) => (
            <span
              key={label}
              className="text-center text-[9px] text-muted-foreground"
            >
              {label}
            </span>
          ))}
        </div>
        <div className="grid w-full grid-cols-7 gap-[3px]">
          {loading &&
            Array.from({ length: 35 }, (_, i) => (
              <div
                key={`loading-${i}`}
                className="aspect-square animate-pulse rounded-[3px] border border-border/30 bg-muted/40"
              />
            ))}
          {!loading &&
            days.map((day) => {
              const intensity = day.totalMinutes / maxMinutes;
              const opacity = Math.max(0.12, Math.min(0.95, intensity));
              const selectedCell = selectedDate === day.date;
              return (
                <button
                  key={day.date}
                  type="button"
                  onClick={() => setSelectedDate(day.date)}
                  title={`${shortDateLabel(day.date)} - ${formatMinutesClock(day.totalMinutes)}`}
                  className={
                    'aspect-square rounded-[3px] border bg-cta/90 transition-[transform,opacity,border-color] duration-150 hover:scale-[1.03] ' +
                    (selectedCell
                      ? 'border-foreground/55 shadow-[0_0_0_1px_rgba(0,0,0,0.08)]'
                      : 'border-border/35')
                  }
                  style={{ opacity }}
                />
              );
            })}
        </div>
        <div className="mt-2 rounded-md border border-border/50 bg-background/70 px-2 py-1.5 text-[10px] text-foreground/85">
          {selected
            ? `${weekdayLabel(selected.date)}, ${shortDateLabel(selected.date)} · ${formatMinutesCompact(selected.totalMinutes)} (${formatMinutesClock(selected.totalMinutes)})`
            : 'No activity selected'}
        </div>
      </div>
    </div>
  );
}

export default function ProfileModal({
  user,
  onExited,
  viewerIsHost = false,
}: ProfileModalProps) {
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();

  const requestClose = useCallback(() => {
    setOpen(false);
    setMenuOpen(false);
  }, []);

  useEffect(() => {
    queueMicrotask(() => setMounted(true));
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') requestClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, requestClose]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    if (menuOpen) document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [menuOpen]);

  const onBackdrop = useCallback(
    (e: React.MouseEvent) => {
      if (e.target === e.currentTarget) requestClose();
    },
    [requestClose],
  );

  if (!mounted) return null;

  const accent = user.accentColor ?? 'oklch(0.62 0.06 75)';

  return createPortal(
    <AnimatePresence
      initial={false}
      onExitComplete={() => {
        onExited();
      }}
    >
      {open && (
        <m.div
          key="profile-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={descId}
          className="fixed inset-0 z-[200] flex max-h-[100dvh] items-end justify-center overflow-y-auto overflow-x-hidden p-4 sm:items-center sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.2, ease: EASE_IN } }}
          onClick={onBackdrop}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget) return;
            if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              requestClose();
            }
          }}
        >
          <div
            className="absolute inset-0 bg-background/20 dark:bg-background/30"
            style={{
              backdropFilter: 'blur(10px) saturate(1.15)',
              WebkitBackdropFilter: 'blur(10px) saturate(1.15)',
            }}
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse 65% 55% at 50% 42%, rgb(22 25 37 / 0.16) 0%, rgb(22 25 37 / 0.04) 45%, transparent 70%)',
            }}
          />

          <m.div
            className="relative z-10 my-auto w-full max-w-md sm:my-0"
            initial={{ opacity: 0, y: 10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.25, ease: EASE_OUT }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="shadow-float max-h-[min(88vh,640px)] overflow-hidden rounded-2xl border border-border/40 bg-card/98 ring-1 ring-inset ring-black/[0.038] dark:border-border/50 dark:bg-card/96 dark:ring-white/[0.065]
                dark:shadow-[0_2px_4px_rgb(0_0_0/0.3),0_22px_56px_rgb(0_0_0/0.34),inset_0_1px_0_rgb(255_255_255/0.05)]"
            >
              <div className="max-h-[inherit] overflow-y-auto">
                <div className="flex items-start justify-between gap-2 border-b border-border/50 p-3 sm:p-4">
                  <div className="flex min-w-0 flex-1 gap-3">
                    <div
                      className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl text-sm font-semibold text-white
                        [outline:1px_solid_rgba(0,0,0,0.1)] dark:[outline:1px_solid_rgba(255,255,255,0.1)]"
                      style={{ background: accent }}
                    >
                      {user.initials}
                    </div>
                    <div className="min-w-0 pt-0.5">
                      <h2
                        id={titleId}
                        className="text-balance text-base font-semibold leading-tight tracking-tight text-foreground"
                      >
                        {user.name}
                      </h2>
                      <p
                        id={descId}
                        className="mt-0.5 text-pretty text-[11px] text-muted-foreground"
                      >
                        Rank #{user.rank} · {user.hours.toFixed(1)}h this week
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <div className="hidden flex-col gap-1.5 sm:flex sm:flex-row sm:items-center">
                      <m.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        className="rounded-lg border border-border/70 bg-card/80 px-2.5 py-1.5 text-[10.5px] font-medium
                          text-foreground/90 transition-colors duration-150 hover:bg-accent/70"
                        onClick={() => {}}
                      >
                        Ping
                      </m.button>
                      <m.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        className="rounded-lg border border-border/70 bg-card/80 px-2.5 py-1.5 text-[10.5px] font-medium
                          text-foreground/90 transition-colors duration-150 hover:bg-accent/70"
                        onClick={() => {}}
                      >
                        View more
                      </m.button>
                    </div>
                    <div className="relative" ref={menuRef}>
                      <m.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        aria-expanded={menuOpen}
                        aria-haspopup="true"
                        className="flex h-8 w-8 items-center justify-center rounded-full border border-border/60
                          bg-card/80 text-foreground/80 transition-colors duration-150 hover:bg-accent/70
                          focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring/50"
                        onClick={() => setMenuOpen((v) => !v)}
                      >
                        <MoreVertical size={16} strokeWidth={1.75} />
                      </m.button>
                      {menuOpen && (
                        <div
                          className="absolute right-0 z-20 mt-1.5 w-[11.5rem] overflow-hidden rounded-xl border border-border/60
                            bg-popover/98 p-1 shadow-lg backdrop-blur-sm"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <MenuItemRow
                            icon={UserPlus}
                            label="Send friend request"
                            onClick={() => setMenuOpen(false)}
                          />
                          {viewerIsHost && (
                            <MenuItemRow
                              icon={UserMinus}
                              label="Kick from room"
                              onClick={() => setMenuOpen(false)}
                              className="text-destructive/95"
                            />
                          )}
                          <MenuItemRow
                            icon={Ban}
                            label="Block"
                            onClick={() => setMenuOpen(false)}
                            className="text-destructive/95"
                          />
                        </div>
                      )}
                    </div>
                    <m.button
                      type="button"
                      whileTap={{ scale: 0.96 }}
                      aria-label="Close profile"
                      className="flex h-8 w-8 items-center justify-center rounded-full border border-transparent
                        text-muted-foreground transition-colors duration-150 hover:border-border/60 hover:bg-muted/60 hover:text-foreground
                        focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring/50"
                      onClick={requestClose}
                    >
                      <X size={16} strokeWidth={1.75} />
                    </m.button>
                  </div>
                </div>
                <div className="flex flex-col gap-2 p-2 sm:hidden">
                  <div className="flex gap-1.5">
                    <m.button
                      type="button"
                      whileTap={{ scale: 0.96 }}
                      className="flex-1 rounded-lg border border-border/70 bg-card/80 py-1.5 text-center text-[10.5px] font-medium
                        text-foreground/90"
                      onClick={() => {}}
                    >
                      Ping
                    </m.button>
                    <m.button
                      type="button"
                      whileTap={{ scale: 0.96 }}
                      className="flex-1 rounded-lg border border-border/70 bg-card/80 py-1.5 text-center text-[10.5px] font-medium
                        text-foreground/90"
                      onClick={() => {}}
                    >
                      View more
                    </m.button>
                  </div>
                </div>
                <div className="border-t border-border/50 p-3 sm:p-4">
                  <ActivityCalendarShell userId={user.id} />
                </div>
              </div>
            </div>
          </m.div>
        </m.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

function MenuItemRow({
  icon: Icon,
  label,
  onClick,
  className = '',
}: {
  icon: React.ComponentType<{
    size?: number;
    className?: string;
    strokeWidth?: number;
  }>;
  label: string;
  onClick: () => void;
  className?: string;
}) {
  return (
    <m.button
      type="button"
      whileTap={{ scale: 0.98 }}
      className={
        'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-foreground/90 ' +
        'hover:bg-accent/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring/40 ' +
        className
      }
      onClick={onClick}
    >
      <Icon size={13} className="shrink-0 opacity-80" strokeWidth={1.6} />
      {label}
    </m.button>
  );
}

// — profile-modal.tsx: Portal modal for a leaderboard user — activity shell, friend/block/kick actions when allowed.
