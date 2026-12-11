import { GlassLoadingShell } from '@/components/loading/glass-loading-shell';
import { PANEL_TEXTURE } from '@/components/loading/panel-texture';

function CardHeaderSkeleton() {
  return (
    <div className="flex items-start gap-3 border-b border-border/40 pb-4">
      <div className="h-8 w-8 shrink-0 rounded-lg bg-muted/45" />
      <div className="flex flex-col gap-1.5 pt-0.5">
        <div className="h-3 w-20 rounded bg-muted/45" />
        <div className="h-2 w-36 rounded bg-muted/35" />
      </div>
    </div>
  );
}

/** Mirrors `room-client.tsx`: top bar, members card + chat card. */
export default function RoomPageSkeleton() {
  return (
    <GlassLoadingShell className="min-h-[100dvh]">
      <div className="flex h-full min-h-[100dvh] w-full flex-col overflow-hidden px-4 pb-5 pt-3 sm:px-6">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="app-shimmer-block h-9 w-[4.5rem] rounded-[8px] bg-muted/50 ring-1 ring-border/30" />
          <div className="flex flex-col items-center gap-1">
            <div className="h-3.5 w-32 rounded-md bg-muted/45" />
            <div className="h-2 w-20 rounded bg-muted/35" />
          </div>
          <div className="app-shimmer-block h-9 w-24 rounded-[8px] bg-muted/45 ring-1 ring-border/30" />
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_clamp(18rem,30%,26rem)]">
          <div
            className={`app-shimmer-block flex min-h-[18rem] flex-col p-4 sm:p-5 ${PANEL_TEXTURE}`}
          >
            <CardHeaderSkeleton />
            <div className="flex flex-1 items-center pt-4">
              <div className="mx-auto grid w-full max-w-5xl grid-cols-2 gap-3">
                <div className="aspect-[4/3] rounded-[10px] bg-muted/30 sm:aspect-video" />
                <div className="aspect-[4/3] rounded-[10px] bg-muted/25 sm:aspect-video" />
              </div>
            </div>
          </div>
          <div
            className={`app-shimmer-block flex h-[32rem] flex-col p-4 sm:p-5 lg:h-auto ${PANEL_TEXTURE}`}
          >
            <CardHeaderSkeleton />
            <div className="mt-auto flex flex-col items-start gap-1.5 py-3">
              {['w-3/4', 'w-1/2', 'w-2/3', 'w-2/5'].map((width) => (
                <div
                  key={width}
                  className={`h-7 rounded-[18px] bg-muted/35 ${width}`}
                />
              ))}
            </div>
            <div className="border-t border-border/40 pt-4">
              <div className="h-10 rounded-full bg-muted/30 ring-1 ring-border/30" />
            </div>
          </div>
        </div>
      </div>
    </GlassLoadingShell>
  );
}
