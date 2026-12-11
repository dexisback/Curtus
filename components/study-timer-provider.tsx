'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { toast } from 'sonner';
import { useActiveRoom } from '@/components/room/active-room-provider';
import { useNowSeconds } from '@/hooks/use-now-seconds';
import { getSocket } from '@/lib/socket';
import { sinceTodayMs, TIMER_POLL_INTERVAL_MS } from '@/lib/timer-sync';
import {
  normalizeTimerPayload,
  reconcileTodaySeconds,
  type NormalizedTimerClientState,
  type TimerPayload,
} from '@/lib/timer-client-state';
import { getStudyDate } from '@/shared/study-day';
import { HEARTBEAT_INTERVAL_MS, MIN_SESSION_SECONDS } from '@/shared/timer';

type StudyTimerState = {
  active: boolean;
  startedAtMs: number | null;
  /** Completed study time today, excluding the running session. */
  todaySeconds: number;
  dayKey: string | null;
  redisAvailable: boolean;
  busy: boolean;
  toggle: (options?: { endedAtMs?: number }) => Promise<void>;
  refresh: () => Promise<void>;
};

const StudyTimerContext = createContext<StudyTimerState | null>(null);

const IDLE: NormalizedTimerClientState = {
  active: false,
  sessionId: null,
  startedAtMs: null,
  todaySeconds: 0,
  dayKey: null,
  redisAvailable: true,
};

function secondsBetween(fromMs: number, toMs: number) {
  return Math.max(0, Math.floor((toMs - fromMs) / 1000));
}

