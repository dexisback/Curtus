'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, m } from 'motion/react';
import { ENTER, EXIT, QUICK } from '@/lib/ui-motion';
import { useStudyTimer } from '@/components/study-timer-provider';

const ONE_HOUR_SECONDS = 60 * 60;
const RESPONSE_WINDOW_SECONDS = 120;

type Props = {
  /** Seconds into a single running session before prompting. Default: 3600 (1h). */
  promptAfterSeconds?: number;
  /** Time allowed to confirm before auto-stopping. Default: 120. */
  responseWindowSeconds?: number;
};

export default function StudyTimerInactivityGuard({
  promptAfterSeconds = ONE_HOUR_SECONDS,
  responseWindowSeconds = RESPONSE_WINDOW_SECONDS,
}: Props) {
  const { active, startedAtMs, busy, toggle } = useStudyTimer();

  const [open, setOpen] = useState(false);
  const [deadlineMs, setDeadlineMs] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Tracks the next elapsed-second threshold at which we should prompt.
  const nextPromptAtSecondsRef = useRef<number>(promptAfterSeconds);
  const autoStopFiredRef = useRef(false);
  const promptedAtRef = useRef(0);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const confirmRef = useRef(() => {});

  // When timer stops, reset schedule (avoid redundant setState).
  useEffect(() => {
    if (active) return;
    nextPromptAtSecondsRef.current = promptAfterSeconds;
    autoStopFiredRef.current = false;
    queueMicrotask(() => {
      setOpen(false);
      setDeadlineMs(null);
    });
  }, [active, promptAfterSeconds]);

  // Open the prompt when the session reaches the next threshold. Checks the
  // wall clock each second without re-rendering, so sleep can't delay it.
  useEffect(() => {
    if (!active || startedAtMs === null || open) return;
    const id = setInterval(() => {
      const now = Date.now();
      if (now - startedAtMs < nextPromptAtSecondsRef.current * 1000) return;
      autoStopFiredRef.current = false;
      promptedAtRef.current = now;
      setOpen(true);
      setNowMs(now);
      setDeadlineMs(now + responseWindowSeconds * 1000);
    }, 1000);
    return () => clearInterval(id);
  }, [active, startedAtMs, open, responseWindowSeconds]);

  // Tick while open for countdown.
  useEffect(() => {
    if (!open) return;
    const id = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(id);
  }, [open]);

  const remainingSeconds = useMemo(() => {
    if (!open || deadlineMs === null) return null;
    return Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000));
  }, [deadlineMs, nowMs, open]);

  // Auto-stop after deadline.
  useEffect(() => {
    if (!open) return;
    if (!active) return;
    if (deadlineMs === null) return;
    if (autoStopFiredRef.current) return;
    if (nowMs < deadlineMs) return;

    autoStopFiredRef.current = true;

    // Close prompt without setState-in-effect lint: schedule via microtask.
    queueMicrotask(() => {
      setOpen(false);
      setDeadlineMs(null);
    });

    void (async () => {
      try {
        // nobody answered, so stop counting from when we asked
        await toggle({ endedAtMs: promptedAtRef.current });
      } catch {
        // ignore
      }
    })();
  }, [active, deadlineMs, nowMs, open, toggle]);

  const scheduleNextPrompt = () => {
    const current =
      startedAtMs === null
        ? 0
        : Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000));
    const nextMultiple =
      (Math.floor(current / promptAfterSeconds) + 1) * promptAfterSeconds;
    nextPromptAtSecondsRef.current = Math.max(nextMultiple, current + 1);
  };

  const dismiss = () => {
    scheduleNextPrompt();
    setOpen(false);
    setDeadlineMs(null);
  };

  const confirmStillWorking = () => {
    dismiss();
    channelRef.current?.postMessage('confirmed');
  };

  useEffect(() => {
    confirmRef.current = dismiss;
  });

  // answering in one tab answers for all of them
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel('curtus:timer-guard');
    channel.onmessage = () => confirmRef.current();
    channelRef.current = channel;
    return () => {
      channelRef.current = null;
      channel.close();
    };
  }, []);

  const stopNow = async () => {
    scheduleNextPrompt();
    setOpen(false);
    setDeadlineMs(null);
    autoStopFiredRef.current = true;
    if (active) await toggle();
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <m.div
          key="study-timer-guard"
          className="fixed inset-0 z-[160] flex items-end justify-center p-4 sm:items-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, pointerEvents: 'none', transition: EXIT }}
          transition={QUICK}
        >
          <div
            className="absolute inset-0 bg-black/35 backdrop-blur-[2px]"
            aria-hidden
          />

          <m.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="study-timer-guard-title"
            initial={{ opacity: 0, y: 8, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.985, transition: EXIT }}
            transition={ENTER}
            className="relative z-10 w-full max-w-md overflow-hidden rounded-2xl border border-border/40 bg-card/96 shadow-[0_2px_8px_rgb(0_0_0/0.18),0_20px_50px_rgb(0_0_0/0.22)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-border/50">
              <h2
                id="study-timer-guard-title"
                className="text-[14px] font-semibold tracking-tight text-foreground"
              >
                Still studying?
              </h2>
              <p className="mt-1 text-[12px] text-muted-foreground">
                Your timer has been running for over 1 hour. Confirm you’re
                still working to keep it going.
              </p>
            </div>

            <div className="px-5 py-4">
              <p className="text-[12px] text-muted-foreground">
                Auto-stopping in{' '}
                <span className="font-medium text-foreground tabular-nums">
                  {remainingSeconds ?? responseWindowSeconds}s
                </span>
              </p>

              <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  className="h-10 rounded-lg border border-border/60 bg-background/80 px-4 text-sm font-medium text-foreground transition-colors hover:bg-accent/70 disabled:opacity-60"
                  disabled={busy}
                  onClick={() => void stopNow()}
                >
                  Stop timer
                </button>
                <button
                  type="button"
                  className="h-10 rounded-lg bg-foreground px-4 text-sm font-semibold text-background transition-colors hover:bg-foreground/90 disabled:opacity-60"
                  disabled={busy}
                  onClick={confirmStillWorking}
                >
                  Yes, I’m still working
                </button>
              </div>
            </div>
          </m.div>
        </m.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

// — Prompts every `promptAfterSeconds` during a continuous running session. Auto-stops after `responseWindowSeconds`.
