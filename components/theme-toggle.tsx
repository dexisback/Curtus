'use client';

import { useSyncExternalStore } from 'react';
import { m } from 'motion/react';
import { Moon, Sun } from 'lucide-react';
import { useSound } from '@/components/sound-provider';
import { useTheme } from '@/components/theme-provider';

function subscribeReducedMotion(onChange: () => void) {
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}

function reducedMotionSnapshot() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

type Props = {
  className?: string;
  'aria-label'?: string;
};

const THEME_BANTER_HOVER = 'the developer likes light mode on this app';

export default function ThemeToggle({
  className,
  'aria-label': ariaLabel,
}: Props) {
  const { theme, toggleTheme, mounted } = useTheme();
  const { play } = useSound();
  const isDark = theme === 'dark';
  const reduced = useSyncExternalStore(
    subscribeReducedMotion,
    reducedMotionSnapshot,
    () => false,
  );

  const onToggle = () => {
    play(isDark ? 'toggleOff' : 'toggleOn');
    toggleTheme();
  };

  if (!mounted) {
    return (
      <div
        className={`h-10 w-10 shrink-0 rounded-full border border-border/50 bg-card/50 ${className ?? ''}`}
        aria-hidden
      />
    );
  }

  if (reduced) {
    return (
      <button
        type="button"
        onClick={onToggle}
        title={THEME_BANTER_HOVER}
        className={
          'flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border/50 ' +
          'bg-card/80 text-foreground/85 shadow-sm hover:bg-accent/60 hover:text-foreground ' +
          (className ?? '')
        }
        aria-label={ariaLabel ?? (isDark ? 'Light mode' : 'Dark mode')}
      >
        {isDark ? (
          <Moon size={15} strokeWidth={1.7} />
        ) : (
          <Sun size={15} strokeWidth={1.7} />
        )}
      </button>
    );
  }

  return (
    <m.button
      type="button"
      onClick={onToggle}
      title={THEME_BANTER_HOVER}
      whileTap={{ scale: 0.96 }}
      className={
        'relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full ' +
        'border border-border/50 bg-card/80 text-foreground/85 shadow-sm ' +
        'hover:bg-accent/60 hover:text-foreground ' +
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring/60 ' +
        (className ?? '')
      }
      aria-label={ariaLabel ?? (isDark ? 'Light mode' : 'Dark mode')}
    >
      <span className="absolute flex items-center justify-center">
        {isDark ? (
          <Moon size={15} strokeWidth={1.7} className="text-foreground/90" />
        ) : (
          <Sun size={15} strokeWidth={1.7} className="text-foreground/90" />
        )}
      </span>
    </m.button>
  );
}

// — theme-toggle.tsx: Light/dark toggle via theme provider; respects reduced motion (simple button vs motion).
