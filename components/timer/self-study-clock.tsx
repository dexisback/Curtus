'use client';

import {
  useRunningSeconds,
  useStudyTimer,
} from '@/components/study-timer-provider';
import { formatClock } from '@/lib/study-time-format';

/** Your study time as `00:00:00`, counting up while you study. Defaults to today's total. */
export default function SelfStudyClock({
  baseSeconds,
}: {
  baseSeconds?: number;
}) {
  const { todaySeconds } = useStudyTimer();
  const running = useRunningSeconds();
  return formatClock((baseSeconds ?? todaySeconds) + running);
}
