import { Suspense } from 'react';
import { requireSession } from '@/lib/session';
import { getDashboardHomeData } from '@/lib/dashboard-home-data';
import VideoPlayerWrapper from '@/features/dashboard/components/video-player-wrapper';
import Leaderboard from '@/features/dashboard/components/leaderboard';
import TodoComponent from '@/features/dashboard/components/todo-component';
import DashboardHomeSkeleton from '@/components/loading/dashboard-home-skeleton';

async function DashboardHomeContent() {
  const session = await requireSession();
  const { tasks, boards } = await getDashboardHomeData(session.user.id);

  return (
    <div
      id="focus"
      tabIndex={-1}
      className="relative flex w-full max-w-[100vw] flex-col gap-4 overflow-x-hidden px-4 pb-4 pt-8 sm:gap-6 sm:px-5 sm:pb-5 sm:pt-10 md:gap-8 xl:h-full xl:min-h-0 xl:overflow-y-auto md:px-6 md:pb-6 md:pt-12 lg:gap-10 scroll-mt-6 before:pointer-events-none before:absolute before:inset-0 before:bg-[radial-gradient(ellipse_92%_72%_at_50%_40%,color-mix(in_oklch,var(--color-muted)_62%,transparent)_0%,transparent_70%)] before:content-[''] dark:before:hidden"
    >
      <div className="relative z-10 grid min-w-0 grid-cols-1 grid-rows-[1fr_auto] gap-4 overflow-x-hidden min-h-[calc(100dvh-9.5rem-env(safe-area-inset-bottom,0px))] sm:min-h-0 sm:gap-6 md:gap-7 xl:min-h-[min(34rem,calc(100dvh-17rem))] xl:flex-1 xl:grid-rows-none xl:grid-cols-[minmax(0,1.9fr)_minmax(0,3.1fr)] xl:gap-8">
        <Leaderboard boards={boards} currentUserId={session.user.id} />
        <VideoPlayerWrapper />
      </div>

      <div
        data-testid="dashboard-todo"
        className="relative z-10 min-h-[10rem] shrink-0 xl:mt-2 xl:h-[20%] xl:min-h-[8.75rem] xl:flex-none xl:max-h-[34vh]"
      >
        <TodoComponent
          initialTasks={tasks.map((task) => ({
            id: task.id,
            title: task.title,
            type: task.type,
            deadline: task.deadline?.toISOString(),
            isCompleted: task.isCompleted,
          }))}
        />
      </div>
    </div>
  );
}

/** Suspense streams the shell immediately; Prisma work runs inside the boundary. */
export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardHomeSkeleton />}>
      <DashboardHomeContent />
    </Suspense>
  );
}
