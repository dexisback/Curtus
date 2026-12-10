'use client';

import { LazyMotion, MotionConfig, domMax } from 'motion/react';

import { PRESS } from '@/lib/ui-motion';

/**
 * Loads Motion's feature bundle (domMax) as a deferred chunk so `m` components
 * stay tiny on the critical path. Wrap once near the root of the app.
 * reducedMotion="user" skips transform animations when the OS asks for less motion.
 * PRESS replaces Motion's default spring, which overshoots on press feedback.
 */
export default function MotionProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <MotionConfig reducedMotion="user" transition={PRESS}>
      <LazyMotion features={domMax}>{children}</LazyMotion>
    </MotionConfig>
  );
}
