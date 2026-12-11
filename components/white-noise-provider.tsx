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
import {
  TONE_SOUND_FILE,
  ambientUrl,
  type WhiteNoiseToneId,
} from '@/lib/ambient-sounds';

type WhiteNoiseContextValue = {
  currentTone: WhiteNoiseToneId;
  isPlaying: boolean;
  previewSoundId: string | null;
  volume: number;
  error: string | null;
  setTone: (tone: WhiteNoiseToneId) => Promise<void>;
  toggle: () => Promise<void>;
  stop: () => void;
  setVolume: (value: number) => void;
  playDeveloperPreview: (soundId: string, fileName: string) => Promise<void>;
  playTone: (tone: WhiteNoiseToneId) => Promise<boolean>;
};

const WhiteNoiseContext = createContext<WhiteNoiseContextValue | null>(null);
const TONE_KEY = 'swm:white-noise-tone';
const PLAYING_KEY = 'swm:white-noise-playing';
const VOLUME_KEY = 'swm:white-noise-volume';

function persistPlayingFlag(playing: boolean) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(PLAYING_KEY, playing ? '1' : '0');
}

function readTone() {
  if (typeof window === 'undefined') return 'river' as WhiteNoiseToneId;
  const v = localStorage.getItem(TONE_KEY);
  if (v === 'paris-cafe' || v === 'beach' || v === 'river') return v;
  return 'river';
}

function readPlaying() {
  if (typeof window === 'undefined') return false;
  return localStorage.getItem(PLAYING_KEY) === '1';
}

function readVolume() {
  if (typeof window === 'undefined') return 0.45;
  const n = Number(localStorage.getItem(VOLUME_KEY));
  if (!Number.isFinite(n)) return 0.45;
  return Math.min(1, Math.max(0.05, n));
}

export function WhiteNoiseProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [currentTone, setCurrentTone] = useState<WhiteNoiseToneId>(() =>
    readTone(),
  );
  const [isPlaying, setIsPlaying] = useState(false);
  const [previewSoundId, setPreviewSoundId] = useState<string | null>(null);
  const [volume, setVolumeState] = useState<number>(() => readVolume());
  const [error, setError] = useState<string | null>(null);
  const shouldResumeRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const getAudio = useCallback(() => {
    if (!audioRef.current) {
      const audio = new Audio();
      audio.addEventListener('ended', () => {
        setPreviewSoundId(null);
        setIsPlaying(false);
      });
      audioRef.current = audio;
    }
    return audioRef.current;
  }, []);

  const stop = useCallback(() => {
    shouldResumeRef.current = false;
    audioRef.current?.pause();
    setPreviewSoundId(null);
    setIsPlaying(false);
    persistPlayingFlag(false);
  }, []);

  const playFile = useCallback(
    async (fileName: string, loop: boolean) => {
      shouldResumeRef.current = false;
      const audio = getAudio();
      const url = ambientUrl(fileName);
      if (audio.getAttribute('src') !== url || audio.error) audio.src = url;
      else audio.currentTime = 0;
      audio.loop = loop;
      audio.volume = volume;
      setIsPlaying(true);
      setError(null);
      try {
        await audio.play(); // must run straight from the tap, or iOS blocks it
        return true;
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        if (name === 'AbortError') return false; // another sound took over
        const message =
          name === 'NotAllowedError'
            ? 'Tap play again to allow audio.'
            : 'Could not load this sound. Check your connection.';
        setError(message);
        toast.error(message, { id: 'ambience-error' });
        setPreviewSoundId(null);
        setIsPlaying(false);
        return false;
      }
    },
    [getAudio, volume],
  );

  const start = useCallback(
    async (tone: WhiteNoiseToneId) => {
      setPreviewSoundId(null);
      setCurrentTone(tone);
      localStorage.setItem(TONE_KEY, tone);
      const ok = await playFile(TONE_SOUND_FILE[tone], true);
      if (ok) persistPlayingFlag(true);
      return ok;
    },
    [playFile],
  );

  const playDeveloperPreview = useCallback(
    async (soundId: string, fileName: string) => {
      if (previewSoundId === soundId) {
        stop();
        return;
      }
      setPreviewSoundId(soundId);
      persistPlayingFlag(false);
      await playFile(fileName, false);
    },
    [playFile, previewSoundId, stop],
  );

  const setTone = useCallback(
    async (tone: WhiteNoiseToneId) => {
      if (isPlaying) await start(tone);
      else {
        setCurrentTone(tone);
        localStorage.setItem(TONE_KEY, tone);
      }
    },
    [isPlaying, start],
  );

  const toggle = useCallback(async () => {
    if (isPlaying) stop();
    else await start(currentTone);
  }, [currentTone, isPlaying, start, stop]);

  const setVolume = useCallback((value: number) => {
    const next = Math.min(1, Math.max(0.05, value));
    setVolumeState(next);
    if (audioRef.current) audioRef.current.volume = next;
    if (typeof window !== 'undefined')
      localStorage.setItem(VOLUME_KEY, String(next));
  }, []);

  useEffect(() => {
    shouldResumeRef.current = readPlaying();
  }, []);

  useEffect(() => {
    const onFirstClick = () => {
      if (shouldResumeRef.current) void start(currentTone);
    };
    window.addEventListener('click', onFirstClick);
    return () => window.removeEventListener('click', onFirstClick);
  }, [currentTone, start]);

  useEffect(() => () => audioRef.current?.pause(), []);

  const value = useMemo(
    () => ({
      currentTone,
      isPlaying,
      previewSoundId,
      volume,
      error,
      setTone,
      toggle,
      stop,
      setVolume,
      playDeveloperPreview,
      playTone: start,
    }),
    [
      currentTone,
      isPlaying,
      previewSoundId,
      volume,
      error,
      setTone,
      toggle,
      stop,
      setVolume,
      playDeveloperPreview,
      start,
    ],
  );

  return (
    <WhiteNoiseContext.Provider value={value}>
      {children}
    </WhiteNoiseContext.Provider>
  );
}

export function useWhiteNoise() {
  const ctx = useContext(WhiteNoiseContext);
  if (!ctx)
    throw new Error('useWhiteNoise must be used inside WhiteNoiseProvider');
  return ctx;
}

// — Ambience player with localStorage-backed tone + play state.
