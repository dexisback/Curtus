'use client';

import { useCallback, useState } from 'react';
import { m, AnimatePresence } from 'motion/react';
import {
  ChevronDown,
  ChevronUp,
  Music2,
  Pause,
  Play,
  Volume2,
} from 'lucide-react';
import { useSound } from '@/components/sound-provider';
import { useWhiteNoise } from '@/components/white-noise-provider';
import {
  DEVELOPER_LIKES_AMBIENT,
  type WhiteNoiseToneId,
} from '@/lib/ambient-sounds';
import { DURATION, EASE_OUT_SMOOTH } from '@/lib/ui-motion';

const TONES: Array<{ id: WhiteNoiseToneId; label: string }> = [
  { id: 'beach', label: 'Soothing Waves' },
  { id: 'river', label: 'Soft Waves' },
  { id: 'paris-cafe', label: 'Chinatown' },
];

const EXPANDED_KEY = 'swm:white-noise-dock-expanded';

function toneChipClass(active: boolean) {
  return (
    'h-9 rounded-lg border px-2.5 text-left text-[11px] transition-colors ' +
    (active
      ? 'border-cta/45 bg-cta/10 text-foreground'
      : 'border-border/60 bg-card/50 text-foreground/75 hover:bg-accent/55')
  );
}

function nowPlayingLabel(
  previewSoundId: string | null,
  currentTone: WhiteNoiseToneId,
  isPlaying: boolean,
): string {
  if (previewSoundId) {
    const dev = DEVELOPER_LIKES_AMBIENT.find((s) => s.id === previewSoundId);
    if (dev) return dev.label;
  }
  const tone = TONES.find((t) => t.id === currentTone);
  const base = tone?.label ?? 'Ambience';
  if (!isPlaying) return `${base} · paused`;
  return base;
}

export default function WhiteNoiseSidebarSection() {
  const { play } = useSound();
  const {
    currentTone,
    isPlaying,
    previewSoundId,
    volume,
    ready,
    error,
    initAudio,
    setTone,
    toggle,
    setVolume,
  } = useWhiteNoise();

  // Keep deterministic SSR/client markup to avoid hydration mismatches.
  // Default should be compact; user can expand.
  const [expanded, setExpanded] = useState(false);

  const persistExpanded = useCallback((next: boolean) => {
    setExpanded(next);
    try {
      localStorage.setItem(EXPANDED_KEY, next ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, []);

  const label = nowPlayingLabel(previewSoundId, currentTone, isPlaying);

  return (
    <div className="shadow-ambient-sm mt-2 rounded-2xl border border-border/45 bg-muted/48 p-2 ring-1 ring-inset ring-black/[0.03] dark:bg-muted/35 dark:ring-white/[0.06]">
      <div className="flex items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border/50 bg-foreground/[0.04] text-foreground/85">
            <Music2 size={16} strokeWidth={1.75} aria-hidden />
          </span>
          <p className="min-w-0 truncate text-[11px] font-medium leading-tight tracking-tight text-foreground">
            {label}
          </p>
        </div>
        <m.button
          type="button"
          whileTap={{ scale: 0.96 }}
          onClick={() => {
            play('tap');
            void initAudio();
            void toggle();
          }}
          className="inline-flex h-9 min-w-9 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-transparent text-foreground/85 transition-colors hover:bg-accent/60"
          aria-label={isPlaying ? 'Pause' : 'Play'}
        >
          {isPlaying ? (
            <Pause size={14} />
          ) : (
            <Play size={14} className="translate-x-[0.5px]" />
          )}
        </m.button>
        <m.button
          type="button"
          whileTap={{ scale: 0.96 }}
          onClick={() => persistExpanded(!expanded)}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-transparent text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
          aria-expanded={expanded}
          aria-label={expanded ? 'Collapse sound dock' : 'Expand sound dock'}
        >
          {expanded ? (
            <ChevronDown size={16} strokeWidth={1.75} />
          ) : (
            <ChevronUp size={16} strokeWidth={1.75} />
          )}
        </m.button>
      </div>

      <AnimatePresence initial={false}>
        {expanded ? (
          <m.div
            key="expanded"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: DURATION.medium, ease: EASE_OUT_SMOOTH }}
            className="overflow-hidden"
          >
            <m.div
              className="overflow-hidden"
              initial={{ scaleY: 0.96, transformOrigin: 'top' }}
              animate={{ scaleY: 1 }}
              exit={{ scaleY: 0.96 }}
              transition={{ duration: DURATION.medium, ease: EASE_OUT_SMOOTH }}
            >
              <div className="pt-2">
                {!ready && (
                  <p className="mb-2 text-[10px] text-muted-foreground">
                    Tap play to initialize audio.
                  </p>
                )}

                <div className="grid grid-cols-1 gap-1.5">
                  {TONES.map((tone) => {
                    const active = tone.id === currentTone;
                    return (
                      <m.button
                        key={tone.id}
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        onClick={() => {
                          play('tap');
                          void initAudio();
                          void setTone(tone.id);
                        }}
                        className={toneChipClass(active)}
                        aria-pressed={active}
                      >
                        {tone.label}
                      </m.button>
                    );
                  })}
                </div>

                <label className="mt-2.5 block">
                  <span className="mb-1 inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                    <Volume2 size={11} />
                    Volume
                  </span>
                  <input
                    type="range"
                    min={0.05}
                    max={1}
                    step={0.01}
                    value={volume}
                    onChange={(e) => setVolume(Number(e.target.value))}
                    className="h-2 w-full cursor-pointer accent-[var(--color-cta)]"
                    aria-label="Ambience volume"
                  />
                </label>
                {error ? (
                  <p className="mt-2 text-[10px] text-destructive">{error}</p>
                ) : null}
              </div>
            </m.div>
          </m.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

// — Floating sidebar dock: now-playing label, play/pause, collapsible tone list + volume.
