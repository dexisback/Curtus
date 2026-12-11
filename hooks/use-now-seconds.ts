'use client';

import { useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();
let ticker: ReturnType<typeof setTimeout> | undefined;

const untilNextSecond = () => 1000 - (Date.now() % 1000);

function tick() {
  listeners.forEach((listener) => listener());
  ticker = setTimeout(tick, untilNextSecond());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) ticker = setTimeout(tick, untilNextSecond());
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) clearTimeout(ticker);
  };
}

const nowSeconds = () => Math.floor(Date.now() / 1000);
const zero = () => 0;
const stayIdle = () => () => {};

/**
 * The current time in whole seconds, or 0 while hydrating or when not
 * `running`. Every clock on the page shares one timer, so they tick together
 * and only they re-render.
 */
export function useNowSeconds(running = true) {
  return useSyncExternalStore(
    running ? subscribe : stayIdle,
    running ? nowSeconds : zero,
    zero,
  );
}
