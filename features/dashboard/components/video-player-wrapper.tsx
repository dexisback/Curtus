'use client';

import { useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import YouTubeEmbedPanel from './youtube-embed-panel';
import {
  DASHBOARD_LECTURE_CHANGED_EVENT,
  DASHBOARD_LECTURE_STORAGE_KEY,
  clearDashboardLecture,
  readDashboardLecture,
  type DashboardLecture,
} from '@/lib/dashboard-lecture';

function subscribe(onStoreChange: () => void) {
  window.addEventListener(DASHBOARD_LECTURE_CHANGED_EVENT, onStoreChange);
  window.addEventListener('storage', onStoreChange);
  return () => {
    window.removeEventListener(DASHBOARD_LECTURE_CHANGED_EVENT, onStoreChange);
    window.removeEventListener('storage', onStoreChange);
  };
}

// getSnapshot must return a stable reference for identical storage contents,
// so cache the parsed value keyed on the raw localStorage string.
let cachedRaw: string | null | undefined;
let cachedValue: DashboardLecture | null = null;

function getSnapshot(): DashboardLecture | null {
  if (typeof window === 'undefined') return null;
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(DASHBOARD_LECTURE_STORAGE_KEY);
  } catch {
    raw = null;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedValue = readDashboardLecture();
  }
  return cachedValue;
}

function getServerSnapshot(): DashboardLecture | null {
  return null;
}

export default function VideoPlayerWrapper() {
  const router = useRouter();
  const selection = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  const embedUrl = selection?.embedUrl ?? null;

  return (
    <div className="flex h-full min-h-0 w-full min-w-0 flex-col">
      <YouTubeEmbedPanel
        embedUrl={embedUrl}
        activeLabel={selection?.label ?? null}
        onWatchLecture={() => router.push('/library')}
        onClearLecture={() => {
          clearDashboardLecture();
        }}
        onEnterFocus={embedUrl ? () => router.push('/rooms') : undefined}
        focusMode={false}
      />
    </div>
  );
}
