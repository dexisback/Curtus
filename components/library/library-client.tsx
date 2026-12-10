'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { m, AnimatePresence } from 'motion/react';
import { ENTER, EXIT, QUICK } from '@/lib/ui-motion';
import {
  Check,
  ExternalLink,
  Pencil,
  Pause,
  Play,
  Plus,
  Trash2,
  Waves,
  X,
  Youtube,
} from 'lucide-react';
import YouTubeEmbedPanel from '@/features/dashboard/components/youtube-embed-panel';
import { parseYouTubeInput } from '@/lib/youtube';
import { writeDashboardLecture } from '@/lib/dashboard-lecture';
import { useWhiteNoise } from '@/components/white-noise-provider';
import {
  DEVELOPER_LIKES_AMBIENT,
  FEATURED_AMBIENT,
  type WhiteNoiseToneId,
} from '@/lib/ambient-sounds';
import {
  type LibraryItemView,
  type LibraryItemPostBody,
  displayLabel,
  formatItemDate,
  libraryItemFromPostBody,
} from '@/lib/library-item';

export type { LibraryItemView } from '@/lib/library-item';

export default function LibraryClient({
  initialItems,
}: {
  initialItems: LibraryItemView[];
}) {
  const router = useRouter();
  const {
    currentTone,
    isPlaying,
    previewSoundId,
    initAudio,
    setTone,
    playTone,
    playDeveloperPreview,
  } = useWhiteNoise();
  const [items, setItems] = useState<LibraryItemView[]>(initialItems);
  const [activeId, setActiveId] = useState<string | null>(
    initialItems[0]?.id ?? null,
  );
  const [urlInput, setUrlInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewRawUrl, setPreviewRawUrl] = useState('');
  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [titleBusyId, setTitleBusyId] = useState<string | null>(null);
  const [deleteBusyId, setDeleteBusyId] = useState<string | null>(null);

  const active = useMemo(
    () => items.find((item) => item.id === activeId) ?? items[0] ?? null,
    [activeId, items],
  );

  const previewEmbed = useMemo(() => {
    if (!previewOpen) return null;
    return parseYouTubeInput(previewRawUrl)?.embedUrl ?? null;
  }, [previewOpen, previewRawUrl]);

  function openPreview() {
    const raw = urlInput.trim();
    if (!raw) return;
    if (!parseYouTubeInput(raw)) {
      setError('Please enter a valid YouTube video or playlist URL.');
      return;
    }
    setPreviewRawUrl(raw);
    setPreviewOpen(true);
    setError(null);
  }

  async function confirmAddFromPreview() {
    if (busy) return;
    const raw = previewRawUrl.trim();
    if (!raw) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/library', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: raw }),
      });
      const json = (await res.json()) as {
        item?: LibraryItemPostBody;
        error?: string;
      };
      if (!res.ok || !json.item) {
        setError(json.error ?? 'Could not save this URL.');
        return;
      }
      const next = libraryItemFromPostBody(json.item);
      setItems((prev) => [next, ...prev]);
      setActiveId(next.id);
      setUrlInput('');
      setPreviewOpen(false);
      setPreviewRawUrl('');
    } catch {
      setError('Could not save this URL.');
    } finally {
      setBusy(false);
    }
  }

  async function openItem(id: string) {
    setEditingTitleId(null);
    setDraftTitle('');
    setActiveId(id);
    setItems((prev) => {
      const found = prev.find((x) => x.id === id);
      if (!found) return prev;
      const bumped = { ...found, updatedAtIso: new Date().toISOString() };
      return [bumped, ...prev.filter((x) => x.id !== id)];
    });
    try {
      await fetch(`/api/library/${id}`, { method: 'PATCH' });
    } catch {
      /* optimistic order kept */
    }
  }

  function selectForDashboard(item: LibraryItemView) {
    if (!item.embedUrl) return;
    writeDashboardLecture({
      id: item.id,
      embedUrl: item.embedUrl,
      url: item.url,
      label: displayLabel(item),
    });
    router.push('/dashboard');
  }

  function beginEditTitle(item: LibraryItemView) {
    setEditingTitleId(item.id);
    setDraftTitle(displayLabel(item));
  }

  function cancelTitleEdit() {
    setEditingTitleId(null);
    setDraftTitle('');
  }

  function isInteractiveTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return Boolean(target.closest('button,a,input,textarea,select,label'));
  }

  async function saveTitle(itemId: string) {
    if (titleBusyId) return;
    setTitleBusyId(itemId);
    try {
      const res = await fetch(`/api/library/${itemId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: draftTitle }),
      });
      const body = (await res.json()) as {
        title?: string | null;
        error?: string;
      };
      if (!res.ok) {
        setError(body.error ?? 'Could not update title.');
        return;
      }
      const nextTitle = body.title ?? null;
      setItems((prev) =>
        prev.map((x) => (x.id === itemId ? { ...x, title: nextTitle } : x)),
      );
      setEditingTitleId(null);
      setDraftTitle('');
      setError(null);
    } catch {
      setError('Could not update title.');
    } finally {
      setTitleBusyId(null);
    }
  }

  async function deleteItem(itemId: string) {
    if (deleteBusyId) return;
    setDeleteBusyId(itemId);
    try {
      const res = await fetch(`/api/library/${itemId}`, { method: 'DELETE' });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(body.error ?? 'Could not delete this link.');
        return;
      }
      setItems((prev) => prev.filter((x) => x.id !== itemId));
      const nextActive = items.find((x) => x.id !== itemId)?.id ?? null;
      setActiveId((prev) => (prev === itemId ? nextActive : prev));
      if (editingTitleId === itemId) cancelTitleEdit();
      setError(null);
    } catch {
      setError('Could not delete this link.');
    } finally {
      setDeleteBusyId(null);
    }
  }

  async function activateTone(tone: WhiteNoiseToneId) {
    void initAudio();
    if (isPlaying) {
      await setTone(tone);
    } else {
      await playTone(tone);
    }
  }

  function featuredToneActive(tone: WhiteNoiseToneId): boolean {
    return currentTone === tone && isPlaying && previewSoundId === null;
  }

  return (
    <div className="relative flex h-full min-h-0 w-full flex-col gap-5 overflow-y-auto overflow-x-hidden px-5 pb-10 pt-8 sm:px-6 sm:pt-10">
      <section className="rounded-2xl border border-border/45 bg-[color:var(--panel-texture-bg)] bg-[image:var(--panel-texture-image)] bg-[length:340px_340px] p-4 shadow-float">
        <div className="flex flex-wrap items-end gap-2 sm:gap-3">
          <div className="min-w-0 flex-1">
            <p className="mb-1 text-[10.5px] font-medium uppercase tracking-[0.1em] text-muted-foreground antialiased">
              Library
            </p>
            <input
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  openPreview();
                }
              }}
              placeholder="Paste YouTube video or playlist URL"
              aria-label="Paste YouTube video or playlist URL"
              className="h-10 w-full rounded-lg border border-border/70 bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground/60 antialiased focus:outline-none focus:ring-2 focus:ring-ring/45"
            />
          </div>
          <m.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={openPreview}
            disabled={busy || !urlInput.trim()}
            className="app-cta-surface inline-flex h-10 items-center gap-1.5 rounded-lg px-3.5 text-[11.5px] font-medium text-cta-foreground disabled:opacity-55"
          >
            <Plus size={14} />
            {busy ? 'Adding…' : 'Add URL'}
          </m.button>
        </div>
        {error ? (
          <p className="mt-2 text-[11px] text-destructive">{error}</p>
        ) : null}
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2.2fr)_minmax(18rem,1fr)] lg:items-start lg:gap-5">
        <div className="min-w-0 antialiased">
          <YouTubeEmbedPanel
            embedUrl={active?.embedUrl ?? null}
            large
            emptyHint="Add a YouTube URL above to watch here."
          />
        </div>

        <section className="rounded-2xl border border-border/45 bg-[color:var(--panel-texture-bg)] bg-[image:var(--panel-texture-image)] bg-[length:340px_340px] p-3 shadow-float">
          <div className="flex flex-col rounded-xl border border-black/[0.03] bg-card p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.58)] dark:border-white/[0.05]">
            <p className="mb-2 text-[10.5px] font-medium uppercase tracking-[0.1em] text-muted-foreground antialiased">
              Saved links
            </p>
            <div className="space-y-2 pr-0.5">
              <AnimatePresence initial={false}>
                {items.map((item) => {
                  const activeRow = item.id === active?.id;
                  const rowClass = activeRow
                    ? 'border-cta/40 bg-cta/10'
                    : 'border-border/50 bg-card/65 hover:bg-accent/55';
                  return (
                    <m.div
                      key={item.id}
                      onClick={(e) => {
                        if (editingTitleId === item.id) return;
                        if (isInteractiveTarget(e.target)) return;
                        void openItem(item.id);
                      }}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{
                        opacity: 0,
                        pointerEvents: 'none',
                        transition: EXIT,
                      }}
                      transition={ENTER}
                      whileTap={{ scale: 0.98 }}
                      className={`w-full rounded-lg border px-3 py-2.5 text-left transition-colors ${rowClass}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          {editingTitleId === item.id ? (
                            <div
                              className="flex items-center gap-1.5"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <Youtube
                                size={14}
                                className="shrink-0 text-red-500"
                                aria-hidden
                              />
                              <input
                                autoFocus
                                value={draftTitle}
                                onChange={(e) => setDraftTitle(e.target.value)}
                                maxLength={200}
                                disabled={titleBusyId === item.id}
                                aria-label="Edit title"
                                onKeyDown={(e) => {
                                  e.stopPropagation();
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void saveTitle(item.id);
                                  }
                                  if (e.key === 'Escape') {
                                    e.preventDefault();
                                    cancelTitleEdit();
                                  }
                                }}
                                className="min-w-0 flex-1 rounded-md border border-border/60 bg-muted/25 px-2 py-1 text-sm text-foreground antialiased focus:outline-none focus:ring-2 focus:ring-ring/45"
                              />
                            </div>
                          ) : (
                            <div className="flex min-w-0 items-center gap-1.5 text-sm font-medium leading-snug tracking-tight text-foreground antialiased">
                              <Youtube
                                size={14}
                                className="shrink-0 text-red-500"
                                aria-hidden
                              />
                              <span className="min-w-0 truncate">
                                {displayLabel(item)}
                              </span>
                            </div>
                          )}
                          <p className="mt-0.5 truncate text-xs tabular-nums text-muted-foreground antialiased">
                            {item.url}
                          </p>
                        </div>
                        <div
                          className="flex shrink-0 items-center gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground antialiased">
                            {formatItemDate(item.updatedAtIso)}
                          </span>
                          {editingTitleId === item.id ? (
                            <>
                              <m.button
                                type="button"
                                whileTap={{ scale: 0.96 }}
                                disabled={titleBusyId === item.id}
                                onClick={() => void saveTitle(item.id)}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-foreground/80 transition-colors hover:bg-foreground/[0.06] hover:text-foreground disabled:opacity-50"
                                aria-label="Save title"
                                title="Save title"
                              >
                                <Check size={12} strokeWidth={1.85} />
                              </m.button>
                              <m.button
                                type="button"
                                whileTap={{ scale: 0.96 }}
                                onClick={cancelTitleEdit}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground/80 transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
                                aria-label="Cancel title edit"
                                title="Cancel title edit"
                              >
                                <X size={12} strokeWidth={1.85} />
                              </m.button>
                            </>
                          ) : (
                            <m.button
                              type="button"
                              whileTap={{ scale: 0.96 }}
                              onClick={() => beginEditTitle(item)}
                              className="-m-0.5 inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground/70 transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
                              aria-label="Edit title"
                            >
                              <Pencil size={12} strokeWidth={1.75} />
                            </m.button>
                          )}
                          <m.button
                            type="button"
                            whileTap={{ scale: 0.96 }}
                            disabled={deleteBusyId === item.id}
                            onClick={() => void deleteItem(item.id)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-destructive/85 transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
                            aria-label="Delete link"
                            title="Delete link"
                          >
                            <Trash2 size={12} strokeWidth={1.75} />
                          </m.button>
                        </div>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-xs text-muted-foreground antialiased">
                        <span className="inline-flex items-center gap-1">
                          <Play size={10} className="opacity-80" aria-hidden />
                          Resume
                        </span>
                        <div className="flex items-center gap-1">
                          <m.button
                            type="button"
                            whileTap={{ scale: 0.96 }}
                            onClick={(e) => {
                              e.stopPropagation();
                              selectForDashboard(item);
                            }}
                            className="inline-flex h-7 items-center rounded-md px-2 text-xs font-medium text-foreground/90 transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
                          >
                            Watch on dashboard
                          </m.button>
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
                          >
                            Open
                            <ExternalLink
                              size={10}
                              className="opacity-80"
                              aria-hidden
                            />
                          </a>
                        </div>
                      </div>
                    </m.div>
                  );
                })}
              </AnimatePresence>

              {items.length === 0 ? (
                <div className="flex min-h-[10rem] items-center justify-center rounded-lg border border-dashed border-border/60 text-center">
                  <p className="px-6 text-[11px] text-muted-foreground">
                    No links yet. Add a YouTube URL above and it will appear
                    here.
                  </p>
                </div>
              ) : null}
            </div>
          </div>
        </section>
      </div>

      <section
        className="rounded-2xl border border-border/50 bg-[color:var(--panel-texture-bg)] bg-[image:var(--panel-texture-image)] bg-[length:340px_340px] p-4 sm:p-5
          shadow-[0_1px_2px_rgba(17,24,39,0.04),0_6px_18px_rgba(17,24,39,0.07)] antialiased"
      >
        <p className="mb-3 inline-flex items-center gap-2 text-[10.5px] font-medium uppercase tracking-[0.1em] text-muted-foreground">
          <Waves
            size={13}
            strokeWidth={1.65}
            className="opacity-80"
            aria-hidden
          />
          Sound library
        </p>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {FEATURED_AMBIENT.map((sound) => {
            if (!sound.tone) return null;
            const tone = sound.tone;
            const active = featuredToneActive(tone);
            const toneClass = active
              ? 'border-cta/40 bg-cta/12 text-foreground'
              : 'border-border/45 bg-transparent text-foreground/90 hover:bg-foreground/[0.05]';
            return (
              <m.button
                key={sound.id}
                type="button"
                whileTap={{ scale: 0.98 }}
                onClick={() => void activateTone(tone)}
                className={`flex h-11 items-center justify-center rounded-lg border px-3 text-xs font-medium leading-snug tracking-tight transition-colors ${toneClass}`}
              >
                {sound.label}
              </m.button>
            );
          })}
        </div>

        <p className="mb-2 mt-5 text-[10.5px] font-medium uppercase tracking-[0.1em] text-muted-foreground">
          The developer likes these sounds
        </p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {DEVELOPER_LIKES_AMBIENT.map((sound) => (
            <div
              key={sound.id}
              className="flex min-h-[2.75rem] items-center justify-between gap-2 rounded-lg border border-border/40 bg-card/40 px-3 py-2.5"
            >
              <span className="min-w-0 flex-1 truncate text-xs font-medium leading-snug tracking-tight text-foreground/90">
                {sound.label}
              </span>
              <m.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() =>
                  void playDeveloperPreview(sound.id, sound.fileName)
                }
                className="-m-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
                aria-label={`Preview ${sound.label}`}
              >
                {previewSoundId === sound.id ? (
                  <Pause size={13} strokeWidth={1.75} aria-hidden />
                ) : (
                  <Play
                    size={13}
                    strokeWidth={1.75}
                    className="translate-x-[0.5px]"
                    aria-hidden
                  />
                )}
              </m.button>
            </div>
          ))}
        </div>
      </section>

      <AnimatePresence>
        {previewOpen ? (
          <m.div
            className="fixed inset-0 z-[140] flex max-h-[100dvh] items-end justify-center overflow-y-auto overflow-x-hidden p-4 sm:items-center sm:p-6"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, pointerEvents: 'none', transition: EXIT }}
            transition={QUICK}
            onClick={(e) => {
              if (e.target === e.currentTarget && !busy) setPreviewOpen(false);
            }}
          >
            <div className="absolute inset-0 bg-background/45 backdrop-blur-sm" />
            <m.div
              initial={{ opacity: 0, y: 8, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 4, scale: 0.985, transition: EXIT }}
              transition={ENTER}
              className="relative z-10 my-auto w-full max-w-4xl max-h-[min(92vh,calc(100dvh-3rem))] overflow-y-auto overflow-x-hidden rounded-2xl border border-border/50 bg-card/95 p-3 shadow-[0_12px_40px_rgba(17,24,39,0.14)] sm:my-0"
            >
              <p className="mb-2 text-sm font-medium leading-snug tracking-tight text-foreground antialiased">
                Preview before saving
              </p>
              <div className="min-w-0">
                <YouTubeEmbedPanel embedUrl={previewEmbed} large />
              </div>
              <div className="mt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewOpen(false)}
                  className="rounded-lg border border-border/70 bg-background px-3 py-2 text-[11px] font-medium text-foreground"
                  disabled={busy}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void confirmAddFromPreview()}
                  disabled={busy}
                  className="app-cta-surface rounded-lg px-3 py-2 text-[11px] font-medium text-cta-foreground disabled:opacity-60"
                >
                  {busy ? 'Adding…' : 'Save to library'}
                </button>
              </div>
            </m.div>
          </m.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
