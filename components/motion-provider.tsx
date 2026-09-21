'use client';

import { LazyMotion, domMax } from 'motion/react';

/**
 * Loads Motion's feature bundle (domMax) as a deferred chunk so `m` components
 * stay tiny on the critical path. Wrap once near the root of the app.
 */
export default function MotionProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  return <LazyMotion features={domMax}>{children}</LazyMotion>;
}
