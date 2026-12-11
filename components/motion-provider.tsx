'use client';

import { LazyMotion, MotionConfig, domMax } from 'motion/react';

import { PRESS } from '@/lib/ui-motion';

/**
 * Gives `m` components Motion's full feature set (domMax), loaded with the
 * page so enter animations start at hydration. Wrap once near the root.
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