function postTimer(body: Record<string, unknown>) {
  return fetch('/api/study-timer', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function notifyStatsChanged() {
  window.dispatchEvent(new CustomEvent('study-stats-changed'));
}

function toastStaleStop() {
  toast('Your timer was stopped', {
    id: 'timer-stale',
    description:
      'We lost contact for over 5 minutes, so time was counted up to then.',
  });
}

export function StudyTimerProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [timer, setTimer] = useState(IDLE);
  const [busy, setBusy] = useState(false);
  const [studyDay, setStudyDay] = useState(() => getStudyDate(new Date()));
  const activeRoomId = useActiveRoom().room?.id ?? null;
  const activeRoomIdRef = useRef(activeRoomId);

  useEffect(() => {
    activeRoomIdRef.current = activeRoomId;
  }, [activeRoomId]);

  const timerRef = useRef(IDLE);
  const busyRef = useRef(false);
  const versionRef = useRef(0); // bumps on every toggle so older reads are dropped
  const channelRef = useRef<BroadcastChannel | null>(null);

  const commit = useCallback((next: NormalizedTimerClientState) => {
    timerRef.current = next;
    setTimer(next);
    setStudyDay(getStudyDate(new Date()));
  }, []);

  const refresh = useCallback(async () => {
    const version = versionRef.current;
    try {
      const res = await fetch('/api/timer-state', {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as { timer?: TimerPayload };
      if (version !== versionRef.current) return;

      const previous = timerRef.current;
      const next = normalizeTimerPayload(data.timer);
      commit({
        ...next,
        todaySeconds: reconcileTodaySeconds({
          previousDayKey: previous.dayKey,
          previousTodaySeconds: previous.todaySeconds,
          incomingDayKey: next.dayKey,
          incomingTodaySeconds: next.todaySeconds,
        }),
      });
      if (data.timer?.endedReason === 'stale') toastStaleStop();
      if (previous.active !== next.active) notifyStatsChanged();
    } catch {
      /* offline: the next poll retries */
    }
  }, [commit]);

  const toggle = useCallback(
    async (options?: { endedAtMs?: number }) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      versionRef.current += 1;

      const previous = timerRef.current;
      const stopping = previous.active;
      const now = Date.now();
      const endedAtMs = options?.endedAtMs;

      // update the UI first, roll back if the server disagrees
      commit(
        stopping
          ? {
              ...previous,
              active: false,
              sessionId: null,
              startedAtMs: null,
              todaySeconds:
                previous.todaySeconds +
                (previous.startedAtMs === null
                  ? 0
                  : secondsBetween(
                      sinceTodayMs(previous.startedAtMs),
                      endedAtMs ?? now,
                    )),
            }
          : { ...previous, active: true, sessionId: null, startedAtMs: now },
      );

      try {
        const res = await postTimer(
          stopping
            ? {
                action: 'stop',
                endedAt: endedAtMs
                  ? new Date(endedAtMs).toISOString()
                  : undefined,
              }
            : { action: 'start', roomId: activeRoomIdRef.current },
        );
        const data = (await res.json().catch(() => ({}))) as {
          timer?: TimerPayload;
          session?: { saved: boolean; durationSec: number };
        };
        if (!res.ok || !data.timer) throw new Error(`HTTP ${res.status}`);

        versionRef.current += 1;
        commit(normalizeTimerPayload(data.timer));
        if (
          data.session &&
          !data.session.saved &&
          data.session.durationSec > 0 &&
          data.session.durationSec < MIN_SESSION_SECONDS
        ) {
          toast(`Sessions under ${MIN_SESSION_SECONDS} seconds aren't saved`);
        }
        channelRef.current?.postMessage('changed');
        notifyStatsChanged();
      } catch {
        versionRef.current += 1;
        commit(previous);
        toast.error(`Couldn't ${stopping ? 'stop' : 'start'} the timer`, {
          description: 'Check your connection and try again.',
        });
        void refresh();
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [commit, refresh],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // other tabs of this browser
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel('curtus:timer');
    channel.onmessage = () => void refresh();
    channelRef.current = channel;
    return () => {
      channelRef.current = null;
      channel.close();
    };
  }, [refresh]);

  // other devices, pushed by the socket server
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const onChanged = () => {
      if (!busyRef.current) void refresh();
    };
    socket.on('timer:changed', onChanged);
    return () => {
      socket.off('timer:changed', onChanged);
    };
  }, [refresh]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    const id = setInterval(onVisible, TIMER_POLL_INTERVAL_MS);
    window.addEventListener('focus', onVisible);
    window.addEventListener('online', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('online', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  // heartbeat: keeps the session alive, runs even in background tabs
  const runningSessionId = timer.active ? timer.sessionId : null;
  useEffect(() => {
    const sessionId = runningSessionId;
    if (!sessionId) return;
    const beat = async () => {
      try {
        const res = await postTimer({
          action: 'heartbeat',
          sessionId,
          roomId: activeRoomId,
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          active?: boolean;
          endedReason?: 'stale';
        };
        if (data.endedReason === 'stale') toastStaleStop();
        if (data.active === false) void refresh();
      } catch {
        /* offline: retried on the next beat */
      }
    };
    void beat();
    const id = setInterval(() => void beat(), HEARTBEAT_INTERVAL_MS);
    window.addEventListener('online', beat);
    return () => {
      clearInterval(id);
      window.removeEventListener('online', beat);
    };
    // entering a room beats right away, so the session is credited to it
  }, [runningSessionId, activeRoomId, refresh]);

  // notices the 05:00 reset; reads the wall clock so it survives a sleeping laptop
  useEffect(() => {
    const id = setInterval(
      () => setStudyDay(getStudyDate(new Date())),
      timer.active ? 1000 : 60_000,
    );
    return () => clearInterval(id);
  }, [timer.active]);

  const newDay = timer.dayKey !== null && studyDay !== timer.dayKey;

  useEffect(() => {
    if (newDay) void refresh();
  }, [newDay, refresh]);

  const value = useMemo(
    () =>
      ({
        active: timer.active,
        startedAtMs: timer.startedAtMs,
        todaySeconds: newDay ? 0 : timer.todaySeconds,
        dayKey: timer.dayKey,
        redisAvailable: timer.redisAvailable,
        busy,
        toggle,
        refresh,
      }) satisfies StudyTimerState,
    [timer, newDay, busy, toggle, refresh],
  );

  return (
    <StudyTimerContext.Provider value={value}>
      {children}
    </StudyTimerContext.Provider>
  );
}

export function useStudyTimer() {
  const ctx = useContext(StudyTimerContext);
  if (!ctx)
    throw new Error('useStudyTimer must be used within StudyTimerProvider');
  return ctx;
}

/** Running session time that counts toward today. Ticks once a second while studying. */
export function useRunningSeconds() {
  const { active, startedAtMs } = useStudyTimer();
  const nowSeconds = useNowSeconds(active);
  if (startedAtMs === null || nowSeconds === 0) return 0;
  const nowMs = nowSeconds * 1000;
  return secondsBetween(sinceTodayMs(startedAtMs, new Date(nowMs)), nowMs);
}
