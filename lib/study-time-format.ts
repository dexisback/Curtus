function parts(totalSeconds: number) {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  return {
    h: Math.floor(seconds / 3600),
    m: Math.floor((seconds % 3600) / 60),
    s: seconds % 60,
  };
}

/** `2h 5m 9s`, `5m 9s`, `9s` */
export function formatDurationCompact(totalSeconds: number): string {
  const { h, m, s } = parts(totalSeconds);
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

/** `02:05:09` */
export function formatClock(totalSeconds: number): string {
  const { h, m, s } = parts(totalSeconds);
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
}
