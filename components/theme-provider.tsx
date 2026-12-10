'use client';

import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react';

import { useServerUserSettings } from '@/components/server-user-settings';

type Theme = 'light' | 'dark';

const ThemeContext = createContext<{
  theme: Theme;
  setTheme: (t: Theme) => void;
  toggleTheme: () => void;
  mounted: boolean;
} | null>(null);

const STORAGE = 'svm-theme';
/** --background in each theme, for the phone's browser bar. */
const BAR_COLOR: Record<Theme, string> = { light: '#f5f2ed', dark: '#131823' };

function readInitialTheme(): Theme {
  if (typeof window === 'undefined') return 'light';
  const stored = localStorage.getItem(STORAGE) as Theme | null;
  if (stored === 'light' || stored === 'dark') return stored;
  // App default is always light(because i dont know how to make dark themes pretty)
  return 'light';
}

function applyDom(theme: Theme) {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('dark', theme === 'dark');
  // set here, not per OS scheme, because the theme is chosen in the app
  let bar = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!bar) {
    bar = document.createElement('meta');
    bar.name = 'theme-color';
    document.head.appendChild(bar);
  }
  bar.content = BAR_COLOR[theme];
  try {
    localStorage.setItem(STORAGE, theme);
  } catch {}
  try {
    document.cookie = `${STORAGE}=${theme}; path=/; max-age=31536000; SameSite=Lax`;
  } catch {}
}

function persistTheme(theme: Theme) {
  void fetch('/api/settings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ theme }),
  }).catch(() => {});
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const server = useServerUserSettings();
  const [theme, setTheme] = useState<Theme>(() =>
    server ? server.theme : readInitialTheme(),
  );
  const [mounted, setMounted] = useState(false);

  useLayoutEffect(() => {
    queueMicrotask(() => setMounted(true));
  }, []);

  const setAndPersist = useCallback((t: Theme) => {
    setTheme(t);
    applyDom(t);
    persistTheme(t);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  // Apply DOM/persistence side effects in an effect, not inside a state
  // updater (updaters must be pure — React may invoke them more than once).
  // useLayoutEffect keeps the class change pre-paint (no flash), matching the
  // previous synchronous behavior.
  useLayoutEffect(() => {
    applyDom(theme);
  }, [theme]);

  const value = useMemo(
    () => ({
      theme,
      setTheme: setAndPersist,
      toggleTheme,
      mounted,
    }),
    [theme, setAndPersist, toggleTheme, mounted],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within ThemeProvider');
  }
  return ctx;
}

// — Reads theme from settings/localStorage; toggles document class.
